// Every stored sheet re-derived against this build's rules when the database
// opens (src/lib/db/schema/campaign-columns.ts calls it), and the readers that
// answer the rules' questions about a table's workshop while that runs.
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import path from "node:path";
import { withCurrentEntrySpells } from "@/lib/characters/former-spell-names";
import { packSubclassExtras } from "@/lib/content/archetype-tables";
import type { SqliteDatabase } from "@/lib/db/driver";
import { nowIso, parseJson } from "@/lib/db/stored-values";
import { tableFeatsFrom } from "@/lib/db/table-feats";
import { tableHazardsFrom } from "@/lib/db/table-hazards";
import { actionIndexFrom, tableFeatureActionsFrom, tableFeatureEffectsFrom, tableFeatureTextsFrom, tableUsesFrom } from "@/lib/db/table-uses";
import { registerWorkshopClassesFrom } from "@/lib/db/workshop-class-sync";
import { keyedFeatChoices } from "@/lib/schemas/sheet";
import { populateResources } from "@/lib/srd/class-resources";
import { featsAsRun, registerTableFeatReader } from "@/lib/srd/feat-effects";
import { readFeatureActions } from "@/lib/srd/feature-actions-check";
import { canonicalSubclassName, populateFeatures, populateFeaturesForClasses } from "@/lib/srd/features";
import type { WornMagicItem } from "@/lib/srd/magic-items";
import { proficiencyBonusOf } from "@/lib/srd/proficiency";
import { extraSubclassOf, mergeExtras, type SubclassExtras } from "@/lib/srd/subclass-tables";
import { repairedTraining } from "@/lib/srd/subclass-training";
import { registerTableHazardReader } from "@/lib/srd/table-hazards";
import { registerActionIndexReader, registerFeatureActionReader } from "@/lib/srd/workshop-actions";
import { registerGearActionReader } from "@/lib/srd/workshop-actions-registry";
import { registerFeatureEffectReader } from "@/lib/srd/workshop-effects";
import { registerWorkshopTextReader, registerWorkshopUseReader } from "@/lib/srd/workshop-uses";

// A table's workshop feats, for the rules that read a feat wherever a sheet
// is (src/lib/srd/feat-effects.ts tableFeat). The boot resync reads them off
// the database it is still opening (resyncingDb), before getDatabase hands
// that database out.
let resyncingDb: SqliteDatabase | null = null;
registerTableFeatReader((campaignId) => {
  const db = resyncingDb ?? globalThis.__localRoleplayDb ?? null;
  return db ? tableFeatsFrom(db, campaignId) : new Map();
});
// And the uses its workshop features carry (src/lib/srd/workshop-uses.ts).
registerWorkshopUseReader((campaignId) => {
  const db = resyncingDb ?? globalThis.__localRoleplayDb ?? null;
  return db ? tableUsesFrom(db, campaignId) : new Map();
});
registerWorkshopTextReader((campaignId) => {
  const db = resyncingDb ?? globalThis.__localRoleplayDb ?? null;
  return db ? tableFeatureTextsFrom(db, campaignId) : new Map();
});
// And the standing effects they carry (src/lib/srd/workshop-effects.ts).
registerFeatureEffectReader((campaignId) => {
  const db = resyncingDb ?? globalThis.__localRoleplayDb ?? null;
  return db ? tableFeatureEffectsFrom(db, campaignId) : new Map();
});
// And the actions they carry (src/lib/srd/workshop-actions.ts), by feature
// for a sheet's holding and by name for the spell tools.
registerFeatureActionReader((campaignId) => {
  const db = resyncingDb ?? globalThis.__localRoleplayDb ?? null;
  return db ? tableFeatureActionsFrom(db, campaignId) : new Map();
});
// An item's actions as its gear carries them, checked whole on the server.
registerGearActionReader(readFeatureActions);
registerActionIndexReader((authorIds) => {
  const db = resyncingDb ?? globalThis.__localRoleplayDb ?? null;
  return db ? actionIndexFrom(db, authorIds) : new Map();
});
// And its traps, poisons and diseases (src/lib/srd/table-hazards.ts).
registerTableHazardReader((campaignId) => {
  const db = globalThis.__localRoleplayDb ?? null;
  return db ? tableHazardsFrom(db, campaignId) : new Map();
});

