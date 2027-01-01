// Reading a Universal VTT export (.dd2vtt, .uvtt, .df2vtt) into a map this
// engine can actually run a fight on.
//
// The format is what Dungeondraft and its neighbours export: a picture, a
// grid resolution, and the wall geometry as polylines in grid coordinates.
// The picture becomes the backdrop (src/lib/battlemap/backdrop.ts). The
// geometry has to become the five-character terrain string, and that is the
// whole difficulty, because the two models disagree about where a wall is.
//
// A UVTT wall is a LINE, drawn on the boundary between two tiles. An ODM
// wall is a TILE. Converting the naive way (mark the tile each line passes
// through) destroys any corridor exactly one tile wide: the walls on both
// sides round into the corridor itself and it disappears. uvtt-walls.ts reads
// the lines as lines, finds the ground they close off, and only then decides
// which tiles are wall; this file reads and bounds what the file says, and
// words what the GM should know.
//
// Pure by design: no DB, no I/O, no image decoding. The caller hands the
// picture to the existing upload route and gives this the geometry, so
// scripts/test-map-uvtt.mjs can drive the whole conversion on fixtures with
// no filesystem. The impure rim is src/lib/db/prepared-maps.ts.

import { layGround, newTrace, traceWall, type Portal } from "@/lib/battlemap/uvtt-walls";
import { TERRAIN, type AmbientLight, type MapLight } from "@/lib/battlemap/types";
import type { MapTheme } from "@/lib/battlemap/generate";

// As wide as the widest generated map (generate.ts MAP_SIZE) and taller,
// because an imported map is somebody else's drawing, routinely large, and
// bounded so a malformed header cannot ask for a hundred million tiles.
export const UVTT_SIZE = { min: 4, max: 64 } as const;

// Enough for a lantern-lit dungeon, few enough that the lighting pass stays
// the cheap thing it is (src/lib/battlemap/los.ts).
export const UVTT_MAX_LIGHTS = 24;

// What converting one file may cost. The file is somebody else's, and the
// work used to follow its coordinates rather than the board: one wall a
// trillion units long was a trillion loop turns on the server's one event
// loop. Only the stretch of a wall over the board is walked now, and these
// bound the rest. A real export has a few thousand points within a few
// dozen units of the origin. Walling every tile edge of a 64x64 board takes
// about 8,000 steps and a diagonal through every tile about 100,000, so the
// step budget is ten times the densest map this engine can hold.
export const UVTT_MAX_POINTS = 50_000;
const UVTT_MAX_COORDINATE = 1_000_000;
const UVTT_MAX_STEPS = 1_000_000;
// As many openings as walls could be drawn around on the largest board.
export const UVTT_MAX_PORTALS = 5_000;

export type UvttPoint = { x: number; y: number };

// Only the fields this conversion reads. Everything else in the format
// (colour, shadows, intensity, the software's own version stamps) describes
// a renderer this app does not have.
export type UvttFile = {
  resolution?: {
    map_origin?: UvttPoint;
    map_size?: UvttPoint;
    pixels_per_grid?: number;
  };
  line_of_sight?: UvttPoint[][];
  objects_line_of_sight?: UvttPoint[][];
  portals?: Array<{ position?: UvttPoint; bounds?: UvttPoint[]; closed?: boolean }>;
  lights?: Array<{ position?: UvttPoint; range?: number }>;
  environment?: { baked_lighting?: boolean; ambient_light?: string };
  // The map art, base64. Deliberately typed but never read here: the caller
  // sends it to /api/upload, which is the one place in this app that writes
  // an image to disk and the one place that validates what an image is.
  image?: string;
};

export type UvttMap = {
  width: number;
  height: number;
  terrain: string;
  ambient: AmbientLight;
  theme: MapTheme;
  lights: MapLight[];
  // What the DM should know before they trust it. Never silent.
  notes: string[];
};

export type UvttOutcome = { map: UvttMap } | { error: string };

