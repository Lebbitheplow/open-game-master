import english from "../rulebook/srd-5.1.json";
import french from "../rulebook/srd-5.1-fr.json";
import spanish from "../rulebook/srd-5.1-es.json";
import german from "../rulebook/srd-5.1-de.json";
import turkish from "../rulebook/srd-5.1-tr.json";
import russian from "../rulebook/srd-5.1-ru.json";
import interfaceWords from "../i18n/de.json";
import { vocabularyOf, type Vocabulary } from "./scan-words-logic.ts";

// The words a scanned adventure is held against (scan-words-logic.ts): those
// of the rulebook in every language it is bound in, and of the app's own
// screens. Gathered the first time a scan is imported; server only.

let known: Vocabulary | null = null;

function gather(value: unknown, into: Set<string>): void {
  if (typeof value === "string") for (const word of value.toLowerCase().match(/\p{L}[\p{L}'\u2019]*/gu) ?? []) into.add(word.replace(/\u2019/g, "'"));
  else if (Array.isArray(value)) for (const each of value) gather(each, into);
  else if (value && typeof value === "object") for (const each of Object.values(value)) gather(each, into);
}

export function vocabulary(): Vocabulary {
  if (!known) {
    const words = new Set<string>();
    for (const book of [english, french, spanish, german, turkish, russian]) gather((book as { pages: unknown }).pages, words);
    gather(Object.keys(interfaceWords.messages), words);
    known = vocabularyOf(words);
  }
  return known;
}
