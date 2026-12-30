import { getDatabase, parseJson } from "@/lib/db/core";
import { secretsIn } from "@/lib/db/card-secrets";
import { copyPrivateSource, privateSourceOf } from "@/lib/db/private-sources";
import { CAMPAIGN_DESCRIPTION_MAX } from "@/lib/campaign-types";
import { byName, textKey } from "@/lib/language/text-logic";
import { resolveMonster } from "@/lib/bestiary";
import { tableAuthors } from "@/lib/db/homebrew";
import { rosterMonsters } from "@/lib/db/workshop-bundle-shelf";
import { getCampaignById, updateCampaignInfo, updateGameSettings, type Campaign } from "@/lib/db/campaigns";
import { embedPendingLore, listLoreEntries, listLoreEntriesWithAttachments } from "@/lib/db/lore";
import { getBeat, listBeats } from "@/lib/db/workshop-beats";
import { arrivedSecrets, importStoryPrep } from "@/lib/db/story-import";
import { compileBoard, summarizeCompile, type CompiledBoard } from "@/lib/workshop/board-compile";
import {
  writeStoryboardColumns,
  writeStoryboardRows,
  type BoardResolver,
} from "@/lib/db/workshop-storyboard";
import { getHouseRulesText, setHouseRules } from "@/lib/db/rules";
import { mergeHouseRules } from "@/lib/rulesets/logic";
import { arcRoom } from "@/lib/dm/arc-logic";
import { checkProse, proseWarningLine } from "@/lib/workshop/prose-check";
import { copiesFrom, recordOrigin, type OriginKind } from "@/lib/db/content-origins";
import { linkWorkshop } from "@/lib/db/campaign-workshops";
import {
  copyFactions,
  copyKind,
  copyOneRow,
  type CopyContext,
  type RowKind,
} from "@/lib/db/content-copy";
import { copyRegionMaps, homeLandFor } from "@/lib/db/content-copy-realms";
import { bindSequelRelationships, copySequel, storyToContinue } from "@/lib/db/sequel";
import { listSheets } from "@/lib/db/sheets";
import { getCommonWorkshop } from "@/lib/db/workshop-common";
import { getWorldDoc, hasWorldDoc } from "@/lib/db/world-forge";
import { arrivingShelf, bringItems, bringMonsters } from "@/lib/db/import-monsters";
import { importRowsOf, remapImportedRefs, tableRowsLeftBehind } from "@/lib/db/content-import-refs";
import { parseRef } from "@/lib/worldforge/model";
import { copyWorldDoc } from "@/lib/db/world-forge-io";
import { normalizeStock } from "@/lib/db/shops";
import {
  LINK_KINDS,
  WORLD_RECORD_KINDS,
  emptyExisting,
  emptySource,
  planImport,
  withRequired,
  type WorldRecordFacts,
  type WorldRecordKind,
  type AgainMode,
  type ArcMode,
  type BoardFacts,
  type ImportExisting,
  type ImportKind,
  type ImportPlan,
  type ImportSource,
  type LinkKind,
} from "@/lib/workshop/import";

// Executing a content import. The decisions are all in
// src/lib/workshop/import.ts; this reads the rows, writes the copies inside
// one transaction, and kicks the embedding work that has to happen after it.
//
// Everything here copies BETWEEN TWO CAMPAIGN IDS, which is the payoff of
// making a workshop a campaigns row: there is no translation layer, only new
// primary keys and a different campaign_id. Because that is all it is, the
// SOURCE does not have to be a workshop. A campaign already being played
// holds the same tables, so copying a cast, a region and a shelf of maps out
// of last year's game into this year's is the same walk over the same rows.
// Who is allowed to copy out of what is decided in
// src/lib/db/import-sources.ts, never here.
//
// The row copies themselves are src/lib/db/content-copy.ts (every column,
// references remapped), and every copy records where it came from
// (src/lib/db/content-origins.ts), which is what lets a second import keep
// what the first one brought rather than numbering a duplicate.

type Row = Record<string, unknown>;

function allRows(sql: string, ...args: unknown[]): Row[] {
  return getDatabase().prepare(sql).all(...args) as Row[];
}

