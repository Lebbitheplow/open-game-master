// Issue 1262: the music can stay on its song, and the room on its sound,
// instead of moving to the cue's next take, and a file's own loop points
// (LOOPSTART / LOOPLENGTH tags, a WAV's smpl chunk) are read and looped at,
// so the intro plays once.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { loopFromTags, loopWithin, opusLoopTags, readLoopPoints, wrappedTime, OPUS_RATE } = await import(
  "../src/lib/ambience/loop-points-logic.ts"
);
const { fileLoopPoints, parseManifest, rebuildManifest } = await import("../src/lib/ambience/library.ts");
const { AmbiencePlayer, CROSSFADE_MS } = await import("../src/lib/ambience/player.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
}

// ---- building files by hand ----

const bytes = (...parts) => Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part, "latin1") : Buffer.from(part))));
const le32 = (value) => {
  const out = Buffer.alloc(4);
  out.writeUInt32LE(value);
  return out;
};
const be32 = (value) => {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
};
const reader = (buffer) => ({ size: buffer.length, read: (offset, length) => buffer.subarray(offset, offset + length) });

function comments(tags) {
  const vendor = Buffer.from("test vendor");
  const entries = Object.entries(tags).map(([key, value]) => Buffer.from(`${key}=${value}`));
  return bytes(le32(vendor.length), vendor, le32(entries.length), ...entries.flatMap((entry) => [le32(entry.length), entry]));
}

// Packets into Ogg pages, laced at 255, with a page break wherever a page
// would pass `perPage` segments, so a header spanning two pages is covered.
function ogg(packets, { perPage = 255, serial = 7 } = {}) {
  const lacing = [];
  for (const packet of packets) {
    let left = packet.length;
    let at = 0;
    while (left >= 255) {
      lacing.push(packet.subarray(at, at + 255));
      at += 255;
      left -= 255;
    }
    lacing.push(packet.subarray(at));
  }
  const pages = [];
  for (let at = 0; at < lacing.length; at += perPage) {
    const segments = lacing.slice(at, at + perPage);
    const head = Buffer.alloc(27);
    head.write("OggS", 0, "latin1");
    head.writeUInt32LE(serial, 14);
    head[26] = segments.length;
    pages.push(head, Buffer.from(segments.map((segment) => segment.length)), ...segments);
  }
  return Buffer.concat(pages);
}

function vorbisFile(tags, rate = 44100, options = {}) {
  const id = bytes([1], "vorbis", le32(0), [2], le32(rate), le32(0), le32(128000), le32(0), [0xb8, 1]);
  const comment = bytes([3], "vorbis", comments(tags), [1]);
  return ogg([id, comment, Buffer.alloc(40)], options);
}

function opusFile(tags) {
  const head = bytes("OpusHead", [1, 2], [0x38, 1], le32(44100), [0, 0, 0]);
  return ogg([head, bytes("OpusTags", comments(tags))]);
}

function wavFile({ rate = 44100, loop = null, dataBytes = 400 } = {}) {
  const fmt = bytes("fmt ", le32(16), [1, 0, 2, 0], le32(rate), le32(rate * 4), [4, 0, 16, 0]);
  const data = bytes("data", le32(dataBytes), Buffer.alloc(dataBytes));
  const parts = [fmt, data];
  if (loop) {
    const header = bytes(le32(0), le32(0), le32(0), le32(60), le32(0), le32(0), le32(0), le32(1), le32(0));
    const entry = bytes(le32(0), le32(0), le32(loop.start), le32(loop.end), le32(0), le32(0));
    parts.push(bytes("smpl", le32(36 + 24), header, entry));
  }
  const body = Buffer.concat(parts);
  return bytes("RIFF", le32(4 + body.length), "WAVE", body);
}

const syncsafe = (value) => Buffer.from([(value >> 21) & 0x7f, (value >> 14) & 0x7f, (value >> 7) & 0x7f, value & 0x7f]);

