// What a turn told and then took back, kept for the table (arc run
// 2026-12-26, #8). A reply's text is taken back in two ways: a guard sends the
// reply back for one thing it told with nothing behind it (an arrival with no
// move, a page handed over with no grant), and text written beside a roll or
// a check is never kept, since it could not know the result. Either way the
// next reply was the only story the table read, and that reply goes on from
// the text the model can still see: Vesh naming the way down, a lock picked on
// a real roll and a failed reading were in drafts nobody was shown, while the
// posted text spoke of "the stair Vesh has just named".
//
// So a draft taken back is set aside, not thrown away, and when the turn's
// narration is final each paragraph of it that the final narration does not
// tell again goes back in front of it. What never comes back:
// - the sentences the guard quoted, and where the rest of the draft rests on
//   them everything after, unless the turn then put the state right (the move
//   was made, the page was granted), in which case they were true;
// - text beside dice in the turn's first acting reply: it is the set-up of a
//   roll or a guess at its result, and in a telling that says "you" nothing
//   tells the two apart (issue 531). Beside a later call it is the telling of
//   what resolved before, and comes back but for its last paragraph, which
//   leads into the new call;
// - a paragraph about someone the dice beside it, or the correction, decide
//   for; and where one hero's deed was told with nothing behind it, anything
//   that does not plainly belong to another hero;
// - a paragraph that writes a number no roll of the turn made (made-up dice);
// - a closing question to the players and a lead-in to the call it preceded.
//
// No model is asked and nothing is sent back: the table waits no longer for
// it. Pure, for the test suite; turn.ts sets the drafts aside and asks.

import { textKey } from "@/lib/language/text-logic";

