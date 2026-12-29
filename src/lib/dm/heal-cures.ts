// What a healing spell ends besides the hit points it restores (SRD 5.1):
//
//   Heal: "This spell also ends blindness, deafness, and any diseases
//   affecting the target."
//   Mass Heal: "Each creature healed by this spell is also cured of all
//   diseases and any effect making it blinded or deafened."
//
// Their mechanics rows carry it as `cures` with `all` (spell-mech-rows.ts),
// as the restoration spells do; the heal tool only healed, and a blinded,
// plague-sick hero got 70 hit points and stayed blind and sick. A disease
// ends as Lesser Restoration ends one: the conditions it keeps on the sheet
// go, and its record with them (afflictions.ts).
//
// A pet stands in for its owner in the casting (pet-heal.ts), so its own
// conditions are asked and written on its record: read off the sheet, Heal on
// a blinded wolf ended its ranger's blindness and left the wolf blind.
//
// Kept apart from cure-spell.ts, which the heal tool's module (and so
// mutations.ts) must not import.
import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { insertSheetAudit } from "@/lib/db/sheet-audit";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { afflictionConditionsFor } from "@/lib/dm/afflictions";
import { removeConditions, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { isConditionNamed } from "@/lib/srd/feature-names";

// The same on the caster's word for a pet, on its record on the owner's sheet.
// Returns what ended.
export function endPetCures(campaign: Campaign, turnId: string, input: { caster: CharacterSheet; owner: CharacterSheet; pet: string; spell: string; cures: { conditions: string[] } }): string[] {
  const owner = getSheetById(input.owner.id) ?? input.owner;
  const pet = owner.pets.find((entry) => entry.name === input.pet);
  // A pet keeps no record of an affliction (afflictions.ts): its disease is the
  // condition by that name.
  const wanted = input.cures.conditions.map((entry) => (entry === "disease" ? "diseased" : entry));
  const ended = (pet?.conditions ?? []).filter((held) => wanted.some((entry) => isConditionNamed(held, entry)));
  if (!pet || !ended.length) {
    return [];
  }
  const cleared = removeConditions(pet.conditions ?? [], (pet.conditionMeta ?? {}) as ConditionMetaMap, ended);
  const patch = { pets: owner.pets.map((entry) => (entry === pet ? { ...entry, conditions: cleared.conditions, conditionMeta: cleared.meta } : entry)) };
  writeCure(campaign, turnId, owner, patch, { spell: input.spell, pet: pet.name, ended }, `${input.spell} cast by ${input.caster.name}`);
  return ended;
}

function writeCure(campaign: Campaign, turnId: string, before: CharacterSheet, patch: Parameters<typeof patchSheet>[1], delta: Record<string, unknown>, reason: string) {
  const updated = patchSheet(before.id, patch);
  const entry = insertSheetAudit({ campaignId: campaign.id, characterId: before.id, turnId, kind: "clear_condition", delta, reason, seq: allocateSeq(campaign.id), before, patch });
  publishPersisted(campaign.id, "sheet_audit", { entry, characterName: before.name });
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

// Ends on the target every condition the spell's `cures` names that it
// holds ("disease": each disease's conditions). Returns what ended.
export function endHealCures(
  campaign: Campaign,
  turnId: string,
  input: { caster: CharacterSheet; target: CharacterSheet; spell: string; cures: { conditions: string[] } },
): string[] {
  const fresh = getSheetById(input.target.id) ?? input.target;
  const ended = [
    ...new Set(
      input.cures.conditions.flatMap((entry) =>
        entry === "disease" ? afflictionConditionsFor(campaign.id, fresh, "disease") : fresh.conditions.filter((held) => isConditionNamed(held, entry)),
      ),
    ),
  ];
  if (!ended.length) {
    return [];
  }
  const cleared = removeConditions(fresh.conditions, fresh.conditionMeta, ended);
  const patch = { conditions: cleared.conditions, conditionMeta: cleared.meta };
  writeCure(campaign, turnId, fresh, patch, { spell: input.spell, ended }, `${input.spell} cast by ${input.caster.name}`);
  return ended;
}
