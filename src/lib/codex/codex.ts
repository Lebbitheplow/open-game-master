import { toldNewsLine } from "@/lib/world/news-told-logic";
import { getDatabase, parseJson } from "@/lib/db/core";
import { codexMarks, latestRename, markKey, type CodexRename } from "@/lib/db/codex";
import { listFactsVisibleTo } from "@/lib/db/facts";
import { listLocations, type CampaignLocation } from "@/lib/db/locations";
import { listLoreEntries } from "@/lib/db/lore";
import { listCastNpcs, type Npc } from "@/lib/db/npcs";
import { listRelationships } from "@/lib/db/relationships";
import { listSheets } from "@/lib/db/sheets";
import type { Campaign } from "@/lib/db/campaigns";
import { friendshipTier, type FriendshipTier, type RomanceStage } from "@/lib/dm/relationship-logic";
import { bondTruthFor } from "@/lib/dm/scheme-logic";
import { isSecretFact } from "@/lib/dm/fact-logic";
import { loreReaderFor } from "@/lib/dm/lore-reader";
import { loreLinkNames, loreVisibleTo, stripSecretBlocks, type LoreStyle } from "@/lib/dm/world-lore-logic";
import { textKey } from "@/lib/language/text-logic";
import { mapPlaceholder, npcFaceSeed, npcPlaceholder } from "@/lib/placeholders";
import { getWorldDoc } from "@/lib/db/world-forge";
import { refOf } from "@/lib/worldforge/model";
import { sayOf } from "@/lib/worldforge/say";
import { codexPictureText } from "@/lib/lore-picture-logic";
import {
  appearances,
  chapterSpans,
  nameIndex,
  namedIn,
  orderEntries,
  personListed,
  placeListed,
  reachedPlaces,
  scanRecord,
  sessionSpans,
  staysByPlace,
  type CodexEntry,
  type CodexKind,
  type CodexMention,
  type CodexRecordRow,
  type CodexScan,
  type CodexSpan,
  type CodexSubject,
  type CodexUnit,
  type SessionEvent,
} from "@/lib/codex/codex-logic";

// The Codex's database rim (notes wave C1; the rules are codex-logic.ts).
// Read on demand, never sent with the snapshot: a player opens it now and
// then, and a long table's record is a lot to read on every load.

export type CodexViewerContext = {
  userId: string;
  // Whoever runs the story: the GM, or the lead of an AI-run table.
  steersStory: boolean;
  // The storyteller's own secrets: a person running the table reads them, an
  // AI table's lead does not (src/lib/dm/viewer.ts).
  storyteller: boolean;
};

// ---- the record, read once and kept ----

type CachedScan = { signature: string; scan: CodexScan; at: number };

declare global {
  var __odmCodexScans: Map<string, CachedScan> | undefined;
}

function scans(): Map<string, CachedScan> {
  return (globalThis.__odmCodexScans ??= new Map<string, CachedScan>());
}

// A full read again after this long, so a passage reworded since (a fresh
// take, a GM's correction) is counted as it reads now.
const SCAN_FRESH_MS = 10 * 60 * 1000;
const PAGE = 2_000;

// Forgets what was read of a campaign: its names or its words changed.
export function forgetCodexScan(campaignId: string) {
  scans().delete(campaignId);
}

function readRows(campaignId: string, afterSeq: number, toSeq: number): CodexRecordRow[] {
  const rows = getDatabase()
    .prepare(
      // Where the party was: the place a passage moved it to, else the place
      // the scene stood at as the passage was told (told_at_location_id,
      // kept on every GM passage, whether or not the place has a map).
      `SELECT seq, author_type, content, speech_json, COALESCE(location_id, told_at_location_id) AS location_id FROM campaign_messages
       WHERE campaign_id = ? AND seq > ? AND seq <= ? ORDER BY seq`,
    )
    .all(campaignId, afterSeq, toSeq) as Array<{ seq: number; author_type: CodexRecordRow["authorType"]; content: string; speech_json: string | null; location_id: string | null }>;
  return rows.map((row) => ({
    seq: row.seq,
    authorType: row.author_type,
    content: row.author_type === "system" ? toldNewsLine(row.content) : row.content,
    speakers: parseJson<Array<{ speaker?: { name?: unknown } }>>(row.speech_json ?? "[]", [])
      .map((line) => (typeof line?.speaker?.name === "string" ? line.speaker.name : ""))
      .filter(Boolean),
    locationId: row.location_id,
  }));
}