function isPoint(value: unknown): value is UvttPoint {
  const point = value as UvttPoint | undefined;
  return Boolean(point) && Number.isFinite(point?.x) && Number.isFinite(point?.y);
}

// The openings the file lists beside its walls, moved onto the board. A
// portal that is not `closed` lets light through and is a window: Dungeondraft
// writes one for "block light" unticked, and Foundry's importer reads it so.
// A file that says neither means a door.
function readPortals(file: UvttFile, origin: UvttPoint): Portal[] {
  const shift = (point: UvttPoint) => ({ x: point.x - origin.x, y: point.y - origin.y });
  const near = (point: UvttPoint) => Math.abs(point.x) <= UVTT_MAX_COORDINATE && Math.abs(point.y) <= UVTT_MAX_COORDINATE;
  return (Array.isArray(file.portals) ? file.portals : []).flatMap((portal) => {
    const [a, b] = Array.isArray(portal?.bounds) ? portal.bounds : [];
    const ends: Portal["ends"] = isPoint(a) && isPoint(b) && near(a) && near(b) ? [shift(a), shift(b)] : null;
    const position = isPoint(portal?.position) && near(portal.position) ? shift(portal.position) : null;
    return ends || position ? [{ ends, position, door: portal.closed !== false }] : [];
  });
}

function readLights(file: UvttFile, width: number, height: number, origin: UvttPoint): MapLight[] {
  const lights: MapLight[] = [];
  for (const light of file.lights ?? []) {
    if (lights.length >= UVTT_MAX_LIGHTS) {
      break;
    }
    if (!isPoint(light.position)) {
      continue;
    }
    const x = Math.floor(light.position.x - origin.x);
    const y = Math.floor(light.position.y - origin.y);
    if (x < 0 || y < 0 || x >= width || y >= height) {
      continue;
    }
    const bright = Math.min(20, Math.max(1, Math.round(light.range ?? 3)));
    // Dim reaches twice as far as bright, the same relation carried light
    // has everywhere else in this engine (src/lib/battlemap/types.ts).
    lights.push({ x, y, brightRadius: bright, dimRadius: bright * 2 });
  }
  return lights;
}

