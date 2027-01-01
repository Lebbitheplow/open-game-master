import { heroFell } from "@/lib/characters/fallen-logic";
import { placeAway } from "@/lib/dm/party-split-logic";
import type { PartyState } from "@/lib/dm/party-logic";
import { fieldedOf } from "@/lib/player-characters";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// Who the place correction may name (PlaceCorrectionDialog.tsx) while the
// party is split up, each with where the record has them: null for whoever
// the story is with. Empty while the party is together, when there is nobody
// to choose between and nothing is asked.
export type CorrectionPerson = { id: string; name: string; place: string | null };

export function correctionPeople(
  sheets: CharacterSheet[],
  party: PartyState | undefined,
  multiCharacter: Parameters<typeof fieldedOf>[1],
  activeOf: (userId: string) => string | undefined,
): CorrectionPerson[] {
  const away = party?.away ?? [];
  if (!away.length) {
    return [];
  }
  return fieldedOf(sheets, multiCharacter, activeOf)
    .filter((sheet) => !sheet.summon && !heroFell(sheet))
    .map((sheet) => ({ id: sheet.id, name: sheet.name, place: placeAway(away, sheet.id) }));
}

// Who a correction for this place asks about, and who is picked to start:
// those the story is with, unless it is about the place the story is at,
// where only somebody recorded elsewhere can be missing. `place` is null for
// a place still to be named.
export function correctionChoices(people: readonly CorrectionPerson[], place: { name: string; isCurrent: boolean } | null): { choices: CorrectionPerson[]; picked: string[] } {
  const choices = people.filter((person) => !place || (place.isCurrent ? person.place !== null : person.place !== place.name));
  return { choices, picked: choices.filter((person) => person.place === null).map((person) => person.id) };
}

// Those the story stays with when only some of them are somewhere else.
export function storyStaysWith(people: readonly CorrectionPerson[], picked: readonly string[]): CorrectionPerson[] {
  return picked.length ? people.filter((person) => person.place === null && !picked.includes(person.id)) : [];
}
