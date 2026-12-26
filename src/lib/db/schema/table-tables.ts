// Schema step 1 (src/lib/db/schema/index.ts): accounts, campaigns, sheets,
// messages, turns, fights and maps, as each table was first made. A column
// added since is in one of the later steps.
import type { SqliteDatabase } from "@/lib/db/driver";

export function createTableTables(db: SqliteDatabase) {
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
      kind TEXT NOT NULL CHECK (kind IN ('spell','feat','item','race','background','archetype','monster','hazard','class','option_pool','enhancement','language')),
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
  `);
}
