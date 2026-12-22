// Telling voices apart (src/lib/speaker-separation), the pure parts: the
// filter banks the voice-print model hears, grouping prints into people,
// laying windows back on one timeline, cutting a transcriber's stretch
// where the talker changes, recognising known voices, and the rules
// between the voices and the table. With SPEAKER_SEPARATION_MODELS naming a
// folder holding the two downloaded models, it also runs the real
// separator on a recorded meeting excerpt (scripts/fixtures/audio, AMI
// corpus, CC BY 4.0) and checks it hears its people apart.
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { suite } from "./lib/enforce-harness.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const { test, finish } = suite("test-speaker-separation");

const { fbank, frameCount, FBANK_BINS } = await import("../src/lib/speaker-separation/fbank-logic.ts");
const cluster = await import("../src/lib/speaker-separation/cluster-logic.ts");
const diarize = await import("../src/lib/speaker-separation/diarize-logic.ts");
const voices = await import("../src/lib/speaker-separation/voices-logic.ts");

const RATE = 16_000;

function tone(seconds, frequency, amplitude = 0.3) {
  const out = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < out.length; i += 1) out[i] = amplitude * Math.sin((2 * Math.PI * frequency * i) / RATE);
  return out;
}

// A unit vector pointing mostly along `axis`, nudged by `noise`.
function along(axis, dim = 16, noise = 0.1, seed = 1) {
  const out = new Float32Array(dim);
  let s = seed;
  for (let i = 0; i < dim; i += 1) {
    s = (s * 9301 + 49297) % 233280;
    out[i] = (s / 233280 - 0.5) * noise;
  }
  out[axis] += 1;
  return cluster.normalise(out);
}

// ---------------------------------------------------------------- filter banks

await test("the filter banks come every 10 ms, 80 wide, with the stretch's mean taken off each", () => {
  assert.equal(frameCount(16_000), 100);
  assert.equal(frameCount(400), 3);
  const { frames, features } = fbank(tone(1, 1000));
  assert.equal(frames, 100);
  assert.equal(features.length, frames * FBANK_BINS);
  for (const bin of [0, 40, 79]) {
    let sum = 0;
    for (let f = 0; f < frames; f += 1) sum += features[f * FBANK_BINS + bin];
    assert.ok(Math.abs(sum / frames) < 1e-4, `bin ${bin} has its mean removed`);
  }
});

await test("a low voice and a high voice light different filter banks", () => {
  // Before the mean is taken off, the loudest bank says where the energy is:
  // compare one frame of each tone against a silent-ish reference.
  const peak = (frequency) => {
    const mixed = new Float32Array(32_000);
    mixed.set(tone(1, frequency), 16_000);
    const { features } = fbank(mixed);
    const frame = 150; // inside the tone
    let best = 0;
    for (let bin = 1; bin < FBANK_BINS; bin += 1) if (features[frame * FBANK_BINS + bin] > features[frame * FBANK_BINS + best]) best = bin;
    return best;
  };
  const low = peak(200);
  const high = peak(3000);
  assert.ok(low < 20 && high > 40 && high > low, `200 Hz peaks at bank ${low}, 3 kHz at ${high}`);
});

// ---------------------------------------------------------------- grouping

await test("prints of the same people group together, and a cap on who was there merges the closest", () => {
  const prints = [along(0, 16, 0.2, 1), along(1, 16, 0.2, 2), along(0, 16, 0.2, 3), along(2, 16, 0.2, 4), along(1, 16, 0.2, 5), along(2, 16, 0.2, 6)];
  const groups = cluster.agglomerate(prints, { threshold: 0.6 });
  assert.equal(new Set(groups).size, 3);
  assert.equal(groups[0], groups[2]);
  assert.equal(groups[1], groups[4]);
  assert.equal(groups[3], groups[5]);
  assert.equal(new Set(cluster.agglomerate(prints, { threshold: 0.6, maxClusters: 2 })).size, 2);
  // More prints than the sample limit: grouped from a sample, the rest placed.
  const many = Array.from({ length: 60 }, (_, i) => along(i % 3, 16, 0.2, i + 10));
  const placed = cluster.agglomerate(many, { threshold: 0.6, sampleLimit: 20 });
  for (let i = 3; i < 60; i += 1) assert.equal(placed[i], placed[i % 3]);
});

