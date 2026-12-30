// The engine's English sentences, read as patterns (issue #1499). The engine
// writes a line in English where it is made, because the model reads the same
// words; the place that shows it to a person knows the reader. A table there
// holds each sentence with its names as {slots}, and this turns the sentence
// into the pattern that finds those names again.
//
// Used by the refusals a route sends back (engine-lines.ts) and by the lines
// the chat and the board show. Pure and dependency-free: the browser loads it.

// A sentence that is also the catalog key it is shown as, or one that is shown
// as another key, or as several joined by a space.
export type EngineLine = string | { says: string; shows: string | readonly string[] };

export type CompiledLine = { re: RegExp; shows: readonly string[] };

const ANYTHING = ".+?";

// Each slot takes the shortest run that fits, and a slot named twice has to
// hold the same words both times. `shapes` narrows a slot to what the engine
// writes there ("\\d+" for a count), which keeps one sentence from being read
// as another and a player's own words from being read as a number.
export function compileLine(line: EngineLine, shapes: Readonly<Record<string, string>> = {}, anything = ANYTHING): CompiledLine {
  const { says, shows } = typeof line === "string" ? { says: line, shows: line } : line;
  const seen = new Set<string>();
  const source = says
    .split(/(\{\w+\})/)
    .map((piece) => {
      const slot = /^\{(\w+)\}$/.exec(piece)?.[1];
      if (!slot) return piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (seen.has(slot)) return `\\k<${slot}>`;
      seen.add(slot);
      return `(?<${slot}>${shapes[slot] ?? anything})`;
    })
    .join("");
  return { re: new RegExp(`^${source}$`, "su"), shows: typeof shows === "string" ? [shows] : shows };
}

// The first line of a table that fits the whole text, in the reader's
// language, its slots read by `read`; null when the table does not know it.
export function readLine(
  table: readonly CompiledLine[],
  text: string,
  t: (english: string, vars?: Record<string, string | number>) => string,
  read: (slot: string, value: string) => string,
): string | null {
  for (const { re, shows } of table) {
    const found = re.exec(text);
    if (!found) continue;
    const vars = Object.fromEntries(Object.entries(found.groups ?? {}).map(([slot, value]) => [slot, read(slot, value)]));
    return shows.map((key) => t(key, vars)).join(" ");
  }
  return null;
}
