// The SRD condition a word in the table's own language names: "vergiftet",
// "empoisonné" and "envenenado" are poisoned. A French, German or Spanish
// table reads those words on its sheets, and its GM sends them to
// set_condition. The engine knew the English names alone, so the word was
// kept as a story condition no rule applies to, and the save that binds a
// creature was never asked for (audit of 2026-12-06, C4).
//
// The words are the interface catalogs' own entries for the fifteen
// conditions, read here rather than typed again, so a corrected translation
// is the word this knows. Server code only: the catalogs are a megabyte each
// and stay out of the pages (src/lib/i18n/translate.ts).
import { CONDITIONS } from "@/lib/bestiary/kit";
import deCatalog from "@/lib/i18n/de.json";
import esCatalog from "@/lib/i18n/es.json";
import frCatalog from "@/lib/i18n/fr.json";
import { textKey } from "@/lib/language/text-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";

const CATALOGS: ReadonlyArray<{ messages: Record<string, string> }> = [frCatalog, esCatalog, deCatalog];

// [the catalog's word, the condition's id], for every word that is not the
// English id itself ("invisible" is its own word in French and Spanish).
// German's "blind" is left out: a word that only begins the English name is
// kept as a story condition, said to be one, so that a clipped "blind" or
// "poison" is sent again whole (set-condition.ts storyConditionNote), and
// this cannot tell the German word from the clipped English one.
const TABLE_WORDS: ReadonlyArray<readonly [string, string]> = CATALOGS.flatMap((catalog) =>
  CONDITIONS.flatMap((id) => {
    const word = catalog.messages[id];
    return word && !textKey(id).startsWith(textKey(word)) ? [[word, id] as const] : [];
  }),
);

// The condition a name is, whole or with a bracket note as a sheet writes
// one ("Asustado (dragón)"), or null for a name that is none of these words.
export function conditionByTableWord(written: string): string | null {
  return TABLE_WORDS.find(([word]) => isConditionNamed(written, word))?.[1] ?? null;
}
