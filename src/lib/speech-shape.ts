import { Worker } from "node:worker_threads";
import type { Delivery } from "@/lib/dm/delivery-logic";
import { kokoroRuntimeFile } from "@/lib/kokoro-install";

// Raw speech made into the MP3 the table hears, and, for a voice that takes
// no direction, made into the delivery its line asks for on the way.
//
// Kokoro reads every line in one manner: its server offers a pace and a
// volume and nothing else, and a louder voice is not a shout any more than a
// quiet one is a whisper. The two are made here from what sets them apart:
//
// - A whisper has no vocal cords in it. Only the voiced stretches are remade:
//   each is reduced to the shape of the mouth that spoke it (linear
//   prediction) and breath is sent through that shape, softer than the
//   consonants beside it, which are left as they were spoken. Breath in place
//   of everything, at one level, is what makes a machine's whisper.
// - A shout is higher, with wider swings, and its strength moves up out of the
//   chest. The voice is cut at each beat of the vocal cords and the beats are
//   set closer together (pitch-synchronous overlap-add), so the pitch rises
//   and the speaker does not turn into a smaller one.
//
// The other deliveries are acting, which no filter does: a voice that cannot
// act reads those lines plainly (SHAPED below).
//
// The program is CommonJS text a worker evaluates, as src/lib/kokoro.ts runs
// built-in Kokoro's: the desktop app's payload keeps no source file, and
// lamejs is LAME (LGPL-3.0), so it is the copy the host fetched
// (src/lib/kokoro-assets.ts says why). Shaping and encoding take CPU, which
// stays off the event loop every table shares.
const WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require("node:worker_threads");
const { pathToFileURL } = require("node:url");

const loudness = (x) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length) || 1;
const hann = (size) => Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

// One pole each way: what is above a frequency, and what is below it.
function above(x, hz, rate) {
  const keep = Math.exp((-2 * Math.PI * hz) / rate);
  let low = 0;
  return x.map((v) => v - (low = v + keep * (low - v)));
}
function below(x, hz, rate) {
  const keep = Math.exp((-2 * Math.PI * hz) / rate);
  let low = 0;
  return x.map((v) => (low = v + keep * (low - v)));
}

// Evens a take out towards its loudest moment, over 40 ms.
function even(x, rate, power) {
  const keep = Math.exp(-1 / (rate * 0.02));
  const level = new Float64Array(x.length);
  let run = 0;
  for (let i = 0; i < x.length; i++) level[i] = run = x[i] * x[i] + keep * (run - x[i] * x[i]);
  run = 0;
  let top = 0;
  for (let i = x.length - 1; i >= 0; i--) {
    run = level[i] + keep * (run - level[i]);
    level[i] = Math.sqrt(run) + 1e-4;
    top = Math.max(top, level[i]);
  }
  return x.map((v, i) => v * (level[i] / top) ** -power);
}

// The pitch every 5 ms, and whether the vocal cords are at work there. Read
// first over every pitch a speaker has, then within an octave of this
// speaker's own, so a harmonic is not taken for the voice.
function voice(x, rate) {
  const hop = Math.round(rate / 200);
  const size = Math.round(rate * 0.04);
  const window = hann(size);
  // Read at a third of the rate: pitch lies far below, at a ninth of the work.
  const third = 3;
  const low = below(below(x, 900, rate), 900, rate);
  const count = Math.ceil(x.length / hop);
  const n = Math.floor(size / third);
  const longest = Math.floor(rate / third / 62);
  const shape = Float64Array.from({ length: longest + 1 }, (_, lag) => {
    let sum = 0;
    for (let i = 0; i + lag < n; i++) sum += window[i * third] * window[(i + lag) * third];
    return sum;
  });
  const frames = [];
  let loudest = 0;
  for (let f = 0; f < count; f++) {
    const s = Float64Array.from({ length: n }, (_, i) => (low[f * hop - (size >> 1) + i * third] || 0) * window[i * third]);
    const r = new Float64Array(longest + 1);
    for (let lag = 0; lag <= longest; lag++) for (let i = 0; i + lag < n; i++) r[lag] += s[i] * s[i + lag];
    loudest = Math.max(loudest, r[0]);
    frames.push(r);
  }
  const best = (r, from, to) => {
    let lag = from;
    let same = -1;
    for (let k = from; k <= to; k++) {
      const v = (r[k] / shape[k]) * (shape[0] / (r[0] || 1));
      if (v > same) [same, lag] = [v, k];
    }
    return { lag, same };
  };
  const sure = frames.filter((r) => r[0] > loudest * 1e-3).map((r) => best(r, Math.ceil(rate / third / 420), longest)).filter((b) => b.same > 0.75).map((b) => b.lag).sort((a, b) => a - b);
  if (!sure.length) return null;
  const usual = sure[sure.length >> 1];
  const read = frames.map((r) => ({ ...best(r, Math.max(2, Math.floor(usual / 1.8)), Math.min(longest, Math.ceil(usual * 1.8))), heard: r[0] > loudest * 5e-4 }));
  const middle = (at, reach, of) => read.slice(Math.max(0, at - reach), at + reach + 1).map(of).sort((a, b) => a - b);
  const mid = (list) => list[list.length >> 1];
  const period = read.map((_, i) => mid(middle(i, 3, (b) => b.lag)) * third);
  const voiced = read.map((_, i) => mid(middle(i, 2, (b) => (b.heard && b.same > 0.55 ? 1 : 0))));
  const at = (list) => (sample) => list[clamp(Math.floor(sample / hop), 0, list.length - 1)];
  return { period: at(period), voiced: at(voiced), usual: usual * third };
}

