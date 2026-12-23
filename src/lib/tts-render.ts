import { createHash } from "node:crypto";
import { speechVoice, synthesizeSpeech, type TtsBackend } from "@/lib/tts-backend";
import type { SpeechRequest } from "@/lib/tts-segments";

// How a passage's speech requests are run (issue 97). A passage with voices
// is many short requests instead of one long one, so three things keep it
// from costing more time than it used to:
//
//   - requests run a few at a time, across every table at once, and come
//     back to the caller in the order they are heard;
//   - a clip already rendered (the same words, voice and pace on the same
//     server) is not asked for twice, so a retry after one failed line, or a
//     second take after one voice changed, renders only what is missing;
//   - the clips are handed over as they land, so the table can start
//     listening before the last one exists (the live narrations below).
//
// On the Kokoro service this was measured against, a six-line passage took
// 3.4 s one request at a time and 2.3 s two at a time; more than two bought
// nothing, hence the default.

export function speechConcurrency(raw: string | undefined = process.env.TTS_CONCURRENCY): number {
  const asked = Number(raw);
  return Number.isInteger(asked) && asked >= 1 && asked <= 8 ? asked : 2;
}

type Slots = { busy: number; waiting: Array<() => void> };
type Clips = { bytes: number; byKey: Map<string, Buffer>; inFlight: Map<string, Promise<Buffer>> };

export type LiveNarration = {
  campaignId: string;
  chunks: Buffer[];
  state: "open" | "done" | "failed";
  wake: Set<() => void>;
};

declare global {
  var __odmSpeechSlots: Slots | undefined;
  var __odmSpeechClips: Clips | undefined;
  var __odmLiveNarration: Map<string, LiveNarration> | undefined;
}

// First come, first served, so two tables rendering at once take turns
// request by request rather than passage by passage.
async function withSlot<T>(limit: number, work: () => Promise<T>): Promise<T> {
  const slots = (globalThis.__odmSpeechSlots ??= { busy: 0, waiting: [] });
  if (slots.busy >= limit) {
    await new Promise<void>((resolve) => slots.waiting.push(resolve));
  } else {
    slots.busy += 1;
  }
  try {
    return await work();
  } finally {
    const next = slots.waiting.shift();
    if (next) {
      // The slot passes straight to the next in line.
      next();
    } else {
      slots.busy -= 1;
    }
  }
}

const CLIP_CACHE_BYTES = 16 * 1024 * 1024;

function clipKey(request: SpeechRequest, backend: TtsBackend): string {
  return createHash("sha1")
    .update(`${backend.v1}\n${backend.model}\n${speechVoice(request.voice, backend)}\n${request.speed}\n${request.text}`)
    .digest("hex");
}

export type Synthesize = (text: string, voice: string, speed: number, backend: TtsBackend) => Promise<Buffer>;

function renderClip(request: SpeechRequest, backend: TtsBackend, limit: number, synthesize: Synthesize): Promise<Buffer> {
  const clips = (globalThis.__odmSpeechClips ??= { bytes: 0, byKey: new Map(), inFlight: new Map() });
  const key = clipKey(request, backend);
  const kept = clips.byKey.get(key);
  if (kept) {
    // Read again, so it is the last to be dropped.
    clips.byKey.delete(key);
    clips.byKey.set(key, kept);
    return Promise.resolve(kept);
  }
  const running = clips.inFlight.get(key);
  if (running) {
    return running;
  }
  const render = withSlot(limit, () => synthesize(request.text, request.voice, request.speed, backend))
    .then((audio) => {
      rememberClip(key, audio);
      return audio;
    })
    .finally(() => {
      clips.inFlight.delete(key);
    });
  clips.inFlight.set(key, render);
  return render;
}

// The clip joins the cache, and the cache stays within its bytes: the
// oldest clips go first, the one just rendered never does.
function rememberClip(key: string, audio: Buffer): void {
  const clips = (globalThis.__odmSpeechClips ??= { bytes: 0, byKey: new Map(), inFlight: new Map() });
  clips.byKey.set(key, audio);
  clips.bytes += audio.length;
  for (const [oldest, buffer] of clips.byKey) {
    if (clips.bytes <= CLIP_CACHE_BYTES || oldest === key) {
      break;
    }
    clips.byKey.delete(oldest);
    clips.bytes -= buffer.length;
  }
}

