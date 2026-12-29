// Who is talking (docs/vtt-parity-implementation-plan.md section 8.1).
// A DM message may be spoken as one person outright (speaker_json), or
// its quoted lines may be attributed after the fact. Who said each line is
// decided on the server when the message is written and stored with it
// (SpokenLine, campaign_messages.speech_json): attributeSpeech below reads
// person-written text, and model-written text gets the claims reader's
// speakers first (src/lib/dm/claims.ts), with attributeSpeech for the lines
// the reader leaves out. The transcript, the scene inserts and the
// narration voices all draw the stored lines (segmentsOf), so they can never
// disagree.
//
// attributeSpeech reads a passage the way a reader does it: by the line's
// own tag ("...," says Marla; "...", dice Marla), else by whoever the
// sentence before it is about ("Marla looks up."), else, for a line that
// opens its paragraph, by the action after it ("Not tonight." Venn
// frowns.). A name that is merely nearby proves nothing: after "Sella turns
// to Liriel." the line is Sella's, and when Sella is nobody the table
// knows, it is nobody's. Conservative on purpose: an unattributed quote
// stays the narrator's, because a wrong face on a line is worse than none.
// It reads structure, so it reads every table language alike, with English
// pronouns as the one exception (src/lib/dm/speech-prose.ts). Pure.

import { genderMark, type Gender, type GenderMark } from "@/lib/gender";
import { commonWords, textKey, words } from "@/lib/language/text-logic";
import { normalizeDelivery, type Delivery } from "@/lib/dm/delivery-logic";
import { UNSPOKEN_MARKS } from "@/lib/dm/quote-logic";
import {
  aboutSubject,
  genderOf,
  gendersIn,
  keyOf,
  LEAD,
  opensSentence,
  QUOTE,
  QUOTE_OPEN,
  quotedText,
  sentencesOf,
  speakerMatchers,
  SPEECH_WINDOW_WORDS,
  strangerLines,
  subjectOf,
  tagCarriesOn,
  tagStandsAlone,
  tagOf,
  written,
  type Named,
  type Pointer,
  type Reading,
} from "@/lib/dm/speech-prose";

// How far a tag may run between the two halves of one split line
// (speech-prose.ts tagCarriesOn), for the modules that read by it.
export { SPEECH_WINDOW_WORDS };

// `pc` is a character at the table (a player's, or an AI companion), and
// `monster` a creature of the fight. `aliases` are other names the same
// person answers to, and `gender` the field the English pronouns are
// matched against. `proposed` marks a name the claims reader gave a line's
// speaker who is nobody the table lists, held until the prose confirms it
// (confirmedNewcomer). None of the three is stored with a line.
export type Speaker = {
  kind: "narrator" | "npc" | "monster" | "pc";
  id: string;
  name: string;
  aliases?: string[];
  gender?: Gender;
  proposed?: boolean;
};

// `written` is a line as the passage has it, its quotation marks included.
export type SpeechSegment = { kind: "prose"; text: string } | { kind: "speech"; text: string; speaker: Speaker; written?: string };

// One attributed line of a message, by its words: the key a variant or an
// edit keeps for every line it leaves unchanged. `how` is how it is said
// (delivery-logic.ts), for the narration voices, when the claims reader told.
export type SpokenLine = { line: string; speaker: Speaker; how?: Delivery };

// A sentence that hands the floor straight to the line after it: a known
// name, a word or two, and the comma or colon before the line ("Pike
// watches as Marla says,", "Vorian grida:").
function leadIn(sentence: string, reading: Reading): Named | null {
  if (!/[,:]\s*$/.test(sentence)) {
    return null;
  }
  let last: { speaker: Named["speaker"]; start: number; end: number } | null = null;
  for (const { speaker, pattern, short } of reading.matchers) {
    pattern.lastIndex = 0;
    let found: RegExpExecArray | null;
    while ((found = pattern.exec(sentence))) {
      const atStart = opensSentence(sentence.slice(0, found.index));
      if (written(found, short, reading, atStart) && (!last || found.index + found[0].length > last.end)) {
        last = { speaker, start: found.index, end: found.index + found[0].length };
      }
    }
  }
  if (!last || !/^(?:\s+\p{Ll}+){1,2}\s*[,:]\s*$/u.test(sentence.slice(last.end))) {
    return null;
  }
  const text = sentence.slice(last.start);
  return { kind: "name", speaker: last.speaker, text, end: last.end - last.start };
}

