// The unsent line in the table's composer, held while the table is out of
// view (audit F7). The character builder opens over a table in play in the
// table's place (?view=character, page.tsx), so the table unmounts, and the
// line a player was typing went with it: back at the table the box was
// empty. Held in the page's memory only, per table and per account: a draft
// is not something to write to the device, and the next account to sign in
// on this browser does not read the last one's.

const drafts = new Map<string, string>();

const seat = (campaignId: string, userId: string) => (campaignId && userId ? `${campaignId}\n${userId}` : "");

export function heldDraft(campaignId: string, userId: string): string {
  return drafts.get(seat(campaignId, userId)) ?? "";
}

// An empty line (sent, or cleared) holds nothing.
export function holdDraft(campaignId: string, userId: string, text: string): void {
  const key = seat(campaignId, userId);
  if (!key) {
    return;
  }
  if (text) {
    drafts.set(key, text);
  } else {
    drafts.delete(key);
  }
}
