// The habits a narrator falls into over a long table, and the one-line nudge
// out of one of them. The other variety notes name something said again in
// the same words (narration-tidy-logic.ts, text-repair-logic.ts); a habit
// comes back in different words, so none of them saw it: over two full
// campaigns one local narrator put a long dash in 95 of 100 replies, a silence
// or a stillness in 70, and ended half of them asking what the party does
// (2026-12-26 and 28). Pure, so scripts/test-narration-habits.mjs can hold it.
import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { QUOTE } from "./quote-logic.ts";
import { closingQuestion } from "./narration-tidy-logic.ts";
import { textKey } from "../language/text-logic.ts";

// A habit is told by three of the last four replies: a table hears it by the
// third, and one reply without it does not end it.
const WINDOW = 4;
const HABIT = 3;

// Told in full to an English table alone: another language's own typography
// opens speech with the long dash, and these are English words.
const DASH = /\p{L}\s?—|—\s?\p{L}/u;
const HUSH = /(?<!\p{L})(?:silen(?:ce|t|tly)|quiet(?:ly|er)?|still(?:ness)|hush(?:ed)?|(?:goes|falls|stands?|holds?|very|perfectly) still)(?!\p{L})/iu;
const NOT_BUT = /(?:(?<!\p{L})not|n['’]t)(?!\p{L})[^.!?\n]{2,70}?(?:[,;]\s?|\s?—\s?)(?:but|it['’]s|just|only)(?!\p{L})/iu;

const bare = (text: string) => text.replace(/\[roll:[^\]]+\]/g, " ").trim();
const spoken = (text: string) => [...text.matchAll(QUOTE)].length > 0;
const firstWord = (text: string) => textKey(bare(text)).split(" ")[0] ?? "";

type Habit = { count: number; note: string };

function habitsOf(narrations: readonly string[], language: TableLanguage): Habit[] {
  const recent = narrations.slice(-WINDOW).map(bare).filter(Boolean);
  const count = (has: (text: string) => boolean) => recent.filter(has).length;
  const opening = recent.length ? firstWord(recent[recent.length - 1]) : "";
  const found: Habit[] = [
    {
      count: count((text) => closingQuestion(text) !== null),
      note: "nearly all ended on a question. End this one on something that happens or is said, and stop there: the players know it is their turn.",
    },
    {
      count: count((text) => !spoken(text)),
      note: "had almost nobody speak. If anyone is there who can, open on what they say, in their own way of talking.",
    },
    {
      count: opening ? count((text) => firstWord(text) === opening) : 0,
      note: `nearly all opened on the word "${opening}". Open this one on a spoken line, somebody's name or what they are doing: its first word is not "${opening}".`,
    },
  ];
  if (language === "english") {
    found.push(
      {
        count: count((text) => HUSH.test(text.replace(QUOTE, " "))),
        note: "nearly all told of a silence or somebody going still. This one has sound and movement from its first line to its last: tell of no hush, no pause and nobody holding still.",
      },
      {
        count: count((text) => NOT_BUT.test(text.replace(QUOTE, " "))),
        note: "nearly all said what a thing is not before saying what it is. Say only what it is.",
      },
      {
        count: count((text) => DASH.test(text)),
        note: "nearly all leaned on the long dash. Write this one without any: full stops and commas carry it.",
      },
    );
  }
  return found;
}

// One habit of the last replies as a note for the next one, or "". One at a
// time: told of three at once, a small model writes to the list. They take
// turns, so that a habit the scene cannot break (nobody is there to speak)
// never keeps the others from being told.
export function habitNote(narrations: readonly string[], language: TableLanguage): string {
  const habits = habitsOf(narrations, language).filter((habit) => habit.count >= HABIT);
  return habits.length ? `[Variety] Your last replies ${habits[narrations.length % habits.length].note}` : "";
}
