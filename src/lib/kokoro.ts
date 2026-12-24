import path from "node:path";
import { Worker } from "node:worker_threads";
import { kokoroDirectory, kokoroInstalled } from "./kokoro-install.ts";
import { builtinVoice, kokoroParts } from "./kokoro-logic.ts";

// The worker's program, CommonJS text the worker evaluates, as
// src/lib/image-variants.ts runs its codecs. A worker file under src/ is gone
// from the desktop app, whose payload keeps no source, and the phonemizer and
// MP3 encoder it loads arrive with the model (src/lib/kokoro-assets.ts says
// why), so only the ONNX runtime the embeddings already ship is resolved
// beside the server. The model, phonemizer and encoder stay off the server's
// event loop, and nothing here reaches the network.
const WORKER_SOURCE = String.raw`
const { parentPort, workerData } = require("node:worker_threads");
const { readFile } = require("node:fs/promises");
const path = require("node:path");
const { createRequire } = require("node:module");
const { pathToFileURL } = require("node:url");

function onnxRuntime(bases) {
  for (const base of bases) {
    try {
      return createRequire(base)("onnxruntime-node");
    } catch {}
  }
  throw new Error("the ONNX runtime is not installed beside this server");
}

const root = workerData.directory;
const load = (file) => import(pathToFileURL(path.join(root, "runtime", file)).href);

const engine = (async () => {
  const { InferenceSession, Tensor } = onnxRuntime(workerData.bases);
  const { phonemize } = await load("phonemizer.mjs");
  const { Mp3Encoder } = await load("lamejs.mjs");
  const { model: { vocab } } = JSON.parse(await readFile(path.join(root, "tokenizer.json"), "utf8"));
  const model = await InferenceSession.create(path.join(root, "onnx/model_quantized.onnx"), {
    executionProviders: ["cpu"],
    intraOpNumThreads: 2,
    interOpNumThreads: 1,
  });
  return { Tensor, phonemize, Mp3Encoder, vocab, model };
})();

const voices = new Map();
async function styleFor(Tensor, parts, length) {
  // Each row in a voice file describes a different utterance length.
  const style = new Float32Array(256);
  for (const { id, weight } of parts) {
    if (!voices.has(id)) {
      const bytes = await readFile(path.join(root, "voices", id + ".bin"));
      voices.set(id, new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
    }
    const vector = voices.get(id);
    for (let i = 0; i < style.length; i++) style[i] += vector[length * 256 + i] * weight;
  }
  return new Tensor("float32", style, [1, style.length]);
}

async function phones(phonemize, text, accent) {
  // eSpeak drops punctuation. Preserve the pauses for Kokoro, including
  // those around dialogue, and keep numbers such as 3.5 in one piece.
  const pieces = text.replace(/\s+/g, " ").split(/([;:!?…"“”,\u2014]|\.(?!\d))/u);
  let result = "";
  for (const [i, piece] of pieces.entries()) {
    if (i % 2 || !piece.trim()) result += piece;
    else {
      if (piece.startsWith(" ")) result += " ";
      result += (await phonemize(piece, accent)).join(" ");
      if (piece.endsWith(" ")) result += " ";
    }
  }
  return result.replaceAll("ʲ", "j").replaceAll("r", "ɹ").replaceAll("x", "k").replaceAll("ɬ", "l").trim();
}

async function speak({ input, parts, speed, raw }) {
  const { Tensor, phonemize, Mp3Encoder, vocab, model } = await engine;
  const accent = parts[0].id.startsWith("b") ? "en" : "en-us";
  const symbols = Array.from(await phones(phonemize, input, accent)).filter((c) => Object.hasOwn(vocab, c));
  if (!symbols.length) throw new Error("Empty pronunciation");
  const encoder = new Mp3Encoder(1, 24000, 96);
  const buffers = [];
  // A table's speech segments can still exceed the model's context in
  // phonemes. Split at a space when possible and keep every token.
  while (symbols.length) {
    const space = symbols.lastIndexOf(" ", 508);
    const count = symbols.length > 509 && space > 250 ? space + 1 : 509;
    const ids = symbols.splice(0, count).map((c) => vocab[c]);
    const tokens = BigInt64Array.from([0, ...ids, 0], BigInt);
    const { waveform } = await model.run({
      input_ids: new Tensor("int64", tokens, [1, tokens.length]),
      style: await styleFor(Tensor, parts, ids.length),
      speed: new Tensor("float32", [speed], [1]),
    });
    const pcm = Int16Array.from(waveform.data, (v) => Math.round(32767 * Math.min(1, Math.max(-1, v))));
    if (raw) {
      buffers.push(Buffer.from(pcm.buffer));
      continue;
    }
    for (let i = 0; i < pcm.length; i += 1152) {
      buffers.push(encoder.encodeBuffer(pcm.subarray(i, i + 1152)));
    }
  }
  if (raw) return Buffer.concat(buffers);
  buffers.push(encoder.flush());
  return Buffer.concat(buffers.map((chunk) => Buffer.from(chunk)));
}

parentPort.on("message", async (job) => {
  try {
    parentPort.postMessage(await speak(job));
  } catch {
    parentPort.postMessage(null);
  }
});
`;