type Context = {
  reading: Reading;
  // Each known person's gender field, by keyOf, for the English pronouns.
  genders: Map<string, GenderMark>;
};

// Who the prose before a line is about: the person its last sentence
// opens with, or, at an English table, when that sentence says "she" or
// "he", the person the sentences before it were about, back to the
// previous line's speaker. `told` is the pronoun of the line's own tag
// ("...," she says). A pronoun is only followed back past a sentence that
// names somebody else as well when the passage shows it means the person
// followed, and never when "she" and "he" both stand for the speaker.
// `oneVoice` is true when the line's paragraph, up to it, holds the previous
// speaker's lines and nobody else's.
function lookBack(
  before: string,
  previous: Speaker | null,
  afterLine: boolean,
  context: Context,
  told: Pointer | null,
  oneVoice = false,
): Speaker | null {
  const { reading, genders } = context;
  const sentences = sentencesOf(before);
  const last = sentences[sentences.length - 1];
  if (!told && last) {
    const lead = leadIn(last.text, reading);
    if (lead) {
      return lead.speaker;
    }
  }
  // Every way the line's tag and the sentences followed back call the
  // speaker: two different ways is two people.
  const said = new Set<GenderMark>(told ? gendersIn(aboutSubject(told).text, reading) : []);
  const agrees = (speaker: Speaker) => {
    const known = genders.get(keyOf(speaker)) ?? "";
    return !known || !said.size || said.has(known);
  };
  let chained = told !== null;
  for (let index = sentences.length - 1; index >= Math.max(0, sentences.length - 4); index -= 1) {
    let subject = subjectOf(sentences[index].text, reading);
    // The words straight after the previous line are its tag, about its
    // speaker, which a pronoun after them follows ("...," says Marla. She
    // sits.). With nothing between, the paragraph decides: a new speaker
    // takes a new paragraph, so a line that carries on in a paragraph only
    // the previous speaker has spoken in is still theirs ("...," he
    // whispers, his voice trembling. "He was just following orders."), as
    // it already was after a tag that opens on the name ("...," Marla says.
    // "Fine."). The second half went to nobody (issue 943). A reply on a new
    // paragraph may be anyone's, and so may a line in a paragraph that
    // already holds two voices ("...," says Marla. "...," says Pike. "Who?").
    if (index === 0 && afterLine && /^[\s,—–]*\p{Ll}/u.test(sentences[0].text)) {
      if (!chained && !oneVoice) {
        return null;
      }
      subject = previous ? { kind: "name", speaker: previous, text: "", end: 0 } : { kind: "other" };
    }
    if (subject.kind === "none") {
      continue;
    }
    if (subject.kind === "other") {
      return null;
    }
    const about = aboutSubject(subject);
    const gender = genderOf(about.text, reading) || (subject.kind === "name" ? (subject.gender ?? "") : "");
    for (const named of gendersIn(about.text, reading)) {
      said.add(named);
    }
    if (said.size > 1) {
      return null;
    }
    if (subject.kind === "name") {
      if (chained) {
        // Somebody else is named here too, so "she" could be them. It is
        // settled when the passage calls this person "she" as well, or calls
        // the other one "he" ("Marla turns to Pike, his face grim.").
        const known = genders.get(keyOf(subject.speaker)) || gender;
        const others = gendersIn(about.rest, reading);
        const ruledOut = said.size === 1 && others.length === 1 && !said.has(others[0]);
        if (!agrees(subject.speaker) || (!about.whole && !(known && said.has(known)) && !ruledOut)) {
          return null;
        }
      }
      return subject.speaker;
    }
    chained = true;
  }
  // Every sentence since the previous line went on about "her": the one
  // who spoke it.
  if (chained && afterLine && previous && sentences.length <= 4 && agrees(previous)) {
    return previous;
  }
  return null;
}

