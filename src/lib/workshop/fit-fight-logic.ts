import { CR_TABLE, crRowIndex } from "@/lib/bestiary/derive-cr";
import { evaluateEncounter, thresholdsForParty, type EncounterVerdict } from "@/lib/srd/encounter-math";

// A prepared fight made right for another party: the same creatures, more or
// fewer of them, and tougher or weaker where the number alone will not do
// it. Found by trying every roster a fight can hold and taking the one
// closest to the fight as written that lands where it was asked to. Pure:
// src/lib/dm/fit-encounter.ts reads the creatures and writes the copy.

export const FIT_WANTS = ["easy", "medium", "hard", "deadly"] as const;
export type FitWant = (typeof FIT_WANTS)[number];

export type FitLine = {
  cr: number;
  count: number;
  // One whose rating can move: a plain creature, or a foe invented at a
  // rating. A member of the cast or a rider stays as written.
  scales: boolean;
  // One that must stay exactly as many as it is: a named person.
  fixed: boolean;
};

export type FitPlan = {
  lines: Array<{ count: number; cr: number }>;
  adjustedXp: number;
  verdict: EncounterVerdict;
  // Whether it lands in the band asked for, or is only the nearest there is.
  fits: boolean;
};

export const FIT_MAX = 8;
// How far a creature's rating may move before it is another creature.
const MAX_SHIFT = 8;

const shifted = (cr: number, by: number): number => CR_TABLE[Math.min(CR_TABLE.length - 1, Math.max(0, crRowIndex(cr) + by))].cr;

// Every way to give these lines their numbers, each at least one, within
// what a fight takes.
function counts(lines: readonly FitLine[]): number[][] {
  let sets: number[][] = [[]];
  lines.forEach((line, index) => {
    const after = lines.length - index - 1;
    sets = sets.flatMap((set) => {
      const used = set.reduce((sum, count) => sum + count, 0);
      const most = FIT_MAX - used - after;
      const options = line.fixed ? [line.count] : Array.from({ length: Math.max(0, most) }, (_, at) => at + 1);
      return options.map((count) => [...set, count]);
    });
  });
  return sets.filter((set) => set.reduce((sum, count) => sum + count, 0) <= FIT_MAX);
}

export function fitFight(lines: readonly FitLine[], levels: number[], want: FitWant): FitPlan | null {
  const thresholds = thresholdsForParty(levels);
  const order = ["easy", "medium", "hard", "deadly"] as const;
  const floor = thresholds[want];
  const roof = want === "deadly" ? thresholds.deadly * 1.5 : thresholds[order[order.indexOf(want) + 1]];
  // Under "medium" reads as easy, so an easy fight is anything above half
  // the easy line.
  const low = want === "easy" ? thresholds.easy / 2 : floor;
  const middle = (low + roof) / 2;
  const sets = counts(lines);
  let best: { plan: FitPlan; cost: number } | null = null;
  const shifts = [0, ...Array.from({ length: MAX_SHIFT }, (_, at) => [at + 1, -(at + 1)]).flat()];
  for (const by of shifts) {
    if (by !== 0 && !lines.some((line) => line.scales)) break;
    const crs = lines.map((line) => (line.scales ? shifted(line.cr, by) : line.cr));
    for (const set of sets) {
      const roster = set.flatMap((count, index) => Array.from({ length: count }, () => crs[index]));
      const found = evaluateEncounter(levels, roster);
      const fits = found.adjustedXp >= low && found.adjustedXp < roof;
      const bodies = set.reduce((sum, count, index) => sum + Math.abs(count - lines[index].count), 0);
      // A creature made over is a bigger change than one more or one less,
      // and a fight in the middle of its band holds if a hero is missing.
      const miss = fits ? Math.abs(found.adjustedXp - middle) / Math.max(1, roof - low) : 100 + Math.abs(Math.log(Math.max(1, found.adjustedXp) / Math.max(1, middle))) * 20;
      const cost = bodies + Math.abs(by) * 1.25 + miss;
      if (!best || cost < best.cost) {
        best = { cost, plan: { lines: set.map((count, index) => ({ count, cr: crs[index] })), adjustedXp: found.adjustedXp, verdict: found.verdict, fits } };
      }
    }
  }
  return best?.plan ?? null;
}

// A prepared fight's plan names its creatures by their place in the roster
// (encounter-template-logic.ts expandRoster). With more or fewer of a line,
// each kept creature keeps what was written for it, and what was written
// for one that is gone is gone with it (-1, which the normalizer drops).
export function remapSlots(before: readonly number[], after: readonly number[]): (slot: number) => number {
  const starts = (list: readonly number[]) => list.map((_, index) => list.slice(0, index).reduce((sum, count) => sum + count, 0));
  const from = starts(before);
  const to = starts(after);
  return (slot) => {
    const line = before.findIndex((count, index) => slot >= from[index] && slot < from[index] + count);
    if (line < 0) return -1;
    const place = slot - from[line];
    return place < after[line] ? to[line] + place : -1;
  };
}

export function remapExtras(extras: unknown, remap: (slot: number) => number): unknown {
  if (Array.isArray(extras)) return extras.map((entry) => remapExtras(entry, remap));
  if (!extras || typeof extras !== "object") return extras;
  return Object.fromEntries(
    Object.entries(extras).map(([key, value]) => {
      if (key === "slot" && typeof value === "number") return [key, remap(value)];
      if (key === "hidden" && Array.isArray(value)) return [key, value.map((slot) => (typeof slot === "number" ? remap(slot) : slot)).filter((slot) => slot !== -1)];
      return [key, remapExtras(value, remap)];
    }),
  );
}
