// One-time repairs of rows an older version wrote. The steps of
// src/lib/db/schema/index.ts call each where its columns stand, most of them
// once behind an app_settings marker.
import type { SqliteDatabase } from "@/lib/db/driver";
import { populateFeatures } from "@/lib/srd/features";
import { ROW_TEXT, settleLoreTexts } from "@/lib/worldforge/account";

// A workshop is its owner's prep space and the owner is always its DM
// (src/lib/db/workshops.ts WORKSHOP_GAME_SETTINGS). Rows that say otherwise
// were written by the bundle importer before it shared that constant; this
// rewrites the seat and the four settings that keep a workshop silent, and
// leaves every other setting (genre, target party, variant rules) alone.
// Exported so scripts/test-workshop-integration.mjs can drive it against a
// row it has broken on purpose.
export function repairWorkshopDmSeats(db: SqliteDatabase): number {
  const rows = db
    .prepare(
      `SELECT id, owner_user_id, game_settings_json FROM campaigns
       WHERE kind = 'workshop' AND human_dm_user_id IS NULL`,
    )
    .all() as Array<{ id: string; owner_user_id: string; game_settings_json: string | null }>;
  const update = db.prepare(
    `UPDATE campaigns SET human_dm_user_id = owner_user_id, game_settings_json = ? WHERE id = ?`,
  );
  let repaired = 0;
  for (const row of rows) {
    let settings: Record<string, unknown> = {};
    try {
      const parsed: unknown = JSON.parse(row.game_settings_json ?? "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        settings = parsed as Record<string, unknown>;
      }
    } catch {
      // Unreadable settings are replaced by the workshop defaults alone.
    }
    settings.dmMode = "human";
    settings.aiStorySetup = false;
    settings.worldSimulation = false;
    settings.holdSubmissions = false;
    update.run(JSON.stringify(settings), row.id);
    repaired += 1;
  }
  return repaired;
}

// The rule of src/lib/dm/companion-command.ts defaultCommander, read from the
// rows: a party companion (not a summon) at a table where the AI tells the
// story and exactly one player holds a party slot follows that player.
export function backfillCompanionCommanders(db: SqliteDatabase) {
  const companions = db
    .prepare(
      `SELECT id, campaign_id FROM character_sheets
       WHERE is_companion = 1 AND companion_kind = 'party' AND summon_json IS NULL`,
    )
    .all() as Array<{ id: string; campaign_id: string }>;
  const campaignRow = db.prepare(
    `SELECT human_dm_user_id, assistant_dm_user_id, game_settings_json FROM campaigns WHERE id = ?`,
  );
  const members = db.prepare(`SELECT user_id FROM campaign_members WHERE campaign_id = ?`);
  const update = db.prepare(`UPDATE character_sheets SET commanded_by = ? WHERE id = ?`);
  for (const companion of companions) {
    const campaign = campaignRow.get(companion.campaign_id) as
      | { human_dm_user_id: string | null; assistant_dm_user_id: string | null; game_settings_json: string }
      | undefined;
    if (!campaign) {
      continue;
    }
    let dmMode = "ai";
    try {
      dmMode = (JSON.parse(campaign.game_settings_json) as { dmMode?: string }).dmMode ?? "ai";
    } catch {
      // An unreadable settings blob reads as the default storyteller.
    }
    // src/lib/dm/viewer.ts hasHumanDm: a person narrates, so they play the companions.
    if ((dmMode === "human" || dmMode === "assisted") && campaign.human_dm_user_id) {
      continue;
    }
    const dmSeats = dmMode === "ai" ? [] : [campaign.human_dm_user_id, campaign.assistant_dm_user_id];
    const players = (members.all(companion.campaign_id) as Array<{ user_id: string }>)
      .map((row) => row.user_id)
      .filter((id) => !dmSeats.includes(id));
    if (players.length === 1) {
      update.run(players[0], companion.id);
    }
  }
}

// Copy each library character's portrait onto linked campaign sheets that
// have none; sheets with their own portrait are left alone.
export function backfillSheetPortraits(db: SqliteDatabase) {
  const rows = db
    .prepare(
      `SELECT cs.id AS id, lc.sheet_json AS sheet_json
       FROM character_sheets cs
       JOIN library_characters lc ON lc.id = cs.library_character_id
       WHERE cs.portrait_json IS NULL`,
    )
    .all() as Array<{ id: string; sheet_json: string }>;
  const update = db.prepare(`UPDATE character_sheets SET portrait_json = ? WHERE id = ?`);
  for (const row of rows) {
    try {
      const sheet = JSON.parse(row.sheet_json) as { portrait?: unknown };
      if (sheet.portrait) {
        update.run(JSON.stringify(sheet.portrait), row.id);
      }
    } catch {
      // Unparseable blobs stay untouched.
    }
  }
}

