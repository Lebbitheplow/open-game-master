import { replyJsonObject } from "@/lib/reply-json-logic";
import { textKey, words } from "@/lib/language/text-logic";

// Where everyone stands as a fight opens, read by the app.
//
// The narrator used to say it itself, in start_encounter's `absent`,
// `behindDoor` and the building's `outside`: three fields among a dozen, and a
// rule to check the story before every call. About 270 tokens of a prompt with
// none to spare, on every call of every turn, and a hero the story had under a
// trapdoor was still fielded in the room in one live fight of three (PR 1788).
// So the narrator says who the enemies are, and the app asks one short
// question of its own as the fight opens: of these people, who do the last
// passages put somewhere else?
//
// Only those the words set apart are answered for, each with the words that do
// it, so the usual answer is an empty list. Whoever is not named, or is named
// with words nobody wrote, is in the fight: a hero wrongly kept out cannot act
// at all, one wrongly let in only stands a few steps too near.
//
// Pure: the people and the words in, the question and its reading out. The
// call is src/lib/dm/fight-placement.ts.

// "door": in the order, and through a door on their own turn. "cut_off": not at
// the fight. "outside": out in the open with the enemies, the others indoors.
export type Apart = "door" | "cut_off" | "outside";

// `hero`: a character who fights. The rest are the people beside them.
export type Placeable = { id: string; name: string; aliases?: readonly string[]; hero: boolean };

export type Placement = { door: string[]; cutOff: string[]; outside: string[] };

export type PlacementScene = {
  people: readonly Placeable[];
  place: string;
  layout: string;
  // The party is inside a building and the enemies outside it.
  building: boolean;
  // The story so far, oldest first, each line under who said it.
  story: readonly string[];
};

// How much story the question carries: enough to hold the passage somebody
// went down a ladder in, a few exchanges back, and short enough that a slow
// local server reads it in a moment. The newest words are kept.
export const STORY_CHARS = 5_000;
const LINE_CHARS = 1_600;
const LAYOUT_CHARS = 400;

// The newest lines that fit, oldest first. A long passage keeps its end, which
// is where it leaves everyone standing.
export function storyThatFits(lines: readonly string[], room = STORY_CHARS): string[] {
  const kept: string[] = [];
  let left = room;
  for (const line of [...lines].reverse()) {
    const short = line.length > LINE_CHARS ? `… ${line.slice(-LINE_CHARS)}` : line;
    if (short.length > left) {
      break;
    }
    kept.unshift(short);
    left -= short.length;
  }
  return kept;
}

const OUTSIDE_LINE =
  '- "outside": the others are inside a building with the enemies outside it, and this character is out there with the enemies.\n';

// The question's first words: how a scripted model (scripts/lib/enforce-
// narrator.mjs) and the scorer tell it from every other read.
export const PLACEMENT_PROMPT_START = "A fight is breaking out in a tabletop game. You read the end of the story";

// The enemies and the narrator's summary of the fight are left out. With them
// the read followed the summary over the story: "the bandits break in on Avery
// in the cellar", a slip, and the hero who was upstairs with Avery was kept
// from the fight (live comparison, 2026-12-31: 34 of 40 openings right with
// them, 13 of 14 without). It also lets the question go out before the call is
// written to its end (fight-placement.ts startPlacing).
//
// "cut_off" comes first and says what a lock is: after "a door they can open"
// a small model read a barred cell as one of those.
function system(building: boolean): string {
  return [
    `${PLACEMENT_PROMPT_START}, in any language, and say which of the listed characters are not where the fight is. You never judge the story or the rules.`,
    "The last lines say where the enemies come in and whom they attack: that is where the fight is. A character is apart only when the words put them somewhere else at this moment:",
    '- "cut_off": they cannot get to the fight by themselves. They are locked in, or behind a door that is barred, bolted or locked against them, a wall, bars or a fallen tunnel; or they are too far away to reach it within half a minute; or they are elsewhere and know nothing of it.',
    `${building ? OUTSIDE_LINE : ""}- "door": close by, in the next room, above, below or just outside, behind a door, hatch or lid that is only closed: nothing in the story locks or bars it, and they can open it themselves.`,
    "Not apart: anyone in the same room or on the same ground, even hidden, hurt, tied up, asleep or at the back; anyone an open doorway, open stairs or a few steps away; anyone who was apart and has come back since; anyone who only talks of going. A closed or locked door that nobody in the list is behind leaves nobody apart. A character the words do not place is with the others. When in doubt, not apart.",
    `Reply with JSON only: {"apart":[{"name":"a listed character","how":"door"${building ? ', "outside"' : ""} or "cut_off","quote":"the exact words from the story that put them there"}]}. When nobody is apart: {"apart":[]}.`,
  ].join("\n");
}

export function placementQuestion(scene: PlacementScene): { role: "system" | "user"; content: string }[] {
  const layout = scene.layout.trim().slice(0, LAYOUT_CHARS);
  const user = [
    `The characters: ${scene.people.map((person) => person.name).join(", ")}`,
    scene.place ? `They are at: ${scene.place}${layout ? `. ${layout}` : ""}` : "",
    `The story, oldest first:\n${storyThatFits(scene.story).join("\n\n")}`,
  ]
    .filter(Boolean)
    .join("\n");
  return [
    { role: "system", content: system(scene.building) },
    { role: "user", content: user },
  ];
}