function whisper(x, rate) {
  const heard = voice(x, rate);
  if (!heard) return x;
  const hop = Math.round(rate / 200);
  const size = hop * 4;
  const order = Math.round(rate / 1000) + 2;
  const window = hann(size);
  const out = new Float64Array(x.length + size);
  // Seeded, so the same line is the same clip.
  let seed = 1;
  const breath = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1;
  for (let at = -size; at < x.length; at += hop) {
    let cords = 0;
    for (let i = 0; i < 5; i++) cords += heard.voiced(at + (i * size) / 4) / 5;
    const frame = new Float64Array(size);
    let last = x[at - 1] || 0;
    for (let i = 0; i < size; i++) {
      const v = x[at + i] || 0;
      // A voice falls off toward the treble and breath does not.
      frame[i] = (v - 0.95 * last) * window[i];
      last = v;
      // The consonants stay the speaker's own.
      if (at + i >= 0) out[at + i] += (v * window[i] * (1 - cords)) / 2;
    }
    if (!cords) continue;
    const r = new Float64Array(order + 1);
    for (let k = 0; k <= order; k++) for (let i = k; i < size; i++) r[k] += frame[i] * frame[i - k];
    if (r[0] < 1e-7) continue;
    const power = r[0];
    // Wider resonances: narrow ones ring like a glass.
    for (let k = 0; k <= order; k++) r[k] *= Math.exp(-0.5 * ((2 * Math.PI * 70 * k) / rate) ** 2);
    let error = (r[0] *= 1.0005);
    const a = new Float64Array(order + 1);
    for (let i = 1; i <= order; i++) {
      let sum = r[i];
      for (let j = 1; j < i; j++) sum += a[j] * r[i - j];
      const k = -sum / error;
      const before = a.slice();
      for (let j = 1; j < i; j++) a[j] = before[j] + k * before[i - j];
      a[i] = k;
      error *= 1 - k * k;
    }
    const y = new Float64Array(size);
    let made = 0;
    for (let i = 0; i < size; i++) {
      y[i] = breath();
      for (let j = 1; j <= order && j <= i; j++) y[i] -= a[j] * y[i - j];
      made += (y[i] * window[i]) ** 2;
    }
    const gain = 0.73 * Math.sqrt(power / (made || 1));
    for (let i = 0; i < size; i++) if (at + i >= 0) out[at + i] += (y[i] * window[i] * gain * cords) / 2;
  }
  const breathy = even(above(above(out.subarray(0, x.length), 180, rate), 180, rate), rate, 0.25);
  const gain = (0.8 * loudness(x)) / loudness(breathy);
  return breathy.map((v) => Math.tanh(v * gain));
}