// Every name of a person apart from their own (aliases) is a subject of its
// own, so a player's view counts the name alone and a GM's both.
function subjectsOf(npcs: readonly Npc[], places: readonly CampaignLocation[]): CodexSubject[] {
  return [
    ...npcs.map((npc) => ({ id: `p:${npc.id}`, keys: [npc.name] })),
    ...npcs.filter((npc) => npc.aliases.length).map((npc) => ({ id: `a:${npc.id}`, keys: npc.aliases })),
    ...places.map((place) => ({ id: `l:${place.id}`, keys: [place.name, ...place.aliases] })),
  ];
}

function recordScan(campaignId: string, subjects: CodexSubject[]): CodexScan {
  const signature = subjects.map((subject) => `${subject.id}=${subject.keys.join("|")}`).sort().join("\n");
  const maxSeq = (getDatabase().prepare(`SELECT MAX(seq) AS seq FROM campaign_messages WHERE campaign_id = ?`).get(campaignId) as { seq: number | null }).seq ?? 0;
  const cached = scans().get(campaignId);
  const usable = cached && cached.signature === signature && cached.scan.lastSeq <= maxSeq && Date.now() - cached.at < SCAN_FRESH_MS;
  let scan: CodexScan = usable ? cached.scan : { hits: new Map(), visits: [], endPlace: null, lastSeq: 0 };
  // In pages, so a long record is never held whole.
  while (scan.lastSeq < maxSeq) {
    const until = Math.min(maxSeq, scan.lastSeq + PAGE);
    scan = { ...scanRecord(readRows(campaignId, scan.lastSeq, until), subjects, scan), lastSeq: until };
  }
  scans().set(campaignId, { signature, scan, at: usable ? cached.at : Date.now() });
  return scan;
}

// ---- spans ----

export function codexSpans(campaignId: string): { unit: CodexUnit; spans: CodexSpan[] } {
  const db = getDatabase();
  const events = db
    .prepare(`SELECT type, seq FROM campaign_events WHERE campaign_id = ? AND type IN ('session_started', 'session_ended') ORDER BY seq`)
    .all(campaignId) as SessionEvent[];
  const sessions = sessionSpans(events);
  if (sessions.length) {
    return { unit: "session", spans: sessions };
  }
  const chapters = db
    .prepare(`SELECT chapter_index AS "index", seq_start AS seqStart, seq_end AS seqEnd FROM chapters WHERE campaign_id = ?`)
    .all(campaignId) as Array<{ index: number; seqStart: number; seqEnd: number | null }>;
  return { unit: "chapter", spans: chapterSpans(chapters) };
}

// ---- the codex as one seat sees it ----

type World = {
  campaign: Campaign;
  viewer: CodexViewerContext;
  npcs: Npc[];
  places: CampaignLocation[];
  reached: Set<string>;
  scan: CodexScan;
  unit: CodexUnit;
  spans: CodexSpan[];
  ownedCharacterIds: string[];
  // A place's own picture from WorldForge (its Paint, or an upload), by id.
  placeImages: Map<string, string>;
  // How a person's or a place's name is said, by its WorldForge ref.
  said: (ref: string) => string;
};

function readWorld(campaign: Campaign, viewer: CodexViewerContext): World {
  const npcs = listCastNpcs(campaign.id);
  const places = listLocations(campaign.id);
  const { unit, spans } = codexSpans(campaign.id);
  const doc = getWorldDoc(campaign.id);
  const placeImages = new Map(places.map((place) => [place.id, doc.entries[refOf("location", place.id)]?.image ?? ""] as const).filter(([, image]) => image));
  return {
    campaign,
    viewer,
    said: (ref) => sayOf(doc.entries[ref]),
    npcs,
    places,
    reached: reachedPlaces(places),
    scan: recordScan(campaign.id, subjectsOf(npcs, places)),
    unit,
    spans,
    ownedCharacterIds: listSheets(campaign.id)
      .filter((sheet) => sheet.userId === viewer.userId)
      .map((sheet) => sheet.id),
    placeImages,
  };
}

// The picture an entry has of its own, "" while it shows a stand-in: a
// person's portrait, a place's map, else the picture WorldForge keeps of it.
function ownPicture(world: World, kind: CodexKind, id: string): string {
  if (kind === "person") {
    return world.npcs.find((npc) => npc.id === id)?.portraitUrl ?? "";
  }
  const place = world.places.find((candidate) => candidate.id === id);
  return place ? place.mapImage?.url || world.placeImages.get(place.id) || "" : "";
}

function personKnown(npc: Npc): boolean {
  return Boolean(npc.metAt || npc.heardAt);
}

