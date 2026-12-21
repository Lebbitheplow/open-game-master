// The built-in speech engine: Whisper running inside this server through
// @huggingface/transformers, the same ONNX runtime story memory uses. For
// worlds with no Whisper service beside them, above all the ones the desktop
// app hosts, which have nothing to talk to but themselves.
//
// Nothing downloads until an admin asks: POST /api/admin/speech (the admin
// panel's Speech section, or the desktop app's Local AI screen) fetches the
// model into models/speech with progress, and from then on dictation uses it
// whenever no Whisper service answers. Whisper base at 8-bit weights is
// 76 MB and multilingual; on a desktop CPU it writes down five minutes of
// speech in well under a minute. Transcriptions run one at a time, like the
// embedder, so two DMs dictating at once queue rather than fight for cores.
//
// A whole session brought in afterwards (src/lib/session-upload) is a
// different job: hours of a table talking over each other, with time to
// spare. A larger Whisper hears it far better, so Admin > Speech offers it
// as a second download, used for sessions when it is there; dictation keeps
// the small one, whose answer a speaker is waiting on.

import { existsSync } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { serverEnv } from "./server-env.ts";
import { builtinSpeechLanguage } from "./stt-logic.ts";

export const BUILTIN_STT_MODEL = serverEnv("STT_BUILTIN_MODEL", "onnx-community/whisper-base").trim();
// The larger model for whole sessions, picked by measuring word errors and
// speed on a desktop CPU (the pull request that added it has the table).
export const SESSION_STT_MODEL = serverEnv("STT_SESSION_MODEL", "onnx-community/whisper-small").trim();
const DTYPE = "q8";
// Whisper base hears many languages, but transformers.js assumes English
// unless told otherwise: a clip is heard in its table's language, unless the
// server sets STT_LANGUAGE=italian for every table (Whisper's language names
// or codes both work).
const LANGUAGE = serverEnv("STT_LANGUAGE", "").trim().toLowerCase();
// Roughly what each install pulls, for the button that offers it.
export const BUILTIN_STT_DOWNLOAD_MB = 76;
export const SESSION_STT_DOWNLOAD_MB = 250;

export type BuiltinModelRole = "dictation" | "sessions";

function modelFor(role: BuiltinModelRole): { id: string; downloadMb: number } {
  return role === "sessions"
    ? { id: SESSION_STT_MODEL, downloadMb: SESSION_STT_DOWNLOAD_MB }
    : { id: BUILTIN_STT_MODEL, downloadMb: BUILTIN_STT_DOWNLOAD_MB };
}

// What transformers.js needs on disk for a model at q8. The model is
// "installed" once all of them are there; a half-finished download is not.
const REQUIRED_FILES = [
  "config.json",
  "generation_config.json",
  "preprocessor_config.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "onnx/encoder_model_quantized.onnx",
  "onnx/decoder_model_merged_quantized.onnx",
];

export function speechCacheDir(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "models", "speech");
}

function modelInstalled(id: string): boolean {
  const root = path.join(/*turbopackIgnore: true*/ speechCacheDir(), id);
  return REQUIRED_FILES.every((file) => existsSync(path.join(/*turbopackIgnore: true*/ root, file)));
}

export function builtinSpeechInstalled(): boolean {
  return modelInstalled(BUILTIN_STT_MODEL);
}

// The model a session is transcribed with: the larger one once installed,
// else the dictation one; null when neither is.
export function sessionSpeechModel(): string | null {
  if (modelInstalled(SESSION_STT_MODEL)) return SESSION_STT_MODEL;
  return builtinSpeechInstalled() ? BUILTIN_STT_MODEL : null;
}

type Transcriber = ((
  audio: Float32Array,
  options: { chunk_length_s: number; stride_length_s: number; language?: string; task?: string },
) => Promise<{ text: string } | Array<{ text: string }>>) & {
  // The model's generation config, which says whether it hears more than
  // English (an ".en" model does not, and refuses a language).
  model?: { generation_config?: { is_multilingual?: boolean | null } | null };
};

type InstallState = {
  status: "idle" | "installing" | "ready" | "error";
  // Bytes across every file, as transformers.js reports them.
  files: Record<string, { loaded: number; total: number }>;
  error: string;
};

declare global {
  var __odmSpeechPipes: Map<string, Promise<Transcriber>> | undefined;
  var __odmSpeechQueue: Promise<unknown> | undefined;
  var __odmSpeechInstalls: Map<string, InstallState> | undefined;
}

function installState(id: string): InstallState {
  const states = (globalThis.__odmSpeechInstalls ??= new Map());
  let state = states.get(id);
  if (!state) {
    state = { status: "idle", files: {}, error: "" };
    states.set(id, state);
  }
  return state;
}

