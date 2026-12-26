// Where a combatant said they stand as a fight opens.
//
// A board stood its tokens by the travel formation and nothing else. A
// player had written "Behind the desk, Vesh" and the scholar opened the fight
// in the front line, ahead of the whole party; another had "stepped to the
// side of the doorway" and stood six squares from it (arc run 2026-12-26,
// F78). With the place's features on the board (place-features-logic.ts) a
// declared place is a square the server can find.
//
// Read from the players' own lines since the GM last narrated (the speaker
// is known) and from that narration, sentence by sentence, in English: a
// placing word, then a feature the board holds ("behind the desk", "at the
// doorway", "to the side of the door"), or another combatant ("in front of
// Vesh"). Who it places: the one other combatant the sentence names, else
// the player's own hero. A sentence that names two others, or a feature the
// board lacks, places nobody: the formation stands.
//
// Pure, for scripts/test-place-features.mjs.
import { TERRAIN, tileIndex } from "@/lib/battlemap/types";

type XY = { x: number; y: number };

export type Relation = "behind" | "at" | "front";
export type Declared = { who: string; relation: Relation; target: string; person: boolean };

// The words a player uses for a feature, by the label the board gives it
// (place-features-logic.ts ENTRIES).
const FEATURE_WORDS: Array<[RegExp, string]> = [
  [/\bdesks?\b/i, "Desk"],
  [/\btables?\b|\bworkbench\b/i, "Table"],
  [/\bpews?\b|\bbench(?:es)?\b/i, "Pews"],
  [/\baltar\b/i, "Altar"],
  [/\bshel(?:f|ves)\b|\bbookcases?\b/i, "Shelves"],
  [/\bcrates?\b|\bbarrels?\b|\bcasks?\b/i, "Crates"],
  [/\bboats?\b|\bskiffs?\b/i, "Boats"],
  [/\bsarcophagus\b|\bcoffins?\b|\btombs?\b/i, "Tomb"],
  [/\bcarts?\b|\bwagons?\b/i, "Cart"],
  [/\bcounter\b|\bforge\b|\banvil\b|\bthrone\b|\blectern\b|\bpulpit\b/i, "Counter"],
  [/\bpillars?\b|\bcolumns?\b|\bpilasters?\b/i, "Pillars"],
  [/\bposts?\b/i, "Posts"],
  [/\bstatues?\b/i, "Statue"],
  [/\bdoors?\b|\bdoorway\b|\bthreshold\b/i, "Door"],
  [/\bgate\b|\barch(?:way)?\b/i, "Arch"],
  [/\bstairs?\b|\bsteps\b/i, "Stair"],
  [/\brubble\b/i, "Rubble"],
];

const PLACING: Array<[RegExp, Relation]> = [
  [/\b(?:behind|in back of|back of)\b/i, "behind"],
  [/\bin front of\b|\bbefore\b|\bbetween\b/i, "front"],
  [/\b(?:to the side of|beside|next to|at|by|in|on|against|under|near)\b/i, "at"],
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// A name as a player writes it: whole, or its first word.
const nameWords = (name: string) => [name, name.split(/\s+/)[0]].filter((entry, at, all) => entry && all.indexOf(entry) === at);
const mentions = (sentence: string, name: string) => nameWords(name).some((word) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, "iu").test(sentence));

