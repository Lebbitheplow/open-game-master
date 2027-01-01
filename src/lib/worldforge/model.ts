// WorldForge in the workshop. WorldForge is Smoebo's world-building app,
// brought into Open Game Master with their blessing: its model of a world
// (typed entries with their own fields, a web of links that can be hidden or
// false, calendars and a timeline, nested maps with pins and regions, secrets
// and who knows them, names still to be written) now lives inside every
// workshop.
//
// The one rule that makes it a workshop tool rather than a second database:
// every entry IS a record the table already plays with. A Character is a
// member of the Cast, a Location is a place, a Faction is a faction, and any
// other type is a lore entry. WorldForge adds only what those rows have no
// column for, in one document per workshop (src/lib/db/world-forge.ts),
// keyed by a ref: "npc:<id>", "location:<id>", "faction:<id>", "lore:<id>".
//
// Pure, no "@/" imports, so the scripts can load it and the browser can use
// it. Every reader below is a floor: whatever arrives (a request body, an
// old document, a WorldForge export) comes out the right shape and within
// its caps, never as an exception.

import { textKey } from "../language/text-logic.ts";
import { SILENCE_REFS_MAX, moveSilences, silenceOf, type Silence } from "./silence.ts";
import { companyLeadWaysSlot, companySlot, companyTacticsSlot, type CompanyRow } from "./company.ts";
import type { LeadWays } from "../dm/lead-ways-logic.ts";
import { normalizeReach, type FactionReach } from "../dm/faction-logic.ts";
import { saySlot } from "./say.ts";
import { liveWords, pastPrint, pastSlot, type PastMark } from "./formerly.ts";

export const SHELVES = ["npc", "location", "faction", "lore"] as const;
export type Shelf = (typeof SHELVES)[number];

export const SHELF_LABELS: Record<Shelf, string> = {
  npc: "The Cast",
  location: "Places",
  faction: "Factions",
  lore: "Lore",
};

export const LORE_CATEGORIES = ["geography", "factions", "history", "magic", "culture", "religion", "other"] as const;
export type LoreCategory = (typeof LORE_CATEGORIES)[number];
// A category's words on screen, the ones the World Lore and Lore panel use
// and the dictionaries hold. The ids themselves went through t() and three
// of them (geography, factions, history) have no entry, so they showed in
// English in every other language.
export const LORE_CATEGORY_LABELS: Record<LoreCategory, string> = {
  geography: "Geography",
  factions: "Factions",
  history: "History",
  magic: "Magic",
  culture: "Culture",
  religion: "Religion",
  other: "Other",
};

export const FIELD_KINDS = ["text", "number", "select", "year"] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];
export const FIELD_KIND_LABELS: Record<FieldKind, string> = {
  text: "Text",
  number: "Number",
  select: "Pick one",
  year: "Year",
};
export type FieldRole = "" | "birth" | "death";

export type FieldDef = { id: string; name: string; kind: FieldKind; options: string[]; authorOnly: boolean; role: FieldRole };
// `god` marks a type of the faction shelf whose entries are gods: factions of
// kind "deity" (src/lib/dm/faction-ranks-logic.ts), which characters can
// worship. Absent on every other type.
// `reach`: on a type of the Factions shelf, the reach an entry made of it
// starts with (the factions design, step 4: "types as presets"). A starting
// point: the entry's own reach is the faction's, changed in Factions.
export type WorldType = { id: string; name: string; color: string; shelf: Shelf; loreCategory: LoreCategory; fields: FieldDef[]; god?: true; reach?: Exclude<FactionReach, ""> };

// A year in one of the world's calendars: the shape WorldForge gives events
// and year fields alike, so one conversion serves both.
export type YearValue = { calendarId: string; yearNum: number | null; year: string };
export type FieldValue = string | number | YearValue;

export const CANON_STATES = ["canon", "draft", "alternate", "retired"] as const;
export type Canon = (typeof CANON_STATES)[number];

// What WorldForge knows about a record that the record has no column for.
export type Entry = {
  typeId: string;
  folderId: string;
  canon: Canon;
  // The wiki article. Characters and factions keep a one-line summary in
  // their own row (trait, blurb) for the table; places and lore entries use
  // their own long text, so this stays empty for them.
  article: string;
  // In-world, true, and the DM's alone: never shown to players.
  hiddenTruth: string;
  // Out-of-world: the author's working notes.
  notes: string;
  fields: Record<string, FieldValue>;
  // Places, factions and lore entries have no alias column; NPCs do.
  aliases: string[];
  // The Cast and places have no tag column; factions and lore do.
  tags: string[];
  // A place's picture (an uploaded path); the other shelves keep theirs in
  // their own row.
  image: string;
  // The entity's id in a WorldForge export, so a second import of the same
  // world updates rather than duplicates.
  wfId: string;
  // The playable records this entry stands for (audit finding WF-17): a
  // creature's stat block in the Bestiary, an artifact's item in Homebrew.
  // A reference, never a copy: the record keeps its own store and rules.
  bindings: Binding[];
  // How the entry's name is said, in the author's own words ("shoo-LAN"):
  // one short line, absent while there is none (src/lib/worldforge/say.ts).
  say?: string;
  // Whom a faction or a culture brings to a fight (issue #1500): absent
  // while there is none (src/lib/worldforge/company.ts). Only those two
  // keep one (src/lib/db/world-forge.ts nextEntry).
  company?: CompanyRow[];
  // How that faction or culture fights, one short text, absent while there
  // is none (src/lib/worldforge/company.ts COMPANY_TACTICS_MAX).
  tactics?: string;
  // How a side of theirs is led, as that people's default; absent while
  // nothing is said (company.ts companyLeadWaysSlot).
  leadWays?: LeadWays;
};

