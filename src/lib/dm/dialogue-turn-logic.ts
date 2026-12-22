// A turn that is only a question put to a companion, answered without the
// model's thinking (play-test 2026-12-19, Qwen3.6-35B on a home GPU).
//
// Thinking is asked on every call that may call a tool: without it the
// model narrates past its tools. A question to a companion ("Nim, wie geht
// es dir?") needs no tool, and the thought before its answer took 30–35 s
// of a 35 s reply (2,222 tokens thinking against 79 without). Such a turn's
// first call goes without it. Its fallbacks stand: a call that makes a tool
// call is followed by calls that think, and a deed its prose settles with
// no roll is sent back as on any turn.
//
// Read from the players' own lines by the words the direct-question path
// reads (language/text-logic.ts directQuestionTextRules): every line asks
// for what the companion knows or thinks, none asks for a deed, and one of
// them speaks to a companion. A question mark and a name anywhere were not
// enough: "Nim, kannst du das Schloss knacken?", "Nim, can you heal Arin?"
// and "Does Nim notice the trap?" each need a roll or a cast, and a model
// without its thinking skips the call four times in five; and any word of a
// name read "the" of "Vex the Bold" or "von" of "Karl von Stein" in every
// question at the table. A table language with no question words there
// keeps the thinking. Pure.

import { directQuestionTextRules, namesPattern } from "../language/text-logic.ts";
import { QUOTE, quotedText } from "./quote-logic.ts";

const ASKS = /[?？]\s*$/u;
// Words a line runs to outside what it quotes; more is a scene of its own,
// which thinks as before.
const MOST_WORDS = 24;
// And the words that lead into a quoted question ("Kara dreht sich zu Nim um
// und fragt leise:"): a longer lead tells a deed beside the question.
const MOST_LEAD_WORDS = 12;

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

// How a companion is spoken to: the whole name, or a word of it that is a
// name itself (capitalised, three letters or more), so "Nim" and "Ashveil"
// for Nim Ashveil and never "the" or "von".
function spokenNames(companionNames: readonly string[]): string[] {
  const forms = new Set<string>();
  for (const name of companionNames) {
    const whole = name.trim();
    if (whole) {
      forms.add(whole);
    }
    for (const word of whole.split(/\s+/)) {
      if (/^\p{Lu}[\p{L}\p{M}'’-]{2,}$/u.test(word)) {
        forms.add(word);
      }
    }
  }
  return [...forms];
}

export function companionQuestionOnly(lines: readonly string[], companionNames: readonly string[], language: string): boolean {
  const rules = directQuestionTextRules(language);
  const forms = spokenNames(companionNames);
  if (!rules || !lines.length || !forms.length) {
    return false;
  }
  const named = namesPattern(forms, "iu");
  const eachName = namesPattern(forms, "giu");
  // The sentence without the name it opens on ("Nim, ...", "Nim: ...",
  // "Nim ...", a bare "Nim!") or closes on ("..., Nim?"); null when the name
  // is neither, so a question about a companion is not one put to them.
  const withoutAddress = (sentence: string): string | null => {
    for (const match of sentence.matchAll(eachName)) {
      const before = sentence.slice(0, match.index);
      const after = sentence.slice(match.index + match[0].length);
      if (!before.trim()) {
        return after.replace(/^\s*[,:!.…]*\s*/u, "");
      }
      if (/,\s*$/.test(before) && /^\s*[?？!.…]*\s*$/u.test(after)) {
        return before.replace(/\s*,\s*$/, "") + after.trim();
      }
    }
    return null;
  };
  const asksToKnow = (sentence: string) =>
    ASKS.test(sentence) && !rules.requestsAction(sentence) && (rules.isInformationQuestion(sentence) || rules.isNamedAdvice(sentence) || rules.isPartyOpinion(sentence));

  let spokenTo = false;
  for (const line of lines) {
    const quotes = [...line.matchAll(QUOTE)].map(quotedText);
    const outside = line.replace(QUOTE, " ");
    if (wordCount(outside) > (quotes.length ? MOST_LEAD_WORDS : MOST_WORDS)) {
      return false;
    }
    // A lead-in names who is asked: "Sera fragt Nim: „...“".
    if (quotes.length && named.test(outside)) {
      spokenTo = true;
    }
    const spoken = quotes.length ? quotes.join(" ") : line.trim();
    for (const sentence of spoken.split(/(?<=[.!?？…])\s+/u).filter(Boolean)) {
      const bare = withoutAddress(sentence);
      // Only the name ("Nim!") asks nothing and settles nothing.
      if (bare !== null && (!/[\p{L}\p{N}]/u.test(bare) || asksToKnow(bare))) {
        spokenTo = true;
        continue;
      }
      // A question that only opens like a name ("Will the guard let us
      // pass?" beside a companion called Will) is read whole.
      if (!asksToKnow(sentence)) {
        return false;
      }
    }
  }
  return spokenTo;
}
