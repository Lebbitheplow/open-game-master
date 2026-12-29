import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import { getContentDb } from "@/lib/content/db";
import { withCurrentEntrySpells } from "@/lib/characters/former-spell-names";
import { repairedWeight } from "@/lib/content/item-weights";
import { gearFromHomebrewData, itemGrowthOf } from "@/lib/homebrew/gear";
import { grownGear } from "@/lib/homebrew/item-growth";
import { enhancedSnapshot, readEnhancement } from "@/lib/homebrew/enhancement-data";
import { workshopClassFrom, type WorkshopClass } from "@/lib/homebrew/class-data";
import { workshopClassName } from "@/lib/classes/workshop-registry";
import { registerWorkshopClassesFrom } from "@/lib/db/workshop-class-sync";
import { SRD_ARMOR } from "@/lib/srd/armor";
import { magicItemNamed } from "@/lib/srd/magic-items";
import { matchGear } from "@/lib/srd/adventuring-gear";
import { SRD_WEAPONS } from "@/lib/srd/weapons";
import type { CreateHomebrewInput, HomebrewKind } from "@/lib/schemas/homebrew";
import type { EquipmentItem } from "@/lib/schemas/sheet";
import { slugOf, textKey } from "@/lib/language/text-logic";
import { readSpeciesPictures, type SpeciesLook } from "@/lib/homebrew/species-pictures-logic";
import { mergeProvenance, readProvenance, withProvenance, type Provenance } from "@/lib/provenance/provenance-logic";

export type HomebrewEntry = {
  id: string;
  userId: string;
  kind: HomebrewKind;
  slug: string;
  name: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  // When its author forgot it, or null. A forgotten entry is off the shelf
  // and out of every picker; what already carries it keeps its rules.
  archivedAt: string | null;
  // Who saved it last, when a co-author of a shared workshop did or the
  // owner did since co-authors could (src/lib/db/workshop-coauthors.ts);
  // absent for an entry saved before.
  updatedBy?: string | null;
};

type HomebrewRow = {
  id: string;
  user_id: string;
  kind: HomebrewKind;
  slug: string;
  name: string;
  data_json: string;
  created_at: string;
  updated_at: string;
  archived_at?: string | null;
  updated_by?: string | null;
};

function mapEntry(row: HomebrewRow): HomebrewEntry {
  const data = withCurrentEntrySpells(row.kind, row.data_json, parseJson<Record<string, unknown>>(row.data_json, {}));
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind,
    slug: row.slug,
    name: row.name,
    data: row.kind === "item" ? withRepairedWeight(row.name, data) : data,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at ?? null,
    ...(row.updated_by ? { updatedBy: row.updated_by } : {}),
  };
}

// Records who made a save, after it: the shelf's owner, or a co-author of a
// workshop that reads this shelf (src/lib/db/workshop-coauthors.ts).
export function markHomebrewEditor(id: string, userId: string): void {
  getDatabase().prepare(`UPDATE homebrew_entries SET updated_by = ? WHERE id = ?`).run(userId, id);
}

// A copy of a catalog item took the catalog's weight, and packs built before
// issue #205 had a dart at 14 lb: that one number is put right on read,
// whatever the copy was renamed to (its copiedFrom names the original).
// A weight its author changed is theirs and stays.
function withRepairedWeight(name: string, data: Record<string, unknown>): Record<string, unknown> {
  if (typeof data.weight !== "number") {
    return data;
  }
  const from = data.copiedFrom as { name?: unknown } | undefined;
  const original = typeof from?.name === "string" ? from.name : name;
  const weight = repairedWeight(original, data.weight);
  if (weight === data.weight) {
    return data;
  }
  const repaired = { ...data };
  if (weight === undefined) {
    delete repaired.weight;
  } else {
    repaired.weight = weight;
  }
  return repaired;
}

function slugify(value: string) {
  return slugOf(value).slice(0, 60) || "entry";
}

