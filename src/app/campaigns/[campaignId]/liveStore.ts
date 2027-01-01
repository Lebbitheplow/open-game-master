"use client";

import { useSyncExternalStore } from "react";
import { mergeLines, normalizeSpokenLines, type SpokenLine } from "@/lib/dm/speech";

// The two fastest-moving values on the table, kept outside the campaign
// reducer. A narration flush lands every 75 ms while the DM talks and the
// speaking indicator ticks for as long as anyone is on the call; routing
// either through the reducer repaints the whole table each time. Here only
// the draft bubble and the voice dock subscribe, so a flush repaints the
// draft text and nothing else.
//
// One store per value, module-scoped: a page holds one campaign stream at
// a time, and useCampaignStream resets both on mount so a table never
// inherits the last one's draft. Read with useSyncExternalStore, which
// preact/compat provides too (the apps bundle these pages with it).

export type ValueStore<T> = {
  get: () => T;
  set: (value: T) => void;
  subscribe: (listener: () => void) => () => void;
};

export function createValueStore<T>(initial: T): ValueStore<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (Object.is(next, value)) {
        return;
      }
      value = next;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

// The user ids of whoever is heard talking on the call right now.
const NOBODY: readonly string[] = [];

export const dmDraftStore = createValueStore("");
// Who speaks the draft's quoted lines, as far as its words have said (the
// `lines` of dm_delta, src/lib/dm/draft-speech.ts). An older server sends
// none, and its draft reads as plain prose until the passage lands.
const NO_LINES: readonly SpokenLine[] = [];
export const dmDraftLinesStore = createValueStore<readonly SpokenLine[]>(NO_LINES);
// The seq the streaming passage will be written at, once a player's message
// arrived while it was on screen (src/lib/dm/narration-slot.ts, issue 68):
// the draft bubble sits there, above that reply, instead of below it. Null
// while nobody has interjected; the bubble then stays at the bottom.
export const dmDraftSeqStore = createValueStore<number | null>(null);
export const voiceSpeakingStore = createValueStore<readonly string[]>(NOBODY);

// The dice cards of the turn so far, and where in the draft they stand: before
// the words of the call that tells them (the `rolls` of dm_delta).
export type DraftRolls = { at: number; ids: readonly string[] };
export const dmDraftRollsStore = createValueStore<DraftRolls | null>(null);

export function appendDmDraft(text: string, lines?: unknown, rolls?: unknown) {
  const spoken = normalizeSpokenLines(lines);
  if (spoken.length) {
    dmDraftLinesStore.set(mergeLines(dmDraftLinesStore.get(), spoken));
  }
  const ids = Array.isArray(rolls) ? rolls.filter((id): id is string => typeof id === "string") : [];
  if (ids.length) {
    dmDraftRollsStore.set({ at: dmDraftStore.get().length, ids });
  }
  if (text) {
    // A page opened mid-turn joins at the next call's paragraph break.
    dmDraftStore.set(dmDraftStore.get() ? dmDraftStore.get() + text : text.trimStart());
  }
}

// The turn withheld text it had already streamed (src/lib/dm/turn.ts,
// dm_draft_reset): the draft becomes the narration it kept, possibly none.
// Where the passage will be written is unchanged.
export function replaceDmDraft(text: string) {
  // The next call's words bring the cards again.
  dmDraftRollsStore.set(null);
  dmDraftStore.set(text);
}

export function clearDmDraft() {
  dmDraftStore.set("");
  dmDraftLinesStore.set(NO_LINES);
  dmDraftRollsStore.set(null);
  dmDraftSeqStore.set(null);
}

export function setDmDraftSeq(seq: number | null) {
  dmDraftSeqStore.set(seq);
}

export function setVoiceSpeaking(speaking: readonly string[]) {
  voiceSpeakingStore.set(speaking);
}

// The passage that took the draft's place. Its words were already on screen,
// so its row stands where the draft stood instead of fading in over it.
let landedMessageId = "";

export function wasStreamed(messageId: string): boolean {
  return messageId === landedMessageId;
}

// Told just before words on screen are drawn again (the draft becoming its
// message, a passage finding a speaker or its translation), while the page
// still shows them as they were: the transcript notes where the reader is
// (useReadingPlace.ts). `landing` is the message the draft becomes, if it does.
const redrawListeners = new Set<(landing: string) => void>();

export function onPassageRedraw(listener: (landing: string) => void): () => void {
  redrawListeners.add(listener);
  return () => {
    redrawListeners.delete(listener);
  };
}

export function announcePassageRedraw(landing = "") {
  for (const listener of redrawListeners) {
    listener(landing);
  }
}

export function landDmDraft(messageId: string) {
  if (dmDraftStore.get().trim()) {
    landedMessageId = messageId;
    announcePassageRedraw(messageId);
  }
  clearDmDraft();
}

export function resetLiveStores() {
  landedMessageId = "";
  dmDraftStore.set("");
  dmDraftLinesStore.set(NO_LINES);
  dmDraftRollsStore.set(null);
  dmDraftSeqStore.set(null);
  voiceSpeakingStore.set(NOBODY);
}

const serverDraft = () => "";
const serverDraftSeq = (): number | null => null;
const serverSpeaking = (): readonly string[] => NOBODY;

// The DM's passage as it streams in. Empty between turns.
export function useDmDraft(): string {
  return useSyncExternalStore(dmDraftStore.subscribe, dmDraftStore.get, serverDraft);
}

const serverDraftLines = (): readonly SpokenLine[] => NO_LINES;

// Who speaks the lines of it so far.
export function useDmDraftLines(): readonly SpokenLine[] {
  return useSyncExternalStore(dmDraftLinesStore.subscribe, dmDraftLinesStore.get, serverDraftLines);
}

const serverDraftRolls = (): DraftRolls | null => null;

// The draft as the passage it becomes, its dice cards marked where they stand.
export function useDmDraftContent(): string {
  const text = useDmDraft();
  const rolls = useSyncExternalStore(dmDraftRollsStore.subscribe, dmDraftRollsStore.get, serverDraftRolls);
  if (!text || !rolls) {
    return text;
  }
  const marks = rolls.ids.map((id) => `[roll:${id}]`).join("\n");
  return `${text.slice(0, rolls.at)}\n\n${marks}\n\n${text.slice(rolls.at)}`.trimStart();
}

// Where the streaming passage sits in the transcript; null for the bottom.
export function useDmDraftSeq(): number | null {
  return useSyncExternalStore(dmDraftSeqStore.subscribe, dmDraftSeqStore.get, serverDraftSeq);
}

// Who is talking, heard from the call's own sound (speaking-meter.ts), so it
// says the same on either transport and names everyone who talks at once.
export function useVoiceSpeaking(): readonly string[] {
  return useSyncExternalStore(
    voiceSpeakingStore.subscribe,
    voiceSpeakingStore.get,
    serverSpeaking,
  );
}
