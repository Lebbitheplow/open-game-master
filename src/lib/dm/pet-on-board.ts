// The creature behind a pet's token (battlemap/pet-ref.ts): its record on its
// owner's sheet, its size on the squares, and whether it threatens. Database
// reads only, for the lowest layers of the board (board-reach.ts,
// attack-spatial.ts): it must import neither.

import { footprintForSize, type Footprint } from "@/lib/battlemap/footprint";
import { isPetToken, petRef, petRefParts } from "@/lib/battlemap/pet-ref";
import type { BattleToken } from "@/lib/battlemap/types";
import { getSheetById } from "@/lib/db/sheets";
import { effectiveSpeed, isIncapacitated } from "@/lib/dm/condition-logic";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";
import { findShapeForm } from "@/lib/srd/beast-forms";
import { isConditionNamed } from "@/lib/srd/feature-names";

export function petOfRef(refId: string): { owner: CharacterSheet; pet: SheetPet } | null {
  const parts = petRefParts(refId);
  const owner = parts ? getSheetById(parts.ownerId) : null;
  const pet = owner?.pets.find((entry) => textKey(entry.name) === parts?.key);
  return owner && pet ? { owner, pet } : null;
}

// A pet a call names beside the creatures: by its board ref, or by its name
// on one of these sheets.
export function petNamedOn(sheets: readonly CharacterSheet[], wanted: string): string | null {
  const ref = wanted.trim();
  if (petOfRef(ref)) {
    return ref;
  }
  const key = textKey(ref);
  const owner = key ? sheets.find((sheet) => sheet.pets.some((pet) => textKey(pet.name) === key)) : undefined;
  return owner ? petRef(owner.id, ref) : null;
}

// Whether the argument door (arg-coerce.ts doorArgs) lets a pet's name through
// a list of character ids: an area's, whose handler (aoe-damage.ts) reads it.
export const petInArea = (tool: string, key: string, ref: string, sheets: readonly CharacterSheet[]): boolean =>
  tool === "aoe_damage" && key === "characterIds" && petNamedOn(sheets, ref) !== null;

// The tools whose call says "this character's pet" with a field of its own.
// The two condition tools tell the storyteller of none: the pet's name alone
// says it, and is written here.
const PET_FIELD: Readonly<Record<string, readonly [who: string, pet: string]>> = {
  apply_damage: ["characterId", "petName"],
  cast_at_player: ["characterId", "petName"],
  clear_condition: ["characterId", "petName"],
  enemy_attack: ["targetCharacterId", "targetPet"],
  heal: ["characterId", "petName"],
  pet_attack: ["characterId", "petName"],
  request_roll: ["characterId", "petName"],
  set_condition: ["characterId", "petName"],
  take_action: ["characterId", "petName"],
};

// A call that names a pet where its owner goes, read as the owner and their
// pet: the board shows it as a figure with a name of its own, and "Ledger"
// attacked, hurt or healed was answered with a list of the heroes.
export function petInOwnersPlace(tool: string, args: Record<string, unknown>, sheets: () => readonly CharacterSheet[]): Record<string, unknown> {
  const [who, pet] = PET_FIELD[tool] ?? [];
  const said = who ? args[who] : undefined;
  if (!who || !pet || typeof said !== "string" || !said.trim() || args[pet]) {
    return args;
  }
  const party = sheets();
  if (party.some((sheet) => sheet.id === said.trim() || textKey(sheet.name) === textKey(said))) {
    return args;
  }
  const found = petOfRef(petNamedOn(party, said) ?? "");
  return found ? { ...args, [who]: found.owner.id, [pet]: found.pet.name } : args;
}

// Its bond's own size (a drake grown by Bond of Fang and Scale), else its
// form's: a dire wolf fills four squares at its ranger's side as at a foe's.
export const petSize = (pet: Pick<SheetPet, "size" | "form">): string => (pet.size ?? findShapeForm(pet.form)?.size ?? "Medium").toLowerCase();

export function petFootprint(refId: string): Footprint {
  const found = petOfRef(refId);
  return found ? footprintForSize(petSize(found.pet)) : 1;
}

type Standing = Pick<SheetPet, "hp" | "pocketed" | "conditions">;

// Up and able to act: an ally beside a target (Pack Tactics, Sneak Attack).
export const petStandsAble = (pet: Standing): boolean => pet.hp > 0 && !pet.pocketed && !isIncapacitated(pet.conditions ?? []);

// Able to see as well: it flanks, and crowds a bowman (SRD 5.1).
export const petThreatens = (pet: Standing): boolean => petStandsAble(pet) && !(pet.conditions ?? []).some((entry) => isConditionNamed(entry, "blinded"));

// Its flying speed in feet: its bond's, its form's, or the one its record's
// words give (a workshop creature), 0 for one that stays on the ground.
export function petFlyFeet(pet: Pick<SheetPet, "fly" | "form" | "notes">): number {
  return pet.fly ?? findShapeForm(pet.form)?.speeds.fly ?? Number(/\bfly (\d+) ft\b/i.exec(pet.notes ?? "")?.[1] ?? 0);
}

// Held to its square: grappled, restrained, paralyzed, down.
export const petHeld = (pet: SheetPet): boolean =>
  pet.hp <= 0 || effectiveSpeed(pet.conditions ?? [], Math.max(pet.speed, petFlyFeet(pet), 5), true) === 0;

// Whether a token is a pet at this character's heel, which makes way for
// them: its owner walks through it and onto its square as if it were not
// there, and it settles beside them again (pet-walk.ts callToHeel).
export function stepsAside(token: Pick<BattleToken, "kind" | "refId">, sheetId: string): boolean {
  if (!isPetToken(token) || petRefParts(token.refId)?.ownerId !== sheetId) {
    return false;
  }
  const pet = petOfRef(token.refId)?.pet;
  return Boolean(pet && !pet.away && !petHeld(pet));
}