function mp3File(tags, { major = 4, rateIndex = 0 } = {}) {
  const frames = Object.entries(tags).map(([key, value]) => {
    const payload = bytes([3], key, [0], value);
    return bytes("TXXX", major === 4 ? syncsafe(payload.length) : be32(payload.length), [0, 0], payload);
  });
  // A cover picture the reader has to step over, not read.
  const picture = bytes("APIC", major === 4 ? syncsafe(5000) : be32(5000), [0, 0], Buffer.alloc(5000));
  const body = Buffer.concat([...frames, picture]);
  // MPEG-1 layer III, 128 kbps, the rate index asked for.
  const frame = Buffer.from([0xff, 0xfb, 0x90 | (rateIndex << 2), 0x64]);
  return bytes("ID3", [major, 0, 0], syncsafe(body.length), body, frame, Buffer.alloc(400));
}

// ---- reading loop points ----

await test("loop tags turn into seconds, by LOOPLENGTH or LOOPEND, in any case", () => {
  assert.deepEqual(loopFromTags({ LOOPSTART: "44100", LOOPLENGTH: "441000" }, 44100), { start: 1, end: 11 });
  assert.deepEqual(loopFromTags({ loopstart: "88200", LoopEnd: "441000" }, 44100), { start: 2, end: 10 });
  assert.deepEqual(loopFromTags({ LOOPSTART: "48000" }, 48000), { start: 1 }, "no end: the loop runs to the file's end");
  assert.equal(loopFromTags({ LOOPLENGTH: "100" }, 44100), null, "no start, no loop");
  assert.equal(loopFromTags({ LOOPSTART: "-4", LOOPLENGTH: "100" }, 44100), null, "not a sample count");
  assert.equal(loopFromTags({ LOOPSTART: "100", LOOPLENGTH: "100" }, 44100), null, "a loop too short to be music");
  assert.equal(loopFromTags({ LOOPSTART: "100" }, 0), null, "no rate, no seconds");
});

await test("Ogg Vorbis comments, also when the comment header spans two pages", () => {
  const tags = { TITLE: "Battle", LOOPSTART: "220500", LOOPLENGTH: "1323000" };
  assert.deepEqual(readLoopPoints(reader(vorbisFile(tags)), ".ogg"), { start: 5, end: 35 });
  const padded = { ...tags, COMMENT: "x".repeat(900) };
  assert.deepEqual(readLoopPoints(reader(vorbisFile(padded, 44100, { perPage: 2 })), ".ogg"), { start: 5, end: 35 });
  assert.deepEqual(readLoopPoints(reader(vorbisFile({ LOOPSTART: "96000", LOOPEND: "480000" }, 48000)), ".ogg"), { start: 2, end: 10 });
  assert.equal(readLoopPoints(reader(vorbisFile({ TITLE: "No loop" })), ".ogg"), null);
});

await test("Opus counts in 48 kHz samples whatever the source rate", () => {
  assert.deepEqual(readLoopPoints(reader(opusFile({ LOOPSTART: "48000", LOOPLENGTH: "480000" })), ".opus"), { start: 1, end: 11 });
  assert.deepEqual(readLoopPoints(reader(opusFile({ LOOPSTART: "48000", LOOPLENGTH: "480000" })), ".ogg"), { start: 1, end: 11 }, "Opus in a .ogg file");
});

await test("a WAV's smpl chunk, after the audio, with an inclusive end", () => {
  assert.deepEqual(readLoopPoints(reader(wavFile({ rate: 22050, loop: { start: 22050, end: 220499 } })), ".wav"), { start: 1, end: 10 });
  assert.equal(readLoopPoints(reader(wavFile()), ".wav"), null);
});

