// Steady Aim (rogue 3, take_action steady_aim): a rogue who has not moved
// this turn spends the bonus action to hold still and aim. Their next attack
// roll this turn has advantage, and their speed is 0 until the turn ends.
//
// Two conditions carry it, because its halves end at different times: the
// advantage goes with the attack that uses it (condition-effects.ts
// consumedBy), and the still feet stay until the turn is over, so a rogue
// cannot aim, shoot and then walk away.

import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { getActiveEncounter } from "@/lib/db/encounters";
import { addSheetCondition } from "@/lib/dm/action-common";
import { spendAction } from "@/lib/dm/action-budget";
import { holdsSteadyAim } from "@/lib/dm/bonus-routes";
import { canAct } from "@/lib/dm/can-act";
import { heldTurnRefusal } from "@/lib/dm/held-turn";
import { toolError, type ToolResult } from "@/lib/dm/tool-errors";
import { attacksAllowedFor, budgetFor, storeBudget } from "@/lib/dm/turn-budget";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { STEADY_AIM, STEADY_AIM_STILL } from "@/lib/srd/steady-aim-conditions";

// Whether the board has this character walking on the turn they are taking.
// With no board nothing measures a step, and the GM's word stands.
export function walkedThisTurn(encounterId: string, characterId: string): boolean {
  const map = getBattleMapForEncounter(encounterId);
  const token = map ? getTokenByRef(map.id, characterId) : null;
  return Boolean(token && token.movedThisRound > 0);
}

export function steadyAim(campaign: Campaign, sheet: CharacterSheet): ToolResult {
  if (!holdsSteadyAim(sheet)) {
    return { error: `${sheet.name} has no Steady Aim: it takes 3 levels of rogue. Nothing was spent.`, refused: "rules" };
  }
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return { error: `Steady Aim is a bonus action on a turn of a fight, and no fight is on. Nothing was spent.`, refused: "rules" };
  }
  const allowed = canAct({ sheet, encounter, kind: "bonus" });
  if (!allowed.ok) {
    return toolError(allowed);
  }
  const heldOff = heldTurnRefusal(encounter, sheet);
  if (heldOff) {
    return heldOff;
  }
  if (walkedThisTurn(encounter.id, sheet.id)) {
    return { error: `${sheet.name} has already moved this turn, and Steady Aim is only for a turn spent standing still. Nothing was spent.`, refused: "rules" };
  }
  const budget = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions));
  if (budget) {
    const spent = spendAction(budget, "bonus", "Steady Aim", sheet.name);
    if (!spent.ok) {
      return toolError(spent);
    }
    storeBudget(encounter, spent.budget);
  }
  // Both end with this turn, not their next one, so the turn is marked begun.
  const thisTurn = { untilTurnEndOf: sheet.id, turnBegun: true } as const;
  addSheetCondition(campaign, sheet, STEADY_AIM, thisTurn);
  addSheetCondition(campaign, sheet, STEADY_AIM_STILL, thisTurn);
  return {
    ok: true,
    action: "Steady Aim",
    cost: "their bonus action",
    applied: `${sheet.name}'s next attack roll this turn has advantage, and their speed is 0 until the turn ends. The server applies both.`,
  };
}
