import { openDatabase, type SqliteDatabase } from "./driver.ts";
import { fileSubAreasByName } from "./place-parents-backfill.ts";
import { fileAnsweredHeldCards, fileAnsweredRollCards } from "./answered-cards-backfill.ts";
import { backfillNpcHeard } from "./npc-heard-backfill.ts";
import { backfillPrivateFavour } from "./private-favour-backfill.ts";
import { repairSkewedPersonalities } from "./npc-personality-repair.ts";
import { repairFeatSpellMisreadings } from "./feat-spell-repair.ts";
import { createHash } from "node:crypto";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { serverEnv } from "../server-env.ts";
import { maintenanceState } from "../maintenance.ts";
import { populateFeatures, populateFeaturesForClasses } from "@/lib/srd/features";
import { packSubclassExtras } from "@/lib/content/archetype-tables";
import { extraSubclassOf, mergeExtras, type SubclassExtras } from "@/lib/srd/subclass-tables";
import { repairedTraining } from "@/lib/srd/subclass-training";
import { keyedFeatChoices } from "@/lib/schemas/sheet";
import { populateResources } from "@/lib/srd/class-resources";
import { proficiencyBonusOf } from "@/lib/srd/proficiency";
import type { WornMagicItem } from "@/lib/srd/magic-items";
import { featsAsRun, registerTableFeatReader } from "@/lib/srd/feat-effects";
import { tableFeatsFrom } from "@/lib/db/table-feats";
import { actionIndexFrom, tableFeatureActionsFrom, tableFeatureEffectsFrom, tableFeatureTextsFrom, tableUsesFrom } from "@/lib/db/table-uses";
import { registerActionIndexReader, registerFeatureActionReader } from "@/lib/srd/workshop-actions";
import { registerGearActionReader } from "@/lib/srd/workshop-actions-registry";
import { readFeatureActions } from "@/lib/srd/feature-actions-check";
import { registerFeatureEffectReader } from "@/lib/srd/workshop-effects";
import { registerWorkshopTextReader, registerWorkshopUseReader } from "@/lib/srd/workshop-uses";
import { registerTableHazardReader } from "@/lib/srd/table-hazards";
import { tableHazardsFrom } from "@/lib/db/table-hazards";
import { ROW_TEXT, settleLoreTexts } from "@/lib/worldforge/account";
import { backfillLegacyItemRows } from "@/lib/db/item-row-backfill";
import { backfillNarratorVoices } from "@/lib/db/narrator-voice-backfill";
import { installTurnJournal } from "@/lib/db/turn-journal";
import { registerWorkshopClassesFrom } from "@/lib/db/workshop-class-sync";

const dbPath =
  process.env.SQLITE_DB_PATH || path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "local-roleplay.sqlite");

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

declare global {
  var __localRoleplayDb: SqliteDatabase | undefined;
}

