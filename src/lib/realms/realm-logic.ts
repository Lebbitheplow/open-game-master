// Realms: the separate lands one campaign may span (issue 1352). A realm is
// any land with a region map of its own: a continent, an island, a plane, a
// demiplane, another world. They form a tree (a world holds its continents;
// a plane stands on its own), and every place belongs to exactly one.
//
// The campaign's first realm is HOME_REALM, the empty id, so every place and
// region map made before realms existed is already in it with nothing to
// migrate. A single-realm table sees no difference anywhere.
//
// Crossings are the only way from one realm to another, modelled on the SRD
// 5.1 portal ("a general term for a stationary interplanar connection that
// links a specific location on one plane to a specific location on another"):
// a sea route, an overland pass, a portal or a permanent teleportation
// circle, each with two fixed ends. This module holds the rules about them;
// src/lib/db/realms.ts keeps the rows. Pure: no database, no model.

import { sailsThroughTheNight, vesselMph, type Conveyance } from "@/lib/srd/travel";

export const HOME_REALM = "";

export const REALM_KINDS = ["world", "continent", "island", "realm", "plane", "demiplane"] as const;
export type RealmKind = (typeof REALM_KINDS)[number];

export type Realm = {
  id: string;
  campaignId: string;
  name: string;
  kind: RealmKind;
  // The realm this one is part of (a continent's world), or "" for none.
  parentId: string;
  // What the sky does here, when it is not the campaign's own climate
  // (src/lib/srd/weather.ts CLIMATES); "" keeps the campaign's.
  climate: string;
  // How often something finds the party on the road here, as a share of the
  // campaign's usual odds: 100 is the same, 200 twice as often, 0 never.
  danger: number;
  // A line the GM and the pictures read while the party is here: what this
  // land looks and feels like.
  flavor: string;
  // The world pack this realm plays in when it is not the campaign's own
  // (src/lib/worlds), or "" for the campaign's: its names, its narrator
  // brief and its sky while the party is here (src/lib/realms/realm-here.ts).
  packId: string;
  // Whether the players know this realm exists. Undiscovered realms are the
  // GM's alone until the party reaches or hears of them.
  discovered: boolean;
  createdAt: string;
  updatedAt: string;
};

export const CROSSING_KINDS = ["sea", "road", "portal", "circle"] as const;
export type CrossingKind = (typeof CROSSING_KINDS)[number];

export type Crossing = {
  id: string;
  campaignId: string;
  kind: CrossingKind;
  fromRealm: string;
  toRealm: string;
  // The place at each end, by name, as connections are kept.
  fromPlace: string;
  toPlace: string;
  // How far, for a sea route or a pass. Fixed by the first voyage, so every
  // later one on the same route costs the same.
  miles: number;
  // What a portal or a circle asks of whoever goes through: an item to
  // carry, a word to know. "" for nothing.
  requirement: string;
  // Whether the party has gone this way before. A known route may be
  // travelled again without the GM describing it anew.
  known: boolean;
  createdAt: string;
  updatedAt: string;
};

type RealmRef = Pick<Realm, "id" | "kind" | "parentId">;

// The realm a realm sits under, walking up its tree: a cycle a hand edit
// made is cut where it closes.
function ancestors(realms: readonly RealmRef[], id: string): RealmRef[] {
  const byId = new Map(realms.map((realm) => [realm.id, realm]));
  const out: RealmRef[] = [];
  const seen = new Set<string>();
  let at = byId.get(id);
  while (at && !seen.has(at.id)) {
    seen.add(at.id);
    out.push(at);
    at = at.parentId !== at.id ? byId.get(at.parentId) : undefined;
  }
  return out;
}

// The plane a realm lies on: the nearest plane or demiplane above it, or the
// Material Plane ("material") for a world, a continent, an island or a realm
// under none. The home realm with no row is the Material Plane.
export function planeOf(realms: readonly RealmRef[], id: string): string {
  const plane = ancestors(realms, id).find((realm) => realm.kind === "plane" || realm.kind === "demiplane");
  return plane ? plane.id : "material";
}

// The world a realm is part of: the nearest world above it, else the home
// world (""), which the home realm and every land filed under no world share.
// Two continents of one world share it; a realm made as another world does
// not. "" doubles as "no parent", so a continent the GM made with no world
// above it is across the sea from home, never in another cosmos.
export function worldOf(realms: readonly RealmRef[], id: string): string {
  const world = ancestors(realms, id).find((realm) => realm.kind === "world" && realm.id !== HOME_REALM);
  return world ? world.id : HOME_REALM;
}

