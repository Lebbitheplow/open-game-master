// Measures speaker separation (src/lib/speaker-separation) on recordings
// whose speakers are known: diarization error rate, how many transcript
// lines land on the right person, and CPU time per hour of audio. Not part
// of npm test: it needs the two model files and a few hundred megabytes of
// test meetings. The numbers in the speaker-separation pull request came
// from it, on the AMI meeting corpus (CC BY 4.0, four people round a table,
// headset mix and one far microphone), with references from
// github.com/pyannote/AMI-diarization-setup (only_words).
//
//   node scripts/speaker-separation-bench.mjs --models DIR --wav A.wav --rttm A.rttm [--step 2.5] [--threads 1]
//   node scripts/speaker-separation-bench.mjs --models DIR --recognise A.wav A.rttm B.wav B.rttm
//   add --sherpa DIR (a node_modules holding sherpa-onnx-node) to compare with sherpa-onnx's own pipeline
//
// DIR holds the two files Admin > Speech downloads (segmentation.onnx and
// voiceprint.onnx). WAVs must be 16 kHz, 16-bit.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const { fbank, FBANK_BINS } = await import("../src/lib/speaker-separation/fbank-logic.ts");
const diarize = await import("../src/lib/speaker-separation/diarize-logic.ts");
const clusterLogic = await import("../src/lib/speaker-separation/cluster-logic.ts");
const { normalise, recogniseVoices, similarity } = clusterLogic;
const { SpeechSegmenter } = await import("../src/lib/session-upload/speech-segments-logic.ts");

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const models = flag("models");
if (!models) {
  console.error("Name the folder with segmentation.onnx and voiceprint.onnx: --models DIR");
  process.exit(2);
}
const threads = Number(flag("threads", "1"));
const step = Math.round(Number(flag("step", "2.5")) * diarize.RATE);

function readWav(file) {
  const bytes = readFileSync(file);
  let offset = 12;
  let format = null;
  while (offset < bytes.length) {
    const id = bytes.toString("ascii", offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    if (id === "fmt ") format = { channels: bytes.readUInt16LE(offset + 10), rate: bytes.readUInt32LE(offset + 12), bits: bytes.readUInt16LE(offset + 22) };
    if (id === "data") {
      if (!format || format.bits !== 16 || format.rate !== diarize.RATE) throw new Error(`${file}: need 16 kHz 16-bit`);
      const data = bytes.subarray(offset + 8, offset + 8 + length);
      const count = Math.floor(data.length / 2 / format.channels);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i += 1) {
        let sum = 0;
        for (let c = 0; c < format.channels; c += 1) sum += data.readInt16LE((i * format.channels + c) * 2);
        out[i] = sum / format.channels / 32768;
      }
      return out;
    }
    offset += 8 + length + (length & 1);
  }
  throw new Error(`${file}: no data`);
}

function readRttm(file) {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.startsWith("SPEAKER"))
    .map((line) => {
      const parts = line.trim().split(/\s+/);
      const start = Number(parts[3]);
      return { start, end: start + Number(parts[4]), speaker: parts[7] };
    });
}

