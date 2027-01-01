// Where places lie to each other, read off the ways the party has gone (full
// epic run 2027-01-01, #35 and #36). The party rowed "south toward
// Threepenny", and from there "south toward Amberley Stair", the place it had
// come from: the direction of a voyage stood only in the note on the journey,
// and nothing kept it. Each way is kept with its bearing and its hours.
//
// The words of the note are English, read at an English table only; a
// direction move_party names is read at any.
//
// Pure and alias-free but for the folding of names.
import { textKey } from "../language/text-logic.ts";
import { PLACE_DIRECTIONS, type PlaceDirection, type PlaceDistance } from "../overworld/places.ts";

// A way gone: `direction` is where `to` lies as seen from `from`.
export type Way = { from: string; to: string; direction?: PlaceDirection; minutes: number };
export type Heading = { x: number; y: number };

const POINT: Readonly<Record<string, Heading>> = { north: { x: 0, y: 1 }, south: { x: 0, y: -1 }, east: { x: 1, y: 0 }, west: { x: -1, y: 0 } };
// "north-northeast", "south", "northwest up the trail"; not "from the south",
// "north of the isle" (where a place lies), nor the east quay and a west wind.
const HEADING =
  /(?<!\bfrom\s+(?:the\s+)?)\b((?:north|south|east|west)(?:[- ]?(?:north|south|east|west)){0,2})(?:wards?)?\b(?!\s+(?:of|gate|quay|side|wind|wall|door|bank|shore|coast|road|tower|wing|end|edge|shelf|pier)\b)/;

export function headingIn(reason: string): Heading | null {
  const said = HEADING.exec(reason)?.[1].match(/north|south|east|west/g);
  if (!said) {
    return null;
  }
  const sum = said.reduce((at, word) => ({ x: at.x + POINT[word].x, y: at.y + POINT[word].y }), { x: 0, y: 0 });
  const length = Math.hypot(sum.x, sum.y);
  return length ? { x: sum.x / length, y: sum.y / length } : null;
}

// The point of the compass a course comes out at, or null for one that went
// round: less than a third of it made good.
export function pointOf(course: Heading | null | undefined, minutes: number): PlaceDirection | null {
  if (!course || Math.hypot(course.x, course.y) < minutes / 3 || minutes <= 0) {
    return null;
  }
  const turn = Math.round((Math.atan2(course.x, course.y) / (2 * Math.PI)) * 8);
  return PLACE_DIRECTIONS[(turn + 8) % 8];
}

export function oppositeOf(direction: PlaceDirection): PlaceDirection {
  return PLACE_DIRECTIONS[(PLACE_DIRECTIONS.indexOf(direction) + 4) % 8];
}

// Whether a course runs the other way from where the place lies (135 degrees
// or more off it). A bend in the road is no contradiction.
export function runsAgainst(course: Heading, lies: PlaceDirection): boolean {
  const point = pointOf(course, 1);
  const apart = point ? Math.abs(PLACE_DIRECTIONS.indexOf(point) - PLACE_DIRECTIONS.indexOf(lies)) : 0;
  return Math.min(apart, 8 - apart) >= 3;
}

const bare = (name: string) => name.trim().replace(/^the\s+/i, "");

// The place of these a journey's note says it goes to: "toward Amberley
// Stair", "back to the Eastern Quay". The last one named.
export function goingTo(reason: string, names: readonly string[]): string | null {
  let found: { name: string; at: number } | null = null;
  for (const name of [...names].sort((a, b) => a.length - b.length)) {
    const words = bare(name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = words ? new RegExp(`\\b(?:to|toward|towards|for|reach|reaches|reaching|into)\\s+(?:the\\s+)?${words}(?![\\p{L}\\p{N}'’])`, "giu") : null;
    for (const match of pattern ? reason.matchAll(pattern) : []) {
      if (!found || match.index >= found.at) {
        found = { name, at: match.index };
      }
    }
  }
  return found?.name ?? null;
}

// A way out and home again in one call, which ends where it began.
export function roundTrip(reason: string): boolean {
  return /\b(?:and\s+(?:then\s+)?(?:back|home|return)|there\s+and\s+back|out\s+and\s+back|round|around|circles?|circling|loop|lap|circuit|patrols?|patrolling|searching|scouting)\b/i.test(reason);
}

export function goesBack(reason: string): boolean {
  return /\b(?:back|returns?|returning|home|homeward)\b/i.test(reason) && !roundTrip(reason);
}

export function distanceOf(minutes: number): PlaceDistance {
  return minutes < 60 ? "nearby" : minutes <= 4 * 60 ? "a few hours" : minutes <= 7 * 60 ? "half a day" : minutes <= 24 * 60 ? "a day" : "several days";
}

export const WAYS_MAX = 60;

// The ways with this one in it. A pair walked before keeps the bearing it was
// first told with, whichever way round it is gone this time, and takes the
// newest hours.
export function withWay(ways: readonly Way[], way: Way): Way[] {
  const known = ways.find((entry) => (entry.from === way.from && entry.to === way.to) || (entry.from === way.to && entry.to === way.from));
  if (!known) {
    return [...ways, way].slice(-WAYS_MAX);
  }
  const turned = known.from === way.from ? way.direction : way.direction && oppositeOf(way.direction);
  const direction = known.direction ?? turned;
  return [...ways.filter((entry) => entry !== known), { from: known.from, to: known.to, ...(direction ? { direction } : {}), minutes: way.minutes || known.minutes }];
}

// The ways out of a place, each seen from it.
export function waysFrom(ways: readonly Way[], here: string): Array<{ to: string; direction?: PlaceDirection; minutes: number }> {
  return ways.flatMap((way) =>
    way.from === here
      ? [{ to: way.to, ...(way.direction ? { direction: way.direction } : {}), minutes: way.minutes }]
      : way.to === here
        ? [{ to: way.from, ...(way.direction ? { direction: oppositeOf(way.direction) } : {}), minutes: way.minutes }]
        : [],
  );
}

// The minutes the shortest known way from here to each place takes.
export function minutesFrom(ways: readonly Way[], here: string): Map<string, number> {
  const best = new Map([[here, 0]]);
  const open = [here];
  while (open.length) {
    open.sort((a, b) => (best.get(a) ?? 0) - (best.get(b) ?? 0));
    const at = open.shift() as string;
    for (const way of waysFrom(ways, at)) {
      const minutes = (best.get(at) ?? 0) + way.minutes;
      if (minutes < (best.get(way.to) ?? Infinity)) {
        best.set(way.to, minutes);
        open.push(way.to);
      }
    }
  }
  return best;
}

// Whether a text names a place as whole words, in any language.
export function namesPlaceIn(text: string, name: string): boolean {
  const key = textKey(bare(name));
  return key.length >= 3 && ` ${textKey(text).replace(/[^\p{L}\p{N}]+/gu, " ")} `.includes(` ${key.replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `);
}