// Whether the sentence straight after a line opens on somebody other than
// `speaker`: someone the table knows, or a word the story only ever writes with
// a capital, which is how a name reads when its owner has no row yet. After a
// line that ends its own sentence no word list tells a tag from an action, so
// "Who's asking?" Fella says. and "No." Fella flinches. read alike, and the
// first of those wore the face of whoever the prose before it was about.
function opensOnSomeoneElse(after: string, speaker: Speaker, reading: Reading): boolean {
  const next = (sentencesOf(after)[0]?.text ?? "").replace(LEAD, "");
  // A sentence of its own, so a word of a longer name at its start counts
  // only if the story never writes it in lower case: "Old habits die hard."
  // after Marla's line is not Old Pike taking it from her.
  const subject = subjectOf(next, reading, true);
  if (subject.kind === "name") {
    return keyOf(subject.speaker) !== keyOf(speaker);
  }
  const first = words(next)[0] ?? "";
  return subject.kind === "other" && /^\p{Lu}/u.test(first) && !reading.common.has(textKey(first));
}

// Who said the line at [start, end), when the prose around it says.
function whoSaid(
  text: string,
  line: { start: number; end: number; words: string },
  boundary: number,
  previous: Speaker | null,
  context: Context,
  oneVoice: boolean,
): Speaker | null {
  const lineStart = text.lastIndexOf("\n", line.start - 1) + 1;
  const lineEnd = text.indexOf("\n", line.end);
  const nextQuote = text.slice(line.end).search(QUOTE_OPEN);
  const stop = Math.min(lineEnd === -1 ? text.length : lineEnd, nextQuote === -1 ? text.length : line.end + nextQuote);
  const after = text.slice(line.end, stop);
  const before = text.slice(boundary, line.start);
  const back = (told: Pointer | null) => lookBack(before, boundary > 0 ? previous : null, boundary > 0, context, told, oneVoice);
  const tag = tagOf(line.words, after, context.reading);
  if (tag) {
    if (tag.kind === "name") {
      return tag.speaker;
    }
    return tag.kind === "pronoun" ? back(tag) : null;
  }
  // Prose before the line in its own paragraph: whoever that is about, unless
  // the words after it may be saying somebody else spoke it.
  if (text.slice(Math.max(boundary, lineStart), line.start).trim()) {
    const about = back(null);
    return about && opensOnSomeoneElse(after, about, context.reading) ? null : about;
  }
  // The line opens its paragraph. An action after it in the same paragraph
  // is the speaker's own ("Not tonight." Venn frowns.). It opens a sentence,
  // so "Old habits die hard." is nobody's beat, not Old Pike's.
  const beat = subjectOf(sentencesOf(after)[0]?.text ?? "", context.reading, true);
  if (beat.kind === "name") {
    return beat.speaker;
  }
  if (beat.kind === "other") {
    return null;
  }
  // Otherwise the paragraph before, unless that one had a line of its own:
  // a paragraph that opens on a line after dialogue is a reply, and the
  // one person it is surely not is whoever spoke last.
  const earlier = text.slice(0, lineStart).trimEnd();
  if (boundary > earlier.lastIndexOf("\n") + 1) {
    return null;
  }
  return back(beat.kind === "pronoun" ? beat : null);
}

