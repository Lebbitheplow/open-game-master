// The leader's square as a fight opens (issue 1501, step 5; the rule is
// src/lib/dm/leader-stand-logic.ts).

import { normalizeCreatureType } from "@/lib/bestiary/creature-type";
import { enemyFootprint, footprintIndexes, spaceRefusal } from "@/lib/battlemap/footprint";
import { listTokens, placeToken, type BattleMap } from "@/lib/db/battle-maps";
import { listEnemies, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { foeRows } from "@/lib/dm/combatant";
import { sideLeadWays } from "@/lib/dm/lead-ways";
import { leaderOf } from "@/lib/dm/morale-logic";
import { leaderStands, standLeader, tilesToParty } from "@/lib/dm/leader-stand-logic";
import { seatNear } from "@/lib/dm/mount-space";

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
// leader included. Every body is measured whole (leader-stand-logic.ts
// tilesToParty), and the two trade only where each has room (`comes`). True
// when they traded.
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
  const party = tokens.filter((token) => token.kind === "pc");
  const size = enemyFootprint(leader);
  const spaceOf = (token: { x: number; y: number }, enemy: EncounterEnemy) => footprintIndexes(map.width, token, enemyFootprint(enemy));
  // Where the leader would stand if it traded with this one, null when the
  // two cannot trade. One of its own size gives it its square. One of
  // another size gives it its distance: the leader's body is set down as far
  // from the party as that one's stood, on the nearest ground that holds it
  // (mount-space.ts seatNear), since a big leader set on a small one's
  // square reaches a square nearer on the side its body lies and the side
  // would open nearer than the story told. The other takes the leader's
  // corner, which is never nearer than the leader's body was.
  const comes = ({ token, enemy }: (typeof held)[number]): { x: number; y: number } | null => {
    if (enemyFootprint(enemy) === size) {
      return { x: token.x, y: token.y };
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
    if (spaceRefusal(map, others, own.token, enemyFootprint(enemy))) {
      return null;
    }
    const told = tilesToParty(token, party, enemyFootprint(enemy));
    const spot = seatNear(map, token, size, new Set([...others, ...spaceOf(own.token, enemy)]), party, told);
    return tilesToParty(spot, party, size) === told && !spaceRefusal(map, new Set([...others, ...spaceOf(own.token, enemy)]), spot, size) ? spot : null;
  };
  const spots = held.map(({ token }) => ({ x: token.x, y: token.y }));
  const trade = held.map((entry, index) => (index === at || fixed.has(entry.enemy.id) ? null : comes(entry)));
  const placed = standLeader(
    spots,
    at,
    sideLeadWays(encounter, [...side.values()]).stands ?? leaderStands({ kind: normalizeCreatureType(leader.stats.type) }),
    party,
    trade.map((spot) => spot !== null),
    held.map((entry) => enemyFootprint(entry.enemy)),
  );
  // The one that took the leader's corner is the one it traded with, and the
  // leader stands where that trade sets it.
  const other = placed.findIndex((spot, index) => index !== at && (spot.x !== spots[index].x || spot.y !== spots[index].y));
  const stands = other >= 0 ? trade[other] : null;
  if (stands) {
    placed[at] = stands;
  }
  const moved = held.filter((_, index) => placed[index].x !== spots[index].x || placed[index].y !== spots[index].y);
  held.forEach(({ token }, index) => {
    if (moved.some((entry) => entry.token.id === token.id)) {
      placeToken(token.id, placed[index].x, placed[index].y);
    }
  });
  return moved.length > 0;
}
