import { sceneRough, sceneTheme, type RoomSize } from "@/lib/battlemap/generate";
import { replyJsonObject } from "@/lib/reply-json-logic";
import { textKey, words } from "@/lib/language/text-logic";
import type { FarGroup, FoeGroup } from "@/lib/dm/foes-farther-logic";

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
// The same question reads how the fight opens: how far off the enemies are,
// who is still unseen, who was sprung on, and whether it is fought under a
// roof or the sky. A player who drew on a camp from 120 feet away, out on the
// heath, had the fight open twenty feet off in a closed room, the sneak
// forgotten (player report, 2026-12-31): each was a field the narrator had to
// remember, and it left them out.
//
// Pure: the people and the words in, the question and its reading out. The
// call is src/lib/dm/fight-placement.ts.

// "door": in the order, and through a door on their own turn. "cut_off": not at
// the fight. "outside": out in the open with the enemies, the others indoors.
export type Apart = "door" | "cut_off" | "outside";

// `hero`: a character who fights. The rest are the people beside them.
export type Placeable = { id: string; name: string; aliases?: readonly string[]; hero: boolean };

export type Placement = { door: string[]; cutOff: string[]; outside: string[] };

// How far somebody on their own is from the nearest of the others and from the
// nearest enemy, in feet; null for what the words do not give.
export type OwnPlace = { who: string; others: number | null; foes: number | null };

// How the words have the fight open. `farther` and `unseen` are heroes, by id.
export type Opening = {
  feet: number | null;
  farther: Array<{ who: string; feet: number }>;
  // Whoever stands on their own, away from the rest of the party: a hero, or
  // somebody beside them, who used to open next to a hero whatever was told.
  onTheirOwn: OwnPlace[];
  // A second group of enemies, well behind the nearest ones.
  foesFarther: FarGroup[];
  unseen: string[];
  // Heroes who had hidden and whom the enemies have noticed since.
  noticed: string[];
  // The enemies of the fight as the words count them, for a roster that leaves
  // some out (foes-farther-logic.ts foesLeftOut).
  foeGroups: FoeGroup[];
  // Every hero at the fight is unseen: the party is the ambush.
  allUnseen: boolean;
  // Enemies who lay hidden spring on them.
  sprungOn: boolean;
  // How well the enemies can be seen, when the words say: a fire they sit at, a
  // moon over them.
  light: "bright" | "dim" | "dark" | null;
  // A place the words make cramped or vast.
  room: RoomSize | null;
  // The ground it is fought on when that is not the place's own (an ambience
  // bed id, battlemap/generate.ts sceneTheme).
  scene: string | null;
};

