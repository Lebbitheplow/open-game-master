// A new character's free kit: its class's starting equipment with the
// either-or choices it made (SRD 5.1, "Starting Equipment" in each class).
// Pure: the kits are data (src/lib/srd/starting-kit-data.ts,
// src/lib/srd/genre-kits.ts), and the weapons a slot may take come from the
// weapon table. The server (src/lib/srd/sheet-legality.ts), the builder
// (src/app/characters/builder) and the engine's companions all resolve a kit
// here, so the three can never disagree about what a class starts with.
import { matchGear } from "@/lib/srd/adventuring-gear";
import { defaultArmor } from "@/lib/srd/armor";
import { GENRE_KITS } from "@/lib/srd/genre-kits";
import {
  CLASS_KITS,
  FOCUS_FORMS,
  INSTRUMENTS,
  type ClassKit,
  type FocusFilter,
  type KitItem,
  type KitOption,
  type KitSlot,
} from "@/lib/srd/starting-kit-data";
import { subclassNamed } from "@/lib/srd/subclass-name";
import { SRD_WEAPONS, defaultLoadout } from "@/lib/srd/weapons";
import { textKey } from "@/lib/language/text-logic";

export type { ClassKit, FocusFilter, KitItem, KitOption, KitSlot } from "@/lib/srd/starting-kit-data";

// The choices a request makes, stored on the sheet so the builder reopens
// with them: for each line of the class's kit, in order, the option taken
// (0 is the book's (a)); and for each open slot of the options taken, in
// order, the item named for it.
export type KitChoices = { options: number[]; picks: string[] };

export function classKitFor(classId: string): ClassKit | null {
  const id = textKey(classId).replace(/ /g, "_");
  return CLASS_KITS[id] ?? GENRE_KITS[id] ?? null;
}

// Weapons of ODM's settings that the table files under "simple". "Any simple
// weapon" in an SRD kit means the SRD's.
const SETTING_SIMPLE = new Set(["Machete", "Crowbar", "Silvered Stake", "Censer Mace", "Hurled Vial"]);

export function isFocusSlot(slot: KitSlot): slot is KitSlot & { filter: FocusFilter } {
  return Object.hasOwn(FOCUS_FORMS, slot.filter);
}

// The builder's word for a focus's form ("Orb", "Wooden staff"), by the gear
// row the kit hands out; null for anything else.
export function focusFormOf(item: string): string | null {
  for (const forms of Object.values(FOCUS_FORMS)) {
    const found = forms.find((entry) => entry.item === item);
    if (found) {
      return found.form;
    }
  }
  return null;
}

// What a slot may be filled with, in the weapon table's order (a focus's
// forms in the gear table's).
export function slotChoices(slot: KitSlot): string[] {
  if (isFocusSlot(slot)) {
    return FOCUS_FORMS[slot.filter].map((entry) => entry.item);
  }
  if (slot.filter === "instrument") {
    return INSTRUMENTS.filter((name) => !(slot.except ?? []).includes(name));
  }
  const category = slot.filter.startsWith("simple") ? "simple" : "martial";
  const meleeOnly = slot.filter.endsWith("-melee");
  return SRD_WEAPONS.filter(
    (weapon) =>
      weapon.category === category &&
      (!meleeOnly || weapon.kind === "melee") &&
      !SETTING_SIMPLE.has(weapon.name),
  ).map((weapon) => weapon.name);
}

const SLOT_WORDS: Record<KitSlot["filter"], string> = {
  simple: "a simple weapon",
  "simple-melee": "a simple melee weapon",
  martial: "a martial weapon",
  "martial-melee": "a martial melee weapon",
  instrument: "a musical instrument",
  "arcane-focus": "an arcane focus",
  "druidic-focus": "a druidic focus",
  "holy-symbol": "a holy symbol",
};

export function describeSlot(
  slot: KitSlot,
  t?: (key: string, vars?: Record<string, string | number>) => string,
  itemLabel?: (name: string) => string,
): string {
  const base = t ? t(SLOT_WORDS[slot.filter]) : SLOT_WORDS[slot.filter];
  if (!slot.except?.length) return base;
  const list = slot.except.map((name) => (itemLabel ? itemLabel(name) : name)).join(", ");
  return t ? t("{slot} other than the {list}", { slot: base, list }) : `${base} other than the ${list}`;
}

