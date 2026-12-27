// A paragraph told again in other tenses, and the players' own lines said
// back to them: two repeats the table's tidy let through.
//
// The paragraph checks beside this one (narration-tidy-logic.ts) hold a
// paragraph against what was told word for word, sentence by sentence. A
// narrator that recaps a round changes the tense and moves a full stop: "The
// Tidefather's fists come down on Grusha twice, the black water strikes like
// a pile-driver ... Blood runs from a split across her brow." came back a
// round later as "came down ... struck ... blood ran", two sentences run into
// one, and no sentence of it was the same sentence (full arc run 2026-12-26).
// Read by its longer words and their stems, the paragraph is the old one.
//
// Held against every narration of that run: of 178, two paragraphs share
// seven in ten of their stems with one earlier paragraph, both of them told
// again (0.81 and 0.72); the next nearest is 0.58, a new miss told in the
// words of the last one, which stays.
//
// Pure, so scripts/test-retold.mjs loads it directly.

import { textKey } from "../language/text-logic.ts";
import { enoughLeft, QUOTE, quotedText, setPiece } from "./quote-logic.ts";
import { withoutRollMarkers } from "./tool-text.ts";
import { withoutSentences } from "./claims-logic.ts";

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
const ENDS_ON_QUESTION = /[?？][\s"'”’»)\]*_]*$/u;

// A word's stem, roughly: the possessive and the endings a change of tense or
// number puts on it. Rough on purpose: it only has to make "softens" and
// "softened" one word, and it is never shown.
function stem(word: string): string {
  const bare = word.replace(/['’]s$/u, "");
  if (bare.length > 5) {
    return bare.replace(/(?:ing|ed|es|s)$/u, "");
  }
  return bare.length > 4 ? bare.replace(/s$/u, "") : bare;
}

// The longer words of a passage as stems: names, things and deeds, without
// the small words every paragraph shares.
export function stemsOf(text: string): string[] {
  return (textKey(text).match(WORD) ?? []).filter((word) => word.replace(/['’]s$/u, "").length >= 4).map(stem);
}

// How much of two paragraphs is the same words, counted with their repeats
// against the longer one: a short paragraph inside a long one is not it.
function overlap(now: readonly string[], before: readonly string[]): number {
  const left = new Map<string, number>();
  for (const word of before) {
    left.set(word, (left.get(word) ?? 0) + 1);
  }
  let shared = 0;
  for (const word of now) {
    const count = left.get(word) ?? 0;
    if (count > 0) {
      shared += 1;
      left.set(word, count - 1);
    }
  }
  return shared / Math.max(now.length, before.length);
}

// A paragraph shorter than this in longer words is a line, not a telling.
const MIN_STEMS = 15;
const RETOLD = 0.7;

function retold(paragraph: string, told: readonly (readonly string[])[]): boolean {
  if (setPiece(paragraph) || ENDS_ON_QUESTION.test(paragraph.trim())) {
    return false;
  }
  const stems = stemsOf(paragraph);
  return stems.length >= MIN_STEMS && told.some((before) => before.length >= MIN_STEMS && overlap(stems, before) >= RETOLD);
}

// What the table reads of a turn with every paragraph taken out that one
// paragraph of the GM's newest passages `earlier` already told, in whatever
// tense. The turn is never emptied, and a cut never takes most of the answer.
export function withoutRetoldParagraphs(parts: readonly string[], earlier: readonly string[]): string[] {
  const told = earlier.flatMap((passage) => withoutRollMarkers(passage).split(/\n{2,}/).map(stemsOf)).filter((stems) => stems.length >= MIN_STEMS);
  if (!told.length) {
    return [...parts];
  }
  const kept = parts
    .map((part) =>
      part
        .split(/\n{2,}/)
        .filter((paragraph) => !retold(paragraph, told))
        .join("\n\n")
        .trim(),
    )
    .filter(Boolean);
  const before = parts.join("\n\n").trim();
  const after = kept.join("\n\n");
  return after !== before && kept.length && enoughLeft(before, after) ? kept : [...parts];
}

// A player's own line of this beat quoted back inside the reply: "Tobin
// catches it too. He stops her mid-sentence, eyes shut. "Osseth was no fool.
// What words did the man actually use?" The scripture in the journal ..."
// Three players' lines came back that way in one reply, and half of it was
// what the table had just written (same run). A paragraph that is nothing but
// the line already goes (narration-tidy-logic.ts withoutPlayerEchoes); this
// is the line set inside a paragraph. Only a quotation that says, word for
// word, what a player's post of the beat says, six words or more: a shorter
// one is a cry taken up, and a line retold in other words is the story's.
const MIN_ECHO_WORDS = 6;

export function echoedLines(text: string, posts: readonly string[]): string[] {
  const said = posts.map((post) => ` ${textKey(post)} `).filter((key) => key.trim());
  if (!said.length) {
    return [];
  }
  const found: string[] = [];
  for (const match of text.matchAll(QUOTE)) {
    const line = quotedText(match);
    const key = textKey(line);
    if ((key.match(WORD)?.length ?? 0) >= MIN_ECHO_WORDS && said.some((post) => post.includes(` ${key} `)) && !found.includes(line)) {
      found.push(line);
    }
  }
  return found;
}

// What the table reads of a turn with those lines taken out, each with its
// sentence (the tag that hangs on it goes too). The turn is never emptied,
// and a cut never takes most of the answer.
export function withoutEchoedLines(parts: readonly string[], posts: readonly string[]): string[] {
  const before = parts.join("\n\n").trim();
  const lines = echoedLines(before, posts);
  if (!lines.length) {
    return [...parts];
  }
  const kept = parts.map((part) => withoutSentences(part, lines).trim()).filter(Boolean);
  const after = kept.join("\n\n");
  return after !== before && kept.length && enoughLeft(before, after) ? kept : [...parts];
}

// A quoted line the stored reading gives to a hero a player plays, held
// against what that player has written lately. The prompt forbids the GM a
// player character's words; nothing enforced it, and the narrator gave heroes
// lines nobody typed turn after turn ("That thing knew what we finished. What
// was it waiting for, exactly?", for a player who had written nothing like
// it). A line counts as the player's own when most of its longer words are
// theirs: the GM may set what they declared in quotation marks. A cry of a
// few words is anybody's.
// Such a line is never cut: of the thirteen that run held, nine carried what
// a check had just revealed (an inscription read aloud, a wound examined), and
// a cut would have taken the finding with the voice. The guard has the
// narration told again with the finding kept and the voice gone
// (narration-guard.ts heroVoices).
const MIN_LINE_WORDS = 4;
const THEIRS = 0.6;

export function inventedLine(line: string, posts: readonly string[]): boolean {
  const words = textKey(line).match(WORD) ?? [];
  if (words.length < MIN_LINE_WORDS) {
    return false;
  }
  const stems = stemsOf(line);
  if (stems.length < 2) {
    return false;
  }
  const theirs = new Set(posts.flatMap(stemsOf));
  return stems.filter((word) => theirs.has(word)).length / stems.length < THEIRS;
}
