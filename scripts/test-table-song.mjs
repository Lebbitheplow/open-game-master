// Issue 1683: a table shares the song it is on. The server only said the
// cue, and every device picked a song of it for itself, so four players
// heard four. Now the song is part of what the table hears: a device moves on
// at its song's end and takes the others along, the person running the story
// moves everybody with Next, and a player's own Next is theirs alone.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";
import { standInStoryteller } from "./lib/stand-in-storyteller.mjs";

standInStoryteller();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-table-song-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.chdir(dir);
register("./lib/register-routes.mjs", import.meta.url);
globalThis.__odmEmbedderPromise = Promise.resolve((texts) =>
  Promise.resolve({ tolist: () => texts.map(() => new Array(384).fill(0.1)) }),
);

const { listIsOld, nextTableSong, withTableSongs } = await import("../src/lib/ambience/table-song-logic.ts");
const { normalizeAmbience, setCue } = await import("../src/lib/ambience/logic.ts");
const { AmbiencePlayer, CROSSFADE_MS } = await import("../src/lib/ambience/player.ts");
const { rebuildManifest } = await import("../src/lib/ambience/library.ts");
const { createUser, updateUserSettings } = await import("../src/lib/db/users.ts");
const { mintSession } = await import("../src/lib/auth.ts");
const { getAmbience } = await import("../src/lib/db/ambience.ts");
const { subscribe } = await import("../src/lib/events.ts");
const { handleSetAmbience } = await import("../src/lib/dm/ambience-tools.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
const route = (name) => import(new URL(`../src/app/api/${name}/route.ts`, import.meta.url).href);
const campaignsRoute = await route("campaigns");
const joinRoute = await route("campaigns/join");
const campaignRoute = await route("campaigns/[campaignId]");
const ambienceRoute = await route("campaigns/[campaignId]/ambience");
const songRoute = await route("campaigns/[campaignId]/ambience/song");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// ---- which song ----

const SONGS = { battle: ["/a", "/b", "/c"], tavern: ["/t"] };
const urlsOf = (cueId) => SONGS[cueId] ?? [];
const at = "2026-12-30T10:00:00.000Z";

await test("a cue with several songs has one the whole table is on; a cue with one has nothing to say", () => {
  const state = withTableSongs({ bed: "tavern", music: "battle", held: [], updatedAt: at }, urlsOf);
  assert.deepEqual(Object.keys(state.songs), ["music"]);
  assert.ok(SONGS.battle.includes(state.songs.music.url));
  assert.deepEqual(withTableSongs({ bed: "tavern", music: "battle", held: [], updatedAt: at }, urlsOf), state, "whoever asks is told the same");
  assert.equal("songs" in withTableSongs({ bed: "tavern", music: null, held: [], updatedAt: at }, urlsOf), false);
  const opened = new Set(Array.from({ length: 60 }, (_, n) => withTableSongs({ bed: null, music: "battle", held: [], updatedAt: new Date(n * 61_007).toISOString() }, urlsOf).songs.music.url));
  assert.equal(opened.size, 3, "and over a campaign every one of them opens");
});

await test("a song taken out of the library gives way to one that is there, as a later one", () => {
  const state = { bed: null, music: "battle", held: [], updatedAt: at, songs: { music: { url: "/gone", at: Date.parse(at) + 90_000 } } };
  const song = withTableSongs(state, urlsOf).songs.music;
  assert.ok(SONGS.battle.includes(song.url));
  assert.ok(song.at > state.songs.music.at);
});

await test("the first report of a song's end moves the table, the rest do not", () => {
  const song = { url: "/b", at: 1_000 };
  const next = nextTableSong(song, SONGS.battle, { now: 200_000, after: 1_000 });
  assert.deepEqual(next, { url: "/c", at: 200_000 });
  assert.equal(nextTableSong(next, SONGS.battle, { now: 200_400, after: 1_000 }), null, "a moment behind");
  assert.equal(nextTableSong(next, SONGS.battle, { now: 201_000, after: 200_000 }), null, "no song ends in a second");
  assert.equal(nextTableSong(next, SONGS.battle, { now: 400_000, after: 200_000 }).url, "/a", "and round again");
  assert.deepEqual(nextTableSong(next, SONGS.battle, { now: 200_000, picked: true }), { url: "/a", at: 200_001, picked: true }, "Next need not wait");
  assert.equal(nextTableSong(undefined, SONGS.battle, { now: 1, picked: true }), null);
});

await test("a page whose list is in an older order finds out at the first song's end", () => {
  const was = { url: "a", at: 1_000 };
  assert.equal(listIsOld(was, { url: "b", at: 9_000 }, ["a", "b", "c"]), false);
  assert.equal(listIsOld({ url: "c", at: 1_000 }, { url: "a", at: 9_000 }, ["a", "b", "c"]), false, "round to the first");
  assert.equal(listIsOld(was, { url: "c", at: 9_000 }, ["a", "b", "c"]), true, "an admin moved c up");
  assert.equal(listIsOld(was, was, ["a", "c", "b"]), false, "the list read again asks for no other");
  assert.equal(listIsOld(undefined, { url: "c", at: 9_000 }, ["a", "b", "c"]), false, "a cue that just began");
});

await test("the song is kept while its cue plays and dropped with it", () => {
  const raw = { bed: "tavern", music: "battle", held: [], updatedAt: at, songs: { music: { url: "/b", at: 5 }, bed: { url: 7 } }, repeat: ["music", "drums"] };
  const state = normalizeAmbience(raw);
  assert.deepEqual(state.songs, { music: { url: "/b", at: 5 } }, "what cannot be a song is left out");
  assert.deepEqual(state.repeat, ["music"]);
  assert.deepEqual(setCue(state, "music", "battle", { hold: true }).state.songs, state.songs);
  assert.deepEqual(setCue(state, "bed", "cave").state.songs, state.songs);
  assert.deepEqual(setCue(state, "music", "calm").state.songs, {});
  assert.deepEqual(normalizeAmbience({ bed: "tavern", updatedAt: at }), { bed: "tavern", music: null, held: [], updatedAt: at }, "a state from before is as it was");
});

// ---- the devices ----

const flush = () => new Promise((resolve) => setImmediate(resolve));

function device() {
  let now = 0;
  const made = [];
  const reports = [];
  const create = (url) => {
    const audio = {
      src: url, url, loop: false, volume: 1, currentTime: 0, duration: 60, paused: true, ended: false, preload: "",
      play() { audio.paused = false; return Promise.resolve(); },
      pause() { audio.paused = true; },
      addEventListener() {},
      removeEventListener() {},
    };
    made.push(audio);
    return audio;
  };
  const player = new AmbiencePlayer({ create, release: () => {}, now: () => now, songEnded: (layer, song) => reports.push([layer, song]) });
  player.setLevels({ master: 1 });
  player.setUnlocked(true);
  player.setTracks(SONGS);
  return {
    player,
    made,
    reports,
    song: () => made.at(-1).url,
    async end() {
      now += CROSSFADE_MS;
      player.tick();
      made.at(-1).currentTime = 59.5;
      now += 50;
      player.tick();
      await flush();
    },
  };
}
const on = (url, when, picked) => ({ music: { url, at: when, ...(picked ? { picked: true } : {}) } });

await test("every device opens on the table's song", async () => {
  for (let n = 0; n < 8; n += 1) {
    const one = device();
    one.player.setScene(null, "battle", on("/b", 1));
    assert.equal(one.song(), "/b");
    one.player.dispose();
  }
  const early = device();
  early.player.setTracks({});
  early.player.setScene(null, "battle", on("/c", 1));
  assert.equal(early.made.length, 0);
  early.player.setTracks(SONGS);
  assert.equal(early.song(), "/c", "the table known before the library");
});

await test("a device goes on at its song's end, says so once, and the table's answer changes nothing", async () => {
  const one = device();
  one.player.setScene(null, "battle", on("/b", 1));
  await one.end();
  assert.equal(one.song(), "/c", "no gap to wait out");
  assert.deepEqual(one.reports, [["music", 1]]);
  assert.equal(one.player.snapshot().music.apart, false, "ahead of the table for a moment, not apart from it");
  one.player.setScene(null, "battle", on("/c", 9));
  one.player.followSongs(on("/c", 9));
  assert.equal(one.made.length, 2, "it is there already");
  // The page may still hold the state from before.
  one.player.setScene(null, "battle", on("/b", 1));
  assert.equal(one.made.length, 2, "and an older word does not take it back");
});

await test("the others go along, muted ones included", async () => {
  const one = device();
  one.player.setLevels({ muted: true });
  one.player.setScene(null, "battle", on("/b", 1));
  one.player.setScene(null, "battle", on("/c", 9));
  assert.equal(one.song(), "/c");
  assert.deepEqual(one.reports, []);
  const waiting = device();
  waiting.player.setUnlocked(false);
  waiting.player.setScene(null, "battle", on("/b", 1));
  waiting.player.setScene(null, "battle", on("/a", 9));
  assert.equal(waiting.made.length, 0, "nothing starts before the first tap");
  waiting.player.setUnlocked(true);
  assert.equal(waiting.song(), "/a");
});

await test("a listener's own Next is theirs until their song ends or the table moves", async () => {
  const one = device();
  one.player.setScene(null, "battle", on("/a", 1));
  one.player.skip("music");
  assert.equal(one.song(), "/b");
  assert.equal(one.player.snapshot().music.apart, true);
  await one.end();
  assert.equal(one.song(), "/a", "back with the table");
  assert.deepEqual(one.reports, [], "the table's song did not end");
  assert.equal(one.player.snapshot().music.apart, false);
  one.player.skip("music");
  one.player.setScene(null, "battle", on("/c", 9));
  assert.equal(one.song(), "/c", "or along with it as it moves");
});

await test("a listener's own Repeat outlasts the table's next song, not one that was picked", async () => {
  const one = device();
  one.player.setRepeat("music", true);
  one.player.setScene(null, "battle", on("/a", 1));
  await one.end();
  assert.equal(one.song(), "/a");
  one.player.setScene(null, "battle", on("/b", 9));
  assert.equal(one.song(), "/a", "the others' song ended; this one comes back");
  assert.equal(one.player.snapshot().music.apart, true);
  assert.deepEqual(one.reports, []);
  one.player.setScene(null, "battle", on("/c", 20, true));
  assert.equal(one.song(), "/c", "Next at the head of the table takes everybody");
  one.player.setScene(null, "battle", on("/a", 30));
  one.player.setRepeat("music", false);
  await one.end();
  assert.equal(one.song(), "/a", "Repeat off: back with the table at the song's end");
});

await test("with the table on repeat its song comes back, for one who had wandered off too", async () => {
  const one = device();
  one.player.setRepeat("music", false, true);
  one.player.setScene(null, "battle", on("/a", 1));
  await one.end();
  assert.equal(one.song(), "/a");
  assert.deepEqual(one.reports, []);
  one.player.skip("music");
  await one.end();
  assert.equal(one.song(), "/a");
});

await test("a change of cue goes by the new cue's song, whatever the clock said", () => {
  const one = device();
  one.player.setTracks({ ...SONGS, calm: ["/x", "/y"] });
  one.player.setScene(null, "battle", on("/a", 50));
  one.player.setScene(null, "calm", on("/y", 7));
  assert.equal(one.song(), "/y");
});

await test("a library that does not have the table's song yet gets it when it does", () => {
  const one = device();
  one.player.setScene(null, "battle", on("/a", 1));
  one.player.setScene(null, "battle", on("/new", 9));
  assert.equal(one.song(), "/a", "nothing it could play");
  one.player.setTracks({ battle: ["/a", "/new"] });
  assert.equal(one.song(), "/new");
});

// ---- the table ----

fs.mkdirSync(path.join(dir, "public", "ambience"), { recursive: true });
for (const file of ["tavern.mp3", "battle.mp3", "battle-2.mp3", "battle-3.mp3", "calm.mp3", "calm-2.mp3"]) {
  fs.writeFileSync(path.join(dir, "public", "ambience", file), file);
}
rebuildManifest();
const lead = createUser("lead", "x", { isAdmin: true });
const player = createUser("player", "x");
const stranger = createUser("stranger", "x");
const as = (user) => (globalThis.__odmTestToken = mintSession(user.id).token);
async function call(mod, method, body, params = {}) {
  const request = new Request("http://test/", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const response = await mod[method](request, { params: Promise.resolve(params) });
  return { status: response.status, json: await response.json() };
}
as(lead);
const created = await call(campaignsRoute, "POST", { title: "Table", gameSettings: { ambienceEnabled: true } });
const campaignId = created.json.campaign.id;
as(player);
assert.ok((await call(joinRoute, "POST", { inviteCode: created.json.campaign.inviteCode })).status < 300);
const steer = (body) => call(ambienceRoute, "POST", body, { campaignId });
const ended = (body) => call(songRoute, "POST", body, { campaignId });
const heard = async (user) => {
  as(user);
  return (await call(campaignRoute, "GET", undefined, { campaignId })).json.ambience;
};
const events = [];
const decoder = new TextDecoder();
subscribe(campaignId, (chunk) => events.push(typeof chunk === "string" ? chunk : decoder.decode(chunk)), player.id);
// As if the song had been playing for a while.
const realNow = Date.now;
let ahead = 0;
Date.now = () => realNow() + ahead;

await test("every seat that loads the table is told the same song", async () => {
  as(lead);
  assert.equal((await steer({ music: "battle", bed: "tavern" })).status, 200);
  const first = await heard(lead);
  assert.ok(first.songs.music.url.startsWith("/ambience/battle"));
  assert.equal(first.songs.bed, undefined);
  assert.deepEqual(await heard(player), first);
});

await test("Next and Repeat for the table belong to whoever runs the story", async () => {
  const before = await heard(player);
  assert.equal((await steer({ next: "music" })).status, 403);
  assert.equal((await steer({ repeat: { layer: "music", on: true } })).status, 403);
  assert.deepEqual(await heard(player), before);
  as(lead);
  const { status, json } = await steer({ next: "music" });
  assert.equal(status, 200);
  assert.notEqual(json.ambience.songs.music.url, before.songs.music.url);
  assert.equal(json.ambience.songs.music.picked, true);
  assert.deepEqual(await heard(player), json.ambience);
  assert.ok(events.some((event) => event.includes("ambience_changed") && event.includes(json.ambience.songs.music.url)), "and the open pages hear of it");
  as(lead);
  assert.equal((await steer({ next: "drums" })).status, 400);
});

await test("any member's device takes the table on at the song's end, once", async () => {
  const before = (await heard(player)).songs.music;
  assert.equal((await ended({ layer: "music", after: before.at })).json.ambience.songs.music.at, before.at, "too soon to have ended");
  ahead += 180_000;
  const moved = (await ended({ layer: "music", after: before.at })).json.ambience.songs.music;
  assert.notEqual(moved.url, before.url);
  assert.equal(moved.picked, undefined);
  as(lead);
  const second = (await ended({ layer: "music", after: before.at })).json.ambience.songs.music;
  assert.deepEqual(second, moved, "the lead's device a moment later is told where the table is");
  assert.ok(events.some((event) => event.includes("ambience_song") && event.includes(moved.url)));
  as(stranger);
  assert.ok((await ended({ layer: "music", after: moved.at })).status >= 400);
  as(player);
  assert.equal((await ended({ layer: "music" })).status, 400);
  assert.deepEqual((await heard(player)).songs.music, moved);
});

await test("the GM naming the cue that plays leaves its song; a new cue brings its own", async () => {
  const before = await heard(lead);
  assert.ok(handleSetAmbience(getCampaignById(campaignId), JSON.stringify({ music: "battle", bed: "none" })).ok);
  assert.deepEqual((await heard(lead)).songs, before.songs);
  assert.ok(handleSetAmbience(getCampaignById(campaignId), JSON.stringify({ music: "calm" })).ok);
  assert.ok((await heard(lead)).songs.music.url.startsWith("/ambience/calm"));
});

await test("Repeat holds the table on its song, and starts from the lead's own", async () => {
  assert.deepEqual((await heard(player)).repeat, []);
  updateUserSettings(player.id, { ambienceMusicRepeat: true });
  assert.deepEqual((await heard(player)).repeat, [], "a player's is their own");
  updateUserSettings(lead.id, { ambienceMusicRepeat: true });
  assert.deepEqual((await heard(player)).repeat, ["music"], "the lead had it on before this was the table's");
  assert.equal("repeat" in getAmbience(campaignId), false, "read, not saved");
  const song = (await heard(player)).songs.music;
  ahead += 180_000;
  assert.deepEqual((await ended({ layer: "music", after: song.at })).json.ambience.songs.music, song);
  as(lead);
  const off = await steer({ repeat: { layer: "music", on: false } });
  assert.deepEqual(off.json.ambience.repeat, []);
  assert.deepEqual((await heard(player)).repeat, [], "from here on what they pressed at this table");
  assert.notEqual((await ended({ layer: "music", after: song.at })).json.ambience.songs.music.url, song.url);
});

await test("a table with its sound off goes nowhere", async () => {
  as(lead);
  const quiet = (await call(campaignsRoute, "POST", { title: "Quiet", gameSettings: { ambienceEnabled: false } })).json.campaign.id;
  assert.equal((await call(ambienceRoute, "POST", { next: "music" }, { campaignId: quiet })).status, 400);
});

Date.now = realNow;
console.log(`table song: ${passed} tests passed`);
process.chdir(os.tmpdir());
removeTempDir(dir);
