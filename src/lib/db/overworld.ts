import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { listFactions } from "@/lib/db/factions";
import { listLocations, type CampaignLocation } from "@/lib/db/locations";
import {
  DEFAULT_OVERWORLD_PARAMS,
  OVERWORLD_HEIGHT,
  OVERWORLD_WIDTH,
  generateOverworldTerrain,
  normalizeOverworldParams,
  placeAnchor,
  tileAt,
  type OverworldParams,
  type XY,
} from "@/lib/overworld/logic";
import {
  paintOverworld,
  type AnchorRef,
  type OverworldStroke,
} from "@/lib/overworld/paint";
import {
  normalizeLabels,
  normalizePaths,
  normalizeSize,
  type OverworldLabel,
  type OverworldPath,
  type OverworldSize,
} from "@/lib/overworld/features";
import {
  EMPTY_KINGDOMS,
  dropKingdom,
  fitKingdoms,
  nameKingdom,
  normalizeKingdoms,
  ruleKingdom,
  carryRulers,
  paintKingdoms,
  type KingdomStroke,
  type OverworldKingdoms,
} from "@/lib/overworld/kingdoms";
import { isUploadedImagePath } from "@/lib/uploads";
import { translate } from "@/lib/messages-logic";
import { textKey } from "@/lib/language/text-logic";
import { drawnAnchors, placeTree } from "@/lib/overworld/places";
import { placesShownToPlayers } from "@/lib/overworld/place-visibility";
import { HOME_REALM } from "@/lib/realms/realm-logic";
import { crossingsFrom, getRealm, listRealms, partyRealm } from "@/lib/db/realms";

// English-bound: the paint's refusals travel through the API's error field,
// which is protocol text; the UI that shows them lends its own t where it
// can (OverworldPanel's fallback), as it does for every route refusal.
const enT = (key: string, vars?: Record<string, string | number>) => translate("en", key, vars);

// Overworld region map storage: one seeded terrain grid per realm (issue
// 1352; a campaign of one realm has exactly one), with known locations
// anchored at tile coordinates and lead-placed pins. The home realm's map is
// the overworld_maps row every campaign has had; any other realm's lives in
// its realms row (src/lib/db/schema), and every read and write below goes
// through mapTable to the right one.
// Anchors reconcile lazily at read time: any place of its own without one
// gets placed near its first connected anchor, so the map grows as the party
// travels without hooks in the location write path. A place that is part of
// a bigger one (src/lib/overworld/places.ts) gets no anchor of its own: the
// region map shows its place.

// `hidden`: a pin only whoever runs the story sees (overworldView), shown
// to the players when the GM is ready: the lair the party has not heard of.
export type OverworldPin = { id: string; x: number; y: number; label: string; hidden?: true };

export type OverworldMap = {
  campaignId: string;
  // The realm this map is of: HOME_REALM ("") for the campaign's own.
  realmId: string;
  seed: number;
  width: number;
  height: number;
  terrain: string;
  anchors: Record<string, XY>;
  pins: OverworldPin[];
  // The dials the terrain was rolled under; a reroll reuses them unless the
  // DM changes them.
  params: OverworldParams;
  // Where the party is standing, when a DM has placed them. Null otherwise:
  // the current location has always been the proxy and still is.
  partyXy: XY | null;
  // The DM's notes on the region. Never leaves the DM's own projection.
  notes: string;
  // Roads, rivers, borders and the words over the map
  // (src/lib/overworld/features.ts). World facts, so every member sees them.
  paths: OverworldPath[];
  labels: OverworldLabel[];
  // Whose land is whose (src/lib/overworld/kingdoms.ts, issue 1590). A world
  // fact like the lines, so every member sees it.
  kingdoms: OverworldKingdoms;
  // A picture shown in place of the tiles, when the DM has one. The tiles
  // stay underneath and still decide where a place may land.
  backdropPath: string;
  createdAt: string;
  updatedAt: string;
};