// Whether a crossing of this kind can join two realms at all, by the SRD:
// - a ship or a road only joins lands of one world on the Material Plane
//   (no sea runs between planes, nor between worlds);
// - a teleportation circle takes its caster "to a permanent teleportation
//   circle ... on the same plane of existence";
// - a portal may join anything, which is what a portal is for.
// Returns a reason for the refusal, or null when the crossing may exist.
export function crossingRefusal(realms: readonly RealmRef[], kind: CrossingKind, from: string, to: string): string | null {
  if (from === to) {
    return "Both ends are in the same realm: that is a journey, not a crossing.";
  }
  const samePlane = planeOf(realms, from) === planeOf(realms, to);
  const sameWorld = samePlane && planeOf(realms, from) === "material" && worldOf(realms, from) === worldOf(realms, to);
  if ((kind === "sea" || kind === "road") && !sameWorld) {
    return samePlane
      ? `No ${kind === "sea" ? "sea" : "road"} runs between two worlds: only a portal, a gate or a spell crosses that.`
      : `No ${kind === "sea" ? "sea" : "road"} runs to another plane: only a portal, Plane Shift or Gate crosses that.`;
  }
  if (kind === "circle" && !samePlane) {
    return "A teleportation circle only reaches a circle on the same plane.";
  }
  return null;
}

// The fewest miles a crossing of this kind to this kind of land may be, so a
// voyage between continents cannot be priced as an afternoon on the water.
// A portal or a circle covers its distance in a step, so it has none.
export function crossingFloorMiles(kind: CrossingKind, toKind: RealmKind): number {
  if (kind === "portal" || kind === "circle") {
    return 0;
  }
  if (kind === "road") {
    return 30;
  }
  return toKind === "island" ? 20 : toKind === "continent" ? 300 : 100;
}

// Miles a vessel makes in one day of a voyage, and the hours she is under
// way: a ship crewed to stand watches sails through the night less the
// travellers' rest (src/lib/srd/travel.ts), a rowboat or a keelboat puts in
// at dusk after the 8-hour day.
export function voyageDay(vessel: Conveyance, restHours: number): { hours: number; miles: number } {
  const mph = vesselMph(vessel) ?? 0;
  const hours = sailsThroughTheNight(vessel) ? Math.max(8, Math.floor(24 - restHours)) + restHours : 8;
  return { hours, miles: Math.round(mph * hours * 2) / 2 };
}

// Days a voyage of so many miles takes at a vessel's daily run.
export function voyageDays(miles: number, vessel: Conveyance, restHours: number): number {
  const daily = voyageDay(vessel, restHours).miles;
  return daily > 0 ? Math.max(1, Math.ceil(miles / daily)) : 0;
}

// What passage costs one traveller, in copper: SRD 5.1 Expenses, "Ship's
// passage, per mile: 1 sp". A road is walked for nothing (a coach is the
// party's own choice, bought like anything else).
export function passageCopper(kind: CrossingKind, miles: number): number {
  return kind === "sea" ? Math.ceil(miles) * 10 : 0;
}

// The vessel a party sails in when it books passage instead of bringing its
// own: the SRD's sailing ship, the merchantman of the Waterborne Vehicles
// table.
export const HIRED_VESSEL: Conveyance = "sailing ship";

// Ids for realms and crossings: short, readable in a bundle, never reused.
export function newRealmId(): string {
  return `r_${crypto.randomUUID().slice(0, 8)}`;
}

export function newCrossingId(): string {
  return `x_${crypto.randomUUID().slice(0, 8)}`;
}

// A realm's kind read from anything: an unknown word is a plain realm.
export function realmKindOf(raw: unknown): RealmKind {
  return REALM_KINDS.includes(raw as RealmKind) ? (raw as RealmKind) : "realm";
}

export function crossingKindOf(raw: unknown): CrossingKind | null {
  return CROSSING_KINDS.includes(raw as CrossingKind) ? (raw as CrossingKind) : null;
}

// The danger share kept in bounds: 0 (nothing ever finds the party) to 400.
export function clampDanger(raw: unknown): number {
  const value = Number(raw);
  return Number.isFinite(value) ? Math.max(0, Math.min(400, Math.round(value))) : 100;
}
