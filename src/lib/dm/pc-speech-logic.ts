// The lines a narration put in a player character's mouth that the players
// never gave it (play-test 2026-12-19, Qwen3.6-35B). The prompt forbids
// inventing a player character's words (prompt-rules.ts), and a small model
// does it all the same: the player offered help and asked three questions,
// and the story answered for her, "Wir nehmen den Auftrag an." The claims
// reader already says who speaks each quoted line (claims-logic.ts speaker),
// so this costs no model call.
//
// A line is the player's when it shares a word with what its own
// character's player wrote this turn: their own quote told back, or what they
// declared put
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
// of; words written in English at a table of another language are compared
// with nothing; and a line whose tag carries more of the story than who
// spoke ("..., ruft Sera und lässt ihren Streitkolben niedersausen.") stays
// with it, since the sentence cannot lose the line and keep the blow.

import { searchWords, textKey } from "../language/text-logic.ts";
import { QUOTE, quotedText } from "./quote-logic.ts";
import { tagCarriesOn } from "./speech-prose.ts";
import type { SpokenLine } from "./speech.ts";

const STEM = 5;
// How much of a line that long its player wrote (unsaidPlayerLines).
const LONG_LINE = 6;
const OWN_SHARE = 0.3;

// Small English words a line and a post share by chance: "he's away from the
// group" in a post kept "and you walk away. Scream, and you don't." in the
// hero's mouth (issue 1686). Read as stop words at an English table.
export const ENGLISH_LIGHT_WORDS: readonly string[] = ["away", "back", "here", "there", "down", "around", "over", "still", "just", "now", "then", "again"];

const allWords = (text: string) => textKey(text).split(" ").filter(Boolean);