function shout(x, rate) {
  const heard = voice(x, rate);
  if (!heard) return x;
  // A deep voice has further to climb.
  const usual = rate / heard.usual;
  const climb = clamp(1.6 - (usual - 90) * 0.0025, 1.3, 1.6);
  const swing = 1.25;
  const wider = 1.06;
  const still = Math.round(rate / 200);
  const low = below(below(x, 700, rate), 700, rate);
  // A mark on every beat of the cords, at the wave's peak.
  const marks = [];
  let running = false;
  for (let t = 0; t < x.length; ) {
    if (heard.voiced(t)) {
      const period = heard.period(t);
      const reach = (running ? 0.22 : 0.5) * period;
      let peak = Math.round(t);
      for (let i = Math.max(0, Math.floor(t - reach)); i <= Math.min(x.length - 1, t + reach); i++) if (low[i] > low[peak]) peak = i;
      marks.push({ at: peak, period, beat: true });
      t = peak + period;
      running = true;
    } else {
      marks.push({ at: Math.round(t), period: still, beat: false });
      t += still;
      running = false;
    }
  }
  const out = new Float64Array(x.length);
  const weight = new Float64Array(x.length).fill(1e-3);
  let near = 0;
  for (let t = marks[0].at; t < x.length; ) {
    while (near + 1 < marks.length && Math.abs(marks[near + 1].at - t) <= Math.abs(marks[near].at - t)) near++;
    const { at, period, beat } = marks[near];
    const reach = Math.round(period);
    for (let i = -reach; i <= reach; i++) {
      const to = Math.round(t) + i;
      if (to < 0 || to >= x.length) continue;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * i) / (reach + 1));
      const from = at + i * (beat ? wider : 1);
      const base = Math.floor(from);
      out[to] += w * ((x[base] || 0) * (1 - from + base) + (x[base + 1] || 0) * (from - base));
      weight[to] += w;
    }
    t += beat ? rate / Math.min(520, usual * climb * (heard.usual / period) ** swing) : still;
  }
  const higher = above(out.map((v, i) => v / Math.max(0.6, weight[i])), 250, rate);
  const edge = above(higher, 900, rate);
  const front = below(above(higher, 1200, rate), 3800, rate);
  const pushed = even(higher.map((v, i) => v + 1.1 * edge[i] + 0.6 * front[i]), rate, 0.35);
  const drive = 0.35 / loudness(pushed);
  const dense = pushed.map((v) => Math.tanh(v * drive));
  // Twice as loud as the speaker talks: any more and the table reaches for
  // the volume.
  const gain = Math.min((2 * loudness(x)) / loudness(dense), 0.95);
  return dense.map((v) => v * gain);
}

const shaped = { whisper, shout };

import(pathToFileURL(workerData.encoder).href).then(({ Mp3Encoder }) => {
  let pcm = new Int16Array(workerData.pcm);
  const shape = shaped[workerData.how];
  if (shape) {
    pcm = Int16Array.from(shape(Float64Array.from(pcm, (v) => v / 32768), workerData.rate), (v) => Math.round(v * 32767));
  }
  const encoder = new Mp3Encoder(1, workerData.rate, 96);
  const frames = [];
  for (let i = 0; i < pcm.length; i += 1152) frames.push(encoder.encodeBuffer(pcm.subarray(i, i + 1152)));
  frames.push(encoder.flush());
  parentPort.postMessage(Buffer.concat(frames.map((frame) => Buffer.from(frame))));
}).catch(() => parentPort.postMessage(null));
`;

// The deliveries made here, each with the pace its line is read at first.
const SHAPED = { whisper: 1, shout: 0.93 } as const;
export type ShapedDelivery = keyof typeof SHAPED;

export function shapedPace(how: Delivery | undefined): number | undefined {
  return how && how in SHAPED ? SHAPED[how as ShapedDelivery] : undefined;
}

// The MP3 encoder's file, fetched and verified on first use.
export function speechEncoder(): Promise<string> {
  return kokoroRuntimeFile("runtime/lamejs.mjs");
}

// Mono 16-bit little-endian samples as MP3 frames, shaped to `how` first.
// Rejects when the take could not be encoded.
export function encodeSpeech(encoder: string, pcm: Buffer, rate: number, how?: Delivery): Promise<Buffer> {
  const samples = new Int16Array(pcm.length >> 1);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2);
  const worker = new Worker(WORKER_SOURCE, {
    eval: true,
    // Not the parent's flags: an inspector or a loader hook would refuse.
    execArgv: [],
    workerData: { encoder, rate, pcm: samples.buffer, how },
    transferList: [samples.buffer],
  });
  return new Promise<Buffer>((resolve, reject) => {
    const timer = setTimeout(() => done(null), 60_000);
    function done(audio: Uint8Array | null) {
      clearTimeout(timer);
      void worker.terminate();
      if (audio?.length) resolve(Buffer.from(audio));
      else reject(new Error("The speech could not be encoded."));
    }
    worker.once("message", done);
    worker.once("error", () => done(null));
    worker.once("exit", () => done(null));
  });
}
