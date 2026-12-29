// The sound panel's route (POST /api/campaigns/[id]/ambience), the library
// endpoint and the admin's sound library status, driven through the real
// route handlers against a throwaway encrypted database and a throwaway
// public/ambience folder.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";
import { standInStoryteller } from "./lib/stand-in-storyteller.mjs";

// An AI-run table through the routes needs a storyteller set up (the routes
// refuse one otherwise, and seat a person when none is named); this one never
// answers.
standInStoryteller();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-sound-panel-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.chdir(dir);

register("./lib/register-routes.mjs", import.meta.url);

globalThis.__odmEmbedderPromise = Promise.resolve((texts) =>
  Promise.resolve({ tolist: () => texts.map(() => new Array(384).fill(0.1)) }),
);

const { createUser } = await import("../src/lib/db/users.ts");
const { mintSession } = await import("../src/lib/auth.ts");
const { getAmbience } = await import("../src/lib/db/ambience.ts");
const { rebuildManifest, readLock, writeLock } = await import("../src/lib/ambience/library.ts");

const route = (name) => import(new URL(`../src/app/api/${name}/route.ts`, import.meta.url).href);
const campaignsRoute = await route("campaigns");
const joinRoute = await route("campaigns/join");
const ambienceRoute = await route("campaigns/[campaignId]/ambience");
const libraryRoute = await route("ambience");
const adminRoute = await route("admin/ambience");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const lead = createUser("lead", "x", { isAdmin: true });
const player = createUser("player", "x");

function as(user) {
  globalThis.__odmTestToken = mintSession(user.id).token;
}