// What a campaign or workshop holds, named for the picker. Rows keep their
// real ids so the plan can point back at them.
export function readImportSource(sourceId: string): ImportSource {
  const source = emptySource();
  source.lore = allRows(
    `SELECT id, title AS name FROM lore_entries WHERE campaign_id = ? ORDER BY created_at`,
    sourceId,
  ) as ImportSource["lore"];
  // The map a place stands on rides along, so the planner can say which
  // places would arrive without it.
  source.locations = allRows(
    `SELECT id, name, prepared_map_id FROM locations WHERE campaign_id = ? ORDER BY created_at`,
    sourceId,
  ).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    ...(row.prepared_map_id ? { mapId: String(row.prepared_map_id) } : {}),
  }));
  // The roster refs ride along so the planner can warn about homebrew slugs,
  // which are user-scoped and do not travel (src/lib/workshop/import.ts),
  // and the map the fight is drawn on, for the same reason as a place's.
  source.encounters = allRows(
    `SELECT id, name, enemies_json, map_json FROM encounter_templates WHERE campaign_id = ?`,
    sourceId,
  ).map((row) => {
    const mapId = parseJson<{ mapId?: unknown }>(String(row.map_json ?? ""), {}).mapId;
    return {
      id: String(row.id),
      name: String(row.name),
      monsters: (parseJson(String(row.enemies_json ?? ""), []) as Array<{ monster?: unknown }>).map(
        (entry) => String(entry?.monster ?? ""),
      ),
      ...(typeof mapId === "string" && mapId ? { mapId } : {}),
    };
  }).sort(byName);
  source.tables = (allRows(`SELECT id, name FROM roll_tables WHERE campaign_id = ?`, sourceId) as ImportSource["tables"]).sort(byName);
  source.npcs = (allRows(`SELECT id, name FROM npcs WHERE campaign_id = ?`, sourceId) as ImportSource["npcs"]).sort(byName);
  source.factions = (allRows(`SELECT id, name FROM factions WHERE campaign_id = ?`, sourceId) as ImportSource["factions"]).sort(byName);
  source.maps = (allRows(`SELECT id, name FROM prepared_maps WHERE campaign_id = ?`, sourceId) as ImportSource["maps"]).sort(byName);
  source.themes = (allRows(`SELECT id, name FROM campaign_themes WHERE campaign_id = ?`, sourceId) as ImportSource["themes"]).sort(byName);
  // A shop's place and keeper ride along so the planner can say which
  // shops would arrive unplaced or unkept, and its shelf's size for the
  // preview (#171). The shelf counted is the one a copy starts with.
  source.shops = allRows(
    `SELECT id, name, location_id, keeper_npc_id, stock_json, prepared_stock_json FROM shops WHERE campaign_id = ?`,
    sourceId,
  ).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    ...(row.location_id ? { placeId: String(row.location_id) } : {}),
    ...(row.keeper_npc_id ? { keeperId: String(row.keeper_npc_id) } : {}),
    lines: normalizeStock(parseJson(String(row.prepared_stock_json || row.stock_json || "[]"), [])).length,
  })).sort(byName);

  const beats = allRows(
    `SELECT COUNT(*) AS n FROM workshop_beats WHERE campaign_id = ?`,
    sourceId,
  ) as Array<{ n: number }>;
  source.storyboard = beats[0]?.n
    ? [{ id: sourceId, name: `The storyboard (${beats[0].n} cards)` }]
    : [];

  const overworld = allRows(
    `SELECT campaign_id AS id FROM overworld_maps WHERE campaign_id = ?`,
    sourceId,
  );
  source.overworld = overworld.length
    ? [{ id: sourceId, name: "Region map" }]
    : [];

  const houseRules = getHouseRulesText(sourceId);
  source.houseRules = houseRules.trim() ? [{ id: sourceId, name: "House rules" }] : [];

  source.world = hasWorldDoc(sourceId) ? [{ id: sourceId, name: "WorldForge" }] : [];

  // A played campaign's story, to continue in a new one (src/lib/db/sequel.ts).
  source.story = storyToContinue(sourceId) ? [{ id: sourceId, name: "The story so far" }] : [];

  return source;
}

// The names already at the target, so the planner can number collisions.
export function readTargetExisting(campaignId: string): ImportExisting {
  const existing = emptyExisting();
  const names = (sql: string) =>
    allRows(sql, campaignId).map((row) => String(row.name ?? ""));
  existing.lore = names(`SELECT title AS name FROM lore_entries WHERE campaign_id = ?`);
  existing.locations = names(`SELECT name FROM locations WHERE campaign_id = ?`);
  existing.encounters = names(`SELECT name FROM encounter_templates WHERE campaign_id = ?`);
  existing.tables = names(`SELECT name FROM roll_tables WHERE campaign_id = ?`);
  existing.npcs = names(`SELECT name FROM npcs WHERE campaign_id = ?`);
  existing.factions = names(`SELECT name FROM factions WHERE campaign_id = ?`);
  existing.maps = names(`SELECT name FROM prepared_maps WHERE campaign_id = ?`);
  existing.shops = names(`SELECT name FROM shops WHERE campaign_id = ?`);
  existing.themes = names(`SELECT name FROM campaign_themes WHERE campaign_id = ?`);
  // A board is compiled rather than copied, so there is no name to collide
  // on. What matters at the target is whether an arc already exists, which
  // planImport is told separately.
  existing.storyboard = [];
  existing.overworld = allRows(
    `SELECT campaign_id FROM overworld_maps WHERE campaign_id = ?`,
    campaignId,
  ).length
    ? ["Region map"]
    : [];
  existing.houseRules = getHouseRulesText(campaignId).trim() ? ["House rules"] : [];
  existing.world = hasWorldDoc(campaignId) ? ["WorldForge"] : [];
  existing.story = [];
  return existing;
}

