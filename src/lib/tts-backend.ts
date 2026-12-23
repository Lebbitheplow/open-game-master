import { configValue, getGlobalConfig } from "@/lib/app-config";
import { barestSpeechText, plainSpeechMarks, withoutVoiceTags } from "@/lib/dm/quote-logic";
import { isRealtimeNarrationModel } from "@/lib/model-registry/catalog-logic";
import { soleListedModel } from "@/lib/model-registry/discovery";
import { openAiSpeechConfig } from "@/lib/openai-images";
import { VOICES } from "@/lib/kokoro-assets";
import { builtinVoice } from "@/lib/kokoro-logic";
import { kokoroInstalled } from "@/lib/kokoro-install";
import { speakKokoro } from "@/lib/kokoro";
import { TTS_VOICES } from "@/lib/tts-voices";
import { REALTIME_ENDPOINT, REALTIME_VOICES, RealtimeSpeechError, realtimeSpeech, realtimeVoice } from "@/lib/tts-realtime";
import { s2proSpeech } from "@/lib/s2pro-stream";
import { SpeechEmptyError, SpeechEncodingError, SpeechHttpError, SpeechModelMissingError, upstreamDetail } from "@/lib/speech-errors";

// Re-exported so every door to a speech server keeps one set of failures:
// they live in src/lib/speech-errors.ts because the streaming S2-Pro door
// throws them without importing this module back.
export { SpeechEmptyError, SpeechHttpError, SpeechModelMissingError, upstreamDetail };

// Where narration is rendered (issue 89). One setting names the kind of
// speech server, the way the text model's does, and everything else follows
// from it:
//
//   builtin Kokoro on this host. It shares the Kokoro voice picker.
//   kokoro  a Kokoro-FastAPI service, the shipped default at 127.0.0.1:8880.
//   openai  any server that speaks OpenAI's /v1/audio/speech: OpenAI itself,
//           or a local one (Kokoro-FastAPI, Speaches, openedai-speech, ...)
//           with its own address, model and key.
//   s2pro   a native Fish Audio S2-Pro server (src/lib/s2pro-stream.ts): its own
//           /v1/tts that streams PCM while the engine generates, its named
//           voice registry, and inline [voice tags] read as direction. The
//           table hears a passage as it is spoken, not a sentence at a time.
//   off     no narration on this server.
//
// Only a Realtime model explicitly picked on OpenAI itself uses a socket.
// Compatible servers keep the HTTP speech request even for a similar name.
// An "openai" server's model has no default: it is the admin's pick from
// what the server lists. With none picked, a server of the host's own that
// lists exactly one model runs that one (narrationModel below); otherwise
// nothing is sent. An S2-Pro server has no models to pick: it serves the one
// it runs.
// The decision logic is pure and exported so scripts/test-tts-backend.mjs can
// drive it without a network.

export type TtsProvider = "kokoro" | "openai" | "s2pro" | "off";

export type TtsBackend = {
  provider: TtsProvider;
  builtin?: boolean;
  // The /v1 root for discovery and HTTP synthesis.
  v1: string;
  model: string;
  apiKey: string;
  // The voice used when a campaign names one this server does not have.
  defaultVoice: string;
  // The server delivers a clip's audio progressively while it generates, so
  // the first words reach the table before the last sentence exists
  // (src/lib/s2pro-stream.ts). A buffered server's clip is the one chunk that
  // completes it: the live path reads the same shape either way.
  streaming?: boolean;
  // The server reads inline [voice tags] as delivery rather than words
  // (src/lib/dm/quote-logic.ts VOICE_TAG). Elsewhere the tags are taken out
  // before the request, so they are never spoken as the words they spell.
  voiceTags?: boolean;
};

export const KOKORO_DEFAULT_URL = "http://127.0.0.1:8880";
export const OPENAI_DEFAULT_URL = "https://api.openai.com/v1";
export const S2PRO_DEFAULT_URL = "http://127.0.0.1:8010";

