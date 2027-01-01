// Whether a telling keeps to the dice and to the posts. Pure.
//
// The claims reader (claims-logic.ts) says what a passage tells; this module
// holds what it says to what the server knows, and words what goes back to the
// narrator. Each rule comes from one campaign played through three acts (epic
// run 2027-01-01):
//   - `check`: a check told other than it fell. A failed search was told as
//     an empty room or as the find itself (a 2 against 15: "a course marked in
//     a careful hand ... and a seal"), and a 26 as "a number the party can
//     use", with no number (#5, #28, #40);
//   - `question`: a question of a post nobody takes up. Three questions to one
//     man and one answer (#7).
// A line a hero says that their player never wrote (#11) is found with no
// reading of its own, from who speaks it and what was posted
// (pc-speech-logic.ts madeUpLines).
//
// How the reader is asked was measured on that campaign's own readings, with a
// local 35B model. Asked to look for faults, it called "he does not get an
// answer he can trust" an empty room told, one time in two, and found one made
// up deed in eleven and hardly a question nobody answered. Handed a list and
// asked for one answer to each entry, with the good answer among the choices,
// it does both well: so the server lists the checks and the questions, and a
// kind that only hunts for faults is not worth adding here.
// Its word alone acts on nothing: what it files is dropped where the dice or
// the passage itself say otherwise.

import { textKey } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { asksForDice } from "./asked-check-logic.ts";
import type { CheckFamily } from "./check-outcome-logic.ts";
import { QUOTE, quotedText } from "./quote-logic.ts";
import { sentencesOf } from "./speech-prose.ts";

// What the reader is asked, one answer to each entry of a list.
export const FAITH_KINDS = ["check", "question"] as const;
export type FaithKind = (typeof FAITH_KINDS)[number];

// How a check is told. Only the last four are faults.
export const TOLD_AS = ["unsure", "fails", "told", "silent", "absent", "found", "works", "unsaid"] as const;
type ToldWrong = "absent" | "found" | "works" | "unsaid";

// A check as the reader is shown it and its claim is ruled on.
export type JudgedCheck = {
  ref: string;
  characterId: string;
  name: string;
  // "Investigation", "Thieves' Tools".
  label: string;
  family: CheckFamily;
  passed: boolean;
  reason: string;
  // Missed on an earlier turn and still open, listed because a post of this
  // turn takes the same question up again.
  earlier: boolean;
  // The miss lets them through at a price, so a find told is no fault.
  through: boolean;
  // Something else this turn gave the answer: another check of the same hero,
  // or of the same question, that passed.
  answered: boolean;
};

// What one hero's player wrote this exchange.
export type HeroPost = { characterId: string; name: string; text: string };
// One question of a post, as the reader is shown it.
export type PostQuestion = HeroPost & { ref: string };

export type FaithContext = {
  checks: readonly JudgedCheck[];
  questions: readonly PostQuestion[];
  // What the turn told ahead of the passage, and whether the passage ends the
  // telling: a question is passed over by all of it or not at all.
  before?: string;
  whole?: boolean;
};

export type FaithClaim =
  | { kind: "check"; check: JudgedCheck; told: ToldWrong; quote: string }
  | { kind: "unanswered"; character: string; name: string; quote: string };

// ---- what the reader is asked ----

// The kinds a context gives anything to be held to.
export function faithKindsFor(context: FaithContext | undefined): FaithKind[] {
  return context ? [...(context.checks.length ? (["check"] as const) : []), ...(context.questions.length && context.whole !== false ? (["question"] as const) : [])] : [];
}

