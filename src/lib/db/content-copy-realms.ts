import { getDatabase, parseJson } from "@/lib/db/core";
import { insertCopy, sourceRows } from "@/lib/db/content-copy-rows";
import type { CopyContext } from "@/lib/db/content-copy";
import { moveKingdomRulers } from "@/lib/overworld/kingdoms";
import { HOME_REALM, crossingKindOf, crossingRefusal, newRealmId, realmKindOf } from "@/lib/realms/realm-logic";
import { listRealms, updateRealm } from "@/lib/db/realms";
import { dedupeName } from "@/lib/workshop/import";
import { textKey } from "@/lib/language/text-logic";

// The lands an import brings (issue 1352): the source's realms, their region
// maps and the crossings between them, and which land the source's own home
// becomes here.
//
// A campaign could already draw from several workshops
// (src/lib/db/campaign-workshops.ts), but each one's region map used to
// REPLACE the last: one workshop per land did not work. Now the first map a
// campaign gets is its home, and a source's home map arriving where a map
// already is lands beside it as a new realm named after the source. The
// places, lore and factions of that source are filed in it, and every other
// realm of the source comes along too, each under the id it had where that
// id is free.
//
// Realms are brought the way a faction is (content-copy.ts factionFor): the
// first row that names one copies it, once. Its region map is drawn only
// when the import brings the region maps, after the places it anchors.

type Row = Record<string, unknown>;

// A realm's region map columns as a realm with no map drawn yet holds them.
const NO_MAP: Row = {
  seed: 0,
  width: 0,
  height: 0,
  terrain: "",
  anchors_json: "{}",
  pins_json: "[]",
  params_json: "",
  party_xy_json: "",
  notes: "",
  paths_json: "[]",
  labels_json: "[]",
  kingdoms_json: "",
  backdrop_path: "",
};

function realmRow(campaignId: string, id: string): Row | undefined {
  return getDatabase().prepare(`SELECT * FROM realms WHERE campaign_id = ? AND id = ?`).get(campaignId, id) as Row | undefined;
}

function homeMapRow(campaignId: string): Row | undefined {
  return getDatabase().prepare(`SELECT * FROM overworld_maps WHERE campaign_id = ?`).get(campaignId) as Row | undefined;
}

function takenRealmNames(campaignId: string): Set<string> {
  return new Set(listRealms(campaignId).map((realm) => textKey(realm.name)).filter(Boolean));
}

// What the source's home becomes at the target, decided once before any row
// is copied: the land an earlier import of this source made it, else the
// target's own home, unless the region maps are coming and the target
// already has one, in which case a new realm is made for it now so the
// source's places can be filed in it. Returns the target realm id.
export function homeLandFor(context: CopyContext, bringsMaps: boolean): string {
  const earlier = context.resolve("realms", HOME_REALM);
  if (earlier !== null) {
    return earlier;
  }
  if (!bringsMaps || !homeMapRow(context.sourceId) || !homeMapRow(context.campaignId)) {
    return HOME_REALM;
  }
  const source = realmRow(context.sourceId, HOME_REALM);
  const id = context.track("realms", HOME_REALM, newRealmId());
  insertCopy("realms", source ?? {}, {
    ...NO_MAP,
    campaign_id: context.campaignId,
    id,
    name: dedupeName(String(source?.name ?? "") || homeLandName(context), takenRealmNames(context.campaignId)),
    kind: realmKindOf(source?.kind),
    parent_id: "",
    climate: String(source?.climate ?? ""),
    danger: Number(source?.danger ?? 100),
    flavor: String(source?.flavor ?? ""),
    // The GM's until the party reaches or hears of it, as any land the
    // story has not opened yet.
    discovered: 0,
    pack_id: String(source?.pack_id ?? ""),
    created_at: context.now,
    updated_at: context.now,
  });
  context.counts.copied += 1;
  return id;
}

