import { getContentDb } from "@/lib/content/db";
import { spellSlugNamed } from "@/lib/content/spell-table-names";
import { packWeightLb } from "@/lib/content/weight";
import { listHomebrew } from "@/lib/db/homebrew";
import { workshopClassId } from "@/lib/homebrew/class-data";
import { resolvePoolGrants, workshopPoolDef } from "@/lib/srd/workshop-pools";
import { normalizeSpellMech } from "@/lib/homebrew/gear";
import { authoredActionNamed } from "@/lib/srd/workshop-actions";
import { actionLevel, actionSpellData, actionSummonSpell, type FeatureAction } from "@/lib/srd/feature-actions";
import { registerActionSummon, type SummonSpell } from "@/lib/srd/summon-spells";
import { findSummonForm, summonFormOfStats } from "@/lib/srd/summon-forms";
import { draftFromData } from "@/lib/bestiary/monster-draft";
import { describeAction } from "@/lib/srd/feature-action-words";
import type { HomebrewKind } from "@/lib/schemas/homebrew";
import { AUTHORED_DOCUMENT, servedSpellRows } from "@/lib/content/spell-overrides";
import { storedNeeds, storedReading } from "@/lib/content/pack-readings";
import { EDITION_2024_DOCUMENTS, PLAYED_DOCUMENTS_SQL } from "@/lib/content/edition";
import { backgroundMechanics } from "@/lib/content/mechanics";
import { withAuthoredText } from "@/lib/content/authored-archetypes";
import { authoredFeatBySlug, withAuthoredFeats } from "@/lib/content/authored-feats";
import {
  authoredSpell,
  bundledSpellFacts,
  bundledSpellSchool,
  factsFromRow,
  spellFlagsOf,
  type SpellFacts,
} from "@/lib/srd/spell-facts";
import { mechSpellDamage, type RolledSpellDice } from "@/lib/srd/spell-dice";
import type { DiceTarget } from "@/lib/srd/target-dice-logic";
import { bakedSpellMech } from "@/lib/content/baked-spells";
import { weaponSpellReach } from "@/lib/srd/weapon-spell";
import {
  authoredSpellRow,
  parseSpellMech,
  spellMechFor,
  type SpellMech,
} from "@/lib/srd/spell-mechanics";
import { nearestFirst, searchNamed, textKey } from "@/lib/language/text-logic";
import { customSpellsOf, spellOnListKey } from "@/lib/classes/class-spell-list";
import { checklistSpellsOn } from "@/lib/srd/spell-lists";
import type { SqliteDatabase } from "@/lib/db/driver";
import { isTwinSlug, needsOfSlug, offeredSlug, servedSlug } from "@/lib/content/levelup";
import { offeredInPlay } from "@/lib/content/levelup-logic";
import { mechanicsNeeded, type Need } from "@/lib/content/needs-logic";

export { itemWeightByName, repairedWeight } from "@/lib/content/item-weights";

// Unified content entry: Open5e rows and homebrew rows share this shape so
// pickers render one list. `data` is the raw normalized payload (Open5e API
// row or homebrew data blob).
export type ContentEntry = {
  slug: string;
  name: string;
  source: "open5e" | "homebrew";
  documentSlug: string;
  // The book the row is from, by title ("Tome of Heroes"), so a picker can
  // say where an entry comes from (issue #116). "Homebrew" for a table's own.
  document?: string;
  data: Record<string, unknown>;
  // The rules a pack row uses that the engine does not have (Level Up's
  // strife, Deep Magic's ley lines: src/lib/content/needs-logic.ts), for its
  // label. Absent when it needs none.
  needs?: Need[];
};

export type SpellEntry = ContentEntry & {
  level: number;
  school: string;
  classes: string[];
  ritual: boolean;
  concentration: boolean;
  // Other names this spell is printed under, lowercased. The SRD renames the
  // wizard-named PHB spells, so "Acid Arrow" also answers to "Melf's Acid
  // Arrow". Callers that need an exact name match must use spellNameMatches.
  aliases: string[];
};

export type ItemEntry = ContentEntry & {
  kind: "weapon" | "armor" | "gear" | "magic_item";
  rarity: string;
  cost: string;
  category: string;
  // Pounds. 0 means the source did not say, not that the item is weightless;
  // itemWeightLb in src/lib/srd/encumbrance.ts fills the gaps it can and
  // reports the rest as unweighed.
  weight: number;
};

type SearchOptions = {
  q?: string;
  limit?: number;
  offset?: number;
  // Whose homebrew a search reads: `userId` one author (their own shelf),
  // `userIds` a table's (src/lib/db/homebrew.ts tableAuthors), the first
  // author's entry first where two share a name.
  userId?: string;
  userIds?: string[];
  // Forgotten (archived) entries too: play reads them, so whatever already
  // carries one keeps its rules; every picker leaves them out.
  includeArchived?: boolean;
  // Entries a 5.1 table is not offered for play too (Level Up's strife,
  // fatigue and its other tracks: src/lib/content/levelup-logic.ts). The
  // reference, the rules desk and the workshop read them, labeled; the
  // builder, the Hand, shops and the roster never get them.
  unoffered?: boolean;
  // The table plays the Level Up add-on (gameSettings.levelUp), so what it
  // brings is offered with the rest.
  levelUp?: boolean;
};

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

function clampLimit(limit?: number) {
  return Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
}

