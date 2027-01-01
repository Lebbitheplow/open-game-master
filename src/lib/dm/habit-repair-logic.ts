// Habits of the telling that a note to the model does not break
// (narration-habit-logic.ts), mended in code.
//
// The long dash of an English telling, turned into the comma or the full stop
// it stands for. A local narrator put one in 95 of 100 replies, and told not
// to (narration-habit-logic.ts) it went on at the same rate over 40,000 words
// (full epic run 2027-01-01, C15). Only where the sentence says for itself
// which of the two it is: a dash before "and" or "like" is a comma, one before
// "she is" opens a sentence. The rest stay, and so does every dash in speech,
// in an inscription, a list or a heading, where it is a voice breaking off or
// the writer's own.
import { QUOTE, UNSPOKEN_MARKS } from "./quote-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

const DASH = /\s*\u2014\s*/gu;
const SENTENCE = /[^.!?\n]+(?:[.!?]+|$|(?=\n))/gu;
// What goes on with the sentence it follows: a clause that hangs on it, or a
// piece with no verb of its own ("a small X on the chalk", "no oars, no
// boots"). "a chart-keeper has no business with a cutlass" is a sentence, and a
// comma would run the two together.
const HANGS_ON = /^(?:and|but|or|nor|so|yet|which|who|whose|where|when|while|as|because|though|although|until|unless|if)(?!\p{L})/u;
const PIECE = /^(?:not|no|with|without|like|just|only|even|from|for|in|into|on|at|under|over|towards?|through|an?|\p{Ll}{3,}ing)(?!\p{L})/u;
const VERB = /(?<!\p{L})(?:is|are|was|were|has|had|have|does|did|do|can|could|will|would|must|may|might|sits?|stands?|says?|goes|comes|takes|there['\u2019]s|it['\u2019]s|\p{L}+n['\u2019]t)(?!\p{L})/u;
const goesOn = (text: string) => HANGS_ON.test(text) || (PIECE.test(text) && !VERB.test(text.split(/(?<!\p{L})(?:who|whose|that|which|where|when|as|while|until|than|what)(?!\p{L})/u)[0]));
// A subject and what it does: a sentence of its own.
const OPENS = /^(?:(?:he|she|it|they|we|you|I)(?:['\u2019](?:s|re|ll|d|ve|m))?\s+\p{Ll}|(?:he|she|it|they|there|that)['\u2019](?:s|re|ll|d)\s|(?:there|this|that)\s(?:is|are|was|were)\s)/u;
const words = (text: string) => text.match(/\p{L}+/gu)?.length ?? 0;
// A paragraph that is a list entry, a heading or a block quote.
const LAID_OUT = /^\s*(?:[-*+#>|]|\d+[.)])\s/;
const ASIDE_WORDS = 12;
const WHOLE_WORDS = 4;

// One sentence of the telling, its speech already set aside.
function plainly(sentence: string): string {
  const parts = sentence.split(DASH);
  if (parts.length === 3) {
    const [before, aside, after] = parts;
    return !after.trimEnd().endsWith("?") && words(before) && words(after) && words(aside) && words(aside) <= ASIDE_WORDS && !/[,;:\u0001]/u.test(aside) && goesOn(aside) && !/^[\p{Lu}\u0001]/u.test(after) ? `${before}, ${aside}, ${after}` : sentence;
  }
  if (parts.length !== 2) {
    return sentence;
  }
  const [before, after] = parts;
  if (words(before) < WHOLE_WORDS || !words(after) || /[\u0001,;:]$/u.test(before) || after.trimEnd().endsWith("?")) {
    return sentence;
  }
  if (OPENS.test(after)) {
    return `${before}. ${after.charAt(0).toUpperCase()}${after.slice(1)}`;
  }
  return goesOn(after) ? `${before}, ${after}` : sentence;
}

export function withoutLongDashes(text: string, language: TableLanguage): string {
  if (language !== "english" || !text.includes("\u2014")) {
    return text;
  }
  return text
    .split(/(\n+)/)
    .map((paragraph) => {
      if (!paragraph.includes("\u2014") || LAID_OUT.test(paragraph) || paragraph.replace(UNSPOKEN_MARKS, "") !== paragraph) {
        return paragraph;
      }
      const said: string[] = [];
      // A mark no passage holds stands for each line of speech.
      const told = paragraph.replace(QUOTE, (line) => `\u0001${said.push(line) - 1}\u0002`);
      return told.replace(SENTENCE, plainly).replace(/\u0001(\d+)\u0002/g, (_, at: string) => said[Number(at)]);
    })
    .join("");
}

// "What the party does next is theirs to decide.": the turn handed over in a
// sentence that tells nothing, at the end of seven passages of that run, three
// of them word for word. The players know whose move it is.
const THEIRS = String.raw`(?:is|are) (?:theirs|yours|(?:his|hers)(?= to)|the (?:party|players)['\u2019]s?)(?: (?:to (?:decide|choose|make|answer|settle|call)|call|choice))?`;
const HANDED_OVER = new RegExp(`(?<=[.!?]["'\u201d\u2019)*_]*\\s+|\\n)(?:And )?(?:What|Whether|Where|Who|How|Which)(?: (?!if\\b)[^.!?\\n]*)? ${THEIRS}(?: now)?\\.\\s*$`, "u");
// "..., and the choice of which to knock on is the party's."
const HANDED_ON = new RegExp(`[,;]? and the (?:choice|decision|question) of [^.!?\\n]* ${THEIRS}(?: now)?\\.\\s*$`, "u");

export function withoutHandingOver(text: string, language: TableLanguage): string {
  if (language !== "english") {
    return text;
  }
  const told = text.replace(HANDED_OVER, "").replace(HANDED_ON, ".").trimEnd();
  return told.trim() ? told : text;
}
