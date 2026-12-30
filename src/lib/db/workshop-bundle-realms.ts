import { getDatabase, parseJson } from "@/lib/db/core";
import { createCrossing, createRealm, listRealms, updateRealm } from "@/lib/db/realms";
import { OVERWORLD_TERRAIN_PATTERN, normalizeOverworldParams } from "@/lib/overworld/logic";
import { normalizeLabels as normalizeOverworldLabels, normalizePaths, normalizeSize } from "@/lib/overworld/features";
import { moveKingdomRulers, normalizeKingdoms } from "@/lib/overworld/kingdoms";
import { HOME_REALM, crossingKindOf, realmKindOf } from "@/lib/realms/realm-logic";
import { dedupeName } from "@/lib/workshop/import";
import { textKey } from "@/lib/language/text-logic";
import type { BundleCrossing, BundleRealm, BundleRegion } from "@/lib/workshop/bundle-realm-schema";

// The lands of a workshop in and out of a bundle (issue 1352): every realm
// with its own region map, and the crossings between them. Split from
// src/lib/db/workshop-bundle-export.ts and workshop-bundle.ts, which call
// these.
//
// A realm travels under its own id as its ref. Ids are random and say
// nothing about the source, and keeping them means the places, lore and
// factions that name a realm land on it without a second lookup. The home
// realm is ref "", and its map stays the bundle's `overworld`, so a server
// from before realms still reads the home map of a bundle with several.

type Row = Record<string, unknown>;

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

// One stored region map (an overworld_maps row or a realm's row) in the
// bundle's words: its anchors as indexes into the bundle's places, its
// backdrop inline. An anchor whose place is not in the bundle stays behind,
// and the map places it again as the party travels. A kingdom's ruler
// travels as its faction's place in the bundle's list ("#2"), as a World
// ref does (src/lib/db/world-forge-bundle.ts), and one whose faction is not
// in the bundle stays behind.
export function regionForBundle(
  row: Row,
  locationIndex: Map<string, number>,
  loadImage: (path: unknown) => string,
  factionIndex: Map<string, number> = new Map(),
): BundleRegion {
  return {
    seed: Number(row.seed) || 0,
    width: Number(row.width) || 1,
    height: Number(row.height) || 1,
    terrain: str(row.terrain),
    params: parseJson<Record<string, unknown>>(str(row.params_json, "{}") || "{}", {}),
    notes: str(row.notes),
    pins: parseJson<unknown[]>(str(row.pins_json, "[]"), []),
    paths: parseJson<unknown[]>(str(row.paths_json, "[]"), []),
    labels: parseJson<unknown[]>(str(row.labels_json, "[]"), []),
    kingdoms: moveKingdomRulers(parseJson<unknown>(str(row.kingdoms_json) || "null", null), (ruler) => {
      const index = factionIndex.get(ruler);
      return index === undefined ? null : `#${index}`;
    }) as BundleRegion["kingdoms"],
    anchors: Object.entries(parseJson<Record<string, { x?: unknown; y?: unknown }>>(str(row.anchors_json, "{}"), {}))
      .map(([locationId, xy]) => ({
        location: locationIndex.get(locationId) ?? -1,
        x: Math.round(Number(xy?.x) || 0),
        y: Math.round(Number(xy?.y) || 0),
      }))
      .filter((anchor) => anchor.location >= 0),
    backdrop: loadImage(row.backdrop_path),
  };
}