// A server that answers progressively: the clip's audio as pieces, in order,
// while it is generated (src/lib/tts-backend.ts synthesizeSpeechStream).
export type SynthesizeStream = (text: string, voice: string, speed: number, backend: TtsBackend) => AsyncGenerator<Buffer>;

// Every request's audio, in order. `onClip` is called with each clip as soon
// as it and all the clips before it exist. The first failure stops the
// passage: nothing new is started, and the error is the caller's.
//
// With `synthesizeStream`, the server answers progressively and the clips are
// handed over piece by piece instead: `onChunk` receives each piece in the
// order the requests are heard, `onClip` is not called, and the return value
// is the same — every request's complete audio, in order, for the passage's
// file. The first failure stops the passage the same way; pieces already
// handed over stay handed over.
export async function renderSpeech(
  requests: SpeechRequest[],
  backend: TtsBackend,
  onClip: (audio: Buffer, index: number) => void = () => undefined,
  options: { concurrency?: number; synthesize?: Synthesize; synthesizeStream?: SynthesizeStream; onChunk?: (audio: Buffer) => void } = {},
): Promise<Buffer[]> {
  if (options.synthesizeStream) {
    const synthesizeStream = options.synthesizeStream;
    return renderSpeechStreaming(requests, backend, { ...options, synthesizeStream });
  }
  const limit = options.concurrency ?? speechConcurrency();
  const synthesize = options.synthesize ?? synthesizeSpeech;
  const settled = requests.map(() => {
    let resolve!: (audio: Buffer) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<Buffer>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    // A clip that fails after the passage already gave up has no one left
    // to tell.
    promise.catch(() => undefined);
    return { promise, resolve, reject };
  });
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < requests.length) {
      const index = next;
      next += 1;
      try {
        settled[index].resolve(await renderClip(requests[index], backend, limit, synthesize));
      } catch (error) {
        failed = true;
        settled[index].reject(error);
      }
    }
  };
  for (let count = 0; count < Math.min(limit, requests.length); count += 1) {
    void worker();
  }
  const clips: Buffer[] = [];
  for (let index = 0; index < requests.length; index += 1) {
    const audio = await settled[index].promise;
    clips.push(audio);
    onClip(audio, index);
  }
  return clips;
}

// The same order and cache for a server that answers progressively. Each
// request's pieces are handed to onChunk in the order the requests are
// heard: a piece that arrives while an earlier request is still being read
// out waits in its request's queue, so the table never hears the second
// line before the first. A clip the cache already holds — or one another
// request with the same words is rendering right now — is handed over
// whole: its audio exists (or is arriving at another seat of the passage)
// and there is nothing left to stream.
async function renderSpeechStreaming(
  requests: SpeechRequest[],
  backend: TtsBackend,
  options: { concurrency?: number; synthesizeStream: SynthesizeStream; onChunk?: (audio: Buffer) => void },
): Promise<Buffer[]> {
  const limit = options.concurrency ?? speechConcurrency();
  const synthesizeStream = options.synthesizeStream;
  const onChunk = options.onChunk ?? (() => undefined);
  type Seat = { chunks: Buffer[]; audio: Buffer | null; error: unknown; waking: Set<() => void> };
  const seats: Seat[] = requests.map(() => ({ chunks: [], audio: null, error: null, waking: new Set() }));
  const wake = (seat: Seat) => {
    for (const resume of [...seat.waking]) {
      resume();
    }
    seat.waking.clear();
  };
  // One seat per request, rendered a few at a time exactly as the buffered
  // path renders them: the slot queue is the passage's order, and a seat
  // reading its pieces out holds no longer than a seat waiting for a whole
  // clip would have.
  let failed = false;
  let next = 0;
  const worker = async () => {
    while (!failed && next < requests.length) {
      const index = next;
      next += 1;
      const seat = seats[index];
      const deliver = (chunk: Buffer) => {
        seat.chunks.push(chunk);
        wake(seat);
      };
      try {
        seat.audio = await streamClip(requests[index], backend, limit, deliver, synthesizeStream);
      } catch (error) {
        failed = true;
        seat.error = error;
      }
      wake(seat);
    }
  };
  for (let count = 0; count < Math.min(limit, requests.length); count += 1) {
    void worker();
  }
  const clips: Buffer[] = [];
  for (const seat of seats) {
    for (;;) {
      while (seat.chunks.length) {
        onChunk(seat.chunks.shift()!);
      }
      if (seat.audio) {
        break;
      }
      if (seat.error) {
        throw seat.error;
      }
      await new Promise<void>((resolve) => seat.waking.add(resolve));
    }
    clips.push(seat.audio!);
  }
  return clips;
}

