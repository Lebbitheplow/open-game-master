import { z } from "zod";
import { BRUSHES, MAX_BRUSH_RADIUS, MAX_STROKES } from "@/lib/battlemap/paint";
import { STAMPS, STAMP_SIZE } from "@/lib/battlemap/stamp";
import { SHAPE_TOOLS } from "@/lib/battlemap/tools";
import { LIGHT_LIMITS } from "@/lib/battlemap/lights";
import {
  DRAWING_KINDS,
  DRAWING_TONES,
  LABEL_REF_KINDS,
  PROP_KINDS,
  SCENE_LIMITS,
  ZONE_KINDS,
} from "@/lib/battlemap/scene";
import { PART_AFTER, PART_LIMITS, PART_SKILLS, PART_STYLES, PART_WHO } from "@/lib/battlemap/moving-parts";
import { isUploadedImagePath } from "@/lib/uploads";

// What a paint request looks like on the wire, shared by the studio (the
// board on the table) and the library (a map in the drawer), so the two
// routes cannot drift apart on what a stroke or a shape is.

const xy = z.object({
  x: z.number().int().min(0).max(255),
  y: z.number().int().min(0).max(255),
});

export const strokeSchema = xy.extend({
  brush: z.enum(BRUSHES as unknown as [string, ...string[]]),
  radius: z.number().int().min(0).max(MAX_BRUSH_RADIUS).optional(),
});

export const stampSchema = xy.extend({
  kind: z.enum(STAMPS as unknown as [string, ...string[]]),
  width: z.number().int().min(STAMP_SIZE.min).max(STAMP_SIZE.max),
  height: z.number().int().min(STAMP_SIZE.min).max(STAMP_SIZE.max),
});

export const shapeSchema = z.object({
  tool: z.enum(SHAPE_TOOLS as unknown as [string, ...string[]]),
  brush: z.enum(BRUSHES as unknown as [string, ...string[]]),
  from: xy,
  to: xy,
});

// The largest terrain this engine imports is 64x64 (src/lib/battlemap/uvtt.ts).
export const MAX_TERRAIN_CHARS = 64 * 64;

export const paintRequestSchema = z.object({
  strokes: z.array(strokeSchema).min(1).max(MAX_STROKES).optional(),
  stamp: stampSchema.optional(),
  shape: shapeSchema.optional(),
  // A whole terrain to return to: what undo sends. Compiled into the strokes
  // that differ, so it is checked like any other paint.
  replaceTerrain: z.string().max(MAX_TERRAIN_CHARS).optional(),
});

export const lightSchema = xy.extend({
  brightRadius: z.number().int().min(LIGHT_LIMITS.minRadius).max(LIGHT_LIMITS.maxRadius),
  dimRadius: z.number().int().min(LIGHT_LIMITS.minRadius).max(LIGHT_LIMITS.maxRadius),
});

export const lightsRequestSchema = z.object({
  // Place a light on this tile, or take away the one already there.
  light: lightSchema.optional(),
  // The whole list at once: what "clear all" and a full replace send.
  lights: z.array(lightSchema).max(LIGHT_LIMITS.max).optional(),
});

export function hasPaint(body: z.infer<typeof paintRequestSchema>): boolean {
  return Boolean(body.strokes || body.stamp || body.shape || body.replaceTerrain !== undefined);
}

// The scene layer (src/lib/battlemap/scene.ts). Each list is handed over
// whole and normalized against the map it lands on; a door is one tap.
const labelSchema = xy.extend({
  text: z.string().trim().min(1).max(SCENE_LIMITS.labelText),
  dmOnly: z.boolean().default(false),
  ref: z
    .object({ kind: z.enum(LABEL_REF_KINDS), id: z.string().trim().min(1).max(80) })
    .optional(),
});
const drawingSchema = z.object({
  id: z.string().max(40).optional(),
  kind: z.enum(DRAWING_KINDS),
  points: z.array(z.object({ x: z.number(), y: z.number() })).min(2).max(2000),
  tone: z.enum(DRAWING_TONES).default("gold"),
  dmOnly: z.boolean().default(false),
  expiresRound: z.number().int().min(1).optional(),
  authorId: z.string().max(80).optional(),
});
const propSchema = xy.extend({
  name: z.string().trim().min(1).max(SCENE_LIMITS.propName),
  kind: z.enum(PROP_KINDS).default("prop"),
  // The painted object it is drawn as; the scene normaliser drops anything
  // that is not shaped like a catalogue id.
  stamp: z.string().max(64).optional(),
  // "Only I see it" (the map editor's prop dial): the prop deploys hidden.
  // zod strips what a schema does not name, so without this line the saved
  // map held a plain prop while the editor still showed the switch on.
  hidden: z.boolean().optional(),
});
const zoneSchema = z.object({
  x0: z.number().int().min(0).max(255),
  y0: z.number().int().min(0).max(255),
  x1: z.number().int().min(0).max(255),
  y1: z.number().int().min(0).max(255),
  ambient: z.enum(["bright", "dim", "dark"]),
  kind: z.enum(ZONE_KINDS).default("light"),
});