type SpeechTarget = Pick<TtsBackend, "v1" | "model"> & Partial<Pick<TtsBackend, "provider" | "defaultVoice">>;

function usesRealtime(backend: SpeechTarget): boolean {
  return backend.provider === "openai" && backend.v1 === OPENAI_DEFAULT_URL && isRealtimeNarrationModel(backend.model);
}

// Use the same resolved voice for synthesis, deduplication and previews.
// Several old NPC voices can now share a fallback, and the admin can change it.
export function speechVoice(voice: string, backend: SpeechTarget): string {
  return usesRealtime(backend) ? realtimeVoice(voice, backend.defaultVoice ?? "") : voice;
}

export function speechEndpoint(backend: Pick<TtsBackend, "provider" | "v1" | "model">): string {
  if (usesRealtime(backend)) return REALTIME_ENDPOINT;
  // The native S2-Pro server answers its own /v1/tts, not OpenAI's door.
  return backend.provider === "s2pro" ? `${backend.v1}/tts` : `${backend.v1}/audio/speech`;
}

// OpenAI publishes no voice list endpoint; these are the documented voices.
export const OPENAI_TTS_VOICES = [
  "alloy",
  "ash",
  "ballad",
  "coral",
  "echo",
  "fable",
  "nova",
  "onyx",
  "sage",
  "shimmer",
  "verse",
];

// A bare host, a /v1 base, or a trailing slash all land on the same root,
// the same forgiveness the text model's address gets.
export function v1Root(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  return /\/v\d+$/.test(base) ? base : `${base}/v1`;
}

export function isOpenAiHost(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname.toLowerCase() === "api.openai.com";
  } catch {
    return false;
  }
}

export type TtsBackendInput = {
  provider: string;
  // Admin value, then env, for each kind of server.
  kokoroUrl: string;
  openaiUrl: string;
  s2proUrl: string;
  model: string;
  apiKey: string;
  voice: string;
  // The server's shared OpenAI key (images, dictation), lent only to
  // api.openai.com itself.
  sharedOpenAiKey: string;
};

export function resolveTtsBackend(input: TtsBackendInput): TtsBackend {
  if (input.provider === "builtin") {
    return {
      provider: "kokoro",
      builtin: true,
      v1: "",
      model: "Kokoro-82M-v1.0-q8",
      apiKey: "",
      defaultVoice: builtinVoice(input.voice.trim()),
    };
  }
  const provider: TtsProvider =
    input.provider === "openai" || input.provider === "off" || input.provider === "s2pro" ? input.provider : "kokoro";
  if (provider === "s2pro") {
    return {
      provider,
      v1: v1Root(input.s2proUrl.trim() || S2PRO_DEFAULT_URL),
      // No models to pick: the native server serves the one it runs.
      model: "",
      apiKey: input.apiKey.trim(),
      defaultVoice: input.voice.trim(),
      streaming: true,
      voiceTags: true,
    };
  }
  if (provider === "openai") {
    const base = input.openaiUrl.trim() || OPENAI_DEFAULT_URL;
    const official = isOpenAiHost(base);
    const v1 = v1Root(base);
    const model = input.model.trim();
    return {
      provider,
      v1,
      model,
      apiKey: input.apiKey.trim() || (official ? input.sharedOpenAiKey.trim() : ""),
      defaultVoice: usesRealtime({ provider, v1, model }) ? realtimeVoice(input.voice, "alloy") : input.voice.trim() || (official ? "alloy" : ""),
    };
  }
  return {
    provider,
    v1: v1Root(input.kokoroUrl.trim() || KOKORO_DEFAULT_URL),
    model: input.model.trim() || "kokoro",
    apiKey: input.apiKey.trim(),
    defaultVoice: input.voice.trim() || "af_heart",
  };
}