// Domains whose bonus proficiencies reach the cleric kit's "(if proficient)"
// options: heavy armor for Life (SRD 5.1) and the Player's Handbook's
// Nature, Tempest and War (with Forge, Order and Twilight from later books);
// martial weapons, and so the warhammer, for Tempest, War and Twilight.
const HEAVY_DOMAINS = ["life", "nature", "tempest", "war", "forge", "order", "twilight"];
const MARTIAL_DOMAINS = ["tempest", "war", "twilight"];

export type KitTraining = { armor: string[]; weapons: string[]; subclass?: string };

function domainOf(subclass: string | undefined, list: string[]): boolean {
  return list.some((domain) => subclassNamed(subclass ?? "", `${domain} domain`));
}

// Whether a character may take an option: false only for an "(if
// proficient)" option it lacks the training for.
export function optionAllowed(option: KitOption, who: KitTraining): boolean {
  if (option.requires === "heavy-armor") {
    return who.armor.some((term) => textKey(term).includes("heavy")) || domainOf(who.subclass, HEAVY_DOMAINS);
  }
  if (option.requires === "warhammer") {
    return (
      who.weapons.some((term) => /martial|warhammer/.test(textKey(term))) ||
      domainOf(who.subclass, MARTIAL_DOMAINS)
    );
  }
  return true;
}

export type ResolvedKit = {
  items: KitItem[];
  // The choices as the server reads them: every line answered, every slot
  // named, so a sheet stored with them reopens exactly.
  choices: KitChoices;
  problems: string[];
};

// Adds items to a list, one row per name.
export function mergeItems(into: KitItem[], items: KitItem[]): KitItem[] {
  const out = into.map((item) => ({ ...item }));
  for (const item of items) {
    const held = out.find((entry) => textKey(entry.name) === textKey(item.name));
    if (held) {
      held.qty += item.qty;
    } else {
      out.push({ ...item });
    }
  }
  return out;
}

// The kit a class's choices come to. A line the request did not answer
// takes the book's first option, and a slot it did not name the slot's
// default: the kit is an allowance, so an unanswered choice gives the least
// surprising reading rather than a refusal. An answer outside the book is
// refused, in words that say what the line offers.
export function resolveKit(
  kit: ClassKit,
  sent: Partial<KitChoices> | null | undefined,
  who: KitTraining,
  className = "class",
): ResolvedKit {
  const problems: string[] = [];
  const options: number[] = [];
  const picks: string[] = [];
  const sentPicks = sent?.picks ?? [];
  // Where the next slot's answer is read: the picks are stored in slot
  // order, and a focus pick came after characters were saved (issue 1480).
  // A warlock saved with an arcane focus and a simple weapon has
  // ["Quarterstaff"], the weapon's: a stored answer that is no form of the
  // focus's kind is the next slot's, and the focus takes its default.
  let read = 0;
  let items: KitItem[] = [];
  kit.lines.forEach((line, index) => {
    const asked = sent?.options?.[index];
    let chosen = typeof asked === "number" ? asked : 0;
    if (!line.options[chosen]) {
      problems.push(
        `The ${className}'s starting equipment offers ${line.options.map((option) => option.label).join(" or ")}; choose one of them.`,
      );
      chosen = 0;
    }
    const option = line.options[chosen];
    if (!optionAllowed(option, who)) {
      problems.push(
        `The ${className}'s starting equipment gives ${option.label} only to a character trained for it; choose ${line.options.filter((other) => other !== option && optionAllowed(other, who)).map((other) => other.label).join(" or ")}.`,
      );
    }
    options.push(chosen);
    items = mergeItems(items, option.items);
    for (const slot of option.slots ?? []) {
      const allowed = slotChoices(slot);
      const stored = (sentPicks[read] ?? "").trim();
      // A focus is named by its row or by any spelling the gear table
      // knows ("orb", "wooden staff", "amulet").
      const fitting = (text: string) =>
        allowed.find((name) => textKey(name) === textKey(text)) ??
        (isFocusSlot(slot) ? allowed.find((name) => name === matchGear(text)?.name) : undefined);
      const earlier = isFocusSlot(slot) && stored !== "" && !fitting(stored);
      const named = earlier ? "" : stored;
      if (!earlier) {
        read += 1;
      }
      const match = named ? fitting(named) : slot.default;
      if (!match) {
        problems.push(
          `${named} is not ${describeSlot(slot)}, which is what the ${className}'s "${option.label}" gives; choose ${slot.filter === "instrument" ? `one of ${allowed.join(", ")}` : "one from the weapon table"}.`,
        );
      }
      const name = match ?? slot.default;
      picks.push(name);
      items = mergeItems(items, [{ name, qty: 1 }]);
    }
  });
  return { items, choices: { options, picks }, problems };
}

