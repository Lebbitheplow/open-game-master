import { saysOnShelf } from "@/lib/worldforge/say";
import { keepPartyFields } from "@/lib/worldforge/party-atlas";
import { secretsSaved, usedSecrets } from "@/lib/db/card-secrets";
import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { createNpcFromDraft, deleteNpc, getNpcById, listNpcs, renameNpc, setNpcPlace, setNpcPortrait, updateNpcFromDraft } from "@/lib/db/npcs";
import { getLocation, getLocationByName, insertKnownLocation, listLocations, renameLocation, setLocationLayout, setLocationParent } from "@/lib/db/locations";
import { getParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { keepToldFields, secretToldTo } from "@/lib/worldforge/secret-reach";
import type { FactionKind } from "@/lib/dm/faction-ranks-logic";
import { deleteFaction, getFaction, insertFaction, listFactions, updateFaction } from "@/lib/db/factions";
import { normalizeReach } from "@/lib/dm/faction-logic";
import { deleteLoreEntry, getLoreEntry, insertLoreEntry, listLoreEntries, updateLoreEntry } from "@/lib/db/lore";
import { draftFrom, normalizeNpcDraft } from "@/lib/npcs/forge";
import { isUploadedImagePath } from "@/lib/uploads";
import { LORE_BODY_MAX, type WorldLoreCategory, type WorldLoreEntry } from "@/lib/dm/world-lore-logic";
import { applyRowOps, type DocOps } from "@/lib/worldforge/ops";
import { keptSilences } from "@/lib/worldforge/health";
import { silencedIds } from "@/lib/worldforge/silence";
import { keepRegionFields } from "@/lib/worldforge/atlas-frame";
import {
  SLICES,
  emptyDoc,
  factionTypeFor,
  parseRef,
  pruneDoc,
  readDoc,
  readBindings,
  readEntry,
  readSlice,
  refOf,
  typeFor,
  isPlaceBinding,
  BINDINGS_MAX,
  type Binding,
  type Entry,
  type Secret,
  type Shelf,
  type Slice,
  type WorldDoc,
  type WorldType,
} from "@/lib/worldforge/model";
import { PLACE_FIELDS, playAdapters, playLink, type PlayAdapter, type PlayField } from "@/lib/worldforge/play-fields";
import { editableOf, mergeAgainst, type Editable, type EntryConflict } from "@/lib/worldforge/entry-merge";
import { keptAfterWrite, keptList, patchFor, type KeptEntity, type KeptImport } from "@/lib/worldforge/import-kept";
import { originKey } from "@/lib/worldforge/import-merge";
import { entriesBoundTo, resolveBinding, type BoundRecord } from "@/lib/db/world-bindings";
import { companyRefFound, companyView, type CompanyView } from "@/lib/db/world-company";
import { companyOf, keepsCompany, readCompany, readCompanyTactics } from "@/lib/worldforge/company";
import { byName, textKey } from "@/lib/language/text-logic";
import { forgetRecordVersions, keepRecordVersion } from "@/lib/db/record-versions";
import { lawBook } from "@/lib/world/law";
import { rulerReader, type RulerHere } from "@/lib/world/ruler";
import { standingFacts } from "@/lib/world/standing-logic";
import { homelandOf, subjectFacts, subjectPlace } from "@/lib/world/subject-logic";

// The workshop's WorldForge: one document beside the records it describes
// (src/lib/worldforge/model.ts says why). Everything that writes a record
// goes through that record's own module, so a Cast member made here is the
// same row the Cast panel edits and the DM plays.

export type WorldEntity = {
  ref: string;
  shelf: Shelf;
  id: string;
  name: string;
  // Cast and factions: the one line their own row keeps (trait, blurb).
  tagline: string;
  // Places and lore: their own long text (layout, body).
  text: string;
  aliases: string[];
  tags: string[];
  portrait: string;
  entry: Entry;
  createdAt: string;
  // What the table plays with, shown beside the article and edited in the
  // record's own tool.
  table: Record<string, string | number | boolean>;
  // A place's realm (issue 1352): "" for the home realm. Places only, so the
  // entry can say where it lies and offer to move it (issue 1536).
  realmId?: string;
  // The playable records the entry links to, resolved for this table
  // (src/lib/db/world-bindings.ts). Empty for an entry with no links.
  bound: BoundRecord[];
  // A faction's or a culture's usual company, each creature found for this
  // table (src/lib/db/world-company.ts). Empty for an entry with none.
  company: CompanyView[];
  // A Cast member's faction and home as play reads them, and the bigger
  // place a place is part of, beside the World links that speak to them
  // (src/lib/worldforge/play-fields.ts). Empty for every other shelf, and
  // for an entry no such link starts at.
  inPlay: PlayAdapter[];
  // What a reimport kept as this campaign has it, with the import's version
  // beside it (src/lib/worldforge/import-kept.ts). The DM's, like the hidden
  // truth: only the world routes send an entity, and they answer story
  // authority. Empty for an entry no reimport clashed on.
  kept: KeptImport[];
};

// ---- the document ----

export function getWorldDoc(campaignId: string): WorldDoc {
  const row = getDatabase().prepare(`SELECT doc_json FROM world_forge WHERE campaign_id = ?`).get(campaignId) as { doc_json: string } | undefined;
  return row ? readDoc(parseJson<unknown>(row.doc_json, {})) : emptyDoc();
}

export function hasWorldDoc(campaignId: string): boolean {
  return Boolean(getDatabase().prepare(`SELECT 1 FROM world_forge WHERE campaign_id = ?`).get(campaignId));
}

export function saveWorldDoc(campaignId: string, doc: WorldDoc) {
  const used = usedSecrets(campaignId);
  getDatabase()
    .prepare(
      `INSERT INTO world_forge (campaign_id, doc_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(campaign_id) DO UPDATE SET doc_json = excluded.doc_json, updated_at = excluded.updated_at`,
    )
    .run(campaignId, JSON.stringify(doc), nowIso());
  // A secret's words and clues are also those of the Storyboard card that
  // uses it (src/lib/db/card-secrets.ts).
  if (used) secretsSaved(campaignId, used);
}

// Changes the slices given, each read through its floor. Entries are not a
// slice a client may send whole: they change one record at a time through
// updateWorldEntity. `ops` is the editor's way: row operations against what
// it last saw (src/lib/worldforge/ops.ts), so concurrent editors keep each
// other's work and a row changed under them is named in `conflicts`. A
// whole slice is still taken (an older client, a script), and replaces the
// stored one. `moveFolder` re-homes the entries of a deleted folder.
export function patchWorldDoc(campaignId: string, patch: Record<string, unknown>): { doc: WorldDoc; conflicts: string[]; before: WorldDoc } {
  // The editor saw the world without what points at a deleted record
  // (worldView), so that is what its row operations are read against. Read
  // against the stored rows, a secret whose lore entry had been deleted
  // looked changed by someone else, and no save of it was ever taken.
  const stored = getWorldDoc(campaignId);
  const before = pruneDoc(stored, new Set(worldEntities(campaignId, stored).map((entity) => entity.ref)));
  // It saw secrets worked out in play as known too (withPlayLearned); the
  // marks of play are settled again before the document is kept.
  const inPlay = playLearnedSecrets(campaignId, before);
  let doc = withPlayLearned(campaignId, structuredClone(before));
  let conflicts: string[] = [];
  if (patch.ops && typeof patch.ops === "object" && !Array.isArray(patch.ops)) {
    const applied = applyRowOps(doc, patch.ops as DocOps);
    doc = applied.doc;
    conflicts = applied.conflicts;
  }
  for (const slice of SLICES) {
    if (slice !== "entries" && patch[slice] !== undefined) {
      (doc as Record<Slice, unknown>)[slice] = readSlice(slice, patch[slice]);
    }
  }
  const move = (patch.moveFolder ?? null) as { from?: unknown; to?: unknown } | null;
  if (move && typeof move.from === "string" && move.from) {
    const to = typeof move.to === "string" && doc.folders.some((folder) => folder.id === move.to) ? move.to : "";
    for (const entry of Object.values(doc.entries)) if (entry.folderId === move.from) entry.folderId = to;
  }
  // A map's Region role and a pin's binding are set by the Region steps
  // alone (src/lib/db/atlas-region.ts).
  doc = keepRegionFields(before, doc);
  // And whether a map is on the party's Atlas is shown only by its own
  // reviewed step (src/lib/db/party-atlas.ts); a save may still hide one.
  doc = keepPartyFields(before, doc);
  // And who a secret was told to is the reveal's alone (revealSecret).
  doc = keepToldFields(before, doc);
  closeUntoldLore(before, doc);
  moveFiledLore(campaignId, before, doc);
  doc = settlePlayLearned(campaignId, doc, inPlay);
  saveWorldDoc(campaignId, doc);
  return { doc, conflicts, before };
}

// A secret told to some characters and then deleted leaves the entry they
// read it in with no record of who may read it. It goes back to the GM's
// alone rather than open to the table: the rest of the party was never told.
function closeUntoldLore(before: WorldDoc, doc: WorldDoc) {
  const kept = new Set(doc.secrets.map((secret) => secret.id));
  for (const secret of before.secrets) {
    const entry = !kept.has(secret.id) && secretToldTo(secret).length ? parseRef(secret.revealedAs) : null;
    if (entry?.shelf === "lore") updateLoreEntry(entry.id, { visibility: "dm" });
  }
}

// A lore type given another lore category (the Types view) takes the lore
// entries filed under it along, so the row the DM reads and the wiki agree
// on the category (issue 1267). Without this the entries kept the old
// category in the DM's lore, and the wiki, which follows the row's
// category, filed them under another type.
function moveFiledLore(campaignId: string, before: WorldDoc, doc: WorldDoc) {
  const moved = new Map<string, WorldType>();
  for (const type of doc.types) {
    const was = before.types.find((entry) => entry.id === type.id);
    if (type.shelf === "lore" && was?.shelf === "lore" && was.loreCategory !== type.loreCategory) moved.set(type.id, type);
  }
  if (!moved.size) return;
  for (const lore of listLoreEntries(campaignId)) {
    const filed = typeFor(before, "lore", doc.entries[refOf("lore", lore.id)]?.typeId ?? "", lore.category);
    const type = moved.get(filed.id);
    if (type) updateLoreEntry(lore.id, { category: type.loreCategory });
  }
}

// ---- secrets worked out in play ----

// A secret is also a revelation the Secrets and clues panel hangs clues on
// (src/lib/db/story-clues.ts listRevelations), so the storyteller and the GM
// can mark one worked out at the table. That mark is kept where every other
// mark of play is, in story_learned, because a reverted turn and a rewound
// chapter take that table back and never this document (src/lib/db/
// turn-journal.ts lists world_forge as the editor's own). So "the party
// knows" is the secret's own switch or a mark of play, and every reader that
// goes through worldView sees the two as one.

// The secrets whose only "known" is a mark of play: the switch is off in the
// document and story_learned holds their id.
function playLearnedSecrets(campaignId: string, doc: WorldDoc): Set<string> {
  const off = doc.secrets.filter((secret) => !secret.partyKnows);
  if (!off.length) return new Set();
  const rows = getDatabase().prepare(`SELECT revelation_id FROM story_learned WHERE campaign_id = ?`).all(campaignId) as Array<{ revelation_id: string }>;
  const marked = new Set(rows.map((row) => row.revelation_id));
  return new Set(off.filter((secret) => marked.has(secret.id)).map((secret) => secret.id));
}

// The document as its readers see it: a secret worked out in play reads as
// one the party knows. Never saved as such (settlePlayLearned), so a rewind
// that takes the mark back takes the knowing back with it.
export function withPlayLearned(campaignId: string, doc: WorldDoc): WorldDoc {
  const inPlay = playLearnedSecrets(campaignId, doc);
  if (!inPlay.size) return doc;
  return { ...doc, secrets: doc.secrets.map((secret) => (inPlay.has(secret.id) ? { ...secret, partyKnows: true } : secret)) };
}

// After an edit read against that view: a secret still known keeps its mark
// of play and its switch stays off in the document; one the editor switched
// off loses the mark, which is how "The party does not know" is said of a
// secret the table marked.
function settlePlayLearned(campaignId: string, doc: WorldDoc, inPlay: ReadonlySet<string>): WorldDoc {
  if (!inPlay.size) return doc;
  const forget = getDatabase().prepare(`DELETE FROM story_learned WHERE campaign_id = ? AND revelation_id = ?`);
  return {
    ...doc,
    secrets: doc.secrets.map((secret) => {
      if (!inPlay.has(secret.id)) return secret;
      if (secret.partyKnows) return { ...secret, partyKnows: false };
      forget.run(campaignId, secret.id);
      return secret;
    }),
  };
}

// The Secrets and clues panel's "Worked out" tick taken off a secret: the
// switch goes off with it, so the two never disagree. The mark of play is
// the panel's own to delete (src/lib/db/story-clues.ts).
export function forgetWorldSecret(campaignId: string, secretId: string): void {
  if (!hasWorldDoc(campaignId)) return;
  const doc = getWorldDoc(campaignId);
  if (!doc.secrets.some((secret) => secret.id === secretId && secret.partyKnows)) return;
  saveWorldDoc(campaignId, { ...doc, secrets: doc.secrets.map((secret) => (secret.id === secretId ? { ...secret, partyKnows: false } : secret)) });
}

// When the document was last kept: the latest a secret switched to known
// there can have become known.
export function worldDocSavedAt(campaignId: string): string | null {
  const row = getDatabase().prepare(`SELECT updated_at FROM world_forge WHERE campaign_id = ?`).get(campaignId) as { updated_at: string } | undefined;
  return row?.updated_at ?? null;
}

// ---- the records, as entries ----

// A lore entry's overlay with the type it files under for its row's
// category (typeFor, issue 1267), so every reader of an entity, the wiki's
// filter, the DM's world block, search and the WorldForge file alike, names
// the same type without being handed the category.
function filedEntry(doc: Pick<WorldDoc, "types">, entry: Entry, category: WorldLoreCategory): Entry {
  return { ...entry, typeId: typeFor(doc, "lore", entry.typeId, category).id };
}

// A faction's overlay with the type its row says it is (factionTypeFor): a
// god made in Factions reads as one here, and every reader of an entity
// names the same type without being handed the row's kind.
function kindEntry(doc: Pick<WorldDoc, "types">, entry: Entry, kind: FactionKind): Entry {
  return { ...entry, typeId: factionTypeFor(doc, entry, kind === "deity").id };
}

export function worldEntities(campaignId: string, doc: WorldDoc = getWorldDoc(campaignId)): WorldEntity[] {
  const entry = (ref: string) => doc.entries[ref] ?? readEntry({});
  const factionNames = new Map(listFactions(campaignId).map((faction) => [faction.id, faction.name]));
  const places = listLocations(campaignId);
  const out: Array<Omit<WorldEntity, "bound" | "company" | "inPlay" | "kept">> = [];
  // What play holds for each Cast member, as records where it can.
  const held = new Map<string, Partial<Record<PlayField, { ref: string; name: string } | null>>>();
  const placeByName = new Map(places.map((place) => [textKey(place.name), place]));
  const placeNames = new Map(places.map((place) => [place.id, place.name]));
  // Who rules each place (src/lib/world/ruler.ts): its own "ruled by" link,
  // a bigger place's, or the kingdom painted under it.
  const rulerAt = rulerReader(campaignId, doc.links);
  // The factions that openly rule somewhere: a group one of them publicly
  // counts an enemy is outlawed in its lands (src/lib/world/law.ts).
  const rulers = new Set<string>();
  // The places filed under each place, found once: asking every place for
  // its parts by reading the whole list was a place squared in a big world.
  const partsOf = new Map<string, string[]>();
  for (const place of places) {
    if (!place.parentName) continue;
    const key = textKey(place.parentName);
    const list = partsOf.get(key);
    if (list) list.push(place.name);
    else partsOf.set(key, [place.name]);
  }
  // Each Cast member's links, found once: reading the whole list for each
  // of them took most of a 4,000-entry world's 0.5 s (audit WF-24).
  const linksFrom = new Map<string, WorldDoc["links"]>();
  for (const link of doc.links) {
    const list = linksFrom.get(link.from);
    if (list) list.push(link);
    else linksFrom.set(link.from, [link]);
  }
  for (const npc of listNpcs(campaignId)) {
    const ref = refOf("npc", npc.id);
    const own = entry(ref);
    const home = npc.location ? places.find((place) => textKey(place.name) === textKey(npc.location)) : undefined;
    out.push({
      ref, shelf: "npc", id: npc.id, name: npc.name, tagline: npc.trait, text: "", aliases: npc.aliases, tags: own.tags, portrait: npc.portraitUrl, entry: own, createdAt: npc.createdAt,
      table: {
        attitude: npc.attitude, statBlock: npc.statBlock, role: npc.role, home: npc.location, faction: factionNames.get(npc.factionId) ?? "", archived: npc.archived,
        ...subjectOf(linksFrom.get(ref) ?? [], ref, home?.id ?? null, placeNames, rulerAt),
      },
    });
    held.set(ref, {
      faction: npc.factionId && factionNames.has(npc.factionId) ? { ref: refOf("faction", npc.factionId), name: factionNames.get(npc.factionId)! } : null,
      home: npc.location ? { ref: home ? refOf("location", home.id) : "", name: npc.location } : null,
    });
  }
  for (const place of places) {
    const ref = refOf("location", place.id);
    const own = entry(ref);
    const ruler = rulerAt(place.id);
    if (ruler?.open && ruler.faction.power > 0) rulers.add(ruler.faction.id);
    out.push({
      ref, shelf: "location", id: place.id, name: place.name, tagline: "", text: place.layoutDescription, aliases: placeAliases(place, own), tags: own.tags, portrait: own.image, entry: own, createdAt: place.createdAt,
      // The region map's "Part of" (the place's own column) and the places
      // filed under this one, so nesting set on the map reads on the entry.
      table: {
        visited: place.visited,
        here: place.isCurrent,
        connections: place.connections.join(", "),
        ...(place.hidden ? { hidden: true } : {}),
        partOf: place.parentName ?? "",
        parts: (partsOf.get(textKey(place.name)) ?? []).join(", "),
        ...ruledFacts(ruler, placeNames),
      },
      realmId: place.realmId ?? "",
    });
    const parent = place.parentName ? placeByName.get(textKey(place.parentName)) : undefined;
    held.set(ref, { parent: place.parentName ? { ref: parent ? refOf("location", parent.id) : "", name: parent?.name ?? place.parentName } : null });
  }
  const factions = listFactions(campaignId);
  const book = lawBook(campaignId, doc.links);
  for (const faction of factions) {
    const ref = refOf("faction", faction.id);
    const own = kindEntry(doc, entry(ref), faction.kind);
    // How it stands with every other group and where it is outlawed (the
    // factions design, step 3): worked out on each read from the ties an
    // author wrote and what the table holds, so a war or a new ruler shows
    // here without anyone writing it down.
    const rows = factions.flatMap((other) => {
      const standing = other.id === faction.id ? null : book.standing(faction.id, other.id);
      return standing && (standing.acts || standing.open) ? [{ id: other.id, name: other.name, standing }] : [];
    });
    const lands = book.lands(faction.id).map((land) => ({ ...land, name: placeNames.get(land.placeId) ?? "" })).filter((land) => land.name);
    const named = (status: "outlawed" | "welcome", open: boolean) => lands.filter((land) => land.law.status === status && land.law.open === open).map((land) => land.name);
    out.push({
      ref, shelf: "faction", id: faction.id, name: faction.name, tagline: faction.blurb, text: "", aliases: own.aliases, tags: faction.tags, portrait: faction.portraitPath, entry: own, createdAt: faction.createdAt,
      // A god (a faction of kind "deity", src/lib/dm/faction-ranks-logic.ts)
      // and the ranks either keeps are edited in Factions; the entry says
      // they are there, so the world's own page of a god reads as one.
      table: {
        attitude: faction.attitude,
        power: faction.power,
        goal: faction.goal,
        ...(faction.kind === "deity" ? { god: true } : {}),
        ...(faction.hidden ? { unheard: true } : {}),
        ...(faction.reach ? { reach: faction.reach } : {}),
        ...(faction.ranks.length ? { ranks: faction.ranks.map((rank) => rank.name).join(", ") } : {}),
        ...(faction.values.honours.length ? { honours: faction.values.honours.join(", ") } : {}),
        ...(faction.values.abhors.length ? { abhors: faction.values.abhors.join(", ") } : {}),
        ...standingFacts({
          rows,
          outlawedIn: named("outlawed", true),
          welcomeIn: named("welcome", true),
          secretlyOutlawedIn: named("outlawed", false),
          secretlyWelcomeIn: named("welcome", false),
          outlawedUnder: factions.filter((other) => other.id !== faction.id && rulers.has(other.id) && book.standing(other.id, faction.id).open === "enemy").map((other) => other.name),
        }),
      },
    });
  }
  for (const lore of listLoreEntries(campaignId)) {
    const ref = refOf("lore", lore.id);
    const own = filedEntry(doc, entry(ref), lore.category);
    out.push({
      ref, shelf: "lore", id: lore.id, name: lore.title, tagline: "", text: lore.body, aliases: own.aliases, tags: lore.tags, portrait: lore.imagePath, entry: own, createdAt: lore.createdAt,
      table: { category: lore.category, visibility: lore.visibility, pinned: lore.pinned },
    });
  }
  const names = new Map(out.map((entity) => [entity.ref, entity.name]));
  return out
    .map((entity) => ({
      ...entity,
      bound: entity.entry.bindings.map((binding) => resolveBinding(campaignId, binding)),
      company: companyView(campaignId, companyOf(entity.entry)),
      inPlay:
        entity.shelf === "npc" ? playAdapters({ links: linksFrom.get(entity.ref) ?? [] }, entity.ref, held.get(entity.ref)!, names)
        : entity.shelf === "location" ? playAdapters({ links: linksFrom.get(entity.ref) ?? [] }, entity.ref, held.get(entity.ref)!, names, PLACE_FIELDS)
        : [],
      kept: keptList(doc, entity, doc.origins?.[originKey("entries", entity.ref)], (binding) => resolveBinding(campaignId, binding).name || "a record no longer here"),
    }))
    .sort(byName);
}

// Whose subject a Cast member is, as their entry says it (src/lib/world/
// subject-logic.ts): the homeland a link names, and the ruler of that land
// or, with none named, of the place they live in. Worked out on each read,
// so a land that changes hands changes its people with it.
function subjectOf(
  links: WorldDoc["links"],
  ref: string,
  homeId: string | null,
  placeNames: ReadonlyMap<string, string>,
  rulerAt: ReturnType<typeof rulerReader>,
): Record<string, string | boolean> {
  const homeland = homelandOf(links, ref, (id) => placeNames.get(id) ?? "");
  const place = subjectPlace(homeland, homeId);
  const ruler = place ? rulerAt(place.placeId) : null;
  return subjectFacts({
    homeland: homeland ? { name: placeNames.get(homeland.placeId) ?? "", open: homeland.open } : null,
    ruler: ruler ? { name: ruler.faction.name, open: ruler.open && !ruler.faction.hidden } : null,
    through: place?.through ?? null,
    place: place ? (placeNames.get(place.placeId) ?? "") : "",
  });
}

// Who rules a place, as its entry says it: the ruler, and where the answer
// comes from when it is not the place's own link, so the author knows which
// entry or which kingdom to change. Nothing for a place nobody rules.
function ruledFacts(ruler: RulerHere | null, placeNames: ReadonlyMap<string, string>): Record<string, string> {
  if (!ruler) return {};
  return {
    ruledBy: ruler.faction.name,
    ...(ruler.from === "above" ? { ruledWithin: placeNames.get(ruler.placeId) ?? "" } : {}),
    ...(ruler.from === "kingdom" ? { ruledOnMap: ruler.kingdom } : {}),
  };
}

// A place's other names, as one list. Its row keeps the names the table
// finds it by (getLocationByName; "Rename everywhere" leaves the old name
// there), and its entry kept the ones typed in the wiki before the row had a
// column. Both are shown, and a save here writes the list to the row
// (writeRecord), so the wiki and the table go by the same names.
function placeAliases(place: { name: string; aliases: string[] }, entry: Entry): string[] {
  const seen = new Set([textKey(place.name)]);
  return [...place.aliases, ...entry.aliases].filter((alias) => {
    const key = textKey(alias);
    return key && !seen.has(key) && Boolean(seen.add(key));
  });
}

// One entry's own values, read from its record alone the way worldEntities
// gives them: what a value a reimport kept is compared with before and
// after a write (src/lib/worldforge/import-kept.ts), without reading the
// whole world for one entry.
function keptEntity(campaignId: string, doc: WorldDoc, ref: string): KeptEntity | undefined {
  const parsed = parseRef(ref);
  const entry = doc.entries[ref] ?? readEntry({});
  if (parsed?.shelf === "npc") {
    const npc = getNpcById(parsed.id);
    return npc?.campaignId === campaignId ? { shelf: "npc", name: npc.name, tagline: npc.trait, text: "", aliases: npc.aliases, tags: entry.tags, entry } : undefined;
  }
  if (parsed?.shelf === "location") {
    const place = getLocation(parsed.id);
    return place?.campaignId === campaignId ? { shelf: "location", name: place.name, tagline: "", text: place.layoutDescription, aliases: entry.aliases, tags: entry.tags, entry } : undefined;
  }
  if (parsed?.shelf === "faction") {
    const faction = getFaction(parsed.id);
    return faction?.campaignId === campaignId ? { shelf: "faction", name: faction.name, tagline: faction.blurb, text: "", aliases: entry.aliases, tags: faction.tags, entry: kindEntry(doc, entry, faction.kind) } : undefined;
  }
  const lore = parsed ? getLoreEntry(parsed.id) : null;
  return lore?.campaignId === campaignId ? { shelf: "lore", name: lore.title, tagline: "", text: lore.body, aliases: entry.aliases, tags: lore.tags, entry: filedEntry(doc, entry, lore.category) } : undefined;
}

// The document with whatever points at a deleted record dropped, and the
// records it describes.
export function worldView(campaignId: string): { doc: WorldDoc; entities: WorldEntity[] } {
  const doc = withPlayLearned(campaignId, getWorldDoc(campaignId));
  const entities = worldEntities(campaignId, doc);
  // Where imported rows came from is the server's to merge with, not the
  // editor's to carry.
  const shown = pruneDoc(doc, new Set(entities.map((entity) => entity.ref)));
  delete shown.origins;
  return { doc: shown, entities };
}

// The view the editor is answered with: worldView, with each World Health
// silence whose finding is gone forgotten (src/lib/worldforge/silence.ts),
// in the answer and in the stored document alike. Here and nowhere else,
// because this is where the whole world is in hand, every entry with its
// row's columns, exactly as the editor's own list is worked out from it: a
// save sees one slice or one entry, and a finding it could not see would
// lose its silence. Every save the editor makes is answered from here, so
// the stored list is settled as often as it changes.
export function editorView(campaignId: string): { doc: WorldDoc; entities: WorldEntity[] } {
  const view = worldView(campaignId);
  if (!view.doc.silences.length) return view;
  const kept = keptSilences(view.doc, view.entities);
  if (kept.length === view.doc.silences.length) return view;
  const stays = silencedIds(kept);
  const stored = getWorldDoc(campaignId);
  saveWorldDoc(campaignId, { ...stored, silences: stored.silences.filter((silence) => stays.has(silence.id)) });
  return { doc: { ...view.doc, silences: kept }, entities: view.entities };
}

// What the world routes send (audit WF-24): the view without the
// document's entries, which every entity already carries as its `entry`.
// They were a third of a big world's answer, sent twice. The client puts
// them back (src/app/workshop/world/useWorld.ts fromAnswer).
export function worldAnswer(campaignId: string): { doc: Omit<WorldDoc, "entries">; entities: WorldEntity[] } {
  const { doc, entities } = editorView(campaignId);
  const sent: Partial<WorldDoc> = { ...doc };
  delete sent.entries;
  return { doc: sent as Omit<WorldDoc, "entries">, entities };
}

// The answer a world route gives: the lean one (worldAnswer) to a caller
// that puts the document's entries back itself and asks with ?lean=1
// (src/app/workshop/world/useWorld.ts), else the whole view, which the
// app's screens compiled before 0.29.0 read the entries from.
export function worldAnswerFor(request: Request, campaignId: string): ReturnType<typeof worldAnswer> | ReturnType<typeof worldView> {
  return new URL(request.url).searchParams.get("lean") === "1" ? worldAnswer(campaignId) : editorView(campaignId);
}

function ownedBy(campaignId: string, ref: string): boolean {
  const parsed = parseRef(ref);
  if (!parsed) return false;
  const owner =
    parsed.shelf === "npc" ? getNpcById(parsed.id)?.campaignId
    : parsed.shelf === "location" ? getLocation(parsed.id)?.campaignId
    : parsed.shelf === "faction" ? getFaction(parsed.id)?.campaignId
    : getLoreEntry(parsed.id)?.campaignId;
  return owner === campaignId;
}

export type EntityPatch = {
  name?: string;
  tagline?: string;
  text?: string;
  aliases?: string[];
  tags?: string[];
  portrait?: string;
  // A faction or a god the party has not heard of yet, said as it is made;
  // Factions shows it to them or hides it again.
  hidden?: boolean;
} & Partial<Pick<Entry, "typeId" | "folderId" | "canon" | "article" | "hiddenTruth" | "notes" | "fields" | "bindings" | "say" | "company" | "tactics" | "leadWays">>;

export type EntityResult = { entity: WorldEntity } | { error: string; status?: number; conflicts?: EntryConflict[]; entity?: WorldEntity };

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : undefined);
const cleanList = (value: unknown, max: number, each: number) =>
  Array.isArray(value) ? [...new Set(value.map((item) => clean(item, each)).filter((item): item is string => Boolean(item)))].slice(0, max) : undefined;

