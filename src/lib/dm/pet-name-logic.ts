// What a pet's name may be, and when a name nobody wrote down is one
// (pet-name.ts). Pure.

import { textKey, words } from "@/lib/language/text-logic";
import type { SheetPet } from "@/lib/schemas/sheet";

export const PET_NAME_MAX = 60;

// A pet still called by what it is ("Imp", "Drake"): nobody has named it.
export const unnamed = (pet: Pick<SheetPet, "name" | "form">): boolean => textKey(pet.name) === textKey(pet.form);

// Words that say what a creature is and not who: "the imp familiar", "her
// wolf companion". None of them is a name.
const KIND_WORDS = new Set(["a", "an", "the", "his", "her", "their", "my", "its", "pet", "familiar", "companion", "beast", "creature", "animal", "mount", "steed", "drake", "celestial", "fey", "fiend", "of", "chain", "spirit"]);

export function readsAsName(name: string, pet: Pick<SheetPet, "form">): boolean {
  const kinds = words(pet.form).map(textKey);
  const said = words(name).map(textKey);
  return said.length > 0 && said.length <= 4 && name.trim().length <= PET_NAME_MAX && said.some((word) => !KIND_WORDS.has(word) && !kinds.includes(word));
}

// A per-turn mark keyed by the pet's name ("familiar:imp"), under its new
// one: renamed in the middle of a turn, a pet that has attacked has attacked.
export function renamedMark(mark: string, was: string, now: string): string {
  const tail = `:${textKey(was)}`;
  return mark.endsWith(tail) ? `${mark.slice(0, -tail.length)}:${textKey(now)}` : mark;
}