// Sheets created before the resource engine get counters sized from their
// existing features list; NULL resources_json is the pre-migration marker.
// Boot resync for every sheet: re-derive class/race features from the
// current tables (keeping feat/story extras; populateFeatures is
// idempotent) and re-size resources from those features, preserving spent
// uses. Self-heals table fixes and matcher fixes on existing sheets — e.g.
// the half-elf "Skill Versatility" trait once substring-matched "ki" and
// stamped monk Ki onto any half-elf, and paladins predate Channel Divinity
// landing in the base class table. Writes only rows that actually changed.
// The workshop subclasses of whoever runs a table, read with the handle the
// boot already holds (src/lib/db/subclass-extras.ts is the same for every
// other write), so the resync below regrants a workshop or pack subclass's
// features rather than dropping them.
function bootSubclassExtras(db: SqliteDatabase, campaignId: string, cache: Map<string, SubclassExtras>): SubclassExtras {
  const known = cache.get(campaignId);
  if (known) {
    return known;
  }
  let authors: string[] = [];
  try {
    const row = db
      .prepare(`SELECT owner_user_id, human_dm_user_id, assistant_dm_user_id FROM campaigns WHERE id = ?`)
      .get(campaignId) as { owner_user_id: string; human_dm_user_id: string | null; assistant_dm_user_id: string | null } | undefined;
    authors = row ? [row.owner_user_id, row.human_dm_user_id, row.assistant_dm_user_id].filter((id): id is string => Boolean(id)) : [];
  } catch {
    authors = [];
  }
  const extras = bootExtrasFor(db, authors);
  cache.set(campaignId, extras);
  return extras;
}

// The workshop subclasses of these authors, then the pack's.
function bootExtrasFor(db: SqliteDatabase, authors: string[]): SubclassExtras {
  const own: SubclassExtras = {};
  for (const author of [...new Set(authors)]) {
    const entries = db
      .prepare(`SELECT name, data_json FROM homebrew_entries WHERE user_id = ? AND kind = 'archetype'`)
      .all(author) as Array<{ name: string; data_json: string }>;
    for (const entry of entries) {
      const data = withCurrentEntrySpells("archetype", entry.data_json, JSON.parse(entry.data_json) as Record<string, unknown>);
      const classId = String(data.classSlug ?? "").toLowerCase();
      const table = extraSubclassOf({ name: entry.name, source: "homebrew", data });
      if (classId && table) {
        (own[classId] ??= []).push(table);
      }
    }
  }
  return mergeExtras(own, packSubclassExtras());
}

// The boot resync below re-derives every sheet, and its answer depends only
// on the rules this build carries, the content pack, the workshop subclasses
// and feats on this server, and who sits in each campaign's DM seats. A
// restart of the same build over the same data would rewrite nothing, yet it
// read and re-derived every sheet before the first request. So a production
// boot records what it resynced against and the next boot skips the pass
// when nothing it depends on has changed. Development and test runs (no
// build stamp) resync every time, as before, since their code changes
// without a new build.
const SHEET_RESYNC_KEY = "sheet_resync_fingerprint";