type Failure = { error: string; status?: number };

// Makes the record on a type's shelf. No overlay yet.
export function createRecord(campaignId: string, type: WorldType, input: { name?: unknown; tagline?: unknown; text?: unknown; hidden?: unknown; god?: unknown; reach?: unknown }): { ref: string } | Failure {
  const name = clean(input.name, 80) ?? "";
  if (!name) return { error: "An entry needs a name." };
  if (type.shelf === "npc") {
    if (listNpcs(campaignId).some((npc) => textKey(npc.name) === textKey(name))) return { error: `The Cast already has someone called ${name}.`, status: 409 };
    const outcome = normalizeNpcDraft({ name, trait: clean(input.tagline, 200) ?? "" });
    if ("error" in outcome) return { error: outcome.error };
    return { ref: refOf("npc", createNpcFromDraft(campaignId, outcome.draft).id) };
  }
  if (type.shelf === "location") {
    if (getLocationByName(campaignId, name)) return { error: `There is already a place called ${name}.`, status: 409 };
    const place = insertKnownLocation({ campaignId, name, layoutDescription: clean(input.text, 2_000) ?? "" });
    return place ? { ref: refOf("location", place.id) } : { error: "That place could not be made." };
  }
  if (type.shelf === "faction") {
    return { ref: refOf("faction", insertFaction(campaignId, { name, blurb: clean(input.tagline, 400) ?? "", kind: type.god || input.god === true ? "deity" : "faction", hidden: input.hidden === true, reach: type.god || input.god === true ? "" : normalizeReach(input.reach) || (type.reach ?? "") }).id) };
  }
  const lore = insertLoreEntry({ campaignId, category: type.loreCategory, title: name.slice(0, 120), body: clean(input.text, LORE_BODY_MAX) ?? "", tags: [], visibility: "party" });
  return { ref: refOf("lore", lore.id) };
}

