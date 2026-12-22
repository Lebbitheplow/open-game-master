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
