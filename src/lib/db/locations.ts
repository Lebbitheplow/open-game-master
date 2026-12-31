import { textKey } from "@/lib/language/text-logic";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { parseNpcState, partyFollowers } from "@/lib/dm/npc-state-logic";
import { samePlaceName } from "@/lib/overworld/place-name-logic";
import { placeTree } from "@/lib/overworld/places";
import type { GeneratedImage } from "@/lib/types";

// Structured location state: the DM records each area's layout and exits so
// narration stays spatially consistent and maps render per area.

export type CampaignLocation = {
  id: string;
  campaignId: string;
  name: string;
  layoutDescription: string;
  connections: string[];
  visited: boolean;
  isCurrent: boolean;
  mapImage: GeneratedImage | null;
  // Why the last map render failed, while the place has no map. Kept so a
  // reload shows the failure instead of a placeholder that never ends.
  mapFailed: string | null;
  // A render is queued or running for a place with no map, so the narration
  // that introduced it is still charting it.
  mapPending: boolean;
  // The prepared map this place stands on, when the DM linked one, and the
  // sound it makes (docs/vtt-parity-implementation-plan.md section 3.5).
  preparedMapId: string | null;
  ambience: { bed: string; music: string } | null;
  // The bigger place this one is part of (issue 548): that place's name, or
  // null or "" for a place of its own ("" when the DM said so). Written when
  // the place is made (src/lib/dm/place-filing.ts), by the DM, or once by the
  // upgrade; read through src/lib/overworld/places.ts.
  parentName: string | null;
  // The realm the place lies in (issue 1352, src/lib/realms/realm-logic.ts):
  // "" for the campaign's home realm. A part lies in its place's realm.
  realmId: string;
  // Kept off the players' Region map until the party reaches it or the GM
  // shows it (src/lib/overworld/place-visibility.ts).
  hidden: boolean;
  // The names it had before a rename everywhere (src/lib/codex/rename.ts),
  // which still find it.
  aliases: string[];
  createdAt: string;
  updatedAt: string;
};

type LocationRow = {
  id: string;
  campaign_id: string;
  name: string;
  layout_description: string;
  connections_json: string;
  visited: number;
  is_current: number;
  map_image_json: string | null;
  prepared_map_id: string | null;
  ambience_json: string | null;
  parent_name: string | null;
  realm_id?: string | null;
  hidden?: number | null;
  aliases_json?: string | null;
  created_at: string;
  updated_at: string;
};

// map_image_json holds the map, or, while there is none, why the last render
// failed ({ failed }) or when the one on its way was queued ({ pending }):
// both need to outlive their ephemeral media_status without a column of
// their own.
type StoredMap = GeneratedImage | { failed: string } | { pending: string };

function storedMap(raw: string | null): Pick<CampaignLocation, "mapImage" | "mapFailed" | "mapPending"> {
  const stored = parseJson<StoredMap | null>(raw, null);
  if (stored && "url" in stored) {
    return { mapImage: stored, mapFailed: null, mapPending: false };
  }
  return {
    mapImage: null,
    mapFailed: stored && "failed" in stored && typeof stored.failed === "string" ? stored.failed : null,
    mapPending: Boolean(stored && "pending" in stored),
  };
}

