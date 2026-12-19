// Local CPU embeddings: MiniLM by default (384-dim), a multilingual model when
// the server's language is not English, EMBEDDING_MODEL over both (src/lib/
// language/server-language.ts), via @huggingface/transformers ONNX, weights
// cached under models/embeddings so the app stays fully on-device. CPU-only
// by design: the iGPU belongs to the DM model. The pipeline loads lazily on
// first use and all embed calls run through one serial queue so background
// indexing never fans out across every core mid-turn.

import path from "node:path";
import type { DataType } from "@huggingface/transformers";
import { serverEnv } from "./server-env.ts";
import { sweepAbandonedParts } from "./embedding-cache.ts";
import { embeddingModelFor, type EmbeddingModelChoice } from "./language/server-language.ts";
import type { TableLanguage } from "./schemas/game-settings-options.ts";

export const EMBEDDING_DIM = 384;

// The weight files transformers.js can select for CPU. "auto" is left out on
// purpose: it resolves from the model's own config, so the same setting could
// name different weights after a model update.
const KNOWN_DTYPES: ReadonlySet<string> = new Set([
  "fp32", "fp16", "int8", "uint8", "q8", "q4", "q2", "q1", "q4f16", "q2f16", "q1f16", "bnb4",
]);

// transformers.js would quietly load fp32 for a dtype it does not know. That
// is fine for loading but not for the index key below: "Q8" and "q8" must not
// read as two different models, and a typo must not trigger a full re-embed
// while fp32 weights are what actually run.
export function resolveEmbeddingDtype(raw: string): DataType {
  const value = raw.trim().toLowerCase();
  if (!value) {
    return "fp32";
  }
  if (KNOWN_DTYPES.has(value)) {
    return value as DataType;
  }
  console.warn(`[embeddings] Unknown EMBEDDING_DTYPE "${raw}"; using fp32.`);
  return "fp32";
}

// What the operator pinned in .env.server, read once at start like every
// other start-up setting.
const PINNED = { model: serverEnv("EMBEDDING_MODEL"), dtype: serverEnv("EMBEDDING_DTYPE") };

declare global {
  // The server's language (global config serverLanguage), set at boot and on
  // every admin save (src/lib/dm/embedding-reindex.ts applyServerLanguage).
  // On globalThis because route bundles and instrumentation each load their
  // own copy of this module.
  var __odmEmbeddingLanguage: TableLanguage | undefined;
}

// The model the GM's memory reads with now.
// Resolved once per language, so an unknown EMBEDDING_DTYPE is warned about
// once and not on every embed.
const RESOLVED = new Map<TableLanguage, EmbeddingModelChoice & { dtype: DataType }>();

export function embeddingModel(): EmbeddingModelChoice & { dtype: DataType } {
  const language = globalThis.__odmEmbeddingLanguage ?? "english";
  let resolved = RESOLVED.get(language);
  if (!resolved) {
    const choice = embeddingModelFor(language, PINNED);
    resolved = { ...choice, dtype: resolveEmbeddingDtype(choice.dtype) };
    RESOLVED.set(language, resolved);
  }
  return resolved;
}

export function embeddingModelId(): string {
  return embeddingModel().id;
}

// Vectors from two models compare without error but rank at random, so the
// database records which model and dtype built its vectors (src/lib/dm/
// embedding-reindex.ts) and re-embeds everything when this key changes.
export function embeddingKey(): string {
  const { id, dtype } = embeddingModel();
  return `${id}@${dtype}`;
}

// Points the GM's memory at the model this language reads with. True when
// that is another model than before: the loaded pipeline is dropped so the
// next embed loads the new one (the caller re-embeds what was stored).
export function setEmbeddingLanguage(language: TableLanguage): boolean {
  const before = embeddingKey();
  globalThis.__odmEmbeddingLanguage = language;
  if (embeddingKey() === before) {
    return false;
  }
  globalThis.__odmEmbedderPromise = undefined;
  globalThis.__odmEmbedderFailure = undefined;
  return true;
}
// Every database indexed before the key was recorded was built by the
// original hard-coded model at its default fp32 weights.
export const LEGACY_EMBEDDING_KEY = "Xenova/all-MiniLM-L6-v2@fp32";

