// Issue 1683: a song a table drops into the library shows the title its file
// carries, an admin can name it and move it among its cue's takes, and no
// file is renamed for either. The tag reader is driven over bytes built here,
// frame by frame, and the rest through the real routes over a throwaway
// library.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-songs-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.chdir(dir);
register("./lib/register-routes.mjs", import.meta.url);

const { readSongTags } = await import("../src/lib/ambience/song-tags-logic.ts");
const { readLoopPoints } = await import("../src/lib/ambience/loop-points-logic.ts");
const { bySongPlace, normalizeSongBook, withSongName, withSongOrder } = await import("../src/lib/ambience/song-book-logic.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const reader = (bytes) => ({ size: bytes.length, read: (at, length) => bytes.subarray(at, Math.min(bytes.length, at + length)) });
const tags = (bytes, extension) => readSongTags(reader(bytes), extension);

// ---- building files ----

const be32 = (value) => Buffer.from([value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
const le32 = (value) => Buffer.from([value & 255, (value >>> 8) & 255, (value >>> 16) & 255, value >>> 24]);
const safe32 = (value) => Buffer.from([(value >>> 21) & 127, (value >>> 14) & 127, (value >>> 7) & 127, value & 127]);
const text = (encoding, value) => {
  const body = encoding === 1 ? Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(value, "utf16le")]) : encoding === 3 ? Buffer.from(value, "utf8") : Buffer.from(value, "latin1");
  return Buffer.concat([Buffer.from([encoding]), body]);
};
const frame = (major, id, body, flags = 0) =>
  major === 2
    ? Buffer.concat([Buffer.from(id), Buffer.from([body.length >> 16, (body.length >> 8) & 255, body.length & 255]), body])
    : Buffer.concat([Buffer.from(id), major === 4 ? safe32(body.length) : be32(body.length), Buffer.from([0, flags]), body]);
const id3 = (major, frames, { flags = 0, extended = Buffer.alloc(0) } = {}) => {
  const body = Buffer.concat([extended, ...frames, Buffer.alloc(32)]);
  return Buffer.concat([Buffer.from("ID3"), Buffer.from([major, 0, flags]), safe32(body.length), body, Buffer.from([0xff, 0xfb, 0x90, 0x00]), Buffer.alloc(400)]);
};
const unsync = (bytes) => Buffer.from([...bytes].flatMap((byte) => (byte === 0xff ? [byte, 0] : [byte])));
const id3v1 = (title, artist) => {
  const tail = Buffer.alloc(128);
  tail.write("TAG", 0, "latin1");
  tail.write(title, 3, 30, "latin1");
  tail.write(artist, 33, 30, "latin1");
  return Buffer.concat([Buffer.alloc(300), tail]);
};
function ogg(packets) {
  const segments = [];
  for (const packet of packets) {
    for (let left = packet.length; left >= 255; left -= 255) segments.push(255);
    segments.push(packet.length % 255);
  }
  return Buffer.concat([Buffer.from("OggS"), Buffer.alloc(10), le32(7), Buffer.alloc(8), Buffer.from([segments.length, ...segments]), ...packets]);
}
const comments = (head, list) =>
  Buffer.concat([head, le32(4), Buffer.from("test"), le32(list.length), ...list.flatMap((entry) => [le32(Buffer.byteLength(entry)), Buffer.from(entry)])]);
const opus = (...list) => ogg([Buffer.concat([Buffer.from("OpusHead"), Buffer.alloc(11)]), comments(Buffer.from("OpusTags"), list)]);
const vorbis = (...list) => ogg([Buffer.concat([Buffer.from([1]), Buffer.from("vorbis"), Buffer.alloc(23)]), comments(Buffer.concat([Buffer.from([3]), Buffer.from("vorbis")]), list)]);
const chunk = (id, body) => Buffer.concat([Buffer.from(id), le32(body.length), body, Buffer.alloc(body.length % 2)]);
const wav = (...chunks) => {
  const body = Buffer.concat([Buffer.from("WAVE"), ...chunks]);
  return Buffer.concat([Buffer.from("RIFF"), le32(body.length), body]);
};
const box = (name, ...bodies) => {
  const body = Buffer.concat(bodies);
  return Buffer.concat([be32(body.length + 8), Buffer.from(name, "latin1"), body]);
};
const itunes = (name, value) => box(name, box("data", be32(1), be32(0), Buffer.from(value)));

await test("an mp3 says its title in every ID3 version, and past a cover picture", () => {
  const cover = Buffer.alloc(70_000, 0xff);
  assert.deepEqual(tags(id3(3, [frame(3, "APIC", cover), frame(3, "TIT2", text(1, "Clash at Dawn")), frame(3, "TPE1", text(0, "J\u00fcrgen"))]), ".mp3"), { title: "Clash at Dawn", artist: "J\u00fcrgen" });
  assert.deepEqual(tags(id3(4, [frame(4, "TPE1", text(3, "\u4e45\u77f3")), frame(4, "TIT2", text(3, "\u6226\u3044\0Second value"))]), ".mp3"), { title: "\u6226\u3044", artist: "\u4e45\u77f3" });
  assert.deepEqual(tags(id3(2, [frame(2, "TT2", text(0, "Old song"))]), ".mp3"), { title: "Old song", artist: "" });
  const extended = Buffer.concat([be32(6), Buffer.alloc(6)]);
  assert.equal(tags(id3(3, [frame(3, "TIT2", text(0, "Extended"))], { flags: 0x40, extended }), ".mp3").title, "Extended");
  const synced = frame(3, "TIT2", text(1, "Unsynchronised"));
  assert.equal(tags(id3(3, [unsync(synced)], { flags: 0x80 }), ".mp3").title, "Unsynchronised");
  assert.equal(tags(id3(4, [frame(4, "TIT2", Buffer.concat([be32(0), unsync(text(1, "By frame"))]), 0x03)]), ".mp3").title, "By frame");
});

await test("a UTF-16 title is read whichever way round it was written", () => {
  const swapped = Buffer.concat([Buffer.from([1, 0xfe, 0xff]), Buffer.from("\u6226\u3044 Dawn", "utf16le").swap16()]);
  assert.equal(tags(id3(3, [frame(3, "TIT2", swapped)]), ".mp3").title, "\u6226\u3044 Dawn");
  const half = (value) => Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(value, "utf16le").swap16()]);
  const loop = frame(3, "TXXX", Buffer.concat([Buffer.from([1]), half("LOOPSTART"), Buffer.alloc(2), half("88200")]));
  assert.deepEqual(readLoopPoints(reader(id3(3, [loop])), ".mp3"), { start: 2 });
});

