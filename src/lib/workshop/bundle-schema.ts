import { z } from "zod";
import { storedSheetSchema } from "@/lib/schemas/sheet";
import { GENDERS } from "@/lib/gender";
import { storedRace } from "@/lib/npc-race";
import { GENRES } from "@/lib/schemas/game-settings";
import { BEAT_KINDS, BODY_MAX, ROUTE_KINDS, ROUTE_LABEL_MAX } from "@/lib/workshop/board";
import { LORE_BODY_MAX } from "@/lib/dm/world-lore-logic";
import { worldPackDraftSchema } from "@/lib/worlds/draft";
import { viewDataProblem } from "@/lib/addons/view-data";
import { MAX_BUNDLE_BYTES, bundleImageSchema } from "@/lib/workshop/bundle-image-schema";
import { BUNDLE_REALM_LIMITS, bundleCrossingSchema, bundleRealmSchema, overworldSchema } from "@/lib/workshop/bundle-realm-schema";
import { BUNDLE_CLOCKS_MAX, BUNDLE_CLUES_MAX, bundleClockSchema, bundleClueSchema } from "@/lib/workshop/bundle-story-schema";

// The shape of a workshop bundle: every field, its length and its ceiling.
// Split from src/lib/workshop/bundle.ts (which re-exports all of it) to keep
// both under the project's 500-line cap; the reasoning about what a bundle
// carries and what it deliberately does not lives at the top of that file.

export const WORKSHOP_BUNDLE_KIND = "odm.workshop";
export const WORKSHOP_BUNDLE_VERSION = 1;

// The byte budgets and the picture field live in ./bundle-image-schema.ts,
// re-exported here, so the region map schemas (./bundle-realm-schema.ts) can
// share them without an import cycle.
export {
  IMAGE_DATA_URL,
  MAX_ADDON_BUNDLE_BYTES,
  MAX_BUNDLE_BYTES,
  MAX_BUNDLE_IMAGE_BYTES,
  MAX_IMAGE_DATA_URL_CHARS,
} from "@/lib/workshop/bundle-image-schema";

export const BUNDLE_LIMITS = {
  lore: 500,
  locations: 300,
  npcs: 300,
  encounters: 200,
  tables: 200,
  maps: 100,
  storyboard: 200,
  // A converted 5etools collection or a whole bestiary file carries a few
  // hundred creatures (src/lib/format-import); an export of a full shelf
  // as many.
  monsters: 1_000,
  homebrew: 2_000,
  pregens: 12,
  shops: 200,
  // Well past the 40 a workshop's own tool stops at: an import brings more.
  themes: 200,
} as const;

export const BUNDLE_KINDS = Object.keys(BUNDLE_LIMITS) as Array<keyof typeof BUNDLE_LIMITS>;

// The licensing half, lifted from worldPackSchema so the two cannot drift.
export const bundleManifestSchema = z.object({
  name: z.string().trim().min(1).max(70),
  blurb: z.string().trim().min(1).max(200),
  version: z.string().trim().max(20).default("1.0.0"),
  author: z.string().trim().max(80).default(""),
  homepage: z.string().trim().max(300).default(""),
  // What this is a homage to. Required for the same reason a pack requires
  // it: a reader deserves to know before they install.
  inspiredBy: z.string().trim().min(1).max(200),
  // Who owns what it is built on. Empty means an original work, which gets
  // the milder community-content notice instead of a non-affiliation
  // disclaimer it does not need. See UnofficialPackNotice.
  rightsHolder: z.string().trim().max(120).default(""),
  // What of the author's shelf (hand-built monsters, homebrew items, spells
  // and options) rides along: all of it, or only what this workshop uses
  // (src/lib/db/workshop-bundle-shelf.ts).
  shelf: z.enum(["all", "used"]).default("all"),
});

export type BundleManifest = z.infer<typeof bundleManifestSchema>;

// The portable key of a linkable row, and whether the row is a snapshot of
// the shared workshop a chapter draws on rather than the chapter's own.
const refSchema = z.string().trim().max(64).default("");
const sharedSchema = z.boolean().default(false);
// An index into one of the bundle's own arrays, or nothing.
const indexSchema = z.number().int().min(0).max(1_000).nullable().default(null);