async function call(mod, method, body, params = {}) {
  const request = new Request("http://test/", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await mod[method](request, { params: Promise.resolve(params) });
  return { status: response.status, json: await response.json() };
}

// A library with one take of the tavern and two of the battle, built the
// way the scripts build it: files in the folder, credits in the lock, the
// manifest rebuilt from both.
fs.mkdirSync(path.join(dir, "public", "ambience"), { recursive: true });
for (const file of ["tavern.mp3", "battle.mp3", "battle-2.mp3", "thunder.ogg", "notes.txt"]) {
  fs.writeFileSync(path.join(dir, "public", "ambience", file), "x");
}
writeLock({ "battle-2.mp3": { title: "Battle (take 2)", author: "Made here", license: "Generated", origin: "generated" } });
assert.equal(rebuildManifest(), 3, "three cues playable");
assert.equal(readLock()["battle-2.mp3"].origin, "generated");

as(lead);
const created = await call(campaignsRoute, "POST", { title: "Table", gameSettings: { ambienceEnabled: true, ambienceAuto: true } });
assert.equal(created.status, 201, JSON.stringify(created.json));
const campaignId = created.json.campaign.id;
const inviteCode = created.json.campaign.inviteCode;
as(player);
const joined = await call(joinRoute, "POST", { inviteCode });
assert.ok(joined.status < 300, JSON.stringify(joined.json));

await test("the library endpoint lists every take and counts the layers", async () => {
  as(player);
  const { status, json } = await call(libraryRoute, "GET");
  assert.equal(status, 200);
  assert.deepEqual(
    json.tracks.battle.map((take) => take.url),
    ["/ambience/battle.mp3", "/ambience/battle-2.mp3"],
  );
  assert.equal(json.tracks.battle[1].title, "Battle (take 2)");
  assert.equal(json.tracks.tavern.length, 1);
  assert.equal(json.counts.bed.installed, 1);
  assert.equal(json.counts.music.installed, 1);
  assert.equal(json.counts.music.files, 2);
  assert.equal(json.counts.sting.installed, 1);
  assert.ok(json.counts.bed.total >= 20);
  assert.ok(json.credits.some((credit) => credit.file === "battle-2.mp3" && credit.author === "Made here"));
});

// #1685: a table that swapped its Night for a song heard it under the scene's
// music. The server says which room files are music, by their bytes: the
// manifest and the lock go on naming the recording that was there.
await test("a room file of the table's own is told apart from the shipped recording", async () => {
  as(player);
  const shipped = (file) => fs.readFileSync(new URL(`../public/ambience/${file}`, import.meta.url));
  const put = (file, bytes) => fs.writeFileSync(path.join(dir, "public", "ambience", file), bytes);
  const tunes = async () => {
    const { json } = await call(libraryRoute, "GET");
    return Object.values(json.tracks).flat().filter((take) => take.tune).map((take) => path.basename(take.url)).sort();
  };
  assert.deepEqual(await tunes(), ["tavern.mp3"], "a song under a room's name; music and stings are never marked");
  put("night.opus", shipped("night.opus"));
  put("cave.opus", shipped("cave.opus"));
  put("rain-2.ogg", "x");
  put("rain-3.ogg", "x");
  writeLock({ ...readLock(), "rain-2.ogg": { title: "More rain", origin: "fetched" }, "rain-3.ogg": { title: "A pinned song", origin: "local" } });
  rebuildManifest();
  assert.deepEqual(await tunes(), ["cave.opus", "rain-3.ogg", "tavern.mp3"], "the shipped cave is music, the shipped night an owl, a fetched take room tone");
  put("night.opus", "a song dropped over the owl");
  assert.deepEqual(await tunes(), ["cave.opus", "night.opus", "rain-3.ogg", "tavern.mp3"], "seen without a rescan");
  for (const file of ["night.opus", "cave.opus", "rain-2.ogg", "rain-3.ogg"]) fs.rmSync(path.join(dir, "public", "ambience", file));
  const lock = readLock();
  delete lock["rain-2.ogg"];
  delete lock["rain-3.ogg"];
  writeLock(lock);
  rebuildManifest();
});

await test("the lead of an AI table sets the room and the music from the panel", async () => {
  as(lead);
  const set = await call(ambienceRoute, "POST", { bed: "tavern", music: "battle" }, { campaignId });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.match(set.json.playing, /tavern.*battle/);
  const state = getAmbience(campaignId);
  assert.equal(state.bed, "tavern");
  assert.equal(state.music, "battle");
  assert.deepEqual(state.held, []);
});

await test("a hold pins the layer and a plain pick lets it go", async () => {
  as(lead);
  const held = await call(ambienceRoute, "POST", { bed: "tavern", hold: true }, { campaignId });
  assert.equal(held.status, 200);
  assert.deepEqual(getAmbience(campaignId).held, ["bed"]);
  const loosed = await call(ambienceRoute, "POST", { bed: "tavern", hold: false }, { campaignId });
  assert.equal(loosed.status, 200);
  assert.deepEqual(getAmbience(campaignId).held, []);
  const silenced = await call(ambienceRoute, "POST", { music: "none" }, { campaignId });
  assert.equal(silenced.status, 200);
  assert.equal(getAmbience(campaignId).music, null);
});

await test("a sound plays once and changes nothing", async () => {
  as(lead);
  const before = getAmbience(campaignId);
  const sting = await call(ambienceRoute, "POST", { sting: "thunder" }, { campaignId });
  assert.equal(sting.status, 200, JSON.stringify(sting.json));
  assert.equal(sting.json.played, "Thunderclap");
  assert.deepEqual(getAmbience(campaignId), before);
});

await test("a cue the catalog does not know, or the wrong layer, is refused", async () => {
  as(lead);
  assert.equal((await call(ambienceRoute, "POST", { bed: "polka" }, { campaignId })).status, 400);
  assert.equal((await call(ambienceRoute, "POST", { bed: "battle" }, { campaignId })).status, 400);
  assert.equal((await call(ambienceRoute, "POST", { sting: "tavern" }, { campaignId })).status, 400);
  assert.equal((await call(ambienceRoute, "POST", {}, { campaignId })).status, 400);
  assert.equal(getAmbience(campaignId).bed, "tavern", "nothing moved");
});

await test("a player may not change what the table hears", async () => {
  as(player);
  const refused = await call(ambienceRoute, "POST", { bed: "cave" }, { campaignId });
  assert.equal(refused.status, 403);
  assert.equal(getAmbience(campaignId).bed, "tavern");
});

await test("a table with the sound library off refuses every change", async () => {
  as(lead);
  const quiet = await call(campaignsRoute, "POST", { title: "Quiet", gameSettings: { ambienceEnabled: false } });
  const refused = await call(ambienceRoute, "POST", { bed: "cave" }, { campaignId: quiet.json.campaign.id });
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /switched off/);
});

