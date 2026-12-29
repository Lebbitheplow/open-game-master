import { listSheets, listSheetsForUser } from "@/lib/db/sheets";
import { fencedLanguages } from "@/lib/dm/lore-fences-logic";
import { sealedFence, type LoreReader } from "@/lib/dm/world-lore-logic";
import { writtenIn } from "@/lib/language/table-dictionaries";
import { readsLanguage } from "@/lib/language/understands-logic";

// How a player's copy of the lore reads its passages in a language (issue
// #1609): the words where a hero of theirs reads it, else only what it is
// written in, with the page's own writing where the language has a dictionary
// (src/lib/language/table-dictionaries.ts). The heroes are read once, and only
// when a body has a passage.
export function loreReaderFor(campaignId: string, userId: string): LoreReader {
  let heroes: ReturnType<typeof listSheetsForUser> | null = null;
  return {
    reads: (language) => {
      heroes ??= listSheetsForUser(campaignId, userId).filter((sheet) => !sheet.isCompanion);
      return heroes.some((hero) => readsLanguage(hero, language));
    },
    sealed: sealedFence,
    original: writtenIn(campaignId),
  };
}

const NAMED_MAX = 4;

// What the storyteller is told as it shows a page with such a passage: who
// at the table reads it. Null for every other page, so it costs them nothing.
export function whoReads(campaignId: string, body: string): string | null {
  const languages = fencedLanguages(body);
  if (!languages.length) return null;
  const heroes = listSheets(campaignId).filter((sheet) => !sheet.isCompanion);
  return languages
    .map((language) => {
      const readers = heroes.filter((hero) => readsLanguage(hero, language)).map((hero) => hero.name);
      if (!readers.length) return `No hero reads its ${language}; they see only what it is written in.`;
      if (readers.length === heroes.length) return `Every hero reads its ${language}.`;
      const named = readers.length > NAMED_MAX ? `${readers.slice(0, NAMED_MAX).join(", ")} and ${readers.length - NAMED_MAX} more` : readers.join(", ");
      return `Its ${language} is read only by ${named}; the others see only what it is written in.`;
    })
    .join(" ");
}
