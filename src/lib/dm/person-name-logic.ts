import { namesPattern, textKey } from "../language/text-logic.ts";

// Whether a line of a plan speaks of somebody by name.
//
// A plan calls its people by less than their whole name ("Muriella" for
// "Muriella Lightfoot"), and a name shares words with others ("Harbourmaster
// Teague" and "Harbourmaster Corl", "The Grey Coat" and "the grey ferryman").
// So a part of a name counts only when the rest of what stands beside it is
// that name too, and "Teague's clerk" is the clerk. Read from capitals, which
// every table language writes names with; in a script without them, by the
// whole name. Pure.

// A name's leading article, in the table languages.
export const ARTICLE = /^(?:the|an?|der|die|das|den|le|la|les|l'|el|los|las|il|lo|gli|i)\s+/i;
// Words a name opens with that are not the name: said of half the cast.
export const TITLE_WORDS: ReadonlySet<string> = new Set(["lord", "lady", "captain", "elder", "master", "mistress", "king", "queen", "prince", "princess", "baron", "count", "duke", "father", "mother", "brother", "sister", "doctor", "saint", "high", "great", "young"]);

const CAPITALISED = /^\p{Lu}[\p{L}'\u2019-]*$/u;
const OWNER = /['\u2019]s?$/u;

// The part of a step that says who or what it is: up to its first comma or
// bracket. "Vesh, who can tell Ilvane what Maerin wanted" is a step about
// Vesh.
export function head(text: string): string {
  return text.split(/[,;:(\u2013\u2014]|\s-\s/)[0];
}

export function callsPerson(text: string, name: string): boolean {
  const whole = name.trim().replace(ARTICLE, "");
  if (!textKey(whole)) {
    return false;
  }
  for (const match of text.matchAll(namesPattern([whole], "giu"))) {
    if (!/^['\u2019`]s/u.test(text.slice(match.index + match[0].length))) {
      return true;
    }
  }
  // A name that opens on an article describes ("The Grey Coat"): its words on
  // their own are anybody's.
  if (whole !== name.trim()) {
    return false;
  }
  const own = whole.split(/\s+/).filter((word) => CAPITALISED.test(word)).map(textKey);
  const telling = own.filter((word) => word.length >= 3 && !TITLE_WORDS.has(word));
  const words = text.split(/\s+/).map((word) => word.replace(/^[^\p{L}]+/u, ""));
  for (let index = 0; index < words.length; index += 1) {
    const bare = (word: string) => word.replace(/[^\p{L}'\u2019-]+$/u, "");
    if (!CAPITALISED.test(bare(words[index])) || OWNER.test(bare(words[index])) || !telling.includes(textKey(bare(words[index])))) {
      continue;
    }
    // The capitalised words that go on from it, up to the end of the name.
    let at = index;
    let fits = true;
    while (words[at] === bare(words[at]) && words[at + 1] && CAPITALISED.test(bare(words[at + 1]))) {
      at += 1;
      fits &&= own.includes(textKey(bare(words[at]))) && !OWNER.test(bare(words[at]));
    }
    if (fits) {
      return true;
    }
  }
  return false;
}

// Whether two names are one person's: "Muriella" and "Muriella Lightfoot".
export function samePerson(a: string, b: string): boolean {
  return callsPerson(a, b) || callsPerson(b, a);
}