type Carried = ReadonlyArray<{ name: string; qty?: number }>;

// How many of each thing a sheet carries, by name.
function carriedCounts(carried: Carried): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of carried) {
    counts.set(textKey(item.name), (counts.get(textKey(item.name)) ?? 0) + Math.max(1, item.qty ?? 1));
  }
  return counts;
}

// The choices a sheet's own gear makes, for a request that made none. A
// character posted without kitChoices (the API, an agent, a file) was read as
// the book's first option on every line, so a Life cleric's chain mail and
// warhammer, both options of the cleric's own kit, were bought gear: "costs
// 90 gp beyond the starting kit" (arc run, F4). Each line takes the option
// most of whose pieces the sheet carries, among those the character may take,
// and the book's first when nothing on the line is carried or two fit alike;
// an open slot takes a carried weapon that fits it. What one line takes is
// not counted again for the next.
export function kitChoicesFromGear(kit: ClassKit, carried: Carried, who: KitTraining): KitChoices {
  const left = carriedCounts(carried);
  const options: number[] = [];
  const picks: string[] = [];
  const fitting = (slot: KitSlot, taken: Set<string>) =>
    slotChoices(slot).find((name) => (left.get(textKey(name)) ?? 0) > 0 && !taken.has(textKey(name)));
  for (const line of kit.lines) {
    let chosen = 0;
    let most = 0;
    line.options.forEach((option, index) => {
      if (!optionAllowed(option, who)) {
        return;
      }
      const taken = new Set<string>();
      const slots = (option.slots ?? []).filter((slot) => {
        const name = fitting(slot, taken);
        if (name) {
          taken.add(textKey(name));
        }
        return Boolean(name);
      }).length;
      const held = option.items.filter((item) => (left.get(textKey(item.name)) ?? 0) > 0).length + slots;
      if (held > most) {
        most = held;
        chosen = index;
      }
    });
    const option = line.options[chosen];
    options.push(chosen);
    for (const item of option.items) {
      left.set(textKey(item.name), (left.get(textKey(item.name)) ?? 0) - item.qty);
    }
    for (const slot of option.slots ?? []) {
      const name = fitting(slot, new Set()) ?? slot.default;
      left.set(textKey(name), (left.get(textKey(name)) ?? 0) - 1);
      picks.push(name);
    }
  }
  return { options, picks };
}

// What to say when a new character's gear costs more than its purse and a
// piece of it is an option of the class's own kit that the choices did not
// take: which line, which option, and the value that takes it. The refusal
// named a price and never the option it wanted (F4).
export function kitOptionHints(kit: ClassKit, choices: KitChoices, carried: Carried, who: KitTraining, className = "class"): string[] {
  const held = carriedCounts(carried);
  const hints: string[] = [];
  kit.lines.forEach((line, at) => {
    const taken = line.options[choices.options[at] ?? 0] ?? line.options[0];
    const given = new Set(taken.items.map((item) => textKey(item.name)));
    line.options.forEach((option, index) => {
      const piece = option === taken ? undefined : option.items.find((item) => (held.get(textKey(item.name)) ?? 0) > 0 && !given.has(textKey(item.name)));
      if (!piece) {
        return;
      }
      hints.push(
        optionAllowed(option, who)
          ? `${piece.name} is free as the ${className}'s starting equipment "${option.label}", in place of "${taken.label}": send kitChoices with options[${at}] set to ${index} to take it.`
          : `${piece.name} is the ${className}'s starting equipment "${option.label}", which goes only to a character trained for it.`,
      );
    });
  });
  return hints;
}

