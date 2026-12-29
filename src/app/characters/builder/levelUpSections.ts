// Which parts of the library's level-up sheet (LevelUpSheet.tsx, backlog
// F7) a level shows: the subclass when the class chooses one by then, the
// improvement or feat on a level that grants one, the class picks a level
// adds (a fighting style, expertise, an open option slot), and the spells
// when the level changes what the caster holds. Each is read off the class
// tables by level as well as off what is still owed, so a section stays on
// screen while its pick is made. Pure, for scripts/test-library-level-up-sheet.mjs.
import { textKey } from "@/lib/language/text-logic";
import { fightingStyleSlots } from "@/lib/srd/feature-effects";
import { classFeaturesFor, expertiseSlotsFor, subclassLevelFor } from "@/lib/srd/features";
import { openOptionSlots } from "@/lib/srd/options";
import { racialCantripsOf, type RacialCantripChoices } from "@/lib/srd/racial-cantrips";
import type { ProgressionInput, ProgressionRow } from "./levelProgression";
import type { OwedPick } from "./owed";
import type { BlockerTarget } from "./submit";

// The picks the sheet asks for itself. Anything else still owed (a tool
// grant, a score, most race picks) is named with the way to the whole build.
// The race's cantrips are the exception: a character stored when a sheet
// kept only one (a homebrew species offering three) owes the rest, and they
// are picked here (racialCantripsDue).
export const SHEET_TARGETS: readonly BlockerTarget[] = [
  "subclass",
  "asi",
  "styles",
  "expertise",
  "options",
  "spells",
  "racialCantrip",
];

// The class a level goes to, read off the class list before and after it: its
// place in the list, its own level on either side, and the character level it
// falls at with the levels read as taken in class order, which is the row the
// level table and the improvement slots put it on. For one class that is the
// character's new level.
export type LevelledClass = { index: number; classId: string; from: number; to: number; at: number };

export function levelledClassOf(
  stored: ReadonlyArray<{ id: string; level: number }>,
  opened: ReadonlyArray<{ id: string; level: number }>,
): LevelledClass | null {
  let before = 0;
  for (const [index, entry] of opened.entries()) {
    const from = stored.find((held) => textKey(held.id) === textKey(entry.id))?.level ?? 0;
    if (entry.level > from) {
      return { index, classId: entry.id, from, to: entry.level, at: before + entry.level };
    }
    before += entry.level;
  }
  return null;
}

// The classes whose own level reaches their subclass while the stored
// character has none for them, by their place in the list: the one the level
// brings, and one an older sheet came without. Read off the stored
// character, so the picker stays while its pick is made.
export function subclassesDue(
  stored: ReadonlyArray<{ id: string; subclass?: string }>,
  opened: ReadonlyArray<{ id: string; level: number }>,
): number[] {
  return opened.flatMap((entry, index) => {
    const reached = subclassLevelFor(entry.id);
    const held = stored.find((candidate) => textKey(candidate.id) === textKey(entry.id))?.subclass ?? "";
    return reached !== null && entry.level >= reached && !held.trim() ? [index] : [];
  });
}

// A split's table as it stood before the level: the class list it held, and
// none of the improvement the level itself brings (the slot at `newAt`), so
// what the character casts can be compared before and after.
export function heldProgression(
  input: ProgressionInput,
  stored: ReadonlyArray<{ id: string; level: number }>,
  newAt: number,
): ProgressionInput {
  const kept = input.asiSlotLevels.flatMap((level, index) => (level === newAt ? [] : [index]));
  return {
    ...input,
    level: stored.reduce((sum, entry) => sum + entry.level, 0),
    classes: input.classes?.map((entry) => ({
      ...entry,
      level: stored.find((held) => textKey(held.id) === textKey(entry.classId))?.level ?? entry.level,
    })),
    // Every level after the new one falls one earlier without it.
    asiSlotLevels: kept.map((index) => input.asiSlotLevels[index] - (input.asiSlotLevels[index] > newAt ? 1 : 0)),
    asiChoices: kept.map((index) => input.asiChoices[index] ?? null),
    asiTakenInPlay: kept.map((index) => input.asiTakenInPlay?.[index] ?? false),
  };
}

export type LevelUpSections = {
  subclass: boolean;
  asi: boolean;
  classPicks: boolean;
  spells: boolean;
};