function personMentions(world: World, npc: Npc): CodexMention[] {
  const own = world.scan.hits.get(`p:${npc.id}`) ?? [];
  // An alias heard is not the name (src/lib/dm/cast-logic.ts): only the
  // story's seats count it.
  return world.viewer.steersStory ? [...own, ...(world.scan.hits.get(`a:${npc.id}`) ?? [])] : own;
}

function placeName(world: World, placeId: string | null): string {
  if (!placeId) {
    return "";
  }
  const place = world.places.find((candidate) => candidate.id === placeId);
  return place && (world.viewer.steersStory || world.reached.has(place.id)) ? place.name : "";
}

function bondsFor(world: World): Map<string, Array<{ characterId: string; characterName: string; tier: FriendshipTier; romance: RomanceStage; status: string }>> {
  const byName = new Map<string, Array<{ characterId: string; characterName: string; tier: FriendshipTier; romance: RomanceStage; status: string }>>();
  if (world.campaign.gameSettings.relationships === "off") {
    return byName;
  }
  const viewer = { storyteller: world.viewer.storyteller, ownedCharacterIds: world.ownedCharacterIds };
  for (const relationship of listRelationships(world.campaign.id)) {
    if (relationship.subjectKind !== "npc") {
      continue;
    }
    const truth = bondTruthFor(viewer, relationship);
    const key = textKey(relationship.subjectName);
    const list = byName.get(key) ?? [];
    list.push({
      characterId: relationship.characterId,
      characterName: relationship.characterName,
      tier: friendshipTier(truth.approval),
      romance: relationship.romance,
      status: relationship.status,
    });
    byName.set(key, list);
  }
  return byName;
}

function personEntry(world: World, npc: Npc, bonds: ReturnType<typeof bondsFor>): CodexEntry {
  const mark = marksOf(world).get(markKey("person", npc.id));
  const mentions = personMentions(world, npc);
  const seen = appearances(mentions, world.spans);
  const lastPlaceId = seen ? [...mentions].reverse().find((mention) => mention.seq === seen.last.seq)?.placeId ?? null : null;
  const mine = (bonds.get(textKey(npc.name)) ?? []).find((bond) => world.ownedCharacterIds.includes(bond.characterId) && bond.status === "active");
  return {
    kind: "person",
    id: npc.id,
    name: npc.name,
    picture: npc.portraitUrl || npcPlaceholder(npc.role, npcFaceSeed(npc), { race: npc.race, gender: npc.gender }),
    // What they do can be the story's secret (an assassin's trade): the
    // cast a player is sent has no role, and neither has this.
    subtitle: world.viewer.steersStory ? npc.role : "",
    seen,
    lastPlace: placeName(world, lastPlaceId),
    pinned: Boolean(mark?.pinned),
    ...(mine ? { bond: mine.tier } : {}),
    ...(world.viewer.steersStory
      ? {
          hidden: Boolean(mark?.hidden),
          unknown: !personKnown(npc),
          ...(npc.aliases.length ? { aliases: npc.aliases } : {}),
        }
      : {}),
  };
}

function placeEntry(world: World, place: CampaignLocation, stays: ReturnType<typeof staysByPlace>): CodexEntry {
  const mark = marksOf(world).get(markKey("place", place.id));
  const seen = appearances(world.scan.hits.get(`l:${place.id}`) ?? [], world.spans, stays.get(place.id) ?? []);
  const parent = place.parentName ? world.places.find((candidate) => textKey(candidate.name) === textKey(place.parentName ?? "")) : undefined;
  return {
    kind: "place",
    id: place.id,
    name: place.name,
    picture: ownPicture(world, "place", place.id) || mapPlaceholder({ scene: place.ambience?.bed, genre: world.campaign.gameSettings.genre }, place.id),
    subtitle: parent && (world.viewer.steersStory || world.reached.has(parent.id)) ? parent.name : "",
    seen,
    lastPlace: "",
    pinned: Boolean(mark?.pinned),
    ...(world.viewer.steersStory
      ? { hidden: Boolean(mark?.hidden), unknown: !world.reached.has(place.id) && !mark?.shown, ...(place.aliases.length ? { aliases: place.aliases } : {}) }
      : {}),
  };
}

const markCache = new WeakMap<World, ReturnType<typeof codexMarks>>();
function marksOf(world: World) {
  let marks = markCache.get(world);
  if (!marks) {
    marks = codexMarks(world.campaign.id);
    markCache.set(world, marks);
  }
  return marks;
}

export type CodexList = { unit: CodexUnit; entries: CodexEntry[] };

