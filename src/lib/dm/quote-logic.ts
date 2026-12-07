// The marks prose sets words apart with, read the same way wherever the
// narration is tidied: a quotation, and a block of emphasis.
//
// Dependency-free, so the modules a test imports in plain Node (speech-prose,
// narration-tidy-logic, claims-logic) can all read it.

// A paragraph inside one pair of quotation marks of any table language, with
// no other speech mark between them, set in emphasis or not: a letter read
// out, an inscription.
const ONE_QUOTATION = /^\s*[*_]{0,3}[“"«„»][^“”"«»„]+[”"»“«][*_]{0,3}\s*$/u;

// A line, or a whole paragraph, inside one pair of emphasis marks with none
// between them: a verse set in italics line by line, a note in a hand of its
// own. A bullet's "* " opens no emphasis.
const EMPHASIS_LINE = /^[ \t]*([*_]{1,3})[^*_\s](?:[^*_\n]*[^*_\s])?\1[ \t]*$/;
const EMPHASIS_PARAGRAPH = /^\s*([*_]{1,3})[^*_\s](?:[^*_]*[^*_\s])?\1\s*$/;

// Whether every line of a paragraph is set in emphasis, or the paragraph as
// a whole is.
export function emphasisBlock(paragraph: string): boolean {
  const lines = paragraph.split("\n").filter((line) => line.trim());
  return lines.length > 0 && (EMPHASIS_PARAGRAPH.test(paragraph) || lines.every((line) => EMPHASIS_LINE.test(line)));
}

// A paragraph that is wholly words the story quotes: one quotation, or one
// block of emphasis. Read out again it is the same words on purpose (a
// letter the table asked to hear twice, a song's refrain), never a paragraph
// of the telling pasted from an earlier passage.
export function setPiece(paragraph: string): boolean {
  return ONE_QUOTATION.test(paragraph) || emphasisBlock(paragraph);
}
