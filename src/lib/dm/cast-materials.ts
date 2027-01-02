// A spell's material components as the server keeps them
// (docs/dnd-rules-audit-2026-10-09-extent.md, F09 and F10).
//
//   - A component with a price is a list of what it is, what one is worth,
//     how many the casting takes (per creature, per corpse, per Hit Die) and
//     whether the spell consumes it. Nine SRD spells print theirs in a way a
//     single price cannot hold (Clone's diamond and vessel, Warding Bond's
//     pair of rings): their rows are written out below.
//   - A carried line counts only when it carries its worth (the `worth` the
//     tool that gave it set) and that worth covers the component; a name
//     alone proves nothing, and a worth written into one is only a name.
//   - What the caster does not carry may be bought from the purse outside a
//     fight, where there is a market (src/lib/dm/market-here.ts). In a fight
//     there is no merchant, nor in a crypt or at sea: it must be carried.
//   - A material with no price is replaced by a component pouch or the
//     caster's spellcasting focus, which they must have.
//
// Pure: the Hand (src/lib/battlemap/hand-spells.ts) asks the same questions.

import { spellNamesOf, type SpellFacts } from "@/lib/srd/spell-facts";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { COPPER_PER_GOLD, purseCopper } from "@/lib/srd/currency";
import type { ToolError } from "@/lib/dm/tool-errors";
import { findNamed, textKey } from "@/lib/language/text-logic";
import { hasItemTag } from "@/lib/srd/item-tags";
import { matchWeapon } from "@/lib/srd/weapons";
import { gearPriceCopper } from "@/lib/srd/adventuring-gear";
import { weaponFitsSpell } from "@/lib/srd/weapon-spell";
import type { ItemTag } from "@/lib/schemas/item-tags";
import { subclassFocus } from "@/lib/dm/ar-wbf-bard-casting-logic";
import { holdsFeature } from "@/lib/srd/feature-names";
import { carriesCyberdeck, carriesDoctorKit, genreFocusOf } from "@/lib/srd/genre-a-cyberpunk-focus";
import { carriesHorrorFocus, horrorFocusOf } from "@/lib/srd/genre-gh-horror-focus";

export type MaterialComponent = {
  // The words a carried line must share.
  what: string;
  // What one is worth, in gold pieces.
  gp: number;
  // How many the casting takes, each worth `gp` (Warding Bond's two rings);
  // 1 when one or more pieces together make the worth (Revivify's diamonds).
  count: number;
  // The count is per creature affected, per corpse, or per Hit Die.
  per?: "creature" | "corpse" | "hit die";
  consumed: boolean;
};

// The printed components a single price cannot hold (SRD 5.1).
const PRINTED: Record<string, MaterialComponent[]> = {
  clone: [
    { what: "diamond", gp: 1000, count: 1, consumed: true },
    { what: "vessel", gp: 2000, count: 1, consumed: false },
  ],
  "astral projection": [
    { what: "jacinth", gp: 1000, count: 1, per: "creature", consumed: true },
    { what: "silver bar", gp: 100, count: 1, per: "creature", consumed: true },
  ],
  "create undead": [{ what: "black onyx stone", gp: 150, count: 1, per: "corpse", consumed: false }],
  imprisonment: [{ what: "likeness component", gp: 500, count: 1, per: "hit die", consumed: false }],
  "legend lore": [
    { what: "incense", gp: 250, count: 1, consumed: true },
    { what: "ivory strip", gp: 50, count: 4, consumed: false },
  ],
  "magnificent mansion": [
    { what: "ivory portal", gp: 5, count: 1, consumed: false },
    { what: "polished marble", gp: 5, count: 1, consumed: false },
    { what: "silver spoon", gp: 5, count: 1, consumed: false },
  ],
  "warding bond": [{ what: "platinum ring", gp: 50, count: 2, consumed: false }],
  "secret chest": [
    { what: "chest", gp: 5000, count: 1, consumed: false },
    { what: "replica", gp: 50, count: 1, consumed: false },
  ],
  simulacrum: [{ what: "ruby dust", gp: 1500, count: 1, consumed: true }],
};

const PRINTED_BY_KEY = new Map(Object.entries(PRINTED).map(([name, components]) => [textKey(name), components]));

