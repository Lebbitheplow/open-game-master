import { Worker } from "node:worker_threads";
import { kokoroRuntimeFile } from "@/lib/kokoro-install";
import { SpeechEmptyError, SpeechEncodingError, SpeechHttpError, upstreamDetail } from "@/lib/speech-errors";

// The native Fish Audio S2-Pro door (src/lib/tts-backend.ts's "s2pro" kind).
// The server's own contract, in short: POST /v1/tts answers with
// Transfer-Encoding: chunked and delivers audio while the engine generates —
// raw S16LE PCM at 44,100 Hz mono for "format": "pcm" — and a client that
// stops reading is disconnected once its per-write budget is spent, so the
// socket is drained continuously and never held.
//
// The table hears MP3, because the player, the live stream and the saved
// passage all expect concatenable MP3 frames (the same rule src/lib/tts-
// realtime.ts keeps). The PCM is therefore encoded on the way through, by
// the host's pinned lamejs download in a worker of its own: lamejs is LAME
// (LGPL-3.0), so it is the copy the host fetched (src/lib/kokoro-assets.ts
// says why), never a dependency the bundler could resolve, and encoding a
// long clip takes seconds of CPU that stay off the event loop every table
// shares.
//
// Chunks are posted to the worker as they are read and its MP3 frames are
// yielded as they come back: the worker's own queue is the buffer between a
// fast generator and a JS encoder, bounded by what one clip can hold.

const S2PRO_SAMPLE_RATE = 44_100;

// What one passage may hold: about twelve minutes of mono s16. A request is
// cut to a paragraph or a snippet long before this (src/lib/tts-segments.ts);
// the cap is a guard against a server that never finishes, not a limit a
// real passage approaches.
const MAX_PCM_BYTES = 64 * 1024 * 1024;

// The encoder's program, CommonJS text the worker evaluates, as
// src/lib/tts-realtime.ts runs its one-shot take through: incremental where
// that one is whole. Messages are queued until the encoder import settles,
// so PCM posted the moment the worker opens is never dropped; "end" flushes
// the last partial frame, and every response the main thread waits for is
// posted in order.
const STREAM_ENCODER_SOURCE = String.raw`
const { parentPort, workerData } = require("node:worker_threads");
const { pathToFileURL } = require("node:url");
const backlog = [];
let drain = null;
parentPort.on("message", (msg) => {
  if (drain) drain(msg);
  else backlog.push(msg);
});
import(pathToFileURL(workerData.encoder).href)
  .then(({ Mp3Encoder }) => {
    const encoder = new Mp3Encoder(1, workerData.rate, 96);
    let pending = new Int16Array(0);
    drain = (msg) => {
      if (msg.type === "end") {
        const tail = encoder.flush();
        if (tail.length) parentPort.postMessage({ type: "mp3", frames: [Buffer.from(tail)] });
        parentPort.postMessage({ type: "done" });
        return;
      }
      const chunk = new Int16Array(msg.samples);
      const merged = new Int16Array(pending.length + chunk.length);
      merged.set(pending, 0);
      merged.set(chunk, pending.length);
      const whole = Math.floor(merged.length / 1152) * 1152;
      const frames = [];
      for (let i = 0; i < whole; i += 1152) {
        frames.push(Buffer.from(encoder.encodeBuffer(merged.subarray(i, i + 1152))));
      }
      pending = merged.slice(whole);
      if (frames.length) parentPort.postMessage({ type: "mp3", frames });
    };
    for (const queued of backlog.splice(0)) drain(queued);
  })
  .catch(() => parentPort.postMessage({ type: "failed" }));
`;

export type S2proRequest = {
  // The server's /v1 root (src/lib/tts-backend.ts v1Root).
  v1: string;
  // Bearer key, only for a server started with --token.
  apiKey: string;
  text: string;
  // A registry voice, or "" for the server's zero-shot generation.
  voice: string;
  timeoutMs: number;
};

