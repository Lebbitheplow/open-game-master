// Reading the prose around a line of dialogue (src/lib/dm/speech.ts):
// where its sentences end, who each one is about, and what it calls them.
// Pure, like the attribution it serves.
//
// It reads structure, the same way in every table language: quote pairs,
// sentence ends, known names and where they stand. The one exception is
// English, whose pronouns ("she", "he", "her") are followed back to the
// person they mean (Reading.pronouns): languages that drop the subject
// pronoun (Italian, Spanish, Portuguese) or have no gendered one (Finnish,
// Hungarian, Indonesian) give that reading nothing to hold on to.

import type { Speaker } from "@/lib/dm/speech";
import type { GenderMark } from "@/lib/gender";
import { namesPattern, splitWords, textKey, words } from "@/lib/language/text-logic";
import { QUOTE, QUOTE_OPEN, quotedText } from "@/lib/dm/quote-logic";

// A quoted line and the words inside it: quote-logic.ts, the one definition
// of the pairs prose uses, for every module that reads a line through here.
export { QUOTE, QUOTE_OPEN, quotedText };

export function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

// How far a tag may run between the two halves of one split line.
export const SPEECH_WINDOW_WORDS = 8;

// Whether the words between two quoted lines are a tag the sentence runs on
// through: they end on a comma, are a few words, and stay in one paragraph
// ("We ride at dawn," said Marla, "and not a moment later."). The two quotes
// are then one line said by one person. `longest`: a caller that knows whose
// line it is lets the tag run on as far as its sentence does.
export function tagCarriesOn(between: string, longest = SPEECH_WINDOW_WORDS): boolean {
  return /,\s*$/.test(between) && wordCount(between) <= longest && !between.includes("\n") && (longest === SPEECH_WINDOW_WORDS || !/[.!?…]/u.test(between));
}

// Whether the words between two quoted lines are the first one's tag and
// nothing more, ended by a full stop ("Nothing," she says. "Not since the lamp
// went."): one short sentence that the first line runs on into, by its comma or
// by the small letter the tag opens with ("Well?" she says.).
export function tagStandsAlone(line: string, between: string): boolean {
  return (
    /\.\s*$/.test(between) &&
    !between.includes("\n") &&
    wordCount(between) <= SPEECH_WINDOW_WORDS &&
    sentencesOf(between).length === 1 &&
    (/[,，]\s*$/u.test(line) || /^\s*\p{Ll}/u.test(between))
  );
}

// `short` holds the single words of a longer name, lower-cased: they only
// count where the prose writes them as a name (`named`).
export type Matcher = { speaker: Speaker; pattern: RegExp; short: Set<string> };

// A word of a longer name that is somebody else's name with an ending or a
// particle on it, so never a name of this person's: an English possessive
// ("Ilvane's" in "Ilvane's mentor Maerin"), or a word whose part either side
// of an apostrophe is a word of another listed name ("d'Ilvane"). Taken as a
// name of the mentor's, "Ilvane's light catches the sigil rings" was a
// sentence about a dead woman, and the hero's next two lines were hers (arc
// run 2026-12-26, F206).
function borrowedWord(word: string, own: ReadonlySet<string>, claimed: ReadonlyMap<string, number>): boolean {
  const pieces = word.split("'");
  if (pieces.length < 2) {
    return false;
  }
  if (/^s$/i.test(pieces[pieces.length - 1])) {
    return true;
  }
  return pieces.some((piece) => {
    const key = textKey(piece);
    return key.length >= 3 && (claimed.get(key) ?? 0) > (own.has(key) ? 1 : 0);
  });
}