// One page of the pack rows a person's search finds, as slugs, the nearest
// find first and each rank in the table's name order (searchNamed), so the
// plain Shield leads the page a search for it used to cut off before reaching
// it, and a later page follows on the same way. SQLite's LIKE folds case for
// ASCII only ("épée" never found "Épée de feu"), so every other condition
// stays in SQL and the names are matched here; the caller then reads just the
// page's rows whole (packPage). No
// search serves a row of a 2024 document (src/lib/content/edition.ts), which
// a pack built before the importer left them out still holds. Conditions are
// rules text read by name and keep every row.
function foundSlugs(
  db: SqliteDatabase,
  table: string,
  where: { clauses: string[]; params: unknown[] },
  options: SearchOptions,
): string[] {
  const offset = options.offset ?? 0;
  const clauses = table === "conditions" ? where.clauses : [PLAYED_DOCUMENTS_SQL, ...where.clauses];
  const filter = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(`SELECT slug, name FROM ${table}${filter} ORDER BY name, slug`)
    .all(...where.params) as Array<{ slug: string; name: string }>;
  return searchNamed(rows, options.q ?? "", (row) => [row.name])
    // Level Up's version of an SRD entry never reaches a 5.1 table: the SRD
    // row answers the name (issue #570).
    .filter((row) => !isTwinSlug(table, row.slug) && (options.unoffered || offeredSlug(table, row.slug, options.levelUp)))
    .slice(offset, offset + clampLimit(options.limit))
    .map((row) => row.slug);
}

// A page's rows, read whole, in the order the search found their slugs.
function packPage<T extends { slug: string }>(db: SqliteDatabase, table: string, columns: string, slugs: string[]): T[] {
  const rows = db.prepare(`SELECT ${columns} FROM ${table} WHERE slug IN (${slugList(slugs)})`).all(...slugs) as T[];
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  return slugs.flatMap((slug) => bySlug.get(slug) ?? []);
}

// The table's own entries and the pack's page as one list: the nearest find
// first, and the table's own before the pack's where they are as near (a
// homebrew goblin boss should not sit after twenty-five catalogue goblins,
// and the plain Goblin not after every homebrew name that holds the word).
function asOneList<T extends { name: string }>(rows: T[], q?: string): T[] {
  return nearestFirst(rows, q ?? "", (row) => [row.name]);
}

// A pack row with the rules it needs that the engine lacks, for its label.
function withNeeds<T extends ContentEntry>(table: string, entry: T): T {
  if (entry.source !== "open5e") {
    return entry;
  }
  const needs = table === "spells" ? spellNeeds(entry) : needsOfSlug(table, entry.slug);
  return needs.length ? { ...entry, needs } : entry;
}

// A served spell's needs, read from its served text (a Level Up row's
// expertise die already in 2014 terms) when the pack stored none.
function spellNeeds(entry: Pick<ContentEntry, "slug" | "documentSlug" | "data">): Need[] {
  return storedNeeds("spell", entry.slug) ?? mechanicsNeeded({ documentSlug: entry.documentSlug, data: entry.data });
}

const slugList = (slugs: string[]) => slugs.map(() => "?").join(", ");