// Writes what lives in the record's own row: its name, its line or its
// text, its aliases, tags and picture where the row has columns for them.
// `type`, when it was just chosen: the category a lore row files under, and
// whether a faction row is a god.
export function writeRecord(campaignId: string, ref: string, patch: EntityPatch, type?: WorldType): Failure | null {
  const parsed = parseRef(ref);
  if (!parsed || !ownedBy(campaignId, ref)) return { error: "No such entry in this workshop.", status: 404 };
  const { shelf, id } = parsed;
  const name = clean(patch.name, 80);
  const tags = cleanList(patch.tags, 8, 40);
  const aliases = cleanList(patch.aliases, 8, 80);
  const portrait = patch.portrait === undefined ? undefined : isUploadedImagePath(patch.portrait) ? patch.portrait : "";
  if (shelf === "npc") {
    const npc = getNpcById(id)!;
    if (name && textKey(name) !== textKey(npc.name) && listNpcs(campaignId).some((other) => textKey(other.name) === textKey(name))) {
      return { error: `The Cast already has someone called ${name}.`, status: 409 };
    }
    if (name || aliases) {
      const called = name || npc.name;
      renameNpc(id, called, (aliases ?? npc.aliases).filter((alias) => textKey(alias) !== textKey(called)));
    }
    if (patch.tagline !== undefined) {
      const outcome = normalizeNpcDraft({ ...draftFrom(getNpcById(id)! as Parameters<typeof draftFrom>[0]), trait: clean(patch.tagline, 200) ?? "" });
      if ("error" in outcome) return { error: outcome.error };
      updateNpcFromDraft(campaignId, id, outcome.draft);
    }
    if (portrait !== undefined) setNpcPortrait(id, portrait);
  } else if (shelf === "location") {
    if (name && !renameLocation(campaignId, id, name)) return { error: `There is already a place called ${name}.`, status: 409 };
    if (patch.text !== undefined) setLocationLayout(id, clean(patch.text, 2_000) ?? "");
    if (aliases) {
      // Never a name another place already answers to: the table finds a
      // place by its names, and two places must not share one.
      const others = new Set(listLocations(campaignId).filter((place) => place.id !== id).flatMap((place) => [place.name, ...place.aliases]).map(textKey));
      const own = textKey(getLocation(id)?.name ?? "");
      const kept = aliases.filter((alias) => textKey(alias) !== own && !others.has(textKey(alias)));
      getDatabase().prepare(`UPDATE locations SET aliases_json = ? WHERE id = ? AND campaign_id = ?`).run(JSON.stringify(kept), id, campaignId);
    }
  } else if (shelf === "faction") {
    if (type && !type.god && Object.values(getParty(campaignId).patrons).includes(id)) {
      return { error: `Someone at the table worships ${getFaction(id)!.name}. Change their patron before it stops being a god.`, status: 409 };
    }
    updateFaction(id, {
      ...(type ? { kind: type.god ? "deity" : "faction" } : {}),
      ...(name ? { name } : {}),
      ...(patch.tagline !== undefined ? { blurb: clean(patch.tagline, 400) ?? "" } : {}),
      ...(tags ? { tags } : {}),
      ...(portrait !== undefined ? { portraitPath: portrait } : {}),
    });
  } else {
    updateLoreEntry(id, {
      ...(name ? { title: name.slice(0, 120) } : {}),
      ...(patch.text !== undefined ? { body: clean(patch.text, LORE_BODY_MAX) ?? "" } : {}),
      ...(tags ? { tags } : {}),
      ...(portrait !== undefined ? { imagePath: portrait } : {}),
      ...(type ? { category: type.loreCategory } : {}),
    });
  }
  return null;
}

