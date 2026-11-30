import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3-multiple-ciphers";

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "odm-backup-test-"));
const backupDir = path.join(root, "backups");
const restoreDir = path.join(root, "restored");
const key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

// The backup refuses while something listens on the app's port, so the test
// hands it a port nothing listens on. A fixed number in the ephemeral range
// (65534 was) can be given to another suite's server on port 0 while this one
// runs, as a Windows runner did; a port below every system's ephemeral range
// (Linux 32768, Windows and macOS 49152) is never handed out that way.
async function quietPort() {
  for (let tries = 0; tries < 50; tries += 1) {
    const port = 20000 + Math.floor(Math.random() * 12000);
    const free = await new Promise((resolve) => {
      const probe = net.createServer();
      probe.once("error", () => resolve(false));
      probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
    if (free) return String(port);
  }
  throw new Error("no free port below the ephemeral range");
}
const appPort = await quietPort();

try {
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  fs.mkdirSync(path.join(root, "public", "uploads"), { recursive: true });
  fs.mkdirSync(path.join(root, "models"), { recursive: true });
  fs.writeFileSync(path.join(root, ".env.server"), `DB_ENCRYPTION_KEY=${key}\n`);
  fs.writeFileSync(path.join(root, "public", "uploads", "keep.txt"), "asset survives\n");
  fs.writeFileSync(path.join(root, "models", "keep.Modelfile"), "FROM test\n");

  const dbPath = path.join(root, "data", "local-roleplay.sqlite");
  const db = new Database(dbPath);
  db.pragma("cipher='chacha20'");
  db.pragma(`key='${key}'`);
  db.exec(`
    CREATE TABLE campaigns (id TEXT PRIMARY KEY);
    CREATE TABLE users (id TEXT PRIMARY KEY);
    CREATE TABLE campaign_messages (id TEXT PRIMARY KEY);
    INSERT INTO campaigns VALUES ('c1');
    INSERT INTO users VALUES ('u1');
    INSERT INTO campaign_messages VALUES ('m1');
  `);
  db.close();

  const backup = spawnSync(process.execPath, [path.join(repo, "scripts", "odm-backup.mjs"), backupDir], {
    cwd: repo,
    env: { ...process.env, ODM_ROOT: root, PORT: appPort },
    encoding: "utf8",
  });
  assert.equal(backup.status, 0, backup.stderr || backup.stdout);
  const archive = backup.stdout.match(/^backup: (.+?) \(/m)?.[1];
  assert.ok(archive && fs.existsSync(archive), backup.stdout);

  const restore = spawnSync(
    process.execPath,
    [path.join(repo, "scripts", "odm-restore.mjs"), archive, restoreDir],
    { cwd: repo, env: { ...process.env, ODM_ROOT: root, PORT: appPort }, encoding: "utf8" },
  );
  assert.equal(restore.status, 0, restore.stderr || restore.stdout);
  assert.match(restore.stdout, /integrity=ok campaigns=1 users=1 messages=1/);
  assert.equal(fs.readFileSync(path.join(restoreDir, "public", "uploads", "keep.txt"), "utf8"), "asset survives\n");
  assert.equal(fs.readFileSync(path.join(restoreDir, "models", "keep.Modelfile"), "utf8"), "FROM test\n");

  const restoredDb = new Database(path.join(restoreDir, "data", "local-roleplay.sqlite"), { readonly: true });
  restoredDb.pragma("cipher='chacha20'");
  restoredDb.pragma(`key='${key}'`);
  assert.equal(restoredDb.prepare("SELECT COUNT(*) AS n FROM campaigns").get().n, 1);
  restoredDb.close();

  // A live restore over a world that moved on: the archive's state goes in,
  // the newer one is set aside beside it, and the next backup leaves that out.
  fs.writeFileSync(path.join(root, "public", "uploads", "later.txt"), "made after the backup\n");
  const liveRestore = spawnSync(process.execPath, [path.join(repo, "scripts", "odm-restore.mjs"), archive, "--live"], {
    cwd: repo,
    env: { ...process.env, ODM_ROOT: root, PORT: appPort },
    encoding: "utf8",
  });
  assert.equal(liveRestore.status, 0, liveRestore.stderr || liveRestore.stdout);
  assert.ok(!fs.existsSync(path.join(root, "public", "uploads", "later.txt")));
  assert.equal(
    fs.readFileSync(path.join(root, "public", "uploads", ".odm-restore-previous", "later.txt"), "utf8"),
    "made after the backup\n",
  );
  assert.match(liveRestore.stdout, /kept in public\/uploads\/\.odm-restore-previous/);
  const again = spawnSync(process.execPath, [path.join(repo, "scripts", "odm-backup.mjs"), backupDir], {
    cwd: repo,
    env: { ...process.env, ODM_ROOT: root, PORT: appPort },
    encoding: "utf8",
  });
  assert.equal(again.status, 0, again.stderr || again.stdout);
  const againArchive = again.stdout.match(/^backup: (.+?) \(/m)?.[1];
  const againFiles = spawnSync("tar", ["-tzf", againArchive], { encoding: "utf8" }).stdout;
  assert.ok(!againFiles.includes(".odm-restore-"), againFiles);

  // A manifest decides what a live restore replaces, so one that names a path
  // the app does not manage is refused before anything is touched.
  const tampered = path.join(root, "tampered");
  fs.mkdirSync(tampered);
  assert.equal(spawnSync("tar", ["-xzf", archive, "-C", tampered]).status, 0);
  const manifestPath = path.join(tampered, "odm-backup.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const bystander = path.join(root, "bystander");
  fs.mkdirSync(bystander);
  fs.writeFileSync(path.join(bystander, "keep.txt"), "not the backup's to delete\n");
  fs.mkdirSync(path.join(tampered, "bystander"));
  for (const named of ["../bystander", "bystander", "."]) {
    fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, includes: [...manifest.includes, named] }));
    const forged = path.join(root, "forged.tar.gz");
    assert.equal(spawnSync("tar", ["-czf", forged, "-C", tampered, "."]).status, 0);
    const refused = spawnSync(
      process.execPath,
      [path.join(repo, "scripts", "odm-restore.mjs"), forged, "--live"],
      { cwd: repo, env: { ...process.env, ODM_ROOT: root, PORT: appPort }, encoding: "utf8" },
    );
    assert.notEqual(refused.status, 0, `a manifest naming ${named} was restored`);
    assert.match(refused.stderr + refused.stdout, /does not manage/);
    assert.equal(fs.readFileSync(path.join(bystander, "keep.txt"), "utf8"), "not the backup's to delete\n");
  }

  console.log("backup/restore: verified archive round-trip and encrypted DB integrity");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