const loreSchema = z.object({
  category: z.string().trim().max(40),
  title: z.string().trim().min(1).max(200),
  // The lore editor's own cap (issue #302): what travels can be edited.
  body: z.string().max(LORE_BODY_MAX).default(""),
  tags: z.array(z.string().trim().max(40)).max(20).default([]),
  // A secret stays a secret on the other side; a handout keeps its picture.
  visibility: z.enum(["party", "dm"]).default("party"),
  // Pinned entries ride in every prompt rather than waiting to be retrieved.
  pinned: z.boolean().default(false),
  style: z.enum(["plain", "parchment", "notice"]).default("plain"),
  image: bundleImageSchema,
  // The realm it belongs to, by the bundle's realm ref (issue 1352); "" is
  // world-wide. Absent in bundles from before realms.
  realm: z.string().trim().max(64).default(""),
  // What goes first when the storyteller's lore runs short
  // (src/lib/dm/lore-keys-logic.ts). Absent in older bundles: normal.
  priority: z.enum(["keep", "normal", "spare"]).default("normal"),
});

const locationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  layoutDescription: z.string().max(8_000).default(""),
  connections: z.array(z.string().trim().max(120)).max(40).default([]),
  // The map the place stands on, as an index into `maps`, and the sound it
  // makes (normalised on import by src/lib/battlemap/scene.ts).
  map: indexSchema,
  ambience: z.record(z.string(), z.unknown()).nullable().default(null),
  // The bigger place it is part of, by name like its connections (issue
  // 548): absent or null when nobody said, "" when it stands on its own.
  partOf: z.string().trim().max(120).nullable().default(null),
  // The realm it lies in, by the bundle's realm ref (issue 1352); "" is the
  // home realm, which every place of a bundle from before realms lands in.
  realm: z.string().trim().max(64).default(""),
  // Kept off the players' map until the party gets there
  // (src/lib/overworld/place-visibility.ts). Absent in older bundles: shown.
  hidden: z.boolean().default(false),
  ref: refSchema,
  shared: sharedSchema,
});

const npcSchema = z.object({
  name: z.string().trim().min(1).max(120),
  attitude: z.enum(["hostile", "indifferent", "friendly"]).default("indifferent"),
  trait: z.string().max(500).default(""),
  location: z.string().max(120).default(""),
  // A role id or free text; bundles written before the field have none.
  role: z.string().trim().max(40).default(""),
  // src/lib/gender.ts; bundles written before the field have none.
  gender: z.enum(["", ...GENDERS]).default(""),
  // An SRD race id (src/lib/npc-race.ts); bundles written before the field
  // have none, and one this server does not know reads as unrecorded.
  race: z.string().max(40).default("").transform(storedRace),
  // Who they are drawn to (src/lib/attraction.ts); bundles written before
  // the field have none, and an unreadable one reads as undecided.
  attraction: z.unknown().optional(),
  aliases: z.array(z.string().trim().max(80)).max(20).default([]),
  personality: z.string().max(4_000).default(""),
  goals: z.string().max(4_000).default(""),
  // Relations are keyed by NAME, not by id, which is why a cast bundled
  // together arrives with its feuds intact. Same property the workshop
  // import relies on (src/lib/db/content-import.ts).
  relations: z.string().max(8_000).default(""),
  portrait: bundleImageSchema,
  // Their read-aloud voice, normalised on import (src/lib/npcs/forge.ts).
  voice: z.record(z.string(), z.unknown()).nullable().default(null),
  // The stat block they fight with: a published monster's slug, or the name
  // of one of the bundle's own monsters (a "homebrew:" id means nothing on
  // another machine, so the export writes the name).
  statBlock: z.string().trim().max(80).default(""),
  // The party already knows them when the story begins (issue 731,
  // src/lib/dm/known-before-logic.ts): "acquainted", "friend" or "close",
  // and `source`, how the party knows them, which every hero's bond opens
  // with as its first memory. A tie with no source is dropped on import (no
  // reason, no tie), and one this version cannot read is left out rather
  // than refusing the whole module. A long source is clipped on import as
  // the form clips it (KNOWN_BEFORE_HOW_CHARS), so the bound here is the
  // other text fields' and a long quote from an opening keeps its tie.
  knownAtStart: z
    .object({ grade: z.enum(["acquainted", "friend", "close"]), source: z.string().trim().max(4_000).default("") })
    .optional()
    .catch(undefined),
  ref: refSchema,
  shared: sharedSchema,
});

