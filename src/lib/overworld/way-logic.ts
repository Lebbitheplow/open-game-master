// Which places a journey passes, from the ways the story has already gone
// (arc run 2026-12-28, #68): the party walked home past the lamps it had come
// by, and the telling took them in the wrong order and put a sergeant back at
// the one she had left. Pure and alias-free like places.ts.
import { textKey } from "../language/text-logic.ts";
import { asTheyLie, isRoadName } from "./filing-logic.ts";
import { placeTree } from "./places.ts";

export type WayPlace = {
  id: string;
  name: string;
  aliases: readonly string[];
  connections: readonly string[];
  visited: boolean;
  parentName?: string | null;
  ambience?: { bed: string } | null;
};

// A place of its own on the way, with every name it and its parts go by.
export type WayStop = { id: string; name: string; names: string[] };

export const WAY_STOPS_MAX = 8;

// The places of their own strictly between `from` and the farthest of the
// places `bound` names, in the order they are passed: the shortest way over
// the ways walked so far. Roads are walked, not stopped at. Empty when no
// place on record is named, or none of the ways walked leads there.
export function wayBetween(places: readonly WayPlace[], from: string, bound: ReadonlySet<string>): WayStop[] {
  const lying = asTheyLie(places);
  const tree = placeTree([...lying]);
  const byId = new Map(lying.map((place) => [place.id, place]));
  const idByName = new Map(lying.flatMap((place) => [...place.aliases, place.name].map((name) => [textKey(name), place.id] as const)));
  const next = new Map<string, Set<string>>();
  const link = (a: string, b: string) => next.set(a, (next.get(a) ?? new Set()).add(b));
  for (const place of lying) {
    for (const name of place.connections) {
      const other = idByName.get(textKey(name));
      if (other && other !== place.id) {
        link(place.id, other);
        link(other, place.id);
      }
    }
  }
  const cameFrom = new Map<string, string | null>([[from, null]]);
  const home = tree.topOf(from);
  let end: string | null = null;
  for (const at of cameFrom.keys()) {
    if (bound.has(at) && tree.topOf(at) !== home) {
      end = at;
    }
    for (const other of next.get(at) ?? []) {
      if (!cameFrom.has(other) && (byId.get(other)?.visited || bound.has(other))) {
        cameFrom.set(other, at);
      }
    }
  }
  if (!end) {
    return [];
  }
  const passed: string[] = [];
  for (let at: string | null = end; at; at = cameFrom.get(at) ?? null) {
    passed.unshift(tree.topOf(at));
  }
  const there = tree.topOf(end);
  return [...new Set(passed)]
    .filter((id) => id !== home && id !== there && !isRoadName(byId.get(id)?.name ?? ""))
    .slice(0, WAY_STOPS_MAX)
    .map((id) => ({
      id,
      name: byId.get(id)!.name,
      names: [id, ...tree.descendantsOf(id)].flatMap((part) => [byId.get(part)!.name, ...byId.get(part)!.aliases]),
    }));
}