export function sheetResyncFingerprint(
  db: SqliteDatabase,
  // Read member by member: next.config.ts inlines the build stamps into the
  // bundle only where the code names them, so process.env as a whole would
  // never carry them.
  env: { NODE_ENV?: string; ODM_BUILD_TIME?: string; ODM_BUILD_COMMIT?: string; CONTENT_DB_PATH?: string } = {
    NODE_ENV: process.env.NODE_ENV,
    ODM_BUILD_TIME: process.env.ODM_BUILD_TIME,
    ODM_BUILD_COMMIT: process.env.ODM_BUILD_COMMIT,
    CONTENT_DB_PATH: process.env.CONTENT_DB_PATH,
  },
): string | null {
  if (env.NODE_ENV !== "production" || !env.ODM_BUILD_TIME) {
    return null;
  }
  const hash = createHash("sha256");
  hash.update(`build ${env.ODM_BUILD_COMMIT ?? ""} ${env.ODM_BUILD_TIME}\n`);
  try {
    const pack = statSync(
      env.CONTENT_DB_PATH || path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "content", "open5e.sqlite"),
    );
    hash.update(`pack ${pack.size} ${pack.mtimeMs}\n`);
  } catch {
    hash.update("pack none\n");
  }
  const homebrew = db
    .prepare(
      `SELECT COUNT(*) AS n, MAX(updated_at) AS at FROM homebrew_entries WHERE kind IN ('archetype', 'feat')`,
    )
    .get() as { n: number; at: string | null };
  hash.update(`homebrew ${homebrew.n} ${homebrew.at ?? ""}\n`);
  const seats = db
    .prepare(
      `SELECT id, owner_user_id, human_dm_user_id, assistant_dm_user_id FROM campaigns ORDER BY id`,
    )
    .all() as Array<Record<string, string | null>>;
  for (const seat of seats) {
    hash.update(`${seat.id} ${seat.owner_user_id} ${seat.human_dm_user_id ?? ""} ${seat.assistant_dm_user_id ?? ""}\n`);
  }
  return hash.digest("hex");
}

export function backfillSheetResources(db: SqliteDatabase) {
  const fingerprint = sheetResyncFingerprint(db);
  if (fingerprint) {
    const done = db.prepare(`SELECT value_json FROM app_settings WHERE key = ?`).get(SHEET_RESYNC_KEY) as
      | { value_json: string }
      | undefined;
    if (done && parseJson<{ fingerprint?: string }>(done.value_json, {}).fingerprint === fingerprint) {
      return;
    }
  }
  resyncSheets(db);
  if (fingerprint) {
    db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    ).run(SHEET_RESYNC_KEY, JSON.stringify({ fingerprint }), nowIso());
  }
}

// Every sheet and library character re-derived against this build's rules.
// Exported so scripts/test-subclass-training.mjs can drive it against a row
// it has broken on purpose, as the boot does.
export function resyncSheets(db: SqliteDatabase) {
  resyncingDb = db;
  try {
    // The workshop's classes, registered from this database before a sheet
    // is re-derived. A server registers them after its first query
    // (src/instrumentation.ts), and that query is what opens the database
    // and runs this pass: a sheet of a workshop class was read here as a
    // class with no features and written back without them.
    registerWorkshopClassesFrom(db);
    const started = Date.now();
    const { checked, changed, failed, firstFailure } = resyncSheetResources(db);
    if (checked > 0) {
      console.log(`[db] resynced ${checked} character sheets against this build's rules (${changed} changed) in ${Date.now() - started} ms`);
    }
    if (failed > 0) {
      console.warn(`[db] ${failed} character sheets could not be re-derived and stay as stored (the first: ${firstFailure})`);
    }
    const library = resyncLibraryTraining(db);
    if (library > 0) {
      console.log(`[db] repaired the subclass name or training of ${library} library characters`);
    }
  } finally {
    resyncingDb = null;
  }
}

// Rows written per transaction: one commit per sheet made a large world's
// boot pay a journal write for every character.
const RESYNC_BATCH = 200;