// The server's saved narration backend. `override` carries the admin form's
// unsaved values so "Test" tries what is typed, not what was last saved.
export function ttsBackend(override: Partial<Pick<TtsBackendInput, "provider" | "kokoroUrl" | "openaiUrl" | "s2proUrl" | "model" | "voice">> & { apiKey?: string } = {}): TtsBackend {
  const speech = getGlobalConfig().speech;
  const provider = override.provider ?? configValue(speech.ttsProvider, "TTS_PROVIDER");
  return resolveTtsBackend({
    provider,
    kokoroUrl: override.kokoroUrl?.trim() || configValue(speech.kokoroUrl, "KOKORO_URL"),
    openaiUrl: override.openaiUrl?.trim() || configValue(speech.ttsBaseUrl, "TTS_BASE_URL"),
    s2proUrl: override.s2proUrl?.trim() || configValue(speech.s2proUrl, "S2PRO_URL"),
    model: override.model?.trim() || configValue(speech.ttsModel, "TTS_MODEL"),
    apiKey: override.apiKey?.trim() || configValue(speech.ttsApiKey, "TTS_API_KEY"),
    voice: override.voice?.trim() || configValue(speech.ttsVoice, "TTS_VOICE"),
    sharedOpenAiKey: openAiSpeechConfig().apiKey,
  });
}

export type TtsVoice = { id: string; label: string };

// A voice list as servers answer it: Kokoro-FastAPI sends { voices: [ids] },
// others send objects, or OpenAI's { data: [...] } envelope.
export function parseVoiceList(payload: unknown): string[] {
  const root = payload as { voices?: unknown; data?: unknown } | unknown[] | null;
  const list = Array.isArray(root) ? root : Array.isArray(root?.voices) ? root.voices : Array.isArray(root?.data) ? root.data : [];
  const ids: string[] = [];
  for (const entry of list) {
    const id =
      typeof entry === "string"
        ? entry
        : entry && typeof entry === "object"
          ? ((entry as Record<string, unknown>).id ?? (entry as Record<string, unknown>).voice_id ?? (entry as Record<string, unknown>).name)
          : null;
    if (typeof id === "string" && id.trim() && id.length <= 120 && !ids.includes(id.trim())) {
      ids.push(id.trim());
    }
  }
  return ids.slice(0, 400);
}

// The picker's list: the curated voices this server really has first, under
// their friendly names, then everything else it reports by id.
export function labelVoices(ids: string[]): TtsVoice[] {
  const curated: TtsVoice[] = TTS_VOICES.filter((voice) => ids.includes(voice.id)).map((voice) => ({ id: voice.id, label: voice.label }));
  const known = new Set(curated.map((voice) => voice.id));
  return [...curated, ...ids.filter((id) => !known.has(id)).map((id) => ({ id, label: id }))];
}

// What a server offers when it will not say: Kokoro's shipped voices, or
// OpenAI's documented ones. An unknown compatible server offers nothing and
// the picker falls back to typing a voice.
export function fallbackVoices(backend: Pick<TtsBackend, "provider" | "v1">): string[] {
  if (backend.provider === "kokoro") {
    return TTS_VOICES.map((voice) => voice.id);
  }
  return isOpenAiHost(backend.v1) ? OPENAI_TTS_VOICES : [];
}