// The overlay after a patch. A type change stays on the record's shelf: a
// Character cannot become a place by a dropdown, because they are different
// rows. Field values are checked against the type: a number field keeps a
// number, a pick keeps one of its options.
export function nextEntry(doc: WorldDoc, ref: string, patch: EntityPatch): Entry {
  const { shelf, id } = parseRef(ref)!;
  const before = doc.entries[ref] ?? readEntry({});
  const typeId = patch.typeId && doc.types.some((type) => type.id === patch.typeId && type.shelf === shelf) ? patch.typeId : before.typeId;
  const fields = patch.fields === undefined ? { ...before.fields } : readEntry({ fields: patch.fields }).fields;
  const type = shelf === "faction" ? factionTypeFor(doc, { typeId, fields }, getFaction(id)?.kind === "deity") : typeFor(doc, shelf, typeId);
  for (const def of type.fields) {
    const value = fields[def.id];
    if (value === undefined) continue;
    const wrongKind = def.kind === "year" ? typeof value !== "object" : def.kind === "number" ? typeof value !== "number" : typeof value !== "string";
    if (wrongKind || (def.kind === "select" && !def.options.includes(value as string))) delete fields[def.id];
  }
  const folderId = patch.folderId ?? before.folderId;
  const portrait = patch.portrait === undefined ? undefined : isUploadedImagePath(patch.portrait) ? patch.portrait : "";
  return readEntry({
    ...before,
    // A lore entry with no type of its own keeps none: it files under its
    // row's category (typeFor). Saving the plainest type here pinned every
    // lore entry edited in the wiki to Other, whatever its category became.
    typeId: shelf !== "lore" ? type.id : typeId && doc.types.some((entry) => entry.id === typeId && entry.shelf === "lore") ? typeId : "",
    folderId: doc.folders.some((folder) => folder.id === folderId) ? folderId : "",
    canon: patch.canon ?? before.canon,
    article: patch.article ?? before.article,
    hiddenTruth: patch.hiddenTruth ?? before.hiddenTruth,
    notes: patch.notes ?? before.notes,
    say: patch.say ?? before.say,
    // Read off the row as it is now: an entry that became a god, or a lore
    // entry filed out of Cultures, keeps no company to field.
    ...(keepsCompany(shelf, { deity: Boolean(type.god), category: shelf === "lore" ? getLoreEntry(id)?.category : undefined })
      ? {
          company: patch.company === undefined ? before.company : readCompany(patch.company),
          // How they fight goes with the company: kept by the same two.
          tactics: patch.tactics === undefined ? before.tactics : readCompanyTactics(patch.tactics),
          // And how a side of theirs is led (company.ts companyLeadWaysSlot).
          leadWays: patch.leadWays === undefined ? before.leadWays : patch.leadWays,
        }
      : { company: undefined, tactics: undefined, leadWays: undefined }),
    fields,
    aliases: shelf === "npc" ? [] : cleanList(patch.aliases, 8, 80) ?? before.aliases,
    tags: shelf === "npc" || shelf === "location" ? cleanList(patch.tags, 8, 40) ?? before.tags : [],
    image: shelf === "location" && portrait !== undefined ? portrait : before.image,
    // A Cast member's stat block is its own row's (Npc.statBlock): it takes
    // no links of its own. Battle maps and encounters are a place's alone.
    bindings: shelf === "npc" ? [] : (patch.bindings === undefined ? before.bindings : readBindings(patch.bindings)).filter((binding) => shelf === "location" || !isPlaceBinding(binding.kind)),
  });
}

