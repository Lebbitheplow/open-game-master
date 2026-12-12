import { keyWords } from "@/lib/dm/conscience-voice-logic";
import { textKey } from "@/lib/language/text-logic";

// Players a telling passes over. Three players each wrote a line in one beat
// (a question to the innkeeper, a look round the kitchen, a question to the
// guests by the fire); the storyteller rolled the look round the kitchen and
// told it alone, and the other two were never answered: their lines sat above
// the narration as if it had replied to them, so nothing brought them back
// (live table of 2026-12-12, a 20B local narrator, twice in two tables). The
// check is the server's and costs the prompt nothing: a telling that answers
// one of the characters who acted and not another is sent back once to answer
// them all. A line is answered when the telling names its character or takes
// up one of the line's own words ("You press on the sooty panel" names nobody
// and answers the one who pressed on it). Pure; turn.ts reads the lines and
// sends the telling back.

export type TurnLine = { name: string; content: string };

const WORD_BREAK = /[^\p{L}\p{N}]+/u;
const LINE_CHARS = 240;

// The words a telling calls a character by: the first and the last of their
// name ("Sera" or "Dawn" of "Sera of the Dawn"), never the particles between,
// which every passage holds.
function nameWords(name: string): string[] {
  const words = textKey(name).split(WORD_BREAK).filter(Boolean);
  return words.length ? [...new Set([words[0], words[words.length - 1]])] : [];
}

// The lines this telling answers neither by their character's name nor by a
// word of their own, when it answers at least one other who acted: a telling
// that takes up nobody's line (a scene told over everyone's head) is left
// alone. One line per character, their newest. `stopWords`: the table
// language's (language.ts stopWordsFor), so "what" and "the" answer nothing.
export function leftOut(narration: string, lines: readonly TurnLine[], stopWords: ReadonlySet<string>): TurnLine[] {
  const told = new Set(textKey(narration).split(WORD_BREAK));
  const toldKeys = new Set(keyWords(narration, stopWords));
  const newest = new Map<string, TurnLine>();
  for (const line of lines) {
    newest.set(textKey(line.name), line);
  }
  const answered = (line: TurnLine) => nameWords(line.name).some((word) => told.has(word)) || keyWords(line.content, stopWords).some((word) => toldKeys.has(word));
  const acted = [...newest.values()];
  return acted.some(answered) ? acted.filter((line) => !answered(line)) : [];
}

export function leftOutPrompt(lines: readonly TurnLine[]): string {
  const names = lines.map((line) => line.name).join(" and ");
  const said = lines.map((line) => `${line.name}: ${line.content.replace(/\s+/g, " ").trim().slice(0, LINE_CHARS)}`).join("\n");
  // "Answered by name" alone was read as a cue to write the passed-over
  // hero's next line for them, and one of two was still left out (the same
  // live table): the telling is asked for what the world answers each, and
  // told whose words are not its to write.
  return `[System] Your narration passes over ${names}, who also acted this turn:\n${said}\nEvery player who acted is owed what their words or their deed brings. Tell the moment again in the same scene: keep what you told, and add what the world answers ${lines.length === 1 ? names : "each of them"} (the one they spoke to replies, their deed finds or changes something), naming ${lines.length === 1 ? "them" : "each"}. Make any roll or call a deed needs first, keep what this turn's dice and calls already decided, and never write a player character's words or choices.`;
}