// `wordsOf`: what the player of one character wrote this turn. A line is held
// to its own character's player, not to the table: with four players posting
// in a beat nearly every invented line shared a word with somebody's post,
// and the narrator gave heroes lines nobody typed turn after turn ("I have
// read this before, in the temple's own books", for a player who had only
// written that he reads the door; full arc run 2026-12-26). Left out, the
// whole table's words stand in, as before.
export function unsaidPlayerLines(
  spoken: readonly SpokenLine[],
  players: ReadonlySet<string>,
  playerWords: readonly string[],
  stopWords: ReadonlySet<string>,
  wordsOf?: (characterId: string) => readonly string[],
): SpokenLine[] {
  const heard = (texts: readonly string[]) => ({
    said: new Set(texts.flatMap((text) => searchWords(text, stopWords)).map((word) => word.slice(0, STEM))),
    every: new Set(texts.flatMap(allWords)),
  });
  const table = heard(playerWords);
  return spoken.filter((entry) => {
    if (entry.speaker.kind !== "pc" || !players.has(entry.speaker.id)) {
      return false;
    }
    const { said, every } = wordsOf ? heard(wordsOf(entry.speaker.id)) : table;
    const content = searchWords(entry.line, stopWords);
    if (content.length) {
      // One shared word makes a short line theirs. A longer one takes a
      // third of its words: Wren's player asked whether "this glass is the
      // same kind that took my spring", and "This isn't spring-glass. This is
      // the Waste's own glass, and it was made hot. Something burned the sea
      // off her." answered the question in her mouth, on the two words it
      // shares (full arc run 2026-12-28, #62).
      const own = [...new Set(content.map((word) => word.slice(0, STEM)))];
      const shared = own.filter((word) => said.has(word)).length;
      return own.length < LONG_LINE ? shared === 0 : shared < own.length * OWN_SHARE;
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

// The most words a tag or a lead-in holds while it only says who speaks
// ("fragt sich Sera leise", "Sera says with a tired smile"). A longer one
// tells more of the story, and is cut with nothing.
const TAG_WORDS = 6;
const wordCount = (segment: string) => segment.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

function namesSubject(segment: string, names: readonly string[]): boolean {
  const words = segment.replace(/[,:;—–-]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 4);
  return words.some((word, at) => names.includes(word.replace(/[^\p{L}\p{M}'’-]/gu, "")) && !NOT_SUBJECT.has((words[at - 1] ?? "").toLowerCase()));
}

// The quotes that are one line with the one at `at`: each tag between them
// carries the sentence on (speech-prose.ts tagCarriesOn).
function splitLine(text: string, quotes: readonly RegExpMatchArray[], at: number, longest?: number): RegExpMatchArray[] {
  const joins = (one: number) => {
    const [before, after] = [quotes[one], quotes[one + 1]];
    return Boolean(before && after) && tagCarriesOn(text.slice((before.index ?? 0) + before[0].length, after.index), longest);
  };
  let from = at;
  let to = at;
  while (joins(from - 1)) from -= 1;
  while (joins(to)) to += 1;
  return quotes.slice(from, to + 1);
}

function splitLineCuts(text: string, line: readonly RegExpMatchArray[], names: readonly string[], unsaid?: ReadonlySet<string>): { from: number; to: number; pieces: string[] } | null {
  const start = line[0].index ?? 0;
  const last = line[line.length - 1];
  const end = (last.index ?? 0) + last[0].length;
  const tag = text.slice(start + line[0][0].length, line[1].index);
  // A sentence that leads into the line, or runs on after it, tells more of
  // the story than who spoke.
  const opens = /(?:^|\n|[.!?…]["“”»]?)\s*$/u.test(text.slice(0, start));
  const closes = /[.!?…]["“”»]?$/u.test(last[0]) && !/^[ \t]*[\p{Ll},]/u.test(text.slice(end));
  if (!opens || !closes || !namesSubject(tag, names) || (unsaid && line.some((half) => !unsaid.has(quotedText(half))))) {
    return null;
  }
  return { from: start, to: end, pieces: [] };
}

// What to cut for a quoted `line` the reader gave the character called
// `names`, or null when the prose does not make the line theirs: its own tag
// names them as the one speaking ("„…“, fragt Sera leise." / "Sera sagt:
// „…“" / '"…," Sera says.'), or, with no tag, the sentence just before it
// opens on their name ("Sera nickt. „…“"). A tag after the line goes with
// it, so no ", fragt sich Sera leise." is left standing.
//
// `pieces` are cut from text[from, to) alone (claims-logic.ts
// withoutSentences): the span of the line, its lead-in and its tag. Cut from
// the whole passage, a tag's words took the first sentence that held them,
// so an earlier „Ich bleibe hier“, sagt Sera. the player did write went in
// place of the tag, which stayed behind on its own.
//
// `unsaid`: every line the players are held not to have said. A line its tag
// splits ('"Talk," Corwin says quietly, "and you walk away."') is one line: cut
// by its halves, the tag took the second quote for its own words and the
// first half stayed behind alone (issue 1686). It goes whole, or, when one
// half is the player's own, not at all. `pieces` is empty for one: the whole
// span goes.
// `silent`: their player wrote nothing at all this exchange, so what the tag
// has them do is no more theirs than the line, and its length keeps nothing
// (epic run 2027-01-01, #11: "Sable Cray's business, then," Jory says, walking
// abreast of Vesper as the lane tightens, for a player who had not posted).
export function pcLineCuts(text: string, line: string, names: readonly string[], unsaid?: ReadonlySet<string>, held: { silent?: boolean } = {}): { from: number; to: number; pieces: string[] } | null {
  const want = line.replace(/\s+/g, " ").trim();
  const quotes = [...text.matchAll(QUOTE)];
  for (const [at, match] of quotes.entries()) {
    const quoted = quotedText(match).replace(/\s+/g, " ");
    if (!want || !(quoted.includes(want) || want.includes(quoted))) {
      continue;
    }
    const split = splitLine(text, quotes, at, held.silent ? Infinity : undefined);
    if (split.length > 1) {
      return splitLineCuts(text, split, names, held.silent ? undefined : unsaid);
    }
    const start = match.index ?? 0;
    const end = start + match[0].length;
    const ends = [...text.slice(0, start).matchAll(SENTENCE_END)];
    const sentenceStart = ends.length ? (ends[ends.length - 1].index ?? 0) + ends[ends.length - 1][0].length : 0;
    const before = text.slice(sentenceStart, start);
    const rest = text.slice(end);
    // A line that closes on a comma runs on into its tag whatever letter the
    // tag opens on, as English writes it ('"We accept," Sera says.').
    const tag = quoted.endsWith(",") ? /^[ \t]*[^.!?\n]+[.!?]?/u : /^[ \t]*(?:[,:]|[\p{Ll}])[^.!?\n]*[.!?]?/u;
    const after = tag.exec(rest)?.[0] ?? "";
    if (!held.silent && (wordCount(after) > TAG_WORDS || wordCount(before) > TAG_WORDS)) {
      return null;
    }
    if (after.trim()) {
      return namesSubject(after, names) ? { from: sentenceStart, to: end + after.length, pieces: [quoted, after.trim()] } : null;
    }
    if (before.trim()) {
      return namesSubject(before, names) ? { from: sentenceStart, to: end, pieces: [quoted] } : null;
    }
    const previous = ends.length ? text.slice(ends.length > 1 ? (ends[ends.length - 2].index ?? 0) + ends[ends.length - 2][0].length : 0, sentenceStart) : "";
    return previous.trim() && names.includes(previous.trim().split(/\s+/)[0].replace(/[^\p{L}\p{M}'’-]/gu, "")) ? { from: start, to: end, pieces: [quoted] } : null;
  }
  return null;
}

// Words that are a hero's own voice where only the voice is named ("Fen's
// voice comes out of the dark"). "Hedda's man on the stool" speaks for himself,
// and what a hero reads out ("Vesper reads aloud, in a voice that carries:") is
// the paper's words.
const READS_OUT = /(?<!\p{L})reads?(?!\p{L})[^.!?]*$/u;
const VOICE = "(?:\\p{L}+ )?(?:voice|whisper|answer|reply|words)";

// The lines no cut can take out cleanly, in a paragraph whose prose has their
// hero in it: these go back to the storyteller (story-faith-logic.ts). The
// reader alone is not taken at its word: it gave a hero the answer of the man
// she was asking.
export function madeUpLines(text: string, unsaid: readonly SpokenLine[], silent: (characterId: string) => boolean): SpokenLine[] {
  const lines = new Set(unsaid.map((entry) => entry.line));
  return unsaid.filter((entry) => {
    const name = entry.speaker.name.trim();
    const first = name.split(/\s+/)[0];
    const told = new RegExp(`(?<!\\p{L})${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:(?!\\p{L}|['’]\\p{L})|['’]s ${VOICE}(?!\\p{L}))`, "u");
    const beside = text.split(/\n{2,}/).some((paragraph) => paragraph.includes(entry.line) && !READS_OUT.test(paragraph.slice(0, paragraph.indexOf(entry.line))) && told.test(paragraph.replace(QUOTE, " ")));
    return beside && !pcLineCuts(text, entry.line, [name, first, ...(entry.speaker.aliases ?? [])].filter(Boolean), lines, { silent: silent(entry.speaker.id) });
  });
}