// A link added by this patch must name a record this table can use: the
// author's own, or the rulebook's; for a place's battle map or encounter, a
// row of this same campaign. Links the entry already had are kept as they
// are, found or not, so a record removed later never blocks a save.
const UNUSABLE: Record<Binding["kind"], string> = {
  monster: "That stat block is not one this table can use.",
  item: "That item is not one this table can use.",
  map: "That battle map is not one of this table's prepared maps.",
  encounter: "That encounter is not one of this table's prepared encounters.",
};
function unusableLink(campaignId: string, shelf: Shelf | undefined, before: Entry | undefined, patch: EntityPatch): Failure | null {
  if (patch.company !== undefined) {
    const had = new Set(companyOf(before).map((row) => row.ref));
    for (const row of readCompany(patch.company)) {
      if (!had.has(row.ref) && !companyRefFound(campaignId, row.ref)) return { error: UNUSABLE.monster, status: 400 };
    }
  }
  if (patch.bindings === undefined) return null;
  const had = new Set((before?.bindings ?? []).map((binding) => `${binding.kind}|${binding.ref}`));
  for (const binding of readBindings(patch.bindings)) {
    if (had.has(`${binding.kind}|${binding.ref}`)) continue;
    if (isPlaceBinding(binding.kind) && shelf !== "location") return { error: "Only a place has battle maps and encounters.", status: 400 };
    if (!resolveBinding(campaignId, binding).found) return { error: UNUSABLE[binding.kind], status: 400 };
  }
  return null;
}