// Frame-based DER (10 ms, no collar, overlap scored), optimal mapping.
function scoreDer(reference, hypothesis, seconds) {
  const frames = Math.ceil(seconds / 0.01);
  const refs = [...new Set(reference.map((s) => s.speaker))];
  const hyps = [...new Set(hypothesis.map((s) => s.speaker))];
  const fill = (list, names, items) => {
    const rows = names.map(() => new Uint8Array(frames));
    for (const s of items) for (let f = Math.floor(s.start / 0.01); f < Math.min(frames, Math.ceil(s.end / 0.01)); f += 1) rows[names.indexOf(s.speaker)][f] = 1;
    return rows;
  };
  const R = fill(reference, refs, reference);
  const H = fill(hypothesis, hyps, hypothesis);
  const together = refs.map((_, i) => hyps.map((_, j) => {
    let c = 0;
    for (let f = 0; f < frames; f += 1) c += R[i][f] & H[j][f];
    return c;
  }));
  const map = clusterLogic.bestAssignment(together);
  let total = 0;
  let error = 0;
  for (let f = 0; f < frames; f += 1) {
    let nr = 0;
    let nh = 0;
    let nc = 0;
    for (let i = 0; i < refs.length; i += 1) {
      if (!R[i][f]) continue;
      nr += 1;
      if (map[i] >= 0 && H[map[i]][f]) nc += 1;
    }
    for (let j = 0; j < hyps.length; j += 1) nh += H[j][f];
    total += nr;
    error += Math.max(nr, nh) - nc;
  }
  return { der: error / total, people: hyps.length, refPeople: refs.length };
}
async function windowsOf(audio) {
  const ort = createRequire(path.join(root, "package.json"))("onnxruntime-node");
  const options = { executionProviders: ["cpu"], intraOpNumThreads: threads, interOpNumThreads: 1 };
  const segmentation = await ort.InferenceSession.create(path.join(models, "segmentation.onnx"), options);
  const voiceprint = await ort.InferenceSession.create(path.join(models, "voiceprint.onnx"), options);
  const started = performance.now();
  const windows = [];
  for (let start = 0; start < audio.length; start += step) {
    const window = new Float32Array(diarize.WINDOW);
    window.set(audio.subarray(start, start + diarize.WINDOW));
    const out = await segmentation.run({ [segmentation.inputNames[0]]: new ort.Tensor("float32", window, [1, 1, diarize.WINDOW]) });
    const labels = diarize.powersetToLabels(out[segmentation.outputNames[0]].data);
    const prints = [];
    const weights = [];
    for (let k = 0; k < diarize.LOCAL_SPEAKERS; k += 1) {
      const { ranges, aloneFrames } = diarize.voiceRanges(labels, k, diarize.MIN_ALONE_FRAMES);
      const samples = diarize.gather(window, ranges);
      if (samples.length < diarize.MIN_PRINT_SAMPLES) {
        prints.push(null);
        weights.push(0);
        continue;
      }
      const { frames, features } = fbank(samples);
      const result = await voiceprint.run({ [voiceprint.inputNames[0]]: new ort.Tensor("float32", features, [1, frames, FBANK_BINS]) });
      prints.push(normalise(result[voiceprint.outputNames[0]].data));
      weights.push((aloneFrames * diarize.FRAME_SHIFT) / diarize.RATE);
    }
    windows.push({ start, labels, prints, weights });
    if (start + diarize.WINDOW >= audio.length) break;
  }
  return { windows, cpuSeconds: (performance.now() - started) / 1000 };
}

// The lines the session upload would hear (its own segmenter), each cut
// where the talker changes, scored against the reference's main speaker.
function lineAccuracy(audio, reference, separation) {
  const segmenter = new SpeechSegmenter();
  const lines = [];
  const add = (segment) => lines.push([segment.start / diarize.RATE, (segment.start + segment.samples.length) / diarize.RATE]);
  for (let i = 0; i < audio.length; i += diarize.RATE * 5) segmenter.push(audio.subarray(i, i + diarize.RATE * 5)).forEach(add);
  segmenter.flush().forEach(add);
  const pieces = lines.flatMap(([a, b]) => {
    const points = [a, ...diarize.speakerCuts(separation.frameSpeaker, a, b), b];
    return points.slice(1).map((end, i) => [points[i], end]);
  });
  const owner = (a, b) => {
    const counts = new Map();
    for (const r of reference) {
      const overlap = Math.min(b, r.end) - Math.max(a, r.start);
      if (overlap > 0) counts.set(r.speaker, (counts.get(r.speaker) ?? 0) + overlap);
    }
    return [...counts].sort((x, y) => y[1] - x[1])[0]?.[0];
  };
  const rows = pieces.map(([a, b]) => ({ seconds: b - a, ref: owner(a, b), hyp: diarize.speakerOf(separation.frameSpeaker, a, b).speaker })).filter((row) => row.ref && row.hyp >= 0);
  const refs = [...new Set(rows.map((row) => row.ref))];
  const hyps = [...new Set(rows.map((row) => row.hyp))];
  const map = clusterLogic.bestAssignment(hyps.map((h) => refs.map((r) => rows.filter((row) => row.hyp === h && row.ref === r).reduce((sum, row) => sum + row.seconds, 0))));
  const right = rows.filter((row) => refs[map[hyps.indexOf(row.hyp)]] === row.ref);
  return { lines: rows.length, right: right.length / rows.length, rightTime: right.reduce((s, r) => s + r.seconds, 0) / rows.reduce((s, r) => s + r.seconds, 0) };
}