// Factions (docs/vtt-parity-implementation-plan.md section 6). Members are
// matched back by NPC name on import, the way relations are.
const factionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  blurb: z.string().max(400).default(""),
  goal: z.string().max(400).default(""),
  attitude: z.enum(["hostile", "wary", "neutral", "friendly", "allied"]).default("neutral"),
  power: z.number().int().min(0).max(5).default(1),
  tags: z.array(z.string().trim().max(40)).max(8).default([]),
  members: z.array(z.string().trim().max(120)).max(40).default([]),
  portrait: bundleImageSchema,
  // The realms it holds, by the bundle's realm refs (issue 1352).
  realms: z.array(z.string().trim().max(64)).max(20).default([]),
  // A god or a faction, the ranks its standing earns and the deeds it
  // judges (src/lib/dm/faction-ranks-logic.ts). The importer normalizes
  // them; a bundle written before them has none.
  kind: z.enum(["faction", "deity"]).default("faction"),
  ranks: z.array(z.unknown()).max(16).default([]),
  values: z.unknown().optional(),
  // The party has not heard of it yet. Absent in earlier bundles, whose
  // factions were all known.
  hidden: z.boolean().default(false),
  // How far it reaches. Absent in earlier bundles, and wherever nobody said.
  reach: z.enum(["", "local", "city", "region", "nation", "world"]).default(""),
});

const encounterSchema = z.object({
  name: z.string().trim().min(1).max(120),
  enemies: z.array(z.unknown()).max(40).default([]),
  battlefield: z.string().max(2_000).default(""),
  notes: z.string().max(8_000).default(""),
  // The saved map settings, with the prepared map as an index into `maps`
  // rather than an id, and the rest of the plan: placements, entry, hidden
  // enemies, overrides, rewards and phases. Both normalised on import by
  // src/lib/dm/encounter-template-logic.ts.
  map: z
    .object({
      map: indexSchema,
      scene: z.string().max(40).nullable().default(null),
      seed: z.number().int().nullable().default(null),
      theme: z.string().max(40).nullable().default(null),
      ambient: z.string().max(40).nullable().default(null),
      width: z.number().int().nullable().default(null),
      height: z.number().int().nullable().default(null),
    })
    .default({ map: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null }),
  extras: z.record(z.string(), z.unknown()).default({}),
  // A test's saved moment (src/lib/workshop/fight-setup-logic.ts), checked by
  // its own schema on import; absent from an older bundle.
  setup: z.unknown().nullable().default(null),
  ref: refSchema,
  shared: sharedSchema,
});

const tableSchema = z.object({
  name: z.string().trim().min(1).max(120),
  entries: z.array(z.unknown()).max(200).default([]),
  // A table that draws without replacement still does on the other side;
  // what was already drawn is the source table's play and stays behind.
  noReplacement: z.boolean().default(false),
});

