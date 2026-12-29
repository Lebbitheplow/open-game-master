// What changed in the table's state since the narrator last read it whole.
//
// The state stands before the transcript (prompt.ts nowLast, fightStateLast),
// so one changed line there has a narrator that keeps the prompt it read go
// through the rest of the state and the whole transcript again. In a recorded
// campaign of 240 turns (2026-12-28) a ticked waypoint, a fact recalled or let
// go, a coin spent or the last five rolls did that before nearly every second
// turn: 12,000 to 19,000 tokens and 30 to 45 seconds each, most of it waited
// for by a player. Moving the lines that change most would have left three in
// four of those. So the state is left as it was read, and what changed since
// is told after the transcript, each line whole and under its own heading,
// until that grows long enough that writing the state afresh is worth it.
//
// Pure: sections in, words out. What is kept for a table is kept-state.ts.

// The state's sections, in the order they stand. A section is its heading
// line, then its entries.
export type StateSections = readonly string[];

// The state one prompt was built on, for the next ones to stand on.
export type KeptState = {
  // The part before THIS_MOMENT_HEADING, and what of the moment stands before
  // the transcript.
  standing: StateSections;
  moment: StateSections;
  // In a fight other sections stand before the transcript (fightStateLast).
  fight: boolean;
  // Where the transcript began: once it begins elsewhere it is read again
  // anyway, and the state may as well be written afresh.
  transcriptFrom: string;
  // Whether it holds nothing an out-of-character answer, which the whole
  // table reads, is built without (turn-state.ts oocOnly).
  forTable: boolean;
};

// Opens what changed in the state since it was last written whole, first of
// what is told after the transcript, in a fight and out of one
// (prompt.ts stateOnKept).
export const CHANGED_HEADING =
  "CHANGED SINCE THE GAME STATE ABOVE WAS WRITTEN (authoritative; where the two differ, this holds):";

// How long the changes may grow before the state is written afresh. Short,
// because what follows the transcript weighs more with a model than what
// stands before it: with the whole state there the default local model wrote
// about twice as much before a plain answer (live test of 2026-12-27).
// Replayed over the 237 prompts sent ahead in that recorded campaign, 700
// tokens leaves a quarter of the reading; 500 a third, 1,000 little less.
export const CHANGES_AHEAD_TOKENS = 700;
// A turn that no read-ahead came before (its player answered at once) is told
// more rather than made to wait for the state. Both fit what is kept free
// after the transcript (prompt.ts AFTER_TRANSCRIPT_SHARE_TOKENS).
export const CHANGES_IN_TURN_TOKENS = 1_400;

// Up to this length a changed section is said again whole: shorter than
// saying which line of it moved.
const WHOLE_SECTION_CHARS = 700;
// The same for one entry with lines of its own (a hero's sheet, a world arc).
const WHOLE_ENTRY_CHARS = 500;
// What of an entry's first line names it, when only lines under it changed.
const OWNER_CHARS = 110;
const GONE_CHARS = 160;
// A heading's first mark longer than this is guidance, not a mark.
const MARK_CHARS = 60;

// Lists that hold a choice of what there is, the newest or the nearest: an
// entry that fell out of one is as true as it was, so nothing is said of it,
// unless it is no longer true at all (`gone` of stateChanges).
const CHOSEN_LISTS = ["Established facts", "GM-only facts", "On file about", "Recent rolls", "Tracked NPCs", "Private whispers you already sent", "Story so far", "Current chapter so far"];

// Whether an entry, by its first line and the heading it stood under, has
// stopped being true.
type Untrue = (entry: string, heading: string) => boolean;

const isChosen = (heading: string) => CHOSEN_LISTS.some((name) => heading.startsWith(name));
const firstLineOf = (text: string) => text.split("\n", 1)[0];
const joined = (entry: readonly string[]) => entry.join("\n");
const itself = (line: string) => line;

// What names a line: its words up to the first mark that opens what is said
// of it. "- Hessa Thorn: hostile, ..." is Hessa's line whatever she feels now.
function labelOf(line: string): string {
  const said = line.trim().replace(/^- /, "");
  const numbered = /^\d+\./.exec(said);
  if (numbered) {
    return numbered[0];
  }
  const tag = /^\[[^\]]*\]\s*/.exec(said)?.[0] ?? "";
  const rest = said.slice(tag.length);
  const end = rest.search(/[:|(]|\. /);
  return tag + (end < 0 ? rest : rest.slice(0, end)).trim();
}

// A line set in under an entry is named without its numbers too: "HP 31/52"
// and "HP 40/52" are one line.
const underLabel = (line: string) => labelOf(line).replace(/\s*[\d+-].*$/, "") || labelOf(line);
const entryLabel = (entry: readonly string[]) => labelOf(entry[0]);

// An entry with an id ("- [ev5] ...") that its section still names by that id
// is only told shorter: a planned event held back for room is still planned.
const stillNamed = (entry: readonly string[], section: string) => {
  const id = /^- \[([^\]\s]+)\]/.exec(entry[0])?.[1];
  return id !== undefined && section.split(/[\s,.:()]+/).includes(id);
};

const cut = (text: string, chars: number) => (text.length <= chars ? text : `${text.slice(0, chars).replace(/\s+\S*$/, "")}...`);

