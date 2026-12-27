// What a caster's features add to "one damage roll" of a spell (Elemental
// Affinity, Empowered Evocation, SRD 5.1), when one casting makes several:
// Scorching Ray's rays, Magic Missile's darts sent out over several calls.
// The first roll that carries the bonus uses it, so a ray that misses does
// not, and the casting's later rolls go without. Kept on the caster's turn
// beside the casting itself (cast-rules.ts openCastOf); a new casting of the
// spell starts with its bonus whole.

import { getActiveEncounter } from "@/lib/db/encounters";
import { budgetApplies, type TurnBudget } from "@/lib/dm/action-budget";
import { openCastOf } from "@/lib/dm/cast-rules";
import { storeBudget } from "@/lib/dm/turn-budget";
import { textKey } from "@/lib/language/text-logic";

const markOf = (spell: string) => `cast-bonus|${textKey(spell)}`;

export function castBonusUsed(campaignId: string, casterId: string, spell: string): boolean {
  const encounter = getActiveEncounter(campaignId);
  const budget = encounter?.turnBudget;
  return Boolean(encounter && budget && budgetApplies(budget, casterId, encounter.round) && budget.oncePerTurn.includes(markOf(spell)));
}

// Whether the attack about to be made is a later one of a casting whose bonus
// is gone. A casting not begun yet has its own, whatever an earlier one of the
// same spell used this turn.
export function rayWithoutBonus(campaignId: string, casterId: string, spell: string): boolean {
  return castBonusUsed(campaignId, casterId, spell) && openCastOf(getActiveEncounter(campaignId)?.turnBudget ?? null, spell) !== null;
}

export function takeCastBonus(campaignId: string, casterId: string, spell: string) {
  const encounter = getActiveEncounter(campaignId);
  const budget = encounter?.turnBudget;
  if (encounter && budget && budgetApplies(budget, casterId, encounter.round) && !budget.oncePerTurn.includes(markOf(spell))) {
    storeBudget(encounter, { ...budget, oncePerTurn: [...budget.oncePerTurn, markOf(spell)] });
  }
}

// The turn as a new casting of the spell leaves it: its bonus is whole again.
export function withCastBonus(budget: TurnBudget, spell: string): TurnBudget {
  return { ...budget, oncePerTurn: budget.oncePerTurn.filter((entry) => entry !== markOf(spell)) };
}
