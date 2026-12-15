// The vocabulary of a content import: the kinds a workshop can hand to a
// campaign, what the planner is told about the source, the target and the
// board, and the plan it hands back. Split from src/lib/workshop/import.ts
// (which re-exports all of it) to keep the planner under the project's
// 500-line cap. Pure, like the planner: no "@/" imports and no I/O.

// The kinds a workshop can hand to a campaign. Each one already has a
// campaign-side table to become, which is the test for whether a kind
// belongs here at all.
export const IMPORT_KINDS = [
  "lore",
  "locations",
  "overworld",
  "encounters",
  "tables",
  "npcs",
  // The factions, a choice of their own (audit finding WF-07). An NPC still
  // brings the faction it belongs to; this brings every faction.
  "factions",
  // Shops with their place, keeper, policy and shelf (#171).
  "shops",
  "maps",
  "storyboard",
  // The visual themes made there (docs/custom-themes.md). Bringing one only
  // puts it on the table's list; the theme panel is where it is worn.
  "themes",
  // The workshop's WorldForge (src/lib/worldforge/model.ts): the links,
  // calendars, timeline, secrets, folders and atlas laid over the records
  // above. One document, so singular.
  "world",
  "houseRules",
  // Continuing a played campaign in a new one (issue 1352,
  // src/lib/db/sequel.ts): the cast as the party met them, what the party
  // knows, the story so far as a prologue, each hero's standing and earlier
  // deeds. Offered only by a played campaign, and never ticked for you:
  // copying last year's prep is not the same as continuing its story.
  "story",
] as const;
export type ImportKind = (typeof IMPORT_KINDS)[number];

// Every kind but the story: what "everything" means for a clone and a
// preview that names no kinds, which copy a table's prep, never its play.
export const PREP_KINDS: readonly ImportKind[] = IMPORT_KINDS.filter((kind) => kind !== "story");

// What continuing the story brings with it, because the story stands on it:
// the cast it met, the places it went and the lands it crossed.
export const STORY_NEEDS = ["npcs", "locations", "overworld"] as const satisfies readonly ImportKind[];

export const IMPORT_KIND_LABELS: Record<ImportKind, string> = {
  lore: "World lore",
  locations: "Places",
  overworld: "Region map",
  encounters: "Prepared encounters",
  tables: "Roll tables",
  npcs: "NPCs",
  factions: "Factions",
  shops: "Market",
  maps: "Battle maps",
  storyboard: "The storyboard",
  themes: "Visual themes",
  world: "WorldForge: links, timeline, secrets and atlas",
  houseRules: "House rules and variant rules",
  story: "Continue the story: the cast as you met them, what the party knows, and the story so far",
};

// Kinds that come as one piece rather than a list, so the picker shows no
// count. House rules replace what is there unless the DM adds them; a region
// map no longer replaces one (issue 1352): it arrives beside the map already
// here as a realm of its own, and the planner says which.
export const SINGULAR_KINDS: ReadonlySet<ImportKind> = new Set([
  "overworld",
  "houseRules",
  // The storyboard is not copied, it is COMPILED: one board becomes lore,
  // quests, prepared encounters, DM notes and an arc
  // (src/lib/workshop/board-compile.ts). One row in, many rows out, which
  // makes it singular for planning purposes even though it creates plenty.
  "storyboard",
  "world",
  "story",
]);

// Only encounter rows carry `monsters`: the roster's monster references, so
// the planner can warn when one is a homebrew slug (`homebrew:<id>`), which
// is user-scoped and does not travel with an import. A homebrew referenced by
// its typed display name is indistinguishable from any unknown name at plan
// time; the warning covers the slug form the pickers write.
//
// Encounters and places carry `mapId`, the prepared map they are bound to,
// so the planner can say before the button which of them will arrive
// without it (#153).
//
// Shops carry the place they stand at, their keeper and how many lines
// their shelf holds, so the planner can say which shops arrive unplaced or
// unkept and what stock comes with them (#171).
export type NamedRow = {
  id: string;
  name: string;
  monsters?: string[];
  mapId?: string;
  placeId?: string;
  keeperId?: string;
  lines?: number;
};

