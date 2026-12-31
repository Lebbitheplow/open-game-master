import { setTimeout as delay } from "node:timers/promises";
import { versionedRoot } from "@/lib/api-root-logic";
import { configValue, getGlobalConfig } from "@/lib/app-config";
import { DELIVERY_DIRECTIONS, type Delivery } from "@/lib/dm/delivery-logic";
import { barestSpeechText, plainSpeechMarks } from "@/lib/dm/quote-logic";
import { isKokoroModelId, isRealtimeNarrationModel } from "@/lib/model-registry/catalog-logic";
import { soleListedModel } from "@/lib/model-registry/discovery";
import { openAiSpeechConfig } from "@/lib/openai-images";
import { isOpenRouter, speechOffer } from "@/lib/openrouter-media";
import { VOICES } from "@/lib/kokoro-assets";
import { builtinVoice, HUSHED_VOICE, hushedVoice } from "@/lib/kokoro-logic";
import { kokoroInstalled } from "@/lib/kokoro-install";
import { KOKORO_RATE, speakKokoro } from "@/lib/kokoro";
import { encodeSpeech, shapedPace, speechEncoder } from "@/lib/speech-shape";
import { TTS_VOICES } from "@/lib/tts-voices";
import { REALTIME_ENDPOINT, REALTIME_VOICES, RealtimeSpeechError, realtimeSpeech, realtimeVoice } from "@/lib/tts-realtime";

// Where narration is rendered (issue 89). One setting names the kind of
// speech server, the way the text model's does, and everything else follows
// from it:
//
//   builtin Kokoro on this host. It shares the Kokoro voice picker.
//   kokoro  a Kokoro-FastAPI service, the shipped default at 127.0.0.1:8880.
//   openai  any server that speaks OpenAI's /v1/audio/speech: OpenAI itself,
//           or a local one (Kokoro-FastAPI, Speaches, openedai-speech, ...)
//           with its own address, model and key.
//   off     no narration on this server.
//
// Only a Realtime model explicitly picked on OpenAI itself uses a socket.
// Compatible servers keep the HTTP speech request even for a similar name.
// An "openai" server's model has no default: it is the admin's pick from
// what the server lists. With none picked, a server of the host's own that
// lists exactly one model runs that one (narrationModel below); otherwise
// nothing is sent.
// The decision logic is pure and exported so scripts/test-tts-backend.mjs can
// drive it without a network.

export type TtsProvider = "kokoro" | "openai" | "off";

export type TtsBackend = {
  provider: TtsProvider;
  builtin?: boolean;
  // The /v1 root for discovery and HTTP synthesis.
  v1: string;
  model: string;
  apiKey: string;
  // The voice used when a campaign names one this server does not have.
  defaultVoice: string;
};

export const KOKORO_DEFAULT_URL = "http://127.0.0.1:8880";
export const OPENAI_DEFAULT_URL = "https://api.openai.com/v1";

type SpeechTarget = Pick<TtsBackend, "v1" | "model"> & Partial<Pick<TtsBackend, "provider" | "defaultVoice">>;

function usesRealtime(backend: SpeechTarget): boolean {
  return backend.provider === "openai" && backend.v1 === OPENAI_DEFAULT_URL && isRealtimeNarrationModel(backend.model);
}

// Use the same resolved voice for synthesis, deduplication and previews.
// Several old NPC voices can now share a fallback, and the admin can change it.
export function speechVoice(voice: string, backend: SpeechTarget): string {
  return usesRealtime(backend) ? realtimeVoice(voice, backend.defaultVoice ?? "") : voice;
}