type OverworldRow = {
  campaign_id: string;
  // Present on a realms row, which is keyed by it; overworld_maps has none.
  id?: string;
  seed: number;
  width: number;
  height: number;
  terrain: string;
  anchors_json: string;
  pins_json: string;
  params_json: string | null;
  party_xy_json: string | null;
  notes: string | null;
  paths_json: string | null;
  labels_json: string | null;
  kingdoms_json: string | null;
  backdrop_path: string | null;
  created_at: string;
  updated_at: string;
};

function mapRow(row: OverworldRow, realmId: string): OverworldMap {
  return {
    campaignId: row.campaign_id,
    realmId,
    seed: row.seed,
    width: row.width,
    height: row.height,
    terrain: row.terrain,
    anchors: parseJson<Record<string, XY>>(row.anchors_json, {}),
    pins: parseJson<OverworldPin[]>(row.pins_json, []),
    params: normalizeOverworldParams(
      parseJson<OverworldParams>(row.params_json, DEFAULT_OVERWORLD_PARAMS),
    ),
    partyXy: parseJson<XY | null>(row.party_xy_json, null),
    notes: row.notes ?? "",
    paths: normalizePaths(parseJson<unknown>(row.paths_json ?? "[]", []), row.width, row.height),
    labels: normalizeLabels(parseJson<unknown>(row.labels_json ?? "[]", []), row.width, row.height),
    kingdoms: normalizeKingdoms(parseJson<unknown>(row.kingdoms_json || "null", null), row.width, row.height),
    backdropPath: isUploadedImagePath(row.backdrop_path) ? row.backdrop_path : "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Where a realm's map is kept, and the WHERE that finds it. A realm id that
// is not one of the campaign's falls to the home map: every caller checks
// the realm first, and a map write must never land nowhere.
function mapTable(campaignId: string, realmId: string): { table: string; where: string; keys: string[]; realmId: string } {
  if (realmId !== HOME_REALM && getRealm(campaignId, realmId)) {
    return { table: "realms", where: "campaign_id = ? AND id = ?", keys: [campaignId, realmId], realmId };
  }
  return { table: "overworld_maps", where: "campaign_id = ?", keys: [campaignId], realmId: HOME_REALM };
}

function updateMap(campaignId: string, realmId: string, set: string, values: unknown[]) {
  const at = mapTable(campaignId, realmId);
  getDatabase()
    .prepare(`UPDATE ${at.table} SET ${set}, updated_at = ? WHERE ${at.where}`)
    .run(...values, nowIso(), ...at.keys);
}

// A realm's row with no terrain is a realm whose map is not drawn yet.
function readRow(campaignId: string, realmId: string = HOME_REALM): OverworldMap | null {
  const at = mapTable(campaignId, realmId);
  const row = getDatabase()
    .prepare(`SELECT * FROM ${at.table} WHERE ${at.where}`)
    .get(...at.keys) as OverworldRow | undefined;
  return row && row.terrain ? mapRow(row, at.realmId) : null;
}

function saveAnchors(campaignId: string, realmId: string, anchors: Record<string, XY>) {
  updateMap(campaignId, realmId, "anchors_json = ?", [JSON.stringify(anchors)]);
}

const DEFAULT_SIZE: OverworldSize = { width: OVERWORLD_WIDTH, height: OVERWORLD_HEIGHT };

// A fresh row: rolled terrain at the size asked for, or a terrain handed in
// ready-made (an Azgaar import). INSERT OR REPLACE leaves every column not
// named here at its default, which is what makes carryAuthoring below the
// only place the DM's own writing survives a reroll.
function createMap(
  campaignId: string,
  realmId: string,
  seed: number,
  params: OverworldParams = DEFAULT_OVERWORLD_PARAMS,
  size: OverworldSize = DEFAULT_SIZE,
  terrain?: string,
): OverworldMap {
  const now = nowIso();
  const ground = terrain ?? generateOverworldTerrain(seed, size.width, size.height, params);
  const at = mapTable(campaignId, realmId);
  if (at.table === "overworld_maps") {
    getDatabase()
      .prepare(
        `INSERT OR REPLACE INTO overworld_maps
           (campaign_id, seed, width, height, terrain, anchors_json, pins_json,
            params_json, party_xy_json, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '{}', '[]', ?, '', '', ?, ?)`,
      )
      .run(campaignId, seed, size.width, size.height, ground, JSON.stringify(params), now, now);
  } else {
    // The realm's own row keeps its name and the rest; only the map columns
    // start again, as INSERT OR REPLACE starts the home map's.
    updateMap(
      campaignId,
      at.realmId,
      `seed = ?, width = ?, height = ?, terrain = ?, anchors_json = '{}', pins_json = '[]',
       params_json = ?, party_xy_json = '', notes = '', paths_json = '[]', labels_json = '[]', kingdoms_json = '', backdrop_path = ''`,
      [seed, size.width, size.height, ground, JSON.stringify(params)],
    );
  }
  return readRow(campaignId, at.realmId)!;
}

// After the ground has been replaced: everything the DM wrote on the old
// map, re-validated against the new one. Anchors and the party marker keep
// their spots where the new ground allows (not water, not mountain, not
// past the edge); pins, paths and labels are fitted to the new size; the
// notes and the backdrop are kept as they were.
function carryAuthoring(
  campaignId: string,
  realmId: string,
  previous: OverworldMap | null,
  fresh: OverworldMap,
  paths: OverworldPath[],
  kingdoms: OverworldKingdoms,
) {
  if (!previous) {
    return;
  }
  const onLand = (at: XY) =>
    at.x >= 0 &&
    at.y >= 0 &&
    at.x < fresh.width &&
    at.y < fresh.height &&
    !["w", "m"].includes(tileAt(fresh.terrain, fresh.width, at.x, at.y));
  const carried: Record<string, XY> = {};
  for (const [locationId, anchor] of Object.entries(previous.anchors)) {
    if (onLand(anchor)) {
      carried[locationId] = anchor;
    }
  }
  saveAnchors(campaignId, realmId, carried);
  const pins = previous.pins.filter(
    (pin) => pin.x >= 0 && pin.y >= 0 && pin.x < fresh.width && pin.y < fresh.height,
  );
  const party = previous.partyXy && onLand(previous.partyXy) ? previous.partyXy : null;
  updateMap(campaignId, realmId, "pins_json = ?, party_xy_json = ?, notes = ?, paths_json = ?, labels_json = ?, kingdoms_json = ?, backdrop_path = ?", [
    JSON.stringify(pins),
    party ? JSON.stringify(party) : "",
    previous.notes,
    JSON.stringify(normalizePaths(paths, fresh.width, fresh.height)),
    JSON.stringify(normalizeLabels(previous.labels, fresh.width, fresh.height)),
    JSON.stringify(normalizeKingdoms(kingdoms, fresh.width, fresh.height)),
    previous.backdropPath,
  ]);
}

// Places anchors for any place of its own that lacks one, oldest first so a
// location lands near the places it was discovered from. A connection to a
// part counts as one to its place. A place made as the parent of parts that
// already stood on the map takes the spot of the first of them, so the
// story's geography survives the fold.
// Only the map's own realm's places: a place across the sea is not a dot on
// this map, and a road to it is no reason to put it here (issue 1352).
function reconcileAnchors(map: OverworldMap, everywhere: CampaignLocation[]): OverworldMap {
  const locations = everywhere.filter((location) => (location.realmId ?? HOME_REALM) === map.realmId);
  const anchorsByLocationId = { ...map.anchors };
  const idByName = new Map(locations.map((location) => [textKey(location.name), location.id]));
  const tree = placeTree(locations);
  // Ties (places made in the same moment) by id, so every read agrees.
  const ordered = [...locations].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const createdOrder = new Map(ordered.map((location, index) => [location.id, index]));
  let changed = false;
  for (const location of ordered) {
    if (anchorsByLocationId[location.id] || tree.topOf(location.id) !== location.id) {
      continue;
    }
    const partSpot = tree
      .descendantsOf(location.id)
      .filter((id) => anchorsByLocationId[id])
      .sort((a, b) => (createdOrder.get(a) ?? 0) - (createdOrder.get(b) ?? 0))
      .map((id) => anchorsByLocationId[id])[0];
    let connected: XY | null = null;
    for (const connectionName of location.connections) {
      const connectedId = idByName.get(textKey(connectionName));
      const place = connectedId ? tree.topOf(connectedId) : null;
      if (place && place !== location.id && anchorsByLocationId[place]) {
        connected = anchorsByLocationId[place];
        break;
      }
    }
    anchorsByLocationId[location.id] = placeAnchor({
      terrain: map.terrain,
      width: map.width,
      height: map.height,
      existing: drawnAnchors(anchorsByLocationId, tree, location.id),
      connected,
      name: location.name,
      target: partSpot ?? null,
    });
    changed = true;
  }
  // Drop anchors for locations that no longer exist (rollback, cleanup).
  const known = new Set(locations.map((location) => location.id));
  for (const locationId of Object.keys(anchorsByLocationId)) {
    if (!known.has(locationId)) {
      delete anchorsByLocationId[locationId];
      changed = true;
    }
  }
  if (changed) {
    saveAnchors(map.campaignId, map.realmId, anchorsByLocationId);
    return { ...map, anchors: anchorsByLocationId };
  }
  return map;
}

// The campaign's overworld, created on first read and reconciled with the
// known locations on every read.
export function getOverworld(campaignId: string, realmId: string = HOME_REALM): OverworldMap {
  const map =
    readRow(campaignId, realmId) ?? createMap(campaignId, realmId, (Math.random() * 0xffffffff) >>> 0);
  return reconcileAnchors(map, listLocations(campaignId));
}

// The map as the storyteller's prompt needs it, or null when nothing on it
// says more than the places do: no kingdom holds land and no line or word has
// a name. Never rolls a map that is not there, which reading a prompt must
// not do.
export function drawnOverworld(campaignId: string, realmId: string = HOME_REALM): OverworldMap | null {
  const map = readRow(campaignId, realmId);
  const says = map && (map.kingdoms.grid || map.partyXy || map.labels.length || map.paths.some((path) => path.label));
  return says ? reconcileAnchors(map, listLocations(campaignId)) : null;
}

// Lead reroll: new seed and terrain, at the same size or a new one; every
// anchor is re-validated against the new ground (anything now on water or
// mountain, or past a smaller edge, is re-placed). A seed may be named,
// which is what makes the studio's preview and the map the table ends up
// with the same map.
export function regenerateOverworld(
  campaignId: string,
  options: { seed?: number; params?: OverworldParams; width?: number; height?: number; realmId?: string } = {},
): OverworldMap {
  const realmId = options.realmId ?? HOME_REALM;
  const previous = readRow(campaignId, realmId);
  const size = normalizeSize(
    { width: options.width, height: options.height },
    previous ? { width: previous.width, height: previous.height } : DEFAULT_SIZE,
  );
  const fresh = createMap(
    campaignId,
    realmId,
    options.seed ?? (Math.random() * 0xffffffff) >>> 0,
    options.params ?? previous?.params ?? DEFAULT_OVERWORLD_PARAMS,
    size,
  );
  carryAuthoring(campaignId, fresh.realmId, previous, fresh, previous?.paths ?? [], previous ? fitKingdoms(previous.kingdoms, previous, fresh) : EMPTY_KINGDOMS);
  return getOverworld(campaignId, fresh.realmId);
}

// Ground drawn elsewhere (src/lib/overworld/azgaar.ts) takes the place of
// the rolled terrain, with its own roads and rivers in place of whatever
// lines were drawn over the old ground. The rest of the DM's writing is
// carried the same way a reroll carries it.
export function replaceOverworldTerrain(
  campaignId: string,
  // `kingdoms` is null when the file says nothing of them: the ones drawn
  // here stay, as the labels do. Where it does, one of a name already here
  // keeps its ruler.
  input: { terrain: string; width: number; height: number; paths: OverworldPath[]; kingdoms: OverworldKingdoms | null },
  realmId: string = HOME_REALM,
): OverworldMap | { error: string } {
  const size = normalizeSize(input, DEFAULT_SIZE);
  if (input.terrain.length !== size.width * size.height) {
    return { error: "That terrain does not fit the size it claims." };
  }
  const previous = readRow(campaignId, realmId);
  const fresh = createMap(
    campaignId,
    realmId,
    (Math.random() * 0xffffffff) >>> 0,
    previous?.params ?? DEFAULT_OVERWORLD_PARAMS,
    size,
    input.terrain,
  );
  const kept = previous ? fitKingdoms(previous.kingdoms, previous, fresh) : EMPTY_KINGDOMS;
  const kingdoms = input.kingdoms ? carryRulers(kept, input.kingdoms) : kept;
  carryAuthoring(campaignId, fresh.realmId, previous ?? { ...fresh, paths: [] }, fresh, input.paths, kingdoms);
  return getOverworld(campaignId, fresh.realmId);
}

// One brush pass over the region map. The validation that matters is in
// src/lib/overworld/paint.ts; this is the part that knows where the
// locations are standing and writes the result.
//
// Anchors the paint stranded are REPORTED, never moved. setOverworldAnchor
// below already accepts water and mountains on the grounds that a DM who
// puts a lighthouse on a reef means it, and silently relocating a town
// because the DM widened a lake would contradict that.
export function paintOverworldTerrain(
  campaignId: string,
  strokes: OverworldStroke[],
  realmId: string = HOME_REALM,
): { map: OverworldMap; stranded: AnchorRef[]; changed: number } | { error: string } {
  const map = getOverworld(campaignId, realmId);
  const locations = listLocations(campaignId).filter((location) => location.realmId === map.realmId);
  const locationNames = new Map(locations.map((location) => [location.id, location.name]));
  const tree = placeTree(locations);
  const painted = paintOverworld(enT, {
    terrain: map.terrain,
    width: map.width,
    height: map.height,
    strokes,
    // Only places the map draws: a part's old spot has no dot to strand.
    anchors: Object.entries(map.anchors)
      .filter(([id]) => tree.topOf(id) === id)
      .map(([id, at]) => ({
        id,
        name: locationNames.get(id) ?? "",
        at,
      })),
  });
  if ("error" in painted) {
    return { error: painted.error };
  }
  updateMap(campaignId, map.realmId, "terrain = ?", [painted.terrain]);
  return {
    map: { ...map, terrain: painted.terrain },
    stranded: painted.stranded,
    changed: painted.changed,
  };
}

// The DM drags a location's marker. Clamped to the grid; unlike the
// automatic placement this accepts water and mountains, because a DM who
// puts a lighthouse on a reef means it.
export function setOverworldAnchor(campaignId: string, locationId: string, at: XY, realmId?: string): OverworldMap {
  // The place's own realm's map unless one is named: an anchor is only ever
  // on the map of the realm the place lies in.
  const map = getOverworld(campaignId, realmId ?? listLocations(campaignId).find((location) => location.id === locationId)?.realmId ?? HOME_REALM);
  if (!map.anchors[locationId]) {
    return map;
  }
  const anchors = {
    ...map.anchors,
    [locationId]: {
      x: Math.min(map.width - 1, Math.max(0, Math.round(at.x))),
      y: Math.min(map.height - 1, Math.max(0, Math.round(at.y))),
    },
  };
  saveAnchors(campaignId, map.realmId, anchors);
  return { ...map, anchors };
}

// Null clears the marker, which is the honest state for a party in transit.
export function setOverworldParty(campaignId: string, at: XY | null, realmId: string = HOME_REALM): OverworldMap {
  const map = getOverworld(campaignId, realmId);
  const partyXy = at
    ? {
        x: Math.min(map.width - 1, Math.max(0, Math.round(at.x))),
        y: Math.min(map.height - 1, Math.max(0, Math.round(at.y))),
      }
    : null;
  updateMap(campaignId, map.realmId, "party_xy_json = ?", [partyXy ? JSON.stringify(partyXy) : ""]);
  return { ...map, partyXy };
}

export function setOverworldNotes(campaignId: string, notes: string, realmId: string = HOME_REALM): OverworldMap {
  const map = getOverworld(campaignId, realmId);
  const trimmed = notes.slice(0, 4_000);
  updateMap(campaignId, map.realmId, "notes = ?", [trimmed]);
  return { ...map, notes: trimmed };
}

// A pin sent with no word on `hidden` keeps the one it had: an app from
// before hidden pins sends the list back without the field, and read as
// "shown" every hidden pin it touched went to the players.
export function setOverworldPins(
  campaignId: string,
  pins: Array<Omit<OverworldPin, "hidden"> & { hidden?: boolean }>,
  realmId: string = HOME_REALM,
): OverworldMap {
  const map = getOverworld(campaignId, realmId);
  const wasHidden = new Set(map.pins.filter((pin) => pin.hidden).map((pin) => pin.id));
  const cleaned: OverworldPin[] = pins.slice(0, 40).map((pin) => {
    const hidden = pin.hidden ?? (Boolean(pin.id) && wasHidden.has(pin.id));
    return {
      id: pin.id || crypto.randomUUID(),
      x: Math.min(map.width - 1, Math.max(0, Math.round(pin.x))),
      y: Math.min(map.height - 1, Math.max(0, Math.round(pin.y))),
      label: String(pin.label ?? "").slice(0, 60),
      ...(hidden ? { hidden: true as const } : {}),
    };
  });
  updateMap(campaignId, map.realmId, "pins_json = ?", [JSON.stringify(cleaned)]);
  return { ...map, pins: cleaned };
}

// The lines and words over the map, each written whole: the client sends
// the list it now wants, the way pins are sent.
export function setOverworldPaths(campaignId: string, raw: unknown, realmId: string = HOME_REALM): OverworldMap {
  const map = getOverworld(campaignId, realmId);
  const paths = normalizePaths(raw, map.width, map.height);
  updateMap(campaignId, map.realmId, "paths_json = ?", [JSON.stringify(paths)]);
  return { ...map, paths };
}

export function setOverworldLabels(campaignId: string, raw: unknown, realmId: string = HOME_REALM): OverworldMap {
  const map = getOverworld(campaignId, realmId);
  const labels = normalizeLabels(raw, map.width, map.height);
  updateMap(campaignId, map.realmId, "labels_json = ?", [JSON.stringify(labels)]);
  return { ...map, labels };
}

function saveKingdoms(campaignId: string, map: OverworldMap, kingdoms: OverworldKingdoms): OverworldMap {
  updateMap(campaignId, map.realmId, "kingdoms_json = ?", [kingdoms.list.length ? JSON.stringify(kingdoms) : ""]);
  return { ...map, kingdoms };
}

// A kingdom named, renamed or taken off the map, and one brush pass over the
// land they hold (src/lib/overworld/kingdoms.ts).
export function setOverworldKingdom(
  campaignId: string,
  input: { id?: string; name: string } | { drop: string },
  realmId: string = HOME_REALM,
): OverworldMap | { error: string } {
  const map = getOverworld(campaignId, realmId);
  const next = "drop" in input ? dropKingdom(map.kingdoms, input.drop) : nameKingdom(map.kingdoms, input);
  return next
    ? saveKingdoms(campaignId, map, next)
    : { error: "drop" in input || input.id ? "That kingdom is no longer on this map." : "This map holds no more kingdoms." };
}

// Who rules a kingdom's land (the factions design, step 2): a faction of this
// table, or "" for nobody said. A god rules nothing (src/lib/world/ruler-logic.ts).
// Setting a new ruler is all a coup is here: nothing else follows by itself.
export function setOverworldKingdomRuler(
  campaignId: string,
  input: { id: string; ruler: string },
  realmId: string = HOME_REALM,
): OverworldMap | { error: string } {
  const map = getOverworld(campaignId, realmId);
  if (input.ruler && !listFactions(campaignId).some((faction) => faction.id === input.ruler && faction.kind === "faction")) {
    return { error: "That is not a faction of this world." };
  }
  const next = ruleKingdom(map.kingdoms, input.id, input.ruler);
  return next ? saveKingdoms(campaignId, map, next) : { error: "That kingdom is no longer on this map." };
}

// The kingdoms as a screen is sent them: each ruler by name beside its id.
// A player is sent no ruler the party has not heard of, and nobody one that
// is no longer a faction here.
function kingdomsShown(campaignId: string, kingdoms: OverworldKingdoms, secrets: boolean): OverworldKingdoms {
  if (!kingdoms.list.some((kingdom) => kingdom.ruler)) {
    return kingdoms;
  }
  const factions = new Map(listFactions(campaignId).map((faction) => [faction.id, faction]));
  return {
    ...kingdoms,
    list: kingdoms.list.map(({ ruler, ...kingdom }) => {
      const faction = ruler ? factions.get(ruler) : undefined;
      return faction && faction.kind === "faction" && (secrets || !faction.hidden) ? { ...kingdom, ruler: faction.id, rulerName: faction.name } : kingdom;
    }),
  };
}

export function paintOverworldKingdoms(
  campaignId: string,
  input: { strokes: KingdomStroke[]; sea?: boolean },
  realmId: string = HOME_REALM,
): OverworldMap | { error: string } {
  const map = getOverworld(campaignId, realmId);
  const painted = paintKingdoms(enT, { ...map, strokes: input.strokes, sea: input.sea });
  return "error" in painted ? painted : saveKingdoms(campaignId, map, painted.kingdoms);
}

// The land as it was before a stroke, sent whole by the editor's undo. A
// kingdom taken off the map since then gets nothing back, and land from a map
// of another size is refused: read as nothing, it would clear every border.
export function restoreKingdomLand(
  campaignId: string,
  grid: string,
  realmId: string = HOME_REALM,
): OverworldMap | { error: string } {
  const map = getOverworld(campaignId, realmId);
  if (grid && grid.length !== map.width * map.height) {
    return { error: "That map is the wrong size to paint on." };
  }
  return saveKingdoms(campaignId, map, normalizeKingdoms({ list: map.kingdoms.list, grid }, map.width, map.height));
}

// Only a path /api/upload produced, or nothing. The same rule lore images
// and battle map backdrops live under.
export function setOverworldBackdrop(campaignId: string, path: string, realmId: string = HOME_REALM): OverworldMap {
  const map = getOverworld(campaignId, realmId);
  const backdropPath = isUploadedImagePath(path) ? path : "";
  updateMap(campaignId, map.realmId, "backdrop_path = ?", [backdropPath]);
  return { ...map, backdropPath };
}

// The overworld as a member sees it: terrain grid, anchors joined with
// location state (visited/current names), lead pins, the party marker, the
// lines and words over the map, and the DM's own notes only for whoever
// holds the story's secrets (src/lib/dm/viewer.ts).
export function overworldView(campaignId: string, secrets: boolean, realmId?: string) {
  // The realm asked for, else the one the party stands in: an older screen
  // that names no realm keeps showing where the table is.
  const here = partyRealm(campaignId);
  const map = getOverworld(campaignId, realmId ?? here);
  const realms = listRealms(campaignId);
  // A player hears of a realm only once it is discovered; the GM sees all.
  const shown = realms.filter((realm) => secrets || realm.discovered);
  const shownIds = new Set(shown.map((realm) => realm.id));
  const realmName = (id: string) => realms.find((realm) => realm.id === id)?.name ?? "";
  // A place the GM keeps from the players until the party gets there is
  // left out of their map, with its routes (src/lib/overworld/place-visibility.ts).
  const everyPlace = listLocations(campaignId);
  const shownPlaces = secrets ? everyPlace : placesShownToPlayers(everyPlace);
  const shownPlaceIds = new Set(shownPlaces.map((place) => place.id));
  const unseen = new Set(everyPlace.filter((place) => !shownPlaceIds.has(place.id)).map((place) => textKey(place.name)));
  // The ways off this map, each drawn at its place's edge rather than as a
  // road across the sea. A player sees a way only when they know it or know
  // where it goes.
  const exits = crossingsFrom(campaignId, map.realmId)
    .map((crossing) => {
      const outbound = crossing.fromRealm === map.realmId;
      const to = outbound ? crossing.toRealm : crossing.fromRealm;
      return {
        id: crossing.id,
        kind: crossing.kind,
        place: outbound ? crossing.fromPlace : crossing.toPlace,
        toRealm: to,
        toRealmName: realmName(to),
        toPlace: outbound ? crossing.toPlace : crossing.fromPlace,
        miles: crossing.miles,
        known: crossing.known,
      };
    })
    .filter((exit) => secrets || exit.known || shownIds.has(exit.toRealm))
    // A way off the map from a place the players cannot see yet would draw
    // the place's edge; it waits with the place.
    .filter((exit) => secrets || (!unseen.has(textKey(exit.place)) && !unseen.has(textKey(exit.toPlace))));
  const locations = shownPlaces.filter((location) => location.realmId === map.realmId).map((location) => ({
    id: location.id,
    name: location.name,
    visited: location.visited,
    isCurrent: location.isCurrent,
    connections: location.connections,
    parentName: location.parentName,
    anchor: map.anchors[location.id] ?? null,
    ...(secrets && location.hidden ? { hidden: true as const } : {}),
  }));
  return {
    map: {
      seed: map.seed,
      width: map.width,
      height: map.height,
      terrain: map.terrain,
      // A hidden pin is whoever runs the story's alone (OverworldPin).
      pins: secrets ? map.pins : map.pins.filter((pin) => !pin.hidden),
      partyXy: map.partyXy,
      params: map.params,
      paths: map.paths,
      labels: map.labels,
      kingdoms: kingdomsShown(campaignId, map.kingdoms, secrets),
      backdropPath: map.backdropPath,
      ...(secrets ? { notes: map.notes } : {}),
    },
    locations,
    // The realm this map is of and where the party stands, so a screen can
    // say "the party is elsewhere"; the realms a viewer may switch to; and
    // the ways off this map. Older screens read none of these.
    realm: {
      id: map.realmId,
      name: realmName(map.realmId),
      kind: realms.find((realm) => realm.id === map.realmId)?.kind ?? "realm",
    },
    // Who may be named a kingdom's ruler: the factions of this table, gods
    // left out. Whoever runs the story only: a player names no ruler, and
    // the list would name the factions the party has not heard of.
    ...(secrets
      ? { rulerChoices: listFactions(campaignId).filter((faction) => faction.kind === "faction").map((faction) => ({ id: faction.id, name: faction.name })) }
      : {}),
    partyRealm: shownIds.has(here) ? here : null,
    realms: shown.map((realm) => ({
      id: realm.id,
      name: realm.name,
      kind: realm.kind,
      parentId: realm.parentId,
      ...(secrets ? { discovered: realm.discovered } : {}),
    })),
    exits,
  };
}
