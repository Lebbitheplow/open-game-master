// Small slips of the pen in a finished passage, mended by the server (full
// arc run 2026-12-28, #97 and #96). Pure, for the test suite.

import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { searchWords, textKey } from "../language/text-logic.ts";
import { QUOTE } from "./quote-logic.ts";

// An emphasis mark with no partner, read as the page reads it: one that may
// only close ("across the fog.* And then") with none open before it, and one
// that may only open with none closing it in its paragraph. A pair is
// emphasis, "**" is bold, and a star that opens a line is a bullet.
export function withoutLoneStars(text: string): string {
  if (!text.includes("*")) {
    return text;
  }
  return text
    .split(/(\n{2,})/)
    .map((line) => {
      const drop = new Set<number>();
      let open: number | null = null;
      for (const match of line.matchAll(/(?<![*\\])\*(?!\*)/g)) {
        const at = match.index;
        const before = line[at - 1] ?? " ";
        const after = line[at + 1] ?? " ";
        if (/^\s*$/.test(line.slice(line.lastIndexOf("\n", at - 1) + 1, at)) && /\s/.test(after)) {
          continue;
        }
        const opens = !/\s/.test(after);
        const closes = !/\s/.test(before);
        if (closes && open !== null) {
          open = null;
        } else if (opens) {
          if (open !== null) {
            drop.add(open);
          }
          open = at;
        } else if (closes) {
          drop.add(at);
        }
      }
      // An opener left at the end of a passage in one long emphasis is the
      // mark the model forgot to close, the words under it unharmed.
      if (open !== null) {
        drop.add(open);
      }
      return drop.size ? line.split("").filter((_, at) => !drop.has(at)).join("") : line;
    })
    .join("");
}

const PRESENT: Record<string, string> = { said: "says", asked: "asks", answered: "answers", replied: "replies", whispered: "whispers", murmured: "murmurs", muttered: "mutters", called: "calls", added: "adds" };
// Read right after a line that closes, never by the mark alone: a straight
// quote opens a line as it closes one, and "You asked me" became "You asks me".
const PAST_TAG = new RegExp(`^(\\s?(?:(?:he|she|they|\\p{Lu}[\\p{L}'’-]+)\\s)?)(${Object.keys(PRESENT).join("|")})(?!\\p{L})`, "u");
const NOW = /(?<!\p{L})(?:is|are|has|have|does|says|asks|answers|looks|stands|comes|goes|takes|turns|holds|puts|steps|lifts|keeps|leans|reads|waits|falls)(?!\p{L})/giu;
const THEN = /(?<!\p{L})(?:was|were|had|did|looked|stood|came|went|took|turned|held|stepped|lifted|kept|leaned|waited|fell)(?!\p{L})/giu;

// A speech tag that slips into the past in a story told in the present
// ("Say it to my face." Sarnivax said, in a scene where everything else
// happens now). Only where the passage is plainly in the present: four of its
// everyday verbs at least, and four times as many as in the past.
export function tagsInPresent(text: string, language: TableLanguage): string {
  if (language !== "english") {
    return text;
  }
  const tags = [...text.matchAll(QUOTE)].flatMap((line) => {
    const end = line.index + line[0].length;
    const tag = PAST_TAG.exec(text.slice(end, end + 80));
    return tag ? [{ at: end + tag[1].length, verb: tag[2] }] : [];
  });
  const told = tags.length ? text.replace(QUOTE, " ") : "";
  const now = told.match(NOW)?.length ?? 0;
  if (!tags.length || now < 4 || now < (told.match(THEN)?.length ?? 0) * 4) {
    return text;
  }
  return tags.reduceRight((page, { at, verb }) => page.slice(0, at) + PRESENT[verb] + page.slice(at + verb.length), text);
}

// Words this long said the same in three narrations running are a refrain:
// "a day's walk at best, and the pay falls due there" stood in three replies
// while the party's own hours said otherwise. What is said aloud has its own
// note (narration-tidy-logic.ts repeatedSpeech).
const PHRASE_WORDS = 5;
const PHRASE_CONTENT = 2;
// A whole passage said again is named by this much of it: the note is read
// beside a full prompt.
const PHRASE_LONGEST = 12;

export function repeatedPhrase(narrations: readonly string[], stopWords: ReadonlySet<string>, runs = 3): string | null {
  const recent = narrations.slice(-runs).map((text) => ` ${textKey(text.replace(/\[roll:[^\]]+\]/g, " ").replace(QUOTE, " \u2022 "))} `);
  const newest = recent.at(-1);
  if (recent.length < runs || !newest) {
    return null;
  }
  const earlier = recent.slice(0, -1);
  const words = newest.trim().split(" ");
  let longest = "";
  for (let from = 0; from + PHRASE_WORDS <= words.length; from += 1) {
    for (let to = from + PHRASE_WORDS; to <= Math.min(words.length, from + PHRASE_LONGEST); to += 1) {
      const phrase = words.slice(from, to).join(" ");
      if (!earlier.every((text) => text.includes(` ${phrase} `))) {
        break;
      }
      if (phrase.length > longest.length && searchWords(phrase, stopWords).length >= PHRASE_CONTENT) {
        longest = phrase;
      }
    }
  }
  return longest || null;
}

export function phraseVarietyNote(phrase: string): string {
  return `[Variety] Your last three replies all said "${phrase}". Do not say it again, and check it still holds: GAME STATE has the hour, the road and who is here now.`;
}
