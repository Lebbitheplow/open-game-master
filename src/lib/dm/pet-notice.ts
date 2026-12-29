// What a familiar or a companion notices for itself (arc run 2026-12-28,
// G45: an imp with passive Perception 16 sat on its warlock's shoulder while
// the ambush was tested against the warlock's 13, and nobody saw it coming).
// check_notice asks the party's passive scores, and theirs with them: each has
// senses, a square and a score of its own. Only Perception: a creature reads
// no lie and searches no desk.
//
// SRD 5.1, Passive Checks: 10 + the modifier, +5 with advantage (its Keen
// Senses), -5 with disadvantage.

import { getActiveBattleMap } from "@/lib/battlemap/view";
import { petRef } from "@/lib/battlemap/pet-ref";
import { getTokenByRef } from "@/lib/db/battle-maps";
import type { Campaign } from "@/lib/db/campaigns";
import { mergeAdvantage, rollDerivation } from "@/lib/dm/condition-logic";
import { shedLight } from "@/lib/dm/light-timers";
import { lightSeenBy, sightPassiveShift, type Light } from "@/lib/dm/notice-logic";
import { petCheckMod } from "@/lib/dm/pet-check-roll";
import { petStandsAble } from "@/lib/dm/pet-on-board";
import { petSenses } from "@/lib/dm/pet-save-roll";
import { petKeen } from "@/lib/dm/party-traits";
import { squareLight } from "@/lib/dm/square-light";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { senseCheckFailure } from "@/lib/srd/sense-checks";

type Asked = { dc: number; by?: "sight" | "hearing"; ambient: Light | null; weather: boolean };

// The light it sees by: the board's on its own square, or off it the place's
// with its owner's torch, darkvision on top. Null when nothing settles it.
function lightFor(campaign: Campaign, owner: CharacterSheet, pet: CharacterSheet["pets"][number], ambient: Light | null): Light | null {
  const senses = petSenses(campaign, pet);
  const map = getActiveBattleMap(campaign.id);
  const at = map ? getTokenByRef(map.id, petRef(owner.id, pet.name)) : null;
  const light = map && at ? squareLight(map, at) : ambient;
  if (!light) {
    return null;
  }
  if (senses.truesight > 0 || senses.devilsSight > 0) {
    return "bright";
  }
  return light === "magical_dark" ? "dark" : lightSeenBy(light, !map && shedLight(owner).radius > 0, senses.darkvision > 0);
}

// Which of this character's creatures notice something at this DC, by name.
export function petsNoticing(campaign: Campaign, owner: CharacterSheet, asked: Asked): string[] {
  return owner.pets
    .filter((pet) => {
      const conditions = pet.conditions ?? [];
      if (!petStandsAble(pet) || senseCheckFailure(conditions, { by: asked.by ?? "sight" })) {
        return false;
      }
      const light = lightFor(campaign, owner, pet, asked.ambient);
      const sight = sightPassiveShift({ pace: undefined, byEar: asked.by === "hearing", spared: null, ...(light ? { light } : {}) });
      if (sight.blind) {
        return false;
      }
      const state = mergeAdvantage([
        ...rollDerivation([...conditions], "skill_check", "wis").sources,
        ...(petKeen(campaign, owner, pet, asked.by) ? ["advantage" as const] : []),
        ...(asked.weather || sight.disadvantage ? ["disadvantage" as const] : []),
      ]);
      return 10 + petCheckMod(campaign, owner, pet, "perception", "wis").mod + (state === "advantage" ? 5 : state === "disadvantage" ? -5 : 0) + sight.shift >= asked.dc;
    })
    .map((pet) => pet.name);
}
