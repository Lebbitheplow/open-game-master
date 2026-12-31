import { cantripRulesClassFor, findCustomClass, spellPoolKeyFor, spellRulesClassFor } from "@/lib/classes";
import { classLabelOf, spellOnListKey, type ListedSpell } from "@/lib/classes/class-spell-list";
import { suggestedCantripCount, suggestedSpellCount } from "@/lib/content/mechanics";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { SRD_CLASSES, abilityMod, spellSlotsFor } from "@/lib/srd";
import { subclassSpellsFor, subclassExpandedSpellsFor, subclassSpellListsFor } from "@/lib/srd/features";
import type { SubclassExtras } from "@/lib/srd/subclass-tables";
import { isCantripName, spellLevelOf, spellsAgainstLimit } from "@/lib/srd/spell-lists";
import {
  isThirdCaster,
  thirdCasterCantripProblem,
  thirdCasterCantrips,
  thirdCasterList,
  thirdCasterProfileOf,
  thirdCasterSpellsKnown,
  type ThirdCasterSetting,
} from "@/lib/srd/third-caster";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { classSpellGrants } from "@/lib/srd/class-spell-grants";
import { arcanumExtraProblem, arcanumSplit, mysticArcanumTop } from "@/lib/srd/mystic-arcanum";
import { effectiveAbilities, type Wearer, type WornMagicItem } from "@/lib/srd/magic-items";

// How a caster's spell list works, and the 5e (SRD 5.1) timing for changing
// it. Pure and database-free, shared by the sheet, the builder, the server
// and scripts/test-spell-prep.mjs.
//
// - "known" (bard, sorcerer, warlock, ranger): the spells they know are
//   always ready. The list only changes on a level-up.
// - "prepared" (cleric, druid, paladin, artificer): the whole class list is
//   open to them; they choose what is prepared, and a new choice takes hold
//   when they finish a long rest.
// - "spellbook" (wizard): the same, but they prepare from the spells written
//   in their spellbook rather than the whole class list.
//
// Cantrips are none of these: known for good, never prepared. A short rest
// changes nothing. Unpreparing a spell takes effect at once (the caster simply
// stops holding it ready); preparing one waits in `pending` until the long
// rest, so it cannot be cast before then.

export type SpellStyle = "known" | "prepared" | "spellbook";

const KNOWN_CLASSES = new Set(["bard", "sorcerer", "warlock", "ranger"]);

export function spellStyleFor(classId: string): SpellStyle {
  const id = classId.trim().toLowerCase();
  const custom = findCustomClass(id);
  if (custom) {
    return custom.knownCaster ? "known" : "prepared";
  }
  if (id === "wizard") {
    return "spellbook";
  }
  return KNOWN_CLASSES.has(id) ? "known" : "prepared";
}

// Spells a wizard has written in their book by `level` without buying or
// copying any: six at 1st level and two more every level after.
export function spellbookAllowance(level: number): number {
  return 6 + 2 * (Math.max(1, Math.min(20, level)) - 1);
}

type Ability = "int" | "wis" | "cha";

export type CasterLists = {
  progression?: ThirdCasterSetting;
  known: string[];
  prepared: string[];
  cantrips?: string[];
  pending?: string[];
  spellbook?: string[];
};

// One caster class's slice of a sheet: the legacy top-level lists for a
// single-class character, or one `casters` entry on a multiclass one.
export type CasterView = {
  classId: string;
  progression?: ThirdCasterSetting;
  ability: Ability;
  level: number;
  subclass: string;
  style: SpellStyle;
  known: string[];
  prepared: string[];
  cantrips: string[];
  pending: string[];
  spellbook: string[];
  // The table's workshop and pack subclasses (src/lib/db/subclass-extras.ts),
  // for the always-prepared spells of a subclass the bundled tables do not
  // carry. Read, never written back to the sheet.
  extras?: SubclassExtras;
  // The sheet's features, for the spells an option chosen for one of them
  // brings ("Circle Spells (Forest)"). Read, never written back.
  features?: Array<{ name: string }>;
};

