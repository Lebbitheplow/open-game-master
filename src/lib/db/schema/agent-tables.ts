// Schema step 7 (src/lib/db/schema/index.ts): connected agents and webhooks,
// usage, corrections, dice scripts, the turn journal and the sanctuary.
import type { SqliteDatabase } from "@/lib/db/driver";
import { columnAdder } from "@/lib/db/schema/columns";

export function createAgentTables(db: SqliteDatabase) {
  const addColumns = columnAdder(db);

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
}
