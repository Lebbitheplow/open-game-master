// The emphasis a model writes into its narration: **bold** and *italic*, or
// the same said with underscores. The chronicle used to print the marks. This is deliberately not a
// markdown engine: narration is prose, so only emphasis is read, and nothing
// here ever produces HTML (the caller renders spans).

export type InlineSpan = { text: string; bold: boolean; italic: boolean };

// A marker opens against a word and closes against a word, so "5 * 3" and a
// footnote star stay what they are.
const STARS = /(\*\*\*|\*\*|\*)(?=[^*\s])([^*]*?[^*\s])\1/g;
// An underscore also joins words (a snake_case name, a file's), so it marks
// emphasis only where the run stands clear of a letter or a digit each side.
const UNDERSCORES = /(?<![\p{L}\p{N}_])(___|__|_)(?=[^_\s])([^_]*?[^_\s])\1(?![\p{L}\p{N}_])/gu;

// A passage is cut into speech and narration before it reaches here, and a
// draft is cut off mid-stream, so half of a pair is normal. A lone ** is
// never prose; drop it rather than print it.
function dropStray(text: string): string {
  return text.replace(/\*{2,}/g, "");
}

export function parseInlineMarkdown(text: string): InlineSpan[] {
  const spans: InlineSpan[] = [];
  const push = (chunk: string, bold: boolean, italic: boolean) => {
    if (!chunk) {
      return;
    }
    const last = spans[spans.length - 1];
    if (last && last.bold === bold && last.italic === italic) {
      last.text += chunk;
    } else {
      spans.push({ text: chunk, bold, italic });
    }
  };
  // Stars first, then underscores inside each piece of what is left, so
  // **_both_** reads as both.
  const read = (piece: string, pattern: RegExp, bold: boolean, italic: boolean) => {
    const plain = (rest: string) => (pattern === STARS ? read(rest, UNDERSCORES, bold, italic) : push(dropStray(rest), bold, italic));
    let cursor = 0;
    for (const match of piece.matchAll(pattern)) {
      plain(piece.slice(cursor, match.index));
      const marks = match[1].length;
      const inner = [match[2], bold || marks >= 2, italic || marks !== 2] as const;
      if (pattern === STARS) read(inner[0], UNDERSCORES, inner[1], inner[2]);
      else push(...inner);
      cursor = match.index + match[0].length;
    }
    plain(piece.slice(cursor));
  };
  read(text, STARS, false, false);
  return spans;
}