// A World entry's link to a playable record. The ref is the one the rest of
// the app already uses for that record: "homebrew:<id>" for the author's
// own, a content-pack slug for the rulebook's. Inside a workshop bundle
// only, a homebrew ref travels by name as "homebrew:@<kind>:<name>" and
// lands as the arrived copy's id (src/lib/db/world-forge-bundle.ts).
//
// A place also links to the prepared battle maps and encounters fought
// there (M4, a place's "Create battle map"): "map" names a prepared map's
// id and "encounter" a prepared encounter's, both rows of this same
// campaign or workshop, so a copy or a bundle moves them to the copies
// that travelled ("@map:#<n>" and "@encounter:#<n>" inside a bundle, by
// the row's place in the bundle's own list). Only a place takes them.
export const BINDING_KINDS = ["monster", "item", "map", "encounter"] as const;
export type BindingKind = (typeof BINDING_KINDS)[number];
export type Binding = { kind: BindingKind; ref: string };
export const PLACE_BINDING_KINDS = ["map", "encounter"] as const satisfies readonly BindingKind[];
export type PlaceBindingKind = (typeof PLACE_BINDING_KINDS)[number];
export const isPlaceBinding = (kind: BindingKind): kind is PlaceBindingKind => (PLACE_BINDING_KINDS as readonly string[]).includes(kind);
export const BINDINGS_MAX = 12;
const BINDING_REF = /^(?:homebrew:[\w-]{1,80}|homebrew:@(?:monster|item):[^:\r\n]{1,80}|[a-z0-9][a-z0-9-]{0,79})$/;
const PLACE_BINDING_REF = /^(?:[\w-]{1,80}|@(?:map|encounter):#\d{1,4})$/;

export function readBindings(value: unknown): Binding[] {
  const seen = new Set<string>();
  const out: Binding[] = [];
  for (const item of list(value, BINDINGS_MAX * 2)) {
    const raw = rec(item);
    const kind = oneOf(raw.kind, BINDING_KINDS, "monster");
    const ref = typeof raw.ref === "string" ? raw.ref.trim() : "";
    const shape = isPlaceBinding(kind) ? PLACE_BINDING_REF : BINDING_REF;
    if (raw.kind !== kind || !shape.test(ref) || (ref.startsWith("@") && ref.slice(1, ref.indexOf(":")) !== kind) || seen.has(`${kind}|${ref}`)) continue;
    seen.add(`${kind}|${ref}`);
    out.push({ kind, ref });
    if (out.length >= BINDINGS_MAX) break;
  }
  return out;
}

export const VERACITIES = ["known", "hidden", "believed"] as const;
export type Veracity = (typeof VERACITIES)[number];
// The picker's words are the dictionaries' (world.link.veracity.*); the
// editor passes its translator. The stored value stays the raw kind.
export const VERACITY_KEYS: Record<Veracity, string> = {
  known: "Common knowledge",
  hidden: "Hidden truth: real, but the world does not know",
  believed: "False belief: the world thinks so, but it is not true",
};

// The shape of a translator, as the pure sentence builders take it.
type T = (key: string, vars?: Record<string, string | number>) => string;

export function veracityLabel(t: T, veracity: Veracity): string {
  return t(VERACITY_KEYS[veracity] ?? "Common knowledge");
}

export type WorldLink = {
  id: string;
  from: string;
  to: string;
  label: string;
  veracity: Veracity;
  oneway: boolean;
  rank: string;
  // A link an import brought: which source link it is ("<source>:<id>"),
  // and how that link read when it was last imported (linkFingerprint), so a
  // second import of the same world updates what nobody changed here and
  // reports what both sides did (src/lib/db/world-link-merge.ts).
  importedFrom?: string;
  importedAs?: string;
  // The party has learned this tie, set by the GM at a table
  // (src/lib/worldforge/party-web.ts draws the web they know from it). It
  // says nothing of whether the tie is true: a hidden truth marked is one
  // they found out, a false belief marked is one they hold. Knowing both
  // ends is not knowing the tie, so it is never worked out from them. A
  // link nobody marked has no such field, so its row reads as it always has.
  partyKnows?: true;
  // Of the groups a group serves, the one it serves first: the one it sits
  // under in the Factions tree and takes its fighting style from
  // (src/lib/worldforge/group-ties.ts). And of someone's cultures, the first
  // (src/lib/worldforge/culture-ties.ts). On a "serves" or a "culture is"
  // link only, and absent unless its author marked it, so every other link
  // reads as it always has.
  first?: true;
  // A tie that has ended ("formerly serves"): the years it held and a short
  // note, each only when its author wrote it (src/lib/worldforge/
  // formerly.ts). On a link whose words are past only, and absent otherwise.
  past?: PastMark;
};

// What a link says, as one string: its ends, its label, whether it is true,
// one-way, and its rank. Whether the party knows it is not what it says: two
// links that differ only in that mark are the same link written twice, and a
// table's mark is no change for an import to weigh (world-link-merge.ts).
// "Served first" is part of what it says, and so are a past tie's years and
// note; each is written only when set, so the print of every link kept
// before the marks existed still matches.
export function linkFingerprint(link: Pick<WorldLink, "from" | "to" | "label" | "veracity" | "oneway" | "rank"> & { first?: true; past?: PastMark }): string {
  return [link.from, link.to, link.label.toLowerCase(), link.veracity, link.oneway ? "1" : "0", link.rank, ...(link.first ? ["first"] : []), ...pastPrint(link.past)].join("|");
}
export type Folder = { id: string; name: string; parentId: string };
export type Calendar = { id: string; name: string; abbrev: string; epochOffset: number; notes: string };
export type WorldEvent = {
  id: string;
  title: string;
  body: string;
  era: string;
  when: YearValue;
  refs: string[];
  canon: Canon;
  // The chapter of this campaign's story the event was kept from
  // (src/lib/worldforge/chapter-band.ts): the Timeline's chapter band reads
  // it, so a chapter is kept once. A chapter belongs to one campaign, so the
  // mark stays behind when the world is copied or bundled (withoutChapterMarks).
  fromChapter?: string;
};
export type Secret = {
  id: string;
  title: string;
  subject: string;
  notes: string;
  knownBy: string[];
  partyKnows: boolean;
  // Set by "Reveal to the party" at a table (audit WF-10): when the party was
  // told, and the lore entry ("lore:<id>") the players read it in. A secret
  // only marked learned has neither. A copy keeps them only while that entry
  // came along (remapDoc), and a file never carries them.
  revealedAt?: string;
  revealedAs?: string;
  // The player characters (sheet ids) the reveal was told to, while the rest
  // of the party has not learned it: the entry in `revealedAs` is then read
  // only by whoever plays them (src/lib/worldforge/secret-reach.ts). Absent
  // for a secret told to nobody, or to the whole party. A copy keeps it only
  // while that entry and those characters came along, and a file never
  // carries it.
  toldTo?: string[];
};
export type Stub = { id: string; name: string; note: string; source: "scan" | "manual" | "import"; status: "open" | "dismissed" };
export type XY = { x: number; y: number };
// `hidden` keeps a region off the party's Atlas when its map is shown to
// them (src/lib/worldforge/party-atlas.ts); absent, it shows.
export type Region = { id: string; name: string; points: XY[]; color: string; ref: string; notes: string; hidden?: true };

// What an Atlas map is to the table (audit finding WF-09). Every Atlas map
// is an illustrated, navigational picture; "region" says this one is laid
// over the campaign's playable Region map edge to edge, so its pins can
// place their places there (src/lib/worldforge/atlas-frame.ts). A campaign
// of several realms (issue 1352) has a Region map per realm, so a world
// has at most one such map per realm; `regionRealm` names which, and is
// absent for the home realm, which is what every map made before realms
// stood over. A prepared battle map is another thing again, with combat
// geometry of its own: no picture here ever supplies walls, terrain or
// light.
export const MAP_ROLES = ["atlas", "region"] as const;
export type MapRole = (typeof MAP_ROLES)[number];

// How the 0..1 positions of a map's pins and regions relate to its
// picture. `surface` is the width over height of the box they were placed
// in, `image` the picture's own (0 while nobody has measured it), and
// `fit` how the picture fills that box: "cover" crops it, "contain"
// letterboxes it. A map made in the workshop is placed on a 16:10 box with
// the picture cropped to fill it, which is what a map without a frame
// means; a map from a WorldForge file is placed on its picture itself.
export const MAP_FITS = ["cover", "contain"] as const;
export type MapFit = (typeof MAP_FITS)[number];
export type MapFrame = { surface: number; image: number; fit: MapFit };
export const ATLAS_SURFACE = 16 / 10;
export const DEFAULT_FRAME: MapFrame = { surface: ATLAS_SURFACE, image: 0, fit: "cover" };
// Widest and tallest a box or a picture may be, as width over height.
export const ASPECT_RANGE = { min: 0.1, max: 10 } as const;

// `role` and `frame` are absent while they are the plain defaults, so a map
// that never met the Region reads, hashes and merges as it always has.
// `party: "shown"` puts the map on the party's Atlas (the player
// projection, src/lib/worldforge/party-atlas.ts). Absent, it is the DM's
// alone: a map is shown only by the reviewed step (src/lib/db/party-atlas.ts),
// and the editor's saves may hide one but never show it.
export type AtlasMap = { id: string; name: string; image: string; parentPinId: string; regions: Region[]; role?: MapRole; regionRealm?: string; frame?: MapFrame; party?: "shown" };
// `regionLink` is the place ref this pin was bound for with "Place this
// location in the Region": while the pin still names that place and stands
// on the Region's map, the two move together. A binding is only ever made
// by that explicit step (src/lib/db/atlas-region.ts), never inferred.
// `hidden` keeps the pin off the party's Atlas, as for a region.
// `opensRealm` makes the pin a door to a realm's playable Region map (issue
// 1352): a realm id, or PIN_HOME_REALM for the home realm, whose own id is
// empty. The party's Atlas offers it only for a realm the table knows of
// (src/lib/worldforge/party-atlas.ts).
export type Pin = { id: string; mapId: string; x: number; y: number; name: string; ref: string; linkedMapId: string; notes: string; regionLink?: string; opensRealm?: string; hidden?: true };

// The home realm as a pin names it: its own id is "" (HOME_REALM,
// src/lib/realms/realm-logic.ts), which a field cannot hold and still be
// there.
export const PIN_HOME_REALM = "home";

// The realm whose Region map a pin opens, or null for none.
export function pinOpensRealm(pin: Pick<Pin, "opensRealm">): string | null {
  if (!pin.opensRealm) return null;
  return pin.opensRealm === PIN_HOME_REALM ? "" : pin.opensRealm;
}

// The value a pin keeps to open a realm's Region map.
export function opensRealmValue(realmId: string): string {
  return realmId || PIN_HOME_REALM;
}

// Where an imported row or entry came from ("<source>|<slice>|<id there>")
// and how each of its values read: "<source reading>.<local reading>" as of
// the import that last settled it (src/lib/worldforge/import-merge.ts).
//
// `kept`, on an entry's origin only: each value a reimport found changed on
// both sides and left as this campaign has it, with the import's version
// beside it, until the author chooses (src/lib/worldforge/import-kept.ts).
// `taken` once the author took the import's version, with `mine`, the
// version it replaced, so it can be restored, and `reading`, the value's
// reading in `at` as the clash left it, put back with it. `landed` says the
// import's version did not fit here: "partly" taken as far as the entry
// could hold it, "not" written at all. The DM's alone: the document is read
// only by the world routes, which answer story authority.
export type KeptValue = { theirs: unknown; mine?: unknown; taken?: true; reading?: string; landed?: "partly" | "not" };
// The entry form's own values a reimport records (import-kept.ts); type
// fields are recorded too, each as "fields.<id>".
export const KEPT_KEYS = ["name", "tagline", "text", "article", "aliases", "tags", "typeId", "folderId", "canon", "hiddenTruth", "notes", "bindings", "say", "company", "tactics", "leadWays"] as const;
export type Origin = { from: string; at: Record<string, string>; kept?: Record<string, KeptValue> };

export type WorldDoc = {
  // 2 once the world has had the plain lore category types offered
  // (withCategoryTypes), 3 once it has a type for gods on the faction shelf
  // (withGodType); a document kept before either reads as 1.
  version: 1 | 2 | 3;
  types: WorldType[];
  entries: Record<string, Entry>;
  links: WorldLink[];
  folders: Folder[];
  calendars: Calendar[];
  events: WorldEvent[];
  secrets: Secret[];
  stubs: Stub[];
  maps: AtlasMap[];
  pins: Pin[];
  // World Health findings the author chose to leave (silence.ts).
  silences: Silence[];
  // Keyed "<slice>/<id>", or "entries/<ref>". Absent until an import.
  origins?: Record<string, Origin>;
};

export const SLICES = ["types", "entries", "links", "folders", "calendars", "events", "secrets", "stubs", "maps", "pins", "silences"] as const;
export type Slice = (typeof SLICES)[number];

export const LIMITS = {
  types: 40,
  fieldsPerType: 30,
  options: 30,
  entries: 4_000,
  links: 8_000,
  folders: 300,
  calendars: 20,
  events: 2_000,
  secrets: 600,
  stubs: 1_000,
  maps: 100,
  pins: 3_000,
  // Findings left alone. Each is forgotten once its finding is gone, so
  // this is only ever reached by leaving that many findings standing.
  silences: 2_000,
  regions: 100,
  points: 200,
  refs: 40,
  // The characters one secret is told to: a lore entry's own cap on named
  // readers (src/lib/dm/world-lore-logic.ts LORE_AUDIENCE_MAX).
  toldTo: 12,
  name: 120,
  // The article holds what a lore entry's own body does
  // (src/lib/dm/world-lore-logic.ts LORE_BODY_MAX), so a long entry makes
  // the round trip through a WorldForge file whole.
  article: 20_000,
  note: 4_000,
} as const;

// Link words WorldForge offers. The family four and the chain-of-command four
// build the family tree and the chart; "member of" carries a rank. Who
// heads a thing is said from either end: a person "leads" a faction or
// "rules" a realm, and the faction's or the realm's own page says "led by"
// or "ruled by". "culture is" names a culture someone is of (culture-ties.ts)
// and "homeland is" the land a Cast member is from (world/subject-logic.ts).
// "allied with" and "enemy of" between two groups are how they stand
// (world/standing-logic.ts), and "outlawed in" and "welcome in" say where a
// group is outside the law or within it (world/outlaw-logic.ts).
export const LINK_LABELS = [
  "allied with", "enemy of", "friend of", "rival of", "loves", "fears", "serves", "mentor of",
  "member of", "leads", "led by", "rules", "ruled by", "outlawed in", "welcome in", "lives in", "located in", "culture is", "homeland is", "worships", "guards", "seeks", "created", "destroyed",
  "parent of", "child of", "spouse of", "sibling of", "descended from",
  "superior of", "reports to", "liege of", "vassal of",
] as const;

// How a link reads from its other end, for the words that have a mirror:
// Irene "parent of" Ashley is Ashley "child of" Irene. An entry's page lists
// such a link with its own (issue 1267), where it read as a sentence about
// the entry under them, away from the links the entry has.
export const LINK_MIRRORS: Readonly<Record<string, string>> = {
  "parent of": "child of",
  "child of": "parent of",
  "spouse of": "spouse of",
  "sibling of": "sibling of",
  "superior of": "reports to",
  "reports to": "superior of",
  "liege of": "vassal of",
  "vassal of": "liege of",
  leads: "led by",
  "led by": "leads",
  rules: "ruled by",
  "ruled by": "rules",
  "allied with": "allied with",
  "enemy of": "enemy of",
  "friend of": "friend of",
  "rival of": "rival of",
};

export const TYPE_COLORS = ["#c44444", "#3d9e9e", "#c9a84c", "#a090e0", "#d08a3c", "#5d9b8a", "#b8608a", "#7a6e54", "#8a9bb8", "#7da868"];

const ALIGNMENTS = ["lawful good", "neutral good", "chaotic good", "lawful neutral", "neutral", "chaotic neutral", "lawful evil", "neutral evil", "chaotic evil"];

// A plain lore type for each lore category no default type files under
// without fields of its own, named as the World Lore and Lore panel name
// the category (issue 1267). Lore written there (and the DM's) carries a
// category and no type, and read as Other in the wiki whatever its
// category was. Artifact files under magic, but a lore entry about how magic
// works is no artifact (audit WF-08).
const CATEGORY_TYPES: WorldType[] = [
  { id: "t_geography", name: "Geography", color: "#7da868", shelf: "lore", loreCategory: "geography", fields: [] },
  { id: "t_lore_factions", name: "Factions", color: "#b8608a", shelf: "lore", loreCategory: "factions", fields: [] },
  { id: "t_history", name: "History", color: "#8a9bb8", shelf: "lore", loreCategory: "history", fields: [] },
  { id: "t_magic", name: "Magic", color: "#7f8fd8", shelf: "lore", loreCategory: "magic", fields: [] },
  { id: "t_religion", name: "Religion", color: "#c27c6a", shelf: "lore", loreCategory: "religion", fields: [] },
];

// The default Location type's free-text field on how a place is ruled ("a
// council of five", "by right of conquest"): the author's own words, shown
// and told as they are, and read by no rule of the game. Until a place could
// name its ruler it was labelled "Ruled by"; that label now belongs to the
// tie the game reads (a "ruled by" link to a faction, or the kingdom painted
// under the place: src/lib/world/ruler-logic.ts), so the field is "How it is
// ruled". A world kept before the change still stores the old label: it is
// read as the new one (readType), the id and every entry's text as they
// were. A label its author changed is theirs and is left alone.
export const RULE_FIELD_ID = "f_ruler";
export const RULE_FIELD_NAME = "How it is ruled";
const RULE_FIELD_NAME_BEFORE = "Ruled by";

const field = (id: string, name: string, kind: FieldKind, extra: Partial<FieldDef> = {}): FieldDef => ({
  id, name, kind, options: [], authorOnly: false, role: "", ...extra,
});
const deityFields = () => [field("f_domains", "Domains", "text"), field("f_alignment", "Alignment", "select", { options: ALIGNMENTS })];

// The type a world's gods read as. One of its own rather than the lore type
// below under a new shelf: a world, a bundle or a file from before it may
// still hold lore entries of that one, and an entry never changes shelf by
// being opened.
export const GOD_TYPE_ID = "t_god";
export const godType = (): WorldType => ({ id: GOD_TYPE_ID, name: "Deity", color: "#d08a3c", shelf: "faction", loreCategory: "religion", fields: deityFields(), god: true });

// The Deity every world had on its lore shelf until gods had a type of their
// own: the same god was written there and again in Factions.
export const LORE_DEITY_ID = "t_deity";
export const loreDeityType = (): WorldType => ({ id: LORE_DEITY_ID, name: "Deity", color: "#d08a3c", shelf: "lore", loreCategory: "religion", fields: deityFields() });

const GOD_NAMES = new Set(["deity", "deities", "god", "gods"]);
// Whether a lore entry of this type may be about a god, which is what offers
// "Make this a god characters can worship": the lore type above, and one an
// author named or fielded like it.
export const isLoreDeity = (type: Pick<WorldType, "id" | "name" | "shelf">): boolean =>
  type.shelf === "lore" && (type.id === LORE_DEITY_ID || GOD_NAMES.has(textKey(type.name)));

// The types a new world starts with: WorldForge's five, the two a fantasy
// table reaches for first, and a plain one for each lore category.
export function defaultTypes(): WorldType[] {
  return [
    { id: "t_character", name: "Character", color: "#c44444", shelf: "npc", loreCategory: "other", fields: [field("f_born", "Born", "year", { role: "birth" }), field("f_died", "Died", "year", { role: "death" }), field("f_species", "Species", "text")] },
    { id: "t_location", name: "Location", color: "#3d9e9e", shelf: "location", loreCategory: "geography", fields: [field("f_population", "Population", "number"), field(RULE_FIELD_ID, RULE_FIELD_NAME, "text")] },
    { id: "t_faction", name: "Faction", color: "#c9a84c", shelf: "faction", loreCategory: "factions", fields: [field("f_founded", "Founded", "year"), field("f_seat", "Seat of power", "text")] },
    godType(),
    { id: "t_artifact", name: "Artifact", color: "#a090e0", shelf: "lore", loreCategory: "magic", fields: [field("f_maker", "Made by", "text")] },
    { id: "t_culture", name: "Culture", color: "#5d9b8a", shelf: "lore", loreCategory: "culture", fields: [] },
    ...CATEGORY_TYPES.map((type) => ({ ...type, fields: [] })),
    { id: "t_other", name: "Other", color: "#7a6e54", shelf: "lore", loreCategory: "other", fields: [] },
  ];
}

// A world kept before the plain category types (document version 1) gets
// them once, before its Other, unless it already has a plain type for that
// category or a type of that name. Version 2 marks it done, so a type the
// author removes afterwards stays removed.
function withCategoryTypes(types: WorldType[]): WorldType[] {
  const named = new Set(types.map((type) => textKey(type.name)));
  const missing = CATEGORY_TYPES.filter(
    (plain) =>
      !types.some((type) => type.id === plain.id) &&
      !named.has(textKey(plain.name)) &&
      !types.some((type) => type.shelf === "lore" && type.loreCategory === plain.loreCategory && !type.fields.length),
  ).map((type) => ({ ...type, fields: [] }));
  if (!missing.length || types.length + missing.length > LIMITS.types) return types;
  const at = types.findIndex((type) => type.shelf === "lore" && type.loreCategory === "other");
  return at < 0 ? [...types, ...missing] : [...types.slice(0, at), ...missing, ...types.slice(at)];
}

// A world kept before gods had a type (version 2 or older) gets it once,
// after its other faction types. The old lore Deity makes way only while
// nothing in the world uses it and nobody changed it; an entry of it stays
// the lore it is until its author says otherwise (a lore god may be a
// secret).
function withGodType(types: WorldType[], entries: Record<string, Entry>): WorldType[] {
  if (types.some((type) => type.god)) return types;
  const used = Object.entries(entries).some(([key, entry]) => entry.typeId === LORE_DEITY_ID && key.startsWith("lore:"));
  const stock = JSON.stringify(loreDeityType());
  const kept = used ? types : types.filter((type) => type.id !== LORE_DEITY_ID || JSON.stringify(type) !== stock);
  if (kept.length >= LIMITS.types) return types;
  const at = kept.findLastIndex((type) => type.shelf === "faction") + 1;
  return settleGodName([...kept.slice(0, at), godType(), ...kept.slice(at)]);
}

// Two types called Deity, one a god and one lore, could not be told apart in
// a list, so the one the app made is called God beside an author's.
export function settleGodName(types: WorldType[]): WorldType[] {
  const taken = new Set(types.filter((type) => type.id !== GOD_TYPE_ID).map((type) => textKey(type.name)));
  return types.map((type) => (type.id === GOD_TYPE_ID && type.name === "Deity" && taken.has(textKey("Deity")) && !taken.has(textKey("God")) ? { ...type, name: "God" } : type));
}

export function emptyDoc(): WorldDoc {
  return { version: 3, types: defaultTypes(), entries: {}, links: [], folders: [], calendars: [], events: [], secrets: [], stubs: [], maps: [], pins: [], silences: [] };
}

// ---- refs ----

export function refOf(shelf: Shelf, id: string): string {
  return `${shelf}:${id}`;
}

export function parseRef(ref: unknown): { shelf: Shelf; id: string } | null {
  if (typeof ref !== "string") return null;
  const at = ref.indexOf(":");
  const shelf = ref.slice(0, at) as Shelf;
  const id = ref.slice(at + 1);
  return at > 0 && SHELVES.includes(shelf) && id && id.length <= 80 ? { shelf, id } : null;
}

// randomUUID is missing outside secure contexts (a LAN address over plain
// http), where the browser still mints ids for new links and events.
export function newId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.().replace(/-/g, "") ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  return `${prefix}_${random.slice(0, 16)}`;
}

