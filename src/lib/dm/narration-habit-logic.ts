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
import { tableLowerCase, textKey } from "../language/text-logic.ts";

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

// A turn of phrase one telling in five leans on is worn out, whatever the last
// four did: "the worn nub of his pencil" stood in six passages of thirty and
// never in three running (full epic run 2027-01-01, C15). Read in the telling
// alone, and never with a name in it: a place is called what it is called.
const WORN_WINDOW = 20;
const WORN_IN = 4;
const WORN_WORDS = [4, 7] as const;
const WORN_CONTENT = 2;
const WORN_TOLD = 3;
const CLAUSE = /[^.!?;:,()\n\u2014\u2013]+/gu;

export function wornPhrases(narrations: readonly string[], language: TableLanguage, stopWords: ReadonlySet<string>): string[] {
  const told = new Map<string, number>();
  const recent = narrations.slice(-WORN_WINDOW).map(bare);
  for (const text of recent) {
    const here = new Set<string>();
    for (const clause of text.replace(QUOTE, " . ").match(CLAUSE) ?? []) {
      const words = clause.match(/[\p{L}\p{N}]+(?:['\u2019-][\p{L}\p{N}]+)*/gu) ?? [];
      // The first word of a sentence may be anything; a capital past it is a name.
      const named = words.map((word, at) => at > 0 && /^\p{Lu}/u.test(word));
      for (let from = 0; from + WORN_WORDS[0] <= words.length; from += 1) {
        for (let size: number = WORN_WORDS[0]; size <= WORN_WORDS[1] && from + size <= words.length; size += 1) {
          if (named.slice(from, from + size).some(Boolean)) {
            break;
          }
          const phrase = words.slice(from, from + size).map((word) => tableLowerCase(word, language));
          if (phrase.filter((word) => !stopWords.has(word)).length >= WORN_CONTENT) {
            here.add(phrase.join(" "));
          }
        }
      }
    }
    for (const phrase of here) {
      told.set(phrase, (told.get(phrase) ?? 0) + 1);
    }
  }
  const worn: string[] = [];
  for (const [phrase] of [...told].filter(([, count]) => count >= WORN_IN).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)) {
    if (!worn.some((kept) => kept.includes(phrase) || phrase.includes(kept))) {
      worn.push(phrase);
    }
  }
  return worn.slice(0, WORN_TOLD);
}

// Who could say a line: the people of the story where the party is. Told of no
// name, the note had its line given to a player's own hero, or to nobody
// ("She's not a porter yet.", the same run, C14).
const speaker = (here: readonly string[]) => (here.length ? here.slice(0, 2).join(" or ") : "");

function habitsOf(narrations: readonly string[], language: TableLanguage, here: readonly string[]): Habit[] {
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
      note: speaker(here)
        ? `had almost nobody speak. Open on what ${speaker(here)} says, in their own way of talking, and say who speaks. A player's hero is given no line: what they say is the player's.`
        : "had almost nobody speak. If someone who is no player's hero is there and can, open on what they say, in their own way of talking, and say who speaks.",
    },
    {
      count: opening ? count((text) => firstWord(text) === opening) : 0,
      note: `nearly all opened on the word "${opening}". Open this one on ${speaker(here) ? `what ${speaker(here)} says or does` : "a sound, a thing in sight or what somebody who is no player's hero does"}, and give no hero a line: its first word is not "${opening}".`,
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
//
// `here`: the people of the story who are with the party, by name, never a
// player's hero. `stopWords`: the table language's (language.ts stopWordsFor).
export function habitNote(narrations: readonly string[], language: TableLanguage, here: readonly string[] = [], stopWords: ReadonlySet<string> = new Set()): string {
  const habits = habitsOf(narrations, language, here).filter((habit) => habit.count >= HABIT);
  const worn = stopWords.size ? wornPhrases(narrations, language, stopWords) : [];
  if (worn.length) {
    habits.push({ count: HABIT, note: `keep coming back to the same words: ${worn.map((phrase) => `"${phrase}"`).join(", ")}. Use none of them here, nor the same picture in other words.` });
  }
  return habits.length ? `[Variety] Your last replies ${habits[narrations.length % habits.length].note}` : "";
}