// Every name a speaker may go by in the prose: their name, their aliases,
// and any one word of a longer name ("Marla" or "Venn" for "Marla Venn")
// that nobody else at the table shares. Built once per message, longest
// spelling first so "Marla Venn" is never read as "Marla" with a word left
// over.
export function speakerMatchers(speakers: Speaker[]): Matcher[] {
  const claimed = new Map<string, number>();
  const full = new Set<string>();
  for (const speaker of speakers) {
    for (const name of [speaker.name, ...(speaker.aliases ?? [])]) {
      full.add(textKey(name));
    }
    for (const word of new Set(words(speaker.name).map(textKey))) {
      claimed.set(word, (claimed.get(word) ?? 0) + 1);
    }
  }
  const matchers: Matcher[] = [];
  for (const speaker of speakers) {
    const names = new Set<string>();
    for (const name of [speaker.name, ...(speaker.aliases ?? [])]) {
      if (name.trim()) {
        names.add(name.trim());
      }
    }
    const short = new Set<string>();
    const parts = words(speaker.name);
    if (parts.length > 1) {
      const own = new Set(parts.map(textKey));
      for (const word of parts) {
        const key = textKey(word);
        if (word.length >= 3 && /^\p{Lu}/u.test(word) && claimed.get(key) === 1 && !full.has(key) && !borrowedWord(word, own, claimed)) {
          names.add(word);
          short.add(key);
        }
      }
    }
    if (!names.size) {
      continue;
    }
    // Letter-aware edges, not \b, which takes "É" or "ø" for a gap and
    // so never found "Élodie" at all.
    matchers.push({ speaker, pattern: namesPattern(names, "giu"), short });
  }
  return matchers;
}

export type Reading = {
  matchers: Matcher[];
  // commonWords over the recent story and this passage.
  common: ReadonlySet<string>;
  // At an English table only: follow "she" and "he" back to the person
  // they mean.
  englishPronouns: boolean;
};