function ensureSchema(db: SqliteDatabase) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    -- The expiry sweep (pruneExpiredSessions) and signing a user out
    -- everywhere (deleteSessionsForUser, and the cascade from users).
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS account_invites (
      code TEXT PRIMARY KEY,
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      note TEXT NOT NULL DEFAULT '',
      max_uses INTEGER NOT NULL DEFAULT 1,
      used_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      invite_code TEXT NOT NULL UNIQUE,
      owner_user_id TEXT NOT NULL REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby','active','ended')),
      max_players INTEGER NOT NULL DEFAULT 5,
      starting_level INTEGER NOT NULL DEFAULT 1,
      difficulty TEXT NOT NULL DEFAULT 'normal',
      theme TEXT NOT NULL DEFAULT '',
      settings_json TEXT NOT NULL,
      scene TEXT NOT NULL DEFAULT '',
      quest_log_json TEXT NOT NULL DEFAULT '[]',
      story_summary TEXT NOT NULL DEFAULT '',
      story_summary_count INTEGER NOT NULL DEFAULT 0,
      next_seq INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaign_members (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('owner','player')),
      ready INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, user_id)
    );

    -- character_sheets carries no UNIQUE (campaign_id, user_id): a table may
    -- allow a player several characters (gameSettings.multiCharacter), and
    -- one sheet per player everywhere else is the sheet route's rule.
    -- Databases created with the constraint shed it in rebuildCharacterSheets.
    CREATE TABLE IF NOT EXISTS character_sheets (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      race TEXT NOT NULL,
      class TEXT NOT NULL,
      background TEXT NOT NULL DEFAULT '',
      alignment TEXT NOT NULL DEFAULT '',
      level INTEGER NOT NULL DEFAULT 1,
      xp INTEGER NOT NULL DEFAULT 0,
      abilities_json TEXT NOT NULL,
      max_hp INTEGER NOT NULL,
      current_hp INTEGER NOT NULL,
      temp_hp INTEGER NOT NULL DEFAULT 0,
      ac INTEGER NOT NULL,
      speed INTEGER NOT NULL DEFAULT 30,
      hit_dice_json TEXT NOT NULL,
      proficiencies_json TEXT NOT NULL,
      equipment_json TEXT NOT NULL DEFAULT '[]',
      gold INTEGER NOT NULL DEFAULT 0,
      feats_json TEXT NOT NULL DEFAULT '[]',
      features_json TEXT,
      spellcasting_json TEXT NOT NULL DEFAULT 'null',
      conditions_json TEXT NOT NULL DEFAULT '[]',
      portrait_json TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaign_messages (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      author_type TEXT NOT NULL CHECK (author_type IN ('player','dm','system')),
      user_id TEXT,
      character_id TEXT,
      content TEXT NOT NULL,
      image_request_json TEXT,
      generated_image_json TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (campaign_id, seq)
    );

    -- The newest message that carries a picture (the home screen's glance,
    -- src/lib/db/home-glance.ts), which otherwise walks back through every
    -- message since the last picture, and through all of them at a table
    -- that paints none. Only the rows with a picture are in it.
    CREATE INDEX IF NOT EXISTS idx_campaign_messages_picture
      ON campaign_messages(campaign_id, seq) WHERE generated_image_json IS NOT NULL;

    -- A message's words in another language a player at the table reads
    -- (src/lib/dm/story-translation.ts): one row per language, never per
    -- player. A view of the message, never read by the engine or the GM.
    -- source_hash is the words it was made from, so an edit or a reroll
    -- leaves it unfound, and an earlier take picked again finds its own.
    CREATE TABLE IF NOT EXISTS message_translations (
      message_id TEXT NOT NULL REFERENCES campaign_messages(id) ON DELETE CASCADE,
      locale TEXT NOT NULL,
      source_hash TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (message_id, locale, source_hash)
    );

    CREATE TABLE IF NOT EXISTS rolls (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      character_id TEXT,
      requested_by TEXT NOT NULL CHECK (requested_by IN ('dm','player')),
      roll_kind TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      expression TEXT NOT NULL,
      advantage TEXT NOT NULL DEFAULT 'none',
      dc INTEGER,
      total INTEGER NOT NULL,
      success INTEGER,
      breakdown_json TEXT NOT NULL,
      message_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_rolls_campaign_created
      ON rolls(campaign_id, created_at);

    CREATE TABLE IF NOT EXISTS campaign_events (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      type TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, seq)
    );

    -- The newest event of one type (latestEventOfType in src/lib/events.ts:
    -- the handout on the table, the title card, a break, a session's end).
    -- By the primary key alone that read walks the campaign's whole log
    -- backwards whenever the type is rare or was never logged, which is the
    -- usual case: 60 ms a lookup at 60,000 events, twice in every table
    -- snapshot.
    CREATE INDEX IF NOT EXISTS idx_campaign_events_type
      ON campaign_events(campaign_id, type, seq);

    CREATE TABLE IF NOT EXISTS homebrew_entries (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('spell','feat','item','race','background','archetype','monster','hazard','class','option_pool','enhancement')),
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (user_id, kind, slug)
    );

    -- The per-user character library. "characters" is taken by the legacy
    -- solo table (chat-scoped), so the library gets its own name. Campaign
    -- play copies a library character into character_sheets and links back
    -- via character_sheets.library_character_id.
    CREATE TABLE IF NOT EXISTS library_characters (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      race TEXT NOT NULL,
      class TEXT NOT NULL,
      subclass TEXT NOT NULL DEFAULT '',
      background TEXT NOT NULL DEFAULT '',
      level INTEGER NOT NULL DEFAULT 1,
      xp INTEGER NOT NULL DEFAULT 0,
      sheet_json TEXT NOT NULL,
      portrait_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_library_characters_user
      ON library_characters(user_id, updated_at);

    -- DM personalities (docs/vtt-parity-implementation-plan.md 9.2): a
    -- preset over strictness, tone and the narrator's voice. user_id NULL
    -- is a stock preset; a user's own rows sit beside them.
    CREATE TABLE IF NOT EXISTS library_personalities (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      blurb TEXT NOT NULL DEFAULT '',
      gm_json TEXT NOT NULL DEFAULT '{}',
      tts_voice TEXT NOT NULL DEFAULT 'af_heart',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- The per-user ruleset library (docs/workshop-plan.md section 2). Before
    -- this, "the rules at our table" was three unrelated things: the variant
    -- flags in game_settings_json, the prose in campaigns.house_rules_text,
    -- and homebrew_entries. None of them was reusable across campaigns, so a
    -- DM re-entered their table's rulings every time they started a game.
    --
    -- A row here is the source; applying it COPIES into a campaign, the same
    -- way library_characters copies into character_sheets. The copy is what
    -- plays, so editing a ruleset never reaches back into a running table.
    CREATE TABLE IF NOT EXISTS library_rulesets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      variant_rules_json TEXT NOT NULL DEFAULT '{}',
      house_rules_text TEXT NOT NULL DEFAULT '',
      homebrew_ids_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_library_rulesets_user
      ON library_rulesets(user_id, updated_at);

    -- A DM narration turn as a persisted state machine, so a turn can park
    -- while waiting on a physical dice roll and resume later (surviving
    -- restarts). conversation_json holds the full model conversation.
    CREATE TABLE IF NOT EXISTS dm_turns (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('running','awaiting_rolls','done','failed')),
      call_index INTEGER NOT NULL DEFAULT 0,
      conversation_json TEXT NOT NULL,
      narration_parts_json TEXT NOT NULL DEFAULT '[]',
      roll_ids_json TEXT NOT NULL DEFAULT '[]',
      image_args_json TEXT,
      mutation_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_rolls (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      turn_id TEXT NOT NULL REFERENCES dm_turns(id) ON DELETE CASCADE,
      tool_call_id TEXT,
      user_id TEXT NOT NULL,
      character_id TEXT,
      kind TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      expression TEXT NOT NULL,
      advantage TEXT NOT NULL DEFAULT 'none',
      dc INTEGER,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','submitted','fallback')),
      roll_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pending_rolls_turn ON pending_rolls(turn_id, status);
    -- A table's open rolls are read on every load of the table. Rows are
    -- kept once answered, so without this the read walked every roll ever
    -- asked for in every campaign.
    CREATE INDEX IF NOT EXISTS idx_pending_rolls_campaign ON pending_rolls(campaign_id, status);

    -- Audit trail of DM-driven sheet mutations (damage, loot, XP, ...).
    CREATE TABLE IF NOT EXISTS sheet_audit (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL,
      turn_id TEXT,
      actor TEXT NOT NULL DEFAULT 'dm',
      kind TEXT NOT NULL,
      delta_json TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      seq INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sheet_audit_campaign ON sheet_audit(campaign_id, seq);

    -- Structured location state so the DM stays spatially consistent and
    -- maps can be generated per area.
    CREATE TABLE IF NOT EXISTS locations (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      layout_description TEXT NOT NULL DEFAULT '',
      connections_json TEXT NOT NULL DEFAULT '[]',
      visited INTEGER NOT NULL DEFAULT 0,
      is_current INTEGER NOT NULL DEFAULT 0,
      map_image_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (campaign_id, name COLLATE NOCASE)
    );

    -- Lasting per-character milestones, keyed to the library character so a
    -- character's story accretes across campaigns.
    CREATE TABLE IF NOT EXISTS character_events (
      id TEXT PRIMARY KEY,
      library_character_id TEXT,
      campaign_character_id TEXT NOT NULL,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('achievement','item','relationship','death','level_up','story')),
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_character_events_library
      ON character_events(library_character_id, created_at);

    CREATE INDEX IF NOT EXISTS idx_character_events_campaign
      ON character_events(campaign_id, seq);

    CREATE INDEX IF NOT EXISTS idx_character_events_character
      ON character_events(campaign_character_id, created_at);

    -- Story chapters: closed spans of the campaign transcript with an AI
    -- title/summary/highlights, plus one open chapter accumulating messages.
    CREATE TABLE IF NOT EXISTS chapters (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      chapter_index INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      highlights_json TEXT NOT NULL DEFAULT '[]',
      seq_start INTEGER NOT NULL,
      seq_end INTEGER,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (campaign_id, chapter_index)
    );

    CREATE INDEX IF NOT EXISTS idx_chapters_campaign ON chapters(campaign_id, chapter_index);

    -- Campaign and character notes: public party knowledge (lead-curated),
    -- private jottings, and member suggestions awaiting the lead's approval.
    -- character_id NULL means campaign scope; else it references a
    -- character_sheets row. A suggestion is a public campaign note with
    -- status 'pending'.
    CREATE TABLE IF NOT EXISTS campaign_notes (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      character_id TEXT,
      author_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      visibility TEXT NOT NULL CHECK (visibility IN ('public','private')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending')),
      pinned INTEGER NOT NULL DEFAULT 0,
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      seq INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_notes ON campaign_notes(campaign_id, seq);

    -- Private player-to-player side chats (1:1 "dm" threads and "group"
    -- threads). Content must never reach the AI DM prompt or the shared
    -- campaign event stream: nothing outside side-chat code may read these
    -- tables, and sends publish only a contentless ephemeral event.
    CREATE TABLE IF NOT EXISTS side_threads (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('dm','group')),
      title TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      -- kind='dm' only: both member user ids sorted and joined with '|',
      -- so the partial unique index makes 1:1 threads idempotent.
      dm_key TEXT,
      next_seq INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_side_threads_dm
      ON side_threads(campaign_id, dm_key) WHERE dm_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS side_thread_members (
      thread_id TEXT NOT NULL REFERENCES side_threads(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      last_read_seq INTEGER NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      PRIMARY KEY (thread_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS side_messages (
      id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL REFERENCES side_threads(id) ON DELETE CASCADE,
      author_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (thread_id, seq)
    );

    -- Private line between the AI DM and individual players (the
    -- DM-visible counterpart to the player-only side chats above).
    -- direction 'to_player': DM-authored notes (send_whisper tool), one row
    -- per recipient with group_id tying a single send together. direction
    -- 'to_dm': a player privately messaging the DM; consumed by the next
    -- coalesced DM turn and marked via answered_turn_id. Content never rides
    -- the shared event stream: sends publish only a contentless ephemeral
    -- "whisper_activity" event and each recipient fetches their own rows.
    CREATE TABLE IF NOT EXISTS dm_whispers (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      turn_id TEXT,
      group_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      character_id TEXT,
      content TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dm_whispers_user
      ON dm_whispers(campaign_id, user_id, created_at);

    -- Excerpts the table marked as "the DM must not forget this". Injected
    -- into every prompt with no relevance filtering and no eviction, which is
    -- why the token cap is enforced at pin time (src/lib/dm/pin-logic.ts).
    -- Table-wide rather than per-user: a pin changes what the DM is told.
    CREATE TABLE IF NOT EXISTS campaign_pins (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL,
      text TEXT NOT NULL,
      is_full_message INTEGER NOT NULL DEFAULT 0,
      pinned_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_pins_campaign
      ON campaign_pins(campaign_id, created_at);

    -- The director directive the party lead has armed for the next turn: a
    -- one-shot event type, a free-text absolute command, or both (the command
    -- wins). campaign_id is the primary key because at most one directive is
    -- armed at a time; arming again replaces it rather than queueing, since
    -- both levers are "this turn only" steers. The row is deleted the moment
    -- a turn consumes it.
    CREATE TABLE IF NOT EXISTS director_arms (
      campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
      one_shot TEXT,
      absolute_command TEXT NOT NULL DEFAULT '',
      armed_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      armed_at TEXT NOT NULL
    );

    -- Server-authoritative combat encounters. Enemy stats snapshot into
    -- stat_json at spawn so a missing content pack never breaks a live
    -- fight. order_json stages partial initiative entries while they are
    -- collected, then holds the final sorted order.
    CREATE TABLE IF NOT EXISTS encounters (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
      round INTEGER NOT NULL DEFAULT 1,
      turn_index INTEGER NOT NULL DEFAULT 0,
      order_ready INTEGER NOT NULL DEFAULT 0,
      order_json TEXT NOT NULL DEFAULT '[]',
      -- Campaign seq when the turn pointer landed on the current PC; the
      -- pointer advances only after they author a message past this mark.
      waiting_seq INTEGER NOT NULL DEFAULT 0,
      outcome TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_encounters_campaign ON encounters(campaign_id, status);

    CREATE TABLE IF NOT EXISTS encounter_enemies (
      id TEXT PRIMARY KEY,
      encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      display_name TEXT NOT NULL,
      max_hp INTEGER NOT NULL,
      current_hp INTEGER NOT NULL,
      ac INTEGER NOT NULL,
      initiative INTEGER,
      status TEXT NOT NULL DEFAULT 'alive' CHECK (status IN ('alive','dead','fled')),
      cr REAL NOT NULL DEFAULT 0,
      xp INTEGER NOT NULL DEFAULT 0,
      stat_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_encounter_enemies ON encounter_enemies(encounter_id);

    -- Tactical battle map, one per encounter, generated procedurally at
    -- start_encounter. Terrain is one char per tile, row-major. Clients
    -- never receive these rows directly: per-character fog of war means the
    -- battle-map GET serves a server-filtered projection, and the shared
    -- stream carries only a contentless battle_map_updated ping.
    CREATE TABLE IF NOT EXISTS battle_maps (
      id TEXT PRIMARY KEY,
      encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      terrain TEXT NOT NULL,
      ambient TEXT NOT NULL DEFAULT 'bright' CHECK (ambient IN ('bright','dim','dark')),
      -- Visual theme picked at generation (cave/forest/swamp/riverside/
      -- interior/field); drives the client palette only.
      theme TEXT NOT NULL DEFAULT 'field',
      lights_json TEXT NOT NULL DEFAULT '[]',
      seed INTEGER NOT NULL DEFAULT 0,
      -- Round whose movement budgets the tokens currently carry.
      round_marker INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_battle_maps_encounter ON battle_maps(encounter_id);

    -- Maps the DM built before anybody needed them. A battle_maps row always
    -- belongs to an encounter, which is right for a board on the table and
    -- wrong for a dungeon drawn on a Tuesday for a session three weeks off.
    --
    -- Rather than make battle_maps.encounter_id nullable, which would put a
    -- second lifecycle through every token, fog and movement path that
    -- currently assumes the link, prep gets its own table holding only the
    -- ground. Deploying one copies its terrain into a fresh encounter's
    -- battle map (src/lib/db/prepared-maps.ts), so nothing on the table ever
    -- points at a prepared map and no combat code learns a new shape.
    --
    -- Prepared maps carry no tokens and no fog on purpose: they are prep,
    -- and a map with combatants standing on it before the fight exists is a
    -- virtual tabletop, which this app has deliberately not become.
    CREATE TABLE IF NOT EXISTS prepared_maps (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      -- The DM's own notes: what lives here, what the party will not notice.
      notes TEXT NOT NULL DEFAULT '',
      tags_json TEXT NOT NULL DEFAULT '[]',
      width INTEGER NOT NULL,
      height INTEGER NOT NULL,
      terrain TEXT NOT NULL,
      ambient TEXT NOT NULL DEFAULT 'bright' CHECK (ambient IN ('bright','dim','dark')),
      theme TEXT NOT NULL DEFAULT 'field',
      lights_json TEXT NOT NULL DEFAULT '[]',
      -- The reproducible identity of a generated map, 0 for one drawn or
      -- imported by hand.
      seed INTEGER NOT NULL DEFAULT 0,
      -- Cosmetic art under the grid; '' for a map that is only terrain.
      backdrop_path TEXT NOT NULL DEFAULT '',
      backdrop_transform_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (campaign_id, name COLLATE NOCASE)
    );

    CREATE INDEX IF NOT EXISTS idx_prepared_maps_campaign
      ON prepared_maps(campaign_id, updated_at);

    -- The storyboard (docs/workshop-plan.md phase 7). Campaign-scoped like
    -- everything else a workshop holds, because a workshop IS a campaigns
    -- row; in a playing campaign the table simply stays empty, since the
    -- board is prep and prep happens before the session.
    CREATE TABLE IF NOT EXISTS workshop_beats (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      -- Each kind has somewhere to land at the campaign end
      -- (src/lib/workshop/board-compile.ts). A kind that compiles into
      -- nothing does not belong in this list.
      kind TEXT NOT NULL CHECK (kind IN
        ('setting','backstory','event','encounter','hook','secret','npc_moment')),
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      -- Optional ids of other things in this same workshop: an NPC, a
      -- prepared map, a prepared encounter, a place.
      links_json TEXT NOT NULL DEFAULT '{}',
      -- Ids of the beats this one leads to. Direction matters: it is what
      -- makes a hook with no payoff detectable.
      edges_json TEXT NOT NULL DEFAULT '[]',
      -- Where the card sits on the board, so an arrangement survives a
      -- reload. No meaning beyond that.
      x INTEGER NOT NULL DEFAULT 0,
      y INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_workshop_beats_campaign
      ON workshop_beats(campaign_id, created_at);

    -- The prep cards a campaign keeps from every storyboard imported into it
    -- (issue #301, #302; src/lib/db/prep-cards.ts): each card whole, under
    -- the id it had on the board, with what it became. The arc's beats and
    -- planned events carry only a line each and point back here by card_id,
    -- so the storyteller can open the full text (read_card) and nothing an
    -- author wrote is lost to a prompt cap. A second import of the same
    -- board updates the card in place.
    CREATE TABLE IF NOT EXISTS campaign_prep_cards (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      card_id TEXT NOT NULL,
      source_id TEXT NOT NULL DEFAULT '',
      source_title TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      -- Who and where the card picked, as the names they resolved to.
      cues TEXT NOT NULL DEFAULT '',
      -- The condition on the route into it, for a moment.
      trigger TEXT NOT NULL DEFAULT '',
      -- beat, moment, lore, quest, fight, secret, or unplaced (a scene the
      -- arc had no room for; still searchable, still openable).
      role TEXT NOT NULL DEFAULT 'unplaced',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (campaign_id, card_id)
    );

    -- WorldForge's half of a world (src/lib/worldforge/model.ts): types and
    -- their fields, links, calendars, events, secrets, folders, the atlas,
    -- and what each Cast member, place, faction and lore entry carries that
    -- its own row has no column for. One document per workshop; the records
    -- themselves stay in their own tables. Copied into a campaign with them.
    CREATE TABLE IF NOT EXISTS world_forge (
      campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
      doc_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    -- The world pack a workshop is writing (src/lib/worlds/draft.ts), one
    -- per workshop, as the draft JSON with its art inline the way a manifest
    -- carries it. Cascades with the workshop.
    CREATE TABLE IF NOT EXISTS world_pack_drafts (
      campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
      draft_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- WorldForge's Paint (src/lib/db/world-paint-jobs.ts, audit WF-16): one
    -- row per picture asked for an entry, from queued to accepted, rejected,
    -- cancelled or failed with its reason. A finished picture waits here
    -- until the DM keeps it; previous_path is the picture the entry had when
    -- it was asked, which a late result must not replace unnoticed. boot is
    -- the process that queued it, so a restart's lost jobs read as failed.
    CREATE TABLE IF NOT EXISTS world_paint_jobs (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      ref TEXT NOT NULL,
      user_id TEXT,
      state TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      result_path TEXT NOT NULL DEFAULT '',
      previous_path TEXT NOT NULL DEFAULT '',
      boot TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      started_at TEXT,
      finished_at TEXT,
      decided_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_world_paint_jobs_entry ON world_paint_jobs (campaign_id, ref, created_at);

    -- Session recaps (src/lib/dm/session-recap.ts): one row per ended
    -- session, written in the background when it ends. party_json is the
    -- recap every seat reads (where we left off, in short, the full story),
    -- gm_json the GM's track of secrets and arcs. status runs queued,
    -- writing, ready (or failed, cancelled); boot is the process that took
    -- the job, so a restart's lost job is taken up again.
    CREATE TABLE IF NOT EXISTS session_recaps (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      status TEXT NOT NULL,
      progress_json TEXT NOT NULL DEFAULT '{}',
      from_seq INTEGER NOT NULL,
      to_seq INTEGER NOT NULL,
      started_at TEXT NOT NULL DEFAULT '',
      ended_at TEXT NOT NULL DEFAULT '',
      attendees_json TEXT NOT NULL DEFAULT '[]',
      party_json TEXT NOT NULL DEFAULT '',
      gm_json TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      edited_by TEXT NOT NULL DEFAULT '',
      edited_at TEXT,
      boot TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, number)
    );

    -- Each member's own recap of a session ("What you did", then "The rest
    -- of the table") and whether they have read it. A member with no row
    -- (joined later) reads the party's recap and is never nagged about it.
    CREATE TABLE IF NOT EXISTS session_recap_seats (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL DEFAULT '',
      character_name TEXT NOT NULL DEFAULT '',
      seat_json TEXT NOT NULL DEFAULT '',
      note_id TEXT NOT NULL DEFAULT '',
      read_at TEXT,
      PRIMARY KEY (campaign_id, number, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_session_recap_seats_user ON session_recap_seats (user_id, read_at);

    -- A session's recap in the campaign's Discord channel
    -- (src/lib/discord/recap-post.ts): where its post stands (review,
    -- queued, posted, failed, skipped), the message to edit when the recap
    -- changes and the webhook it was posted through, the recap's version it
    -- carries (recap_at, its updated_at then), and when to try again after
    -- Discord asked to wait. Never the webhook's address.
    CREATE TABLE IF NOT EXISTS session_discord_posts (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      number INTEGER NOT NULL,
      state TEXT NOT NULL,
      message_id TEXT NOT NULL DEFAULT '',
      webhook_id TEXT NOT NULL DEFAULT '',
      posted_at TEXT,
      recap_at TEXT NOT NULL DEFAULT '',
      attempts INTEGER NOT NULL DEFAULT 0,
      retry_at TEXT,
      error TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, number)
    );

    CREATE TABLE IF NOT EXISTS battle_tokens (
      id TEXT PRIMARY KEY,
      map_id TEXT NOT NULL REFERENCES battle_maps(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      -- 'npc' and 'prop' are the DM's own board furniture and carry no stat
      -- block; see src/lib/battlemap/types.ts for why they are their own
      -- kinds rather than enemies nothing may attack.
      kind TEXT NOT NULL CHECK (kind IN ('pc','enemy','npc','prop')),
      -- character_sheets.id for PCs, encounter_enemies.id for enemies, and
      -- a generated "npc:"/"prop:" id for anything the DM placed by hand.
      ref_id TEXT NOT NULL,
      name TEXT NOT NULL,
      x INTEGER NOT NULL,
      y INTEGER NOT NULL,
      moved_this_round INTEGER NOT NULL DEFAULT 0,
      light_radius INTEGER NOT NULL DEFAULT 0,
      -- Kept off the players' projection entirely, on the map and on the
      -- initiative tracker both.
      hidden INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      UNIQUE (map_id, ref_id)
    );

    -- Per-character fog-of-war memory: which tiles this character has seen,
    -- as a hex-encoded bitfield of width*height bits.
    CREATE TABLE IF NOT EXISTS battle_explored (
      map_id TEXT NOT NULL REFERENCES battle_maps(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL,
      tiles_hex TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (map_id, character_id)
    );

    -- Things put down rather than lost (issue #424): a sword let fall to
    -- draw a bow, a shield, a key set down. On the board where it fell while
    -- that board is up (map_id, x, y), and at the place it fell (the
    -- location's name then) after; anyone within reach picks it up. An enemy
    -- that takes one holds it (held_by_enemy) until it falls or the fight ends.
    CREATE TABLE IF NOT EXISTS dropped_items (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      map_id TEXT,
      x INTEGER,
      y INTEGER,
      place TEXT NOT NULL DEFAULT '',
      item_json TEXT NOT NULL,
      dropped_by TEXT NOT NULL DEFAULT '',
      held_by_enemy TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dropped_items_campaign ON dropped_items(campaign_id);

    -- Persistent NPCs and their disposition toward the party. Attitude is the
    -- 5e social-interaction scale (hostile/indifferent/friendly); it persists
    -- across sessions so an NPC the party angered stays angry. last_shift_turn
    -- holds the dm_turn id of the most recent attitude change, guarding against
    -- ratcheting attitude with repeated checks inside one exchange.
    CREATE TABLE IF NOT EXISTS npcs (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      attitude TEXT NOT NULL DEFAULT 'indifferent'
        CHECK (attitude IN ('hostile','indifferent','friendly')),
      trait TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      last_shift_turn TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (campaign_id, name)
    );

    -- How one character and one NPC or AI companion actually stand with each
    -- other (src/lib/dm/relationship-logic.ts). approval is a single
    -- -100..100 meter running from open hostility to devotion, with the
    -- friendship tier DERIVED from it (never stored, so word and number
    -- cannot disagree) and romance as an explicit ladder gated behind it.
    --
    -- Kept in its own table rather than on npcs or character_sheets because
    -- a bond must outlive both: a companion's sheet is deleted when they are
    -- dismissed, and someone the party leaves behind still has to remember
    -- what they are to each other when they turn up three chapters later.
    -- subject_id is a convenience link to the npcs row or companion sheet
    -- and may go stale; subject_name is what identifies the relationship.
    -- last_shift_turn guards against moving the romance twice in one
    -- exchange. This table supersedes the old npcs.bonds_json, which the
    -- one-time backfill below folds in and nothing reads afterward.
    CREATE TABLE IF NOT EXISTS relationships (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL,
      character_name TEXT NOT NULL,
      subject_kind TEXT NOT NULL DEFAULT 'npc'
        CHECK (subject_kind IN ('npc','companion')),
      subject_name TEXT NOT NULL,
      subject_id TEXT NOT NULL DEFAULT '',
      approval INTEGER NOT NULL DEFAULT 0,
      romance TEXT NOT NULL DEFAULT 'none'
        CHECK (romance IN ('none','interested','courting','together','betrothed','married')),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active','parted','ended')),
      flags_json TEXT NOT NULL DEFAULT '[]',
      memories_json TEXT NOT NULL DEFAULT '[]',
      beats_json TEXT NOT NULL DEFAULT '{}',
      apart_chapters INTEGER NOT NULL DEFAULT 0,
      last_shift_turn TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (campaign_id, character_id, subject_name)
    );
    CREATE INDEX IF NOT EXISTS idx_relationships_campaign
      ON relationships(campaign_id, status);

    -- World-state fact sheet (the "divergence register"): discrete facts
    -- extracted at chapter close (plus manual pins and simulation results),
    -- injected into GAME STATE as server-tracked canon. known_by scopes who
    -- may read a fact through the API: 'party' (everyone), 'dm' (prompt-only
    -- secret), or a JSON array of character ids. Superseding keeps history:
    -- a new fact about the same subject retires the old row instead of
    -- editing it. embedding stays NULL until the semantic index fills it.
    CREATE TABLE IF NOT EXISTS world_facts (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      category TEXT NOT NULL
        CHECK (category IN ('location','npc','promise','world','party','lore')),
      subject TEXT NOT NULL DEFAULT '',
      fact TEXT NOT NULL,
      known_by TEXT NOT NULL DEFAULT 'party',
      pinned INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active'
        CHECK (status IN ('active','superseded','retired')),
      source TEXT NOT NULL DEFAULT 'chapter'
        CHECK (source IN ('chapter','compaction','manual','simulation')),
      source_seq INTEGER,
      embedding BLOB,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_world_facts
      ON world_facts(campaign_id, status, category);

    -- A Cast creature's regional effects made facts of its home
    -- (src/lib/dm/regional-marks.ts): which facts are whose, where, and the
    -- in-world instant the fading after its death ends (NULL while it lives).
    CREATE TABLE IF NOT EXISTS regional_marks (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      npc_id TEXT NOT NULL,
      place TEXT NOT NULL,
      effects_json TEXT NOT NULL DEFAULT '[]',
      fact_ids_json TEXT NOT NULL DEFAULT '[]',
      fades_at INTEGER,
      seen INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_regional_marks ON regional_marks(campaign_id);

    -- Semantic memory index: verbatim transcript spans ("scenes") from
    -- closed chapters with local embeddings (384-dim Float32 BLOBs),
    -- built at chapter close by src/lib/dm/memory-index.ts. Two-phase
    -- recall: cosine over chapter-summary embeddings picks chapters, then
    -- cosine over their scenes returns verbatim text. Brute-force JS math;
    -- no vector extension.
    CREATE TABLE IF NOT EXISTS scene_chunks (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      chapter_id TEXT NOT NULL,
      seq_start INTEGER NOT NULL,
      seq_end INTEGER NOT NULL,
      text TEXT NOT NULL,
      embedding BLOB NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scene_chunks
      ON scene_chunks(campaign_id, chapter_id);

    -- Full world-state snapshots at chapter boundaries, so the party lead can
    -- rewind the campaign to the start of any chapter (src/lib/dm/rollback.ts).
    -- 'boundary' rows are captured when a chapter opens; the single
    -- 'pre_rollback' row per campaign is the safety copy taken just before a
    -- rewind rewrites everything.
    CREATE TABLE IF NOT EXISTS chapter_snapshots (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      chapter_index INTEGER NOT NULL,
      boundary_seq INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'boundary'
        CHECK (kind IN ('boundary','pre_rollback')),
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (campaign_id, chapter_index, kind)
    );

    -- Lead-authored world lore (the world bible): structured entries the DM
    -- prompt samples from and search_lore queries. Pinned entries always
    -- reach the prompt; the rest compete on embedding similarity.
    CREATE TABLE IF NOT EXISTS lore_entries (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK (category IN
        ('geography','factions','history','magic','culture','religion','other')),
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      pinned INTEGER NOT NULL DEFAULT 0,
      embedding BLOB,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lore_entries
      ON lore_entries(campaign_id, category);

    -- Quests a table reads and a DM writes (docs/vtt-parity-implementation-
    -- plan.md section 5.7). Arc rows mirror the story arc's sub-arcs and are
    -- rewritten when the arc changes; dm rows are hand-written and kept.
    CREATE TABLE IF NOT EXISTS quests (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      objectives_json TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL DEFAULT 'dm',
      source_ref TEXT NOT NULL DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'party',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_quests ON quests(campaign_id, status);

    -- Factions (docs/vtt-parity-implementation-plan.md section 6): who
    -- holds power in the world and how they stand to the party. Goal and
    -- power are the DM's; blurb and attitude the table's.
    CREATE TABLE IF NOT EXISTS factions (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      blurb TEXT NOT NULL DEFAULT '',
      goal TEXT NOT NULL DEFAULT '',
      attitude_to_party TEXT NOT NULL DEFAULT 'neutral',
      power INTEGER NOT NULL DEFAULT 1,
      tags_json TEXT NOT NULL DEFAULT '[]',
      portrait_path TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_factions ON factions(campaign_id, name);

    -- Secrets and clues (src/lib/story/clues-logic.ts): a clue the
    -- storyteller may give from wherever the party is, pointing at the
    -- "Something hidden" card it reveals. The same rows serve a workshop
    -- (prep, never delivered) and a campaign (delivered_at set when the
    -- party has it). revelation_id is a storyboard card id: a beat in this
    -- board, or the source card a prep card keeps (campaign_prep_cards).
    CREATE TABLE IF NOT EXISTS story_clues (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      revelation_id TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL,
      target_kind TEXT NOT NULL DEFAULT '',
      target_id TEXT NOT NULL DEFAULT '',
      target_name TEXT NOT NULL DEFAULT '',
      delivered_at TEXT,
      delivered_how TEXT NOT NULL DEFAULT '',
      sort INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_story_clues ON story_clues(campaign_id, revelation_id);

    -- The revelations a campaign's party has learned, by card id, with the
    -- title as it read then, so the chronicle and the next-session page can
    -- still name one whose card was since edited away.
    CREATE TABLE IF NOT EXISTS story_learned (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      revelation_id TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      learned_how TEXT NOT NULL DEFAULT '',
      learned_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, revelation_id)
    );

    -- Progress clocks (src/lib/story/clocks-logic.ts): a named circle of
    -- segments that fills as a faction, quest or threat moves on. In a
    -- workshop attach_id is a faction row or a "reason to go" card; in a
    -- campaign it is a faction row or a quest. history_json is the clock's
    -- own record of every move, which travels with it in a bundle.
    CREATE TABLE IF NOT EXISTS story_clocks (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      segments INTEGER NOT NULL DEFAULT 6,
      filled INTEGER NOT NULL DEFAULT 0,
      attach_kind TEXT NOT NULL DEFAULT 'threat',
      attach_id TEXT NOT NULL DEFAULT '',
      fills TEXT NOT NULL DEFAULT '',
      pace TEXT NOT NULL DEFAULT 'day',
      carry INTEGER NOT NULL DEFAULT 0,
      history_json TEXT NOT NULL DEFAULT '[]',
      filled_at TEXT,
      sort INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_story_clocks ON story_clocks(campaign_id, attach_kind);

    -- House-rules chunks: campaigns.house_rules_text split into retrievable
    -- pieces (src/lib/dm/rules-logic.ts). Rechunked on every save; enabled and
    -- pinned flags survive by fuzzy match. Pinned chunks always reach the
    -- prompt; enabled ones compete on embedding similarity per turn.
    CREATE TABLE IF NOT EXISTS rule_chunks (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      heading TEXT NOT NULL DEFAULT '',
      text TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      pinned INTEGER NOT NULL DEFAULT 0,
      embedding BLOB,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rule_chunks
      ON rule_chunks(campaign_id, chunk_index);

    -- Coordinated actions (issue 254): a party's plan staged together
    -- outside a fight and resolved as one DM beat
    -- (src/lib/dm/coordination.ts). entries_json holds every character's
    -- draft and state; resolved_seq is the first line the plan posted.
    CREATE TABLE IF NOT EXISTS coordination_phases (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'drafting'
        CHECK (status IN ('drafting','resolved','cancelled')),
      opened_by TEXT NOT NULL,
      prompt TEXT NOT NULL DEFAULT '',
      entries_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_seq INTEGER,
      outcome TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_coordination_campaign ON coordination_phases(campaign_id, created_at);

    -- DM-proposed inventory/gold changes awaiting the owning player's answer
    -- (game setting inventoryApprovals). The original tool args are stored so
    -- approval replays the exact mutation through applyDmMutation.
    CREATE TABLE IF NOT EXISTS item_proposals (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      turn_id TEXT,
      character_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      args_json TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending','approved','declined','expired','cancelled')),
      seq INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_item_proposals
      ON item_proposals(campaign_id, status);

    -- Pacts (issue 503 Phases 5 and 7, src/lib/dm/pact-logic.ts): lasting
    -- companions, and players who agreed, conspiring against the party. A
    -- storyteller secret (src/lib/dm/viewer.ts) until it goes or is caught;
    -- in SNAPSHOT_TABLES, so a rewind undoes one whole. Clock instants are
    -- the campaign clock's minutes.
    CREATE TABLE IF NOT EXISTS pacts (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'forming',
      leader_npc_id TEXT NOT NULL DEFAULT '',
      plan TEXT NOT NULL DEFAULT 'leave',
      tactic TEXT NOT NULL DEFAULT '',
      trigger_kind TEXT NOT NULL DEFAULT 'night_watch',
      members_json TEXT NOT NULL DEFAULT '[]',
      secrets_json TEXT NOT NULL DEFAULT '[]',
      notes_json TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL DEFAULT 0,
      fired_at INTEGER,
      how TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pacts_campaign ON pacts(campaign_id, status);

    -- Disputed rulings (src/lib/dm/dispute-logic.ts): a player's objection
    -- to a passage the AI narrated, and how whoever steers the story (or
    -- the table, by vote) settled it.
    CREATE TABLE IF NOT EXISTS ruling_disputes (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      message_id TEXT NOT NULL,
      raised_by_user_id TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open'
        CHECK (status IN ('open','voting','upheld','overruled','withdrawn')),
      votes_json TEXT NOT NULL DEFAULT '{}',
      voters_json TEXT NOT NULL DEFAULT '[]',
      decided_by_user_id TEXT,
      decided_at TEXT,
      seq INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ruling_disputes
      ON ruling_disputes(campaign_id, status);

    -- Procedural region map: seeded terrain grid (one char per tile), known
    -- locations anchored at tile coordinates, and lead-placed pins
    -- (src/lib/overworld/generate.ts). One per campaign, lazily created.
    CREATE TABLE IF NOT EXISTS overworld_maps (
      campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
      seed INTEGER NOT NULL,
      width INTEGER NOT NULL DEFAULT 48,
      height INTEGER NOT NULL DEFAULT 36,
      terrain TEXT NOT NULL,
      anchors_json TEXT NOT NULL DEFAULT '{}',
      pins_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    -- Realms (issue 1352, src/lib/realms/realm-logic.ts): the separate lands
    -- one campaign spans, each with a region map of its own. The home realm
    -- is id '' and keeps its map in overworld_maps, so a campaign made before
    -- realms needs nothing moved; its row here, when there is one, only names
    -- it. Every other realm keeps its map in the columns below, which mirror
    -- overworld_maps; an empty terrain is a map not drawn yet.
    CREATE TABLE IF NOT EXISTS realms (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'realm',
      parent_id TEXT NOT NULL DEFAULT '',
      climate TEXT NOT NULL DEFAULT '',
      danger INTEGER NOT NULL DEFAULT 100,
      flavor TEXT NOT NULL DEFAULT '',
      discovered INTEGER NOT NULL DEFAULT 0,
      seed INTEGER NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      terrain TEXT NOT NULL DEFAULT '',
      anchors_json TEXT NOT NULL DEFAULT '{}',
      pins_json TEXT NOT NULL DEFAULT '[]',
      params_json TEXT NOT NULL DEFAULT '',
      party_xy_json TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      paths_json TEXT NOT NULL DEFAULT '[]',
      labels_json TEXT NOT NULL DEFAULT '[]',
      backdrop_path TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, id)
    );

    -- The known ways between two realms: a sea route, a pass, a portal or a
    -- permanent teleportation circle, each with a place at either end
    -- (src/lib/realms/realm-logic.ts). The miles are fixed by the first
    -- voyage, so the same route always costs the same.
    CREATE TABLE IF NOT EXISTS crossings (
      id TEXT NOT NULL,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      from_realm TEXT NOT NULL,
      to_realm TEXT NOT NULL,
      from_place TEXT NOT NULL DEFAULT '',
      to_place TEXT NOT NULL DEFAULT '',
      miles REAL NOT NULL DEFAULT 0,
      requirement TEXT NOT NULL DEFAULT '',
      known INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, id)
    );

    -- Ask: a player's out-of-character question to the DM and its grounded
    -- answer. Deliberately NOT a campaign_messages row and deliberately
    -- without a seq, because an ask must not progress the story: no message
    -- in the transcript, no DM turn, no chapter tick, and nothing that ever
    -- reaches a later prompt. Keeping it in its own table is what makes that
    -- structural rather than a rule someone has to remember.
    --
    -- visibility 'private' is the asker's alone; 'table' is readable by every
    -- member. Like dm_whispers, content never rides the shared SSE stream:
    -- sends publish a contentless ask_activity event and each client fetches
    -- the rows it is allowed to see.
    --
    -- scope 'plan' (issue 1227) is the planning talk of the seat that keeps
    -- the story's secrets: always private, listed to nobody else, and its
    -- answer's proposals wait in proposals_json for that seat's approval.
    -- Databases created before it shed the narrower CHECK in
    -- rebuildAskScopes.
    CREATE TABLE IF NOT EXISTS campaign_asks (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      character_id TEXT,
      visibility TEXT NOT NULL DEFAULT 'private'
        CHECK (visibility IN ('private','table')),
      scope TEXT NOT NULL CHECK (scope IN ('story','rules','sheet','plan')),
      question TEXT NOT NULL,
      answer TEXT NOT NULL DEFAULT '',
      citations_json TEXT NOT NULL DEFAULT '[]',
      proposals_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'answered'
        CHECK (status IN ('answered','failed')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_campaign_asks
      ON campaign_asks(campaign_id, created_at);

    -- A brief a player distilled out of their Ask thread and armed for the
    -- next turn. Keyed per player rather than per campaign because Ask is
    -- per-player: two players can each be holding a note. The row is deleted
    -- the moment a turn consumes it, so a brief fires exactly once.
    --
    -- visibility rides along from the Ask it came from. The DM reads the
    -- brief either way; what this controls is whether the table sees the
    -- armed banner, and a private thread must not become public by
    -- travelling through here.
    -- Fuzzy NPC-name pairs the party lead has looked at and rejected.
    -- suggestNpcMerges recomputes from the roster on every read, so without
    -- this a dismissed pair would come back forever. pair_key is the sorted
    -- normalized pair (src/lib/dm/entity-review-logic.ts), which makes the
    -- decision independent of which name the scan happened to report first.
    CREATE TABLE IF NOT EXISTS npc_merge_dismissals (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      pair_key TEXT NOT NULL,
      dismissed_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, pair_key)
    );

    -- VESTIGIAL. The "pass a note to the DM" feature this backed was removed;
    -- the private message channel in the chat tab covers the same ground and
    -- gets a reply. Nothing reads or writes this table any more. It is kept
    -- only so live databases are left untouched, and can be dropped whenever
    -- a migration is written. Rows were one-shot and deleted on read, so
    -- there is no data here worth preserving.
    CREATE TABLE IF NOT EXISTS ask_briefs (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      text TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'private'
        CHECK (visibility IN ('private','table')),
      author_name TEXT NOT NULL DEFAULT '',
      armed_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, user_id)
    );

    -- Story a human DM told out loud and then wrote down: the summary that
    -- keeps the memory engines fed when the table never typed the scene.
    --
    -- The body is ALSO inserted as a campaign_messages row (author_type 'dm',
    -- message_id below), and that message is what chapters, compaction,
    -- scene-chunk embedding, retrieval, recap and the export all read. This
    -- table is the provenance the transcript cannot carry: which DM passages
    -- were summaries rather than live narration, what kind of story each one
    -- recorded, and whether the DM typed it, spoke it, or accepted a draft.
    --
    -- kind and source are validated at the API boundary rather than by a
    -- CHECK constraint, because SQLite cannot widen a CHECK in place and this
    -- is a list that will grow.
    CREATE TABLE IF NOT EXISTS dm_beats (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      message_id TEXT NOT NULL,
      author_user_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'scene',
      source TEXT NOT NULL DEFAULT 'typed',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dm_beats_campaign
      ON dm_beats(campaign_id, seq);

    -- Freeform typed attributes on anything: an NPC, an item, a location, a
    -- faction, a prop, or the campaign itself (src/lib/dm/attributes-logic.ts).
    -- Keyed by kind and id rather than by a foreign key, because half the
    -- targets have no row of their own: a faction can exist only in the DM's
    -- notes, and "the campaign" is a target too. Deleting a campaign takes its
    -- attributes with it; nothing else here cascades, so an NPC renamed simply
    -- starts a fresh set rather than losing one.
    -- Active effects: every modifier currently riding on a combatant, with
    -- its source, its duration and its save (src/lib/dm/effects-logic.ts).
    -- The INSTANCE layer; the 5e condition and feature catalogs in src/lib/srd
    -- stay where they are and keep resolving as they do. This is what lets a
    -- DM say "-2 to their saves until dawn" without inventing a condition,
    -- and gives the stacking rules one place to live.
    --
    -- No foreign key to a target: the target is a character sheet or an
    -- encounter enemy depending on target_kind, and a column cannot reference
    -- two tables. Effects are cleaned up by the tick, by the fight ending, and
    -- by the campaign cascade below.
    CREATE TABLE IF NOT EXISTS active_effects (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      target_kind TEXT NOT NULL,
      target_id TEXT NOT NULL,
      name TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT '',
      modifiers_json TEXT NOT NULL DEFAULT '[]',
      duration TEXT NOT NULL DEFAULT 'manual',
      remaining INTEGER NOT NULL DEFAULT 0,
      save_ability TEXT NOT NULL DEFAULT '',
      save_dc INTEGER NOT NULL DEFAULT 0,
      visible INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_active_effects_target
      ON active_effects(campaign_id, target_kind, target_id);

    CREATE TABLE IF NOT EXISTS entity_attributes (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      target_kind TEXT NOT NULL,
      target_id TEXT NOT NULL,
      attributes_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, target_kind, target_id)
    );

    -- DM-authored random tables: rumours, wandering monsters, what is in the
    -- drawer. Rows are ranges over a die (src/lib/dm/roll-table-logic.ts).
    -- The table itself is the DM's and is never sent to a player; rolling it
    -- writes an ordinary rolls row, whose own visibility decides who sees the
    -- result.
    CREATE TABLE IF NOT EXISTS roll_tables (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      entries_json TEXT NOT NULL DEFAULT '[]',
      created_by_user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_roll_tables_campaign
      ON roll_tables(campaign_id, name);

    -- The totals the dice engine rolled for [[1d6]] written into a text at a
    -- table (src/lib/db/inline-rolls.ts), so the storyteller and the GM read
    -- the same number until the text changes. subject names the text
    -- ("lore:<id>"); text_print is the wording the totals were rolled for.
    CREATE TABLE IF NOT EXISTS inline_rolls (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      text_print TEXT NOT NULL,
      totals_json TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, subject)
    );

    -- A GM's own starters (src/lib/db/user-starters.ts): a shop, fight,
    -- table, person or place they made, saved to start the next one from.
    -- starter_json has the shape of a ready-made one of its kind.
    CREATE TABLE IF NOT EXISTS user_starters (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      starter_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_user_starters_user
      ON user_starters(user_id, kind);

    -- Visual themes a player made (docs/custom-themes.md): a workshop's own,
    -- or the copy a campaign took when its table put one on. The definition
    -- names a built-in theme and what was changed from it: two colours and
    -- the pictures, by their /uploads path, so the members of a campaign may
    -- open what its rows name (src/lib/media-access.ts).
    CREATE TABLE IF NOT EXISTS campaign_themes (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      definition_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_campaign_themes
      ON campaign_themes(campaign_id, name);

    -- Prepared encounters: a roster a DM writes down before the session and
    -- deploys in one action. Deliberately NOT a live encounter: this table
    -- holds text, and deploying it calls the same start_encounter path a
    -- typed roster does (src/lib/dm/encounter-templates.ts), so a prepared
    -- fight and an improvised one are the same fight.
    CREATE TABLE IF NOT EXISTS encounter_templates (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      -- [{monster, count}], the parsed form of the DM's shorthand.
      enemies_json TEXT NOT NULL DEFAULT '[]',
      -- A note on where the fight happens, for whoever runs it. The board
      -- comes from map_json: the kind of ground the fight is on, and the
      -- map studio's saved map, seed, theme, ambient and size, or nulls to
      -- let the generator draw the place the party is in.
      battlefield TEXT NOT NULL DEFAULT '',
      map_json TEXT NOT NULL DEFAULT '{}',
      notes TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_encounter_templates_campaign
      ON encounter_templates(campaign_id, name);

    -- Real-world scheduling: when the HUMANS meet. Distinct from the
    -- in-world calendar (src/lib/dm/calendar.ts), which tracks story time.
    -- Cancelling keeps the row, so "Friday is off" can still be said.
    CREATE TABLE IF NOT EXISTS scheduled_sessions (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      title TEXT NOT NULL DEFAULT '',
      starts_at TEXT NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 180,
      note TEXT NOT NULL DEFAULT '',
      created_by_user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      cancelled_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_scheduled_sessions_campaign
      ON scheduled_sessions(campaign_id, starts_at);

    CREATE TABLE IF NOT EXISTS session_rsvps (
      session_id TEXT NOT NULL REFERENCES scheduled_sessions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      response TEXT NOT NULL,
      responded_at TEXT NOT NULL,
      PRIMARY KEY (session_id, user_id)
    );

    -- Who left this table for good (issue 997): a player who left by
    -- themselves (removed_by NULL) or was removed by whoever decides. The
    -- row is what keeps their characters out of play: the sheets stay, and
    -- every reader of the party skips them (src/lib/db/departures.ts).
    -- Not a table the chapter rewind restores, so a rewind cannot undo a
    -- removal. may_rejoin 0 shuts the invite code to that player until
    -- whoever decides lets them back. seat_json is the seat as they left it
    -- (a mute, the character they fielded, their dice), put back when the
    -- invite code seats them again: a leaver may always come back, so a
    -- seat started afresh would lift the lead's mute for anyone who left
    -- and rejoined.
    CREATE TABLE IF NOT EXISTS table_departures (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      left_at TEXT NOT NULL,
      removed_by TEXT,
      may_rejoin INTEGER NOT NULL DEFAULT 1,
      seat_json TEXT,
      PRIMARY KEY (campaign_id, user_id)
    );

    -- The per-user inbox behind the notification bell. campaign_id is a
    -- click-through hint only; the row is the user's, not the campaign's.
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      read_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_notifications_user
      ON notifications(user_id, created_at);

    -- Per-server friendships. Accounts are per-server, so the social graph
    -- lives here with them; nothing crosses servers. ONE row per pair: a
    -- 'pending' row points from requester (user_id) to target
    -- (friend_user_id), and accepting flips the status in place, so after
    -- acceptance the direction is history, not meaning. Every accepted-side
    -- query in src/lib/db/friends.ts therefore matches either column.
    CREATE TABLE IF NOT EXISTS friends (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, friend_user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_friends_target
      ON friends(friend_user_id, status);

    -- Moderation. A report is a player's flag on a DM passage, another
    -- player's message, or a player, addressed to this server's admins:
    -- there is no central service, so the operator of the server the
    -- player chose is the moderator. The excerpt is a copy taken at report
    -- time, so an edit or a reroll after the fact cannot hide what was
    -- reported. message_id and reported_user_id are plain text on purpose:
    -- the report outlives the message and the account.
    CREATE TABLE IF NOT EXISTS content_reports (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      reporter_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message_id TEXT,
      reported_user_id TEXT,
      author_type TEXT NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      excerpt TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      resolved_by TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_content_reports_status
      ON content_reports(status, created_at);

    -- One player keeping another out of their way, server-wide: hidden in
    -- transcripts, no private chats, no friend requests, either direction.
    CREATE TABLE IF NOT EXISTS user_blocks (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, blocked_user_id)
    );

    CREATE INDEX IF NOT EXISTS idx_user_blocks_target
      ON user_blocks(blocked_user_id);
  `);

  // Multiplayer additive columns, one PRAGMA per table.
  const addColumns = (table: string, columns: Array<[name: string, ddl: string]>) => {
    const existing = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    for (const [name, ddl] of columns) {
      if (!existing.some((column) => column.name === name)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
      }
    }
  };

  // A database that made the table before the seat was kept with it.
  addColumns("table_departures", [["seat_json", `TEXT`]]);

  // Where a bell row leads when it is pressed (a session's recap), a path on
  // this server; empty for the rows that lead nowhere.
  addColumns("notifications", [["href", `TEXT NOT NULL DEFAULT ''`]]);

  addColumns("campaign_members", [
    // Party-lead mute: the member stays at the table and can read, but the
    // server refuses their actions, asks and side chats until it is lifted.
    ["muted", `INTEGER NOT NULL DEFAULT 0`],
    // With several characters per player (docs/vtt-parity-implementation-plan.md
    // 11.3), the one they are playing right now. Empty means the first.
    ["active_character_id", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("item_proposals", [
    // A trade between two players (11.2): who the offer is made to. Empty
    // for the DM's own offers.
    ["to_character_id", `TEXT NOT NULL DEFAULT ''`],
    // How settling it went, for the DM's next turn (issue 239): what
    // applying it left on the sheet, or "failed: <why>" when approval could
    // not apply and the row was closed as declined.
    ["outcome", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("item_proposals", [
    // 1 = an offer only its own player may read and answer (issue 503 Phase
    // 7, a pact's approach): sent to that player's seat and a person running
    // the table, never to the rest, and never told to the table when it
    // settles (src/lib/table-delivery.ts).
    ["owner_only", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  addColumns("npcs", [
    // The round a lasting companion last tried to recruit another into a
    // pact in (issue 503 Phase 5, src/lib/dm/pact-logic.ts recruitRound):
    // once per long rest. NULL = never.
    ["pact_tried_at", `INTEGER`],
  ]);

  addColumns("campaign_members", [
    // The language this member's menus are in and their browser asks for
    // (src/lib/story-language-logic.ts StoryReader), as their last page load
    // said: what tells which languages the story is translated into.
    ["reader_json", `TEXT`],
    // This member's own order for the Party panel's cards (issue 240): a
    // JSON list of sheet ids, first card first. Empty means the campaign's
    // own order. Display only; initiative and formation never read it.
    ["party_order_json", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("campaigns", [
    // Game-facing settings (genre, dice policy, TTS, maps); settings_json
    // keeps holding the model/image StorySettings so the two never fight.
    ["game_settings_json", `TEXT NOT NULL DEFAULT '{}'`],
    // Secret story outline written by the AI story setup pass.
    ["dm_outline", `TEXT NOT NULL DEFAULT ''`],
    // Structured secret story arc (main beats + quest sub-arcs); supersedes
    // dm_outline in the prompt when present.
    ["story_arc_json", `TEXT NOT NULL DEFAULT ''`],
    // Turn/floor control: who may act right now.
    ["floor_json", `TEXT NOT NULL DEFAULT '{"mode":"open"}'`],
    // Guard so the resume recap is inserted at most once per idle gap.
    ["last_recap_seq", `INTEGER NOT NULL DEFAULT 0`],
    // Party lead: the player who can steer the story and fix stats when the
    // AI DM errs. Null means the campaign owner leads.
    ["party_lead_user_id", `TEXT`],
    // World-simulation counters and pending sparks (world-tick-logic.ts).
    ["world_tick_json", `TEXT NOT NULL DEFAULT ''`],
    // Lead-authored house rules; chunked into rule_chunks on save for
    // per-turn retrieval (src/lib/dm/rules-logic.ts).
    ["house_rules_text", `TEXT NOT NULL DEFAULT ''`],
    // Human-DM mode: the member running the game, and an optional co-DM with
    // the same in-game powers. NULL on both means the AI runs it, which is
    // why every existing campaign keeps behaving exactly as before. The seat
    // lives on the row rather than in game_settings_json because auth checks
    // and party-slot counting read it on nearly every request.
    // Powers and visibility derive from these in src/lib/dm/viewer.ts.
    ["human_dm_user_id", `TEXT`],
    ["assistant_dm_user_id", `TEXT`],
    // Assisted mode: the stretch of answers the DM handed to the AI when they
    // stepped away (src/lib/dm/delegation.ts). '' means nobody has ever
    // handed it over; a record with turnsLeft 0 is a spent one, kept so the
    // console can say the DM has the table back rather than going blank.
    ["dm_cover_json", `TEXT NOT NULL DEFAULT ''`],
    // The in-world calendar and clock (src/lib/dm/calendar.ts). '' means the
    // campaign has never set one and reads as the default: the turning year,
    // first day of Greening, eight in the morning. Every existing campaign
    // therefore acquires a clock without anything being backfilled.
    ["clock_json", `TEXT NOT NULL DEFAULT ''`],
    // The party as one record: the common purse, the shared pack, banked XP,
    // where they are and the marching order (src/lib/dm/party-logic.ts). ''
    // reads as an empty party, which is exactly what every existing campaign
    // has: those facts were smeared across character sheets and stay there.
    ["party_json", `TEXT NOT NULL DEFAULT ''`],
    // The running structured non-combat scene, or the last one that finished
    // (src/lib/dm/scene-tracker-logic.ts). One at a time, like the active
    // encounter, so a column rather than a table.
    ["scene_tracker_json", `TEXT NOT NULL DEFAULT ''`],
    // What is playing: the ambience bed and music cue the table last set
    // (src/lib/ambience/logic.ts). '' reads as silence, which is what every
    // campaign that predates the sound library has.
    ["ambience_json", `TEXT NOT NULL DEFAULT ''`],
    // The rider's mount, keyed by character id (src/lib/srd/mounts.ts). A
    // campaign-level map rather than a sheet column because a mount is a fact
    // about a scene, not about a character: it is left at the stable, and a
    // sheet carried between campaigns should not bring a horse.
    ["mounts_json", `TEXT NOT NULL DEFAULT '{}'`],
    // What this row is for. 'campaign' is a table that plays; 'workshop' is
    // a DM's prep space (docs/workshop-plan.md). A workshop reuses every
    // campaign-scoped table, route and projection unchanged, which is the
    // whole reason it is a campaign row rather than a parallel schema; what
    // separates it is that it never plays. The guards live in
    // src/lib/workshop/kind.ts and are asserted by
    // scripts/test-workshop-isolation.mjs.
    //
    // No CHECK constraint: SQLite cannot add one by ALTER, and every reader
    // goes through normalizeCampaignKind, which is the enforcement that
    // actually runs.
    ["kind", `TEXT NOT NULL DEFAULT 'campaign'`],
    // When the idle-nudge job last told this table it has gone quiet
    // (src/lib/jobs.ts). NULL until the first nudge. A nudge older than
    // updated_at no longer counts, which is what lets a table that came back
    // and went quiet again be nudged once more.
    ["idle_nudged_at", `TEXT`],
    // Cover art for the campaign tile and hero: {id, url} pointing at a file
    // /api/upload wrote, or NULL for the themed placeholder. JSON rather than
    // a bare url column so it can grow (crop, credit) without another ALTER.
    // Readers validate the url through isUploadedImagePath, same as portraits.
    ["cover_json", `TEXT`],
  ]);

  const userColumns = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  if (!userColumns.some((column) => column.name === "avatar_json")) {
    db.exec(`ALTER TABLE users ADD COLUMN avatar_json TEXT`);
  }

  addColumns("chapters", [
    // The act (and the saga it counts from) a chapter belongs to, stamped
    // at close from the story arc so the story tab, timeline and exports
    // can group chapters under acts (issue #31). NULL on chapters closed
    // before acts were tracked and on campaigns with no arc.
    ["act", `INTEGER`],
    ["saga", `INTEGER`],
  ]);

  addColumns("users", [
    // Global admin: may manage users and app-wide settings at /admin.
    ["is_admin", `INTEGER NOT NULL DEFAULT 0`],
    // Set by an admin password reset; the user is forced through the
    // change-password flow before doing anything else.
    ["must_change_password", `INTEGER NOT NULL DEFAULT 0`],
    // Discord account id for "Sign in with Discord"; NULL when unlinked.
    ["discord_id", `TEXT`],
    // Per-account preferences (audio volumes and mutes) that should follow
    // the person between browsers. One JSON blob rather than columns because
    // every reader wants all of it at once and absent keys mean "use the
    // default", exactly like the client's localStorage cache of the same
    // values (src/lib/audio-prefs.ts).
    ["settings_json", `TEXT NOT NULL DEFAULT '{}'`],
  ]);
  db.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_discord
       ON users(discord_id) WHERE discord_id IS NOT NULL`,
  );

  addColumns("campaign_members", [
    // Player opted in to rolling physical dice (when the campaign allows it).
    ["use_real_dice", `INTEGER NOT NULL DEFAULT 0`],
    // Player asked for every roll to wait for them (shake to roll on a
    // phone, or a tap); the server still draws the numbers, so no policy
    // gates it. See src/lib/dice/held-rolls.ts.
    ["hold_rolls", `INTEGER NOT NULL DEFAULT 0`],
    // Who throws each kind of the player's rolls (server, digital or
    // physical dice), once they have chosen with the dice picker; empty until
    // then, and the two flags above say it for every kind alike. Written
    // together with them (campaigns.ts setMemberDiceRolls).
    ["dice_rolls_json", `TEXT`],
  ]);

  // How far the reminder job has walked this session's ladder: 0 = nothing
  // sent, 1 = the hour-before note, 2 = the "starting now" note. A column
  // rather than a sent-log table because the ladder only moves forward, and
  // rescheduling resets it (src/lib/db/scheduling.ts).
  addColumns("scheduled_sessions", [
    ["reminded_stage", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  // Self-service account deletion runs on a timer: the request stamps both
  // columns, sign-ins during the grace period can clear them again, and the
  // purge job (src/lib/account-deletion.ts) removes every row of any user
  // whose due date has passed. NULL = nothing pending.
  addColumns("users", [
    ["deletion_requested_at", `TEXT`],
    ["deletion_due_at", `TEXT`],
  ]);
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_users_deletion_due
       ON users(deletion_due_at) WHERE deletion_due_at IS NOT NULL`,
  );

  // NULL features_json marks a sheet from before features existed; the
  // backfill below fills it exactly once, so check before the column lands.
  const sheetColumns = db.prepare(`PRAGMA table_info(character_sheets)`).all() as Array<{
    name: string;
  }>;
  const sheetsNeedFeatureBackfill = !sheetColumns.some(
    (column) => column.name === "features_json",
  );
  // Same one-shot trick for the AC engine: every sheet that exists before
  // ac_override lands keeps its hand-typed armor class, so nobody logs in to
  // find their character suddenly wearing different numbers.
  const sheetsNeedAcOverride = !sheetColumns.some((column) => column.name === "ac_override");
  // And for companion command: the party companions already at a one-player
  // table the AI runs start under that player's orders in fights, as new ones
  // do (src/lib/dm/companion-command.ts defaultCommander).
  const sheetsNeedCommanders = !sheetColumns.some((column) => column.name === "commanded_by");
  // And for the appearance (issue 1238): a sheet seated before the column
  // takes the look its library entry was built with.
  const sheetsNeedAppearance = !sheetColumns.some((column) => column.name === "appearance");

  addColumns("homebrew_entries", [
    // Set when the author forgets an entry (src/lib/db/homebrew.ts
    // archiveHomebrew): it leaves the shelf and every picker, and the sheets
    // and tables that already carry it keep its rules.
    ["archived_at", "TEXT"],
  ]);

  addColumns("character_sheets", [
    // Lives with the campaign sheet across maps and chapter restores. Never
    // part of a sheet response, library character or the storyteller prompt.
    ["board_styles_json", `TEXT NOT NULL DEFAULT '{}'`],
    // Death-save track for a character at 0 HP; NULL = not dying. Managed
    // by the server death engine (src/lib/dm/death.ts).
    ["death_saves_json", `TEXT`],
    // Spell currently concentrated on; NULL = none. Managed by the server
    // concentration engine (src/lib/dm/concentration.ts).
    ["concentrating_on", `TEXT`],
    // Rounds the concentration has left (the spell's duration); NULL = no
    // clock (src/lib/dm/concentration-clock.ts).
    ["concentration_rounds", `INTEGER`],
    ["library_character_id", `TEXT`],
    ["subclass", `TEXT NOT NULL DEFAULT ''`],
    // Free text off the builder's identity step. Only ever read by the
    // portrait prompt and the placeholder resolver (src/lib/placeholders.ts);
    // no rule depends on it. Sheets from before the column read as "".
    ["gender", `TEXT NOT NULL DEFAULT ''`],
    // Player-authored backstory, visible to the whole party and the DM.
    ["backstory", `TEXT NOT NULL DEFAULT ''`],
    // The picks a feat or a subclass grant left to the player (Linguist's
    // languages, a Lore bard's skills), keyed by its name, as the library
    // copy keeps them. A level-up records the ones it applies, so the
    // character goes home, to a file and to the builder with them (issue
    // #430). NULL on sheets stored before the column: nothing recorded.
    ["feat_choices_json", `TEXT`],
    // The feats beyond what the level earned, with who gave each and what it
    // added (issue 1542, extraFeatSchema). NULL: none.
    ["extra_feats_json", `TEXT`],
    // Class features, racial traits, and story-granted abilities; the DM
    // prompt treats this as the complete list of what a character can do.
    ["features_json", `TEXT`],
    // Duration/save-ends metadata keyed by condition name; ticked at round
    // wrap (src/lib/dm/condition-tick.ts).
    ["condition_meta_json", `TEXT NOT NULL DEFAULT '{}'`],
    // Limited-use class-resource counters (Rage, Ki...); NULL = pre-engine
    // sentinel, backfilled from features on boot.
    ["resources_json", `TEXT`],
    // Exhaustion level 0-6; mechanical effects in src/lib/dm/condition-logic.ts.
    ["exhaustion", `INTEGER NOT NULL DEFAULT 0`],
    // Active Wild Shape beast form and its own HP pool; NULL = own body.
    // Damage routes here first (src/lib/dm/mutations.ts, apply_damage).
    ["wild_shape_json", `TEXT`],
    // Bound creatures (familiars, animal companions, drakes); managed by
    // the pet engine (src/lib/dm/pet-tools.ts). NULL = none.
    ["pets_json", `TEXT`],
    // A creature a spell or feature made (src/lib/schemas/summon.ts); NULL = not one.
    ["summon_json", `TEXT`],
    // The numbers Portent foretold at the last long rest (src/lib/dm/foretold-logic.ts).
    ["foretold_json", `TEXT`],
    // Cosmic Omen's Weal or Woe from the last long rest (src/lib/dm/before-roll-logic.ts).
    ["omen", `TEXT`],
    // The fight this wizard is watching for Portent (src/lib/dm/foresight.ts).
    ["watching_encounter_id", `TEXT`],
    // AI companion party member: owned by an unloginable bot user row so
    // UNIQUE(campaign_id, user_id) and the users FK stay satisfied. The DM
    // drives these sheets (src/lib/dm/companion-tools.ts).
    ["is_companion", `INTEGER NOT NULL DEFAULT 0`],
    // 'party' = travels with the party until dismissed; 'guest' = scene-
    // scoped ally the DM writes out when the scene ends.
    ["companion_kind", `TEXT`],
    // Short personality/voice brief the DM roleplays from.
    ["personality", `TEXT NOT NULL DEFAULT ''`],
    // Which battle cards its player keeps in the visible Hand, and in what
    // order (src/lib/battlemap/hand-layout.ts, issue 231); NULL = the
    // automatic split. A preference of the player's, never a rule.
    ["hand_layout_json", `TEXT`],
    // 1 = the `ac` column is a hand-set number the AC engine must not
    // recompute (src/lib/srd/armor.ts). Sheets created before the engine are
    // backfilled to 1 so no existing character's armor class changes under
    // them; new sheets derive their AC from what they wear.
    ["ac_override", `INTEGER NOT NULL DEFAULT 0`],
    // Multiclass class list [{id, subclass, level}]; NULL/empty = the
    // scalar class/subclass/level columns are the truth. When present, the
    // scalars are mirrors (src/lib/db/sheets.ts keeps them in sync).
    ["classes_json", `TEXT`],
    // Per-class hit-die pools [{classId, die, total, spent}]; NULL until
    // the first multiclass level-up. hit_dice_json stays the summed mirror.
    ["hit_dice_pools_json", `TEXT`],
    // Coin under a whole gold piece, 0 to 99. `gold` keeps meaning whole gold
    // pieces so every module that reads it is untouched; the true purse is
    // gold * 100 + copper (src/lib/srd/currency.ts). Defaulting to 0 is
    // exactly right for every existing character: they had no small change
    // because there was nowhere to put it.
    ["copper", `INTEGER NOT NULL DEFAULT 0`],
    // The player who takes this AI companion's turns in a fight; NULL = the
    // DM plays them. Out of fights the DM always does
    // (src/lib/dm/companion-command.ts).
    ["commanded_by", `TEXT`],
    // The player standing in for this character's own player for a while
    // (issue 997, src/lib/lent-character-logic.ts); NULL = its own player plays it.
    // The sheet stays the owner's: this moves the play, never user_id.
    ["played_by", `TEXT`],
    // Who the character is drawn to (src/lib/attraction.ts, issue 501):
    // {genders, note}, '' = unspecified. Identity, set in the builder.
    ["attraction_json", `TEXT NOT NULL DEFAULT ''`],
    // 1 = the owner opened this character to romantic advances from NPCs
    // at this table (issue 501). Consent is per table, so it never syncs to
    // the library, and only the owner and a DM seat ever read it.
    ["open_to_advances", `INTEGER NOT NULL DEFAULT 0`],
    // 1 = the owner said a pact may approach this character at this table
    // (issue 503 Phase 7, "Pacts may approach me"). Consent per table, like
    // the advances opt-in: never synced, and only the owner and a DM seat
    // read it.
    ["open_to_pacts", `INTEGER NOT NULL DEFAULT 0`],
    // The sheets a lasting companion had in this party before they left and
    // came back (src/lib/dm/companion-return.ts): a return builds a new
    // sheet, and the chronicle's lines name the old one. A JSON list of ids,
    // '' = none. Written by the server on a return only; no edit writes it.
    ["former_sheet_ids_json", `TEXT NOT NULL DEFAULT ''`],
    // The player's hopes for this story at this table (src/lib/schemas/
    // sheet.ts): out of character, read by the GM every turn, and like the
    // notes only by the owner and a DM seat at the table. Per table: an edit
    // here never syncs to the library.
    ["hopes", `TEXT NOT NULL DEFAULT ''`],
    // The character's trait, ideal, bond and flaw (src/lib/schemas/sheet.ts
    // personaSchema) as JSON; '' = none given. Party-visible like the
    // backstory, and synced back to the library with it.
    ["persona_json", `TEXT NOT NULL DEFAULT ''`],
    // What the character looks like, the builder's Appearance field (issue
    // 1238): it fed only the portrait and was dropped at the seat, so the GM
    // described heroes against the face the players were looking at. Party-
    // visible like the backstory, read by the GM in the sheet block. Copied
    // from the library at the seat; no in-play edit writes it.
    ["appearance", `TEXT NOT NULL DEFAULT ''`],
  ]);

  if (sheetsNeedAppearance) {
    db.prepare(
      `UPDATE character_sheets SET appearance = COALESCE((
         SELECT substr(trim(CAST(json_extract(l.sheet_json, '$.appearance') AS TEXT)), 1, 500)
         FROM library_characters l
         WHERE l.id = character_sheets.library_character_id AND json_valid(l.sheet_json)
       ), '')
       WHERE library_character_id IS NOT NULL`,
    ).run();
  }

  if (sheetsNeedAcOverride) {
    db.prepare(`UPDATE character_sheets SET ac_override = 1`).run();
  }

  // One-time: size resource counters for sheets created before the engine.
  backfillSheetResources(db);

  if (sheetsNeedFeatureBackfill) {
    backfillSheetFeatures(db);
  }

  if (sheetsNeedCommanders) {
    backfillCompanionCommanders(db);
  }

  addColumns("campaign_messages", [
    // A player's own words and their language, when they wrote in another
    // than the table's (src/lib/dm/story-translation.ts). content then holds
    // them in the table's, which is what the engine, the GM and every reader
    // of the transcript go by. Null when they wrote in the table's.
    ["original_content", `TEXT`],
    ["original_locale", `TEXT`],
    // Who a DM message is spoken as (docs/vtt-parity-implementation-plan.md
    // 8.1). NULL is the narrator.
    ["speaker_json", `TEXT`],
    // Set on the DM message that moved the party somewhere new so the chat
    // can render that location's map inline. The map itself stays on the
    // locations row; this is only a reference.
    ["location_id", `TEXT`],
    // Narration rerolls (src/lib/dm/renarrate.ts): every prose variant the
    // lead has generated for this message, and which one currently stands.
    // content always mirrors variants_json[variant_index].
    ["variants_json", `TEXT`],
    ["variant_index", `INTEGER`],
    // The dm_turns row this message came from, shared by two features. On a
    // DM narration a reroll uses it to find the stored conversation to re-run
    // the final narration call against. On the "DM ran into a problem" system
    // notice the lead uses it to retry that exact turn, and it is set back to
    // NULL once the retry is claimed. A turn writes one or the other, never
    // both, so the two uses never collide on a single row. Null on messages
    // written before this column existed.
    ["dm_turn_id", `TEXT`],
    // The card a player's action came from (src/lib/dm/intent-logic.ts), so
    // the prompt shows it to the model and the turn can check it was
    // resolved. Null on typed actions and on messages written before it.
    ["intent_json", `TEXT`],
    // Why the card on this player message did not happen, when no call of
    // the turn that answered it carried it out (issue 570): the card went
    // back to its player, and the line says so. Null when it happened, on
    // typed lines, and on messages written before it.
    ["card_returned", `TEXT`],
    // When the GM resolved this player message's card as played from the
    // console's "Waiting on you" list (issue 685, src/lib/dm/resolve-card.ts):
    // set once, which is what answers the card, so a second press or an AI
    // turn under cover does not cast it again. Null on every other message.
    ["card_resolved_at", `TEXT`],
    // A system line's icon, stored by the code that writes the line
    // (src/lib/system-glyphs.ts) rather than read from its words, which only
    // worked in English. Null on other messages and on lines written before
    // it, which draw the neutral bell.
    ["glyph", `TEXT`],
    // Who speaks each quoted line of a DM message ([{ line, speaker }],
    // src/lib/dm/speech.ts SpokenLine), decided when the message is written.
    // Null on messages written before it, whose lines stay the narrator's.
    ["speech_json", `TEXT`],
    // The shop a "<shop> is open" line announces (src/lib/dm/shop-tools.ts
    // announceShop), so the chat's Browse wares opens the Market on it.
    // Null on every other message.
    ["shop_id", `TEXT`],
    // The rolls a table note carries (a JSON list of roll ids), drawn as
    // cards above its line: a person's adjudication at a table they run
    // (src/lib/dm/persons-record.ts, issue 713). Its words stand alone for an
    // older screen. Null on every other message.
    ["roll_ids_json", `TEXT`],
    // Confirmed public ritual receipts attached to the DM passage.
    ["ritual_outcomes_json", `TEXT`],
    // Which take in variants_json a person wrote by editing the narration
    // (src/app/api/campaigns/[campaignId]/messages/[messageId]/edit): the
    // narrator's takes stay beside it, so an edit never loses the original
    // (issue #460). Null when nobody has edited the message.
    ["edited_take", `INTEGER`],
  ]);

  addColumns("dm_turns", [
    // What this turn's prompt cost, block by block, and what the budget cut
    // (src/lib/dm/context-budget.ts). Recorded so the lead can inspect a bad
    // turn after the fact and see whether the relevant lore was even sent.
    ["context_trace_json", `TEXT`],
    // Pending location reference for the message finalize() will write;
    // persisted so it survives a turn parked on physical dice.
    ["location_id", `TEXT`],
    // Per-turn cap counter for encounter tool calls, like mutation_count.
    ["encounter_count", `INTEGER NOT NULL DEFAULT 0`],
    // Player whispers this turn consumed; persisted so a turn parked on
    // physical dice still marks them answered when it finishes.
    ["player_whisper_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    // PCs whose combat turn was adjudicated this DM turn (pc_attack,
    // cast_at_enemy, or end_turn); advanceAfterTurn only moves the pointer
    // past a PC on this list or with a landed non-initiative roll.
    ["resolved_character_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Character ids that actually received a send_whisper this turn; finalize()
    // marks a player's pending whisper answered only if its sender is here, so
    // a turn that never replied cannot silently consume the message.
    ["answered_whisper_character_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Who is driving this turn: the model, or a person running the table
    // through the DM console (src/lib/dm/invoke.ts). A human turn carries no
    // conversation and is never handed back to the model, which is what the
    // pending-roll resume path branches on.
    ["actor", `TEXT NOT NULL DEFAULT 'ai'`],
    // When the lead reverted this turn ("Revert this turn"), so the test
    // fight's turn trace reads its calls as taken back, as the event log
    // strikes its rows (issue 685). Null on a turn that stands.
    ["reverted_at", `TEXT`],
    // The turn a stand-in turn was opened inside (dm-turns.ts
    // openStandInTurn): its rolls are that turn's, and that turn's revert
    // marks it too. Null on every other turn.
    ["owner_turn_id", `TEXT`],
    // The rolls an AI GM asked for with request_roll on this turn, and the
    // ones among them that have paid for something it sent (JSON lists of
    // roll ids; dm-turns.ts askedRollIds, paidRollIds). The gate that holds
    // the model's numbers reads these two and nothing else
    // (src/lib/dm/ai-gate.ts). Nothing is filed for the turns already open:
    // a turn with no marks is refused a bare number, and the model sends
    // dice or rolls again.
    ["asked_roll_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["paid_roll_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);
  // The roll cards whose roll the turn's conversation has been handed (a
  // JSON list of pending_rolls ids; dm-turns.ts answeredPendingIds), so a
  // turn that waits on dice twice answers each card once. The turns already
  // open are filed as the column is added, together or not at all: until
  // now a card's roll joined its turn as the turn answered it, so "on the
  // turn" was that mark, and the filing reads it that way one last time.
  // Whether the column is there is asked inside the transaction that adds
  // it: filed a second time, a card that has landed and not yet been
  // answered would be marked answered, and the model never told its roll.
  db.transaction(() => {
    const kept = (db.prepare(`PRAGMA table_info(dm_turns)`).all() as Array<{ name: string }>).some(
      (column) => column.name === "answered_pending_ids_json",
    );
    if (!kept) {
      addColumns("dm_turns", [["answered_pending_ids_json", `TEXT NOT NULL DEFAULT '[]'`]]);
      fileAnsweredRollCards(db);
    }
  })();

  addColumns("battle_maps", [
    // Under the sky (1) or a roof (0); null means "decide from the theme"
    // (src/lib/battlemap/daylight.ts). An outdoor board takes its light
    // from the campaign clock and the weather.
    ["outdoors", `INTEGER`],
    ["drawings_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);

  addColumns("prepared_maps", [
    ["outdoors", `INTEGER`],
    // Freehand marks on the map (src/lib/battlemap/scene.ts drawings).
    ["drawings_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);

  // The skin a map is painted with: a named skin and per-character material
  // overrides (src/lib/battlemap/skins.ts normalizeMapSkin). '{}' is "the
  // default for the setting and theme". On battle_maps too, because a deployed
  // map keeps the look it was drawn with.
  addColumns("prepared_maps", [["skin_json", `TEXT NOT NULL DEFAULT '{}'`]]);
  addColumns("battle_maps", [["skin_json", `TEXT NOT NULL DEFAULT '{}'`]]);
  // Spell areas laid on a live board (src/lib/battlemap/zones.ts).
  addColumns("battle_maps", [["spell_zones_json", `TEXT NOT NULL DEFAULT '[]'`]]);
  // What a map addon left for its board view: data and files such as a .glb
  // model (src/lib/addons/map-view.ts). '' is none. Cosmetic like the skin,
  // and on both tables for the same reason.
  addColumns("prepared_maps", [["addon_view_json", `TEXT NOT NULL DEFAULT ''`]]);
  addColumns("battle_maps", [["addon_view_json", `TEXT NOT NULL DEFAULT ''`]]);
  // How deep a map's chasm is, in feet: what a creature that falls into it
  // takes (src/lib/dm/drops.ts). NULL is the default depth. On both tables,
  // as a prepared map's drop is the deployed board's.
  addColumns("prepared_maps", [["drop_feet", `INTEGER`]]);
  addColumns("battle_maps", [["drop_feet", `INTEGER`]]);
  // The unseen platforms and walls the party has found on a live board
  // (src/lib/battlemap/unseen.ts): square indexes, shared by the party.
  addColumns("battle_maps", [["found_json", `TEXT NOT NULL DEFAULT '[]'`]]);
  // The squares that change while the map is played, and what sets each off
  // (src/lib/battlemap/moving-parts.ts). On both tables; a live board's also
  // carry what they have done.
  addColumns("prepared_maps", [["moving_parts_json", `TEXT NOT NULL DEFAULT '[]'`]]);
  addColumns("battle_maps", [["moving_parts_json", `TEXT NOT NULL DEFAULT '[]'`]]);

  const placesHadParents = (db.prepare(`PRAGMA table_info(locations)`).all() as Array<{ name: string }>).some(
    (column) => column.name === "parent_name",
  );
  addColumns("locations", [
    // The prepared map this place stands on, so arriving offers the DM a
    // one-tap deploy, and the sound the place makes.
    ["prepared_map_id", `TEXT`],
    ["ambience_json", `TEXT`],
    // The bigger place this one is part of, by name as connections are
    // (issue 548): a name, or NULL or '' for a place of its own ('' when the
    // DM said so) (src/lib/overworld/places.ts).
    ["parent_name", `TEXT`],
    // The realm the place lies in (issue 1352, src/lib/realms/realm-logic.ts):
    // '' for the campaign's home realm, which is every place made before
    // realms existed and every place of a single-realm table.
    ["realm_id", `TEXT NOT NULL DEFAULT ''`],
    // Kept off the players' Region map until the party gets there or the GM
    // shows it (src/lib/overworld/place-visibility.ts). 0 for every place
    // made before, which is what they always were: shown.
    ["hidden", `INTEGER NOT NULL DEFAULT 0`],
    // The names a place was known by before a rename everywhere (notes wave
    // C1, src/lib/codex/rename.ts): a move_party that still says the old name
    // finds this place instead of founding a second one.
    ["aliases_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);
  // The places already on record are filed once, by their names, as a new
  // campaign's are when they are made.
  if (!placesHadParents) {
    fileSubAreasByName(db);
  }

  // The Codex (notes wave C1, src/lib/db/codex.ts). A GM's pin or hide on an
  // entry, by what it is (an NPC row or a place row), and every rename
  // everywhere with each text it changed, so the rename can be undone. Not
  // story state: a rewind leaves both as they are.
  db.exec(`
    CREATE TABLE IF NOT EXISTS codex_marks (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('person','place')),
      subject_id TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0,
      -- A place the GM put in the players' codex before the party reached it.
      shown INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, kind, subject_id)
    );
    CREATE TABLE IF NOT EXISTS codex_renames (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('person','place')),
      subject_id TEXT NOT NULL,
      from_name TEXT NOT NULL,
      to_name TEXT NOT NULL,
      changes_json TEXT NOT NULL,
      total INTEGER NOT NULL DEFAULT 0,
      user_id TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      undone_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_codex_renames ON codex_renames(campaign_id, created_at);
  `);

  addColumns("battle_tokens", [
    // Walking, flying or burrowing (src/lib/battlemap/types.ts). Flying
    // tokens ignore ground obstacles and tremorsense; the board draws them
    // lifted. Set by the set_movement tool and by Wild Shape.
    ["movement", `TEXT NOT NULL DEFAULT 'walk'`],
    // A carried light that burns down (docs/vtt-parity-implementation-plan.md
    // 7.3): the clock instant it gutters out at, and how long it had when
    // lit, for the bar. 0 means the light does not burn down.
    ["burns_until", `INTEGER NOT NULL DEFAULT 0`],
    ["light_minutes", `INTEGER NOT NULL DEFAULT 0`],
    // Where that light's dim light ends, in tiles (issue #570, EQP-03: a
    // lamp's dim light reaches 45 feet, three times its bright). 0 on every
    // light lit before, which reads as twice the bright radius, as it did
    // (src/lib/battlemap/types.ts carriedDimRadius).
    ["light_dim_radius", `INTEGER NOT NULL DEFAULT 0`],
    // The painted object a prop or bystander token is drawn as: a catalogue id
    // from a prepared map's MapProp.stamp (src/lib/battlemap/scene.ts), or ''.
    ["stamp", `TEXT NOT NULL DEFAULT ''`],
  ]);

  // Shops (docs/vtt-parity-implementation-plan.md 11.1): a market at a
  // place, priced by the server.
  db.exec(`
    CREATE TABLE IF NOT EXISTS shops (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      location_id TEXT NOT NULL DEFAULT '',
      location_name TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      keeper_npc_id TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'general',
      size TEXT NOT NULL DEFAULT 'village',
      stock_json TEXT NOT NULL DEFAULT '[]',
      markup REAL NOT NULL DEFAULT 1,
      buys INTEGER NOT NULL DEFAULT 1,
      restock_days INTEGER NOT NULL DEFAULT 7,
      restocked_at INTEGER NOT NULL DEFAULT 0,
      haggled_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_shops_campaign ON shops(campaign_id);
  `);
  // The shelf a person wrote by hand (#171), which a restock refills rather
  // than rerolling from the pack. '' is a shop stocked from the pack.
  addColumns("shops", [["prepared_stock_json", `TEXT NOT NULL DEFAULT ''`]]);

  // Adventure PDF imports (src/lib/db/pdf-imports.ts): the book as the
  // page read it, a batch of pages at a time, the pictures it kept (files in
  // data/pdf-imports/<id>), and the draft the job builds and the GM
  // reviews. campaign_id is the workshop an import started in WorldForge
  // lays itself into; NULL makes a new workshop. Gzipped JSON in the blobs.
  db.exec(`
    CREATE TABLE IF NOT EXISTS pdf_imports (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      page_count INTEGER NOT NULL,
      state TEXT NOT NULL,
      step TEXT NOT NULL DEFAULT '',
      done INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL DEFAULT 0,
      use_model INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL DEFAULT '',
      outline_json TEXT NOT NULL DEFAULT '[]',
      fonts_json TEXT NOT NULL DEFAULT '[]',
      pictures_json TEXT NOT NULL DEFAULT '[]',
      draft_blob BLOB,
      model_blob BLOB,
      workshop_id TEXT,
      boot TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pdf_imports_user ON pdf_imports (user_id, updated_at);
    -- A workshop built from someone's own copy of a published book: what it
    -- was imported from. Such a workshop is never compiled into a world pack
    -- or installed for the server (src/lib/db/private-sources.ts).
    CREATE TABLE IF NOT EXISTS private_sources (
      campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    -- An entry as it was before each save (src/lib/db/homebrew-versions.ts).
    CREATE TABLE IF NOT EXISTS homebrew_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_id TEXT NOT NULL REFERENCES homebrew_entries(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      data_json TEXT NOT NULL,
      saved_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_homebrew_versions_entry ON homebrew_versions (entry_id, id);
    -- A campaign's own record as it was before each save: a lore entry, a
    -- WorldForge entry, a prepared fight, a Storyboard card
    -- (src/lib/db/record-versions.ts).
    CREATE TABLE IF NOT EXISTS record_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      record_id TEXT NOT NULL,
      name TEXT NOT NULL,
      data_json TEXT NOT NULL,
      saved_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_record_versions_record ON record_versions (campaign_id, kind, record_id, id);
    -- The whole workshop as it stood before an import, a merge or a
    -- delete of many things (src/lib/db/workshop-snapshots.ts).
    CREATE TABLE IF NOT EXISTS workshop_snapshots (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      reason TEXT NOT NULL,
      label TEXT NOT NULL,
      counts_json TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_workshop_snapshots_campaign ON workshop_snapshots (campaign_id, created_at);
    CREATE TABLE IF NOT EXISTS private_homebrew (
      entry_id TEXT PRIMARY KEY REFERENCES homebrew_entries(id) ON DELETE CASCADE,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pdf_import_pages (
      import_id TEXT NOT NULL REFERENCES pdf_imports(id) ON DELETE CASCADE,
      n INTEGER NOT NULL,
      page_blob BLOB NOT NULL,
      runs INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (import_id, n)
    );
  `);

  // Each page's count of text runs, which a book is held to in total
  // (MAX_IMPORT_RUNS, src/lib/pdf-import/reading.ts).
  const importPageColumns = db.prepare(`PRAGMA table_info(pdf_import_pages)`).all() as Array<{ name: string }>;
  if (!importPageColumns.some((column) => column.name === "runs")) {
    db.exec(`ALTER TABLE pdf_import_pages ADD COLUMN runs INTEGER NOT NULL DEFAULT 0`);
  }

  // Transcript lines (docs/vtt-parity-implementation-plan.md 13.3): what
  // was said at a transcribed table, by whom, on both clocks. Never fed to
  // the DM prompt.
  db.exec(`
    CREATE TABLE IF NOT EXISTS voice_transcript (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      speaker TEXT NOT NULL,
      text TEXT NOT NULL,
      clock_label TEXT NOT NULL DEFAULT '',
      started_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_voice_transcript_campaign ON voice_transcript(campaign_id, started_at);

    -- A session played somewhere else and brought in (src/lib/session-upload):
    -- recorded in the page, uploaded as audio, or pasted as text. The row is
    -- the job's whole state, so a restart picks it up where it stood. Older
    -- servers ignore the table, so it needs no schema revision.
    CREATE TABLE IF NOT EXISTS session_uploads (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      created_by TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT '',
      done_seconds REAL NOT NULL DEFAULT 0,
      total_seconds REAL NOT NULL DEFAULT 0,
      stage_started_at TEXT,
      engine TEXT NOT NULL DEFAULT '',
      error TEXT NOT NULL DEFAULT '',
      played_at TEXT NOT NULL,
      attendees_json TEXT NOT NULL DEFAULT '[]',
      files_json TEXT NOT NULL DEFAULT '[]',
      speakers_json TEXT NOT NULL DEFAULT '{}',
      text TEXT NOT NULL DEFAULT '',
      keep_audio INTEGER NOT NULL DEFAULT 0,
      progress_json TEXT NOT NULL DEFAULT '{}',
      session_number INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      finished_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_session_uploads_campaign ON session_uploads(campaign_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_session_uploads_status ON session_uploads(status);

    -- Who a name on a recording's track is at this table ("Alice" on a
    -- Discord bot's track is the player of Mara), kept so the next upload
    -- asks nothing it was told before.
    CREATE TABLE IF NOT EXISTS session_speaker_names (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name_key TEXT NOT NULL,
      speaker_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, name_key)
    );
  `);
  // The transcript view (src/lib/voice/transcript-view-logic.ts): a line the
  // GM corrected says so, and a session uploaded afterwards names its own
  // session, since its lines are stored long after the time they were said.
  const transcriptColumns = db.prepare(`PRAGMA table_info(voice_transcript)`).all() as Array<{ name: string }>;
  if (!transcriptColumns.some((column) => column.name === "session_number")) {
    db.exec(`ALTER TABLE voice_transcript ADD COLUMN session_number INTEGER`);
  }
  if (!transcriptColumns.some((column) => column.name === "edited_at")) {
    db.exec(`ALTER TABLE voice_transcript ADD COLUMN edited_at TEXT`);
  }
  // Lines of an uploaded session carry the upload and, once it is in the
  // story, its session number, so a transcript is read per session even
  // when the session was played weeks before it was brought in. Older
  // servers ignore the columns. Each is added only when missing, since the
  // transcript view adds session_number too and either may run first.
  const uploadColumns = new Set((db.prepare(`PRAGMA table_info(voice_transcript)`).all() as Array<{ name: string }>).map((column) => column.name));
  const uploadAdds: Array<[string, string]> = [
    ["upload_id", "TEXT"],
    ["session_number", "INTEGER"],
    ["ended_at", "TEXT"],
    ["track", "TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [name, type] of uploadAdds) {
    if (!uploadColumns.has(name)) db.exec(`ALTER TABLE voice_transcript ADD COLUMN ${name} ${type}`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_voice_transcript_upload ON voice_transcript(upload_id, started_at)`);
  // Telling voices apart in a one-microphone recording
  // (src/lib/speaker-separation): which voice said each line (1, 2, ...;
  // NULL when the GM placed the line by hand or nobody could tell), the
  // voices an upload heard and who the GM said each is, where in the
  // recording each voice spoke, and the voice prints a table keeps so a
  // later session recognises its people. A print is numbers a speaker model
  // gives, never sound; each comes from one voice of one upload, so naming
  // that voice again moves it, and a member who forgets theirs deletes the
  // rows. Older servers ignore all of it.
  if (!uploadColumns.has("voice")) {
    db.exec(`ALTER TABLE voice_transcript ADD COLUMN voice INTEGER`);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS session_upload_voices (
      upload_id TEXT NOT NULL REFERENCES session_uploads(id) ON DELETE CASCADE,
      voice INTEGER NOT NULL,
      print BLOB NOT NULL,
      seconds REAL NOT NULL,
      guess_json TEXT,
      choice_json TEXT,
      has_sample INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (upload_id, voice)
    );
    CREATE TABLE IF NOT EXISTS session_upload_timelines (
      upload_id TEXT PRIMARY KEY REFERENCES session_uploads(id) ON DELETE CASCADE,
      runs_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS voice_prints (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      owner TEXT NOT NULL,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      upload_id TEXT NOT NULL,
      voice INTEGER NOT NULL,
      print BLOB NOT NULL,
      seconds REAL NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (upload_id, voice)
    );
    CREATE INDEX IF NOT EXISTS idx_voice_prints_campaign ON voice_prints(campaign_id, owner);
  `);

  // Read-aloud voices for speakers who are not NPCs (issue 97): a character
  // at the table ("pc:<sheet id>") or a kind of monster ("monster:<name>").
  // An NPC's voice stays on its own row (npcs.voice_json), where the cast
  // editor and the world packs already keep it.
  db.exec(`
    CREATE TABLE IF NOT EXISTS campaign_voices (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      speaker_key TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      voice_id TEXT NOT NULL,
      speed REAL NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, speaker_key)
    );
  `);

  // Calendar events (docs/vtt-parity-implementation-plan.md 7.2): a moment
  // on the in-world clock the world tick fires when the clock crosses it.
  db.exec(`
    CREATE TABLE IF NOT EXISTS calendar_events (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      at_instant INTEGER NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'party' CHECK (visibility IN ('party','dm')),
      repeat TEXT NOT NULL DEFAULT 'none' CHECK (repeat IN ('none','yearly','monthly')),
      -- The instant it last fired at, so a repeating event fires once per
      -- crossing and a one-off never twice.
      fired_at INTEGER NOT NULL DEFAULT -1,
      fired_seq INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_calendar_events_campaign ON calendar_events(campaign_id, at_instant);
  `);

  addColumns("active_effects", [
    // An effect that reaches around its target (Aura of Protection, Spirit
    // Guardians): radius in feet and a tone for the ring the board draws.
    // Null for the ordinary effect that touches one creature.
    ["aura_json", `TEXT`],
    // Whose turn it was in the fight when it began, and the rounds counted
    // toward its next minute (src/lib/dm/effects-logic.ts tickRound).
    ["anchor_id", `TEXT`],
    ["anchor_rounds", `INTEGER NOT NULL DEFAULT 0`],
    // A god's blessing or curse: its own player and the GM read it, the rest
    // of the table does not (src/lib/dm/effects-logic.ts ownerOnly).
    ["owner_only", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  addColumns("encounters", [
    // The world clock's instant (minutes) the fight ended at: a foe who comes
    // back to a later fight has had the time since to come to and to rest
    // (issue #667, src/lib/dm/foe-return.ts). NULL while it runs.
    ["ended_instant", `INTEGER`],
    // Legendary pools per enemy and the lair flag (docs/vtt-parity-
    // implementation-plan.md 4.1), and the after-the-fight card (4.2).
    ["legendary_json", `TEXT NOT NULL DEFAULT '{}'`],
    ["summary_json", `TEXT`],
    // Who attacked whom this round, as {round, pairs: {attackerRef:
    // [targetRef]}}, so every client can draw the same hairlines. Read only
    // while the round matches, so it never needs clearing.
    ["targets_json", `TEXT NOT NULL DEFAULT '{}'`],
    // What each enemy has been declared to do next, as {round, byActor:
    // {enemyId: {verb, targetRef, expected}}} (docs/visual-overhaul-plan.md
    // 5.6). Read only while the round matches, so it never needs clearing.
    ["intents_json", `TEXT NOT NULL DEFAULT '{}'`],
    // Which side each combatant not on its kind's default side fights on, as
    // {combatantId: "party" | "foe"} (issue 503, src/lib/dm/combat-sides-logic.ts):
    // a companion turned on the party, a summon whose maker lost it. Written
    // only by setEncounterSides, never by saveEncounter, so a handler holding
    // a stale Encounter cannot put a turncoat back.
    ["sides_json", `TEXT NOT NULL DEFAULT '{}'`],
    // The characters start_encounter left out of this fight, by sheet id
    // (issue 740, src/lib/dm/fight-away-logic.ts). On the fight's own row, so
    // it ends and reverts with the fight. Written only by setEncounterAway,
    // never by saveEncounter, so a handler holding a stale Encounter cannot
    // send back someone who has arrived.
    ["away_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    // A prepared fight's notes, copied when the fight was deployed (issue
    // 1500, src/lib/dm/template-apply.ts), for the storyteller's game state
    // while the fight is on. On the fight's own row, so it ends and reverts
    // with the fight, and a note edited in the workshop since does not
    // change a fight already running. Read and written only by
    // getEncounterNote and setEncounterNote: it is never part of the
    // Encounter a client's view is drawn from.
    ["prepared_note", `TEXT NOT NULL DEFAULT ''`],
    // Once-a-turn and once-a-round marks of features off the turn budget
    // (Grim Harvest, Keeper of Souls, Form of the Beast's bite), as
    // {key: stamp} (src/lib/dm/turn-marks.ts). In the database, so a restart
    // remembers them; on the fight's own row, so they revert with it. Written
    // only there, never by saveEncounter.
    ["turn_marks_json", `TEXT NOT NULL DEFAULT '{}'`],
    // The action economy of whichever combatant is currently acting: action,
    // bonus action, reaction, attacks made, and movement spent. Rebuilt from
    // scratch whenever the initiative pointer moves, so it never needs a
    // migration of its own (src/lib/dm/action-budget.ts).
    ["turn_budget_json", `TEXT`],
    // Combatants who were surprised when the fight began; they lose their
    // first turn. Cleared once round 1 is over.
    ["surprised_ids_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Enemy ids that have spent their reaction this round (opportunity
    // attacks); emptied when the round wraps.
    ["reactions_used_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Rounds of ammunition each character has spent in this fight, keyed
    // "<characterId>|<inventory line>". Only written when the `ammunition`
    // variant rule is on, and read once at end_encounter to hand half of it
    // back (PHB). Per encounter rather than per turn because that is the
    // span the recovery rule is written against.
    ["ammo_spent_json", `TEXT NOT NULL DEFAULT '{}'`],
    // 'fight' or 'scene'. A scene is a tactical map with nobody to fight:
    // the party's tokens on a board so the table can point at where everyone
    // is standing. It is an encounters row because that is what battle_maps
    // hang off, and it is marked here rather than inferred from "no enemies"
    // because getActiveEncounter must keep meaning "a fight is running" for
    // the seventy-odd places that ask it. Scenes are fetched by name instead
    // (getActiveScene), so no combat rule ever sees one.
    ["kind", `TEXT NOT NULL DEFAULT 'fight'`],
    // The turn under way (turnKey, with the enemies' pass before it as a turn
    // of its own) and the instant in ms it began. Written by saveEncounter
    // only when the key changes, so every screen counts a turn timer from the
    // same moment and a reload does not restart it (src/lib/dm/table-timer-logic.ts).
    ["turn_key", `TEXT`],
    ["turn_since", `INTEGER`],
  ]);

  // The binder (docs/workshop-parity-audit.md phase 14). A lore entry is
  // party-visible by default, as it always was; 'dm' keeps it as the DM's
  // secret. An image makes a party-visible entry a handout.
  addColumns("lore_entries", [
    ["visibility", `TEXT NOT NULL DEFAULT 'party'`],
    ["image_path", `TEXT NOT NULL DEFAULT ''`],
    // Who an entry was written for, a PDF that rides with it, and how it is
    // dressed (docs/vtt-parity-implementation-plan.md sections 5.1 to 5.6).
    ["audience_json", `TEXT`],
    ["attachment_path", `TEXT NOT NULL DEFAULT ''`],
    ["style", `TEXT NOT NULL DEFAULT 'plain'`],
  ]);
  // Results already drawn from a table that draws without replacement, and
  // whether it does (src/lib/dm/roll-table-logic.ts).
  addColumns("roll_tables", [
    ["drawn_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["no_replacement", `INTEGER NOT NULL DEFAULT 0`],
    // Where the rows came from, as a homebrew entry keeps it
    // (src/lib/provenance/provenance-logic.ts): JSON, '' for a table written
    // here. A model's part is never cleared (src/lib/db/roll-tables.ts).
    ["provenance", `TEXT NOT NULL DEFAULT ''`],
  ]);

  // The scene layer (docs/workshop-parity-audit.md phase 13): labels on
  // tiles, door states, patches of light, a picture only the DM sees. Each
  // is a JSON column validated by src/lib/battlemap/scene.ts; the engine
  // reads none of them directly, because the rim resolves locked and secret
  // doors into the terrain string it hands out.
  addColumns("battle_maps", [
    ["labels_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["doors_json", `TEXT NOT NULL DEFAULT '{}'`],
    ["zones_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["overlay_path", `TEXT NOT NULL DEFAULT ''`],
  ]);
  addColumns("prepared_maps", [
    ["labels_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Furniture and bystanders placed with the map, copied onto the board as
    // npc and prop tokens at deploy. Never pcs or enemies: those belong to
    // the fight (docs/workshop-plan.md phase 4).
    ["props_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["doors_json", `TEXT NOT NULL DEFAULT '{}'`],
    ["zones_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["overlay_path", `TEXT NOT NULL DEFAULT ''`],
    // The sound the place makes: cue ids for the bed and the music, played
    // when the map goes on the table.
    ["ambience_json", `TEXT NOT NULL DEFAULT '{}'`],
  ]);
  // Where each enemy starts, who is hidden, hit point and name overrides,
  // and what the fight is worth (src/lib/dm/encounter-template-logic.ts).
  addColumns("encounter_templates", [["extras_json", `TEXT NOT NULL DEFAULT '{}'`]]);
  // The party lead of an AI-narrated table cued this fight for the
  // storyteller to run when the scene reaches it (src/lib/dm/prepared-
  // encounter-tool.ts, #154). Play state: a copy never carries it.
  addColumns("encounter_templates", [["cued", `INTEGER NOT NULL DEFAULT 0`]]);
  // The moment a test of this fight was saved to start from (issue 685,
  // src/lib/workshop/fight-setup-logic.ts): the foes' state wherever it is
  // deployed, and on a test table the party's, the order and the dice. Empty
  // for a fight with none.
  addColumns("encounter_templates", [["setup_json", `TEXT NOT NULL DEFAULT ''`]]);
  // What an arrow on the storyboard means, keyed by the card it points at:
  // one route of several, or a scene that only happens if something holds
  // (src/lib/workshop/board.ts). An arrow with no entry is the plain "then
  // this", which is every arrow drawn before routes existed (#157).
  addColumns("workshop_beats", [["routes_json", `TEXT NOT NULL DEFAULT '{}'`]]);
  // The shared workshop a chapter workshop draws its recurring cast, places,
  // maps and fights from (src/lib/db/workshop-common.ts, #159). '' for none.
  addColumns("campaigns", [["common_workshop_id", `TEXT NOT NULL DEFAULT ''`]]);
  // The secret of this campaign's own WorldForge a hidden prep card uses, as
  // its board card did (src/lib/db/card-secrets.ts). '' for a card of its own.
  addColumns("campaign_prep_cards", [["secret_id", `TEXT NOT NULL DEFAULT ''`]]);

  addColumns("encounter_enemies", [
    // Server-tracked enemy conditions (prone, poisoned, ...), applied via
    // set_enemy_condition / clear_enemy_condition.
    ["conditions_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Duration/save-ends metadata keyed by condition name; ticked at round
    // wrap (src/lib/dm/condition-tick.ts).
    ["condition_meta_json", `TEXT NOT NULL DEFAULT '{}'`],
    // Spell this enemy is concentrating on (best-effort: recorded when the
    // model casts through the tools with casterEnemyId); damage forces the
    // CON save and a break clears the spell's conditions
    // (src/lib/dm/enemy-damage.ts).
    ["concentration", `TEXT`],
    // Rounds the enemy's concentration has left (the spell's duration);
    // NULL = no clock (src/lib/dm/concentration-clock.ts).
    ["concentration_rounds", `INTEGER`],
    // Issue #667: a foe hurt or knocked out in one fight came into the next
    // at full hit points, because nothing tied the two rows together. The
    // Cast NPC this enemy is ('' for a bestiary creature), and the row of
    // the earlier fight it came back from ('' for one that arrived fresh)
    // (src/lib/dm/foe-return.ts).
    ["npc_id", `TEXT NOT NULL DEFAULT ''`],
    ["carried_from", `TEXT NOT NULL DEFAULT ''`],
    // Who a nameless foe is as start_encounter told it (an SRD race id and a
    // gender, '' for unspecified), so an elf bandit draws the elf bandit
    // plate (src/lib/placeholders.ts). A Cast NPC's own record wins.
    ["race", `TEXT NOT NULL DEFAULT ''`],
    ["gender", `TEXT NOT NULL DEFAULT ''`],
    // 1 once the table has seen what a disguised creature really is (The
    // Good Doctor is a werewolf): its token draws the creature it fights as
    // from then on (reveal_enemy, src/lib/dm/reveal-tools.ts).
    ["revealed", `INTEGER NOT NULL DEFAULT 0`],
    // The enemy row this one rides ('' on foot): a goblin on a wolf is two
    // rows, and the rider's names its mount (issue 1055,
    // src/lib/dm/enemy-riders.ts).
    ["rides_enemy_id", `TEXT NOT NULL DEFAULT ''`],
    // On a mount's own row: the rider steering it as a controlled mount,
    // which takes no turn of its own (issue 1055, ruling 2). '+' once that
    // rider is off it and its place in the order is still to be made.
    ["led_by_enemy_id", `TEXT NOT NULL DEFAULT ''`],
    // 1 once its nerve has broken in this fight (issue 1501,
    // src/lib/dm/morale.ts): it runs or yields from then on. A column of its
    // own, written alone, so a handler holding the fight or the creature as
    // it read them before the blow cannot write the old answer back.
    ["broken", `INTEGER NOT NULL DEFAULT 0`],
  ]);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_encounter_enemies_npc ON encounter_enemies(campaign_id, npc_id);
    CREATE INDEX IF NOT EXISTS idx_encounter_enemies_carried ON encounter_enemies(carried_from);
  `);

  addColumns("pending_rolls", [
    // Damage rolls aimed at an enemy: the server applies the result to this
    // enemy the moment the roll resolves (src/lib/dm/enemy-damage.ts).
    ["target_enemy_id", `TEXT`],
    // Server summary of what the resolved roll already did (damage applied,
    // initiative locked); surfaced to the model when the parked turn resumes.
    ["combat_note", `TEXT`],
    // Parked pc_attack to-hit rolls: the adjudication context (target enemy,
    // AC, damage expressions) the server needs when the d20 is submitted
    // (src/lib/dm/pc-attack.ts).
    ["attack_json", `TEXT`],
    // Who may read the roll once it lands (rolls.visibility): a person's
    // screen survives the roll being parked for real dice or a held roll.
    ["visibility", `TEXT NOT NULL DEFAULT 'public'`],
    // What the roll this card becomes says of itself as fields (rolls.parts_json
    // below), kept while the card waits. NULL: a card dealt before the column,
    // whose roll is stored without parts and read by its words.
    ["parts_json", `TEXT`],
  ]);

  addColumns("rolls", [
    // Enemy a damage roll was server-applied to, and the applied flag; the
    // damage_enemy double-apply guard checks both.
    ["target_enemy_id", `TEXT`],
    ["applied", `INTEGER NOT NULL DEFAULT 0`],
    // Campaign seq at insert time, stamped going forward so chapter rewind
    // can delete by position; NULL rows fall back to created_at.
    ["seq", `INTEGER`],
    // Who may see the result: everyone ('public'), the DM alone ('dm'), the
    // table knowing a roll happened but not what it came up ('blind'), or
    // the roller and the DM ('self'). A human DM's answer to the screen they
    // would otherwise be hiding dice behind (src/lib/dm/viewer.ts).
    ["visibility", `TEXT NOT NULL DEFAULT 'public'`],
    // Who made an attack or damage roll, by name as they were when it was
    // rolled (src/lib/db/rolls.ts RollAttacker). character_id is the PC the
    // roll concerns, which for an enemy's attack is its target, so it cannot
    // say who rolled. A roll nobody made (a fall, a trap) names its source
    // here. NULL: a roll that is neither an attack nor damage, or one stored
    // before the column.
    ["attacker_json", `TEXT`],
    // What a rule reads back from a roll, as fields beside its sentence
    // (src/lib/roll-parts.ts, issue #1064): the weapon, the skill or ability,
    // what a save was for, whether the dice were the player's own. NULL: a
    // roll stored before the column, or landed from a card dealt before it
    // (pending_rolls.parts_json above), read by its words. Every other roll
    // has its parts, '{}' where it has none to name.
    ["parts_json", `TEXT`],
  ]);

  addColumns("campaign_notes", [
    // 'dm' marks a note the AI DM suggested via write_campaign_note; the FK
    // on author_user_id forces those rows to carry the campaign owner's id,
    // so this flag is what distinguishes them in the UI.
    ["author_kind", `TEXT NOT NULL DEFAULT 'user'`],
    // Embedding of title+body for search_lore; NULL until indexed.
    ["embedding", `BLOB`],
  ]);

  addColumns("dm_whispers", [
    // 'to_player' = DM-sent (send_whisper); 'to_dm' = player-sent private
    // message the DM consumes on its next turn.
    ["direction", `TEXT NOT NULL DEFAULT 'to_player'`],
    // For 'to_dm' rows: the dm_turns.id that consumed this whisper. NULL
    // means pending; pending rows gate the per-player send cap and keep a
    // coalesced follow-up turn from skipping as "nothing new".
    ["answered_turn_id", `TEXT`],
  ]);

  addColumns("sheet_audit", [
    // Full sheet snapshot taken before the mutation, so the party lead can
    // undo it. Rows from before undo support keep NULL and are not undoable.
    ["before_json", `TEXT`],
    // The exact top-level sheet fields the mutation wrote.
    ["patch_json", `TEXT`],
    // Set once the lead undoes this entry: id of the compensating row.
    ["reverted_by", `TEXT`],
    ["reverted_at", `TEXT`],
  ]);

  addColumns("chapters", [
    // Embedding of the chapter summary, for phase-1 chapter picking
    // in semantic recall. NULL until the chapter is indexed.
    ["embedding", `BLOB`],
    // The in-world date the chapter closed on, for the timeline.
    ["clock_label", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("world_facts", [
    // Tracked NPC names present when this fact was established
    // (src/lib/dm/witness-logic.ts). known_by scopes which PLAYERS may read
    // a fact; this is the other half, scoping which NPCs have an on-screen
    // reason to know it, so a shopkeeper across town cannot cite a secret
    // struck in a cellar. Empty means "not tracked", which is deliberately
    // read as ambient rather than secret: facts recorded before this column
    // existed must not make every NPC abruptly amnesiac.
    ["witnessed_by", `TEXT NOT NULL DEFAULT '[]'`],
  ]);

  addColumns("scene_chunks", [
    // How memorable this span was, 1-5, scored from what the server actually
    // recorded over its seq range (src/lib/dm/importance-logic.ts): deaths,
    // milestones, closed beats, relationship shifts. Feeds recall as a third
    // ranking so a shopping trip stops competing with a character's death on
    // similarity alone. 3 = the neutral default, which is also what rows
    // indexed before this column existed keep.
    ["importance", `INTEGER NOT NULL DEFAULT 3`],
    // Tracked NPC names appearing in this span, so recall can say who was
    // actually there for the moment it returns.
    ["witnesses_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);

  addColumns("rule_chunks", [
    // Comma-separated words that admit this chunk outright when they appear
    // in the turn's query, instead of it competing for a retrieval slot
    // (src/lib/dm/rules-activation-logic.ts). Empty means ordinary retrieval.
    ["trigger_keywords", `TEXT NOT NULL DEFAULT ''`],
    // 'house' for the house-rules text; a lore entry id for the pages of a
    // PDF attached to an entry tagged rules (section 5.3).
    ["source", `TEXT NOT NULL DEFAULT 'house'`],
  ]);

  addColumns("battle_maps", [
    // Cosmetic art drawn under the grid (src/lib/battlemap/backdrop.ts).
    // Nothing mechanical reads it: the terrain string is still the only
    // thing pathfinding, sight and cover consult, and the studio says so.
    // Empty means the map is drawn from its terrain alone, which is what
    // every map made before this column does.
    ["backdrop_path", `TEXT NOT NULL DEFAULT ''`],
    // {offsetX, offsetY, scale, opacity}: how the picture sits over the
    // grid, so an imported image can be pulled into register with the walls.
    ["backdrop_transform_json", `TEXT NOT NULL DEFAULT '{}'`],
  ]);

  addColumns("overworld_maps", [
    // Where the party is standing on the region map, as {"x":n,"y":n}. Empty
    // until a DM places them: locations.is_current has always been the proxy,
    // and it still is, because a party between two places has no location.
    ["party_xy_json", `TEXT NOT NULL DEFAULT ''`],
    // The five dials the terrain was generated under
    // (src/lib/overworld/logic.ts). Empty means the defaults, which is why
    // every map made before this column keeps rerolling the way it did.
    ["params_json", `TEXT NOT NULL DEFAULT ''`],
    // The DM's own notes on the region: what lies beyond the edge, which
    // roads are watched. Never sent to a player.
    ["notes", `TEXT NOT NULL DEFAULT ''`],
    // Roads, rivers and borders as point lists, and the words written over
    // the map (src/lib/overworld/features.ts). World facts, not secrets:
    // every member sees them.
    ["paths_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["labels_json", `TEXT NOT NULL DEFAULT '[]'`],
    // Whose land is whose: the kingdoms and one character per tile
    // (src/lib/overworld/kingdoms.ts, issue 1590). Empty for a map with none.
    ["kingdoms_json", `TEXT NOT NULL DEFAULT ''`],
    // A picture the DM drew or imported, shown in place of the tiles. The
    // tiles stay underneath it and still decide where a place may land.
    ["backdrop_path", `TEXT NOT NULL DEFAULT ''`],
  ]);

  // What belongs to one realm of a campaign that spans several (issue 1352,
  // src/lib/realms/realm-logic.ts). '' is world-wide, which every row made
  // before realms is: a fact, a lore entry, a quest or a calendar event
  // tagged with a realm reaches the GM only while the party is there.
  // A faction's territory is the realms it holds ('[]' for none named).
  // A realm's own world pack, when it is not the campaign's.
  addColumns("lore_entries", [["realm_id", `TEXT NOT NULL DEFAULT ''`]]);
  // What goes first when the storyteller's lore block runs out of room:
  // 1 keep, 0 normal, -1 spare (src/lib/dm/lore-keys-logic.ts).
  addColumns("lore_entries", [["priority", `INTEGER NOT NULL DEFAULT 0`]]);
  addColumns("world_facts", [["realm_id", `TEXT NOT NULL DEFAULT ''`]]);
  addColumns("quests", [["realm_id", `TEXT NOT NULL DEFAULT ''`]]);
  addColumns("calendar_events", [["realm_id", `TEXT NOT NULL DEFAULT ''`]]);
  addColumns("factions", [["realm_ids_json", `TEXT NOT NULL DEFAULT '[]'`]]);
  // Ranks and gods (src/lib/dm/faction-ranks-logic.ts): a faction's kind
  // ('faction', or 'deity' for a god whose standing is each worshipper's
  // own), the ranks its standing earns, and the deeds it holds dear and
  // abhors.
  addColumns("factions", [
    ["kind", `TEXT NOT NULL DEFAULT 'faction'`],
    ["ranks_json", `TEXT NOT NULL DEFAULT '[]'`],
    ["values_json", `TEXT NOT NULL DEFAULT '{}'`],
    // The party has not heard of it yet (src/lib/dm/factions-heard.ts).
    ["hidden", `INTEGER NOT NULL DEFAULT 0`],
  ]);
  addColumns("realms", [["pack_id", `TEXT NOT NULL DEFAULT ''`]]);
  // Every realm's own map mirrors overworld_maps above.
  addColumns("realms", [["kingdoms_json", `TEXT NOT NULL DEFAULT ''`]]);

  // The living world (src/lib/world/place-state-logic.ts): what has happened
  // to a place (held by a faction, besieged, razed, ruined, plagued,
  // abandoned) and the states it had before, each marked heard when the
  // party knows it. '' is a place at peace. On the place's own row, so a
  // turn revert, a chapter rewind and a copy of the campaign carry it.
  addColumns("locations", [
    ["state_json", `TEXT NOT NULL DEFAULT ''`],
    ["state_history_json", `TEXT NOT NULL DEFAULT '[]'`],
  ]);
  // Word around town (src/lib/world/news-logic.ts): a fact the world wrote as
  // news (an arc's rung, an NPC's deed, a faction's move, a place changing
  // hands), which the party hears on arriving somewhere word has reached,
  // and when it heard it. The world's off-screen lines written before this
  // column were news too, and are marked so once.
  const factsHadNews = (db.prepare(`PRAGMA table_info(world_facts)`).all() as Array<{ name: string }>).some((column) => column.name === "news");
  addColumns("world_facts", [
    ["news", `INTEGER NOT NULL DEFAULT 0`],
    ["heard_at", `TEXT NOT NULL DEFAULT ''`],
  ]);
  if (!factsHadNews) {
    db.prepare(
      `UPDATE world_facts SET news = 1
       WHERE source = 'simulation' AND known_by IN ('dm', 'party')
         AND (fact LIKE 'Off-screen, "%' OR fact LIKE 'Off-screen, % achieved what they were working toward:%'
              OR fact LIKE 'Off-screen, % outmaneuvered %' OR fact LIKE '% gained ground toward: %'
              OR fact LIKE '% suffered a setback in: %' OR fact LIKE '% grew stronger as "%')`,
    ).run();
  }
  // What a progress clock does to a place when it fills
  // (src/lib/story/clocks-logic.ts ClockPlaceEffect): '' for nothing.
  addColumns("story_clocks", [["place_effect_json", `TEXT NOT NULL DEFAULT ''`]]);

  addColumns("npcs", [
    // Their own voice for read-aloud (docs/vtt-parity-implementation-plan.md
    // 8.2): { voiceId, speed }. NULL reads in the narrator's voice.
    ["voice_json", `TEXT`],
    // The faction they belong to (docs/vtt-parity-implementation-plan.md
    // section 6); '' for none.
    ["faction_id", `TEXT NOT NULL DEFAULT ''`],
    // The stat block they fight with: a monster reference start_encounter
    // resolves ("veteran", "homebrew:<id>"); '' for none.
    ["stat_block", `TEXT NOT NULL DEFAULT ''`],
    // Other spellings this NPC has been called, e.g. ["Marla", "Captain
    // Marla"] on the row named "Marla Venn" (src/lib/dm/entity-logic.ts).
    // Merging records the variant here instead of rewriting campaign_messages:
    // past narration keeps the words it was written with, and the lexical
    // retriever still matches them because aliases ride along in the
    // searchable text.
    ["aliases_json", `TEXT NOT NULL DEFAULT '[]'`],
    // NPC agency (src/lib/dm/npc-logic.ts): six -3..+3 personality axes
    // (drive/diligence/boldness/warmth/empathy/composure), empty = untracked.
    ["personality_json", `TEXT NOT NULL DEFAULT ''`],
    // {scene?, session?: {text, progress, target}, ambition?}; the session
    // goal advances via background dice at chapter close.
    ["goals_json", `TEXT NOT NULL DEFAULT ''`],
    // Directed NPC-to-NPC edges: [{npcName, score -3..3, note?}].
    ["relations_json", `TEXT NOT NULL DEFAULT '[]'`],
    // SUPERSEDED by the relationships table: the old per-character meter,
    // [{characterId, score -3..3}]. The backfill below folds every row into
    // an approval score; nothing reads or writes this column afterward. The
    // column stays so an older build could still open the database.
    ["bonds_json", `TEXT NOT NULL DEFAULT '[]'`],
    // {ignored, engaged} chapter counters; being ignored cools an NPC.
    ["pressure_json", `TEXT NOT NULL DEFAULT ''`],
    // Link to the story arc's cast entry (ArcNpc id) when name-matched.
    ["arc_cast_id", `TEXT NOT NULL DEFAULT ''`],
    // Rostered out of the prompt after enough quiet chapters
    // (src/lib/dm/npc-archive-logic.ts). Never deleted: naming the NPC
    // restores them, so this is a visibility flag rather than a lifecycle.
    ["archived", `INTEGER NOT NULL DEFAULT 0`],
    // A face, as a /uploads/ path written by /api/upload or rendered by the
    // media queue (src/lib/portrait.ts). A bare path rather than the
    // attachment JSON character sheets use, because an NPC portrait has no
    // filename or type worth keeping: it is only ever shown.
    ["portrait_url", `TEXT NOT NULL DEFAULT ''`],
    // What they do: a role id from the cast editor's picker ("merchant",
    // "cyberpunk-fixer") or free text. Picks the placeholder face before a
    // portrait exists (src/lib/placeholders.ts) and is shown on the cast
    // list; no rule reads it.
    ["role", `TEXT NOT NULL DEFAULT ''`],
    // One of the builder's genders or '' (src/lib/gender.ts): what the voice
    // cast and the speech reader's pronouns read, never their prose.
    ["gender", `TEXT NOT NULL DEFAULT ''`],
    // An SRD race id or '' (src/lib/npc-race.ts): which race's face they
    // draw before a portrait exists. No rule reads it.
    ["race", `TEXT NOT NULL DEFAULT ''`],
    // Who they are drawn to (src/lib/attraction.ts, issue 501): {genders,
    // note}, '' = undecided. The DM's set_npc writes it once.
    ["attraction_json", `TEXT NOT NULL DEFAULT ''`],
    // The lasting AI companion this row is the person behind (#503 Phase
    // 0.1): their personality axes, kept when the sheet is dismissed so a
    // deed still weighs by who they are. '' for every ordinary NPC.
    ["companion_sheet_id", `TEXT NOT NULL DEFAULT ''`],
    // The name their stand-in face was picked from (src/lib/placeholders.ts
    // npcFaceSeed), written when they are first renamed: '' while it is
    // still their name. Kept so a rename never swaps the face the table
    // knows, and so an existing campaign keeps every face it shows today.
    ["face_seed", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("relationships", [
    // NPC advances (src/lib/dm/advance-logic.ts, issue 501), counted in the
    // campaign's AI turns (campaigns.ai_turns): the turn an open window
    // closes, and the turn before which this pair does not roll again.
    // 0 = none.
    ["advance_ready_until", `INTEGER NOT NULL DEFAULT 0`],
    ["advance_cooldown_until", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  addColumns("relationships", [
    // An NPC's act toward this character (src/lib/dm/scheme-logic.ts, issue
    // 501): {motive, shown, started, exposedTo, revealed}, '' = none. A
    // storyteller secret: only the AI and a person running the table read
    // the motive and the true meter (src/lib/dm/viewer.ts).
    ["pretense_json", `TEXT NOT NULL DEFAULT ''`],
  ]);

  // A romantic step asked mid-fight, held for its answer after it (issue
  // 640, src/lib/db/romance-held.ts): {to, note, source, heldAt,
  // releasedAt}, '' = none. On the bond's row, so a rewind restores it with
  // the bond.
  addColumns("relationships", [["held_step_json", `TEXT NOT NULL DEFAULT ''`]]);

  // What wrongs cost a bond and no amends has repaired yet (issue 642,
  // src/lib/dm/amends-logic.ts): an amends gives back at most this. A bond
  // from before it starts owing what its meter sits below neutral, the least
  // its history must have cost it.
  const relationshipsOwed = (db.prepare(`PRAGMA table_info(relationships)`).all() as Array<{ name: string }>).some((column) => column.name === "owed");
  addColumns("relationships", [["owed", `INTEGER NOT NULL DEFAULT 0`]]);
  if (!relationshipsOwed) {
    db.exec(`UPDATE relationships SET owed = MAX(0, -approval)`);
  }

  addColumns("relationships", [
    // A romance's pace (issue 643, src/lib/db/romance-pacing.ts): when its
    // last step was taken, the scenes the other side started, and the one
    // due now. '' = nothing recorded yet.
    ["pacing_json", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("campaigns", [
    // AI turns finished at this table, the clock NPC advances count in
    // (issue 501). Bumped after every successful AI turn, whatever the
    // world-simulation setting says.
    ["ai_turns", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  addColumns("campaigns", [
    // Where the narration of the place the party is in starts (move_party,
    // markSceneStart): what an improvised action may use is what the GM told
    // of this place (src/lib/dm/improvise.ts). 0 reads the whole story.
    ["scene_since_seq", `INTEGER NOT NULL DEFAULT 0`],
  ]);

  addColumns("campaigns", [
    // The campaign's Discord channel (src/lib/db/discord.ts): its webhook
    // address and how the last post went. The address is a password to the
    // channel, so it lives apart from settings_json and game_settings_json,
    // which reach the table, and CAMPAIGN_SELECT never reads it.
    ["discord_json", `TEXT NOT NULL DEFAULT ''`],
  ]);

  addColumns("library_characters", [
    // The workshop this sheet is a pregen for, or empty for a character of
    // the library's own. A pregen is an ordinary library character that a
    // workshop lists and a bundle carries (src/lib/workshop/bundle.ts).
    ["workshop_id", `TEXT NOT NULL DEFAULT ''`],
    // What this library entry is FOR: a character somebody plays, or an ally
    // the DM plays. Both are the same sheet and the same adaptation on the
    // way into a campaign (src/lib/characters/adapt.ts); what differs is
    // which door they come through, so this is a column rather than a table.
    //
    // No CHECK constraint: SQLite cannot add one by ALTER, and every reader
    // goes through normalizeCharacterRole, which treats anything that is not
    // literally 'companion' as a player character. That is also what makes
    // the upgrade safe, since every row written before this column existed
    // is one.
    ["role", `TEXT NOT NULL DEFAULT 'pc'`],
    // Whether the DM offers this pregen to the players of a table made from
    // its workshop (src/lib/db/pregen-offers.ts). 0 keeps it the owner's
    // alone, which is every pregen filed before the toggle existed.
    ["offered_to_table", `INTEGER NOT NULL DEFAULT 0`],
    // The DM's pregen this character is a player's copy of (taken from the
    // hero chooser's offered pregens, or a duplicate of such a copy), or ''
    // for every other character. It keeps one player per pregen per table
    // however the copy is seated again (src/lib/db/pregen-offers.ts).
    ["pregen_origin_id", `TEXT NOT NULL DEFAULT ''`],
    // A pregen the AI DM drafted for its workshop
    // (src/app/api/workshops/[workshopId]/pregens/draft), until the DM
    // edits it: the roster marks it "Drafted by the AI DM". 0 for every
    // other character, and for a draft once edited.
    ["ai_drafted", `INTEGER NOT NULL DEFAULT 0`],
  ]);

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

  // Connected agents (docs/archive/harness-mcp-plan.md 7): a player's own agent
  // session (Claude Code, Codex, any MCP client) acting as that player over
  // /api/mcp. Only the token's hash is kept, the same rule as sessions.
  // scopes_json is the list of tool groups the player ticked.
  db.exec(`
    CREATE TABLE IF NOT EXISTS agent_grants (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      scopes_json TEXT NOT NULL DEFAULT '[]',
      campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      last_used_at TEXT,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_agent_grants_user ON agent_grants(user_id);

    CREATE TABLE IF NOT EXISTS player_webhooks (
      id TEXT PRIMARY KEY,
      grant_id TEXT NOT NULL REFERENCES agent_grants(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL,
      url TEXT NOT NULL,
      secret TEXT NOT NULL,
      authorization_header TEXT,
      extra_headers TEXT,
      lifecycle TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (campaign_id, character_id)
    );
    CREATE TABLE IF NOT EXISTS player_webhook_deliveries (
      id TEXT PRIMARY KEY,
      subscription_id TEXT NOT NULL REFERENCES player_webhooks(id) ON DELETE CASCADE,
      opportunity_id TEXT NOT NULL,
      body TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('pending', 'delivered', 'failed', 'cancelled')),
      attempts INTEGER NOT NULL,
      available_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (subscription_id, opportunity_id)
    );
    CREATE INDEX IF NOT EXISTS idx_player_webhook_due ON player_webhook_deliveries(state, available_at);
    CREATE TABLE IF NOT EXISTS player_webhook_writes (
      subscription_id TEXT NOT NULL REFERENCES player_webhooks(id) ON DELETE CASCADE,
      opportunity_id TEXT NOT NULL,
      tool TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      result TEXT,
      PRIMARY KEY (subscription_id, opportunity_id, tool)
    );
    -- A player webhook or poll link that stopped on its own (issue 654):
    -- its character left the player's seat with no hero to follow, its
    -- player left the table, or its connection expired. Kept apart from
    -- player_webhooks, whose one-per-character rule would block the new
    -- link, so the agent's poll is answered 410 with the reason instead of
    -- a 404 like a mistyped link, and Settings > Connected agents says why.
    -- A link the owner removed, replaced or revoked leaves no notice.
    CREATE TABLE IF NOT EXISTS player_webhook_stops (
      id TEXT PRIMARY KEY,
      grant_id TEXT NOT NULL REFERENCES agent_grants(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL,
      delivery TEXT NOT NULL CHECK (delivery IN ('poll', 'push')),
      poll_token_hash TEXT,
      reason TEXT NOT NULL,
      stopped_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_player_webhook_stops_poll ON player_webhook_stops(poll_token_hash) WHERE poll_token_hash IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_player_webhook_stops_grant ON player_webhook_stops(grant_id, campaign_id);
    -- A connected GM agent's write sent with a requestId (issue 1462): the
    -- answer it got, so a retry after a dropped reply returns that answer
    -- instead of rolling, damaging or narrating twice. result is NULL while
    -- the call runs or when its outcome is unknown. Kept a day
    -- (src/lib/agents/call-receipts.ts).
    CREATE TABLE IF NOT EXISTS agent_call_receipts (
      grant_id TEXT NOT NULL REFERENCES agent_grants(id) ON DELETE CASCADE,
      request_id TEXT NOT NULL,
      tool TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      result TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (grant_id, request_id)
    );
    CREATE INDEX IF NOT EXISTS idx_agent_call_receipts_created ON agent_call_receipts(created_at);

    -- Every call an agent made, from either door: a program narrating a turn
    -- (grant_kind 'turn') or a player's connected session ('connection').
    -- Pruned to the newest 5000 rows.
    CREATE TABLE IF NOT EXISTS agent_activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grant_kind TEXT NOT NULL CHECK (grant_kind IN ('turn','connection')),
      grant_id TEXT NOT NULL,
      user_id TEXT,
      campaign_id TEXT,
      tool TEXT NOT NULL,
      ok INTEGER NOT NULL,
      ms INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_agent_activity_grant ON agent_activity(grant_id, id);

    -- OAuth sign-in for the MCP endpoint (src/lib/agents/oauth.ts): the
    -- apps that registered themselves (RFC 7591), which connection grant
    -- each sign-in made, and the tokens it holds. Only hashes are kept, as
    -- for every other token. A grant revoked in Settings ends its tokens,
    -- since every lookup checks the grant; a grant deleted takes them along.
    CREATE TABLE IF NOT EXISTS agent_oauth_clients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      redirect_uris_json TEXT NOT NULL,
      secret_hash TEXT,
      created_at TEXT NOT NULL,
      last_used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS agent_oauth_grants (
      grant_id TEXT PRIMARY KEY REFERENCES agent_grants(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL REFERENCES agent_oauth_clients(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_agent_oauth_grants_client ON agent_oauth_grants(client_id, user_id);
    CREATE TABLE IF NOT EXISTS agent_oauth_tokens (
      token_hash TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('access','refresh')),
      grant_id TEXT NOT NULL REFERENCES agent_grants(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      -- When a refresh token was traded for a new pair. The row is kept,
      -- not deleted, so the same token shown again is known for a stolen
      -- copy and ends the connection (oauth.ts refreshOAuthTokens).
      spent_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_agent_oauth_tokens_grant ON agent_oauth_tokens(grant_id);

    -- The usage ledger (src/lib/usage/ledger.ts, issue #137): one row per
    -- AI call, counted from what the backend reported. No prompt or
    -- transcript is kept. campaign_id and user_id are plain columns, not
    -- foreign keys: a campaign's history outlives the campaign, and an
    -- erased account's rows are unlinked rather than dropped.
    CREATE TABLE IF NOT EXISTS usage_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      campaign_id TEXT,
      user_id TEXT,
      kind TEXT NOT NULL CHECK (kind IN ('text','image','tts','stt','agent')),
      role TEXT NOT NULL DEFAULT '',
      backend TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      paid INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      units REAL NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_usage_events_campaign ON usage_events(campaign_id, at);
    CREATE INDEX IF NOT EXISTS idx_usage_events_user ON usage_events(user_id, at);

    -- One row per model attempt, for measuring where a turn's time and
    -- tokens go (src/lib/usage/model-calls.ts): what the call was for, what
    -- was planned against what the backend reported, the cache, the
    -- reasoning, the first visible token, how it ended. No prompt or reply
    -- text. A NULL is a figure the backend did not report. Kept 30 days
    -- (src/lib/ops/retention.ts).
    CREATE TABLE IF NOT EXISTS model_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      campaign_id TEXT,
      task TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT '',
      backend TEXT NOT NULL DEFAULT '',
      model TEXT NOT NULL DEFAULT '',
      turn_id TEXT,
      call_index INTEGER,
      window_tokens INTEGER,
      planned_input_tokens INTEGER,
      input_tokens INTEGER,
      cached_input_tokens INTEGER,
      cache_write_tokens INTEGER,
      output_tokens INTEGER,
      reasoning_tokens INTEGER,
      max_output_tokens INTEGER,
      tool_count INTEGER NOT NULL DEFAULT 0,
      tool_tokens INTEGER NOT NULL DEFAULT 0,
      fit_dropped INTEGER NOT NULL DEFAULT 0,
      fit_clipped INTEGER NOT NULL DEFAULT 0,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      first_token_ms INTEGER,
      prompt_ms INTEGER,
      generate_ms INTEGER,
      load_ms INTEGER,
      finish_reason TEXT,
      outcome TEXT NOT NULL DEFAULT 'ok',
      fallback TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_model_calls_at ON model_calls(at);
    CREATE INDEX IF NOT EXISTS idx_model_calls_turn ON model_calls(turn_id);

    -- The correction ledger (issue #460, src/lib/db/turn-ledger.ts): one
    -- row per fix a table made to state an AI turn set, written in the same
    -- transaction as the fix. turn_id has no foreign key, so a rollback's
    -- rows outlive the turns it deleted. No story text: the kind of fix, the
    -- tool, the audit row or message it fixed, who made it, and an optional
    -- reason chip. Kept like dm_turns, with no pruning.
    CREATE TABLE IF NOT EXISTS turn_corrections (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      turn_id TEXT,
      attribution TEXT NOT NULL CHECK (attribution IN ('direct','inferred')),
      kind TEXT NOT NULL,
      audit_id TEXT,
      message_id TEXT,
      tool TEXT,
      reason TEXT,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_turn_corrections_campaign ON turn_corrections(campaign_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_turn_corrections_turn ON turn_corrections(turn_id);

    -- How each AI turn ended (issue #460, src/lib/narrator-quality.ts): the
    -- DM mode, the backend class and model, the call and tool counts, the
    -- tool calls refused, and what the narration guard did. Written where a
    -- turn ends (saveDmTurn on done or failed, the stale-turn sweep), and
    -- written again if a retried turn ends again. Whether a turn was clean
    -- is worked out when a report runs, never stored, so a changed rule
    -- re-scores old turns. turn_id has no foreign key, for the same reason
    -- as above: a rewind marks its rows rolled_back and they stay.
    CREATE TABLE IF NOT EXISTS turn_quality (
      turn_id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      actor TEXT NOT NULL,
      dm_mode TEXT NOT NULL,
      backend_class TEXT,
      backend TEXT,
      model TEXT,
      status TEXT NOT NULL,
      model_calls INTEGER NOT NULL DEFAULT 0,
      tool_calls INTEGER NOT NULL DEFAULT 0,
      refused_invalid INTEGER NOT NULL DEFAULT 0,
      refused_rules INTEGER NOT NULL DEFAULT 0,
      refused_limit INTEGER NOT NULL DEFAULT 0,
      guard TEXT NOT NULL DEFAULT 'none',
      guard_kinds TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER,
      rolled_back INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_turn_quality_campaign ON turn_quality(campaign_id, created_at);

    -- Who a stored picture or document was made for (src/lib/media-access.ts):
    -- the account that uploaded or asked for it and the campaign or workshop
    -- it was made in, so it can be shown before any row names it (a portrait
    -- previewed before the sheet is saved). Plain columns: the file can
    -- outlive both.
    CREATE TABLE IF NOT EXISTS media_files (
      path TEXT PRIMARY KEY,
      user_id TEXT,
      campaign_id TEXT,
      created_at TEXT NOT NULL
    );

    -- The campaigns one account belongs to, asked on every picture it opens.
    CREATE INDEX IF NOT EXISTS idx_campaign_members_user ON campaign_members(user_id);

    -- Where a row of prep came from (src/lib/db/content-origins.ts): the
    -- campaign or workshop it was copied out of and the row it was copied
    -- from, or 'bundle' and the portable key it arrived under. It is what
    -- lets a second import reuse what the first one brought instead of
    -- numbering a duplicate, and a chapter's links find the shared cast a
    -- campaign already holds (#157, #159). kind is the import kind of the
    -- copy (npcs, locations, maps, encounters, lore, tables, notes).
    CREATE TABLE IF NOT EXISTS content_origins (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      row_id TEXT NOT NULL,
      origin_id TEXT NOT NULL,
      origin_row_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, kind, row_id)
    );
    CREATE INDEX IF NOT EXISTS idx_content_origins_origin
      ON content_origins(campaign_id, origin_id, origin_row_id);

    -- Dice a player is owed while building a character, thrown and kept by
    -- the server (src/lib/db/creation-rolls.ts). scope is '' for the
    -- library's ability six, a campaign id for a table with its own reroll
    -- rule, and "<campaign id>:<class>" for a table's rolled starting
    -- wealth. No foreign keys: deleteCampaign and purgeAccount clear the
    -- rows by hand. That module used to make the table on first use, with
    -- this same definition, so a database that has it already is unchanged.
    CREATE TABLE IF NOT EXISTS creation_rolls (
      user_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, kind, scope)
    );

    -- A DM's offered pregen taken by one player at one table
    -- (src/lib/db/pregen-offers.ts): one claim per pregen per campaign. The
    -- pregen is held while a sheet here plays it or a copy of it (a library
    -- character whose pregen_origin_id names it), whatever that sheet's id
    -- has become; sheet_id is the seat the claim last made, which still
    -- counts when the player has since deleted the copy from their library.
    CREATE TABLE IF NOT EXISTS pregen_claims (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      character_id TEXT NOT NULL REFERENCES library_characters(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sheet_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, character_id)
    );

    -- The workshops a table starts from (src/lib/db/campaign-workshops.ts):
    -- written by every import out of a workshop, one that copies nothing
    -- included, so a workshop holding only pregens still offers them here
    -- (src/lib/db/pregen-offers.ts).
    CREATE TABLE IF NOT EXISTS campaign_workshops (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      workshop_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, workshop_id)
    );

    -- What a test table was opened from (src/lib/workshop/test-fight.ts):
    -- the workshop's prepared fight, by its own id (a copy plays at the
    -- table), and the party it was seated with, so "Save as this fight's
    -- set-up" knows where the moment goes and whose it is (issue 685).
    CREATE TABLE IF NOT EXISTS test_fight_runs (
      campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
      template_id TEXT NOT NULL,
      party_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- The last attack against each character, for the reactions that answer
    -- it (src/lib/dm/last-hit.ts). No foreign keys: deleteCampaign clears a
    -- table's rows by hand. That module used to make the table on first use,
    -- with this same definition, so a database that has it already is
    -- unchanged.
    CREATE TABLE IF NOT EXISTS last_hits (
      campaign_id TEXT NOT NULL,
      character_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, character_id)
    );

    -- The spells items have paid for and their tools have not yet cast, per
    -- character (src/lib/db/item-cast-credits.ts), so a restart between the
    -- two keeps the cast's free slot and what it owes back. No foreign keys:
    -- deleteCampaign clears a table's rows by hand. Older servers ignore it.
    CREATE TABLE IF NOT EXISTS item_cast_credits (
      character_id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_item_cast_credits_campaign ON item_cast_credits(campaign_id);

    -- The Intelligence, Wisdom and Charisma saves made this turn and who forced
    -- them, for Vigilant Rebuke (src/lib/dm/last-save.ts). One row per
    -- campaign; deleteCampaign clears it by hand.
    CREATE TABLE IF NOT EXISTS last_saves (
      campaign_id TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    -- Each move of the in-world clock a turn made (src/lib/db/clock-moves.ts):
    -- the clock as the move found it and the instant it left, so "Revert this
    -- turn" puts the time back with the sheets (issue #622). Older servers
    -- ignore it, so it needs no schema revision.
    CREATE TABLE IF NOT EXISTS clock_moves (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      turn_id TEXT NOT NULL,
      before_json TEXT NOT NULL,
      after_instant INTEGER NOT NULL,
      -- Its place in the campaign's log, beside the sheet changes.
      seq INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      reverted_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_clock_moves_turn ON clock_moves(campaign_id, turn_id);

    -- A test table's dice script (issue 685, src/lib/db/dice-scripts.ts):
    -- its seed and how far the seed's sequence has got, the faces still
    -- forced, and the ones spent. Only a test table (kind 'playtest') is
    -- given a row. Older servers ignore it, so it needs no schema revision.
    CREATE TABLE IF NOT EXISTS dice_scripts (
      campaign_id TEXT PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
      seed INTEGER,
      seed_state INTEGER,
      seeded_rolls INTEGER NOT NULL DEFAULT 0,
      queue_json TEXT NOT NULL DEFAULT '[]',
      used_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL
    );
    -- A prepared fight's events, armed on the fight it started, one row each
    -- (src/lib/db/fight-events.ts says why not a field of the encounter).
    -- Older servers ignore it, so it needs no schema revision.
    CREATE TABLE IF NOT EXISTS fight_events (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
      template_name TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      event_json TEXT NOT NULL,
      slots_json TEXT NOT NULL DEFAULT '{}',
      entry_json TEXT NOT NULL DEFAULT 'null',
      fired_at TEXT,
      lines_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_fight_events_encounter ON fight_events(encounter_id, position);

    -- A creature a person took out of a running fight, as if it had never been
    -- fielded, with what its going took away, for the Undo
    -- (src/lib/db/fight-removals.ts). Older servers ignore it, so it needs no
    -- schema revision.
    CREATE TABLE IF NOT EXISTS fight_removals (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      encounter_id TEXT NOT NULL REFERENCES encounters(id) ON DELETE CASCADE,
      enemy_id TEXT NOT NULL,
      name TEXT NOT NULL,
      hidden INTEGER NOT NULL DEFAULT 0,
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (encounter_id, enemy_id)
    );

    -- What a turn changed beyond the sheets and the clock, kept so "Revert
    -- this turn" takes it back with them (issue 685,
    -- src/lib/db/turn-changes.ts): a prepared fight's event that fired, a test
    -- table's dice it spent, a card the GM resolved as played. Older servers
    -- ignore it, so it needs no schema revision.
    CREATE TABLE IF NOT EXISTS turn_changes (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      turn_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      -- Its place in the campaign's log, beside the sheet changes.
      seq INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      reverted_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_turn_changes_turn ON turn_changes(campaign_id, turn_id);

    -- Each fight and board row a turn wrote (an enemy, the fight's order, a
    -- token, the board, an effect, a dropped item), as the turn found it and
    -- as it left it, so "Revert this turn" puts it back and asks first about
    -- one changed again since (issue 685, src/lib/db/turn-rows.ts). A row
    -- the turn made has no "before". Older servers ignore it, so it needs no
    -- schema revision.
    CREATE TABLE IF NOT EXISTS turn_rows (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      turn_id TEXT NOT NULL,
      tbl TEXT NOT NULL,
      row_id TEXT NOT NULL,
      before_json TEXT,
      after_json TEXT,
      sealed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      reverted_at TEXT,
      PRIMARY KEY (turn_id, tbl, row_id)
    );

    -- What "Revert this turn" can still reach is the table's newest turns
    -- (src/lib/db/turn-rows.ts pruneOutOfReach): read by campaign and time.
    CREATE INDEX IF NOT EXISTS idx_turn_rows_campaign ON turn_rows(campaign_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_turn_changes_campaign ON turn_changes(campaign_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_dm_turns_campaign ON dm_turns(campaign_id, created_at);
  `);
  // A database that made the OAuth tokens table before spent refresh tokens
  // were kept for reuse detection.
  addColumns("agent_oauth_tokens", [["spent_at", `TEXT`]]);
  // The sanctuary (src/lib/db/sanctuary.ts): the creatures a player's
  // characters gathered at the table, kept for the player across campaigns.
  // A resident outlives the campaign it came from, so its campaign is a
  // plain column (origin_campaign_id) and never a foreign key; the name also
  // keeps it out of every pass that walks a campaign's rows by campaign_id.
  // Residents and moments come from play and are journaled with the turn
  // that wrote them, so a reverted summon takes its creature back; care and
  // visits are a person's doing (turn-journal.ts OUTSIDE_TABLES). Older
  // servers ignore all four, so they need no schema revision.
  db.exec(`
    CREATE TABLE IF NOT EXISTS sanctuary_residents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_key TEXT NOT NULL,
      kind TEXT NOT NULL,
      name TEXT NOT NULL,
      form TEXT NOT NULL DEFAULT '',
      creature_type TEXT,
      origin_campaign_id TEXT,
      campaign_title TEXT NOT NULL DEFAULT '',
      character_id TEXT,
      character_name TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (user_id, source_key)
    );

    CREATE TABLE IF NOT EXISTS sanctuary_moments (
      id TEXT PRIMARY KEY,
      resident_id TEXT NOT NULL REFERENCES sanctuary_residents(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      detail TEXT NOT NULL DEFAULT '',
      ref TEXT NOT NULL,
      origin_campaign_id TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (resident_id, kind, ref)
    );

    CREATE TABLE IF NOT EXISTS sanctuary_care (
      resident_id TEXT PRIMARY KEY REFERENCES sanctuary_residents(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      points INTEGER NOT NULL DEFAULT 0,
      day TEXT NOT NULL DEFAULT '',
      today INTEGER NOT NULL DEFAULT 0,
      favorite INTEGER NOT NULL DEFAULT 0,
      released INTEGER NOT NULL DEFAULT 0,
      portrait_url TEXT,
      last_visit_at TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sanctuary_visits (
      id TEXT PRIMARY KEY,
      resident_id TEXT NOT NULL REFERENCES sanctuary_residents(id) ON DELETE CASCADE,
      visitor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      day TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (resident_id, visitor_user_id, day)
    );

    CREATE INDEX IF NOT EXISTS idx_sanctuary_residents_user ON sanctuary_residents(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_sanctuary_residents_character ON sanctuary_residents(character_id);
    CREATE INDEX IF NOT EXISTS idx_sanctuary_moments_resident ON sanctuary_moments(resident_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_sanctuary_visits_resident ON sanctuary_visits(resident_id, created_at);
  `);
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
}

// Widens battle_tokens.kind to accept the DM's own board furniture.
//
// Foreign keys are off across the swap because DROP TABLE with them on
// enforces the table's own references while it goes, and the table is being
// replaced by an identical one a statement later. Nothing points AT
// battle_tokens, so no cascade is being suppressed here. The pragma is a
// no-op inside a transaction, which is why the copy is not wrapped in one;
// the guard above makes a half-finished run safe to repeat instead.
// Widens homebrew_entries.kind to take 'hazard', then 'class' (a class
// made in the workshop), then 'option_pool' (a list of options a class
// teaches, src/lib/srd/workshop-pools.ts), then 'enhancement' (a rune or an
// enchantment laid on an owned item, src/lib/homebrew/enhancement-data.ts).
// An older server reads a pool's
// row as a kind it does not list and passes over it. The new table is the stored DDL with the kind list
// widened, so every column the table has gained arrives as it is; detected
// from that DDL, so it runs once and is idempotent if interrupted.
function rebuildHomebrewKinds(db: SqliteDatabase) {
  const ddl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'homebrew_entries'`)
    .get() as { sql: string } | undefined;
  if (!ddl || ddl.sql.includes("'enhancement'")) {
    return;
  }
  const widened = ddl.sql
    .replace(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?"?homebrew_entries"?/i, "CREATE TABLE homebrew_entries_rebuilt")
    .replace("'archetype','monster')", "'archetype','monster','hazard')")
    .replace("'monster','hazard')", "'monster','hazard','class')")
    .replace("'hazard','class')", "'hazard','class','option_pool')")
    .replace("'class','option_pool')", "'class','option_pool','enhancement')");
  if (!widened.includes("'enhancement'")) {
    return;
  }
  db.pragma("foreign_keys = OFF");
  try {
    db.exec(`
      DROP TABLE IF EXISTS homebrew_entries_rebuilt;
      ${widened};
      INSERT INTO homebrew_entries_rebuilt SELECT * FROM homebrew_entries;
      DROP TABLE homebrew_entries;
      ALTER TABLE homebrew_entries_rebuilt RENAME TO homebrew_entries;
    `);
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

// Widens campaign_asks.scope to take 'plan'. As rebuildHomebrewKinds: the
// new table is the stored DDL with the list widened, detected from that DDL,
// so it runs once. In one transaction, so a run cut short leaves the old
// table whole and repeats on the next start. The table's index
// goes with the dropped table, so it is made again here. Nothing points at
// campaign_asks, so no cascade is suppressed while foreign keys are off.
function rebuildAskScopes(db: SqliteDatabase) {
  const ddl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'campaign_asks'`)
    .get() as { sql: string } | undefined;
  if (!ddl || ddl.sql.includes("'plan'")) {
    return;
  }
  const widened = ddl.sql
    .replace(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?"?campaign_asks"?/i, "CREATE TABLE campaign_asks_rebuilt")
    .replace("('story','rules','sheet')", "('story','rules','sheet','plan')");
  if (!widened.includes("'plan'")) {
    return;
  }
  db.pragma("foreign_keys = OFF");
  try {
    db.transaction(() => {
      db.exec(`
        DROP TABLE IF EXISTS campaign_asks_rebuilt;
        ${widened};
        INSERT INTO campaign_asks_rebuilt SELECT * FROM campaign_asks;
        DROP TABLE campaign_asks;
        ALTER TABLE campaign_asks_rebuilt RENAME TO campaign_asks;
        CREATE INDEX IF NOT EXISTS idx_campaign_asks
          ON campaign_asks(campaign_id, created_at);
      `);
    })();
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

function rebuildBattleTokens(db: SqliteDatabase) {
  const ddl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'battle_tokens'`)
    .get() as { sql: string } | undefined;
  if (!ddl || ddl.sql.includes("'prop'")) {
    return;
  }
  db.pragma("foreign_keys = OFF");
  try {
    db.exec(`
      DROP TABLE IF EXISTS battle_tokens_rebuilt;

      CREATE TABLE battle_tokens_rebuilt (
        id TEXT PRIMARY KEY,
        map_id TEXT NOT NULL REFERENCES battle_maps(id) ON DELETE CASCADE,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('pc','enemy','npc','prop')),
        ref_id TEXT NOT NULL,
        name TEXT NOT NULL,
        x INTEGER NOT NULL,
        y INTEGER NOT NULL,
        moved_this_round INTEGER NOT NULL DEFAULT 0,
        light_radius INTEGER NOT NULL DEFAULT 0,
        hidden INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        UNIQUE (map_id, ref_id)
      );

      INSERT INTO battle_tokens_rebuilt
        (id, map_id, campaign_id, kind, ref_id, name, x, y, moved_this_round, light_radius, hidden, updated_at)
      SELECT id, map_id, campaign_id, kind, ref_id, name, x, y, moved_this_round, light_radius, 0, updated_at
      FROM battle_tokens;

      DROP TABLE battle_tokens;
      ALTER TABLE battle_tokens_rebuilt RENAME TO battle_tokens;
    `);
  } finally {
    db.pragma("foreign_keys = ON");
  }
}

// Drops UNIQUE (campaign_id, user_id) from character_sheets.
//
// The new table is made from the stored DDL with that one clause taken out,
// so every column the table has gained since (each ALTER TABLE ADD COLUMN is
// in the stored text) arrives in the same order with the same type and
// default, and the rows are copied whole: no sheet's rules state is read,
// parsed or rewritten. Detected from the DDL, so a second run does nothing.
// The swap is one transaction; a crash inside it leaves the old table as it
// was and the next boot tries again. Nothing points AT character_sheets with
// a foreign key, so turning them off suppresses no cascade.
const SHEET_OWNER_UNIQUE = /,\s*UNIQUE\s*\(\s*campaign_id\s*,\s*user_id\s*\)/i;
const SHEET_TABLE_HEAD = /^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["'`[]?character_sheets["'`\]]?/i;

function rebuildCharacterSheets(db: SqliteDatabase) {
  const ddl = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'character_sheets'`)
    .get() as { sql: string } | undefined;
  if (ddl && SHEET_OWNER_UNIQUE.test(ddl.sql) && SHEET_TABLE_HEAD.test(ddl.sql)) {
    const rebuilt = ddl.sql
      .replace(SHEET_OWNER_UNIQUE, "")
      .replace(SHEET_TABLE_HEAD, "CREATE TABLE character_sheets_rebuilt");
    // Indexes written by hand go with the old table; the constraint's own
    // index has no SQL text and is meant to go.
    const indexes = db
      .prepare(
        `SELECT sql FROM sqlite_master
         WHERE type = 'index' AND tbl_name = 'character_sheets' AND sql IS NOT NULL`,
      )
      .all() as Array<{ sql: string }>;
    db.pragma("foreign_keys = OFF");
    try {
      db.exec("BEGIN");
      try {
        db.exec(`DROP TABLE IF EXISTS character_sheets_rebuilt`);
        db.exec(rebuilt);
        db.exec(`INSERT INTO character_sheets_rebuilt SELECT * FROM character_sheets`);
        const count = (table: string) =>
          (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
        if (count("character_sheets_rebuilt") !== count("character_sheets")) {
          throw new Error("character_sheets rebuild copied a different number of rows");
        }
        db.exec(`DROP TABLE character_sheets`);
        db.exec(`ALTER TABLE character_sheets_rebuilt RENAME TO character_sheets`);
        for (const index of indexes) {
          db.exec(index.sql);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    } finally {
      db.pragma("foreign_keys = ON");
    }
  }
  // What the constraint's index did for lookups by seat, without the rule.
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_character_sheets_member
       ON character_sheets(campaign_id, user_id)`,
  );
}

// Copy each library character's portrait onto linked campaign sheets that
// have none; sheets with their own portrait are left alone.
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
function backfillCompanionCommanders(db: SqliteDatabase) {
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

function backfillSheetPortraits(db: SqliteDatabase) {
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
function backfillNpcMet(db: SqliteDatabase) {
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
function backfillNpcBonds(db: SqliteDatabase) {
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
function backfillLibraryPortraits(db: SqliteDatabase) {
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
function backfillSheetFeatures(db: SqliteDatabase) {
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
      const data = JSON.parse(entry.data_json) as Record<string, unknown>;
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

function backfillSheetResources(db: SqliteDatabase) {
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
      console.log(`[db] added subclass training to ${library} library characters`);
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
    `UPDATE character_sheets SET features_json = ?, resources_json = ?, proficiencies_json = ? WHERE id = ?`,
  );
  const extrasByCampaign = new Map<string, SubclassExtras>();
  const pending: Array<[string, string, string, string]> = [];
  let changed = 0;
  let failed = 0;
  let firstFailure = "";
  const flush = db.transaction((rows: Array<[string, string, string, string]>) => {
    for (const [features, resources, proficiencies, id] of rows) {
      update.run(features, resources, proficiencies, id);
    }
  });
  for (const row of sheets) {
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
      const classes = row.classes_json
        ? (JSON.parse(row.classes_json) as Array<{ id: string; subclass: string; level: number }>)
        : [];
      const multiclass = Array.isArray(classes) && classes.length > 1;
      const rowFeats = row.feats_json ? (JSON.parse(row.feats_json) as string[]) : [];
      const extras = bootSubclassExtras(db, row.campaign_id, extrasByCampaign);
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
      if (nextFeatures !== row.features_json || nextResources !== row.resources_json || nextProficiencies !== row.proficiencies_json) {
        pending.push([nextFeatures, nextResources, nextProficiencies, row.id]);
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
  const update = db.prepare(`UPDATE library_characters SET sheet_json = ? WHERE id = ?`);
  const extrasByUser = new Map<string, SubclassExtras>();
  let changed = 0;
  for (const row of rows) {
    try {
      const sheet = JSON.parse(row.sheet_json) as {
        proficiencies?: Parameters<typeof repairedTraining>[0]["proficiencies"];
        abilities?: Record<string, number>;
        featChoices?: Parameters<typeof repairedTraining>[0]["featChoices"];
        classes?: Array<{ id: string; level: number; subclass?: string }>;
      };
      if (!sheet.proficiencies) {
        continue;
      }
      let extras = extrasByUser.get(row.user_id);
      if (!extras) {
        extras = bootExtrasFor(db, [row.user_id]);
        extrasByUser.set(row.user_id, extras);
      }
      const classes =
        Array.isArray(sheet.classes) && sheet.classes.length > 1
          ? sheet.classes
          : [{ id: row.class, level: row.level, subclass: row.subclass }];
      const training = repairedTraining(
        { proficiencies: sheet.proficiencies, abilities: sheet.abilities, featChoices: keyedFeatChoices(sheet.featChoices) },
        classes,
        extras,
      );
      if (training) {
        update.run(JSON.stringify({ ...sheet, proficiencies: training }), row.id);
        changed += 1;
      }
    } catch {
      // An unreadable row stays as it is.
    }
  }
  return changed;
}

let plaintextWarned = false;

// The database's schema revision, kept in SQLite's user_version header field.
// Bump it with a schema change older code would misread or damage: a table
// rebuilt or dropped, rows moved elsewhere, a column whose meaning changed.
// A table or column older code simply ignores needs no bump. A database
// stamped past this number was written by a newer server, and this one
// refuses to open it rather than run its schema sync over tables it does not
// understand; going back across a bump takes the backup made before it.
// Servers before revision 1 never read the field.
// Revision 2 (0.44.0): campaign_asks is rebuilt to take the "plan" scope. A
// server before it would read a planning ask as an ordinary one and carry
// its answer, which holds the story's secrets, into the follow-up thread of
// an ask the table may be shown.
export const SCHEMA_REVISION = 2;

function schemaRevisionOf(db: SqliteDatabase): number {
  const rows = db.pragma("user_version") as Array<{ user_version?: unknown }>;
  return Number(rows?.[0]?.user_version) || 0;
}

function requireDbKey() {
  const key = serverEnv("DB_ENCRYPTION_KEY");
  if (!key) {
    throw new Error(
      "DB_ENCRYPTION_KEY is not set. Generate one with `openssl rand -hex 32` and add it to .env.server. " +
        "For an existing plaintext database, then run: node scripts/migrate-encrypt-db.mjs",
    );
  }

  return key;
}

// Module-level (not on globalThis) so a dev HMR reload of this file re-runs
// ensureSchema once on the next call, picking up schema edits; in prod it
// runs exactly once per boot. It must NOT run per call: the boot resync
// includes a full character_sheets backfill and table_info sweeps.
let schemaEnsured = false;

// The database whose schema pass is running, for a getDatabase call made
// from inside that pass. The boot resync re-derives every sheet, and the
// rules it runs read through getDatabase themselves (a workshop species' row,
// src/lib/characters/species-rules.ts). The database was not handed out yet,
// so each such read opened the file again and ran the whole pass again
// inside the first, without end: a server holding one character of a
// workshop species never answered after its next resync (issue #1129). Such
// a read is handed the database being opened instead.
let ensuringDb: SqliteDatabase | null = null;

function ensureSchemaOnce(db: SqliteDatabase) {
  ensuringDb = db;
  try {
    ensureSchema(db);
    schemaEnsured = true;
  } finally {
    ensuringDb = null;
  }
}

// Closes the world's database for good in this process: a live restore is
// about to replace the file (src/lib/ops/backup.ts), and the next open must
// be a fresh process that reads the restored one.
export function closeDatabaseForRestore(): void {
  const db = globalThis.__localRoleplayDb;
  globalThis.__localRoleplayDb = undefined;
  schemaEnsured = false;
  try {
    db?.close();
  } catch (error) {
    console.error("[db] closing the database for a restore failed", error);
  }
}

// The database file, for the storage panel's sizes and free-space check.
export function databaseFilePath(): string {
  return dbPath;
}

export function getDatabase() {
  const maintenance = maintenanceState();
  if (maintenance) {
    throw new Error(`The server is in maintenance (${maintenance.reason}); restart it to continue.`);
  }
  if (ensuringDb) {
    return ensuringDb;
  }
  if (globalThis.__localRoleplayDb) {
    if (!schemaEnsured) {
      ensureSchemaOnce(globalThis.__localRoleplayDb);
    }
    installTurnJournal(globalThis.__localRoleplayDb);
    return globalThis.__localRoleplayDb;
  }

  const key = requireDbKey();
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = openDatabase(dbPath);
  // Nothing below may leave this handle open when it throws: the database is
  // only kept once it is ready, so every later call opens the file again,
  // and a start that failed its schema pass held one more handle per request.
  try {
    readyDatabase(db, key);
  } catch (error) {
    try {
      db.close();
    } catch {
      // The reason the open failed is the error worth reporting.
    }
    throw error;
  }
  globalThis.__localRoleplayDb = db;
  return db;
}

function readyDatabase(db: SqliteDatabase, key: string) {
  if (db.encrypted) {
    db.pragma("cipher='chacha20'");
    db.pragma(`key='${key.replaceAll("'", "''")}'`);
  } else if (!plaintextWarned) {
    // Node's built-in SQLite (the engine on hosts without the native
    // module, such as the Android app) has no cipher: the file is plain.
    plaintextWarned = true;
    console.warn(
      `[db] ${db.engine} SQLite engine cannot encrypt; ${dbPath} is stored unencrypted.`,
    );
  }
  let tables = 0;
  try {
    tables = Number(Object.values(db.prepare("SELECT count(*) FROM sqlite_master").get() as object)[0]) || 0;
  } catch {
    throw new Error(
      db.encrypted
        ? `Could not decrypt ${dbPath}: wrong or missing DB_ENCRYPTION_KEY. ` +
            "If this database predates encryption, run: node scripts/migrate-encrypt-db.mjs"
        : `Could not open ${dbPath}: it is encrypted and the ${db.engine} SQLite engine has no cipher. ` +
            "Set ODM_SQLITE_DRIVER=native on a host with the native module.",
    );
  }
  // Checked before anything below writes to the file.
  const revision = schemaRevisionOf(db);
  if (revision > SCHEMA_REVISION) {
    throw new Error(
      `${dbPath} was saved by a newer version of Open Game Master (database revision ${revision}; ` +
        `this version reads up to ${SCHEMA_REVISION}). Update the app or server to open it; nothing in it was changed.`,
    );
  }
  // A new database hands the pages its deletes free back to the disk a
  // little at a time (src/lib/ops/retention.ts). Only possible before the
  // first table; an older file switches when the admin compacts it.
  if (tables === 0) {
    db.pragma("auto_vacuum = INCREMENTAL");
  }
  db.pragma("journal_mode = WAL");
  // Under WAL, NORMAL only fsyncs at checkpoints, so a persisted event no
  // longer waits on the disk. The file cannot corrupt; a power cut can lose
  // the last moment of writes, which the table can live with.
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  ensureSchemaOnce(db);
  // Every write a GM turn makes is kept with the turn (turn-journal.ts).
  installTurnJournal(db);
  if (revision < SCHEMA_REVISION) {
    db.pragma(`user_version = ${SCHEMA_REVISION}`);
  }
}

// A stored JSON column read back: what it held, or the fallback when it is
// empty or does not parse.
export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function nowIso() {
  return new Date().toISOString();
}
