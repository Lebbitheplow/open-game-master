import { getDatabase, parseJson } from "@/lib/db/core";
import { getClock } from "@/lib/db/clock";
import type { OriginKind } from "@/lib/db/content-origins";
import { dedupeName, type ImportKind } from "@/lib/workshop/import";
import { parseFightSetup, portableSetup } from "@/lib/workshop/fight-setup-logic";
import { NEVER_COPIED, insertCopy, sourceRows } from "@/lib/db/content-copy-rows";
import { realmFor, realmsFor } from "@/lib/db/content-copy-realms";
import { loreStanding } from "@/lib/db/world-publication";

// Copying prep rows from one campaign into another, column for column.
//
// The copies in src/lib/db/content-import.ts used to name their columns,
// and every column added to a table after its copy was written stayed
// behind without a word: a prepared map arrived without its doors, labels,
// props, light zones, drawings, skin, overlay or sound; a prepared fight
// without its placements, overrides, rewards and phases, still bound to the
// workshop's map id (#153); a place without the map it stands on; an NPC
// without their voice; a region map without its roads, labels and art.
//
// So a copy now takes EVERY column the source row has. The only columns that
// do not travel verbatim are named below or passed as overrides by the
// caller, each with its reason, and scripts/test-workshop-dependencies.mjs
// fills every column of every table and checks the round trip. A column
// added tomorrow travels by default, which is the right way to be wrong: a
// play-state column copied by mistake shows on the copy, a prep column
// dropped by omission does not show anywhere.

type Row = Record<string, unknown>;

// The columns a copy sets itself, per table, for the reasons in the copy
// functions below. Exported so the round-trip test can tell a column that
// was deliberately reset from one that was dropped.
export const COPY_OVERRIDES: Record<string, readonly string[]> = {
  prepared_maps: ["id", "campaign_id", "name", "created_at", "updated_at"],
  encounter_templates: ["id", "campaign_id", "name", "map_json", "cued", "setup_json", "created_at", "updated_at"],
  locations: [
    "id", "campaign_id", "name", "visited", "is_current", "prepared_map_id", "realm_id", "created_at", "updated_at",
  ],
  npcs: [
    "id", "campaign_id", "name", "last_shift_turn", "bonds_json", "arc_cast_id", "faction_id",
    "companion_sheet_id", "conscience_json", "companion_snapshot_json", "departure_json", "conduct_json", "agenda_json",
    "met_at", "heard_at", "state_json", "created_at", "updated_at",
  ],
  factions: ["id", "campaign_id", "realm_ids_json", "created_at", "updated_at"],
  lore_entries: ["id", "campaign_id", "title", "realm_id", "created_at", "updated_at", ...NEVER_COPIED.lore_entries],
  roll_tables: ["id", "campaign_id", "name", "drawn_json", "created_at", "updated_at"],
  campaign_themes: ["id", "campaign_id", "name", "created_at", "updated_at"],
  overworld_maps: ["campaign_id", "anchors_json", "party_xy_json", "created_at", "updated_at"],
  // The lands (src/lib/db/content-copy-realms.ts): a realm keeps its id
  // where it is free, takes a free name, its parent as copied, its anchors
  // as the places are called here and no party marker; a crossing joins
  // the realms its ends became.
  realms: ["campaign_id", "id", "name", "parent_id", "anchors_json", "party_xy_json", "created_at", "updated_at"],
  crossings: ["id", "campaign_id", "from_realm", "to_realm", "created_at", "updated_at"],
  shops: [
    "id", "campaign_id", "name", "location_id", "location_name", "keeper_npc_id", "stock_json",
    "restocked_at", "haggled_json", "created_at", "updated_at",
  ],
};