// Whether nothing but punctuation stands before a word in its sentence.
export function opensSentence(before: string): boolean {
  return /^[\s"“”'‘’«»„*_(\[—–,:;-]*$/u.test(before);
}

// "Hill" is Tom Hill; "the hill" is a hill. At a sentence start, where every
// word has a capital, a word of a longer name counts only if the story never
// writes it in lower case: "Marla frowns." is Marla, "Old habits die hard"
// is not Old Pike.
export function written(found: RegExpExecArray, short: Set<string>, reading: Reading, atStart: boolean): boolean {
  const key = textKey(found[0]);
  if (!short.has(key)) {
    return true;
  }
  return /^\p{Lu}/u.test(found[0]) && !(atStart && reading.common.has(key));
}

export type Found = { speaker: Speaker; end: number };

// The known person a stretch of prose opens with, past a common word or two:
// "Old Pike", "Captain Venn", "the Captain".
export function nameAt(text: string, reading: Reading, atStart: boolean): Found | null {
  let offset = 0;
  for (let skipped = 0; skipped <= 2; skipped += 1) {
    const rest = text.slice(offset);
    let best: Found | null = null;
    for (const { speaker, pattern, short } of reading.matchers) {
      pattern.lastIndex = 0;
      const found = pattern.exec(rest);
      if (found && found.index === 0 && written(found, short, reading, atStart && offset === 0) && (!best || offset + found[0].length > best.end)) {
        best = { speaker, end: offset + found[0].length };
      }
    }
    if (best) {
      return best;
    }
    const [gap, word = "", after = ""] = splitWords(rest);
    const space = /^\s+/.exec(after)?.[0];
    if (gap || !space || !reading.common.has(textKey(word))) {
      return null;
    }
    offset += word.length + space.length;
  }
  return null;
}

// English words that carry on about someone already named: "She smiles",
// "His voice drops". "It" is left out: "It is cold" is about nobody.
const ENGLISH_PRONOUN = /^(she|he|they|her|his|their|hers|him|them)\b/i;
// An English sentence that says what a thing is like: "It's charred at the
// edges but legible.", "It is cold.", "It was sealed with wax." Nobody does
// anything in it, so who the passage is about is whoever it was about
// before. Only the verb "to be", and not before a word in -ing: "It lunges"
// and "It's grinning" may be a creature the table has no name for, and that
// one is still somebody.
const ENGLISH_THING_IS = /^it(?:['’]s|\s+(?:is|was))(?!\p{L})(?!\s+\p{L}+ing(?!\p{L}))/iu;
// What a stretch about one person calls them: "she" or "he" where a
// clause opens ("She sighs, and he shrugs" is two people), and the "her"
// and "his" that are theirs. "Him" after a verb is somebody else.
const ENGLISH_OWN = /(?:^|[,;:]\s+|\b(?:and|but|then|while)\s+)(she|he)\b|\b(her|hers|herself|his|himself)\b/gi;

// The English pronoun a stretch of prose opens with, at an English table.
export function englishPronounAt(text: string, reading: Reading): RegExpExecArray | null {
  return reading.englishPronouns ? ENGLISH_PRONOUN.exec(text) : null;
}

function englishPronounCounts(text: string, reading: Reading): { f: number; m: number } {
  let f = 0;
  let m = 0;
  if (!reading.englishPronouns) {
    return { f, m };
  }
  for (const match of text.matchAll(ENGLISH_OWN)) {
    if (/^(?:she|her|hers|herself)$/i.test(match[1] ?? match[2])) {
      f += 1;
    } else {
      m += 1;
    }
  }
  return { f, m };
}

// What a stretch of prose about one person calls them, when it is clear.
export function genderOf(text: string, reading: Reading): GenderMark {
  const { f, m } = englishPronounCounts(text, reading);
  return f > 0 && f >= 2 * m ? "f" : m > 0 && m >= 2 * f ? "m" : "";
}

// Every way a stretch calls the people it is about.
export function gendersIn(text: string, reading: Reading): GenderMark[] {
  const { f, m } = englishPronounCounts(text, reading);
  return [...(f ? ["f" as const] : []), ...(m ? ["m" as const] : [])];
}

export type Sentence = { text: string; start: number };

// A sentence ends at . ! ? or … before a capital, a quote or the end of the
// text, and at every line break; "It's... consumption" stays one sentence.
const SENTENCE_END = /[.!?…]+["'”’»«)\]*_]*(?=\s+[\p{Lu}"“‘'«»„*_(\[]|\s*$)|\n+/gu;

export function sentencesOf(text: string): Sentence[] {
  const out: Sentence[] = [];
  let from = 0;
  const cut = (to: number) => {
    if (text.slice(from, to).trim()) {
      out.push({ text: text.slice(from, to), start: from });
    }
    from = to;
  };
  for (const match of text.matchAll(SENTENCE_END)) {
    cut(match.index + match[0].length);
  }
  cut(text.length);
  return out;
}

// What a sentence may open with before its first word: a stray quote,
// emphasis, a dash, the comma of a tag written outside its quote.
export const LEAD = /^[\s"“”'‘’«»„*_(\[—–,:;-]+/u;

export type Subject =
  | { kind: "name"; speaker: Speaker; text: string; end: number; gender?: GenderMark }
  | { kind: "pronoun"; text: string; end: number }
  | { kind: "other" }
  | { kind: "none" };

export type Pointer = Extract<Subject, { kind: "name" | "pronoun" }>;
export type Named = Extract<Subject, { kind: "name" }>;

// Words that give someone's name after saying who they are: "a broad,
// grey-haired man named Osric". The words up to the name open on an article and
// hold no second one and no preposition, so "the innkeeper nods to a man named
// Osric" is still about the innkeeper; "called" after "who" or "and" is
// somebody calling out. English, like the pronouns.
const ENGLISH_INTRODUCES = /^(?:an?|the|one)\s+((?:(?!(?:an?|the|to|at|of|with|from|by|for|on|in)\s)[\p{Ll}'’-]+,?\s+){1,8}?)(?:named|(?<!\b(?:who|that|which|and|has|had|have|then)\s+)called|known\s+as|by\s+the\s+name\s+of)\s+(?=\p{Lu})/iu;
const ENGLISH_MAN = /\b(?:man|boy|lad|gentleman|fellow)\s*$/i;
const ENGLISH_WOMAN = /\b(?:woman|girl|lass|lady|gentlewoman)\s*$/i;
const ENGLISH_PERSON = /\b(?:person|youth|child|elf|half-elf|dwarf|halfling|gnome|human|orc|half-orc|goliath|tiefling|dragonborn|villager|stranger|traveller|traveler)\s*$/i;

// The words that introduce a name, where a stretch of prose opens on them:
// how long they run and what they call the person.
function introducedAt(text: string): { length: number; gender: GenderMark; person: boolean } | null {
  const found = ENGLISH_INTRODUCES.exec(text);
  if (!found) {
    return null;
  }
  const gender = ENGLISH_MAN.test(found[1]) ? "m" : ENGLISH_WOMAN.test(found[1]) ? "f" : "";
  return { length: found[0].length, gender, person: gender !== "" || ENGLISH_PERSON.test(found[1]) };
}

// The people a passage introduces by name, outside its quotes: "a broad,
// grey-haired man named Osric". A sword called Dawnbringer and a village named
// Millbrook are introduced the same way, so only what the words call a person
// counts. For someone nobody registered yet (issue 1679).
export function introducedNames(text: string): string[] {
  const prose = text.replace(QUOTE, " ");
  const names = new Set<string>();
  for (const article of prose.matchAll(/(?<!\p{L})(?:an?|the|one)\s/giu)) {
    const rest = prose.slice(article.index);
    const intro = introducedAt(rest);
    const name = intro?.person ? /^\p{Lu}[\p{L}'’-]*(?:\s\p{Lu}[\p{L}'’-]*){0,3}/u.exec(rest.slice(intro.length))?.[0].replace(/['’]s$/u, "") : undefined;
    if (name) {
      names.add(name);
    }
  }
  return [...names];
}

// Who a sentence is about: the known person or the pronoun it opens with
// ("Marla looks up", "She smiles"), "other" when it opens with anybody or
// anything else ("Sella nods", "The fire pops", "says Marla"). A short
// phrase may come first ("With a sigh, Marla stands"): a few words before a
// comma, none of them written with a capital.
export function subjectOf(sentence: string, reading: Reading, atStart = true): Subject {
  const text = sentence.replace(LEAD, "").trimEnd();
  if (!text) {
    return { kind: "none" };
  }
  // A sentence about a thing between a person's action and their line is
  // read past (issue 1095): "She steps forward and presses a ledger into your
  // hands. It's charred at the edges but legible. "It lists who they sold
  // to."" left Captain Mira's second line in the scene to nobody, though her
  // first, a paragraph up, was hers.
  if (reading.englishPronouns && ENGLISH_THING_IS.test(text)) {
    return { kind: "none" };
  }
  const at = (body: string, start: boolean): Pointer | null => {
    // The pronoun first: nameAt reads past a common word or two, so "he tells
    // Bram" was about Bram, the one person it is surely not about.
    const pronoun = englishPronounAt(body, reading);
    if (pronoun) {
      return { kind: "pronoun", text: body, end: pronoun[0].length };
    }
    const found = nameAt(body, reading, start);
    return found ? { kind: "name", speaker: found.speaker, text: body, end: found.end } : null;
  };
  // A name set off after a few words saying who they are: "a stout
  // clerk—Captain Mira, the town's protector—leans back" is about Captain
  // Mira, whose lines after it went to nobody (issue 1027). The words before
  // the mark hold no capital past their first letter; the name comes straight
  // after it, with its capital, and not as somebody's ("the guard—Mira's
  // brother—steps up" is about the guard).
  const setOff = (body: string): Pointer | null => {
    const mark = /^([^,;:—–]{1,40}?)\s*[—–,]\s*(?=\p{Lu})/u.exec(body);
    if (!mark || wordCount(mark[1]) > 4 || /\s\p{Lu}/u.test(mark[1])) {
      return null;
    }
    const rest = body.slice(mark[0].length);
    const found = nameAt(rest, reading, false);
    if (!found || /^['’]s(?!\p{L})/u.test(rest.slice(found.end))) {
      return null;
    }
    return { kind: "name", speaker: found.speaker, text: rest, end: found.end };
  };
  // "A stout man named Osric wipes a mug", and the same set off after who they
  // are: "The innkeeper — a broad, grey-haired man named Osric who has run this
  // place for twenty years — wipes a mug". Read as a sentence about nobody
  // known, it left the innkeeper's first lines without a card (issue 1679).
  const introduced = (body: string): Pointer | null => {
    const head = /^[^,;:—–(]{1,40}?\s*[—–,(]\s*(?=(?:an?|the|one)\s)/iu.exec(body)?.[0] ?? "";
    for (const lead of head && wordCount(head.replace(/[—–,(]\s*$/u, "")) <= 4 && !/\s\p{Lu}/u.test(head) ? ["", head] : [""]) {
      const intro = introducedAt(body.slice(lead.length));
      const rest = body.slice(lead.length + (intro?.length ?? 0));
      const found = intro ? nameAt(rest, reading, false) : null;
      if (intro && found && !/^['’]s(?!\p{L})/u.test(rest.slice(found.end))) {
        return { kind: "name", speaker: found.speaker, text: rest, end: found.end, ...(intro.gender ? { gender: intro.gender } : {}) };
      }
    }
    return null;
  };
  const direct = at(text, atStart) ?? (reading.englishPronouns ? introduced(text) : null);
  if (direct) {
    return direct;
  }
  const opening = /^([^,;:]{1,60}),\s+/u.exec(text);
  const opened = opening && wordCount(opening[1]) <= 4 && !/\s\p{Lu}/u.test(opening[1]) ? text.slice(opening[0].length) : null;
  if (opened !== null) {
    const after = at(opened, false);
    if (after) {
      return after;
    }
  }
  return setOff(text) ?? (opened !== null ? setOff(opened) : null) ?? { kind: "other" };
}

// What a sentence says about the person it opens with, up to where
// anybody else is named (`rest`, empty when nobody else is).
export function aboutSubject(subject: Pointer): { text: string; whole: boolean; rest: string } {
  const other = subject.text.slice(subject.end).search(/\s\p{Lu}/u);
  return other === -1
    ? { text: subject.text.trim(), whole: true, rest: "" }
    : { text: subject.text.slice(0, subject.end + other).trim(), whole: false, rest: subject.text.slice(subject.end + other) };
}

export function keyOf(speaker: Speaker): string {
  return speaker.id || textKey(speaker.name);
}

// The tag straight after a line that runs on into it: "...," says Marla;
// "...", dice Marla; "...?" she asks. A line that ends its own sentence
// has none the words can tell from an action ("Not tonight." Venn frowns.),
// so the prose around it decides.
export function tagOf(line: string, after: string, reading: Reading): Subject | null {
  const text = (sentencesOf(after)[0]?.text ?? "").replace(LEAD, "").trimEnd();
  if (!text) {
    return null;
  }
  const continues = /[,—–-]$/.test(line.trimEnd()) || /^\s*[,—–]/.test(after) || /^\p{Ll}/u.test(text);
  if (!continues) {
    return null;
  }
  const subject = subjectOf(text, reading, false);
  if (subject.kind !== "other") {
    return subject;
  }
  // One word, then the speaker: "says Old Pike", "dice Marla", "orders the
  // Captain".
  const verb = /^(\p{Ll}+)\s+/u.exec(text);
  if (!verb) {
    return subject;
  }
  const rest = text.slice(verb[0].length);
  const found = nameAt(rest, reading, false);
  const pronoun = englishPronounAt(rest, reading);
  return found
    ? { kind: "name", speaker: found.speaker, text: rest, end: found.end }
    : pronoun
      ? { kind: "pronoun", text: rest, end: pronoun[0].length }
      : { kind: "other" };
}

// The people a stretch of prose names anywhere in it, by keyOf and by name:
// a companion is listed by the row behind them and spoken for by their sheet.
function namedIn(text: string, reading: Reading): Set<string> {
  const named = new Set<string>();
  for (const sentence of sentencesOf(text)) {
    for (const { speaker, pattern, short } of reading.matchers) {
      pattern.lastIndex = 0;
      let found: RegExpExecArray | null;
      while ((found = pattern.exec(sentence.text))) {
        if (written(found, short, reading, opensSentence(sentence.text.slice(0, found.index)))) {
          named.add(keyOf(speaker)).add(textKey(speaker.name));
        }
      }
    }
  }
  return named;
}

// Whether the prose before a line, inside its paragraph, is about somebody
// the table does not list: the last sentence that opens on anyone, followed
// back past "he" and "his" to whoever they stand for.
function aboutStranger(before: string, reading: Reading): boolean {
  const sentences = sentencesOf(before);
  for (let index = sentences.length - 1; index >= 0; index -= 1) {
    const subject = subjectOf(sentences[index].text, reading);
    if (subject.kind === "other") {
      return true;
    }
    if (subject.kind === "name") {
      return false;
    }
  }
  return false;
}

// Whether the words between two quotes of a paragraph leave the speaker where
// they were: a tag and what "she" does next ("she says.", "he says. He looks
// up."), with nobody else named or opening a sentence.
function sameVoiceGoesOn(between: string, reading: Reading): boolean {
  if (between.includes("\n") || !/^[\s,—–]*\p{Ll}/u.test(between) || namedIn(between, reading).size) {
    return false;
  }
  return sentencesOf(between).every(({ text }) => ["pronoun", "none"].includes(subjectOf(text, reading).kind));
}

// The quoted lines the prose around them gives to somebody the table does
// not list, each with the people its paragraph names: a tag that opens on
// someone else ("...," the cultist growls), the sentence before the line
// about someone else ("The lead cultist raises a hand, his voice a low
// growl."), or, for a line that opens its paragraph, the beat after it. The
// claims reader put such a line on whoever had spoken last, a companion the
// cultist was not (issue 965); a speaker its paragraph never names is a guess.
// English tables only: elsewhere a sentence that opens on "elle" or "er"
// reads as about nobody known, which would make every such line a stranger's.
export function strangerLines(text: string, reading: Reading): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  if (!reading.englishPronouns) {
    return out;
  }
  let boundary = 0;
  let strangerSpoke = false;
  for (const match of text.matchAll(QUOTE)) {
    const start = match.index;
    const end = start + match[0].length;
    const words = quotedText(match);
    const between = text.slice(boundary, start);
    const lineStart = text.lastIndexOf("\n", start - 1) + 1;
    const lineEnd = text.indexOf("\n", end);
    const paragraphEnd = lineEnd === -1 ? text.length : lineEnd;
    const nextQuote = text.slice(end).search(QUOTE_OPEN);
    const after = text.slice(end, Math.min(paragraphEnd, nextQuote === -1 ? text.length : end + nextQuote));
    const before = text.slice(Math.max(boundary, lineStart), start);
    boundary = end;
    const tag = tagOf(words, after, reading);
    // The keeper's "Well?" she says. "What does a jar like yours cost?" is all
    // the keeper's: the second half alone went to a teacher three days away
    // (arc run 2026-12-28, #78).
    const carried: boolean = strangerSpoke && (!tag || tag.kind === "pronoun") && sameVoiceGoesOn(between, reading);
    const stranger: boolean = carried || (tag
      ? tag.kind === "other" || (tag.kind === "pronoun" && aboutStranger(before, reading))
      : before.trim()
        ? aboutStranger(before, reading)
        : subjectOf(sentencesOf(after)[0]?.text ?? "", reading, true).kind === "other");
    strangerSpoke = stranger;
    if (stranger) {
      out.set(words, namedIn(text.slice(lineStart, paragraphEnd), reading));
    }
  }
  return out;
}
