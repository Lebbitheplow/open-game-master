// Whose move it is comes from the server, never from the narrator's memory.
//
// The server posts "It is now X's turn (round N)" at every hand-off and the
// turn strip shows the holder, but a narrator closes its own reply on the same
// news, from what it remembers of the order: "**Grusha, it's your move.**" on
// Tobin's turn, "**Whose move is it?**" five times in one fight, "The
// automaton's turn is next" on Pip's, "Grusha and Tobin are still ahead of her
// in the order" when the order ran the other way (full arc run 2026-12-26).
// A player who answers such a line is refused by the board.
//
// Only end_turn moves the pointer, so when a narration is stored the holder is
// known (turn-call.ts). The narration's own turn calls are held to it: a
// sentence that asks the table whose turn it is, or recites who is ahead or
// next in the order, goes; one that names somebody as the one to move stays
// only when that somebody is the holder. English phrasings, read at an English
// table: every other table keeps the server's line as its only one, as today.
// A character's own words are never touched.
//
// Pure, so scripts/test-turn-calls.mjs loads it directly.

import { textKey } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { cutPieces } from "./quote-logic.ts";

const SENTENCE = /[^.!?\n]+(?:[.!?]+["'”’)\]]*)?\s*|\s+/gu;
const SPEECH_MARK = /["“”„«»]/;

// The table asked who acts: the server knows.
const ASKS_WHOSE = /\bwhose\s+(?:move|turn|go)\b/i;
// The order recited in running prose (a numbered list of it is cut by
// narration-tidy-logic.ts withoutCombatBookkeeping): somebody ahead, next or
// first "in the order". An order of monks is no such thing ("first in the
// order's later copy").
const ORDER_TALK = /\b(?:ahead|next|first|last|behind)\b[^.!?\n]*\b(?:in|on)\s+the\s+(?:initiative\s+|turn\s+)?order\b(?!['’])|\binitiative\s+order\b/i;

const POSSESSIVE = "(?:'s|’s|s'|s’)";
// "Grusha, it's your move." / "Pip, you're up."
const CALLED = new RegExp(`^[\\s*_>]*([\\p{Lu}][\\p{L}'’ -]{1,40}?),\\s+(?:it(?:'s|’s| is)\\s+)?(?:you(?:'re|’re| are)\\s+up|your\\s+(?:move|turn|go))\\b`, "u");
// "<somebody>'s turn" with what makes it a call: "It is ... turn", "... turn
// is next", or nothing else in the sentence ("Tobin's turn.").
// "Tobin's turn of phrase" and "Grusha's move to the door" are the story's.
const WHOSE_TURN = new RegExp(`((?:[\\p{L}'’-]+\\s+){0,3}[\\p{L}'’-]+?)${POSSESSIVE}\\s+(?:turn|move)\\b(?!\\s+(?:of|to|that)\\b)`, "u");
const IT_IS = /\bit(?:'s|’s| is)\s+(?:now\s+|still\s+)?$/i;
const COMES_NEXT = /^\s*(?:is\s+|comes\s+)?(?:next|now|up|still)\b/i;
// "Grusha is next." / "The Wardenless acts next."
// Never "The altar is next to the pilaster".
const IS_NEXT = /^[\s*_>]*((?:the\s+)?[\p{Lu}][\p{L}'’ -]{1,40}?)\s+(?:is|goes|acts|moves)\s+(?:up\s+)?next\b(?!\s+to\b)/iu;

const nameWords = (name: string) => textKey(name).split(" ").filter((word) => word.length >= 3 && word !== "the");

function sameOne(subject: string, holder: string): boolean {
  const held = new Set(nameWords(holder));
  return nameWords(subject).some((word) => held.has(word));
}

// Who a sentence says is to move, when it says so of somebody by name: null
// when it makes no such call, or makes it of "you", "her" or nobody.
export function turnCalledFor(sentence: string): string | null {
  const plain = sentence.replace(/[*_]/g, "");
  const called = CALLED.exec(plain);
  if (called) {
    return called[1].trim();
  }
  const whose = WHOSE_TURN.exec(plain);
  if (!whose) {
    return IS_NEXT.exec(plain)?.[1].trim() ?? null;
  }
  const before = plain.slice(0, whose.index + whose[1].length);
  const after = plain.slice(whose.index + whose[0].length);
  const bare = !plain.slice(0, whose.index).trim() && /^[\s.!:]*$/.test(after);
  // A name, or a creature as the story calls it ("the automaton").
  const subject = /(?:^|\s)([Tt]he\s+[\p{L}'’-]+(?:\s+[\p{L}'’-]+)?|[\p{Lu}][\p{L}'’-]*(?:\s+[\p{Lu}][\p{L}'’-]*){0,2})$/u.exec(whose[1])?.[1];
  // A pronoun's turn ("her turn", "your turn") names nobody to check.
  if (!subject) {
    return null;
  }
  return bare || IT_IS.test(before.slice(0, before.length - subject.length)) || COMES_NEXT.test(after) ? subject.trim() : null;
}

function wrongCall(sentence: string, holder: string | null): boolean {
  if (SPEECH_MARK.test(sentence)) {
    return false;
  }
  if (ASKS_WHOSE.test(sentence) || ORDER_TALK.test(sentence)) {
    return true;
  }
  const named = holder ? turnCalledFor(sentence) : null;
  return Boolean(named && holder && !sameOne(named, holder));
}

// What a fight that is over leaves nobody: a turn, or an action, a bonus
// action or movement still to spend.
const TURN_GOES_ON = /\bturn\s+(?:is|isn['’]t|was|has)\s*(?:still\s+)?(?:not\s+)?(?:yet\s+)?(?:over|done|finished|ended|going)\b/i;
const STILL_HAS = /\b(?:still\s+(?:has|have|got)|has\s+still|(?:has|have)\b[^.!?\n]{0,40}\b(?:left|remaining|unspent)\b|(?:left|remaining)\s+(?:is|are))\b/i;
const TURN_PARTS = /\b(?:(?:his|her|their|your|an?|the|one)\s+(?:bonus\s+)?(?:action|reaction)|bonus\s+action|(?:feet|foot)\s+of\s+movement|movement\s+(?:left|remaining))\b/i;

// What a tool that ends the fight tells the narrator with it.
export const TURNS_OVER = "The fight is over: nobody has a turn, an action or movement left to spend. Tell how it ended and what is before the party now.";

// The same narration told as the fight ends. With the last foe down a
// narrator closed on "Corwin's turn is not over yet — he still has his action
// and thirty feet of movement" (issue 1689), and the player waited on a turn
// the table no longer had. A sentence that hands somebody a turn, or counts
// what is left of one, goes; the reply is never emptied for it. `names`: who
// was in the fight that ended; none means none did, and the text stands.
export function withoutTurnsAfterFight(text: string, input: { names: readonly string[]; language: TableLanguage }): string {
  if (input.language !== "english" || !input.names.length || !/\b(?:turn|move|action|movement|order|next)\b/i.test(text)) {
    return text;
  }
  const ofATurn = (sentence: string) => {
    if (SPEECH_MARK.test(sentence)) {
      return false;
    }
    const named = turnCalledFor(sentence);
    return (
      ASKS_WHOSE.test(sentence) ||
      ORDER_TALK.test(sentence) ||
      TURN_GOES_ON.test(sentence) ||
      (STILL_HAS.test(sentence) && TURN_PARTS.test(sentence)) ||
      Boolean(named && input.names.some((name) => sameOne(named, name)))
    );
  };
  const kept = withoutSentencesThat(text, ofATurn);
  return kept || text;
}

function withoutSentencesThat(text: string, goes: (sentence: string) => boolean): string {
  // A call set in bold goes with its marks, so no "**" is left on the page.
  const unbolded = text.replace(/(\*\*|__)([^*_\n]{1,120})\1/g, (span, _mark, inner: string) => (goes(inner) ? "" : span));
  let out = "";
  for (const piece of cutPieces(unbolded, SENTENCE)) {
    out += goes(piece.text) ? (/\s*$/.exec(piece.text)?.[0] ?? "") : piece.text;
  }
  if (out === text) {
    return text;
  }
  return out
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+(?=\S)/g, "\n")
    .replace(/^[ \t]+/, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// `names`: the fight's combatants; none means no fight, and the text stands.
// `holder`: the combatant whose turn it is as the narration is stored, by
// name, or null when the pointer is about to move on (then only a question
// and a recited order are cut).
export function withoutWrongTurnCalls(text: string, input: { names: readonly string[]; holder: string | null; language: TableLanguage }): string {
  if (input.language !== "english" || !input.names.length || !/\b(?:turn|move|order|go|next|up)\b/i.test(text)) {
    return text;
  }
  return withoutSentencesThat(text, (sentence) => wrongCall(sentence, input.holder));
}
