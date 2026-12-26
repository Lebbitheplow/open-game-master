// Schema step 2 (src/lib/db/schema/index.ts): npcs, relationships, facts,
// lore, quests, realms, effects, sessions and friends, as each table was first
// made. A column added since is in one of the later steps.
import type { SqliteDatabase } from "@/lib/db/driver";

export function createStoryTables(db: SqliteDatabase) {
  db.exec(`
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
}