const ROW_KIND_SET = new Set<string>(["maps", "locations", "lore", "tables", "encounters", "npcs", "factions", "shops", "themes"]);

// Live copies at the target of the source's rows, per import kind, for the
// planner's "already here" (src/lib/db/content-origins.ts).
function alreadyHereBy(copies: Map<string, string>): Partial<Record<ImportKind, string[]>> {
  const here: Partial<Record<ImportKind, string[]>> = {};
  for (const key of copies.keys()) {
    const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    if (ROW_KIND_SET.has(kind)) {
      (here[kind as ImportKind] ??= []).push(id);
    }
  }
  return here;
}

const LINK_TABLES: Record<LinkKind, string> = {
  npcs: "npcs",
  maps: "prepared_maps",
  encounters: "encounter_templates",
  locations: "locations",
};

// The links the compile will actually use, by kind. A link on a hook or a
// secret, or a map on a scene that is not a fight or a place, has nowhere
// to land in a campaign and is counted separately for the preview.
function usedLinks(compiled: CompiledBoard): Record<LinkKind, string[]> {
  const used: Record<LinkKind, string[]> = { npcs: [], maps: [], encounters: [], locations: [] };
  for (const entry of compiled.lore) {
    if (entry.links.locationId) used.locations.push(entry.links.locationId);
    if (entry.links.locationId && entry.links.mapId) used.maps.push(entry.links.mapId);
  }
  for (const entry of compiled.encounters) {
    if (entry.encounterId) used.encounters.push(entry.encounterId);
    if (entry.mapId) used.maps.push(entry.mapId);
  }
  for (const card of [...compiled.arcPlan, ...compiled.moments]) {
    if (card.links.npcId) used.npcs.push(card.links.npcId);
    if (card.links.locationId) used.locations.push(card.links.locationId);
    if (card.links.encounterId) used.encounters.push(card.links.encounterId);
  }
  return used;
}

function boardFactsFor(source: Campaign, compiled: CompiledBoard, common: Campaign | null): BoardFacts {
  const links = usedLinks(compiled);
  const inCommon = (kind: LinkKind) =>
    common
      ? [...new Set(links[kind])].filter((id) =>
          Boolean(
            getDatabase()
              .prepare(`SELECT 1 FROM ${LINK_TABLES[kind]} WHERE id = ? AND campaign_id = ?`)
              .get(id, common.id),
          ),
        )
      : [];
  return {
    links,
    common: common
      ? {
          title: common.title,
          links: Object.fromEntries(LINK_KINDS.map((kind) => [kind, inCommon(kind)])) as Record<LinkKind, string[]>,
        }
      : null,
    beats: compiled.arcBeats,
    moments: compiled.moments.length,
    arcProblem: summarizeCompile(compiled, false).arcRefusal,
    beatTitles: compiled.arcPlan.map((beat) => getBeat(beat.cardId)?.title ?? beat.cardId),
    momentTitles: compiled.moments.map((moment) => moment.name),
    proseNotes: listBeats(source.id)
      .map((card) => ({ title: card.title, message: proseWarningLine(checkProse(card.body)) }))
      .filter((note) => note.message),
  };
}

// Whether a source's storyboard compiles into a story arc of its own: a
// premise and enough beats (src/lib/workshop/board-compile.ts). What the
// creation wizard needs to warn that AI Story Setup will meet it (issue 249)
// before any campaign exists to plan against.
export function boardWritesArc(sourceId: string): boolean {
  const compiled = compileBoard(listBeats(sourceId));
  return compiled.arcBeats.length > 0 && !summarizeCompile(compiled, false).arcRefusal;
}

// `exclude`: the kinds WorldForge needs that the DM chose to leave behind
// (audit finding WF-07, src/lib/workshop/import-kinds.ts withRequired).
export type ImportOptions = { again?: AgainMode; arcMode?: ArcMode; exclude?: readonly ImportKind[] };