// Whether vectors stored under `stored` (null: never recorded) are unusable
// with the configured model.
export function embeddingIndexStale(stored: string | null, current = embeddingKey()): boolean {
  return (stored ?? LEGACY_EMBEDDING_KEY) !== current;
}

type Embedder = (
  texts: string[],
  options: { pooling: "mean"; normalize: boolean },
) => Promise<{ tolist(): number[][] }>;

// `dropped`: the caller stopped waiting before the task began, so it is
// skipped rather than run for nobody.
type EmbedTask = { run: () => Promise<void>; dropped?: boolean };

// A foreground embed (a turn's search query, search_lore, recall) waits this
// long, then the caller's keyword fallback carries on (issue #383: an
// embedder that never answered held the turn, and every turn after it,
// forever). Background indexing waits as long as it takes.
const FOREGROUND_EMBED_TIMEOUT_MS = 20_000;
// One task holding the serial queue this long with nothing moving has hung;
// the queue moves on and the embedder is treated as failed (the load backoff
// below). A download still taking bytes is moving: declared hung on a slow
// line, a second download started beside it after the backoff.
const EMBED_TASK_CEILING_MS = 5 * 60_000;
// However much is still moving, a task holds the queue no longer than this:
// a line that trickles a chunk a minute keeps a download "moving" forever,
// and every index batch and turn's search would wait behind it.
const EMBED_TASK_MAX_MS = 60 * 60_000;

declare global {
  var __odmEmbedTimeouts: { foregroundMs: number; ceilingMs: number; maxMs: number } | undefined;
}

function embedTimeouts() {
  return (globalThis.__odmEmbedTimeouts ??= {
    foregroundMs: FOREGROUND_EMBED_TIMEOUT_MS,
    ceilingMs: EMBED_TASK_CEILING_MS,
    maxMs: EMBED_TASK_MAX_MS,
  });
}

// Tests run the deadlines fast.
export function configureEmbedTimeouts(settings: { foregroundMs?: number; ceilingMs?: number; maxMs?: number }): void {
  Object.assign(embedTimeouts(), Object.fromEntries(Object.entries(settings).filter(([, value]) => value !== undefined)));
}

export class EmbedTimeout extends Error {
  constructor(ms: number) {
    super(`The embedding model did not answer within ${ms < 1000 ? `${ms} ms` : `${Math.round(ms / 1000)} s`}.`);
    this.name = "EmbedTimeout";
  }
}

// A load that failed, and when: the next attempt waits out a backoff
// instead of every embed call either retrying a broken download at once or,
// as before, reusing the one rejected promise until the server restarted.
type LoadFailure = { at: number; failures: number; permanent: boolean; error: unknown };

// Survives dev-mode HMR, same pattern as the DM queues.
declare global {
  var __odmEmbedderPromise: Promise<Embedder> | undefined;
  var __odmEmbedderFailure: LoadFailure | undefined;
  var __odmEmbedTasks: { foreground: EmbedTask[]; background: EmbedTask[]; running: boolean } | undefined;
  // When the model load last showed signs of life (a downloaded chunk).
  var __odmEmbedderProgressAt: number | undefined;
  // The load whose chunks count as that sign: one the queue gave up on may
  // still be downloading, and its bytes must not keep a later task alive.
  var __odmEmbedderLoad: object | undefined;
}

// bufferToVector reads a stored vector of any other size as "not indexed
// yet", so a wrong-size model would switch semantic search off without error.
export function checkEmbeddingDim(modelId: string, size: number): void {
  if (size !== EMBEDDING_DIM) {
    throw new Error(
      `Embedding model ${modelId} produces ${size}-dim vectors; only ${EMBEDDING_DIM}-dim models are supported.`,
    );
  }
}

// Bytes of one model file arriving, for npm run fetch-model to show.
export type EmbedDownloadProgress = { file: string; loaded: number; total: number };

