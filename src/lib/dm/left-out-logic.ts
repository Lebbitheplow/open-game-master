import { keyWords } from "@/lib/dm/conscience-voice-logic";
import { clipText, textKey } from "@/lib/language/text-logic";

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
// reply those words are owed. Words said aloud are held to it, and a deed
// told at some length: "Tobin hangs the hammer on his belt and casts Guidance
// on him" and "Ilvane sends Mage Hand along the far wall to feel for the
// cut's edges" were passed over in one telling that followed a third hero
// down a stair (arc run 2026-12-26, turn c5bf3f). A deed done beside the
// others in a few words ("I follow her in", "I keep watch at the kitchen
// door") is told with the scene and asks for no line of its own. Replayed on
// that run's 81 turns with more than one post: nothing flagged but what a
// reader would call skipped. Pure; turn.ts reads the lines and asks.

// `spoken`: said aloud in character (ooc-question.ts saidAloud).
export type TurnLine = { name: string; content: string; spoken: boolean };

const WORD_BREAK = /[^\p{L}\p{N}]+/u;
const LINE_CHARS = 240;
// A deed with fewer words of its own than this is told with the scene.
const DEED_WORDS = 6;
// One word in common with a line this long is no answer to it: "I hum Quill's
// walking song to the dunes to see whether anything hums back" was taken as
// told by a telling that said "whoever", and Isk's first words to the
// caravan-master by one that said "hands". Replayed on the 374 posts that run
// wrote together with others: ten more flagged, each of them skipped (full arc
// run 2026-12-28, #63).
const LONG_LINE_WORDS = 7;

// The words a telling calls a character by: the first and the last of their
// name ("Sera" or "Dawn" of "Sera of the Dawn"), never the particles between,
// which every passage holds.
function nameWords(name: string): string[] {
  const words = textKey(name).split(WORD_BREAK).filter(Boolean);
  return words.length ? [...new Set([words[0], words[words.length - 1]])] : [];
}

// Whether a telling plays out a character's line: it names them and holds two
// of the line's own words (split-told.ts). Stricter than `answered` below: a
// line taken for told is never answered again.
export function lineToldIn(narration: string, line: Pick<TurnLine, "name" | "content">, stopWords: ReadonlySet<string>): boolean {
  const told = new Set(textKey(narration).split(WORD_BREAK));
  const toldKeys = new Set(keyWords(narration, stopWords));
  const own = new Set(nameWords(line.name));
  return nameWords(line.name).some((word) => told.has(word)) && keyWords(line.content, stopWords).filter((word) => !own.has(word) && toldKeys.has(word)).length >= 2;
}

// What was said aloud this turn that the telling answers neither by the
// speaker's name nor by a word of the line, when it answers at least one
// other who acted: a telling that takes up nobody's line (a scene told over
// everyone's head) is left alone. One line per character, their newest.
// `stopWords`: the table language's (language.ts stopWordsFor), so "what" and
// "the" answer nothing.
// `actedFor`: the characters a call of the turn was made for, by name. A
// roll, a cast or a refusal the model was told of is an answer of its own.
export function leftOut(narration: string, lines: readonly TurnLine[], stopWords: ReadonlySet<string>, actedFor: readonly string[] = []): TurnLine[] {
  const told = new Set(textKey(narration).split(WORD_BREAK));
  const toldKeys = new Set(keyWords(narration, stopWords));
  const acted = new Set(actedFor.map((name) => textKey(name)));
  const answered = (line: TurnLine) => {
    if (acted.has(textKey(line.name)) || nameWords(line.name).some((word) => told.has(word))) {
      return true;
    }
    const own = [...new Set(keyWords(line.content, stopWords))];
    return own.filter((word) => toldKeys.has(word)).length >= (own.length >= LONG_LINE_WORDS ? 2 : 1);
  };
  if (!lines.some(answered)) {
    return [];
  }
  const passed = new Map<string, TurnLine>();
  for (const line of lines) {
    if ((line.spoken || keyWords(line.content, stopWords).length >= DEED_WORDS) && !answered(line)) {
      passed.set(textKey(line.name), line);
    }
  }
  return [...passed.values()];
}

// `setOut`: the telling moved the party on, so what is added is told in front
// of it (turn.ts).
export function leftOutPrompt(lines: readonly TurnLine[], setOut = false): string {
  const names = lines.map((line) => line.name).join(" and ");
  const said = lines.map((line) => `${line.name}: ${line.content.replace(/\s+/g, " ").trim().slice(0, LINE_CHARS)}`).join("\n");
  // The telling stands and the rest is added to it. Asked to tell the moment
  // again, a 20B narrator told only the two it had passed over and dropped
  // the roll it had told the first time; asked to answer them "by name", it
  // wrote the passed-over hero's next line for him (the same live table).
  const each = lines.length === 1 ? names : "each of them";
  // The line itself is on the table: quoted again it was cut, and the sentence
  // that leaned on it was left with nobody in it.
  const where = setOut ? "Write only what happened before the party set out, where those words were said, and nothing of the way or what lies ahead" : "Write only what comes next in the same scene, without repeating what you told";
  const quote = "Do not quote those words again, the table has read them. ";
  if (lines.every((line) => line.spoken)) {
    return `[System] Your narration stands, and it passes over what ${names} said this turn:\n${said}\nWords a player's character says to someone in the scene are owed an answer. ${where}: what the one ${each} spoke to says or does in reply, naming ${each}. ${quote}Make any roll or call that needs first, and never write a player character's words or choices.`;
  }
  return `[System] Your narration stands, and it passes over what ${names} did or said this turn:\n${said}\nWhat a player's character tries is owed its outcome, and what they say to someone an answer. ${where}: what comes of it for ${each}, naming ${each}. ${quote}Make any roll or call that needs first, and never write a player character's words or choices.`;
}

// The same, for the GM's next turn, when this one could no longer be asked
// (its last call was spent, or what it added still passed them over): whole
// within `room` characters, a stored fact's length.
export function passedOverNote(lines: readonly TurnLine[], room: number): string | null {
  if (!lines.length) {
    return null;
  }
  const frame = (told: string) => `Last turn's narration passed over ${told}. Give ${lines.length === 1 ? "it" : "each"} its outcome or its answer this turn, before anything new.`;
  const bare = frame(lines.map((line) => `${line.name} ("")`).join("; ")).length;
  const each = Math.max(20, Math.floor((room - bare) / lines.length));
  return frame(lines.map((line) => `${line.name} ("${clipText(line.content.replace(/\s+/g, " "), each)}")`).join("; ")).slice(0, room);
}