// What WorldForge says about each kind of record, for an exclusion that
// names exactly what it loses.
function worldFactsOf(sourceId: string): Partial<Record<WorldRecordKind, WorldRecordFacts>> {
  if (!hasWorldDoc(sourceId)) return {};
  const doc = getWorldDoc(sourceId);
  const kindOf: Record<string, WorldRecordKind> = { npc: "npcs", location: "locations", faction: "factions", lore: "lore" };
  const on = (ref: string, kind: WorldRecordKind) => kindOf[parseRef(ref)?.shelf ?? ""] === kind;
  return Object.fromEntries(
    WORLD_RECORD_KINDS.map((kind) => [
      kind,
      {
        entries: Object.keys(doc.entries).filter((ref) => on(ref, kind)).length,
        links: doc.links.filter((link) => on(link.from, kind) || on(link.to, kind)).length,
        pins: doc.pins.filter((pin) => pin.ref && on(pin.ref, kind)).length,
        secrets: doc.secrets.filter((secret) => on(secret.subject, kind) || secret.knownBy.some((ref) => on(ref, kind))).length,
        events: doc.events.filter((event) => event.refs.some((ref) => on(ref, kind))).length,
      },
    ]),
  );
}

export function planContentImport(
  sourceId: string,
  campaignId: string,
  selection: readonly ImportKind[],
  options: ImportOptions = {},
): ImportPlan {
  const source = getCampaignById(sourceId);
  const target = getCampaignById(campaignId);
  const chosen = withRequired(selection, options.exclude);
  const hasBoard = chosen.includes("storyboard") && source;
  const common = source && source.kind === "workshop" ? getCommonWorkshop(source) : null;
  const commonHere = common ? alreadyHereBy(copiesFrom(campaignId, common.id)) : {};
  const arc = target?.storyArc ?? null;
  const travelling = importRowsOf(sourceId, chosen);
  const alreadyHere = alreadyHereBy(copiesFrom(campaignId, sourceId));
  return planImport({
    selection,
    source: readImportSource(sourceId),
    existing: readTargetExisting(campaignId),
    targetHasHouseRules: Boolean(getHouseRulesText(campaignId).trim()),
    targetArc: arc ? { beats: arc.beats.map((beat) => beat.text), acts: arc.acts, ...arcRoom(arc) } : null,
    arcMode: options.arcMode,
    alreadyHere,
    again: options.again,
    commonHere,
    board: hasBoard ? boardFactsFor(source, compileBoard(listBeats(sourceId)), common) : null,
    exclude: options.exclude,
    worldFacts: chosen.includes("world") ? worldFactsOf(sourceId) : undefined,
    // The hand-built monsters the travelling NPCs and fights name that this
    // table's authors do not have, copied in on import (src/lib/db/import-monsters.ts).
    // The hand-built monsters and items the travelling rows name that this
    // table's authors do not have, copied in on import (import-monsters.ts).
    ...arrivingShelf(sourceId, campaignId, { world: chosen.includes("world"), npcs: chosen.includes("npcs"), encounters: chosen.includes("encounters") }, travelling),
    worldBound: chosen.includes("world") ? placeBoundCounts(sourceId) : undefined,
    // Roll-table rows whose NPC, lore entry or table will not be here.
    tableRowsLeft: chosen.includes("tables")
      ? tableRowsLeftBehind(sourceId, (kind, id) => chosen.includes(kind) || Boolean(alreadyHere[kind]?.includes(id)))
      : 0,
    ...(chosen.includes("overworld") ? regionLandOf(sourceId, campaignId) : {}),
  });
}

// Where the source's region map lands here (issue 1352): over the land an
// earlier import of it made, or beside a map already here as a new realm
// named after the source's home (src/lib/db/content-copy-realms.ts), and
// how many other lands with maps of their own come with it.
function regionLandOf(sourceId: string, campaignId: string): { regionLand?: { again: boolean; name: string }; sourceRealms: number } {
  const sourceRealms = (allRows(`SELECT COUNT(*) AS n FROM realms WHERE campaign_id = ? AND id <> '' AND terrain <> ''`, sourceId)[0]?.n as number) ?? 0;
  const earlier = copiesFrom(campaignId, sourceId).get("realms:");
  if (earlier !== undefined) {
    const name = earlier ? String(allRows(`SELECT name FROM realms WHERE campaign_id = ? AND id = ?`, campaignId, earlier)[0]?.name ?? "") : "";
    return { regionLand: { again: true, name }, sourceRealms };
  }
  if (!allRows(`SELECT 1 FROM overworld_maps WHERE campaign_id = ?`, campaignId).length) {
    return { sourceRealms };
  }
  const home = String(allRows(`SELECT name FROM realms WHERE campaign_id = ? AND id = ''`, sourceId)[0]?.name ?? "");
  return { regionLand: { again: false, name: home || getCampaignById(sourceId)?.title || "" }, sourceRealms };
}

// The battle maps and encounters a world's places link to, counted once each.
function placeBoundCounts(sourceId: string): { maps: number; encounters: number } {
  if (!hasWorldDoc(sourceId)) return { maps: 0, encounters: 0 };
  const bindings = Object.values(getWorldDoc(sourceId).entries).flatMap((entry) => entry.bindings);
  const count = (kind: "map" | "encounter") => new Set(bindings.filter((binding) => binding.kind === kind).map((binding) => binding.ref)).size;
  return { maps: count("map"), encounters: count("encounter") };
}

