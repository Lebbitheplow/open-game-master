import type { Burg, Cell, Found, State } from "@/lib/overworld/azgaar";

// Fantasy Map Generator's own JSON (its "Export to JSON"), beside the GeoJSON
// azgaar.ts reads. It is the one export that names the towns and the states:
// the GeoJSON has no file of either, and its cells carry a state's number
// alone (issue 1590).
//
// The full export holds everything under `pack`: cells as objects, and the
// burgs, states, rivers and routes, whose first entry is a placeholder and
// whose deleted ones stay behind marked `removed`. The minimal export is the
// same without cells, so it can only name what a Cells file draws. "Pack
// cells" holds the same under `cells`.

type Rec = Record<string, unknown>;

const rec = (value: unknown): Rec | null => (value && typeof value === "object" && !Array.isArray(value) ? (value as Rec) : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const list = (value: unknown): Rec[] =>
  (Array.isArray(value) ? value : []).flatMap((entry) => {
    const row = rec(entry);
    return row && !row.removed ? [row] : [];
  });
const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function packOf(doc: unknown): Rec | null {
  const source = rec(doc);
  const pack = rec(source?.pack) ?? rec(source?.cells);
  return pack && (Array.isArray(pack.cells) || Array.isArray(pack.states)) ? pack : null;
}

// "whole" when the file draws the land, "names" when it only names it, null
// when it is no such export. With `into` null it only says which.
export function readMapJson(doc: unknown, into: Found | null, maxCells: number): "whole" | "names" | null {
  const pack = packOf(doc);
  if (!pack) {
    return null;
  }
  const cells = list(pack.cells);
  if (into) {
    readPack(doc as Rec, pack, cells, into, maxCells);
  }
  return cells.length ? "whole" : "names";
}

// Map pixels, or the longitude and latitude the GeoJSON files are written
// in when the file says how the two relate, so a minimal export's towns land
// on a Cells file's land.
function converter(doc: Rec): (x: number, y: number) => [number, number] {
  const info = rec(doc.info);
  const at = rec(doc.mapCoordinates);
  const [width, height] = [num(info?.width), num(info?.height)];
  const [lonW, lonT, latN, latT] = [num(at?.lonW), num(at?.lonT), num(at?.latN), num(at?.latT)];
  if (!width || !height || lonW === null || !lonT || latN === null || !latT) {
    return (x, y) => [x, y];
  }
  return (x, y) => [lonW + (x / width) * lonT, latN - (y / height) * latT];
}

function readPack(doc: Rec, pack: Rec, cells: Rec[], into: Found, maxCells: number) {
  const place = converter(doc);
  const extend = (x: number, y: number) => {
    into.extent.minX = Math.min(into.extent.minX, x);
    into.extent.minY = Math.min(into.extent.minY, y);
    into.extent.maxX = Math.max(into.extent.maxX, x);
    into.extent.maxY = Math.max(into.extent.maxY, y);
  };
  const pointOf = (raw: unknown): [number, number] | null => {
    const pair = Array.isArray(raw) ? raw : [];
    const [x, y] = [num(pair[0]), num(pair[1])];
    return x === null || y === null ? null : place(x, y);
  };

  for (const state of list(pack.states)) {
    const id = num(state.i);
    // State 0 is "Neutrals": the land nobody holds.
    if (id) {
      into.states.set(id, stateOf(state));
    }
  }

  const spots = new Map<number, [number, number]>();
  for (const cell of cells.slice(0, maxCells)) {
    const at = pointOf(cell.p);
    if (!at) {
      continue;
    }
    spots.set(num(cell.i) ?? spots.size, at);
    extend(...at);
    into.cells.push({ x: at[0], y: at[1], height: num(cell.h) ?? 0, biome: num(cell.biome) ?? -1, state: num(cell.state) } satisfies Cell);
  }
  // The cells' middles stop short of the edge; the map does not.
  const info = rec(doc.info);
  const [width, height] = [num(info?.width), num(info?.height)];
  if (cells.length && width && height) {
    extend(...place(0, 0));
    extend(...place(width, height));
  }

  for (const burg of list(pack.burgs)) {
    const at = pointOf([burg.x, burg.y]);
    const name = text(burg.name).slice(0, 80);
    if (at && name) {
      into.burgs.push({
        x: at[0],
        y: at[1],
        name,
        capital: Boolean(burg.capital),
        type: text(burg.type),
        population: num(burg.population) ?? 0,
        state: num(burg.state) ?? 0,
      } satisfies Burg);
    }
  }

  for (const river of list(pack.rivers)) {
    // A river that leaves the map runs on into cell -1, which has no place.
    const drawn = Array.isArray(river.points) ? river.points.map(pointOf) : [];
    const run = drawn.length > 1 ? drawn : (Array.isArray(river.cells) ? river.cells : []).map((cell) => spots.get(Number(cell)) ?? null);
    const points = run.filter((point): point is [number, number] => point !== null);
    if (points.length > 1) {
      into.lines.push({ kind: "river", label: text(river.name), points, length: num(river.length) ?? points.length });
    }
  }
  for (const route of list(pack.routes)) {
    const group = text(route.group).toLowerCase();
    const points = (Array.isArray(route.points) ? route.points : []).map(pointOf).filter((point): point is [number, number] => point !== null);
    if (points.length > 1 && !group.includes("sea")) {
      into.lines.push({ kind: "road", label: text(route.name), points, length: num(route.length) ?? points.length, trail: group.includes("trail") });
    }
  }
}

function stateOf(state: Rec): State {
  const color = text(state.color);
  return {
    // "Kingdom of Vell" where there is one, else "Vell".
    name: text(state.fullName) || text(state.name),
    color: /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : "",
  };
}

const CELL_FIELDS = ["i", "p", "h", "biome", "state"];
const LIST_FIELDS: Record<string, string[]> = {
  states: ["i", "name", "fullName", "color", "removed"],
  burgs: ["i", "name", "x", "y", "capital", "type", "population", "state", "removed"],
  rivers: ["i", "name", "cells", "points", "length", "removed"],
  routes: ["i", "name", "group", "points", "length", "removed"],
};

// The same file with only what is read above. A full export is mostly
// climate, coats of arms and settings: cut before it is sent, a map several
// times the upload's size still arrives, and none of the rest leaves the
// device. Any other file comes back as it was.
export function slimMapJson(content: string): string {
  let doc: unknown;
  try {
    doc = JSON.parse(content);
  } catch {
    return content;
  }
  const pack = packOf(doc);
  if (!pack) {
    return content;
  }
  const only = (rows: unknown, fields: string[]) =>
    list(rows).map((row) => Object.fromEntries(fields.flatMap((field) => (row[field] === undefined ? [] : [[field, row[field]]]))));
  const source = doc as Rec;
  const info = rec(source.info);
  return JSON.stringify({
    info: { width: info?.width, height: info?.height },
    mapCoordinates: source.mapCoordinates,
    pack: {
      ...(Array.isArray(pack.cells) ? { cells: only(pack.cells, CELL_FIELDS) } : {}),
      ...Object.fromEntries(Object.entries(LIST_FIELDS).map(([key, fields]) => [key, only(pack[key], fields)])),
    },
  });
}