type Counts = Pick<ProgressionRow, "cantrips" | "spells">;

const countsGrow = (before: Counts | undefined, after: Counts): boolean =>
  (after.cantrips ?? 0) > (before?.cantrips ?? 0) ||
  (after.spells?.count ?? 0) > (before?.spells?.count ?? 0) ||
  (after.spells?.spellbook ?? 0) > (before?.spells?.spellbook ?? 0);

// Whether a level changes what a caster holds: one more cantrip, a bigger
// count of spells known or prepared, a fuller book or a new slot; with
// several casting classes, any one's own counts or one more class that casts.
export function castingGrows(before: ProgressionRow | undefined, after: ProgressionRow | undefined): boolean {
  if (!after) {
    return false;
  }
  const slots = (row: ProgressionRow | undefined) =>
    [...(row?.slots ?? []), ...(row?.pact ? [row.pact] : [])].map((slot) => `${slot.level}:${slot.count}`).join(",");
  if (slots(after) !== slots(before)) {
    return true;
  }
  if (after.casters) {
    const held = before?.casters ?? [];
    return (
      held.length !== after.casters.length ||
      after.casters.some((caster) => countsGrow(held.find((entry) => entry.name === caster.name), caster))
    );
  }
  return countsGrow(before, after);
}

export function levelUpSections(input: {
  classId: string;
  // The subclass as the builder holds it now, and as the stored character
  // held it before the level.
  subclass: string;
  storedSubclass: string;
  heldLevel: number;
  nextLevel: number;
  // Where the level falls among the improvement slots: the character's new
  // level, or on a split the class's place in the list (levelledClassOf).
  slotAt?: number;
  asiSlotLevels: readonly number[];
  casts: boolean;
  heldRow: ProgressionRow | undefined;
  nextRow: ProgressionRow | undefined;
  owed: ReadonlySet<BlockerTarget>;
}): LevelUpSections {
  const { classId, heldLevel, nextLevel, owed } = input;
  const pickLevel = subclassLevelFor(classId);
  const styleGain =
    fightingStyleSlots(classFeaturesFor(classId, input.subclass, nextLevel)) >
    fightingStyleSlots(classFeaturesFor(classId, input.subclass, heldLevel));
  const expertiseGain = expertiseSlotsFor(classId, nextLevel) > expertiseSlotsFor(classId, heldLevel);
  // An open option slot the level adds (a warlock's invocation at 5, a
  // sorcerer's metamagic at 10), read off the tables too: by what is owed
  // alone, the section went away as soon as the pick was made.
  const optionTotal = (level: number) =>
    openOptionSlots({ classId, subclass: input.subclass, level, features: classFeaturesFor(classId, input.subclass, level) }).reduce(
      (sum, slot) => sum + slot.total,
      0,
    );
  const optionGain = optionTotal(nextLevel) > optionTotal(heldLevel);
  return {
    subclass: owed.has("subclass") || (pickLevel !== null && nextLevel >= pickLevel && !input.storedSubclass.trim()),
    asi: input.asiSlotLevels.includes(input.slotAt ?? nextLevel) || owed.has("asi"),
    classPicks:
      styleGain || expertiseGain || optionGain || owed.has("styles") || owed.has("expertise") || owed.has("options"),
    spells: input.casts && (castingGrows(input.heldRow, input.nextRow) || owed.has("spells")),
  };
}

// Whether the sheet shows the race's cantrip picker: while one is owed, and
// for as long as the sheet is open once the stored character came short of
// the race's count, so the picker stays while its picks are made.
export function racialCantripsDue(stored: RacialCantripChoices, count: number, owed: ReadonlySet<BlockerTarget>): boolean {
  return owed.has("racialCantrip") || racialCantripsOf(stored).length < count;
}

// The owed picks the sheet asks for, and the ones it sends to the whole
// build. `targets` are the sheet's: an added class's subclass joins them
// while the sheet asks for it ("multiclass", which its skill pick shares).
export function splitOwed(
  owed: readonly OwedPick[],
  targets: readonly BlockerTarget[] = SHEET_TARGETS,
): { here: OwedPick[]; elsewhere: OwedPick[] } {
  const mine = new Set<BlockerTarget>(targets);
  return {
    here: owed.filter((pick) => mine.has(pick.target)),
    elsewhere: owed.filter((pick) => !mine.has(pick.target)),
  };
}
