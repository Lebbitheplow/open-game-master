// The room a mount needs on the board (issue 1055): the database half of
// mount-space-logic.ts. Asked before a mount is taken, so a refusal spends
// nothing, and applied once the mount is on record. A character who grows
// into a larger form takes room the same way (makeRoom).

import { footprintForSize, footprintIndexes, spaceRefusal, type Footprint } from "@/lib/battlemap/footprint";
import { nearestStand } from "@/lib/battlemap/ground-change";
import { forgetMoves } from "@/lib/battlemap/move-undo";
import type { BattleToken, XY } from "@/lib/battlemap/types";
import { footprintLookup, occupiedTiles } from "@/lib/battlemap/view";
import { getBattleMap, getBattleMapForEncounter, getTokenByRef, listTokens, placeToken, type BattleMap } from "@/lib/db/battle-maps";
import { getActiveBoard, listEnemies } from "@/lib/db/encounters";
import { tilesToParty } from "@/lib/dm/leader-stand-logic";
import { mountingAnchor, noRoomToMount, seatRiders } from "@/lib/dm/mount-space-logic";
import { settlePetTokens } from "@/lib/dm/pet-token";
import type { ToolError } from "@/lib/dm/tool-errors";
import { publishEphemeral } from "@/lib/events";

export type MountSpace = { encounterId: string; token: BattleToken; at: XY; footprint: Footprint };

// The space the pair will take, null when nothing on a board changes (no
// board, the rider not on it, a mount of one square), or the refusal when
// the mount has no room. `steedId` is the mount's own sheet when it stands
// on the board: its square is free for the pair, since it is the pair.
export function spaceToMount(
  campaignId: string,
  rider: { id: string; name: string },
  mount: { name: string; size: string },
  steedId?: string,
): MountSpace | ToolError | null {
  const footprint = footprintForSize(mount.size);
  const encounter = footprint > 1 ? getActiveBoard(campaignId) : null;
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, rider.id) : null;
  if (!encounter || !map || !token) {
    return null;
  }
  const others = listTokens(map.id).filter((entry) => entry.refId !== steedId);
  const occupied = occupiedTiles(map, others, token, footprintLookup(new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]))));
  const at = mountingAnchor({ terrain: map.terrain, width: map.width, height: map.height, occupied, flying: token.movement === "fly" }, token, footprint);
  return at ? { encounterId: encounter.id, token, at, footprint } : { error: noRoomToMount(rider.name, mount.name, mount.size, footprint), refused: "rules" };
}

// The pair takes its space: the token moves only when the rider's own square
// could not be the space's corner. A walk kept for Undo is forgotten either
// way, since taking it back would set four squares down where one stood.
export function takeMountSpace(space: MountSpace) {
  forgetMoves(space.encounterId);
  if (space.at.x !== space.token.x || space.at.y !== space.token.y) {
    placeToken(space.token.id, space.at.x, space.at.y);
  }
}

// A character has just grown (Wild Shape into a bear, Polymorph into a giant
// ape): their one square becomes the form's space. It still covers the square
// they stand on where it can, as a rider's does, and is the nearest clear
// ground where it cannot. With no such ground on the whole board they stay
// where they are: the rules name no form refused for want of room.
export function makeRoom(campaignId: string, sheetId: string) {
  const encounter = getActiveBoard(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, sheetId) : null;
  const footprintOf = footprintLookup(new Map(listEnemies(encounter?.id ?? "").map((enemy) => [enemy.id, enemy])));
  const footprint = token ? footprintOf(token) : 1;
  if (!encounter || !map || !token || footprint === 1) {
    return;
  }
  const occupied = occupiedTiles(map, listTokens(map.id), token, footprintOf);
  const at =
    mountingAnchor({ terrain: map.terrain, width: map.width, height: map.height, occupied, flying: token.movement === "fly" }, token, footprint) ??
    nearestStand(map.terrain, map.width, map.height, token, footprint, occupied);
  if (at) {
    takeMountSpace({ encounterId: encounter.id, token, at, footprint });
  }
  publishEphemeral(campaignId, "battle_map_updated", {});
}

// A board has just been set, or a character has just been set on one: each
// was given a square, and anyone who fills more (on a Large mount, in a Large
// form, a summoned horse) needs four. They take the nearest space that holds
// them (mount-space-logic.ts seatRiders).
export function seatMountedParty(mapId: string) {
  const map = getBattleMap(mapId);
  if (!map) {
    return;
  }
  const tokens = listTokens(mapId);
  const footprint = footprintLookup(new Map(listEnemies(map.encounterId).map((enemy) => [enemy.id, enemy])));
  const large = new Set(tokens.filter((token) => token.kind === "pc" && footprint(token) > 1).map((token) => token.id));
  if (!large.size) {
    settlePetTokens(map);
    return;
  }
  const standing = tokens.map((token) => ({ id: token.id, x: token.x, y: token.y, footprint: footprint(token) }));
  for (const move of seatRiders(map.terrain, map.width, map.height, standing, large)) {
    placeToken(move.id, move.x, move.y);
  }
  // Their pets last, beside where each has ended up (pet-token.ts).
  settlePetTokens(map);
}

