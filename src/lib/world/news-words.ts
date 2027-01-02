import { factWords, type LineT } from "@/lib/i18n/line-readers";
import { newsLineParts, sentencesOf, toldNewsLine } from "@/lib/world/news-told-logic";
import type { PlaceStateKind } from "@/lib/world/place-state-logic";
import { placeStateLabel } from "@/lib/world/place-state-words";

type T = LineT;

// The world's news in the reader's language. It is written once, in English,
// where the storyteller reads it too, so a screen reads it here by its shape. A
// sentence of no known shape (a rung or a reason, written in the table's own
// language) is shown as it stands.

const STATE = "held by another power|held by .+?|besieged(?: by .+?)?|razed(?: by .+?)?|in ruins|stricken by plague|abandoned";
const PLACE_CHANGED = new RegExp(`^(.+?) is now (${STATE})(?:: (.+))?[.…]$`, "u");
const PLACE_AT_PEACE = new RegExp(`^(.+?) (?:is no longer (?:${STATE})|is at peace)(?:: (.+))?[.…]$`, "u");

const STATE_KINDS: Record<string, PlaceStateKind> = { held: "held", besieged: "besieged", razed: "razed", in: "ruined", stricken: "plagued", abandoned: "abandoned" };

function placeState(t: T, words: string): string {
  const by = /^\S+ by (.+)$/u.exec(words)?.[1] ?? "";
  const kind = STATE_KINDS[words.split(" ")[0]];
  return placeStateLabel(t, { kind, factionName: kind === "plagued" || by === "another power" ? "" : by });
}

const because = (why: string | undefined) => (why ? `. ${why.charAt(0).toUpperCase()}${why.slice(1)}.` : ".");

const SHAPES: Array<[RegExp, (t: T, m: RegExpExecArray) => string]> = [
  [/^(.+) is said to have gained influence\.$/u, (t, m) => t("{name} is said to have gained influence.", { name: m[1] })],
  [/^(.+) is said to have lost influence\.$/u, (t, m) => t("{name} is said to have lost influence.", { name: m[1] })],
  [/^(.+) is said to have got what they were after\.$/u, (t, m) => t("{name} is said to have got what they were after.", { name: m[1] })],
  [/^(.+) is said to have got the better of (.+)\.$/u, (t, m) => t("{winner} is said to have got the better of {loser}.", { winner: m[1], loser: m[2] })],
  [/^(.+) is said to have changed sides\.$/u, (t, m) => t("{name} is said to have changed sides.", { name: m[1] })],
  [/^(.+) is spoken of for the first time\.$/u, (t, m) => t("{place} is spoken of for the first time.", { place: m[1] })],
  [/^(.+) is broken, brought down by (.+)\.$/u, (t, m) => t("{name} is broken, brought down by {who}.", { name: m[1], who: m[2] === "the party" ? t("the party") : m[2] })],
  [/^Rumour: (.+) has gathered allies and is coming for the party\.$/u, (t, m) => t("Rumour: {name} has gathered allies and is coming for the party.", { name: m[1] })],
  [/^Rumour: someone matching (.+)'s description has been asking questions about the party\.$/u, (t, m) => t("Rumour: someone matching {name}'s description has been asking questions about the party.", { name: m[1] })],
  [/^Rumour: (.+) has been seen with armed companions, closing on the party's trail\.$/u, (t, m) => t("Rumour: {name} has been seen with armed companions, closing on the party's trail.", { name: m[1] })],
  [/^Rumour: (.+) has been seen seeking out old allies, and asking where the party is bound\.$/u, (t, m) => t("Rumour: {name} has been seen seeking out old allies, and asking where the party is bound.", { name: m[1] })],
  [PLACE_CHANGED, (t, m) => `${m[1]}: ${placeState(t, m[2])}${because(m[3])}`],
  [PLACE_AT_PEACE, (t, m) => `${m[1]}: ${t("At peace again")}${because(m[2])}`],
];

function sentenceWords(t: T, sentence: string): string {
  for (const [shape, say] of SHAPES) {
    const found = shape.exec(sentence);
    if (found) return say(t, found);
  }
  return factWords(t, sentence);
}

// `t` carries its locale: English is shown as it was written.
export function newsWords(t: T, text: string): string {
  if (!t.locale || t.locale === "en") return text;
  // A fact whose own words follow a colon is one piece, however many sentences.
  const whole = factWords(t, text);
  if (whole !== text && !PLACE_CHANGED.test(text) && !PLACE_AT_PEACE.test(text)) return whole;
  return sentencesOf(text).map((sentence) => sentenceWords(t, sentence)).join(" ");
}

// The chronicle's "Word reaches you ..." line; null for any other line.
export function newsLineWords(t: T, content: string): string | null {
  const told = toldNewsLine(content);
  const line = newsLineParts(told);
  if (!line) return null;
  if (!t.locale || t.locale === "en") return told;
  const news = newsWords(t, line.news);
  return line.place ? t("Word reaches you in {place}: {news}", { place: line.place, news }) : t("Word reaches you: {news}", { news });
}