// What every copy function needs from the import that is running it.
export type CopyContext = {
  sourceId: string;
  campaignId: string;
  now: string;
  // The name a row lands under, after the planner numbered collisions.
  nameFor: (kind: ImportKind, id: string, fallback: string) => string;
  // A fresh id for a row about to be copied, recorded in the import's id map
  // and as the copy's origin. `id` is the copy's id when it keeps one of its
  // own (a realm keeps the id its rows name, issue 1352).
  track: (kind: OriginKind, sourceRowId: string, id?: string) => string;
  // The copy in this campaign of a source row: travelling in this import,
  // or brought by an earlier one. Null when it is in neither.
  resolve: (kind: OriginKind, sourceRowId: string) => string | null;
  // Whether an earlier import already brought this row, so this one keeps
  // that copy (and the DM's edits to it) instead of numbering a second.
  kept: (kind: OriginKind, sourceRowId: string) => boolean;
  // For a copy whose references are dependencies rather than choices: a
  // shared workshop's fight brings the shared map it is drawn on (#159).
  // Absent for the import's own source, where an unticked kind stays behind
  // and the planner said so.
  bring?: (kind: OriginKind, sourceRowId: string) => string | null;
  counts: { copied: number; kept: number; unbound: number };
  // The realm the source's home became here (src/lib/db/content-copy-realms.ts
  // homeLandFor): "" for this campaign's own home, which it is unless a
  // region map was already here when this source's arrived.
  home?: string;
  // The import continues the source's story (src/lib/db/sequel.ts): the
  // cast arrives as the party met them.
  story?: boolean;
};

// Rewrites an id-valued reference through the copy. A reference whose
// target did not travel and was never brought is dropped and counted, never
// kept pointing at the source's row: an id from another campaign resolves
// to nothing at best and to that campaign's prep at worst.
function remap(context: CopyContext, kind: OriginKind, id: unknown): string | null {
  if (typeof id !== "string" || !id) {
    return null;
  }
  const copy = context.resolve(kind, id) ?? context.bring?.(kind, id) ?? null;
  if (!copy) {
    context.counts.unbound += 1;
  }
  return copy;
}

// Prepared maps carry no tokens and no fog, so a copy is the row and nothing
// else. The backdrop and overlay paths travel as-is: they point at files in
// public/uploads both campaigns can read, and duplicating the art would cost
// megabytes to show the same picture.
function copyMapRow(context: CopyContext, row: Row, name: string): string {
  const id = context.track("maps", String(row.id));
  insertCopy("prepared_maps", row, {
    id,
    campaign_id: context.campaignId,
    name,
    created_at: context.now,
    updated_at: context.now,
  });
  return id;
}

function copyLocationRow(context: CopyContext, row: Row, name: string): string {
  const id = context.track("locations", String(row.id));
  insertCopy("locations", row, {
    id,
    campaign_id: context.campaignId,
    name,
    // A prepared place has not been visited and is nobody's current
    // location: the party has not been there yet. Copying either would
    // tell the campaign it has already travelled, and two current
    // locations is a state the engine has no meaning for.
    visited: 0,
    is_current: 0,
    // The map this place stands on, so arriving offers a one-tap deploy.
    prepared_map_id: remap(context, "maps", row.prepared_map_id),
    // The land it lies in, as that land is here (issue 1352).
    realm_id: realmFor(context, row.realm_id),
    created_at: context.now,
    updated_at: context.now,
  });
  return id;
}

// The source's lore entries that only some of its characters read
// (src/lib/db/world-publication.ts loreStanding), read once for an import.
const toldBySource = new WeakMap<CopyContext, Set<string>>();
function toldLore(context: CopyContext): Set<string> {
  let told = toldBySource.get(context);
  if (!told) {
    told = new Set(loreStanding(context.sourceId).told.keys());
    toldBySource.set(context, told);
  }
  return told;
}

// The picture and an attached PDF are files both campaigns can read, the
// same way a prepared map's backdrop travels.
function copyLoreRow(context: CopyContext, row: Row, name: string): string {
  const id = context.track("lore", String(row.id));
  insertCopy("lore_entries", row, {
    id,
    campaign_id: context.campaignId,
    title: name,
    // What a secret told to some of the source's characters, and not yet to
    // its party: they do not travel, so nobody here has been told
    // (remapDoc), and the entry is the GM's own until somebody is.
    ...(toldLore(context).has(String(row.id)) ? { visibility: "dm" } : {}),
    // World-wide stays world-wide; an entry of one land belongs to that
    // land as it is here (issue 1352).
    realm_id: row.realm_id ? realmFor(context, row.realm_id) : "",
    created_at: context.now,
    updated_at: context.now,
  });
  return id;
}