await test("the best assignment pairs each row with its best column, one to one", () => {
  assert.deepEqual(cluster.bestAssignment([[0.9, 0.8], [0.85, 0.1]]), [1, 0]);
  assert.deepEqual(cluster.bestAssignment([[0.2], [0.9], [0.5]]), [-1, 0, -1]);
});

await test("a known voice is recognised only when close, and nobody is guessed twice", () => {
  const known = [{ id: "mara", print: along(0) }, { id: "tobin", print: along(1) }];
  const heard = [along(1, 16, 0.1, 7), along(0, 16, 0.1, 8), along(5, 16, 0.1, 9)];
  const guesses = cluster.recogniseVoices(heard, known, diarize.RECOGNISE_LIKENESS);
  assert.deepEqual(guesses.map((g) => g.id), ["tobin", "mara", null]);
  // Two voices that both sound like Mara: only the closer one is her.
  const twins = cluster.recogniseVoices([along(0, 16, 0.05, 1), along(0, 16, 0.4, 2)], [{ id: "mara", print: along(0) }], 0.3);
  assert.deepEqual(twins.map((g) => g.id), ["mara", null]);
});

await test("a print learnt again leans toward the new session without one session overruling many", () => {
  const old = along(0);
  const next = along(1);
  const blended = cluster.blendPrints(old, 3600, next, 600);
  assert.ok(cluster.similarity(blended.print, old) > cluster.similarity(blended.print, next));
  assert.equal(blended.seconds, 1800);
  assert.equal(cluster.blendPrints(null, 0, next, 10).seconds, 10);
});

// ---------------------------------------------------------------- windows to turns

await test("the model's seven classes read as up to two of three voices at once", () => {
  const scores = new Float32Array(diarize.FRAMES * diarize.CLASSES).fill(-10);
  const set = (frame, cls) => (scores[frame * diarize.CLASSES + cls] = 0);
  set(0, 0);
  set(1, 2);
  set(2, 6);
  const labels = diarize.powersetToLabels(scores);
  assert.deepEqual([...labels.subarray(0, 9)], [0, 0, 0, 0, 1, 0, 0, 1, 1]);
});

await test("a voice's print is taken from where it speaks alone when it has enough of that", () => {
  const labels = new Uint8Array(diarize.FRAMES * diarize.LOCAL_SPEAKERS);
  for (let f = 0; f < 100; f += 1) labels[f * 3] = 1;
  for (let f = 50; f < 100; f += 1) labels[f * 3 + 1] = 1;
  const alone = diarize.voiceRanges(labels, 0, 10);
  assert.deepEqual(alone.ranges, [[0, 50 * diarize.FRAME_SHIFT]]);
  assert.equal(alone.aloneFrames, 50);
  // Voice 1 never speaks alone: all its frames are used.
  const shared = diarize.voiceRanges(labels, 1, 10);
  assert.deepEqual(shared.ranges, [[50 * diarize.FRAME_SHIFT, 100 * diarize.FRAME_SHIFT]]);
  const window = Float32Array.from({ length: diarize.WINDOW }, (_, i) => i);
  assert.equal(diarize.gather(window, [[0, 3], [10, 12]]).join(","), "0,1,2,10,11");
});

// Windows of a recording where person A speaks for the first 30 s and
// person B for the next 30 s, each window's local voice 0 being whoever
// speaks; plus a cough by a third voice for a moment.
function twoPeople() {
  const total = 60 * RATE;
  const windows = [];
  for (let start = 0; start + diarize.WINDOW <= total; start += diarize.DEFAULT_TUNING.step) {
    const labels = new Uint8Array(diarize.FRAMES * diarize.LOCAL_SPEAKERS);
    let a = false;
    let b = false;
    for (let f = 0; f < diarize.FRAMES; f += 1) {
      const at = (start + f * diarize.FRAME_SHIFT) / RATE;
      if (at < 30) {
        labels[f * 3] = 1;
        a = true;
      } else {
        labels[f * 3 + 1] = 1;
        b = true;
      }
    }
    const cough = start === 0 ? along(9, 16, 0.1, 99) : null;
    if (cough) for (let f = 200; f < 210; f += 1) labels[f * 3 + 2] = 1;
    windows.push({ start, labels, prints: [a ? along(0, 16, 0.15, start + 1) : null, b ? along(1, 16, 0.15, start + 2) : null, cough], weights: [a ? 3 : 0, b ? 3 : 0, cough ? 2 : 0] });
  }
  return { windows, total };
}

