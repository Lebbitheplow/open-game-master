// Recordings brought in several at once (dropped on Add a session, picked
// together, or shared to the phone app): they travel as one zip of tracks
// built by the page as it sends (session-upload-client.ts uploadSourceFor,
// zip-pack-logic.ts). The zip the server receives must be one its own
// reader takes, with every checksum right however the pieces were asked
// for, a resumed upload included; and a pick is checked, and its day read,
// before a byte goes.
import assert from "node:assert/strict";
import { register } from "node:module";
import { crc32 } from "node:zlib";
import JSZip from "jszip";
import { suite } from "./lib/enforce-harness.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const { test, finish } = suite("test-session-upload-share");

const { uploadSourceFor } = await import("../src/app/campaigns/[campaignId]/session-upload-client.ts");
const { trackNames, packLayout, dosDateTime } = await import("../src/lib/session-upload/zip-pack-logic.ts");
const { pickProblem, playedDayFor } = await import("../src/lib/session-upload/pick-logic.ts");
const { findDirectory, readDirectory, dataOffset, audioEntries } = await import("../src/lib/session-upload/zip-logic.ts");
const { looksLikeAudioName } = await import("../src/lib/session-upload/audio-format-logic.ts");

function noise(bytes, seed) {
  const out = new Uint8Array(bytes);
  let state = seed;
  for (let index = 0; index < bytes; index += 1) {
    state = (state * 1103515245 + 12345) >>> 0;
    out[index] = state >>> 24;
  }
  return out;
}

const when = new Date(2026, 11, 19, 22, 41, 30).getTime();
function file(name, bytes, seed) {
  return new File([noise(bytes, seed)], name, { lastModified: when });
}

// A source that answers asynchronously, the way the phone app's does.
function lazy(real) {
  return { name: real.name, size: real.size, lastModified: real.lastModified, slice: async (start, end) => real.slice(start, end) };
}

async function sendAll(source, pieces) {
  const out = new Uint8Array(source.size);
  for (const [start, end] of pieces) {
    out.set(new Uint8Array(await (await source.slice(start, end)).arrayBuffer()), start);
  }
  return out;
}

function inOrder(size, piece) {
  const pieces = [];
  for (let at = 0; at < size; at += piece) pieces.push([at, Math.min(size, at + piece)]);
  return pieces;
}

const tracks = [file("1-mara.flac", 70_001, 1), file("2-uncle_ned.m4a", 1_234, 2), file("3-gm.ogg", 300_000, 3)];

async function readBack(bytes) {
  const tail = bytes.subarray(Math.max(0, bytes.length - 65_557));
  const where = findDirectory(tail, bytes.length - tail.length);
  const entries = readDirectory(bytes.subarray(where.offset, where.offset + where.bytes));
  return { where, entries };
}

await test("several recordings travel as a zip the server's own reader takes, track for track", async () => {
  const source = uploadSourceFor(tracks);
  assert.equal(source.name, "tracks.zip");
  assert.equal(source.size, packLayout(tracks).size);
  const bytes = await sendAll(source, inOrder(source.size, 8 * 1024 * 1024));
  const { where, entries } = await readBack(bytes);
  assert.equal(where.entries, 3);
  assert.deepEqual(
    entries.map((entry) => entry.name),
    ["1-mara.flac", "2-uncle_ned.m4a", "3-gm.ogg"],
  );
  assert.equal(audioEntries(entries, looksLikeAudioName).length, 3, "every track is read as a recording");
  for (const [index, entry] of entries.entries()) {
    assert.equal(entry.method, 0, "stored, not deflated");
    const start = dataOffset(bytes.subarray(entry.headerOffset, entry.headerOffset + 30), entry.headerOffset);
    const original = new Uint8Array(await tracks[index].arrayBuffer());
    assert.deepEqual(bytes.subarray(start, start + entry.bytes), original, `${entry.name} arrives byte for byte`);
  }
});

