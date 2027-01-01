// Underwater combat (SRD 5.1, Combat: Underwater Combat). On the board a
// creature is under the water in a water square ("~", a swim) with water on
// every side of it. One beside dry ground is the shallows, where it stands
// with its head and its arms out: it wades, which costs movement and nothing
// else. Every water square was full immersion once, so a hero ankle deep at a
// ford swung her sword at disadvantage at a man on the bank and shrugged off
// half a fire (arc run 2027-01-01). A creature flying over water is not in it.
//   - A melee weapon attack by a creature without a swimming speed is at
//     disadvantage unless the weapon is a dagger, javelin, shortsword, spear
//     or trident.
//   - A ranged weapon attack automatically misses a target beyond the
//     weapon's normal range; within it, the roll has disadvantage unless the
//     weapon is a crossbow, a net, or a weapon thrown like a javelin (a
//     spear, a trident or a dart).
//   - A creature fully immersed in water has resistance to fire damage.
// Spell attacks are none of these.

import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { getActiveBoard } from "@/lib/db/encounters";
import { getMounts } from "@/lib/db/mounts";
import { TERRAIN, tileAt } from "@/lib/battlemap/types";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { swimsFrom } from "@/lib/battlemap/types";
import { formSpeeds } from "@/lib/srd/beast-forms";
import { itemSpeeds, type Wearer } from "@/lib/srd/magic-items";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The SRD weapons each rule names, by their rows' names (src/lib/srd/
// weapons.ts): the weapon an attack swings as, never words in the name it is
// carried under.
const MELEE_UNDERWATER = ["Dagger", "Javelin", "Shortsword", "Spear", "Trident"];
const RANGED_UNDERWATER = ["Hand Crossbow", "Light Crossbow", "Heavy Crossbow", "Net", "Javelin", "Spear", "Trident", "Dart"];

export type UnderwaterSwing = { disadvantage: boolean; misses: boolean; note: string | null };

const CLEAR: UnderwaterSwing = { disadvantage: false, misses: false, note: null };

// One weapon attack made by a creature under the water. Pure.
export function underwaterSwing(input: {
  // The name it is carried under, for the note, and the SRD weapon it is.
  weapon: string;
  base: string | undefined;
  // The swing is a melee one (a thrown weapon used in reach is melee).
  melee: boolean;
  // The attacker has a swimming speed (a stat block's swim, a feature's).
  swims: boolean;
  // The target stands past the weapon's normal range.
  beyondNormal: boolean;
  spell?: boolean;
}): UnderwaterSwing {
  if (input.spell) {
    return CLEAR;
  }
  if (input.melee) {
    return input.swims || MELEE_UNDERWATER.includes(input.base ?? "")
      ? CLEAR
      : { disadvantage: true, misses: false, note: `underwater: a ${input.weapon} swung without a swimming speed is at disadvantage` };
  }
  if (input.beyondNormal) {
    return { disadvantage: false, misses: true, note: `underwater: a ranged attack past the ${input.weapon}'s normal range misses` };
  }
  return RANGED_UNDERWATER.includes(input.base ?? "")
    ? CLEAR
    : { disadvantage: true, misses: false, note: `underwater: a ${input.weapon} shot through water is at disadvantage` };
}

// Whether a character has a swimming speed, "either natural or granted by
// magic" (SRD 5.1, Underwater Combat): a feature's, a worn item's (a Ring of
// Swimming), or the beast form they wear (beast-forms.ts formSpeeds). The
// swing read the features alone, so a druid as a crocodile bit at
// disadvantage in the water.
export function characterSwims(sheet: Pick<CharacterSheet, "features" | "equipment" | "speed" | "wildShape"> & Wearer): boolean {
  return swimsFrom(undefined, sheet.features) || Boolean(itemSpeeds(sheet.equipment ?? [], sheet, sheet.speed ?? 30).swim) || formSpeeds(sheet.wildShape).swim;
}

// An opportunity attack is a melee weapon attack like the turn's own (SRD
// 5.1, Opportunity Attacks), so a creature under the water makes it with the
// same handicap. Both reaction doors read it here (a character's,
// opportunity-strike.ts; a creature's, opportunity.ts): they skipped it, so
// a fighter with no swimming speed struck a fleeing creature with a
// longsword on a straight roll from the bottom of a pool.
export function underwaterOpportunity(
  campaignId: string,
  attackerRefId: string,
  swing: { weapon: string; base: string | undefined; swims: boolean },
): UnderwaterSwing {
  return isImmersed(campaignId, attackerRefId) ? underwaterSwing({ ...swing, melee: true, beyondNormal: false }) : CLEAR;
}

// Who rides the creature whose sheet this is, by the mount record's sheet id.
function riderOf(campaignId: string, sheetId: string): string | null {
  for (const [riderId, mount] of Object.entries(getMounts(campaignId))) {
    if (mount.sheetId === sheetId) {
      return riderId;
    }
  }
  return null;
}

// Whether the water at a water square is over a creature's head: water on every
// side as well, the board's edge counting as more of the same.
function isDeep(map: { terrain: string; width: number; height: number }, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const inside = x + dx >= 0 && y + dy >= 0 && x + dx < map.width && y + dy < map.height;
      if (inside && tileAt(map.terrain, map.width, x + dx, y + dy) !== TERRAIN.water) {
        return false;
      }
    }
  }
  return true;
}

// Whether a combatant is under the water of the board in play. A
// creature carrying a rider has no token of its own and stands in its rider's
// square (mount-link.ts), so it is in the water its rider is in: a ridden
// steed's sheet stood in none.
export function isImmersed(campaignId: string, refId: string): boolean {
  const encounter = getActiveBoard(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  let token = map ? getTokenByRef(map.id, refId) : null;
  if (map && !token) {
    const rider = riderOf(campaignId, refId);
    token = rider ? getTokenByRef(map.id, rider) : null;
  }
  if (!map || !token || token.movement === "fly") {
    return false;
  }
  return tileAt(map.terrain, map.width, token.x, token.y) === TERRAIN.water && isDeep(map, token.x, token.y);
}

// The resistance immersion adds to a creature's own: "fire", or "".
export function immersedResistance(campaignId: string, refId: string): string {
  return isImmersed(campaignId, refId) ? "fire" : "";
}

// A stat block's resistance line with immersion's fire added.
export function resistLineFor(campaignId: string, enemy: { id: string; stats: { resist?: string } }): string {
  const extra = immersedResistance(campaignId, enemy.id);
  return [enemy.stats.resist ?? "", extra].filter(Boolean).join("; ");
}

// A character's ranged weapon attack from under the water at a target past
// its normal range "automatically misses" (SRD 5.1, Underwater Combat): the
// attack is made, and spent, and misses. The reason, or null when the rule
// does not apply.
export function underwaterRangeMiss(
  campaignId: string,
  encounterId: string,
  attackerId: string,
  profile: { weapon: string; ranged: boolean; thrown: boolean; rangeTiles: number },
  target: { id: string; displayName: string },
): string | null {
  const apart = tilesBetween(encounterId, attackerId, target.id);
  if (apart === null || !isImmersed(campaignId, attackerId)) {
    return null;
  }
  const ranged = profile.ranged || (profile.thrown && apart > 1);
  if (!ranged || apart <= profile.rangeTiles) {
    return null;
  }
  return `Underwater, a ranged weapon attack past the weapon's normal range misses: ${target.displayName} is ${apart * 5} ft away and the ${profile.weapon}'s normal range is ${profile.rangeTiles * 5} ft.`;
}
