import { areaOf } from "./tables-logic.ts";
import { fold } from "./title-words-logic.ts";

// Which place a map is of, by its name. A book gathers its maps at the back
// and calls them nearly what it calls the places: "Appendix Mission 2: Map"
// is of "Mission 2: The Screams", and "Old Mill Cellars" of the cellar of
// the old mill. Pure.

export type Place = { key: string; name: string; partOf: string; page: number; areaKey: string; text: string };

const SMALL = /^(?:the|an?|of|in|on|at|to|and|from|map|maps|appendix|annexe?|area|l|le|la|les|de|du|des|d|el|los|las|del|y|en|et|der|die|das|des|von|und|im|carte|cartes|mapa|mapas|karte|karten)$/;
const COUNTS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
// Words any place has: alone they say nothing of which.
const COMMON = /^(?:level|floor|dungeon|room|cave|caves|key|house|tower|castle|village|town|upper|lower|main|hall|ground|first|second|third)$/;

const wordsOf = (name: string): string[] =>
  fold(name)
    .split(" ")
    .filter((word) => word && !SMALL.test(word))
    .map((word) => (COUNTS.includes(word) ? String(COUNTS.indexOf(word)) : word));
const single = (word: string) => (word.length > 3 ? word.replace(/s$/, "") : word);
// No room says of itself that it is on a level.
const STOREY = /^(?:level|floor|ground|main|dungeon)$/;
const COUNTED = /^\d+$/;
const isCommon = (word: string) => COMMON.test(word) || COUNTED.test(word);
const numbers = (words: string[]) => words.filter((word) => COUNTED.test(word)).join(",");

function likeness(map: string[], place: string[]): number {
  if (!map.length || !place.length) return 0;
  const [ours, theirs] = [numbers(map), numbers(place)];
  if (ours && theirs && ours !== theirs) return 0;
  const shared = map.filter((word) => place.includes(word));
  if (!shared.length || (shared.length < map.length && shared.length < place.length)) return 0;
  const same = shared.length === map.length && shared.length === place.length;
  if (!same && shared.every(isCommon) && !(ours && ours === theirs && shared.length > 1)) return 0;
  return shared.length * 2 + (same ? 3 : 0) - Math.abs(map.length - place.length) * 0.1;
}

const OPENING = 600;

// The place, and where the map is of a part of one ("Old Mill Cellars"), the
// rooms of that part: from the first that speaks of it to the last, since a
// book numbers its rooms as they are walked.
export function placeOfMap(title: string, places: Place[]): { key: string; rooms?: string[] } | null {
  const map = wordsOf(title);
  const named = places.map((place) => ({ place, words: wordsOf(areaOf(place.name)?.name ?? place.name) }));
  const best = named.map((each) => ({ ...each, score: likeness(map, each.words) })).sort((a, b) => b.score - a.score)[0];
  const said = (words: string[]) => words.filter((word) => map.includes(word));
  const found = best?.score > 0 ? best : null;
  const wide = named.find(({ place, words }) => !place.partOf && said(words).length >= Math.max(2, map.length / 2) && !(numbers(map) && numbers(words)));
  // "Dungeon Level 3" is any dungeon's: "Nameless Dungeon Level 3" is of the
  // Nameless Dungeon, by the word only that one has.
  const other = found && wide && found.place.partOf !== wide.place.name && said(found.words).every(isCommon) && !said(wide.words).every(isCommon);
  const whole = found && !other ? found : wide;
  if (!whole) return null;
  const rest = map.filter((word) => !COUNTED.test(word) && !STOREY.test(word) && !whole.words.includes(word)).map(single);
  const rooms = places.filter((place) => place.partOf === whole.place.name);
  const speaks = (upTo: number) =>
    rooms.map((room) => {
      const words = wordsOf(`${room.name} ${room.text.slice(0, upTo)}`).map(single);
      return rest.some((word) => words.includes(word));
    });
  // A room of that part opens on it; the one before it has the stairs down,
  // somewhere in what it says.
  const opens = speaks(OPENING).indexOf(true);
  const [first, last] = [opens < 0 ? speaks(Infinity).indexOf(true) : opens, speaks(Infinity).lastIndexOf(true)];
  return first < 0 ? { key: whole.place.key } : { key: whole.place.key, rooms: rooms.slice(first, last + 1).map(({ key }) => key) };
}

// A site with two maps or more: the second is of the room printed beside it,
// or of one whose number is on it.
export function roomOfMap(site: string, page: number, keys: string[], places: Place[]): string | null {
  const whole = places.find((place) => place.key === site);
  if (!whole) return null;
  const rooms = places.filter((place) => place.partOf === whole.name);
  return (rooms.find((room) => room.areaKey && keys.includes(room.areaKey)) ?? rooms.find((room) => room.page === page))?.key ?? null;
}
