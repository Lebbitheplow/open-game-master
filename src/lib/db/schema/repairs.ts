// Schema step 6 (src/lib/db/schema/index.ts): tables rebuilt because SQLite
// cannot alter a CHECK or drop a UNIQUE, and rows older versions wrote put
// right once each.
import { fileAnsweredHeldCards } from "@/lib/db/answered-cards-backfill";
import type { SqliteDatabase } from "@/lib/db/driver";
import { backfillLegacyItemRows } from "@/lib/db/item-row-backfill";
import { backfillNarratorVoices } from "@/lib/db/narrator-voice-backfill";
import { backfillLibraryPortraits, backfillNpcBonds, backfillSheetPortraits, backfillWorldTexts, repairWorkshopDmSeats } from "@/lib/db/schema/backfills";
import { columnAdder } from "@/lib/db/schema/columns";
import { rebuildAskScopes, rebuildBattleTokens, rebuildCharacterSheets, rebuildHomebrewKinds } from "@/lib/db/schema/rebuilds";

export function repairStoredRows(db: SqliteDatabase) {
  const addColumns = columnAdder(db);

  // The romance meter was generalized into the relationship meter: one
  // approval score spanning hostility to devotion, with romance as a ladder
  // on top. A table rebuild rather than a rename because the old stage CHECK
  // named a rung ('warm') the new ladder does not have, and SQLite cannot
  // alter a CHECK. Rows carry over with their meter intact; 'warm' (an
  // unspoken spark) is now simply a high approval with no romance declared.
  const legacyRomances = db
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'romances'`)
    .get();
  if (legacyRomances) {
    db.exec(`
      INSERT OR IGNORE INTO relationships (
        id, campaign_id, character_id, character_name, subject_kind, subject_name,
        subject_id, approval, romance, status, flags_json, memories_json, beats_json,
        apart_chapters, last_shift_turn, created_at, updated_at
      )
      SELECT id, campaign_id, character_id, character_name, subject_kind, subject_name,
             subject_id, affection,
             CASE stage WHEN 'warm' THEN 'none' ELSE stage END,
             status, flags_json, memories_json, gestures_json,
             apart_chapters, last_shift_turn, created_at, updated_at
      FROM romances;
      DROP TABLE romances;
    `);
  }

  // Folds the old npcs.bonds_json meters into the relationships table so a
  // grudge or a friendship earned before the meter existed arrives at the
  // tier it always meant. One-time, guarded by an app_settings marker.
  const bondMarker = db
    .prepare(`SELECT key FROM app_settings WHERE key = 'npc_bond_backfill_done'`)
    .get();
  if (!bondMarker) {
    backfillNpcBonds(db);
    db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`,
    ).run("npc_bond_backfill_done", "true", new Date().toISOString());
  }

  // Portraits uploaded in-game used to reach the library only on campaign
  // end; they now mirror immediately. One-time catch-up for portraits that
  // were stranded on campaign sheets, guarded by an app_settings marker.
  const portraitMarker = db
    .prepare(`SELECT key FROM app_settings WHERE key = 'portrait_backfill_done'`)
    .get();
  if (!portraitMarker) {
    backfillLibraryPortraits(db);
    db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`,
    ).run("portrait_backfill_done", "true", new Date().toISOString());
  }

  // The one place this schema rebuilds a table instead of adding to it.
  //
  // battle_tokens.kind carried CHECK (kind IN ('pc','enemy')), and a CHECK
  // cannot be widened by ALTER TABLE. The alternative was to file the DM's
  // neutral NPCs and props as enemies, which would have put a barrel into
  // encounter difficulty maths and made it a legal target for every attack
  // the engine can resolve. So: rebuild, once, detected from the stored DDL
  // rather than from a marker row, so it is idempotent even if it is
  // interrupted halfway.
  rebuildBattleTokens(db);

  // The second rebuild, for the same reason: a table constraint cannot be
  // dropped by ALTER TABLE. character_sheets was created with UNIQUE
  // (campaign_id, user_id), so a table that allows several characters per
  // player could never store the second one.
  rebuildCharacterSheets(db);

  // The third: homebrew_entries.kind's CHECK gains 'hazard' (the workshop's
  // traps, poisons and diseases, src/lib/homebrew/hazard-data.ts).
  rebuildHomebrewKinds(db);

  // The fourth: campaign_asks.scope's CHECK gains 'plan' (issue 1227), and
  // the row gains the proposals a planning answer made.
  rebuildAskScopes(db);
  addColumns("campaign_asks", [["proposals_json", `TEXT NOT NULL DEFAULT '[]'`]]);

  // Reverse catch-up: library uploads used to skip campaign clones, so
  // sheets copied before their photo existed still have none. Fill-only.
  const sheetPortraitMarker = db
    .prepare(`SELECT key FROM app_settings WHERE key = 'sheet_portrait_backfill_done'`)
    .get();
  if (!sheetPortraitMarker) {
    backfillSheetPortraits(db);
    db.prepare(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`,
    ).run("sheet_portrait_backfill_done", "true", new Date().toISOString());
  }

  // Tables in a language Kokoro speaks that still have the English narrator
  // every campaign once started on move to their own language's narrator
  // (src/lib/db/narrator-voice-backfill.ts). One-time, so a table that picks
  // the English voice again keeps it.
  const narratorMarker = db.prepare(`SELECT key FROM app_settings WHERE key = 'narrator_language_backfill_done'`).get();
  if (!narratorMarker) {
    backfillNarratorVoices(db);
    db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run(
      "narrator_language_backfill_done",
      "true",
      new Date().toISOString(),
    );
  }

  // Workshops imported from a bundle before 0.24.9 were written with the
  // campaign defaults (an AI narrator, no human seat), so their owner had no
  // DM caps and the DM-only panels came up blank (issue #121). Seat every
  // such owner as the DM. Idempotent: a repaired row no longer matches.
  repairWorkshopDmSeats(db);

  // Lore entries with two texts (audit finding WF-13): an import cut a long
  // text to fit the lore row and kept the whole as a WorldForge article
  // beside it, and the wiki showed the article over every later edit of the
  // row. A lore entry's body is now its one account
  // (src/lib/worldforge/account.ts). Where one text holds the other they
  // become one body, nothing lost; where they differ both stay, and the
  // editor asks which to keep. One pass, guarded by an app_settings marker.
  const worldTextMarker = db.prepare(`SELECT key FROM app_settings WHERE key = 'world_text_backfill_done'`).get();
  if (!worldTextMarker) {
    db.transaction(() => {
      backfillWorldTexts(db);
      db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run("world_text_backfill_done", "true", new Date().toISOString());
    })();
  }

  // Items saved before names were read whole keep the weapon or armor the
  // words of their English name gave them (src/lib/db/item-row-backfill.ts).
  // One pass, guarded by an app_settings marker.
  const itemRowMarker = db.prepare(`SELECT key FROM app_settings WHERE key = 'item_row_backfill_done'`).get();
  if (!itemRowMarker) {
    db.transaction(() => {
      backfillLegacyItemRows(db);
      db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run("item_row_backfill_done", "true", new Date().toISOString());
    })();
  }

  // A turn lists the held roll cards it has answered with the plain ones
  // (dm-turns.ts answeredPendingIds, issue #1073), where it used to find a
  // held card's answer by reading its conversation. The turns open across
  // the upgrade are read that way one last time
  // (src/lib/db/answered-cards-backfill.ts). One pass, guarded by an
  // app_settings marker: read again later, a held card that has landed and
  // not been answered could be marked, and its call left unanswered.
  const heldCardMarker = db.prepare(`SELECT key FROM app_settings WHERE key = 'held_cards_answered_backfill_done'`).get();
  if (!heldCardMarker) {
    db.transaction(() => {
      fileAnsweredHeldCards(db);
      db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run("held_cards_answered_backfill_done", "true", new Date().toISOString());
    })();
  }
}
