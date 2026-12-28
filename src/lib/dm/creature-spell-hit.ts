// What a creature's attack-roll spell does beyond its damage (SRD 5.1), at a
// character or a pet it hits: the riders of spell-attack-riders.ts, which a
// character's own spell attack lays on a creature. A lich's Ray of Frost took
// hit points and slowed no one, and its Contagion did nothing at all.

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getEnemy, patchEnemyHp, type EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { rollExpression } from "@/lib/dice";
import { layEnemyCondition } from "@/lib/dm/cast-at-player";
import type { ConditionMeta } from "@/lib/dm/condition-logic";
import type { EnemyUse } from "@/lib/dm/enemy-casting";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { layPetCondition } from "@/lib/dm/pet-condition-lay";
import { castDamage, enemyAttacker } from "@/lib/dm/roll-card";
import { recordRoll } from "@/lib/dm/roll-record";
import { spellAttackRider } from "@/lib/dm/spell-attack-riders";
import { curseRider } from "@/lib/dm/spell-retort";
import { layOnEnemy } from "@/lib/dm/spell-riders";
import { untilTurnEnd } from "@/lib/dm/turn-end";
import { regainBlockedBy } from "@/lib/dm/vitals-logic";
import { actionParts, sheetTarget } from "@/lib/roll-parts";
import type { EnemyAttack } from "@/lib/bestiary/statblock";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";

// The conditions a hit lays, each with how long it lasts. `turnOf` is whose
// turn is the target's: their own, or a pet's owner's.
function laidByHit(use: EnemyUse, turnOf: string, dc: number): Array<[string, ConditionMeta]> {
  const rider = spellAttackRider(use.name);
  const from: ConditionMeta = { spell: use.name, source: use.enemy.id, ...(use.slotLevel ? { slotLevel: use.slotLevel } : {}) };
  if (rider?.onHit) {
    const whose = rider.onHit.until === "caster" ? use.enemy.id : turnOf;
    return [[rider.onHit.condition, rider.onHit.at === "end" ? untilTurnEnd(whose, from) : { ...from, untilTurnOf: whose }]];
  }
  return rider?.saveEnds ? [[rider.saveEnds.condition, { ...from, saveEnds: { ability: rider.saveEnds.ability, dc } }]] : [];
}

const dcOf = (use: EnemyUse) => use.enemy.stats.spellcasting?.dc ?? 13;

// On a character hit. Answers the names that landed, for the result and for
// the reaction that turns the hit into a miss (retort-logic.ts riderMarkOf).
export function creatureSpellHit(campaign: Campaign, turn: DmTurn, use: EnemyUse, targetId: string, sheets: CharacterSheet[], sheetsById: Map<string, CharacterSheet>): string[] {
  const before = getSheetById(targetId);
  const rider = spellAttackRider(use.name);
  if (!before || !rider || before.deathSaves?.dead) {
    return [];
  }
  const reason = `${use.enemy.displayName}'s ${use.name}`;
  if (rider.rowCondition && use.spellCondition) {
    layEnemyCondition(campaign, turn, before, use, use.spellCondition.name, { ability: "con", dc: dcOf(use) }, { saveEnds: false }, reason, sheets, sheetsById);
  }
  // Marks of the spell, none a condition a creature is immune to: laid as a
  // character's spell lays them, on a sheet as on a creature's row.
  layOnEnemy(targetId, laidByHit(use, targetId, dcOf(use)));
  return (getSheetById(targetId)?.conditions ?? []).filter((name) => !before.conditions.includes(name));
}

