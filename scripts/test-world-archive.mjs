// A device world in one file and back (audit C7, src/lib/ops/world-archive.ts):
// the export is a plaintext database with every secret left out plus the
// media, each fingerprinted in a manifest; the import verifies all of it
// before anything is replaced, re-keys the database for this device, gives
// the owner the app's password, and keeps the replaced world aside.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-world-archive-"));
process.env.SQLITE_DB_PATH = path.join(dir, "data", "odm.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.ODM_DEVICE_WORLD = "1";
fs.mkdirSync(path.join(dir, "data"), { recursive: true });
process.chdir(dir);
register("./lib/register-routes.mjs", import.meta.url);

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");
const { hashPassword, mintSession, verifyPassword } = await import("../src/lib/auth.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { openDatabase } = await import("../src/lib/db/driver.ts");
const { leaveMaintenance, maintenanceState } = await import("../src/lib/maintenance.ts");
const { readTarGz, writeTarGz } = await import("../src/lib/ops/tar.ts");
const world = await import("../src/lib/ops/world-archive.ts");
const worlds = await import("../src/lib/worlds/index.ts");
const route = await import("../src/app/api/admin/world/route.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const db = getDatabase();
const settings = { description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" };
const owner = createUser("owner", await hashPassword("first-password"), { isAdmin: true });
const friend = createUser("friend", await hashPassword("friend-password"));
const table = createCampaign(owner.id, { title: "The Hollow Crown", ...settings });
db.prepare(`INSERT INTO campaign_messages (id, campaign_id, seq, author_type, content, created_at) VALUES (?, ?, 1, 'dm', ?, ?)`).run(
  randomUUID(),
  table.id,
  "The secret door creaks open.",
  new Date().toISOString(),
);
db.prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES ('global_config', ?, ?)`).run(
  JSON.stringify({ text: { provider: "custom", customApiKey: "sk-live-123", customModel: "gpt" }, discord: { clientSecret: "shh" } }),
  new Date().toISOString(),
);
db.prepare(`UPDATE users SET settings_json = ? WHERE id = ?`).run(JSON.stringify({ theme: "dark", openaiApiKey: "sk-user" }), friend.id);
db.prepare(`UPDATE campaigns SET discord_json = ? WHERE id = ?`).run(
  JSON.stringify({ webhookUrl: `https://discord.com/api/webhooks/123456789012345678/${"t".repeat(68)}` }),
  table.id,
);
mintSession(friend.id);

const media = (...parts) => path.join(dir, "public", ...parts);
const put = (file, body) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
};
const portrait = `${randomUUID()}.png`;
const message = randomUUID();
put(media("uploads", portrait), randomBytes(3000));
put(media("uploads", portrait.replace(".png", ".w256.webp")), randomBytes(500));
put(media("generated", "1700000000000-scene.png"), randomBytes(4000));
put(media("generated-audio", table.id, `${message}.mp3`), randomBytes(2000));
put(media("generated-audio", "previews", "voice.mp3"), randomBytes(100));
// An installed world pack (data/worlds, the loader's INSTALLED_DIR under this
// cwd): the bundled Saltmarch under another id, so the loader reads it back
// after an import. The registry listing a publisher writes beside the packs
// is not a pack.
const packs = (...parts) => path.join(dir, "data", "worlds", ...parts);
const saltmarch = JSON.parse(fs.readFileSync(new URL("../src/lib/worlds/bundled/saltmarch.json", import.meta.url), "utf8"));
put(packs("hollow_marsh.json"), JSON.stringify({ ...saltmarch, id: "hollow_marsh" }));
put(packs("index.json"), "[]");

const asAdmin = () => (globalThis.__odmTestToken = mintSession(owner.id).token);
const post = async (body) => {
  const response = await route.POST(new Request("http://x/api/admin/world", { method: "POST", body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
};
async function settled() {
  for (;;) {
    const job = (await (await route.GET()).json()).job;
    if (job?.done) return job;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function entries(archive) {
  const found = [];
  for await (const entry of readTarGz(archive)) {
    const chunks = [];
    for await (const chunk of entry.stream) chunks.push(chunk);
    found.push({ name: entry.name, bytes: Buffer.concat(chunks) });
  }
  return found;
}

async function rewrite(source, target, change) {
  await writeTarGz(target, change(await entries(source)));
}

let exported;

await test("only the world's admin, and only in an app's own world, may move it", async () => {
  globalThis.__odmTestToken = mintSession(friend.id).token;
  assert.equal((await route.GET()).status, 403);
  asAdmin();
  process.env.ODM_DEVICE_WORLD = "0";
  assert.equal((await route.GET()).status, 404, "a server keeps its backups instead");
  process.env.ODM_DEVICE_WORLD = "1";
  assert.equal((await route.GET()).status, 200);
});

await test("an export holds the story, the media and the installed world packs, and leaves every secret out", async () => {
  asAdmin();
  const started = await post({ action: "export" });
  assert.equal(started.status, 202);
  const job = await settled();
  assert.equal(job.error, "");
  exported = path.join(world.worldTransferDir(), job.export.name);
  assert.ok(fs.existsSync(exported));
  assert.deepEqual(job.export.counts, { campaigns: 1, users: 2, messages: 1, files: 5 });

  const found = await entries(exported);
  assert.equal(found[0].name, "manifest.json", "the manifest comes first");
  const manifest = JSON.parse(found[0].bytes.toString("utf8"));
  assert.equal(manifest.format, "odm-world");
  assert.equal(manifest.version, 2);
  assert.deepEqual(
    found.slice(1).map((entry) => entry.name).sort(),
    [
      "media/generated-audio/" + table.id + "/" + message + ".mp3",
      "media/generated/1700000000000-scene.png",
      `media/uploads/${portrait}`,
      `media/uploads/${portrait.replace(".png", ".w256.webp")}`,
      "world.sqlite",
      "worlds/hollow_marsh.json",
    ].sort(),
    "the voice preview cache and the registry listing stay behind",
  );
  const sqlite = found.find((entry) => entry.name === "world.sqlite").bytes;
  assert.equal(sqlite.subarray(0, 15).toString("latin1"), "SQLite format 3", "readable on any device");
  const copy = path.join(dir, "inspect.sqlite");
  fs.writeFileSync(copy, sqlite);
  const plain = openDatabase(copy);
  const count = (sql) => Object.values(plain.prepare(sql).get())[0];
  assert.equal(count(`SELECT COUNT(*) FROM sessions`), 0, "no sign-ins travel");
  const config = JSON.parse(plain.prepare(`SELECT value_json FROM app_settings WHERE key = 'global_config'`).get().value_json);
  assert.equal(config.text.customApiKey, "");
  assert.equal(config.text.customModel, "gpt", "settings that are not secrets travel");
  assert.equal(config.discord.clientSecret, "");
  assert.equal(JSON.parse(plain.prepare(`SELECT settings_json FROM users WHERE id = ?`).get(friend.id).settings_json).openaiApiKey, "");
  assert.equal(plain.prepare(`SELECT discord_json FROM campaigns`).get().discord_json, "", "a campaign's Discord webhook does not travel");
  assert.equal(
    plain.prepare(`SELECT content FROM campaign_messages`).get().content,
    "The secret door creaks open.",
    "the story is never scrubbed",
  );
  plain.close();
  assert.ok(db.prepare(`SELECT COUNT(*) AS n FROM sessions`).get().n > 0, "the live world keeps its sign-ins");
});

await test("a tampered or foreign archive is refused before anything is touched", async () => {
  asAdmin();
  const transfer = world.worldTransferDir();
  const tampered = path.join(transfer, "import-tampered.tar.gz");
  await rewrite(exported, tampered, (all) =>
    all.map((entry) => (entry.name.startsWith("media/uploads/") ? { name: entry.name, bytes: randomBytes(entry.bytes.length) } : entry)),
  );
  assert.equal((await post({ action: "check", name: "import-tampered.tar.gz" })).status, 202);
  assert.match((await settled()).error, /damaged/);

  const climbing = path.join(transfer, "import-climb.tar.gz");
  await rewrite(exported, climbing, (all) => {
    const manifest = JSON.parse(all[0].bytes.toString("utf8"));
    manifest.files.push({ name: "media/uploads/../../escape.sh", size: 1, sha256: "0".repeat(64) });
    return [{ name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) }, ...all.slice(1)];
  });
  await post({ action: "check", name: "import-climb.tar.gz" });
  assert.match((await settled()).error, /should not/);
  assert.equal(fs.existsSync(path.join(dir, "escape.sh")), false);

  const listing = path.join(transfer, "import-listing.tar.gz");
  await rewrite(exported, listing, (all) => {
    const manifest = JSON.parse(all[0].bytes.toString("utf8"));
    manifest.files.push({ name: "worlds/index.json", size: 2, sha256: "0".repeat(64) });
    return [{ name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) }, ...all.slice(1)];
  });
  await post({ action: "check", name: "import-listing.tar.gz" });
  assert.match((await settled()).error, /should not/, "the registry listing is not a pack");

  const older = path.join(transfer, "import-older.tar.gz");
  await rewrite(exported, older, (all) => {
    const manifest = JSON.parse(all[0].bytes.toString("utf8"));
    manifest.version = 1;
    manifest.files = manifest.files.filter((file) => !file.name.startsWith("worlds/"));
    return [{ name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) }, ...all.slice(1).filter((entry) => !entry.name.startsWith("worlds/"))];
  });
  await post({ action: "check", name: "import-older.tar.gz" });
  assert.equal((await settled()).error, "", "an archive from before the packs travelled still imports");

  const newer = path.join(transfer, "import-newer.tar.gz");
  await rewrite(exported, newer, (all) => {
    const manifest = JSON.parse(all[0].bytes.toString("utf8"));
    manifest.serverVersion = "99.0.0";
    return [{ name: "manifest.json", bytes: Buffer.from(JSON.stringify(manifest)) }, ...all.slice(1)];
  });
  await post({ action: "check", name: "import-newer.tar.gz" });
  assert.match((await settled()).error, /newer/);

  assert.equal((await post({ action: "check", name: "../odm.sqlite" })).status, 400, "only a staged import name");
  assert.equal((await post({ action: "commit", name: "import-newer.tar.gz", ownerPassword: "x".repeat(32) })).status, 409, "nothing commits unchecked");
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM campaigns`).get().n, 1, "the live world is untouched");
});

await test("an import checks first, then swaps the world in and signs its owner in with the app's password", async () => {
  asAdmin();
  // The world moves on after the export: a new campaign, a lost portrait, a
  // pack removed and another installed.
  createCampaign(owner.id, { title: "After the export", ...settings });
  fs.rmSync(media("uploads", portrait));
  put(media("uploads", "made-later.png"), randomBytes(100));
  fs.rmSync(packs("hollow_marsh.json"));
  put(packs("made_later.json"), JSON.stringify({ ...saltmarch, id: "made_later" }));
  assert.equal(worlds.worldPackSource("hollow_marsh"), null);
  assert.equal(worlds.worldPackSource("made_later"), "installed");

  fs.copyFileSync(exported, path.join(world.worldTransferDir(), "import-back.tar.gz"));
  await post({ action: "check", name: "import-back.tar.gz" });
  const job = await settled();
  assert.equal(job.error, "");
  assert.equal(job.preview.owner, "owner");
  assert.deepEqual(job.preview.counts, { campaigns: 1, users: 2, messages: 1, files: 5 });
  assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM campaigns`).get().n, 2, "a check replaces nothing");
  assert.equal(worlds.worldPackSource("made_later"), "installed", "a check replaces no pack either");

  assert.equal((await post({ action: "commit", name: "import-back.tar.gz", ownerPassword: "short" })).status, 400);
  const secret = randomBytes(24).toString("base64url");
  const committed = await post({ action: "commit", name: "import-back.tar.gz", ownerPassword: secret });
  assert.equal(committed.status, 200);
  assert.deepEqual(committed.body, { owner: "owner", restart: true });
  assert.ok(maintenanceState(), "play stops until the app restarts the server");

  // What the restarted server opens.
  leaveMaintenance();
  const fresh = getDatabase();
  const live = fs.readFileSync(process.env.SQLITE_DB_PATH).subarray(0, 15).toString("latin1");
  if (fresh.encrypted) assert.notEqual(live, "SQLite format 3", "re-keyed for this device");
  assert.deepEqual(
    fresh.prepare(`SELECT title FROM campaigns`).all().map((row) => row.title),
    ["The Hollow Crown"],
  );
  const ownerRow = fresh.prepare(`SELECT password_hash FROM users WHERE username = 'owner'`).get();
  assert.equal(await verifyPassword(secret, ownerRow.password_hash), true, "the app's password signs the owner in");
  assert.equal(
    await verifyPassword("friend-password", fresh.prepare(`SELECT password_hash FROM users WHERE username = 'friend'`).get().password_hash),
    true,
    "friends keep their own passwords",
  );
  assert.equal(fs.existsSync(media("uploads", portrait)), true, "the archive's portrait is back");
  assert.equal(fs.existsSync(media("uploads", "made-later.png")), false);
  const previous = path.join(world.worldTransferDir(), "previous");
  assert.equal(fs.existsSync(path.join(previous, "media", "uploads", "made-later.png")), true, "the replaced world is kept aside");
  assert.equal(fs.existsSync(path.join(previous, "world.sqlite")), true);
  assert.equal(worlds.worldPackSource("hollow_marsh"), "installed", "the archive's pack is back, and the loader knows");
  assert.equal(worlds.worldPackSource("made_later"), null);
  assert.equal(fs.existsSync(path.join(previous, "worlds", "made_later.json")), true, "the replaced world's packs wait beside it");
  assert.equal(fs.existsSync(packs("index.json")), false, "the registry listing went aside with them");
  assert.equal(fs.existsSync(path.join(world.worldTransferDir(), "import-back.tar.gz")), false, "the staged file is gone");
});

await test("an app closed at any point of the swap opens the world it had, whole", async () => {
  asAdmin();
  await post({ action: "export" });
  const packed = (await settled()).export.name;
  fs.copyFileSync(path.join(world.worldTransferDir(), packed), path.join(dir, "kept.tar.gz"));
  createCampaign(owner.id, { title: "Played since", ...settings });
  put(media("uploads", "since.png"), randomBytes(100));
  put(packs("since.json"), JSON.stringify({ ...saltmarch, id: "since" }));
  const titles = () => getDatabase().prepare(`SELECT title FROM campaigns ORDER BY title`).all().map((row) => row.title);

  const real = { rename: fs.promises.rename, cp: fs.promises.cp };
  const crash = async (at, crossing) => {
    const name = `import-crash-${at}-${crossing ? "x" : "s"}.tar.gz`;
    fs.copyFileSync(path.join(dir, "kept.tar.gz"), path.join(world.worldTransferDir(), name));
    await post({ action: "check", name });
    assert.equal((await settled()).error, "");
    let taken = 0;
    let died;
    const dead = new Promise((resolve) => (died = resolve));
    // The app is gone: the call never comes back, and nothing after it runs.
    const never = () => {
      died("closed");
      return new Promise(() => undefined);
    };
    fs.promises.rename = async (from, to) => {
      // Between two file systems a rename is refused, and only the copy beside
      // its place is moved into it.
      if (crossing && !String(from).endsWith(".partial")) throw Object.assign(new Error("another device"), { code: "EXDEV" });
      if (!crossing && (taken += 1) === at) return never();
      return real.rename(from, to);
    };
    fs.promises.cp = async (from, to, options) => {
      if ((taken += 1) !== at) return real.cp(from, to, options);
      fs.writeFileSync(to, "half of it");
      return never();
    };
    const ended = await Promise.race([dead, post({ action: "commit", name, ownerPassword: "p".repeat(32) }).then(() => "done")]);
    Object.assign(fs.promises, real);
    return ended;
  };
  for (const crossing of [false, true]) {
    let at = 1;
    for (; ; at += 1) {
      assert.ok(at < 30, "the swap ends");
      if ((await crash(at, crossing)) === "done") break;
      // The next start (src/instrumentation.ts).
      leaveMaintenance();
      assert.equal(await world.undoUnfinishedSwap(), true, `step ${at}`);
      await world.clearTransferLeftovers();
      worlds.resetWorldPackCache();
      assert.deepEqual(titles(), ["Played since", "The Hollow Crown"], `the world is back after step ${at}`);
      assert.equal(fs.existsSync(media("uploads", "since.png")), true, `its pictures too, after step ${at}`);
      assert.equal(worlds.worldPackSource("since"), "installed", `and its packs, after step ${at}`);
      assert.deepEqual(fs.readdirSync(world.worldTransferDir()), ["previous"]);
      asAdmin();
    }
    assert.ok(at > 5, "every step of the swap was cut short once");
    leaveMaintenance();
    assert.deepEqual(titles(), ["The Hollow Crown"], "a swap left alone goes through");
    assert.equal(await world.undoUnfinishedSwap(), false, "and is never taken back");
    createCampaign(owner.id, { title: "Played since", ...settings });
    put(media("uploads", "since.png"), randomBytes(100));
    put(packs("since.json"), JSON.stringify({ ...saltmarch, id: "since" }));
    asAdmin();
  }
});

await test("discard drops what is staged", async () => {
  asAdmin();
  await post({ action: "export" });
  const job = await settled();
  assert.ok(fs.existsSync(path.join(world.worldTransferDir(), job.export.name)));
  assert.equal((await post({ action: "discard" })).status, 200);
  assert.equal(fs.existsSync(path.join(world.worldTransferDir(), job.export.name)), false);
});

removeTempDir(dir);
console.log(`\n${passed} world archive checks passed.`);
