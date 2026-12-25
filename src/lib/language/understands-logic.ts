// Whether a hero reads or follows a language of the world (issue #1609): the
// ones they know, by whole name, and what the SRD lets understand them all.
// Reading and hearing are told apart because the rules do: Comprehend
// Languages opens any writing the caster touches and any speech they hear,
// Tongues only speech, a warlock's Eyes of the Rune Keeper only writing.
// Pure, with relative imports, so the scripts load it without the alias.
import { holdsFeature, isConditionNamed } from "../srd/feature-names.ts";
import { textKey } from "./text-logic.ts";

export type Listener = {
  proficiencies?: { languages?: readonly string[] };
  conditions?: readonly string[];
  features?: ReadonlyArray<{ name: string }>;
  feats?: readonly string[];
};

function knows(hero: Listener, language: string): boolean {
  const wanted = textKey(language);
  return wanted !== "" && (hero.proficiencies?.languages ?? []).some((known) => textKey(known) === wanted);
}

const under = (hero: Listener, ...conditions: string[]) => (hero.conditions ?? []).some((held) => isConditionNamed(held, ...conditions));

export function readsLanguage(hero: Listener, language: string): boolean {
  return knows(hero, language) || under(hero, "comprehend languages") || holdsFeature(hero, "Eyes of the Rune Keeper");
}

export function followsLanguage(hero: Listener, language: string): boolean {
  return knows(hero, language) || under(hero, "comprehend languages", "tongues") || holdsFeature(hero, "Tongue of the Sun and Moon");
}

// What decides which passages a player's heroes read, as one text: a page
// reads its lore again when it changes. Companions are not asked, as the
// server does not (src/lib/dm/lore-reader.ts).
export function readingKey(sheets: ReadonlyArray<Listener & { userId: string; isCompanion?: boolean }>, userId: string): string {
  return sheets
    .filter((sheet) => sheet.userId === userId && !sheet.isCompanion)
    .map((hero) => [...(hero.proficiencies?.languages ?? []).map(textKey).sort(), readsLanguage(hero, "") ? "*" : ""].join(","))
    .join(";");
}
