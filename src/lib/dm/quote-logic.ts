// The marks prose sets words apart with, read the same way wherever the
// narration is tidied: a quotation, and a block of emphasis.
//
// Dependency-free, so the modules a test imports in plain Node (speech-prose,
// narration-tidy-logic, claims-logic) can all read it.

// A quoted line, in any pair prose uses: “…”, "…", «…», „…“, »…«. Only a
// matched pair is a line, so an apostrophe or a lone guillemet opens
// nothing; never across a line break, so one unclosed quote cannot swallow
// the paragraph after it.
//
// A German line opened on „ closes on “ or ”, or on the keyboard's straight
// quote, as a model often writes it („Gut", sagt sie.): closed only on the
// first two, such a line was no speech anywhere, and the two straight quotes
// of a passage paired around the prose between them (audit 2026-12-06, C5).
// A straight quote inside a line that does close on “ or ” further along is
// still the line's own („Er sagte "niemals" und ging“).
//
// The one definition every reader of a spoken line shares (speech-prose.ts
// and all that import it, narration-tidy-logic.ts): the second kept a copy
// "written out" for itself, which is how two lists drift apart.
export const QUOTE = /[“"]([^“”"\n]{2,600})[”"]|«([^«»\n]{2,600})»|„((?:[^„“”"\n]|"(?=[^„“”\n]*[“”])){2,600})[“”"]|»([^»«\n]{2,600})«/g;
export const QUOTE_OPEN = /[“"«„»]/;

// The words inside a QUOTE match, without its marks or the spaces French
// sets inside them (« Tenez »).
export function quotedText(match: RegExpMatchArray): string {
  return (match[1] ?? match[2] ?? match[3] ?? match[4] ?? "").trim();
}

// The marks the narration voices never read: markdown's emphasis, headings,
// block quotes and code.
export const UNSPOKEN_MARKS = /[*_#>`]/g;

// A passage as a speech server is sent it (issue 1541): every language's
// quotation marks as the keyboard's two, and the characters nobody sees
// (soft hyphen, zero-width space, word joiner, byte order mark) gone. A
// speech engine reads no quotation mark aloud, but a strict one answers a
// mark it does not know with an error: one „ (the low opening quote of
// Russian and German prose) had a whole passage refused as unsupported text
// and left unread. The apostrophe inside a word becomes the plain one, which
// engines read as the same word ("don’t", "l’elfe").
//
// The last step before the request, not part of speechText
// (src/lib/tts-segments.ts): until the passage is cut into its voices, the
// marks as written are what finds each quoted line its speaker (QUOTE above).
// The text the table reads and the server stores is never touched.
const DOUBLE_QUOTE_MARKS = /[“”„‟«»〝〞＂]/g;
const SINGLE_QUOTE_MARKS = /[‘’‚‛‹›＇]/g;
const UNSEEN_CHARACTERS = /[\u00ad\u200b\u2060\ufeff]/g;

export function plainSpeechMarks(text: string): string {
  return text.replace(UNSEEN_CHARACTERS, "").replace(DOUBLE_QUOTE_MARKS, '"').replace(SINGLE_QUOTE_MARKS, "'");
}

// The same passage down to what every speech engine knows: letters, digits,
// spaces and the plain punctuation that paces a sentence. Asked for only
// after a server has refused the passage as it was (requestSpeech in
// src/lib/tts-backend.ts), so that one symbol an engine has no sound for (an
// arrow, an emoji, a rune) costs the table that symbol and not the passage.
export function barestSpeechText(text: string): string {
  return plainSpeechMarks(text)
    .replace(/[\u2012-\u2015\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[^\p{L}\p{M}\p{N}\s.,!?;:'"()-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// A paragraph inside one pair of quotation marks of any table language, with
// no other speech mark between them, set in emphasis or not: a letter read
// out, an inscription.
const ONE_QUOTATION = /^\s*[*_]{0,3}[“"«„»][^“”"«»„]+[”"»“«][*_]{0,3}\s*$/u;

// A line, or a whole paragraph, inside one pair of emphasis marks with none
// between them: a verse set in italics line by line, a note in a hand of its
// own. A bullet's "* " opens no emphasis.
const EMPHASIS_LINE = /^[ \t]*([*_]{1,3})[^*_\s](?:[^*_\n]*[^*_\s])?\1[ \t]*$/;
const EMPHASIS_PARAGRAPH = /^\s*([*_]{1,3})[^*_\s](?:[^*_]*[^*_\s])?\1\s*$/;

// Whether every line of a paragraph is set in emphasis, or the paragraph as
// a whole is.
export function emphasisBlock(paragraph: string): boolean {
  const lines = paragraph.split("\n").filter((line) => line.trim());
  return lines.length > 0 && (EMPHASIS_PARAGRAPH.test(paragraph) || lines.every((line) => EMPHASIS_LINE.test(line)));
}

// Where a text is set in emphasis, as [start, end) offsets: each paragraph
// that is as a whole, and each line that is on its own.
export function emphasisSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const paragraph of text.matchAll(/[^\n]+(?:\n[^\n]+)*/g)) {
    if (EMPHASIS_PARAGRAPH.test(paragraph[0])) {
      spans.push([paragraph.index, paragraph.index + paragraph[0].length]);
      continue;
    }
    for (const line of paragraph[0].matchAll(/[^\n]+/g)) {
      if (EMPHASIS_LINE.test(line[0])) {
        spans.push([paragraph.index + line.index, paragraph.index + line.index + line[0].length]);
      }
    }
  }
  return spans;
}

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

// +1 when the sentence opens a speech it does not close, -1 when it closes
// one an earlier sentence opened, 0 otherwise. A straight quote cannot say
// which it is, so an odd one at the sentence's end closes and any other opens.
//
// A German line opens on „ and closes on “ (or ”): in a sentence that holds
// „, a “ closes, and so does a “ that ends a sentence after its stop
// ("Gut.“), which never opens anything. Read as an English opener, it left a
// stray “ where a German line was cut (play-test 2026-12-19).
//
// German and Danish books also set a line the other way round, »…«: there »
// opens and « closes. It is told from the French «…» by how the marks sit on
// the words, a » straight before a letter or a « straight after a letter or
// a stop. Read the French way, a »Gut.« cut with a paragraph said twice left
// "»«" on the page, and a sentence cut from inside such a speech left its
// marks facing outward.
function speechBalance(sentence: string): number {
  const german = count(sentence, /„/g) > 0 || GERMAN_CLOSE_END.test(sentence);
  const [opens, closes] = REVERSED_GUILLEMETS.test(sentence) ? [/»/g, /«/g] : [/«/g, /»/g];
  const guillemets = count(sentence, opens) - count(sentence, closes);
  const curly = guillemets + (german ? count(sentence, /„/g) - count(sentence, /[”“]/g) : count(sentence, /“/g) - count(sentence, /”/g));
  if (curly) {
    return Math.sign(curly);
  }
  if (count(sentence, /"/g) % 2) {
    return /"\s*$/.test(sentence) ? -1 : 1;
  }
  return 0;
}

// What a cut sentence leaves of the speech marks it held: the opening mark
// (with the sentence's leading space and the space French sets after it,
// no-break or plain) or the closing one (with that space before it).
const GERMAN_CLOSE_END = /[.!?,…]\s*“\s*$/;
const REVERSED_GUILLEMETS = /»(?=[\p{L}\p{N}])|[\p{L}\p{N}.!?,…]«/u;

export function speechMarkLeft(sentence: string): { open?: string; close?: string } {
  const balance = speechBalance(sentence);
  if (balance > 0) {
    const mark = /([«»„“"])([ \u00a0\u202f]?)/.exec(sentence);
    return mark ? { open: `${/^\s*/.exec(sentence)?.[0] ?? ""}${mark[1]}${mark[2]}` } : {};
  }
  if (balance < 0) {
    const mark = /([ \u00a0\u202f]?)([«»”“"])[^«»”“"]*$/.exec(sentence);
    return mark ? { close: `${mark[1]}${mark[2]}` } : {};
  }
  return {};
}

// A sentence to cut: where it ends, and the speech mark it leaves behind.
export type SentenceCut = { end: number; open?: string; close?: string };

// The text without the sentences cut from it, each keyed by where it starts.
// A line of speech keeps its marks whole (fork PR 1019, 2026-11-17): a cut
// sentence that opens or closes a speech whose other sentences stay leaves
// its mark behind for them, and a speech cut whole leaves none. One cut for
// every reader that takes sentences out of the story (claims-logic.ts
// withoutSentences, narration-tidy-logic.ts withoutRepeatedSentences): the
// second had none of this, and a sentence said twice took the mark that
// opened its speech with it (audit 2026-12-06, C13).
export function withoutCutSentences(text: string, cuts: ReadonlyMap<number, SentenceCut>): string {
  let cleaned = "";
  let cursor = 0;
  // Where a kept opening mark starts in `cleaned`, while nothing but space
  // has followed it: a closing mark left next to it means the whole speech
  // went, and both marks go.
  let openAt = -1;
  for (const [start, cut] of [...cuts].sort((a, b) => a[0] - b[0])) {
    let kept = text.slice(cursor, start);
    if (openAt >= 0) {
      kept = kept.replace(/^[ \t]+/, "");
    }
    cleaned += kept;
    if (kept.trim()) {
      openAt = -1;
    }
    if (cut.close !== undefined) {
      if (openAt >= 0) {
        cleaned = cleaned.slice(0, openAt);
        openAt = -1;
      } else {
        // The mark closes the sentence before it, with no space between.
        cleaned = cleaned.replace(/[ \t]+$/, "") + cut.close;
      }
    }
    if (cut.open !== undefined) {
      openAt = cleaned.length;
      cleaned += cut.open;
    }
    cursor = cut.end;
  }
  const rest = text.slice(cursor);
  return cleaned + (openAt >= 0 ? rest.replace(/^[ \t]+/, "") : rest);
}

// A paragraph that is wholly words the story quotes: one quotation, or one
// block of emphasis. Read out again it is the same words on purpose (a
// letter the table asked to hear twice, a song's refrain), never a paragraph
// of the telling pasted from an earlier passage.
export function setPiece(paragraph: string): boolean {
  return ONE_QUOTATION.test(paragraph) || emphasisBlock(paragraph);
}

// How much of a narration must stand after a cut that removes sentences the
// reader called wrong: a third of it, or 120 characters, whichever is less.
// One rule for every such cut (narration-guard.ts), so the table is never left
// an empty or one-line answer where the model wrote several sentences
// (play run K3#24: a hand-off claim quoted all three sentences of an answer
// and the table read "no answer").
export function enoughLeft(before: string, after: string): boolean {
  return after.trim().length >= Math.min(120, Math.floor(before.trim().length / 3));
}

// A line written in brackets under a label ("[Reedspeech: "Wait. Go at
// dusk."]", src/lib/language/spoken-logic.ts): where each opens and closes.
// One never closed counts only where a quotation opens it, and runs to the end
// of its paragraph.
const BRACKET_LABEL = /\[(?!roll:)[^[\]\n:\uFF1A]{1,60}[:\uFF1A]/gu;

export function labelledBrackets(text: string): Array<{ start: number; end: number }> {
  const found: Array<{ start: number; end: number }> = [];
  for (const label of text.matchAll(BRACKET_LABEL)) {
    if (label.index < (found.at(-1)?.end ?? 0)) {
      continue;
    }
    let at = label.index + label[0].length;
    const inside = at;
    for (let depth = 1; at < text.length && depth > 0; at += 1) {
      depth += text[at] === "[" ? 1 : text[at] === "]" ? -1 : 0;
      if (depth > 0 && at === text.length - 1) {
        at = -2;
        break;
      }
    }
    if (at < 0) {
      if (!/^\s*[“"«„»]/u.test(text.slice(inside, inside + 10))) {
        continue;
      }
      const stop = text.indexOf("\n\n", inside);
      at = stop < 0 ? text.length : stop;
    }
    found.push({ start: label.index, end: at });
  }
  return found;
}

// The sentences of a passage as `pattern` finds them, for a cut to choose
// among, with a line in brackets never split: its first sentence cut alone
// took the label with it, and what a creature said in a language of the world
// stood on the page in plain words for everyone.
export function cutPieces(text: string, pattern: RegExp): Array<{ index: number; text: string }> {
  let pieces = [...text.matchAll(pattern)].map((match) => ({ index: match.index, text: match[0] }));
  for (const { start, end } of text.includes("[") ? labelledBrackets(text) : []) {
    const inside = pieces.filter((piece) => piece.index < end && piece.index + piece.text.length > start);
    if (inside.length < 2) {
      continue;
    }
    const from = inside[0].index;
    const to = Math.max(end, inside[inside.length - 1].index + inside[inside.length - 1].text.length);
    // What the last sentence says after the bracket is a sentence of its own.
    const whole = text.slice(end, to).trim() ? [{ index: from, text: text.slice(from, end) }, { index: end, text: text.slice(end, to) }] : [{ index: from, text: text.slice(from, to) }];
    pieces = [...pieces.filter((piece) => piece.index < from), ...whole, ...pieces.filter((piece) => piece.index >= to)];
  }
  return pieces;
}

// A sentence that opens on a pronoun has nobody in it once the one that named
// them is cut: "The veteran's blade bites into Isk's arm. He staggers back."
// lost the blow and kept a stagger from nothing, at the head of its paragraph
// (full arc run 2026-12-28, #4). It goes with the sentence it leaned on. The
// table languages' he, she and they; a paragraph that opened on one of them
// before the cut keeps it, and so does a sentence long enough to tell more
// than how the blow was taken. Words that point at nobody stay as well: "It is
// raining", "Il y a une porte au nord", and the "Ihr steht vor dem Tor" a
// German table is spoken to with. Read with its capitals, which tell that
// "Ihr" from "Ihr Schwert".
const LEANS =
  /^[\s"'“”„«»*_]*(?:He|She|They|It(?! (?:is|was|takes|took|rains|snows|smells|seems|feels|grows))|His|Her|Their|Its|Er|Sie|Sein\p{Ll}*(?= \p{Lu})|Ihr\p{Ll}*(?= \p{Lu})|Il(?! (?:y a|pleut|neige|fait|est (?:tard|temps|l['’]heure)))|Elle|Ils|Elles|Lui|Lei|Ella|Él|Ellos|Ellas|Ele|Ela|Eles|Elas)(?![\p{L}'’])/u;
const LEANS_WORDS = 14;
const FIRST_SENTENCE = /^[^.!?…\n]+[.!?…]+["'”’“«»)\]*_]*\s*/u;

export function withoutOrphans(before: string, after: string): string {
  if (before === after) {
    return after;
  }
  const opened = new Set(before.split(/\n{2,}/).map((paragraph) => FIRST_SENTENCE.exec(paragraph.trim())?.[0].trim()));
  return after
    .split(/\n{2,}/)
    .map((paragraph) => {
      const first = FIRST_SENTENCE.exec(paragraph.trim())?.[0] ?? "";
      return first && LEANS.test(first) && first.trim().split(/\s+/).length <= LEANS_WORDS && !opened.has(first.trim()) ? paragraph.trim().slice(first.length) : paragraph;
    })
    .filter((paragraph) => paragraph.trim())
    .join("\n\n");
}