export const FAITH_LINES: Record<FaithKind, string> = {
  check: `{"kind":"check","check":CHECK_REF,"told":TOLD,"quote":Q}: one for every listed check, saying how the narration tells it. TOLD for a missed look, search, recollection or reading of a person: "unsure" when they learn nothing, cannot tell, cannot read the person or get nothing they can trust; "absent" only when the narration itself states that nothing is there, or that the place, paper or person is clear, safe, in order or honest ("there is no door", "the columns add up"); "found" when it gives them what they were after. TOLD for a missed deed or persuasion: "fails", or "works" when it works anyway. TOLD for a check that passed: "told", or "unsaid" when the narration says something was learned and never says what ("a number they can use"). "silent" when the narration says nothing of it, and then quote is left out.`,
  question: `{"kind":"question","question":QUESTION_REF,"answer":Q|"none"}: one for every listed question. answer is the first words of the narration that answer it, refuse it, turn it aside or show what it asks, by anyone and in any words; "none" when the narration goes past it and nobody takes it up. Having the question told again is not an answer.`,
};

const checkLine = (check: JudgedCheck) =>
  `"${check.ref}" ${check.name}'s ${check.label}, ${check.passed ? "passed" : check.earlier ? "missed on an earlier turn and still open" : "missed"}: ${JSON.stringify(check.reason)}`;

// The checks a read lists. Told, a check that lets them through at a price
// needs no reading.
export function renderChecks(checks: readonly JudgedCheck[]): string {
  return checks.length ? `\nCheck refs: ${checks.map(checkLine).join("; ")}` : "";
}

export function renderQuestions(questions: readonly PostQuestion[]): string {
  return questions.length ? `\nQuestion refs: ${questions.map((entry) => `"${entry.ref}" ${entry.name}: ${JSON.stringify(entry.text)}`).join("; ")}` : "";
}

// What the turn told before the passage, for a question it may have answered
// there.
export function renderBefore(before: string): string {
  return before.trim() ? `Told just before, read only for what it answers:\n<<<\n${before.trim()}\n>>>\n\n` : "";
}

// ---- the questions of a post ----