function resyncSheetResources(db: SqliteDatabase): { checked: number; changed: number; failed: number; firstFailure: string } {
  const sheets = db
    .prepare(
      `SELECT id, campaign_id, class, subclass, race, level, abilities_json, features_json, resources_json,
              classes_json, feats_json, proficiencies_json, equipment_json, alignment, background
         FROM character_sheets`,
    )
    .all() as Array<{
    equipment_json: string | null;
    alignment: string | null; background: string | null;
    id: string;
    campaign_id: string;
    class: string;
    subclass: string | null;
    race: string;
    level: number;
    abilities_json: string;
    features_json: string | null;
    resources_json: string | null;
    classes_json: string | null;
    feats_json: string | null;
    proficiencies_json: string;
  }>;
  if (!sheets.length) {
    return { checked: 0, changed: 0, failed: 0, firstFailure: "" };
  }
  const update = db.prepare(
    `UPDATE character_sheets SET features_json = ?, resources_json = ?, proficiencies_json = ?, subclass = ?, classes_json = ? WHERE id = ?`,
  );
  const extrasByCampaign = new Map<string, SubclassExtras>();
  type Pending = [string, string, string, string | null, string | null, string];
  const pending: Pending[] = [];
  let changed = 0;
  let failed = 0;
  let firstFailure = "";
  const flush = db.transaction((rows: Pending[]) => {
    for (const row of rows) {
      update.run(...row);
    }
  });
  for (const row of sheets) {
    const storedSubclass = row.subclass;
    try {
      const existingFeatures = JSON.parse(row.features_json ?? "[]") as Parameters<
        typeof populateFeatures
      >[0];
      const abilities = JSON.parse(row.abilities_json) as Record<string, number>;
      const mods = Object.fromEntries(
        Object.entries(abilities).map(([ability, score]) => [
          ability,
          Math.floor((score - 10) / 2),
        ]),
      );
      const existingResources = row.resources_json
        ? (JSON.parse(row.resources_json) as Parameters<typeof populateResources>[3])
        : undefined;
      // A multiclassed sheet is regranted per class at each class's own
      // level, as every write regrants it: read from the class and level
      // columns alone it would lose its second class's features on a restart.
      const storedClasses = row.classes_json
        ? (JSON.parse(row.classes_json) as Array<{ id: string; subclass: string; level: number }>)
        : [];
      const rowFeats = row.feats_json ? (JSON.parse(row.feats_json) as string[]) : [];
      const extras = bootSubclassExtras(db, row.campaign_id, extrasByCampaign);
      // The subclass under the table's own name (features.ts
      // canonicalSubclassName): a sheet saved as "life" before the doors
      // wrote that name is read by the full name wherever a rule asks for
      // the Life Domain, and gains the training below with it.
      const tabled = canonicalSubclassName(row.class, row.subclass ?? "", extras);
      const subclassNow = tabled === (row.subclass ?? "").trim() ? row.subclass : tabled;
      const classes = Array.isArray(storedClasses)
        ? storedClasses.map((entry) => ({ ...entry, subclass: canonicalSubclassName(entry.id, entry.subclass ?? "", extras) }))
        : storedClasses;
      // Rewritten only when a subclass in it changed, so an untouched row
      // keeps the bytes it has.
      const classesNow = row.classes_json && JSON.stringify(classes) !== JSON.stringify(storedClasses) ? JSON.stringify(classes) : row.classes_json;
      row.subclass = subclassNow;
      const multiclass = Array.isArray(classes) && classes.length > 1;
      const features = multiclass
        ? populateFeaturesForClasses(existingFeatures, classes, row.race, featsAsRun(rowFeats, row.campaign_id), extras)
        : populateFeatures(existingFeatures, row.class, row.subclass ?? "", row.race, row.level, featsAsRun(rowFeats, row.campaign_id), extras);
      const resources = populateResources(
        features,
        row.level,
        mods,
        existingResources,
        multiclass ? classes : undefined,
        rowFeats,
        row.campaign_id,
        { race: row.race, class: row.class, subclass: row.subclass ?? "", classes, background: row.background ?? "" },
        // An Ioun Stone of Mastery's +1 (src/lib/srd/proficiency.ts): left
        // out, every restart shrank the counters it had raised.
        proficiencyBonusOf({
          level: row.level,
          class: row.class,
          classes: multiclass ? classes : undefined,
          race: row.race,
          alignment: row.alignment ?? undefined,
          features,
          equipment: [parseJson<WornMagicItem[]>(row.equipment_json, [])].flatMap((items) => (Array.isArray(items) ? items : [])),
        }),
      );
      const nextFeatures = JSON.stringify(features);
      const nextResources = JSON.stringify(resources);
      // The training its subclass grants, added where the sheet was written
      // without it (issue 251). Only ever adds.
      const training = repairedTraining(
        { proficiencies: JSON.parse(row.proficiencies_json), abilities },
        multiclass ? classes : [{ id: row.class, level: row.level, subclass: row.subclass ?? "" }],
        extras,
      );
      const nextProficiencies = training ? JSON.stringify(training) : row.proficiencies_json;
      if (
        nextFeatures !== row.features_json ||
        nextResources !== row.resources_json ||
        nextProficiencies !== row.proficiencies_json ||
        subclassNow !== storedSubclass ||
        classesNow !== row.classes_json
      ) {
        pending.push([nextFeatures, nextResources, nextProficiencies, subclassNow, classesNow, row.id]);
        changed += 1;
        if (pending.length >= RESYNC_BATCH) {
          flush(pending.splice(0));
        }
      }
    } catch (error) {
      // Unparseable rows stay untouched; the sheet UI can still fix them.
      // Counted for the log, because a fault in the rules lands here too and
      // was never seen: issue #1129's endless reopening ended, row after
      // row, as a stack overflow nothing reported.
      failed += 1;
      firstFailure ||= error instanceof Error ? error.message : String(error);
    }
  }
  if (pending.length) {
    flush(pending.splice(0));
  }
  return { checked: sheets.length, changed, failed, firstFailure };
}

