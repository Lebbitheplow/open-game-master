import { Worker } from "node:worker_threads";
import type { Delivery } from "@/lib/dm/delivery-logic";
import { kokoroRuntimeFile } from "@/lib/kokoro-install";

// Raw speech made into the MP3 the table hears, and, for a voice that takes
// no direction, made into the delivery its line asks for on the way.
//
// Kokoro reads every line in one manner: its server offers a pace and a
// volume and nothing else, and a quiet voice is not a whisper. A whisper is
// speech with no vocal cords in it, so that is what is made here: each 40 ms
// of the voice is reduced to the shape of the mouth that spoke it (linear
// prediction), and breath is sent through that shape instead of the voice's
// own tone. The words, the timing and the character stay the speaker's. A
// shout is the same voice pushed: brighter, denser and louder.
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
// Peaks are bent, never cut off square.
const louder = (x, gain) => x.map((v) => Math.tanh(v * gain));

function whisper(x, rate) {
  const half = Math.round(rate * 0.02);
  const size = half * 2;
  const order = Math.round(rate / 1000) + 4;
  const window = Float64Array.from({ length: size }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / size));
  const out = new Float32Array(x.length + size);
  // Seeded, so the same line is the same clip.
  let seed = 1;
  const breath = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2147483648 - 1;
  for (let at = 0; at < x.length; at += half) {
    const frame = new Float64Array(size);
    let last = at ? x[at - 1] : 0;
    for (let i = 0; i < size; i++) {
      const v = x[at + i] || 0;
      // A voice falls off toward the treble and breath does not.
      frame[i] = (v - 0.9 * last) * window[i];
      last = v;
    }
    const r = new Float64Array(order + 1);
    for (let k = 0; k <= order; k++) for (let i = k; i < size; i++) r[k] += frame[i] * frame[i - k];
    if (r[0] < 1e-7) continue;
    let error = (r[0] *= 1.0001);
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
    const gain = Math.sqrt((error / size) * 6);
    const y = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      y[i] = gain * breath();
      for (let j = 1; j <= order && j <= i; j++) y[i] -= a[j] * y[i - j];
      out[at + i] += y[i] * window[i];
    }
  }
  return out.subarray(0, x.length);
}

function shout(x) {
  let last = 0;
  return x.map((v) => {
    const edge = v - 0.85 * last;
    last = v;
    return v + 1.1 * edge;
  });
}

const shaped = {
  whisper: (x, rate) => {
    const breath = whisper(x, rate);
    return louder(breath, (0.8 * loudness(x)) / loudness(breath));
  },
  shout: (x) => {
    const pushed = shout(x);
    return louder(pushed, (2.6 * loudness(x)) / loudness(pushed));
  },
  soft: (x) => louder(x, 0.6),
  laugh: (x) => louder(x, 1.15),
  cry: (x) => louder(x, 0.75),
  angry: (x) => louder(shout(x), 1),
  afraid: (x) => louder(x, 0.75),
};

import(pathToFileURL(workerData.encoder).href).then(({ Mp3Encoder }) => {
  let pcm = new Int16Array(workerData.pcm);
  const shape = shaped[workerData.how];
  if (shape) {
    pcm = Int16Array.from(shape(Float32Array.from(pcm, (v) => v / 32768), workerData.rate), (v) => Math.round(v * 32767));
  }
  const encoder = new Mp3Encoder(1, workerData.rate, 96);
  const frames = [];
  for (let i = 0; i < pcm.length; i += 1152) frames.push(encoder.encodeBuffer(pcm.subarray(i, i + 1152)));
  frames.push(encoder.flush());
  parentPort.postMessage(Buffer.concat(frames.map((frame) => Buffer.from(frame))));
}).catch(() => parentPort.postMessage(null));
`;

// The pace a delivery is read at, for a voice that takes no other direction.
export const DELIVERY_PACE: Record<Delivery, number> = {
  whisper: 0.92,
  soft: 0.95,
  shout: 1.06,
  laugh: 1.06,
  cry: 0.88,
  angry: 1.05,
  afraid: 1.1,
};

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
