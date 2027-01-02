// A player who has to declare the same thing twice. A narrator told to stop at
// the next choice stopped inside an empty corridor instead: "I walk down the
// corridor" got more corridor and "What do you do?", the same words got more
// corridor again, and the player ended up shouting "I WALK ALL THE WAY DOWN
// THE CORRIDOR" (player report, gpt-oss-20b, 2026-12-22). Each reply was
// worded anew, so no guard against a passage said again could see it
// (narration-tidy-logic.ts). The player's own line said again is the sign:
// the reply before it did not carry the declaration out. Pure.

import { textKey, words } from "../language/text-logic.ts";
import { cardAlone } from "./typed-words-logic.ts";
import { spokenWords } from "./conversation-logic.ts";
import { isNarration } from "./ooc-question.ts";

export type DeclaredMessage = { authorType: string; content: string; characterId?: string | null; intent?: { attached?: string } | null };

export type DeclaredAgain = { name: string; line: string };

// "I wait" or "yes" may be said again and mean something new each time.
const MIN_WORDS = 3;
// A script written without spaces is one long word: there only the same line
// counts, from this many letters on.
const MIN_LETTERS = 5;
// From here on a word is the same word with an ending: "walk", "walking".
const MIN_STEM = 4;
// The dice cards a passage opens on. A declaration the dice answered was
// carried out, and the same words after it are a new attempt.
const DICE = /\[roll:[^\]\n]+\]/;

function sameWord(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short === long || (short.length >= MIN_STEM && long.startsWith(short));
}

// Whether two lines declare the same thing: every word of the shorter is in
// the longer, which adds at most as many again ("all the way"). One word that
// differs is another declaration: the stairs are not the corridor.
export function sameDeclaration(a: string, b: string): boolean {
  const [short, long] = [a, b].map((line) => words(textKey(line))).sort((x, y) => x.length - y.length);
  if (short.length < MIN_WORDS) {
    return short.join(" ") === long.join(" ") && short.some((word) => word.length >= MIN_LETTERS && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u.test(word));
  }
  if (long.length > short.length * 2) {
    return false;
  }
  const left = [...long];
  return short.every((word) => {
    const at = left.findIndex((other) => sameWord(word, other));
    if (at >= 0) left.splice(at, 1);
    return at >= 0;
  });
}

// What a line has to be to count: a deed in the player's own words. Words said
// aloud and questions belong to the talk (conversation-logic.ts), a card from
// the Hand is resolved by its tool (the words typed beside an attached one
// are a deed all the same), and table talk declares nothing.
function declares(message: DeclaredMessage): boolean {
  return message.authorType === "player" && Boolean(message.characterId) && !cardAlone(message.intent) && !message.content.startsWith("(ooc)") && !spokenWords(message.content);
}

// The characters whose players declared, since the last narration, what their
// own line before it already had. `history` is oldest first; `nameOf` is the
// name the note gives a character.
export function declaredAgain(history: readonly DeclaredMessage[], nameOf: (characterId: string) => string | undefined): DeclaredAgain[] {
  const told = history.findLastIndex(isNarration);
  if (told < 0) {
    return [];
  }
  const again = new Map<string, DeclaredAgain>();
  for (const message of history.slice(told + 1).filter(declares)) {
    const id = message.characterId ?? "";
    const name = nameOf(id);
    const before = history.slice(0, told).findLastIndex((line) => line.authorType === "player" && line.characterId === id);
    if (!name || before < 0 || !declares(history[before]) || !sameDeclaration(message.content, history[before].content)) {
      continue;
    }
    if (!history.slice(before + 1, told + 1).some((line) => DICE.test(line.content))) {
      again.set(id, { name, line: message.content.replace(/\s+/g, " ").trim().slice(0, 160) });
    }
  }
  return [...again.values()];
}

// Read after the transcript, beside the notes on what the replies repeat, so
// the cached prompt ahead of it is untouched and a table that never needs it
// pays nothing for it.
export function declaredAgainNote(again: readonly DeclaredAgain[]): string {
  const who = again.map((entry) => `${entry.name} ("${entry.line}")`).join(" and ");
  return `[Declared again] ${who} had to declare the same thing a second time, because your last reply described it and stopped short. Carry it out to its end in this reply: whoever walks a way arrives where it leads (move_party if that is a new place), and whatever is done is done. Tell what is there or what came of it, and spend no more words on the way itself. If something stops it, that thing is in front of them now; if it is uncertain, roll for it.`;
}
