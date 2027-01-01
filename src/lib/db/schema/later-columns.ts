// Schema step 8 (src/lib/db/schema/index.ts): later repairs, and the columns
// that came after them.
import type { SqliteDatabase } from "@/lib/db/driver";
import { repairFeatSpellMisreadings } from "@/lib/db/feat-spell-repair";
import { backfillNpcHeard } from "@/lib/db/npc-heard-backfill";
import { repairSkewedPersonalities } from "@/lib/db/npc-personality-repair";
import { tellPrivateEntries } from "@/lib/db/private-entry-provenance";
import { backfillPrivateFavour } from "@/lib/db/private-favour-backfill";
import { backfillNpcMet, backfillWorkshopLinks } from "@/lib/db/schema/backfills";
import { columnAdder } from "@/lib/db/schema/columns";

export function addLaterColumns(db: SqliteDatabase) {
  const addColumns = columnAdder(db);

  // Clock-driven disease and poison rows were once filed under the literal
  // turn "clock", one false turn per campaign that "Revert this turn" undid
  // all at once (issue #622). They belong to no turn anyone can name now.
  // One pass, guarded by an app_settings marker.
  const clockTurnMarker = db.prepare(`SELECT key FROM app_settings WHERE key = 'audit_clock_turn_cleared'`).get();
  if (!clockTurnMarker) {
    db.transaction(() => {
      db.prepare(`UPDATE sheet_audit SET turn_id = NULL WHERE turn_id = 'clock'`).run();
      db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run("audit_clock_turn_cleared", "true", new Date().toISOString());
    })();
  }
  // Tables made from a workshop before the link had a row of its own were
  // known by the prep they copied from it: each such table keeps its link.
  // One pass, guarded by an app_settings marker.
  const workshopLinkMarker = db.prepare(`SELECT key FROM app_settings WHERE key = 'workshop_link_backfill_done'`).get();
  if (!workshopLinkMarker) {
    db.transaction(() => {
      backfillWorkshopLinks(db);
      db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run("workshop_link_backfill_done", "true", new Date().toISOString());
    })();
  }
  // Databases that created player_webhooks before receivers could carry
  // their own Authorization value or extra headers (docs/player-webhooks.md).
  addColumns("player_webhooks", [["authorization_header", `TEXT`], ["extra_headers", `TEXT`]]);
  // A poll link instead of a receiver (docs/player-webhooks.md): the SHA-256
  // of the link's secret, for an agent that cannot take incoming requests
  // and checks the link instead. Such a row has no url and gets no deliveries.
  addColumns("player_webhooks", [["poll_token_hash", `TEXT`]]);
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_player_webhooks_poll ON player_webhooks(poll_token_hash) WHERE poll_token_hash IS NOT NULL`);
  // How many calls a row stands for: one, until the retention pass merges
  // old rows into one per month (src/lib/ops/retention.ts).
  addColumns("usage_events", [["calls", `INTEGER NOT NULL DEFAULT 1`]]);
  // What the backend served from its prompt cache and spent reasoning, where
  // it said (src/lib/usage/parse.ts); NULL when it did not.
  addColumns("usage_events", [["cached_input_tokens", `INTEGER`], ["reasoning_tokens", `INTEGER`]]);
  // A lasting companion's conscience (issue 503 Phase 1), on the row behind
  // it (src/lib/db/companion-conscience.ts): what it holds to, as
  // [{value, strength, faction}] (src/lib/dm/companion-values-logic.ts); its
  // rung on the ladder and any ultimatum (src/lib/dm/conscience-logic.ts);
  // and, after a dismissal, the sheet it left with (#503 Phase 0.4), so a
  // return brings back the same person. '' for every ordinary NPC. The row
  // is snapshotted with npcs, so a rewind puts all three back.
  addColumns("npcs", [
    ["values_json", `TEXT NOT NULL DEFAULT ''`],
    ["conscience_json", `TEXT NOT NULL DEFAULT ''`],
    ["companion_snapshot_json", `TEXT NOT NULL DEFAULT ''`],
  ]);
  // A lasting companion's leaving (issue 503 Phases 2 and 3,
  // src/lib/db/companion-departures.ts): the plan it holds before it goes (a
  // storyteller secret), and once gone how it went, the experience the party
  // earned since, and the return it is gathering help for. '' for everyone
  // else; snapshotted with the row, so a rewind undoes a departure whole.
  addColumns("npcs", [["departure_json", `TEXT NOT NULL DEFAULT ''`]]);
  // A lasting companion inside the party (issue 503 Phase 4,
  // src/lib/db/companion-conduct.ts): the share it wants before a fight, the
  // fight it last took a blow in, what it last refused; and its hidden
  // agenda (Phase 8, src/lib/db/companion-agenda.ts), a storyteller secret.
  // '' for everyone else; snapshotted with the row, so a rewind restores both.
  addColumns("npcs", [
    ["conduct_json", `TEXT NOT NULL DEFAULT ''`],
    ["agenda_json", `TEXT NOT NULL DEFAULT ''`],
  ]);
  // Someone the party already knows when the story begins, and how (issue
  // 731, src/lib/dm/known-before-logic.ts): {grade, how}, or '' for anyone
  // the party meets in play. A module carries it to the tables made from it.
  addColumns("npcs", [["known_before_json", `TEXT NOT NULL DEFAULT ''`]]);
  // The NPC's body as the server keeps it: free or someone's prisoner, what
  // holds them, standing or down, travelling with the party
  // (src/lib/dm/npc-state-logic.ts). '' is a free, unbound, standing NPC.
  addColumns("npcs", [["state_json", `TEXT NOT NULL DEFAULT ''`]]);
  // The character whose fall unconscious let a dropped row go (SRD 5.1,
  // Unconscious: "drops whatever it's holding"; src/lib/dm/fallen-gear.ts):
  // their own pick-up and the fight's end give it back with its attunement,
  // which dropping never ends. Null for anything put down any other way.
  addColumns("dropped_items", [["owner_id", `TEXT`]]);
  // When the party first dealt with an NPC (src/lib/db/npcs.ts Npc.metAt),
  // which a reaction roll reads: it is for strangers. The rows already
  // played get it once, from what play recorded about them.
  const npcColumns = db.prepare(`PRAGMA table_info(npcs)`).all() as Array<{ name: string }>;
  if (!npcColumns.some((column) => column.name === "met_at")) {
    addColumns("npcs", [["met_at", `TEXT NOT NULL DEFAULT ''`]]);
    backfillNpcMet(db);
  }
  // When the story first said an NPC's name to the table (Npc.heardAt):
  // met or heard, every seat is sent them; anyone else stays with the seats
  // that read the whole cast (issue 650). The rows already played get it
  // once, from the transcript they were named in.
  if (!npcColumns.some((column) => column.name === "heard_at")) {
    addColumns("npcs", [["heard_at", `TEXT NOT NULL DEFAULT ''`]]);
    backfillNpcHeard(db);
  }
  // A god's favour is its worshipper's own business
  // (src/lib/db/private-favour-backfill.ts). One pass, guarded by an
  // app_settings marker.
  const favourMarker = db.prepare(`SELECT key FROM app_settings WHERE key = 'private_favour_backfill_done'`).get();
  if (!favourMarker) {
    db.transaction(() => {
      backfillPrivateFavour(db);
      db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run("private_favour_backfill_done", "true", new Date().toISOString());
    })();
  }
  // Personalities saved from the skewed name hash move onto the corrected
  // spread, keeping what play drifted (issue 732,
  // src/lib/db/npc-personality-repair.ts). One pass, guarded by an
  // app_settings marker.
  const personalityMarker = db.prepare(`SELECT key FROM app_settings WHERE key = 'npc_personality_repair_done'`).get();
  if (!personalityMarker) {
    db.transaction(() => {
      repairSkewedPersonalities(db);
      db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run("npc_personality_repair_done", "true", new Date().toISOString());
    })();
  }
  // Workshop co-authors (src/lib/db/workshop-coauthors.ts): an invite waits
  // for its answer as 'invited'; an accepted one is 'active' and also seats
  // the co-author as a member, so the campaign routes admit them. Who saved
  // a homebrew entry, and who made each kept version of it, so a shared
  // workshop's history says whose words each one is. Who last saved a
  // WorldForge entry lives beside the world document (record_edits), so the
  // document and every file made from it stay as they were.
  db.exec(`
    CREATE TABLE IF NOT EXISTS workshop_coauthors (
      workshop_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('invited','active')),
      invited_by TEXT NOT NULL,
      invited_at TEXT NOT NULL,
      answered_at TEXT,
      PRIMARY KEY (workshop_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_workshop_coauthors_user ON workshop_coauthors (user_id, status);
    CREATE TABLE IF NOT EXISTS record_edits (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      record_key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      edited_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, record_key)
    );
    CREATE TABLE IF NOT EXISTS session_proposals (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      session_number INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('running','ready','failed')),
      source TEXT NOT NULL DEFAULT '',
      proposals_json TEXT NOT NULL DEFAULT '[]',
      error TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, session_number)
    );
  `);
  addColumns("homebrew_entries", [["updated_by", "TEXT"]]);
  addColumns("homebrew_versions", [["saved_by", "TEXT"]]);
  // Who made each earlier version of a campaign's own record, in a shared
  // workshop's history (src/lib/db/record-versions.ts).
  addColumns("record_versions", [["saved_by", "TEXT"]]);
  // Sheets written while ODM's Magic Initiate and Telepathic were misread
  // (src/lib/db/feat-spell-repair.ts): the phantom cantrip "It" comes off
  // and Telepathic's free cast goes on. One pass, guarded by a marker.
  const featSpellMarker = db.prepare(`SELECT key FROM app_settings WHERE key = 'feat_spell_repair_done'`).get();
  if (!featSpellMarker) {
    db.transaction(() => {
      repairFeatSpellMisreadings(db);
      db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run("feat_spell_repair_done", "true", new Date().toISOString());
    })();
  }
  // Creatures and items imported from a published book before entries kept
  // where they came from say it now (src/lib/db/private-entry-provenance.ts).
  // One pass, guarded by a marker: later marks are told as they are made.
  const privateEntryMarker = db.prepare(`SELECT key FROM app_settings WHERE key = 'private_entries_told'`).get();
  if (!privateEntryMarker) {
    db.transaction(() => {
      tellPrivateEntries(db);
      db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`).run("private_entries_told", "true", new Date().toISOString());
    })();
  }
}
