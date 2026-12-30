// A rolled damage total landing on an enemy: a parked attack's damage roll
// (physical dice) and a damage roll that names its target, each split by
// type and met by the creature's resistances before applyEnemyDamage lands
// it. Split from enemy-damage.ts, which re-exports it.

import { TURNS_OVER } from "@/lib/dm/turn-call-logic";
import { resolveTargetFoe } from "@/lib/dm/sheet-foe";
import { foeHealth } from "@/lib/dm/knockout";
import { textKey } from "@/lib/language/text-logic";
import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, getEnemy, patchEnemyHp, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { listSheets } from "@/lib/db/sheets";
import { getDmTurn, type DmTurn, type PendingRoll } from "@/lib/db/dm-turns";
import { landRoll, type StoredRoll } from "@/lib/db/rolls";
import { withActor } from "@/lib/dm/acting-party";
import { fallLines } from "@/lib/dm/foe-falls";
import { resistsAllDamage } from "@/lib/dm/condition-logic";
import type { WeaponMaterial } from "@/lib/dm/damage-logic";
import { damageParts, type TypedRider } from "@/lib/dm/damage-parts";
import { applyEnemyDamage, applySheetFoeBlow } from "@/lib/dm/enemy-damage";
import { meetEnemyPart, type EnemyPartFlags } from "@/lib/dm/enemy-defenses";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { enemyHpCap } from "@/lib/dm/monster-abilities";
import { scaledParts } from "@/lib/dm/enemy-hit";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// How a parked attack's damage roll is resolved (carried on the pending
// roll's attack context): the magical flag, the dice that ride it under a
// type of their own, and the critical those dice were doubled for.
export type DamageBlow = {
  magical?: boolean;
  // A knockout blow (src/lib/dm/knockout.ts).
  nonlethal?: boolean;
  riders?: TypedRider[];
  crit?: boolean;
  critExtraDice?: number;
  // A silvered or adamantine weapon's material (damage-logic.ts).
  material?: WeaponMaterial;
};

// One rolled damage total landing on an enemy. With typed riders the blow is
// split per type (damage-parts.ts) and each part meets the creature's
// resistances on its own, the same way pc_attack's digital path resolves it;
// what is left lands as one wound.
function applyBlow(
  campaign: Campaign,
  turn: DmTurn,
  encounter: Encounter,
  enemy: EncounterEnemy,
  roll: StoredRoll,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  damageType: string | undefined,
  blow: DamageBlow | undefined,
): Record<string, unknown> {
  // No floor of 1 (SRD 5.1 gives damage none): a total a penalty brings to 0
  // or less deals nothing, as pc_attack and every attack door deal it. A
  // GM's "1d4-2" that rolled a 1 took a hit point, and so did a player's
  // physical damage die landed through here.
  const amount = Math.max(0, roll.total);
  if (amount === 0) {
    return { ok: true, name: enemy.displayName, hp: `${enemy.currentHp}/${enemy.maxHp}`, damageApplied: 0 };
  }
  const magical = blow?.magical === true;
  const material = blow?.material ?? {};
  const parts =
    blow?.riders?.length && damageType && roll.breakdown?.terms
      ? damageParts(roll.breakdown, damageType, blow.riders, {
          crit: blow.crit === true,
          trailingTerms: blow.crit ? (blow.critExtraDice ?? 0) : 0,
        })
      : [];
  if (parts.length < 2) {
    return applyEnemyDamage(campaign, turn, encounter, enemy, amount, sheets, sheetsById, damageType, {
      magical,
      nonlethal: blow?.nonlethal === true,
      crit: blow?.crit === true,
      ...material,
    });
  }
  return landTypedParts({
    campaign,
    turn,
    encounter,
    enemy,
    parts,
    sheets,
    sheetsById,
    weapon: { magical, ...material },
    nonlethal: blow?.nonlethal === true,
    crit: blow?.crit === true,
  });
}