const mapSchema = z.object({
  name: z.string().trim().min(1).max(120),
  notes: z.string().max(4_000).default(""),
  tags: z.array(z.string().trim().max(40)).max(20).default([]),
  width: z.number().int().min(1).max(200),
  height: z.number().int().min(1).max(200),
  terrain: z.string().max(200_000).default(""),
  ambient: z.string().max(40).default("day"),
  theme: z.string().max(40).default("field"),
  lights: z.array(z.unknown()).max(200).default([]),
  seed: z.number().int().default(0),
  backdrop: bundleImageSchema,
  // How the backdrop sits on the grid (scale and offset). Meaningless
  // without the art, so it travels and lands only alongside it.
  backdropTransform: z.record(z.string(), z.unknown()).default({}),
  // What the map is painted with (src/lib/battlemap/skins.ts). Optional, so
  // a bundle written before skins existed still reads; normalised on import.
  skin: z.record(z.string(), z.unknown()).default({}),
  // The scene layer (src/lib/battlemap/scene.ts): labels, props, door
  // states, light zones, freehand drawings, the DM-only overlay picture and
  // the sound, plus whether the sky lights it. Each normalised on import
  // against the map's own grid.
  outdoors: z.boolean().nullable().default(null),
  // How deep the map's chasm is, in feet (src/lib/battlemap/drop-logic.ts);
  // absent in a bundle written before chasms, which is the default depth.
  dropFeet: z.number().int().min(0).max(10_000).nullable().default(null),
  // The squares that change in play (src/lib/battlemap/moving-parts.ts),
  // normalised on import like the rest of the scene.
  movingParts: z.array(z.unknown()).max(100).default([]),
  labels: z.array(z.unknown()).max(400).default([]),
  props: z.array(z.unknown()).max(400).default([]),
  doors: z.record(z.string(), z.unknown()).default({}),
  zones: z.array(z.unknown()).max(200).default([]),
  drawings: z.array(z.unknown()).max(400).default([]),
  ambience: z.record(z.string(), z.unknown()).default({}),
  overlay: bundleImageSchema,
  // What a map addon left for its board view (src/lib/addons/map-view.ts):
  // its data, and its files (a .glb model, textures) inline as data URLs so
  // the map arrives whole. Null for a map no addon made, and in bundles from
  // builds before addons. Checked again, file by file, on import
  // (src/lib/db/map-addon-view-bundle.ts). The data is held to the map
  // generator's own cap here, so an importer addon or a hand-made bundle
  // hears it is too large instead of the view quietly arriving empty.
  addonView: z
    .object({
      addonId: z.string().trim().max(60),
      data: z
        .unknown()
        .optional()
        .superRefine((data, context) => {
          const problem = viewDataProblem(data);
          if (problem) context.addIssue({ code: "custom", message: problem });
        }),
      files: z
        .array(
          z.object({
            name: z.string().trim().min(1).max(120),
            type: z.string().max(60).default(""),
            data: z.string().max(Math.ceil((MAX_BUNDLE_BYTES * 4) / 3) + 100),
          }),
        )
        .max(8)
        .default([]),
    })
    .nullable()
    .default(null),
  ref: refSchema,
  shared: sharedSchema,
});

const beatSchema = z.object({
  kind: z.enum(BEAT_KINDS),
  title: z.string().trim().min(1).max(200),
  // The board's own cap (issue #302): a card that arrives can be saved.
  body: z.string().max(BODY_MAX).default(""),
  // Arrows travel as INDEXES into this array rather than as ids, because
  // ids do not survive a bundle and an arrow that pointed at a stranger's
  // row would land nowhere.
  edges: z.array(z.number().int().min(0)).max(8).default([]),
  // What each arrow means (#157), keyed by the same index.
  routes: z
    .array(
      z.object({
        to: z.number().int().min(0),
        kind: z.enum(ROUTE_KINDS),
        label: z.string().max(ROUTE_LABEL_MAX).default(""),
      }),
    )
    .max(8)
    .default([]),
  // What the card picked (#155), as indexes into npcs, maps, encounters and
  // locations. The WorldForge secret it uses travels by its id, as a clue's
  // does: the bundle's World keeps those.
  links: z
    .object({ npc: indexSchema, map: indexSchema, encounter: indexSchema, location: indexSchema, secret: z.string().max(64) })
    .partial()
    .default({}),
  x: z.number().default(0),
  y: z.number().default(0),
  // The card's portable key (audit WF-19), like a linkable row's: the
  // importer records it as where the card came from, and its next export
  // writes it again. A bundle written before cards had one reads as "".
  ref: refSchema,
});

// A shelf line as the Market writes it. Lines are held to the same 60 per
// shelf the editor allows; an empty one (no name, or none in stock) is
// accepted here and left out on import, and the preview says how many.
const stockLineSchema = z.object({
  itemName: z.string().trim().max(80),
  qty: z.number().int().min(0).max(999),
  priceCp: z.number().int().min(1).max(100_000_000),
  note: z.string().max(120).default(""),
  srdName: z.string().trim().max(80).optional(),
});