// The voice actually asked for. Campaigns, personalities and NPCs made on a
// Kokoro server carry Kokoro voice ids; on a server that has no such voice
// they would fail every passage, so a Kokoro id the server does not list
// becomes the server's default voice. Anything else is sent as written: a
// custom voice string is the server's to understand.
export function effectiveVoice(voice: string, backend: Pick<TtsBackend, "provider" | "defaultVoice">, serverVoices: string[]): string {
  const asked = voice.trim() || backend.defaultVoice;
  if (backend.provider !== "openai" || !backend.defaultVoice) {
    return asked;
  }
  const kokoroId = TTS_VOICES.some((entry) => entry.id === asked);
  if (kokoroId) {
    return serverVoices.includes(asked) ? asked : backend.defaultVoice;
  }
  // The voice mixer makes weighted Kokoro blends ("af_nicole(60)+am_onyx(40)")
  // as easily as a single voice, so one carried to a server without those
  // voices falls back the same way instead of failing every passage.
  const parts = asked.split("+").map((part) => /^([a-z][fm]_[a-z0-9]+)\(\d+(?:\.\d+)?\)$/.exec(part.trim())?.[1]);
  const blend = parts.length > 1 && parts.every(Boolean);
  return blend && !parts.every((id) => serverVoices.includes(id!)) ? backend.defaultVoice : asked;
}

// Why a render failed, in words for the table (issue 88). Never the key, and
// never more of an upstream body than a sentence.
export function describeSpeechFailure(error: unknown, backend: Pick<TtsBackend, "provider" | "v1" | "builtin" | "model">): string {
  if (backend.builtin) {
    return kokoroInstalled()
      ? "Built-in Kokoro could not read this passage."
      : "Download built-in Kokoro in Admin > Speech first.";
  }
  if (error instanceof RealtimeSpeechError) return error.message;
  if (error instanceof SpeechEncodingError) return error.message;
  const where =
    backend.provider === "kokoro" ? "The Kokoro speech server" : backend.provider === "s2pro" ? "The S2-Pro speech server" : "The speech server";
  if (error instanceof SpeechHttpError) {
    if (error.status === 401 || error.status === 403) {
      return `${where} refused the API key (HTTP ${error.status}).`;
    }
    if (error.status === 404) {
      return `${where} has no speech endpoint at ${speechEndpoint(backend)} (HTTP 404).`;
    }
    const detail = error.detail ? `: ${error.detail}` : "";
    return `${where} answered HTTP ${error.status}${detail}`.replace(/\.?$/, ".");
  }
  if (isSpeechTimeout(error)) {
    return `${where} took too long to answer.`;
  }
  if (error instanceof SpeechEmptyError) {
    return `${where} answered without any audio.`;
  }
  if (error instanceof SpeechModelMissingError) {
    return error.message;
  }
  return `${where} could not be reached at ${hostOf(backend.v1)}.`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// How long one speech request may take before it is given up on. A stalled
// provider used to hold a table's narration lane for three minutes per
// passage, so the voice fell further behind the text with every turn. The
// wait now grows with the passage, from a short floor to a modest ceiling:
// OpenAI's gpt-4o-mini-tts reads 950 characters in about 9 s, and Kokoro on a
// CPU is slower still, so the floor leaves room for both.
export const SPEECH_TIMEOUT_FLOOR_MS = 30_000;
export const SPEECH_TIMEOUT_CEILING_MS = 60_000;
const SPEECH_TIMEOUT_MS_PER_CHAR = 25;

export function speechTimeoutMs(characters: number): number {
  const scaled = SPEECH_TIMEOUT_FLOOR_MS + Math.max(0, characters) * SPEECH_TIMEOUT_MS_PER_CHAR;
  return Math.min(SPEECH_TIMEOUT_CEILING_MS, scaled);
}

export function isSpeechTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}

export type SpeechRequestOptions = { timeoutMs?: number };

async function requestSpeechOnce(backend: TtsBackend, input: string, voice: string, speed: number, timeoutMs: number): Promise<Buffer> {
  const response = await fetch(`${backend.v1}/audio/speech`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(backend.apiKey ? { Authorization: `Bearer ${backend.apiKey}` } : {}),
    },
    body: JSON.stringify({ model: backend.model, voice, input, response_format: "mp3", ...(speed !== 1 ? { speed } : {}) }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new SpeechHttpError(response.status, upstreamDetail(await response.text().catch(() => "")));
  }
  const audio = Buffer.from(await response.arrayBuffer());
  if (!audio.length) {
    throw new SpeechEmptyError();
  }
  return audio;
}