export function materialComponents(facts: Pick<SpellFacts, "name" | "material" | "materialCostGp" | "materialText" | "materialConsumed"> | null): MaterialComponent[] {
  if (!facts?.material) {
    return [];
  }
  // The SRD's own name, without a wizard's ("Mordenkainen's Magnificent
  // Mansion"), is one of the checklist's names for it.
  const printed = spellNamesOf(facts.name)
    .map((name) => PRINTED_BY_KEY.get(textKey(name)))
    .find((components) => components !== undefined);
  if (printed) {
    return printed;
  }
  if (!facts.materialCostGp) {
    return [];
  }
  return [{ what: facts.materialText, gp: facts.materialCostGp, count: 1, consumed: facts.materialConsumed }];
}

const STOP = new Set([
  "worth", "least", "which", "spell", "consumes", "consumed", "with", "each", "that", "this",
  "from", "your", "must", "have", "into", "such", "made", "total", "value", "together",
  "piece", "pinch", "small", "tiny", "rare", "sprinkling", "sprinkle", "powdered", "crushed",
]);

export function materialWords(text: string): string[] {
  return [...new Set(
    text
      .toLowerCase()
      .replace(/\d[\d,]*\s*gp/g, " ")
      .split(/[^a-z]+/)
      .filter((word) => word.length >= 4 && !STOP.has(word))
      .map((word) => word.replace(/s$/, "")),
  )];
}

export type MaterialUse = { index: number; itemName: string; take: number; consume: boolean };
export type MaterialBuy = { name: string; qty: number; gp: number; copper: number; consume: boolean };

export type MaterialPlan =
  | { kind: "none" }
  // What the casting takes of the carried lines, and what it buys.
  | { kind: "components"; uses: MaterialUse[]; bought: MaterialBuy[] };

export type MaterialContext = {
  // A fight leaves no time to buy anything.
  inFight?: boolean;
  // The place the party stands at when nothing is sold there (no shop, no
  // settlement): nothing is bought out of thin air.
  noMarket?: string | null;
  // Creatures affected, corpses raised, the target's Hit Dice.
  units?: number;
  slotLevel?: number | null;
};

type Holder = Pick<CharacterSheet, "name" | "equipment" | "gold" | "copper">;

// How many times a component's count is taken.
function unitsFor(component: MaterialComponent, spell: string, ctx: MaterialContext): number | ToolError {
  if (!component.per) {
    return 1;
  }
  if (ctx.units && ctx.units > 0) {
    return Math.floor(ctx.units);
  }
  if (component.per === "creature") {
    return 1;
  }
  if (component.per === "corpse") {
    // Create Undead: three corpses at 6th level, one more for each slot above.
    return Math.max(1, (ctx.slotLevel ?? 6) - 3);
  }
  return { error: `${spell}'s component is worth ${component.gp} gp per Hit Die of its target: send units with the target's Hit Dice. Nothing was spent.`, retry: true };
}

// The units a spell cast at one creature sends: that creature's Hit Dice for
// the component priced by them (Imprisonment), and nothing for any other
// spell, whose units count creatures or corpses.
export function targetUnits(facts: SpellFacts | null, hitDice: number): { units?: number } {
  return materialComponents(facts).some((component) => component.per === "hit die") ? { units: Math.max(1, Math.min(100, Math.floor(hitDice))) } : {};
}

const title = (word: string) => `${word[0].toUpperCase()}${word.slice(1)}`;