await test("every checksum is right, by a reader that checks them", async () => {
  const source = uploadSourceFor(tracks.map(lazy));
  const bytes = await sendAll(source, inOrder(source.size, 65_536));
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  for (const track of tracks) {
    const inside = await zip.file(track.name).async("uint8array");
    assert.equal(crc32(inside), crc32(new Uint8Array(await track.arrayBuffer())), `${track.name} keeps its checksum`);
  }
});

await test("pieces asked for out of order (an upload resumed by a fresh page) make the same zip", async () => {
  const whole = await sendAll(uploadSourceFor(tracks), inOrder(packLayout(tracks).size, 8 * 1024 * 1024));
  const resumed = uploadSourceFor(tracks.map(lazy));
  // The server already held the first 200,000 bytes: the page carries on
  // from there with a packer that never saw them, in small odd pieces.
  const pieces = inOrder(resumed.size, 9_973).filter(([start]) => start >= 199_440);
  const from = pieces[0][0];
  const tail = await sendAll(resumed, pieces);
  assert.deepEqual(tail.subarray(from), whole.subarray(from));
});

await test("one recording goes as it is, not zipped", () => {
  const one = tracks[0];
  assert.equal(uploadSourceFor([one]), one);
});

await test("track names lose folders and never repeat, so no two people share a track", () => {
  assert.deepEqual(trackNames(["a/b/Mara.flac", "Mara.flac", "MARA.flac", "", "Ned\u0007.m4a"]), [
    "Mara.flac",
    "Mara (2).flac",
    "MARA (3).flac",
    "track-4",
    "Ned.m4a",
  ]);
  const { date, time } = dosDateTime(when);
  assert.equal(date >> 9, 2026 - 1980);
  assert.equal((date >> 5) & 15, 12);
  assert.equal(time >> 11, 22);
});

await test("a pick is checked before a byte goes, in words that say what to do", () => {
  const max = 2 * 1024 ** 3;
  const ok = (name, size = 10) => ({ name, size, lastModified: when });
  assert.equal(pickProblem([ok("Voice 001.m4a")], max, 16), null);
  assert.equal(pickProblem([ok("a.flac"), ok("b.flac")], max, 16), null);
  assert.equal(pickProblem([ok("craig.zip")], max, 16), null);
  assert.deepEqual(pickProblem([ok("notes.txt")], max, 16), { kind: "notAudio", name: "notes.txt" });
  assert.deepEqual(pickProblem([ok("memo.amr")], max, 16), { kind: "notAudio", name: "memo.amr" });
  assert.deepEqual(pickProblem([ok("a.mp3", 0)], max, 16), { kind: "empty", name: "a.mp3" });
  assert.deepEqual(pickProblem([ok("craig.zip"), ok("a.mp3")], max, 16), { kind: "zipWithOthers" });
  assert.deepEqual(pickProblem(Array.from({ length: 17 }, (_, index) => ok(`${index}.mp3`)), max, 16), { kind: "tooMany", count: 17, max: 16 });
  assert.deepEqual(pickProblem([ok("a.wav", max), ok("b.wav", 5)], max, 16), { kind: "tooBig", bytes: max + 5, max });
});

await test("a recording shared days later is dated the day it was made, a strange date reads as today", () => {
  const now = new Date(2026, 11, 21, 9, 0, 0);
  assert.equal(playedDayFor([{ lastModified: when }], now), "2026-12-19");
  assert.equal(playedDayFor([{ lastModified: when }, { lastModified: when - 3_600_000 }], now), "2026-12-19");
  assert.equal(playedDayFor([{ lastModified: 0 }], now), "2026-12-21");
  assert.equal(playedDayFor([{ lastModified: now.getTime() + 86_400_000 }], now), "2026-12-21");
  assert.equal(playedDayFor([{ lastModified: new Date(2024, 0, 1).getTime() }], now), "2026-12-21");
  assert.equal(playedDayFor([], now), "2026-12-21");
});

await finish();