// ---- floors ----

type Raw = Record<string, unknown>;
const rec = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {});
const list = (value: unknown, max: number): unknown[] => (Array.isArray(value) ? value.slice(0, max) : []);
const str = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : typeof value === "number" && Number.isFinite(value) ? String(value).slice(0, max) : "");
const num = (value: unknown, fallback = 0) => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
};
const unit = (value: unknown) => Math.min(1, Math.max(0, num(value, 0.5)));
const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T => (options.includes(value as T) ? (value as T) : fallback);
const idOf = (value: unknown) => str(value, 80).replace(/[^\w:.-]/g, "");
const ref = (value: unknown) => (parseRef(value) ? (value as string) : "");
const readRevealedAt = (value: unknown) => (typeof value === "string" && value.length <= 40 && Number.isFinite(Date.parse(value)) ? value : "");
const readToldTo = (value: unknown) => [...new Set(list(value, LIMITS.toldTo).map(idOf).filter(Boolean))];
const color = (value: unknown, fallback = "#7a6e54") => (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback);
const uniqueById = <T extends { id: string }>(rows: T[]): T[] => {
  const seen = new Set<string>();
  return rows.filter((row) => row.id && !seen.has(row.id) && seen.add(row.id));
};
// An uploaded picture by path; anything else (a data URL, a remote address,
// a path that climbs) is not kept.
const uploadedPath = (value: unknown) => {
  const path = str(value, 300);
  return /^\/uploads\/[\w./-]+$/.test(path) && !path.includes("..") ? path : "";
};
const strings = (value: unknown, max: number, each: number) =>
  [...new Set(list(value, max).map((item) => str(item, each)).filter(Boolean))];