export function materialPlan(sheet: Holder, facts: SpellFacts | null, ctx: MaterialContext = {}): MaterialPlan | ToolError {
  const components = materialComponents(facts);
  if (!facts || !components.length) {
    return { kind: "none" };
  }
  const uses: MaterialUse[] = [];
  const bought: MaterialBuy[] = [];
  const taken = new Map<number, number>();
  let purse = purseCopper({ gold: sheet.gold ?? 0, copper: sheet.copper ?? 0 });
  for (const component of components) {
    const units = unitsFor(component, facts.name, ctx);
    if (typeof units !== "number") {
      return units;
    }
    const words = materialWords(component.what);
    // Lines that name the component and carry what one is worth.
    const lines = sheet.equipment
      .map((item, index) => ({ item, index, value: item.worth ?? null, free: Math.max(1, item.qty ?? 1) - (taken.get(index) ?? 0) }))
      .filter(({ item, value, free }) => free > 0 && value !== null && (words.length ? words.some((word) => textKey(item.name).includes(word)) : true));
    // Priced by the Hit Die, the component is still one thing ("a special
    // component ... worth at least 500gp per Hit Die of the target").
    const oneWorth = component.per === "hit die";
    const worth = oneWorth ? component.gp * units : component.gp;
    const pieces = oneWorth ? component.count : component.count * units;
    let missing: { qty: number; gp: number } | null = null;
    if (component.count === 1 && (!component.per || oneWorth)) {
      // One worth, made by as many pieces as it takes, the dearest first.
      let short = worth;
      for (const line of lines.sort((a, b) => (b.value ?? 0) - (a.value ?? 0))) {
        if (short <= 0) break;
        const take = Math.min(line.free, Math.ceil(short / (line.value ?? 1)));
        short -= take * (line.value ?? 0);
        taken.set(line.index, (taken.get(line.index) ?? 0) + take);
        uses.push({ index: line.index, itemName: line.item.name, take, consume: component.consumed });
      }
      if (short > 0) missing = { qty: 1, gp: short };
    } else {
      // So many pieces, each worth the price.
      let short = pieces;
      for (const line of lines.filter((entry) => (entry.value ?? 0) >= component.gp)) {
        if (short <= 0) break;
        const take = Math.min(line.free, short);
        short -= take;
        taken.set(line.index, (taken.get(line.index) ?? 0) + take);
        uses.push({ index: line.index, itemName: line.item.name, take, consume: component.consumed });
      }
      if (short > 0) missing = { qty: short, gp: component.gp };
    }
    if (!missing) {
      continue;
    }
    const short = component.what.split(/\s+/).length <= 3 ? component.what : words[0] ?? "";
    const name = short ? title(short) : `${facts.name} component`;
    const copper = missing.qty * missing.gp * COPPER_PER_GOLD;
    const stated = /\d\s*gp/i.test(component.what);
    // A component whose words the facts lack (the bundled facts of a spell
    // the table has not fetched yet) is still a component: "needs  worth 10
    // gp" read as if a word had fallen out.
    const what = component.what.replace(/\.$/, "") || "a material component";
    const printed = `${pieces > 1 ? `${pieces} × ` : ""}${what}${stated ? "" : ` worth ${worth} gp${pieces > 1 ? " each" : ""}`}${component.consumed && !/consum/i.test(component.what) ? ", which the spell consumes" : ""}`;
    // A component the story handed over with no worth on its line (a live
    // table's GM granted "Forked Brass Rod" as a temple's gift for Plane
    // Shift) is put right by granting it again with its worth: said, since
    // a model told only "carries none" narrated the spell failing.
    const given = ` If the story already gave ${sheet.name} this, grant_item it again with worth ${missing.gp} so its line counts.`;
    if (ctx.inFight) {
      return {
        error: `${facts.name} needs ${printed}, and ${sheet.name} does not carry it (a line on the sheet with its worth, like "${name}" with worth ${missing.gp}). There is no buying one in the middle of a fight.${given} Nothing was spent.`,
        refused: "rules",
      };
    }
    if (ctx.noMarket) {
      return {
        error: `${facts.name} needs ${printed}, and ${sheet.name} does not carry it (a line on the sheet with its worth, like "${name}" with worth ${missing.gp}). Nobody sells one at ${ctx.noMarket}: it has no shop and is no settlement. Carry it here, or buy it where it is sold.${given} Nothing was spent.`,
        refused: "rules",
      };
    }
    if (purse < copper) {
      return {
        error: `${facts.name} needs ${printed}. ${sheet.name} carries none (a line on the sheet with its worth, like "${name}" with worth ${missing.gp}) and has not the gold to buy it.${given} Nothing was spent.`,
        refused: "rules",
      };
    }
    purse -= copper;
    bought.push({ name, qty: missing.qty, gp: missing.gp, copper, consume: component.consumed });
  }
  return { kind: "components", uses, bought };
}

// ---- a focus or a component pouch ----

// What each focus is (src/lib/srd/item-tags.ts).
const FOCI: Record<string, ItemTag> = {
  arcane: "arcane_focus",
  holy: "holy_symbol",
  druidic: "druidic_focus",
  instrument: "instrument",
  tools: "tools",
};
const CLASS_FOCUS: Record<string, string[]> = {
  wizard: ["arcane"],
  sorcerer: ["arcane"],
  warlock: ["arcane"],
  cleric: ["holy"],
  paladin: ["holy"],
  druid: ["druidic"],
  bard: ["instrument"],
  artificer: ["tools"],
};
// The SRD classes that cast spells (or have a subclass that does) and name
// no focus: a component pouch is theirs (focusProblem).
const POUCH_ONLY = new Set(["ranger", "fighter", "rogue", "monk", "barbarian"]);

