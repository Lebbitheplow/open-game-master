import { lastEdit, noteEdit } from "@/lib/db/workshop-coauthors";
import { claimKey, type ClaimKind } from "@/lib/workshop/editing-claims-logic";
import { staleRecordSave, staleSaveMessage } from "@/lib/workshop/save-conflict-logic";

// The save half of turn-taking for a workshop's records that keep no author
// of their own (a storyboard beat, a fight, a roll table, a lore entry, a
// cast member, a faction, a shop, a map). Their editors send `base`, when the
// record was last saved as they opened it (the editing route's answer says
// it); a save over a newer save by someone else is refused with that save,
// the same 409 the Homebrew and Bestiary editors answer
// (src/app/workshop/coauthors/SaveConflict.tsx compares the two). Every save
// records who made it, so the next one can be judged.

// `base` comes in the save's own body beside its fields. Taken out before the
// route's schema reads the rest, so a strict schema need not know it.
export function takeBase(body: unknown): { base: string | undefined; rest: unknown } {
  if (!body || typeof body !== "object" || Array.isArray(body) || !("base" in body)) return { base: undefined, rest: body };
  const { base, ...rest } = body as Record<string, unknown>;
  return { base: typeof base === "string" ? base.slice(0, 40) : undefined, rest };
}

// The refusal for a save made over someone else's newer one, or null when
// the save may go ahead. `theirs` reads the record as it now stands, for the
// editor to lay beside its own.
export function recordClash(
  campaignId: string,
  kind: ClaimKind,
  recordId: string,
  base: string | undefined,
  userId: string,
  theirs: () => unknown,
): Response | null {
  const last = lastEdit(campaignId, claimKey(kind, recordId));
  if (!last || !staleRecordSave(base, last, userId)) return null;
  return Response.json(
    { error: staleSaveMessage(last.username), conflict: { savedBy: last.username, savedAt: last.at, record: theirs() } },
    { status: 409 },
  );
}

export function recordSaved(campaignId: string, kind: ClaimKind, recordId: string, userId: string): void {
  noteEdit(campaignId, claimKey(kind, recordId), userId);
}
