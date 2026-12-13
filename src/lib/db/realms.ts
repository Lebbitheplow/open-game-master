import { getDatabase, nowIso } from "@/lib/db/core";
import { textKey } from "@/lib/language/text-logic";
import {
  HOME_REALM,
  clampDanger,
  crossingKindOf,
  crossingRefusal,
  newCrossingId,
  newRealmId,
  realmKindOf,
  type Crossing,
  type CrossingKind,
  type Realm,
  type RealmKind,
} from "@/lib/realms/realm-logic";
import { getCurrentLocation, getLocation, listLocations } from "@/lib/db/locations";
import { placeTree } from "@/lib/overworld/places";

// Realm and crossing rows (issue 1352). The rules live in
// src/lib/realms/realm-logic.ts; the region map columns of a realm are read
// and written by src/lib/db/overworld.ts, which knows the home realm's map
// lives in overworld_maps.

type RealmRow = {
  campaign_id: string;
  id: string;
  name: string;
  kind: string;
  parent_id: string;
  climate: string;
  danger: number;
  flavor: string;
  pack_id?: string;
  discovered: number;
  created_at: string;
  updated_at: string;
};

type CrossingRow = {
  id: string;
  campaign_id: string;
  kind: string;
  from_realm: string;
  to_realm: string;
  from_place: string;
  to_place: string;
  miles: number;
  requirement: string;
  known: number;
  created_at: string;
  updated_at: string;
};

function mapRealm(row: RealmRow): Realm {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    name: row.name,
    kind: realmKindOf(row.kind),
    parentId: row.parent_id,
    climate: row.climate,
    danger: clampDanger(row.danger),
    flavor: row.flavor,
    packId: row.pack_id ?? "",
    // The home realm is where the table starts: never a secret.
    discovered: row.id === HOME_REALM || Boolean(row.discovered),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCrossing(row: CrossingRow): Crossing {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    kind: crossingKindOf(row.kind) ?? "portal",
    fromRealm: row.from_realm,
    toRealm: row.to_realm,
    fromPlace: row.from_place,
    toPlace: row.to_place,
    miles: Math.max(0, Number(row.miles) || 0),
    requirement: row.requirement,
    known: Boolean(row.known),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// The home realm as it stands when nobody has named it: a land with no name
// of its own, which every screen shows as the campaign's home.
function unnamedHome(campaignId: string): Realm {
  return {
    id: HOME_REALM,
    campaignId,
    name: "",
    kind: "realm",
    parentId: "",
    climate: "",
    danger: 100,
    flavor: "",
    packId: "",
    discovered: true,
    createdAt: "",
    updatedAt: "",
  };
}

// Every realm of the campaign, the home realm first (named or not), then the
// rest in the order they were made.
export function listRealms(campaignId: string): Realm[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM realms WHERE campaign_id = ? ORDER BY created_at, id`)
    .all(campaignId) as RealmRow[];
  const realms = rows.map(mapRealm);
  const home = realms.find((realm) => realm.id === HOME_REALM) ?? unnamedHome(campaignId);
  return [home, ...realms.filter((realm) => realm.id !== HOME_REALM)];
}

// Whether the campaign spans more than its home realm. Everything realm-shaped
// a single-realm table would otherwise see (the realm line in the GM's state,
// the map's breadcrumb) is held back until this is true.
export function hasRealms(campaignId: string): boolean {
  const row = getDatabase()
    .prepare(`SELECT 1 FROM realms WHERE campaign_id = ? AND id <> '' LIMIT 1`)
    .get(campaignId);
  return Boolean(row);
}

export function getRealm(campaignId: string, id: string): Realm | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM realms WHERE campaign_id = ? AND id = ?`)
    .get(campaignId, id) as RealmRow | undefined;
  return row ? mapRealm(row) : id === HOME_REALM ? unnamedHome(campaignId) : null;
}

// By name, folded as places are. The home realm answers to its name once it
// has one.
export function getRealmByName(campaignId: string, name: string): Realm | null {
  const wanted = textKey(name);
  return wanted ? (listRealms(campaignId).find((realm) => realm.name && textKey(realm.name) === wanted) ?? null) : null;
}

export type RealmInput = {
  name: string;
  kind?: RealmKind | string;
  parentId?: string;
  climate?: string;
  danger?: number;
  flavor?: string;
  packId?: string;
  discovered?: boolean;
};

function cleanName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, 80);
}

