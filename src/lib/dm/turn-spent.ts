// Whether a player character's whole turn is used: the action, the bonus
// action and the movement, with no roll of theirs still open. Such a turn
// ends on its own, as their End Turn would end it (the maintainer's ruling,
// 2026-12-08): the GM's end_turn is taken for it, the narration ends it after
// the reply, and the walk that spends its last foot ends it on the board.
//
// Movement is counted only on the battle map. Off the board nothing measures
// it, so a turn there stays open until its player ends it.
import { actionsAllSpent, budgetApplies } from "@/lib/dm/action-budget";
import { ownTurnOf } from "@/lib/dm/held-turn";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { listOpenPendingRolls } from "@/lib/db/dm-turns";
import { getSheetById } from "@/lib/db/sheets";
import { pcMoveBudget } from "@/lib/battlemap/view";

export function turnAllSpent(campaignId: string, characterId: string): boolean {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter || encounter.kind === "scene" || !ownTurnOf(encounter, characterId)) {
    return false;
  }
  const budget = encounter.turnBudget;
  if (!budgetApplies(budget, characterId, encounter.round) || !actionsAllSpent(budget)) {
    return false;
  }
  // A roll still with its player (an attack's d20, a save) is part of the
  // turn: ended under it, the roll would land on nobody's turn.
  if (listOpenPendingRolls(campaignId).some((roll) => roll.characterId === characterId)) {
    return false;
  }
  const sheet = getSheetById(characterId);
  const map = getBattleMapForEncounter(encounter.id);
  const token = sheet && map ? getTokenByRef(map.id, characterId) : null;
  if (!sheet || !map || !token) {
    return false;
  }
  return pcMoveBudget(campaignId, encounter, map, sheet, token).tiles <= 0;
}