// `lines`: oldest first; `speaker` is the hero's name for a player's line and
// null for the GM's narration. `names`: every combatant on the party's side.
// `labels`: the features the board holds. A later line overrules an earlier
// one for the same combatant.
export function readDeclaredPositions(
  lines: ReadonlyArray<{ speaker: string | null; text: string }>,
  names: readonly string[],
  labels: readonly string[],
): Declared[] {
  const found = new Map<string, Declared>();
  for (const line of lines) {
    for (const sentence of line.text.split(/[.;!?\n]+/)) {
      // The plainest word wins within a sentence: "in front of Vesh" is not
      // also "in ... Vesh".
      const placedHere = new Set<string>();
      for (const [placing, relation] of PLACING) {
        const global = new RegExp(`(?:${placing.source})\\s+(?:the |a |an |that |this |its |their |her |his |one of the )?((?:[\\p{L}'’-]+\\s+){0,2}[\\p{L}'’-]+)`, "giu");
        for (const match of sentence.matchAll(global)) {
          const phrase = match[1];
          const label = FEATURE_WORDS.find(([words, entry]) => labels.includes(entry) && words.test(phrase))?.[1];
          const person = label ? undefined : names.find((name) => mentions(phrase, name));
          if (!label && !person) {
            continue;
          }
          // Beside a person only by a word that places: "casts Bless on
          // Grusha" and "looks at Vesh" put nobody anywhere.
          if (person && !/^(?:behind|in back of|back of|in front of|between|beside|next to|to the side of)\b/i.test(match[0])) {
            continue;
          }
          // "Between" and "before" only place someone against a person.
          if (label && relation === "front" && !/\bin front of\b/i.test(match[0])) {
            continue;
          }
          // Who the placing is said of: the names in its own clause (between
          // commas), and one called straight after it ("Behind the desk,
          // Vesh"). "Tobin casts Bless on Grusha, Ilvane and Pip, and stands
          // in front of Vesh" places Tobin, not the three he blessed.
          const start = match.index ?? 0;
          const end = start + match[0].length;
          const clause = sentence.slice(sentence.lastIndexOf(",", start) + 1, sentence.indexOf(",", end) < 0 ? sentence.length : sentence.indexOf(",", end));
          const called = /^\s*,\s*([\p{L}'’-]+)/u.exec(sentence.slice(end))?.[1] ?? "";
          const others = names.filter((name) => name !== person && name !== line.speaker && (mentions(clause, name) || (called !== "" && mentions(called, name))));
          const who = others.length === 1 ? others[0] : others.length === 0 ? line.speaker : null;
          if (!who || who === person || placedHere.has(who)) {
            continue;
          }
          placedHere.add(who);
          found.delete(who);
          found.set(who, { who, relation: label && relation === "front" ? "at" : relation, target: label ?? person!, person: !label });
        }
      }
    }
  }
  return [...found.values()];
}

export type PlacingBoard = { width: number; height: number; terrain: string };

// The square each declared combatant opens on, by name. `spots`: where the
// formation stood everyone (heroes and allies); `features`: the board's, by
// label; `enemies`: where the foes stand. A declaration with no free square
// to honour it is dropped. Never a square somebody else holds.
export function placeDeclared(
  declared: readonly Declared[],
  board: PlacingBoard,
  features: ReadonlyArray<{ label: string; tiles: XY[] }>,
  spots: ReadonlyMap<string, XY>,
  enemies: readonly XY[],
): Map<string, XY> {
  const moved = new Map<string, XY>();
  const now = (name: string) => moved.get(name) ?? spots.get(name);
  const blocked = new Set<string>([TERRAIN.wall, TERRAIN.lowwall, TERRAIN.chasm, TERRAIN.pit]);
  const free = (tile: XY, mover: string) =>
    tile.x >= 1 &&
    tile.y >= 1 &&
    tile.x < board.width - 1 &&
    tile.y < board.height - 1 &&
    !blocked.has(board.terrain[tileIndex(board.width, tile.x, tile.y)]) &&
    !enemies.some((foe) => foe.x === tile.x && foe.y === tile.y) &&
    ![...spots.keys()].some((name) => name !== mover && now(name)?.x === tile.x && now(name)?.y === tile.y);
  const centre = enemies.length
    ? { x: enemies.reduce((sum, foe) => sum + foe.x, 0) / enemies.length, y: enemies.reduce((sum, foe) => sum + foe.y, 0) / enemies.length }
    : { x: board.width / 2, y: board.height / 2 };
  const far = (tile: XY) => Math.hypot(tile.x - centre.x, tile.y - centre.y);
  const beside = (tiles: readonly XY[], own: boolean) => {
    const out = new Map<string, XY>();
    for (const tile of tiles) {
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (own || dx !== 0 || dy !== 0) {
            out.set(`${tile.x + dx},${tile.y + dy}`, { x: tile.x + dx, y: tile.y + dy });
          }
        }
      }
    }
    return [...out.values()];
  };
  // Features first, so "in front of Vesh" finds Vesh where she now stands.
  for (const entry of [...declared].sort((a, b) => Number(a.person) - Number(b.person))) {
    const from = spots.get(entry.who);
    if (!from) {
      continue;
    }
    const feature = entry.person ? null : features.find((candidate) => candidate.label === entry.target);
    const anchor = entry.person ? now(entry.target) : null;
    const around = feature ? feature.tiles : anchor ? [anchor] : [];
    if (!around.length) {
      continue;
    }
    // A landmark is a square one can stand on; furniture is stood beside.
    const standsOn = Boolean(feature && feature.tiles.every((tile) => !blocked.has(board.terrain[tileIndex(board.width, tile.x, tile.y)])));
    // "At the doorway" is the doorway's own square when it is free.
    const onIt = standsOn && entry.relation === "at" ? around.filter((tile) => free(tile, entry.who)) : [];
    const candidates = onIt.length ? onIt : beside(around, standsOn).filter((tile) => free(tile, entry.who));
    if (!candidates.length) {
      continue;
    }
    const nearest = Math.min(...around.map(far));
    const near = (tile: XY) => Math.hypot(tile.x - from.x, tile.y - from.y);
    const pick =
      entry.relation === "behind"
        ? // The side away from the foes: farther from them than the thing itself.
          (candidates.filter((tile) => far(tile) > nearest).sort((a, b) => far(b) - far(a) || near(a) - near(b))[0] ?? null)
        : entry.relation === "front"
          ? (candidates.filter((tile) => far(tile) < nearest).sort((a, b) => far(a) - far(b) || near(a) - near(b))[0] ?? null)
          : candidates.sort((a, b) => near(a) - near(b))[0];
    if (pick) {
      moved.set(entry.who, pick);
    }
  }
  return moved;
}