async function loadEmbedder(onDownload?: (progress: EmbedDownloadProgress) => void): Promise<Embedder> {
  const { pipeline, env } = await import("@huggingface/transformers");
  env.cacheDir = path.join(/*turbopackIgnore: true*/ process.cwd(), "models", "embeddings");
  sweepAbandonedParts(env.cacheDir);
  const { id, dtype } = embeddingModel();
  const load = {};
  globalThis.__odmEmbedderLoad = load;
  globalThis.__odmEmbedderProgressAt = Date.now();
  const pipe = (await pipeline("feature-extraction", id, {
    dtype,
    progress_callback: (info) => {
      if (globalThis.__odmEmbedderLoad === load) {
        globalThis.__odmEmbedderProgressAt = Date.now();
      }
      if (info.status === "progress") {
        onDownload?.({ file: info.file, loaded: info.loaded, total: info.total });
      }
    },
  })) as unknown as Embedder;
  const probe = await pipe(["probe"], { pooling: "mean", normalize: true });
  checkEmbeddingDim(id, probe.tolist()[0].length);
  return pipe;
}

// A first failed load is retried after a minute, then two, four, up to half
// an hour; a successful load clears the record.
const LOAD_RETRY_MS = 60_000;
const LOAD_RETRY_MAX_MS = 30 * 60_000;

export function embedLoadRetryDelay(failures: number): number {
  return Math.min(LOAD_RETRY_MS * 2 ** Math.max(0, failures - 1), LOAD_RETRY_MAX_MS);
}

// A runtime that is simply not there (a build that leaves the embedding
// runtime out, an unsupported model) will not appear by asking again; a
// download that failed or a network that dropped may.
export function isPermanentEmbedLoadFailure(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "ERR_MODULE_NOT_FOUND" || code === "MODULE_NOT_FOUND") {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /only \d+-dim models are supported|Cannot find module|Unsupported model type/i.test(message);
}

function embedderPromise(now = Date.now()): Promise<Embedder> {
  const failure = globalThis.__odmEmbedderFailure;
  if (failure && (failure.permanent || now - failure.at < embedLoadRetryDelay(failure.failures))) {
    return Promise.reject(failure.error);
  }
  return (globalThis.__odmEmbedderPromise ??= loadEmbedder().then(
    (pipe) => {
      globalThis.__odmEmbedderFailure = undefined;
      return pipe;
    },
    (error: unknown) => {
      globalThis.__odmEmbedderPromise = undefined;
      const failures = (globalThis.__odmEmbedderFailure?.failures ?? 0) + 1;
      const permanent = isPermanentEmbedLoadFailure(error);
      globalThis.__odmEmbedderFailure = { at: Date.now(), failures, permanent, error };
      console.error(
        permanent
          ? "[embeddings] the embedding model cannot run on this server; keyword search stands in"
          : `[embeddings] the embedding model did not load (attempt ${failures}); trying again in ${Math.round(embedLoadRetryDelay(failures) / 1000)}s`,
        error,
      );
      throw error;
    },
  ));
}

// The whole model download, however long it takes, for npm run fetch-model
// and the backfill script (issue #1407: through embed() they had a turn's
// 20 s, and a cold download died mid-file). Someone asked for this load, so
// an earlier failure's backoff does not apply.
export async function loadEmbeddingModel(onDownload?: (progress: EmbedDownloadProgress) => void): Promise<void> {
  globalThis.__odmEmbedderFailure = undefined;
  const loading = (globalThis.__odmEmbedderPromise ??= loadEmbedder(onDownload));
  try {
    await loading;
  } catch (error) {
    if (globalThis.__odmEmbedderPromise === loading) {
      globalThis.__odmEmbedderPromise = undefined;
    }
    throw error;
  }
}

function embedTasks() {
  return (globalThis.__odmEmbedTasks ??= { foreground: [], background: [], running: false });
}

