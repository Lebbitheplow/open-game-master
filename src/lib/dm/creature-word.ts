import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getSheetById } from "@/lib/db/sheets";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";
import { maxHpCannotFall } from "@/lib/dm/ar-ws-inured-logic";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { effectiveMaxHp, type ConditionMeta } from "@/lib/dm/condition-logic";
import { killOutright } from "@/lib/dm/death";
import { deathWardPatch } from "@/lib/dm/spell-effects";
import { layPetCondition } from "@/lib/dm/pet-condition-lay";
import { hurtPet } from "@/lib/dm/pet-tools";
import { handleSetCondition } from "@/lib/dm/set-condition";
import { summonAfterDamage } from "@/lib/dm/summon-store";
import type { SpellMech } from "@/lib/srd/spell-mech-types";

// What the hit points of a creature's target decide, on the character's side
// (SRD 5.1): Power Word Kill, Power Word Stun and the maximum Harm lowers.
// spell-riders.ts settles the same rows for a character's own casting on a
// creature. Without it cast_at_player asked the Game Master for Power Word
// Kill's dice, stunned a hero of any hit points on a failed save, and left
// Harm's maximum whole.

const HOUR_ROUNDS = 600;

type Tiers = NonNullable<NonNullable<SpellMech["riders"]>["hpTiers"]>;

// The hit points a spell reads: the beast's while a druid wears one.
export const hitPointsNow = (sheet: CharacterSheet): number => sheet.wildShape?.beastHp ?? sheet.currentHp;

// Whether a spell with no save and no roll kills by hit points alone.
export function wordOfDeath(mech: SpellMech | null | undefined): number | null {
  const tiers: Tiers = mech?.resolution === "auto" && mech.noDamage ? (mech.riders?.hpTiers ?? []) : [];
  return tiers.find((tier) => tier.dies)?.atMost ?? null;
}

export function unmovedByWord(name: string, spell: string, atMost: number): string {
  return `${name} has more than ${atMost} hit points; ${spell} has no effect on them.`;
}

// "If the creature you choose has 100 hit points or fewer, it dies.
// Otherwise, the spell has no effect." Death Ward answers it: "that effect is
// instead negated against the target, and the spell ends."
export function speakDeath(campaign: Campaign, turn: DmTurn, target: CharacterSheet, spell: string, atMost: number): Record<string, unknown> {
  const sheet = getSheetById(target.id) ?? target;
  if (hitPointsNow(sheet) > atMost) {
    return { note: unmovedByWord(sheet.name, spell, atMost) };
  }
  const ward = deathWardPatch(sheet);
  if (ward) {
    patchSheetAudited(campaign.id, sheet.id, { conditions: ward.conditions, conditionMeta: ward.conditionMeta }, { kind: "clear_condition", reason: `Death Ward turned ${spell} aside`, delta: { condition: "death ward" } });
    return { deathWard: true, note: `Death Ward turns ${spell} aside: ${sheet.name} is unharmed, and the ward ends.` };
  }
  const vanished = summonAfterDamage(campaign, sheet, true, sheet.currentHp);
  if (vanished) {
    return { dropped: true, vanished };
  }
  killOutright(campaign, turn.id, sheet, spell);
  return { dead: true, dropped: true, hp: `0/${effectiveMaxHp(sheet)}`, note: `${sheet.name} dies.` };
}

// The same word at a pet, whose record keeps no death ward.
export function speakDeathAtPet(campaign: Campaign, owner: CharacterSheet, pet: SheetPet, spell: string, atMost: number): Record<string, unknown> {
  if (pet.hp > atMost) {
    return { note: unmovedByWord(pet.name, spell, atMost) };
  }
  const { ok: _ok, pet: _pet, damage: _damage, down: _down, ...landed } = hurtPet(campaign, owner, pet, { parts: [{ amount: pet.hp }], magical: true, death: true });
  void [_ok, _pet, _damage, _down];
  return { dead: true, ...landed, note: `${pet.name} dies.` };
}

// "If the target fails the saving throw, its hit point maximum is reduced for
// 1 hour by an amount equal to the necrotic damage it took." The spell and
// its caster are kept on the mark, so what removes a disease finds it
// (afflictions.ts).
const shrunk = (spell: string, casterId: string, taken: number): [string, ConditionMeta] => [`max hp reduced (-${taken})`, { spell, source: casterId, rounds: HOUR_ROUNDS }];

export function shrinkMaximum(campaign: Campaign, turn: DmTurn, target: CharacterSheet, use: { spell: string; casterId: string }, taken: number): string | null {
  const sheet = getSheetById(target.id) ?? target;
  // The beast's hit points took it, and a beast's record keeps no maximum.
  const drop = sheet.wildShape ? 0 : Math.min(taken, effectiveMaxHp(sheet) - 1);
  if (drop <= 0 || sheet.deathSaves?.dead) {
    return null;
  }
  const fixed = maxHpCannotFall(sheet);
  if (fixed) {
    return `${sheet.name}'s hit point maximum cannot be reduced (${fixed}).`;
  }
  const [condition, spellEffect] = shrunk(use.spell, use.casterId, drop);
  const laid = handleSetCondition(campaign, turn.id, sheet, { condition, sourceEnemyId: use.casterId }, use.spell, { spellEffect });
  return "error" in laid ? String(laid.error) : `${sheet.name}'s hit point maximum drops by ${drop} to ${effectiveMaxHp(getSheetById(sheet.id) ?? sheet)} for an hour.`;
}

export function shrinkPetMaximum(campaign: Campaign, owner: CharacterSheet, pet: SheetPet, use: { spell: string; casterId: string }, taken: number): string | null {
  const drop = Math.min(taken, pet.maxHp - 1);
  if (drop <= 0) {
    return null;
  }
  const [condition, meta] = shrunk(use.spell, use.casterId, drop);
  const laid = layPetCondition(campaign, owner, pet, { condition, meta, magical: true });
  return "error" in laid ? laid.error : `${pet.name}'s hit point maximum drops by ${drop} to ${pet.maxHp - drop} for an hour.`;
}