// The kit a class starts with for a caller that holds a class row: its
// table when it has one, and for a class no table describes (a content
// pack's own) the weapons and armor its training suggests, as before.
// `carried`: the gear of the sheet being judged, which answers the kit's
// choices when the request sent none (kitChoicesFromGear).
export function startingKitFor(
  klass: { id: string; armor: string[]; weapons: string[] },
  sent: Partial<KitChoices> | null | undefined,
  subclass = "",
  className?: string,
  carried?: Carried,
): ResolvedKit & { tabled: boolean } {
  const kit = classKitFor(klass.id);
  if (kit) {
    const who = { armor: klass.armor, weapons: klass.weapons, subclass };
    const unanswered = !sent?.options?.length && !sent?.picks?.length;
    return {
      ...resolveKit(kit, unanswered && carried?.length ? kitChoicesFromGear(kit, carried, who) : sent, who, className ?? klass.id),
      tabled: true,
    };
  }
  const items = [...defaultLoadout(klass.weapons), ...defaultArmor(klass.armor)].map((item) => ({
    name: item.name,
    qty: 1,
  }));
  return { items, choices: { options: [], picks: [] }, problems: [], tabled: false };
}

// One name per piece, the way the purse check counts a free kit.
export function kitNames(items: KitItem[]): string[] {
  return items.flatMap((item) => Array.from({ length: Math.min(item.qty, 999) }, () => item.name));
}

// The open slots of each line, for the options taken: where each line's
// picks sit in `picks`.
export function kitSlotsByLine(kit: ClassKit, options: number[]): Array<{ start: number; slots: KitSlot[] }> {
  let start = 0;
  return kit.lines.map((line, index) => {
    const slots = (line.options[options[index] ?? 0] ?? line.options[0]).slots ?? [];
    const entry = { start, slots };
    start += slots.length;
    return entry;
  });
}

// The choices after one line takes another option: that line's slots start
// over at their defaults, and every other line keeps its picks. The choices
// are read as resolveKit reads them first, so picks saved before a slot was
// added (a focus) line up with the slots they answer.
export function chooseKitOption(kit: ClassKit, stored: KitChoices, line: number, option: number): KitChoices {
  const current = resolveKit(kit, stored, { armor: [], weapons: [] }).choices;
  const before = kitSlotsByLine(kit, current.options);
  const options = kit.lines.map((_, index) => (index === line ? option : (current.options[index] ?? 0)));
  const picks = kitSlotsByLine(kit, options).flatMap(({ slots }, index) =>
    index === line
      ? slots.map((slot) => slot.default)
      : slots.map((slot, at) => current.picks[before[index].start + at] ?? slot.default),
  );
  return { options, picks };
}

// The choices after one open slot is filled.
export function pickKitSlot(current: KitChoices, index: number, name: string): KitChoices {
  const picks = current.picks.slice();
  picks[index] = name;
  return { options: current.options.slice(), picks };
}

// The item names one line of the kit gives for the choices taken: the
// option's own items and the weapons named for its open slots.
export function kitLineNames(kit: ClassKit, current: Partial<KitChoices> | null | undefined, line: number): string[] {
  const { options, picks } = resolveKit(kit, current, { armor: [], weapons: [] }).choices;
  const option = kit.lines[line]?.options[options[line]];
  if (!option) {
    return [];
  }
  const { start, slots } = kitSlotsByLine(kit, options)[line];
  return [...option.items.map((item) => item.name), ...picks.slice(start, start + slots.length)];
}

// The line an open slot belongs to, by its place in `picks`; -1 if none.
export function kitLineOfSlot(kit: ClassKit, current: Partial<KitChoices> | null | undefined, index: number): number {
  const { options } = resolveKit(kit, current, { armor: [], weapons: [] }).choices;
  return kitSlotsByLine(kit, options).findIndex(({ start, slots }) => index >= start && index < start + slots.length);
}

// The kit items a player removed, after one line's choice changes: that
// line's items come back, from before the change and after it, since the
// choice is about them. Every other removal stands.
export function removedAfterKitChange(
  kit: ClassKit,
  before: Partial<KitChoices> | null | undefined,
  after: Partial<KitChoices> | null | undefined,
  line: number,
  removed: string[],
): string[] {
  if (line < 0) {
    return removed;
  }
  const restored = new Set([...kitLineNames(kit, before, line), ...kitLineNames(kit, after, line)].map(textKey));
  return removed.filter((name) => !restored.has(textKey(name)));
}
