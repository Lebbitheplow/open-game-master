// Whether a telling keeps to the dice and to the posts. Pure.
//
// The claims reader (claims-logic.ts) says what a passage tells; this module
// holds three of its readings to what the server knows, and words what goes
// back to the narrator. Each comes from one campaign played through three
// acts (epic run 2027-01-01):
//   - `check`: a check told other than it fell. A failed search was told as
//     an empty room or as the find itself (a 2 against 15: "a course marked in
//     a careful hand ... and a seal"), a failed deed as free, and a 26 as "a
//     number the party can use", with no number (#5, #28, #40);
//   - `unanswered`: what of a post the telling passes over. Three questions to
//     one man and one answer; a head count asked for and never given (#7);
//   - `invented`: what a hero says, does, decides or feels that their player
//     never posted, and a joke or an "if" of a post told as having happened
//     (#11, #40).
// The reader rides its usual call, one for the reply: these are three more
// kinds of claim in it, never a call of their own. Its word alone acts on
// nothing. What it files is dropped here wherever the dice, the post or the
// passage itself say otherwise, so an eager reader costs the table nothing.

import { stems } from "../language/language.ts";
import { textKey } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import type { CheckFamily } from "./check-outcome-logic.ts";
import { QUOTE, quotedText } from "./quote-logic.ts";
import { sentencesOf } from "./speech-prose.ts";

export const FAITH_KINDS = ["check", "unanswered", "invented"] as const;
export type FaithKind = (typeof FAITH_KINDS)[number];

export const TOLD_AS = ["absent", "found", "free", "unsaid"] as const;
export const INVENTED_AS = ["says", "does", "decides", "feels", "fact"] as const;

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

export type FaithContext = {
  checks: readonly JudgedCheck[];
  posts: readonly HeroPost[];
  // The heroes whose players speak for them: a companion the GM plays is the
  // GM's to voice.
  heroes: ReadonlyMap<string, string>;
  // Questions earlier exchanges left open, by hero.
  open: readonly HeroPost[];
  // What the turn's own calls say a hero did (a check's reason, a spell): as
  // good as posted.
  ruled: ReadonlyMap<string, readonly string[]>;
  // A tool put a price on something this turn, so a miss was not free.
  priced: boolean;
  language: TableLanguage;
  // What the turn told ahead of the passage, and whether the passage ends the
  // telling: a post is passed over by all of it or not at all.
  before?: string;
  whole?: boolean;
};

export type FaithClaim =
  | { kind: "check"; check: JudgedCheck; told: (typeof TOLD_AS)[number]; quote: string }
  | { kind: "unanswered"; character: string; name: string; asks: boolean; quote: string }
  | { kind: "invented"; character: string; name: string; what: (typeof INVENTED_AS)[number]; quote: string };

// ---- what the reader is asked ----

// The kinds a context gives anything to be held to: no check to read with none
// on record, no post to pass over with none written.
export function faithKindsFor(context: FaithContext | undefined): FaithKind[] {
  const asks = context !== undefined && context.whole !== false && (context.posts.length > 0 || context.open.length > 0);
  return context ? [...(context.checks.length ? (["check"] as const) : []), ...(asks ? (["unanswered"] as const) : []), ...(context.posts.length ? (["invented"] as const) : [])] : [];
}

export const FAITH_LINES: Record<FaithKind, string> = {
  check: `{"kind":"check","check":CHECK_REF,"told":"absent"|"found"|"free"|"unsaid","quote":Q}: the narration tells a listed check other than it fell. A missed look, search, recollection or reading of a person: "absent" when it says nothing is there, or the place, thing or person is clear, safe, ordinary or honest ("finds nothing hidden", "the columns add up"); "found" when it gives what the check was after. A missed deed or persuasion: "free" when it works anyway, or fails and nothing comes of it. A check that passed: "unsaid" when something is learned but not told ("a number they can use", "what it means is plain to her"). Never when the narration says they cannot tell or are not sure, or that finding nothing proves nothing.`,
  unanswered: `{"kind":"unanswered","actor":PARTY_REF,"quote":Q}: a part of that character's own "Player's words" the narration passes over: a question to someone present that nobody answers, refuses or turns aside; a look or a deed with no sign of it nor of what came of it. quote is copied from the player's words, only the part passed over. Being named is no answer. Never for: what is answered in other words, under way, stopped or put off; talk between party characters; words that ask nothing; what waits on an "if" that has not come true.`,
  invented: `{"kind":"invented","actor":PARTY_REF,"what":"says"|"does"|"decides"|"feels"|"fact","quote":Q}: the narration has a party character say, do, decide or feel what is not in their "Player's words"; or ("fact") tells as having happened what those words only joke about or put as an "if". quote is only the words made up. Never for: carrying out what they posted, in any words, and the steps it takes; going on with what they were doing; what the world does to their senses or body; what a roll or a spell brought about.`,
};