// Marks met the NPCs play already shows the party has dealt with: an
// attitude a social check moved (last_shift_turn holds its turn), a
// companion behind the row, an approval meter with someone in the
// party, or a reaction roll made for them by name (the roll's detail is
// "Reaction roll for <name>", src/lib/dm/social-tools.ts). Anyone else
// stays a stranger: the old rows cannot say more.
export function backfillNpcMet(db: SqliteDatabase) {
  db.prepare(
    `UPDATE npcs SET met_at = updated_at
     WHERE met_at = '' AND (
       last_shift_turn != ''
       OR companion_sheet_id != ''
       OR EXISTS (
         SELECT 1 FROM relationships r
         WHERE r.campaign_id = npcs.campaign_id AND r.subject_kind = 'npc'
           AND (r.subject_id = npcs.id OR r.subject_name = npcs.name)
       )
       OR EXISTS (
         SELECT 1 FROM rolls
         WHERE rolls.campaign_id = npcs.campaign_id AND rolls.detail = 'Reaction roll for ' || npcs.name
       )
     )`,
  ).run();
}

// Folds every npcs.bonds_json entry into a relationships row at the meter
// value the coarse -3..+3 score always stood for. Skips bonds whose
// character sheet is gone and never overwrites a relationship the new
// system already opened.
export function backfillNpcBonds(db: SqliteDatabase) {
  const npcs = db
    .prepare(`SELECT id, campaign_id, name, bonds_json FROM npcs WHERE bonds_json != '[]'`)
    .all() as Array<{ id: string; campaign_id: string; name: string; bonds_json: string }>;
  if (!npcs.length) {
    return;
  }
  const sheetName = db.prepare(`SELECT name FROM character_sheets WHERE id = ?`);
  const insert = db.prepare(
    `INSERT OR IGNORE INTO relationships
       (id, campaign_id, character_id, character_name, subject_kind, subject_name,
        subject_id, approval, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'npc', ?, ?, ?, ?, ?)`,
  );
  const now = new Date().toISOString();
  for (const npc of npcs) {
    let bonds: Array<{ characterId?: unknown; score?: unknown }>;
    try {
      const parsed = JSON.parse(npc.bonds_json);
      bonds = Array.isArray(parsed) ? parsed : [];
    } catch {
      continue;
    }
    for (const bond of bonds) {
      const characterId = typeof bond?.characterId === "string" ? bond.characterId : "";
      const score = Math.round(Number(bond?.score ?? 0));
      if (!characterId || !score) {
        continue;
      }
      const sheet = sheetName.get(characterId) as { name: string } | undefined;
      if (!sheet) {
        continue;
      }
      insert.run(
        crypto.randomUUID(),
        npc.campaign_id,
        characterId,
        sheet.name,
        npc.name,
        npc.id,
        // Mirrors approvalFromBond in src/lib/dm/relationship-logic.ts; kept
        // as a literal here so the schema pass imports nothing.
        Math.max(-100, Math.min(100, score * 15)),
        now,
        now,
      );
    }
  }
}

// Folds a lore entry's two texts into one body where one holds the other
// (see the call in ensureSchema). Returns how many became one, for the tests.
export function backfillWorldTexts(db: SqliteDatabase): number {
  const docs = db.prepare(`SELECT campaign_id, doc_json FROM world_forge`).all() as Array<{ campaign_id: string; doc_json: string }>;
  const bodyOf = db.prepare(`SELECT body FROM lore_entries WHERE id = ? AND campaign_id = ?`);
  const setBody = db.prepare(`UPDATE lore_entries SET body = ? WHERE id = ?`);
  const setDoc = db.prepare(`UPDATE world_forge SET doc_json = ? WHERE campaign_id = ?`);
  let settled = 0;
  for (const row of docs) {
    let doc: { entries?: Record<string, { article?: unknown }> };
    try {
      doc = JSON.parse(row.doc_json);
    } catch {
      continue; // Unparseable documents stay untouched.
    }
    let changed = false;
    for (const [ref, entry] of Object.entries(doc.entries ?? {})) {
      if (!ref.startsWith("lore:") || !entry || typeof entry.article !== "string" || !entry.article.trim()) continue;
      const id = ref.slice("lore:".length);
      const lore = bodyOf.get(id, row.campaign_id) as { body: string } | undefined;
      if (!lore) continue;
      const one = settleLoreTexts(lore.body ?? "", entry.article, ROW_TEXT.lore);
      if (!one) continue;
      if (one.body !== lore.body) setBody.run(one.body, id);
      entry.article = "";
      changed = true;
      settled += 1;
    }
    if (changed) setDoc.run(JSON.stringify(doc), row.campaign_id);
  }
  return settled;
}