await test("an mp3's ID3 TXXX frames, v2.3 and v2.4, with the rate from the first frame", () => {
  const tags = { LOOPSTART: "88200", LOOPLENGTH: "441000" };
  assert.deepEqual(readLoopPoints(reader(mp3File(tags)), ".mp3"), { start: 2, end: 12 });
  assert.deepEqual(readLoopPoints(reader(mp3File(tags, { major: 3 })), ".mp3"), { start: 2, end: 12 });
  assert.deepEqual(readLoopPoints(reader(mp3File({ LOOPSTART: "96000", LOOPLENGTH: "480000" }, { rateIndex: 1 })), ".mp3"), { start: 2, end: 12 });
  assert.equal(readLoopPoints(reader(mp3File({ COMMENT: "none" })), ".mp3"), null);
});

await test("garbage, truncation and formats with no loop tags read as no loop", () => {
  for (const extension of [".ogg", ".opus", ".wav", ".mp3", ".m4a"]) {
    assert.equal(readLoopPoints(reader(Buffer.from("not audio at all")), extension), null, extension);
    assert.equal(readLoopPoints(reader(Buffer.alloc(0)), extension), null, extension);
  }
  const cut = vorbisFile({ LOOPSTART: "44100", LOOPLENGTH: "441000" });
  assert.equal(readLoopPoints(reader(cut.subarray(0, 60)), ".ogg"), null, "a header cut short");
});

await test("a loop is held to the file's length, and a late tick keeps the beat", () => {
  assert.deepEqual(loopWithin({ start: 5, end: 35 }, NaN), { start: 5, end: 35 }, "length unknown yet: trust the tags");
  assert.deepEqual(loopWithin({ start: 5, end: 35 }, 60), { start: 5, end: 35 });
  assert.deepEqual(loopWithin({ start: 5, end: 60 }, 60), { start: 5 }, "an end at the file's end is the file's end");
  assert.equal(loopWithin({ start: 70, end: 90 }, 60), null, "tags pointing past the file");
  assert.equal(wrappedTime(35.04, { start: 5, end: 35 }), 5 + (35.04 - 35));
  assert.equal(wrappedTime(36, { start: 5, end: 35 }), 6);
  assert.equal(wrappedTime(70, { start: 5, end: 35 }), 10, "more than a whole loop late");
  assert.equal(wrappedTime(60, { start: 5 }), 5);
});

await test("--normalise writes the loop back in Opus samples", () => {
  assert.deepEqual(opusLoopTags({ start: 5, end: 35 }), { LOOPSTART: String(5 * OPUS_RATE), LOOPLENGTH: String(30 * OPUS_RATE) });
  assert.deepEqual(opusLoopTags({ start: 1.5 }), { LOOPSTART: "72000" });
});