const checkLine = (check: JudgedCheck) =>
  `"${check.ref}" ${check.name}'s ${check.label}, ${check.passed ? "passed" : check.earlier ? "missed on an earlier turn and still open" : "missed"}: ${JSON.stringify(check.reason)}`;

// The checks a read lists. Told, a check that lets them through at a price
// needs no reading.
export function renderChecks(checks: readonly JudgedCheck[]): string {
  return checks.length ? `\nCheck refs: ${checks.map(checkLine).join("; ")}` : "";
}

// What the turn told before the passage, for a post it may have answered there.
export function renderBefore(before: string): string {
  return before.trim() ? `Told just before, read only for what it answers:\n<<<\n${before.trim()}\n>>>\n\n` : "";
}

// Questions still open from earlier exchanges, beside this one's words.
export function renderOpen(open: readonly HeroPost[]): string {
  return open.map((entry) => `${entry.name} (asked earlier, still open): ${entry.text}`).join("\n");
}

// ---- what of it stands ----

// English words that put a part of a post under a condition. The reader is
// told of it at every table; these only keep words under an "if" from
// standing as posted ("I come up once Fen says it's clear").
const CONDITION = /(?<!\p{L})(?:if|once|when|whenever|unless|until|till|in case|as soon as)(?!\p{L})/iu;
const CLAUSE = /[,;:]|(?<!\p{L})(?:and|but|then|so)(?!\p{L})/iu;

// A post's words in two: what its player plainly says and does, and what
// waits on a condition. A clause that holds the condition is under it, and so
// is all that follows in the sentence.
export function splitConditions(text: string): { plain: string; under: string } {
  const plain: string[] = [];
  const under: string[] = [];
  for (const sentence of sentencesOf(text)) {
    let held = false;
    for (const clause of sentence.text.split(CLAUSE)) {
      held ||= CONDITION.test(clause);
      (held ? under : plain).push(clause);
    }
  }
  return { plain: plain.join(" . "), under: under.join(" . ") };
}

// Words that say a search came to no answer, which is what a miss gives:
// "That is not the same as the wall being clear", "and she makes no claim
// either way", "finds nothing he can name". The reader is told so at every
// table; these hold it to it in English.
const CANNOT_TELL =
  /(?<!\p{L})(?:not the same (?:as|thing)|(?:is|are|was|were) not (?:a |an )?(?:clear|empty|safe)|(?:can(?:not|['’]t| not)|could(?: not|n['’]t)) (?:\p{L}+ )?(?:tell|say|be (?:sure|certain)|swear|make out|place|read|name|know)|no claim|either way|not sure|unsure|uncertain|for (?:certain|sure)|(?:he|she|they|you|\p{Lu}\p{L}+) can name|proves nothing|does not (?:mean|prove))(?!\p{L})/u;

// Short movement between what was posted and what comes of it: "she crosses to
// the door" from "I open the door".
const STEPS = /(?<!\p{L})(?:cross|step|walk|turn|come|go|move|lean|follow|stand|rise|bend|glance|look|nod|settle|wait|listen)(?:s|es|ing|ed)?(?!\p{L})|(?<!\p{L})(?:came|went|stood|rose|bent)(?!\p{L})/iu;
const STEP_WORDS = 9;
// What a post set going and the telling has stop: "the humming stops when the
// arch comes into the torchlight", for a player who posted the humming.
const STOPS = /(?<!\p{L})(?:stop(?:s|ped)?|cease[sd]?|breaks? off|broke off|falls? silent|fell silent|goes quiet|went quiet|gives? up|gave up)(?!\p{L})/iu;