// A user's shelf. `archived`: false (the default) leaves forgotten entries
// out, which is what every picker and list wants; true reads them too, for
// play, where a sheet or a table that already carries one keeps its rules;
// "only" lists the forgotten ones, for the shelf's Forgotten view.
export function listHomebrew(userId: string, kind?: HomebrewKind, options: { archived?: boolean | "only" } = {}): HomebrewEntry[] {
  const db = getDatabase();
  const archived = options.archived ?? false;
  const filter = archived === "only" ? " AND archived_at IS NOT NULL" : archived ? "" : " AND archived_at IS NULL";
  const rows = (
    kind
      ? db
          .prepare(`SELECT * FROM homebrew_entries WHERE user_id = ? AND kind = ?${filter} ORDER BY name`)
          .all(userId, kind)
      : db.prepare(`SELECT * FROM homebrew_entries WHERE user_id = ?${filter} ORDER BY kind, name`).all(userId)
  ) as HomebrewRow[];
  // A live entry is listed before a forgotten one of the same name, so the
  // first match by name is always the live one.
  return rows.map(mapEntry).sort((a, b) => Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt)));
}

export function getHomebrew(userId: string, id: string): HomebrewEntry | null {
  const row = getDatabase()
    .prepare(`SELECT * FROM homebrew_entries WHERE id = ? AND user_id = ?`)
    .get(id, userId) as HomebrewRow | undefined;
  return row ? mapEntry(row) : null;
}

// An entry of one of these authors by kind and slug (the slug createHomebrew
// derives from the name), the first author's first; forgotten ones too,
// since what reads a name in play still answers for it.
export function findHomebrewBySlug(userIds: string[], kind: HomebrewKind, slug: string): HomebrewEntry | null {
  const wanted = slug.trim().toLowerCase();
  for (const userId of [...new Set(userIds.filter(Boolean))]) {
    const row = getDatabase()
      .prepare(`SELECT * FROM homebrew_entries WHERE user_id = ? AND kind = ? AND slug = ? ORDER BY archived_at IS NOT NULL LIMIT 1`)
      .get(userId, kind, wanted) as HomebrewRow | undefined;
    if (row) {
      return mapEntry(row);
    }
  }
  return null;
}

// An entry by id whoever wrote it: for the readers that check who may see
// it themselves (a species' face route, src/lib/db/species-faces.ts).
export function getHomebrewById(id: string): HomebrewEntry | null {
  const row = getDatabase().prepare(`SELECT * FROM homebrew_entries WHERE id = ?`).get(id) as HomebrewRow | undefined;
  return row ? mapEntry(row) : null;
}

// One of a species' pictures set or taken away (issue 1375), written beside
// whatever else the entry holds: a picture painted while its author kept
// editing lands without undoing their edits, and their save does not undo
// the picture (the PATCH route keeps the stored pictures).
export function setSpeciesPicture(userId: string, id: string, look: SpeciesLook, url: string | null): HomebrewEntry | null {
  const existing = getHomebrew(userId, id);
  if (!existing || existing.kind !== "race") {
    return null;
  }
  const pictures = { ...readSpeciesPictures(existing.data.pictures) };
  if (url) {
    pictures[look] = url;
  } else {
    delete pictures[look];
  }
  const data = { ...existing.data };
  if (Object.keys(pictures).length) {
    data.pictures = pictures;
  } else {
    delete data.pictures;
  }
  return updateHomebrew(userId, id, { data });
}

// An entry by id when it belongs to one of these authors.
export function getAuthorsHomebrew(userIds: string[], id: string): HomebrewEntry | null {
  for (const userId of [...new Set(userIds.filter(Boolean))]) {
    const entry = getHomebrew(userId, id);
    if (entry) {
      return entry;
    }
  }
  return null;
}