export type PlacementScene = {
  people: readonly Placeable[];
  place: string;
  layout: string;
  // The party is inside a building and the enemies outside it.
  building: boolean;
  // The place's own ground (its ambience bed), when it has one.
  bed?: string | null;
  // The story so far, oldest first, each line under who said it.
  story: readonly string[];
  // Heroes with a hide from just before the fight still to their name, by id.
  hiding?: readonly string[];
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

// The question's second half. "unseen" says that trying is not enough: a hero
// who crept up and was pointed at was read as hidden until it did.
const OPENING_LINES = [
  "Say also how the fight opens:",
  `- "to_others": for every listed character, how many feet from them to the nearest other listed character, by the words or your best guess: 5 when they are together.`,
  `- "on_their_own": everyone whose "to_others" is 30 or more, such as one hidden beside the enemies' boat while the others are up the road, or one alone on the far side of a square: "from_others" is that same number, and "from_enemies" how many feet from the nearest enemy, null when the words do not say. Usually [].`,
  `- "distance": how many feet lie between the enemies and whichever character is nearest them, at the moment the first blow or shot comes. Only when the words say it: a number (turn metres into feet), or arm's length or a hand-to-hand blow already landing (5), two paces (10), across a room (30). A later distance replaces an earlier one. Nobody in "on_their_own" counts for it. Otherwise null.`,
  `- "farther": characters who stand much farther from the enemies than the nearest one does, such as an archer on a roof while the others are face to face with them, each with their own feet. Nobody already in "on_their_own". Usually [].`,
  `- "enemy_groups": every group on the enemies' side here, near or far, each once, those who attack and those who hold back, watch or stay where they are. Enemies who stand far from the others, such as guards still out in a boat while the rest are on the dock, are a group of their own. For each: "who" they are in the story's words, "count" how many of them, null when the words give no number, and "feet" from them to the nearest listed character, by the words or your best guess. Not the dead, and not those who have left.`,
  `- "unseen": for every listed character, the words that have them hidden, sneaking or lying in wait at this moment with no enemy aware of them; words about all of them count for each. null for everybody in plain sight, and trying is not enough: null too for whoever a later line has spotted, looked at, pointed at, spoken to or stepping out.`,
  `- "ambush": the words with which enemies who were hidden from the characters spring on them by surprise. null when the characters saw them coming, or they simply arrive or break in.`,
  `- "light": what the words say the enemies can be seen by, with those words as its quote. Its level is "bright" (daylight, or a fire, lamp or torch beside them), "dim" (the moon, stars, dusk or a far glow), "dark" (nothing: the words call it pitch dark or say nobody can see them). null when the words give no light.`,
  `- "ground": what the fight is fought on: "indoors" (a room, a hall, a barn, a cellar under a house), "underground" (a cave, a mine, a crypt, a dungeon), or "outdoors" (anywhere under the sky, also a deck, a garden, a street, or beside or in the yard of a building).`,
  `- "land": outdoors, the nearest of "street", "field", "forest", "swamp", "shore", "mountain", "snow", "desert", "ruins"; otherwise null.`,
  `- "size": "small" when the words make the place of the fight cramped (a closet, a cell, one room of a cottage, a narrow tunnel, an alley), "large" when they make it vast (a great hall, a cathedral, a warehouse, a huge cavern); otherwise null.`,
];
const OPENING_JSON = '"to_others":{"the name of each listed character":5},"on_their_own":[{"name":"","from_others":80,"from_enemies":10,"quote":""}],"distance":{"feet":30,"quote":"the exact words from the story"},"farther":[{"name":"","feet":100,"quote":""}],"enemy_groups":[{"who":"","count":2,"feet":30,"quote":""}],"unseen":{"the name of each listed character":"the exact words, or null"},"ambush":{"quote":""},"light":{"level":"dim","quote":""},"ground":"outdoors","land":"field","size":null';

// Asked only of those with a hide still standing: the Stealth a hero crept up on
// had them open the fight hidden after they had walked into the light and
// spoken to the guards (player report, discussion 1819). Everybody is answered
// for, because a list left out two of three who walked up together.
const noticedLine = (names: readonly string[]) =>
  `- "noticed": ${names.join(", ")} hid or crept a moment ago. For each of them, the words by which the enemies have noticed them since: they stepped out, showed themselves, called or talked to the enemies, or an enemy saw them or looked at them, alone or together with the others. null for one who is still hidden.`;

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
// "where" is read by nobody: it has the model place every character before it
// says who is apart. Asked for the list alone, a small model answered [] with
// two heroes behind a shut door in the story's own words, every time.
//
// "cut_off" comes first and says what a lock is: after "a door they can open"
// a small model read a barred cell as one of those.
function system(building: boolean, hiding: readonly string[] = []): string {
  return [
    `${PLACEMENT_PROMPT_START}, in any language, and say which of the listed characters are not where the fight is. You never judge the story or the rules.`,
    "The last lines say where the enemies come in and whom they attack: that is where the fight is. A character is apart only when the words put them somewhere else at this moment:",
    '- "cut_off": they cannot get to the fight by themselves. They are locked in, or behind a door that is barred, bolted or locked against them, a wall, bars or a fallen tunnel; or they are too far away to reach it within half a minute; or they are elsewhere and know nothing of it.',
    `${building ? OUTSIDE_LINE : ""}- "door": close by, in the next room, above, below or just outside, behind a door, hatch or lid that is only closed: nothing in the story locks or bars it, and they can open it themselves.`,
    "Not apart: anyone in the same room or on the same ground, even hidden, hurt, tied up, asleep or at the back; anyone a curtain, a tent flap, an open doorway, open stairs or a few steps away; anyone beside a character who is in the fight; anyone who was apart and has come back since; anyone who only talks of going. A closed or locked door that nobody in the list is behind leaves nobody apart. A character the words do not place is with the others. When in doubt, not apart.",
    ...OPENING_LINES,
    ...(hiding.length ? [noticedLine(hiding)] : []),
    `Reply with JSON only, no other words: {"where":{"the name of each listed character":"where the words last put them, in at most eight words"},"apart":[{"name":"a listed character","how":"door"${building ? ', "outside"' : ""} or "cut_off","quote":"the exact words from the story that put them there"}],${OPENING_JSON}${hiding.length ? ',"noticed":{"the name of each who hid":"the exact words, or null"}' : ""}}. Every quote is copied from the story. When nobody is apart, "apart" is [].`,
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
    { role: "system", content: system(scene.building, scene.people.filter((person) => scene.hiding?.includes(person.id)).map((person) => person.name)) },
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

const LEAST_FEET = 5;
const MOST_FEET = 600;
// Nearer to the rest than this and nobody stands farther off: a few steps
// behind the others is where a party stands anyway.
const MUCH_FARTHER = 30;
// Somebody the words have away from the others with no number to it.
const AWAY_FEET = 50;
// Groups of enemies read: a board holds few.
const MOST_GROUPS = 6;
// A count past this is an army, and no roster.
const MOST_TOLD = 20;

function feetOf(value: unknown): number | null {
  const feet = Number(value);
  return value !== null && Number.isFinite(feet) && feet >= LEAST_FEET ? Math.min(Math.round(feet), MOST_FEET) : null;
}

const lightOf = (level: unknown) => (level === "bright" || level === "dim" || level === "dark" ? level : null);

// Land whose board is unlike open ground, by the scene it is drawn as.
const LANDS: Record<string, string> = { forest: "forest", swamp: "swamp", shore: "coast", mountain: "mountain", snow: "tundra", desert: "desert", ruins: "ruins" };

// The scene the fight is on, when it is not the place's own ground. Only a
// plain difference counts, because a scene named drops what the place's own
// layout put on its board: a roof where the place has the sky, the sky where it
// has a roof, or country the place's open ground does not show. A room and a
// cave are near enough each other.
function sceneOf(ground: unknown, land: unknown, bed: string | null, building: boolean): string | null {
  const theme = bed ? sceneTheme(bed) : null;
  const roofed = theme === "interior" || theme === "cave";
  const country = typeof land === "string" ? (LANDS[textKey(land)] ?? null) : null;
  if (ground === "outdoors") {
    return roofed && !building ? (country ?? "plains") : roofed || !bed || (theme === "field" && !sceneRough(bed)) ? country : null;
  }
  // In a building with the enemies outside, the board is the ground outside.
  if (building || roofed) {
    return null;
  }
  return ground === "indoors" ? "tavern_quiet" : ground === "underground" ? "dungeon" : null;
}

// How the reply has the fight open, of the heroes `placement` leaves at it.
export function readOpening(reply: string, scene: Pick<PlacementScene, "people" | "story" | "building" | "bed" | "hiding">, placement: Placement): Opening {
  const said = (replyJsonObject(reply) ?? {}) as Record<string, unknown>;
  const elsewhere = new Set([...placement.door, ...placement.cutOff]);
  const here = scene.people.filter((person) => person.hero && !elsewhere.has(person.id));
  const quoted = (entry: unknown) => {
    const quote = typeof entry === "string" ? entry : (entry as { quote?: unknown } | null)?.quote;
    return typeof quote === "string" && saidInStory(quote, scene.story);
  };
  const beside = scene.people.filter((person) => !person.hero && !elsewhere.has(person.id));
  // The people a list names, each once, with the words for it.
  const named = (list: unknown, among: readonly Placeable[]) => {
    const found = new Map<string, Record<string, unknown>>();
    for (const entry of Array.isArray(list) ? list : []) {
      const { name } = (entry ?? {}) as { name?: unknown };
      const person = typeof name === "string" && quoted(entry) ? personNamed(scene.people, name) : undefined;
      if (person && among.includes(person) && !found.has(person.id)) {
        found.set(person.id, entry as Record<string, unknown>);
      }
    }
    return [...found];
  };
  const heroes = (list: unknown) => named(list, here);
  let feet = quoted(said.distance) ? feetOf((said.distance as { feet?: unknown }).feet) : null;
  let farther = heroes(said.farther).flatMap(([who, entry]) => {
    const own = feetOf(entry.feet);
    return own === null ? [] : [{ who, feet: own }];
  });
  // A hero on their own well behind the rest is the archer on the roof.
  for (const [who, entry] of heroes(said.on_their_own)) {
    const own = feetOf(entry.from_enemies);
    if (own !== null && own >= (feet ?? LEAST_FEET) + MUCH_FARTHER && !farther.some((each) => each.who === who)) {
      farther.push({ who, feet: own });
    }
  }
  // One both apart and farther back is farther back. Somebody beside the party
  // is never counted among the heroes, so theirs is a place of their own.
  let onTheirOwn = named(said.on_their_own, [...here, ...beside])
    .map(([who, entry]): OwnPlace => ({ who, others: feetOf(entry.from_others) ?? AWAY_FEET, foes: feetOf(entry.from_enemies) }))
    .filter((each) => Number(each.others) >= MUCH_FARTHER && !farther.some((one) => one.who === each.who));
  const alone = (who: string) => onTheirOwn.some((each) => each.who === who);
  onTheirOwn.push(...named(said.farther, beside).flatMap(([who, entry]): OwnPlace[] => (feetOf(entry.feet) === null || alone(who) ? [] : [{ who, others: null, foes: feetOf(entry.feet) }])));
  // Away from the others takes others to be away from.
  if (here.every((hero) => alone(hero.id) || farther.some((each) => each.who === hero.id))) {
    const kept = here.find((hero) => alone(hero.id));
    onTheirOwn = onTheirOwn.filter((each) => each.who !== kept?.id);
  }
  const together = here.filter((hero) => !alone(hero.id));
  // The distance told was that of the one beside the enemies, when the party
  // is too far from them for it to be the party's too.
  if (onTheirOwn.some((each) => each.foes === feet && Number(each.others) - Number(each.foes) > Number(feet))) {
    feet = null;
  }
  if (farther.length === together.length) {
    // Everybody far off is nobody farther: the nearest of them is the distance.
    feet ??= farther.length ? Math.min(...farther.map((each) => each.feet)) : null;
  } else if (farther.some((each) => each.feet === feet)) {
    // The one distance the words give was the archer's own.
    feet = null;
  }
  const muchFarther = (each: { feet: number }) => each.feet >= (feet ?? LEAST_FEET) + MUCH_FARTHER;
  farther = farther.filter(muchFarther);
  const groups = (Array.isArray(said.enemy_groups) ? said.enemy_groups : []).flatMap((entry) => {
    const { who, count, feet: off } = (entry ?? {}) as { who?: unknown; count?: unknown; feet?: unknown };
    const many = Number(count);
    return typeof who === "string" && who.trim() && quoted(entry) ? [{ who: who.trim().slice(0, 80), count: Number.isInteger(many) && many > 0 && many <= MOST_TOLD ? many : null, feet: feetOf(off) }] : [];
  }).slice(0, MOST_GROUPS);
  // Enemies the words have well behind the nearest ones. Which of the fight's
  // creatures they are is settled once those are known (foes-farther-logic.ts).
  const nearest = feet ?? Math.min(...groups.flatMap((group) => group.feet ?? []));
  const foesFarther = groups.flatMap(({ who, count, feet: off }): FarGroup[] => (off !== null && off >= nearest + MUCH_FARTHER ? [{ who, feet: off, ...(count ? { count } : {}) }] : []));
  // Enemies who spring on the party have seen it.
  const sprungOn = quoted(said.ambush);
  // Answered for everyone by name, with the words for it or null.
  const byName = (field: unknown) => heroes(field && typeof field === "object" ? Object.entries(field).map(([name, quote]) => ({ name, quote })) : []).map(([who]) => who);
  const noticed = byName(said.noticed).filter((who) => scene.hiding?.includes(who));
  const unseen = sprungOn ? [] : byName(said.unseen).filter((who) => !noticed.includes(who));
  return {
    feet,
    farther: farther.length < together.length ? farther : [],
    onTheirOwn: onTheirOwn.filter((each) => each.others !== null || muchFarther({ feet: each.foes as number })),
    foesFarther,
    unseen,
    noticed,
    foeGroups: groups.flatMap(({ who, count }): FoeGroup[] => (count ? [{ who, count }] : [])),
    allUnseen: unseen.length > 0 && unseen.length === here.length,
    sprungOn,
    light: quoted(said.light) ? lightOf((said.light as { level?: unknown }).level) : null,
    scene: sceneOf(said.ground, said.land, scene.bed ?? null, scene.building),
    room: said.size === "small" || said.size === "large" ? said.size : null,
  };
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

// Who lay in wait, from the call and the words. A side the call names is the
// narrator's own to say: enemies it has just thought of are in no line yet.
// But a party with one of it hidden and the others in plain sight is no ambush,
// and enemies the words already have so many feet off, springing from nowhere,
// lay in wait for nobody: the call said they did in five openings of forty-nine,
// and each time the party would have lost its first turn to it.
function ambushOf(args: Args, opening: Opening): "enemies" | "party" | null {
  const told = args.ambush === "enemies" || args.ambush === "party" ? args.ambush : null;
  if (told === "enemies" && args.surprised === undefined && !opening.sprungOn && opening.feet !== null) {
    return null;
  }
  // Surprised by somebody who sprang out of nowhere: who notices them in time
  // is rolled, hero by hero (encounter-tools.ts handleStartEncounter).
  if (args.surprised === "party" && opening.sprungOn) {
    return "enemies";
  }
  if (args.surprised === "enemies" || args.surprised === "party" || told === "enemies") {
    return told;
  }
  if (!told && opening.sprungOn) {
    return "enemies";
  }
  return opening.allUnseen ? "party" : opening.unseen.length ? null : told;
}

// The call with what was read, in the fields a person or an agent program
// fills in, so every door into a fight places people by the same rules. What
// the call says itself stands. `unseen`, `farther`, `foesFarther`, `foeLight` and `room` are the app's own
// (encounter-tools.ts startArgsSchema): nobody is asked for them.
export function withPlacement(args: Args, placement: Placement, opening: Opening | null = null): Args {
  const building = buildingOf(args);
  const placed = saysWhoIsApart(args)
    ? args
    : {
        ...args,
        ...(placement.cutOff.length ? { absent: placement.cutOff } : {}),
        ...(placement.door.length ? { behindDoor: placement.door } : {}),
        ...(building && placement.outside.length ? { building: { ...building, outside: placement.outside } } : {}),
      };
  if (!opening) {
    return placed;
  }
  const { ambush: told, ...rest } = placed;
  const ambush = ambushOf(args, opening);
  const away = new Set([...names(placed.absent), ...names(placed.behindDoor)].map(textKey));
  const there = (who: string) => !away.has(textKey(who));
  const unseen = ambush === "enemies" || args.surprised === "party" ? [] : opening.unseen.filter(there);
  const farther = opening.farther.filter((each) => there(each.who));
  const onTheirOwn = opening.onTheirOwn.filter((each) => there(each.who));
  return {
    ...rest,
    ...(ambush ? { ambush } : told !== undefined && told !== "party" && told !== "enemies" ? { ambush: told } : {}),
    ...(unseen.length ? { unseen } : {}),
    ...(opening.noticed.length ? { noticed: opening.noticed } : {}),
    ...(opening.foeGroups.length ? { foeGroups: opening.foeGroups } : {}),
    ...(feetOf(args.distanceFeet) === null && opening.feet !== null ? { distanceFeet: opening.feet } : {}),
    ...(farther.length ? { farther } : {}),
    ...(onTheirOwn.length ? { onTheirOwn } : {}),
    ...(opening.foesFarther.length ? { foesFarther: opening.foesFarther } : {}),
    ...(opening.light ? { foeLight: opening.light } : {}),
    ...(opening.room ? { room: opening.room } : {}),
    ...(typeof args.scene !== "string" && opening.scene ? { scene: opening.scene } : {}),
  };
}