// One clip of speech as MP3 frames, in order, while the server generates.
// The encoder is in place before the request opens: a missing one costs no
// generation, and the table is told in words that say what to do.
export async function* s2proSpeech(request: S2proRequest): AsyncGenerator<Buffer> {
  const encoder = await kokoroRuntimeFile("runtime/lamejs.mjs").catch(() => {
    throw new SpeechEncodingError("The host could not download or verify the MP3 encoder. Check its connection and free space, then try again.");
  });
  const response = await fetch(`${request.v1}/tts`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(request.apiKey ? { Authorization: `Bearer ${request.apiKey}` } : {}),
    },
    // The server's long-form manners stay its own defaults: a passage is
    // split at sentence boundaries, generated a few chunks at a time, and
    // streamed back in order with normalized joins.
    body: JSON.stringify({ text: request.text, ...(request.voice ? { voice: request.voice } : {}), format: "pcm", stream: true }),
    signal: AbortSignal.timeout(request.timeoutMs),
  });
  if (!response.ok) {
    throw new SpeechHttpError(response.status, upstreamDetail(await response.text().catch(() => "")));
  }
  if (!response.body) {
    throw new SpeechEmptyError();
  }
  yield* encodeWhileReading(response.body, encoder);
}

// The socket and the encoder, read together: every PCM byte the server sends
// is posted to the worker (a copy per chunk — the transfer would detach the
// carry-over buffer the odd trailing byte waits in), and every MP3 frame the
// worker answers with is yielded to whoever is listening. Neither side is
// ever held waiting for the other: the socket is drained continuously (the
// server disconnects a stalled reader) and the encoder's queue is the only
// buffer, bounded by what one clip can hold.
async function* encodeWhileReading(body: ReadableStream<Uint8Array>, encoder: string): AsyncGenerator<Buffer> {
  const worker = new Worker(STREAM_ENCODER_SOURCE, {
    eval: true,
    // Not the parent's flags: an inspector or a loader hook would refuse.
    execArgv: [],
    workerData: { encoder, rate: S2PRO_SAMPLE_RATE },
  });
  const frames: Buffer[] = [];
  const waiters: Array<() => void> = [];
  let encoded = false;
  let exited = false;
  let socketDone = false;
  let readFailure: unknown = null;
  let encoderFailure: Error | null = null;
  const wake = () => {
    for (const resume of waiters.splice(0)) resume();
  };
  worker.on("message", (msg: { type: "mp3"; frames?: Buffer[] } | { type: "done" }) => {
    if (msg.type === "mp3") {
      // One entry per batch the worker answered with: a piece for the table
      // worth about one read of the socket, not one MP3 frame at a time.
      const batch = msg.frames ?? [];
      if (batch.length) {
        frames.push(Buffer.concat(batch));
      }
    } else if (msg.type === "done") {
      encoded = true;
    } else {
      encoderFailure ??= new SpeechEncodingError("The narration arrived but could not be encoded. Try again.");
    }
    wake();
  });
  worker.on("error", (error: unknown) => {
    encoderFailure ??= error instanceof Error ? error : new Error(String(error));
    wake();
  });
  worker.on("exit", () => {
    exited = true;
    wake();
  });

  const reader = body.getReader();
  let pcmBytes = 0;
  let carried = Buffer.alloc(0);
  const pump = (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        pcmBytes += value.length;
        if (pcmBytes > MAX_PCM_BYTES) {
          throw new SpeechEncodingError("The narration stream grew past what one passage may hold.");
        }
        const next = carried.length ? Buffer.concat([carried, Buffer.from(value)]) : Buffer.from(value);
        // Whole 16-bit samples only: an odd trailing byte waits for its partner.
        const whole = next.length - (next.length % 2);
        if (whole) {
          const samples = next.subarray(0, whole);
          worker.postMessage({ type: "pcm", samples: samples.buffer.slice(samples.byteOffset, samples.byteOffset + samples.byteLength) });
        }
        carried = Buffer.from(next.subarray(whole));
      }
      socketDone = true;
      worker.postMessage({ type: "end" });
    } catch (error) {
      readFailure = error;
      await reader.cancel().catch(() => undefined);
    } finally {
      wake();
    }
  })();

  let yielded = 0;
  try {
    for (;;) {
      while (frames.length) {
        yield frames.shift()!;
        yielded += 1;
      }
      if (readFailure) throw readFailure;
      if (encoderFailure) throw encoderFailure;
      if (exited && !encoded) {
        throw encoderFailure ?? new SpeechEncodingError("The narration arrived but could not be encoded. Try again.");
      }
      if (socketDone && encoded) {
        break;
      }
      await new Promise<void>((resume) => waiters.push(resume));
    }
  } finally {
    // Unblock a pump still waiting on the socket, let it wind down, and
    // leave the worker nothing to outlive.
    await reader.cancel().catch(() => undefined);
    await pump.catch(() => undefined);
    worker.terminate();
  }
  if (!yielded) {
    throw new SpeechEmptyError();
  }
}
