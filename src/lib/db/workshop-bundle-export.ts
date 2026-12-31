import { parseFightSetup, portableSetup } from "@/lib/workshop/fight-setup-logic";
import { loreStanding } from "@/lib/db/world-publication";
import { normalizeFactionKind, normalizeRanks, normalizeValues } from "@/lib/dm/faction-ranks-logic";
import { normalizeReach } from "@/lib/dm/faction-logic";
import { storyForBundle } from "@/lib/db/workshop-bundle-story";
import { privateSourceOf, privateSourceOfEntries } from "@/lib/db/private-sources";
import { privateMarkOf } from "@/lib/provenance/provenance-logic";
import { createHash } from "node:crypto";
import { compareNames, textKey } from "@/lib/language/text-logic";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getDatabase, parseJson } from "@/lib/db/core";
import { getCampaignById } from "@/lib/db/campaigns";
import { getHouseRulesText } from "@/lib/db/rules";
import { listHomebrew } from "@/lib/db/homebrew";
import { getPackDraft, hasPackDraft } from "@/lib/db/world-pack-drafts";
import { bundleRefOf, type OriginKind } from "@/lib/db/content-origins";
import { getCommonWorkshop } from "@/lib/db/workshop-common";
import { worldForBundle } from "@/lib/db/world-forge-bundle";
import { getWorldDoc, hasWorldDoc } from "@/lib/db/world-forge";
import { companyOf } from "@/lib/worldforge/company";
import { parseRef, type Binding, type Shelf } from "@/lib/worldforge/model";
import { normalizeStock } from "@/lib/db/shops";
import { clampMarkup } from "@/lib/dm/shop-logic";
import { storedSheetSchema } from "@/lib/schemas/sheet";
import { storedGender } from "@/lib/gender";
import { storedRace } from "@/lib/npc-race";
import { normalizeAttraction } from "@/lib/attraction";
import { parseKnownBefore } from "@/lib/dm/known-before-logic";
import { isUploadedImagePath } from "@/lib/uploads";
import { normalizeMapSkin } from "@/lib/battlemap/skins";
import { normalizeRoutes } from "@/lib/workshop/board";
import {
  bundleManifestSchema,
  encodeBundleImage,
  MAX_BUNDLE_BYTES,
  WORKSHOP_BUNDLE_KIND,
  WORKSHOP_BUNDLE_VERSION,
  type BundleManifest,
  type WorkshopBundle,
} from "@/lib/workshop/bundle";
import { isWorkshop, normalizeTargetParty } from "@/lib/workshop/kind";
import { portableEntryData, portableSheet, portableStatBlock, shelfForBundle, type ShelfReport } from "@/lib/db/workshop-bundle-shelf";
import { exportMapAddonView } from "@/lib/db/map-addon-view-bundle";
import { travellingEntryData } from "@/lib/db/species-picture-travel";
import { portableExtras, portableLabels, portableRoster, stringsIn } from "@/lib/db/workshop-bundle-refs";
import { realmsForBundle, regionForBundle } from "@/lib/db/workshop-bundle-realms";
import { themesForBundle } from "@/lib/db/workshop-bundle-themes";
import { priorityFromColumn } from "@/lib/dm/lore-keys-logic";
import { FRONT_PREMISE, FRONT_RULES, HOME_REGION, pickTest, type BookPick, type BundleRowIds, type PickKind } from "@/lib/book/book-pick-logic";

// Reading a workshop out to a bundle. Split from src/lib/db/workshop-bundle.ts
// (the import half, which re-exports this) to keep both under the project's
// 500-line cap.
//
// Raw SQL rather than the per-kind modules, because a bundle needs EVERY
// column a row has rather than the subset each module's public input
// exposes. Every reference between rows becomes an index into the bundle's
// own arrays (src/lib/workshop/bundle.ts): what a card picked (#155), the
// map a fight or a place is drawn on, the places the region map anchors.

type Row = Record<string, unknown>;

function allRows(sql: string, ...args: unknown[]): Row[] {
  return getDatabase().prepare(sql).all(...args) as Row[];
}

// Who the party already knows when the story begins, in the bundle's words
// (issue 731): absent for everyone else.
function knownAtStartOf(column: string): { knownAtStart?: { grade: "acquainted" | "friend" | "close"; source: string } } {
  const known = parseKnownBefore(column);
  return known ? { knownAtStart: { grade: known.grade, source: known.how } } : {};
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

// Images share the bundle's byte budget with everything else; the reserve
// keeps a fully-illustrated workshop from squeezing its own prose out.
const IMAGE_BUDGET_CHARS = MAX_BUNDLE_BYTES - 8 * 1024 * 1024;

type ImageBudget = { remaining: number; skipped: number };

// A stored path becomes a data URL, or "" plus a skip when it cannot travel:
// path not one of ours, file gone, single image over cap, or bundle budget
// spent. The export never fails over art; it just says what stayed behind.
function storedImage(relPath: unknown, budget: ImageBudget): string {
  if (!isUploadedImagePath(relPath)) {
    return "";
  }
  let encoded = "";
  try {
    encoded = encodeBundleImage(relPath, readFileSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "public", relPath)));
  } catch {
    // Dangling path; fall through to the skip below.
  }
  if (!encoded || encoded.length > budget.remaining) {
    budget.skipped += 1;
    return "";
  }
  budget.remaining -= encoded.length;
  return encoded;
}

