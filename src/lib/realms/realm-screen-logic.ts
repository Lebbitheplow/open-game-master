// What the play table's map screens decide about realms (issue 1352), kept
// apart from React so a suite can read it: which realms the switcher offers
// and in what order, the trail from a world down to the realm on screen,
// where a way to another realm is marked on a region map, the danger
// presets, and when the party has just arrived somewhere new. Pure: no
// database, no network, no translation (the screens put the words on).

import { textKey } from "@/lib/language/text-logic";
import type { CrossingKind, RealmKind } from "@/lib/realms/realm-logic";

// A realm as the screens read it: the overworld view and GET /realms send
// these fields to every seat, and the rest only to whoever steers the story.
export type RealmEntry = {
  id: string;
  name: string;
  kind: RealmKind;
  parentId: string;
  discovered?: boolean;
  climate?: string;
  danger?: number;
  flavor?: string;
};

// A way off the region map on screen (overworldView's `exits`).
export type RealmExit = {
  id: string;
  kind: CrossingKind;
  place: string;
  toRealm: string;
  toRealmName: string;
  toPlace: string;
  miles: number;
  known: boolean;
};

type XY = { x: number; y: number };

// A table spans several realms once it has a second one: only then does the
// map show a switcher, a trail or a realm's name for its title. A single-realm
// table sees the map exactly as it was before realms.
export function spansRealms(realms: readonly RealmEntry[] | undefined | null): boolean {
  return (realms?.length ?? 0) > 1;
}

function byIdOf(realms: readonly RealmEntry[]): Map<string, RealmEntry> {
  return new Map(realms.map((realm) => [realm.id, realm]));
}

// "" is the home realm's id and also "part of nothing" (realm-logic.ts
// worldOf), so no realm is ever filed under the home realm.
function parentOf(byId: Map<string, RealmEntry>, realm: RealmEntry): RealmEntry | undefined {
  return realm.parentId && realm.parentId !== realm.id ? byId.get(realm.parentId) : undefined;
}

// The realms above one and the realm itself, outermost first ("the world,
// then its continent"): the map's breadcrumb. A parent the viewer may not see
// is left out rather than named, and a loop a hand edit made is cut.
export function realmTrail(realms: readonly RealmEntry[], id: string): RealmEntry[] {
  const byId = byIdOf(realms);
  const out: RealmEntry[] = [];
  const seen = new Set<string>();
  let at = byId.get(id);
  while (at && !seen.has(at.id)) {
    seen.add(at.id);
    out.unshift(at);
    at = parentOf(byId, at);
  }
  return out;
}

// Every realm in tree order, each after the realm it is part of, with its
// depth, for a picker that shows the tree by indenting. A realm whose parent
// is hidden or missing starts a tree of its own.
export function realmTree(realms: readonly RealmEntry[]): Array<{ realm: RealmEntry; depth: number }> {
  const byId = byIdOf(realms);
  const children = new Map<string, RealmEntry[]>();
  const roots: RealmEntry[] = [];
  for (const realm of realms) {
    const parent = parentOf(byId, realm);
    if (parent) {
      children.set(parent.id, [...(children.get(parent.id) ?? []), realm]);
    } else {
      roots.push(realm);
    }
  }
  const out: Array<{ realm: RealmEntry; depth: number }> = [];
  const seen = new Set<string>();
  const visit = (realm: RealmEntry, depth: number) => {
    if (seen.has(realm.id)) return;
    seen.add(realm.id);
    out.push({ realm, depth });
    for (const child of children.get(realm.id) ?? []) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 0);
  // A cycle has no root to start from: list what is left flat.
  for (const realm of realms) visit(realm, 0);
  return out;
}

// The realms one may be filed under: not itself, nor anything already under
// it, which would make a loop, nor the home realm, whose id means "none".
export function partOfChoices(realms: readonly RealmEntry[], id: string): RealmEntry[] {
  const below = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const realm of realms) {
      if (!below.has(realm.id) && realm.parentId && below.has(realm.parentId) && realm.parentId !== realm.id) {
        below.add(realm.id);
        grew = true;
      }
    }
  }
  return realms.filter((realm) => realm.id !== "" && !below.has(realm.id));
}

// How often trouble finds the party on the road in a realm, as a share of
// the campaign's usual odds (realm-logic.ts clampDanger). Four presets cover
// most lands; "custom" opens the number for the rest.
export const DANGER_PRESETS = [
  { id: "calm", value: 50 },
  { id: "usual", value: 100 },
  { id: "perilous", value: 150 },
  { id: "deadly", value: 250 },
] as const;
export type DangerPreset = (typeof DANGER_PRESETS)[number]["id"] | "custom";

