// The facts and the news the world keeps, in the reader's language (issue
// #1499): a place that changed hands, a faction's regard, what someone did off
// screen. They are stored in English, since the model reads them every turn,
// and read here where a person does: the Facts tab, the news, and the chat's
// "Word reaches you".
//
// Most facts are a person's or the model's own words. Those stay as written,
// whole, and so does what the engine quotes of them: a reason, a goal, what a
// world arc came to.
//
// scripts/test-world-fact-lines.mjs checks each sentence against its producer.
import { DEED_WORDS } from "@/lib/dm/faction-ranks-logic";
import { compileLine, readLine, type EngineLine } from "@/lib/i18n/line-patterns";
import type { LineT } from "@/lib/i18n/line-readers";

// A name does not run past the end of a sentence or a colon ("St. Ivo" and
// "Dr. Vex" are still names).
const NAME = "(?:(?!(?<!(?<!\\p{L})\\p{Lu}\\p{L}?)\\. |: )[^\\n])+?";
const FREE = "[^]+";
const SHAPES = { text: FREE, note: FREE, prize: "[^\\n]+?", arc: "[^\\n]+?", deed: Object.values(DEED_WORDS).join("|") };

// What became of a place (place-state-logic.ts placeNewsText). The reason, when
// one was given, follows the sentence as it was written.
const PLACES = [
  "{place} is now held by {faction}",
  "{place} is now besieged by {faction}",
  "{place} is now besieged",
  "{place} is now razed by {faction}",
  "{place} is now razed",
  "{place} is now in ruins",
  "{place} is now stricken by plague",
  "{place} is now abandoned",
  "{place} is no longer held by {faction}",
  "{place} is no longer besieged by {faction}",
  "{place} is no longer besieged",
  "{place} is no longer razed by {faction}",
  "{place} is no longer razed",
  "{place} is no longer in ruins",
  "{place} is no longer stricken by plague",
  "{place} is no longer abandoned",
];

// The engine marks what the party did not see; the news leaves the mark out
// (news-logic.ts newsText).
const SEEN_BY_NOBODY: { says: string; shows: string }[] = [
  // The goal of a companion who left to raise help is the engine's own words
  // (departure-logic.ts avengeGoal).
  {
    says: "{name} achieved what they were working toward: gather enough help to bring down the party {name} left.",
    shows: "{name} has gathered enough help to bring down the party they left.",
  },
  ...[
    "{name} achieved what they were working toward: {text}",
    "{name} outmaneuvered {other} in their rivalry over \"{prize}\"; {other} lost ground and resents it.",
    "\"{arc}\" advanced: {text}",
  ].map((line) => ({ says: line, shows: line })),
];

export const WORLD_FACT_SENTENCES: readonly EngineLine[] = [
  // Why a faction thinks better or worse of the party (place-credit-logic.ts).
  // Before the next one, which would take "back" for the end of the name.
  "The party's standing with {faction} rose: {who} won {place} back for them.",
  "The party's standing with {faction} rose: {who} won {place} for them.",
  "The party's standing with {faction} fell: {who} took {place} from them.",
  "The party's standing with {faction} fell: {who} cost them {place}, which they had under siege.",
  "The party's standing with {faction} rose: {who} joined their siege of {place}.",
  "The party's standing with {faction} fell: {who} laid siege to {place}, which is theirs.",
  "The party's standing with {faction} fell: {who} razed {place}, which was theirs.",
  "The party's standing with {faction} fell: {who} left in ruins {place}, which was theirs.",
  "The party's standing with {faction} rose: {who} razed {place} at their side.",
  "The party's standing with {faction} fell: {who} brought plague on {place}, which is theirs.",
  "The party's standing with {faction} fell: {who} emptied {place}, which is theirs.",
  "The party's standing with {faction} fell: {who} freed {place} from them.",
  "The party's standing with {faction} fell: {who} broke their siege of {place}.",
  "The party's standing with {faction} rose: {who} lifted the siege of {place}.",
  "The party's standing with {faction} rose: {who} set {place} right again.",
  "The party's standing with {faction} fell: {who} brought them down.",
  "The party's standing with {faction} rose: {who} brought down {foe}, their enemy.",
  "The party's standing with {faction} fell: {who} brought down {foe}, their ally.",
  { says: "The party's standing with {faction} fell: {name} reported what the party has done", shows: "The party's standing with {faction} fell: {name} reported what the party has done." },
  ...["rose", "fell"].flatMap((moved) => [
    `The party's standing with {faction} ${moved} for a deed by {name}: {deed}.`,
    `{name}'s favour with {god} ${moved} for a deed by {name}: {deed}.`,
    `{name}'s favour with {god} ${moved} for what was done at {place}: {deed}.`,
    // Any other reason is the model's or the GM's own.
    `The party's standing with {faction} ${moved}: {text}`,
    `{name}'s favour with {god} ${moved}: {text}`,
  ]),
  ...PLACES.flatMap((line) => [`${line}.`, { says: `${line}: {note}`, shows: `${line}.` }]),
  "{place} is spoken of for the first time.",
  "{faction} is broken.",
  "{faction} is broken, brought down by {who}.",
  "{faction} grew stronger as \"{arc}\" advanced.",
  "{faction} gained ground toward: {text}",
  "{faction} suffered a setback in: {text}",
  // Someone changing sides (npc-allegiance-logic.ts sideChangeFact).
  "With {faction} broken, {name} went over to {other}.",
  "With {faction} broken, {name} walked away from it.",
  "{name} broke with {faction} over a quarrel with {foe} and joined {other}.",
  "{name} broke with {faction} over a quarrel with {foe} and serves no faction now.",
  "{name} left {faction} and joined {other}, whose aims are closer to their own.",
  "{name} joined {other}, whose aims are close to their own.",
  ...SEEN_BY_NOBODY.flatMap((line) => [{ says: `Off-screen, ${line.says}`, shows: `Off-screen, ${line.shows}` }, line]),
  "Rumour: {name} has gathered allies and is coming for the party.",
  "Rumour: someone matching {name}'s description has been asking questions about the party.",
  "Rumour: {name} has been seen with armed companions, closing on the party's trail.",
  "Rumour: {name} has been seen seeking out old allies, and asking where the party is bound.",
  // Vows are a fact the whole party keeps (relationship-subject.ts).
  ...["{name} and {other} were betrothed", "{name} and {other} were married"].flatMap((line) => [`${line}.`, { says: `${line}: {note}`, shows: `${line}.` }]),
  // A dead creature's hold on the land around its lair, in its author's words.
  "{text} (fading now)",
];

const SENTENCES = WORLD_FACT_SENTENCES.map((line) => compileLine(line, SHAPES, NAME));

function shown(slot: string, value: string, t: LineT): string {
  if (slot === "deed") return t(value);
  if (slot !== "who") return value;
  // "Bram, Mira, and Tovin": the last "and" is the language's.
  return value === "the party" ? t(value) : value.replace(/,? and (?=(?:(?! and ).)*$)/, () => t(" and "));
}

export function worldFactLine(t: LineT, fact: string): string {
  if (!t.locale || t.locale === "en") return fact;
  let note = "";
  const said = readLine(SENTENCES, fact.trim(), t, (slot, value) => {
    if (slot === "note") note = value;
    return shown(slot, value, t);
  });
  if (said === null) return fact;
  return note ? `${said} ${note.charAt(0).toUpperCase()}${note.slice(1)}` : said;
}