// A request that timed out is asked once more: a provider that stalls on one
// request usually answers the next in seconds.
async function requestSpeechPatiently(backend: TtsBackend, input: string, voice: string, speed: number, timeoutMs: number): Promise<Buffer> {
  try {
    return await requestSpeechOnce(backend, input, voice, speed, timeoutMs);
  } catch (error) {
    if (!isSpeechTimeout(error)) {
      throw error;
    }
    console.warn(`[tts] speech request timed out after ${timeoutMs} ms; asking once more`);
    return requestSpeechOnce(backend, input, voice, speed, timeoutMs);
  }
}

// The answers that judge what was sent, not who sent it (401, 403), where
// (404) or how often (429): only these are worth asking again in plainer words.
const REFUSED_CONTENT = new Set([400, 415, 422]);

// A passage the server refuses is asked once more, cut down to letters,
// digits and plain punctuation (issue 1541): a strict engine refuses a whole
// passage for one character it has no sound for, and the first failure stops
// the passage (renderSpeech), so the table heard nothing at all. Words already
// that plain are not sent twice: the same request would get the same answer.
// A second refusal is final and is the one the table is told.
async function requestSpeech(backend: TtsBackend, input: string, voice: string, speed: number, options: SpeechRequestOptions = {}): Promise<Buffer> {
  const timeoutMs = options.timeoutMs ?? speechTimeoutMs(input.length);
  try {
    return await requestSpeechPatiently(backend, input, voice, speed, timeoutMs);
  } catch (error) {
    const barest = error instanceof SpeechHttpError && REFUSED_CONTENT.has(error.status) ? barestSpeechText(input) : "";
    if (!barest || barest === input) {
      throw error;
    }
    console.warn(`[tts] the speech server refused a passage (HTTP ${(error as SpeechHttpError).status}); asking once more in plain characters`);
    return requestSpeechPatiently(backend, barest, voice, speed, timeoutMs);
  }
}

// The model a passage is asked for: the one picked (or TTS_MODEL), else, on
// an OpenAI-compatible server that is not OpenAI itself, the only model it
// lists, the way dictation's Whisper service runs its one (src/lib/stt.ts).
// OpenAI lists dozens, so nothing is taken from its list. "" when there is
// none: nothing is sent, and the readiness checks say narration is not
// ready (src/lib/capabilities.ts).
export async function narrationModel(backend: TtsBackend): Promise<string> {
  if (backend.model || backend.provider !== "openai" || isOpenAiHost(backend.v1)) {
    return backend.model;
  }
  return soleListedModel({ provider: "speech", baseUrl: backend.v1, apiKey: backend.apiKey });
}

// The backend with its model settled, for a caller that sends several clips
// or names the model (the usage ledger, the render cache, the admin's test).
export async function withNarrationModel(backend: TtsBackend): Promise<TtsBackend> {
  const model = await narrationModel(backend);
  return model === backend.model ? backend : { ...backend, model };
}

// The words a request carries: marks as every engine reads them, and the
// voice tags kept only where the server reads them as direction — elsewhere
// a tag would be spoken as the words it spells (quote-logic's VOICE_TAG).
function speechInput(text: string, configured: TtsBackend): string {
  const plain = plainSpeechMarks(text);
  return configured.voiceTags ? plain : withoutVoiceTags(plain);
}