// A recorder that was cut off leaves its sound chunk's length at zero. The
// sound was then read as chunks, eight bytes a time: seconds for each file,
// with the whole server waiting.
await test("a WAV cut short while recording is not walked through its silence", () => {
  const bytes = Buffer.concat([wav(chunk("fmt ", Buffer.alloc(16)), chunk("data", Buffer.alloc(0))), Buffer.alloc(400_000)]);
  for (const read of [readSongTags, readLoopPoints]) {
    let reads = 0;
    assert.equal(read({ size: bytes.length, read: (at, length) => ((reads += 1), bytes.subarray(at, at + length)) }, ".wav"), null);
    assert.ok(reads < 20, `${read.name} read ${reads} times`);
  }
});

await test("an mp3 with only the old tag at its end still has a title", () => {
  assert.deepEqual(tags(id3v1("Marching Home", "The Band"), ".mp3"), { title: "Marching Home", artist: "The Band" });
  assert.equal(tags(Buffer.concat([id3(3, [frame(3, "TPE1", text(0, "Nobody"))]), id3v1("From the end", "")]), ".mp3").title, "From the end");
});

await test("Ogg, Opus, WAV and m4a say theirs", () => {
  assert.deepEqual(tags(opus("title=Harbour Lights", "ARTIST=Ana"), ".opus"), { title: "Harbour Lights", artist: "Ana" });
  assert.deepEqual(tags(vorbis("TITLE=  Two\n lines ", "LOOPSTART=5"), ".ogg"), { title: "Two lines", artist: "" });
  const info = chunk("LIST", Buffer.concat([Buffer.from("INFO"), chunk("IART", Buffer.from("Piper\0")), chunk("INAM", Buffer.from("Reel\0"))]));
  assert.deepEqual(tags(wav(chunk("fmt ", Buffer.alloc(16)), chunk("data", Buffer.alloc(33)), info), ".wav"), { title: "Reel", artist: "Piper" });
  const list = box("ilst", itunes("\u00a9ART", "Ensemble"), itunes("\u00a9nam", "Nocturne \u00e9t\u00e9"));
  const file = Buffer.concat([box("ftyp", Buffer.from("M4A ")), box("mdat", Buffer.alloc(500)), box("moov", box("mvhd", Buffer.alloc(20)), box("udta", box("meta", be32(0), box("hdlr", Buffer.alloc(20)), list)))]);
  assert.deepEqual(tags(file, ".m4a"), { title: "Nocturne \u00e9t\u00e9", artist: "Ensemble" });
});

