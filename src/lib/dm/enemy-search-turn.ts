// The turn of an enemy whose foes have all hidden from it, when nobody plays
// it: it looks for them (enemy-search.ts), where it used to stand still until
// the hiding ran out. The backstop for a turn the storyteller skipped
// (encounter-tools.ts) and the console's "run the monsters" (delegate.ts)
// both come here with nobody left for it to aim at.
//
// Through the same take_action the storyteller would call, so its turn, its
// action and Command's word are asked about there. That module imports
// enemy-search, so neither may import this.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, getEnemy, type EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { handleEnemyTakeAction } from "@/lib/dm/enemy-actions";
import { isHiding, searchLine } from "@/lib/dm/enemy-found-logic";
import { unfoundHeroes } from "@/lib/dm/enemy-search";

// The line for the table, or null when nobody is hidden from it or its turn
// allows no action. `name`: how the table knows it ("someone unseen").
export function searchTurn(campaign: Campaign, turn: DmTurn, stale: EncounterEnemy, name: string): string | null {
  const enemy = getEnemy(stale.id) ?? stale;
  const encounter = getActiveEncounter(campaign.id);
  const hiders = encounter ? unfoundHeroes(campaign, encounter, enemy) : [];
  if (!hiders.length) {
    return null;
  }
  const done = handleEnemyTakeAction(campaign, turn, { enemyId: enemy.id, action: "search" });
  if (typeof done.error === "string") {
    return null;
  }
  // Who was found is read off the sheets the call wrote.
  return searchLine(name, hiders.filter((sheet) => !isHiding((getSheetById(sheet.id) ?? sheet).conditions)).map((sheet) => sheet.name));
}