// One embed at a time, foreground first: a turn waiting on its search query
// goes ahead of a re-index batch that has not started yet, rather than
// behind the whole backlog.
function pumpEmbedTasks() {
  const tasks = embedTasks();
  if (tasks.running) {
    return;
  }
  let next = tasks.foreground.shift() ?? tasks.background.shift();
  while (next?.dropped) {
    next = tasks.foreground.shift() ?? tasks.background.shift();
  }
  if (!next) {
    return;
  }
  tasks.running = true;
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      tasks.running = false;
      pumpEmbedTasks();
    }
  };
  // A task that never settles (a model load that hung) would hold every
  // later embed behind it, in every campaign, for the life of the process.
  const { ceilingMs, maxMs } = embedTimeouts();
  const started = Date.now();
  let ceiling: ReturnType<typeof setTimeout> | undefined;
  const watch = (delay: number) => {
    ceiling = setTimeout(() => {
      const still = Date.now() - (globalThis.__odmEmbedderProgressAt ?? 0);
      const held = Date.now() - started;
      if (still < ceilingMs && held < maxMs) {
        watch(Math.min(ceilingMs - still, maxMs - held));
        return;
      }
      console.error(
        still < ceilingMs
          ? `[embeddings] an embed held the queue for ${Math.round(maxMs / 60_000)} minutes while the model was still downloading; the embedder is treated as failed and keyword search stands in until it loads again`
          : `[embeddings] an embed made no progress for ${Math.round(ceilingMs / 60_000)} minutes; the embedder is treated as failed and keyword search stands in until it loads again`,
      );
      globalThis.__odmEmbedderPromise = undefined;
      globalThis.__odmEmbedderLoad = undefined;
      const failures = (globalThis.__odmEmbedderFailure?.failures ?? 0) + 1;
      globalThis.__odmEmbedderFailure = { at: Date.now(), failures, permanent: false, error: new Error("The embedding model stopped answering.") };
      release();
    }, delay);
    ceiling.unref?.();
  };
  watch(ceilingMs);
  void next.run().finally(() => {
    clearTimeout(ceiling);
    release();
  });
}

// One task on the serial queue: the embedder over exactly these texts. A
// foreground task gives up at `deadline` (ms since the epoch), by default
// the foreground budget from now.
function queueEmbed(texts: string[], background: boolean, deadline?: number): Promise<Float32Array[]> {
  return new Promise<Float32Array[]>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const task: EmbedTask = {
      run: async () => {
        try {
          const embedder = await embedderPromise();
          const output = await embedder(texts, { pooling: "mean", normalize: true });
          resolve(output.tolist().map((vector) => Float32Array.from(vector)));
        } catch (error) {
          reject(error);
        } finally {
          clearTimeout(timer);
        }
      },
    };
    if (!background) {
      const ms = embedTimeouts().foregroundMs;
      timer = setTimeout(
        () => {
          task.dropped = true;
          reject(new EmbedTimeout(ms));
        },
        deadline === undefined ? ms : Math.max(0, deadline - Date.now()),
      );
      timer.unref?.();
    }
    embedTasks()[background ? "background" : "foreground"].push(task);
    pumpEmbedTasks();
  });
}

// Every embed runs in batches this small, a player's own included.
// Background indexing needs them so a turn's query waits behind at most one,
// never a whole re-index (the context audit's F12: the queue puts the
// foreground first, but cannot stop a batch that has already begun). Every
// call needs them because onnxruntime sizes its tensors by the whole batch:
// in the desktop app's Electron, whose allocator traps on a request it cannot
// place, 32 texts of 512 tokens killed the server outright (SIGTRAP), and 128
// scene pieces, a chapter's worth handed over at once by the facts-on-file
// ranking (fact-consolidation.ts), did the same on their second run. Batches
// of 8 ran thousands of texts with memory flat.
export const EMBED_BATCH = 8;

// Embeds texts on the queue a batch at a time. A foreground call keeps the
// one budget it had as a single embed, shared by its batches: a budget per
// batch would let a chapter's 128 scene pieces hold the table on "writing
// the chapter" for sixteen budgets instead of falling back to words.
async function queueInBatches(texts: string[], background: boolean): Promise<Float32Array[]> {
  const deadline = background ? undefined : Date.now() + embedTimeouts().foregroundMs;
  const vectors: Float32Array[] = [];
  for (let start = 0; start < texts.length; start += EMBED_BATCH) {
    vectors.push(...(await queueEmbed(texts.slice(start, start + EMBED_BATCH), background, deadline)));
  }
  return vectors;
}

// A turn's query, search_lore's and recall's are often the same text twice
// in a row (a retry, a resume, the scene line alone): its vector is kept, by
// model and exact text, and two callers asking at once share one embed.
const QUERY_CACHE_MAX = 256;

// Only query-sized calls are kept: a few short texts. Indexing a document
// embeds it once and stores the vector, so caching it here would only push
// the queries out.
const QUERY_CACHE_TEXTS = 4;
const QUERY_CACHE_CHARS = 4_000;

