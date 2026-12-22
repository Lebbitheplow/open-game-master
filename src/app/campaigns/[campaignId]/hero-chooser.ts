// How the hero chooser (HeroChooser.tsx, backlog F5) sorts a player's
// library, and how it names a hero's subclass. Pure, for
// scripts/test-seat-confirm.mjs.

import { subclassName } from "@/lib/content/names";
import type { Locale } from "@/lib/i18n/translate";

type Sortable = { role?: "pc" | "companion"; workshopId?: string };

export type ChooserSections<T> = {
  // The player's own heroes, as the library lists them (latest first).
  own: T[];
  // Library heroes filed under a workshop: pregens a DM wrote for an
  // adventure, or ones a bundle import brought (workshop-bundle-parts.ts).
  pregens: T[];
};

export function chooserSections<T extends Sortable>(characters: T[]): ChooserSections<T> {
  // An ally the DM plays is never a player's seat (issue 192).
  const players = characters.filter((character) => character.role !== "companion");
  return {
    own: players.filter((character) => !character.workshopId),
    pregens: players.filter((character) => Boolean(character.workshopId)),
  };
}

// The subclass after a hero's class, in the reader's language: the sheet
// stores it in English ("Life Domain"), and the names table keys it by
// class and subclass (src/lib/content/names.ts subclassName). A subclass the
// table does not carry (a workshop archetype) shows as it was stored.
export function subclassWords(classId: string, subclass: string, locale: Locale): string {
  return subclass ? ` (${subclassName(classId, subclass, locale)})` : "";
}
