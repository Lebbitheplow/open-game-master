// How the transcript lays out a passage somebody speaks in: which words are a
// speaker's card and which are the prose between. Who speaks each line is
// speech.ts's; this only draws it. Pure.

import { QUOTE_OPEN, sentencesOf, wordCount } from "@/lib/dm/speech-prose";
import { SPEECH_WINDOW_WORDS, type Speaker, type SpeechSegment } from "@/lib/dm/speech";

// One card of the transcript: a speaker's line, or the prose between lines.
// A line's parts are its words and the narration of the same sentence.
export type SpeechCardPart = { kind: "words" | "tag"; text: string };
export type SpeechCard = { kind: "prose"; text: string } | { kind: "speech"; speaker: Speaker; parts: SpeechCardPart[] };

function sameSpeaker(one: Speaker, other: Speaker): boolean {
  return one.kind === other.kind && one.id === other.id;
}

// A tag that only splits one line ("Marla," she says. "Which one."): short,
// on one line, and holding no quote of its own, which would be someone
// else's words.
function splitsOneLine(between: string): boolean {
  return !between.includes("\n") && !QUOTE_OPEN.test(between) && wordCount(between) <= SPEECH_WINDOW_WORDS;
}

// How much of the prose after a line is still that line's sentence: "says
// Quarion, and she draws two neat arrows." after "...go unwatched," however
// long it runs, up to the next quote. 0 when the line ended its own sentence.
function runsOn(words: string, after: string): number {
  const continues = /[,—–-]$/.test(words.trimEnd()) || /^\s*[,;—–]/.test(after) || /^[^\S\n]*\p{Ll}/u.test(after);
  if (!continues || /^[^\S\n]*\n/.test(after)) {
    return 0;
  }
  const quote = after.search(QUOTE_OPEN);
  const own = quote === -1 ? after : after.slice(0, quote);
  return sentencesOf(own)[0]?.text.length ?? 0;
}

// Where the sentence a line finishes begins in the prose before it: "Marla
// leans in and says," before "Go.". The prose's length when its last sentence
// is over, or the line opens a paragraph of its own.
function leadsIn(before: string): number {
  if (!/(?:[,:—–]|\p{L})[^\S\n]*$/u.test(before)) {
    return before.length;
  }
  const last = sentencesOf(before).at(-1);
  return last && !QUOTE_OPEN.test(last.text) ? last.start : before.length;
}

// The cards the transcript draws for a message's segments. A card holds whole
// sentences: the narration a line's own sentence goes on in, or starts with,
// is part of its card, and two lines of one speaker around it are one card.
// Drawn apart, one sentence came out as a face, a stray piece of prose and the
// same face again (issues 917 and 1612). A card that holds narration keeps the
// line's quotation marks, which tell the two apart; one that is only somebody's
// words needs none. Only the transcript folds them; the narration voices read
// the segments as they are.
export function cardsOf(segments: readonly SpeechSegment[]): SpeechCard[] {
  type Line = Extract<SpeechSegment, { kind: "speech" }>;
  type Draft = { kind: "prose"; text: string } | { kind: "speech"; speaker: Speaker; parts: Array<{ kind: "tag"; text: string } | { kind: "words"; line: Line }> };
  const out: Draft[] = [];
  segments.forEach((segment, index) => {
    const last = out.at(-1);
    if (segment.kind === "speech") {
      if (last?.kind === "speech" && sameSpeaker(last.speaker, segment.speaker)) {
        last.parts.push({ kind: "words", line: segment });
      } else {
        out.push({ kind: "speech", speaker: segment.speaker, parts: [{ kind: "words", line: segment }] });
      }
      return;
    }
    let text = segment.text;
    const before = segments[index - 1];
    const next = segments[index + 1];
    if (last?.kind === "speech" && before?.kind === "speech") {
      const own = next?.kind === "speech" && sameSpeaker(last.speaker, next.speaker) && splitsOneLine(text) ? text.length : runsOn(before.text, text);
      if (own) {
        last.parts.push({ kind: "tag", text: text.slice(0, own).trim() });
        text = text.slice(own);
      }
    }
    const lead = next?.kind === "speech" ? leadsIn(text) : text.length;
    // A line break left over ends the card: what follows is a new paragraph.
    if (text.slice(0, lead).trim() || (text.includes("\n") && lead === text.length)) {
      out.push({ kind: "prose", text: text.slice(0, lead) });
    }
    if (lead < text.length && next?.kind === "speech") {
      const tag = { kind: "tag" as const, text: text.slice(lead).trim() };
      const open = out.at(-1);
      if (open?.kind === "speech" && sameSpeaker(open.speaker, next.speaker)) {
        open.parts.push(tag);
      } else {
        out.push({ kind: "speech", speaker: next.speaker, parts: [tag] });
      }
    }
  });
  return out.flatMap((card): SpeechCard[] => {
    if (card.kind === "prose") {
      return card.text.trim() ? [card] : [];
    }
    const mixed = card.parts.some((part) => part.kind === "tag");
    return [{ ...card, parts: card.parts.map((part) => (part.kind === "tag" ? part : { kind: "words", text: mixed ? (part.line.written ?? part.line.text) : part.line.text })) }];
  });
}

// Whether a card's part is set off from the one before it by a space: a comma
// written outside the quotation marks (« Tenez », dit Marla) is not.
export function partOpensOnSpace(text: string): boolean {
  return !/^[,.;:!?…]/.test(text);
}
