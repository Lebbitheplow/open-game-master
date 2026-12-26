// How many hit dice a character may still spend, read by everything that
// spends one and everything that says how many there are: the rests, the
// features paid with one, the storyteller's sheet line and the player's own.
// A condition that halves the pool (fatigue 5) puts the other half out of
// reach while it lasts. Pure and database-free.

import type { CharacterSheet } from "@/lib/schemas/sheet";
import { conditionHitDiceCap } from "@/lib/srd/condition-effect-queries";

type DiceSheet = Pick<CharacterSheet, "hitDice"> & Partial<Pick<CharacterSheet, "conditions" | "hitDicePools">>;

export function hitDiceLeft(sheet: DiceSheet): number {
  return Math.max(0, conditionHitDiceCap(sheet.conditions ?? [], sheet.hitDice.total) - sheet.hitDice.spent);
}

// The same by class for a multiclass character, null for any other. The dice
// still in reach are the ones a rest would take: the biggest first
// (src/lib/dm/rest-logic.ts shortRestDicePlan).
export function hitDicePoolsLeft(sheet: DiceSheet): Array<{ classId: string; die: string; left: number; total: number }> | null {
  if (!sheet.hitDicePools?.length) {
    return null;
  }
  const rows = sheet.hitDicePools.map((pool) => ({ classId: pool.classId, die: pool.die, left: Math.max(0, pool.total - pool.spent), total: pool.total }));
  if (conditionHitDiceCap(sheet.conditions ?? [], sheet.hitDice.total) < sheet.hitDice.total) {
    let reach = hitDiceLeft(sheet);
    for (const row of [...rows].sort((a, b) => Number(b.die.slice(1)) - Number(a.die.slice(1)))) {
      row.left = Math.min(row.left, reach);
      reach -= row.left;
    }
  }
  return rows;
}