const aspect = (value: unknown) => {
  const n = num(value, 0);
  return n >= ASPECT_RANGE.min && n <= ASPECT_RANGE.max ? Math.round(n * 10_000) / 10_000 : 0;
};

export function readFrame(value: unknown): MapFrame | undefined {
  const raw = rec(value);
  const surface = aspect(raw.surface);
  if (!surface) return undefined;
  const frame: MapFrame = { surface, image: aspect(raw.image), fit: oneOf(raw.fit, MAP_FITS, "cover") };
  return frame.surface === DEFAULT_FRAME.surface && frame.image === DEFAULT_FRAME.image && frame.fit === DEFAULT_FRAME.fit ? undefined : frame;
}

export function readYear(value: unknown): YearValue {
  const raw = rec(value);
  const yearNum = raw.yearNum === "" || raw.yearNum === undefined || raw.yearNum === null ? null : num(raw.yearNum, NaN);
  return { calendarId: idOf(raw.calendarId), yearNum: yearNum === null || Number.isNaN(yearNum) ? null : Math.round(yearNum), year: str(raw.year, 40) };
}

function readField(value: unknown): FieldDef | null {
  const raw = rec(value);
  const id = idOf(raw.id);
  const name = str(raw.name, 60);
  if (!id || !name) return null;
  const kind = oneOf(raw.kind, FIELD_KINDS, "text");
  return {
    id,
    name,
    kind,
    options: kind === "select" ? strings(raw.options, LIMITS.options, 60) : [],
    authorOnly: raw.authorOnly === true,
    role: kind === "year" ? oneOf(raw.role, ["", "birth", "death"] as const, "") : "",
  };
}