// A section's heading as a changed line carries it: its name and its first
// mark ("secret", "players do not know these"), not the guidance after it,
// which the state above has said.
function shortHeading(line: string): string {
  const open = line.indexOf("(");
  const close = line.lastIndexOf(")");
  if (open < 0 || close < open) {
    return line;
  }
  const mark = line.slice(open + 1, close).split(/[;.]/, 1)[0].trim();
  const after = line.slice(close + 1);
  const ends = after.startsWith(":") ? ":" : after;
  return mark.length > MARK_CHARS ? `${line.slice(0, open).trimEnd()}${ends}` : `${line.slice(0, open)}(${mark})${ends}`;
}

// A section's entries: a line at the margin and the lines set in under it. A
// line at the margin that opens nothing (a note's second paragraph) belongs to
// the entry before it, so it is never said without whose it is.
function entriesOf(lines: readonly string[]): string[][] {
  const entries: string[][] = [];
  for (const line of lines) {
    const opens = !/^\s/.test(line) && (/^(- |\d+\. |\[)/.test(line) || /^[^\s:(][^:(]{0,80}[:(]/.test(line));
    if (opens || !entries.length) {
      entries.push([line]);
    } else {
      entries[entries.length - 1].push(line);
    }
  }
  return entries;
}

// The fresh items the kept ones do not hold word for word, the kept ones no
// fresh one repeats, and of those the ones whose name is gone too.
function apart<T>(kept: readonly T[], fresh: readonly T[], textOf: (item: T) => string, nameOf: (item: T) => string) {
  const left = new Map<string, number>();
  for (const item of kept) {
    left.set(textOf(item), (left.get(textOf(item)) ?? 0) + 1);
  }
  const take = (item: T) => {
    const count = left.get(textOf(item)) ?? 0;
    left.set(textOf(item), Math.max(0, count - 1));
    return count > 0;
  };
  const changed = fresh.filter((item) => !take(item));
  const old = kept.filter(take);
  const names = new Set(fresh.map(nameOf));
  return { changed, old, gone: old.filter((item) => !names.has(nameOf(item))) };
}

// One entry that reads otherwise than it did: whole when it is short, else its
// name and the lines of it that changed.
function changedEntry(entry: readonly string[], old: readonly string[] | undefined): string[] {
  if (!old || joined(entry).length <= WHOLE_ENTRY_CHARS) {
    return [...entry];
  }
  const { changed, gone } = apart(old.slice(1), entry.slice(1), itself, underLabel);
  const owner = entry[0] === old[0] ? cut(entry[0], OWNER_CHARS) : entry[0];
  return [owner, ...changed, ...gone.map((line) => `  No longer so: ${cut(line.trim(), GONE_CHARS)}`)];
}

function changedSection(section: string, old: string | undefined, untrue: Untrue): string {
  const heading = firstLineOf(section);
  const chosen = isChosen(heading);
  if (old === undefined) {
    return section;
  }
  const lines = section.split("\n").slice(1);
  if (!lines.length || (!chosen && section.length <= WHOLE_SECTION_CHARS)) {
    return [lines.length ? shortHeading(heading) : heading, ...lines].join("\n");
  }
  const { changed, old: before, gone } = apart(entriesOf(old.split("\n").slice(1)), entriesOf(lines), joined, entryLabel);
  const byName = new Map(before.map((entry) => [entryLabel(entry), entry]));
  const said = [
    ...changed.flatMap((entry) => changedEntry(entry, byName.get(entryLabel(entry)))),
    ...gone.filter((entry) => (chosen ? untrue(entry[0], heading) : !stillNamed(entry, section))).map((entry) => `No longer listed: ${cut(entry[0].replace(/^- /, ""), GONE_CHARS)}`),
  ];
  return said.length ? [shortHeading(heading), ...said].join("\n") : "";
}

// Sections by name; two of one name are told apart by their order.
function named(sections: StateSections): Map<string, string> {
  const out = new Map<string, string>();
  for (const section of sections) {
    const label = labelOf(firstLineOf(section));
    let name = label;
    for (let count = 2; out.has(name); count += 1) {
      name = `${label} ${count}`;
    }
    out.set(name, section);
  }
  return out;
}

// What the fresh state says that the kept one does not, one text a section, in
// the fresh state's order. Empty when the kept one still says it all.
// `untrue`: whether an entry the lists above no longer show has stopped being
// true (a fact struck off the record), where it might only have fallen out.
export function stateChanges(kept: StateSections, fresh: StateSections, untrue: Untrue = () => false): string[] {
  const before = named(kept);
  const after = named(fresh);
  const said: string[] = [];
  for (const [name, section] of after) {
    const old = before.get(name);
    const words = old === section ? "" : changedSection(section, old, untrue);
    if (words) {
      said.push(words);
    }
  }
  for (const [name, section] of before) {
    if (after.has(name)) {
      continue;
    }
    const [heading, ...lines] = section.split("\n");
    if (!isChosen(heading)) {
      said.push(`No longer so: ${section.length <= GONE_CHARS ? section : cut(shortHeading(heading), GONE_CHARS)}`);
    } else {
      const gone = entriesOf(lines).filter((entry) => untrue(entry[0], heading));
      if (gone.length) {
        said.push([shortHeading(heading), ...gone.map((entry) => `No longer listed: ${cut(entry[0].replace(/^- /, ""), GONE_CHARS)}`)].join("\n"));
      }
    }
  }
  return said;
}
