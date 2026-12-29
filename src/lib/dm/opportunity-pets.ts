// A pet walks out of a creature's reach, and provokes as any creature does
// (SRD 5.1, Opportunity Attacks: "You can make an opportunity attack when a
// hostile creature that you can see moves out of your reach"). The walk is
// its own, whether it was sent or follows at its owner's heel (pet-walk.ts):
// its owner's Disengage is its owner's ("your movement doesn't provoke"), and
// a wolf walked off three goblins beside a ranger who Disengaged is struck.
//
// What the pet's own rules say holds: Flyby (an owl familiar, flying out of
// reach), and its own Disengage (a companion commanded to Disengage,
// pet-command.ts). The damage goes to the pet's own pool as damage_pet's does
// (pet-tools.ts hurtPet), its defences and its end at 0 included.

import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, listEnemies, saveEncounter } from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { insertCampaignMessage } from "@/lib/db/messages";
import { recordRoll } from "@/lib/dm/roll-record";
import { getSheetById } from "@/lib/db/sheets";
import { enemyFootprint } from "@/lib/battlemap/footprint";
import { petRef } from "@/lib/battlemap/pet-ref";
import { attackSight, enemySenses, sensesReaching } from "@/lib/dm/attack-light";
import { petFootprint } from "@/lib/dm/pet-on-board";
import { petSenses } from "@/lib/dm/pet-save-roll";
import { d20Expression, rollExpression } from "@/lib/dice";
import { publishWithSeq } from "@/lib/events";
import { actionParts, keptTarget } from "@/lib/roll-parts";
import { canEnemyAct } from "@/lib/dm/can-act";
import { sideOf } from "@/lib/dm/combatant";
import { attackContext, effectiveSpeed, mergeAdvantage, sightBlockedBy } from "@/lib/dm/condition-logic";
import { fearAsRolled } from "@/lib/dm/attack-light";
import { critDamageExpression } from "@/lib/dm/encounter-logic";
import { effectOutcome } from "@/lib/dm/effect-tools";
import { blowByType, scaledParts, sizedAttack } from "@/lib/dm/enemy-hit";
import { reachWalled } from "@/lib/dm/attack-spatial";
import { opportunityWeapon } from "@/lib/dm/enemy-profile";
import { goadBarsOpportunity } from "@/lib/dm/goaded";
import { hasTrait } from "@/lib/dm/monster-abilities";
import { leavesReachAt } from "@/lib/dm/opportunity-reach-logic";
import { enemyOpportunityRiders, strikeCards } from "@/lib/dm/opportunity-strike";
import { hurtPet } from "@/lib/dm/pet-tools";
import { creatureUnderwaterSwing } from "@/lib/dm/pet-underwater";
import { BY_ATTACK, givenAway } from "@/lib/dm/enemy-given-away";
import { enfeebledBlow, spendEnemyRiders } from "@/lib/dm/spell-retort";
import { conditionBlocksReactions } from "@/lib/srd/condition-effects";
import { isConditionNamed } from "@/lib/srd/feature-names";
import type { SheetPet } from "@/lib/schemas/sheet";

type XY = { x: number; y: number };

// Whether the pet's walk provokes: not while it flies by (Flyby, with a
// flying speed to fly by on) or has Disengaged, and not when it never walked:
// a pet held where it is (paralyzed, restrained, grappled: speed 0, SRD 5.1
// Conditions) stays behind as its owner goes.
export function petProvokes(pet: SheetPet): boolean {
  const flies = Boolean(pet.fly) || /\bfly \d+ ft\b/i.test(pet.notes ?? "");
  if (flies && /\bflyby\b/i.test(pet.notes ?? "")) {
    return false;
  }
  if (effectiveSpeed(pet.conditions ?? [], Math.max(pet.speed, pet.fly ?? 0, 5), true) === 0) {
    return false;
  }
  // A familiar in its pocket dimension walks nowhere (pet-pocket.ts).
  return pet.hp > 0 && !pet.pocketed && !(pet.conditions ?? []).some((entry) => isConditionNamed(entry, "disengaging"));
}