// What a storyboard card can point at, as the import kinds those rows are.
export const LINK_KINDS = ["npcs", "maps", "encounters", "locations"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export const LINK_WORDS: Record<LinkKind, string> = {
  npcs: "people (Who)",
  maps: "battle maps (On which map)",
  encounters: "prepared fights",
  locations: "places (Where)",
};

// What the source's storyboard will need, worked out by the rim from the
// compiled board (src/lib/db/content-import.ts) so this module can stay
// pure. Every id is a row in the source workshop, or in its shared workshop.
export type BoardFacts = {
  // Every row a card links to, by kind.
  links: Record<LinkKind, string[]>;
  // The links that point into the source's shared workshop rather than the
  // source itself (#159), and what that workshop is called.
  common: { title: string; links: Record<LinkKind, string[]> } | null;
  // The arc beats the board compiles to, in reading order.
  beats: string[];
  // Scenes on an alternative or optional route, which arrive as planned
  // moments rather than required beats (#157).
  moments: number;
  // Why the board cannot make an arc of its own, or "" when it can.
  arcProblem: string;
  // The cards behind `beats` and the moments, by title and in the same
  // order, so a preflight can NAME what the arc's caps would leave out
  // (issue #301). Older callers leave them off.
  beatTitles?: string[];
  momentTitles?: string[];
  // Cards whose prose reads as compressed (src/lib/workshop/prose-check.ts),
  // said as a note the author can review (issue #302).
  proseNotes?: Array<{ title: string; message: string }>;
};

// The arc a campaign already has, for a board joining it as a new act.
export type TargetArc = {
  beats: string[];
  acts: number;
  // How many more beats and whether another act fit under the arc's caps
  // (src/lib/dm/arc-logic.ts).
  room: number;
  actRoom: boolean;
  // How many more planned events fit: a pending event is never evicted, so
  // moments past this stay on the prep cards and off the arc (issue #301).
  eventRoom?: number;
};

// What happens to a board's beats when the campaign already has an arc:
// left alone (the only behaviour before #157), or added as the next act.
export type ArcMode = "leave" | "append";

// What happens to a row an earlier import already brought in from the same
// source: kept as the campaign has it, or copied again under a number.
export type AgainMode = "skip" | "copy";

// What the workshop holds, per kind. The singular kinds carry a single
// row-or-nothing, expressed as a list of length 0 or 1 so the planner has
// one shape to walk.
export type ImportSource = Record<ImportKind, NamedRow[]>;

// The names already present at the target, per kind, lowercased by the
// caller or not: the planner compares case-insensitively either way, because
// the locations constraint is COLLATE NOCASE.
export type ImportExisting = Record<ImportKind, string[]>;

export type ImportPlanItem = {
  kind: ImportKind;
  sourceId: string;
  name: string;
  // What it will be called at the target, after collisions are resolved.
  finalName: string;
  renamed: boolean;
  // Already brought in by an earlier import and kept as the campaign has it.
  kept?: boolean;
};

export type ImportWarning = { kind: ImportKind; message: string };

export type ImportPlan = {
  items: ImportPlanItem[];
  counts: Record<ImportKind, number>;
  // What the import will lose or cannot carry, said before the button.
  warnings: ImportWarning[];
  // What it will do that is worth knowing but loses nothing: rows kept from
  // an earlier import, shared records reused, routes becoming moments.
  notes: ImportWarning[];
  // Rows an earlier import already brought, across every kind.
  kept: number;
  // How the board meets the campaign's arc, for the picker's arc control.
  board: { targetHasArc: boolean; arcMode: ArcMode; beats: number; newBeats: number; act: number } | null;
  // Nothing selected, or everything selected was empty or already here.
  empty: boolean;
};

export function emptySource(): ImportSource {
  return Object.fromEntries(
    IMPORT_KINDS.map((kind) => [kind, [] as NamedRow[]]),
  ) as ImportSource;
}

export function emptyExisting(): ImportExisting {
  return Object.fromEntries(
    IMPORT_KINDS.map((kind) => [kind, [] as string[]]),
  ) as ImportExisting;
}

// What WorldForge needs beside it (audit finding WF-07): every World entry
// is one of these records, and a link, a secret or a pin points at them. A
// world brings them unless the DM leaves one out on purpose.
export const WORLD_RECORD_KINDS = ["npcs", "locations", "lore", "factions"] as const satisfies readonly ImportKind[];
export type WorldRecordKind = (typeof WORLD_RECORD_KINDS)[number];

// The selection with what it needs: WorldForge's records, except the ones
// the DM chose to leave behind.
export function withRequired(selection: readonly ImportKind[], exclude: readonly ImportKind[] = []): ImportKind[] {
  const out = new Set(selection);
  if (out.has("world")) {
    for (const kind of WORLD_RECORD_KINDS) if (!exclude.includes(kind)) out.add(kind);
  }
  // A story continues with the people, places and lands it stands on.
  if (out.has("story")) {
    for (const kind of STORY_NEEDS) out.add(kind);
  }
  return IMPORT_KINDS.filter((kind) => out.has(kind));
}

// What WorldForge says about one kind of record, for an honest exclusion:
// how many entries, links, pins, secrets and event mentions go with it.
export type WorldRecordFacts = { entries: number; links: number; pins: number; secrets: number; events: number };
