// The turn of a leader whose side has broken, when nobody plays it (issue
// 1501, step 3): "rally is also the fallback for a leader whose side has
// broken". The backstop for a turn the storyteller skipped
// (encounter-tools.ts) and the console's "run the monsters" helper
// (delegate.ts) both come here once they know its own nerve held
// (morale-turn.ts), before they would swing for it.
//
// It rallies through the same take_action the storyteller would call, so
// every gate that call meets is met here: its turn, its action, Command's
// word on it.
//
// Imports an enemy's take_action, so neither it nor rally.ts may import
// this.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, getEnemy, type EncounterEnemy } from "@/lib/db/encounters";
import { handleEnemyTakeAction } from "@/lib/dm/enemy-actions";
import { rallyOpen } from "@/lib/dm/rally";
import { partyKnowsLeader } from "@/lib/dm/leader";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { rallyLine } from "@/lib/dm/rally-logic";
import { tableName } from "@/lib/dm/turn-lines-logic";

// The line for the table, or null when it has nobody to rally: it is not
// its side's leader, no broken creature would hear it, or each of them has
// been rallied once already. Its turn then goes on to its attack as any
// other creature's would, and so does one whose rally the rules refuse.
export function rallyTurn(campaign: Campaign, turn: DmTurn, stale: EncounterEnemy): string | null {
  const enemy = getEnemy(stale.id) ?? stale;
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return null;
  }
  // Asked first, and of the leader alone whoever called for the turn: the
  // server playing a creature is not a person naming an officer.
  const plan = rallyOpen(campaign, { actor: "ai" }, encounter, enemy);
  if (!plan.ok) {
    return null;
  }
  const done = handleEnemyTakeAction(campaign, turn, { enemyId: enemy.id, action: "rally" });
  if (typeof done.error === "string") {
    return null;
  }
  // Who turned back is read off the rows the call wrote. The table is told of
  // nobody the GM keeps off its board: a caller there is "someone unseen",
  // and one that heard it there is left out.
  const unseen = hiddenNow(encounter.id);
  const rolled = plan.rollers.flatMap((id) => {
    const row = getEnemy(id);
    return row && !unseen.has(id) ? [{ name: row.displayName, total: null, back: row.broken !== true }] : [];
  });
  // Nor of who leads, where no hero caught the call (leader.ts noticeRally,
  // which the take_action above has just asked): the table hears a voice.
  const caller = unseen.has(enemy.id) || partyKnowsLeader(encounter, enemy.id) ? tableName(enemy.displayName, unseen.has(enemy.id)) : null;
  return rallyLine(caller, rolled);
}
