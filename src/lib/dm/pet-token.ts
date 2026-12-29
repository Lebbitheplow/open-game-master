// A pet's own token on the board (arc run 2026-12-28, G161: Ode's imp could
// not fly out, sting a goblin twenty feet off or look around a corner, since
// it had no square and everything was measured from Ode). Maintainer ruling
// 2026-12-28, in place of D2: a familiar, a companion, a drake or a story pet
// stands on a square of its own, drawn and moved like any figure.
//
// The token follows the record on its owner's sheet and is never written by
// the doors that change that record (the casting, the dismissal, the blow
// that ends a familiar, the ride on a drake): settlePetTokens puts the board
// right after any of them (board-settle.ts). Until it has run, and for a
// drake under its rider, the pet is where its owner is
// (db/battle-maps.ts getTokenByRef).

import { footprintDistance, footprintForSize, footprintIndexes, type Footprint } from "@/lib/battlemap/footprint";
import { reachableTiles } from "@/lib/battlemap/movement";
import { petRef, petRefParts } from "@/lib/battlemap/pet-ref";
import { findSpawnTiles } from "@/lib/battlemap/tactics";
import type { BattleToken, XY } from "@/lib/battlemap/types";
import { occupiedTiles } from "@/lib/battlemap/view";
import { deleteToken, getTokenByRef, insertToken, listTokens, placeToken, setTokenHidden, setTokenMovement, type BattleMap } from "@/lib/db/battle-maps";
import { getMounts } from "@/lib/db/mounts";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { spotOf, tilesApart, tokenFootprint } from "@/lib/dm/board-reach";
import { petFlyFeet, petHeld, petOfRef, petSize } from "@/lib/dm/pet-on-board";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";
import { isConditionNamed } from "@/lib/srd/feature-names";

const aloft = (pet: SheetPet): boolean => petFlyFeet(pet) > 0 && !petHeld(pet) && !(pet.conditions ?? []).some((entry) => isConditionNamed(entry, "prone"));

// The pets of this character that stand on squares of their own: not one in
// its pocket dimension, nor a drake its owner is riding, which is the pair's
// token. One brought to 0 that is not gone lies where it fell.
function fielded(owner: CharacterSheet | null): SheetPet[] {
  if (!owner?.pets.length) {
    return [];
  }
  const ridden = getMounts(owner.campaignId)[owner.id]?.ref;
  return owner.pets.filter((pet) => !pet.pocketed && ridden !== `pet:${textKey(pet.name)}`);
}

// The nearest square a creature could walk to from its owner's side, and of
// those equally near the one farthest from any foe: called up behind its
// owner, not in front of them. A crowded or walled-in board falls back to the
// nearest free ground.
function besideOwner(map: BattleMap, tokens: BattleToken[], owner: BattleToken, footprint: Footprint, flying: boolean): XY | null {
  const occupied = occupiedTiles(map, tokens, null, tokenFootprint);
  const wide = tokenFootprint(owner);
  const open = occupiedTiles(map, tokens, owner, tokenFootprint);
  const foes = tokens.filter((token) => token.kind === "enemy").map(spotOf);
  const costs = reachableTiles(map.terrain, map.width, map.height, open, owner, Math.max(map.width, map.height) * 2, footprint, flying, footprint > 1 ? { squeeze: false } : false);
  let best: { at: XY; cost: number; clear: number } | null = null;
  for (const [index, cost] of costs) {
    const at = { x: index % map.width, y: Math.floor(index / map.width) };
    if (footprintDistance(at, footprint, owner, wide) < 1 || footprintIndexes(map.width, at, footprint).some((square) => occupied.has(square))) {
      continue;
    }
    const near = footprintDistance(at, footprint, owner, wide) * 100 + cost;
    const clear = Math.min(...foes.map((foe) => footprintDistance(at, footprint, foe, foe.footprint ?? 1)), 99);
    if (!best || near < best.cost || (near === best.cost && clear > best.clear)) {
      best = { at, cost: near, clear };
    }
  }
  return best?.at ?? findSpawnTiles(map.terrain, map.width, map.height, occupied, 1, [owner], [], [footprint])[0] ?? null;
}

// Marks whether the pet keeps a place of its own (sent ahead, left on guard)
// or stays at its owner's heel. Written without a card or a sound: it is the
// board's own note.
export function markAway(ownerId: string, petName: string, away: boolean) {
  const owner = getSheetById(ownerId);
  const pet = owner?.pets.find((entry) => entry.name === petName);
  if (!owner || !pet || Boolean(pet.away) === away) {
    return;
  }
  patchSheet(ownerId, {
    pets: owner.pets.map((entry) => {
      const { away: _was, ...rest } = entry;
      void _was;
      return entry === pet && away ? { ...rest, away: true } : entry === pet ? rest : entry;
    }),
  });
}

// The board's pet tokens made to say what the sheets say. Returns whether
// anything on the board changed.
export function settlePetTokens(map: BattleMap): boolean {
  let tokens = listTokens(map.id);
  const owners = tokens.flatMap((token) => {
    const sheet = token.kind === "pc" ? getSheetById(token.refId) : null;
    return sheet?.pets.length ? [{ token, sheet }] : [];
  });
  const wanted = new Map(owners.flatMap(({ token, sheet }) => fielded(sheet).map((pet) => [petRef(sheet.id, pet.name), { owner: token, sheet, pet }] as const)));
  let changed = false;
  for (const token of tokens) {
    if (petRefParts(token.refId) && !wanted.has(token.refId)) {
      deleteToken(token.id);
      changed = true;
    }
  }
  tokens = changed ? listTokens(map.id) : tokens;
  for (const [refId, { owner, sheet, pet }] of wanted) {
    const flies = aloft(pet);
    let token = tokens.find((entry) => entry.refId === refId) ?? null;
    if (!token) {
      const at = besideOwner(map, tokens, owner, footprintForSize(petSize(pet)), flies);
      if (!at) {
        continue;
      }
      token = insertToken({ mapId: map.id, campaignId: map.campaignId, kind: "npc", refId, name: pet.name, x: at.x, y: at.y, hidden: owner.hidden });
      tokens = [...tokens, token];
      markAway(sheet.id, pet.name, false);
      changed = true;
    }
    if (token.hidden !== owner.hidden) {
      setTokenHidden(token.id, owner.hidden);
      changed = true;
    }
    if (token.movement !== (flies ? "fly" : "walk")) {
      setTokenMovement(token.id, flies ? "fly" : "walk");
      changed = true;
    }
  }
  return changed;
}

// A figure the GM set down by hand, before what follows from it: a pet put
// away from its owner stays where it was put, and one at the heel of a
// character lifted across the board is set down beside them again.
export function placedByHand(map: BattleMap, token: BattleToken) {
  const own = petOfRef(token.refId);
  const leader = own ? getTokenByRef(map.id, own.owner.id) : null;
  if (own && leader) {
    markAway(own.owner.id, own.pet.name, tilesApart(token, leader) > 1);
    return;
  }
  for (const pet of token.kind === "pc" ? fielded(getSheetById(token.refId)) : []) {
    const tokens = listTokens(map.id);
    const standing = tokens.find((entry) => entry.refId === petRef(token.refId, pet.name));
    const at = standing && !pet.away && !petHeld(pet) && tilesApart(standing, token) !== 1 ? besideOwner(map, tokens.filter((entry) => entry !== standing), token, footprintForSize(petSize(pet)), aloft(pet)) : null;
    if (standing && at) {
      placeToken(standing.id, at.x, at.y);
    }
  }
}
