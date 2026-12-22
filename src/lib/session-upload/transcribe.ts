// Which engine writes down a session brought in afterwards, and the one
// call that hands it a stretch of speech. The order is dictation's
// (src/lib/stt-logic.ts): a Whisper service when one answers, else the
// built-in engine (the larger session model when an admin installed it),
// else OpenAI on the server's key. Each stretch goes as 16 kHz WAV, which
// all three read, so nothing here depends on the recording's format.

import { isPrivateBackendHost } from "@/lib/backend-host";
import { openAiSpeechConfig } from "@/lib/openai-images";
import { paidAiAllowedNow, paidAiRefusal } from "@/lib/shared-host";
import { encodeWav } from "@/lib/speech-wav";
import { whisperModelFor, whisperUrl } from "@/lib/stt";
import { currentSttBackend } from "@/lib/stt-backend";
import { sessionSpeechModel, transcribeBuiltin } from "@/lib/stt-builtin";
import type { SttBackend } from "@/lib/stt-logic";
import { recordUsage } from "@/lib/usage/ledger";
import { sessionBackend } from "@/lib/session-upload/upload-logic";

export type SessionEngine = {
  backend: Exclude<SttBackend, "none">;
  // What the progress line and the upload's row call it.
  label: string;
  // Stretches sent at once: a service or OpenAI answers several together;
  // the built-in engine runs one at a time on the server's cores anyway.
  concurrency: number;
  transcribe(samples: Float32Array, language: string | null): Promise<string>;
};

export class EngineError extends Error {
  // A refusal that will not change by trying again (no engine, a paid key
  // the host will not spend): the job fails with these words.
  final: boolean;
  constructor(message: string, final = false) {
    super(message);
    this.final = final;
  }
}

const TIMEOUT_MS = 120_000;

async function postWav(url: string, samples: Float32Array, model: string, language: string | null, headers: Record<string, string> = {}): Promise<string> {
  const form = new FormData();
  form.set("file", new Blob([encodeWav(samples) as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), "stretch.wav");
  form.set("model", model);
  form.set("response_format", "json");
  if (language) {
    form.set("language", language);
  }
  const response = await fetch(url, { method: "POST", body: form, headers, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
  if (!response) {
    throw new EngineError("The speech service could not be reached.");
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new EngineError("The speech service refused this server's key.", true);
    }
    throw new EngineError(`The speech service answered ${response.status}.`);
  }
  const data = (await response.json().catch(() => ({}))) as { text?: string };
  return String(data.text ?? "").trim();
}

// The engine for this session, or null when the server has no ears at all
// (the dialog says so before anything is uploaded).
export async function sessionEngine(): Promise<SessionEngine | null> {
  const backend = sessionBackend(await currentSttBackend(), sessionSpeechModel() !== null);
  if (backend === "whisper") {
    const base = whisperUrl();
    const model = await whisperModelFor(base);
    return {
      backend,
      label: "the Whisper service",
      concurrency: 2,
      transcribe: async (samples, language) => {
        recordUsage({ kind: "stt", role: "session", backend: "whisper", paid: false, units: 1 });
        return postWav(`${base}/v1/audio/transcriptions`, samples, model, language);
      },
    };
  }
  if (backend === "builtin") {
    const model = sessionSpeechModel();
    if (!model) return null;
    return {
      backend,
      label: "the built-in engine",
      concurrency: 1,
      transcribe: async (samples, language) => {
        recordUsage({ kind: "stt", role: "session", backend: "builtin", paid: false, units: 1 });
        try {
          return await transcribeBuiltin(samples, language, model);
        } catch (error) {
          console.error("[session-upload] built-in transcription failed", error);
          throw new EngineError("The built-in speech engine could not transcribe part of the recording.");
        }
      },
    };
  }
  if (backend === "openai") {
    const { baseUrl, apiKey, model } = openAiSpeechConfig();
    const paid = !isPrivateBackendHost(baseUrl);
    return {
      backend,
      label: "OpenAI",
      concurrency: 3,
      transcribe: async (samples, language) => {
        // Asked per stretch: an admin who stops paid speech midway stops
        // the job at the next stretch, not after the whole session.
        if (paid && !paidAiAllowedNow()) {
          throw new EngineError(paidAiRefusal("speech"), true);
        }
        recordUsage({ kind: "stt", role: "session", backend: "openai", paid, units: 1 });
        return postWav(`${baseUrl}/audio/transcriptions`, samples, model, language, { Authorization: `Bearer ${apiKey}` });
      },
    };
  }
  return null;
}