// The message as prose and attributed speech, in order, read from its
// words. `speakers` are the people the table knows; a quote the prose does
// not tie to one of them stays prose. `common` is commonWords over the
// recent story (the passage's own words count too); `englishPronouns` is true at
// an English table only.
export function attributeSpeech(
  text: string,
  speakers: Speaker[],
  options: { common?: ReadonlySet<string>; englishPronouns: boolean },
): SpeechSegment[] {
  const out: SpeechSegment[] = [];
  if (!speakers.length) {
    return text ? [{ kind: "prose", text }] : [];
  }
  const reading: Reading = {
    matchers: speakerMatchers(speakers),
    common: new Set([...(options.common ?? []), ...commonWords([text])]),
    englishPronouns: options.englishPronouns,
  };
  const genders = new Map<string, GenderMark>(
    speakers.map((speaker) => [keyOf(speaker), genderMark(speaker.gender)]),
  );
  const context: Context = { reading, genders };
  // Where the prose before the next line starts: the end of the last line
  // put on someone, and the end of the last line at all.
  let last = 0;
  let boundary = 0;
  // Who spoke the line that ended at `boundary`, for a line the tag splits
  // in two: "We ride at dawn," said Marla, "and not a moment later."
  let previous: Speaker | null = null;
  // Who spoke each line of the current paragraph so far ("" for a line put
  // on nobody), and where that paragraph starts.
  let paragraph = -1;
  let voices: string[] = [];
  for (const match of text.matchAll(QUOTE)) {
    const start = match.index;
    const end = start + match[0].length;
    const words = quotedText(match);
    const opens = text.lastIndexOf("\n", start - 1) + 1;
    if (opens !== paragraph) {
      paragraph = opens;
      voices = [];
    }
    const said: Speaker | null = previous;
    const oneVoice: boolean = said !== null && voices.length > 0 && voices.every((voice) => voice === keyOf(said));
    // The tag between this line and the last one ends on a comma: the
    // sentence, and so the speaker, carries on, whoever is named next
    // ("...," says Marla, "..." Pike spits). After a full stop the prose
    // around the line decides (whoSaid), the paragraph's voices with it.
    const between = text.slice(boundary, start);
    const carriesOn: boolean = previous !== null && tagCarriesOn(between);
    const found: Speaker | null = carriesOn ? previous : whoSaid(text, { start, end, words }, boundary, previous, context, oneVoice);
    boundary = end;
    previous = found;
    voices.push(found ? keyOf(found) : "");
    if (!found) {
      continue;
    }
    if (start > last) {
      out.push({ kind: "prose", text: text.slice(last, start) });
    }
    out.push({ kind: "speech", text: words, speaker: found });
    last = end;
  }
  if (last < text.length) {
    out.push({ kind: "prose", text: text.slice(last) });
  }
  return out.filter((segment) => segment.text.trim().length > 0);
}

// The quoted lines the prose gives to somebody the table does not list, each
// with the people its paragraph does name (speech-prose.ts strangerLines),
// read with the same words attributeSpeech reads by. A reader's speaker for
// such a line is held to them (speech-lines.ts modelTextLines, issue 965).
export function unlistedSpeakerLines(
  text: string,
  speakers: Speaker[],
  options: { common?: ReadonlySet<string>; englishPronouns: boolean },
): Map<string, Set<string>> {
  return strangerLines(text, {
    matchers: speakerMatchers(speakers),
    common: new Set([...(options.common ?? []), ...commonWords([text])]),
    englishPronouns: options.englishPronouns,
  });
}

// The lines a reader gave to one person of the world and the passage's words
// give to another, by the words: where the paragraph names the one before the
// line and never the other. The run read Thessaly's five lines, in a paragraph
// that opens on her, as Ibbeth's, whom she is said not to look at after the
// first of them (arc run 2026-12-28, #78). The reader's own word stands wherever
// the words are less than clear: a tag that says "she" counts for somebody
// recorded as she. The correction carries to the lines the reader gave the same
// person in the same paragraph, which it read as one voice.
export function linesTheWordsSettle(
  text: string,
  read: readonly SpokenLine[],
  speakers: Speaker[],
  options: { common?: ReadonlySet<string>; englishPronouns: boolean },
): Map<string, Speaker> {
  const out = new Map<string, Speaker>();
  const reading: Reading = {
    matchers: speakerMatchers(speakers),
    common: new Set([...(options.common ?? []), ...commonWords([text])]),
    englishPronouns: options.englishPronouns,
  };
  const genders = new Map(speakers.map((speaker) => [keyOf(speaker), genderMark(speaker.gender)]));
  const byWords = new Map(attributeSpeech(text, speakers, options).flatMap((segment) => (segment.kind === "speech" ? [[segment.text, segment.speaker] as const] : [])));
  const names = (stretch: string, speaker: Speaker) =>
    reading.matchers.some(
      (matcher) =>
        (keyOf(matcher.speaker) === keyOf(speaker) || textKey(matcher.speaker.name) === textKey(speaker.name)) &&
        sentencesOf(stretch).some((sentence) => [...sentence.text.matchAll(matcher.pattern)].some((found) => written(found, matcher.short, reading, opensSentence(sentence.text.slice(0, found.index))))),
    );
  let paragraph = -1;
  let corrected: { from: string; to: Speaker } | null = null;
  for (const { start, end, words: line, spoken } of quotedLines(text, read)) {
    const opens = text.lastIndexOf("\n", start - 1) + 1;
    if (opens !== paragraph) {
      paragraph = opens;
      corrected = null;
    }
    if (!spoken || spoken.speaker.kind !== "npc") {
      continue;
    }
    const said = byWords.get(line);
    if (corrected?.from === keyOf(spoken.speaker) && (!said || keyOf(said) !== corrected.from)) {
      out.set(spoken.line, corrected.to);
      continue;
    }
    if (!said || said.kind !== "npc" || keyOf(said) === keyOf(spoken.speaker) || textKey(said.name) === textKey(spoken.speaker.name)) {
      continue;
    }
    const before = text.slice(opens, start).replace(QUOTE, " ");
    const [after] = text.slice(end).split(/\n/, 1);
    const tag = tagOf(line, after, reading);
    const called = tag?.kind === "pronoun" ? gendersIn(tag.text.slice(0, tag.end), reading) : [];
    const known = genders.get(keyOf(said)) ?? "";
    if (names(before, said) && !names(before, spoken.speaker) && (tag?.kind !== "pronoun" || (known !== "" && (called.length === 0 || called.includes(known))))) {
      out.set(spoken.line, said);
      corrected = { from: keyOf(spoken.speaker), to: said };
    }
  }
  return out;
}