// Every row that travelled, as `kind:oldId` -> newId. Storyboard links, the
// region map's anchors and a workshop clone's cards are all rewritten
// through it (src/lib/db/campaign-clone.ts).
export type ImportIdMap = Map<string, string>;

export type ImportOutcome = {
  plan: ImportPlan;
  copied: number;
  idMap: ImportIdMap;
  // Rows an earlier import brought, kept rather than copied again.
  kept: number;
  // References that had nothing to land on and were cleared (#153).
  unbound: number;
  // Beats the board added to the campaign's arc.
  beatsAdded: number;
  // What both sides of a WorldForge reimport changed, kept as here (WF-03).
  worldConflicts?: string[];
  // Stat blocks and roster monsters nothing at this table answers to.
  unresolved?: string[];
  // Hand-built monsters copied into this table's bestiary for the NPCs and
  // fights that name them, and the owner's identical ones reused (WF-07).
  monstersBrought?: string[];
  monstersReused?: string[];
  // Hand-built items a World entry links to, copied into this table's
  // Homebrew, and the owner's identical ones reused (WF-17).
  itemsBrought?: string[];
  itemsReused?: string[];
  // Homebrew spells those monsters and items cast, copied in with them.
  spellsBrought?: string[];
  // Roll-table rows whose table, NPC or lore entry stayed behind, and what
  // each names here now (src/lib/db/content-import-refs.ts).
  referenceNotes?: string[];
};