// A Market shop (#171): its place and keeper as indexes into `locations`
// and `npcs`, the place's name for when the place does not come along, its
// policy, the shelf it starts with and the shelf it restocks to (null for a
// shop the pack stocks). What was haggled and when it last restocked are the
// source table's play and stay behind.
const shopSchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.string().trim().max(20).default("general"),
  size: z.string().trim().max(20).default("village"),
  location: indexSchema,
  locationName: z.string().trim().max(120).default(""),
  keeper: indexSchema,
  stock: z.array(stockLineSchema).max(60).default([]),
  preparedStock: z.array(stockLineSchema).max(60).nullable().default(null),
  markup: z.number().min(0.5).max(3).default(1),
  buys: z.boolean().default(true),
  restockDays: z.number().int().min(0).max(365).default(7),
});

// A visual theme (src/lib/db/workshop-bundle-themes.ts). Its base travels as
// a plain word, so a bundle naming a built-in theme this server does not have
// still opens.
const themePicture = z.union([z.literal("none"), bundleImageSchema]);
const themePictures = z.object({ texture: themePicture, frame: themePicture, backdrop: themePicture, corner: themePicture, cornerLower: themePicture }).partial().default({});
const themeColor = z.string().regex(/^#[0-9a-f]{6}$/);
const themeSchema = z.object({
  name: z.string().trim().min(1).max(60),
  base: z.string().max(40).default("arcane"),
  colors: z.object({ surface: themeColor, accent: themeColor }).nullable().default(null),
  frameSlice: z.number().min(5).max(35).nullable().default(null),
  art: themePictures,
  artDay: themePictures,
});

const monsterSchema = z.object({
  name: z.string().trim().min(1).max(120),
  desc: z.string().max(8_000).default(""),
  stats: z.unknown(),
  extraDamagePerRound: z.number().min(0).max(1_000).default(0),
  // Where it came from (src/lib/provenance/provenance-logic.ts), read
  // through its own schema where it lands. Absent in bundles from before
  // provenance was kept; an item's, a spell's or an option's rides in its
  // data.
  provenance: z.unknown().optional(),
});

// Items, spells and character options travel as the same loose blob the
// homebrew table stores, and are normalized per kind on the way in
// (src/lib/homebrew/gear.ts), so a bundle written by an older build cannot
// hand the engine a weapon it cannot roll. A character file carries the
// entries its sheet depends on in the same shape (src/lib/character-bundle.ts).
export const homebrewSchema = z.object({
  kind: z.enum(["spell", "feat", "item", "race", "background", "archetype", "hazard", "class", "option_pool", "enhancement", "language"]),
  name: z.string().trim().min(1).max(80),
  data: z.record(z.string(), z.unknown()).default({}),
});

// A pregenerated character: a whole sheet, checked by the same schema the
// character builder submits through, so a bundle cannot hand the dice
// engine a sheet it would not have accepted from a player.
const pregenSchema = z.object({
  name: z.string().trim().min(1).max(80),
  level: z.number().int().min(1).max(20),
  role: z.enum(["pc", "companion"]).default("pc"),
  sheet: storedSheetSchema,
});

export const workshopBundleSchema = z.object({
  kind: z.literal(WORKSHOP_BUNDLE_KIND),
  version: z.literal(WORKSHOP_BUNDLE_VERSION),
  manifest: bundleManifestSchema,
  genre: z.enum(GENRES).default("high_fantasy"),
  theme: z.string().max(120).default(""),
  premise: z.string().max(500).default(""),
  targetParty: z
    .object({ size: z.number().int().min(1).max(10), level: z.number().int().min(1).max(20) })
    .default({ size: 4, level: 3 }),
  houseRulesText: z.string().max(20_000).default(""),
  // Variant toggles travel as a loose record and are normalized by the
  // engine's own normalizeGameSettings on the way in, so a bundle written by
  // an older build cannot set a flag this one does not have.
  variantRules: z.record(z.string(), z.unknown()).default({}),
  lore: z.array(loreSchema).max(BUNDLE_LIMITS.lore).default([]),
  locations: z.array(locationSchema).max(BUNDLE_LIMITS.locations).default([]),
  npcs: z.array(npcSchema).max(BUNDLE_LIMITS.npcs).default([]),
  factions: z.array(factionSchema).max(60).default([]),
  encounters: z.array(encounterSchema).max(BUNDLE_LIMITS.encounters).default([]),
  tables: z.array(tableSchema).max(BUNDLE_LIMITS.tables).default([]),
  maps: z.array(mapSchema).max(BUNDLE_LIMITS.maps).default([]),
  storyboard: z.array(beatSchema).max(BUNDLE_LIMITS.storyboard).default([]),
  monsters: z.array(monsterSchema).max(BUNDLE_LIMITS.monsters).default([]),
  homebrew: z.array(homebrewSchema).max(BUNDLE_LIMITS.homebrew).default([]),
  pregens: z.array(pregenSchema).max(BUNDLE_LIMITS.pregens).default([]),
  // The Market (#171). Absent in bundles from builds before it travelled.
  shops: z.array(shopSchema).max(BUNDLE_LIMITS.shops).default([]),
  // Absent in bundles from builds before custom themes.
  themes: z.array(themeSchema).max(BUNDLE_LIMITS.themes).default([]),
  // The Storyboard's clues and the workshop's progress clocks
  // (src/lib/workshop/bundle-story-schema.ts). Absent in bundles from builds
  // before them.
  clues: z.array(bundleClueSchema).max(BUNDLE_CLUES_MAX).default([]),
  clocks: z.array(bundleClockSchema).max(BUNDLE_CLOCKS_MAX).default([]),
  // The world pack the workshop is writing (src/lib/worlds/draft.ts), art
  // inline, so a shared workshop arrives with its plugin half-built rather
  // than as a folder of lore somebody has to re-key. Null in bundles from
  // builds before the creator existed.
  plugin: worldPackDraftSchema.nullable().default(null),
  // The workshop's WorldForge (src/lib/db/world-forge-bundle.ts): its
  // document with refs as row positions, read through the model's floors on
  // import, the atlas's pictures by map id, and each entry's own picture (a
  // place's illustration) by its ref. Null in bundles from earlier builds;
  // entryImages is empty in bundles from before it travelled.
  world: z
    .object({
      doc: z.record(z.string(), z.unknown()),
      images: z.record(z.string().max(80), bundleImageSchema).refine((images) => Object.keys(images).length <= 100).default({}),
      entryImages: z.record(z.string().max(120), bundleImageSchema).refine((images) => Object.keys(images).length <= 2_000).default({}),
    })
    .nullable()
    .default(null),
  // The home realm's region map. Kept as the one map it always was, so a
  // server from before realms still reads it.
  overworld: overworldSchema.nullable().default(null),
  // Every other land the workshop spans, each with its own region map, and
  // the crossings between them (src/lib/workshop/bundle-realm-schema.ts). A
  // realm with ref "" names the home realm and carries no map. Empty in
  // bundles from before realms.
  realms: z.array(bundleRealmSchema).max(BUNDLE_REALM_LIMITS.realms).default([]),
  crossings: z.array(bundleCrossingSchema).max(BUNDLE_REALM_LIMITS.crossings).default([]),
  // A chapter's shared workshop, by name, when the chapter draws on one
  // (#159). The rows its cards pick from it ride along marked `shared`, so
  // the bundle stands on its own; on import they either link to a workshop
  // of the importer's that holds the same refs, or land as the chapter's
  // own rows.
  dependsOn: z.object({ name: z.string().trim().max(80) }).nullable().default(null),
  // The published book a workshop was imported from for its owner's own
  // table (src/lib/db/private-sources.ts), so the copy a bundle makes is as
  // private as the workshop it came from. "" for everything else.
  privateSource: z.string().trim().max(200).default(""),
});

export type WorkshopBundle = z.infer<typeof workshopBundleSchema>;