await test("a file with no title, or a broken one, has none and never throws", () => {
  for (const extension of [".mp3", ".ogg", ".opus", ".wav", ".m4a", ".txt"]) {
    for (const bytes of [Buffer.alloc(0), Buffer.from("x"), randomBytes(5000), id3(3, []), opus("ARTIST=only"), wav(chunk("data", Buffer.alloc(9))), box("moov", box("udta"))]) {
      assert.equal(tags(bytes, extension), null, extension);
    }
  }
  const cut = id3(3, [frame(3, "TIT2", text(0, "A long enough title"))]).subarray(0, 24);
  assert.doesNotThrow(() => tags(cut, ".mp3"));
  assert.ok(tags(id3(3, [frame(3, "TIT2", text(0, "a".repeat(900)))]), ".mp3").title.length <= 200);
});

const hash = (letter) => letter.repeat(64);

await test("the book keeps names and places by what the file is", () => {
  let book = withSongName({}, { hash: hash("a"), size: 5 }, "  Mine ");
  assert.equal(book[hash("a")].name, "Mine");
  book = withSongOrder(book, "battle", [{ hash: hash("b"), size: 6 }, { hash: hash("a"), size: 5 }, { hash: hash("b"), size: 6 }]);
  assert.deepEqual([book[hash("b")].places.battle, book[hash("a")].places.battle], [1, 2], "a recording there twice stands where it comes first");
  book = withSongOrder(book, "boss", [{ hash: hash("a"), size: 5 }]);
  assert.deepEqual(book[hash("a")].places, { boss: 1, battle: 2 }, "one song may stand in two cues");
  book = withSongOrder(book, "battle", [{ hash: hash("a"), size: 5 }]);
  assert.equal(book[hash("b")], undefined, "a song with nothing said of it leaves the book");
  assert.equal(withSongName(book, { hash: hash("a"), size: 5 }, "").a, undefined);
  assert.equal(withSongName(book, { hash: hash("a"), size: 5 }, "")[hash("a")].name, undefined, "a cleared name is gone");
  assert.deepEqual(normalizeSongBook({ nonsense: { size: 1, name: "x" }, [hash("c")]: { size: "1", name: "x" }, [hash("d")]: { size: 1, places: { battle: -1 } } }), {});
  assert.deepEqual([{ variant: 1 }, { variant: 9, place: 2 }, { variant: 4 }, { variant: 7, place: 1 }].sort(bySongPlace).map((track) => track.variant), [7, 9, 1, 4], "songs nobody placed come after, by number");
});

