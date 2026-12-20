// The lines a narration put in a player character's mouth that the players
// never gave it (play-test 2026-12-19, Qwen3.6-35B). The prompt forbids
// inventing a player character's words (prompt-rules.ts), and a small model
// does it all the same: the player offered help and asked three questions,
// and the story answered for her, "Wir nehmen den Auftrag an." The claims
// reader already says who speaks each quoted line (claims-logic.ts speaker),
// so this costs no model call.
//
// A line is the player's when it shares a word with what the players wrote
// this turn: the player's own quote told back, or what they declared put
// into speech ("Sera fragt den Wirt nach Arbeit" told as "Habt Ihr Arbeit?").
// Words are compared by their first five letters, so "fragt" and "frage"
// are one, and stop words never count. A companion the GM plays is the GM's
// to voice. Pure, for the test suite.
//
// The reader's speaker is not enough to cut on: in play (r13, 2026-12-19)
// it gave six lines of the AI companion to the player's character, each
// after a sentence that named her ("Er blickt zu Sera." „Soll ich die Tür
// aufbrechen?“), and the companion's answers were lost. A line is cut only
// where the prose itself makes it the character's (pcLineCuts).
//
// Cutting takes a line out of the story the table reads, so every doubt
// keeps the line. A line of short words alone ("Ja.", "No.") is held to the
// player's every word, not to the words a search compares, which it has none
// of; and words written in English at a table of another language are
// compared with nothing.

import { searchWords, textKey } from "../language/text-logic.ts";
import { QUOTE, quotedText } from "./quote-logic.ts";
import type { SpokenLine } from "./speech.ts";

const STEM = 5;

const allWords = (text: string) => textKey(text).split(" ").filter(Boolean);

export function unsaidPlayerLines(
  spoken: readonly SpokenLine[],
  players: ReadonlySet<string>,
  playerWords: readonly string[],
  stopWords: ReadonlySet<string>,
): SpokenLine[] {
  const said = new Set(playerWords.flatMap((text) => searchWords(text, stopWords)).map((word) => word.slice(0, STEM)));
  const every = new Set(playerWords.flatMap(allWords));
  return spoken.filter((entry) => {
    if (entry.speaker.kind !== "pc" || !players.has(entry.speaker.id)) {
      return false;
    }
    const content = searchWords(entry.line, stopWords);
    if (content.length) {
      return !content.some((word) => said.has(word.slice(0, STEM)));
    }
    // Only short words and stop words ("Ja.", "No.", "Ok, go."): none is
    // compared above, so the line matched nothing, the player's own "Ja."
    // included, and was cut as invented. It is theirs when they wrote every
    // word of it.
    const line = allWords(entry.line);
    return line.length > 0 && !line.every((word) => every.has(word));
  });
}

// Whether the players wrote in English at a table of another language: two
// or more words only English's stop list holds, and more than twice those
// only the table's does (a word the two languages share, as "will" is,
// stands in one list alone). A player may write English at any table
// (turn-end-words-logic.ts), the story then tells their line in the table's
// language, and no word of the two is the same: 'Sera says: "I will stay
// with the wounded."' told as "Ich bleibe bei den Verwundeten" was cut as a
// line no player wrote.
export function writtenInEnglish(playerWords: readonly string[], tableStops: ReadonlySet<string>, englishStops: ReadonlySet<string>): boolean {
  const written = playerWords.flatMap(allWords);
  const english = written.filter((word) => englishStops.has(word) && !tableStops.has(word)).length;
  const table = written.filter((word) => tableStops.has(word) && !englishStops.has(word)).length;
  return english >= 2 && english > table * 2;
}

// Words before a name that make it no speaker ("blickt zu Sera", "looks at
// Sera"): prepositions of the table languages.
const NOT_SUBJECT = new Set(["zu", "an", "auf", "mit", "bei", "für", "von", "nach", "über", "um", "to", "at", "toward", "towards", "with", "for", "from", "on", "à", "a", "de", "vers", "avec", "pour", "con", "para", "hacia", "per", "da", "verso", "till", "med", "för", "op", "naar", "met", "voor", "na", "do", "dla"]);

const SENTENCE_END = /[.!?…]["“”»]?\s+/g;

function namesSubject(segment: string, names: readonly string[]): boolean {
  const words = segment.replace(/[,:;—–-]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 4);
  return words.some((word, at) => names.includes(word.replace(/[^\p{L}\p{M}'’-]/gu, "")) && !NOT_SUBJECT.has((words[at - 1] ?? "").toLowerCase()));
}

// The pieces of `text` to cut for a quoted `line` the reader gave the
// character called `names`, or null when the prose does not make the line
// theirs: its own tag names them as the one speaking ("„…“, fragt Sera
// leise." / "Sera sagt: „…“"), or, with no tag, the sentence just before it
// opens on their name ("Sera nickt. „…“"). A tag after the line goes with
// it, so no ", fragt sich Sera leise." is left standing.
export function pcLineCuts(text: string, line: string, names: readonly string[]): string[] | null {
  const want = line.replace(/\s+/g, " ").trim();
  for (const match of text.matchAll(QUOTE)) {
    const quoted = quotedText(match).replace(/\s+/g, " ");
    if (!want || !(quoted.includes(want) || want.includes(quoted))) {
      continue;
    }
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const ends = [...text.slice(0, start).matchAll(SENTENCE_END)];
    const sentenceStart = ends.length ? (ends[ends.length - 1].index ?? 0) + ends[ends.length - 1][0].length : 0;
    const before = text.slice(sentenceStart, start);
    const rest = text.slice(end);
    const after = /^[ \t]*(?:[,:]|[\p{Ll}])[^.!?\n]*[.!?]?/u.exec(rest)?.[0] ?? "";
    if (after.trim()) {
      return namesSubject(after, names) ? [quoted, after.trim()] : null;
    }
    if (before.trim()) {
      return namesSubject(before, names) ? [quoted] : null;
    }
    const previous = ends.length ? text.slice(ends.length > 1 ? (ends[ends.length - 2].index ?? 0) + ends[ends.length - 2][0].length : 0, sentenceStart) : "";
    return previous.trim() && names.includes(previous.trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'’-]/gu, "")) ? [quoted] : null;
  }
  return null;
}