function parseData(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function homebrewEntries(options: Pick<SearchOptions, "userId" | "userIds" | "includeArchived">, kind: HomebrewKind, q?: string): ContentEntry[] {
  const seen = new Set<string>();
  const out: ContentEntry[] = [];
  for (const userId of authorsOf(options)) {
    for (const entry of listHomebrew(userId, kind, { archived: Boolean(options.includeArchived) })) {
      const key = textKey(entry.name);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      out.push({
        slug: `homebrew:${entry.id}`,
        name: entry.name,
        source: "homebrew" as const,
        documentSlug: "homebrew",
        document: "Homebrew",
        // A class's or a subclass's option pools go with it, so the builder
        // counts the picks as the server does (src/lib/srd/workshop-pools.ts).
        data: (kind === "class" || kind === "archetype") && Array.isArray(entry.data.pools) ? { ...entry.data, pools: resolvePoolGrants(entry.data.pools, workshopPoolDef) } : entry.data,
      });
    }
  }
  return searchNamed(out, q ?? "", (entry) => [entry.name]);
}

type SpellRow = {
  slug: string;
  name: string;
  document_slug: string;
  level: number;
  school: string;
  classes_csv: string;
  ritual: number;
  concentration: number;
  aliases_csv: string;
  data_json: string;
};

declare global {
  var __odmServedSpells: { db: unknown; rows: SpellEntry[] } | undefined;
}

// Every spell the pack holds, as this engine serves it: one row a name, the
// SRD's before any reprint, corrected where the pack is wrong
// (src/lib/content/spell-overrides.ts). The pack is read-only, so the list is
// built once for the life of the process.
export function allPackSpells(): SpellEntry[] {
  const db = getContentDb();
  if (!db) {
    return [];
  }
  if (globalThis.__odmServedSpells?.db === db) {
    return globalThis.__odmServedSpells.rows;
  }
  const found = db.prepare(`SELECT * FROM spells`).all() as SpellRow[];
  const rows = servedSpellRows(
    found.map((row) => ({
      slug: row.slug,
      name: row.name,
      documentSlug: row.document_slug,
      level: row.level,
      school: row.school,
      classes: row.classes_csv ? row.classes_csv.split(",") : [],
      ritual: row.ritual === 1,
      concentration: row.concentration === 1,
      aliases: row.aliases_csv ? row.aliases_csv.split("|") : [],
      data: parseData(row.data_json),
    })),
  ).map((row) => ({ ...row, source: "open5e" as const, document: documentTitle(row.documentSlug) }));
  globalThis.__odmServedSpells = { db, rows };
  return rows;
}

// Whose homebrew a search reads. `userIds` is for play, where the spells that
// count are the ones whoever runs the table wrote (src/lib/dm/spell-authors.ts);
// `userId` is one person looking at their own work.
type SpellAuthors = { userId?: string; userIds?: string[] };

function authorsOf(options: SpellAuthors): string[] {
  const ids = options.userIds ?? (options.userId ? [options.userId] : []);
  return [...new Set(ids.filter(Boolean))];
}

// A name somebody published: in the pack, or on the bundled checklist when
// there is no pack to ask.
export function isPublishedSpellName(name: string): boolean {
  const wanted = textKey(name);
  if (!wanted) {
    return false;
  }
  if (bundledSpellFacts(wanted)) {
    return true;
  }
  return allPackSpells().some(
    (entry) =>
      textKey(entry.name) === wanted ||
      entry.aliases.some((alias) => textKey(alias) === wanted),
  );
}

export function searchSpells(
  options: SearchOptions & SpellAuthors & {
    classSlug?: string;
    level?: number;
    // The spell's level exactly, rather than up to it.
    exactLevel?: boolean;
    // Schools, comma-separated ("divination,enchantment").
    school?: string;
    // Only spells that make a spell attack roll.
    attack?: boolean;
  } = {},
): SpellEntry[] {
  const classSlug = (options.classSlug ?? "").trim().toLowerCase();
  const schools = (options.school ?? "").split(",").map((entry) => entry.trim().toLowerCase()).filter(Boolean);
  const offset = Math.max(0, options.offset ?? 0);
  // A workshop class names its own list, or the one it borrows, and the
  // homebrew spells tagged with it (src/lib/classes/class-spell-list.ts).
  // Only a class of the search's own authors: another author's would filter
  // the pack through their list and so read it out (issue #833 review).
  const workshopList = classSlug.startsWith("homebrew-");
  if (workshopList && !authorsOf(options).some((author) => listHomebrew(author, "class", { archived: true }).some((entry) => workshopClassId(entry.id) === classSlug))) {
    return [];
  }
  const limit = clampLimit(options.limit);
  // By the spell's name or one of the others it is printed under, the
  // nearest find first.
  const rows = searchNamed(allPackSpells(), options.q ?? "", (row) => [row.name, ...row.aliases])
    .filter(
      (row) =>
        // The class as a whole entry of the row's lists, as the save's check
        // reads them (spellOnListKey): a substring match offered a paladin the
        // pack's "anti-paladin" spells, which the level-up then refused.
        (!classSlug || spellOnListKey(classSlug, row)) &&
        (options.level === undefined || (options.exactLevel ? row.level === options.level : row.level <= options.level)) &&
        (!schools.length || schools.includes(row.school.toLowerCase())) &&
        (!options.attack || /\bspell attack\b/i.test(String(row.data.desc ?? ""))) &&
        (options.unoffered || offeredInPlay(spellNeeds(row), options.levelUp)),
    );
  // A published name is the published spell's: a homebrew row that takes the
  // name of one is not offered in its place, so nobody rewrites Revivify into
  // a 1st level spell by writing their own.
  //
  // The table's own spells are held to the same class, level, school and
  // attack the search asks of the pack's (issue #833): they used to pass
  // every filter, so the builder offered every homebrew spell to every class
  // (and above its level) while the save refused all but the ones that
  // named it, and the sheet's prepare took any of them as on the list.
  const brews = homebrewEntries(options, "spell", options.q)
    .filter((entry) => !isPublishedSpellName(entry.name))
    .map((entry) => ({
      ...entry,
      level: Number(entry.data.level ?? 0),
      school: String(entry.data.school ?? ""),
      classes: Array.isArray(entry.data.classes) ? (entry.data.classes as string[]) : [],
      // The duration's "Concentration, up to" counts as the box does, as the
      // save now reads it (gear.ts normalizeSpellData) and a stored row
      // written before it did still should.
      ...spellFlagsOf(entry.data),
      aliases: [] as string[],
    }))
    .filter(
      (entry) =>
        (!classSlug || spellOnListKey(classSlug, entry)) &&
        (options.level === undefined || (options.exactLevel ? entry.level === options.level : entry.level <= options.level)) &&
        (!schools.length || schools.includes(entry.school.toLowerCase())) &&
        // A feat that wants an attack cantrip reads the block the DM set as
        // well as the words: a spell set to resolve by a spell attack roll
        // whose text never says "spell attack" is one.
        (!options.attack || /\bspell attack\b/i.test(String(entry.data.desc ?? "")) || normalizeSpellMech(entry.data.mech)?.resolution === "attack"),
    );
  // The DM's own work leads: a homebrew goblin boss should not sit after
  // twenty-five catalogue goblins. One page of the two together: the table's
  // own came on every page before, so a pager over a class with many of them
  // never saw a short page and asked again and again.
  const ownPage = brews.slice(offset, offset + limit);
  const packFrom = Math.max(0, offset - brews.length);
  const packRows = rows.slice(packFrom, packFrom + (limit - ownPage.length)).map((row) => withNeeds("spells", row));
  return nearestFirst([...ownPage, ...packRows], options.q ?? "", (row) => [row.name, ...row.aliases]);
}

// Every spell this server files under one class's list, the pack's and the
// given authors' homebrew included, page by page (a search answers 200 at
// most), with the bundled checklist's first. What a copied class's own list
// is made of (src/lib/workshop/class-catalog.ts, issue #833).
export function spellRowsOnList(list: string, authors: readonly string[]): Array<{ name: string; level: number; homebrew: boolean }> {
  const out = checklistSpellsOn(list).map((spell) => ({ ...spell, homebrew: false }));
  const held = new Set(out.map((spell) => textKey(spell.name)));
  for (let offset = 0; ; offset += MAX_LIMIT) {
    const page = searchSpells({ classSlug: list, userIds: [...authors], limit: MAX_LIMIT, offset });
    for (const row of page) {
      if (!held.has(textKey(row.name))) {
        held.add(textKey(row.name));
        out.push({ name: row.name, level: row.level, homebrew: row.source === "homebrew" });
      }
    }
    if (page.length < MAX_LIMIT) {
      break;
    }
  }
  return out;
}

// Every spell on one class's list that the engine may choose for a
// character (an AI companion's build and level-up): the bundled checklist's,
// the table's homebrew on the list, and a pack spell only where a workshop
// class's own list names it, through the same list answer as the save's
// check (src/lib/classes/class-spell-list.ts). Companions chose from the
// checklist alone, so a workshop class's homebrew spells, and a list of its
// own made of them, never reached one (issue #833). A pack's third-party
// spells on a published list stay the players' to pick, as before.
export function classSpellPool(list: string, authors: readonly string[]): Array<{ name: string; level: number }> {
  const listed = new Set(checklistSpellsOn(list).map((spell) => textKey(spell.name)));
  const own = new Set((customSpellsOf(list) ?? []).map(textKey));
  return spellRowsOnList(list, authors)
    .filter((spell) => listed.has(textKey(spell.name)) || spell.homebrew || own.has(textKey(spell.name)))
    .map(({ name, level }) => ({ name, level }));
}

// Does this row answer to `name`? Every caller that wants one specific spell
// out of a search must go through this rather than comparing `entry.name`,
// or a book name silently fails to match its SRD-titled row.
export function spellNameMatches(entry: SpellEntry, name: string): boolean {
  const wanted = textKey(name);
  return (
    textKey(entry.name) === wanted ||
    entry.aliases.some((alias) => textKey(alias) === wanted)
  );
}

// The one spell a name refers to, alias-aware. The second argument is whose
// homebrew may answer for a name nobody published: one user, or in play the
// people who run the table.
export function findSpellByName(name: string, authors?: string | string[]): SpellEntry | null {
  const trimmed = name.trim();
  if (!trimmed) {
    return null;
  }
  const userIds = Array.isArray(authors) ? authors : authors ? [authors] : [];
  // A forgotten spell still answers for the lists that already hold it.
  const found = searchSpells({ q: trimmed, userIds, limit: MAX_LIMIT, includeArchived: true }).find((entry) =>
    spellNameMatches(entry, trimmed),
  );
  if (found) {
    return found;
  }
  // The name the table's own language prints a published spell under
  // ("Soins" for Cure Wounds, spell-table-names.ts), on a miss alone.
  const slug = spellSlugNamed(trimmed);
  const named = slug ? (allPackSpells().find((entry) => entry.slug === slug) ?? null) : null;
  if (named) {
    return named;
  }
  // A workshop feature's action the table's authors wrote: played by its
  // name through the spell tools, with the action's own block, cost and
  // numbers (src/lib/srd/feature-actions.ts). A save refuses an action named
  // like a spell, so a spell always answers first.
  const action = authoredActionNamed(trimmed, userIds);
  return action ? actionSpellEntry(action, userIds) : null;
}

// What an action's summoning brings at this table: an SRD creature by its
// stat block, else the creature of that name on one of the table's authors'
// bestiary shelves (src/lib/db/homebrew.ts tableAuthors, read in that order,
// as resolveMonster reads a fight's), else the refusal saying why not.
function summoningAt(summoning: SummonSpell, userIds: readonly string[]): SummonSpell {
  const wanted = summoning.forms?.[0] ?? "";
  if (!wanted || findSummonForm(wanted)) {
    return summoning;
  }
  for (const userId of userIds) {
    const own = listHomebrew(userId, "monster", { archived: true }).find((entry) => textKey(entry.name) === textKey(wanted));
    if (own) {
      const draft = draftFromData(own.name, own.data);
      return { ...summoning, blocks: [summonFormOfStats(draft.name, draft.stats)] };
    }
  }
  return {
    ...summoning,
    unavailable: `${summoning.name} summons ${wanted}, and no bestiary of this table's GMs holds a creature of that name (it may have been renamed, deleted, or never brought with the action). Nothing was spent: the GM builds ${wanted} in the workshop's Bestiary, or picks another creature in the action.`,
  };
}

// The spell row an action plays as: no school, no class, no components, and
// the level of the slot it costs (0 for none), so nothing that keys a spell
// by its school or its class list reads it as one.
export function actionSpellEntry(action: FeatureAction, userIds: readonly string[] = []): SpellEntry {
  const summoning = actionSummonSpell(action);
  if (summoning) {
    registerActionSummon(summoningAt(summoning, userIds));
  }
  return {
    slug: `action-${textKey(action.name).replace(/\s+/g, "-")}`,
    name: action.name,
    source: "homebrew",
    documentSlug: "homebrew",
    document: "Homebrew",
    data: actionSpellData(action, describeAction(action, { strike: false }).join(". ") + "."),
    level: actionLevel(action),
    school: "",
    classes: [],
    ritual: false,
    concentration: false,
    aliases: [],
  };
}

// The published spell a table's workshop copy runs as, or null for a
// published spell and a homebrew one that runs as nothing published.
function runsAsOf(entry: SpellEntry | null): string | null {
  const runsAs = entry?.source === "homebrew" && typeof entry.data.runsAs === "string" ? entry.data.runsAs.trim() : "";
  return runsAs || null;
}

// The name every engine that keys a spell by its name reads: the published
// spell a workshop copy runs as (a renamed Web, "Silkbind", lays Web's area;
// a renamed Conjure Animals calls Conjure Animals' beasts), else the spell's
// own. The copy keeps its own name everywhere a player reads it.
export function spellEngineName(name: string, authors?: string | string[]): string {
  const entry = findSpellByName(name, authors);
  return runsAsOf(entry) ?? entry?.name ?? name;
}

// What a cast needs to know of a spell (src/lib/srd/spell-facts.ts): from the
// pack's row when the pack answers, from the bundled data when it does not,
// and from the table's homebrew for a name nobody published.
export function spellFactsFor(name: string, authors?: string | string[]): SpellFacts | null {
  const entry = findSpellByName(name, authors);
  if (entry) {
    return factsFromRow({
      name: entry.name,
      level: entry.level,
      ritual: entry.ritual,
      concentration: entry.concentration,
      classes: entry.classes,
      aliases: entry.aliases,
      homebrew: entry.source === "homebrew",
      data: entry.data,
    });
  }
  return bundledSpellFacts(name);
}

// The school of magic a spell belongs to ("evocation"), from the pack's row
// or the bundled checklist; null when neither knows the name.
export function spellSchoolFor(name: string, authors?: string | string[]): string | null {
  const entry = findSpellByName(name, authors);
  if (entry) {
    return entry.school ? entry.school.toLowerCase() : null;
  }
  return bundledSpellSchool(name);
}

// What the pack files among its armor that nobody carries: the spell and the
// class features that set an AC, and wearing nothing at all.
const CARRIED_SQL = "category NOT IN ('spell', 'class feature', 'no armor')";

export function searchItems(
  options: SearchOptions & { kind?: ItemEntry["kind"] } = {},
): ItemEntry[] {
  const db = getContentDb();
  const rows: ItemEntry[] = [];
  if (db) {
    const slugs = foundSlugs(db, "items", options.kind ? { clauses: [CARRIED_SQL, "kind = ?"], params: [options.kind] } : { clauses: [CARRIED_SQL], params: [] }, options);
    const found = packPage<{
      slug: string;
      name: string;
      document_slug: string;
      kind: ItemEntry["kind"];
      rarity: string;
      cost: string;
      category: string;
      weight: number;
      data_json: string;
    }>(db, "items", "*", slugs);
    rows.push(
      ...found.map((row) => {
        const data = parseData(row.data_json);
        return withNeeds("items", {
          slug: row.slug,
          name: row.name,
          source: "open5e" as const,
          documentSlug: row.document_slug,
          document: documentTitle(row.document_slug),
          kind: row.kind,
          rarity: row.rarity,
          cost: row.cost,
          category: row.category,
          // Read from the row's own text, not the column an older pack may
          // have filled wrong (issue #205): the builder and a workshop copy
          // take this number onto a sheet.
          weight: packWeightLb(row.weight, data),
          data,
        });
      }),
    );
  }
  const brews = homebrewEntries(options, "item", options.q).map((entry) => ({
    ...entry,
    kind: (entry.data.itemKind as ItemEntry["kind"]) ?? "gear",
    rarity: String(entry.data.rarity ?? ""),
    cost: String(entry.data.cost ?? ""),
    category: "homebrew",
    weight: Number(entry.data.weight ?? 0) || 0,
  }));
  const merged = asOneList([...brews, ...rows], options.q);
  return options.kind ? merged.filter((item) => item.kind === options.kind) : merged;
}

function searchSimpleTable(
  table: "feats" | "conditions" | "backgrounds" | "races" | "classes" | "archetypes",
  options: SearchOptions & { extraWhere?: string; extraParams?: unknown[] } = {},
): ContentEntry[] {
  const db = getContentDb();
  if (!db) {
    return [];
  }
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (options.extraWhere) {
    clauses.push(options.extraWhere);
    params.push(...(options.extraParams ?? []));
  }
  const slugs = foundSlugs(db, table, { clauses, params }, options);
  const rows = packPage<DetailRow>(db, table, "slug, name, document_slug, data_json", slugs);
  return rows.map((row) =>
    withNeeds(table, {
      slug: row.slug,
      name: row.name,
      source: "open5e" as const,
      documentSlug: row.document_slug,
      document: documentTitle(row.document_slug),
      data: withAuthoredText(table, row.document_slug, parseData(row.data_json)),
    }),
  );
}

export function searchFeats(options: SearchOptions = {}): ContentEntry[] {
  const served = searchSimpleTable("feats", options);
  // Every name the pack serves for this search, on any page, so ODM's own
  // feats fill only what the pack lacks (src/lib/content/authored-feats.ts).
  const packRows = options.offset
    ? []
    : (getContentDb()
        ?.prepare(`SELECT name FROM feats WHERE ${PLAYED_DOCUMENTS_SQL}`)
        .all() as Array<{ name: string }> | undefined) ?? [];
  const packNames = packRows.map((row) => row.name);
  return asOneList([
    ...homebrewEntries(options, "feat", options.q),
    ...withAuthoredFeats(served, { ...options, packNames }),
  ], options.q);
}

// A table's workshop hazards (traps, poisons, diseases), for "start from"
// beside the SRD's (src/lib/workshop/hazard-catalog.ts).
export function searchHomebrewHazards(options: SearchOptions = {}): ContentEntry[] {
  return homebrewEntries(options, "hazard", options.q);
}

// A table's own languages, by name (src/lib/homebrew/language-data.ts): every
// one of them, since a picker lists them beside the published ones. Without
// the dictionary and the notes: every player at the table reads this list, and
// those are for the ones whose hero knows the language (the campaign's
// languages route).
export function listHomebrewLanguages(options: SearchOptions = {}): ContentEntry[] {
  return homebrewEntries(options, "language", options.q).map((entry) => ({ ...entry, data: { ...entry.data, dictionary: undefined, guide: undefined } }));
}

export function listConditions(options: SearchOptions = {}): ContentEntry[] {
  return searchSimpleTable("conditions", { ...options, limit: options.limit ?? MAX_LIMIT });
}

// Every background gives two skill proficiencies. A pack row whose text
// grants none (Tal'Dorei's Fate-Touched arrives with no skill line at all)
// would leave a character two skills short, so it is not offered.
function givesTwoSkills(entry: ContentEntry): boolean {
  const grants = backgroundMechanics(entry.data);
  return grants.skills.length + (grants.skillChoice?.count ?? 0) === 2;
}

export function listBackgrounds(options: SearchOptions = {}): ContentEntry[] {
  return asOneList([
    ...searchSimpleTable("backgrounds", { ...options, limit: options.limit ?? MAX_LIMIT }).filter(givesTwoSkills),
    ...homebrewEntries(options, "background", options.q),
  ], options.q);
}

// A subrace row says which race it belongs to (data.parent_slug), so the
// builder can fold the parent's speed, languages and ability bumps into it.
function subraceParents(): Map<string, string> {
  const db = getContentDb();
  if (!db) {
    return new Map();
  }
  const rows = db
    .prepare("SELECT slug, parent_slug FROM races WHERE is_subrace = 1 AND parent_slug <> ''")
    .all() as Array<{ slug: string; parent_slug: string }>;
  return new Map(rows.map((row) => [row.slug, row.parent_slug]));
}

export function listRaces(options: SearchOptions & { includeSubraces?: boolean } = {}): ContentEntry[] {
  const parents = options.includeSubraces === false ? new Map<string, string>() : subraceParents();
  return asOneList([
    ...searchSimpleTable("races", {
      ...options,
      limit: options.limit ?? MAX_LIMIT,
      ...(options.includeSubraces === false
        ? { extraWhere: "is_subrace = 0", extraParams: [] }
        : {}),
    }).map((entry) => {
      const parent = parents.get(entry.slug);
      return parent ? { ...entry, data: { ...entry.data, parent_slug: parent } } : entry;
    }),
    ...homebrewEntries(options, "race", options.q),
  ], options.q);
}

export function listClasses(options: SearchOptions = {}): ContentEntry[] {
  return asOneList([
    ...searchSimpleTable("classes", { ...options, limit: options.limit ?? MAX_LIMIT }),
    // The workshop's classes, under the id a sheet holds (src/lib/homebrew/class-data.ts).
    ...homebrewEntries(options, "class", options.q).map((entry) => ({ ...entry, slug: workshopClassId(entry.slug.slice("homebrew:".length)) })),
  ], options.q);
}

export function listArchetypes(classSlug: string, options: SearchOptions = {}): ContentEntry[] {
  return asOneList([
    ...searchSimpleTable("archetypes", {
      ...options,
      limit: options.limit ?? MAX_LIMIT,
      extraWhere: "class_slug = ?",
      extraParams: [classSlug],
    }),
    ...homebrewEntries(options, "archetype", options.q).filter(
      (entry) => !entry.data.classSlug || entry.data.classSlug === classSlug,
    ),
  ], options.q);
}

export function searchMonsters(
  options: SearchOptions & { maxCr?: number } = {},
): ContentEntry[] {
  const db = getContentDb();
  const cr = options.maxCr !== undefined ? { clauses: ["cr <= ?"], params: [options.maxCr] } : { clauses: [], params: [] };
  const slugs = db ? foundSlugs(db, "monsters", cr, options) : [];
  const open5e = db ? packPage<DetailRow>(db, "monsters", "slug, name, document_slug, data_json", slugs) : [];
  return asOneList([
    ...open5e.map((row) =>
      withNeeds("monsters", {
        slug: row.slug,
        name: row.name,
        source: "open5e" as const,
        documentSlug: row.document_slug,
        document: documentTitle(row.document_slug),
        data: parseData(row.data_json),
      }),
    ),
    ...homebrewEntries(options, "monster", options.q),
  ], options.q);
}

export type ContentDocument = {
  slug: string;
  title: string;
  license: string;
  author: string;
  url: string;
};

// A document slug a row carries that the documents table spells another way
// (the Black Flag classes say "bfrd"; the table has "blackflag").
const DOCUMENT_ALIASES: Record<string, string> = { bfrd: "blackflag" };

declare global {
  var __odmDocumentTitles: { db: unknown; titles: Map<string, string> } | undefined;
}

// The title behind a document slug, read once from the pack; the slug itself
// when the pack does not list it.
export function documentTitle(documentSlug: string): string {
  if (documentSlug === "homebrew") {
    return "Homebrew";
  }
  const db = getContentDb();
  if (!db) {
    return documentSlug;
  }
  if (globalThis.__odmDocumentTitles?.db !== db) {
    const rows = db.prepare(`SELECT slug, name FROM documents`).all() as Array<{ slug: string; name: string }>;
    globalThis.__odmDocumentTitles = { db, titles: new Map(rows.map((row) => [row.slug, row.name])) };
  }
  const titles = globalThis.__odmDocumentTitles.titles;
  return titles.get(documentSlug) ?? titles.get(DOCUMENT_ALIASES[documentSlug] ?? "") ?? documentSlug;
}

export function listDocuments(): ContentDocument[] {
  const db = getContentDb();
  if (!db) {
    return [];
  }
  const rows = db
    .prepare(`SELECT slug, title, license, author, url FROM documents WHERE slug NOT IN (${[...EDITION_2024_DOCUMENTS].map((slug) => `'${slug}'`).join(", ")}) ORDER BY title`)
    .all() as ContentDocument[];
  return rows;
}

type DetailRow = { slug: string; name: string; document_slug: string; data_json: string };

function detailEntry(row: DetailRow, table: string): ContentEntry {
  return withNeeds(table, {
    slug: row.slug,
    name: row.name,
    source: "open5e",
    documentSlug: row.document_slug,
    document: documentTitle(row.document_slug),
    data: withAuthoredText(table, row.document_slug, parseData(row.data_json)),
  });
}

// The order a name's rows are preferred in when one has to stand for it.
const DOCUMENT_ORDER = `CASE document_slug WHEN 'wotc-srd' THEN 0 WHEN 'srd-2014' THEN 1 WHEN 'odm-expanded' THEN 2 ELSE 3 END`;

// Detail lookup by slug across a kind; homebrew slugs are "homebrew:<id>".
// It serves what the searches serve: a spell's one row a name, corrected as
// the pickers show it (servedSpellRows), and never a 2024 row. A slug that
// names a 2024 row (a stored "srd-2024_spell-scroll", a pack built before
// the importer left them out) answers with the 2014 row of the same name,
// or not at all.
export function getEntryDetail(
  kind: "spells" | "feats" | "conditions" | "backgrounds" | "races" | "classes" | "archetypes" | "items" | "monsters",
  slug: string,
): ContentEntry | null {
  const db = getContentDb();
  if (slug.startsWith("homebrew:")) {
    return null;
  }
  const row = db
    ?.prepare(`SELECT slug, name, document_slug, data_json FROM ${kind} WHERE slug = ?`)
    .get(slug) as DetailRow | undefined;
  if (kind === "spells") {
    const served = allPackSpells();
    return served.find((entry) => entry.slug === slug) ?? (row ? served.find((entry) => spellNameMatches(entry, row.name)) ?? null : null);
  }
  // A feat ODM wrote answers for its name where the pack has none, or has
  // only a 2024 row.
  if (kind === "feats" && (!row || EDITION_2024_DOCUMENTS.has(row.document_slug))) {
    const authored = authoredFeatBySlug(slug);
    if (authored) {
      return authored;
    }
  }
  if (!row) {
    return null;
  }
  if (EDITION_2024_DOCUMENTS.has(row.document_slug)) {
    const twin = db
      ?.prepare(`SELECT slug, name, document_slug, data_json FROM ${kind} WHERE name = ? AND ${PLAYED_DOCUMENTS_SQL} ORDER BY ${DOCUMENT_ORDER}, slug LIMIT 1`)
      .get(row.name) as DetailRow | undefined;
    return twin ? detailEntry(twin, kind) : null;
  }
  // Level Up's version of an SRD entry answers as the SRD's (issue #570): a
  // world pack or an old sheet naming "goblin-a5e" gets the SRD goblin.
  const served = servedSlug(kind, row.slug);
  if (served !== row.slug) {
    const srd = db?.prepare(`SELECT slug, name, document_slug, data_json FROM ${kind} WHERE slug = ?`).get(served) as DetailRow | undefined;
    if (srd) {
      return detailEntry(srd, kind);
    }
  }
  return detailEntry(row, kind);
}

// Where a row comes from, in words a person can weigh: the SRD 5.1, ODM's
// own wording, the table's homebrew, or the third-party book by its title.
export function documentLabel(entry: Pick<ContentEntry, "source" | "documentSlug">, kind: string): string {
  if (entry.source === "homebrew") {
    return "your homebrew";
  }
  if (entry.documentSlug === "wotc-srd" || entry.documentSlug === "srd-2014") {
    return `SRD 5.1 ${kind}`;
  }
  if (entry.documentSlug === "odm-expanded") {
    return `Open Game Master ${kind}, written in its own words`;
  }
  return `${kind} from ${documentTitle(entry.documentSlug)}`;
}

// The dice a named spell actually rolls for this caster, derived from the
// spell's own row rather than taken on trust from the model: an authored
// dice row first (src/lib/srd/spell-mechanics.ts), then the text
// (src/lib/srd/spell-scaling.ts). Null when the spell is unknown or deals
// nothing a die can state, in which case the caller keeps the model's dice.
export function spellDamageFor(input: {
  spell: string;
  userId?: string;
  userIds?: string[];
  casterLevel: number;
  slotLevel?: number;
  // Magic Missile: how many of the darts are meant, all of them when absent.
  darts?: number;
  // The creature the dice are rolled at: a spell whose die follows its
  // target's hit points reads them here (src/lib/srd/target-dice-logic.ts).
  target?: DiceTarget | null;
  // Cast outdoors in a storm (src/lib/dm/cast-storm.ts).
  storm?: boolean;
}): (RolledSpellDice & { spellLevel: number }) | null {
  const entry = findSpellByName(input.spell, input.userIds ?? input.userId);
  const authored = entry ? null : authoredSpell(input.spell);
  const spellLevel = entry?.level ?? authored?.level ?? bundledSpellFacts(input.spell)?.level ?? null;
  if (spellLevel === null) {
    return null;
  }
  // A workshop spell's own block first, then the spell it runs as: the one
  // order spellMechanicsFor reads them in.
  const runsAs = runsAsOf(entry);
  const mech =
    (entry?.source === "homebrew" ? normalizeSpellMech(entry.data.mech, spellLevel) : null) ??
    spellMechFor([entry?.name ?? input.spell, ...(entry?.aliases ?? []), input.spell, ...(runsAs ? [runsAs] : [])]);
  // The row first, then the prose, then the baked answers: one rule with the
  // Hand's cards (src/lib/srd/spell-dice.ts).
  const rolled = mechSpellDamage({
    spell: input.spell,
    mech,
    spellLevel,
    // A workshop feature's action rolls its own dice at every level: one
    // with no slot is no cantrip, whose dice grow at 5th, 11th and 17th.
    casterLevel: entry?.data.featureAction === true ? 1 : input.casterLevel,
    slotLevel: input.slotLevel,
    darts: input.darts,
    desc: String(entry?.data.desc ?? authored?.desc ?? ""),
    higherLevel: String(entry?.data.higher_level ?? authored?.higher_level ?? ""),
    target: input.target,
    storm: input.storm,
  });
  return rolled ? { ...rolled, spellLevel } : null;
}

// The structured mechanics a spell resolves with: authored `mech` rows and
// the SRD overrides first, prose parsing second, null for spells no pack
// knows (homebrew keeps the model-supplied fallback). The cast tools treat a
// non-null answer as authoritative over the model's arguments.
export type ResolvedSpellMech = {
  mech: SpellMech;
  name: string;
  spellLevel: number;
  concentration: boolean;
  // The published spell a workshop copy runs as (spellEngineName).
  runsAs?: string;
};

// A spell's mechanics from its prose: as the pack build read them once
// (src/lib/content/pack-readings.ts), or read now for a row the pack did not
// store (homebrew, ODM's own spells, which are fresher in code than in any
// pack, or a pack built by older readers).
function packSpellMech(entry: SpellEntry): SpellMech | null {
  const stored = entry.source === "open5e" && entry.documentSlug !== AUTHORED_DOCUMENT ? storedReading("spell", entry.slug) : null;
  if (stored && stored.source !== "hand-written") {
    const mech = stored.mechanics as SpellMech | null;
    // A pack read before weapon spells were stored nothing for Biting Arrow
    // or Air Wave, and pc_attack rolled them as ranged spell attacks (issue
    // 1224). A spell attack it did read stays as read.
    const swing = mech?.attack || mech?.weapon ? null : weaponSpellReach(String(entry.data.desc ?? ""));
    return swing ? { resolution: "attack", weapon: { reach: swing } } : mech;
  }
  return parseSpellMech({
    desc: String(entry.data.desc ?? ""),
    higherLevel: String(entry.data.higher_level ?? ""),
    duration: String(entry.data.duration ?? ""),
  });
}

// A workshop spell's own stored attack kind, or undefined for a published
// spell or a workshop one with no block. pc_attack reads it for "melee
// (touch)" as the Hand's card does (src/lib/srd/melee-spell.ts): the
// resolved block may be the spell a copy runs as, or words parsed, which the
// card never sees.
export function storedSpellAttack(spell: string, userIds?: string[]): "melee" | "ranged" | undefined {
  const entry = findSpellByName(spell, userIds);
  return entry?.source === "homebrew" ? (normalizeSpellMech(entry.data.mech, entry.level)?.attack ?? undefined) : undefined;
}

export function spellMechanicsFor(input: {
  spell: string;
  userId?: string;
  userIds?: string[];
}): ResolvedSpellMech | null {
  const entry = findSpellByName(input.spell, input.userIds ?? input.userId);
  if (entry) {
    // A homebrew spell may carry its own block (src/lib/homebrew/gear.ts),
    // which beats parsing its prose; then the block of the published spell
    // it runs as; the prose is still parsed for damage.
    const runsAs = runsAsOf(entry);
    const mech =
      (entry.source === "homebrew" ? normalizeSpellMech(entry.data.mech, entry.level) : null) ??
      spellMechFor([entry.name, ...entry.aliases, input.spell, ...(runsAs ? [runsAs] : [])]) ??
      packSpellMech(entry);
    return mech
      ? { mech, name: entry.name, spellLevel: entry.level, concentration: entry.concentration, ...(runsAs ? { runsAs } : {}) }
      : null;
  }
  // No content database (or an unbundled name): the authored layer and the
  // checklist still answer, the level and the concentration flag included.
  const authored = authoredSpellRow(input.spell);
  const bundled = bundledSpellFacts(input.spell);
  const mech =
    spellMechFor([input.spell, bundled?.name ?? input.spell]) ??
    (authored ? parseSpellMech({ desc: authored.desc }) : null) ??
    bakedSpellMech(input.spell) ??
    null;
  if (!mech) {
    return null;
  }
  return {
    mech,
    name: authored?.name ?? bundled?.name ?? input.spell,
    spellLevel: authored?.level ?? bundled?.level ?? 1,
    concentration: authored?.concentration ?? bundled?.concentration ?? false,
  };
}
