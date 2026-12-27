// The unarmed strikes that hit on the turn under way, for the feature that
// answers one: "When you hit a creature with an unarmed strike, you can spend
// 3 ki points to start these imperceptible vibrations" (SRD 5.1, Quivering
// Palm). The spend read the round's targets, which holds every creature the
// monk attacked: a miss, or a dagger, opened it too.
//
// On the attacker's own turn the hit is a mark on that turn's budget, which
// the Hand reads as well (hand-class.ts); a strike made off it (an opportunity
// attack, a readied punch) has no budget, and is stamped on the fight with the
// turn it was made in.
import type { Encounter } from "@/lib/db/encounters";
import { getActiveEncounter } from "@/lib/db/encounters";
import { budgetApplies, UNARMED_HIT } from "@/lib/dm/action-budget";
import { fightMarked, markFight } from "@/lib/dm/turn-marks";
import { textKey } from "@/lib/language/text-logic";

const keyOf = (attackerId: string, foeId: string) => `${UNARMED_HIT}${attackerId}:${foeId}`;
const stampOf = (encounter: Encounter) => `${encounter.round}:${encounter.turnIndex}`;

export function noteUnarmedHit(campaignId: string, attackerId: string, foeId: string, weapon: string | undefined, markTurn: (key: string) => boolean = () => false) {
  if (!attackerId || textKey(weapon ?? "") !== "unarmed strike" || markTurn(`${UNARMED_HIT}${foeId}`)) {
    return;
  }
  const encounter = getActiveEncounter(campaignId);
  if (encounter) {
    markFight(encounter.id, keyOf(attackerId, foeId), stampOf(encounter));
  }
}

export function hitUnarmedThisTurn(encounter: Encounter, attackerId: string, foeId: string): boolean {
  const budget = encounter.turnBudget;
  return (
    (budget !== null && budgetApplies(budget, attackerId, encounter.round) && budget.oncePerTurn.includes(`${UNARMED_HIT}${foeId}`)) ||
    fightMarked(encounter.id, keyOf(attackerId, foeId), stampOf(encounter))
  );
}
