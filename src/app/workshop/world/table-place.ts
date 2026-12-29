import { useEffect } from "react";

// Where the play table's World tab and Codex open, kept for this browser tab
// only: the campaign page has no address for either, and a tab's panel is
// drawn again each time it is opened. The two views show the same people and
// places, so each can ask the other to open on one of them; the asked panel
// reads the request as it mounts. A browser with no storage opens each where
// it always did.

export const worldPlaceKey = (campaignId: string) => `odm:world-place:${campaignId}`;
const codexAskKey = (campaignId: string) => `odm:codex-open:${campaignId}`;

// The World tab opens on this entry's page in the wiki.
export function keepWorldEntry(campaignId: string, ref: string): void {
  try {
    sessionStorage.setItem(worldPlaceKey(campaignId), JSON.stringify({ view: "wiki", entry: ref }));
  } catch {
    // Without storage the tab opens on the wiki's list.
  }
}

export type CodexAsk = { kind: "person" | "place"; id: string };

// The Codex opens this person or place the next time it is drawn.
export function askCodexEntry(campaignId: string, ask: CodexAsk): void {
  try {
    sessionStorage.setItem(codexAskKey(campaignId), JSON.stringify(ask));
  } catch {
    // Without storage the Codex opens on its list.
  }
}

export function codexAsked(campaignId: string): boolean {
  try {
    return sessionStorage.getItem(codexAskKey(campaignId)) !== null;
  } catch {
    return false;
  }
}

// The entry asked for, once: taking it clears it, so a later visit to the
// Codex opens on the list again.
export function takeCodexAsk(campaignId: string): CodexAsk | null {
  try {
    const raw = sessionStorage.getItem(codexAskKey(campaignId));
    if (raw === null) return null;
    sessionStorage.removeItem(codexAskKey(campaignId));
    const ask = JSON.parse(raw) as Partial<CodexAsk> | null;
    return ask && (ask.kind === "person" || ask.kind === "place") && typeof ask.id === "string" && ask.id ? { kind: ask.kind, id: ask.id } : null;
  } catch {
    return null;
  }
}

// ---- A chapter, from the World tab's Timeline to the Story tab ----
//
// The Timeline lists the campaign's closed chapters (TimelineChapters.tsx);
// the Story tab's Chapters section is where one is read in full and edited.
// The ask is kept the same way as the Codex's, for a Story tab drawn when it
// is turned to. A Story tab already on screen (a pane of its own beside the
// World tab) is drawn only once, so the ask is also said aloud in this
// window: the panel that is listening takes it then.

const chapterAskKey = (campaignId: string) => `odm:story-chapter-open:${campaignId}`;
const CHAPTER_ASKED = "ogm:story-chapter-asked";

// The Story tab opens this chapter the next time it is drawn, or now if it
// is on screen.
export function askStoryChapter(campaignId: string, chapterId: string): void {
  try {
    sessionStorage.setItem(chapterAskKey(campaignId), chapterId);
  } catch {
    // Without storage the Story tab opens as it always did.
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHAPTER_ASKED));
}

export function storyChapterAsked(campaignId: string): boolean {
  try {
    return sessionStorage.getItem(chapterAskKey(campaignId)) !== null;
  } catch {
    return false;
  }
}

// The chapter asked for, once: taking it clears it, so a later visit to the
// Story tab opens nothing.
export function takeStoryChapterAsk(campaignId: string): string | null {
  try {
    const id = sessionStorage.getItem(chapterAskKey(campaignId));
    if (id === null) return null;
    sessionStorage.removeItem(chapterAskKey(campaignId));
    return id || null;
  } catch {
    return null;
  }
}

// Hears a chapter being asked for while the listener is on screen.
export function useStoryChapterAsked(onAsk: () => void) {
  useEffect(() => {
    window.addEventListener(CHAPTER_ASKED, onAsk);
    return () => window.removeEventListener(CHAPTER_ASKED, onAsk);
  }, [onAsk]);
}
