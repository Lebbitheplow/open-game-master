// The passages of one turn held against each other, so the table reads each
// beat once (full arc run 2026-12-28, #4 and #70).
//
// A turn's prose is kept reply by reply: what stands beside a call that moves
// the party or opens a shop is told, and the reply that answers those calls
// often tells the moment again with a word changed. The checks beside this one
// compare a turn with earlier turns, or sentence by sentence word for word
// ("a refugee column from the east camped outside" and "a refugee column
// camped outside" are two sentences to them), so a homecoming stood in one
// message twice. Here a paragraph of one passage is held against every
// paragraph of the turn's other passages, by its longer words.
//
// Measured on the 38 turns of that run told in more than one passage: a
// paragraph told again shares 0.7 and more of the shorter one's words, or 0.44
// and more when both run long. Two different blows of one fight share up to
// 0.66 ("Isk's second strike lands clean and hard", then the two of his
// flurry), and two long beats on one stair 0.42. Two paragraphs of the same
// passage are never compared: a reply that comes back to a thing means to.
//
// Pure, so scripts/test-turn-parts.mjs loads it directly.

import { textKey } from "../language/text-logic.ts";
import { cutPieces, QUOTE, setPiece } from "./quote-logic.ts";
import { stemsOf } from "./retold-logic.ts";

const SHORT = { stems: 12, share: 0.7 };
const LONG = { stems: 45, share: 0.44 };
const ASKS = /[?？][\s"'”’»)\]*_]*$/u;

function sharedShare(one: readonly string[], other: readonly string[]): number {
  const left = new Map<string, number>();
  for (const word of other) {
    left.set(word, (left.get(word) ?? 0) + 1);
  }
  let same = 0;
  for (const word of one) {
    const count = left.get(word) ?? 0;
    if (count > 0) {
      same += 1;
      left.set(word, count - 1);
    }
  }
  return same / Math.max(1, Math.min(one.length, other.length));
}

function toldAgain(one: readonly string[], other: readonly string[]): boolean {
  const least = Math.min(one.length, other.length);
  const share = sharedShare(one, other);
  return (least >= SHORT.stems && share >= SHORT.share) || (least >= LONG.stems && share >= LONG.share);
}

type Paragraph = { part: number; text: string; stems: string[]; gone: boolean };

// The passages with every paragraph told twice told once: the fuller telling
// stays, where it stood, and of two alike the later one, which was written
// knowing what the calls between them did.
export function withoutRetellings(parts: readonly string[]): string[] {
  const all: Paragraph[] = parts.flatMap((text, part) =>
    text.split(/\n{2,}/).map((paragraph) => ({ part, text: paragraph, stems: setPiece(paragraph) || ASKS.test(paragraph.trim()) ? [] : stemsOf(paragraph), gone: false })),
  );
  for (const [at, one] of all.entries()) {
    for (const other of all.slice(at + 1)) {
      if (one.gone) {
        break;
      }
      if (!other.gone && one.part !== other.part && toldAgain(one.stems, other.stems)) {
        // A few words more or less make neither telling the fuller one.
        const fuller = one.stems.length > other.stems.length * 1.15 ? one : other;
        (fuller === one ? other : one).gone = true;
      }
    }
  }
  if (!all.some((paragraph) => paragraph.gone)) {
    return [...parts];
  }
  return parts
    .map((_, part) =>
      all
        .filter((paragraph) => paragraph.part === part && !paragraph.gone)
        .map((paragraph) => paragraph.text)
        .join("\n\n")
        .trim(),
    )
    .filter(Boolean);
}

const PIECE = /[^.!?？\n]+(?:[.!?？]+(?:["'”’“«)\]*_])*)?[ \t]*/gu;
const SPOKEN = /["“”„«»]/u;
const MIN_QUESTION_WORDS = 3;
// A question this short that ends a passage is the GM's "What do you do?".
const CLOSING_WORDS = 14;
// The question the turn ends on asked in other words shares a word with it
// besides the one that asks ("What does Isk do?", "What does the party do?").
// "Whose boots are these, so far from the road?" is the story's own.
function sameAsk(one: string, other: string): boolean {
  const rest = new Set(textKey(other).split(" ").slice(1));
  return textKey(one).split(" ").slice(1).some((word) => rest.has(word));
}
const wordCount = (text: string) => textKey(text).split(" ").filter(Boolean).length;

// The questions put to the table, each asked once and last: "What does the
// party do?" stood three times under one narration, and a passage told before
// a call ended on a question that the passage after it had already answered.
// Only the GM's own questions: somebody in the story may ask a thing twice.
export function withQuestionsOnce(parts: readonly string[]): string[] {
  const last = parts.at(-1)?.trim() ?? "";
  const lastAsk = ASKS.test(last) ? (cutPieces(last, PIECE).at(-1)?.text.trim() ?? "") : "";
  const seen = new Set<string>();
  const kept = [...parts].reverse().map((text, back) => {
    const spoken = [...text.matchAll(QUOTE)].map((match) => [match.index, match.index + match[0].length]);
    const pieces = cutPieces(text, PIECE);
    let out = text;
    for (const piece of [...pieces].reverse()) {
      const said = piece.text.trim();
      const inSpeech = SPOKEN.test(said) || spoken.some(([from, to]) => piece.index >= from && piece.index < to);
      if (!ASKS.test(said) || inSpeech || wordCount(said) < MIN_QUESTION_WORDS) {
        continue;
      }
      const key = textKey(said);
      const closes = back > 0 && wordCount(said) <= CLOSING_WORDS && sameAsk(said, lastAsk) && !text.slice(piece.index + piece.text.length).trim();
      if (seen.has(key) || closes) {
        out = `${out.slice(0, piece.index)}${out.slice(piece.index + piece.text.length)}`;
      }
      seen.add(key);
    }
    return out === text ? text : out.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  });
  const back = kept.reverse().filter((part) => part.trim());
  return back.length ? back : [...parts];
}