export function readCodex(campaign: Campaign, viewer: CodexViewerContext): CodexList {
  const world = readWorld(campaign, viewer);
  const bonds = bondsFor(world);
  const stays = staysByPlace(world.scan.visits);
  const marks = marksOf(world);
  const people = world.npcs
    .filter((npc) => personListed({ known: personKnown(npc) }, marks.get(markKey("person", npc.id)), viewer))
    .map((npc) => personEntry(world, npc, bonds));
  const places = world.places
    .filter((place) => placeListed({ reached: world.reached.has(place.id) }, marks.get(markKey("place", place.id)), viewer))
    .map((place) => placeEntry(world, place, stays));
  return { unit: world.unit, entries: orderEntries([...people, ...places]) };
}

// ---- one entry ----

export type CodexLink = { kind: CodexKind; id: string; name: string };

export type CodexDetail = CodexEntry & {
  unit: CodexUnit;
  // How the name is said, where the person's or place's WorldForge entry
  // says (src/lib/worldforge/say.ts). On the entry's own page only: the
  // Codex's list has none.
  say?: string;
  facts: Array<{ id: string; text: string; secret?: boolean }>;
  lore: Array<{ id: string; title: string; body: string; imagePath: string; style: LoreStyle; attachmentPath: string; main: boolean }>;
  bonds: Array<{ characterName: string; tier: FriendshipTier; romance: RomanceStage; status: string }>;
  // A person: the places they were seen at. A place: its parts.
  places: CodexLink[];
  // A place: the bigger place it is part of.
  partOf?: CodexLink;
  // A place: the people the party met there.
  people: CodexLink[];
  // Story seats only. ownPicture: the entry's own picture, "" while it
  // shows a stand-in (Paint from this entry is offered then).
  gm?: { trait: string; whereabouts: string; lastRename: Pick<CodexRename, "id" | "from" | "to" | "total" | "createdAt"> | null; ownPicture: string };
};

type Shared = {
  listedPeople: Npc[];
  listedPlaces: CampaignLocation[];
  bonds: ReturnType<typeof bondsFor>;
  facts: ReturnType<typeof listFactsVisibleTo>;
  lore: ReturnType<typeof listLoreEntries>;
};

// What every entry's detail reads, read once: one entry opened, or the whole
// codex for an export.
function sharedOf(world: World): Shared {
  const { viewer, campaign } = world;
  const marks = marksOf(world);
  const reader = loreReaderFor(campaign.id, viewer.userId);
  return {
    listedPeople: world.npcs.filter((npc) => personListed({ known: personKnown(npc) }, marks.get(markKey("person", npc.id)), viewer)),
    listedPlaces: world.places.filter((place) => placeListed({ reached: world.reached.has(place.id) }, marks.get(markKey("place", place.id)), viewer)),
    bonds: bondsFor(world),
    facts: listFactsVisibleTo(campaign.id, world.ownedCharacterIds, viewer.steersStory, viewer.storyteller).filter((fact) => fact.status === "active"),
    // A player's copy is read without its secret passages before it is
    // matched, so a name inside a secret never ties an entry to this one.
    lore: loreVisibleTo(listLoreEntries(campaign.id), viewer.steersStory, viewer.userId).map((lore) => ({
      ...lore,
      body: viewer.steersStory ? lore.body : stripSecretBlocks(lore.body, reader),
    })),
  };
}

export function readCodexEntry(campaign: Campaign, viewer: CodexViewerContext, kind: CodexKind, id: string): CodexDetail | null {
  const world = readWorld(campaign, viewer);
  return entryDetail(world, sharedOf(world), kind, id);
}

// Every entry this seat's Codex lists, each with its detail, in the Codex's
// order: the export's People and places, so a printed copy holds what the
// reader's Codex shows them and nothing more.
export function readCodexBook(campaign: Campaign, viewer: CodexViewerContext): { unit: CodexUnit; entries: CodexDetail[] } {
  const world = readWorld(campaign, viewer);
  const shared = sharedOf(world);
  const entries = [
    ...shared.listedPeople.map((npc) => entryDetail(world, shared, "person", npc.id)),
    ...shared.listedPlaces.map((place) => entryDetail(world, shared, "place", place.id)),
  ].filter((entry): entry is CodexDetail => entry !== null);
  return { unit: world.unit, entries: orderEntries(entries) };
}