export function dangerPresetOf(value: number): DangerPreset {
  return DANGER_PRESETS.find((preset) => preset.value === value)?.id ?? "custom";
}

// Whether a kind of crossing is measured in miles (a voyage or a march) or
// crossed in a step (a portal, a circle), which asks for something instead.
export function crossingHasMiles(kind: CrossingKind): boolean {
  return kind === "sea" || kind === "road";
}

// Where each way off the map is marked: beside its place's dot, nudged toward
// the nearest edge of the map, because a ship leaves by the coast and the
// party walks off the map's side to reach the next land. Never a line across
// the map to somewhere it does not show. A way from a place with no dot (or
// none named) waits at the map's right edge. Several ways from one place
// stand side by side. Positions are in tiles, centres of the marker.
export type ExitMark = { id: string; x: number; y: number; from: XY | null };

const NUDGE = 2.2;
const SPREAD = 1.8;

export function exitMarks(
  exits: readonly RealmExit[],
  places: ReadonlyArray<{ name: string; anchor: XY }>,
  size: { width: number; height: number },
): ExitMark[] {
  // A place by its whole name, folded as every place name is.
  const key = textKey;
  const anchors = new Map(places.map((place) => [key(place.name), place.anchor]));
  const clampX = (x: number) => Math.min(size.width - 0.5, Math.max(0.5, x));
  const clampY = (y: number) => Math.min(size.height - 0.5, Math.max(0.5, y));
  const perPlace = new Map<string, number>();
  let loose = 0;
  const looseCount = exits.filter((exit) => !anchors.has(key(exit.place))).length;
  return exits.map((exit) => {
    const anchor = anchors.get(key(exit.place));
    if (!anchor) {
      loose += 1;
      return { id: exit.id, x: size.width - 0.5, y: clampY((size.height * loose) / (looseCount + 1)), from: null };
    }
    const nth = perPlace.get(key(exit.place)) ?? 0;
    perPlace.set(key(exit.place), nth + 1);
    const centre = { x: anchor.x + 0.5, y: anchor.y + 0.5 };
    // The nearest edge decides the way the marker leans.
    const gaps = [
      { dx: -1, dy: 0, gap: centre.x },
      { dx: 1, dy: 0, gap: size.width - centre.x },
      { dx: 0, dy: -1, gap: centre.y },
      { dx: 0, dy: 1, gap: size.height - centre.y },
    ].sort((a, b) => a.gap - b.gap);
    const lean = gaps[0];
    // Side by side across the lean: 0, +1, -1, +2...
    const step = nth === 0 ? 0 : (nth % 2 === 1 ? 1 : -1) * Math.ceil(nth / 2);
    const x = centre.x + lean.dx * NUDGE + (lean.dx === 0 ? step * SPREAD : 0);
    const y = centre.y + lean.dy * NUDGE + (lean.dy === 0 ? step * SPREAD : 0);
    return { id: exit.id, x: clampX(x), y: clampY(y), from: centre };
  });
}

// The mark nearest a point (in tiles) within `reach` tiles of it.
export function exitAt(marks: readonly ExitMark[], at: XY, reach: number): ExitMark | null {
  let best: ExitMark | null = null;
  let bestDistance = reach;
  for (const mark of marks) {
    const distance = Math.hypot(mark.x - at.x, mark.y - at.y);
    if (distance <= bestDistance) {
      best = mark;
      bestDistance = distance;
    }
  }
  return best;
}

// The party's realm, read from where it stands, and whether it just changed:
// the first reading only remembers (a table opened is not an arrival), a
// table with no current place keeps what it had, and a different realm from
// the one remembered is an arrival there.
export function realmArrival(
  remembered: string | undefined,
  standing: string | undefined,
): { remembered: string | undefined; arrived: string | null } {
  if (standing === undefined) {
    return { remembered, arrived: null };
  }
  if (remembered === undefined || remembered === standing) {
    return { remembered: standing, arrived: null };
  }
  return { remembered: standing, arrived: standing };
}

// The area list's rows in realm groups, in the realms' own tree order, each
// group keeping its rows' order; rows in a realm the viewer cannot see come
// last under the empty id.
export function groupByRealm<Row>(
  rows: readonly Row[],
  realmOf: (row: Row) => string,
  realms: readonly RealmEntry[],
): Array<{ realmId: string; known: boolean; rows: Row[] }> {
  const order = realmTree(realms).map(({ realm }) => realm.id);
  const known = new Set(order);
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const id = known.has(realmOf(row)) ? realmOf(row) : "\u0000";
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  return [...order, "\u0000"]
    .filter((id) => groups.has(id))
    .map((id) => ({ realmId: id === "\u0000" ? "" : id, known: id !== "\u0000", rows: groups.get(id) ?? [] }));
}