// The library's characters, the same repair: a stored Life Domain cleric
// gains the heavy armor its feature names before it next comes to a table.
// Returns how many rows changed.
export function resyncLibraryTraining(db: SqliteDatabase): number {
  const rows = db
    .prepare(`SELECT id, user_id, class, subclass, level, sheet_json FROM library_characters WHERE subclass != '' OR sheet_json LIKE '%"classes"%'`)
    .all() as Array<{ id: string; user_id: string; class: string; subclass: string; level: number; sheet_json: string }>;
  const update = db.prepare(`UPDATE library_characters SET sheet_json = ?, subclass = ? WHERE id = ?`);
  const extrasByUser = new Map<string, SubclassExtras>();
  let changed = 0;
  for (const row of rows) {
    try {
      const sheet = JSON.parse(row.sheet_json) as {
        proficiencies?: Parameters<typeof repairedTraining>[0]["proficiencies"];
        abilities?: Record<string, number>;
        featChoices?: Parameters<typeof repairedTraining>[0]["featChoices"];
        classes?: Array<{ id: string; level: number; subclass?: string }>;
        subclass?: string;
      };
      if (!sheet.proficiencies) {
        continue;
      }
      let extras = extrasByUser.get(row.user_id);
      if (!extras) {
        extras = bootExtrasFor(db, [row.user_id]);
        extrasByUser.set(row.user_id, extras);
      }
      // The table's own name for each subclass, as on a campaign's sheets
      // above, so the character comes to its next table under it.
      const subclass = canonicalSubclassName(row.class, row.subclass ?? "", extras);
      const listed = Array.isArray(sheet.classes)
        ? sheet.classes.map((entry) => ({ ...entry, ...(entry.subclass ? { subclass: canonicalSubclassName(entry.id, entry.subclass, extras) } : {}) }))
        : undefined;
      const renamed =
        subclass !== (row.subclass ?? "").trim() ||
        (sheet.subclass !== undefined && sheet.subclass !== subclass) ||
        (listed !== undefined && JSON.stringify(listed) !== JSON.stringify(sheet.classes));
      const classes = listed && listed.length > 1 ? listed : [{ id: row.class, level: row.level, subclass }];
      const training = repairedTraining(
        { proficiencies: sheet.proficiencies, abilities: sheet.abilities, featChoices: keyedFeatChoices(sheet.featChoices) },
        classes,
        extras,
      );
      if (training || renamed) {
        update.run(
          JSON.stringify({
            ...sheet,
            ...(renamed && sheet.subclass !== undefined ? { subclass } : {}),
            ...(renamed && listed ? { classes: listed } : {}),
            ...(training ? { proficiencies: training } : {}),
          }),
          renamed ? subclass : row.subclass,
          row.id,
        );
        changed += 1;
      }
    } catch {
      // An unreadable row stays as it is.
    }
  }
  return changed;
}
