// The built-in separator: listens to a recording ten seconds at a time as
// it decodes, and finds who spoke when (diarize-logic.ts has the method).
// Runs in the server's own process on the ONNX runtime built-in Whisper
// uses; each window is a few milliseconds of work and the loop yields
// between windows, so a table being played meanwhile is not kept waiting.
// Measured on the AMI meeting corpus (the pull request that added it has
// the table): about two and a half minutes of one CPU core per hour of
// recording, far less than transcribing it.

import { createRequire } from "node:module";
import path from "node:path";
import { decodeRecording } from "@/lib/session-upload/decode";
import type { FoundVoice, SeparationInput, SeparationResult, SpeakerSeparator } from "@/lib/session-upload/separation";
import { normalise } from "./cluster-logic.ts";
import {
  DEFAULT_TUNING,
  FRAME_SHIFT,
  LOCAL_SPEAKERS,
  MIN_ALONE_FRAMES,
  MIN_PRINT_SAMPLES,
  RATE,
  WINDOW,
  gather,
  powersetToLabels,
  separate,
  voiceRanges,
  type WindowResult,
} from "./diarize-logic.ts";
import { FBANK_BINS, fbank } from "./fbank-logic.ts";
import { separationDirectory, separationInstalled } from "./models.ts";
import { sampleSpans } from "./voices-logic.ts";

type Ort = {
  InferenceSession: { create(file: string, options: object): Promise<OrtSession> };
  Tensor: new (type: "float32", data: Float32Array, dims: number[]) => unknown;
};
type OrtSession = {
  inputNames: string[];
  outputNames: string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>>;
  release?: () => Promise<void>;
};

// The runtime the embeddings and built-in Whisper already load, found
// beside the server (as the narration worker finds it, kokoro.ts).
function onnxRuntime(): Ort {
  const bases = [path.join(/*turbopackIgnore: true*/ process.cwd(), "package.json")];
  try {
    bases.push(import.meta.url);
  } catch {
    // The working directory is enough then.
  }
  for (const base of bases) {
    try {
      return createRequire(base)("onnxruntime-node") as Ort;
    } catch {
      // Try the next.
    }
  }
  throw new Error("the ONNX runtime is not installed beside this server");
}

const yieldToOthers = () => new Promise<void>((resolve) => setImmediate(resolve));

async function listen(input: SeparationInput): Promise<SeparationResult> {
  const ort = onnxRuntime();
  const options = { executionProviders: ["cpu"], intraOpNumThreads: 2, interOpNumThreads: 1 };
  const root = separationDirectory();
  const segmentation = await ort.InferenceSession.create(path.join(/*turbopackIgnore: true*/ root, "segmentation.onnx"), options);
  const voiceprint = await ort.InferenceSession.create(path.join(/*turbopackIgnore: true*/ root, "voiceprint.onnx"), options);
  const step = DEFAULT_TUNING.step;
  const windows: WindowResult[] = [];
  // The sound not yet past: from `start` (a window's first sample) on.
  let buffer = new Float32Array(WINDOW * 2);
  let held = 0;
  let start = 0;
  let total = 0;
  // Where the last window heard ends.
  let covered = 0;

  const listenTo = async (window: Float32Array) => {
    const out = await segmentation.run({ [segmentation.inputNames[0]]: new ort.Tensor("float32", window, [1, 1, WINDOW]) });
    const labels = powersetToLabels(out[segmentation.outputNames[0]].data);
    const prints: (Float32Array | null)[] = [];
    const weights: number[] = [];
    for (let k = 0; k < LOCAL_SPEAKERS; k += 1) {
      const { ranges, aloneFrames } = voiceRanges(labels, k, MIN_ALONE_FRAMES);
      const samples = gather(window, ranges);
      if (samples.length < MIN_PRINT_SAMPLES) {
        prints.push(null);
        weights.push(0);
        continue;
      }
      const { frames, features } = fbank(samples);
      const result = await voiceprint.run({ [voiceprint.inputNames[0]]: new ort.Tensor("float32", features, [1, frames, FBANK_BINS]) });
      prints.push(normalise(result[voiceprint.outputNames[0]].data));
      weights.push((aloneFrames * FRAME_SHIFT) / RATE);
    }
    windows.push({ start, labels, prints, weights });
    covered = start + WINDOW;
    await yieldToOthers();
  };

  try {
    for await (const block of decodeRecording(input.audioPath, input.info, { signal: input.signal })) {
      if (input.signal.aborted) throw new Error("cancelled");
      if (held + block.length > buffer.length) {
        const grown = new Float32Array(Math.max(buffer.length * 2, held + block.length));
        grown.set(buffer.subarray(0, held));
        buffer = grown;
      }
      buffer.set(block, held);
      held += block.length;
      total += block.length;
      while (held >= WINDOW) {
        await listenTo(buffer.slice(0, WINDOW));
        buffer.copyWithin(0, step, held);
        held -= step;
        start += step;
      }
      input.onProgress?.(total / RATE);
    }
    // The tail: windows padded with silence until one reaches the end.
    while (held > 0 && covered < total) {
      const window = new Float32Array(WINDOW);
      window.set(buffer.subarray(0, Math.min(held, WINDOW)));
      await listenTo(window);
      buffer.copyWithin(0, step, held);
      held = Math.max(0, held - step);
      start += step;
    }
  } finally {
    await segmentation.release?.();
    await voiceprint.release?.();
  }
  const people = input.people > 0 ? input.people : 0;
  const found = separate(windows, total, { ...DEFAULT_TUNING, clustering: { ...DEFAULT_TUNING.clustering, maxClusters: people } });
  const samples = await takeSamples(input, found.frameSpeaker, found.prints.length);
  const voices: FoundVoice[] = found.prints.map((print, index) => ({ print, seconds: Math.round(found.seconds[index]), sample: samples[index] ?? null }));
  return { voices, frameVoice: found.frameSpeaker };
}

// A few seconds of each voice alone, read in a second pass over the
// recording (decoding is quick) that stops once the last is in hand.
async function takeSamples(input: SeparationInput, frameVoice: Int16Array, count: number): Promise<(Float32Array | null)[]> {
  const spans = sampleSpans(frameVoice, count);
  const out: (Float32Array | null)[] = spans.map((span) => (span ? new Float32Array(span.end - span.start) : null));
  const last = Math.max(0, ...spans.map((span) => span?.end ?? 0));
  if (!last) return out;
  let at = 0;
  for await (const block of decodeRecording(input.audioPath, input.info, { signal: input.signal })) {
    const from = at;
    const to = at + block.length;
    spans.forEach((span, index) => {
      const target = out[index];
      if (!span || !target) return;
      const a = Math.max(from, span.start);
      const b = Math.min(to, span.end);
      if (b > a) target.set(block.subarray(a - from, b - from), a - span.start);
    });
    at = to;
    if (at >= last) break;
  }
  return out;
}

export const builtinSeparator: SpeakerSeparator = {
  ready: separationInstalled,
  separate: listen,
};