// A row's portable key: the key it arrived under, if it came out of a
// bundle, so an export of an import keeps the author's keys; otherwise a
// hash of its id, stable across exports and saying nothing about the id.
export function refFor(campaignId: string, kind: OriginKind, rowId: string): string {
  return (
    bundleRefOf(campaignId, kind, rowId) ??
    `r-${createHash("sha256").update(rowId).digest("hex").slice(0, 24)}`
  );
}

const rowsByName = (a: Row, b: Row) => compareNames(str(a.name), str(b.name));

// The rows of one linkable kind: this workshop's, then the ones its cards
// pick from the shared workshop (#159), each with the workshop it lives in,
// each part in `order` when one is given.
function linkable(sql: string, own: string, sharedIds: string[], common: string | null, order?: (a: Row, b: Row) => number): Array<Row & { home: string }> {
  const read = (id: string) => {
    const rows = allRows(sql.replace("{where}", "campaign_id = ?"), id);
    return order ? rows.sort(order) : rows;
  };
  const rows = read(own).map((row) => ({ ...row, home: own }));
  if (!common || !sharedIds.length) {
    return rows;
  }
  const wanted = new Set(sharedIds);
  return [
    ...rows,
    ...read(common)
      .filter((row) => wanted.has(str(row.id)))
      .map((row) => ({ ...row, home: common })),
  ];
}

// Every column of the tables a bundle draws from, and why each one that does
// not travel stays behind. scripts/test-workshop-dependencies.mjs fails when
// a table grows a column that is in neither list: a field used to be lost to
// a bundle simply because nobody added it to the export (#153, #155), and
// this makes somebody decide.
const IDENTITY = { id: "a fresh id on import", campaign_id: "the new workshop", created_at: "now", updated_at: "now" };
export const BUNDLE_COLUMNS: Record<string, { carried: string[]; left: Record<string, string> }> = {
  world_forge: {
    carried: ["doc_json"],
    left: { campaign_id: "the new workshop", updated_at: "now" },
  },
  prepared_maps: {
    carried: ["name", "notes", "tags_json", "width", "height", "terrain", "ambient", "theme", "lights_json", "seed", "backdrop_path", "backdrop_transform_json", "outdoors", "drop_feet", "moving_parts_json", "drawings_json", "skin_json", "labels_json", "props_json", "doors_json", "zones_json", "overlay_path", "ambience_json", "addon_view_json"],
    left: { ...IDENTITY },
  },
  encounter_templates: {
    carried: ["name", "enemies_json", "battlefield", "map_json", "notes", "extras_json", "setup_json"],
    left: { ...IDENTITY, created_by_user_id: "the importer", cued: "a lead's cue is the source table's play" },
  },
  locations: {
    carried: ["name", "layout_description", "connections_json", "prepared_map_id", "ambience_json", "parent_name", "realm_id", "hidden"],
    left: {
      ...IDENTITY,
      visited: "play",
      is_current: "play",
      map_image_json: "a legacy column nothing reads",
      state_json: "what has happened to a place is the source table's play: a new table starts with every place as written",
      state_history_json: "a place's past states are the source table's play",
      aliases_json: "the names a place had before a rename everywhere at the source table are that table's play",
    },
  },
  npcs: {
    carried: ["name", "attitude", "trait", "location", "role", "gender", "race", "attraction_json", "aliases_json", "personality_json", "goals_json", "relations_json", "portrait_url", "voice_json", "faction_id", "stat_block", "known_before_json"],
    left: {
      ...IDENTITY,
      last_shift_turn: "the source table's clock",
      met_at: "who the party has met is the source table's play: a new table meets everyone fresh",
      face_seed: "the stand-in face a rename kept at the source table: a new table picks a face from the name it is given",
      heard_at: "whose name the party has heard is the source table's play: a new table hears every name fresh",
      companion_sheet_id: "a companion's sheet is the source table's play",
      values_json: "a companion's convictions, seeded again from its class when one joins a party",
      conscience_json: "a companion's conscience is the source table's play",
      companion_snapshot_json: "the sheet a companion left with is the source table's play",
      departure_json: "how a companion left, and its return, are the source table's play",
      conduct_json: "what a companion refused and the share it wants are the source table's play",
      agenda_json: "a companion's hidden employer is the source table's secret",
      pact_tried_at: "when a companion last tried to recruit is the source table's play",
      bonds_json: "keyed by characters a bundle does not carry",
      pressure_json: "the agency model's running pressure, rebuilt in play",
      arc_cast_id: "the source campaign's arc",
      archived: "archived NPCs are not exported",
      state_json: "who is a prisoner, bound or down is play: a new table starts with everyone free and standing",
    },
  },
  lore_entries: {
    carried: ["category", "title", "body", "tags_json", "pinned", "visibility", "image_path", "style", "realm_id", "priority"],
    left: {
      ...IDENTITY,
      embedding: "recomputed on import",
      audience_json: "names the source table's people",
      attachment_path: "an attached PDF stays behind; bundles carry pictures only",
    },
  },
  roll_tables: {
    carried: ["name", "entries_json", "no_replacement"],
    left: {
      ...IDENTITY,
      created_by_user_id: "the importer",
      drawn_json: "what was drawn is the source table's play",
      // Where the rows came from in this server's workshop
      // (src/lib/provenance/provenance-logic.ts); whoever opens a bundle
      // reviews what it brings either way.
      provenance: "the source server's note of where the rows came from, not part of the table",
    },
  },
  factions: {
    carried: ["name", "blurb", "goal", "attitude_to_party", "power", "tags_json", "portrait_path", "realm_ids_json", "kind", "ranks_json", "values_json", "hidden", "reach"],
    left: { ...IDENTITY },
  },
  campaign_themes: {
    carried: ["name", "definition_json"],
    left: { ...IDENTITY },
  },
  workshop_beats: {
    carried: ["kind", "title", "body", "links_json", "edges_json", "routes_json", "x", "y"],
    left: { ...IDENTITY },
  },
  // src/lib/db/workshop-bundle-story.ts
  story_clues: {
    carried: ["revelation_id", "text", "target_kind", "target_id", "target_name"],
    left: { ...IDENTITY, delivered_at: "giving a clue is play, and a workshop is prep", delivered_how: "giving a clue is play", sort: "the order they arrive in" },
  },
  story_clocks: {
    carried: ["name", "segments", "filled", "attach_kind", "attach_id", "fills", "pace", "history_json", "place_effect_json"],
    left: { ...IDENTITY, carry: "days toward a weekly tick are the source's own calendar", filled_at: "the moment of import, for a clock that arrives full", sort: "the order they arrive in" },
  },
  overworld_maps: {
    carried: ["seed", "width", "height", "terrain", "anchors_json", "pins_json", "params_json", "notes", "paths_json", "labels_json", "kingdoms_json", "backdrop_path"],
    left: { campaign_id: "the new workshop", created_at: "now", updated_at: "now", party_xy_json: "where the party stood is play" },
  },
  // Every land but home, with its own region map (issue 1352,
  // src/lib/db/workshop-bundle-realms.ts). The id travels as the realm's ref.
  realms: {
    carried: ["id", "name", "kind", "parent_id", "climate", "danger", "flavor", "discovered", "seed", "width", "height", "terrain", "anchors_json", "pins_json", "params_json", "notes", "paths_json", "labels_json", "kingdoms_json", "backdrop_path"],
    left: {
      campaign_id: "the new workshop",
      created_at: "now",
      updated_at: "now",
      party_xy_json: "where the party stood is play",
      pack_id: "a world pack is installed per server, so the importer picks the realm's pack on their own",
    },
  },
  crossings: {
    carried: ["id", "kind", "from_realm", "to_realm", "from_place", "to_place", "miles", "requirement", "known"],
    left: { campaign_id: "the new workshop", created_at: "now", updated_at: "now" },
  },
  shops: {
    carried: ["name", "kind", "size", "location_id", "location_name", "keeper_npc_id", "stock_json", "prepared_stock_json", "markup", "buys", "restock_days"],
    left: { ...IDENTITY, restocked_at: "the source's clock; the cycle starts on arrival", haggled_json: "who haggled is the source table's play" },
  },
};

