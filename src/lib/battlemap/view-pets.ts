// What a board view shows of the party's familiars and companions: each has a
// token of its own (src/lib/dm/pet-token.ts), and the record behind it is on
// its owner's sheet, so its face, its health and its conditions are read from
// there. Split from view.ts, which builds the projection.

import { healthWord } from "@/lib/battlemap/health-words";
import type { Viewer } from "@/lib/battlemap/los";
import { isPetToken } from "@/lib/battlemap/pet-ref";
import type { BattleToken } from "@/lib/battlemap/types";
import { stepsInto } from "@/lib/battlemap/unseen";
import { petStageRows } from "@/lib/battlemap/view-stage";
import type { PlayerMapView } from "@/lib/battlemap/view-types";
import type { BattleMap } from "@/lib/db/battle-maps";
import { getCampaignById } from "@/lib/db/campaigns";
import type { Encounter } from "@/lib/db/encounters";
import { tilesApart } from "@/lib/dm/board-reach";
import { isIncapacitated } from "@/lib/dm/condition-logic";
import { petCreatureType } from "@/lib/dm/pet-build";
import { petFootprint, petOfRef } from "@/lib/dm/pet-on-board";
import { petReach, petTilesLeft } from "@/lib/dm/pet-reach";
import { petSenses } from "@/lib/dm/pet-save-roll";
import { inMist } from "@/lib/form-face-logic";
import { formPlaceholder, mistPlaceholder } from "@/lib/placeholders";
import { isConditionNamed } from "@/lib/srd/feature-names";

type T = (key: string, vars?: Record<string, string | number>) => string;

// A Find Familiar bond's reach, "while your familiar is within 100 feet of
// you, you can communicate with it telepathically" (SRD 5.1), in squares.
const TELEPATHY_TILES = 20;

// Its picture (the plate of the creature it is) and whose it is.
export function petLook(campaignId: string, refId: string): { face: string; petOf: string } | null {
  const found = petOfRef(refId);
  if (!found) {
    return null;
  }
  const { owner, pet } = found;
  const genre = getCampaignById(campaignId)?.gameSettings.genre;
  return {
    face: inMist(pet.conditions) ? mistPlaceholder() : formPlaceholder(pet.form, petCreatureType(pet), { genre, seed: pet.name }),
    petOf: owner.name,
  };
}

export const petDown = (refId: string): boolean => (petOfRef(refId)?.pet.hp ?? 1) <= 0;

export function petStage(refId: string, nameOf: (id: string) => string | null, t: T) {
  const pet = petOfRef(refId)?.pet;
  return pet ? { rows: petStageRows(pet, nameOf, t), health: healthWord(pet.hp, pet.maxHp), footprint: petFootprint(refId) } : null;
}

export function petHp(refId: string): { current: number; max: number } | null {
  const pet = petOfRef(refId)?.pet;
  return pet ? { current: pet.hp, max: pet.maxHp } : null;
}

// A familiar tells its master what it sees while it is near enough to: sent
// down a corridor, it uncovers that corridor for them. Only the board's fog
// reads this. What the master may target or attack still asks their own eyes.
export function familiarViewers(campaignId: string, ownerId: string, mine: BattleToken, tokens: readonly BattleToken[]): Viewer[] {
  const campaign = getCampaignById(campaignId);
  return tokens.flatMap((token) => {
    const found = isPetToken(token) ? petOfRef(token.refId) : null;
    if (!campaign || !found || found.owner.id !== ownerId || found.pet.kind !== "familiar" || found.pet.hp <= 0 || tilesApart(token, mine) > TELEPATHY_TILES) {
      return [];
    }
    const conditions = found.pet.conditions ?? [];
    if (isIncapacitated(conditions) || conditions.some((entry) => isConditionNamed(entry, "blinded"))) {
      return [];
    }
    const senses = petSenses(campaign, found.pet);
    return [{ x: token.x, y: token.y, darkvisionTiles: senses.darkvision, blindsightTiles: senses.blindsight, tremorsenseTiles: senses.tremorsense, truesightTiles: senses.truesight, devilsSightTiles: senses.devilsSight }];
  });
}

// The squares the viewer may send each of their pets to now, by the walk the
// move route makes (pet-walk.ts), on the ground the party knows.
export function petMoves(input: { encounter: Encounter; map: BattleMap; ownerId: string; tokens: readonly BattleToken[]; terrain: string; explored: Set<number> }): NonNullable<PlayerMapView["pets"]> {
  const { encounter, map, terrain, explored } = input;
  return input.tokens.flatMap((token) => {
    const found = isPetToken(token) ? petOfRef(token.refId) : null;
    if (!found || found.owner.id !== input.ownerId) {
      return [];
    }
    const costs = stepsInto(explored, map.width, map.height, [...petReach({ encounter, map, pet: found.pet, token, terrain }).entries()]);
    return [
      {
        tokenId: token.id,
        refId: token.refId,
        name: found.pet.name,
        reachable: costs.map(([index]) => index),
        reachableCost: costs.map(([, cost]) => cost),
        budgetLeft: Math.min(petTilesLeft(encounter, found.pet, token), map.width * map.height),
      },
    ];
  });
}