// Copies the planned rows. One transaction, so a constraint the planner
// somehow failed to anticipate rolls the whole import back rather than
// leaving a campaign half-furnished.
//
// Embeddings and house-rules chunking happen AFTER the transaction: both
// walk the rows they just wrote and both can be slow, and neither should be
// able to hold a write lock open while a model runs.
export function runContentImport(input: {
  sourceId: string;
  campaignId: string;
  selection: readonly ImportKind[];
  houseRulesMode: "replace" | "append";
  again?: AgainMode;
  arcMode?: ArcMode;
  // Kinds WorldForge needs that the DM chose to leave behind (WF-07).
  exclude?: readonly ImportKind[];
}): ImportOutcome | { error: string } {
  const { sourceId, campaignId, houseRulesMode } = input;
  // WorldForge brings the records it describes unless the DM left one out.
  const selection = withRequired(input.selection, input.exclude);
  const again = input.again ?? "skip";
  const source = getCampaignById(sourceId);
  const campaign = getCampaignById(campaignId);
  if (!source || !campaign) {
    return { error: "Not found." };
  }
  if (source.id === campaign.id) {
    return { error: "Nothing can import into itself." };
  }

  // The table starts from every workshop this import draws on
  // (src/lib/db/campaign-workshops.ts): the one chosen, and a shared one
  // whose rows come along. Once each, however many rows travel.
  const linked = new Set<string>();
  const link = (workshopId: string) => {
    if (!linked.has(workshopId)) {
      linked.add(workshopId);
      linkWorkshop(campaignId, workshopId);
    }
  };

  // The plan is told what the DM ticked, so it can say what came with it.
  const plan = planContentImport(sourceId, campaignId, input.selection, { again, arcMode: input.arcMode, exclude: input.exclude });
  if (plan.empty) {
    // Nothing to copy is still a choice of workshop: one holding only
    // pregens, or prep an earlier import already brought, names the
    // workshop the table starts from all the same.
    if (source.kind === "workshop") {
      link(source.id);
    }
    return { plan, copied: 0, idMap: new Map(), kept: plan.kept, unbound: 0, beatsAdded: 0 };
  }

  const db = getDatabase();
  const now = new Date().toISOString();
  // Ids change on copy, so anything that points at a row by id has to be
  // rewritten through this map rather than carried across verbatim.
  const idMap: ImportIdMap = new Map();
  const counts = { copied: 0, kept: 0, unbound: 0 };
  // Links changed here and in the copied world (world-link-merge.ts).
  let worldConflicts: string[] = [];
  const finalNames = new Map<string, string>(
    plan.items.map((item) => [`${item.kind}:${item.sourceId}`, item.finalName]),
  );
  // Names taken at the target per kind, read when a row the planner did not
  // name (a linked fight, a shared record) first needs one.
  const taken = new Map<RowKind, Set<string>>();
  const takenFor = (kind: RowKind) => {
    const label = kind === "lore" ? "title" : "name";
    const table = { maps: "prepared_maps", locations: "locations", lore: "lore_entries", tables: "roll_tables", encounters: "encounter_templates", npcs: "npcs", shops: "shops", themes: "campaign_themes" }[kind];
    let set = taken.get(kind);
    if (!set) {
      set = new Set(allRows(`SELECT ${label} AS name FROM ${table} WHERE campaign_id = ?`, campaignId).map((row) => textKey(String(row.name))));
      taken.set(kind, set);
    }
    return set;
  };

  // One context per place rows come from: the source, and the source's
  // shared workshop when a card picks something there (#159).
  const contextFor = (originId: string, earlier: Map<string, string>, keep: boolean): CopyContext => ({
    sourceId: originId,
    campaignId,
    now,
    nameFor: (kind, id, fallback) => finalNames.get(`${kind}:${id}`) ?? fallback,
    track: (kind: OriginKind, sourceRowId: string, wanted?: string) => {
      const id = wanted ?? crypto.randomUUID();
      idMap.set(`${kind}:${sourceRowId}`, id);
      recordOrigin(campaignId, kind, id, originId, sourceRowId);
      // A row from the shared workshop draws on it too.
      if (originId !== sourceId) {
        link(originId);
      }
      return id;
    },
    resolve: (kind, sourceRowId) => idMap.get(`${kind}:${sourceRowId}`) ?? earlier.get(`${kind}:${sourceRowId}`) ?? null,
    kept: (kind, sourceRowId) => keep && earlier.has(`${kind}:${sourceRowId}`),
    counts,
  });
  const earlier = copiesFrom(campaignId, sourceId);
  const main = contextFor(sourceId, earlier, again === "skip");
  const common = source.kind === "workshop" ? getCommonWorkshop(source) : null;
  // A shared record is always reused once the campaign has it: bringing the
  // same recurring NPC in with every chapter is exactly what the shared
  // workshop exists to prevent.
  const shared = common ? contextFor(common.id, copiesFrom(campaignId, common.id), true) : null;
  if (shared) {
    shared.bring = (kind, id) =>
      ROW_KIND_SET.has(kind) ? copyOneRow(shared, kind as RowKind, id, takenFor(kind as RowKind)) : null;
  }
  const selected = new Set(selection);
  // Compiled before the transaction opens, because it is a read of the
  // SOURCE, which this import never writes to.
  const storyboard = selected.has("storyboard") ? compileBoard(listBeats(sourceId)) : null;
  const resolver: BoardResolver = {
    link: (kind, id) =>
      main.resolve(kind, id) ??
      // A fight card keeps the fight its author picked even when the
      // encounters were not ticked (#156); copyOneRow is scoped to the
      // source, so an id that is not one of its fights copies nothing.
      (kind === "encounters" ? copyOneRow(main, "encounters", id, takenFor("encounters")) : null) ??
      (shared ? shared.resolve(kind, id) ?? copyOneRow(shared, kind, id, takenFor(kind)) : null),
    compiled: (kind, cardId) => (again === "skip" ? earlier.get(`${kind}:${cardId}`) ?? null : null),
    record: (kind, rowId, cardId) => recordOrigin(campaignId, kind, rowId, sourceId, cardId),
    secretHere: (id) =>
      (selected.has("world") && secretsIn(sourceId).has(id)) ||
      arrivedSecrets(sourceId, campaignId).has(id) ||
      (common !== null && arrivedSecrets(common.id, campaignId).has(id)),
    loreReading: loreReadingIn(sourceId, (id) => main.resolve("lore", id)),
  };
  let fights: ReturnType<typeof writeStoryboardRows>["fights"] = new Map();

  db.transaction(() => {
    // Inside the transaction, so an import that fails leaves no link.
    if (source.kind === "workshop") {
      link(source.id);
    }
    // Which land the source's home is here, before any place is filed in
    // it: a region map arriving where one already is lands beside it as a
    // new realm (issue 1352), so one workshop per land works.
    main.home = homeLandFor(main, selected.has("overworld"));
    main.story = selected.has("story");
    // Maps first: places and fights bind to them by id, and the binding is
    // rewritten through the copy only if the copy already exists.
    if (selected.has("maps")) {
      copyKind(main, "maps");
    }
    if (selected.has("locations")) {
      copyKind(main, "locations");
    }
    if (selected.has("lore")) {
      copyKind(main, "lore");
    }
    if (selected.has("tables")) {
      copyKind(main, "tables");
    }
    if (selected.has("encounters")) {
      copyKind(main, "encounters");
    }
    // Factions are a choice of their own (WF-07); without it, each NPC
    // still brings the faction it belongs to (content-copy.ts factionFor).
    if (selected.has("factions")) {
      copyFactions(main);
    }
    if (selected.has("npcs")) {
      copyKind(main, "npcs");
    }
    // The story's half of a sequel, once its cast and places are here.
    if (selected.has("story")) {
      counts.copied += copySequel(main);
    }
    // After the places and the cast, so a shop finds its place and keeper
    // when they travel with it (#171).
    if (selected.has("shops")) {
      copyKind(main, "shops");
    }
    if (selected.has("themes")) {
      copyKind(main, "themes");
    }
    // The storyboard is the one kind that is COMPILED rather than copied:
    // one board becomes lore entries, quests, prepared encounters, DM-only
    // notes and a story arc (src/lib/workshop/board-compile.ts).
    if (storyboard) {
      const rows = writeStoryboardRows(campaignId, campaign.ownerUserId, storyboard, now, resolver);
      counts.copied += rows.written;
      fights = rows.fights;
    }
    if (selected.has("overworld")) {
      copyRegionMaps(main, true);
    }
  })();

  // ---- after the transaction ----

  if (selected.has("houseRules")) {
    const incoming = getHouseRulesText(sourceId);
    if (incoming.trim()) {
      setHouseRules(
        campaignId,
        mergeHouseRules(incoming, getHouseRulesText(campaignId), houseRulesMode),
      );
      counts.copied += 1;
    }
    // The variant flags travel with the prose: they are the same decision.
    updateGameSettings(campaignId, { variantRules: source.gameSettings.variantRules });
  }

  if (selected.has("world") && hasWorldDoc(sourceId)) {
    // After the records, so every ref can be rewritten to the copy that
    // travelled (or an earlier import brought).
    const kinds = { npc: "npcs", location: "locations", faction: "factions", lore: "lore" } as const;
    // A place's battle maps and encounters link to the copies that came
    // with this import or an earlier one; a link to one left behind is
    // dropped and counted with the other references that did not travel.
    const world = copyWorldDoc(
      sourceId,
      campaignId,
      (shelf, id) => main.resolve(kinds[shelf], id),
      (kind, id) => main.resolve(kind === "map" ? "maps" : "encounters", id),
    );
    counts.copied += world.count;
    counts.unbound += world.unbound;
    worldConflicts = world.conflicts;
  }

  // A hero already seated here takes the standing its library character
  // carried in (src/lib/db/sequel.ts); one who sits down later takes it then.
  if (selected.has("story")) {
    for (const sheet of listSheets(campaignId)) bindSequelRelationships(campaignId, sheet);
  }

  if (selected.has("lore") || storyboard || selected.has("story")) {
    void embedPendingLore(campaignId).catch(() => {
      // A missing vector only means keyword fallback for that entry.
    });
  }

  // A copied entry's rules PDF used to arrive with its file but none of its
  // passages: the rules search read nothing from it here until someone
  // edited the entry. Each one is read for this table now.
  if (selected.has("lore")) {
    const copiedLore = new Set([...idMap].filter(([key]) => key.startsWith("lore:")).map(([, id]) => id));
    void import("@/lib/dm/lore-attachments")
      .then(async ({ feedsRules, ingestLoreAttachment }) => {
        for (const entry of listLoreEntriesWithAttachments()) {
          if (entry.campaignId === campaignId && copiedLore.has(entry.id) && feedsRules(entry)) await ingestLoreAttachment(entry);
        }
      })
      .catch((error) => console.error("[content-import] could not read a copied rules PDF", error));
  }

  // Content from a workshop imported from a published book keeps that
  // book's privacy at the table it lands on (src/lib/db/private-sources.ts).
  if (counts.copied > 0) copyPrivateSource(sourceId, campaignId);

  // The workshop's premise is the campaign's when the table wrote none.
  // Without it a campaign made from an imported adventure opened blank, and
  // AI Story Setup, which fills a blank one, made up a premise of its own.
  const premise = source.description.trim();
  if (premise && source.kind === "workshop" && campaign.kind !== "workshop" && !campaign.description.trim() && (["storyboard", "lore", "world"] as const).some((kind) => selected.has(kind)) && !toldToTheGm(sourceId, premise)) {
    updateCampaignInfo(campaignId, { description: premise.slice(0, CAMPAIGN_DESCRIPTION_MAX) });
  }

  // A Cast member's stat block or a fight's monster that nothing at this
  // table answers to: the source table's homebrew is its authors', not this
  // table's (src/lib/content/scope.ts), so name what will not resolve here.
  // First, the hand-built monsters the copied rows need, brought into this
  // table's bestiary when its authors do not have them (WF-07).
  const ids = (kind: string) => [...idMap].filter(([key]) => key.startsWith(`${kind}:`)).map(([, id]) => id);
  // The copies' names for each other, as the copies are called here (F04).
  const refs = remapImportedRefs({ sourceId, campaignId, idMap });
  counts.unbound += refs.unbound;
  const travelled = selected.has("world") && hasWorldDoc(sourceId);
  const monsters = bringMonsters(sourceId, campaignId, { npcs: ids("npcs"), encounters: ids("encounters"), tables: ids("tables"), maps: ids("maps") }, travelled);
  // The items a World entry links to travel the same way (WF-17), and the
  // ones the copied shops stock, roll-table rows name and fights place.
  const items = bringItems(sourceId, campaignId, { shops: ids("shops"), tables: ids("tables"), encounters: ids("encounters") }, travelled);
  const spellsBrought = [...new Set([...monsters.spells, ...items.spells])];
  // The storyboard's arc last: a fight step names its foes as the roster
  // reads once the monsters it names have been brought, or the step would
  // carry an id or an old name the foes end_encounter reports never match.
  let beatsAdded = 0;
  if (storyboard) {
    const columns = writeStoryboardColumns(getCampaignById(campaignId) ?? campaign, storyboard, now, {
      resolver,
      fights,
      arcMode: input.arcMode ?? "leave",
      title: source.title,
      sourceId,
    });
    counts.copied += columns.written;
    beatsAdded = columns.beatsAdded;
  }
  // The board's clues and the clocks, once the quests and factions they
  // point at are here (src/lib/db/story-import.ts).
  counts.copied += importStoryPrep({
    sourceId,
    campaignId,
    storyboard: Boolean(storyboard),
    world: travelled,
    resolve: (kind, id) => main.resolve(kind, id) ?? shared?.resolve(kind, id) ?? null,
  });
  const unresolved = unresolvedMonsters(campaignId);
  return {
    plan,
    copied: counts.copied,
    idMap,
    kept: counts.kept,
    unbound: counts.unbound,
    beatsAdded,
    ...(worldConflicts.length ? { worldConflicts } : {}),
    ...(unresolved.length ? { unresolved } : {}),
    ...(monsters.brought.length ? { monstersBrought: monsters.brought } : {}),
    ...(monsters.reused.length ? { monstersReused: monsters.reused } : {}),
    ...(items.brought.length ? { itemsBrought: items.brought } : {}),
    ...(items.reused.length ? { itemsReused: items.reused } : {}),
    ...(spellsBrought.length ? { spellsBrought } : {}),
    ...(refs.notes.length ? { referenceNotes: refs.notes } : {}),
  };
}