declare global {
  var __odmQueryVectors:
    | { done: Map<string, Float32Array>; pending: Map<string, Promise<Float32Array>>; owner: unknown }
    | undefined;
}

// The vectors belong to the embedder that made them: a reload (or another
// model) starts the cache afresh.
function queryVectors() {
  const cache = (globalThis.__odmQueryVectors ??= { done: new Map(), pending: new Map(), owner: undefined });
  if (cache.owner !== globalThis.__odmEmbedderPromise) {
    cache.done.clear();
    cache.owner = globalThis.__odmEmbedderPromise;
  }
  return cache;
}

function remember(key: string, vector: Float32Array) {
  const { done } = queryVectors();
  done.delete(key);
  done.set(key, vector);
  if (done.size > QUERY_CACHE_MAX) {
    done.delete(done.keys().next().value as string);
  }
}

// Embeds a batch of texts into unit-normalized Float32Array(384) vectors.
// Serialized: concurrent callers wait their turn rather than competing.
// `background` marks indexing work (a re-embed, a backfill) that may wait
// for anything a player is waiting on. A foreground caller waits at most
// FOREGROUND_EMBED_TIMEOUT_MS and then rejects with EmbedTimeout, which
// every caller already treats as "no embedder": keyword search carries on.
export async function embed(
  texts: string[],
  // `query`: a search query (a turn's moment, search_lore, recall), whose
  // vector is kept for the next time the same words are asked; indexing a
  // document embeds it once and stores it, so it never passes through here.
  options: { background?: boolean; query?: boolean } = {},
): Promise<Float32Array[]> {
  if (!texts.length) {
    return [];
  }
  if (options.background) {
    return queueInBatches(texts, true);
  }
  if (!options.query || texts.length > QUERY_CACHE_TEXTS || texts.some((text) => text.length > QUERY_CACHE_CHARS)) {
    return queueInBatches(texts, false);
  }
  const cache = queryVectors();
  const model = embeddingKey();
  const keys = texts.map((text) => `${model}\u0000${text}`);
  const missing = [...new Set(keys.filter((key) => !cache.done.has(key) && !cache.pending.has(key)))];
  if (missing.length) {
    const batch = queueEmbed(
      missing.map((key) => key.slice(key.indexOf("\u0000") + 1)),
      false,
    );
    for (const [index, key] of missing.entries()) {
      const one = batch.then((vectors) => {
        remember(key, vectors[index]);
        return vectors[index];
      });
      cache.pending.set(key, one);
      void one.then(
        () => cache.pending.delete(key),
        () => cache.pending.delete(key),
      );
    }
  }
  return Promise.all(
    keys.map((key) => {
      const known = cache.done.get(key);
      return known ? Promise.resolve(known) : (cache.pending.get(key) as Promise<Float32Array>);
    }),
  );
}

// Forgets every query vector: the model or its weights changed.
export function clearQueryVectorCache(): void {
  queryVectors().done.clear();
}

// Vectors are unit-normalized, so cosine is a plain dot product.
export function cosine(a: Float32Array, b: Float32Array): number {
  const length = Math.min(a.length, b.length);
  let sum = 0;
  for (let index = 0; index < length; index += 1) {
    sum += a[index] * b[index];
  }
  return sum;
}

// Cosine between the query and a stored BLOB, or null when there is nothing
// to compare: no query vector (the embedder was unavailable) or no embedding
// on the row yet. Rank fusion reads null as "this signal has no opinion",
// which is meaningfully different from a similarity of zero.
export function similarityOf(
  queryVector: Float32Array | null,
  embedding: Buffer | null,
): number | null {
  if (!queryVector || !embedding) {
    return null;
  }
  const vector = bufferToVector(embedding);
  return vector ? cosine(queryVector, vector) : null;
}

// BLOB column round-trip.
export function vectorToBuffer(vector: Float32Array): Buffer {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

export function bufferToVector(buffer: Buffer | null | undefined): Float32Array | null {
  if (!buffer || buffer.length !== EMBEDDING_DIM * 4) {
    return null;
  }
  return new Float32Array(buffer.buffer, buffer.byteOffset, EMBEDDING_DIM).slice();
}
