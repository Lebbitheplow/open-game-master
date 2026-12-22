import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, listEnemies, orderEntryId, setEnemyMount, setEnemySlotOwed } from "@/lib/db/encounters";
import { forgetRemoval, listRemovals, updateRemoval } from "@/lib/db/fight-removals";
import type { KeptRow } from "@/lib/db/turn-rows";
import { openTurnHeldForNobody } from "@/lib/dm/encounter-tools";
import { saveFight } from "@/lib/dm/fight-removal";
import { releaseHoldsOf } from "@/lib/dm/fight-removal-holds";
import { namedInFight, ownRow, patchKeptRows, withoutCombatant } from "@/lib/dm/fight-removal-logic";

// A turn taken back puts its rows where the turn found them, and a creature
// may have been taken out of the fight since (fight-removal.ts): it stays
// out, as a character whose player has left does (departures.ts
// sweepAwayFromRestored).

// The turn's kept rows without the ones of creatures no longer in the fight.
// Written back, one would stand in it again beside its own Undo.
export function withoutTakenOut(campaignId: string, kept: KeptRow[]): KeptRow[] {
  const fight = getActiveEncounter(campaignId);
  const removals = fight ? listRemovals(fight.id) : [];
  return removals.length ? kept.filter((row) => !removals.some((removal) => ownRow(row, removal.enemyId))) : kept;
}

// After the revert (`kept`: the rows it read): the creatures taken out are
// swept from what it wrote back, and what the turn had done to one of them is
// taken back from what its Undo holds. One the turn had brought in is
// forgotten: there is no creature to put back.
export function sweepTakenOut(campaign: Campaign, kept: readonly KeptRow[]) {
  const before = getActiveEncounter(campaign.id);
  for (const removal of before ? listRemovals(before.id) : []) {
    const id = removal.enemyId;
    const own = kept.find((row) => row.table === "encounter_enemies" && row.rowId === id);
    if (own && !own.before) {
      forgetRemoval(removal.id);
    } else {
      updateRemoval(removal.id, { ...removal.snapshot, rows: patchKeptRows(removal.snapshot.rows, kept) });
    }
    releaseHoldsOf(campaign, { id, encounterId: removal.encounterId });
    for (const enemy of listEnemies(removal.encounterId)) {
      if (enemy.ridesEnemyId === id) {
        setEnemyMount(enemy.id, null);
      }
      if (enemy.ledBy === id) {
        setEnemySlotOwed(enemy.id, true);
      }
    }
    const fight = getActiveEncounter(campaign.id);
    if (!fight || !namedInFight(fight, id)) {
      continue;
    }
    const at = fight.order.findIndex((entry) => orderEntryId(entry) === id);
    const swept = withoutCombatant(fight, id);
    // The turn it held goes to the next one still there.
    if (at >= 0 && at === fight.turnIndex) {
      swept.turnIndex = at < swept.order.length ? at : 0;
    }
    saveFight(swept);
    if (fight.legendary.due?.includes(id)) {
      openTurnHeldForNobody(campaign);
    }
  }
}
