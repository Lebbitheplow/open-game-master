import { segmentsOf, UNSPOKEN_MARKS, type Speaker, type SpokenLine } from "@/lib/dm/speech";
import { stripToolText } from "@/lib/dm/tool-text";
import { textKey, words } from "@/lib/language/text-logic";

// Which voice reads which part of a message (docs/vtt-parity-
// implementation-plan.md section 8.2, issue 97). Prose is the narrator's; a
// line attributed to someone with a voice of their own is theirs; a message
// spoken outright as one person is all theirs. Pure: tts.ts renders what
// this plans, the test checks the plan.

// Anyone who may speak: a cast member, a character at the table, a monster.
// `aliases` are other names the prose may use for them.
export type CastVoice = { name: string; voiceId: string; speed: number; aliases?: string[] };

export type SpeechPlan = Array<{ text: string; voice: string; speed: number; speaker: string | null }>;

export const SPEED_MIN = 0.7;
export const SPEED_MAX = 1.4;

export function clampSpeed(raw: unknown): number {
  const speed = Number(raw);
  if (!Number.isFinite(speed)) {
    return 1;
  }
  return Math.round(Math.min(SPEED_MAX, Math.max(SPEED_MIN, speed)) * 100) / 100;
}

// "Goblin 2" and "Goblin B" on the board are both a Goblin: monsters are
// given a voice by what they are, not by which one of them is talking.
export function baseCreatureName(name: string): string {
  return name.trim().replace(/\s+(?:#?\d+|[A-Z])$/, "").trim() || name.trim();
}

// A message's text as the voices read it: no tool text, roll markers, code
// or markdown marks. The quoted lines it holds still find their speakers
// (speech.ts segmentsOf matches them as they are heard).
export function speechText(text: string): string {
  return stripToolText(text)
    .replace(/\[roll:[^\]]+\]/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(UNSPOKEN_MARKS, "")
    // Line breaks stay: who said a line depends on the paragraph it opens
    // (src/lib/dm/speech.ts), and the voices must hear it as the
    // transcript shows it. planSpeech flattens each part it reads.
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n\s*/g, "\n")
    .trim();
}

export function planSpeech(
  text: string,
  options: {
    narratorVoice: string;
    narratorSpeed?: number;
    cast: CastVoice[];
    speaker?: Speaker | null;
    // Who speaks each quoted line, as stored with the message.
    lines: readonly SpokenLine[];
  },
): SpeechPlan {
  const byName = new Map<string, CastVoice>();
  for (const entry of options.cast) {
    for (const name of [entry.name, ...(entry.aliases ?? [])]) {
      if (!byName.has(textKey(name))) {
        byName.set(textKey(name), entry);
      }
    }
  }
  const narrator = { voice: options.narratorVoice, speed: clampSpeed(options.narratorSpeed ?? 1) };
  const voiceFor = (name: string) => {
    const own = byName.get(textKey(name)) ?? byName.get(textKey(baseCreatureName(name)));
    return own?.voiceId ? { voice: own.voiceId, speed: own.speed } : narrator;
  };
  // The text keeps its line breaks for reading who said what; the speech
  // server hears each part as one flowing run.
  const flat = (part: string) => part.replace(/\s+/g, " ").trim();
  // Spoken outright as one person: the whole message in their voice.
  if (options.speaker && options.speaker.kind !== "narrator") {
    const chosen = voiceFor(options.speaker.name);
    return flat(text) ? [{ text: flat(text), ...chosen, speaker: options.speaker.name }] : [];
  }
  // The lines' speakers are the ones the transcript draws
  // (src/lib/dm/speech.ts); only someone with a voice of their own is worth a
  // cut in the audio.
  const plan: SpeechPlan = [];
  // The narrator's current run as written, quote marks and all.
  let run = "";
  let cursor = 0;
  for (const segment of segmentsOf(text, options.lines)) {
    const at = text.indexOf(segment.text, cursor);
    const written = segment.kind === "speech" && at > 0 ? text.slice(at - 1, at + segment.text.length + 1) : segment.text;
    cursor = at === -1 ? cursor : at + segment.text.length;
    const chosen = segment.kind === "speech" ? voiceFor(segment.speaker.name) : narrator;
    if (segment.kind === "speech" && chosen !== narrator) {
      plan.push({ text: flat(segment.text), ...chosen, speaker: segment.speaker.name });
      run = "";
    } else {
      // Adjacent prose runs merge so the narrator is not cut into crumbs.
      const previous = plan[plan.length - 1];
      run = previous && previous.speaker === null ? run + written : written;
      if (previous && previous.speaker === null) {
        previous.text = flat(run);
      } else if (flat(run)) {
        plan.push({ text: flat(run), ...narrator, speaker: null });
      }
    }
  }
  return plan;
}

// Text cut for the speech server. A long run is split at sentence ends so
// no request is unreasonably large, and the passage's very first request is
// kept short on purpose: it is the one the table waits on before a word is
// heard, and a short one comes back in well under a second.
export const FIRST_CHUNK_CHARS = 320;
export const CHUNK_CHARS = 1_200;

// How long the next request of a passage may be, given the length of its
// first request and of everything already asked for ahead of it (issue
// 1402). The passage used to jump from the short first request straight to
// CHUNK_CHARS: on a voice that renders about twice as fast as it speaks, the
// second request (75 seconds of speech) took 37 seconds to come back while
// the first played for 20, and the table heard 15 seconds of nothing. Each
// request may now be as long as the first and everything queued ahead of it
// together, which is when a voice twice as fast as real time, rendering one
// request at a time, has it ready before the ones ahead of it finish
// playing: 320, then up to 640, then up to 1,280 (CHUNK_CHARS caps it). It
// grows across the passage's voices, so a narrator's first line followed by
// a long speech ramps the same way. A fast voice pays a few shorter requests
// at the start of a long passage and nothing else.
export function nextChunkCap(first: number, queued: number): number {
  return queued > 0 ? Math.min(CHUNK_CHARS, first + queued) : FIRST_CHUNK_CHARS;
}

// `cap` is the longest a chunk may be, given the chunks this text has
// already been cut into; a sentence longer than that is still sent whole.
export function chunkSentences(text: string, cap: number | ((made: readonly string[]) => number) = CHUNK_CHARS): string[] {
  const capAfter = typeof cap === "number" ? () => cap : cap;
  const chunks: string[] = [];
  if (text.length <= capAfter(chunks)) {
    return [text];
  }
  const sentences = text.match(/[^.!?]+[.!?]+["')\]”’]*\s*|.+$/g) ?? [text];
  let current = "";
  for (const sentence of sentences) {
    if (current && current.length + sentence.length > capAfter(chunks)) {
      chunks.push(current.trim());
      current = "";
    }
    current += sentence;
  }
  if (current.trim()) {
    chunks.push(current.trim());
  }
  return chunks;
}

export type SpeechRequest = { text: string; voice: string; speed: number };

// The plan as the requests actually sent, in the order they are heard.
export function speechRequests(plan: SpeechPlan): SpeechRequest[] {
  const requests: SpeechRequest[] = [];
  const length = (texts: readonly { length: number }[]) => texts.reduce((sum, text) => sum + text.length, 0);
  for (const part of plan) {
    const sent = length(requests.map((request) => request.text));
    const cap = (made: readonly string[]) => nextChunkCap(requests[0]?.text.length ?? made[0]?.length ?? 0, sent + length(made));
    for (const text of chunkSentences(part.text, cap)) {
      if (words(text).length) {
        requests.push({ text, voice: part.voice, speed: part.speed });
      }
    }
  }
  return requests;
}

// The plan as the requests a progressive server gets (src/lib/tts-render.ts
// hands its pieces to the table as they are generated). The ramp that keeps
// a buffered passage's first request short has nothing to protect here: the
// table hears a request's first words while the rest is still being made,
// so time to first audio is the time the server needs for its first
// sentences, whichever request they arrive in. What stays is the sentence
// cut at CHUNK_CHARS — one request's whole life is still bounded by the
// speech timeout (src/lib/tts-backend.ts) — and one merge the buffered path
// does not need: adjacent parts in one voice are one reading, and cutting
// them apart costs a round trip the table would hear as a breath in the
// wrong place. Lines the narrator reads in the narrator's own voice are
// already part of the run planSpeech merged; what is left to merge is a
// speaker's own consecutive lines, or two speakers sharing a voice.
export function speechRequestsStreaming(plan: SpeechPlan): SpeechRequest[] {
  const merged: SpeechPlan = [];
  for (const part of plan) {
    const previous = merged[merged.length - 1];
    if (previous && previous.voice === part.voice && previous.speed === part.speed) {
      previous.text = `${previous.text} ${part.text}`;
    } else {
      merged.push({ ...part });
    }
  }
  const requests: SpeechRequest[] = [];
  for (const part of merged) {
    for (const text of chunkSentences(part.text, CHUNK_CHARS)) {
      if (words(text).length) {
        requests.push({ text, voice: part.voice, speed: part.speed });
      }
    }
  }
  return requests;
}
