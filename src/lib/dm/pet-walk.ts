// How a pet moves on the board (its token: pet-token.ts). Three ways:
//
//   - at heel: a pet its owner has not sent anywhere follows them, on their
//     turn, at its own speed (callToHeel, run by board-settle.ts after every
//     call and every walk). So a table that never thinks of the familiar still
//     has it where it belongs.
//   - sent: move_token by its name, or its player tapping it and a square
//     (movePet). It then keeps that place until it is moved back beside them.
//   - to strike or to help: it closes on the creature first, with the
//     movement it has left (petCloses).
//
// Every one of them is the creature's own walk, on its own feet or wings: its
// speed for the turn, walls and other creatures in the way, the opportunity
// attacks it draws (opportunity-pets.ts) and the areas it enters
// (zone-triggers.ts). A pet has no turn in the order; it moves on its owner's.

import { footprintDistance } from "@/lib/battlemap/footprint";
import { hasLineOfSightBetween } from "@/lib/battlemap/los";
import { findPath, reachableTiles, walkPathWithBudget } from "@/lib/battlemap/movement";
import { isPetToken, petRef } from "@/lib/battlemap/pet-ref";
import { tileIndex, type BattleToken, type XY } from "@/lib/battlemap/types";
import { getBattleMapForEncounter, getToken, getTokenByRef, listTokens, moveToken, type BattleMap } from "@/lib/db/battle-maps";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveBoard, type Encounter } from "@/lib/db/encounters";
import { getSheetById, listSheets, patchSheet } from "@/lib/db/sheets";
import { spaceOf, spotOf, tilesApart, tokenFootprint } from "@/lib/dm/board-reach";
import { tokenSides } from "@/lib/dm/combatant";
import { removeConditions, type ConditionMeta, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { awayFromFear, fearSourcesAt } from "@/lib/dm/enemy-approach";
import { heldTurnRefusal, ownTurnOf } from "@/lib/dm/held-turn";
import { notePetRun } from "@/lib/dm/mt-fb-charge";
import { strikePetOnWalk } from "@/lib/dm/opportunity-pets";
import { petHeld, petOfRef, petSize } from "@/lib/dm/pet-on-board";
import { petTilesLeft, petTurnTiles, liesProne, waysOf, type PetWays, type PetWalker } from "@/lib/dm/pet-reach";
import { markAway } from "@/lib/dm/pet-token";
import { distancesFrom, stillAt } from "@/lib/dm/token-rules";
import type { ToolError, ToolResult } from "@/lib/dm/tool-errors";
import { petZonesAfterMove } from "@/lib/dm/zone-triggers";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";

type Step = { at: XY; reached: boolean; feet: number; notes: string[]; gone: boolean };

// Along `path` as far as `budget` squares carry it. What strikes it on the
// way is rolled before it moves on, and one that ends it ends the walk there.
function walk(walker: PetWalker, ways: PetWays, path: XY[], budget: number): Step | null {
  const { campaign, encounter, map, owner, pet, token } = walker;
  const scene = encounter.kind === "scene";
  const from = { x: token.x, y: token.y };
  const feared = scene ? [] : fearSourcesAt(map.id, pet.conditions ?? [], (pet.conditionMeta ?? {}) as Record<string, ConditionMeta>);
  const steps = awayFromFear(from, path, feared);
  const went = walkPathWithBudget(map.terrain, map.width, steps, budget, ways.traits, from, ways.footprint > 1 ? { height: map.height, occupied: ways.occupied, footprint: ways.footprint } : undefined);
  if (!went.at) {
    return null;
  }
  const last = steps.findIndex((step) => step.x === went.at?.x && step.y === went.at?.y);
  const walked = steps.slice(0, last + 1);
  let stood = 0;
  if (liesProne(pet)) {
    stood = scene ? 0 : Math.floor(petTurnTiles(pet, token) / 2);
    const cleared = removeConditions(pet.conditions ?? [], (pet.conditionMeta ?? {}) as ConditionMetaMap, ["prone"]);
    const updated = patchSheet(owner.id, { pets: owner.pets.map((entry) => (entry === pet ? { ...entry, conditions: cleared.conditions, conditionMeta: cleared.meta } : entry)) });
    if (updated) {
      publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
    }
  }
  if (!scene && ownTurnOf(encounter, owner.id)) {
    notePetRun(getActiveBoard(campaign.id) ?? encounter, getSheetById(owner.id) ?? owner, token.refId, from);
  }
  const struck = scene ? { notes: [], stoppedAt: null } : strikePetOnWalk(campaign, owner.id, pet.name, [from, ...walked]);
  const at = struck.stoppedAt ?? went.at;
  const spent = went.spent + stood;
  const done = struck.stoppedAt ? walked.slice(0, walked.findIndex((step) => step.x === at.x && step.y === at.y) + 1) : walked;
  if (getToken(token.id)) {
    moveToken(token.id, at.x, at.y, scene ? 0 : token.movedThisRound + spent, token.movement === "walk" ? [from, ...done] : undefined);
  }
  publishEphemeral(campaign.id, "battle_map_updated", {});
  const zones = struck.stoppedAt || scene ? [] : petZonesAfterMove(campaign, encounter.id, owner.id, pet.name, from, done);
  const now = getToken(token.id);
  return {
    at: now ? { x: now.x, y: now.y } : at,
    reached: went.reachedEnd && !struck.stoppedAt,
    feet: spent * 5,
    notes: [...struck.notes, ...zones],
    gone: !(petOfRef(token.refId)?.pet.hp ?? 0),
  };
}

const findWay = (map: BattleMap, ways: PetWays, from: XY, to: XY) =>
  findPath(map.terrain, map.width, map.height, ways.occupied, from, to, ways.footprint, ways.flying, ways.traits);

// Of the squares it could ever walk to, the cheapest that `fits`, and of
// equal ones the farthest from any foe.
function nearestWhere(walker: Omit<PetWalker, "campaign">, ways: PetWays, fits: (at: XY) => boolean): { at: XY; cost: number } | null {
  const { map, token } = walker;
  const side = tokenSides(walker.encounter);
  const foes = listTokens(map.id).filter((entry) => entry.kind !== "prop" && side(entry) !== side(token)).map(spotOf);
  const costs = reachableTiles(map.terrain, map.width, map.height, ways.occupied, token, map.width * map.height * 4, ways.footprint, ways.flying, ways.traits);
  let best: { at: XY; cost: number; clear: number } | null = null;
  for (const [index, cost] of costs) {
    if (best && cost > best.cost) {
      continue;
    }
    const at = { x: index % map.width, y: Math.floor(index / map.width) };
    if (!fits(at)) {
      continue;
    }
    const clear = Math.min(...foes.map((foe) => footprintDistance(at, ways.footprint, foe, foe.footprint ?? 1)), 99);
    if (!best || cost < best.cost || clear > best.clear) {
      best = { at, cost, clear };
    }
  }
  return best;
}

// The pets that go with their owners, brought beside them. A Tiny creature
// whose own legs are too slow is carried along: nobody leaves a toad behind.
// `moved` is where each stood, for a walk its player takes back (move-undo.ts).
export function callToHeel(campaign: Campaign): { notes: string[]; moved: Array<{ tokenId: string; from: XY; movedThisRound: number }> } {
  const notes: string[] = [];
  const moved: Array<{ tokenId: string; from: XY; movedThisRound: number }> = [];
  const encounter = getActiveBoard(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  if (!encounter || !map) {
    return { notes, moved };
  }
  const scene = encounter.kind === "scene";
  for (const { id: tokenId, refId } of listTokens(map.id).filter(isPetToken)) {
    const token = getToken(tokenId);
    const found = petOfRef(refId);
    const leader = found ? getTokenByRef(map.id, found.owner.id) : null;
    if (!token || !found || !leader || petHeld(found.pet)) {
      continue;
    }
    const apart = tilesApart(token, leader);
    // Its owner has come back to it, or the walk that sent it off was taken
    // back: it is at their heel again.
    if (found.pet.away && apart > 1) {
      continue;
    }
    markAway(found.owner.id, found.pet.name, false);
    // Underfoot where its owner has just stepped, it makes way whoever's turn it is.
    if (apart === 1 || (apart > 1 && !scene && !(encounter.orderReady && ownTurnOf(encounter, found.owner.id)))) {
      continue;
    }
    const walker: PetWalker = { campaign, encounter, map, owner: found.owner, pet: found.pet, token };
    const ways = waysOf(walker);
    const space = tokenFootprint(leader);
    const to = nearestWhere(walker, ways, (at) => footprintDistance(at, ways.footprint, leader, space) === 1);
    const path = to ? findWay(map, ways, token, to.at) : null;
    if (!to || !path?.length) {
      continue;
    }
    const budget = apart < 1 || petSize(found.pet) === "tiny" ? Number.MAX_SAFE_INTEGER : petTilesLeft(encounter, found.pet, token);
    const step = walk(walker, ways, path, budget);
    if (step) {
      moved.push({ tokenId, from: { x: token.x, y: token.y }, movedThisRound: token.movedThisRound });
      notes.push(...step.notes);
    }
  }
  return { notes, moved };
}

// The pet on this board a call or a tap names: by its token, its name, or its
// form when only one of them is of that form.
function petNamed(map: BattleMap, wanted: string): BattleToken | null {
  const pets = listTokens(map.id).filter(isPetToken);
  const key = textKey(wanted);
  const named = pets.find((token) => token.id === wanted || token.refId === wanted) ?? pets.find((token) => textKey(token.name) === key);
  const formed = named ? [] : pets.filter((token) => textKey(petOfRef(token.refId)?.pet.form ?? "") === key);
  return named ?? (formed.length === 1 ? formed[0] : null);
}

// move_token on a pet: null when the name is no pet's here, so the door's own
// resolution runs. `forced` is a push, a carry or the GM's own hand: no speed,
// nothing drawn, and the pet comes back to heel on its owner's turn.
export function movePet(campaign: Campaign, encounter: Encounter, map: BattleMap, args: { token: string; x: number; y: number; forced?: boolean }): ToolResult | null {
  const token = petNamed(map, args.token.trim());
  const found = token ? petOfRef(token.refId) : null;
  if (!token || !found) {
    return null;
  }
  // A character or a foe called the same is the one meant.
  const { owner, pet } = found;
  if (args.token.trim() !== token.id && args.token.trim() !== token.refId && listSheets(campaign.id).some((sheet) => sheet.id === args.token.trim() || textKey(sheet.name) === textKey(args.token))) {
    return null;
  }
  if (args.x < 0 || args.y < 0 || args.x >= map.width || args.y >= map.height) {
    return { error: `(${args.x},${args.y}) is outside the ${map.width}x${map.height} map.`, retry: true };
  }
  const walker: PetWalker = { campaign, encounter, map, owner, pet, token };
  const ways = waysOf(walker);
  const to = { x: args.x, y: args.y };
  if (ways.occupied.has(tileIndex(map.width, to.x, to.y))) {
    return { error: `(${to.x},${to.y}) is occupied by another combatant.`, retry: true };
  }
  const path = findWay(map, ways, token, to);
  if (!path) {
    return { error: `No path to (${to.x},${to.y}); walls block the way.`, retry: true };
  }
  if (args.forced) {
    moveToken(token.id, to.x, to.y, token.movedThisRound);
    publishEphemeral(campaign.id, "battle_map_updated", {});
    return { ok: true, name: pet.name, at: `(${to.x},${to.y})`, ...distancesFrom(listTokens(map.id), token, to) };
  }
  if (encounter.kind !== "scene") {
    const held = heldTurnRefusal(encounter, owner);
    if (held) {
      return held;
    }
    if (!ownTurnOf(encounter, owner.id)) {
      return { error: `${pet.name} moves on ${owner.name}'s turn. Pass forced:true only when something pushes, drags or carries it. Nothing was moved.`, refused: "rules" };
    }
  }
  if (petHeld(pet)) {
    return { error: `${pet.name} cannot move: ${pet.hp <= 0 ? "it is down" : `it is ${(pet.conditions ?? []).join(", ")}`}.`, refused: "rules" };
  }
  const left = petTilesLeft(encounter, pet, token);
  const step = walk(walker, ways, path, left);
  if (!step) {
    return { error: `${pet.name} has ${left * 5} feet of movement left this turn, and cannot get nearer to (${to.x},${to.y}).${stillAt(listTokens(map.id), token)}`, refused: "rules" };
  }
  return { ok: true, name: pet.name, ...stands(walker, step), ...(step.reached || step.gone ? {} : { note: `Speed limited the move: ${pet.name} stopped at (${step.at.x},${step.at.y}).` }) };
}

// Where a pet stands after its own walk, and whether it now keeps that place.
function stands(walker: PetWalker, step: Step): Record<string, unknown> {
  const { map, owner, pet, token, encounter } = walker;
  const now = getToken(token.id);
  const leader = getTokenByRef(map.id, owner.id);
  if (step.gone || !now) {
    return { at: `(${step.at.x},${step.at.y})`, ...(step.notes.length ? { onTheWay: step.notes } : {}) };
  }
  markAway(owner.id, pet.name, Boolean(leader && tilesApart(now, leader) > 1));
  return {
    at: `(${now.x},${now.y})`,
    ...(encounter.kind === "scene" ? {} : { movementLeft: `${petTilesLeft(encounter, petOfRef(token.refId)?.pet ?? pet, now) * 5} ft` }),
    ...distancesFrom(listTokens(map.id), now, now),
    ...(step.notes.length ? { onTheWay: step.notes } : {}),
  };
}

// The pet brought within `feet` of a creature it is to bite or distract. Null
// when it stands there already, or nothing is measured (no board, a creature
// with no token, a drake under its rider). A refusal costs nothing.
// `clear`: no wall between them even side by side, as Help asks of a helper
// (combat-actions.ts); a bite toe to toe meets none (attack-spatial.ts).
export function petCloses(
  campaign: Campaign,
  encounter: Encounter,
  owner: CharacterSheet,
  pet: SheetPet,
  target: { id: string; name: string },
  feet: number,
  doing: string,
  clear = false,
): ToolError | { moved: string; gone: boolean } | null {
  const map = getBattleMapForEncounter(encounter.id);
  const token = map ? getTokenByRef(map.id, petRef(owner.id, pet.name)) : null;
  const foe = map ? getTokenByRef(map.id, target.id) : null;
  if (!map || !token || !foe) {
    return null;
  }
  const reach = Math.max(1, Math.floor(feet / 5));
  const apart = tilesApart(token, foe);
  const sees = (at: XY) => hasLineOfSightBetween(map.terrain, map.width, spaceOf({ ...token, ...at }), spaceOf(foe));
  const toe = clear ? 0 : 1;
  if (apart <= reach && (apart <= toe || sees(token))) {
    return null;
  }
  const own = isPetToken(token);
  const why = apart <= reach
    ? `A wall stands between ${target.name} and ${pet.name}, and its ${doing} does not reach through it`
    : `${target.name} is ${apart * 5} feet from ${pet.name}, and its ${doing} reaches ${feet} feet`;
  if (!own) {
    return { error: `${why}. ${pet.name} carries ${owner.name}: move them closer first. Nothing was spent.`, refused: "rules" };
  }
  const walker: PetWalker = { campaign, encounter, map, owner, pet, token };
  const ways = waysOf(walker);
  const space = tokenFootprint(foe);
  const to = nearestWhere(walker, ways, (at) => {
    const distance = footprintDistance(at, ways.footprint, foe, space);
    return distance >= 1 && distance <= reach && (distance <= toe || sees(at));
  });
  const left = petTilesLeft(encounter, pet, token);
  if (!to || to.cost > left || !ownTurnOf(encounter, owner.id)) {
    return { error: `${why}${to ? `, ${to.cost * 5} feet of movement away with ${left * 5} left this turn` : ", with no way to it"}. Send it closer with move_token, or choose another target. Nothing was spent.`, refused: "rules" };
  }
  const path = findWay(map, ways, token, to.at);
  const step = path?.length ? walk(walker, ways, path, left) : null;
  if (!step) {
    return { error: `${why}. Nothing was spent.`, refused: "rules" };
  }
  stands(walker, step);
  const way = token.movement === "fly" ? "flies" : "moves";
  return { moved: [`${pet.name} ${way} to (${step.at.x},${step.at.y})`, ...step.notes].join(". "), gone: step.gone };
}