function entityOf(campaignId: string, doc: WorldDoc, ref: string): EntityResult {
  const entity = worldEntities(campaignId, doc).find((entry) => entry.ref === ref);
  return entity ? { entity } : { error: "The entry went missing.", status: 404 };
}

// A new entry of a type: the record on the type's shelf, and its overlay.
export function createWorldEntity(campaignId: string, sent: { typeId?: unknown; name?: unknown } & EntityPatch): EntityResult {
  const doc = getWorldDoc(campaignId);
  const type = doc.types.find((entry) => entry.id === sent.typeId) ?? doc.types[0];
  const input = oneLoreText(type.shelf, sent);
  const refused = unusableLink(campaignId, type.shelf, undefined, input);
  if (refused) return refused;
  const made = createRecord(campaignId, type, input);
  if ("error" in made) return made;
  const failed = writeRecord(campaignId, made.ref, { aliases: input.aliases, tags: input.tags, portrait: input.portrait });
  if (failed) return failed;
  doc.entries[made.ref] = nextEntry(doc, made.ref, {
    typeId: type.id,
    folderId: input.folderId,
    canon: input.canon,
    article: input.article,
    hiddenTruth: input.hiddenTruth,
    notes: input.notes,
    say: input.say,
    fields: input.fields,
    aliases: input.aliases,
    tags: input.tags,
    portrait: input.portrait,
    bindings: input.bindings,
    company: input.company,
    tactics: input.tactics,
    leadWays: input.leadWays,
  });
  saveWorldDoc(campaignId, doc);
  return entityOf(campaignId, doc, made.ref);
}

// One World link set into play (audit finding WF-12): a Cast member's
// "member of" link becomes their faction, a "lives in" or "located in"
// link their home, by the place's name as the Cast keeps it. Only when the
// author picks that link; a false belief never, a hidden truth only with
// `truth`. The link and the rest of the record are left as they are.
export function applyPlayLink(campaignId: string, ref: string, field: PlayField, linkId: string, truth: boolean): EntityResult {
  const parsed = parseRef(ref);
  // A place's "located in" link becomes the bigger place it is part of, by
  // the same step and the same checks as the region map's "Part of"
  // (setLocationParent: another place of this realm, never one of its own
  // parts).
  if (field === "parent") {
    const place = parsed?.shelf === "location" ? getLocation(parsed.id) : null;
    if (!place || place.campaignId !== campaignId) return { error: "Only a place is part of a bigger place.", status: 404 };
    const doc = getWorldDoc(campaignId);
    const chosen = playLink(doc, ref, field, linkId, truth);
    if ("error" in chosen) return { error: chosen.error, status: 400 };
    const bigger = getLocation(parseRef(chosen.link.to)!.id);
    if (!bigger || bigger.campaignId !== campaignId) return { error: "That place is not in this world any more.", status: 404 };
    const filed = setLocationParent(campaignId, place.id, bigger.name);
    if ("error" in filed) return { error: filed.error, status: 400 };
    return entityOf(campaignId, doc, ref);
  }
  const npc = parsed?.shelf === "npc" ? getNpcById(parsed.id) : null;
  if (!npc || npc.campaignId !== campaignId) return { error: "Only a Cast member has a faction and a home in play.", status: 404 };
  const doc = getWorldDoc(campaignId);
  const chosen = playLink(doc, ref, field, linkId, truth);
  if ("error" in chosen) return { error: chosen.error, status: 400 };
  const target = parseRef(chosen.link.to)!;
  if (field === "faction") {
    const faction = getFaction(target.id);
    if (!faction || faction.campaignId !== campaignId) return { error: "That faction is not in this world any more.", status: 404 };
    setNpcPlace(npc.id, { factionId: faction.id });
  } else {
    const place = getLocation(target.id);
    if (!place || place.campaignId !== campaignId) return { error: "That place is not in this world any more.", status: 404 };
    setNpcPlace(npc.id, { location: place.name });
  }
  return entityOf(campaignId, doc, ref);
}

// "Give it a World entry", from a stat block or an item in its own tool
// (audit finding WF-08): a lore entry named for the record and already
// linked to it, so a monster made in the Bestiary has an article to return
// to and a way into a fight. A record some entry already links to gets that
// entry back rather than a second one. A creature files under a lore type
// the author named for creatures, an item under Artifact or one named for
// items, and otherwise under the shelf's plainest type.
export function createEntryForRecord(campaignId: string, binding: Binding): EntityResult {
  const resolved = resolveBinding(campaignId, binding);
  if (!resolved.found) return { error: binding.kind === "monster" ? "That stat block is not one this table can use." : "That item is not one this table can use.", status: 400 };
  const doc = getWorldDoc(campaignId);
  const already = entriesBoundTo(campaignId, doc, binding.kind, binding.ref)[0];
  if (already) return entityOf(campaignId, doc, already.ref);
  const lore = doc.types.filter((type) => type.shelf === "lore");
  const named = binding.kind === "monster" ? /creature|monster|beast/i : /artifact|item|treasure/i;
  const type = lore.find((entry) => named.test(entry.name)) ?? typeFor(doc, "lore", "");
  if (!lore.some((entry) => entry.id === type.id)) return { error: "This world has no lore type to file it under. Add one in Types.", status: 400 };
  return createWorldEntity(campaignId, { typeId: type.id, name: resolved.name, bindings: [{ kind: binding.kind, ref: binding.ref }] });
}