function readType(value: unknown): WorldType | null {
  const raw = rec(value);
  const id = idOf(raw.id);
  const name = str(raw.name, 40);
  if (!id || !name) return null;
  const shelf = oneOf(raw.shelf, SHELVES, "lore");
  return {
    id,
    name,
    color: color(raw.color),
    shelf,
    loreCategory: oneOf(raw.loreCategory, LORE_CATEGORIES, "other"),
    fields: uniqueById(list(raw.fields, LIMITS.fieldsPerType).map(readField).filter((f): f is FieldDef => f !== null)).map((def) =>
      shelf === "location" && def.id === RULE_FIELD_ID && def.name === RULE_FIELD_NAME_BEFORE ? { ...def, name: RULE_FIELD_NAME } : def,
    ),
    ...(shelf === "faction" && raw.god === true ? { god: true as const } : {}),
    ...(shelf === "faction" && raw.god !== true && normalizeReach(raw.reach) ? { reach: normalizeReach(raw.reach) as Exclude<FactionReach, ""> } : {}),
  };
}

function readFieldValue(value: unknown): FieldValue | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return value.trim() ? value.trim().slice(0, 400) : null;
  const raw = rec(value);
  return "calendarId" in raw || "yearNum" in raw || "year" in raw ? readYear(raw) : null;
}