// A blow of several damage types landing on one creature, the one way every
// path lands it (pc_attack's digital blow, a rolled damage card). A
// character fighting on the foes' side takes each part against its own
// defences (pc-damage.ts). An enemy meets each part on its own, with the
// board's defences as a blow of one type meets them (enemy-defenses.ts:
// Silence, the water, a golem's Absorption, a feature that ignores the
// type's resistance); what is left lands as one wound, and a part a golem
// absorbs heals it once the wound has landed. Only the weapon's own part
// (the first) can be nonmagical, silvered or a good wielder's: a rider is a
// spell's or a feature's dice.
export function landTypedParts(input: {
  campaign: Campaign;
  turn: DmTurn;
  encounter: Encounter;
  enemy: EncounterEnemy;
  parts: Array<{ amount: number; type: string }>;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
  weapon: EnemyPartFlags;
  // Elemental Adept of a spell's second type sets aside that type's
  // resistance, not the first's, nor a rider's of another type (Hex).
  ignoreTypes?: { types: string[]; by: string };
  // From a spell, whatever part (Spell Resistance, "damage from spells").
  spell?: boolean;
  nonlethal?: boolean;
  holdVictory?: boolean;
  holdMorale?: boolean;
  crit?: boolean;
  concentrationDisadvantage?: boolean;
}): Record<string, unknown> {
  const { campaign, turn, encounter, enemy, parts, sheets, sheetsById, weapon } = input;
  const ignored = (type: string) => Boolean(input.ignoreTypes?.types.some((wanted) => textKey(wanted) === textKey(type)));
  // A character on the foes' side sets aside the same types' resistance.
  const ignoredTypes = [...(weapon.ignoreResistanceBy && parts[0]?.type ? [parts[0].type] : []), ...parts.slice(1).map((part) => part.type).filter(ignored)];
  if (isSheetFoe(enemy)) {
    return applySheetFoeBlow(campaign, turn, encounter, enemy, {
      amount: parts.reduce((sum, part) => sum + part.amount, 0),
      parts,
      ...(weapon.magical ? { magical: true } : {}),
      ...(weapon.silvered ? { silvered: true } : {}),
      ...(weapon.adamantine ? { adamantine: true } : {}),
      ...(weapon.goodWielder ? { goodWielder: true } : {}),
      ...(input.spell || weapon.spell ? { spell: true } : {}),
      ...(ignoredTypes.length ? { ignoreResistanceTo: ignoredTypes.join(", ") } : {}),
      ...(input.crit ? { crit: true } : {}),
      ...(input.nonlethal ? { nonlethal: true } : {}),
    }, sheets, sheetsById, input.holdVictory === true);
  }
  // A creature that resists everything (petrified) is halved once, by
  // applyEnemyDamage, not once per part.
  const resistAll = resistsAllDamage(enemy.conditions);
  const spell = input.spell === true || weapon.spell === true;
  const byType = parts.map((part, index) => ({
    ...part,
    ...meetEnemyPart(
      campaign.id,
      enemy,
      part.amount,
      part.type,
      index === 0 ? { ...weapon, spell, partOfBlow: true } : { magical: true, spell, partOfBlow: true, ...(ignored(part.type) ? { ignoreResistanceBy: input.ignoreTypes?.by } : {}) },
    ),
  }));
  const landed = byType.reduce((sum, part) => sum + part.amount, 0);
  const absorbed = byType.reduce((sum, part) => sum + part.absorbed, 0);
  let applied: Record<string, unknown> =
    landed > 0
      ? applyEnemyDamage(campaign, turn, encounter, enemy, landed, sheets, sheetsById, undefined, {
          magical: true,
          ...(input.nonlethal ? { nonlethal: true } : {}),
          ...(input.holdVictory ? { holdVictory: true } : {}),
          ...(input.holdMorale ? { holdMorale: true } : {}),
          ...(input.crit ? { crit: true } : {}),
          // The total lands untyped, so a radiant part says so itself
          // (Undead Fortitude: "unless the damage is radiant").
          ...(byType.some((part) => part.amount > 0 && /radiant/i.test(part.type)) ? { radiant: true } : {}),
          blowTypes: byType.filter((part) => part.amount > 0).map((part) => part.type),
          blowParts: byType.filter((part) => part.amount > 0).map((part) => ({ type: part.type, amount: part.amount })),
          ...(input.concentrationDisadvantage ? { concentrationDisadvantage: true } : {}),
        })
      : {
          ok: true,
          name: enemy.displayName,
          hp: `${enemy.currentHp}/${enemy.maxHp}`,
          health: foeHealth(enemy),
          damageApplied: 0,
        };
  if ("error" in applied) {
    return applied;
  }
  const after = getEnemy(enemy.id);
  if (absorbed > 0 && after && after.status === "alive") {
    const healed = patchEnemyHp(after.id, Math.min(enemyHpCap(after), after.currentHp + absorbed), "alive") ?? after;
    applied = {
      ...applied,
      hp: `${healed.currentHp}/${healed.maxHp}`,
      health: foeHealth(healed),
      absorbed: healed.currentHp - after.currentHp,
    };
  }
  return {
    ...applied,
    damageApplied: resistAll ? Math.floor(landed / 2) : landed,
    damageByType: byType.map(
      (part) => `${part.amount} ${part.type || "untyped"}${part.note ? ` (${part.note})` : ""}`,
    ),
  };
}