// Where the worker looks for the ONNX runtime: beside the working directory,
// then beside the bundled server, for a process started elsewhere.
function resolutionBases(): string[] {
  const bases = [path.join(/*turbopackIgnore: true*/ process.cwd(), "package.json")];
  try {
    bases.push(import.meta.url);
  } catch {
    // Not every runtime exposes it; the working directory is enough then.
  }
  return bases;
}

type Engine = {
  worker?: Worker;
  idle?: NodeJS.Timeout;
  queue: Promise<void>;
};

declare global {
  var __odmKokoroEngine: Engine | undefined;
}

function createWorker(engine: Engine) {
  const worker = new Worker(WORKER_SOURCE, {
    eval: true,
    // Not the parent's flags: an inspector or a loader hook would refuse.
    execArgv: [],
    workerData: { directory: kokoroDirectory(), bases: resolutionBases() },
  });
  worker.on("exit", () => {
    if (engine.worker === worker) engine.worker = undefined;
  });
  return worker;
}

// Only one request owns the worker at a time. Release its model after an
// idle spell so a paused table does not keep a second AI model in memory.
function render(engine: Engine, input: string, voice: string, speed: number, raw: boolean) {
  clearTimeout(engine.idle);
  const worker = engine.worker ??= createWorker(engine);
  return new Promise<Buffer>((resolve, reject) => {
    const timer = setTimeout(failed, 120_000);
    function failed() { done(null); }
    function done(audio: Uint8Array | null) {
      clearTimeout(timer);
      worker.off("message", done);
      worker.off("error", failed);
      worker.off("exit", failed);
      if (!audio?.length) {
        engine.worker = undefined;
        void worker.terminate();
        reject(new Error("Built-in Kokoro could not read this passage."));
        return;
      }
      engine.idle = setTimeout(() => {
        if (engine.worker === worker) {
          engine.worker = undefined;
          void worker.terminate();
        }
      }, 5 * 60_000);
      engine.idle.unref();
      worker.unref();
      resolve(Buffer.from(audio));
    }
    worker.ref();
    worker.once("message", done);
    worker.once("error", failed);
    worker.once("exit", failed);
    worker.postMessage({ input, parts: kokoroParts(builtinVoice(voice)), speed, raw });
  });
}

// MP3, or with `raw` the samples themselves (mono, 16 bits, KOKORO_RATE) for
// src/lib/speech-shape.ts to shape.
export const KOKORO_RATE = 24_000;

export function speakKokoro(input: string, voice: string, speed: number, raw = false) {
  if (!kokoroInstalled()) throw new Error("Download built-in Kokoro in Admin > Speech first.");
  const engine: Engine = globalThis.__odmKokoroEngine ??= { queue: Promise.resolve() };
  const job = engine.queue.then(() => render(engine, input, voice, speed, raw));
  engine.queue = job.then(() => {}, () => {});
  return job;
}
