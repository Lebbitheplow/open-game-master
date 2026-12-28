// The leader's square as a fight opens (issue 1501, step 5; the rule is
// src/lib/dm/leader-stand-logic.ts). Reads only.

import { normalizeCreatureType } from "@/lib/bestiary/creature-type";
import { enemyFootprint } from "@/lib/battlemap/footprint";
import { listEnemies, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { foeRows } from "@/lib/dm/combatant";
import { leaderOf } from "@/lib/dm/morale-logic";
import { leaderStands, standLeader } from "@/lib/dm/leader-stand-logic";

type XY = { x: number; y: number };

// The enemies' opening squares with their leader in front of them or behind.
// `tokened`: the enemies that get a token, in the order of `spots`. The
// leader is morale's (the whole side as fielded, combatant.ts foeRows), so
// the creature that stands back is the one whose fall breaks the rest. A
// leader with no token of its own (a mount under its rider) is not moved,
// and neither is its rider. `sized`: the squares were picked for each body's
// size (a building's yard, battlemap/building.ts), so the leader trades only
// with one of its own size; on open ground a square is picked for no body in
// particular and any of its side will do.
export function leaderStoodSpots<Spot extends XY>(
  encounter: Pick<Encounter, "id" | "sides">,
  tokened: readonly EncounterEnemy[],
  spots: readonly Spot[],
  party: readonly XY[],
  sized: boolean,
): Spot[] {
  const side = foeRows(encounter, listEnemies(encounter.id));
  const leaderId = leaderOf(side.map((enemy) => ({ id: enemy.id, cr: enemy.cr })));
  const leaderIndex = leaderId ? tokened.findIndex((enemy) => enemy.id === leaderId) : -1;
  if (leaderIndex < 0) {
    return [...spots];
  }
  const leader = tokened[leaderIndex];
  const led = new Set(side.map((enemy) => enemy.id));
  const space = enemyFootprint(leader);
  return standLeader(
    spots,
    leaderIndex,
    leaderStands({ kind: normalizeCreatureType(leader.stats.type) }),
    party,
    tokened.map((enemy) => led.has(enemy.id) && (!sized || enemyFootprint(enemy) === space)),
  );
}