await test("the admin sees the library's state; a player does not", async () => {
  as(lead);
  const { status, json } = await call(adminRoute, "GET");
  assert.equal(status, 200);
  assert.equal(json.files, 4);
  assert.equal(json.counts.music.files, 2);
  assert.equal(json.status, "idle");
  assert.match(json.packUrl, /ambience-pack\.zip$/);
  // A rescan picks up a file dropped in by hand.
  fs.writeFileSync(path.join(dir, "public", "ambience", "cave.mp3"), "x");
  const rescanned = await call(adminRoute, "POST", { action: "rescan" });
  assert.equal(rescanned.json.counts.bed.installed, 2);
  assert.equal((await call(adminRoute, "POST", { url: "ftp://nowhere/pack.zip" })).status, 400);
  as(player);
  assert.equal((await call(adminRoute, "GET")).status, 403);
});

await test("the admin installs a pack from a URL and the library grows", async () => {
  const { buildPack } = await import("../src/lib/ambience/pack.ts");
  const http = await import("node:http");
  const zip = await buildPack([
    { file: "dread.mp3", data: Buffer.from("dread-take"), credit: { title: "Dread (take 1)", author: "Made elsewhere", license: "Generated", origin: "generated" } },
    { file: "tavern.mp3", data: Buffer.from("pack-tavern"), credit: { title: "Tavern from the pack", origin: "generated" } },
  ]);
  const server = http.createServer((request, response) => {
    if (request.url === "/pack.zip") {
      response.writeHead(200, { "content-type": "application/zip", "content-length": zip.length });
      response.end(zip);
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  try {
    as(lead);
    const started = await call(adminRoute, "POST", { url: `http://127.0.0.1:${port}/pack.zip` });
    assert.equal(started.status, 200, JSON.stringify(started.json));
    let status = started.json;
    for (let i = 0; i < 50 && status.status === "installing"; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      status = (await call(adminRoute, "GET")).json;
    }
    assert.equal(status.status, "ready", JSON.stringify(status));
    assert.deepEqual(status.result, { installed: 1, kept: 1 }, "dread is new, the tavern already here is kept");
    assert.equal(status.counts.music.installed, 2);
    assert.equal(fs.readFileSync(path.join(dir, "public", "ambience", "tavern.mp3"), "utf8"), "x", "the operator's own take stands");
    assert.equal(readLock()["dread.mp3"].origin, "pack");
    const missing = await call(adminRoute, "POST", { url: `http://127.0.0.1:${port}/nope.zip` });
    let failed = missing.json;
    for (let i = 0; i < 50 && failed.status === "installing"; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      failed = (await call(adminRoute, "GET")).json;
    }
    assert.equal(failed.status, "error");
    assert.match(failed.error, /404/);
  } finally {
    server.close();
  }
});

// A release that replaces a shipped recording changes its pin; a lock written
// before still holds the old credit. The file's bytes decide which is true.
await test("a shipped file's pin outweighs an older lock credit, and only for that file", async () => {
  const { default: shipped } = await import("../src/lib/ambience/sources.json", { with: { type: "json" } });
  const repoLibrary = new URL("../public/ambience/", import.meta.url);
  const name = "mine.opus";
  assert.ok(shipped[name]?.sha256, "every pin carries its file's hash");
  const target = path.join(dir, "public", "ambience", name);
  fs.copyFileSync(new URL(name, repoLibrary), target);
  const old = { title: "Mine ambience", author: "Someone earlier", license: "CC BY-SA", source: "https://example.org/old", url: "https://example.org/old.ogg", origin: "fetched" };
  writeLock({ ...readLock(), [name]: old });
  assert.equal(readLock()[name].author, shipped[name].author, "the shipped bytes take the shipped credit");
  fs.writeFileSync(target, "an older take an app kept");
  assert.equal(readLock()[name].author, "Someone earlier", "other bytes keep the lock's credit");
  fs.rmSync(target);
});

console.log(`sound panel: ${passed} tests passed`);
process.chdir(os.tmpdir());
removeTempDir(dir);
