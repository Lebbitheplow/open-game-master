// How far a pet's own feet or wings carry it on the board this turn: its
// speed, what it has spent of it, the ground it can cross, whose spaces it
// passes. Read by the walk itself (pet-walk.ts) and by the board's lit
// squares (battlemap/view.ts), so a square its player was shown is never
// refused.

import { footprintForSize, type Footprint } from "@/lib/battlemap/footprint";
import { reachableTiles, speedToTiles } from "@/lib/battlemap/movement";
import { passableTiles } from "@/lib/battlemap/passage";
import type { BattleToken, MoveTraits } from "@/lib/battlemap/types";
import { occupiedTiles } from "@/lib/battlemap/view";
import { listTokens, type BattleMap } from "@/lib/db/battle-maps";
import type { Campaign } from "@/lib/db/campaigns";
import { getEnemy, type Encounter } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { tokenSides } from "@/lib/dm/combatant";
import { effectiveSpeed } from "@/lib/dm/condition-logic";
import { petFlyFeet, petHeld, petOfRef, petSize } from "@/lib/dm/pet-on-board";
import { withZoneSteps } from "@/lib/dm/zone-rules";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";
import { sheetSize } from "@/lib/srd";
import { findShapeForm } from "@/lib/srd/beast-forms";
import { isConditionNamed } from "@/lib/srd/feature-names";

export type PetWalker = { campaign: Campaign; encounter: Encounter; map: BattleMap; owner: CharacterSheet; pet: SheetPet; token: BattleToken };
// What its movement is measured from, without who gave the order.
export type PetStand = Omit<PetWalker, "campaign" | "owner">;
export type PetWays = { occupied: Set<number>; footprint: Footprint; flying: boolean; traits: MoveTraits };

export const liesProne = (pet: SheetPet) => (pet.conditions ?? []).some((entry) => isConditionNamed(entry, "prone"));

// Its speed for one turn in squares, a commanded Dash counted
// (pet-command.ts, Exceptional Training).
export function petTurnTiles(pet: SheetPet, token: BattleToken): number {
  if (petHeld(pet)) {
    return 0;
  }
  const feet = effectiveSpeed(pet.conditions ?? [], token.movement === "fly" ? petFlyFeet(pet) : pet.speed);
  return feet > 0 ? speedToTiles(feet) * ((pet.conditions ?? []).some((entry) => isConditionNamed(entry, "dashing")) ? 2 : 1) : 0;
}

// What it has left to walk this turn, getting up from prone paid for. A scene
// rations nobody's movement.
export function petTilesLeft(encounter: Pick<Encounter, "kind">, pet: SheetPet, token: BattleToken): number {
  if (petHeld(pet)) {
    return 0;
  }
  if (encounter.kind === "scene") {
    return Number.MAX_SAFE_INTEGER;
  }
  const speed = petTurnTiles(pet, token);
  return Math.max(0, speed - token.movedThisRound - (liesProne(pet) ? Math.floor(speed / 2) : 0));
}

export function waysOf({ encounter, map, pet, token }: PetStand): PetWays {
  const tokens = listTokens(map.id);
  const footprint = footprintForSize(petSize(pet));
  const speeds = findShapeForm(pet.form)?.speeds;
  const flying = token.movement === "fly";
  const sizeOf = (entry: BattleToken) => {
    const sheet = entry.kind === "pc" ? getSheetById(entry.refId) : null;
    const other = petOfRef(entry.refId)?.pet;
    return entry.kind === "enemy" ? getEnemy(entry.refId)?.stats.size : sheet ? sheetSize(sheet) : other ? petSize(other) : undefined;
  };
  return {
    occupied: occupiedTiles(map, tokens, token, tokenFootprint),
    footprint,
    flying,
    traits: withZoneSteps(
      {
        swims: Boolean(speeds?.swim),
        climbs: Boolean(speeds?.climb),
        ...(flying ? { flies: true } : {}),
        ...(footprint > 1 ? { squeeze: true } : {}),
        passable: passableTiles({ width: map.width, tokens, mover: token, footprintOf: tokenFootprint, sizeOf, sideOf: tokenSides(encounter) }),
      },
      map,
      "pc",
      token.refId,
    ),
  };
}

// Every square it could stand on now, with what each costs: the board lights
// them for its player (battlemap/view.ts).
// `terrain`: the ground as the party knows it, where it differs.
export function petReach(input: PetStand & { terrain?: string }): Map<number, number> {
  const { map, token } = input;
  const ways = waysOf(input);
  const limit = Math.min(petTilesLeft(input.encounter, input.pet, token), map.width * map.height * 4);
  return limit > 0 ? reachableTiles(input.terrain ?? map.terrain, map.width, map.height, ways.occupied, token, limit, ways.footprint, ways.flying, ways.traits) : new Map();
}
