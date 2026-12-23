// The failures a speech request can carry, in one dependency-free module:
// src/lib/tts-backend.ts asks and reports them, src/lib/s2pro-stream.ts streams
// them, and neither may import the other at runtime (the backend imports the
// streamer, so the streamer importing a value back would close the circle).
// Plain fields, not parameter properties: the test scripts load these files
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

// The host could not put the MP3 encoder in place, or a take arrived but
// could not be encoded: said in words of its own, because the audio did (or
// did not) come and the table can do nothing about a missing download other
// than being told.
export class SpeechEncodingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SpeechEncodingError";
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