// The swings at the pets their owner's own walk carries: a drake under its
// rider, which is the pair's token. The lines posted.
export function strikePetsOnWalk(campaign: Campaign, ownerId: string, steps: XY[]): string[] {
  const encounter = getActiveEncounter(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const carried = map ? (getSheetById(ownerId)?.pets ?? []).filter((pet) => getTokenByRef(map.id, petRef(ownerId, pet.name))?.refId === ownerId) : [];
  return carried.flatMap((pet) => strikePetOnWalk(campaign, ownerId, pet.name, steps).notes);
}

// The swings at one pet over its walk, and the square it fell on when one of
// them ended it. The lines are posted here.
export function strikePetOnWalk(campaign: Campaign, ownerId: string, petName: string, steps: XY[]): { notes: string[]; stoppedAt: XY | null } {
  let stoppedAt: XY | null = null;
  const encounter = getActiveEncounter(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const owner = getSheetById(ownerId);
  if (!encounter || !map || !owner || !(owner.pets ?? []).some((entry) => entry.name === petName && petProvokes(entry))) {
    return { notes: [], stoppedAt };
  }
  const place = petRef(ownerId, petName);
  const ownerSide = sideOf(encounter, "sheet", ownerId);
  const notes: string[] = [];
  // The cards of each strike's line, by the line's place in `notes`.
  const cards = new Map<number, string[]>();
  for (const enemy of listEnemies(encounter.id)) {
    const live = getSheetById(ownerId) ?? owner;
    const pet = (live.pets ?? []).find((entry) => entry.name === petName && petProvokes(entry));
    if (!pet) {
      break;
    }
    if (sideOf(encounter, "enemy", enemy.id, enemy) === ownerSide || encounter.reactionsUsed.includes(enemy.id)) {
      continue;
    }
    if (!canEnemyAct({ enemy, encounter, kind: "reaction" }).ok || conditionBlocksReactions(enemy.conditions) || enemy.conditions.some((entry) => isConditionNamed(entry, "blinded"))) {
      continue;
    }
    // Panache: no opportunity attack at anyone but the swashbuckler.
    if (goadBarsOpportunity(enemy, `${ownerId}:pet`)) {
      continue;
    }
    const token = getTokenByRef(map.id, enemy.id);
    const weapon = opportunityWeapon(enemy.stats);
    const leftFrom = token && weapon ? leavesReachAt(steps, token, weapon.reachTiles, enemyFootprint(enemy), petFootprint(place)) : null;
    // A wall between them is total cover (attack-spatial.ts reachWalled).
    if (!weapon || !leftFrom || reachWalled(encounter.id, enemy.id, place, leftFrom)) {
      continue;
    }
    // The light where the two of them were, and an imp gone invisible: only a
    // creature it can see provokes it.
    const senses = enemySenses(enemy);
    const sight = attackSight({ campaignId: campaign.id, encounterId: encounter.id, attacker: { refId: enemy.id, senses }, target: { refId: place, senses: petSenses(campaign, pet), at: leftFrom } });
    if ((sight && !sight.attackerSees) || sightBlockedBy(enemy.conditions, pet.conditions ?? [], sensesReaching(encounter.id, { refId: enemy.id, senses }, { refId: place, at: leftFrom }))) {
      continue;
    }
    encounter.reactionsUsed = [...encounter.reactionsUsed, enemy.id];
    saveEncounter(encounter);
    // Enlarge/Reduce on the creature (enemy-hit.ts sizedAttack) and Ray of
    // Enfeeblement (below), as on its swing at a character: the pet took the
    // blow as printed.
    const sized = sizedAttack(weapon.attack, enemy.conditions);
    const attack = sized.attack;
    const context = attackContext({
      attackerConditions: fearAsRolled(encounter.id, enemy.id, enemy.conditions, enemy.conditionMeta),
      targetConditions: pet.conditions ?? [],
      melee: true,
      adjacent: weapon.reachTiles <= 1,
      requested: "none",
    });
    const own = enemyOpportunityRiders(campaign.id, enemy, attack);
    const effect = effectOutcome(campaign.id, { kind: "enemy", id: enemy.id }, "attack");
    // A melee swing from the water, as its turn's own swing (pet-underwater.ts).
    const water = creatureUnderwaterSwing(campaign.id, enemy, attack, { ranged: false, longRange: false });
    const advantage = mergeAdvantage([
      ...context.sources,
      ...own.sources,
      ...(effect.advantage ? ["advantage" as const] : []),
      ...(effect.disadvantage || water?.disadvantage ? ["disadvantage" as const] : []),
    ]);
    const parts = actionParts(attack, keptTarget("pet", pet), "opportunity");
    const toHit = rollExpression(`${d20Expression(attack.toHit + effect.bonus, advantage)}${own.riders.diceSuffix}`, undefined, { purpose: { roller: "enemy", kind: "attack", who: enemy.displayName } });
    spendEnemyRiders(enemy, own.riders);
    givenAway(enemy.id, BY_ATTACK);
    // On the line this strike posts (opportunity-strike.ts strikeCards), and
    // thrown here, on the server's dice.
    const hitRoll = recordRoll({ campaignId: campaign.id, characterId: ownerId, requestedBy: "dm", kind: "attack", parts, advantage, result: toHit, attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName }, home: "line", landing: null });
    const hit = toHit.crit !== "nat1" && (toHit.crit === "nat20" || toHit.total >= pet.ac);
    if (!hit) {
      cards.set(notes.length, strikeCards([hitRoll.id]));
      notes.push(`${enemy.displayName} takes an opportunity attack as ${pet.name} pulls away and misses (${toHit.total} vs AC ${pet.ac}).`);
      continue;
    }
    const crit = toHit.crit === "nat20" || context.autoCrit;
    const damage = rollExpression(
      crit ? critDamageExpression(attack.damage, 0, { powerfulCritical: campaign.gameSettings.variantRules.powerfulCritical, multiplyNumeric: campaign.gameSettings.variantRules.criticalDamageMods }) : attack.damage,
      undefined,
      { purpose: { roller: "enemy", kind: "damage", who: enemy.displayName } },
    );
    const damageRoll = recordRoll({ campaignId: campaign.id, characterId: ownerId, requestedBy: "dm", kind: "damage", parts, result: damage, attacker: { kind: "enemy", id: enemy.id, name: enemy.displayName }, home: "line", landing: null });
    const blow = blowByType(attack, damage, crit);
    // Enlarge/Reduce's floor and Ray of Enfeeblement's halving on the whole
    // blow, then a blow of two types (a hell hound's piercing and fire) meets
    // the pet's defences part by part, each part its share of what is left,
    // as enemy_attack's at a pet does (pet-strike.ts): landed as one type, an
    // imp took the fire it is immune to.
    const amount = enfeebledBlow(enemy, attack, false, Math.max(sized.floor, blow.amount));
    const struck = hurtPet(campaign, live, pet, {
      parts: blow.parts ? scaledParts(blow.parts, amount) : [{ amount, type: blow.type }],
      magical: hasTrait(enemy.stats, "magicWeapons") || attack.magical === true,
      crit,
    });
    const after = String(struck.vanished ?? struck.down ?? (struck.hp ? `${pet.name} is at ${struck.hp}` : ""));
    stoppedAt = struck.vanished || struck.down ? leftFrom : stoppedAt;
    cards.set(notes.length, strikeCards([hitRoll.id, damageRoll.id]));
    notes.push(`${enemy.displayName} takes an opportunity attack as ${pet.name} pulls away: ${crit ? "a critical hit for " : "hit for "}${String(struck.damage ?? 0)} damage.${after ? ` ${after}` : ""}`);
  }
  notes.forEach((content, index) => {
    const seq = allocateSeq(campaign.id);
    const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "cue-battle", content, rollIds: cards.get(index) ?? [] });
    publishWithSeq(campaign.id, seq, "message_added", { message });
  });
  return { notes, stoppedAt };
}
