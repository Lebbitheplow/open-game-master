import { keyWords } from "@/lib/dm/conscience-voice-logic";
import { textKey } from "@/lib/language/text-logic";

// Words a telling passes over. Three players each wrote a line in one beat
// (a question to the innkeeper, a look round the kitchen, a question to the
// guests by the fire); the storyteller rolled the look round the kitchen and
// told it alone, and the two who had spoken were never answered: their lines
// sat above the narration as if it had replied to them, so nothing brought
// them back (live table of 2026-12-12, a 20B local narrator, at two tables).
// The check is the server's and costs the prompt nothing. A line is answered
// when the telling names its character or takes up one of the line's own
// words ("You press on the sooty panel" names nobody and answers the one who
// pressed on it). A telling that answers one who acted and passes over what
// another said aloud stands, and the storyteller is asked once to add the
// reply those words are owed. Only words said aloud are held to it: a deed
// done beside the others ("I follow her in", "I wait by the rail") is told
// with the scene and asks for no line of its own. Pure; turn.ts reads the
// lines and asks.

// `spoken`: said aloud in character (ooc-question.ts saidAloud).
export type TurnLine = { name: string; content: string; spoken: boolean };

const WORD_BREAK = /[^\p{L}\p{N}]+/u;
const LINE_CHARS = 240;

// The words a telling calls a character by: the first and the last of their
// name ("Sera" or "Dawn" of "Sera of the Dawn"), never the particles between,
// which every passage holds.
function nameWords(name: string): string[] {
  const words = textKey(name).split(WORD_BREAK).filter(Boolean);
  return words.length ? [...new Set([words[0], words[words.length - 1]])] : [];
}

// What was said aloud this turn that the telling answers neither by the
// speaker's name nor by a word of the line, when it answers at least one
// other who acted: a telling that takes up nobody's line (a scene told over
// everyone's head) is left alone. One line per character, their newest.
// `stopWords`: the table language's (language.ts stopWordsFor), so "what" and
// "the" answer nothing.
export function leftOut(narration: string, lines: readonly TurnLine[], stopWords: ReadonlySet<string>): TurnLine[] {
  const told = new Set(textKey(narration).split(WORD_BREAK));
  const toldKeys = new Set(keyWords(narration, stopWords));
  const answered = (line: TurnLine) => nameWords(line.name).some((word) => told.has(word)) || keyWords(line.content, stopWords).some((word) => toldKeys.has(word));
  if (!lines.some(answered)) {
    return [];
  }
  const passed = new Map<string, TurnLine>();
  for (const line of lines) {
    if (line.spoken && !answered(line)) {
      passed.set(textKey(line.name), line);
    }
  }
  return [...passed.values()];
}

export function leftOutPrompt(lines: readonly TurnLine[]): string {
  const names = lines.map((line) => line.name).join(" and ");
  const said = lines.map((line) => `${line.name}: ${line.content.replace(/\s+/g, " ").trim().slice(0, LINE_CHARS)}`).join("\n");
  // The telling stands and the rest is added to it. Asked to tell the moment
  // again, a 20B narrator told only the two it had passed over and dropped
  // the roll it had told the first time; asked to answer them "by name", it
  // wrote the passed-over hero's next line for him (the same live table).
  const each = lines.length === 1 ? names : "each of them";
  return `[System] Your narration stands, and it passes over what ${names} said this turn:\n${said}\nWords a player's character says to someone in the scene are owed an answer. Write only what comes next in the same scene, without repeating what you told: what the one ${each} spoke to says or does in reply, naming ${each}. Make any roll or call that needs first, and never write a player character's words or choices.`;
}