// `provenance`: where the entry came from when its data does not say
// (src/lib/provenance/provenance-logic.ts). What the data carries is read
// back through its schema either way, so a bundle cannot store anything
// else under the key.
export function createHomebrew(userId: string, input: CreateHomebrewInput, options: { provenance?: Provenance | null } = {}): HomebrewEntry {
  const db = getDatabase();
  input = { ...input, data: withProvenance(input.data, readProvenance(input.data.provenance) ?? options.provenance ?? null) };
  const id = crypto.randomUUID();
  const base = slugify(input.name);
  // Keep the (user, kind, slug) key unique by suffixing on collision.
  let slug = base;
  for (let attempt = 2; attempt < 50; attempt += 1) {
    const clash = db
      .prepare(`SELECT 1 FROM homebrew_entries WHERE user_id = ? AND kind = ? AND slug = ?`)
      .get(userId, input.kind, slug);
    if (!clash) {
      break;
    }
    slug = `${base}-${attempt}`;
  }
  const now = nowIso();
  db.prepare(
    `
      INSERT INTO homebrew_entries (id, user_id, kind, slug, name, data_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
  ).run(id, userId, input.kind, slug, input.name, JSON.stringify(input.data), now, now);
  const entry = getHomebrew(userId, id);
  if (!entry) {
    throw new Error("Failed to create homebrew entry.");
  }
  if (teachesOrHoldsPools(entry.kind)) {
    syncWorkshopClasses();
  }
  return entry;
}

// A table's workshop classes, for the browser (or one person's shelf): every
// one its authors keep, the forgotten ones too, since a sheet may hold one.
export function workshopClassesFor(userIds: string[]): WorkshopClass[] {
  return [...new Set(userIds)]
    .flatMap((userId) => listHomebrew(userId, "class", { archived: true }))
    .flatMap((entry) => workshopClassFrom(entry) ?? []);
}

// Every class kept in any workshop, registered with the engines
// (src/lib/classes/index.ts registerWorkshopClasses), so a sheet holding one
// is read as a bundled class's is. Who may pick one is the catalog's question
// (src/lib/characters/catalog.ts); a forgotten class still answers for the
// sheets that hold it. Run at start-up and after any write to a class.
// The kinds a write to which changes what the engines count: a class, and
// the option pools and the subclasses that teach them (src/lib/srd/workshop-pools.ts).
function teachesOrHoldsPools(kind: string): boolean {
  return kind === "class" || kind === "archetype" || kind === "option_pool";
}

export function syncWorkshopClasses(): void {
  registerWorkshopClassesFrom(getDatabase());
}

export function updateHomebrew(
  userId: string,
  id: string,
  patch: { name?: string; data?: Record<string, unknown> },
): HomebrewEntry | null {
  const existing = getHomebrew(userId, id);
  if (!existing) {
    return null;
  }
  // Where it came from is kept whatever the save sends: the origin stays,
  // and a model's part, once said, is never unsaid
  // (provenance-logic.ts mergeProvenance).
  const data = patch.data ? withProvenance(patch.data, mergeProvenance(existing.data.provenance, patch.data.provenance)) : existing.data;
  getDatabase()
    .prepare(`UPDATE homebrew_entries SET name = ?, data_json = ?, updated_at = ? WHERE id = ?`)
    .run(
      patch.name ?? existing.name,
      JSON.stringify(data),
      nowIso(),
      id,
    );
  if (teachesOrHoldsPools(existing.kind)) {
    syncWorkshopClasses();
  }
  return getHomebrew(userId, id);
}

// ---- homebrew gear on a sheet ----

function gearKey(value: string): string {
  return textKey(value.replace(/[+-]\d+/g, " "));
}

// Every SRD weapon and suit of armor, keyed like gearKey. Both tables are
// fixed, and keying their fifty names again for each item on each sheet
// read was most of what reading a sheet cost (a third of opening a table,
// half of every board refresh).
let srdGearNames: Set<string> | null = null;

function publishedSrdNames(): Set<string> {
  return (srdGearNames ??= new Set([...SRD_WEAPONS, ...SRD_ARMOR].map((gear) => gearKey(gear.name))));
}

let packItemNames: Set<string> | null = null;

// Every item name the content pack publishes, keyed like gearKey. Read once;
// an install without the pack has only the bundled tables to go by.
function publishedPackNames(): Set<string> {
  if (packItemNames) {
    return packItemNames;
  }
  const names = new Set<string>();
  const db = getContentDb();
  if (db) {
    for (const row of db.prepare(`SELECT name FROM items`).all() as Array<{ name: string }>) {
      names.add(gearKey(row.name));
    }
  }
  packItemNames = names;
  return names;
}

// Whether a name belongs to gear the game already publishes: an SRD weapon
// or suit of armor, a magic item, or an item in the content pack. A homebrew
// entry may share such a name in the workshop, and it never changes what the
// published thing does on a sheet: a dagger is 1d4 at every table.
export function isPublishedGearName(name: string): boolean {
  const key = gearKey(name);
  if (!key) {
    return false;
  }
  return publishedSrdNames().has(key) || magicItemNamed(name) !== null || publishedPackNames().has(key);
}

// Whether the rules at this table know an item by that name: published gear,
// the SRD's adventuring gear, or an item in the workshop of whoever runs it.
// A name they know that a character lacks is the game saying no; one nobody
// knows is a call to fix.
export function isTableGearName(campaignId: string, name: string): boolean {
  return isPublishedGearName(name) || matchGear(name) !== null || tableItemEntry(campaignId, name) !== null;
}

// The workshop entry an item of that name is at this table, as a sheet's
// line finds it (hydrateHomebrewGear): an entry of whoever runs the table,
// never one under a published gear name, which stays the published thing.
// What such an item heals and the spell it holds are its entry's.
export function tableItemEntry(campaignId: string, name: string): HomebrewEntry | null {
  if (isPublishedGearName(name)) {
    return null;
  }
  const wanted = textKey(name);
  for (const author of tableAuthors(campaignId)) {
    const entry = listHomebrew(author, "item", { archived: true }).find((candidate) => textKey(candidate.name) === wanted);
    if (entry) {
      return entry;
    }
  }
  return null;
}

// The workshop item entry a carried row is at this table, as
// hydrateHomebrewGear finds it: by its `homebrew:` slug, else by its name.
export function tableRowEntry(campaignId: string, row: Pick<EquipmentItem, "name" | "slug">): HomebrewEntry | null {
  return rowEntryFinder(campaignId)(row);
}

// The same for a whole pack of rows: the workshop is read once, and not at
// all when every row is a published item.
export function rowEntryFinder(campaignId: string): (row: Pick<EquipmentItem, "name" | "slug">) => HomebrewEntry | null {
  let entries: HomebrewEntry[] | null = null;
  const load = () => (entries ??= tableAuthors(campaignId).flatMap((author) => listHomebrew(author, "item", { archived: true })));
  return (row) => {
    const slugId = row.slug?.startsWith("homebrew:") ? row.slug.slice("homebrew:".length) : null;
    if (slugId) {
      return load().find((candidate) => candidate.id === slugId) ?? null;
    }
    if (isPublishedGearName(row.name)) {
      return null;
    }
    const wanted = textKey(row.name);
    return load().find((candidate) => textKey(candidate.name) === wanted) ?? null;
  };
}

// The table's enhancement entry of that id, or by name, the live one first.
export function tableEnhancement(campaignId: string, idOrName: string): HomebrewEntry | null {
  const wanted = textKey(idOrName);
  for (const author of tableAuthors(campaignId)) {
    const entry = listHomebrew(author, "enhancement").find((candidate) => candidate.id === idOrName || textKey(candidate.name) === wanted);
    if (entry) {
      return entry;
    }
  }
  return null;
}

// Whose workshop counts at a table: whoever runs it. The owner made the
// campaign and the DM seats referee it; a player's own entries are theirs to
// write and the table's to admit, which a DM does by keeping the entry.
//
// A test fight's table (kind 'playtest', src/lib/workshop/test-fight.ts)
// plays the workshop it tests, so its authors are that workshop's: a
// co-author who opens the test owns the table, but the creatures, items and
// spells it fields are the workshop's shelf, the same ones the workshop's
// editors and the fight simulator read, never the co-author's own.
type SeatRow = { owner_user_id: string; human_dm_user_id: string | null; assistant_dm_user_id: string | null };

export function tableAuthors(campaignId: string): string[] {
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT kind, owner_user_id, human_dm_user_id, assistant_dm_user_id FROM campaigns WHERE id = ?`,
    )
    .get(campaignId) as (SeatRow & { kind: string | null }) | undefined;
  if (!row) {
    return [];
  }
  const tested =
    row.kind === "playtest"
      ? (db
          .prepare(
            `SELECT w.owner_user_id, w.human_dm_user_id, w.assistant_dm_user_id
               FROM campaign_workshops cw JOIN campaigns w ON w.id = cw.workshop_id AND w.kind = 'workshop'
              WHERE cw.campaign_id = ? LIMIT 1`,
          )
          .get(campaignId) as SeatRow | undefined)
      : undefined;
  const seats = tested ?? row;
  return [
    ...new Set(
      [seats.owner_user_id, seats.human_dm_user_id, seats.assistant_dm_user_id].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  ];
}

// The name a homebrew race or background on a sheet was given ("homebrew:<id>"
// is all the sheet holds). Keep the admitted ID for rules and edits; resolve
// only its display name: what the sheet shows, what the AI GM reads and what
// a portrait is painted from (issue 569). The table's authors brew for it; a
// player may have brewed their own.
export function homebrewLabel(
  userId: string,
  ref: string,
  kind: "race" | "background",
  campaignId?: string,
): string | undefined {
  if (!ref.startsWith("homebrew:")) return undefined;
  const authors = [...new Set([...(campaignId ? tableAuthors(campaignId) : []), userId])];
  for (const author of authors) {
    const entry = getHomebrew(author, ref.slice("homebrew:".length));
    if (entry?.kind === kind) return entry.name;
  }
  return undefined;
}

export function homebrewRaceLabel(userId: string, race: string, campaignId?: string): string | undefined {
  return homebrewLabel(userId, race, "race", campaignId);
}

// A library character's homebrew and workshop names, for the pages that show
// it: the raceLabel and backgroundLabel a campaign sheet carries
// (src/lib/db/sheets.ts), and a workshop class's name.
export function libraryLabels(character: { userId: string; race: string; class: string; background: string }): {
  raceLabel?: string;
  className?: string;
  backgroundLabel?: string;
} {
  const raceLabel = homebrewLabel(character.userId, character.race, "race");
  const className = workshopClassName(character.class);
  const backgroundLabel = homebrewLabel(character.userId, character.background, "background");
  return {
    ...(raceLabel ? { raceLabel } : {}),
    ...(className ? { className } : {}),
    ...(backgroundLabel ? { backgroundLabel } : {}),
  };
}

// A sheet's equipment with every homebrew item's mechanics snapshotted onto
// its line (src/lib/homebrew/gear.ts). Run on every read, so an item edited
// in the workshop reaches the sheets that carry it.
//
// The snapshot is the server's to write and is rebuilt here from the stored
// entry each time: whatever `gear` a row arrived with is dropped first, so a
// block sent by a client, or left behind by an entry since deleted, gives
// nothing. A row finds its entry by its `homebrew:` slug, or by its name when
// that name is not published gear's.
//
// `table.campaignId` names the table the sheet is played at. In play only the
// entries of whoever runs that table have mechanics; without it (a library
// character, outside any campaign) the sheet owner's own entries are read.
export function hydrateHomebrewGear(
  userId: string,
  equipment: EquipmentItem[],
  table: { campaignId?: string | null } = {},
): EquipmentItem[] {
  if (!equipment.length) {
    return equipment;
  }
  let items: HomebrewEntry[] | null = null;
  let enhancements: HomebrewEntry[] | null = null;
  const authors = () => (table.campaignId ? tableAuthors(table.campaignId) : [userId]);
  // Forgotten entries too: a sheet that carries one keeps its rules
  // (archiveHomebrew), the live one of a name first.
  const load = () => (items ??= authors().flatMap((author) => listHomebrew(author, "item", { archived: true })));
  const loadEnhancements = () => (enhancements ??= authors().flatMap((author) => listHomebrew(author, "enhancement", { archived: true })));
  return equipment.map((item) => {
    const slugId = item.slug?.startsWith("homebrew:") ? item.slug.slice("homebrew:".length) : null;
    const wanted = textKey(item.name);
    const entry = slugId
      ? load().find((candidate) => candidate.id === slugId)
      : isPublishedGearName(item.name)
        ? undefined
        : load().find((candidate) => textKey(candidate.name) === wanted);
    // An item the party cannot name yet carries no snapshot: every engine
    // already reads it as a plain thing (src/lib/dm/item-logic.ts), and the
    // sheet is sent to its player, who would read what it does and the form
    // it grows into before the reveal.
    const made = entry && item.identified !== false ? gearFromHomebrewData(entry.name, entry.data) : null;
    // A growing item's reached stages folded in (src/lib/homebrew/item-growth.ts).
    const growth = entry ? itemGrowthOf(entry.data) : null;
    const gear = made && growth ? grownGear(made, growth, item.growth?.count ?? 0, entry?.data.requiresAttunement === true) : made;
    // Its enhancements, each found by its entry (enhancement-data.ts); one
    // since deleted gives nothing, and the row keeps its name.
    const laid = item.enhancements?.length
      ? item.enhancements.flatMap((held) => {
          const found = loadEnhancements().find((candidate) => candidate.id === held.id);
          return found ? [{ name: found.name, def: readEnhancement(found.data) }] : [];
        })
      : [];
    const enhanced = enhancedSnapshot(laid);
    const bare = { ...item };
    delete bare.gear;
    delete bare.enhanced;
    if (!gear) {
      return enhanced ? { ...bare, enhanced } : item.gear === undefined && item.enhanced === undefined ? item : bare;
    }
    // The line took the entry's weight when it was first carried; a copy's
    // old-pack weight (issue #205) is replaced by the entry's repaired one.
    const copied = (entry?.data.copiedFrom as { name?: unknown } | undefined)?.name;
    const stale =
      item.weight !== undefined &&
      typeof copied === "string" &&
      repairedWeight(copied, item.weight) !== item.weight;
    return {
      ...bare,
      gear,
      ...(enhanced ? { enhanced } : {}),
      ...((item.weight === undefined || stale) && gear.weight !== undefined ? { weight: gear.weight } : {}),
    };
  });
}

// Forgetting an entry archives it: it leaves its author's shelf and every
// picker, so nothing new is made with it, and everything that already
// carries it (a sheet's item, a feat, a spell on a list, a species, an NPC's
// stat block) keeps its rules as last saved. restoreHomebrew brings it back;
// deleteHomebrew removes it for good, and then what carried it keeps only
// its name.
export function archiveHomebrew(userId: string, id: string): boolean {
  const result = getDatabase()
    .prepare(`UPDATE homebrew_entries SET archived_at = ? WHERE id = ? AND user_id = ? AND archived_at IS NULL`)
    .run(nowIso(), id, userId);
  return result.changes > 0;
}

export function restoreHomebrew(userId: string, id: string): boolean {
  const result = getDatabase()
    .prepare(`UPDATE homebrew_entries SET archived_at = NULL WHERE id = ? AND user_id = ?`)
    .run(id, userId);
  return result.changes > 0;
}

export function deleteHomebrew(userId: string, id: string): boolean {
  const kind = getHomebrew(userId, id)?.kind;
  const result = getDatabase()
    .prepare(`DELETE FROM homebrew_entries WHERE id = ? AND user_id = ?`)
    .run(id, userId);
  if (kind && teachesOrHoldsPools(kind)) {
    syncWorkshopClasses();
  }
  return result.changes > 0;
}