type SheetLike = Pick<CharacterSheet, "class" | "level" | "subclass" | "classes" | "abilities"> & {
  spellcasting: CharacterSheet["spellcasting"];
  features?: Array<{ name: string }>;
  equipment?: readonly WornMagicItem[];
  conditions?: string[];
};

// The scores a spell count reads (a prepared caster's level plus the casting
// modifier): the sheet's own, or `scores` (a level-up's, after its
// improvement), once a worn item sets or raises them, as every other number
// reads them (magic-items.ts effectiveAbilities, the one computeSheetDerived
// uses). The sheet's own scores held a wizard in a Headband of Intellect
// (INT 19) to the count of their own INT (audit 2026-11-15, S12).
export function countingScores(
  sheet: Wearer & { abilities: CharacterSheet["abilities"]; equipment?: readonly WornMagicItem[] },
  scores: CharacterSheet["abilities"] = sheet.abilities,
): CharacterSheet["abilities"] {
  return effectiveAbilities(scores, [...(sheet.equipment ?? [])], sheet);
}

const has = (list: string[], name: string) => list.some((entry) => textKey(entry) === textKey(name));
const without = (list: string[], name: string) => list.filter((entry) => textKey(entry) !== textKey(name));

export function dedupeNames(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = textKey(name);
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function viewOf(
  lists: CasterLists,
  classId: string,
  ability: Ability,
  level: number,
  subclass: string,
  extras?: SubclassExtras,
  features?: Array<{ name: string }>,
): CasterView {
  return {
    classId,
    ...(extras ? { extras } : {}),
    ...(features?.length ? { features } : {}),
    ...(lists.progression ? { progression: lists.progression } : {}),
    ability,
    level,
    subclass,
    // An Eldritch Knight or Arcane Trickster knows its spells, as a sorcerer does.
    style: isThirdCaster(classId, subclass, lists.progression) ? "known" : spellStyleFor(classId),
    known: [...(lists.known ?? [])],
    prepared: [...(lists.prepared ?? [])],
    cantrips: [...(lists.cantrips ?? [])],
    pending: [...(lists.pending ?? [])],
    spellbook: [...(lists.spellbook ?? [])],
  };
}

// `extras`: the table's subclasses, where the server reads a sheet (the
// browser's registered ones answer when it is left out).
export function casterViewsOf(sheet: SheetLike, extras?: SubclassExtras): CasterView[] {
  const casting = sheet.spellcasting;
  if (!casting) {
    return [];
  }
  if (casting.casters?.length) {
    return casting.casters.map((caster) => {
      const entry = (sheet.classes ?? []).find((row) => textKey(row.id) === textKey(caster.classId));
      return viewOf(caster, caster.classId, caster.ability, entry?.level ?? sheet.level, entry?.subclass ?? "", extras, sheet.features);
    });
  }
  return [viewOf(casting, sheet.class, casting.ability, sheet.level, sheet.subclass ?? "", extras, sheet.features)];
}

// Writes views back: onto `casters` (with the top-level lists kept as their
// union, the mirror every other reader uses) or onto the top level itself.
export function withCasterViews(
  casting: NonNullable<CharacterSheet["spellcasting"]>,
  views: CasterView[],
): NonNullable<CharacterSheet["spellcasting"]> {
  if (casting.casters?.length) {
    const casters = casting.casters.map((caster) => {
      const view = views.find((entry) => textKey(entry.classId) === textKey(caster.classId));
      return view ? writeLists(caster, view) : caster;
    });
    const union = (pick: (view: CasterView) => string[]) => dedupeNames(views.flatMap(pick));
    const mirror: CasterView = {
      ...views[0],
      progression: views.length === 1 ? views[0].progression : undefined,
      // A spellbook anywhere keeps the mirror's.
      style: views.some((view) => view.style === "spellbook") ? "spellbook" : "prepared",
      known: union((view) => view.known).slice(0, 80),
      prepared: union((view) => view.prepared).slice(0, 60),
      cantrips: union((view) => view.cantrips).slice(0, 40),
      pending: union((view) => view.pending).slice(0, 60),
      spellbook: union((view) => view.spellbook).slice(0, 120),
    };
    return { ...writeLists(casting, mirror), casters };
  }
  const [view] = views;
  return view ? writeLists(casting, view) : casting;
}

// The optional lists are dropped when empty, so a sheet that never used them
// serializes exactly as before.
function writeLists<T extends CasterLists>(target: T, view: CasterView): T {
  const next: T = {
    ...target,
    known: view.known,
    prepared: view.prepared,
    cantrips: view.cantrips,
    pending: view.pending,
    spellbook: view.spellbook,
  };
  if (!view.pending.length) {
    delete next.pending;
  }
  if (!view.progression) {
    delete next.progression;
  }
  if (view.style !== "spellbook" && !view.spellbook.length) {
    delete next.spellbook;
  }
  return next;
}

// The list that holds a caster's levelled spells: `known` for a known
// caster, `prepared` otherwise (older sheets sometimes filed a known caster's
// spells under prepared; the non-empty one wins, as everywhere else).
export function heldSpells(view: CasterView): string[] {
  if (view.style === "known") {
    return view.known.length ? view.known : view.prepared;
  }
  return view.prepared;
}

// Every spell in a wizard's book. What they have prepared is always in it,
// whether or not an older sheet wrote it down twice.
export function spellbookOf(view: Pick<CasterView, "spellbook" | "prepared" | "pending">): string[] {
  return dedupeNames([...view.spellbook, ...view.prepared, ...view.pending]).filter(
    (name) => !isCantripName(name),
  );
}

// A Pact of the Chain warlock's find familiar is learned the same way: free
// of the list and the count (src/lib/srd/class-spell-grants.ts).
export function grantedSpellsOf(view: CasterView): string[] {
  const learned = classSpellGrants(view).learned;
  const subclass = subclassSpellsFor(view.classId, view.subclass, view.level, view.extras, view.features);
  return learned.length ? dedupeNames([...subclass, ...learned]) : subclass;
}

// The cantrips among them (the Light Domain's light, the Celestial patron's
// light and sacred flame): known on top of the Cantrips Known column, filed
// with the cantrips, never counted in it.
export function grantedCantripsOf(view: CasterView): string[] {
  return grantedSpellsOf(view).filter((name) => isCantripName(name));
}

// What this caster may learn beyond its class's list: its subclass's
// expanded spells (a warlock patron's), by name, and other classes' lists
// (a Divine Soul's cleric list). Learned, they count like any other spell.
export function widerListOf(view: CasterView): { spells: string[]; lists: string[] } {
  return {
    spells: subclassExpandedSpellsFor(view.classId, view.subclass, view.level, view.extras, view.features),
    lists: subclassSpellListsFor(view.classId, view.subclass, view.extras),
  };
}

// Whether a spell a list check found off the class's list is one the
// caster's subclass widens it with.
export function onWiderList(view: CasterView, spell: { name: string; classes: string[] }): boolean {
  const wider = widerListOf(view);
  return (
    wider.spells.some((name) => textKey(name) === textKey(spell.name)) ||
    spell.classes.some((entry) => wider.lists.includes(textKey(entry)))
  );
}

// The highest spell level this class can prepare or learn at its own level.
export function maxSpellLevelOf(
  view: Pick<CasterView, "classId" | "level" | "progression"> & { subclass?: string },
): number {
  return Object.keys(spellSlotsFor(view.classId, view.level, view.subclass, view.progression)).reduce(
    (top, slotLevel) => Math.max(top, Number(slotLevel)),
    0,
  );
}

// How many spells the class may hold (known or prepared), not counting
// cantrips or the subclass's always-prepared spells. Null for a class with no
// table (custom counts are advice, never enforced).
export function spellCapOf(
  view: CasterView,
  abilities: CharacterSheet["abilities"],
): { label: string; count: number } | null {
  if (isThirdCaster(view.classId, view.subclass, view.progression)) {
    return view.level >= 3
      ? { label: "spells known", count: thirdCasterSpellsKnown(view.level) }
      : null;
  }
  return suggestedSpellCount(spellRulesClassFor(view.classId), view.level, abilityMod(abilities[view.ability]));
}

// The cap with the spells a feature teaches on top of it (Additional Magical
// Secrets' two, Arcane Mastery's four, Black Market Firmware's two:
// class-spell-grants.ts), as the creation check and the level-up count them:
// the sheet's counter and the prepare door read this one.
export function spellCapWithGrantsOf(
  view: CasterView,
  abilities: CharacterSheet["abilities"],
): { label: string; count: number } | null {
  const cap = spellCapOf(view, abilities);
  return cap ? { ...cap, count: cap.count + classSpellGrants(view).extraSpells } : null;
}

// Prepared now plus waiting for the rest, as the cap counts them.
export function preparedCount(view: CasterView): number {
  return spellsAgainstLimit(dedupeNames([...view.prepared, ...view.pending]), grantedSpellsOf(view));
}

export type PrepAction = "prepare" | "unprepare" | "cancel";

export type PrepResult = { view: CasterView; note: string } | { error: string };

// One change a player makes to what is prepared. `inClassList` is the
// caller's answer to "is this spell on the class list at a level they can
// cast" (the server checks it against the content pack; a prepared caster may
// pick anything on it, a wizard only what is in their book). `onList`, where
// the caller can answer it, says whether a held spell is on the class's list
// at all: a prepared caster's spell off it was learned through a feature
// (Arcane Mastery, Black Market Firmware, class-spell-grants.ts), which no
// long rest brings back, so it stays ready.
export function changePreparation(
  view: CasterView,
  action: PrepAction,
  spell: string,
  context: { abilities: CharacterSheet["abilities"]; inClassList: boolean; onList?: (name: string) => boolean },
): PrepResult {
  const name = spell.trim();
  if (!name) {
    return { error: "Name a spell." };
  }
  if (view.style === "known") {
    return {
      error:
        "A caster who knows their spells always has them ready. They swap one for another when they gain a level, not at a rest.",
    };
  }
  if (isCantripName(name) || has(view.cantrips, name)) {
    return { error: `${name} is a cantrip: always ready, never prepared.` };
  }
  const granted = grantedSpellsOf(view);
  if (action === "cancel") {
    if (!has(view.pending, name)) {
      return { error: `${name} is not waiting to be prepared.` };
    }
    return { view: { ...view, pending: without(view.pending, name) }, note: `${name} will not be prepared.` };
  }
  // Learned off the list, and held on top of what is prepared.
  const grants = classSpellGrants(view);
  if (action === "unprepare") {
    if (has(granted, name)) {
      return { error: `${name} comes with the subclass and is always prepared.` };
    }
    if (view.style === "prepared" && grants.anyListSpells && has(view.prepared, name) && context.onList && !context.onList(name)) {
      return { error: `${name} was learned through ${grants.feature} and is always ready; it is not prepared or unprepared at a rest.` };
    }
    if (has(view.pending, name)) {
      return { view: { ...view, pending: without(view.pending, name) }, note: `${name} will not be prepared.` };
    }
    if (!has(view.prepared, name)) {
      return { error: `${name} is not prepared.` };
    }
    return {
      view: {
        ...view,
        prepared: without(view.prepared, name),
        // A wizard's spell stays written in the book.
        spellbook: view.style === "spellbook" ? spellbookOf(view) : view.spellbook,
      },
      note: `${name} is no longer prepared. Preparing it again takes a long rest.`,
    };
  }
  // prepare
  if (has(view.prepared, name) || has(granted, name)) {
    return { error: `${name} is already prepared.` };
  }
  if (has(view.pending, name)) {
    return { error: `${name} is already waiting for the next long rest.` };
  }
  if (view.style === "spellbook" && !has(spellbookOf(view), name)) {
    return { error: `${name} is not in the spellbook. A wizard prepares only spells written in it.` };
  }
  if (view.style === "spellbook") {
    // A book can hold a spell the wizard cannot yet cast (a scroll copied
    // early); it is prepared once the level reaches it.
    const spellLevel = spellLevelOf(name);
    const top = maxSpellLevelOf(view);
    if (spellLevel !== null && spellLevel > top) {
      return {
        error: `${name} is a level ${spellLevel} spell; a level ${view.level} wizard prepares spells up to level ${top}.`,
      };
    }
  }
  if (view.style === "prepared" && !context.inClassList) {
    return { error: `${name} is not on the list this class can prepare at its level.` };
  }
  const cap = spellCapWithGrantsOf(view, context.abilities);
  if (cap && preparedCount(view) >= cap.count) {
    return {
      error: `Already ${cap.count} ${cap.label}, counting the ones waiting for the long rest. Unprepare one first.`,
    };
  }
  return {
    view: { ...view, pending: [...view.pending, name] },
    note: `${name} will be prepared after the next long rest.`,
  };
}

// Long rest: everything waiting is now prepared.
export function settlePreparation(
  casting: NonNullable<CharacterSheet["spellcasting"]>,
): NonNullable<CharacterSheet["spellcasting"]> {
  const settle = <T extends CasterLists>(lists: T): T => {
    const pending = lists.pending ?? [];
    if (!pending.length) {
      return lists;
    }
    const next = { ...lists, prepared: dedupeNames([...lists.prepared, ...pending]) };
    delete next.pending;
    return next;
  };
  const top = settle(casting);
  return casting.casters?.length ? { ...top, casters: casting.casters.map(settle) } : top;
}

// Why a spell the caster owns cannot be cast right now, or null when it is
// not one of theirs at all: waiting for the long rest, or only written in a
// wizard's spellbook. Lets a refusal say so instead of "not on the list".
export function notReadyReason(
  casting: CharacterSheet["spellcasting"],
  spell: string,
  // The class of a sheet with one list, to tell a wizard's book from a ritual
  // book (ritual-book.ts); a multiclass sheet's lists name their own.
  classId?: string,
): ToolError | null {
  if (!casting) {
    return null;
  }
  const lists = [casting, ...(casting.casters ?? [])];
  const inList = (pick: (lists: CasterLists) => string[] | undefined) =>
    lists.some((entry) => has(pick(entry) ?? [], spell));
  // A prepared spell is in a wizard's book too: ready beats written down.
  if (inList((entry) => [...(entry.cantrips ?? []), ...entry.known, ...entry.prepared])) {
    return null;
  }
  if (inList((entry) => entry.pending)) {
    return { error: `${spell} is chosen but not prepared yet: it becomes ready after the next long rest.`, refused: "rules" };
  }
  const books = casting.casters?.length ? casting.casters : [{ ...casting, classId: classId ?? "wizard" }];
  if (books.some((entry) => spellStyleFor(entry.classId) !== "spellbook" && has(entry.spellbook ?? [], spell))) {
    return { error: `${spell} is written in a ritual book, so it cannot be cast from a slot: only as a ritual (ritual true), ten minutes longer than its casting time.`, refused: "rules" };
  }
  if (inList((entry) => entry.spellbook)) {
    return { error: `${spell} is in the spellbook but not prepared, so it cannot be cast. Prepare it from the sheet; it is ready after the next long rest.`, refused: "rules" };
  }
  return null;
}

function casterTypeOf(classId: string) {
  const id = classId.trim().toLowerCase();
  return findCustomClass(id)?.casterType ?? SRD_CLASSES.find((entry) => entry.id === id)?.casterType ?? "none";
}

// The class list a caster learns from: a third caster's profile list (an
// Eldritch Knight learns wizard spells, a Soulspy cleric ones), else its
// class's own, a workshop class by its own id (src/lib/classes/index.ts
// spellPoolKeyFor), which names its own list or the one it borrows.
export function casterListOf(view: Pick<CasterView, "classId" | "subclass" | "progression">): string {
  const profile =
    casterTypeOf(view.classId) === "none" ? thirdCasterProfileOf(view.classId, view.subclass, view.progression) : null;
  return profile ? thirdCasterList(profile) : spellPoolKeyFor(view.classId);
}

// Whether a spell is one this caster may learn or prepare (issue #833): on
// the list it casts from (a published class's, a workshop class's own or
// borrowed one, a homebrew spell tagged with the workshop class), or one its
// subclass adds (a patron's expanded list, a workshop subclass's, a Divine
// Soul's cleric list). The server's check, the level-up, learn_spell, the
// sheet's prepare and the builder all ask this, so none of them offers what
// another refuses. A homebrew spell that names no class is on no list.
export function spellOnCasterList(view: CasterView, spell: ListedSpell): boolean {
  return spellOnListKey(casterListOf(view), spell) || onWiderList(view, { name: spell.name, classes: [...spell.classes] });
}

// Cantrips this class knows at its level, or null when it has none.
export function cantripCapOf(
  view: Pick<CasterView, "classId" | "level" | "progression"> & { subclass?: string },
): number | null {
  if (isThirdCaster(view.classId, view.subclass, view.progression)) {
    return view.level >= 3 ? thirdCasterCantrips(view.classId, view.level, view.progression) : null;
  }
  return suggestedCantripCount(cantripRulesClassFor(view.classId), view.level, casterTypeOf(view.classId));
}

// A warlock's Mystic Arcanum, or an occultist's Apocrypha and Seventh Seal
// (src/lib/srd/mystic-arcanum.ts): its levels,
// its reach past the pact slots, and which held spells are the arcana. Kept
// here too, as the spell rules' other readers import them from this module.
export { arcanumExtraProblem, arcanumName, arcanumSplit, mysticArcanumLevels, mysticArcanumTop } from "@/lib/srd/mystic-arcanum";

// Everything the 5e tables say is wrong with the spell lists a sheet arrives
// with: more cantrips than the class knows, more spells held than its known
// or prepared count, a wizard's book past its allowance, a spell above the
// level its slots reach. The builder shows the same counts and blocks past
// them; this is the server saying the same thing at creation and edit, so a
// crafted request or an older client cannot save what the tables forbid.
// Empty when the lists are within the rules or the class casts nothing.
//
// `bookAllowance` is checked at creation only: a wizard who copied scrolls in
// play has a bigger book than the table gives, and rightly so.
//
// `freeCantrips` are cantrips known from somewhere other than the class (a
// high elf's one wizard cantrip): known on top of the class's own, so they
// are left out of the count.
export function spellListProblems(
  sheet: SheetLike & { abilities: CharacterSheet["abilities"] },
  options: {
    bookAllowance?: boolean;
    freeCantrips?: string[];
    freeCantripCount?: number;
    freeSpells?: string[];
    // Rituals the Ritual Caster feat wrote in a wizard's own book, on top of
    // the six and two a level.
    freeInBook?: string[];
    // The table's subclasses, for a workshop subclass's always-prepared spells.
    extras?: SubclassExtras;
    // A spell's level as the server knows it (a content pack's, the table's
    // homebrew), for a warlock's arcana; the bundled checklist's when absent.
    spellLevelOf?: (name: string) => number | null;
  } = {},
): string[] {
  const problems: string[] = [];
  const free = new Set((options.freeCantrips ?? []).map(textKey).filter(Boolean));
  // Spells a feat teaches (Fey Touched's misty step) are known on top of
  // the class's own and from any list, so they are left out of the count
  // and the level cap alike.
  const freeSpells = new Set((options.freeSpells ?? []).map(textKey).filter(Boolean));
  // A sheet in play does not say which cantrip the race gave, only that it
  // gave one: `freeCantripCount` is that many, whichever they are, and they
  // sit with the first caster's.
  let freeCount = options.freeCantripCount ?? 0;
  for (const view of casterViewsOf(sheet, options.extras)) {
    const label = `level ${view.level} ${classLabelOf(view.classId)}`;
    // The Book of Shadows' three cantrips and Additional Magical Secrets' two
    // spells sit on top of the class's counts (class-spell-grants.ts).
    const grants = classSpellGrants(view);
    const baseCantripCap = cantripCapOf(view);
    const cantripCap = baseCantripCap === null ? null : baseCantripCap + grants.extraCantrips;
    // A subclass's own cantrips (the Light Domain's light) sit on top too.
    const grantedCantrips = new Set(grantedCantripsOf(view).map(textKey));
    const named = dedupeNames(view.cantrips).filter((name) => !free.has(textKey(name)) && !grantedCantrips.has(textKey(name)));
    const cantrips = named.slice(0, Math.max(0, named.length - freeCount));
    freeCount = 0;
    if (cantripCap !== null && cantrips.length > cantripCap) {
      problems.push(`A ${label} knows ${cantripCap} ${cantripCap === 1 ? "cantrip" : "cantrips"}; that list has ${cantrips.length}.`);
    }
    // An Arcane Trickster's Mage Hand among them (third-caster.ts). Judged
    // on a new sheet, as the book is: one already in play keeps what it has.
    const namedCantrip =
      options.bookAllowance === false
        ? null
        : thirdCasterCantripProblem({ classId: view.classId, subclass: view.subclass, profile: view.progression, level: view.level, cantrips, cap: cantripCap });
    if (namedCantrip) {
      problems.push(namedCantrip);
    }
    const granted = grantedSpellsOf(view);
    const held = dedupeNames([...heldSpells(view), ...view.pending]).filter((name) => !isCantripName(name) && !freeSpells.has(textKey(name)));
    const tableCap = spellCapOf(view, countingScores(sheet));
    const cap = tableCap ? { ...tableCap, count: tableCap.count + grants.extraSpells } : null;
    // A warlock's arcana sit beside the Spells Known column: one of each
    // arcanum level is left out of the count, a second of one level refused.
    const arcana = arcanumSplit(view, held, options.spellLevelOf);
    const extraArcanum = arcanumExtraProblem(arcana, options.spellLevelOf, view.classId);
    if (extraArcanum) {
      problems.push(extraArcanum);
    }
    const counted = spellsAgainstLimit(held, [...granted, ...arcana.arcanum]);
    if (cap && counted > cap.count) {
      problems.push(`A ${label} may hold ${cap.count} ${cap.label}; that list has ${counted}.`);
    }
    if (view.style === "spellbook" && options.bookAllowance !== false) {
      // A spell the school itself writes into the book sits on top of the six
      // and two a level, as a granted spell sits on top of a known caster's
      // count: "You add polymorph to your spellbook if it isn't there"
      // (Shapechanger), "You learn animate dead" (Undead Thralls).
      const book = spellsAgainstLimit(spellbookOf(view), [...granted, ...(options.freeInBook ?? [])]);
      const allowance = spellbookAllowance(view.level);
      if (book > allowance) {
        problems.push(`A ${label} starts with ${allowance} spells in the spellbook; that book has ${book}.`);
      }
    }
    const top = Math.max(maxSpellLevelOf(view), mysticArcanumTop(view.classId, view.level));
    // Another class's ritual book is no list of theirs to judge by level
    // (ritual-book.ts): a paladin of 1st level may hold two rituals.
    const written = view.style === "spellbook" ? view.spellbook.filter((name) => !(options.freeInBook ?? []).some((entry) => textKey(entry) === textKey(name))) : [];
    for (const name of dedupeNames([...held, ...written]).filter((name) => !freeSpells.has(textKey(name)))) {
      const spellLevel = spellLevelOf(name);
      if (spellLevel !== null && spellLevel > top) {
        problems.push(
          top === 0
            ? `A ${label} has no spell slots yet, so ${name} cannot be on the list.`
            : `${name} is a level ${spellLevel} spell; a ${label} casts up to level ${top}.`,
        );
      }
    }
  }
  return problems;
}