// One clip of speech from the configured server. Every kind of server is
// handed the words with plain quotation marks (plainSpeechMarks): this is
// the one door narration, previews and the admin's test all go through.
export async function synthesizeSpeech(text: string, voice: string, speed = 1, configured: TtsBackend = ttsBackend(), options: SpeechRequestOptions = {}): Promise<Buffer> {
  if (configured.provider === "s2pro") {
    // The native server's clip, collected from its stream: previews, the
    // admin's test and every buffered caller hear the same audio the live
    // path streams.
    const chunks: Buffer[] = [];
    for await (const chunk of synthesizeSpeechStream(text, voice, speed, configured, options)) {
      chunks.push(chunk);
    }
    const audio = Buffer.concat(chunks);
    if (!audio.length) {
      throw new SpeechEmptyError();
    }
    return audio;
  }
  const input = speechInput(text, configured);
  if (configured.builtin) {
    return speakKokoro(input, builtinVoice(voice.trim(), configured.defaultVoice), speed);
  }
  if (configured.provider === "off") {
    throw new Error("Narration is switched off on this server.");
  }
  const backend = await withNarrationModel(configured);
  if (!backend.model) {
    throw new SpeechModelMissingError();
  }
  if (usesRealtime(backend)) {
    // A timed-out generation may already be billed. Never retry it or
    // silently switch providers. Allow real-time playback of longer clips.
    return realtimeSpeech({
      model: backend.model,
      apiKey: backend.apiKey,
      text: input,
      voice: speechVoice(voice, backend),
      speed,
      timeoutMs: options.timeoutMs ?? Math.min(240_000, 30_000 + input.length * 120),
    });
  }
  const voices = backend.provider === "openai" ? await serverVoiceIds(backend) : [];
  // A local server with no default named falls back to the first voice it
  // lists, as the admin form says it will.
  const defaultVoice = backend.defaultVoice || voices[0] || "";
  return requestSpeech(backend, input, effectiveVoice(voice, { ...backend, defaultVoice }, voices), speed, options);
}

export type SpeechStream = AsyncGenerator<Buffer>;

// One clip of speech as it is generated: the same door synthesizeSpeech is,
// for the servers that answer progressively. A buffered server's clip arrives
// as the one chunk that completes it, so the live narration path reads the
// same shape from every backend and nothing downstream has to know which
// kind of server answered.
export async function* synthesizeSpeechStream(
  text: string,
  voice: string,
  speed = 1,
  configured: TtsBackend = ttsBackend(),
  options: SpeechRequestOptions = {},
): SpeechStream {
  if (configured.provider === "s2pro") {
    yield* s2proClip(text, voice, configured, options);
    return;
  }
  const input = speechInput(text, configured);
  if (configured.builtin) {
    yield await speakKokoro(input, builtinVoice(voice.trim(), configured.defaultVoice), speed);
    return;
  }
  if (configured.provider === "off") {
    throw new Error("Narration is switched off on this server.");
  }
  const backend = await withNarrationModel(configured);
  if (!backend.model) {
    throw new SpeechModelMissingError();
  }
  if (usesRealtime(backend)) {
    // A timed-out generation may already be billed. Never retry it or
    // silently switch providers.
    yield await realtimeSpeech({
      model: backend.model,
      apiKey: backend.apiKey,
      text: input,
      voice: speechVoice(voice, backend),
      speed,
      timeoutMs: options.timeoutMs ?? Math.min(240_000, 30_000 + input.length * 120),
    });
    return;
  }
  const voices = backend.provider === "openai" ? await serverVoiceIds(backend) : [];
  const defaultVoice = backend.defaultVoice || voices[0] || "";
  yield await requestSpeech(backend, input, effectiveVoice(voice, { ...backend, defaultVoice }, voices), speed, options);
}

// The voice an S2-Pro server is asked for: the campaign's pick when its
// registry lists it, else the admin's default, else the first voice listed.
// A name the registry does not know would fail every passage. With nothing
// listed the pick goes as written, and no voice at all generates zero-shot,
// which is what the server does with an empty one.
async function s2proVoice(voice: string, backend: TtsBackend): Promise<string> {
  const listed = (await serverVoices(backend)).ids;
  const asked = (voice.trim() || backend.defaultVoice.trim()).trim();
  if (!listed.length || !asked || listed.includes(asked)) {
    return asked;
  }
  const fallback = backend.defaultVoice.trim();
  return listed.includes(fallback) ? fallback : listed[0];
}

