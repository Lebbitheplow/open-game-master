// The acts of a post, apart from what its hero says aloud. Pure.

// What a line holds between double quotation marks, of any script's kind: the
// words a character says aloud. A mark left open runs to the end of its line.
export const SPOKEN_SPAN = /["“”«»„‹›「」『』][^"“”«»„‹›「」『』\n]*["“”«»„‹›「」『』]?/gu;

// A text with the words its characters say aloud set aside, line by line.
export function spokenAside(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(SPOKEN_SPAN, " "))
    .join("\n");
}

// A word that takes the next few back: "I'm not staying at the gap", "nobody
// goes alone", "he doesn't go alone".
const TAKEN_BACK = /(?:\b(?:not|never|nobody|no one|none|without|rather than|instead of|stop|stops)\b|n['’]t\b)(?:\s+[\w'’]+){0,3}\s*$/i;

// Whether the pattern stands in the text and is not taken back just before.
export function says(text: string, pattern: RegExp): boolean {
  const all = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
  return [...text.matchAll(all)].some((found) => !TAKEN_BACK.test(text.slice(Math.max(0, found.index - 60), found.index)));
}
