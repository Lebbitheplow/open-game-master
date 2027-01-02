import { says, spokenAside } from "@/lib/dm/spoken-aside";

// What the players' own posts say of the party parting, in plain English (full
// epic run 2027-01-01). Two rules lean on it, both at an English table only:
//
//   - a round whose posts speak of staying, going alone or a second place asks
//     the reader that tells who parts before the storyteller writes. Any other
//     asks it where its answer first matters (parting-ask-logic.ts), so words
//     missing here cost no parting;
//   - a hero the reader has staying behind is not left there by a line spoken
//     to somebody, or against their own post, which comes along.
//
// A word spoken to someone is never a wish to stay, so what is said aloud is
// set aside before anything is read.
//
// Pure.

// One post a player wrote, with the hero who acts in it.
export type PostLine = { id: string | null; text: string };
type Named = { id: string; name: string };

// The plain English ways a character sets off, taking a coach or a boat among
// them.
export const GOES =
  /\b(?:go|goes|going|went|walk|walks|head|heads|heading|leave|leaves|leaving|slip|slips|sneak|sneaks|creep|creeps|steal|steals|scout|scouts|run|runs|ride|rides|row|rows|sail|sails|swim|swims|climb|climbs|cross|crosses|enter|enters|follow|follows|return|returns|hurry|hurries|dash|dashes|rush|rushes|march|marches|wander|wanders|depart|departs|travel|travels|come|comes|descend|descends|ascend|ascends|trail|trails|tail|tails|shadow|shadows|make for|makes for|set off|sets off|set out|sets out|duck out|ducks out|(?:take|takes|catch|catches|board|boards)\s+(?:[a-z'’-]+\s+){1,3}?(?:coach|stagecoach|carriage|wagon|cart|ferry|boat|ship|barge|raft|skiff|horse|horses))\b/i;

// A hero who stays where they are: "I stay with the boat", "waits here",
// "hangs back by the bells". Staying close, low or behind someone is a way of
// coming along, waiting for a moment or listening is no staying, and "anyone
// waiting at the bottom" is somebody else: "I'm waiting here" is the hero.
const STAYS =
  /\b(?:(?:stay|stays|remain|remains|wait|waits|(?:i['’]?m|i\s+am)\s+(?:just\s+|still\s+)?(?:staying|remaining|waiting)|(?:is|are)\s+(?:staying|remaining))\s+(?:right\s+|back\s+)?(?:here|there|put|behind(?=\s*(?:[.,;!]|$|and\b|with\b|to\b|at\b|in\b|while\b))|back|outside|aboard|ashore|where\s+(?:i|we|they|he|she)\b|on\s+(?:the|deck|board|watch|guard)\b|(?:at|by|in|with)\s+(?!(?:[a-z'’]+\s+)?(?:shoulder|heels?|side|step|sight|reach|touch|guard|edge)\b)[a-z])|(?:hang|hangs)\s+back\b|(?:keep|keeps|stand|stands)\s+(?:watch|guard|lookout)\s+(?:here|there|at|by|on|over|outside|from)\b)/i;

export function staysBehind(acts: string): boolean {
  return says(acts, STAYS);
}

// Words that set the one who goes apart from the rest: going alone, and the
// others told to wait.
const APART =
  /\b(?:(?<!\b(?:leave|leaves|leaving|let|lets)\s+(?:[\w'’-]+\s+){1,5})alone|by\s+(?:myself|himself|herself|themselves|ourselves)|on\s+(?:my|his|her|their)\s+own|(?:scout|scouts|scouting)\s+(?:on\s+)?ahead|(?:slip|slips|sneak|sneaks|steal|steals)\s+(?:off|away)|(?:wait|stay)\s+(?:here|there|put|behind)|(?:leave|leaves|leaving)\s+(?:him|her|them|you|the\s+(?:others|rest))\b|(?:meet|find|join)\s+(?:you|them|the\s+(?:others|rest))\s+(?:back\s+)?(?:at|in|by|there|here|later|after)\b|(?:you|they|the\s+(?:others|rest))\s+(?:can\s+|should\s+|will\s+|all\s+)?(?:stay|stays|wait|waits|remain|remains)\b|while\s+(?:you|they|the\s+(?:others|rest))\b)/i;

function setsApart(acts: string, others: readonly Named[]): boolean {
  if (says(acts, APART)) {
    return true;
  }
  return others.some((other) => saysStays(acts, other));
}

// "Bram stays on the quay", said of him by the one who goes.
function saysStays(acts: string, other: Named): boolean {
  const first = other.name.trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{N}'’-]/gu, "") ?? "";
  return first.length >= 2 && says(acts, new RegExp(`\\b${first}(?:\\s+\\p{Lu}[\\p{L}'’-]*)?,?\\s+(?:stay|stays|wait|waits|remain|remains|is\\s+staying)\\b`, "iu"));
}

// Whether the players say in so many words that this hero stays: their own
// post, or another's by name. Then a "we" beside it is those who go: "a seat
// for me and Toll, and we climb aboard" took along the friend who had written
// "I'm staying here", and whose place the reader had right each time (live
// session, 2027-01-02). Staying in front or with the group is coming along,
// and so is a post of their own that says the group goes (`together`).
const STAYS_IN_STEP = /\b(?:in\s+(?:front|line|formation|the\s+(?:front|rear|back|middle|lead))|with\s+(?:you|us|them|the\s+(?:others|group|rest|party)))\b/i;
export function saidToStay(lines: readonly PostLine[], hero: Named, together: RegExp): boolean {
  const own = ownActs(lines, hero.id);
  if (together.test(own) || STAYS_IN_STEP.test(own)) {
    return false;
  }
  return staysBehind(own) || lines.some((line) => line.id !== hero.id && saysStays(spokenAside(line.text), hero));
}

// A hero whose own post comes along with one who goes is nobody left behind,
// whatever another's post says of them. Looking after someone, or following
// with the eyes, is no coming along.
function comesAlong(acts: string, goers: readonly Named[], others: readonly string[] = ["him", "her", "them"]): boolean {
  const names = goers.map((goer) => goer.name.trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{N}'’-]/gu, "") ?? "").filter((name) => name.length >= 2);
  const whom = `(?:${[...others, ...names].join("|")})(?![\\p{L}'’-])`;
  if (!names.length) {
    return false;
  }
  return says(acts, new RegExp(`\\b(?:(?:follow|follows|following)\\s+(?:on\\s+)?(?:behind\\s+|after\\s+)?${whom}|(?:come|comes|go|goes|walk|walks)\\s+(?:(?:along\\s+)?with\\s+${whom}|(?:too|along)\\b)|(?:go|goes|down|up|on|in|out)\\s+after\\s+${whom}|(?:catch|catches)\\s+up\\s+(?:with|to)\\s+${whom})`, "iu"));
}

// A word of setting off with the place right after it, up to where the place's
// name ends: "I head back to the temple", "make for the docks".
const DESTINATION =
  /\b(?:go|goes|walk|walks|head|heads|slip|slips|sneak|sneaks|creep|creeps|run|runs|ride|rides|row|rows|sail|sails|swim|swims|cross|crosses|return|returns|hurry|hurries|dash|dashes|rush|rushes|march|marches|travel|travels|come|comes|make|makes|set\s+(?:off|out)|sets\s+(?:off|out))\s+(?:(?:back|off|out|over|down|up|across|straight|on|round|around|away|quietly|alone|instead)\s+){0,2}(?:to|into|for|toward|towards)\s+((?:(?:the|a|an|my|our|his|her|their|old|[a-z'’-]+)\s+){0,4}?[\p{L}'’-]{3,})(?=\s*(?:[.,;:!?()]|$|\b(?:to|and|with|while|for|where|before|after|by|in|at|on|so|then|but|until|from|as|because)\b))/giu;
// Words that say a way or a moment and no place, beside the article.
const NO_PLACE = new Set(
  "a an the my our his her their it its to into onto toward towards through past beyond up down out of in on at back off away over across along after behind around further farther forward onward ahead outside inside home here there somewhere nearby few step steps pace paces way others them him us me you door doors doorway gate gateway arch archway threshold stair stairs staircase ladder window hatch opening gap exit entrance see look find ask get help check talk work sleep bed rest breath moment while good sure least listen keep make take old hear watch read".split(" "),
);

// The places a post's acts set off for, each as its telling words.
function destinations(acts: string): string[][] {
  return acts
    .split("\n")
    .flatMap((line) => [...line.matchAll(DESTINATION)].map((found) => found[1].toLowerCase().split(/\s+/).filter((word) => !NO_PLACE.has(word))))
    .filter((place) => place.length > 0);
}

const among = (party: readonly Named[], ids: readonly string[]) => party.filter((sheet) => ids.includes(sheet.id));
const ownActs = (lines: readonly PostLine[], id: string) => spokenAside(lines.filter((line) => line.id === id).map((line) => line.text).join("\n"));

// Two heroes whose posts set off for places with no word in common.
function goTwoWays(lines: readonly PostLine[], one: string, other: string): boolean {
  const [here, there] = [destinations(ownActs(lines, one)), destinations(ownActs(lines, other))];
  return here.length > 0 && there.length > 0 && here.every((place) => there.every((second) => !place.some((word) => second.includes(word))));
}

// Whether any post of this turn speaks of a parting: a hero who stays while
// another goes, one who goes apart from the rest, or two bound for different
// places. Without one the reader is not asked and nobody is left behind.
export function partingSpoken(lines: readonly PostLine[], party: readonly Named[]): boolean {
  const posts = party.map((sheet) => ({ sheet, acts: ownActs(lines, sheet.id) })).filter((post) => post.acts.trim());
  // A post nobody in the scene is known to have written still speaks.
  const stray = spokenAside(lines.filter((line) => !party.some((sheet) => sheet.id === line.id)).map((line) => line.text).join("\n"));
  const all = [...posts.map((post) => post.acts), stray];
  return (
    posts.some((post) => staysBehind(post.acts) && all.some((acts) => GOES.test(acts) && (acts !== post.acts || setsApart(acts, party)))) ||
    posts.some((post) => GOES.test(post.acts) && setsApart(post.acts, party.filter((sheet) => sheet.id !== post.sheet.id))) ||
    posts.some((post, index) => posts.slice(index + 1).some((second) => goTwoWays(lines, post.sheet.id, second.sheet.id)))
  );
}

// Whether the players' words leave this hero where they are while `goers` go:
// their own post stays, or a goer's goes apart from the rest and theirs does
// not come along.
export function leftBehind(lines: readonly PostLine[], party: readonly Named[], id: string, goers: readonly string[]): boolean {
  const own = ownActs(lines, id);
  return staysBehind(own) || (!comesAlong(own, among(party, goers)) && goers.some((goer) => setsApart(ownActs(lines, goer), party.filter((sheet) => sheet.id !== goer))));
}

// A line spoken to somebody who is none of the party, written with no marks
// round it: "Muriella, here are Lobb's pages: you read the notation".
function saidToAnother(quote: string, party: readonly Named[]): boolean {
  const called = quote.trim().match(/^(\p{Lu}[\p{L}'’-]+)(?:\s+\p{Lu}[\p{L}'’-]+)?,\s+(?!I\b)/u)?.[1].toLowerCase();
  return Boolean(called) && /\byou(?:r|rs|rself)?\b/i.test(quote) && !party.some((sheet) => sheet.name.toLowerCase().split(/\s+/).includes(called ?? ""));
}

// Whether the reader's words for a hero who stays are none: only spoken to
// somebody, or set against a post of their own that comes along.
export function staysAlong(lines: readonly PostLine[], party: readonly Named[], id: string, goers: readonly string[], quote: string): boolean {
  return saidToAnother(quote, party) || comesAlong(ownActs(lines, id), among(party, goers));
}

// Whether one of those who go is on the way to this hero, by name: "I take my
// candle east up the spring run and catch up with Fen" was read as leaving
// Fen behind (the same run). A hero whose own post stays is left all the same.
export function goneAfter(lines: readonly PostLine[], party: readonly Named[], id: string, goers: readonly string[]): boolean {
  return !staysBehind(ownActs(lines, id)) && goers.some((goer) => comesAlong(ownActs(lines, goer), among(party, [id]), []));
}