// A shelf entry only its owner may use: `marked` as a published book's, or
// only without a known licence.
export type PrivateEntry = { name: string; marked: boolean };

export type ExportResult =
  | { bundle: WorkshopBundle; skippedImages: number; shelf: ShelfReport; ids: BundleRowIds; privateEntries: PrivateEntry[] }
  | { error: string };

// `only` takes part of a workshop (a PDF book of one story): the rows are
// left out before anything is read from them, so the shelf, the pictures and
// the private-source mark below are those of what was picked. `images: false`
// reads no picture, for a listing of what is here.
export type ExportOptions = { only?: BookPick | null; images?: boolean };

export function exportWorkshopBundle(
  workshopId: string,
  manifestInput: unknown,
  options: ExportOptions = {},
): ExportResult {
  const campaign = getCampaignById(workshopId);
  if (!campaign) {
    return { error: "That workshop does not exist." };
  }
  // Campaigns are refused outright. A campaign holds a transcript, a party
  // and characters, and none of that is anybody else's to receive; a
  // workshop is the thing that was built to be shared.
  if (!isWorkshop(campaign)) {
    return { error: "Only a workshop can be shared. A campaign holds a table's own play." };
  }
  const parsed = bundleManifestSchema.safeParse(manifestInput);
  if (!parsed.success) {
    return { error: "Fill in a name, a one-line blurb and what this is inspired by." };
  }
  const manifest: BundleManifest = parsed.data;
  const budget: ImageBudget = { remaining: IMAGE_BUDGET_CHARS, skipped: 0 };
  const picks = pickTest(options.only);
  const kept = <T extends Row>(kind: PickKind, rows: T[]) => (options.only ? rows.filter((row) => picks(kind, str(row.id))) : rows);
  const loadImage = (relPath: unknown, spend: ImageBudget) => (options.images === false ? "" : storedImage(relPath, spend));

  // What the cards pick from the shared workshop rides along as a snapshot,
  // marked shared, so the bundle stands on its own. A shared fight brings
  // the shared map it is drawn on, and a shared place the map it stands on.
  const allBeats = allRows(
    `SELECT id, kind, title, body, links_json, edges_json, routes_json, x, y FROM workshop_beats WHERE campaign_id = ? ORDER BY created_at, rowid`,
    workshopId,
  );
  const common = getCommonWorkshop(campaign);
  const picked = { npcId: new Set<string>(), mapId: new Set<string>(), encounterId: new Set<string>(), locationId: new Set<string>() };
  for (const beat of allBeats) {
    const links = parseJson<Record<string, unknown>>(str(beat.links_json, "{}"), {});
    for (const field of Object.keys(picked) as Array<keyof typeof picked>) {
      if (typeof links[field] === "string") {
        picked[field].add(links[field] as string);
      }
    }
  }
  if (common) {
    for (const row of allRows(`SELECT id, map_json FROM encounter_templates WHERE campaign_id = ?`, common.id)) {
      const mapId = parseJson<{ mapId?: unknown }>(str(row.map_json, "{}"), {}).mapId;
      if (picked.encounterId.has(str(row.id)) && typeof mapId === "string") {
        picked.mapId.add(mapId);
      }
    }
    for (const row of allRows(`SELECT id, prepared_map_id FROM locations WHERE campaign_id = ?`, common.id)) {
      if (picked.locationId.has(str(row.id)) && typeof row.prepared_map_id === "string") {
        picked.mapId.add(row.prepared_map_id);
      }
    }
  }
  const commonId = common?.id ?? null;
  const beats = kept("card", allBeats);
  const npcRows = kept("npc", linkable(
    `SELECT * FROM npcs WHERE {where} AND archived = 0`,
    workshopId,
    [...picked.npcId],
    commonId,
    rowsByName,
  ));
  const allPlaces = linkable(`SELECT * FROM locations WHERE {where} ORDER BY created_at`, workshopId, [...picked.locationId], commonId);
  const locationRows = kept("place", allPlaces);
  // A way out to a place left out of this export leads nowhere in it.
  const leftOut = new Set(allPlaces.filter((row) => !locationRows.includes(row)).map((row) => textKey(str(row.name))));
  const mapRows = kept("map", linkable(`SELECT * FROM prepared_maps WHERE {where}`, workshopId, [...picked.mapId], commonId, rowsByName));
  const encounterRows = kept("encounter", linkable(
    `SELECT * FROM encounter_templates WHERE {where}`,
    workshopId,
    [...picked.encounterId],
    commonId,
    rowsByName,
  ));
  const indexOf = (rows: Row[]) => new Map(rows.map((row, index) => [str(row.id), index]));
  const npcIndex = indexOf(npcRows);
  const locationIndex = indexOf(locationRows);
  const mapIndex = indexOf(mapRows);
  const encounterIndex = indexOf(encounterRows);
  const at = (index: Map<string, number>, id: unknown) =>
    typeof id === "string" ? index.get(id) ?? null : null;

  // The owner's library characters filed under this workshop. Each sheet is
  // checked against the builder's schema on the way OUT as well, so one old
  // sheet the schema no longer accepts drops out of the bundle rather than
  // making the whole bundle unreadable on the other side.
  const pregenRows = kept("pregen", allRows(
    `SELECT id, name, level, role, sheet_json FROM library_characters
     WHERE workshop_id = ? AND user_id = ?`,
    workshopId,
    campaign.ownerUserId,
  ).sort(rowsByName)).flatMap((row) => {
    const sheet = storedSheetSchema.safeParse(parseJson<unknown>(str(row.sheet_json, "{}"), {}));
    return sheet.success
      ? [{ id: str(row.id), name: str(row.name), level: Math.min(20, Math.max(1, Number(row.level) || 1)), role: str(row.role) === "companion" ? ("companion" as const) : ("pc" as const), sheet: sheet.data }]
      : [];
  });

  const toldLore = loreStanding(workshopId).told;
  const loreRows = kept("lore", allRows(
    `SELECT id, category, title, body, tags_json, pinned, visibility, image_path, style, realm_id, priority FROM lore_entries WHERE campaign_id = ? ORDER BY created_at, rowid`,
    workshopId,
  ));
  const factionRows = kept("faction", allRows(
    `SELECT id, name, blurb, goal, attitude_to_party, power, tags_json, portrait_path, realm_ids_json, kind, ranks_json, values_json, hidden, reach FROM factions WHERE campaign_id = ?`,
    workshopId,
  )).sort(rowsByName);
  const ownIds = (rows: Array<Row & { home?: string }>) => rows.map((row) => (row.home === undefined || row.home === workshopId ? str(row.id) : ""));

  // What the World entries link to travels with them (src/lib/worldforge/model.ts Binding).
  const worldDoc = hasWorldDoc(workshopId) ? getWorldDoc(workshopId) : null;
  // The entries of the rows this export takes.
  const taken: Record<Shelf, Set<string>> = { npc: new Set(ownIds(npcRows)), location: new Set(ownIds(locationRows)), faction: new Set(ownIds(factionRows)), lore: new Set(ownIds(loreRows)) };
  const worldEntries = worldDoc
    ? Object.entries(worldDoc.entries).flatMap(([ref, entry]) => {
        const row = options.only ? parseRef(ref) : null;
        return !options.only || (row && taken[row.shelf].has(row.id)) ? [entry] : [];
      })
    : [];
  // A usual company's creatures are used as a linked stat block is.
  const bound = worldEntries.flatMap((entry): Binding[] => [...entry.bindings, ...companyOf(entry).map((row) => ({ kind: "monster" as const, ref: row.ref }))]);
  const boundHomebrew = (kind: Binding["kind"]) =>
    bound.filter((binding) => binding.kind === kind && binding.ref.startsWith("homebrew:") && !binding.ref.startsWith("homebrew:@")).map((binding) => binding.ref.slice("homebrew:".length));
  const tableRows = kept("table", allRows(`SELECT id, name, entries_json, no_replacement FROM roll_tables WHERE campaign_id = ?`, workshopId)).sort(rowsByName);
  const tableEntries = tableRows.map((row) => parseJson<unknown[]>(str(row.entries_json, "[]"), []));
  const shopRows = kept("shop", allRows(`SELECT * FROM shops WHERE campaign_id = ?`, workshopId)).sort(rowsByName);
  const [region] = picks("region", HOME_REGION) ? allRows(`SELECT * FROM overworld_maps WHERE campaign_id = ?`, workshopId) : [];
  const premise = picks("front", FRONT_PREMISE) ? campaign.description ?? "" : "";
  const houseRulesText = picks("front", FRONT_RULES) ? getHouseRulesText(workshopId) : "";
  const mapLabels = mapRows.map((row) => parseJson<unknown[]>(str(row.labels_json, "[]"), []));
  const shelf = shelfForBundle({
    ownerUserId: campaign.ownerUserId,
    setting: campaign.gameSettings,
    scope: manifest.shelf,
    statBlocks: [
      ...npcRows.map((row) => portableStatBlock(str(row.stat_block))),
      ...boundHomebrew("monster").map((id) => `homebrew:${id}`),
      // A map pin that opens a monster names one the workshop uses.
      ...mapLabels.flat().flatMap((label) => {
        const ref = (label as { ref?: { kind?: unknown; id?: unknown } } | null)?.ref;
        return ref?.kind === "monster" && typeof ref.id === "string" ? [ref.id] : [];
      }),
    ],
    boundIds: boundHomebrew("item"),
    rosters: encounterRows.map((row) => parseJson<unknown[]>(str(row.enemies_json, "[]"), [])),
    sheets: pregenRows.map((row) => row.sheet),
    // A roll-table row that is a monster or an item, and what the shops sell.
    tableRefs: tableEntries.flat().flatMap((entry) => {
      const ref = (entry as { ref?: { kind?: unknown; name?: unknown } } | null)?.ref;
      return typeof ref?.kind === "string" && typeof ref.name === "string" ? [{ kind: ref.kind, name: ref.name }] : [];
    }),
    stock: shopRows.flatMap((row) => [
      ...normalizeStock(parseJson<unknown>(str(row.stock_json, "[]"), [])),
      ...normalizeStock(parseJson<unknown>(str(row.prepared_stock_json) || "[]", [])),
    ]).map((line) => line.itemName).concat(
      // What a faction's ranks sell and give (faction-ranks-logic.ts).
      factionRows.flatMap((row) => normalizeRanks(parseJson<unknown>(str(row.ranks_json, "[]"), [])).flatMap((rank) => [...rank.stock, ...(rank.gift ? [rank.gift] : [])].map((item) => item.name))),
    ),
    // Every word the workshop's prep says, wherever it is written.
    texts: [
      ...beats.map((row) => `${str(row.title)}\n${str(row.body)}`),
      ...encounterRows.map((row) => `${str(row.notes)}\n${str(row.battlefield)}\n${stringsIn(parseJson<unknown>(str(row.extras_json, "{}"), {})).join("\n")}`),
      ...locationRows.map((row) => str(row.layout_description)),
      ...loreRows.map((row) => str(row.body)),
      ...npcRows.map((row) => [str(row.trait), str(row.role), ...stringsIn(parseJson<unknown>(str(row.personality_json), str(row.personality_json))), ...stringsIn(parseJson<unknown>(str(row.goals_json), str(row.goals_json)))].join("\n")),
      ...factionRows.map((row) => `${str(row.blurb)}\n${str(row.goal)}\n${normalizeRanks(parseJson<unknown>(str(row.ranks_json, "[]"), [])).map((rank) => rank.hook).join("\n")}`),
      ...mapRows.map((row) => str(row.notes)),
      ...(region ? [str(region.notes)] : []),
      houseRulesText,
      ...worldEntries.map((entry) => stringsIn({ ...entry, bindings: [], company: [] }).join("\n")),
    ],
  });
  const shelfById = new Map(listHomebrew(campaign.ownerUserId).map((entry) => [entry.id, entry]));
  const bundle: WorkshopBundle = {
    kind: WORKSHOP_BUNDLE_KIND,
    version: WORKSHOP_BUNDLE_VERSION,
    manifest,
    genre: campaign.gameSettings.genre,
    theme: campaign.theme ?? "",
    premise,
    targetParty: normalizeTargetParty(campaign.gameSettings.targetParty),
    houseRulesText,
    variantRules: { ...campaign.gameSettings.variantRules },
    lore: loreRows.map((row) => ({
      category: str(row.category, "other"),
      title: str(row.title),
      body: str(row.body),
      tags: parseJson<string[]>(str(row.tags_json, "[]"), []),
      // An entry only some characters were told in is no party's elsewhere:
      // the characters stay behind (src/lib/worldforge/model.ts remapDoc).
      visibility: str(row.visibility) === "dm" || toldLore.has(str(row.id)) ? ("dm" as const) : ("party" as const),
      pinned: Number(row.pinned) === 1,
      image: loadImage(row.image_path, budget),
      // How it is dressed (docs/vtt-parity-implementation-plan.md 5.6).
      style: (str(row.style) === "parchment" || str(row.style) === "notice" ? str(row.style) : "plain") as "plain" | "parchment" | "notice",
      realm: str(row.realm_id),
      priority: priorityFromColumn(Number(row.priority)),
    })),
    locations: locationRows.map((row) => ({
      name: str(row.name),
      layoutDescription: str(row.layout_description),
      connections: parseJson<string[]>(str(row.connections_json, "[]"), []).filter((name) => !leftOut.has(textKey(name))),
      map: at(mapIndex, row.prepared_map_id),
      ambience: row.ambience_json ? parseJson<Record<string, unknown> | null>(str(row.ambience_json), null) : null,
      partOf: typeof row.parent_name === "string" ? row.parent_name : null,
      // A shared workshop's place lies in a realm of that workshop, which
      // this bundle does not carry: it lands at home.
      realm: row.home === workshopId ? str(row.realm_id) : "",
      ref: refFor(row.home, "locations", str(row.id)),
      hidden: Number(row.hidden) === 1,
      shared: row.home !== workshopId,
    })),
    npcs: npcRows.map((row) => ({
      name: str(row.name),
      attitude: (["hostile", "indifferent", "friendly"] as const).includes(
        str(row.attitude) as "hostile",
      )
        ? (str(row.attitude) as "hostile" | "indifferent" | "friendly")
        : "indifferent",
      trait: str(row.trait),
      location: str(row.location),
      role: str(row.role),
      gender: storedGender(row.gender),
      race: storedRace(row.race),
      attraction: normalizeAttraction(str(row.attraction_json)),
      aliases: parseJson<string[]>(str(row.aliases_json, "[]"), []),
      personality: str(row.personality_json),
      goals: str(row.goals_json),
      relations: str(row.relations_json),
      portrait: loadImage(row.portrait_url, budget),
      voice: row.voice_json ? parseJson<Record<string, unknown> | null>(str(row.voice_json), null) : null,
      statBlock: portableStatBlock(str(row.stat_block)),
      ...knownAtStartOf(str(row.known_before_json)),
      ref: refFor(row.home, "npcs", str(row.id)),
      shared: row.home !== workshopId,
    })),
    themes: themesForBundle(workshopId, (picture) => loadImage(picture, budget)),
    factions: factionRows.map((row) => ({
      name: str(row.name),
      blurb: str(row.blurb),
      goal: str(row.goal),
      attitude: (["hostile", "wary", "neutral", "friendly", "allied"] as const).includes(str(row.attitude_to_party) as "neutral")
        ? (str(row.attitude_to_party) as "hostile" | "wary" | "neutral" | "friendly" | "allied")
        : "neutral",
      power: Math.max(0, Math.min(5, Number(row.power) || 0)),
      tags: parseJson<string[]>(str(row.tags_json, "[]"), []),
      members: kept("npc", allRows(`SELECT id, name FROM npcs WHERE campaign_id = ? AND faction_id = ?`, workshopId, String(row.id))).map((npc) => str(npc.name)),
      portrait: loadImage(row.portrait_path, budget),
      realms: parseJson<unknown[]>(str(row.realm_ids_json, "[]"), []).filter((id): id is string => typeof id === "string").slice(0, 20),
      kind: normalizeFactionKind(row.kind),
      ranks: normalizeRanks(parseJson<unknown>(str(row.ranks_json, "[]"), [])),
      values: normalizeValues(parseJson<unknown>(str(row.values_json, "{}"), {})),
      hidden: Boolean(row.hidden),
      reach: normalizeReach(row.reach),
    })),
    encounters: encounterRows.map((row) => {
      const map = parseJson<Record<string, unknown>>(str(row.map_json, "{}"), {});
      const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null);
      return {
        name: str(row.name),
        // One of the author's own monsters by its name, as a Cast member's
        // stat block travels (workshop-bundle-refs.ts).
        enemies: portableRoster(parseJson<unknown[]>(str(row.enemies_json, "[]"), [])),
        battlefield: str(row.battlefield),
        notes: str(row.notes),
        map: {
          map: at(mapIndex, map.mapId),
          scene: typeof map.scene === "string" ? map.scene : null,
          seed: number(map.seed),
          theme: typeof map.theme === "string" ? map.theme : null,
          ambient: typeof map.ambient === "string" ? map.ambient : null,
          width: number(map.width),
          height: number(map.height),
        },
        extras: portableExtras(parseJson<Record<string, unknown>>(str(row.extras_json, "{}"), {}), { faction: indexOf(factionRows), lore: indexOf(loreRows) }),
        // The moment a test of it was saved to start from (issue 685): a
        // scenario travels with the fight it opens, without the author's
        // library characters' ids and names (portableSetup).
        setup: (() => {
          const setup = parseFightSetup(parseJson<unknown>(str(row.setup_json, ""), null));
          return setup ? portableSetup(setup) : null;
        })(),
        ref: refFor(row.home, "encounters", str(row.id)),
        shared: row.home !== workshopId,
      };
    }),
    tables: tableRows.map((row, index) => ({
      name: str(row.name),
      entries: tableEntries[index],
      noReplacement: Number(row.no_replacement) === 1,
    })),
    maps: mapRows.map((row, mapIndexAt) => {
      const backdrop = loadImage(row.backdrop_path, budget);
      return {
        name: str(row.name),
        notes: str(row.notes),
        tags: parseJson<string[]>(str(row.tags_json, "[]"), []),
        width: Number(row.width) || 1,
        height: Number(row.height) || 1,
        terrain: str(row.terrain),
        ambient: str(row.ambient, "day"),
        theme: str(row.theme, "field"),
        lights: parseJson<unknown[]>(str(row.lights_json, "[]"), []),
        seed: Number(row.seed) || 0,
        backdrop,
        // The transform is meaningless without its art, so it only travels
        // alongside it.
        backdropTransform: backdrop
          ? parseJson<Record<string, unknown>>(str(row.backdrop_transform_json, "{}"), {})
          : {},
        skin: { ...normalizeMapSkin(parseJson<unknown>(str(row.skin_json, "{}"), {})) },
        outdoors: row.outdoors === null || row.outdoors === undefined ? null : Number(row.outdoors) === 1,
        // How deep its chasm is; null is the default (drop-logic.ts).
        dropFeet: row.drop_feet === null || row.drop_feet === undefined ? null : Number(row.drop_feet),
        // What moves on it (moving-parts.ts); a way to another map also names it.
        movingParts: parseJson<unknown[]>(str(row.moving_parts_json, "[]"), []),
        // A pin opens the row at its place in this bundle (workshop-bundle-refs.ts).
        labels: portableLabels(mapLabels[mapIndexAt], { lore: indexOf(loreRows), npc: npcIndex, table: indexOf(tableRows) }),
        props: parseJson<unknown[]>(str(row.props_json, "[]"), []),
        doors: parseJson<Record<string, unknown>>(str(row.doors_json, "{}"), {}),
        zones: parseJson<unknown[]>(str(row.zones_json, "[]"), []),
        drawings: parseJson<unknown[]>(str(row.drawings_json, "[]"), []),
        ambience: parseJson<Record<string, unknown>>(str(row.ambience_json, "{}"), {}),
        overlay: loadImage(row.overlay_path, budget),
        // An addon's view of the map, its model inline (map-addon-view-bundle.ts).
        addonView: exportMapAddonView(row.addon_view_json, budget),
        ref: refFor(row.home, "maps", str(row.id)),
        shared: row.home !== workshopId,
      };
    }),
    storyboard: [],
    clues: [],
    clocks: [],
    // The shelf: hand-built monsters, and items, spells and options, so a
    // prepared encounter or a pregen that names one finds it on the other
    // side; the whole shelf, or only what this workshop uses
    // (workshop-bundle-shelf.ts).
    monsters: shelf.monsters.map((entry) => ({
      name: entry.draft.name,
      desc: entry.desc,
      stats: entry.draft.stats,
      extraDamagePerRound: entry.draft.extraDamagePerRound,
      ...(entry.provenance ? { provenance: entry.provenance } : {}),
    })),
    homebrew: shelf.homebrew.map((entry) => ({
      kind: entry.kind as Exclude<typeof entry.kind, "monster">,
      name: entry.name,
      // A subclass of a workshop class, and a spell tagged with one, name
      // the class as another server can find it (workshop-bundle-shelf.ts
      // portableEntryData), and a species carries its faces (issue 1375).
      data: travellingEntryData(entry.kind, portableEntryData(entry, shelfById), budget),
    })),
    // The owner's library characters filed under this workshop, their
    // homebrew written by kind and name rather than by this server's ids.
    pregens: pregenRows.map((row) => ({ name: row.name, level: row.level, role: row.role, sheet: portableSheet(row.sheet, shelfById) })),
    // The world pack draft travels whole, art and all; it is the one thing
    // in a workshop that was built to be handed on.
    // The Market (#171), the place and keeper as indexes like a card's picks.
    shops: shopRows.map((row) => {
      const prepared = str(row.prepared_stock_json);
      return {
        name: str(row.name),
        kind: str(row.kind, "general"),
        size: str(row.size, "village"),
        location: at(locationIndex, row.location_id),
        locationName: str(row.location_name),
        keeper: at(npcIndex, row.keeper_npc_id),
        stock: normalizeStock(parseJson<unknown>(str(row.stock_json, "[]"), [])),
        preparedStock: prepared ? normalizeStock(parseJson<unknown>(prepared, [])) : null,
        markup: clampMarkup(Number(row.markup) || 1),
        buys: Number(row.buys) === 1,
        restockDays: Math.max(0, Math.min(365, Math.round(Number(row.restock_days) || 0))),
      };
    }),
    plugin: hasPackDraft(workshopId) ? getPackDraft(workshopId).draft : null,
    world: worldForBundle(
      workshopId,
      { npc: ownIds(npcRows), location: ownIds(locationRows), faction: ownIds(factionRows), lore: ownIds(loreRows) },
      (image) => loadImage(image, budget),
      // A link to the author's own record travels by that record's name, and
      // only when the record is on the shelf the bundle carries. A place's
      // battle map or encounter travels by its place in the bundle's own
      // list, and only when the bundle carries it.
      (binding) => {
        if (binding.kind === "map" || binding.kind === "encounter") {
          const index = at(binding.kind === "map" ? mapIndex : encounterIndex, binding.ref);
          return index === null ? null : { kind: binding.kind, ref: `@${binding.kind}:#${index}` };
        }
        if (!binding.ref.startsWith("homebrew:")) return binding;
        const id = binding.ref.slice("homebrew:".length);
        const name =
          binding.kind === "monster"
            ? shelf.monsters.find((monster) => monster.id === id)?.draft.name
            : shelf.homebrew.find((entry) => entry.id === id && entry.kind === "item")?.name;
        return name && !name.includes(":") ? { kind: binding.kind, ref: `homebrew:@${binding.kind}:${name}` } : null;
      },
    ),
    overworld: null,
    realms: [],
    crossings: [],
    dependsOn: common ? { name: common.title.slice(0, 80) } : null,
    // The workshop's own mark, or the mark of a book's creature or item
    // it takes along from the shelf.
    // An entry brought in with no known licence makes the bundle its
    // owner's own too (src/lib/provenance/provenance-logic.ts).
    privateSource:
      privateSourceOf(workshopId) ||
      privateSourceOfEntries([...shelf.monsters.map((monster) => monster.id), ...shelf.homebrew.map((entry) => entry.id)]) ||
      privateMarkOf(shelf.report.private),
  };

  // The region maps, with their anchors as indexes into the places: the
  // home realm's as `overworld`, every other realm's on its own entry, and
  // the crossings between them (src/lib/db/workshop-bundle-realms.ts).
  const image = (relPath: unknown) => loadImage(relPath, budget);
  const factionIndex = indexOf(factionRows);
  if (region) {
    bundle.overworld = regionForBundle(region, locationIndex, image, factionIndex);
  }
  Object.assign(bundle, realmsForBundle(workshopId, locationIndex, image, factionIndex));
  if (options.only) bundle.realms = bundle.realms?.map((realm) => (picks("region", realm.ref) ? realm : { ...realm, map: null }));

  // The board last, because its arrows have to become indexes into the
  // array that is being built, and that array has to exist first.
  const indexById = new Map(beats.map((row, index) => [str(row.id), index]));
  bundle.storyboard = beats.map((row) => {
    const edges = parseJson<string[]>(str(row.edges_json, "[]"), []);
    const links = parseJson<Record<string, unknown>>(str(row.links_json, "{}"), {});
    const routes = normalizeRoutes(parseJson<unknown>(str(row.routes_json, "{}"), {}), edges);
    const link = (index: number | null) => (index === null ? {} : index);
    const picks = {
      npc: link(at(npcIndex, links.npcId)),
      map: link(at(mapIndex, links.mapId)),
      encounter: link(at(encounterIndex, links.encounterId)),
      location: link(at(locationIndex, links.locationId)),
    };
    return {
      kind: str(row.kind, "event") as WorkshopBundle["storyboard"][number]["kind"],
      title: str(row.title),
      body: str(row.body),
      edges: edges
        .map((edge) => indexById.get(edge))
        .filter((index): index is number => index !== undefined),
      routes: Object.entries(routes)
        .map(([to, route]) => ({ to: indexById.get(to) ?? -1, kind: route.kind, label: route.label }))
        .filter((route) => route.to >= 0),
      links: {
        ...Object.fromEntries(Object.entries(picks).filter(([, index]) => typeof index === "number")),
        ...(typeof links.secretId === "string" ? { secret: links.secretId } : {}),
      } as WorkshopBundle["storyboard"][number]["links"],
      x: Number(row.x) || 0,
      y: Number(row.y) || 0,
      ref: refFor(workshopId, "beats", str(row.id)),
    };
  });
  // The clues and clocks after the board, since they point into it.
  // A clue on a secret a card uses names both: the card is what a server
  // from before the link finds it by.
  const cardOfSecret = new Map(bundle.storyboard.flatMap((beat, index): Array<[string, number]> => (beat.links.secret ? [[beat.links.secret, index]] : [])));
  const { clockIds, ...story } = storyForBundle(
    workshopId,
    {
      beat: (id) => indexById.get(id) ?? cardOfSecret.get(id) ?? null,
      npc: (id) => at(npcIndex, id),
      location: (id) => at(locationIndex, id),
      faction: (id) => at(factionIndex, id),
    },
    options.only ? picks : null,
  );
  Object.assign(bundle, story);
  if (options.only && bundle.world) {
    // A secret goes with the card that uses it, or by its own tick.
    const doc = bundle.world.doc as { secrets?: Array<{ id: string }> };
    bundle.world.doc = { ...bundle.world.doc, secrets: (doc.secrets ?? []).filter((secret) => cardOfSecret.has(secret.id) || picks("secret", secret.id)) };
  }

  const rowIds = (rows: Row[]) => rows.map((row) => str(row.id));
  const marked = new Set([...shelf.monsters.map((monster) => ({ id: monster.id, name: monster.draft.name })), ...shelf.homebrew].filter((entry) => privateSourceOfEntries([entry.id])).map((entry) => entry.name));
  return {
    bundle,
    skippedImages: budget.skipped,
    shelf: shelf.report,
    // What it takes from the shelf that only its owner may use, by name.
    privateEntries: [...new Set([...marked, ...shelf.report.private])].map((name) => ({ name, marked: marked.has(name) })),
    ids: {
      beats: rowIds(beats), npcs: rowIds(npcRows), locations: rowIds(locationRows), maps: rowIds(mapRows), encounters: rowIds(encounterRows), lore: rowIds(loreRows),
      factions: rowIds(factionRows), tables: rowIds(tableRows), shops: rowIds(shopRows), clocks: clockIds, pregens: rowIds(pregenRows),
    },
  };
}

// The published book a workshop is from (private-sources.ts), or the book
// of a creature, item or spell it takes from the GM's shelf: what a world
// pack, a plugin export and a plugin pull refuse. The shelf is read the way
// a bundle export reads it, so the two never disagree.
export function workshopPrivateSource(workshopId: string): string {
  const own = privateSourceOf(workshopId);
  if (own) return own;
  const exported = exportWorkshopBundle(workshopId, { name: "Private source check", blurb: "check", inspiredBy: "check", shelf: "used" });
  return "bundle" in exported ? (exported.bundle.privateSource ?? "") : "";
}