// Links each table to every workshop it holds copied prep from, dated by the
// first copy (see the call in ensureSchema). A link already there stays as
// it is. Both ends are joined to a live row, since OR IGNORE does not cover
// a foreign key and an origin row left over from a table gone without its
// cascade would stop the boot. Returns how many were made, for the tests.
export function backfillWorkshopLinks(db: SqliteDatabase): number {
  return db
    .prepare(
      `INSERT OR IGNORE INTO campaign_workshops (campaign_id, workshop_id, created_at)
       SELECT o.campaign_id, o.origin_id, MIN(o.created_at)
         FROM content_origins o
         JOIN campaigns c ON c.id = o.campaign_id
         JOIN campaigns w ON w.id = o.origin_id AND w.kind = 'workshop'
        GROUP BY o.campaign_id, o.origin_id`,
    )
    .run().changes;
}

// Copy each linked campaign sheet's portrait into its library character when
// the library copy has none; the newest campaign sheet wins.
export function backfillLibraryPortraits(db: SqliteDatabase) {
  const rows = db
    .prepare(
      `SELECT lc.id AS id, lc.sheet_json AS sheet_json, cs.portrait_json AS portrait_json
       FROM library_characters lc
       JOIN character_sheets cs ON cs.library_character_id = lc.id
       WHERE cs.portrait_json IS NOT NULL
       ORDER BY cs.updated_at ASC`,
    )
    .all() as Array<{ id: string; sheet_json: string; portrait_json: string }>;
  const update = db.prepare(`UPDATE library_characters SET sheet_json = ? WHERE id = ?`);
  // ASC ordering means later (newer) rows overwrite earlier ones in the map.
  const newestPortraits = new Map<string, { id: string; sheet_json: string; portrait_json: string }>();
  for (const row of rows) {
    newestPortraits.set(row.id, row);
  }
  for (const row of newestPortraits.values()) {
    try {
      const sheet = JSON.parse(row.sheet_json) as { portrait?: unknown };
      if (!sheet.portrait) {
        sheet.portrait = JSON.parse(row.portrait_json);
        update.run(JSON.stringify(sheet), row.id);
      }
    } catch {
      // Unparseable blobs stay untouched.
    }
  }
}

// One-time backfill when the features_json column first lands: existing
// sheets and library blobs get their SRD class features and racial traits so
// the DM prompt can honestly call the list complete from the first turn.
export function backfillSheetFeatures(db: SqliteDatabase) {
  const sheets = db
    .prepare(
      `SELECT id, class, subclass, race, level FROM character_sheets WHERE features_json IS NULL`,
    )
    .all() as Array<{ id: string; class: string; subclass: string | null; race: string; level: number }>;
  const updateSheet = db.prepare(`UPDATE character_sheets SET features_json = ? WHERE id = ?`);
  for (const row of sheets) {
    const features = populateFeatures([], row.class, row.subclass ?? "", row.race, row.level);
    updateSheet.run(JSON.stringify(features), row.id);
  }

  const blobs = db
    .prepare(`SELECT id, sheet_json, level FROM library_characters`)
    .all() as Array<{ id: string; sheet_json: string; level: number }>;
  const updateBlob = db.prepare(`UPDATE library_characters SET sheet_json = ? WHERE id = ?`);
  for (const row of blobs) {
    try {
      const sheet = JSON.parse(row.sheet_json) as {
        class?: string;
        subclass?: string;
        race?: string;
        features?: unknown;
      };
      if (!Array.isArray(sheet.features)) {
        sheet.features = populateFeatures(
          [],
          sheet.class ?? "",
          sheet.subclass ?? "",
          sheet.race ?? "",
          row.level,
        );
        updateBlob.run(JSON.stringify(sheet), row.id);
      }
    } catch {
      // A malformed blob self-heals on next instantiation; skip it here.
    }
  }
}