// The region map. Its size is held to what the map tools accept, its
// terrain to that size and to the tile alphabet, and everything drawn over
// it is normalised against it; an anchor names a place by index, and one
// that lands nowhere is dropped (src/lib/db/overworld.ts places it again).
// Returns whether a map was written: a malformed one is skipped, not fatal.
// The home realm's map is the overworld_maps row; any other realm's lives in
// its own realms row, which writeBundleRealms made first.
export function insertBundleOverworld(
  workshopId: string,
  region: BundleRegion,
  locationIds: string[],
  backdrop: string,
  now: string,
  realmId: string = HOME_REALM,
  // The ids the bundle's factions landed as, in the bundle's order, for the
  // kingdoms' rulers.
  factionIds: readonly string[] = [],
): boolean {
  const size = normalizeSize(region, { width: region.width, height: region.height });
  if (
    size.width !== region.width ||
    size.height !== region.height ||
    region.terrain.length !== size.width * size.height ||
    !OVERWORLD_TERRAIN_PATTERN.test(region.terrain)
  ) {
    return false;
  }
  const anchors: Record<string, { x: number; y: number }> = {};
  for (const anchor of region.anchors) {
    const id = locationIds[anchor.location];
    if (id && anchor.x >= 0 && anchor.y >= 0 && anchor.x < size.width && anchor.y < size.height) {
      anchors[id] = { x: anchor.x, y: anchor.y };
    }
  }
  const pins = region.pins.slice(0, 40).flatMap((raw) => {
    const pin = (raw ?? {}) as { id?: unknown; x?: unknown; y?: unknown; label?: unknown; hidden?: unknown };
    const x = Math.round(Number(pin.x));
    const y = Math.round(Number(pin.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return [];
    }
    return [{
      id: crypto.randomUUID(),
      x: Math.min(size.width - 1, Math.max(0, x)),
      y: Math.min(size.height - 1, Math.max(0, y)),
      label: String(pin.label ?? "").slice(0, 60),
      // A pin the author kept from the players stays kept (overworld.ts).
      ...(pin.hidden === true ? { hidden: true as const } : {}),
    }];
  });
  const values = [
    region.seed >>> 0,
    size.width,
    size.height,
    region.terrain,
    JSON.stringify(anchors),
    JSON.stringify(pins),
    JSON.stringify(normalizeOverworldParams(region.params)),
    region.notes.slice(0, 4_000),
    JSON.stringify(normalizePaths(region.paths, size.width, size.height)),
    JSON.stringify(normalizeOverworldLabels(region.labels, size.width, size.height)),
    region.kingdoms
      ? JSON.stringify(
          normalizeKingdoms(
            // Only a faction the bundle carried: an id from another server
            // names nothing here.
            moveKingdomRulers(region.kingdoms, (ruler) => (/^#\d+$/.test(ruler) ? factionIds[Number(ruler.slice(1))] || null : null)),
            size.width,
            size.height,
          ),
        )
      : "",
    backdrop,
  ];
  if (realmId !== HOME_REALM) {
    return (
      getDatabase()
        .prepare(
          `UPDATE realms SET seed = ?, width = ?, height = ?, terrain = ?, anchors_json = ?, pins_json = ?, params_json = ?,
             party_xy_json = '', notes = ?, paths_json = ?, labels_json = ?, kingdoms_json = ?, backdrop_path = ?, updated_at = ?
           WHERE campaign_id = ? AND id = ?`,
        )
        .run(...values, now, workshopId, realmId).changes > 0
    );
  }
  getDatabase()
    .prepare(
      `INSERT OR REPLACE INTO overworld_maps
         (campaign_id, seed, width, height, terrain, anchors_json, pins_json, params_json,
          party_xy_json, notes, paths_json, labels_json, kingdoms_json, backdrop_path, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(workshopId, ...values, now, now);
  return true;
}

// The workshop's realms and crossings, for its bundle. Empty for a workshop
// of one land that never named it, which is every workshop made before
// realms: its bundle is the bundle it always was.
export function realmsForBundle(
  workshopId: string,
  locationIndex: Map<string, number>,
  loadImage: (path: unknown) => string,
  factionIndex: Map<string, number> = new Map(),
): { realms: BundleRealm[]; crossings: BundleCrossing[] } {
  const db = getDatabase();
  const rows = db.prepare(`SELECT * FROM realms WHERE campaign_id = ? ORDER BY created_at, id`).all(workshopId) as Row[];
  const realms = rows.map((row) => ({
    ref: str(row.id),
    name: str(row.name),
    kind: realmKindOf(row.kind),
    parent: str(row.parent_id),
    climate: str(row.climate),
    danger: Math.max(0, Math.min(400, Math.round(Number(row.danger ?? 100)))),
    flavor: str(row.flavor),
    discovered: Number(row.discovered) === 1,
    // The home realm's map is `overworld`; a realm with no terrain has no
    // map drawn yet.
    map: row.id !== HOME_REALM && str(row.terrain) ? regionForBundle(row, locationIndex, loadImage, factionIndex) : null,
  }));
  const crossings = (db.prepare(`SELECT * FROM crossings WHERE campaign_id = ? ORDER BY created_at, id`).all(workshopId) as Row[]).flatMap((row) => {
    const kind = crossingKindOf(row.kind);
    return kind
      ? [{
          ref: str(row.id),
          kind,
          from: str(row.from_realm),
          to: str(row.to_realm),
          fromPlace: str(row.from_place),
          toPlace: str(row.to_place),
          miles: Math.max(0, Math.min(100_000, Number(row.miles) || 0)),
          requirement: str(row.requirement),
          known: Number(row.known) === 1,
        }]
      : [];
  });
  return { realms, crossings };
}

// The realms a bundle names, made in the new workshop before its places, so
// every place, lore entry and faction can be filed in its own. Each keeps
// its ref as its id where the id is free; a repeated name is numbered, as a
// repeated place is. Returns the id each ref became ("" for the home realm
// and for a ref the bundle never defined, which falls to the home realm),
// and the refs that landed somewhere, for the crossings between them.
export function writeBundleRealms(
  workshopId: string,
  realms: readonly BundleRealm[],
): { realmFor: (ref: string) => string; landed: ReadonlySet<string>; written: number } {
  const ids = new Map<string, string>([[HOME_REALM, HOME_REALM]]);
  const taken = new Set(listRealms(workshopId).map((realm) => textKey(realm.name)).filter(Boolean));
  let written = 0;
  for (const realm of realms) {
    if (realm.ref === HOME_REALM) {
      // The home realm only takes its name and its nature: its map is the
      // bundle's `overworld`.
      const home = updateRealm(workshopId, HOME_REALM, {
        name: realm.name ? dedupeName(realm.name, taken) : "",
        kind: realm.kind,
        climate: realm.climate,
        danger: realm.danger,
        flavor: realm.flavor,
      });
      if (!("error" in home)) written += 1;
      continue;
    }
    if (ids.has(realm.ref)) {
      continue;
    }
    const made = createRealm(workshopId, {
      id: realm.ref,
      name: dedupeName(realm.name || "Realm", taken),
      kind: realm.kind,
      climate: realm.climate,
      danger: realm.danger,
      flavor: realm.flavor,
      discovered: realm.discovered,
    });
    if ("error" in made) {
      continue;
    }
    ids.set(realm.ref, made.id);
    written += 1;
  }
  // Parents once every realm exists, so a bundle may list a continent before
  // its world. updateRealm refuses a loop a hand edit wrote.
  for (const realm of realms) {
    const id = ids.get(realm.ref);
    const parent = realm.parent ? ids.get(realm.parent) : undefined;
    if (id && parent !== undefined && parent !== id) {
      updateRealm(workshopId, id, { parentId: parent });
    }
  }
  return { realmFor: (ref) => ids.get(ref) ?? HOME_REALM, landed: new Set(ids.keys()), written };
}

// The region map of every realm that carries one, its anchors resolved to
// the places as they landed. Returns how many maps were written; a malformed
// one is skipped, as the home map is.
export function writeBundleRealmMaps(
  workshopId: string,
  realms: readonly BundleRealm[],
  realmFor: (ref: string) => string,
  locationIds: string[],
  backdrops: string[],
  now: string,
  factionIds: readonly string[] = [],
): number {
  let written = 0;
  realms.forEach((realm, index) => {
    const id = realmFor(realm.ref);
    if (realm.map && id !== HOME_REALM && insertBundleOverworld(workshopId, realm.map, locationIds, backdrops[index] ?? "", now, id, factionIds)) {
      written += 1;
    }
  });
  return written;
}

// The crossings, each between the realms its ends became. One whose end did
// not land, or one the SRD has no such way for (no ship to another plane,
// realm-logic.ts crossingRefusal), is dropped and counted.
export function writeBundleCrossings(
  workshopId: string,
  crossings: readonly BundleCrossing[],
  realmFor: (ref: string) => string,
  known: ReadonlySet<string>,
): { written: number; dropped: number } {
  let written = 0;
  let dropped = 0;
  for (const crossing of crossings) {
    if (!known.has(crossing.from) || !known.has(crossing.to)) {
      dropped += 1;
      continue;
    }
    const made = createCrossing(workshopId, {
      id: crossing.ref || undefined,
      kind: crossing.kind,
      fromRealm: realmFor(crossing.from),
      toRealm: realmFor(crossing.to),
      fromPlace: crossing.fromPlace,
      toPlace: crossing.toPlace,
      miles: crossing.miles,
      requirement: crossing.requirement,
      known: crossing.known,
    });
    if ("error" in made) {
      dropped += 1;
    } else {
      written += 1;
    }
  }
  return { written, dropped };
}