// On a pet hit. Its record counts no saves by the turn and halves no blow, so
// what needs those (Acid Arrow's second burn, Contagion's disease, Ray of
// Enfeeblement) is named for the Game Master.
export function creatureSpellHitPet(campaign: Campaign, use: EnemyUse, owner: CharacterSheet, pet: SheetPet): Record<string, unknown> {
  const rider = spellAttackRider(use.name);
  if (!rider) {
    return {};
  }
  const lasting: ConditionMeta = { spell: use.name, source: use.enemy.id };
  const entries: Array<[string, ConditionMeta]> = rider.rowCondition && use.spellCondition ? [[use.spellCondition.name, lasting]] : rider.halfOnMiss || rider.saveEnds ? [] : laidByHit(use, owner.id, dcOf(use));
  const outs = entries.map(([condition, meta]) => layPetCondition(campaign, owner, pet, { condition, meta, magical: true, sourceEnemyId: use.enemy.id }));
  const landed = outs.flatMap((out) => ("error" in out ? [] : [out.condition]));
  const refused = outs.flatMap((out) => ("error" in out ? [out.error] : []));
  const rest = rider.rowCondition ? "the saves that end it or bring its disease" : rider.halfOnMiss ? "the acid at the end of its next turn" : rider.saveEnds ? "its weaker blows and the save that ends them" : null;
  return {
    ...(landed.length ? { riderCondition: landed } : {}),
    ...(refused.length ? { riderRefused: refused.join(" ") } : {}),
    ...(rest && (landed.length || !entries.length) ? { riderForGm: `On ${pet.name}, the GM resolves ${use.name}: ${rest}.` } : {}),
  };
}

// Bestow Curse's necrotic die on a spell of the creature that laid it ("your
// attacks and spells deal an extra 1d8 necrotic damage to the target"): one
// more part of the same wound. Its spell attacks carry it in enemy-attack.ts.
export function cursedPart(campaign: Campaign, turn: DmTurn, use: EnemyUse | null, target: CharacterSheet): { amount: number; type: string } | null {
  const rider = use ? curseRider(getSheetById(target.id) ?? target, use.enemy.id) : null;
  return use && rider ? { amount: castDamage(campaign, turn, enemyAttacker(use.enemy), "Bestow Curse", sheetTarget(target), rider).total, type: rider.type } : null;
}

// Vampiric Touch: "you regain hit points equal to half the amount of necrotic
// damage dealt". A creature Chill Touch grips regains none.
export function creatureDrinks(campaign: Campaign, use: EnemyUse, taken: number): string | null {
  const creature = getEnemy(use.enemy.id);
  const amount = Math.floor(taken / 2);
  if (!spellAttackRider(use.name)?.healHalf || !creature || creature.status !== "alive" || amount <= 0 || regainBlockedBy(creature)) {
    return null;
  }
  const gained = Math.min(amount, creature.maxHp - creature.currentHp);
  if (gained <= 0) {
    return null;
  }
  patchEnemyHp(creature.id, creature.currentHp + gained, "alive");
  publishEncounter(campaign.id);
  return `${use.name}: ${creature.displayName} regains ${gained} hit points`;
}

// Acid Arrow: "On a miss, the arrow splashes the target with acid for half as
// much of the initial damage and no damage at the end of its next turn."
export function creatureSplash(campaign: Campaign, turn: DmTurn, use: EnemyUse, attacker: EncounterEnemy, attack: EnemyAttack, target: CharacterSheet): { taken: number; applied: Record<string, unknown> } | null {
  if (!spellAttackRider(use.name)?.halfOnMiss) {
    return null;
  }
  const rolled = rollExpression(attack.damage, undefined, { purpose: { roller: "enemy", kind: "damage", who: attacker.displayName } });
  recordRoll({
    campaignId: campaign.id,
    characterId: target.id,
    requestedBy: "dm",
    kind: "damage",
    parts: actionParts(attack, sheetTarget(target)),
    result: rolled,
    attacker: { kind: "enemy", id: attacker.id, name: attacker.displayName },
    turn,
    // Thrown here, on the server's dice.
    landing: null,
  });
  const half = Math.floor(rolled.total / 2);
  if (half <= 0) {
    return null;
  }
  const applied = applyPcDamage(campaign, turn.id, getSheetById(target.id) ?? target, { amount: half, type: attack.type, magical: true, spell: true, reason: `${attacker.displayName}'s ${attack.name}` });
  return { taken: typeof applied.damageApplied === "number" ? applied.damageApplied : half, applied };
}
