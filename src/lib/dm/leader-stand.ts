// The leader's square as a fight opens (issue 1501, step 5; the rule is
// src/lib/dm/leader-stand-logic.ts).

import { normalizeCreatureType } from "@/lib/bestiary/creature-type";
import { enemyFootprint, footprintIndexes, spaceRefusal } from "@/lib/battlemap/footprint";
import { listTokens, placeToken, type BattleMap } from "@/lib/db/battle-maps";
import { listEnemies, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { foeRows } from "@/lib/dm/combatant";
import { sideLeadWays } from "@/lib/dm/lead-ways";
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
  const leaderId = leaderOf(side.map((enemy) => ({ id: enemy.id, cr: enemy.cr, leads: enemy.leads === true })));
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
    sideLeadWays(encounter, side).stands ?? leaderStands({ kind: normalizeCreatureType(leader.stats.type) }),
    party,
    tokened.map((enemy) => led.has(enemy.id) && (!sized || enemyFootprint(enemy) === space)),
  );
}

// The same trade on a board already laid, for a prepared fight's opening
// (template-apply.ts). Its leader may be one its author named, who is marked
// only once the fight exists, and its own ground stands every token again by
// name: both came after the trade above, so a named shaman opened wherever
// it fell and a captain on a saved map in front of its own. `fixed`: the
// enemies the plan stands on a square of their own, which stay there, the
// leader included. The two trade only where each fits the other's square:
// here a square may hold a body of any size beside a wall. True when they
// traded.
export function restandLeader(encounter: Pick<Encounter, "id" | "sides">, map: BattleMap, fixed: ReadonlySet<string>): boolean {
  const side = new Map(foeRows(encounter, listEnemies(encounter.id)).map((enemy) => [enemy.id, enemy]));
  const leaderId = leaderOf([...side.values()].map((enemy) => ({ id: enemy.id, cr: enemy.cr, leads: enemy.leads === true })));
  const leader = leaderId ? side.get(leaderId) : undefined;
  if (!leader || fixed.has(leader.id)) {
    return false;
  }
  const tokens = listTokens(map.id);
  const held = tokens.flatMap((token) => {
    const enemy = token.kind === "enemy" ? side.get(token.refId) : undefined;
    return enemy ? [{ token, enemy }] : [];
  });
  const at = held.findIndex((entry) => entry.enemy.id === leader.id);
  if (at < 0) {
    return false;
  }
  const own = held[at];
  const spaceOf = (token: { x: number; y: number }, enemy: EncounterEnemy) => footprintIndexes(map.width, token, enemyFootprint(enemy));
  const fits = ({ token, enemy }: (typeof held)[number]): boolean => {
    if (enemyFootprint(enemy) === enemyFootprint(leader)) {
      return true;
    }
    const others = new Set(
      tokens.flatMap((entry) => {
        if (entry.id === token.id || entry.id === own.token.id) {
          return [];
        }
        const row = side.get(entry.refId);
        return row ? spaceOf(entry, row) : footprintIndexes(map.width, entry, 1);
      }),
    );
    return (
      !spaceRefusal(map, new Set([...others, ...spaceOf(own.token, enemy)]), token, enemyFootprint(leader)) &&
      !spaceRefusal(map, others, own.token, enemyFootprint(enemy))
    );
  };
  const spots = held.map(({ token }) => ({ x: token.x, y: token.y }));
  const placed = standLeader(
    spots,
    at,
    sideLeadWays(encounter, [...side.values()]).stands ?? leaderStands({ kind: normalizeCreatureType(leader.stats.type) }),
    tokens.filter((token) => token.kind === "pc"),
    held.map((entry) => !fixed.has(entry.enemy.id) && fits(entry)),
  );
  const moved = held.filter((_, index) => placed[index].x !== spots[index].x || placed[index].y !== spots[index].y);
  held.forEach(({ token }, index) => {
    if (moved.some((entry) => entry.token.id === token.id)) {
      placeToken(token.id, placed[index].x, placed[index].y);
    }
  });
  return moved.length > 0;
}