await test("two people taking turns come out as two speakers, numbered as first heard, a passing cough folded in", () => {
  const { windows, total } = twoPeople();
  const found = diarize.separate(windows, total);
  assert.equal(found.prints.length, 2);
  assert.equal(found.turns[0].speaker, 0);
  const at = (seconds) => found.frameSpeaker[Math.floor((seconds * RATE) / diarize.FRAME_SHIFT)];
  assert.equal(at(10), 0);
  assert.equal(at(45), 1);
  assert.ok(Math.abs(found.seconds[0] - 30) < 2 && Math.abs(found.seconds[1] - 30) < 2, JSON.stringify(found.seconds));
  assert.ok(cluster.similarity(found.prints[0], along(0)) > 0.9);
  // Told only one person was there: they are one.
  const one = diarize.separate(windows, total, { ...diarize.DEFAULT_TUNING, clustering: { maxClusters: 1 } });
  assert.equal(one.prints.length, 1);
});

// Windows over `seconds` of sound where each [from, to, person] says who
// speaks, alone; every window's local voice k is the k-th person heard in it.
function takes(seconds, turns) {
  const total = seconds * RATE;
  const windows = [];
  for (let start = 0; start < total; start += diarize.DEFAULT_TUNING.step) {
    const labels = new Uint8Array(diarize.FRAMES * diarize.LOCAL_SPEAKERS);
    const local = [];
    for (let f = 0; f < diarize.FRAMES; f += 1) {
      const at = (start + f * diarize.FRAME_SHIFT) / RATE;
      const turn = turns.find(([from, to]) => at >= from && at < to && at < seconds);
      if (!turn) continue;
      if (!local.includes(turn[2])) local.push(turn[2]);
      labels[f * 3 + local.indexOf(turn[2])] = 1;
    }
    const prints = [0, 1, 2].map((k) => (k < local.length ? along(local[k], 16, 0.15, start + k + 1) : null));
    windows.push({ start, labels, prints, weights: prints.map((print) => (print ? 3 : 0)) });
    if (start + diarize.WINDOW >= total) break;
  }
  return { windows, total };
}

await test("a half-minute take keeps every person in it, though none spoke for long", () => {
  const { windows, total } = takes(30, [[0, 16, 0], [16, 24, 1], [24, 30, 2]]);
  const found = diarize.separate(windows, total);
  assert.equal(found.prints.length, 3, `three people, found ${found.prints.length}`);
});

await test("a stretch is cut where the talker changes, and a short interjection stays with its neighbour", () => {
  const frames = new Int16Array(Math.ceil((20 * RATE) / diarize.FRAME_SHIFT)).fill(-1);
  const mark = (from, to, voice) => {
    for (let f = Math.floor((from * RATE) / diarize.FRAME_SHIFT); f < Math.floor((to * RATE) / diarize.FRAME_SHIFT); f += 1) frames[f] = voice;
  };
  mark(1, 6, 0);
  mark(6.5, 7, 2); // "yeah"
  mark(7, 9, 0);
  mark(9.6, 15, 1);
  const cuts = diarize.speakerCuts(frames, 0, 16);
  assert.equal(cuts.length, 1);
  assert.ok(cuts[0] > 9 && cuts[0] < 9.6, `cut in the pause between them, at ${cuts[0]}`);
  assert.deepEqual(voices.splitByVoice(frames, 0, 16).map((piece) => piece.voice), [1, 2]);
  assert.deepEqual(diarize.speakerOf(frames, 10, 12), { speaker: 1, share: 1 });
  assert.deepEqual(diarize.speakerOf(frames, 16, 18), { speaker: -1, share: 0 });
});