// How a storyboard card's words read at the target: as the source's own lore
// entry holding them does, else the GM's alone when they come from a
// published book, whose places and background are full of what the players
// are to find out. An entry only some of the source's characters were told is
// the GM's alone here, as its own copy is (content-copy.ts copyLoreRow).
const SAME_WORDS = 120;
const flat = (text: string) => text.replace(/\*\*|^> ?/gm, "").replace(/\s+/g, " ").trim();
function loreReadingIn(sourceId: string, copyOf: (id: string) => string | null): BoardResolver["loreReading"] {
  let entries: Array<{ id: string; title: string; words: string; visibility: "party" | "dm" }> | null = null;
  const unsaid = privateSourceOf(sourceId) ? "dm" : "party";
  return (title, body) => {
    entries ??= listLoreEntries(sourceId).map((entry) => ({ id: entry.id, title: textKey(entry.title), words: flat(entry.body), visibility: entry.toldTo ? "dm" : entry.visibility }));
    const words = flat(body).slice(0, SAME_WORDS);
    const same = words.length >= 40 ? entries.find((entry) => entry.words.includes(words)) : undefined;
    const named = same ?? entries.find((entry) => entry.title === textKey(title));
    return { visibility: named?.visibility ?? unsaid, here: Boolean(same && copyOf(same.id)) };
  };
}