// What a component pouch costs (SRD 5.1, Adventuring Gear).
export const POUCH_GP = (gearPriceCopper("Component Pouch") ?? 25 * COPPER_PER_GOLD) / COPPER_PER_GOLD;

// A material with no price needs a component pouch or the caster's focus.
// The priced parts are the materialPlan's to find; an item's own spell (a
// scroll, a wand) never asks (cast-guard.ts castFromItem).
export type FocusHolder = Pick<CharacterSheet, "name" | "class" | "classes" | "equipment"> & Partial<Pick<CharacterSheet, "features" | "feats" | "spellcasting">>;

// The refusal a cast meets: what the caster lacks, and how to come by it. It
// said only "Add one to the sheet", which no player can do, so a ranger who
// learned Goodberry was refused it with no word of a pouch's price or where
// one is sold (arc run acts I to III, finding 24). `noMarket` is the place
// the caster stands at when nothing is sold there (market-here.ts).
export function focusProblem(sheet: FocusHolder, facts: SpellFacts | null, noMarket: string | null = null): ToolError | null {
  const missing = focusMissing(sheet, facts);
  if (!facts || !missing) {
    return null;
  }
  const buy = noMarket
    ? `and nobody sells one at ${noMarket}: it waits for the next shop or town`
    : "where adventuring gear is sold, in a shop or a town";
  return {
    error: `${facts.name} has a material component${facts.materialText ? ` (${facts.materialText.replace(/\.$/, "")})` : ""}: ${missing.words}. A component pouch costs ${POUCH_GP} gp, ${buy}. Nothing was spent.`,
    refused: "rules",
  };
}

