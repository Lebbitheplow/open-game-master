// A drake the damage dropped to 0 hit points, whose ranger's reaction would
// have left it standing. Reflexive Resistance (Drakewarden, Perfected Bond) is
// taken "when you or your drake takes damage" and gives the one hurt
// resistance to that damage, so it is answered while the damage lands: a drake
// that half of it would not have dropped never dropped. The engine lands the
// damage first and the drake is gone from its ranger (pet-tools.ts hurtPet), so
// the trigger keeps the drake as it stood, and the ranger as they sat on it,
// and the reaction puts both back.

import type { Campaign } from "@/lib/db/campaigns";
import { getMounts, setMount } from "@/lib/db/mounts";
import { publishPersisted } from "@/lib/events";
import { openTriggers, kindOf, type LastSave, type PetGone } from "@/lib/dm/last-save";
import type { CharacterSheet, FullPatchSheetInput, SheetPet } from "@/lib/schemas/sheet";
import type { MountState } from "@/lib/srd/mounts";
import { heldReaction } from "@/lib/srd/authored-effects";
import { textKey } from "@/lib/language/text-logic";
import { removeConditions, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { PRONE } from "@/lib/dm/vitals-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";

export const liesProne = (conditions: readonly string[]): boolean => conditions.some((entry) => isConditionNamed(entry, PRONE));

// The hit points the pet has left with resistance to this damage.
export const sparedHp = (pet: Pick<SheetPet, "hp">, dealt: number): number => pet.hp - Math.floor(dealt / 2);

// What the trigger keeps of a pet this damage took, or null when half of it
// would have taken the pet as well: no reaction saves that one.
export function petGone(pet: SheetPet, dealt: number, rode?: { mount: MountState; prone: boolean; fall: unknown }): PetGone | null {
  if (sparedHp(pet, dealt) <= 0) {
    return null;
  }
  const fall = (rode?.fall ?? {}) as { reaction?: string };
  return { pet, ...(rode ? { mount: rode.mount, wasProne: rode.prone, landed: Boolean(fall.reaction) } : {}) };
}

const openGone = (campaignId: string, ownerId: string): LastSave[] =>
  openTriggers(campaignId).filter((record) => kindOf(record) === "pet_damage" && record.characterId === ownerId && record.gone && !(record.answered ?? []).length);

// Whether this character's pet dropped this turn to damage their reaction can
// still answer.
export const petDropped = (campaignId: string, ownerId: string): boolean => openGone(campaignId, ownerId).length > 0;

// Whether the reaction this rider has spent this round went on landing on
// their feet as the drake fell from under them, and `feature` is the one that
// spares the drake. Sparing it undoes that fall, so the one reaction is
// theirs to take this way instead.
export function landingGivesWay(campaignId: string, rider: CharacterSheet, feature: string): boolean {
  const does = heldReaction(rider, feature)?.reaction.does;
  return does?.kind === "resist_instance" && Boolean(does.bond) && openGone(campaignId, rider.id).some((record) => record.gone?.landed);
}

// The pet back with its owner, and the rider back on it. The patch is the
// caller's to write, with its own audit.
export function petBackPatch(owner: CharacterSheet, gone: PetGone, hp: number): FullPatchSheetInput {
  const patch: FullPatchSheetInput = { pets: [...owner.pets, { ...gone.pet, hp }] };
  if (gone.mount && !gone.wasProne && liesProne(owner.conditions)) {
    const up = removeConditions(owner.conditions, owner.conditionMeta as ConditionMetaMap, [PRONE]);
    return { ...patch, conditions: up.conditions, conditionMeta: up.meta as FullPatchSheetInput["conditionMeta"] };
  }
  return patch;
}

export function backInTheSaddle(campaign: Campaign, owner: Pick<CharacterSheet, "id">, gone: PetGone): boolean {
  if (!gone.mount || getMounts(campaign.id)[owner.id]) {
    return false;
  }
  setMount(campaign.id, owner.id, gone.mount);
  publishPersisted(campaign.id, "mounts_updated", { mounts: getMounts(campaign.id) });
  return true;
}

export const sameNamed = (pets: readonly SheetPet[], name: string): SheetPet | undefined => pets.find((entry) => textKey(entry.name) === textKey(name));
