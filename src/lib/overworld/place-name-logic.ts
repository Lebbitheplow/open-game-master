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

// Of those, the ones a town may have or lie on: "the Tower of Oakhollow" stands
// in Oakhollow, and a party that walked to it stayed in the town. Only a tower
// called after a thing of the story ("of the Third Lamp") goes by that thing's
// own name, and the article says so.
const BESIDE_ITS_TOWN: readonly string[] = ["tower", "island", "isle", "toren", "eiland", "turm", "insel", "tour", "île", "torre", "isla", "isola", "ilha"].map(textKey);
const OF_THE: readonly string[] = ["des", "der", "du", "del", "della", "dell", "do", "da"];

const withoutArticle = (words: string[]): string[] => (words.length > 1 && ARTICLES.includes(words[0]) ? words.slice(1) : words);

// The name after "tower of", or null where it does not open that way.
function namedAfterKind(name: string): string | null {
  const words = withoutArticle(textKey(name).split(" "));
  if (words.length < 3 || !KINDS.includes(words[0]) || !OF.includes(words[1])) {
    return null;
  }
  if (BESIDE_ITS_TOWN.includes(words[0]) && !OF_THE.includes(words[1]) && !ARTICLES.includes(words[2])) {
    return null;
  }
  return withoutArticle(words.slice(2)).join(" ");
}

// One of the two says what the place is and the other does not. An article
// alone ties no names together, here as everywhere (test-whole-names.mjs):
// "Rusty Anchor" is not "The Rusty Anchor". Nor do two kinds: the tower of a
// town is not the town.
export function samePlaceName(a: string, b: string): boolean {
  const [one, other] = [namedAfterKind(a), namedAfterKind(b)];
  if ((one === null) === (other === null)) {
    return false;
  }
  return (one ?? other) === withoutArticle(textKey(one === null ? a : b).split(" ")).join(" ");
}