// What the source is called, for the realm its home becomes: a land is
// named after the workshop or campaign it came from when it never had a
// name of its own.
function homeLandName(context: CopyContext): string {
  const row = getDatabase().prepare(`SELECT title FROM campaigns WHERE id = ?`).get(context.sourceId) as { title?: string } | undefined;
  return String(row?.title ?? "").trim().slice(0, 80) || "New realm";
}

// The realm here a source realm id became, copying the realm (and the realm
// it is part of) the first time anything names it. "" is the source's home,
// which became context.home. A realm id the source does not have (a stale
// id on a hand-edited row) falls to that home too.
export function realmFor(context: CopyContext, sourceRealmId: unknown, seen: Set<string> = new Set()): string {
  const id = typeof sourceRealmId === "string" ? sourceRealmId : "";
  if (id === HOME_REALM) {
    return context.home ?? HOME_REALM;
  }
  const known = context.resolve("realms", id);
  if (known !== null) {
    return known;
  }
  const row = realmRow(context.sourceId, id);
  if (!row || seen.has(id)) {
    return context.home ?? HOME_REALM;
  }
  seen.add(id);
  // Its parent first, so the tree arrives whole; a loop a hand edit wrote is
  // cut where it closes.
  const parent = row.parent_id ? realmFor(context, row.parent_id, seen) : HOME_REALM;
  const copy = context.track("realms", id, realmRow(context.campaignId, id) ? newRealmId() : id);
  insertCopy("realms", row, {
    ...NO_MAP,
    campaign_id: context.campaignId,
    id: copy,
    name: dedupeName(String(row.name ?? "") || "Realm", takenRealmNames(context.campaignId)),
    parent_id: parent === copy ? "" : parent,
    created_at: context.now,
    updated_at: context.now,
  });
  context.counts.copied += 1;
  return copy;
}

// A faction's realms, each as it is here.
export function realmsFor(context: CopyContext, raw: unknown): string {
  const ids = parseJson<unknown[]>(typeof raw === "string" ? raw : "[]", []);
  return JSON.stringify([...new Set(ids.filter((id): id is string => typeof id === "string" && Boolean(id)).map((id) => realmFor(context, id)))]);
}

// A stored map's anchors, keyed by the places as they are called here; one
// whose place did not travel is dropped, and the map places it again.
function anchorsHere(context: CopyContext, raw: unknown, keepAnchors: boolean): string {
  const anchors: Record<string, unknown> = {};
  if (keepAnchors) {
    for (const [oldId, xy] of Object.entries(parseJson<Record<string, unknown>>(String(raw ?? "{}"), {}))) {
      const newId = context.resolve("locations", oldId);
      if (newId) {
        anchors[newId] = xy;
      }
    }
  }
  return JSON.stringify(anchors);
}

// A stored map's kingdoms, each ruler as the faction it became here
// (src/lib/overworld/kingdoms.ts Kingdom.ruler); a ruler that did not travel
// is dropped, and its land is nobody's to rule until somebody says.
function kingdomsHere(context: CopyContext, raw: unknown): string {
  const stored = String(raw ?? "");
  const kingdoms = stored ? parseJson<unknown>(stored, null) : null;
  return kingdoms ? JSON.stringify(moveKingdomRulers(kingdoms, (ruler) => context.resolve("factions", ruler))) : stored;
}

