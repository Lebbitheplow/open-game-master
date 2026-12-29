import { z } from "zod";
import { bundleImageSchema } from "@/lib/workshop/bundle-image-schema";
import { CROSSING_KINDS, REALM_KINDS } from "@/lib/realms/realm-logic";

// The lands a bundle carries (issue 1352): its region maps, its realms and
// the crossings between them. Split from src/lib/workshop/bundle-schema.ts,
// which places them on the bundle.
//
// Every field is additive and optional, and the bundle's single `overworld`
// stays the home realm's map, so a bundle written before realms still reads
// and a server from before them still reads a new bundle's home map (it
// ignores the rest).

// A region map. Terrain is one character per tile, checked against its size
// and its tile alphabet on import; anchors name places by index into
// `locations`.
export const overworldSchema = z.object({
  seed: z.number().int().default(0),
  width: z.number().int().min(1).max(400),
  height: z.number().int().min(1).max(400),
  terrain: z.string().max(160_000),
  params: z.record(z.string(), z.unknown()).default({}),
  notes: z.string().max(4_000).default(""),
  pins: z.array(z.unknown()).max(40).default([]),
  paths: z.array(z.unknown()).max(400).default([]),
  labels: z.array(z.unknown()).max(400).default([]),
  // Whose land is whose (src/lib/overworld/kingdoms.ts). Null from a map with
  // none, and from a bundle older than kingdoms.
  kingdoms: z.object({ list: z.array(z.unknown()).max(200), grid: z.string().max(160_000).default("") }).nullable().default(null),
  anchors: z
    .array(z.object({ location: z.number().int().min(0), x: z.number().int(), y: z.number().int() }))
    .max(300)
    .default([]),
  backdrop: bundleImageSchema,
});

// A realm's key in the bundle: its id at the source, which the import keeps
// where it is free (src/lib/db/realms.ts createRealm `id`). "" is the home
// realm, whose map is the bundle's `overworld`.
export const realmRefSchema = z.string().trim().max(64).default("");

export const BUNDLE_REALM_LIMITS = { realms: 40, crossings: 120 } as const;

export const bundleRealmSchema = z.object({
  ref: realmRefSchema,
  name: z.string().trim().max(80).default(""),
  // An unknown word reads as a plain realm, as realmKindOf reads one.
  kind: z.enum(REALM_KINDS).catch("realm").default("realm"),
  // The realm it is part of, by ref; "" for none.
  parent: realmRefSchema,
  climate: z.string().trim().max(40).default(""),
  danger: z.number().int().min(0).max(400).catch(100).default(100),
  flavor: z.string().max(600).default(""),
  discovered: z.boolean().default(false),
  // Its own region map; null for the home realm (whose map is `overworld`)
  // and for a realm whose map is not drawn yet.
  map: overworldSchema.nullable().default(null),
});

export const bundleCrossingSchema = z.object({
  ref: z.string().trim().max(64).default(""),
  kind: z.enum(CROSSING_KINDS),
  from: realmRefSchema,
  to: realmRefSchema,
  fromPlace: z.string().trim().max(80).default(""),
  toPlace: z.string().trim().max(80).default(""),
  miles: z.number().min(0).max(100_000).default(0),
  requirement: z.string().max(200).default(""),
  known: z.boolean().default(false),
});

export type BundleRealm = z.infer<typeof bundleRealmSchema>;
export type BundleCrossing = z.infer<typeof bundleCrossingSchema>;
export type BundleRegion = z.infer<typeof overworldSchema>;