// The lines whose own tag names who says them ("...," says Quarion): the one
// reading of the words that is no guess, where a person merely near a line is.
export function taggedLines(text: string, speakers: Speaker[], options: { common?: ReadonlySet<string>; englishPronouns: boolean }): SpokenLine[] {
  const reading: Reading = {
    matchers: speakerMatchers(speakers),
    common: new Set([...(options.common ?? []), ...commonWords([text])]),
    englishPronouns: options.englishPronouns,
  };
  return [...text.matchAll(QUOTE)].flatMap((match): SpokenLine[] => {
    const line = quotedText(match);
    const [after] = text.slice(match.index + match[0].length).split(/\n/, 1);
    const nextQuote = after.search(QUOTE_OPEN);
    const tag = tagOf(line, nextQuote === -1 ? after : after.slice(0, nextQuote), reading);
    return tag?.kind === "name" ? [{ line, speaker: storedSpeaker(tag.speaker) }] : [];
  });
}

// Whether a person the table does not list yet spoke a line, by a name the
// claims reader read off the prose: the narrator made them up on the spot and
// never registered them, so their lines had no face and no voice (issue
// 1027). The reader alone is not trusted with it (it put a stranger's line
// on whoever spoke last, issue 965), nor the structure alone (a place opening
// a sentence reads like a person). Both must agree: the name is written in
// the prose outside the quotes, with its capital, as a name of a few words,
// and the reading above, told of them, gives them this line.
export function confirmedNewcomer(
  text: string,
  line: string,
  name: string,
  speakers: Speaker[],
  options: { common?: ReadonlySet<string>; englishPronouns: boolean },
): boolean {
  const trimmed = name.trim();
  const parts = words(trimmed);
  if (!trimmed || trimmed.length > 60 || !parts.length || parts.length > 5 || !/^\p{Lu}/u.test(trimmed) || !/^\p{Lu}/u.test(parts[parts.length - 1])) {
    return false;
  }
  const prose = text.replace(QUOTE, " ");
  if (!prose.includes(trimmed) || speakers.some((speaker) => [speaker.name, ...(speaker.aliases ?? [])].some((known) => textKey(known) === textKey(trimmed)))) {
    return false;
  }
  const newcomer: Speaker = { kind: "npc", id: "", name: trimmed };
  return attributeSpeech(text, [...speakers, newcomer], options).some(
    (segment) => segment.kind === "speech" && segment.text === line && segment.speaker === newcomer,
  );
}

// Who is stored as a line's speaker: who they are, never what they were
// matched by.
export function storedSpeaker(speaker: Speaker): Speaker {
  return { kind: speaker.kind, id: speaker.id, name: speaker.name };
}

// The attributed lines of a set of segments, for storing with the message.
export function linesOf(segments: SpeechSegment[]): SpokenLine[] {
  return segments.flatMap((segment) => (segment.kind === "speech" ? [{ line: segment.text, speaker: storedSpeaker(segment.speaker) }] : []));
}

