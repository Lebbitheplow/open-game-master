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
  return shared(now, before) / Math.max(now.length, before.length);
}

// How much of `now` stands somewhere in `before`, however long that is.
function contained(now: readonly string[], before: readonly string[]): number {
  return shared(now, before) / Math.max(1, now.length);
}

function shared(now: readonly string[], before: readonly string[]): number {
  const left = new Map<string, number>();
  for (const word of before) {
    left.set(word, (left.get(word) ?? 0) + 1);
  }
  let same = 0;
  for (const word of now) {
    const count = left.get(word) ?? 0;
    if (count > 0) {
      same += 1;
      left.set(word, count - 1);
    }
  }
  return same;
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

// The scene a turn told twice. A reply that moves the party tells the arrival
// beside its calls, and the call that answers their results tells it all again
// in other words: the ridge, the pines, the camp and the choice, twice over in
// one message (issue 1684). No paragraph of it was an earlier paragraph, so
// the check above and the one for pasted text both let it through.
//
// Read whole, the two are one telling: they share 0.61 of their longer words
// against the longer of them, where no cut of any other narration of that
// campaign into two shares more than 0.19. The later one stands, for it was
// written knowing what the calls did; of the earlier, only a paragraph the
// later never told is kept.
const MIN_SCENE_STEMS = 40;
const SAME_SCENE = 0.45;
const OWN_PARAGRAPH = 0.4;
// A paragraph of a line or two ("Osric slides the iron key across the bar.")
// is told again in fewer shared words, so it is the earlier passage's own only
// when few of them come back. Under this many it says nothing.
const OWN_LINE = 1 / 3;
const MIN_LINE_STEMS = 4;

export function withoutScenesToldTwice(parts: readonly string[]): string[] {
  const stems = parts.map((part) => stemsOf(withoutRollMarkers(part)));
  return parts.flatMap((part, at) => {
    const again = stems.findIndex((later, index) => index > at && Math.min(later.length, stems[at].length) >= MIN_SCENE_STEMS && overlap(stems[at], later) >= SAME_SCENE);
    if (again < 0) {
      return [part];
    }
    const own = part.split(/\n{2,}/).filter((paragraph) => {
      const mine = stemsOf(paragraph);
      const own = mine.length >= MIN_STEMS ? OWN_PARAGRAPH : OWN_LINE;
      return mine.length >= MIN_LINE_STEMS && !ENDS_ON_QUESTION.test(paragraph.trim()) && contained(mine, stems[again]) < own;
    });
    return own.length ? [own.join("\n\n")] : [];
  });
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
// The other half of a line its tag splits is the player's too, however short
// ('"You have been writing my name for a year," Sarnivax says. "Say it to my
// face."'): the long half went and the short one stood alone.
const MIN_HALF_WORDS = 2;
const HALF_TAG = /^[^.!?\n]{0,60}[.,!?]?\s*$/u;

const spokenWords = (key: string) => key.match(WORD)?.length ?? 0;

type Echo = { from: number; to: number; lines: string[] };

function echoes(text: string, posts: readonly string[]): Echo[] {
  const said = posts.map((post) => ` ${textKey(post)} `).filter((key) => key.trim());
  if (!said.length) {
    return [];
  }
  const quotes = [...text.matchAll(QUOTE)].map((match) => {
    const line = quotedText(match);
    const key = textKey(line);
    const posted = said.filter((post) => post.includes(` ${key} `));
    return { from: match.index, to: match.index + match[0].length, line, words: spokenWords(key), posted, taken: false };
  });
  const found: Echo[] = [];
  for (const [at, quote] of quotes.entries()) {
    if (quote.taken || quote.words < MIN_ECHO_WORDS || !quote.posted.length) {
      continue;
    }
    quote.taken = true;
    const echo: Echo = { from: quote.from, to: quote.to, lines: [quote.line] };
    const joins = (other: (typeof quotes)[number] | undefined, between: string) =>
      other !== undefined && !other.taken && other.words >= MIN_HALF_WORDS && other.posted.some((post) => quote.posted.includes(post)) && HALF_TAG.test(between) && spokenWords(textKey(between)) <= 6;
    for (let next = at + 1; joins(quotes[next], text.slice(echo.to, quotes[next]?.from)); next += 1) {
      quotes[next].taken = true;
      echo.to = quotes[next].to;
      echo.lines.push(quotes[next].line);
    }
    for (let before = at - 1; joins(quotes[before], text.slice(quotes[before]?.to, echo.from)); before -= 1) {
      quotes[before].taken = true;
      echo.from = quotes[before].from;
      echo.lines.unshift(quotes[before].line);
    }
    found.push(echo);
  }
  return found;
}

export function echoedLines(text: string, posts: readonly string[]): string[] {
  return [...new Set(echoes(text, posts).flatMap((echo) => echo.lines))];
}

// Words that say somebody speaks, in the table languages.
const SPEAKS =
  "(?:says?|said|asks?|asked|answers?|answered|calls?|called|speaks?|spoke|mutters?|muttered|murmurs?|murmured|whispers?|whispered|repeats?|repeated|adds?|added|replies|replied|tells?|told|sagt|sagte|fragt|fragte|ruft|rief|antwortet|murmelt|flüstert|dit|demande|répond|murmure|ajoute|dice|pregunta|responde|murmura|añade|chiede|risponde|aggiunge|diz|pergunta)";
const LEAD_IN = new RegExp(`(?<!\\p{L})${SPEAKS}(?!\\p{L})`, "iu");
const LEAD_IN_WORDS = 8;
// "... and leans in, and says quietly," before a line: what is left of the
// sentence when the line goes ends before the speaking.
const SPEAKING_TAIL = new RegExp(`[,;]?\\s*(?:(?:and|then|und|et|y|e)\\s+)*(?:(?:he|she|they|it|er|sie|il|elle|ella|él|lui|lei)\\s+)?${SPEAKS}(?!\\p{L})(?:\\s+[^\\s,.;:]+){0,3}\\s*[,:]?\\s*$`, "iu");
// "... and her voice carries to the cabin when she says," loses the speaking
// and must not stop on the "when" (full epic run 2027-01-01, C8).
const HANGING_WORD = /[\s,;:\u2013\u2014-]+(?:when|as|while|before|after|until|because|if|and|but|or|that|with|then|als|wenn|während|bevor|bis|weil|und|aber|quand|lorsque|comme|avant|et|mais|cuando|mientras|antes|y|pero|quando|mentre|prima|e|ma|mas|enquanto)$/iu;
const LEANS_BACK = /^\s*(?:he|she|they|it|his|her|their|its|er|sie|es|il|elle|ils|elles|lui|lei|ella|él|ele|ela)(?!\p{L})/iu;
const STOP = /[.!?…]["'”’»)\]*_]*\s+|\n+/gu;

// The cut for one echoed line: the span to take out, and what stands in its
// place. A sentence that leads into the line keeps what it tells of its own
// ("Isk's voice carries over the ranks in the hard wind"), one that only says
// who speaks goes with it ("Isk says the quiet part plainly."), and a line the
// story after it leans on, or whose tag tells more than who spoke, stays: a
// cut left " He keeps counting, and keeps saying it." opening a scene, and " She
// does not say who" with nobody named (full arc run 2026-12-28). Null when it
// stays.
function echoCut(text: string, echo: Echo): { from: number; to: number; instead: string } | null {
  const stops = [...text.slice(0, echo.from).matchAll(STOP)];
  const startAt = (back: number) => {
    const stop = stops.at(-back);
    return stop ? stop.index + stop[0].length : 0;
  };
  let from = startAt(1);
  const before = text.slice(from, echo.from).trim();
  const rest = text.slice(echo.to);
  const inner = echo.lines.at(-1) ?? "";
  // The words that carry the sentence on after the line.
  const after = /[.!?…]$/u.test(inner) && !/^[ \t]*[\p{Ll},;\u2013\u2014]/u.test(rest) ? "" : (/^[^.!?…\n]*[.!?…]?["'”’»)\]*_]*/u.exec(rest)?.[0] ?? "");
  if (spokenWords(textKey(after)) > 6) {
    return null;
  }
  const to = echo.to + after.length;
  let instead = "";
  if (before) {
    const spoken = before.replace(SPEAKING_TAIL, "").replace(/[\s,;:\u2013\u2014-]+$/u, "");
    const told = spoken === before ? before : spoken.replace(HANGING_WORD, "");
    if (spokenWords(textKey(told)) >= 4) {
      // A line set into the grammar of its sentence cannot leave it.
      if (told === before) {
        return null;
      }
      instead = `${told}.`;
    } else if (!LEAD_IN.test(before) && !/[:,\u2013\u2014]$/u.test(before)) {
      return null;
    }
  } else if (from > 0 && !/\n/.test(stops.at(-1)?.[0] ?? "")) {
    const leadFrom = startAt(2);
    const lead = text.slice(leadFrom, from);
    if (LEAD_IN.test(lead) && spokenWords(textKey(lead)) <= LEAD_IN_WORDS && !QUOTE_MARK.test(lead)) {
      from = leadFrom;
    }
  }
  const next = text.slice(to).replace(/^[ \t]+/, "");
  // The nearest words the next sentence could lean on instead.
  const earlier = text.slice(text.lastIndexOf("\n", from - 1) + 1, from).trim();
  if (!instead && !earlier && !next.startsWith("\n") && LEANS_BACK.test(next)) {
    return null;
  }
  return { from, to, instead };
}

const QUOTE_MARK = /["“”„«»]/;

// What the table reads of a turn with those lines taken out. The turn is
// never emptied, and a cut never takes most of the answer.
export function withoutEchoedLines(parts: readonly string[], posts: readonly string[]): string[] {
  const kept = parts
    .map((part) => {
      let text = part;
      for (const echo of echoes(part, posts).reverse()) {
        const cut = echoCut(text, echo);
        if (cut) {
          text = `${text.slice(0, cut.from)}${cut.instead}${cut.instead && /^\S/.test(text.slice(cut.to)) ? " " : ""}${text.slice(cut.to)}`;
        }
      }
      return text === part ? part : text.replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    })
    .filter(Boolean);
  const before = parts.join("\n\n").trim();
  const after = kept.join("\n\n");
  return after !== before && kept.length && enoughLeft(before, after) ? kept : [...parts];
}