// A new realm. Names are unique in a campaign, as place names are, so a realm
// can be named in a tool call and found again. `id` is for an import that
// keeps the realm ids its rows already point at.
export function createRealm(campaignId: string, input: RealmInput & { id?: string }): Realm | { error: string } {
  const name = cleanName(input.name);
  if (!name) {
    return { error: "A realm needs a name." };
  }
  if (getRealmByName(campaignId, name)) {
    return { error: `There is already a realm called ${name}.` };
  }
  const parentId = input.parentId ?? "";
  if (parentId && !getRealm(campaignId, parentId)) {
    return { error: "The realm it is part of does not exist." };
  }
  const id = input.id && !getDatabase().prepare(`SELECT 1 FROM realms WHERE campaign_id = ? AND id = ?`).get(campaignId, input.id) ? input.id : newRealmId();
  const now = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO realms (campaign_id, id, name, kind, parent_id, climate, danger, flavor, pack_id, discovered, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      campaignId,
      id,
      name,
      realmKindOf(input.kind),
      parentId === id ? "" : parentId,
      String(input.climate ?? "").slice(0, 40),
      clampDanger(input.danger ?? 100),
      String(input.flavor ?? "").trim().slice(0, 600),
      String(input.packId ?? "").trim().slice(0, 50),
      input.discovered ? 1 : 0,
      now,
      now,
    );
  return getRealm(campaignId, id)!;
}

// Changes what a realm is called or is: its name, kind, parent, sky, danger,
// look, and whether the players know of it. The home realm gets its row the
// first time it is named or changed.
export function updateRealm(campaignId: string, id: string, patch: Partial<RealmInput>): Realm | { error: string } {
  const current = getRealm(campaignId, id);
  if (!current) {
    return { error: "That realm is not in this campaign." };
  }
  const name = patch.name === undefined ? current.name : cleanName(patch.name);
  if (id !== HOME_REALM && !name) {
    return { error: "A realm needs a name." };
  }
  if (name && textKey(name) !== textKey(current.name)) {
    const clash = getRealmByName(campaignId, name);
    if (clash && clash.id !== id) {
      return { error: `There is already a realm called ${name}.` };
    }
  }
  let parentId = patch.parentId === undefined ? current.parentId : patch.parentId;
  if (parentId) {
    if (parentId === id || !getRealm(campaignId, parentId)) {
      return { error: "A realm cannot be part of itself or of a realm that does not exist." };
    }
    // No loops: the new parent may not sit under this realm.
    const all = listRealms(campaignId);
    let at = all.find((realm) => realm.id === parentId);
    for (let step = 0; at && step <= all.length; step += 1) {
      if (at.id === id) {
        return { error: "A realm cannot be part of one of its own parts." };
      }
      at = at.parentId ? all.find((realm) => realm.id === at!.parentId) : undefined;
    }
  } else {
    parentId = "";
  }
  const now = nowIso();
  const values = [
    name,
    realmKindOf(patch.kind ?? current.kind),
    parentId,
    String(patch.climate ?? current.climate).slice(0, 40),
    clampDanger(patch.danger ?? current.danger),
    String(patch.flavor ?? current.flavor).trim().slice(0, 600),
    String(patch.packId ?? current.packId).trim().slice(0, 50),
    (patch.discovered ?? current.discovered) ? 1 : 0,
  ];
  getDatabase()
    .prepare(
      `INSERT INTO realms (campaign_id, id, name, kind, parent_id, climate, danger, flavor, pack_id, discovered, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (campaign_id, id) DO UPDATE SET
         name = excluded.name, kind = excluded.kind, parent_id = excluded.parent_id,
         climate = excluded.climate, danger = excluded.danger, flavor = excluded.flavor,
         pack_id = excluded.pack_id, discovered = excluded.discovered, updated_at = excluded.updated_at`,
    )
    .run(campaignId, id, ...values, now, now);
  return getRealm(campaignId, id)!;
}