function pipes(): Map<string, Promise<Transcriber>> {
  return (globalThis.__odmSpeechPipes ??= new Map());
}

type ProgressEvent = { status?: string; file?: string; loaded?: number; total?: number };

// The session model runs for hours on a server that is also a table: it
// gets at most four threads, half the cores on a small machine. Measured on
// a 16-core host with other work running, four threads wrote down speech
// twice as fast as all of them, and the table stayed responsive.
function sessionThreads(): number {
  return Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));
}

async function loadTranscriber(id: string, onProgress?: (event: ProgressEvent) => void): Promise<Transcriber> {
  const { pipeline } = await import("@huggingface/transformers");
  // cache_dir per call rather than env.cacheDir: the embedder sets the
  // shared env for its own folder, and the two must not trade places.
  const pipe = await pipeline("automatic-speech-recognition", id, {
    dtype: DTYPE,
    cache_dir: speechCacheDir(),
    progress_callback: onProgress,
    ...(id === SESSION_STT_MODEL ? { session_options: { intraOpNumThreads: sessionThreads() } } : {}),
  });
  return pipe as unknown as Transcriber;
}

function transcriber(id: string): Promise<Transcriber> {
  let loading = pipes().get(id);
  if (!loading) {
    loading = loadTranscriber(id);
    pipes().set(id, loading);
  }
  const current = loading;
  // A failed load is not cached, so the next attempt tries again.
  current.catch(() => {
    if (pipes().get(id) === current) {
      pipes().delete(id);
    }
  });
  return current;
}

export type BuiltinSpeechStatus = {
  model: string;
  downloadMb: number;
  installed: boolean;
  status: InstallState["status"];
  // 0 to 1 while installing.
  progress: number;
  error: string;
};

export function builtinSpeechStatus(role: BuiltinModelRole = "dictation"): BuiltinSpeechStatus {
  const { id, downloadMb } = modelFor(role);
  const state = installState(id);
  const files = Object.values(state.files);
  const total = files.reduce((sum, file) => sum + file.total, 0);
  const loaded = files.reduce((sum, file) => sum + Math.min(file.loaded, file.total), 0);
  const installed = modelInstalled(id);
  return {
    model: id,
    downloadMb,
    installed,
    status: state.status === "idle" && installed ? "ready" : state.status,
    progress: state.status === "installing" ? (total ? loaded / total : 0) : installed ? 1 : 0,
    error: state.error,
  };
}

// Starts the download (or finds it already done) and returns at once; the
// status above reports how far it has got.
export function installBuiltinSpeech(role: BuiltinModelRole = "dictation"): BuiltinSpeechStatus {
  const { id } = modelFor(role);
  const state = installState(id);
  if (state.status === "installing") {
    return builtinSpeechStatus(role);
  }
  state.status = "installing";
  state.files = {};
  state.error = "";
  const loading = loadTranscriber(id, (event) => {
    if (event.status === "progress" && event.file && event.total) {
      state.files[event.file] = { loaded: event.loaded ?? 0, total: event.total };
    }
  });
  pipes().set(id, loading);
  loading.then(
    () => {
      state.status = "ready";
    },
    (error: unknown) => {
      if (pipes().get(id) === loading) pipes().delete(id);
      state.status = "error";
      state.error = error instanceof Error ? error.message : String(error);
      console.error("[speech] built-in install failed", error);
    },
  );
  return builtinSpeechStatus(role);
}

// Words from 16 kHz mono samples, heard in `tableCode`'s language (Whisper's
// code for the clip's table, null for none), by the dictation model unless
// another installed one is named. Serialized across the whole server: a
// session's stretches and a player's dictation take turns, one at a time.
export async function transcribeBuiltin(samples: Float32Array, tableCode: string | null, model: string = BUILTIN_STT_MODEL): Promise<string> {
  const run = async () => {
    const pipe = await transcriber(model);
    const language = builtinSpeechLanguage(LANGUAGE, tableCode, pipe.model?.generation_config?.is_multilingual === true);
    const output = await pipe(samples, {
      chunk_length_s: 30,
      stride_length_s: 5,
      ...(language ? { language, task: "transcribe" } : {}),
    });
    const parts = Array.isArray(output) ? output : [output];
    return parts.map((part) => part.text).join(" ").replace(/\s+/g, " ").trim();
  };
  const queued = (globalThis.__odmSpeechQueue ?? Promise.resolve()).then(run, run);
  globalThis.__odmSpeechQueue = queued.catch(() => undefined);
  return queued;
}