const ASKS = /[?？]["'”’»)\]]*$/;
const MARKS = /^[\s"“”„«»¿]+|[\s"“”„«»]+$/gu;
// English: "what's your name, what did Teague tell you, and who's Brand?" is
// three questions to one man, and an answer to the first is none to the last.
// "I'm humming, which means I'm listening" goes on, it asks nothing.
const ASKING = "who|whose|whom|what|where|why|how|which(?! (?:means|makes|is|was|has|had|i|we|he|she|they|you|it)(?!\\p{L}))|is|are|was|were|do|does|did|can|could|will|would|should|has|have";
// "When" opens a question before a verb ("when do they come?") and a clause
// before anything else ("when the markers go under").
const OPENS = `(?:(?:${ASKING})(?:['’]s)?(?!\\p{L})|when(?:['’]s| (?:is|are|was|were|do|does|did|can|could|will|would|should|has|have))(?!\\p{L}))`;
const NEXT_QUESTION = new RegExp(`\\s*(?:[,;:]\\s*(?:and |or |then |so )*|\\s(?:and|or)\\s)(?=${OPENS})`, "iu");
const HOLDS_QUESTION = new RegExp(`(?<!\\p{L})${OPENS}`, "iu");
// "Harbourmaster's seal, eh?" asks nobody anything.
const TAIL = /,\s*(?:eh|hm+|huh|right|yes|no|ok(?:ay)?|aye)[?？]$/iu;
// As many as a telling could take up, and a reading stays short.
const QUESTIONS_AT_MOST = 6;

const wordCount = (text: string) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

function asked(sentence: string, language: TableLanguage): string[] {
  if (language !== "english") {
    return [sentence];
  }
  // Words that open on no question belong to the one they lead into.
  const out: string[] = [];
  let lead = "";
  for (const piece of sentence.split(NEXT_QUESTION)) {
    if (HOLDS_QUESTION.test(piece)) {
      out.push(lead && wordCount(lead) > 2 ? `${lead}, ${piece}` : piece);
      lead = "";
    } else {
      lead = lead ? `${lead}, ${piece}` : piece;
    }
  }
  return lead ? [...out.slice(0, -1), out.length ? `${out[out.length - 1]}, ${lead}` : lead] : out;
}

// The questions a post puts to the scene, said aloud or not. Not one put to
// another hero, which is their player's to answer, and not an ask for dice.
// `open`: questions earlier exchanges left open, which come last.
export function questionsOf(posts: readonly HeroPost[], open: readonly HeroPost[], heroes: ReadonlyMap<string, string>, language: TableLanguage): PostQuestion[] {
  const found: HeroPost[] = [];
  for (const post of posts) {
    const others = [...heroes].filter(([id]) => id !== post.characterId).map(([, name]) => textKey(name).split(" ")[0]);
    const aloud = [...post.text.matchAll(QUOTE)].map(quotedText);
    for (const passage of [...aloud, post.text.replace(QUOTE, "\n")]) {
      for (const { text } of sentencesOf(passage)) {
        const sentence = text.trim().replace(MARKS, "");
        const words = textKey(sentence).split(/[^\p{L}\p{N}]+/u);
        if (!ASKS.test(sentence) || TAIL.test(sentence) || asksForDice(sentence) || others.some((name) => words.includes(name))) {
          continue;
        }
        for (const text of asked(sentence, language).filter((part) => wordCount(part) > 1)) {
          // Each keeps a mark of its own, which the note reads it back by
          // (left-out-logic.ts openInNote).
          found.push({ characterId: post.characterId, name: post.name, text: ASKS.test(text) ? text : `${text}?` });
        }
      }
    }
  }
  // The note puts one hero's questions in one line.
  const waiting = open.flatMap((entry) => (entry.text.match(/[^?？]+[?？]+/gu) ?? [entry.text]).map((text) => ({ ...entry, text: text.trim() })));
  const all = [...found, ...waiting.filter((entry) => !found.some((other) => textKey(other.text) === textKey(entry.text)))];
  return all.slice(0, QUESTIONS_AT_MOST).map((entry, at) => ({ ...entry, ref: `q${at + 1}` }));
}

// ---- what of it stands ----

// Words that say a search came to no answer, which is what a miss gives:
// "That is not the same as the wall being clear", "and she makes no claim
// either way", "finds nothing he can name". The reader is told so at every
// table; these hold it to it in English.
const CANNOT_TELL =
  /(?<!\p{L})(?:not the same (?:as|thing)|(?:is|are|was|were) not (?:a |an )?(?:clear|empty|safe)|(?:can(?:not|['’]t| not)|could(?: not|n['’]t)) (?:\p{L}+ )?(?:tell|say|be (?:sure|certain)|swear|make out|place|read|name|know)|no claim|either way|not sure|unsure|uncertain|for (?:certain|sure)|(?:he|she|they|you|\p{Lu}\p{L}+) can (?:name|trust|hold)|(?:comes|came|come) (?:back|up) empty|proves nothing|does not (?:mean|prove))(?!\p{L})/u;

const squash = (text: string) => textKey(text.replace(/[“”«»„"]/g, '"').replace(/[‘’]/g, "'"));
const KNOWLEDGE: ReadonlySet<CheckFamily> = new Set(["lore", "search", "read"]);

// The sentences of a text a quote touches, by place.
function touched(sentences: readonly string[], quote: string): number[] {
  const key = squash(quote);
  return sentences.flatMap((sentence, at) => {
    const own = squash(sentence);
    return own && (own.includes(key) || key.includes(own)) ? [at] : [];
  });
}

const sentenceTexts = (text: string) => sentencesOf(text).map((sentence) => sentence.text.trim()).filter(Boolean);

// A quote that stands only in what somebody says: a character may be wrong.
function inSpeech(text: string, quote: string): boolean {
  const key = squash(quote);
  return [...text.matchAll(QUOTE)].some((match) => squash(quotedText(match)).includes(key));
}

// The reader's raw claim, shaped (claims-logic.ts claimSchema).
export type RawFaith = { kind: "check"; check: string; told: (typeof TOLD_AS)[number]; quote?: string } | { kind: "question"; question: string; answer: string };

function checkClaim(claim: Extract<RawFaith, { kind: "check" }>, text: string, context: FaithContext): FaithClaim | null {
  const check = context.checks.find((entry) => entry.ref === claim.check);
  const { told, quote } = claim;
  if (!check || !quote || inSpeech(text, quote)) {
    return null;
  }
  const knows = KNOWLEDGE.has(check.family);
  switch (told) {
    case "unsaid":
      return check.passed && knows ? { kind: "check", check, told, quote } : null;
    case "works":
      return !check.passed && !check.earlier && !knows && !check.through ? { kind: "check", check, told, quote } : null;
    case "absent":
    case "found": {
      if (check.passed || !knows || check.through || (told === "found" ? check.answered : check.earlier)) {
        return null;
      }
      // The sentence itself says that they cannot tell, or, for a place told
      // as empty, the one after it does.
      const sentences = sentenceTexts(text);
      const at = touched(sentences, quote);
      const unsure = at.length > 0 && CANNOT_TELL.test(sentences.slice(at[0], at[at.length - 1] + (told === "absent" ? 2 : 1)).join(" "));
      return unsure ? null : { kind: "check", check, told, quote };
    }
    default:
      return null;
  }
}

// A claim of these kinds held to what the server knows; null when nothing is
// wrong or the claim falls. `inText`: what it quotes stands in the passage.
export function faithClaim(claim: RawFaith, text: string, inText: boolean, context: FaithContext): FaithClaim | null {
  if (claim.kind === "check") {
    return inText ? checkClaim(claim, text, context) : null;
  }
  const question = context.questions.find((entry) => entry.ref === claim.question);
  // Left out is not "none": only its word that nobody takes the question up is.
  return question && textKey(claim.answer) === "none" ? { kind: "unanswered", character: question.characterId, name: question.name, quote: question.text } : null;
}

// ---- what goes back ----

function checkFault(claim: Extract<FaithClaim, { kind: "check" }>, tools: boolean): string {
  const { name, label } = claim.check;
  switch (claim.told) {
    case "absent":
      return `${name}'s ${label} missed, and it is told as nothing being there ("${claim.quote}"): say what ${name} went through and that they cannot tell.`;
    case "found":
      return `${name}'s ${label} missed, and it is told with what a success would have given ("${claim.quote}"): take that out, and say what ${name} went through and that they cannot tell.`;
    case "works":
      return `${name}'s ${label} missed, and it is told as having worked ("${claim.quote}"): tell it failing, and what that costs them now${tools ? ", applied with its tool" : ""}.`;
    case "unsaid":
      return `${name}'s ${label} succeeded, and what it gave is not told ("${claim.quote}"): say the name, the number, the place or the cause itself.`;
  }
}

// A hero's lines their player never wrote, by hero (pc-speech-logic.ts
// madeUpLines).
export type MadeUp = { name: string; lines: readonly string[] };

// One line for each fault of a telling that has to be told again; `tools`:
// the next call can still run some.
export function faithFaults(claims: readonly FaithClaim[], madeUp: readonly MadeUp[], tools: boolean): string[] {
  return [
    ...claims.flatMap((claim) => (claim.kind === "check" ? [checkFault(claim, tools)] : [])),
    ...madeUp.map(({ name, lines }) => `${name} says what their player never wrote (${lines.map((line) => `"${line}"`).join(", ")}): leave those words out, and give ${name} none in their place.`),
  ];
}

export function faithPrompt(faults: readonly string[]): string {
  return `[System] Your narration does not keep to the dice or to what the players wrote: ${faults.join(" Also, ")} Tell the moment again with only that changed.`;
}

// The sentences to cut when no call is left to tell the moment again: a miss
// told as an empty room or as the find. A fact nobody told and a deed told as
// done are not mended by a cut.
export function faithCuts(claims: readonly FaithClaim[]): string[] {
  return claims.flatMap((claim) => (claim.kind === "check" && (claim.told === "absent" || claim.told === "found") ? [claim.quote] : []));
}