// One more battle map or encounter for a place (M4): the link added to what
// the place has now, read from the stored document rather than from what a
// page opened with, since the record was made a moment ago by the same
// request (src/app/api/campaigns/[campaignId]/world/entities/[ref]/battle-maps).
export function linkToPlace(campaignId: string, ref: string, binding: Binding): EntityResult {
  if (parseRef(ref)?.shelf !== "location" || !isPlaceBinding(binding.kind)) return { error: "Only a place has battle maps and encounters.", status: 400 };
  if (!ownedBy(campaignId, ref)) return { error: "No such place in this world.", status: 404 };
  const had = getWorldDoc(campaignId).entries[ref]?.bindings ?? [];
  if (had.some((entry) => entry.kind === binding.kind && entry.ref === binding.ref)) return entityOf(campaignId, getWorldDoc(campaignId), ref);
  if (had.length >= BINDINGS_MAX) return { error: `A place links to ${BINDINGS_MAX} records at most. Unlink one first.`, status: 400 };
  return updateWorldEntity(campaignId, ref, { bindings: [...had, binding] });
}

// A lore entry's account is its body (src/lib/worldforge/account.ts): an
// article sent for one, with no body beside it, is written as the body. An
// article sent with a body, or an empty one, is kept as sent, which is how
// the editor keeps or clears an older article an import left.
function oneLoreText<T extends EntityPatch>(shelf: Shelf | undefined, patch: T): T {
  return shelf === "lore" && patch.article && patch.text === undefined ? { ...patch, text: patch.article, article: "" } : patch;
}

// With a base, the patch is checked against what the entry holds now (see
// src/lib/worldforge/entry-merge.ts): another author's change to a field
// this patch leaves alone survives, and a field both changed differently
// is reported with nothing written. Without one it is written as sent.
export function updateWorldEntity(campaignId: string, ref: string, input: EntityPatch & { base?: unknown }): EntityResult {
  const { base, ...sent } = input;
  const shelf = parseRef(ref)?.shelf;
  let patch: EntityPatch = oneLoreText(shelf, sent);
  const doc = getWorldDoc(campaignId);
  if (base && typeof base === "object" && !Array.isArray(base)) {
    const now = worldEntities(campaignId, doc).find((entry) => entry.ref === ref);
    if (!now) return { error: "No such entry in this workshop.", status: 404 };
    const merged = mergeAgainst(doc, editableOf(doc, now), sent as Partial<Editable>, base as Partial<Editable>);
    if ("conflicts" in merged) {
      const names = merged.conflicts.map((conflict) => conflict.label).join(", ");
      return {
        error: `Someone else changed ${names} while you were editing. Nothing was saved yet; your draft is kept.`,
        status: 409,
        conflicts: merged.conflicts,
        entity: now,
      };
    }
    // The form's own words: a lore entry's article sent alone is the older
    // article it keeps beside the body (src/lib/worldforge/account.ts),
    // not a new body.
    patch = merged.patch as EntityPatch;
  }
  return writeEntity(campaignId, doc, ref, patch);
}

// Writes a patch to one entry. On an entry a reimport kept values on, what
// it held before and after the write says whether the author took the
// import's version or went back to their own (src/lib/worldforge/
// import-kept.ts); `using` is the value "Use the import's version" wrote.
function writeEntity(campaignId: string, doc: WorldDoc, ref: string, patch: EntityPatch, using?: string): EntityResult {
  const refused = unusableLink(campaignId, parseRef(ref)?.shelf, doc.entries[ref], patch);
  if (refused) return refused;
  const origin = doc.origins?.[originKey("entries", ref)];
  const before = origin?.kept ? keptEntity(campaignId, doc, ref) : undefined;
  // The entry as the editor last saved it, for "Earlier versions"
  // (src/lib/db/record-versions.ts), read before the record is written.
  const was = worldEntities(campaignId, doc).find((entity) => entity.ref === ref);
  // A faction's type is read off its row, so only going from a god's type to
  // another kind's, or back, says anything about the row.
  const chosen = patch.typeId ? doc.types.find((type) => type.id === patch.typeId && type.shelf === was?.shelf) : undefined;
  const now = doc.types.find((type) => type.id === was?.entry.typeId);
  const type = chosen && (chosen.shelf === "lore" || Boolean(chosen.god) !== Boolean(now?.god)) ? chosen : undefined;
  const wasSavedAt = recordSavedAt(ref);
  const failed = writeRecord(campaignId, ref, patch, type);
  if (failed) return failed;
  doc.entries[ref] = nextEntry(doc, ref, patch);
  const after = before ? keptEntity(campaignId, doc, ref) : undefined;
  if (origin && before && after) {
    const next = keptAfterWrite(origin, before, after, using);
    origin.at = next.at;
    if (next.kept) origin.kept = next.kept;
    else delete origin.kept;
  }
  saveWorldDoc(campaignId, doc);
  const result = entityOf(campaignId, doc, ref);
  const saved = "entity" in result ? result.entity : undefined;
  if (was && saved) {
    keepRecordVersion("world", campaignId, ref, { name: was.name, data: editableOf(doc, was), savedAt: wasSavedAt }, { name: saved.name, data: editableOf(doc, saved) });
  }
  return result;
}

// When the record behind an entry was last saved: the time an earlier
// version is listed under.
function recordSavedAt(ref: string): string | undefined {
  const parsed = parseRef(ref);
  if (!parsed) return undefined;
  const table = { npc: "npcs", location: "locations", faction: "factions", lore: "lore_entries" }[parsed.shelf];
  const row = getDatabase().prepare(`SELECT updated_at FROM ${table} WHERE id = ?`).get(parsed.id) as { updated_at?: string } | undefined;
  return row?.updated_at;
}

// The author's choice on a value a reimport kept (import-kept.ts): "use"
// writes the import's version, keeping the one it replaced; "restore"
// writes that one back; "dismiss" ("Keep mine", or "Keep the import's"
// once taken) clears the record and changes nothing else. Writes go
// through writeEntity, so the record follows what the entry holds; a "use"
// the entry could not take whole, or at all, is marked so (`landed`).
export type KeptChoice = "use" | "restore" | "dismiss";

export function settleKept(campaignId: string, ref: string, key: string, choice: KeptChoice): EntityResult {
  const doc = getWorldDoc(campaignId);
  const origin = doc.origins?.[originKey("entries", ref)];
  const kept = origin?.kept?.[key];
  const entity = kept ? keptEntity(campaignId, doc, ref) : undefined;
  if (!origin?.kept || !kept || !entity) return { error: "Nothing from an import is kept beside that.", status: 404 };
  if (choice === "dismiss") {
    delete origin.kept[key];
    if (!Object.keys(origin.kept).length) delete origin.kept;
    saveWorldDoc(campaignId, doc);
    return entityOf(campaignId, doc, ref);
  }
  if (choice === "use" ? kept.taken : !kept.taken) {
    return { error: choice === "use" ? "The import's version is already in use." : "Your version is already in use.", status: 409 };
  }
  return writeEntity(campaignId, doc, ref, patchFor(entity, key, choice === "use" ? kept.theirs : kept.mine) as EntityPatch, choice === "use" ? key : undefined);
}