const squash = (text: string) => textKey(text.replace(/[“”«»„"]/g, '"').replace(/[‘’]/g, "'"));
const KNOWLEDGE: ReadonlySet<CheckFamily> = new Set(["lore", "search", "read"]);
const wordCount = (text: string) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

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
export type RawFaith =
  | { kind: "check"; check: string; told: (typeof TOLD_AS)[number]; quote: string }
  | { kind: "unanswered"; actor: string; quote: string }
  | { kind: "invented"; actor: string; what: (typeof INVENTED_AS)[number]; quote: string };

function checkClaim(claim: Extract<RawFaith, { kind: "check" }>, text: string, context: FaithContext): FaithClaim | null {
  const check = context.checks.find((entry) => entry.ref === claim.check);
  if (!check || inSpeech(text, claim.quote)) {
    return null;
  }
  const knows = KNOWLEDGE.has(check.family);
  const fits =
    claim.told === "unsaid"
      ? check.passed && knows
      : claim.told === "free"
        ? !check.passed && !check.earlier && !knows && !context.priced
        : claim.told === "found"
          ? !check.passed && knows && !check.through && !check.answered
          : !check.passed && knows && !check.through && !check.earlier;
  if (!fits) {
    return null;
  }
  // The sentence itself says that they cannot tell, or, for a place told as
  // empty, the one after it does.
  if (claim.told === "absent" || claim.told === "found") {
    const sentences = sentenceTexts(text);
    const at = touched(sentences, claim.quote);
    if (at.length && CANNOT_TELL.test(sentences.slice(at[0], at[at.length - 1] + (claim.told === "absent" ? 2 : 1)).join(" "))) {
      return null;
    }
  }
  return { kind: "check", check, told: claim.told, quote: claim.quote };
}

const ASKS = /[?？]["'”’»)\]]*$/;

function unansweredClaim(claim: Extract<RawFaith, { kind: "unanswered" }>, text: string, context: FaithContext): FaithClaim | null {
  const name = context.heroes.get(claim.actor);
  const post = [...context.posts, ...context.open].find((entry) => entry.characterId === claim.actor && squash(entry.text).includes(squash(claim.quote)));
  if (!name || !post || wordCount(claim.quote) < 2) {
    return null;
  }
  const sentences = sentenceTexts(post.text);
  const held = touched(sentences, claim.quote).map((at) => sentences[at]);
  // What one hero asks another is their players' to answer.
  const others = [...context.heroes].filter(([id]) => id !== claim.actor).flatMap(([, other]) => textKey(other).split(" ").slice(0, 1));
  const asks = held.some((sentence) => ASKS.test(sentence));
  if (asks && held.some((sentence) => textKey(sentence).split(/[^\p{L}\p{N}]+/u).some((word) => others.includes(word)))) {
    return null;
  }
  // What waits on a condition has not come due.
  const plain = squash(splitConditions(post.text).plain);
  const own = new Set(stems(claim.quote, context.language));
  const plainStems = new Set(stems(plain, context.language));
  if (own.size && ![...own].some((stem) => plainStems.has(stem))) {
    return null;
  }
  // A deed told in a paragraph that names its hero and holds half its words
  // is no deed passed over, whatever the reader says.
  if (!asks && own.size) {
    const first = textKey(name).split(" ")[0];
    const told = `${context.before ?? ""}\n\n${text}`.split(/\n{2,}/).some((paragraph) => {
      const said = new Set(stems(paragraph, context.language));
      return textKey(paragraph).split(/[^\p{L}\p{N}]+/u).includes(first) && [...own].filter((stem) => said.has(stem)).length * 2 >= own.size;
    });
    if (told) {
      return null;
    }
  }
  return { kind: "unanswered", character: claim.actor, name, asks, quote: claim.quote };
}

// Whether a quote names its hero only as somebody's owner.
function onlyOwner(quote: string, name: string): boolean {
  const first = textKey(name).split(" ")[0];
  const said = textKey(quote.replace(/[‘’]/g, "'")).split(/[^\p{L}\p{N}']+/u);
  return said.some((word) => word.startsWith(`${first}'`)) && !said.includes(first);
}

// Whether the paragraph a line stands in names a hero outside its quotation
// marks.
function saidBeside(text: string, quote: string, name: string): boolean {
  const first = textKey(name).split(" ")[0];
  const key = squash(quote);
  return text.split(/\n{2,}/).some((paragraph) => squash(paragraph).includes(key) && textKey(paragraph.replace(QUOTE, " ")).split(/[^\p{L}\p{N}]+/u).includes(first));
}

// How much of a quote must be the post's own words for it to be the post told.
const OWN_SHARE = 1 / 3;
// Of a long quote two of its own words will do: it holds the scene around the
// deed too, where the reader was asked for the made-up words alone.
const LONG_QUOTE = 8;
const LONG_SHARED = 2;

function inventedClaim(claim: Extract<RawFaith, { kind: "invented" }>, text: string, context: FaithContext): FaithClaim | null {
  const name = context.heroes.get(claim.actor);
  if (!name) {
    return null;
  }
  const post = context.posts.find((entry) => entry.characterId === claim.actor);
  // Of one who posted nothing only words and choices are made up: a hero who
  // stands by is told standing by.
  if (!post && claim.what !== "says" && claim.what !== "decides") {
    return null;
  }
  // A hero's spoken line stands in quotation marks; the rest never does.
  if (claim.what !== "says" && inSpeech(text, claim.quote)) {
    return null;
  }
  // And only the prose makes a line theirs: the reader has given a bystander's
  // answer to the hero asked (pc-speech-logic.ts holds its own cut to this).
  if (claim.what === "says" && context.heroes.size > 1 && !saidBeside(text, claim.quote, name)) {
    return null;
  }
  const { plain, under } = splitConditions(post?.text ?? "");
  const people = new Set([...context.heroes.values()].flatMap((hero) => stems(hero, context.language)));
  const made = [...new Set(stems(claim.quote, context.language))].filter((stem) => !people.has(stem));
  const waits = new Set(stems(under, context.language));
  if (claim.what === "fact") {
    // Only what the post itself put as an "if", or said aloud, as a joke is.
    const aloud = [...(post?.text ?? "").matchAll(QUOTE)].flatMap((match) => stems(quotedText(match), context.language));
    const meant = new Set([...waits, ...aloud]);
    return made.some((stem) => meant.has(stem)) ? { kind: "invented", character: claim.actor, name, what: "fact", quote: claim.quote } : null;
  }
  const own = new Set(stems([plain, ...(context.ruled.get(claim.actor) ?? [])].join(" . "), context.language));
  const shared = made.filter((stem) => own.has(stem)).length;
  const early = made.some((stem) => waits.has(stem) && !own.has(stem));
  const stops = claim.what === "does" && STOPS.test(claim.quote) && !STOPS.test(post?.text ?? "");
  if (!stops && (made.length ? shared >= Math.min(Math.max(1, made.length * OWN_SHARE), made.length > LONG_QUOTE ? LONG_SHARED : made.length) : claim.what !== "says")) {
    return null;
  }
  // "Vesper's pass catches the light", "Fen's rope goes tight": a thing of
  // theirs does something, and they do nothing.
  if ((claim.what === "does" || claim.what === "decides") && onlyOwner(claim.quote, name)) {
    return null;
  }
  if (claim.what === "does" && !early && STEPS.test(claim.quote) && wordCount(claim.quote) <= STEP_WORDS) {
    return null;
  }
  return { kind: "invented", character: claim.actor, name, what: claim.what, quote: claim.quote };
}

// A claim of these kinds held to what the server knows; null when it falls.
// `inText`: the quote stands in the passage, as every quote of it must but one
// copied from a post.
export function faithClaim(claim: RawFaith, text: string, inText: boolean, context: FaithContext): FaithClaim | null {
  if (claim.kind === "unanswered") {
    return unansweredClaim(claim, text, context);
  }
  if (!inText) {
    return null;
  }
  return claim.kind === "check" ? checkClaim(claim, text, context) : inventedClaim(claim, text, context);
}

// ---- what goes back ----

const UNPOSTED: Record<(typeof INVENTED_AS)[number], (name: string, quote: string) => string> = {
  says: (name, quote) => `${name} says what their player never wrote ("${quote}"): leave those words out.`,
  does: (name, quote) => `${name} does what their player did not post ("${quote}"): leave it out, or stop before it.`,
  decides: (name, quote) => `a choice is made for ${name} ("${quote}"): leave it to their player.`,
  feels: (name, quote) => `${name} is told what to feel ("${quote}"): show what is there, and leave the feeling to their player.`,
  fact: (name, quote) => `${name}'s player only joked or said "if", and it is told as having happened ("${quote}"): it has not.`,
};

function checkFault(claim: Extract<FaithClaim, { kind: "check" }>, tools: boolean): string {
  const { name, label } = claim.check;
  switch (claim.told) {
    case "absent":
      return `${name}'s ${label} missed, and it is told as nothing being there ("${claim.quote}"): say what ${name} went through and that they cannot tell.`;
    case "found":
      return `${name}'s ${label} missed, and it is told with what a success would have given ("${claim.quote}"): take that out, and say what ${name} went through and that they cannot tell.`;
    case "free":
      return `${name}'s ${label} missed, and it costs nothing ("${claim.quote}"): if something was at stake, name one price now, once${tools ? ", and apply it with its tool" : ", in what the others do or in what is lost"}.`;
    case "unsaid":
      return `${name}'s ${label} succeeded, and what it gave is not told ("${claim.quote}"): say the name, the number, the place or the cause itself.`;
  }
}

// One line for each fault of a telling that has to be told again; `tools`:
// the next call can still run some.
export function faithFaults(claims: readonly FaithClaim[], tools: boolean): string[] {
  return claims.flatMap((claim) => (claim.kind === "check" ? [checkFault(claim, tools)] : claim.kind === "invented" ? [UNPOSTED[claim.what](claim.name, claim.quote)] : []));
}

export function faithPrompt(faults: readonly string[]): string {
  return `[System] Your narration does not keep to the dice or to what the players wrote: ${faults.join(" Also, ")} Tell the moment again with only that changed.`;
}

// How much of its sentence a quote must be for the cut of that sentence to
// take out the made-up words and nothing else.
const WHOLE_SENTENCE = 0.6;

// What of a reading is worth sending the telling back for. A check told wrong
// always is: no cut puts right what a miss or a success means. Something made
// up is only where cutting it out would take the rest of its sentence along, and
// for a line of speech, which is cut more narrowly yet (pc-speech-logic.ts),
// and a feeling alone never is: the server cuts both out when the turn is told,
// and the table waits for no second telling.
export function faithToRetell(claims: readonly FaithClaim[], text: string): FaithClaim[] {
  const sentences = sentenceTexts(text);
  const cutClean = (quote: string, what: string) =>
    what !== "says" &&
    touched(sentences, quote).every((at) => wordCount(quote) >= wordCount(sentences[at]) * WHOLE_SENTENCE);
  const wrong = claims.filter((claim) => claim.kind !== "unanswered");
  return wrong.some((claim) => claim.kind === "check" || (claim.kind === "invented" && claim.what !== "feels" && !cutClean(claim.quote, claim.what))) ? wrong : [];
}

// The sentences to cut when no call is left to tell the moment again: what was
// made up, and a miss told as an empty room or as the find. A price nobody
// named and a fact nobody told are not mended by a cut, and a line of speech
// is cut by its own rules (pc-speech-logic.ts pcLineCuts).
export function faithCuts(claims: readonly FaithClaim[]): string[] {
  return claims.flatMap((claim) => ((claim.kind === "invented" && claim.what !== "says") || (claim.kind === "check" && (claim.told === "absent" || claim.told === "found")) ? [claim.quote] : []));
}