export const sceneRequestSchema = z.object({
  drawings: z.array(drawingSchema).max(SCENE_LIMITS.drawings).optional(),
  door: xy.optional(),
  labels: z.array(labelSchema).max(SCENE_LIMITS.labels).optional(),
  props: z.array(propSchema).max(SCENE_LIMITS.props).optional(),
  zones: z.array(zoneSchema).max(SCENE_LIMITS.zones).optional(),
  // "" takes the overlay away; anything else must be a file this app wrote.
  overlayPath: z
    .string()
    .refine((value) => value === "" || isUploadedImagePath(value), "Not an uploaded file.")
    .optional(),
  ambience: z.object({ bed: z.string().max(60).default(""), music: z.string().max(60).default("") }).optional(),
});

export function hasScene(body: z.infer<typeof sceneRequestSchema>): boolean {
  return Boolean(
    body.door ||
      body.labels ||
      body.props ||
      body.zones ||
      body.overlayPath !== undefined ||
      body.ambience,
  );
}

// A map's moving parts (src/lib/battlemap/moving-parts.ts), handed over whole
// and cleaned against the map they land on. What a part has done on a live
// board is the server's: a `state` sent with one is dropped here.
const brush = z.enum(BRUSHES as unknown as [string, ...string[]]);
const travel = z.number().int().min(-PART_LIMITS.travel).max(PART_LIMITS.travel);
const who = z.enum(PART_WHO).default("any");
const dc = z.number().int().min(1).max(PART_LIMITS.dc);
const partSchema = z.object({
  id: z.string().max(40).optional(),
  name: z.string().trim().max(PART_LIMITS.name).default(""),
  tiles: z.array(xy).min(1).max(PART_LIMITS.tiles),
  pads: z.array(xy).max(PART_LIMITS.pads).default([]),
  does: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("ground"), to: brush, each: z.boolean().default(false) }),
    z.object({ kind: z.literal("grow"), to: brush }),
    z.object({ kind: z.literal("close"), to: brush }),
    z.object({ kind: z.literal("move"), dx: travel, dy: travel, leaves: brush }),
    z.object({ kind: z.literal("turn") }),
    z.object({ kind: z.literal("prop"), name: z.string().trim().max(PART_LIMITS.name), stamp: z.string().max(64).default("") }),
    z.object({ kind: z.literal("creature"), monster: z.string().trim().max(80) }),
    z.object({ kind: z.literal("trap"), trap: z.string().trim().max(80) }),
    z.object({ kind: z.literal("map"), mapId: z.string().max(80).default(""), name: z.string().trim().max(120).default("") }),
  ]),
  on: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("step"), who, all: z.boolean().default(false) }),
    z.object({ kind: z.literal("leave"), who }),
    z.object({ kind: z.literal("use"), check: z.object({ skill: z.enum(PART_SKILLS), dc, fails: z.boolean().default(false) }).nullable().default(null) }),
    z.object({ kind: z.literal("round"), round: z.number().int().min(1).max(99), every: z.number().int().min(0).max(PART_LIMITS.rounds).default(0) }),
    z.object({ kind: z.literal("found") }),
    z.object({ kind: z.literal("broken") }),
    z.object({ kind: z.literal("hand") }),
  ]),
  delay: z.number().int().min(0).max(PART_LIMITS.rounds).default(0),
  after: z.enum(PART_AFTER).default("once"),
  rounds: z.number().int().min(1).max(PART_LIMITS.rounds).default(1),
  shown: z.boolean().default(false),
  spot: dc.nullable().default(null),
  leap: dc.nullable().default(null),
  style: z.enum(PART_STYLES).optional(),
});
export const movingPartsSchema = z.array(partSchema).max(PART_LIMITS.parts);
