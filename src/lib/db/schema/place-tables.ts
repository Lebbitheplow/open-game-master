// Schema step 4 (src/lib/db/schema/index.ts): places and their renames, shops,
// PDF imports, workshop history, voice transcripts and uploads, the calendar.
import type { SqliteDatabase } from "@/lib/db/driver";
import { fileSubAreasByName } from "@/lib/db/place-parents-backfill";
import { columnAdder } from "@/lib/db/schema/columns";

export function createPlaceTables(db: SqliteDatabase) {
  const addColumns = columnAdder(db);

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
}