function mapLocation(row: LocationRow): CampaignLocation {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    name: row.name,
    layoutDescription: row.layout_description,
    connections: parseJson<string[]>(row.connections_json, []),
    visited: Boolean(row.visited),
    isCurrent: Boolean(row.is_current),
    ...storedMap(row.map_image_json),
    preparedMapId: row.prepared_map_id ?? null,
    ambience: parseJson<{ bed: string; music: string } | null>(row.ambience_json ?? "", null),
    parentName: typeof row.parent_name === "string" ? row.parent_name : null,
    realmId: row.realm_id ?? "",
    hidden: Boolean(row.hidden),
    aliases: parseJson<string[]>(row.aliases_json ?? "[]", []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function getLocation(id: string): CampaignLocation | null {
  const row = getDatabase().prepare(`SELECT * FROM locations WHERE id = ?`).get(id) as
    | LocationRow
    | undefined;
  return row ? mapLocation(row) : null;
}

// Compared in JavaScript, by Unicode case and form (src/lib/language): SQLite's
// NOCASE folds ASCII only, so "église" after "Église" would be a second place.
// A name the place had before a rename everywhere finds it too, after every
// place's own name: the story that still says the old name means this place,
// never a second one of that name.
export function getLocationByName(campaignId: string, name: string): CampaignLocation | null {
  const wanted = textKey(name);
  const places = listLocations(campaignId);
  // Every place's own name is listed before any former one, so a name a
  // place has now wins over the same name another place used to have.
  const names = [
    ...places.map((location) => ({ name: location.name, location })),
    ...places.flatMap((location) => location.aliases.map((alias) => ({ name: alias, location }))),
  ];
  const exact = names.find((entry) => textKey(entry.name) === wanted)?.location;
  if (exact || !wanted) {
    return exact ?? null;
  }
  // Then by a name that only leaves out, or adds, what kind of place it is
  // (place-name-logic.ts): "the third lamp" is the "Tower of the Third Lamp" on
  // record. One place only.
  const loose = [...new Set(names.filter((entry) => samePlaceName(entry.name, name)).map((entry) => entry.location))];
  return loose.length === 1 ? loose[0] : null;
}

export function listLocations(campaignId: string): CampaignLocation[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM locations WHERE campaign_id = ? ORDER BY updated_at DESC`)
    .all(campaignId) as LocationRow[];
  return rows.map(mapLocation);
}

export function getCurrentLocation(campaignId: string): CampaignLocation | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM locations WHERE campaign_id = ? AND is_current = 1 LIMIT 1`)
    .get(campaignId) as LocationRow | undefined;
  return row ? mapLocation(row) : null;
}

// Moving to a place already on record (usually a return) adds routes rather
// than replacing them: away from a place the model never sees its recorded
// exits, so what it passes on the way back is a fresh guess that would drop
// the routes already known. update_location remains the way to revise them.
// Names are compared folded, as places are (getLocationByName).
export function withNewNames(known: string[], added: string[]): string[] {
  const seen = new Set(known.map(textKey));
  const merged = [...known];
  for (const name of added) {
    const folded = textKey(name);
    if (!seen.has(folded)) {
      seen.add(folded);
      merged.push(name);
    }
  }
  return merged;
}

// Create-or-update by name, mark it current + visited, clear other currents.
export function upsertCurrentLocation(input: {
  campaignId: string;
  name: string;
  layoutDescription?: string;
  connections?: string[];
  // Who travels with the party comes along. While it is split up
  // (src/lib/dm/party-split.ts followersOf) that is only those at the places
  // named here, the ones the move leaves nobody of the party at: none of
  // them when a scout goes ahead or the scene cuts to the others.
  followers?: boolean | string[];
  // The realm a place made here lies in. Absent: the realm the party stood
  // in, so a walk never leaves the realm it started in.
  realmId?: string;
}): CampaignLocation {
  const db = getDatabase();
  const now = nowIso();
  const existing = getLocationByName(input.campaignId, input.name);
  const realmId = input.realmId ?? getCurrentLocation(input.campaignId)?.realmId ?? "";

  const apply = db.transaction(() => {
    db.prepare(`UPDATE locations SET is_current = 0 WHERE campaign_id = ?`).run(input.campaignId);
    if (existing) {
      db.prepare(
        `
          UPDATE locations SET
            layout_description = ?, connections_json = ?, visited = 1,
            is_current = 1, updated_at = ?
          WHERE id = ?
        `,
      ).run(
        input.layoutDescription?.trim() || existing.layoutDescription,
        JSON.stringify(
          input.connections ? withNewNames(existing.connections, input.connections) : existing.connections,
        ),
        now,
        existing.id,
      );
      return existing.id;
    }
    const id = crypto.randomUUID();
    db.prepare(
      `
        INSERT INTO locations (
          id, campaign_id, name, layout_description, connections_json,
          visited, is_current, realm_id, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, 1, 1, ?, ?, ?)
      `,
    ).run(
      id,
      input.campaignId,
      input.name.trim().slice(0, 80),
      (input.layoutDescription ?? "").trim().slice(0, 2_000),
      JSON.stringify(input.connections ?? []),
      realmId,
      now,
      now,
    );
    return id;
  });

  const id = apply();
  if (input.followers !== false) {
    followParty(input.campaignId, input.name.trim().slice(0, 80), Array.isArray(input.followers) ? input.followers : null);
  }
  const location = getLocation(id);
  if (!location) {
    throw new Error("Failed to upsert location.");
  }
  return location;
}

export function updateCurrentLocationDetails(
  campaignId: string,
  patch: { layoutDescription?: string; connections?: string[] },
): CampaignLocation | null {
  const current = getCurrentLocation(campaignId);
  if (!current) {
    return null;
  }
  getDatabase()
    .prepare(
      `UPDATE locations SET layout_description = ?, connections_json = ?, updated_at = ? WHERE id = ?`,
    )
    .run(
      (patch.layoutDescription ?? current.layoutDescription).trim().slice(0, 2_000),
      JSON.stringify(patch.connections ?? current.connections),
      nowIso(),
      current.id,
    );
  return getLocation(current.id);
}

// Some of the party stand there while the scene is elsewhere, so it is no
// place they have only heard of; or nobody ever stood there after all
// (src/lib/dm/place-correction.ts).
export function markLocationVisited(locationId: string, visited = true): CampaignLocation | null {
  getDatabase().prepare(`UPDATE locations SET visited = ?, updated_at = ? WHERE id = ?`).run(visited ? 1 : 0, nowIso(), locationId);
  return getLocation(locationId);
}

// A place the party has not been to yet: named on the map, unvisited, and
// not where anyone is standing. This is how a DM populates a region before
// play, and how a described overworld's starting locations arrive. Returns
// the existing row untouched when the name is already known, so re-running a
// description never duplicates a town.
export function insertKnownLocation(input: {
  campaignId: string;
  name: string;
  layoutDescription?: string;
  connections?: string[];
  // The realm it lies in; absent, the realm the party stands in.
  realmId?: string;
}): CampaignLocation | null {
  const name = input.name.trim().slice(0, 80);
  if (!name) {
    return null;
  }
  const existing = getLocationByName(input.campaignId, name);
  if (existing) {
    return existing;
  }
  const id = crypto.randomUUID();
  const now = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO locations (
         id, campaign_id, name, layout_description, connections_json,
         visited, is_current, realm_id, created_at, updated_at
       )
       VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`,
    )
    .run(
      id,
      input.campaignId,
      name,
      (input.layoutDescription ?? "").trim().slice(0, 2_000),
      JSON.stringify(input.connections ?? []),
      input.realmId ?? getCurrentLocation(input.campaignId)?.realmId ?? "",
      now,
      now,
    );
  return getLocation(id);
}

// Renames a place and repoints every connection and every part that named
// it. Both are stored as names rather than ids, so a rename that touched
// only this row would quietly cut the location out of the overworld's route
// graph and set its parts loose on the region map. Returns null when the
// name is taken or the location is gone.
export function renameLocation(
  campaignId: string,
  locationId: string,
  name: string,
): CampaignLocation | null {
  const trimmed = name.trim().slice(0, 80);
  const location = getLocation(locationId);
  if (!trimmed || !location || location.campaignId !== campaignId) {
    return null;
  }
  if (textKey(trimmed) === textKey(location.name)) {
    return location;
  }
  const clash = getLocationByName(campaignId, trimmed);
  if (clash && clash.id !== locationId) {
    return null;
  }
  const db = getDatabase();
  const now = nowIso();
  db.transaction(() => {
    db.prepare(`UPDATE locations SET name = ?, updated_at = ? WHERE id = ?`).run(
      trimmed,
      now,
      locationId,
    );
    for (const other of listLocations(campaignId)) {
      if (other.id === locationId) {
        continue;
      }
      const repointed = other.connections.map((connection) =>
        textKey(connection) === textKey(location.name) ? trimmed : connection,
      );
      if (repointed.join("\u0000") !== other.connections.join("\u0000")) {
        db.prepare(`UPDATE locations SET connections_json = ? WHERE id = ?`).run(
          JSON.stringify(repointed),
          other.id,
        );
      }
      if (other.parentName && textKey(other.parentName) === textKey(location.name)) {
        db.prepare(`UPDATE locations SET parent_name = ? WHERE id = ?`).run(trimmed, other.id);
      }
    }
  })();
  return getLocation(locationId);
}

// Files a place under a bigger one, or ("") says it stands on its own. The
// bigger place has to be another place on record and not one of this
// place's own parts, which would make a loop. Stored under the bigger
// place's own spelling, so the folded comparison is only ever needed once.
export function setLocationParent(
  campaignId: string,
  locationId: string,
  parentName: string,
): CampaignLocation | { error: string } {
  const location = getLocation(locationId);
  if (!location || location.campaignId !== campaignId) {
    return { error: "That place is not in this campaign." };
  }
  const wanted = parentName.trim();
  let stored = "";
  if (wanted) {
    const places = listLocations(campaignId);
    const parent = places.find((place) => textKey(place.name) === textKey(wanted));
    if (!parent) {
      return { error: `There is no place called ${wanted} yet.` };
    }
    if (parent.id === location.id) {
      return { error: "A place cannot be part of itself." };
    }
    if (placeTree(places).descendantsOf(location.id).includes(parent.id)) {
      return { error: `${parent.name} is already part of ${location.name}.` };
    }
    // A room cannot sit in a town across the sea (issue 1352): a part lies in
    // its place's realm, so the two must already share one.
    if ((parent.realmId ?? "") !== (location.realmId ?? "")) {
      return { error: `${parent.name} lies in another realm than ${location.name}.` };
    }
    stored = parent.name;
  }
  getDatabase()
    .prepare(`UPDATE locations SET parent_name = ?, updated_at = ? WHERE id = ?`)
    .run(stored, nowIso(), location.id);
  return getLocation(location.id)!;
}

// The GM's word on whether players see a place before the party gets
// there. Showing it clears the mark for good: a place the party has seen on
// their map does not vanish again when the party leaves it.
export function setLocationHidden(campaignId: string, locationId: string, hidden: boolean): CampaignLocation | null {
  const location = getLocation(locationId);
  if (!location || location.campaignId !== campaignId) {
    return null;
  }
  getDatabase()
    .prepare(`UPDATE locations SET hidden = ?, updated_at = ? WHERE id = ?`)
    .run(hidden ? 1 : 0, nowIso(), location.id);
  return getLocation(location.id);
}

// The DM named the bigger place an area is part of (move_party or
// update_location's partOf): files the area under it, making the bigger
// place first when it is new. It is made the way a described region's places
// are, unvisited and nobody's current location, because the party stands in
// one of its parts and the region map counts that as being there. `created`
// is what tells the caller to place it on the map and announce it.
export function fileUnderPlace(
  campaignId: string,
  locationId: string,
  parentName: string,
): { location: CampaignLocation; parent: CampaignLocation; created: boolean } | { error: string } {
  const name = parentName.trim().slice(0, 80);
  const location = getLocation(locationId);
  if (!name || !location) {
    return { error: "No bigger place was named." };
  }
  if (textKey(name) === textKey(location.name)) {
    return { error: "A place cannot be part of itself." };
  }
  const known = getLocationByName(campaignId, name);
  const parent = known ?? insertKnownLocation({ campaignId, name, realmId: location.realmId });
  if (!parent) {
    return { error: "No bigger place was named." };
  }
  const filed = setLocationParent(campaignId, location.id, parent.name);
  if ("error" in filed) {
    return filed;
  }
  return { location: filed, parent: getLocation(parent.id) ?? parent, created: !known };
}

// null takes the map away: the panel shows the stand-in plate for the kind
// of place it is until somebody draws or uploads another.
export function setLocationMap(locationId: string, image: GeneratedImage | null): boolean {
  const result = getDatabase()
    .prepare(`UPDATE locations SET map_image_json = ?, updated_at = ? WHERE id = ?`)
    .run(image ? JSON.stringify(image) : null, nowIso(), locationId);
  return result.changes > 0;
}

// A map render failed. Recorded only while the place has no map: a failed
// redraw leaves the map it already had. Not a change to the place itself, so
// updated_at (the panel's order) is left alone.
export function setLocationMapFailed(locationId: string, reason: string): boolean {
  const location = getLocation(locationId);
  if (!location || location.mapImage) {
    return false;
  }
  getDatabase()
    .prepare(`UPDATE locations SET map_image_json = ? WHERE id = ?`)
    .run(JSON.stringify({ failed: reason } satisfies StoredMap), locationId);
  return true;
}

// A new render is on its way to a place with no map: an old failure no
// longer describes the place, and until the render lands or fails, a reload
// still shows the narration charting it. A place with a map keeps it while
// a redraw waits. True when what is stored changed.
export function setLocationMapPending(locationId: string): boolean {
  const location = getLocation(locationId);
  if (!location || location.mapImage || location.mapPending) {
    return false;
  }
  getDatabase()
    .prepare(`UPDATE locations SET map_image_json = ? WHERE id = ?`)
    .run(JSON.stringify({ pending: nowIso() } satisfies StoredMap), locationId);
  return true;
}

// Renders a stopped process had queued or running. The queue lived in its
// memory, so none of them is coming: each place gets the failure, which
// shows the reason and leaves the redraw to the Map panel, instead of a
// placeholder that charts forever. How many places that was.
export function failPendingLocationMaps(reason: string): number {
  return getDatabase()
    .prepare(`UPDATE locations SET map_image_json = ? WHERE map_image_json LIKE '{"pending":%'`)
    .run(JSON.stringify({ failed: reason } satisfies StoredMap)).changes;
}

// Link a place to a prepared map and a sound, or clear either with null.
export function setLocationLinks(
  locationId: string,
  links: { preparedMapId?: string | null; ambience?: { bed: string; music: string } | null },
) {
  const db = getDatabase();
  if (links.preparedMapId !== undefined) {
    db.prepare(`UPDATE locations SET prepared_map_id = ?, updated_at = ? WHERE id = ?`).run(
      links.preparedMapId,
      nowIso(),
      locationId,
    );
  }
  if (links.ambience !== undefined) {
    db.prepare(`UPDATE locations SET ambience_json = ?, updated_at = ? WHERE id = ?`).run(
      links.ambience ? JSON.stringify(links.ambience) : null,
      nowIso(),
      locationId,
    );
  }
}

// What points at a place by name or by id, let go before the place itself is
// deleted (src/lib/db/world-forge.ts deleteWorldEntity): its name wherever
// another place lists it as a way out, and the lines of the transcript that
// linked its map. For a place that was never part of the story (one a
// mistaken split made, src/lib/dm/party-split.ts); the caller has checked
// that nothing stands on it. False when it is the place the party is at, or
// gone.
export function unlinkLocation(campaignId: string, locationId: string): boolean {
  const location = getLocation(locationId);
  if (!location || location.campaignId !== campaignId || location.isCurrent) {
    return false;
  }
  const db = getDatabase();
  const now = nowIso();
  db.transaction(() => {
    for (const other of listLocations(campaignId)) {
      if (other.id !== locationId && other.connections.some((name) => textKey(name) === textKey(location.name))) {
        db.prepare(`UPDATE locations SET connections_json = ?, updated_at = ? WHERE id = ?`).run(
          JSON.stringify(other.connections.filter((name) => textKey(name) !== textKey(location.name))),
          now,
          other.id,
        );
      }
    }
    db.prepare(`UPDATE campaign_messages SET location_id = NULL WHERE campaign_id = ? AND location_id = ?`).run(campaignId, locationId);
    // And where a passage says the scene stood as it was told
    // (schema/campaign-columns.ts told_at_location_id): the Codex and the
    // export pass over an id that names no place, but a row should not keep
    // pointing at one that is gone.
    db.prepare(`UPDATE campaign_messages SET told_at_location_id = NULL WHERE campaign_id = ? AND told_at_location_id = ?`).run(campaignId, locationId);
    db.prepare(`UPDATE dm_turns SET location_id = NULL WHERE campaign_id = ? AND location_id = ?`).run(campaignId, locationId);
  })();
  return true;
}

// A generated place's description, written only when the place had none
// (docs/vtt-parity-implementation-plan.md 12.1).
export function setLocationLayout(locationId: string, layoutDescription: string): CampaignLocation | null {
  getDatabase()
    .prepare(`UPDATE locations SET layout_description = ?, updated_at = ? WHERE id = ?`)
    .run(layoutDescription.slice(0, 2000), nowIso(), locationId);
  return getLocation(locationId);
}

// Whoever travels with the party, and the prisoners it keeps, are where it
// is now (npc_state, src/lib/dm/npc-state-logic.ts): their place follows on
// every move, so a man tied on the cart is never left "at the mill" in the
// record. Raw rows, not src/lib/db/npcs.ts, which this module must not pull in.
export function followParty(campaignId: string, place: string, from: string[] | null) {
  if (from && !from.length) {
    return;
  }
  const left = from ? new Set(from.map(textKey)) : null;
  const db = getDatabase();
  const rows = db
    .prepare(`SELECT id, name, aliases_json, state_json, location FROM npcs WHERE campaign_id = ? AND archived = 0 AND state_json != ''`)
    .all(campaignId) as Array<{ id: string; name: string; aliases_json: string; state_json: string; location: string }>;
  if (!rows.length) {
    return;
  }
  // A prisoner's keeper may be any tracked NPC, state or none.
  const keepers = db
    .prepare(`SELECT id, name, aliases_json FROM npcs WHERE campaign_id = ? AND archived = 0 AND state_json = ''`)
    .all(campaignId) as Array<{ id: string; name: string; aliases_json: string }>;
  const candidates = [
    ...rows.map((row) => ({ id: row.id, name: row.name, aliases: parseJson<string[]>(row.aliases_json, []), state: parseNpcState(row.state_json) })),
    ...keepers.map((row) => ({ id: row.id, name: row.name, aliases: parseJson<string[]>(row.aliases_json, []), state: parseNpcState("") })),
  ];
  // The party's characters, companions too: a prisoner one of them holds
  // comes along; one held by somebody nobody tracks stays (issue 1466).
  const party = (db.prepare(`SELECT name FROM character_sheets WHERE campaign_id = ?`).all(campaignId) as Array<{ name: string }>).map((row) => row.name);
  const move = db.prepare(`UPDATE npcs SET location = ?, updated_at = ? WHERE id = ?`);
  const now = nowIso();
  for (const id of partyFollowers(candidates, party)) {
    const at = rows.find((row) => row.id === id)?.location;
    if (at !== place && (!left || left.has(textKey(at ?? "")))) {
      move.run(place, now, id);
    }
  }
}