const ENTRY_FIELDS_MAX = 60;

export function readEntry(value: unknown): Entry {
  const raw = rec(value);
  const fields: Record<string, FieldValue> = {};
  for (const [key, field] of Object.entries(rec(raw.fields)).slice(0, ENTRY_FIELDS_MAX)) {
    const id = idOf(key);
    const read = readFieldValue(field);
    if (id && read !== null) fields[id] = read;
  }
  return {
    typeId: idOf(raw.typeId),
    folderId: idOf(raw.folderId),
    canon: oneOf(raw.canon, CANON_STATES, "canon"),
    article: str(raw.article, LIMITS.article),
    hiddenTruth: str(raw.hiddenTruth, LIMITS.note),
    notes: str(raw.notes, LIMITS.note),
    fields,
    aliases: strings(raw.aliases, 12, 80),
    tags: strings(raw.tags, 8, 40),
    image: uploadedPath(raw.image),
    wfId: str(raw.wfId, 80),
    bindings: readBindings(raw.bindings),
    ...saySlot(raw.say),
    ...companySlot(raw.company),
    ...companyTacticsSlot(raw.tactics),
    ...companyLeadWaysSlot(raw.leadWays),
  };
}

// The link words of which one may be marked first: the groups a group
// serves (group-ties.ts SERVES) and someone's cultures (culture-ties.ts
// CULTURE_IS). Said here, under both, because both read this file.
const FIRST_WORDS: readonly string[] = ["serves", "culture is"];

export function readLink(value: unknown): WorldLink | null {
  const raw = rec(value);
  const from = ref(raw.from);
  const to = ref(raw.to);
  if (!from || !to || from === to) return null;
  const label = str(raw.label, 60) || "linked to";
  return {
    id: idOf(raw.id) || newId("l"),
    from,
    to,
    label,
    veracity: oneOf(raw.veracity, VERACITIES, "known"),
    oneway: raw.oneway === true,
    rank: liveWords(label) === "member of" ? str(raw.rank, 60) : "",
    ...(str(raw.importedFrom, 160) ? { importedFrom: str(raw.importedFrom, 160) } : {}),
    ...(str(raw.importedAs, 600) ? { importedAs: str(raw.importedAs, 600) } : {}),
    ...(raw.partyKnows === true ? { partyKnows: true as const } : {}),
    ...(raw.first === true && FIRST_WORDS.includes(textKey(label)) ? { first: true as const } : {}),
    ...pastSlot(raw.past, label),
  };
}

// A link as it leaves its table: what the party there has learned is that
// table's play, and another party has learned nothing yet.
export function withoutPartyMark(link: WorldLink): WorldLink {
  if (!link.partyKnows) return link;
  const copy = { ...link };
  delete copy.partyKnows;
  return copy;
}

const readers: { [K in Exclude<Slice, "entries" | "types">]: (value: unknown) => WorldDoc[K][number] | null } = {
  links: readLink,
  folders: (value) => {
    const raw = rec(value);
    const id = idOf(raw.id);
    const name = str(raw.name, 60);
    return id && name ? { id, name, parentId: idOf(raw.parentId) } : null;
  },
  calendars: (value) => {
    const raw = rec(value);
    const id = idOf(raw.id);
    const name = str(raw.name, 80);
    return id && name ? { id, name, abbrev: str(raw.abbrev, 12), epochOffset: Math.round(num(raw.epochOffset)), notes: str(raw.notes, 400) } : null;
  },
  events: (value) => {
    const raw = rec(value);
    const title = str(raw.title, LIMITS.name);
    return title
      ? {
          id: idOf(raw.id) || newId("ev"),
          title,
          body: str(raw.body, LIMITS.note),
          era: str(raw.era, 60),
          when: readYear(raw.when),
          refs: [...new Set(list(raw.refs, LIMITS.refs).map(ref).filter(Boolean))],
          canon: oneOf(raw.canon, CANON_STATES, "canon"),
          // An event written by hand has no such field, so its row reads
          // as it always has.
          ...(idOf(raw.fromChapter) ? { fromChapter: idOf(raw.fromChapter) } : {}),
        }
      : null;
  },
  secrets: (value) => {
    const raw = rec(value);
    const title = str(raw.title, LIMITS.name);
    return title
      ? {
          id: idOf(raw.id) || newId("sec"),
          title,
          subject: ref(raw.subject),
          notes: str(raw.notes, LIMITS.note),
          knownBy: [...new Set(list(raw.knownBy, LIMITS.refs).map(ref).filter(Boolean))],
          partyKnows: raw.partyKnows === true,
          // The reveal's record, kept only when whole: a time that reads as
          // one, and the entry it went to. A secret never revealed has
          // neither field, so its row reads as it always has.
          ...(readRevealedAt(raw.revealedAt) ? { revealedAt: readRevealedAt(raw.revealedAt) } : {}),
          ...(ref(raw.revealedAs) ? { revealedAs: ref(raw.revealedAs) } : {}),
          // Told to some characters only where there is an entry they read
          // it in; without one nobody was told anything.
          ...(ref(raw.revealedAs) && readToldTo(raw.toldTo).length ? { toldTo: readToldTo(raw.toldTo) } : {}),
        }
      : null;
  },
  stubs: (value) => {
    const raw = rec(value);
    const name = str(raw.name, LIMITS.name);
    return name
      ? { id: idOf(raw.id) || newId("stub"), name, note: str(raw.note, 400), source: oneOf(raw.source, ["scan", "manual", "import"] as const, "manual"), status: oneOf(raw.status, ["open", "dismissed"] as const, "open") }
      : null;
  },
  maps: (value) => {
    const raw = rec(value);
    const id = idOf(raw.id);
    const name = str(raw.name, 80);
    if (!id || !name) return null;
    const frame = readFrame(raw.frame);
    return {
      id,
      name,
      image: uploadedPath(raw.image),
      parentPinId: idOf(raw.parentPinId),
      // The realm is read only beside the role: a map over no Region is
      // over no realm's either.
      ...(raw.role === "region" ? { role: "region" as const, ...(idOf(raw.regionRealm) ? { regionRealm: idOf(raw.regionRealm) } : {}) } : {}),
      ...(frame ? { frame } : {}),
      ...(raw.party === "shown" ? { party: "shown" as const } : {}),
      regions: uniqueById(
        list(raw.regions, LIMITS.regions).flatMap((item) => {
          const region = rec(item);
          const points = list(region.points, LIMITS.points).map((point) => ({ x: unit(rec(point).x), y: unit(rec(point).y) }));
          const regionName = str(region.name, 80);
          return regionName && points.length >= 3
            ? [{ id: idOf(region.id) || newId("rg"), name: regionName, points, color: color(region.color, "#c9a84c"), ref: ref(region.ref), notes: str(region.notes, 400), ...(region.hidden === true ? { hidden: true as const } : {}) }]
            : [];
        }),
      ),
    };
  },
  pins: (value) => {
    const raw = rec(value);
    const id = idOf(raw.id);
    const mapId = idOf(raw.mapId);
    if (!id || !mapId) return null;
    const opensRealm = idOf(raw.opensRealm).slice(0, 40);
    const pin: Pin = { id, mapId, x: unit(raw.x), y: unit(raw.y), name: str(raw.name, 80), ref: ref(raw.ref), linkedMapId: idOf(raw.linkedMapId), notes: str(raw.notes, 400), ...(opensRealm ? { opensRealm } : {}), ...(raw.hidden === true ? { hidden: true as const } : {}) };
    // Bound for a place, and only for the place the pin still names.
    const link = ref(raw.regionLink);
    return link && link === pin.ref && parseRef(link)?.shelf === "location" ? { ...pin, regionLink: link } : pin;
  },
  // Kept only when whole: a ref that names no entry drops the silence
  // rather than leaving one about fewer entries than its kind names.
  silences: (value) => {
    const raw = rec(value);
    return Array.isArray(raw.refs) ? silenceOf(raw.kind, list(raw.refs, SILENCE_REFS_MAX + 1).map(ref), idOf(raw.row)) : null;
  },
};

