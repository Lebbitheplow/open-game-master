// Whether two names are one place's (arc run 2026-12-28, #79): the run stood
// in "the third lamp" and, a scene later, in the "Tower of the Third Lamp", two
// places with the garrison's yard under one and its quarters under the other.
// Told apart from a part of the place, which says so in its own words: "The
// Foot of the Second Lamp", "The Chamber Beneath the Second Lamp" and "The
// Third Lamp's Garrison Yard" are places in it or by it. Pure.
import { textKey } from "../language/text-logic.ts";

// Articles, in the languages the app is written in.
const ARTICLES: readonly string[] = ["the", "de", "het", "der", "die", "das", "le", "la", "les", "l", "el", "los", "las", "il", "lo", "i", "gli", "o", "a", "os", "as"];

// What a place is, said as a word before its name with "of" between them, for
// the kinds where the whole name and the bare one are the same place. Not
// "port", "castle" or "temple": the port of a town is a part of it.
const KINDS: readonly string[] = [
  "tower", "city", "town", "village", "hamlet", "island", "isle",
  "toren", "stad", "dorp", "eiland",
  "turm", "stadt", "dorf", "insel",
  "tour", "ville", "village", "île",
  "torre", "ciudad", "pueblo", "isla",
  "città", "villaggio", "isola",
  "cidade", "vila", "ilha",
];
const OF: readonly string[] = ["of", "van", "von", "des", "der", "de", "du", "d", "del", "della", "dell", "di", "do", "da"];

const withoutArticle = (words: string[]): string[] => (words.length > 1 && ARTICLES.includes(words[0]) ? words.slice(1) : words);

function bareName(name: string): string {
  const words = withoutArticle(textKey(name).split(" "));
  const bare = words.length > 2 && KINDS.includes(words[0]) && OF.includes(words[1]) ? withoutArticle(words.slice(2)) : words;
  return bare.join(" ");
}

export function samePlaceName(a: string, b: string): boolean {
  const one = bareName(a);
  return one !== "" && one === bareName(b);
}