// What a caster with neither a pouch nor a focus of theirs lacks for a
// spell's unpriced material: the words of the refusal, and what would serve
// beside a pouch (null where nothing else does). Null when they can cast it.
export function focusMissing(sheet: FocusHolder, facts: SpellFacts | null): { words: string; other: string | null } | null {
  if (!facts?.material || materialComponents(facts).length) {
    return null;
  }
  // A Swords bard's wielded weapon, a Spirits bard's candle or deck
  // (ar-wbf-bard-casting-logic.ts).
  // A Genie warlock's vessel is their focus ("and your spellcasting focus",
  // genie-vessel.ts).
  // A genre caster's own focus rule (src/lib/srd/genre-a-cyberpunk-focus.ts):
  // an esper needs none, a rigger's is the drone (the cast guard asks whether
  // one stands), a netrunner's is the cyberdeck and no other focus.
  const genre = genreFocusOf(sheet);
  if (genre?.kind === "none" || genre?.kind === "drone") {
    return null;
  }
  if (sheet.equipment.some((item) => hasItemTag(item, "component_pouch")) || subclassFocus(sheet) || holdsFeature(sheet, "Genie's Vessel")) {
    return null;
  }
  // A spell cast through a weapon names that weapon as its material (Booming
  // Blade's "a melee weapon worth at least 1 sp"): one carried is the
  // component, and a swordsman with no pouch was refused it (issue 1224).
  const through = facts.castThrough;
  if (through && sheet.equipment.some((item) => {
    const weapon = matchWeapon(item);
    return weapon !== null && weaponFitsSpell(through, weapon);
  })) {
    return null;
  }
  if (genre?.kind === "cyberdeck") {
    return carriesCyberdeck(sheet.equipment) || sheet.equipment.some((item) => hasItemTag(item, "arcane_focus"))
      ? null
      : { words: `${sheet.name} needs their cyberdeck as the focus (${genre.feature}; a Cyberdeck or an arcane focus on the sheet) or a component pouch to cast it, and carries neither`, other: "a cyberdeck" };
  }
  if (genre?.kind === "kit") {
    return carriesDoctorKit(sheet.equipment)
      ? null
      : { words: `${sheet.name}'s focus is their kit and mask (${genre.feature}; a herbalism kit, a healer's kit or the beaked mask on the sheet) or a component pouch, and they carry neither`, other: "a healer's kit" };
  }
  // The class the spell is cast as, where an entry per class lists it: a
  // focus serves its own class's spells (SRD 5.1, Druid: "a druidic focus as
  // a spellcasting focus for your druid spells"). Judged by every class on
  // the sheet, a ranger and druid's druidic focus stood in for a ranger
  // spell (audit 2026-11-15, S19). A spell no entry lists (a domain's) is
  // judged by them all.
  const owners = (sheet.spellcasting?.casters ?? []).filter((caster) => findNamed([...(caster.known ?? []), ...(caster.prepared ?? []), ...(caster.cantrips ?? []), ...(caster.spellbook ?? [])], facts.name, (name) => [name]));
  const classIds = (owners.length ? owners.map((caster) => caster.classId) : [sheet.class, ...(sheet.classes ?? []).map((entry) => entry.id)]).map((id) => (id ?? "").trim().toLowerCase());
  const kinds = [...new Set(classIds.flatMap((id) => CLASS_FOCUS[id] ?? []))];
  // A horror caster's own focus (src/lib/srd/genre-gh-horror-focus.ts): the
  // exorcist's holy symbol or ritual kit, the occultist's grimoire, the
  // parapsychologist's field instruments, and no other kind unless an SRD
  // class of theirs names one.
  const horror = horrorFocusOf(sheet);
  if (horror.length) {
    if (horror.some((rule) => carriesHorrorFocus(sheet.equipment, rule))) {
      return null;
    }
    if (!kinds.length) {
      return { words: `${sheet.name} needs a component pouch or ${horror.map((rule) => `${rule.label} (${rule.feature})`).join(" or ")} to cast it, and carries neither`, other: horror.map((rule) => rule.label).join(" or ") };
    }
  }
  // SRD 5.1 names a focus for the classes above and no other: a ranger casts
  // a material with no price from a component pouch alone, and so does a
  // fighter's or rogue's casting subclass, whose text names none either. Any
  // focus for them is the 2024 rule; the engine allowed it (audit
  // 2026-11-15, S15). A class from outside the SRD (a workshop class) keeps
  // any focus: its own text is not read here.
  const pouchOnly = classIds.find((id) => POUCH_ONLY.has(id));
  if (!kinds.length && pouchOnly) {
    const who = pouchOnly === "ranger" ? "a ranger needs a component pouch; the SRD ranger has no spellcasting focus" : `a ${pouchOnly} who casts spells needs a component pouch; the class has no spellcasting focus`;
    return { words: `${who}, and ${sheet.name} carries none`, other: null };
  }
  const allowed = kinds.length ? kinds : Object.keys(FOCI);
  if (sheet.equipment.some((item) => allowed.some((kind) => hasItemTag(item, FOCI[kind])))) {
    return null;
  }
  const what = kinds.length ? kinds.map((kind) => (kind === "arcane" ? "an arcane focus" : kind === "holy" ? "a holy symbol" : kind === "druidic" ? "a druidic focus" : kind === "instrument" ? "a musical instrument" : "artisan's tools")).join(" or ") : "a spellcasting focus";
  return { words: `${sheet.name} needs a component pouch or ${what} to cast it, and carries neither`, other: what };
}

// What a hero picking this spell does not have for it (the level-up, the
// builder, the sheet's spell book): the pouch or focus every unpriced
// material needs, or the priced components they carry none of. Null when
// nothing is missing. The cast is judged on its own when it comes.
export type MissingMaterial = { kind: "focus"; other: string | null; gp: number } | { kind: "priced"; what: string; gp: number; count: number; per?: MaterialComponent["per"]; consumed: boolean };

export function missingMaterials(sheet: FocusHolder, facts: SpellFacts | null): MissingMaterial[] {
  const focus = focusMissing(sheet, facts);
  if (focus) {
    return [{ kind: "focus", other: focus.other, gp: POUCH_GP }];
  }
  return materialComponents(facts).flatMap((component) => {
    const words = materialWords(component.what);
    const carried = sheet.equipment
      .filter((item) => item.worth && (!words.length || words.some((word) => textKey(item.name).includes(word))))
      .reduce((sum, item) => sum + (item.worth ?? 0) * Math.max(1, item.qty ?? 1), 0);
    return carried >= component.gp * component.count
      ? []
      : [{ kind: "priced", what: component.what, gp: component.gp, count: component.count, ...(component.per ? { per: component.per } : {}), consumed: component.consumed } as const];
  });
}