// A sentence with its closing marks, as narration-tidy-logic.ts reads one.
const SENTENCE = /[^.!?…\n]+(?:[.!?…]+(?:["'”’“«»)\]*_])*)?\s*/gu;
const PARAGRAPH = /\n[ \t]*\n+/;
// A word long enough to carry meaning in any language the table plays in:
// "the", "with", "dans" and "nicht" fall away without a list of them. A
// retelling keeps the nouns (brickwork, oilcloth, lantern) and changes the
// rest, so it is the long words a draft is known again by.
const MEANING_CHARS = 5;
// The final narration tells the draft again when it holds this share of the
// draft's own long words. Measured on the 33 drafts the arc run of 2026-12-26
// took back (scripts/test-draft-keep.mjs holds the cases): the retellings
// shared 0.42 and more, the replies that went on from the hidden draft 0.32
// and less, and the two between (0.38 and 0.40) had each dropped an answer
// the players were owed.
const DRAFT_RETOLD = 0.4;
// A retelling may still drop a paragraph, and one that is retold is retold in
// one place: its words stand together in one passage of the final narration.
// One whose words are only scattered over that narration, the names and the
// place the whole scene shares, was dropped. Sea-rope sent back for a strand
// nobody had granted came back as its last paragraph alone, and the rite it
// was won in was lost (full epic run 2027-01-01, #9): the two paragraphs of
// that rite held 0.26 and 0.29 in one passage, those retold in other words 0.36 and more.
const PASSAGE_RETOLD = 0.33;
// A paragraph of a draft that was not told again as a whole is, when the
// final narration holds this share of its long words.
const PARAGRAPH_RETOLD = 0.5;
// Too little to be worth putting back, or to judge.
const MIN_PARAGRAPH_WORDS = 5;
// A question this short that ends a draft is the GM's "What do you do?".
const CLOSING_QUESTION_WORDS = 14;
const ENDS_ASKING = /[?？][\s"'”’»)\]*_]*$/u;
const ENDS_LEADING_IN = /[:：][\s"'”’»)\]*_]*$/u;
// A number that could be a die or a total, standing alone.
const DICE_NUMBER = /(?<![\p{L}\p{N}.,:/-])(\d{1,2})(?![\p{L}\p{N}:/-]|[.,]\d)/gu;
const MOST_A_ROLL_SHOWS = 40;

export type SetAsideDraft = {
  // The draft as the model wrote it, less what the turn had already cut.
  text: string;
  // Where it stood among the turn's narration parts when it was taken back.
  at: number;
  // What it was taken back for, in its own words (a guard's quotes).
  quotes: readonly string[];
  // Whether what the draft told after a quoted sentence rests on it: the
  // dawn after a night's sleep that was then broken at midnight, the room
  // beyond an arrival nobody made. A page handed over with no grant, or one
  // hero's deed told with no roll, takes nothing after it along.
  rests: boolean;
  // Whether those quotes were made true after all (the tool they wanted ran).
  mended: boolean;
  // Who the dice beside it, or the correction, decide for, each by the word
  // a telling calls them (calledBy).
  ruledFor: readonly string[];
  // Set when the correction was for one hero's deed told with nothing behind
  // it (a check never rolled, a card never played): the other heroes, by the
  // word a telling calls them. Only a paragraph that names one of them comes
  // back: at a table told as "you", nothing else says whose a paragraph is.
  others?: readonly string[];
  // Set for text that stood beside dice or a call the engine turned down:
  // in the turn's first acting reply, or after something had resolved.
  beside?: "first" | "later";
  // The tools that make the quotes true when one of them runs after the
  // draft was taken back, and where the turn's conversation stood then.
  mends?: readonly string[];
  from?: number;
};

// A text's words as its key has them (text-logic.ts textKey): case folded
// by Unicode, and a name apart from the mark of whose ("Pip's" is Pip).
const keyOf = (text: string) => textKey(text);
const wordsOf = (text: string) => keyOf(text).split(" ").filter(Boolean);
const meaningOf = (text: string) => wordsOf(text).filter((word) => word.length >= MEANING_CHARS);

// A paragraph that ends on a colon leads into the next one (a line of speech
// set on its own): the two are judged, kept and dropped as one.
export function paragraphsOf(text: string): string[] {
  const paragraphs: string[] = [];
  let leadIn = "";
  for (const paragraph of text.split(PARAGRAPH).map((entry) => entry.trim()).filter(Boolean)) {
    const whole = leadIn ? `${leadIn}\n\n${paragraph}` : paragraph;
    if (ENDS_LEADING_IN.test(paragraph)) {
      leadIn = whole;
    } else {
      paragraphs.push(whole);
      leadIn = "";
    }
  }
  return leadIn ? [...paragraphs, leadIn] : paragraphs;
}

function sentencesOf(text: string): string[] {
  return (text.match(SENTENCE) ?? []).map((sentence) => sentence.trim()).filter(Boolean);
}

// The share of a text's own long words that another text holds.
export function sharedWith(text: string, told: ReadonlySet<string>): number {
  const words = [...new Set(meaningOf(text))];
  return words.length ? words.filter((word) => told.has(word)).length / words.length : 0;
}

// A sentence a guard quoted, by its words: the quote holds it or it holds
// the quote. A quote of a word or two matches nothing.
function quoted(sentence: string, quotes: readonly string[]): boolean {
  const key = keyOf(sentence);
  return quotes.some((quote) => {
    const wanted = keyOf(quote);
    return wanted.length >= 12 && key.length >= 12 && (key.includes(wanted) || wanted.includes(key));
  });
}

// A text that writes a die or a total no roll of the turn made.
function madeUpDice(text: string, rolled: ReadonlySet<number>): boolean {
  for (const match of text.matchAll(DICE_NUMBER)) {
    const value = Number(match[1]);
    if (value >= 1 && value <= MOST_A_ROLL_SHOWS && !rolled.has(value)) {
      return true;
    }
  }
  return false;
}

// The word a telling calls someone by: a hero by the first word of their
// name ("Pip" of Pip Tansy), anyone else by the longest ("Undertow" of The
// Undertow, "thrall" of The thrall in Orsk's face), which is never an article.
export function calledBy(name: string, hero: boolean): string {
  const words = wordsOf(name);
  return (hero ? words[0] : [...words].sort((a, b) => b.length - a.length)[0]) ?? "";
}

function names(paragraph: string, calledBys: readonly string[]): boolean {
  const said = new Set(wordsOf(paragraph));
  return calledBys.some((word) => word.length >= 2 && said.has(keyOf(word)));
}

// The draft without what a guard quoted. Where what follows rests on the
// quote (`rests`), only the paragraphs before the one that holds it are
// left, and nothing at all when no sentence of the draft is the quote:
// nothing of such a draft can be placed before or after it. Elsewhere the
// quoted sentences alone go.
function withoutQuoted(draft: SetAsideDraft): string[] {
  const paragraphs = paragraphsOf(draft.text);
  if (draft.mended) {
    return paragraphs;
  }
  if (!draft.quotes.length) {
    // Taken back for something no sentence was quoted for: nothing of it
    // can be told apart from that.
    return draft.rests ? [] : paragraphs;
  }
  const cut = (paragraph: string) =>
    sentencesOf(paragraph)
      .filter((sentence) => !quoted(sentence, draft.quotes))
      .join(" ")
      .trim();
  if (!draft.rests) {
    return paragraphs.map(cut);
  }
  // The paragraph that holds the quote leads up to it ("Three goblins burst
  // from the reeds. Roll initiative!"): it goes whole, with all after it.
  const at = paragraphs.findIndex((paragraph) => quoted(paragraph, draft.quotes) || sentencesOf(paragraph).some((sentence) => quoted(sentence, draft.quotes)));
  return at < 0 ? [] : paragraphs.slice(0, at);
}

// What of one set-aside draft goes back in front of the final narration, as
// its paragraphs, in order. `rolled`: every die and total the turn's real
// rolls made.
export function keptOfDraft(draft: SetAsideDraft, finalText: string, rolled: ReadonlySet<number>): string[] {
  if (draft.beside === "first") {
    return [];
  }
  const told = new Set(meaningOf(finalText));
  const standing = withoutQuoted(draft);
  const whole = paragraphsOf(draft.text).length;
  const eligible = standing.filter((paragraph, at) => {
    const last = at === whole - 1;
    if (!paragraph || (last && (draft.beside === "later" || ENDS_LEADING_IN.test(paragraph) || (ENDS_ASKING.test(paragraph) && wordsOf(paragraph).length <= CLOSING_QUESTION_WORDS)))) {
      return false;
    }
    if (draft.others && !names(paragraph, draft.others)) {
      return false;
    }
    // A paragraph that writes a made-up roll tells what that roll decided:
    // all of it goes, not the number alone.
    return !names(paragraph, draft.ruledFor) && !madeUpDice(paragraph, rolled) && meaningOf(paragraph).length >= MIN_PARAGRAPH_WORDS;
  });
  const retold = eligible.length > 0 && sharedWith(eligible.join("\n\n"), told) >= DRAFT_RETOLD;
  const passages = retold ? paragraphsOf(finalText).map((passage) => new Set(meaningOf(passage))) : [];
  return eligible.filter(
    (paragraph) => sharedWith(paragraph, told) < PARAGRAPH_RETOLD && !passages.some((passage) => sharedWith(paragraph, passage) >= PASSAGE_RETOLD),
  );
}

// What a reply wrote beside the calls that only book what a standing telling
// told (turn.ts `booking`), less what that telling told already: the story
// that goes on from it. Nearly all of them say the telling again; the one that
// tears the page out and looks down the stair Vesh named goes on (arc run
// 2026-12-26, turn 51bb8b). Empty when it adds nothing.
export function goesOnFrom(standing: string, beside: string, rolled: ReadonlySet<number>): string {
  const told = new Set(meaningOf(standing));
  return paragraphsOf(beside)
    .filter((paragraph) => sharedWith(paragraph, told) < PARAGRAPH_RETOLD && !madeUpDice(paragraph, rolled) && meaningOf(paragraph).length >= MIN_PARAGRAPH_WORDS)
    .join("\n\n");
}

// The turn's narration parts with what its set-aside drafts still hold put
// back where each stood. Null when nothing comes back.
export function withKeptDrafts(parts: readonly string[], drafts: readonly SetAsideDraft[], rolled: ReadonlySet<number>): string[] | null {
  const finalText = parts.join("\n\n");
  if (!finalText.trim() || !drafts.length) {
    return null;
  }
  const standing = new Set(parts.map((part) => keyOf(part)));
  const next = [...parts];
  let added = 0;
  // Later drafts are held against what earlier ones already put back, so a
  // paragraph two drafts both told comes back once.
  let toldSoFar = finalText;
  for (const draft of [...drafts].sort((a, b) => a.at - b.at)) {
    if (standing.has(keyOf(draft.text))) {
      continue;
    }
    const kept = keptOfDraft(draft, toldSoFar, rolled);
    if (!kept.length) {
      continue;
    }
    const text = kept.join("\n\n");
    next.splice(Math.min(draft.at + added, next.length), 0, text);
    added += 1;
    toldSoFar = `${toldSoFar}\n\n${text}`;
  }
  return added ? next : null;
}

// Every number the turn's tools answered with: the dice, the totals and the
// DCs its real rolls made, which a set-aside draft may tell.
export function numbersIn(results: readonly string[]): Set<number> {
  const found = new Set<number>();
  for (const result of results) {
    for (const match of result.matchAll(/-?\d+/g)) {
      found.add(Math.abs(Number(match[0])));
    }
  }
  return found;
}

// A narration the outcome check had rewritten (narration-guard.ts), with what
// the first telling held before the first thing the check found wrong, where
// the rewrite does not tell it again. The rewrite alone when a finding quotes
// no sentence: nothing of the first telling can then be placed.
export function keptThroughRewrite(before: string, rewritten: string, clauses: readonly string[], rolled: ReadonlySet<number>): string {
  if (!clauses.length || clauses.some((clause) => !clause.trim())) {
    return rewritten;
  }
  const kept = keptOfDraft({ text: before, at: 0, quotes: clauses, rests: true, mended: false, ruledFor: [] }, rewritten, rolled);
  return kept.length ? `${kept.join("\n\n")}\n\n${rewritten}` : rewritten;
}
