// What a place may be part of (arc run 2026-12-28, #80). The model files a new
// place with one word, partOf, and says "in the desert" and "in the vault"
// alike: the run filed a desert under the road that crossed it and a city
// under the desert, so nearly every place of the world was one place, "The
// Dusk-Road", to the news, to who is where and to the region map. A place's
// kind is its scene (settlement.ts), so this reads every table language alike,
// with the words for a road as the one exception. Pure.

import { textKey } from "../language/text-logic.ts";
import { GATHERING_SCENES } from "./settlement.ts";
import { resolveParents } from "./places.ts";

// Country that lies open: a land to cross, with room for whole places in it.
// A camp, a ruin or a cave is a spot, and a spot may lie in open country.
export const OPEN_COUNTRY_SCENES: readonly string[] = ["forest", "deep_forest", "enchanted_forest", "jungle", "swamp", "desert", "mountain", "volcano", "tundra", "plains", "wasteland", "coast", "river"];

// The kinds that are a whole settlement, never a corner of the wild.
const SETTLEMENT_SCENES: readonly string[] = ["town", "city", "neon_city", "harbour"];

// Of open country, the kinds that are as readily a strip at a town's edge: a
// beach below the harbour, a ford by the mill.
const EDGE_SCENES: readonly string[] = ["coast", "river"];

const open = (kind: string | null) => Boolean(kind) && OPEN_COUNTRY_SCENES.includes(kind!);

// A road by its name. English, German and Dutch end the name with the word
// ("The Dusk-Road", "Dämmerstraße"), or open it with one before "to"; the
// Romance languages and Russian open it, after an article.
const ROAD_LAST: readonly string[] = ["road", "highway", "highroad", "causeway", "strasse", "landstrasse", "weg", "heerweg", "дорога", "тракт"];
const ROAD_COMPOUND: readonly string[] = ["strasse", "weg"];
const ROAD_FIRST: readonly string[] = ["route", "chemin", "camino", "carretera", "calzada", "ruta", "strada", "estrada", "caminho", "дорога", "тракт", "road", "weg", "strasse"];
const ROAD_TO: readonly string[] = ["to", "from", "of", "nach", "naar", "van", "von"];
// A house beside a road or on it is no road: "The Inn on the Road", "Gasthof am
// Weg".
const BESIDE: readonly string[] = ["on", "by", "at", "near", "beside", "off", "am", "an", "bei", "aan", "op", "bij", "у", "на"];
const FIRST_AS_LAST: readonly string[] = ["road", "weg", "strasse"];

export function isRoadName(name: string): boolean {
  const words = textKey(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const last = words.at(-1) ?? "";
  if (words.slice(1, -1).some((word) => BESIDE.includes(word))) {
    return false;
  }
  if (ROAD_LAST.includes(last) || ROAD_COMPOUND.some((word) => last.length > word.length + 2 && last.endsWith(word))) {
    return true;
  }
  // The word itself, or after one article.
  const at = words.slice(0, 2).findIndex((word) => ROAD_FIRST.includes(word));
  return at >= 0 && words.length > at + 1 && (!FIRST_AS_LAST.includes(words[at]) || ROAD_TO.includes(words[at + 1]));
}

// Why `child` cannot be part of `parent`, or null when it can. `apart`: the
// call gives the child a way or a distance of its own. `parts` are the other
// places already filed under the parent, and `under` what the parent itself is
// part of.
export function cannotHold(
  parent: { name: string; kind: string | null },
  child: { kind: string | null; apart?: boolean },
  around: { under: { kind: string | null } | null; parts: ReadonlyArray<{ kind: string | null }> },
): "road" | "country" | "land" | null {
  // A street belongs to its town and has houses on it; a road through the
  // land leads past places and holds none.
  if (isRoadName(parent.name) && (!around.under || open(around.under.kind))) {
    return "road";
  }
  if (open(parent.kind)) {
    return child.kind && SETTLEMENT_SCENES.includes(child.kind) ? "country" : null;
  }
  if (!open(child.kind) || EDGE_SCENES.includes(child.kind!)) {
    return null;
  }
  // Open country inside something that is not: a town's orchard, a keep's
  // garden. Not under a name nobody has described, which is the region or the
  // road it was named after, nor a stretch of land of its own beyond a tower.
  const settled = [parent.kind, ...around.parts.map((part) => part.kind)].some((kind) => kind && GATHERING_SCENES.includes(kind));
  if (settled) {
    return null;
  }
  return !parent.kind || child.apart ? "land" : null;
}

// The places as they lie, for readers of a world filed before the rule: a
// part filed under a road, or a town under open country, is a place of its
// own. The filing on record is untouched, so the region map still shows what
// the GM can change. A wood under a town nobody gave a kind stays there: the
// GM may have put it there, and older worlds say no kinds.
export function asTheyLie<T extends { id: string; name: string; parentName?: string | null; ambience?: { bed: string } | null }>(places: readonly T[]): T[] {
  const parents = resolveParents([...places]);
  const byId = new Map(places.map((place) => [place.id, place]));
  const kindOf = (place: T | undefined) => place?.ambience?.bed || null;
  return places.map((place) => {
    const parent = byId.get(parents.get(place.id) ?? "");
    if (!parent) {
      return place;
    }
    const over = byId.get(parents.get(parent.id) ?? "");
    const parts = places.filter((other) => other.id !== place.id && parents.get(other.id) === parent.id).map((other) => ({ kind: kindOf(other) }));
    const wrong = cannotHold({ name: parent.name, kind: kindOf(parent) }, { kind: kindOf(place) }, { under: over ? { kind: kindOf(over) } : null, parts });
    return wrong && wrong !== "land" ? { ...place, parentName: "" } : place;
  });
}