function entryDetail(world: World, shared: Shared, kind: CodexKind, id: string): CodexDetail | null {
  const { campaign, viewer } = world;
  const { listedPeople, listedPlaces, bonds } = shared;
  let entry: CodexEntry | null = null;
  let names: string[] = [];
  let places: CodexLink[] = [];
  let people: CodexLink[] = [];
  let partOf: CodexLink | undefined;
  let gm: CodexDetail["gm"];
  if (kind === "person") {
    const npc = listedPeople.find((candidate) => candidate.id === id);
    if (!npc) {
      return null;
    }
    entry = personEntry(world, npc, bonds);
    names = viewer.steersStory ? [npc.name, ...npc.aliases] : [npc.name];
    const seenAt = new Set(personMentions(world, npc).map((mention) => mention.placeId).filter((placeId): placeId is string => Boolean(placeId)));
    places = listedPlaces.filter((place) => seenAt.has(place.id)).map((place) => ({ kind: "place" as const, id: place.id, name: place.name }));
    if (viewer.steersStory) {
      gm = { trait: npc.trait, whereabouts: npc.location, lastRename: renameView(latestRename(campaign.id, "person", npc.id)), ownPicture: ownPicture(world, "person", npc.id) };
    }
  } else {
    const place = listedPlaces.find((candidate) => candidate.id === id);
    if (!place) {
      return null;
    }
    entry = placeEntry(world, place, staysByPlace(world.scan.visits));
    names = [place.name, ...place.aliases];
    const key = textKey(place.name);
    const parent = place.parentName ? listedPlaces.find((candidate) => textKey(candidate.name) === textKey(place.parentName ?? "")) : undefined;
    const parts = listedPlaces.filter((candidate) => candidate.parentName && textKey(candidate.parentName) === key);
    places = parts.map((link) => ({ kind: "place" as const, id: link.id, name: link.name }));
    partOf = parent ? { kind: "place", id: parent.id, name: parent.name } : undefined;
    // Whoever the story named while the party stood here or in one of its parts.
    const here = new Set([place.id, ...parts.map((part) => part.id)]);
    people = listedPeople
      .filter((npc) => personMentions(world, npc).some((mention) => mention.placeId && here.has(mention.placeId)))
      .map((npc) => ({ kind: "person" as const, id: npc.id, name: npc.name }));
    if (viewer.steersStory) {
      gm = { trait: "", whereabouts: "", lastRename: renameView(latestRename(campaign.id, "place", place.id)), ownPicture: ownPicture(world, "place", place.id) };
    }
  }
  const index = nameIndex([{ id: "this", keys: names }]);
  const wanted = new Set(names.map(textKey));
  const mentions = (text: string) => namedIn(index, text).has("this");
  const facts = shared.facts
    .filter((fact) => wanted.has(textKey(fact.subject)) || mentions(fact.fact))
    .map((fact) => ({ id: fact.id, text: fact.fact, ...(isSecretFact(fact.knownBy) ? { secret: true } : {}) }));
  const lore = shared.lore
    .map((lore) => ({
      lore,
      main: wanted.has(textKey(lore.title)),
      linked: loreLinkNames(lore.body).some((name) => wanted.has(textKey(name))) || mentions(lore.body),
    }))
    .filter((match) => match.main || match.linked)
    .sort((a, b) => Number(b.main) - Number(a.main))
    .slice(0, 12)
    .map(({ lore, main }) => ({ id: lore.id, title: lore.title, body: lore.body, imagePath: lore.imagePath, style: lore.style, attachmentPath: lore.attachmentPath, main }));
  const say = world.said(refOf(kind === "person" ? "npc" : "location", id));
  return {
    ...entry,
    unit: world.unit,
    ...(say ? { say } : {}),
    facts: facts.slice(0, 30),
    lore,
    bonds: kind === "person" ? (bonds.get(textKey(entry.name)) ?? []).map(({ characterName, tier, romance, status }) => ({ characterName, tier, romance, status })) : [],
    places,
    people,
    ...(partOf ? { partOf } : {}),
    ...(gm ? { gm } : {}),
  };
}

// The words a person or place is painted from (Paint from this entry): the
// entry as the party reads it, whoever asks, so the picture the party will
// see never shows a GM's secret. A seat with no character reads it, so one
// player's own knowledge is not painted for the whole table either. An
// entry the party has not met yet gives no words, and is painted from who
// they are at a glance alone.
const PARTY: CodexViewerContext = { userId: "", steersStory: false, storyteller: false };

export function codexPictureWords(campaign: Campaign, kind: CodexKind, id: string): string {
  const entry = readCodexEntry(campaign, PARTY, kind, id);
  return entry ? codexPictureText({ facts: entry.facts.filter((fact) => !fact.secret).map((fact) => fact.text), lore: entry.lore }) : "";
}

function renameView(rename: CodexRename | null) {
  return rename ? { id: rename.id, from: rename.from, to: rename.to, total: rename.total, createdAt: rename.createdAt } : null;
}