// Every region map of the source and the crossings between its lands. The
// source's home map lands where context.home says: the campaign's own home
// map when it had none (or when it came from this source before, which it
// draws again), or the realm homeLandFor made beside it. Returns whether
// anything was drawn.
export function copyRegionMaps(context: CopyContext, keepAnchors: boolean): boolean {
  const db = getDatabase();
  const home = context.home ?? HOME_REALM;
  let drawn = false;
  const map = homeMapRow(context.sourceId);
  if (map) {
    const anchors = anchorsHere(context, map.anchors_json, keepAnchors);
    if (home === HOME_REALM) {
      db.prepare(`DELETE FROM overworld_maps WHERE campaign_id = ?`).run(context.campaignId);
      insertCopy("overworld_maps", map, {
        campaign_id: context.campaignId,
        anchors_json: anchors,
        kingdoms_json: kingdomsHere(context, map.kingdoms_json),
        // The party marker is where the DM stood them at the source, which
        // says nothing about a campaign that has not started.
        party_xy_json: "",
        created_at: context.now,
        updated_at: context.now,
      });
      // Remembered as this source's home, so its next import draws here
      // again instead of making a second land of the same one. The home
      // row is what the origin joins against.
      if (!realmRow(context.campaignId, HOME_REALM)) {
        const source = realmRow(context.sourceId, HOME_REALM);
        updateRealm(context.campaignId, HOME_REALM, {
          name: String(source?.name ?? ""),
          kind: realmKindOf(source?.kind),
          climate: String(source?.climate ?? ""),
          flavor: String(source?.flavor ?? ""),
        });
      }
      context.track("realms", HOME_REALM, HOME_REALM);
    } else {
      writeMap(context, home, map, anchors);
    }
    context.counts.copied += 1;
    drawn = true;
  }
  for (const row of sourceRows("realms", context.sourceId, "created_at, id")) {
    if (row.id === HOME_REALM || !String(row.terrain ?? "")) {
      continue;
    }
    const here = realmFor(context, row.id);
    // A land an earlier import brought keeps the map the GM has drawn on it
    // since, as every other row it brought is kept.
    if (context.kept("realms", String(row.id)) && String(realmRow(context.campaignId, here)?.terrain ?? "")) {
      continue;
    }
    writeMap(context, here, row, anchorsHere(context, row.anchors_json, keepAnchors));
    drawn = true;
  }
  copyCrossings(context);
  return drawn;
}

function writeMap(context: CopyContext, realmId: string, from: Row, anchors: string) {
  getDatabase()
    .prepare(
      `UPDATE realms SET seed = ?, width = ?, height = ?, terrain = ?, anchors_json = ?, pins_json = ?, params_json = ?,
         party_xy_json = '', notes = ?, paths_json = ?, labels_json = ?, kingdoms_json = ?, backdrop_path = ?, updated_at = ?
       WHERE campaign_id = ? AND id = ?`,
    )
    .run(
      Number(from.seed) || 0,
      Number(from.width) || 0,
      Number(from.height) || 0,
      String(from.terrain ?? ""),
      anchors,
      String(from.pins_json ?? "[]"),
      String(from.params_json ?? ""),
      String(from.notes ?? ""),
      String(from.paths_json ?? "[]"),
      String(from.labels_json ?? "[]"),
      kingdomsHere(context, from.kingdoms_json),
      // A file under public/uploads both campaigns read, as a prepared
      // map's backdrop travels.
      String(from.backdrop_path ?? ""),
      context.now,
      context.campaignId,
      realmId,
    );
}

// The crossings, each between the lands its ends became. One an earlier
// import brought is kept; one whose two ends became the same land, or that
// the SRD has no such way for, stays behind.
function copyCrossings(context: CopyContext) {
  for (const row of sourceRows("crossings", context.sourceId, "created_at, id")) {
    if (context.resolve("crossings", String(row.id)) !== null) {
      continue;
    }
    const kind = crossingKindOf(row.kind);
    const from = realmFor(context, row.from_realm);
    const to = realmFor(context, row.to_realm);
    if (!kind || crossingRefusal(listRealms(context.campaignId), kind, from, to)) {
      continue;
    }
    const taken = Boolean(getDatabase().prepare(`SELECT 1 FROM crossings WHERE campaign_id = ? AND id = ?`).get(context.campaignId, row.id));
    const id = context.track("crossings", String(row.id), taken ? `x_${crypto.randomUUID().slice(0, 8)}` : String(row.id));
    insertCopy("crossings", row, {
      id,
      campaign_id: context.campaignId,
      from_realm: from,
      to_realm: to,
      created_at: context.now,
      updated_at: context.now,
    });
    context.counts.copied += 1;
  }
}
