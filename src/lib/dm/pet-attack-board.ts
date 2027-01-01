// What the board says about a pet's own attack (pet_attack, pet-tools.ts),
// read from its own square (pet-place.ts) as a hero's attack from there is
// (pc-attack-situation.ts): the light and
// the pet's own senses (SRD 5.1, Unseen Attackers and Targets: "When you
// attack a target that you can't see, you have disadvantage on the attack
// roll ... When a creature can't see you, you have advantage on attack rolls
// against it"), the target's cover ("Half cover: +2 bonus to AC";
// three-quarters +5), and a ranged attack's range ("Attacking at long range
// imposes disadvantage") and close quarters ("disadvantage on a ranged
// attack roll if you are within 5 feet of a hostile creature who can see
// you and who isn't incapacitated"). The pet's attack read its conditions
// and its target's alone: a wolf bit a darkvision orc in pitch dark at full
// odds, and a sprite's arrow ignored the low wall its target crouched
// behind, while the hero beside them was held to all of it.

import { getBattleMapForEncounter } from "@/lib/db/battle-maps";
import type { Campaign } from "@/lib/db/campaigns";
import { getClock } from "@/lib/db/clock";
import { patchEnemyConditions, type EncounterEnemy } from "@/lib/db/encounters";
import type { SheetPet } from "@/lib/schemas/sheet";
import type { SummonAttack } from "@/lib/schemas/summon";
import { attackSight, enemySenses, lightOnAttack, sensesReaching } from "@/lib/dm/attack-light";
import { characterShootsInMelee, coverFor } from "@/lib/dm/attack-spatial";
import { removeConditions, type AdvantageState, type PastSight } from "@/lib/dm/condition-logic";
import { petTrait } from "@/lib/dm/party-traits";
import { petPlaceOf } from "@/lib/dm/pet-place";
import { allyBeside } from "@/lib/dm/side-allies";
import { inDirectSunlight } from "@/lib/dm/sunlight";
import { getSheetById } from "@/lib/db/sheets";
import { petSenses } from "@/lib/dm/pet-save-roll";
import { getFoe } from "@/lib/dm/sheet-foe";
import { conditionsSpentAgainst } from "@/lib/srd/condition-effect-queries";
import { weatherRangedRider } from "@/lib/srd/weather";

export type PetAttackBoard = {
  sources: AdvantageState[];
  notes: string[];
  // Added to the target's AC.
  cover: 0 | 2 | 5;
  attackerSenses: PastSight | undefined;
  targetSeesAttacker: boolean;
};

export function petAttackBoard(input: {
  campaign: Campaign;
  encounterId: string;
  ownerId: string;
  pet: SheetPet;
  enemy: EncounterEnemy;
  attack: Pick<SummonAttack, "range">;
  ranged: boolean;
  // Feet from the pet's square to the target, null off the board.
  feetTo: number | null;
}): PetAttackBoard {
  const { campaign, encounterId, pet, enemy } = input;
  const place = petPlaceOf({ id: input.ownerId }, pet);
  const senses = petSenses(campaign, pet);
  const sight = attackSight({ campaignId: campaign.id, encounterId, attacker: { refId: place, senses }, target: { refId: enemy.id, senses: enemySenses(enemy) } });
  const light = lightOnAttack(sight, { attacker: pet.name, target: enemy.displayName });
  const cover = coverFor(encounterId, place, enemy.id);
  const longRange = input.ranged && input.feetTo !== null && input.attack.range !== undefined && input.feetTo > input.attack.range;
  // The same wind that carries off everyone's arrows (weather.ts).
  const gale = getBattleMapForEncounter(encounterId)?.outdoors && input.feetTo !== null ? weatherRangedRider(getClock(campaign.id).weather, { ranged: input.ranged, spell: false }) : { disadvantage: false, note: null };
  const crowded = input.ranged && characterShootsInMelee(encounterId, place, pet.conditions ?? []);
  // Its own block's Pack Tactics and Sunlight Sensitivity, as a foe's swing
  // reads them (enemy-swing-odds.ts): its owner beside the target is the ally.
  const owner = getSheetById(input.ownerId);
  const pack = owner !== null && petTrait(campaign, owner, pet, "packTactics") && allyBeside(encounterId, { kind: "sheet", id: place }, enemy.id);
  const sunlit = owner !== null && petTrait(campaign, owner, pet, "sunlightSensitivity") && inDirectSunlight(campaign.id);
  return {
    sources: [...light.sources, ...(longRange || crowded || sunlit || gale.disadvantage ? ["disadvantage" as const] : []), ...(pack ? ["advantage" as const] : [])],
    notes: [
      ...light.notes,
      ...(pack ? ["Pack Tactics: an ally beside the target, advantage"] : []),
      ...(sunlit ? ["Sunlight Sensitivity: disadvantage in direct sunlight"] : []),
      ...(cover ? [`${enemy.displayName} has ${cover === 2 ? "half" : "three-quarters"} cover: +${cover} AC`] : []),
      ...(longRange ? ["beyond normal range: disadvantage"] : []),
      ...(gale.note ? [gale.note] : []),
      ...(crowded ? ["a hostile creature is within 5 feet: disadvantage on ranged attacks"] : []),
    ],
    cover,
    attackerSenses: sensesReaching(encounterId, { refId: place, senses }, { refId: enemy.id }),
    targetSeesAttacker: sight?.targetSees !== false,
  };
}

// The target's one-shot marks the pet's roll used (Guiding Bolt: "the next
// attack roll made against this target before the end of your next turn has
// advantage"), spent as pc_attack spends them (pc-attack.ts targetSpent).
// The pet's bite took the advantage and left the glimmer, so the hero's
// swing after it had advantage from the same bolt.
export function spendMarksAgainst(enemy: Pick<EncounterEnemy, "id" | "conditions">): void {
  const spent = conditionsSpentAgainst(enemy.conditions);
  const live = spent.length ? getFoe(enemy.id) : null;
  if (!live) {
    return;
  }
  const cleared = removeConditions(live.conditions, live.conditionMeta, spent);
  patchEnemyConditions(live.id, cleared.conditions, cleared.meta);
}