// A claims reader's speaker claim as the line it stores.
export function spokenClaim(claim: SpokenLine): SpokenLine {
  return { line: claim.line, speaker: claim.speaker, ...(claim.how ? { how: claim.how } : {}) };
}

// Whether a passage holds a quoted line at all: nothing to attribute
// otherwise.
export function hasQuotedLine(text: string): boolean {
  return [...text.matchAll(QUOTE)].length > 0;
}

// The marks the narration voices never read (quote-logic.ts), for the voices'
// own module (src/lib/tts-segments.ts speechText).
export { UNSPOKEN_MARKS };

// A line as the voices hear it: without those marks, its spaces single and
// plain. French sets a no-break space before "?" and "!".
export function spokenKey(line: string): string {
  return line.replace(UNSPOKEN_MARKS, "").replace(/\s+/g, " ").trim();
}

// The message as prose and speech, from the lines stored with it: a quote
// whose words a stored line holds is that speaker's, every other quote
// stays prose. The lines are stored as written, while the voices read the
// text without its markdown and with single spaces, so a quote is also
// matched as it is heard: "It *replaces* it." kept its speaker's face in the
// transcript but went to the narrator's voice (issue 1235).
export function segmentsOf(text: string, lines: readonly SpokenLine[]): SpeechSegment[] {
  const out: SpeechSegment[] = [];
  let last = 0;
  for (const { start, end, words, spoken } of quotedLines(text, lines)) {
    if (!spoken) {
      continue;
    }
    if (start > last) {
      out.push({ kind: "prose", text: text.slice(last, start) });
    }
    out.push({ kind: "speech", text: words, speaker: spoken.speaker, written: text.slice(start, end) });
    last = end;
  }
  if (last < text.length) {
    out.push({ kind: "prose", text: text.slice(last) });
  }
  return out.filter((segment) => segment.text.trim().length > 0);
}

// Every quoted line of a passage where it stands, marks included, with the
// stored line whose words it holds, if any.
export function quotedLines(text: string, lines: readonly SpokenLine[]): Array<{ start: number; end: number; words: string; spoken: SpokenLine | undefined }> {
  const byWords = new Map(lines.map((entry) => [entry.line, entry]));
  const bySound = new Map(lines.map((entry) => [spokenKey(entry.line), entry]));
  return [...text.matchAll(QUOTE)].map((match) => {
    const words = quotedText(match);
    return { start: match.index, end: match.index + match[0].length, words, spoken: byWords.get(words) ?? bySound.get(spokenKey(words)) };
  });
}

// What each person said in a passage, a whole line at a time, in order. The
// stored lines keep every quote where it stands, which is what the faces and
// the voices read by; read as things said they were torn in two wherever a
// tag splits a sentence, and a reader of the export had a townsman say "It's
// done," and "I'm holding," as whole lines (arc run 2026-12-26, F211). Here
// the two halves of a line its tag splits are one, and a line that ends on
// the comma of its tag ("It's done," Corl says.) loses that comma. So are two
// sentences with nothing but a tag between them ("Nothing," she says. "Not
// since the lamp went."): the file quoted people as saying "Nothing", "No" and
// "Witness" (arc run 2026-12-28, #78).
export function utterancesOf(text: string, lines: readonly SpokenLine[]): Array<{ line: string; speaker: Speaker }> {
  const out: Array<{ line: string; speaker: Speaker }> = [];
  let open: { line: string; speaker: Speaker; end: number } | null = null;
  const close = () => {
    if (open) {
      out.push({ line: open.line.replace(/[,，]\s*$/u, "").trim(), speaker: open.speaker });
      open = null;
    }
  };
  for (const { start, end, words, spoken } of quotedLines(text, lines)) {
    if (open && spoken && keyOf(spoken.speaker) === keyOf(open.speaker)) {
      const between = text.slice(open.end, start);
      const next = words.trimStart();
      if (tagCarriesOn(between)) {
        open = { line: `${open.line.trimEnd()} ${next}`, speaker: open.speaker, end };
        continue;
      }
      if (tagStandsAlone(open.line, between)) {
        const first: string = /^\p{Ll}/u.test(next) ? open.line.trimEnd() : open.line.trimEnd().replace(/[,，]$/u, ".");
        open = { line: `${first} ${next}`, speaker: open.speaker, end };
        continue;
      }
    }
    close();
    if (spoken) {
      open = { line: words, speaker: spoken.speaker, end };
    }
  }
  close();
  return out.filter((entry) => entry.line);
}