// The players learn a realm exists: by reaching it, hearing of it, or the GM
// showing it. Never undone by play; the GM's own settings can hide it again.
export function discoverRealm(campaignId: string, id: string): boolean {
  if (id === HOME_REALM) {
    return false;
  }
  const changed = getDatabase()
    .prepare(`UPDATE realms SET discovered = 1, updated_at = ? WHERE campaign_id = ? AND id = ? AND discovered = 0`)
    .run(nowIso(), campaignId, id);
  return changed.changes > 0;
}

// A realm goes, with its crossings, only once no place stands in it: its
// places would otherwise fall to the home map without anyone saying so. The
// home realm never goes.
export function deleteRealm(campaignId: string, id: string): { ok: true } | { error: string } {
  if (id === HOME_REALM) {
    return { error: "The home realm cannot be removed." };
  }
  if (!getRealm(campaignId, id)) {
    return { error: "That realm is not in this campaign." };
  }
  const places = listLocations(campaignId).filter((place) => place.realmId === id);
  if (places.length) {
    return { error: `${places.length} place(s) still lie in it; move them to another realm first.` };
  }
  if (listRealms(campaignId).some((realm) => realm.parentId === id)) {
    return { error: "Other realms are part of it; move them first." };
  }
  const db = getDatabase();
  db.transaction(() => {
    db.prepare(`DELETE FROM crossings WHERE campaign_id = ? AND (from_realm = ? OR to_realm = ?)`).run(campaignId, id, id);
    db.prepare(`DELETE FROM realms WHERE campaign_id = ? AND id = ?`).run(campaignId, id);
  })();
  return { ok: true };
}

// The realm the party stands in: its current place's. A table with no place
// yet is at home.
export function partyRealm(campaignId: string): string {
  return getCurrentLocation(campaignId)?.realmId ?? HOME_REALM;
}

// Moves a place, with every part of it, into a realm. A place filed under one
// in another realm is unfiled: a room cannot sit in a town across the sea.
export function setLocationRealm(campaignId: string, locationId: string, realmId: string): { moved: number } | { error: string } {
  const location = getLocation(locationId);
  if (!location || location.campaignId !== campaignId) {
    return { error: "That place is not in this campaign." };
  }
  if (!getRealm(campaignId, realmId)) {
    return { error: "That realm is not in this campaign." };
  }
  const places = listLocations(campaignId);
  const tree = placeTree(places);
  const ids = [locationId, ...tree.descendantsOf(locationId)];
  const db = getDatabase();
  const now = nowIso();
  db.transaction(() => {
    const parent = tree.parentOf.get(locationId);
    const parentRealm = parent ? places.find((place) => place.id === parent)?.realmId : undefined;
    if (parent && parentRealm !== realmId) {
      db.prepare(`UPDATE locations SET parent_name = '', updated_at = ? WHERE id = ?`).run(now, locationId);
    }
    for (const id of ids) {
      db.prepare(`UPDATE locations SET realm_id = ?, updated_at = ? WHERE id = ?`).run(realmId, now, id);
    }
  })();
  return { moved: ids.length };
}

// ---- crossings ----

export function listCrossings(campaignId: string): Crossing[] {
  const rows = getDatabase()
    .prepare(`SELECT * FROM crossings WHERE campaign_id = ? ORDER BY created_at, id`)
    .all(campaignId) as CrossingRow[];
  return rows.map(mapCrossing);
}