// Whether the story has these words. A small model drops an article or closes
// a cut sentence, so most of a longer quote in one line is enough; a quote of
// its own making is not.
const MOST = 0.8;
const ENOUGH_WORDS = 4;

export function saidInStory(quote: string, story: readonly string[]): boolean {
  const key = textKey(quote);
  if (key.length < 3) {
    return false;
  }
  if (story.some((line) => textKey(line).includes(key))) {
    return true;
  }
  const asked = words(quote).map(textKey).filter(Boolean);
  return (
    asked.length >= ENOUGH_WORDS &&
    story.some((line) => {
      const has = new Set(words(line).map(textKey));
      return asked.filter((word) => has.has(word)).length / asked.length >= MOST;
    })
  );
}

function personNamed(people: readonly Placeable[], name: string): Placeable | undefined {
  const key = textKey(name);
  const whole = people.filter((person) => [person.name, ...(person.aliases ?? [])].some((each) => textKey(each) === key));
  const found = whole.length ? whole : people.filter((person) => words(person.name).some((word) => textKey(word) === key));
  return key && found.length === 1 ? found[0] : undefined;
}

// Whether a reply answers the question at all, for the one more ask
// (reader-call.ts).
export function answersPlacement(reply: string): boolean {
  return Array.isArray((replyJsonObject(reply) as { apart?: unknown } | null)?.apart);
}

// What the reply says of who is apart, or null when it says nothing usable.
// Nobody is apart from a fight no hero is at: a reading with every hero away or
// behind a door has mistaken where the fight is, and is dropped whole.
export function readPlacement(reply: string, scene: Pick<PlacementScene, "people" | "story" | "building">): Placement | null {
  const listed = (replyJsonObject(reply) as { apart?: unknown } | null)?.apart;
  if (!Array.isArray(listed)) {
    return null;
  }
  const how = new Map<string, Apart>();
  for (const entry of listed) {
    const { name, how: said, quote } = (entry ?? {}) as { name?: unknown; how?: unknown; quote?: unknown };
    const person = typeof name === "string" ? personNamed(scene.people, name) : undefined;
    const kind = said === "door" || said === "cut_off" || (said === "outside" && scene.building) ? said : null;
    if (person && kind && !how.has(person.id) && typeof quote === "string" && saidInStory(quote, scene.story)) {
      how.set(person.id, kind);
    }
  }
  const ids = (kind: Apart) => [...how].filter(([, each]) => each === kind).map(([id]) => id);
  const heroes = scene.people.filter((person) => person.hero);
  if (!heroes.some((hero) => !how.has(hero.id) || how.get(hero.id) === "outside")) {
    return { door: [], cutOff: [], outside: [] };
  }
  // Somebody has to be in the building the enemies are outside of.
  const indoors = heroes.some((hero) => !how.has(hero.id) || how.get(hero.id) === "door");
  return { door: ids("door"), cutOff: ids("cut_off"), outside: indoors ? ids("outside") : [] };
}

type Args = Record<string, unknown>;

const names = (value: unknown): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((each): each is string => typeof each === "string") : []).filter((each) => each.trim());
const buildingOf = (args: Args): Args | null => (args.building && typeof args.building === "object" && !Array.isArray(args.building) ? (args.building as Args) : null);

// Whether the call already says where somebody is: a narrator that names them
// unasked, or an older one that still has the fields, is taken at its word.
export function saysWhoIsApart(args: Args): boolean {
  return names(args.absent).length > 0 || names(args.behindDoor).length > 0 || names(buildingOf(args)?.outside).length > 0;
}

export function isInBuilding(args: Args): boolean {
  return buildingOf(args) !== null;
}

// The enemies and the opening line of a call, in a few words: which people it
// speaks of (party-npcs-fight.ts npcsBesideParty). Weak callers send
// one enemy flat, and a prepared fight is only its name.
export function foesOf(args: Args): string {
  const listed = Array.isArray(args.enemies) ? args.enemies : [args];
  const foes = listed.flatMap((entry) => {
    const { name, monster, count } = (entry && typeof entry === "object" ? entry : { monster: entry }) as Args;
    const called = [name, monster].find((each): each is string => typeof each === "string" && each.trim() !== "");
    return called ? [Number(count) > 1 ? `${called} x${Number(count)}` : called] : [];
  });
  const summary = typeof args.summary === "string" ? args.summary.trim() : "";
  return [foes.join(", "), summary].filter(Boolean).join(". ").slice(0, 300);
}

// The names a call fields as foes: whoever is one of them is nobody's to place.
export function foeNames(args: Args): Set<string> {
  const listed = Array.isArray(args.enemies) ? args.enemies : [args];
  return new Set(listed.flatMap((entry) => (entry && typeof entry === "object" ? [(entry as Args).name, (entry as Args).monster] : [entry])).filter((each): each is string => typeof each === "string").map(textKey));
}

// The call with what was read, in the fields a person or an agent program
// fills in, so every door into a fight places people by the same rules.
export function withPlacement(args: Args, placement: Placement): Args {
  const building = buildingOf(args);
  return {
    ...args,
    ...(placement.cutOff.length ? { absent: placement.cutOff } : {}),
    ...(placement.door.length ? { behindDoor: placement.door } : {}),
    ...(building && placement.outside.length ? { building: { ...building, outside: placement.outside } } : {}),
  };
}
