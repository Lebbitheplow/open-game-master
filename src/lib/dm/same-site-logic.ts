// Whether a move of some of the party parts it (arc run 2026-12-28, #13).
//
// A move_party that named some of the scene always left the rest "elsewhere",
// whatever it was a move to: an errand to a yard inside the same town, the
// quarters across the same tower, two steps out of a door somebody stood in.
// Each became a split, with a scene cut, a second turn and posts answered
// twice. At a table those are one scene: the GM tells the errand and the
// doorway in one breath. A split is a real parting: another town, a road, a
// scout gone ahead into the dark.
//
// So the storyteller's own move (and the parting the players' words were read
// for) is held against where the two places lie. Nobody parts when:
//   - one of the two is inside the other;
//   - both are in one town, or one building. Two rooms of a dungeon are not:
//     whoever goes ahead there is alone, which is the point of going;
//   - whoever stays says they stand in the doorway of it.
// A person who picks who goes on the console or the map meant it: their split
// is never weighed here.
//
// Pure: the places and the words in, the ruling out.

import { containsPhrase, textKey, words } from "../language/text-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

export type SitePlace = {
  name: string;
  // The bigger place it is part of, "" for one of its own.
  partOf: string;
  // The kind it was given (its scene), when it has one.
  scene?: string | null;
};

export type SiteMove = {
  from: SitePlace;
  to: SitePlace;
  // What the move says of the way there.
  distance: string | null;
  // The places on record, for what the shared bigger place is.
  places: readonly SitePlace[];
  // What those who stay wrote, unanswered.
  stayersSaid: string;
  language: TableLanguage;
};

// How the two places lie: "within" the scene's own place, "around" it (out of
// a room into the house it is in), "beside" it (the same town or building, or
// the other side of a door).
export type SiteBond = "within" | "around" | "beside";

// "The Third Lamp" is "the third lamp", and the tower of that name: the
// article is dropped, and one name inside the other is the same place under a
// longer name. Only asked of the bigger place two smaller ones are filed
// under, never of the two themselves: "The Road to Veydra" is not Veydra.
const ARTICLES = new Set(["the", "a", "an", "der", "die", "das", "le", "la", "les", "el", "los", "las", "il", "lo", "gli", "o", "os", "as", "de", "het", "den", "det"]);

// Written against its word in French and Italian: "L'Échoppe de Marla".
const ELIDED = /^\s*l['’](?=\p{L})/iu;

export function bareName(name: string): string {
  const parts = words(name.replace(ELIDED, "")).map(textKey);
  return (parts.length > 1 && ARTICLES.has(parts[0]) ? parts.slice(1) : parts).join(" ");
}

export function samePlaceBare(one: string, other: string): boolean {
  return bareName(one) !== "" && bareName(one) === bareName(other);
}

function sameWhole(one: string, other: string): boolean {
  const [a, b] = [bareName(one), bareName(other)];
  return a !== "" && b !== "" && (a === b || containsPhrase(a, b) || containsPhrase(b, a));
}

// The kinds of place whose parts lie a street or a corridor apart.
const TOWN_SCENES = new Set([
  "town", "city", "neon_city", "market", "crowd", "harbour", "tavern", "keep", "temple", "library", "forge", "arcane", "arena", "workshop", "kitchen", "stable", "alchemy_lab",
]);

// Standing in the way between two places: "I stay in the doorway behind
// them". Read in the languages listed; at any other table a split told this
// way stands, as it did.
const DOORWAY: Partial<Record<TableLanguage, RegExp>> = {
  english: /\b(?:door ?way|threshold|in the door|at the door|by the door|(?:right|just|close|a step|a pace|few steps) behind)\b|\bbehind (?:them|you|him|her|the others)\b/iu,
  german: /\b(?:tür|türrahmen|schwelle|hinter (?:ihnen|euch|ihm|ihr))\b/iu,
  french: /(?:seuil|embrasure|porte|derrière (?:eux|vous|lui|elle|elles))/iu,
  spanish: /(?:umbral|puerta|detrás de (?:ellos|ellas|vosotros|él|ella))/iu,
  italian: /(?:soglia|porta\b|dietro di (?:loro|voi|lui|lei))/iu,
  portuguese: /(?:soleira|porta\b|atrás d(?:eles|elas|ele|ela))/iu,
  dutch: /\b(?:deuropening|drempel|deur|achter (?:hen|jullie|hem|haar))\b/iu,
};

export function siteBond(move: SiteMove): SiteBond | null {
  const { from, to } = move;
  if (!from.name.trim() || !to.name.trim() || samePlaceBare(from.name, to.name)) {
    return null;
  }
  // A way that takes hours is another place, whatever it is filed under.
  if (move.distance && move.distance !== "nearby") {
    return null;
  }
  if (to.partOf && samePlaceBare(to.partOf, from.name)) {
    return "within";
  }
  if (from.partOf && samePlaceBare(from.partOf, to.name)) {
    return "around";
  }
  const near = [from.name, from.partOf].some((name) => bareName(name) !== "" && containsPhrase(bareName(to.name), bareName(name)));
  if ((near || sameWhole(from.partOf, to.partOf)) && DOORWAY[move.language]?.test(move.stayersSaid)) {
    return "beside";
  }
  if (!sameWhole(from.partOf, to.partOf)) {
    return null;
  }
  // Two places of one bigger place. A town or a house is one scene across; a
  // region, a forest or a dungeon is not. What the bigger place is, is read
  // from its own kind, and where it was given none, from the two inside it:
  // both of them kinds a town has, or of no kind said and holding no places
  // of their own (a town of a kingdom holds some).
  const whole = move.places.find((place) => samePlaceBare(place.name, to.partOf)) ?? move.places.find((place) => samePlaceBare(place.name, from.partOf));
  if (whole?.scene) {
    return TOWN_SCENES.has(whole.scene) ? "beside" : null;
  }
  const holds = (name: string) => move.places.some((place) => place.partOf && samePlaceBare(place.partOf, name));
  const built = (place: SitePlace) => (place.scene ? TOWN_SCENES.has(place.scene) : true) && !holds(place.name);
  return built(from) && built(to) && (Boolean(from.scene) || Boolean(to.scene) || move.distance === "nearby") ? "beside" : null;
}

// Where the one scene is told from. Inside the place it is at, it stays where
// it is: the whole town is around the errand. Otherwise it goes with the
// greater number, and stays on a tie.
export function sceneGoes(bond: SiteBond, going: number, staying: number): boolean {
  return bond !== "within" && going > staying;
}