// A creature's blow (enemy-hit.ts blowByType) landing on another creature: a
// creature fighting for the party (Dominate Person) or a faction's at its
// rival, on enemy_attack and on an opportunity attack. A blow of several
// types meets the target's defences part by part (SRD 5.1, Damage
// Resistance), as a character's blow does; it landed untyped, so a
// dominated hell hound's fire went whole through a fire-resistant creature.
// `dealt` is the blow after what shrinks it (Ray of Enfeeblement).
export function landCreatureBlow(input: {
  campaign: Campaign;
  turn: DmTurn;
  encounter: Encounter;
  target: EncounterEnemy;
  dealt: number;
  blow: { type: string | undefined; parts: Array<{ amount: number; type: string }> | null };
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
  crit: boolean;
  magical: boolean;
  holdVictory?: boolean;
}): Record<string, unknown> {
  const { campaign, turn, encounter, target, dealt, blow, sheets, sheetsById } = input;
  if (blow.parts) {
    return landTypedParts({
      campaign,
      turn,
      encounter,
      enemy: target,
      parts: scaledParts(blow.parts, dealt),
      sheets,
      sheetsById,
      weapon: { magical: input.magical },
      crit: input.crit,
      ...(input.holdVictory ? { holdVictory: true } : {}),
    });
  }
  return applyEnemyDamage(campaign, turn, encounter, target, dealt, sheets, sheetsById, blow.type, {
    crit: input.crit,
    ...(input.magical ? { magical: true } : {}),
    ...(input.holdVictory ? { holdVictory: true } : {}),
  });
}

// The creature still standing that a damage roll's target names, or null.
function standingTarget(encounter: Encounter, targetEnemyRef: string) {
  const enemy = resolveTargetFoe(encounter.campaignId, encounter, targetEnemyRef);
  return enemy && enemy.status === "alive" ? enemy : null;
}

// Whether the server lands a damage roll that names this target itself as
// the roll resolves (autoApplyDamageRoll below): a fight is running and the
// name is a creature still standing in it. Asked by the two sites that put
// such a roll on record for an AI GM's request_roll (invoke-roll.ts,
// pending-roll-land.ts), before they record it: a roll the server lands is
// not marked as asked for, since nothing of it is left for the GM to send
// (roll-record.ts `asked`). One it cannot land is answered with a warning
// that tells the GM to send the total, and is marked so the total pays.
export function serverLandsDamageRoll(campaignId: string, targetEnemyRef: string): boolean {
  const encounter = getActiveEncounter(campaignId);
  return Boolean(encounter && standingTarget(encounter, targetEnemyRef));
}