// ---------------------------------------------------------------- the table's rules

await test("where each voice spoke is kept small and read back the same", () => {
  const frames = Int16Array.from([-1, -1, 0, 0, 0, 1, 1, -1]);
  const runs = voices.toRuns(frames);
  assert.deepEqual(runs, [[-1, 2], [0, 3], [1, 2], [-1, 1]]);
  assert.deepEqual([...voices.fromRuns(runs)], [...frames]);
});

await test("each voice's sample is six seconds from the middle of its longest turn, or none when it never spoke long", () => {
  const perSecond = RATE / diarize.FRAME_SHIFT;
  const frames = new Int16Array(Math.ceil(40 * perSecond)).fill(-1);
  frames.fill(0, Math.floor(2 * perSecond), Math.floor(4 * perSecond));
  frames.fill(0, Math.floor(10 * perSecond), Math.floor(30 * perSecond));
  frames.fill(1, Math.floor(32 * perSecond), Math.floor(33 * perSecond));
  const [first, second] = voices.sampleSpans(frames, 2);
  assert.equal(first.end - first.start, 6 * RATE);
  assert.ok(Math.abs(first.start / RATE - 17) < 0.1, `centred in the long turn: ${first.start / RATE}`);
  assert.equal(second, null, "a second of speech is too little to recognise");
});

await test("a voice is shown by the GM's name for it, else who it sounds like, else Speaker N", () => {
  const mara = { kind: "member", userId: "u1", label: "Mara" };
  assert.deepEqual(voices.voiceLabel(2, null, null), { userId: "", label: "Speaker 2" });
  assert.deepEqual(voices.voiceLabel(2, null, { choice: mara }), { userId: "u1", label: "Mara" });
  assert.deepEqual(voices.voiceLabel(2, { kind: "gm", label: "GM" }, { choice: mara }), { userId: "", label: "GM" });
  assert.deepEqual(voices.voiceLabel(3, { kind: "guest", label: "" }, null), { userId: "", label: "Guest" });
});

await test("the story waits only for voices nobody has named or recognised, and learns only from names and close guesses", () => {
  const mara = { kind: "member", userId: "u1", label: "Mara" };
  const states = [
    { voice: 1, seconds: 60, choice: mara, guess: null },
    { voice: 2, seconds: 60, choice: null, guess: { choice: mara, likeness: 0.6 } },
    { voice: 3, seconds: 60, choice: null, guess: null },
  ];
  assert.deepEqual(voices.unnamedVoices(states), [3]);
  assert.equal(voices.learnedChoice(states[0]), mara);
  assert.equal(voices.learnedChoice(states[1]), null, "a loose guess teaches nothing");
  assert.equal(voices.learnedChoice({ ...states[1], guess: { choice: mara, likeness: 0.8 } }), mara);
});

await test("a person's known voice blends every session that taught it, and guesses go one person per voice", () => {
  const prints = [
    { owner: "member:a", print: along(0, 16, 0.1, 1), seconds: 3000 },
    { owner: "member:a", print: along(0, 16, 0.1, 2), seconds: 60 },
    { owner: "member:b", print: along(1), seconds: 100 },
  ];
  assert.deepEqual(voices.knownVoices(prints).map((voice) => voice.id), ["member:a", "member:b"]);
  const guesses = voices.guessOwners([along(1, 16, 0.1, 5), along(7)], prints);
  assert.equal(guesses[0].owner, "member:b");
  assert.equal(guesses[1], null);
});