async function measure(wav, rttm, cap) {
  const audio = readWav(wav);
  const reference = readRttm(rttm);
  const { windows, cpuSeconds } = await windowsOf(audio);
  const started = performance.now();
  const separation = diarize.separate(windows, audio.length, { ...diarize.DEFAULT_TUNING, clustering: { ...diarize.DEFAULT_TUNING.clustering, maxClusters: cap } });
  const total = cpuSeconds + (performance.now() - started) / 1000;
  const hours = audio.length / diarize.RATE / 3600;
  const hyp = separation.turns.map((turn) => ({ ...turn, speaker: String(turn.speaker) }));
  const der = scoreDer(reference, hyp, audio.length / diarize.RATE);
  return { audio, reference, separation, row: { file: path.basename(wav), minutes: +(hours * 60).toFixed(1), cpuSecondsPerHour: Math.round(total / hours), der: +der.der.toFixed(3), people: `${der.people}/${der.refPeople}`, ...lineAccuracy(audio, reference, separation) } };
}

function ownerOf(separation, reference) {
  return separation.prints.map((_, p) => {
    const counts = new Map();
    for (const turn of separation.turns.filter((t) => t.speaker === p)) {
      for (const r of reference) {
        const overlap = Math.min(turn.end, r.end) - Math.max(turn.start, r.start);
        if (overlap > 0) counts.set(r.speaker, (counts.get(r.speaker) ?? 0) + overlap);
      }
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  });
}

const recognise = args.indexOf("--recognise");
if (recognise >= 0) {
  const [wavA, rttmA, wavB, rttmB] = args.slice(recognise + 1, recognise + 5);
  const a = await measure(wavA, rttmA, new Set(readRttm(rttmA).map((s) => s.speaker)).size);
  const b = await measure(wavB, rttmB, new Set(readRttm(rttmB).map((s) => s.speaker)).size);
  const ownersA = ownerOf(a.separation, a.reference);
  const ownersB = ownerOf(b.separation, b.reference);
  const known = a.separation.prints.map((print, i) => ({ id: ownersA[i], print }));
  const guesses = recogniseVoices(b.separation.prints, known, diarize.RECOGNISE_LIKENESS);
  for (const [i, guess] of guesses.entries()) {
    console.log(`${ownersB[i]} (${Math.round(b.separation.seconds[i])} s): guessed ${guess.id ?? "nobody"} at ${guess.likeness.toFixed(2)}`, guess.id === ownersB[i] ? "right" : guess.id ? "WRONG" : "", known.map((k) => `${k.id}=${similarity(b.separation.prints[i], k.print).toFixed(2)}`).join(" "));
  }
} else {
  const wav = flag("wav");
  const rttm = flag("rttm");
  for (const cap of [0, new Set(readRttm(rttm).map((s) => s.speaker)).size]) {
    const { row } = await measure(wav, rttm, cap);
    console.log(JSON.stringify({ ...row, attendeesKnown: cap > 0 }));
  }
  const sherpa = flag("sherpa");
  if (sherpa) {
    const { OfflineSpeakerDiarization } = createRequire(path.join(sherpa, "x.js"))("sherpa-onnx-node");
    const audio = readWav(wav);
    const reference = readRttm(rttm);
    const started = performance.now();
    const engine = new OfflineSpeakerDiarization({
      segmentation: { pyannote: { model: path.join(models, "segmentation.onnx") }, numThreads: threads },
      embedding: { model: path.join(models, "voiceprint.onnx"), numThreads: threads },
      clustering: { numClusters: new Set(reference.map((s) => s.speaker)).size, threshold: 0.5 },
      minDurationOn: 0.3,
      minDurationOff: 0.5,
    });
    const segments = engine.process(audio).map((s) => ({ start: s.start, end: s.end, speaker: String(s.speaker) }));
    const hours = audio.length / diarize.RATE / 3600;
    const der = scoreDer(reference, segments, audio.length / diarize.RATE);
    console.log(JSON.stringify({ file: path.basename(wav), engine: "sherpa-onnx-node", cpuSecondsPerHour: Math.round((performance.now() - started) / 1000 / hours), der: +der.der.toFixed(3), people: `${der.people}/${der.refPeople}` }));
  }
}
