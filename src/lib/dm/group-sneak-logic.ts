// Who sneaks when one hero's Stealth check is asked for. Pure: no database,
// no model.
//
// SRD 5.1, Group Checks: everyone in the group makes the check, and "if at
// least half the group succeeds, the whole group succeeds". Nobody is quiet
// for somebody else: with one Stealth check standing for a whole party, a
// rogue's 22 carried a fighter in chain mail past a squad (epic run
// 2027-01-01, B27: "I lead us round the back of the custom-house in the
// shadows", one roll, four heroes across the lane).
//
// Only plain words make a group: the check's reason opens with several
// heroes or the party, or says the roller leads them, or the roller's own
// player wrote that they bring the others along quietly. A party that moves
// in the same reply is no sign of it: one scouts and the rest follow after.
import { namesPattern } from "../language/text-logic.ts";
import { spellings } from "./help-claim-logic.ts";

type Hero = { id: string; name: string };

// "Hedda and Fen", "Hedda, Fen und Vesper": what joins names in a list.
const JOIN = String.raw`(?:\s*[,&+、和與与と]\s*(?:(?:and|und|et|y|e|och|og|en|ve|и)\s+)?|\s+(?:and|und|et|y|e|och|og|en|ve|и)\s+)`;
const PARTY = String.raw`(?:the\s+)?(?:whole\s+|entire\s+|rest\s+of\s+the\s+)?(?:party|group|others|rest|everyone|everybody)`;
const OPENS_WITH_PARTY = new RegExp(String.raw`^\s*(?:${PARTY}|all\s+(?:two|three|four|five|six)(?:\s+of\s+them)?)(?!\p{L})`, "iu");
const LEADS = String.raw`(?:leads?|leading|guides?|guiding|brings?|bringing|takes?|taking|slips?|slipping|sneaks?|sneaking|creeps?|creeping)`;
const LEADS_PARTY = new RegExp(String.raw`(?<!\p{L})(?:${LEADS}\s+${PARTY}|with\s+${PARTY}\s+(?:behind|following|after|close|in\s+tow))(?!\p{L})`, "iu");
// A player's own words: "I lead us round the back ... in the shadows", "We
// creep along the wall". The quiet has to be in the same clause as the
// others: "I take us in with Shape Water, then slip over the side" has one
// swimmer.
const BRINGS_US = /(?<!\p{L})(?:lead|take|bring|guide|get|walk|sneak|slip|creep|row|steer)(?:ing)?\s+(?:us(?:\s+all)?|everyone|everybody|the\s+(?:party|group|others|rest|lot))(?!\p{L})/iu;
const WE_SNEAK = /(?<!\p{L})we(?:['’]ll|['’]re)?\s+(?:all\s+)?(?:sneak|creep|slip|steal|tiptoe)(?:ing)?(?!\p{L})/iu;
const QUIET = /(?<!\p{L})(?:shadows?|quiet(?:ly)?|silent(?:ly)?|unseen|unheard|unnoticed|sneak(?:ing)?|creep(?:ing)?|stealth(?:ily|y)?|hidden|tiptoe(?:ing)?|out\s+of\s+sight|slip(?:ping)?)(?!\p{L})/iu;

// The heroes a run of names at the start of a text holds ("Hedda and Fen climb
// down after Vesper": Hedda and Fen), or none when only one is named there.
function namedTogether(text: string, heroes: readonly Hero[]): Hero[] {
  const name = `(?:${heroes.map((hero) => namesPattern(spellings(hero, heroes), "u").source).join("|")})`;
  const run = text.match(new RegExp(String.raw`^\s*${name}(?:${JOIN}${name})+`, "u"))?.[0] ?? "";
  return run ? heroes.filter((hero) => namesPattern(spellings(hero, heroes), "u").test(run)) : [];
}

export type SneakInput = {
  roller: Hero;
  // Every hero in the scene, the roller included.
  heroes: readonly Hero[];
  // Those with a check of their own in this turn.
  rolling: ReadonlySet<string>;
  reason: string;
  // What the roller's player wrote this turn.
  words: string;
  english: boolean;
};

// The heroes the check is for: more than one makes it a group's.
export function sneaksTogether(input: SneakInput): Hero[] {
  const { roller, heroes, reason } = input;
  const everyone = input.english && (OPENS_WITH_PARTY.test(reason) || LEADS_PARTY.test(reason) || input.words.split(/[,.;:!?\n]|(?<!\p{L})then(?!\p{L})/iu).some((clause) => (BRINGS_US.test(clause) || WE_SNEAK.test(clause)) && QUIET.test(clause)));
  const named = everyone ? heroes : namedTogether(reason, heroes);
  return heroes.filter((hero) => hero.id === roller.id || (named.some((other) => other.id === hero.id) && !input.rolling.has(hero.id)));
}