await test("a voice sample is a playable 16 kHz WAV, brought up when the room was quiet", () => {
  const bytes = voices.wavBytes(tone(0.5, 440, 0.1));
  const view = new DataView(bytes.buffer);
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), "RIFF");
  assert.equal(view.getUint32(24, true), 16_000);
  assert.equal(view.getUint32(40, true), 8000 * 2);
  let peak = 0;
  for (let i = 0; i < 8000; i += 1) peak = Math.max(peak, Math.abs(view.getInt16(44 + i * 2, true)));
  assert.ok(peak > 0.35 * 0x7fff, "quiet speech is brought up (at most four times)");
  const loud = new DataView(voices.wavBytes(tone(0.5, 440, 0.8)).buffer);
  let loudPeak = 0;
  for (let i = 0; i < 8000; i += 1) loudPeak = Math.max(loudPeak, Math.abs(loud.getInt16(44 + i * 2, true)));
  assert.ok(Math.abs(loudPeak / 0x7fff - 0.8) < 0.01, "a loud one is left alone");
});

await test("Admin > Speech says the voice models are missing until both files are there at their full size", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs");
  const os = await import("node:os");
  const folder = mkdtempSync(path.join(os.tmpdir(), "voices-"));
  const before = process.env.SPEAKER_SEPARATION_MODELS;
  process.env.SPEAKER_SEPARATION_MODELS = folder;
  try {
    const models = await import("../src/lib/speaker-separation/models.ts");
    const empty = models.separationStatus();
    assert.deepEqual([empty.installed, empty.status, empty.supported, empty.downloadMb], [false, "idle", true, 36]);
    // A download cut short leaves a file of the wrong size: not installed.
    for (const asset of models.SEPARATION_ASSETS) writeFileSync(path.join(folder, asset.file), "partial");
    assert.equal(models.separationInstalled(), false);
  } finally {
    if (before === undefined) delete process.env.SPEAKER_SEPARATION_MODELS;
    else process.env.SPEAKER_SEPARATION_MODELS = before;
  }
});

// ---------------------------------------------------------------- the real models (opt-in)

const models = process.env.SPEAKER_SEPARATION_MODELS;
const fixture = fileURLToPath(new URL("./fixtures/audio/table-voices.flac", import.meta.url));
if (models && existsSync(path.join(models, "voiceprint.onnx")) && existsSync(fixture)) {
  process.env.SESSION_AUDIO_DECODERS ??= fileURLToPath(new URL("../node_modules/", import.meta.url));
  await test("the real separator hears the people of a recorded meeting apart, and each line lands on the right one", async () => {
    const { builtinSeparator } = await import("../src/lib/speaker-separation/separator.ts");
    const { probeRecording } = await import("../src/lib/session-upload/decode.ts");
    const { readFileSync } = await import("node:fs");
    const info = await probeRecording(fixture);
    const result = await builtinSeparator.separate({ audioPath: fixture, info, people: 4, signal: new AbortController().signal });
    // The reference (fixtures/audio/table-voices.rttm): who spoke when.
    const reference = readFileSync(fixture.replace(/\.flac$/, ".rttm"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => line.split(/\s+/))
      .map((parts) => ({ start: Number(parts[3]), end: Number(parts[3]) + Number(parts[4]), speaker: parts[7] }));
    const people = new Set(reference.map((turn) => turn.speaker)).size;
    assert.ok(result.voices.length >= 2 && result.voices.length <= people, `${result.voices.length} voices for ${people} people`);
    // Every reference turn of two seconds or more: which voice holds most of it.
    const turns = reference.filter((turn) => turn.end - turn.start >= 2);
    const held = turns.map((turn) => ({ who: turn.speaker, voice: diarize.speakerOf(result.frameVoice, turn.start, turn.end).speaker }));
    const pairs = new Map();
    for (const { who, voice } of held) pairs.set(`${who}|${voice}`, (pairs.get(`${who}|${voice}`) ?? 0) + 1);
    const owners = [...new Set(held.map((entry) => entry.who))];
    const heardAs = [...new Set(held.map((entry) => entry.voice))];
    const map = cluster.bestAssignment(owners.map((who) => heardAs.map((voice) => pairs.get(`${who}|${voice}`) ?? 0)));
    const right = held.filter((entry) => heardAs[map[owners.indexOf(entry.who)]] === entry.voice).length;
    assert.ok(right / held.length >= 0.8, `${right} of ${held.length} turns on the right voice`);
    assert.ok(result.voices.every((voice) => voice.sample === null || voice.sample.length > RATE), "samples are seconds long");
  });
}

finish();
