// What the hero whose turn it is still has to spend, said in the result of
// each call that spent some of it (full arc run 2026-12-28, #61). GAME STATE
// says it once, as the turn opens; after two swings the count was given only
// while it stood above nothing, so the narration offered "one more swing" to a
// hero with none, and a bonus action already gone. Read before and after the
// call: a result that spent nothing carries no line.
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { pcMoveBudget } from "@/lib/battlemap/view";
import { attacksLeft, budgetApplies, describeBudget, type TurnBudget } from "@/lib/dm/action-budget";
import { classLevelFor } from "@/lib/srd/multiclass";
import { ownTurnOf } from "@/lib/dm/held-turn";
import type { SpentTurn } from "@/lib/dm/spent-offers-logic";

// `trades`: a hero whose bonus action can be one more blow (Martial Arts), so
// "one more strike" is still true while it is unspent.
export type TurnLeft = { characterId: string; name: string; called: string[]; trades: boolean; budget: TurnBudget; feet: number | null };

export function turnLeft(campaignId: string): TurnLeft | null {
  const encounter = getActiveEncounter(campaignId);
  const budget = encounter?.turnBudget;
  if (!encounter || encounter.kind === "scene" || !budget || !ownTurnOf(encounter, budget.ownerId) || !budgetApplies(budget, budget.ownerId, encounter.round)) {
    return null;
  }
  const sheet = getSheetById(budget.ownerId);
  if (!sheet) {
    return null;
  }
  const map = getBattleMapForEncounter(encounter.id);
  const token = map ? getTokenByRef(map.id, sheet.id) : null;
  const reactionUsed = budget.reactionUsed || encounter.reactionsUsed.includes(sheet.id);
  return { characterId: sheet.id, name: sheet.name, called: [...new Set([sheet.name, sheet.name.split(/\s+/)[0], `the ${sheet.class}`])], trades: classLevelFor(sheet, "monk") > 0, budget: { ...budget, reactionUsed }, feet: map && token ? pcMoveBudget(campaignId, encounter, map, sheet, token).tiles * 5 : null };
}

// The line a result carries, or null when the call spent nothing of the turn
// or the turn has passed to somebody else.
export function leftAfter(before: TurnLeft | null, after: TurnLeft | null): string | null {
  if (!after || (before && before.characterId === after.characterId && spent(before) === spent(after))) {
    return null;
  }
  const { budget, feet, name } = after;
  const gone = [
    ...(swingsOver(budget) ? ["no attack"] : []),
    ...(budget.bonusUsed && !(budget.flurryStrikes ?? 0) ? ["no bonus action"] : []),
    ...(feet !== null && feet <= 0 ? ["no movement"] : []),
  ];
  return `${name} ${describeBudget(budget)}${feet ? `, and ${feet} feet of movement` : ""}${gone.length ? `; ${gone.join(", ")} left this turn, so offer none` : ""}.`;
}

const spent = ({ budget, feet }: TurnLeft) => JSON.stringify([describeBudget(budget), attacksLeft(budget), budget.bonusUsed, feet]);

// No swing is left on this turn: the Attack action's are made or its action
// went on something else, and nothing bought or granted another.
export function swingsOver(budget: TurnBudget): boolean {
  const begun = budget.actionUsed || budget.attacksMade > 0;
  return begun && (budget.attacksMade === 0 || attacksLeft(budget) <= 0) && !(budget.flurryStrikes ?? 0) && !(budget.grantedActions ?? 0) && !(budget.extraActions ?? 0);
}

// What the narration may no longer offer (spent-offers-logic.ts).
export const spentTurn = (left: TurnLeft | null): SpentTurn => ({
  names: left?.called ?? [],
  attacks: left !== null && swingsOver(left.budget) && !(left.trades && !left.budget.bonusUsed),
  bonus: left !== null && left.budget.bonusUsed && !(left.budget.flurryStrikes ?? 0),
});