// How far a creature is carried from the square it was given to stand at
// exactly the distance told, in squares counted straight across the board
// (the longer of the two offsets, not a walking path). Rooms and caves leave
// a big body little ground on that line, and the only spot on it may be the
// far end of the hall.
const STEP_ASIDE_REACH = 6;

// Where a creature takes its whole space, `told` squares from the party: the
// body is set down with its nearest square exactly that far off, where it
// stands when that holds it there, and otherwise on the ground at that
// distance nearest to where it stood, within STEP_ASIDE_REACH of it: the
// side opens at the distance the story gave, with the same ones in front.
// With no such ground in reach it stands farther off on ground that is in
// reach, as little farther and as near its square as may be, so it opens a
// little behind its own before it crosses the board to keep the distance.
// Past that reach it takes the like ground wherever the board has it, and
// nearer only when the board has no other ground at all: a creature that
// steps aside never opens nearer than it was told to, so never in front of
// the one that leads its side from there. The square it was given when
// nothing holds it.
export function seatNear(map: BattleMap, at: XY, footprint: Footprint, taken: ReadonlySet<number>, party: readonly XY[], told: number): XY {
  const off = (spot: XY) => (party.length ? tilesToParty(spot, party, footprint) - told : 0);
  if (off(at) === 0 && spaceRefusal(map, taken, at, footprint) === null) {
    return at;
  }
  const apart = (a: XY, b: XY) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
  let best: { spot: XY; rank: number; cost: number } | null = null;
  for (let y = 0; y < map.height; y += 1) {
    for (let x = 0; x < map.width; x += 1) {
      const spot = { x, y };
      const by = off(spot);
      const rank = by < 0 ? 3 : apart(at, spot) > STEP_ASIDE_REACH ? 2 : by === 0 ? 0 : 1;
      const cost = apart(at, spot) + 4 * Math.abs(by);
      if (best && (rank !== best.rank ? rank > best.rank : cost >= best.cost)) {
        continue;
      }
      if (spaceRefusal(map, taken, spot, footprint) === null) {
        best = { spot, rank, cost };
      }
    }
  }
  return best?.spot ?? at;
}

// The fight's creatures on a board, each in its whole space: a board picks
// one square a creature, so a giant opened half in the rock or on top of its
// own wolves. The big ones are seated first and a smaller one under them
// steps aside (seatNear). A token is kept at one corner of its body, so what
// a token's square means depends on who put it there, and the caller says:
// - `picked`: the board has just picked every square, one a creature (a
//   fight's opening, a map drawn again with its sides formed anew). The
//   square is the distance the story gave, and the body is measured from
//   there on: a dire wolf given a square twelve off stands with its nearest
//   square twelve off, not its token's corner.
// - otherwise the tokens stand where bodies stood (a stored map or a plan
//   laid under a fight already opened). There is no distance told then, only
//   where each stands: a body keeps its own distance, so one that still fits
//   does not move, and one the new ground pushed out stands as far off as it
//   was. This is the reading when nothing is said, since the other one, on
//   a board seated before, sets every big body back by what its corner lies
//   behind it, again on each call.
// `fixed`: those a prepared fight stands on a square of their own, seated
// before the rest and kept there when the square holds them. A side with
// nobody bigger than its square is left as it was laid. True when any moved.
export function seatBigFoes(mapId: string, { fixed = new Set(), picked = false }: { fixed?: ReadonlySet<string>; picked?: boolean } = {}): boolean {
  const map = getBattleMap(mapId);
  if (!map) {
    return false;
  }
  const footprint = footprintLookup(new Map(listEnemies(map.encounterId).map((enemy) => [enemy.id, enemy])));
  const tokens = listTokens(mapId);
  const foes = tokens.filter((token) => token.kind === "enemy");
  if (!foes.some((token) => footprint(token) > 1)) {
    return false;
  }
  let moved = false;
  const taken = occupiedTiles(map, tokens.filter((token) => token.kind !== "enemy"), null, footprint);
  const party = tokens.filter((token) => token.kind === "pc");
  const order = [...foes].sort((a, b) => Number(fixed.has(b.refId)) - Number(fixed.has(a.refId)) || footprint(b) - footprint(a));
  for (const token of order) {
    const size = footprint(token);
    const told = party.length ? tilesToParty(token, party, picked && !fixed.has(token.refId) ? 1 : size) : 0;
    const spot = seatNear(map, token, size, taken, party, told);
    if (spot.x !== token.x || spot.y !== token.y) {
      placeToken(token.id, spot.x, spot.y);
      moved = true;
    }
    for (const index of footprintIndexes(map.width, spot, size)) {
      taken.add(index);
    }
  }
  return moved;
}