// Deletes the record itself (the Cast member, the place, the faction, the
// lore entry) and everything in the document that pointed at it.
export function deleteWorldEntity(campaignId: string, ref: string): boolean {
  const parsed = parseRef(ref);
  if (!parsed || !ownedBy(campaignId, ref)) return false;
  const { shelf, id } = parsed;
  if (shelf === "npc") deleteNpc(id);
  else if (shelf === "location") getDatabase().prepare(`DELETE FROM locations WHERE id = ? AND campaign_id = ?`).run(id, campaignId);
  else if (shelf === "faction") deleteFaction(id);
  else deleteLoreEntry(id);
  const doc = getWorldDoc(campaignId);
  const live = new Set(worldEntities(campaignId, doc).map((entity) => entity.ref));
  saveWorldDoc(campaignId, pruneDoc(doc, live));
  forgetRecordVersions("world", campaignId, ref);
  return true;
}

// The other names a lore entry is found by (src/lib/dm/lore-keys-logic.ts),
// written from the Lore panel. WorldForge keeps a lore entry's aliases on
// its entry, so the wiki and the Lore panel edit one list. A campaign with
// no WorldForge yet gets one only when there is a name to keep.
export function setLoreAliases(campaignId: string, loreId: string, aliases: string[]): void {
  const ref = refOf("lore", loreId);
  const doc = getWorldDoc(campaignId);
  if (!doc.entries[ref] && !aliases.length) return;
  doc.entries[ref] = nextEntry(doc, ref, { aliases });
  saveWorldDoc(campaignId, doc);
}

// Each lore entry's aliases by its id, for the Lore panel and the turn's
// keys. Empty for a campaign with no WorldForge.
export function loreAliasesOf(campaignId: string, doc?: WorldDoc): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!doc && !hasWorldDoc(campaignId)) return out;
  for (const [ref, entry] of Object.entries((doc ?? getWorldDoc(campaignId)).entries)) {
    const parsed = parseRef(ref);
    if (parsed?.shelf === "lore" && entry.aliases.length) out.set(parsed.id, entry.aliases);
  }
  return out;
}

// How each record of one shelf is said, by the record's id, for the routes
// that answer with the shelf's own records (src/lib/worldforge/say.ts).
// Empty for a campaign with no WorldForge.
export function saysOf(campaignId: string, shelf: Shelf): Map<string, string> {
  return hasWorldDoc(campaignId) ? saysOnShelf(getWorldDoc(campaignId).entries, shelf) : new Map();
}

// How many things the workshop's WorldForge holds beyond its records, for
// the hub card.
export function worldCounts(campaignId: string): { entries: number; links: number; events: number; secrets: number; maps: number } {
  const { doc, entities } = worldView(campaignId);
  return { entries: entities.length, links: doc.links.length, events: doc.events.length, secrets: doc.secrets.length, maps: doc.maps.length };
}

// ---- a secret told to the party ----

// The player characters a secret can be told to: the party's own heroes.
// An ally the GM plays reads nothing, so it is not one of them.
export function tellableCharacters(campaignId: string): Array<{ id: string; name: string }> {
  return listSheets(campaignId)
    .filter((sheet) => !sheet.isCompanion)
    .map((sheet) => ({ id: sheet.id, name: sheet.name }));
}

// The characters asked for, each one of this party's; null when one is not.
function partyCharacters(campaignId: string, asked: readonly string[]): string[] | null {
  const party = new Set(tellableCharacters(campaignId).map((sheet) => sheet.id));
  const ids = [...new Set(asked)];
  return ids.every((id) => party.has(id)) ? ids : null;
}

// "Reveal to the party" at a table (audit WF-10): the words the story
// authority chose become a lore entry the whole table reads, and the secret
// is marked learned with the record of when and where it was told. All of it
// is this campaign's own copy: a world brought in from a workshop was copied
// (src/lib/db/content-import.ts), so the workshop's secret is not touched.
// One reveal per secret; a second is refused with the first entry named.
//
// `characters`: told to these characters only. The entry is the same one,
// read by whoever plays them (src/lib/db/world-publication.ts loreStanding),
// the secret records them, and the party as a whole still does not know:
// tellSecret tells more of them, or the rest.
export function revealSecret(
  campaignId: string,
  secretId: string,
  told: { title: string; body: string; category?: WorldLoreCategory },
  characters: readonly string[] = [],
): { secret: Secret; entry: WorldLoreEntry } | Failure {
  const doc = getWorldDoc(campaignId);
  const secret = doc.secrets.find((entry) => entry.id === secretId);
  if (!secret) return { error: "No such secret in this world.", status: 404 };
  if (secret.revealedAs && getLoreEntry(parseRef(secret.revealedAs)?.id ?? "")?.campaignId === campaignId) {
    return { error: "The party has already been told this one.", status: 409 };
  }
  // A secret the party knows already, by its switch or by play, is nobody's
  // to be told in private: the words would be read by all of them.
  if (characters.length && (secret.partyKnows || playLearnedSecrets(campaignId, doc).has(secretId))) {
    return { error: "The party has already been told this one.", status: 409 };
  }
  const toldTo = partyCharacters(campaignId, characters);
  if (!toldTo) return { error: "Pick characters of this party.", status: 400 };
  const made = insertLoreEntry({ campaignId, category: told.category ?? "other", title: told.title, body: told.body, tags: [], visibility: "party" });
  const { toldTo: _before, ...rest } = secret;
  void _before;
  const revealed: Secret = { ...rest, partyKnows: toldTo.length === 0, revealedAt: new Date().toISOString(), revealedAs: refOf("lore", made.id), ...(toldTo.length ? { toldTo } : {}) };
  saveWorldDoc(campaignId, { ...doc, secrets: doc.secrets.map((row) => (row.id === secretId ? revealed : row)) });
  // Read again: who reads the entry follows the secret just saved.
  return { secret: revealed, entry: getLoreEntry(made.id) ?? made };
}

// A secret some characters were told, told to more of them or (null) to the
// rest: the same lore entry widens, and with the rest told the secret is the
// party's. Refused for a secret nobody was told one by one.
export function tellSecret(campaignId: string, secretId: string, to: readonly string[] | null): { secret: Secret; entry: WorldLoreEntry } | Failure {
  const doc = getWorldDoc(campaignId);
  const secret = doc.secrets.find((entry) => entry.id === secretId);
  if (!secret) return { error: "No such secret in this world.", status: 404 };
  const entry = getLoreEntry(parseRef(secret.revealedAs)?.id ?? "");
  if (!secret.toldTo?.length || entry?.campaignId !== campaignId) {
    return { error: "Nobody has been told this one yet. Reveal it first.", status: 409 };
  }
  const { toldTo: known, ...rest } = secret;
  let next: Secret;
  if (!to) {
    next = { ...rest, partyKnows: true, revealedAt: new Date().toISOString() };
  } else {
    const more = partyCharacters(campaignId, to);
    if (!more?.length) return { error: "Pick characters of this party.", status: 400 };
    next = { ...rest, toldTo: [...new Set([...known, ...more])] };
  }
  // An entry taken back to the GM's eyes since is told again with it. The
  // secret still keeps it to those who were told, so this opens it no wider.
  if (entry.visibility === "dm") updateLoreEntry(entry.id, { visibility: "party" });
  saveWorldDoc(campaignId, { ...doc, secrets: doc.secrets.map((row) => (row.id === secretId ? next : row)) });
  return { secret: next, entry: getLoreEntry(entry.id) ?? entry };
}
