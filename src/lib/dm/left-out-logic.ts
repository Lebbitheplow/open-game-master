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
// `exchanges`: how many exchanges a question has waited, this one counted.
export type TurnLine = { name: string; content: string; spoken: boolean; exchanges?: number };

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
// A floor, and a loose one on purpose: asked for the hero's name and a word of
// the line in one paragraph, it flagged ten more of the epic run's 430 posts
// (2027-01-01) and half of those had their answer. What of a post stays
// unanswered beside its hero's name is the reader's to say, which reads the
// two side by side (story-faith-logic.ts unanswered).
export function leftOut(narration: string, lines: readonly TurnLine[], stopWords: ReadonlySet<string>, actedFor: readonly string[] = []): TurnLine[] {
  const told = new Set(textKey(narration).split(WORD_BREAK));
  const toldKeys = new Set(keyWords(narration, stopWords));
  const acted = new Set(actedFor.map((name) => textKey(name)));
  // Another hero named in both is no word of the line answered: "walk at
  // Hedda's shoulder" is not told because Hedda is (epic run 2027-01-01, #7).
  const heroes = new Set(lines.flatMap((line) => nameWords(line.name)));
  const answered = (line: TurnLine) => {
    if (acted.has(textKey(line.name)) || nameWords(line.name).some((word) => told.has(word))) {
      return true;
    }
    const own = [...new Set(keyWords(line.content, stopWords))].filter((word) => !heroes.has(word));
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
// `retold`: the moment is told again for another fault, so the answer goes
// into that telling (story-faith-logic.ts oneCorrection).
export function leftOutPrompt(lines: readonly TurnLine[], setOut = false, retold = false): string {
  const names = lines.map((line) => line.name).join(" and ");
  const said = lines.map((line) => `${line.name}: ${line.content.replace(/\s+/g, " ").trim().slice(0, LINE_CHARS)}`).join("\n");
  if (retold) {
    return `[System] Your narration passes over what ${names} did or said this turn:\n${said}\nGive ${lines.length === 1 ? "it" : "each"} its outcome or its answer where it belongs in the telling: what the one spoken to says or does in reply, what comes of the deed. Do not quote those words again, and never write a player character's words or choices.`;
  }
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
  const waited = (line: TurnLine) => ((line.exchanges ?? 1) > 1 ? `, asked ${line.exchanges} exchanges ago` : "");
  const frame = (told: string) => `Last turn's narration passed over ${told}. Give ${lines.length === 1 ? "it" : "each"} its outcome or its answer this turn, before anything new.`;
  const bare = frame(lines.map((line) => `${line.name} ("")${waited(line)}`).join("; ")).length;
  const each = Math.max(20, Math.floor((room - bare) / lines.length));
  return frame(lines.map((line) => `${line.name} ("${clipText(line.content.replace(/\s+/g, " ").replaceAll('"', "'"), each)}")${waited(line)}`).join("; ")).slice(0, room);
}

// The questions such a note still holds open, read back from its own words: a
// question to somebody in the scene stays open until they speak to it (epic
// run 2027-01-01, #7), for as many exchanges as a table would still wait.
export const WAITS_AT_MOST = 3;
export function openInNote(note: string): TurnLine[] {
  return [...note.matchAll(/(?:^Last turn's narration passed over |; )([^"(]+) \("([^"]*)"\)(?:, asked (\d+) exchanges ago)?/g)].flatMap((found) => {
    const exchanges = Number(found[3] ?? 1);
    return /[?？]/.test(found[2]) && exchanges < WAITS_AT_MOST ? [{ name: found[1].trim(), content: found[2], spoken: true, exchanges }] : [];
  });
}

// What a turn leaves passed over: the posts the word check finds, and what the
// reader found of them, a question carried on from the note before counted one
// exchange longer. A hero once, in the reader's own words for it where it has
// some: it quotes the part that was skipped. `read` is null where no reader
// was asked (a fight, a reading that failed): what was open then stays open.
export function stillOwed(lines: readonly TurnLine[], read: ReadonlyArray<{ name: string; quote: string }> | null, open: readonly TurnLine[]): TurnLine[] {
  if (!read) {
    return [...lines, ...open.filter((line) => !lines.some((other) => other.name === line.name)).map((line) => ({ ...line, exchanges: (line.exchanges ?? 1) + 1 }))];
  }
  const owed = new Map<string, TurnLine>(lines.map((line) => [line.name, line]));
  for (const name of new Set(read.map((entry) => entry.name))) {
    const content = read.filter((entry) => entry.name === name).map((entry) => entry.quote).join(" ");
    const waiting = open.find((line) => line.name === name && read.some((entry) => entry.name === name && textKey(line.content).includes(textKey(entry.quote))));
    owed.set(name, { name, content, spoken: /[?？]/.test(content), exchanges: (waiting?.exchanges ?? 0) + 1 });
  }
  return [...owed.values()];
}