// Whether a workshop's premise is a page the GM keeps to themselves. A book or
// a folder of notes brought in by an older server left its opening words
// there, as often as not its background; every player reads a campaign's
// premise. Words the book reads aloud (its lines that start ">") are theirs.
function toldToTheGm(sourceId: string, premise: string): boolean {
  const words = flat(premise).slice(0, SAME_WORDS);
  return listLoreEntries(sourceId).some((entry) => entry.visibility === "dm" && flat(entry.body.replace(/^>.*$/gm, "")).includes(words));
}

// The monster names this table's Cast and prepared fights use that resolve
// to nothing here: not a published creature, not a monster any of the
// table's authors keeps.
export function unresolvedMonsters(campaignId: string): string[] {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return [];
  }
  const db = getDatabase();
  const npcRefs = (db.prepare(`SELECT stat_block FROM npcs WHERE campaign_id = ? AND stat_block <> ''`).all(campaignId) as Array<{ stat_block: string }>).map((row) => row.stat_block);
  const rosterRefs = (db.prepare(`SELECT enemies_json FROM encounter_templates WHERE campaign_id = ?`).all(campaignId) as Array<{ enemies_json: string }>).flatMap((row) =>
    rosterMonsters(parseJson<unknown[]>(row.enemies_json, [])),
  );
  const authors = tableAuthors(campaignId);
  return [...new Set([...npcRefs, ...rosterRefs].map((ref) => ref.trim()).filter(Boolean))].filter(
    (ref) => !resolveMonster(ref, campaign.gameSettings, { userIds: authors }),
  );
}
