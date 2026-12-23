// The one model call the per-turn readers share (the why and the pure half
// are in reader-call-logic.ts): capped, on the transport's own timeout, and
// asked once more when the reply holds no answer. Each reader keeps its own
// parsing and its own result when nothing could be read.

import { requestUtilityMessage, utilityOnAgentProgram } from "@/lib/dm/model";
import { readerAnswer, readerCallOptions, worthAskingAgain } from "@/lib/dm/reader-call-logic";
import type { ChatMessage } from "@/lib/model-client";
import { replyJsonObject } from "@/lib/reply-json-logic";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import type { StorySettings } from "@/lib/types";

// A reader that parses its answer against the passage it read (the parting
// read, the state guard) cannot say here whether a reply parses: for those,
// a reply that holds a JSON object is an answer.
const holdsJsonObject = (text: string) => replyJsonObject(stripReasoningArtifacts(text)) !== null;

// The claims reader's instructions as each campaign's last read sent them.
// They come in several lengths, by what the passage could hold (claims-logic.ts
// readerSystem), and a local server keeps a prompt it has read by its opening
// words: the item read (item-claims.ts), which rides them, opens with these
// rather than the shortest, or each of the two reads threw the other's away
// and both were read whole on every turn (14 seconds of a 24-second turn on a
// BC-250, 2026-12-22). Only a matter of speed: with none known, a read opens
// with the shortest.
const OPENINGS_KEPT = 64;

declare global {
  var __odmReaderOpenings: Map<string, string> | undefined;
}

export function noteReaderOpening(campaignId: string, system: string): void {
  const kept = (globalThis.__odmReaderOpenings ??= new Map());
  kept.delete(campaignId);
  kept.set(campaignId, system);
  if (kept.size > OPENINGS_KEPT) {
    kept.delete(kept.keys().next().value as string);
  }
}

export function lastReaderOpening(campaignId: string): string | null {
  return globalThis.__odmReaderOpenings?.get(campaignId) ?? null;
}

// The reader's reply as text, or null when the call failed. `readable` says
// whether a text holds the reader's answer; the reply returned is the text
// that does, or the reply as it came when none did, which the reader then
// reports as unreadable in its own words.
export async function askReader(
  settings: StorySettings,
  messages: ChatMessage[],
  meta: { task: string; turnId?: string },
  readable: (text: string) => boolean = holdsJsonObject,
): Promise<string | null> {
  const options = readerCallOptions(meta);
  const first = await requestUtilityMessage(settings, messages, options);
  if (first.error) {
    return null;
  }
  const answer = readerAnswer(first.message, readable);
  if (answer !== null || !worthAskingAgain(first.finishReason, utilityOnAgentProgram(settings))) {
    return answer ?? String(first.message?.content ?? "");
  }
  // The same messages, so the server's cache of the prompt holds and the
  // second ask costs only its reply. Only a read that came back with no
  // answer pays for it; an ordinary turn makes no call more.
  console.warn(`[model] ${meta.task}: the reader's reply held no answer; asked once more`);
  const second = await requestUtilityMessage(settings, messages, options);
  if (second.error) {
    return null;
  }
  return readerAnswer(second.message, readable) ?? String(second.message?.content ?? "");
}