// A resolved damage roll that names its target: apply it before the model
// even sees the number. Returned payload merges into the roll's tool result.
export function autoApplyDamageRoll(
  campaign: Campaign,
  turn: DmTurn,
  targetEnemyRef: string,
  roll: StoredRoll,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  damageType?: string,
  blow?: DamageBlow,
): Record<string, unknown> {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return { warning: "No active encounter; this damage was not applied to anyone." };
  }
  const enemy = standingTarget(encounter, targetEnemyRef);
  if (!enemy) {
    return {
      warning: `targetEnemyId "${targetEnemyRef}" matched no living enemy; the damage was NOT applied. Call apply_damage with an exact enemyId from GAME STATE.`,
    };
  }
  // Whose dice they are, for what a fall pays its killer (foe-falls.ts). A
  // pet's are not its owner's own.
  const roller = roll.attacker?.kind === "sheet" ? { kind: "sheet" as const, ref: roll.attacker.id } : null;
  const result = landRoll(roll.id, enemy.id, () =>
    withActor(roller, () => applyBlow(campaign, turn, encounter, enemy, roll, sheets, sheetsById, damageType, blow)),
  );
  if (!("error" in result)) {
    result.note = result.dead
      ? `${enemy.displayName} is slain; the server already applied this damage. Do NOT call apply_damage for this hit.`
      : `The server already applied this damage to ${enemy.displayName}. Do NOT call apply_damage for this hit.`;
  }
  return result;
}

// What a blow did beyond the creature it struck, for a door that puts its
// result into sentences for the GM: whose nerve it broke (morale.ts), and who
// is still there once the fight is won (cast-foes.ts). A player's own dice
// told neither, so the GM swung with creatures that had broken. And what the
// beaten had on them (carried-logic.ts, kit-logic.ts), which is on no sheet
// until the GM grants it.
export function sideLines(applied: Record<string, unknown>): string[] {
  return [applied.morale, applied.stillStanding, applied.prize, applied.carried].filter((line): line is string => typeof line === "string" && line.length > 0);
}

// What a call that strikes several creatures says of the fight one of them
// ended by falling, for its own result.
export function endingOf(applied: Record<string, unknown>): Record<string, unknown> {
  return applied.encounterOver
    ? {
        encounterOver: true,
        ...(applied.turnsOver ? { turnsOver: applied.turnsOver } : {}),
        outcome: applied.outcome,
        ...(applied.xpAwarded ? { xpAwarded: applied.xpAwarded } : {}),
        ...(applied.stillStanding ? { stillStanding: applied.stillStanding } : {}),
        ...(applied.prize ? { prize: applied.prize } : {}),
        ...(applied.carried ? { carried: applied.carried } : {}),
      }
    : {};
}

// Physical-dice variant, called from the pending-rolls route when a player
// submits a targeted damage roll. Returns the summary the resumed turn
// surfaces to the model (stored in pending_rolls.combat_note).
export function applyPendingDamageRoll(pending: PendingRoll, roll: StoredRoll): string | null {
  if (!pending.targetEnemyId) {
    return null;
  }
  const campaign = getCampaignById(pending.campaignId);
  const turn = getDmTurn(pending.turnId);
  if (!campaign || !turn) {
    return null;
  }
  const sheets = listSheets(campaign.id);
  const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  const applied = autoApplyDamageRoll(
    campaign,
    turn,
    pending.targetEnemyId,
    roll,
    sheets,
    sheetsById,
    pending.attack?.damageType,
    pending.attack
      ? {
          magical: pending.attack.magical,
          riders: pending.attack.riders,
          crit: pending.attack.crit,
          critExtraDice: pending.attack.critExtraDice,
          nonlethal: (pending.attack as { nonlethal?: boolean }).nonlethal === true,
          material: (pending.attack as { material?: WeaponMaterial }).material,
        }
      : undefined,
  );
  if (typeof applied.warning === "string") {
    return applied.warning;
  }
  if ("error" in applied) {
    return null;
  }
  const byType = Array.isArray(applied.damageByType)
    ? ` (${(applied.damageByType as string[]).join(", ")})`
    : "";
  const parts = [
    `The server already applied this ${roll.total} damage${byType} to ${String(applied.name)} (now ${
      applied.dead ? "SLAIN" : String(applied.health)
    }).`,
  ];
  parts.push(...fallLines(applied));
  if (applied.encounterOver) {
    parts.push(`The encounter ended: ${String(applied.outcome)}. XP was awarded automatically. ${TURNS_OVER}`);
  }
  parts.push(...sideLines(applied));
  parts.push("Do NOT call apply_damage for this hit; narrate from this state, in words: no hit points and no damage figure.");
  return parts.join(" ");
}