// One S2-Pro clip, streamed while the engine generates. The same manners as
// the buffered door — a stalled request is asked once more, a passage refused
// for one character is asked once more in plain characters — with one of its
// own: a retry may only happen while nothing has reached the table, because
// audio already heard must never be read a second time. The server has no
// pace control of its own, so `speed` is not the server's to honour.
async function* s2proClip(text: string, voice: string, configured: TtsBackend, options: SpeechRequestOptions): SpeechStream {
  const input = speechInput(text, configured);
  const timeoutMs = options.timeoutMs ?? speechTimeoutMs(input.length);
  const resolved = await s2proVoice(voice, configured);
  const ask = (passage: string) =>
    s2proSpeech({ v1: configured.v1, apiKey: configured.apiKey, text: passage, voice: resolved, timeoutMs });
  let emitted = false;
  try {
    for await (const chunk of ask(input)) {
      emitted = true;
      yield chunk;
    }
  } catch (error) {
    if (emitted) {
      throw error;
    }
    if (isSpeechTimeout(error)) {
      console.warn(`[tts] speech request timed out after ${timeoutMs} ms; asking once more`);
      yield* ask(input);
      return;
    }
    const barest = error instanceof SpeechHttpError && REFUSED_CONTENT.has(error.status) ? barestSpeechText(input) : "";
    if (!barest || barest === input) {
      throw error;
    }
    console.warn(`[tts] the speech server refused a passage (HTTP ${(error as SpeechHttpError).status}); asking once more in plain characters`);
    yield* ask(barest);
  }
}

type VoiceCacheEntry = { at: number; ids: string[]; listed: boolean };

declare global {
  var __odmTtsVoices: Map<string, VoiceCacheEntry> | undefined;
}

const VOICE_CACHE_MS = 60_000;

// The voices the server lists, with whether it listed them itself. Kept a
// minute per address: every passage asks on an OpenAI-kind server, and the
// picker asks whenever a settings panel opens.
export async function serverVoices(backend: TtsBackend = ttsBackend(), fresh = false): Promise<{ ids: string[]; listed: boolean }> {
  if (backend.builtin) return { ids: [...VOICES], listed: true };
  if (backend.provider === "off") {
    return { ids: [], listed: false };
  }
  if (usesRealtime(backend)) return { ids: [...REALTIME_VOICES], listed: false };
  const cache = (globalThis.__odmTtsVoices ??= new Map());
  const key = `${backend.provider}|${backend.v1}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < VOICE_CACHE_MS) {
    return { ids: hit.ids, listed: hit.listed };
  }
  let ids: string[] = [];
  let listed = false;
  // OpenAI itself has no such endpoint; asking only spends a round trip.
  // The native S2-Pro server keeps its registry at /v1/voices, not the
  // OpenAI-shaped /v1/audio/voices.
  if (!isOpenAiHost(backend.v1)) {
    try {
      const response = await fetch(`${backend.v1}${backend.provider === "s2pro" ? "/voices" : "/audio/voices"}`, {
        cache: "no-store",
        headers: backend.apiKey ? { Authorization: `Bearer ${backend.apiKey}` } : {},
        signal: AbortSignal.timeout(4_000),
      });
      if (response.ok) {
        ids = parseVoiceList(await response.json().catch(() => null));
        listed = ids.length > 0;
      }
    } catch {
      // Unreachable or not a server that lists voices: the fallback below.
    }
  }
  if (!listed) {
    ids = fallbackVoices(backend);
  }
  cache.set(key, { at: Date.now(), ids, listed });
  return { ids, listed };
}

async function serverVoiceIds(backend: TtsBackend): Promise<string[]> {
  return (await serverVoices(backend)).ids;
}