await test("the manifest carries each file's loop to the library endpoint", () => {
  const home = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-loop-"));
  try {
    process.chdir(dir);
    const folder = path.join(dir, "public", "ambience");
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "battle.ogg"), vorbisFile({ LOOPSTART: "220500", LOOPLENGTH: "1323000" }));
    fs.writeFileSync(path.join(folder, "battle-2.wav"), wavFile({ rate: 22050, loop: { start: 22050, end: 220499 } }));
    fs.writeFileSync(path.join(folder, "calm.mp3"), mp3File({ TITLE: "x" }));
    assert.deepEqual(fileLoopPoints(path.join(folder, "battle.ogg")), { start: 5, end: 35 });
    assert.equal(fileLoopPoints(path.join(folder, "missing.ogg")), null, "a missing file is no loop, not a throw");
    assert.equal(rebuildManifest(), 2);
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, "manifest.json"), "utf8"));
    assert.deepEqual(
      manifest.tracks.battle.map(({ file, loopStart, loopEnd }) => ({ file, loopStart, loopEnd })),
      [
        { file: "battle.ogg", loopStart: 5, loopEnd: 35 },
        { file: "battle-2.wav", loopStart: 1, loopEnd: 10 },
      ],
    );
    assert.equal("loopStart" in manifest.tracks.calm[0], false, "no tags, no loop fields");
    const tracks = parseManifest(manifest, () => true);
    assert.deepEqual(tracks.find((track) => track.file === "battle.ogg").loop, { start: 5, end: 35 });
    assert.equal(tracks.find((track) => track.file === "calm.mp3").loop, undefined);
    const bad = parseManifest({ tracks: { battle: [{ file: "battle.ogg", loopStart: "5", loopEnd: 2 }] } }, () => true);
    assert.equal(bad[0].loop, undefined, "a malformed manifest loop is dropped");
  } finally {
    process.chdir(home);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- the player ----

function makePlayer({ duration = 60 } = {}) {
  let now = 0;
  const made = [];
  const create = (url) => {
    const listeners = {};
    const audio = {
      src: url,
      loop: false,
      volume: 1,
      currentTime: 0,
      duration,
      paused: true,
      ended: false,
      preload: "",
      playCalls: 0,
      play() {
        audio.playCalls += 1;
        audio.paused = false;
        return Promise.resolve();
      },
      pause() {
        audio.paused = true;
      },
      addEventListener(type, listener) {
        (listeners[type] ??= []).push(listener);
      },
      removeEventListener(type, listener) {
        listeners[type] = (listeners[type] ?? []).filter((entry) => entry !== listener);
      },
      fire(type) {
        for (const listener of listeners[type] ?? []) listener();
      },
    };
    made.push(audio);
    return audio;
  };
  const player = new AmbiencePlayer({ create, release: () => {}, now: () => now });
  player.setLevels({ master: 1, bed: 1, music: 1, muted: false, ducked: false });
  player.setUnlocked(true);
  const advance = (ms) => {
    now += ms;
    player.tick();
  };
  return { player, made, advance };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const TAKES = { battle: ["/ambience/battle.ogg", "/ambience/battle-2.ogg"] };
const nearEnd = (audio) => {
  audio.currentTime = audio.duration - CROSSFADE_MS / 1000 + 0.1;
};

await test("with repeat on, the song comes back instead of the cue's next take", async () => {
  const { player, made, advance } = makePlayer();
  player.setTracks(TAKES);
  player.setRepeat("music", true);
  player.setScene(null, "battle");
  await flush();
  advance(CROSSFADE_MS);
  // A voice let go of has its src emptied, so the songs are kept by URL.
  const first = made[0];
  const firstUrl = first.src;
  nearEnd(first);
  advance(50);
  assert.equal(made.length, 2, "the next lap started under the end of this one");
  assert.equal(made[1].src, firstUrl, "and it is the same song");
  // Next still moves on, and the take it lands on is the one that repeats.
  player.skip("music");
  await flush();
  const other = made[2];
  const otherUrl = other.src;
  assert.notEqual(otherUrl, firstUrl);
  advance(CROSSFADE_MS);
  nearEnd(other);
  advance(50);
  assert.equal(made[3].src, otherUrl, "the song Next picked is the one on repeat");
  // An end the tick missed (a background tab) repeats too.
  advance(CROSSFADE_MS);
  made[3].fire("ended");
  await flush();
  assert.equal(made[4].src, otherUrl);
  // Repeat off: back to moving through the takes.
  player.setRepeat("music", false);
  advance(CROSSFADE_MS);
  nearEnd(made[4]);
  advance(50);
  assert.equal(made[5].src, firstUrl, "without repeat the next take plays");
  player.dispose();
});

await test("the room repeats its sound on its own, and the music still moves on", async () => {
  const { player, made, advance } = makePlayer();
  player.setTracks({ ...TAKES, tavern: ["/ambience/tavern.ogg", "/ambience/tavern-2.ogg"] });
  player.setRepeat("bed", true);
  player.setScene("tavern", "battle");
  await flush();
  advance(CROSSFADE_MS);
  const bed = made.find((audio) => audio.src.includes("tavern"));
  const song = made.find((audio) => audio.src.includes("battle"));
  const bedUrl = bed.src;
  const songUrl = song.src;
  nearEnd(bed);
  nearEnd(song);
  advance(50);
  const laps = made.slice(2);
  assert.equal(laps.length, 2, "both layers started their next lap");
  assert.equal(laps.find((audio) => audio.src.includes("tavern")).src, bedUrl, "the room came back to its own take");
  assert.notEqual(laps.find((audio) => audio.src.includes("battle")).src, songUrl, "the music moved to its next take");
  player.dispose();
});

await test("a repeating take with loop points jumps back on the same element: intro once, no outro", async () => {
  const { player, made, advance } = makePlayer({ duration: 60 });
  const loops = { "/ambience/battle.ogg": { start: 5, end: 50 }, "/ambience/battle-2.ogg": { start: 5, end: 50 } };
  player.setTracks(TAKES, loops);
  player.setRepeat("music", true);
  player.setScene(null, "battle");
  await flush();
  advance(CROSSFADE_MS);
  const voice = made[0];
  assert.equal(voice.currentTime, 0, "the first lap starts at the top, intro and all");
  voice.currentTime = 49.9;
  advance(50);
  assert.equal(voice.currentTime, 49.9, "not yet");
  voice.currentTime = 50.04;
  advance(50);
  assert.ok(Math.abs(voice.currentTime - 5.04) < 1e-9, "back to the loop's start, the overshoot kept");
  nearEnd(voice);
  advance(50);
  assert.equal(made.length, 1, "no crossfade to a new element while it loops");
  player.dispose();
});

await test("a loop that runs to the file's end loops on ended; a cue with one take loops without repeat", async () => {
  const { player, made, advance } = makePlayer({ duration: 60 });
  player.setTracks({ calm: ["/ambience/calm.ogg"] }, { "/ambience/calm.ogg": { start: 12 } });
  player.setScene(null, "calm");
  await flush();
  advance(CROSSFADE_MS);
  const voice = made[0];
  nearEnd(voice);
  advance(50);
  assert.equal(made.length, 1, "no hand-over near the end: the loop owns it");
  voice.currentTime = 60;
  voice.paused = true;
  voice.fire("ended");
  await flush();
  assert.equal(voice.currentTime, 12, "back to the loop's start");
  assert.equal(voice.paused, false, "and playing again");
  assert.equal(made.length, 1);
  player.dispose();
});

await test("a take moving on to another plays through its outro and hands over as before", async () => {
  const { player, made, advance } = makePlayer({ duration: 60 });
  player.setTracks(TAKES, { "/ambience/battle.ogg": { start: 5, end: 50 }, "/ambience/battle-2.ogg": { start: 5, end: 50 } });
  player.setScene(null, "battle");
  await flush();
  advance(CROSSFADE_MS);
  const voice = made[0];
  voice.currentTime = 50.5;
  advance(50);
  assert.equal(voice.currentTime, 50.5, "past the loop's end without jumping back");
  const voiceUrl = voice.src;
  nearEnd(voice);
  advance(50);
  assert.equal(made.length, 2, "the next take comes in at the end of the file");
  assert.notEqual(made[1].src, voiceUrl);
  // Switching repeat on mid-song: this take now loops at its points.
  player.setRepeat("music", true);
  advance(CROSSFADE_MS);
  made[1].currentTime = 51;
  advance(50);
  assert.equal(made[1].currentTime, 6);
  player.dispose();
});

await test("tags that point past the file are ignored and the take loops whole", async () => {
  const { player, made, advance } = makePlayer({ duration: 60 });
  player.setTracks({ calm: ["/ambience/calm.ogg"] }, { "/ambience/calm.ogg": { start: 90, end: 120 } });
  player.setScene(null, "calm");
  await flush();
  advance(CROSSFADE_MS);
  nearEnd(made[0]);
  advance(50);
  assert.equal(made.length, 2, "the ordinary crossfaded restart");
  assert.equal(made[1].src, "/ambience/calm.ogg");
  player.dispose();
});

console.log(`ambience repeat: ${passed} tests passed`);