// One slice, read to its shape and caps.
export function readSlice<K extends Slice>(slice: K, value: unknown): WorldDoc[K] {
  if (slice === "types") {
    const types = uniqueById(list(value, LIMITS.types).map(readType).filter((t): t is WorldType => t !== null));
    return (types.length ? types : defaultTypes()) as WorldDoc[K];
  }
  if (slice === "entries") {
    const entries: Record<string, Entry> = {};
    for (const [key, entry] of Object.entries(rec(value)).slice(0, LIMITS.entries)) {
      if (parseRef(key)) entries[key] = readEntry(entry);
    }
    return entries as WorldDoc[K];
  }
  const read = readers[slice as Exclude<Slice, "entries" | "types">] as (value: unknown) => { id: string } | null;
  const rows = uniqueById(list(value, LIMITS[slice as Exclude<Slice, "entries" | "types">]).map((item) => read(item)).filter((row): row is { id: string } => row !== null));
  if (slice === "maps") {
    // One map stands over each realm's Region at a time: the first that
    // says so. A map with no realm stands over the home realm's.
    const taken = new Set<string>();
    return (rows as AtlasMap[]).map((atlas) => {
      if (atlas.role !== "region") return atlas;
      const realm = atlas.regionRealm ?? "";
      if (taken.has(realm)) return withoutRole(atlas);
      taken.add(realm);
      return atlas;
    }) as unknown as WorldDoc[K];
  }
  return rows as unknown as WorldDoc[K];
}

function withoutRole(atlas: AtlasMap): AtlasMap {
  return without(atlas, "role", "regionRealm");
}

// A map or pin with its Region fields taken off (role and the realm it
// stood over, frame, regionLink).
export function without<T extends AtlasMap | Pin>(row: T, ...keys: Array<"role" | "regionRealm" | "frame" | "regionLink">): T {
  const copy: Record<string, unknown> = { ...row };
  for (const key of keys) delete copy[key];
  return copy as T;
}

const ORIGINS_MAX = 20_000;

export function readOrigins(value: unknown): Record<string, Origin> {
  const origins: Record<string, Origin> = {};
  for (const [key, item] of Object.entries(rec(value)).slice(0, ORIGINS_MAX)) {
    const raw = rec(item);
    const from = str(raw.from, 300);
    if (!from || key.length > 120) continue;
    const at: Record<string, string> = {};
    for (const [name, reading] of Object.entries(rec(raw.at)).slice(0, 80)) {
      if (typeof reading === "string" && reading.length <= 40 && name.length <= 100) at[name] = reading;
    }
    const kept = readKept(raw.kept);
    origins[key] = kept ? { from, at, kept } : { from, at };
  }
  return origins;
}

// A kept value is a value an entry holds, as a reimport wrote it: an
// article, a list, a year, or null for one the import cleared. Every value
// an entry can hold fits: a text up to an article's own cap, a list or a
// year up to that length as JSON. One that would not is dropped rather than
// cut, so what the author takes is the import's whole. As many as one merge
// can record: the form's own values, and each type field of either side.
const KEPT_MAX = KEPT_KEYS.length + 2 * ENTRY_FIELDS_MAX;
const KEPT_CHARS = LIMITS.article;
const fits = (value: unknown) =>
  value === undefined || value === null || (typeof value === "string" ? value.length <= LIMITS.article : (JSON.stringify(value) ?? "").length <= KEPT_CHARS);
function readKept(value: unknown): Record<string, KeptValue> | undefined {
  const kept: Record<string, KeptValue> = {};
  for (const [name, item] of Object.entries(rec(value)).slice(0, KEPT_MAX)) {
    const raw = rec(item);
    if (name.length > 100 || !("theirs" in raw) || !fits(raw.theirs) || !fits(raw.mine)) continue;
    const theirs = raw.theirs ?? null;
    if (raw.taken === true) {
      kept[name] = {
        theirs,
        mine: raw.mine,
        taken: true,
        ...(typeof raw.reading === "string" && raw.reading.length <= 40 ? { reading: raw.reading } : {}),
        ...(raw.landed === "partly" ? { landed: "partly" as const } : {}),
      };
    } else kept[name] = raw.landed === "not" ? { theirs, landed: "not" } : { theirs };
  }
  return Object.keys(kept).length ? kept : undefined;
}