function copyTableRow(context: CopyContext, row: Row, name: string): string {
  const id = context.track("tables", String(row.id));
  insertCopy("roll_tables", row, {
    id,
    campaign_id: context.campaignId,
    name,
    // What has already been drawn from a no-replacement table is the
    // source table's play, not the table: the copy starts with a full deck.
    drawn_json: "[]",
    created_at: context.now,
    updated_at: context.now,
  });
  return id;
}

// One prepared fight. The roster, battlefield, notes and extras (placements,
// entry, hidden enemies, overrides, rewards, phases) all travel verbatim;
// the map it is drawn on is bound to the map's copy when the map travelled
// or is already here, and unbound otherwise. An unbound fight deploys on the
// generator's map from its own dials, and the planner said so before the
// button (#153).
function copyEncounterRow(context: CopyContext, row: Row, name: string): string {
  const map = parseJson<Record<string, unknown>>(String(row.map_json ?? "{}"), {});
  if (map.mapId !== undefined && map.mapId !== null) {
    map.mapId = remap(context, "maps", map.mapId);
  }
  const id = context.track("encounters", String(row.id));
  insertCopy("encounter_templates", row, {
    id,
    campaign_id: context.campaignId,
    name,
    map_json: JSON.stringify(map),
    // A cue is the source table's play: the copy starts uncued.
    cued: 0,
    // A saved set-up travels without its author's library characters' ids
    // and names (fight-setup-logic.ts portableSetup): at the table it lands
    // in, anyone with prep authority reads it.
    setup_json: (() => {
      const setup = parseFightSetup(parseJson<unknown>(String(row.setup_json ?? ""), null));
      return setup ? JSON.stringify(portableSetup(setup)) : "";
    })(),
    created_at: context.now,
    updated_at: context.now,
  });
  return id;
}

// A faction rides with its members (docs/vtt-parity-implementation-plan.md
// section 6): copied the first time one of them needs it, once.
function factionFor(context: CopyContext, factionId: unknown): string {
  if (typeof factionId !== "string" || !factionId) {
    return "";
  }
  const existing = context.resolve("factions", factionId);
  if (existing) {
    return existing;
  }
  const row = getDatabase()
    .prepare(`SELECT * FROM factions WHERE id = ? AND campaign_id = ?`)
    .get(factionId, context.sourceId) as Row | undefined;
  if (!row) {
    return "";
  }
  const id = context.track("factions", factionId);
  insertCopy("factions", row, {
    id,
    campaign_id: context.campaignId,
    name: context.nameFor("factions", factionId, String(row.name ?? "")),
    realm_ids_json: realmsFor(context, row.realm_ids_json),
    created_at: context.now,
    updated_at: context.now,
  });
  return id;
}

// Every faction of the source, members or not, kept where an earlier import
// brought it: the Factions choice of an import (audit finding WF-07). With
// the NPCs alone, each member brings its own faction through factionFor.
export function copyFactions(context: CopyContext) {
  for (const row of sourceRows("factions", context.sourceId)) {
    if (context.kept("factions", String(row.id))) {
      context.counts.kept += 1;
      continue;
    }
    if (context.resolve("factions", String(row.id))) continue;
    factionFor(context, row.id);
    context.counts.copied += 1;
  }
}

function copyNpcRow(context: CopyContext, row: Row, name: string): string {
  const id = context.track("npcs", String(row.id));
  insertCopy("npcs", row, {
    id,
    campaign_id: context.campaignId,
    name,
    // When they last shifted is the source table's clock.
    last_shift_turn: "",
    // A companion's sheet is the source table's play (issue 501), and so
    // are where its conscience stands and the sheet it left with (issue
    // 503). What it holds to is who it is, and travels.
    companion_sheet_id: "",
    conscience_json: "",
    companion_snapshot_json: "",
    departure_json: "",
    // What it refused and the share it wants (Phase 4), and a hidden
    // employer (Phase 8): the source table's play and its secret.
    conduct_json: "",
    agenda_json: "",
    // The party at the target has met nobody yet (Npc.metAt), nor heard
    // anyone named (Npc.heardAt), unless it is the same party continuing
    // the story, which met them all (issue 1352).
    met_at: context.story ? String(row.met_at ?? "") : "",
    heard_at: context.story ? String(row.heard_at ?? "") : "",
    // Who is a prisoner, bound or down is the source table's play.
    state_json: "",
    // Bonds are keyed by character id, and those characters do not exist
    // at the target; the arc cast link goes for the same reason. Relations
    // are keyed by NAME (src/lib/dm/npc-logic.ts), so a cast imported
    // together arrives with its feuds intact.
    bonds_json: "[]",
    arc_cast_id: "",
    faction_id: factionFor(context, row.faction_id),
    created_at: context.now,
    updated_at: context.now,
  });
  return id;
}