export function getCrossing(campaignId: string, id: string): Crossing | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM crossings WHERE campaign_id = ? AND id = ?`)
    .get(campaignId, id) as CrossingRow | undefined;
  return row ? mapCrossing(row) : null;
}

// The crossings that join two realms, either way round, the known ones
// first, then of the kind asked for when one is.
export function crossingsBetween(campaignId: string, a: string, b: string, kind?: CrossingKind): Crossing[] {
  return listCrossings(campaignId)
    .filter((crossing) => (crossing.fromRealm === a && crossing.toRealm === b) || (crossing.fromRealm === b && crossing.toRealm === a))
    .filter((crossing) => !kind || crossing.kind === kind)
    .sort((x, y) => Number(y.known) - Number(x.known));
}

// The ways out of a realm, for the GM's state line and the map's edge.
export function crossingsFrom(campaignId: string, realmId: string): Crossing[] {
  return listCrossings(campaignId).filter((crossing) => crossing.fromRealm === realmId || crossing.toRealm === realmId);
}

export type CrossingInput = {
  kind: CrossingKind;
  fromRealm: string;
  toRealm: string;
  fromPlace?: string;
  toPlace?: string;
  miles?: number;
  requirement?: string;
  known?: boolean;
};

// A new crossing, refused when the SRD has no such way between the two
// realms (no ship sails to another plane; realm-logic.ts crossingRefusal).
export function createCrossing(campaignId: string, input: CrossingInput & { id?: string }): Crossing | { error: string } {
  const realms = listRealms(campaignId);
  if (!realms.some((realm) => realm.id === input.fromRealm) || !realms.some((realm) => realm.id === input.toRealm)) {
    return { error: "Both ends of a crossing must be realms of this campaign." };
  }
  const refused = crossingRefusal(realms, input.kind, input.fromRealm, input.toRealm);
  if (refused) {
    return { error: refused };
  }
  const id = input.id && !getCrossing(campaignId, input.id) ? input.id : newCrossingId();
  const now = nowIso();
  getDatabase()
    .prepare(
      `INSERT INTO crossings (id, campaign_id, kind, from_realm, to_realm, from_place, to_place, miles, requirement, known, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      campaignId,
      input.kind,
      input.fromRealm,
      input.toRealm,
      cleanName(input.fromPlace ?? ""),
      cleanName(input.toPlace ?? ""),
      Math.max(0, Math.min(100_000, Number(input.miles) || 0)),
      String(input.requirement ?? "").trim().slice(0, 200),
      input.known ? 1 : 0,
      now,
      now,
    );
  return getCrossing(campaignId, id)!;
}

export function updateCrossing(campaignId: string, id: string, patch: Partial<Omit<CrossingInput, "kind" | "fromRealm" | "toRealm">>): Crossing | null {
  const current = getCrossing(campaignId, id);
  if (!current) {
    return null;
  }
  getDatabase()
    .prepare(
      `UPDATE crossings SET from_place = ?, to_place = ?, miles = ?, requirement = ?, known = ?, updated_at = ?
       WHERE campaign_id = ? AND id = ?`,
    )
    .run(
      cleanName(patch.fromPlace ?? current.fromPlace),
      cleanName(patch.toPlace ?? current.toPlace),
      Math.max(0, Math.min(100_000, Number(patch.miles ?? current.miles) || 0)),
      String(patch.requirement ?? current.requirement).trim().slice(0, 200),
      (patch.known ?? current.known) ? 1 : 0,
      nowIso(),
      campaignId,
      id,
    );
  return getCrossing(campaignId, id);
}

export function deleteCrossing(campaignId: string, id: string): boolean {
  return getDatabase().prepare(`DELETE FROM crossings WHERE campaign_id = ? AND id = ?`).run(campaignId, id).changes > 0;
}