export function readDoc(value: unknown): WorldDoc {
  const raw = rec(value);
  const doc = emptyDoc();
  for (const slice of SLICES) {
    if (raw[slice] !== undefined) {
      (doc as Record<Slice, unknown>)[slice] = readSlice(slice, raw[slice]);
    }
  }
  if (raw.origins !== undefined) doc.origins = readOrigins(raw.origins);
  if (raw.types !== undefined && raw.version !== 3) {
    if (raw.version !== 2) doc.types = withCategoryTypes(doc.types);
    doc.types = withGodType(doc.types, doc.entries);
  }
  return doc;
}

// The type an entry reads as: its own, else its shelf's plainest. The lore
// shelf keeps several types, and an untyped lore entry (one made in the Lore
// tool and never typed in WorldForge) used to read as the first of them,
// Artifact, which says an item exists where none does (audit WF-08). It
// reads as the shelf's "other" type, when the world still has one.
//
// A lore entry's `category` is its row's, the one the DM files it under and
// the World Lore and Lore panel set (issue 1267). An entry with no type of
// its own reads as the world's plain type for that category, one with no
// fields: never Artifact or Deity, which say a thing or a god exists (WF-08);
// with no plain type it reads as Other. So does one whose type files under
// another category: the row changed after the type was given (the Lore
// panel), or the entry was only ever filed under the plainest type when an
// edit in the wiki saved it.
export function typeFor(doc: Pick<WorldDoc, "types">, shelf: Shelf, typeId: string, category?: LoreCategory): WorldType {
  const plainest = (types: WorldType[]) =>
    types.find((type) => type.shelf === shelf && !type.god && (shelf !== "lore" || type.loreCategory === "other")) ?? types.find((type) => type.shelf === shelf);
  const own = doc.types.find((type) => type.id === typeId && type.shelf === shelf);
  if (shelf === "lore" && category && own?.loreCategory !== category) {
    return doc.types.find((type) => type.shelf === "lore" && type.loreCategory === category && !type.fields.length) ?? plainest(doc.types) ?? plainest(defaultTypes())!;
  }
  return own ?? plainest(doc.types) ?? plainest(defaultTypes())!;
}

// The type a faction row reads as. Its row says whether it is a god
// (Factions, an import and the authoring tools all write it there), so an
// entry whose type says otherwise reads as the world's first type that
// agrees. A god made before gods had a type keeps its own while a field of
// that type is filled in, or what its author wrote there would leave the
// page.
export function factionTypeFor(doc: Pick<WorldDoc, "types">, entry: Pick<Entry, "typeId" | "fields">, deity: boolean): WorldType {
  const own = doc.types.find((type) => type.id === entry.typeId && type.shelf === "faction");
  if (own && Boolean(own.god) === deity) return own;
  if (own && deity && own.fields.some((def) => entry.fields[def.id] !== undefined)) return own;
  return doc.types.find((type) => type.shelf === "faction" && Boolean(type.god) === deity) ?? typeFor(doc, "faction", "");
}

// Every ref in the document rewritten through `map`; a ref that maps to
// nothing is dropped along with whatever only it held up (a link, a pin's
// binding, a knower). For copies into a campaign and bundles out of one.
// `character` does the same for the player characters a secret was told to
// (Secret.toldTo). They are a table's own, so a copy that names none drops
// them, and with them the record of that telling: at another table nobody
// has been told yet.
export function remapDoc(doc: WorldDoc, map: (ref: string) => string | null, character: (id: string) => string | null = () => null): WorldDoc {
  const one = (value: string) => (value ? map(value) ?? "" : "");
  const many = (values: string[]) => [...new Set(values.map(one).filter(Boolean))];
  const entries: Record<string, Entry> = {};
  for (const [key, entry] of Object.entries(doc.entries)) {
    const moved = map(key);
    if (moved) entries[moved] = entry;
  }
  return {
    ...doc,
    entries,
    links: doc.links.flatMap((link) => {
      const from = one(link.from);
      const to = one(link.to);
      return from && to ? [{ ...link, from, to }] : [];
    }),
    events: doc.events.map((event) => ({ ...event, refs: many(event.refs) })),
    secrets: doc.secrets.map((secret) => {
      const { revealedAs, revealedAt, toldTo, ...rest } = secret;
      const told = revealedAs ? one(revealedAs) : "";
      const moved = { ...rest, subject: one(secret.subject), knownBy: many(secret.knownBy) };
      const characters = told ? [...new Set((toldTo ?? []).map(character).filter((id): id is string => Boolean(id)))] : [];
      // At its own table the list stays while the party knows the secret:
      // that switch may be turned back, and those characters still know it.
      if (characters.length) return { ...moved, ...(revealedAt ? { revealedAt } : {}), revealedAs: told, toldTo: characters };
      if (toldTo?.length && !secret.partyKnows) return moved;
      return { ...moved, ...(revealedAt ? { revealedAt } : {}), ...(told ? { revealedAs: told } : {}) };
    }),
    maps: doc.maps.map((atlas) => ({ ...atlas, regions: atlas.regions.map((region) => ({ ...region, ref: one(region.ref) })) })),
    pins: doc.pins.map((pin) => {
      const moved = { ...without(pin, "regionLink"), ref: one(pin.ref) };
      const link = pin.regionLink ? one(pin.regionLink) : "";
      return link && link === moved.ref ? { ...moved, regionLink: link } : moved;
    }),
    silences: moveSilences(doc.silences, map),
  };
}

// A world on its way out of its campaign (a copy into another, a bundle),
// without the marks of that campaign's own play: the chapters its events
// were kept from, and the links its party has learned.
export function withoutTableMarks(doc: WorldDoc): WorldDoc {
  const plain = withoutChapterMarks(doc);
  return plain.links.some((link) => link.partyKnows) ? { ...plain, links: plain.links.map(withoutPartyMark) } : plain;
}

// A world on its way out of its campaign (a copy into another, a bundle):
// which chapter an event was kept from names a chapter of the campaign it
// leaves, and says nothing where it lands.
export function withoutChapterMarks(doc: WorldDoc): WorldDoc {
  if (!doc.events.some((event) => event.fromChapter)) return doc;
  return {
    ...doc,
    events: doc.events.map((event) => {
      const copy = { ...event };
      delete copy.fromChapter;
      return copy;
    }),
  };
}

// Drops whatever points at a record that is gone: an entry's overlay, the
// links on either side, a pin's binding. Records deleted in the Cast or the
// Lore panel leave their WorldForge half behind until the next save.
export function pruneDoc(doc: WorldDoc, live: Set<string>): WorldDoc {
  return remapDoc(doc, (value) => (live.has(value) ? value : null), (id) => id);
}
