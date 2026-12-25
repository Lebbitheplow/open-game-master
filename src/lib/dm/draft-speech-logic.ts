// How much of a passage still being written has its speakers settled. Who
// says a line is read from the words around it (speech.ts), and those are not
// all there while the passage streams: "Not tonight." is Marla's or Venn's by
// the sentence after it. Pure.

import { QUOTE, QUOTE_OPEN } from "@/lib/dm/speech-prose";

// A sentence that is over and has another begun after it. The end of what has
// streamed so far is no end: "Dr." may be about to become "Dr. Venn".
const SENTENCE_OVER = /[.!?…]+["'”’»)\]*_]*\s+\S/u;

// The passage up to where nothing still to come changes a line's speaker: all
// of it, or up to the last quoted line while the words after that line are
// still too few to say.
export function settledDraft(text: string): string {
  const last = [...text.matchAll(QUOTE)].at(-1);
  if (!last) {
    return "";
  }
  const after = text.slice(last.index + last[0].length);
  const open = after.search(QUOTE_OPEN);
  if (open !== -1) {
    return text.slice(0, last.index + last[0].length + open);
  }
  return after.includes("\n") || SENTENCE_OVER.test(after) ? text : text.slice(0, last.index);
}