export function parseUvtt(file: unknown): UvttOutcome {
  const source = (file ?? {}) as UvttFile;
  const size = source.resolution?.map_size;
  if (!isPoint(size)) {
    return { error: "That file has no map size, so it is not a Universal VTT export." };
  }

  const width = Math.round(size.x);
  const height = Math.round(size.y);
  if (
    width < UVTT_SIZE.min ||
    height < UVTT_SIZE.min ||
    width > UVTT_SIZE.max ||
    height > UVTT_SIZE.max
  ) {
    return {
      error: `That map is ${width} by ${height} tiles. This engine runs maps between ${UVTT_SIZE.min} and ${UVTT_SIZE.max} tiles a side.`,
    };
  }

  const origin = isPoint(source.resolution?.map_origin)
    ? (source.resolution?.map_origin as UvttPoint)
    : { x: 0, y: 0 };

  const trace = newTrace(width, height);
  const walls = [...(source.line_of_sight ?? []), ...(source.objects_line_of_sight ?? [])].filter(
    (line): line is UvttPoint[] => Array.isArray(line),
  );
  const pointCount = walls.reduce((sum, line) => sum + line.length, 0);
  if (pointCount > UVTT_MAX_POINTS) {
    return {
      error: `That file has ${pointCount} wall points. This import reads up to ${UVTT_MAX_POINTS}.`,
    };
  }
  let segments = 0;
  for (const line of walls) {
    const points = line.filter(isPoint).map((point) => ({ x: point.x - origin.x, y: point.y - origin.y }));
    if (points.some((point) => Math.abs(point.x) > UVTT_MAX_COORDINATE || Math.abs(point.y) > UVTT_MAX_COORDINATE)) {
      return {
        error: "That file has walls millions of tiles away from its map, so it is not a drawing this import can read.",
      };
    }
    for (let i = 0; i + 1 < points.length; i += 1) {
      traceWall(trace, points[i], points[i + 1]);
      segments += 1;
      if (trace.work > UVTT_MAX_STEPS) {
        return { error: "That file has far more wall geometry than a map this size can hold." };
      }
    }
  }
  if (!segments) {
    return { error: "That map has no wall geometry, so there would be nothing to stop anyone." };
  }

  const portals = readPortals(source, origin);
  if (portals.length > UVTT_MAX_PORTALS) {
    return { error: "That file has far more wall geometry than a map this size can hold." };
  }
  const ground = layGround(trace, portals);
  const { tiles } = ground;
  const lights = readLights(source, width, height, origin);
  const openTiles = tiles.filter((tile) => tile !== TERRAIN.wall).length;
  if (!openTiles) {
    return { error: "Nothing in that map is standable once its walls are laid down." };
  }

  const notes: string[] = [
    "The walls the rules use are the ones read out of the file, not the ones in the picture. Check them and paint any the import missed.",
  ];
  if (ground.open) {
    notes.push("The ground outside the walls is open to walk on. If it should be solid rock, paint it as wall.");
  }
  if (ground.thickened) {
    notes.push(
      `The file draws its walls between squares and a wall here fills one, so ${ground.thickened} square${ground.thickened === 1 ? "" : "s"} beside the lines became wall, door or window.`,
    );
  }
  if (ground.wallsLost) {
    notes.push(
      `${ground.wallsLost} square${ground.wallsLost === 1 ? "" : "s"} of wall stood between two passages one square wide and ${ground.wallsLost === 1 ? "was" : "were"} left out, since filling either would close it.`,
    );
  }
  if (ground.windows) {
    notes.push(
      `${ground.windows} window${ground.windows === 1 ? "" : "s"} came across as low wall: seen through, not walked through. If one is really a gate or an archway, paint a door there.`,
    );
  }
  if (ground.windowsLost) {
    notes.push(
      `${ground.windowsLost} window${ground.windowsLost === 1 ? " looks" : "s look"} onto solid wall or the edge of the map and ${ground.windowsLost === 1 ? "was" : "were"} left as wall.`,
    );
  }
  if (ground.doorsLost) {
    notes.push(
      `${ground.doorsLost} of ${ground.doorsLost + ground.doors} doors did not land between two open tiles and were left out. Paint them in where they belong.`,
    );
  }
  if (lights.length) {
    notes.push(`${lights.length} light${lights.length === 1 ? "" : "s"} came across, and the map starts dark.`);
  }

  return {
    map: {
      width,
      height,
      terrain: tiles.join(""),
      // A map that brought its own lights is a map meant to be lit by them.
      ambient: lights.length ? "dark" : "bright",
      // Imports are nearly always drawn interiors, and the theme only picks
      // the client's palette, which the DM can change afterwards.
      theme: "interior" as MapTheme,
      lights,
      notes,
    },
  };
}

// A name for the map when the file does not carry one. UVTT has no title
// field, so the filename is the only thing a DM gave it.
export function nameFromFilename(filename: string): string {
  const base = filename.replace(/\.(dd2vtt|df2vtt|uvtt)$/i, "").replace(/[_-]+/g, " ").trim();
  return base.slice(0, 80) || "Imported map";
}

// The picture, as a data URL the existing upload route accepts. Returns null
// when the file carried no art, which is legal: the geometry alone still
// makes a playable map.
export function backdropDataUrl(file: unknown): { dataUrl: string; type: string } | null {
  const image = (file as UvttFile | null)?.image;
  if (typeof image !== "string" || image.length < 32) {
    return null;
  }
  // UVTT stores raw base64 with no prefix, and the format's own examples are
  // always PNG. If a file ever carries the prefix, honour what it says.
  if (image.startsWith("data:image/")) {
    const type = image.slice(5, image.indexOf(";"));
    return { dataUrl: image, type };
  }
  return { dataUrl: `data:image/png;base64,${image}`, type: "image/png" };
}