// A shop and its shelf (#171). Its place and keeper are remapped to their
// copies here, or cleared and counted; an unplaced shop keeps the place's
// name, so it still opens wherever a place of that name stands. It starts
// with the shelf its author wrote when it has one, because what a played
// table bought off it is that table's play. Who haggled is the source's
// people and when it last restocked is the source's clock, so the copy's
// restock cycle starts on arrival rather than coming due at once.
function copyShopRow(context: CopyContext, row: Row, name: string): string {
  const id = context.track("shops", String(row.id));
  const locationId = remap(context, "locations", row.location_id);
  const place = locationId
    ? (getDatabase().prepare(`SELECT name FROM locations WHERE id = ?`).get(locationId) as { name: string } | undefined)
    : undefined;
  insertCopy("shops", row, {
    id,
    campaign_id: context.campaignId,
    name,
    location_id: locationId ?? "",
    location_name: place?.name ?? String(row.location_name ?? ""),
    keeper_npc_id: remap(context, "npcs", row.keeper_npc_id) ?? "",
    stock_json: String(row.prepared_stock_json ?? "") || String(row.stock_json ?? "[]"),
    restocked_at: getClock(context.campaignId).instant,
    haggled_json: "[]",
    created_at: context.now,
    updated_at: context.now,
  });
  return id;
}

// A visual theme a player made. Its pictures are files both campaigns can
// read, the same way a prepared map's backdrop travels.
function copyThemeRow(context: CopyContext, row: Row, name: string): string {
  const id = context.track("themes", String(row.id));
  insertCopy("campaign_themes", row, {
    id,
    campaign_id: context.campaignId,
    name,
    created_at: context.now,
    updated_at: context.now,
  });
  return id;
}

// The import kinds that copy row by row, the table each reads, the column
// its name is in, and how one row is copied.
const ROW_KINDS = {
  maps: { table: "prepared_maps", label: "name", copy: copyMapRow },
  locations: { table: "locations", label: "name", copy: copyLocationRow },
  lore: { table: "lore_entries", label: "title", copy: copyLoreRow },
  tables: { table: "roll_tables", label: "name", copy: copyTableRow },
  encounters: { table: "encounter_templates", label: "name", copy: copyEncounterRow },
  npcs: { table: "npcs", label: "name", copy: copyNpcRow },
  shops: { table: "shops", label: "name", copy: copyShopRow },
  themes: { table: "campaign_themes", label: "name", copy: copyThemeRow },
} as const;

export type RowKind = keyof typeof ROW_KINDS;

// Every row of one kind, in the order the source wrote them. A row an
// earlier import brought is kept as the campaign has it (#157, #159).
export function copyKind(context: CopyContext, kind: RowKind) {
  const { table, label, copy } = ROW_KINDS[kind];
  for (const row of sourceRows(table, context.sourceId)) {
    if (context.kept(kind, String(row.id))) {
      context.counts.kept += 1;
      continue;
    }
    copy(context, row, context.nameFor(kind, String(row.id), String(row[label] ?? "")));
    context.counts.copied += 1;
  }
}

// One row by id, for a storyboard link that has to bring its target along:
// a fight the encounters did not include (#156), or a record from the
// source's shared workshop (#159). Scoped to the context's source, so an id
// that names somebody else's row copies nothing.
export function copyOneRow(context: CopyContext, kind: RowKind, rowId: string, taken: Set<string>): string | null {
  const { table, label, copy } = ROW_KINDS[kind];
  const row = getDatabase()
    .prepare(`SELECT * FROM ${table} WHERE id = ? AND campaign_id = ?`)
    .get(rowId, context.sourceId) as Row | undefined;
  if (!row) {
    return null;
  }
  const id = copy(context, row, dedupeName(String(row[label] ?? ""), taken));
  context.counts.copied += 1;
  return id;
}
