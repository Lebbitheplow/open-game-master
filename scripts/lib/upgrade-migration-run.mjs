import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { appearanceFixtures, insert, snapshot } from "./upgrade-migration-fixtures.mjs";

const repo = path.resolve(import.meta.dirname, "../..");
const Native = createRequire(import.meta.url)("better-sqlite3-multiple-ciphers");
const added = {
  "campaign_asks.proposals_json": ["TEXT", 1, "'[]'"],
  "campaign_messages.ritual_outcomes_json": ["TEXT", 0, null],
  "campaign_members.dice_rolls_json": ["TEXT", 0, null],
  "character_sheets.appearance": ["TEXT", 1, "''"],
  "character_sheets.played_by": ["TEXT", 0, null],
  "dm_turns.answered_pending_ids_json": ["TEXT", 1, "'[]'"],
  "dm_turns.asked_roll_ids_json": ["TEXT", 1, "'[]'"],
  "dm_turns.paid_roll_ids_json": ["TEXT", 1, "'[]'"],
  "encounter_enemies.led_by_enemy_id": ["TEXT", 1, "''"],
  "encounter_enemies.revealed": ["INTEGER", 1, "0"],
  "encounter_enemies.rides_enemy_id": ["TEXT", 1, "''"],
  "pending_rolls.parts_json": ["TEXT", 0, null],
  "rolls.parts_json": ["TEXT", 0, null],
};
// Reviewed v0.46.1 additive declarations. Existing values and home maps stay put.
Object.assign(added, {
  "prepared_maps.drop_feet": ["INTEGER", 0, null],
  "battle_maps.drop_feet": ["INTEGER", 0, null],
  "battle_maps.found_json": ["TEXT", 1, "'[]'"],
  "locations.realm_id": ["TEXT", 1, "''"],
  "encounters.turn_key": ["TEXT", 0, null],
  "encounters.turn_since": ["INTEGER", 0, null],
  "lore_entries.realm_id": ["TEXT", 1, "''"],
  "world_facts.realm_id": ["TEXT", 1, "''"],
  "quests.realm_id": ["TEXT", 1, "''"],
  "calendar_events.realm_id": ["TEXT", 1, "''"],
  "factions.realm_ids_json": ["TEXT", 1, "'[]'"],
});
const realmColumns = [
  ["campaign_id", "TEXT", 1, null, 1], ["id", "TEXT", 1, null, 2],
  ["name", "TEXT", 1, null, 0], ["kind", "TEXT", 1, "'realm'", 0],
  ...["parent_id", "climate"].map(name => [name, "TEXT", 1, "''", 0]),
  ["danger", "INTEGER", 1, "100", 0], ["flavor", "TEXT", 1, "''", 0],
  ...["discovered", "seed", "width", "height"].map(name => [name, "INTEGER", 1, "0", 0]),
  ["terrain", "TEXT", 1, "''", 0], ["anchors_json", "TEXT", 1, "'{}'", 0],
  ["pins_json", "TEXT", 1, "'[]'", 0],
  ...["params_json", "party_xy_json", "notes"].map(name => [name, "TEXT", 1, "''", 0]),
  ...["paths_json", "labels_json"].map(name => [name, "TEXT", 1, "'[]'", 0]),
  ["backdrop_path", "TEXT", 1, "''", 0],
  ...["created_at", "updated_at"].map(name => [name, "TEXT", 1, null, 0]),
  ["pack_id", "TEXT", 1, "''", 0],
];
const crossingColumns = [
  ["id", "TEXT", 1, null, 2], ["campaign_id", "TEXT", 1, null, 1],
  ...["kind", "from_realm", "to_realm"].map(name => [name, "TEXT", 1, null, 0]),
  ...["from_place", "to_place"].map(name => [name, "TEXT", 1, "''", 0]),
  ["miles", "REAL", 1, "0", 0], ["requirement", "TEXT", 1, "''", 0],
  ["known", "INTEGER", 1, "0", 0],
  ...["created_at", "updated_at"].map(name => [name, "TEXT", 1, null, 0]),
];
const digest = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