// ---- the library and the routes ----

const { createUser } = await import("../src/lib/db/users.ts");
const { mintSession } = await import("../src/lib/auth.ts");
const { installedTracks, readLock, rebuildManifest, writeLock } = await import("../src/lib/ambience/library.ts");
const route = (name) => import(new URL(`../src/app/api/${name}/route.ts`, import.meta.url).href);
const libraryRoute = await route("ambience");
const songsRoute = await route("admin/ambience/songs");

const admin = createUser("admin", "x", { isAdmin: true });
const player = createUser("player", "x");
const as = (user) => (globalThis.__odmTestToken = mintSession(user.id).token);
async function call(mod, method, body) {
  const request = new Request("http://test/", { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const response = await mod[method](request, { params: Promise.resolve({}) });
  return { status: response.status, json: await response.json() };
}
const folder = path.join(dir, "public", "ambience");
fs.mkdirSync(folder, { recursive: true });
const put = (file, bytes) => fs.writeFileSync(path.join(folder, file), bytes);
const song = (title) => id3(3, [frame(3, "TIT2", text(0, title)), frame(3, "TPE1", text(0, "The Table"))]);
const battle = async () => (await call(libraryRoute, "GET")).json.tracks.battle.map((take) => take.title);
const files = async () => (await call(songsRoute, "GET")).json.cues.find((cue) => cue.cueId === "battle").songs.map((row) => row.file);

put("battle.mp3", song("First Blood"));
put("battle-2.mp3", song("Second Wind"));
put("battle-3.mp3", "no tag at all");
put("battle-4.mp3", song("Fourth Wall"));
put("bell.mp3", song("Bell"));
rebuildManifest();
as(admin);

await test("a dropped song shows its own title and artist; one with none, its file", async () => {
  assert.deepEqual(await battle(), ["First Blood", "Second Wind", "battle-3", "Fourth Wall"]);
  const first = installedTracks().find((track) => track.file === "battle.mp3");
  assert.equal(first.author, "The Table");
  assert.equal(first.license, "Declared by the operator");
  assert.equal(installedTracks().find((track) => track.file === "battle-3.mp3").author, "Supplied locally");
});

await test("a link to a song that is away right now leaves the rest of the library alone", async () => {
  const link = path.join(folder, "battle-5.mp3");
  fs.symlinkSync(path.join(dir, "not-mounted", "song.mp3"), link);
  try {
    rebuildManifest();
    assert.deepEqual(await battle(), ["First Blood", "Second Wind", "battle-3", "Fourth Wall"]);
  } finally {
    fs.unlinkSync(link);
    rebuildManifest();
  }
});

await test("a credited file keeps its credit, whatever its tag says", async () => {
  writeLock({ "battle-4.mp3": { title: "Credited", author: "Composer", license: "CC BY", origin: "fetched" } });
  rebuildManifest();
  assert.equal((await battle())[3], "Credited");
});

await test("a song dropped over a shipped recording is named by its own title", async () => {
  const shipped = fs.readFileSync(new URL("../public/ambience/calm.opus", import.meta.url));
  const calm = () => installedTracks().find((track) => track.cueId === "calm");
  put("calm.opus", shipped);
  rebuildManifest();
  const credit = readLock()["calm.opus"];
  assert.equal(calm().title, credit.title);
  // As every lock holds a copy of the shipped credits once it is written.
  writeLock(readLock());
  put("calm.opus", opus("TITLE=Our Own Calm", "ARTIST=Us"));
  rebuildManifest();
  assert.deepEqual([calm().title, calm().author, calm().license], ["Our Own Calm", "Us", "Declared by the operator"]);
  put("calm.opus", opus());
  rebuildManifest();
  assert.equal(calm().author, credit.author, "an older copy with no title keeps the credit it came with");
});

await test("no shipped recording carries a title of its own, which would read as the table's", () => {
  const shipped = new URL("../public/ambience/", import.meta.url);
  const titled = fs.readdirSync(shipped).filter((file) => /\.(opus|ogg|mp3|m4a|wav)$/.test(file) && readSongTags(reader(fs.readFileSync(new URL(file, shipped))), path.extname(file)));
  assert.deepEqual(titled, []);
});

await test("an admin moves a song, and every listener's list follows", async () => {
  assert.deepEqual(await files(), ["battle.mp3", "battle-2.mp3", "battle-3.mp3", "battle-4.mp3"]);
  const moved = await call(songsRoute, "PATCH", { cueId: "battle", files: ["battle-4.mp3", "battle.mp3", "battle-2.mp3", "battle-3.mp3"] });
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.deepEqual(await files(), ["battle-4.mp3", "battle.mp3", "battle-2.mp3", "battle-3.mp3"]);
  assert.deepEqual(await battle(), ["Credited", "First Blood", "Second Wind", "battle-3"]);
  assert.ok(fs.existsSync(path.join(folder, "battle-4.mp3")), "no file is renamed");
});

await test("an admin names a song; its credit keeps the recording's title", async () => {
  assert.equal((await call(songsRoute, "PATCH", { file: "battle-3.mp3", name: "The Long Charge" })).status, 200);
  await call(songsRoute, "PATCH", { file: "battle-4.mp3", name: "Ambush" });
  assert.deepEqual(await battle(), ["Ambush", "First Blood", "Second Wind", "The Long Charge"]);
  const { credits } = (await call(libraryRoute, "GET")).json;
  assert.equal(credits.find((credit) => credit.file === "battle-4.mp3").title, "Credited");
  await call(songsRoute, "PATCH", { file: "battle-4.mp3", name: " " });
  assert.equal((await battle())[0], "Credited", "a cleared name gives the title back");
});

await test("files renumbered by hand keep their names and places, and one removed leaves no hole", async () => {
  fs.rmSync(path.join(folder, "battle-2.mp3"));
  fs.renameSync(path.join(folder, "battle-3.mp3"), path.join(folder, "battle-2.mp3"));
  put("battle-9.mp3", song("Newcomer"));
  rebuildManifest();
  assert.deepEqual(await battle(), ["Credited", "First Blood", "The Long Charge", "Newcomer"]);
});

await test("a list made before the folder changed is refused, and so is anything malformed", async () => {
  const before = await files();
  for (const list of [["battle.mp3"], [...before.slice(1), "battle-3.mp3"], [...before.slice(1), before[1]], [...before, "../../package.json"]]) {
    assert.equal((await call(songsRoute, "PATCH", { cueId: "battle", files: list })).status, 409, list.join());
  }
  assert.equal((await call(songsRoute, "PATCH", { file: "../../test.sqlite", name: "x" })).status, 409);
  assert.equal((await call(songsRoute, "PATCH", { file: "battle.mp3", name: "x".repeat(121) })).status, 400);
  assert.equal((await call(songsRoute, "PATCH", { cueId: "battle" })).status, 400);
  assert.deepEqual(await files(), before);
});

await test("stings are not in the list, and only an admin reads or changes it", async () => {
  assert.ok(!(await call(songsRoute, "GET")).json.cues.some((cue) => cue.cueId === "bell"));
  as(player);
  assert.equal((await call(songsRoute, "GET")).status, 403);
  assert.equal((await call(songsRoute, "PATCH", { file: "battle.mp3", name: "Mine" })).status, 403);
});

await test("the book is keyed by the file's hash and lives under data", () => {
  const book = JSON.parse(fs.readFileSync(path.join(dir, "data", "ambience-songs.json"), "utf8"));
  const key = createHash("sha256").update(fs.readFileSync(path.join(folder, "battle-2.mp3"))).digest("hex");
  assert.equal(book[key].name, "The Long Charge");
});

console.log(`ambience songs: ${passed} tests passed`);
process.chdir(os.tmpdir());
removeTempDir(dir);