export function speechEndpoint(backend: TtsBackend): string {
  return usesRealtime(backend) ? REALTIME_ENDPOINT : `${backend.v1}/audio/speech`;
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
  return versionedRoot(baseUrl);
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
  const provider: TtsProvider = input.provider === "openai" || input.provider === "off" ? input.provider : "kokoro";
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
export function ttsBackend(override: Partial<Pick<TtsBackendInput, "provider" | "kokoroUrl" | "openaiUrl" | "model" | "voice">> & { apiKey?: string } = {}): TtsBackend {
  const speech = getGlobalConfig().speech;
  const provider = override.provider ?? configValue(speech.ttsProvider, "TTS_PROVIDER");
  return resolveTtsBackend({
    provider,
    kokoroUrl: override.kokoroUrl?.trim() || configValue(speech.kokoroUrl, "KOKORO_URL"),
    openaiUrl: override.openaiUrl?.trim() || configValue(speech.ttsBaseUrl, "TTS_BASE_URL"),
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
export function describeSpeechFailure(error: unknown, backend: Pick<TtsBackend, "provider" | "v1" | "builtin">): string {
  if (backend.builtin) {
    return kokoroInstalled()
      ? "Built-in Kokoro could not read this passage."
      : "Download built-in Kokoro in Admin > Speech first.";
  }
  if (error instanceof RealtimeSpeechError) return error.message;
  const where = backend.provider === "kokoro" ? "The Kokoro speech server" : "The speech server";
  if (error instanceof SpeechHttpError) {
    if (error.status === 401 || error.status === 403) {
      return `${where} refused the API key (HTTP ${error.status}).`;
    }
    if (error.status === 404) {
      return `${where} has no speech endpoint at ${backend.v1}/audio/speech (HTTP 404).`;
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

// Plain fields, not parameter properties: the test scripts load this file
// through Node's type stripping, which has no such syntax.
export class SpeechHttpError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(`Speech request failed: HTTP ${status}${detail ? ` ${detail}` : ""}`);
    this.name = "SpeechHttpError";
    this.status = status;
    this.detail = detail;
  }
}

export class SpeechEmptyError extends Error {
  constructor() {
    super("Speech request returned no audio.");
    this.name = "SpeechEmptyError";
  }
}

// An OpenAI-compatible server with no model picked: refused before any
// request, in words that say where to pick one.
export class SpeechModelMissingError extends Error {
  constructor() {
    super("No narration model is picked for this server. Choose one from its list in Admin > Speech.");
    this.name = "SpeechModelMissingError";
  }
}

// The one sentence of an upstream error body worth repeating.
export function upstreamDetail(body: string): string {
  let text = body;
  try {
    const parsed = JSON.parse(body) as { error?: { message?: unknown } | string; detail?: unknown; message?: unknown };
    const found =
      (typeof parsed.error === "object" && parsed.error ? parsed.error.message : parsed.error) ?? parsed.detail ?? parsed.message;
    // FastAPI servers answer { detail: { code, message, ... } }: the message
    // is the sentence, the rest is the server's own bookkeeping.
    const inner = found && typeof found === "object" ? (found as { message?: unknown }).message : undefined;
    if (typeof found === "string") {
      text = found;
    } else if (typeof inner === "string") {
      text = inner;
    } else if (found !== undefined) {
      text = JSON.stringify(found);
    }
  } catch {
    // Not JSON: an HTML error page says nothing a table can use.
    if (/<\s*(html|!doctype)/i.test(body)) {
      return "";
    }
  }
  return text.replace(/\s+/g, " ").trim().slice(0, 160);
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

export type SpeechRequestOptions = {
  timeoutMs?: number;
  // How the line is said (src/lib/dm/delivery-logic.ts).
  how?: Delivery;
  // Handed the clip's audio as the server makes it, for a table that is
  // already listening. The whole clip is still the answer. A clip that only
  // exists once it is finished (built-in Kokoro, Realtime, a shaped line) is
  // never handed over here.
  onAudio?: (part: Buffer) => void;
};

type SpeechAsk = {
  backend: TtsBackend;
  input: string;
  voice: string;
  speed: number;
  timeoutMs: number;
  format?: "pcm";
  // A direction in words, in the field OpenAI's speech endpoint has for one.
  instructions?: string;
  onAudio?: (part: Buffer) => void;
  // The bytes a listener has had of this clip, over every try.
  heard: { bytes: number };
};

async function requestSpeechOnce(ask: SpeechAsk): Promise<Buffer> {
  const { backend, input, voice, speed, instructions, onAudio, heard } = ask;
  const response = await fetch(`${backend.v1}/audio/speech`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(backend.apiKey ? { Authorization: `Bearer ${backend.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: backend.model,
      voice,
      input,
      response_format: ask.format ?? "mp3",
      ...(speed !== 1 ? { speed } : {}),
      ...(instructions ? { instructions } : {}),
    }),
    signal: AbortSignal.timeout(ask.timeoutMs),
  });
  if (!response.ok) {
    throw new SpeechHttpError(response.status, upstreamDetail(await response.text().catch(() => "")));
  }
  // Read as it arrives: a server that sends a clip sentence by sentence
  // (Kokoro-FastAPI does) is heard from its first one. On a try after a
  // stall, what the table has already had is not said again: the voice
  // carries on from about where it stopped.
  const already = heard.bytes;
  const parts: Buffer[] = [];
  let got = 0;
  const reader = response.body?.getReader();
  for (let read = await reader?.read(); reader && read && !read.done; read = await reader.read()) {
    const part = Buffer.from(read.value);
    parts.push(part);
    const fresh = part.subarray(Math.min(part.length, Math.max(0, already - got)));
    got += part.length;
    if (onAudio && fresh.length) {
      heard.bytes += fresh.length;
      onAudio(fresh);
    }
  }
  if (!got) {
    throw new SpeechEmptyError();
  }
  return Buffer.concat(parts);
}

// A request that timed out is asked once more: a provider that stalls on one
// request usually answers the next in seconds.
async function requestSpeechPatiently(ask: SpeechAsk): Promise<Buffer> {
  try {
    return await requestSpeechOnce(ask);
  } catch (error) {
    if (!isSpeechTimeout(error)) {
      throw error;
    }
    console.warn(`[tts] speech request timed out after ${ask.timeoutMs} ms; asking once more`);
    return requestSpeechOnce(ask);
  }
}

// The answers that judge what was sent, not who sent it (401, 403), where
// (404) or how often (429): only these are worth asking again in plainer words.
const REFUSED_CONTENT = new Set([400, 415, 422]);

function refusedContent(error: unknown): error is SpeechHttpError {
  return error instanceof SpeechHttpError && REFUSED_CONTENT.has(error.status);
}

// A passage the server refuses is asked once more, cut down to letters,
// digits and plain punctuation (issue 1541): a strict engine refuses a whole
// passage for one character it has no sound for, and the first failure stops
// the passage (renderSpeech), so the table heard nothing at all. Words already
// that plain are not sent twice: the same request would get the same answer.
// A second refusal is final and is the one the table is told. A direction the
// server may not know is the first thing left out: a line read plainly is
// better than one not read.
async function requestSpeech(ask: SpeechAsk): Promise<Buffer> {
  try {
    return await requestSpeechPatiently(ask);
  } catch (error) {
    if (!refusedContent(error)) {
      throw error;
    }
    if (ask.instructions) {
      console.warn(`[tts] the speech server refused a directed line (HTTP ${error.status}); asking for it plainly`);
      return requestSpeech({ ...ask, instructions: undefined });
    }
    const barest = barestSpeechText(ask.input);
    if (!barest || barest === ask.input) {
      throw error;
    }
    console.warn(`[tts] the speech server refused a passage (HTTP ${error.status}); asking once more in plain characters`);
    return requestSpeechPatiently({ ...ask, input: barest });
  }
}

// A whisper or a shout for a Kokoro voice, which takes no direction: its raw
// samples, shaped here (src/lib/speech-shape.ts). Null when it could not be
// shaped (no encoder on an offline host, a server that sends no raw samples),
// and the line is then read in the ordinary voice.
const ENCODER_WAIT_MS = 3_000;

async function shapedSpeech(how: Delivery, raw: () => Promise<Buffer>): Promise<Buffer | null> {
  // The first shaped line fetches the encoder. A slow or blocked connection
  // must not hold the table's narration for it: the fetch goes on, and a later
  // line finds it there.
  const encoder = await Promise.race([speechEncoder().catch(() => null), delay(ENCODER_WAIT_MS, null, { ref: false })]);
  if (!encoder) {
    console.warn(`[tts] no MP3 encoder on this host, so a line to ${how} is read plainly`);
    return null;
  }
  let samples: Buffer;
  try {
    samples = await raw();
  } catch (error) {
    if (!refusedContent(error)) {
      throw error;
    }
    return null;
  }
  return encodeSpeech(encoder, samples, KOKORO_RATE, how).catch(() => {
    console.warn(`[tts] a line to ${how} could not be shaped and is read plainly`);
    return null;
  });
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

// One clip of speech from the configured server. Every kind of server is
// handed the words with plain quotation marks (plainSpeechMarks): this is
// the one door narration, previews and the admin's test all go through.
//
// A line said in some manner of its own (options.how) is said that way by
// every kind of server, each in the one way it has: a Realtime model and an
// OpenAI-compatible server are told in words, and a Kokoro voice, which takes
// no direction, has its whispers and shouts made here. Kokoro cannot act the
// rest, and a poor imitation is worse than the line in its ordinary voice.
export async function synthesizeSpeech(text: string, voice: string, speed = 1, configured: TtsBackend = ttsBackend(), options: SpeechRequestOptions = {}): Promise<Buffer> {
  const input = plainSpeechMarks(text);
  const { how, onAudio } = options;
  if (configured.builtin) {
    const speaker = builtinVoice(voice.trim(), configured.defaultVoice);
    const pace = shapedPace(how);
    const shaped = how && pace ? await shapedSpeech(how, () => speakKokoro(input, how === "whisper" ? hushedVoice(speaker) : speaker, speed * pace, true)) : null;
    return shaped ?? speakKokoro(input, speaker, speed);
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
      how,
    });
  }
  const voices = backend.provider === "openai" ? await serverVoiceIds(backend) : [];
  // A local server with no default named falls back to the first voice it
  // lists, as the admin form says it will.
  const defaultVoice = backend.defaultVoice || voices[0] || "";
  const ask: SpeechAsk = {
    backend,
    input,
    voice: effectiveVoice(voice, { ...backend, defaultVoice }, voices),
    speed,
    timeoutMs: options.timeoutMs ?? speechTimeoutMs(input.length),
    onAudio,
    heard: { bytes: 0 },
  };
  if (!how) {
    return requestSpeech(ask);
  }
  // Kokoro behind the OpenAI kind is the same voice.
  if (backend.provider === "kokoro" || isKokoroModelId(backend.model)) {
    const pace = shapedPace(how);
    if (!pace) {
      return requestSpeech(ask);
    }
    const hushed = how === "whisper" && (await serverVoiceIds(backend)).includes(HUSHED_VOICE);
    const raw: SpeechAsk = { ...ask, voice: hushed ? hushedVoice(ask.voice) : ask.voice, speed: Math.round(speed * pace * 100) / 100, format: "pcm", onAudio: undefined };
    return (await shapedSpeech(how, () => requestSpeech(raw))) ?? requestSpeech(ask);
  }
  return requestSpeech({ ...ask, instructions: `Read this line ${DELIVERY_DIRECTIONS[how]}.` });
}

type VoiceCacheEntry = { at: number; ids: string[]; listed: boolean };

declare global {
  var __odmTtsVoices: Map<string, VoiceCacheEntry> | undefined;
}

const VOICE_CACHE_MS = 60_000;

// The voices the server lists (on OpenRouter, the ones its picked model has),
// with whether it listed them itself. Kept a minute per address: every passage
// asks on an OpenAI-kind server, and the picker asks whenever a settings panel
// opens.
export async function serverVoices(backend: TtsBackend = ttsBackend(), fresh = false): Promise<{ ids: string[]; listed: boolean }> {
  if (backend.builtin) return { ids: [...VOICES], listed: true };
  if (backend.provider === "off") {
    return { ids: [], listed: false };
  }
  if (usesRealtime(backend)) return { ids: [...REALTIME_VOICES], listed: false };
  const cache = (globalThis.__odmTtsVoices ??= new Map());
  // OpenRouter's voices are the model's, not the server's.
  const router = isOpenRouter(backend.v1);
  const key = router ? `${backend.provider}|${backend.v1}|${backend.model}` : `${backend.provider}|${backend.v1}`;
  const hit = cache.get(key);
  if (!fresh && hit && Date.now() - hit.at < VOICE_CACHE_MS) {
    return { ids: hit.ids, listed: hit.listed };
  }
  let ids: string[] = [];
  let listed = false;
  // OpenAI itself has no such endpoint; asking only spends a round trip.
  if (router) {
    ids = parseVoiceList((await speechOffer(backend.v1, backend.model))?.voices ?? []);
    listed = ids.length > 0;
  } else if (!isOpenAiHost(backend.v1)) {
    try {
      const response = await fetch(`${backend.v1}/audio/voices`, {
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