// One request's audio, streamed into its seat as the server generates it and
// cached whole for the next passage that asks the same words. A seat whose
// words another seat is already rendering waits for that render and takes the
// whole of it: the server is asked once, and the second seat's place in the
// passage still hears the line.
function streamClip(
  request: SpeechRequest,
  backend: TtsBackend,
  limit: number,
  deliver: (chunk: Buffer) => void,
  synthesizeStream: SynthesizeStream,
): Promise<Buffer> {
  const clips: Clips = (globalThis.__odmSpeechClips ??= { bytes: 0, byKey: new Map(), inFlight: new Map() });
  const key = clipKey(request, backend);
  const kept = clips.byKey.get(key);
  if (kept) {
    // Read again, so it is the last to be dropped.
    clips.byKey.delete(key);
    clips.byKey.set(key, kept);
    deliver(kept);
    return Promise.resolve(kept);
  }
  const running = clips.inFlight.get(key);
  if (running) {
    return running.then((audio) => {
      deliver(audio);
      return audio;
    });
  }
  const render = withSlot(limit, async () => {
    const parts: Buffer[] = [];
    for await (const chunk of synthesizeStream(request.text, request.voice, request.speed, backend)) {
      parts.push(chunk);
      deliver(chunk);
    }
    return Buffer.concat(parts);
  })
    .then((audio) => {
      rememberClip(key, audio);
      return audio;
    })
    .finally(() => {
      clips.inFlight.delete(key);
    });
  clips.inFlight.set(key, render);
  return render;
}

// Narration still being rendered, by message id. The audio route answers a
// request for a passage found here with the clips so far and then each new
// one as it lands, which is what lets a table hear the first line while the
// last is still being made.
function liveNarrations(): Map<string, LiveNarration> {
  return (globalThis.__odmLiveNarration ??= new Map());
}

export function openLiveNarration(campaignId: string, messageId: string): LiveNarration {
  const live: LiveNarration = { campaignId, chunks: [], state: "open", wake: new Set() };
  liveNarrations().set(messageId, live);
  return live;
}

function wake(live: LiveNarration) {
  const waiting = [...live.wake];
  live.wake.clear();
  for (const resume of waiting) {
    resume();
  }
}

export function pushLiveNarration(live: LiveNarration, audio: Buffer) {
  live.chunks.push(audio);
  wake(live);
}

// Done or failed, the passage stops being live: whoever is already
// listening hears it out (or is cut off), and the next request is answered
// from the file.
export function closeLiveNarration(messageId: string, live: LiveNarration, state: "done" | "failed") {
  live.state = state;
  if (liveNarrations().get(messageId) === live) {
    liveNarrations().delete(messageId);
  }
  wake(live);
}

export function liveNarrationStream(campaignId: string, messageId: string): ReadableStream<Uint8Array> | null {
  const live = liveNarrations().get(messageId);
  if (!live || live.campaignId !== campaignId || live.state !== "open") {
    return null;
  }
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        if (sent < live.chunks.length) {
          controller.enqueue(new Uint8Array(live.chunks[sent]));
          sent += 1;
          return;
        }
        if (live.state === "done") {
          controller.close();
          return;
        }
        if (live.state === "failed") {
          controller.error(new Error("Narration failed."));
          return;
        }
        await new Promise<void>((resolve) => live.wake.add(resolve));
      }
    },
  });
}