// The stored lines of a passage that it gives to a person it never names:
// not by the name stored with the line, nor by any name `namesOf` knows them
// by today. Every way a line finds its speaker starts from a name the
// passage writes (the reader is only offered who it names, the structural
// reading follows a name), so such a line was given by a reading that has
// since been corrected: a hero's possessive read as the name of the mentor
// named after her put four lines on a dead woman (arc run 2026-12-26, F206).
// Only the lines of people of the world, and only those the passage holds:
// a line of another take is judged by its own take.
export function unnamedSpeakerLines(text: string, lines: readonly SpokenLine[], namesOf: (speaker: Speaker) => readonly string[]): SpokenLine[] {
  const writes = (name: string): boolean => {
    const [matcher] = speakerMatchers([{ kind: "npc", id: "", name }]);
    return matcher !== undefined && [...text.matchAll(matcher.pattern)].some((found) => !matcher.short.has(textKey(found[0])) || /^\p{Lu}/u.test(found[0]));
  };
  const named = new Map<string, boolean>();
  return lines.filter(({ line, speaker }) => {
    if (speaker.kind !== "npc" || !text.includes(line)) {
      return false;
    }
    const key = keyOf(speaker);
    if (!named.has(key)) {
      named.set(key, [speaker.name, ...namesOf(speaker)].some((name) => name.trim() !== "" && writes(name)));
    }
    return named.get(key) === false;
  });
}

// The lines a message keeps after a rewrite: every earlier line, so an
// edit or a take switched back to keeps the speakers of the lines it did not
// change, and the new text's lines that are new.
export function mergeLines(earlier: readonly SpokenLine[], fresh: readonly SpokenLine[]): SpokenLine[] {
  const known = new Set(earlier.map((entry) => entry.line));
  return [...earlier, ...fresh.filter((entry) => !known.has(entry.line))];
}

// A player's Say (the composer's Say mode) as one quoted line. Words that
// carry quotation marks of their own go as written: they are already a
// line, or action with the line inside it ("Liriel leaves the stone. "Then
// tell us.""), which wrapping again turned wholly into speech.
export function spokenLine(text: string): string {
  const trimmed = text.trim();
  return /[“”"«»„]/.test(trimmed) ? trimmed : `"${trimmed}"`;
}

// Every speaker with a line, once, in the order they first speak.
export function speakersIn(segments: SpeechSegment[]): Speaker[] {
  const seen = new Set<string>();
  const out: Speaker[] = [];
  for (const segment of segments) {
    if (segment.kind === "speech" && !seen.has(textKey(segment.speaker.name))) {
      seen.add(textKey(segment.speaker.name));
      out.push(segment.speaker);
    }
  }
  return out;
}

export function normalizeSpeaker(raw: unknown): Speaker | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const kind = record.kind === "npc" || record.kind === "monster" ? record.kind : record.kind === "narrator" ? "narrator" : null;
  const name = typeof record.name === "string" ? record.name.trim().slice(0, 80) : "";
  if (!kind || (kind !== "narrator" && !name)) {
    return null;
  }
  return { kind, id: typeof record.id === "string" ? record.id.slice(0, 64) : "", name };
}

// The lines stored with a message (campaign_messages.speech_json), read
// back: a line or speaker that is not shaped as one is dropped.
export function normalizeSpokenLines(raw: unknown): SpokenLine[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.flatMap((entry: unknown) => {
    const record = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : {};
    const speaker = record.speaker && typeof record.speaker === "object" ? (record.speaker as Record<string, unknown>) : {};
    const kind = speaker.kind === "npc" || speaker.kind === "pc" || speaker.kind === "monster" ? speaker.kind : null;
    const name = typeof speaker.name === "string" ? speaker.name.trim().slice(0, 80) : "";
    if (typeof record.line !== "string" || !record.line || !kind || !name) {
      return [];
    }
    const how = normalizeDelivery(record.how);
    return [{ line: record.line.slice(0, 600), ...(how ? { how } : {}), speaker: { kind, id: typeof speaker.id === "string" ? speaker.id.slice(0, 64) : "", name } }];
  });
}
