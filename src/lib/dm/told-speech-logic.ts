// A speech the table heard lately, said again (full epic run 2027-01-01, #44):
// one man's confession about the bells came back word for word from another
// mouth five passages later, a key-bearer gave the same account twice, and a
// chart-keeper put the same question to the room as the scene before had. The
// passage cut reads whole paragraphs (narration-tidy-logic.ts) and the echo
// cut the players' own lines (retold-logic.ts); a copied speech stands inside
// a paragraph that is otherwise new. Words are compared, never phrasings, so
// it reads every table language that sets its words apart.
import { textKey } from "../language/text-logic.ts";
import { SENTENCE, sameSentence, WORD } from "./narration-tidy-logic.ts";
import { cutPieces, enoughLeft, QUOTE, quotedText, setPiece, speechMarkLeft, withoutCutSentences, withoutOrphans, type SentenceCut } from "./quote-logic.ts";

// A spoken sentence this long is no "Run!" and no name called again.
const SPOKEN_WORDS = 8;
const SPOKEN_SHARE = 0.85;
// A sentence of the telling itself has to be longer and nearer: a place may
// well be seen twice in like words, and a second blow that lands like the
// first is news ("Avery's scimitar bites deep into the goblin's side, and it
// staggers back.").
const TOLD_WORDS = 20;
const TOLD_SHARE = 0.9;
// "..., she says" beside the line goes with it. A tag that tells more keeps it.
const TAG_WORDS = 4;

const words = (text: string): string[] => textKey(text).match(WORD) ?? [];
const sentences = (text: string): string[] => text.match(SENTENCE) ?? [];

// A player who asks to hear it again gets it again.
const ASKED_AGAIN =
  /(?<!\p{L})(?:(?:say|says|tell|read|hear|sing|ask|play|recite)(?!\p{L})[^.!?\n]{0,60}(?<!\p{L})(?:again|once more)|repeat|remind|what did|noch ?(?:ein)?mal|wiederhol\p{L}*|encore|rép[éè]t\p{L}*|otra vez|rep[ei]t\p{L}*|di nuovo|ripet\p{L}*|de novo|ещ[её] раз|повтор\p{L}*)(?!\p{L})/iu;

type Heard = { spoken: string[][]; told: string[][] };

// The words of one passage, those said aloud apart from the telling.
function heard(text: string): Heard {
  const aloud = [...text.matchAll(QUOTE)].map(quotedText);
  return { spoken: aloud.flatMap(sentences).map(words), told: sentences(text.replace(QUOTE, " ")).map(words) };
}

function cutsIn(text: string, earlier: Heard): Map<number, SentenceCut> {
  const quotes = [...text.matchAll(QUOTE)].map((match) => ({ from: match.index, to: match.index + match[0].length }));
  // A letter, a verse or a speech that stands as a paragraph of its own is
  // read out again on purpose.
  const setPieces = [...text.matchAll(/[^\n]+/g)].filter((line) => setPiece(line[0])).map((line) => ({ from: line.index, to: line.index + line[0].length }));
  const pieces = cutPieces(text, SENTENCE).map((piece) => {
    // The space behind it stays for what follows, a paragraph's break most of all.
    const end = piece.index + piece.text.trimEnd().length;
    const inside = quotes.filter((quote) => quote.from < end && quote.to > piece.index);
    const aloud = inside.map((quote) => text.slice(Math.max(quote.from, piece.index), Math.min(quote.to, end))).join(" ");
    const line = words(aloud);
    return { ...piece, end, line, quote: inside[0], beside: words(piece.text).length - line.length, kept: setPieces.some((set) => set.from < end && set.to > piece.index) || /\?["'”’“«»)\]]*\s*$/u.test(piece.text) };
  });
  const again = pieces.map((piece) => {
    if (piece.kept) {
      return false;
    }
    return piece.line.length
      ? piece.beside <= TAG_WORDS && piece.line.length >= SPOKEN_WORDS && earlier.spoken.some((before) => before.length >= SPOKEN_WORDS && sameSentence(piece.line, before, SPOKEN_SHARE))
      : piece.beside >= TOLD_WORDS && earlier.told.some((before) => before.length >= TOLD_WORDS && sameSentence(words(piece.text), before, TOLD_SHARE));
  });
  // The short lines of the same speech go with the long ones beside them:
  // "There was no wind, and I still heard them ring. Twelve little bells."
  const beside = (at: number, step: number) => again[at + step] && pieces[at + step].quote === pieces[at].quote;
  for (const step of [-1, 1]) {
    for (let i = step < 0 ? 0 : pieces.length - 1; i >= 0 && i < pieces.length; i -= step) {
      const { line, kept, beside: tag } = pieces[i];
      if (!again[i] && !kept && tag <= TAG_WORDS && line.length && line.length < SPOKEN_WORDS && beside(i, step)) {
        again[i] = earlier.spoken.some((before) => before.join(" ") === line.join(" "));
      }
    }
  }
  return new Map(pieces.filter((_, i) => again[i]).map((piece) => [piece.index, { end: piece.end, ...speechMarkLeft(piece.text) }]));
}

// "Two hours in, and the row is good work." closing a passage that had already
// said "Two hours in, and the coast opens" and "The row is good work and the
// hours go quietly": a last line whose every clause stands above it.
function withoutSummedUp(text: string): string {
  const at = text.trimEnd().lastIndexOf("\n\n");
  const last = at < 0 ? "" : text.slice(at).trim();
  if (!last || sentences(last).length !== 1 || /\?/.test(last) || setPiece(last) || QUOTE_MARK.test(last)) {
    return text;
  }
  const above = ` ${words(text.slice(0, at)).join(" ")} `;
  const clauses = last.split(/[,;:\u2014\u2013]\s*/u).map((clause) => words(clause.replace(/^(?:and|but|und|aber|et|mais|y|pero|e|ma|mas)\s+/iu, ""))).filter((clause) => clause.length);
  return clauses.length >= 2 && clauses.every((clause) => clause.length >= 3 && above.includes(` ${clause.join(" ")} `)) ? text.slice(0, at).trimEnd() : text;
}

const QUOTE_MARK = /["“”„«»]/;

// What the table reads of a turn with those speeches taken out. `asked` is
// what the players wrote since the GM last spoke. The turn is never emptied,
// and a cut never takes most of the answer.
export function withoutSpeechesToldTwice(parts: readonly string[], earlier: readonly string[], asked: readonly string[]): string[] {
  if (asked.some((line) => ASKED_AGAIN.test(line))) {
    return [...parts];
  }
  const past = earlier.map(heard);
  const all: Heard = { spoken: past.flatMap((one) => one.spoken), told: past.flatMap((one) => one.told) };
  const kept = parts
    .map((part) => {
      const cuts = cutsIn(part, all);
      const left = cuts.size ? withoutOrphans(part, withoutCutSentences(part, cuts)) : part;
      const told = withoutSummedUp(left);
      return told === part ? part : told.replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    })
    .filter(Boolean);
  const before = parts.join("\n\n").trim();
  const after = kept.join("\n\n");
  return after !== before && kept.length && enoughLeft(before, after) ? kept : [...parts];
}