export async function runMigrationRegression() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-upgrade-migration-"));
  const key = randomBytes(32).toString("hex");
  const archive = path.join(root, "v0.38.2");
  const history = [];
  let passed = 0;
  const systemRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT;
  const systemPaths = systemRoot ? [path.join(systemRoot, "System32"), systemRoot] : ["/usr/bin", "/bin"];
  const env = {
    ...(systemRoot ? { SystemRoot: systemRoot, WINDIR: systemRoot } : {}),
    ...(process.env.PATHEXT ? { PATHEXT: process.env.PATHEXT } : {}),
    PATH: [path.dirname(process.execPath), ...systemPaths].join(path.delimiter),
    LANG: "C.UTF-8", HOME: path.join(root, "home"), USERPROFILE: path.join(root, "home"),
    TMPDIR: root, TEMP: root, TMP: root, NODE_ENV: "test", ODM_ENV_FILE: path.join(root, "absent.env"),
    CONTENT_DB_PATH: path.join(root, "absent-content.sqlite"), ODM_SQLITE_DRIVER: "native", DB_ENCRYPTION_KEY: key,
    TTS_PROVIDER: "off", STT_URL: "off", VOICE_ENABLED: "0", ODM_ICE_BROKER_URL: "off", DM_TURN_WARMUP: "0",
  };
  fs.mkdirSync(env.HOME);
  function command(program, args, overrides = {}) {
    const result = spawnSync(program, args, { cwd: root, env: { ...env, ...overrides }, encoding: "utf8", timeout: 45_000, killSignal: "SIGKILL", maxBuffer: 8 * 1024 * 1024 });
    history.push({ command: [program, ...args].map((arg) => arg.replaceAll(root, "<scratch>")).join(" "), exit: result.status, signal: result.signal, expectedFailure: false });
    return { ...result, log: `${result.stdout ?? ""}${result.stderr ?? ""}` };
  }
  function success(result) { assert.equal(result.status, 0, result.error?.message ?? result.log); }
  function check(name, fn) { fn(); passed += 1; console.log(`ok - ${name}`); }
  function boot(tree, file, mode = "server", overrides = {}, expectFailure = false) {
    const output = path.join(root, `snapshot-${history.length}.json`);
    const result = command(process.execPath, [path.join(repo, "scripts/lib/upgrade-migration-boot.mjs"), tree, mode, output], { SQLITE_DB_PATH: file, ...overrides });
    history.at(-1).expectedFailure = expectFailure;
    if (expectFailure) {
      assert.equal(result.status, 1, result.log);
      return result.log;
    }
    success(result);
    return { data: JSON.parse(fs.readFileSync(output, "utf8")), log: result.log };
  }
  function raw(file, callback, suppliedKey = key) {
    const db = new Native(file, { fileMustExist: true });
    try {
      db.pragma("cipher='chacha20'");
      if (suppliedKey !== null) db.pragma(`key='${suppliedKey}'`);
      return callback(db);
    } finally { db.close(); }
  }
  function encryption(file) {
    assert.notEqual(fs.readFileSync(file).subarray(0, 16).toString(), "SQLite format 3\0");
    for (const supplied of [null, randomBytes(32).toString("hex")]) {
      assert.throws(() => raw(file, (db) => db.prepare("SELECT count(*) FROM sqlite_schema").get(), supplied), /not a database|encrypted/i);
    }
    raw(file, (db) => assert.equal(db.pragma("integrity_check", { simple: true }), "ok"));
  }
  function compareSchema(before, after) {
    assert.deepEqual(Object.keys(after.tables).sort(), [...Object.keys(before.tables), "table_departures", "realms", "crossings"].sort(), "only the three reviewed tables are added; no legacy table is dropped");
    assert.deepEqual(after.tables.table_departures.columns.map(({ name, type, notnull, dflt_value, pk }) => [name, type, notnull, dflt_value, pk]), [
      ["campaign_id", "TEXT", 1, null, 1], ["user_id", "TEXT", 1, null, 2],
      ["left_at", "TEXT", 1, null, 0], ["removed_by", "TEXT", 0, null, 0],
      ["may_rejoin", "INTEGER", 1, "1", 0], ["seat_json", "TEXT", 0, null, 0],
    ], "all new departure columns, key fields and defaults are explicit");
    assert.deepEqual(after.tables.table_departures.rows, [], "upgrading never makes an existing player leave");
    for (const [table, columns] of [["realms", realmColumns], ["crossings", crossingColumns]]) {
      assert.deepEqual(after.tables[table].columns.map(({ name, type, notnull, dflt_value, pk }) => [name, type, notnull, dflt_value, pk]), columns, `${table}: explicit columns, keys, defaults`);
      assert.deepEqual(after.tables[table].rows, [], `${table}: no existing world content moved or invented`);
    }
    const actual = {};
    for (const [table, content] of Object.entries(before.tables)) {
      const current = after.tables[table].columns;
      for (const column of content.columns) assert.deepEqual(current.find((item) => item.name === column.name), column, `${table}.${column.name}`);
      for (const column of current.filter((item) => !content.columns.some((old) => old.name === item.name))) {
        actual[`${table}.${column.name}`] = [column.type, column.notnull, column.dflt_value];
      }
    }
    assert.deepEqual(actual, added, "exactly the audited twenty-four declarations, including defaults and nullability");
    const indexes = (data) => data.schema.filter((entry) => entry.type === "index").map(entry => {
      if (entry.name !== "idx_campaign_asks") return entry;
      assert.match(entry.sql, /^CREATE INDEX idx_campaign_asks\n\s+ON campaign_asks\(campaign_id, created_at\)$/,
        "the rebuilt ask index retains exactly its original table and columns");
      return { ...entry, sql: "CREATE INDEX idx_campaign_asks ON campaign_asks(campaign_id, created_at)" };
    });
    assert.deepEqual(indexes(after), indexes(before), "all legacy indexes preserved");
    assert.equal(before.revision, 1);
    assert.equal(after.revision, 2);
    const asks = after.schema.find(entry => entry.type === "table" && entry.name === "campaign_asks");
    assert.match(asks.sql, /'story','rules','sheet','plan'/, "the rebuilt scope constraint adds plan");
    assert.ok(after.tables.campaign_asks.rows.every(row => row.proposals_json === "[]"), "legacy asks have no proposals invented");
  }
  function comparePayload(before, after) {
    const derived = new Set(["features_json", "resources_json", "proficiencies_json"]);
    for (const [table, content] of Object.entries(before.tables)) {
      const columns = content.columns.map((column) => column.name).filter((name) =>
        !(table === "dm_turns" && name === "roll_ids_json") && !(table === "character_sheets" && derived.has(name)));
      const select = (row) => Object.fromEntries(columns.map((name) => [name, row[name]]));
      const rows = table === "app_settings" ? after.tables[table].rows.filter((row) => content.rows.some((old) => old.key === row.key)) : after.tables[table].rows;
      assert.deepEqual(rows.map(select), content.rows.map(select), `preserved ${table} payload`);
    }
    const hero = after.tables.character_sheets.rows[0];
    assert.deepEqual(JSON.parse(hero.resources_json).second_wind, { max: 1, used: 1 });
    assert.deepEqual(JSON.parse(hero.resources_json).action_surge, { max: 1, used: 1 });
    assert.ok(JSON.parse(hero.features_json).some((feature) => feature.name === "Second Wind"));
  }
  function compareBackfill(data, held) {
    const turn = (id) => data.tables.dm_turns.rows.find((row) => row.id === id);
    assert.deepEqual(JSON.parse(turn("open").roll_ids_json), ["roll-answered", "roll-new-b", "roll-new-a"]);
    assert.deepEqual(JSON.parse(turn("open").answered_pending_ids_json), ["plain-answered", ...(held ? ["held-answered", "held-refused", "held-reused-first", "held-reused-second"] : [])]);
    assert.deepEqual(JSON.parse(turn("failed").roll_ids_json), ["roll-failed-answered", "roll-failed-new"]);
    assert.deepEqual(JSON.parse(turn("failed").answered_pending_ids_json), ["failed-answered"]);
    assert.deepEqual(JSON.parse(turn("done").roll_ids_json), ["roll-done-answered"]);
    assert.deepEqual(JSON.parse(turn("done").answered_pending_ids_json), []);
    for (const row of data.tables.dm_turns.rows) {
      assert.equal(row.asked_roll_ids_json, "[]");
      assert.equal(row.paid_roll_ids_json, "[]");
    }
    for (const table of ["rolls", "pending_rolls"]) for (const row of data.tables[table].rows) assert.equal(row.parts_json, null);
    const member = data.tables.campaign_members.rows[0];
    assert.equal(member.dice_rolls_json, null);
    assert.equal(member.use_real_dice, 1);
    assert.equal(member.hold_rolls, 1);
    const enemy = data.tables.encounter_enemies.rows[0];
    assert.equal(enemy.rides_enemy_id, "");
    assert.equal(enemy.led_by_enemy_id, "");
    assert.equal(enemy.revealed, 0);
    assert.equal(data.tables.app_settings.rows.filter((row) => row.key === "held_cards_answered_backfill_done").length, 1);
  }
  function compareAppearance(before, after) {
    assert.ok(!before.tables.character_sheets.columns.some((column) => column.name === "appearance"));
    for (const fixture of appearanceFixtures) {
      const old = before.tables.character_sheets.rows.find((row) => row.id === fixture.id);
      const row = after.tables.character_sheets.rows.find((row) => row.id === fixture.id);
      assert.ok(old, `legacy fixture ${fixture.id} exists before migration`);
      assert.equal(row.appearance, fixture.expected, fixture.id);
    }
    assert.equal(after.tables.character_sheets.rows.find((row) => row.id === "hero").appearance, "");
    assert.deepEqual(after.tables.library_characters.rows, before.tables.library_characters.rows, "backfill never edits source library blobs");
  }
  function compareOwners(before, after) {
    assert.ok(!before.tables.character_sheets.columns.some((column) => column.name === "played_by"));
    for (const old of before.tables.character_sheets.rows) {
      const row = after.tables.character_sheets.rows.find((item) => item.id === old.id);
      assert.equal(row.played_by, null, old.id);
      for (const field of ["user_id", "campaign_id", "library_character_id"]) assert.equal(row[field], old[field], `${old.id}.${field}`);
    }
    const membership = (data) => data.tables.campaign_members.rows.map(({ campaign_id, user_id, role }) => ({ campaign_id, user_id, role }));
    assert.deepEqual(membership(after), membership(before));
    assert.deepEqual(after.tables.campaigns.rows, before.tables.campaigns.rows);
  }
  try {
    const fixture = path.join(repo, "scripts/fixtures/migrations/v0.38.2-runtime.tar.gz");
    const manifest = JSON.parse(fs.readFileSync(fixture.replace(".tar.gz", ".json"), "utf8"));
    assert.equal(manifest.sourceCommit, "3ca600b914f70bef95d85b1cd82a52d48d285866");
    assert.equal(digest(fixture), manifest.sha256, "immutable public upstream source fixture");
    console.log(`baseline v0.38.2: ${manifest.sourceCommit}; target ${JSON.parse(fs.readFileSync(path.join(repo, "package.json"))).version}; Node ${process.version}`);
    fs.mkdirSync(archive);
    success(command("tar", ["-xzf", fixture, "-C", archive]));
    for (const [file, expected] of Object.entries(manifest.files)) {
      assert.equal(digest(path.join(archive, file)), expected, `unchanged original source: ${file}`);
    }
    fs.symlinkSync(path.join(repo, "node_modules"), path.join(archive, "node_modules"), "junction");
    const sourceHash = digest(path.join(archive, "src/lib/db/core.ts"));
    const worlds = [];
    for (const held of [false, true]) {
      const file = path.join(root, held ? "held.sqlite" : "plain.sqlite");
      const before = boot(archive, file, held ? "seed-carry" : "seed-no-carry").data;
      const backup = `${file}.pre-upgrade`;
      fs.copyFileSync(file, backup);
      check(`0.38.2 ${held ? "held" : "no-carry"} fixture really encrypted`, () => encryption(file));
      const first = boot(repo, file).data;
      check(`reviewed revision-2 schema: twenty-four columns, three new tables and widened asks (${held ? "held" : "no carry_json"})`, () => compareSchema(before, first));
      check(`legacy payloads and spent counters preserved (${held ? "held" : "plain"})`, () => comparePayload(before, first));
      check(`unfinished, failed and done backfill/defaults (${held ? "held, refused and reused IDs" : "no carry_json"})`, () => compareBackfill(first, held));
      check(`appearance library backfill, empty fallbacks, trimming and 500-character limit (${held ? "held" : "plain"})`, () => compareAppearance(before, first));
      check(`played_by is null and ownership remains unchanged (${held ? "held" : "plain"})`, () => compareOwners(before, first));
      const second = boot(repo, file).data;
      check(`fresh-process reopen is logically idempotent (${held ? "held" : "plain"})`, () => assert.deepEqual(second, first));
      check(`post-upgrade keyed integrity and wrong/no-key rejection (${held ? "held" : "plain"})`, () => encryption(file));
      worlds.push({ held, file, backup, before, first });
    }
    const heldWorld = worlds.find((world) => world.held);
    // Both one-time guards must survive cards arriving after the migration.
    raw(heldWorld.file, (db) => {
      db.exec(`INSERT INTO pending_rolls (id,campaign_id,turn_id,tool_call_id,user_id,character_id,kind,detail,expression,status,roll_id,created_at)
        SELECT 'late-plain',campaign_id,turn_id,'late-call',user_id,character_id,kind,detail,expression,status,roll_id,created_at FROM pending_rolls WHERE id='plain-answered'`);
      db.exec(`INSERT INTO pending_rolls (id,campaign_id,turn_id,tool_call_id,user_id,character_id,kind,detail,expression,status,roll_id,created_at,carry_json)
        SELECT 'late-held',campaign_id,turn_id,tool_call_id,user_id,character_id,kind,detail,expression,status,roll_id,created_at,carry_json FROM pending_rolls WHERE id='held-answered'`);
    });
    const late = boot(repo, heldWorld.file).data;
    check("later landed cards are not retroactively answered on reopen", () => {
      const turn = late.tables.dm_turns.rows.find((row) => row.id === "open");
      assert.deepEqual(JSON.parse(turn.answered_pending_ids_json), ["plain-answered", "held-answered", "held-refused", "held-reused-first", "held-reused-second"]);
      assert.equal(new Set(JSON.parse(turn.roll_ids_json)).size, JSON.parse(turn.roll_ids_json).length);
    });
    check("third boot preserves later cards and markers", () => assert.deepEqual(boot(repo, heldWorld.file).data, late));

    const plainWorld = worlds[0];
    const defaultsFile = path.join(root, "sheet-defaults.sqlite");
    fs.copyFileSync(plainWorld.file, defaultsFile);
    check("new sheets default appearance to empty and played_by to null", () => {
      raw(defaultsFile, (db) => {
        const template = { ...plainWorld.first.tables.character_sheets.rows[0] };
        delete template.appearance;
        delete template.played_by;
        insert(db, "users", { id: "default-owner", username: "default-owner", password_hash: "synthetic-not-a-credential", created_at: template.created_at });
        insert(db, "character_sheets", { ...template, id: "after-upgrade-defaults", user_id: "default-owner", library_character_id: null });
        assert.deepEqual(db.prepare("SELECT appearance, played_by, user_id, library_character_id FROM character_sheets WHERE id = 'after-upgrade-defaults'").get(), {
          appearance: "", played_by: null, user_id: "default-owner", library_character_id: null,
        });
      });
      const reopened = boot(repo, defaultsFile).data.tables.character_sheets.rows.find((row) => row.id === "after-upgrade-defaults");
      assert.equal(reopened.appearance, "");
      assert.equal(reopened.played_by, null);
      assert.equal(reopened.user_id, "default-owner");
    });

    const editedFile = path.join(root, "appearance-reopen.sqlite");
    fs.copyFileSync(plainWorld.file, editedFile);
    const edited = raw(editedFile, (db) => {
      for (const fixture of appearanceFixtures.filter((item) => !item.noLibrary)) {
        const libraryId = `library-${fixture.id}`;
        const sheetJson = JSON.stringify({ features: [], appearance: `Later library look: ${fixture.id} 雪` });
        if (fixture.missingLibrary) {
          const template = plainWorld.first.tables.library_characters.rows[0];
          insert(db, "library_characters", { ...template, id: libraryId, sheet_json: sheetJson });
        } else {
          db.prepare("UPDATE library_characters SET sheet_json = ? WHERE id = ?").run(sheetJson, libraryId);
        }
      }
      db.prepare("UPDATE character_sheets SET appearance = ?, played_by = ? WHERE id = ?")
        .run("Сохранённый облик после обновления 雪", "user", "appearance-valid");
      return snapshot(db);
    });
    const editedReopen = boot(repo, editedFile).data;
    check("appearance backfill stays one-shot after library changes and a campaign edit", () => {
      assert.deepEqual({ schema: editedReopen.schema, tables: editedReopen.tables, revision: editedReopen.revision }, edited);
    });
    check("stored played_by survives reopen without transferring ownership", () => {
      const row = editedReopen.tables.character_sheets.rows.find((item) => item.id === "appearance-valid");
      assert.equal(row.played_by, "user");
      assert.equal(row.user_id, "owner-appearance-valid");
      assert.notEqual(row.user_id, row.played_by);
      assert.equal(row.library_character_id, "library-appearance-valid");
    });

    const downgrade = path.join(root, "downgrade.sqlite");
    fs.copyFileSync(plainWorld.file, downgrade);
    raw(downgrade, db => { db.pragma("wal_checkpoint(TRUNCATE)"); db.pragma("journal_mode=DELETE"); });
    const downgradeHash = digest(downgrade);
    const down = boot(archive, downgrade, "core", {}, true);
    check("old code refuses revision 2 without changing upgraded file bytes", () => {
      assert.match(down, /newer version|revision 2/);
      assert.equal(digest(downgrade), downgradeHash);
    });
    const restored = path.join(root, "restored.sqlite");
    fs.copyFileSync(plainWorld.backup, restored);
    check("backup restore recovers the complete pre-upgrade snapshot before boot", () => {
      assert.equal(digest(restored), digest(plainWorld.backup));
      raw(restored, (db) => assert.deepEqual(snapshot(db), {
        schema: plainWorld.before.schema, tables: plainWorld.before.tables, revision: plainWorld.before.revision,
      }));
    });
    const recovered = boot(archive, restored, "core").data;
    check("pre-upgrade encrypted backup restores original logical payload", () => {
      assert.deepEqual(recovered.tables.campaigns, plainWorld.before.tables.campaigns);
      assert.deepEqual(recovered.tables.dm_turns, plainWorld.before.tables.dm_turns);
      comparePayload(plainWorld.before, recovered);
    });
    check("restored old backup can upgrade again", () => compareBackfill(boot(repo, restored).data, false));
    console.log("rollback across revision 2 requires restoring a pre-upgrade backup with its matching application and key; older code refuses the upgraded database");

    const corrupt = path.join(root, "malformed.sqlite");
    fs.copyFileSync(heldWorld.backup, corrupt);
    raw(corrupt, (db) => db.prepare("UPDATE pending_rolls SET carry_json = '{invalid' WHERE id = 'plain-answered'").run());
    const failure = boot(repo, corrupt, "server", {}, true);
    check("malformed legacy carry aborts the plain-card transaction", () => {
      assert.match(failure, /malformed JSON/);
      raw(corrupt, (db) => {
        assert.ok(!db.prepare("PRAGMA table_info(dm_turns)").all().some((column) => column.name === "answered_pending_ids_json"));
        assert.equal(db.prepare("SELECT roll_ids_json FROM dm_turns WHERE id='open'").get().roll_ids_json, '["roll-answered"]');
        // Earlier ALTERs belong to other operations: the entire boot is not atomic.
        assert.ok(db.prepare("PRAGMA table_info(dm_turns)").all().some((column) => column.name === "asked_roll_ids_json"));
        db.prepare("UPDATE pending_rolls SET carry_json = NULL WHERE id = 'plain-answered'").run();
      });
    });
    check("repairing only the synthetic corrupt value allows retry", () => compareBackfill(boot(repo, corrupt).data, true));

    const heldFault = path.join(root, "held-fault.sqlite");
    fs.copyFileSync(heldWorld.backup, heldFault);
    raw(heldFault, (db) => db.exec(`CREATE TRIGGER fixture_abort_held BEFORE INSERT ON app_settings
      WHEN NEW.key = 'held_cards_answered_backfill_done' BEGIN SELECT RAISE(ABORT, 'fixture held marker failure'); END`));
    const heldFailure = boot(repo, heldFault, "server", {}, true);
    check("held-card marker failure rolls back that filing together", () => {
      assert.match(heldFailure, /fixture held marker failure/);
      raw(heldFault, (db) => {
        assert.equal(db.prepare("SELECT answered_pending_ids_json FROM dm_turns WHERE id='open'").get().answered_pending_ids_json, '["plain-answered"]');
        assert.equal(db.prepare("SELECT count(*) AS n FROM app_settings WHERE key='held_cards_answered_backfill_done'").get().n, 0);
        db.exec("DROP TRIGGER fixture_abort_held");
      });
    });
    check("held-card retry files once after removing synthetic fault", () => compareBackfill(boot(repo, heldFault).data, true));

    const revision = path.join(root, "newer.sqlite");
    fs.copyFileSync(plainWorld.backup, revision);
    raw(revision, (db) => { db.pragma("journal_mode=DELETE"); db.pragma("user_version=3"); });
    const revisionHash = digest(revision);
    const refused = boot(repo, revision, "server", {}, true);
    check("newer revision is refused without changing file bytes", () => {
      assert.match(refused, /newer version|revision 3/);
      assert.equal(digest(revision), revisionHash);
    });
    const missing = path.join(root, "missing-key.sqlite");
    const missingLog = boot(repo, missing, "server", { DB_ENCRYPTION_KEY: "" }, true);
    check("missing key refuses before database creation", () => {
      assert.match(missingLog, /DB_ENCRYPTION_KEY/);
      assert.equal(fs.existsSync(missing), false);
    });
    check("plaintext Node SQLite cannot read the encrypted fixture", () => {
      const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
      const plain = new DatabaseSync(plainWorld.file, { readOnly: true });
      try { assert.throws(() => plain.prepare("SELECT count(*) FROM sqlite_schema").get(), /not a database|encrypted/i); }
      finally { plain.close(); }
    });
    const freshFile = path.join(root, "fresh.sqlite");
    const fresh = boot(repo, freshFile).data;
    check("fresh current database omits retired tables while upgraded world retains them", () => {
      for (const table of ["chats", "messages", "characters"]) {
        assert.equal(fresh.tables[table], undefined);
        assert.equal(plainWorld.first.tables[table].rows.length, 1);
      }
    });
    check("archived old source was never edited", () => assert.equal(digest(path.join(archive, "src/lib/db/core.ts")), sourceHash));
    console.log(`upgrade migration: ${passed} checks passed`);
  } finally {
    console.log(`migration command ledger: ${JSON.stringify(history)}`);
    console.log(`migration command counts: ${JSON.stringify({ total: history.length, exit0: history.filter((entry) => entry.exit === 0).length, expectedExit1: history.filter((entry) => entry.exit === 1 && entry.expectedFailure).length, unexpectedFailures: history.filter((entry) => entry.exit !== 0 && !entry.expectedFailure).length, checksPassed: passed })}`);
    fs.rmSync(root, { recursive: true, force: true });
  }
}
