// The words the workshop authoring tools answer a GM's own AI client with
// (src/lib/agents/authoring-tools.ts): who may draft where, what was saved,
// and what was refused in the two kinds the agent acts on (retry: fix the
// call and send it again; refused: the server said no, so stop). Pure.

// `role`: the caller's place in it (src/lib/db/workshop-coauthors.ts
// roleInWorkshop), owner, co-author, or none.
export type WorkshopFacts = { exists: boolean; kind: string; role: "owner" | "coauthor" | null };

// Only into a workshop the caller owns or co-authors: a co-author writes
// there as they do in its editors, onto the owner's shelf. A table is play,
// not prep, and another person's workshop is theirs to draft in.
export function workshopRefusal(facts: WorkshopFacts, pinnedCampaignId: string | null): string | null {
  if (!facts.exists || facts.kind !== "workshop") {
    return JSON.stringify({ error: "No workshop of yours has that id. List yours with odm_list_workshops.", retry: true, saved: null });
  }
  if (!facts.role) {
    return JSON.stringify({ error: "That workshop is not yours. These tools draft only into workshops you own or co-author.", refused: "rules", saved: null });
  }
  if (pinnedCampaignId) {
    return JSON.stringify({ error: "This connection is limited to one campaign and cannot draft into a workshop.", refused: "rules", saved: null });
  }
  return null;
}

// The turn-taking the editors keep (src/lib/workshop/editing-claims-logic.ts):
// an entry another author has open is theirs until they close it. The agent
// tries again later; nothing was written.
export function turnRefusal(holder: string): string {
  return JSON.stringify({ error: `${holder} has this entry open in the workshop right now. Try again once they have closed it.`, retry: true, saved: null });
}

// In a shared workshop an update names what it was written over, as an
// editor does: the savedAt odm_workshop_drafts gave for the entry (for a
// WorldForge entry, its fields as read). Without it a save could write over
// another author's newer words unseen.
export function baseRefusal(world: boolean): string {
  return JSON.stringify({
    error: world
      ? "This workshop is shared. Read the entry with odm_workshop_drafts (what: world) and send its fields as you read them as base, so another author's newer changes are kept."
      : "This workshop is shared. Read the entry with odm_workshop_drafts and send its savedAt as base, so another author's newer save is not written over.",
    retry: true,
    saved: null,
  });
}

export type DraftKind = "monster" | "spell" | "item" | "feat" | "table" | "lore" | "world";

type Saved = { kind: DraftKind; id: string; name: string };

function parse(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (value: unknown) => (typeof value === "string" ? value : "");

// What a route answered, as what was saved. Each route names its record
// its own way; this reads them into one shape.
export function savedFrom(kind: DraftKind, text: string): Saved & { extra: Record<string, unknown> } {
  const body = parse(text);
  const record = (body.entry ?? body.monster ?? body.table ?? body.entity ?? {}) as Record<string, unknown>;
  const extra: Record<string, unknown> = {};
  let name = str(record.name) || str(record.title);
  let id = str(record.id) || str(record.ref);
  if (kind === "monster") {
    const draft = (record.draft ?? {}) as Record<string, unknown>;
    name = name || str(draft.name);
    const stats = (draft.stats ?? draft) as Record<string, unknown>;
    if (typeof stats.cr === "number") extra.cr = stats.cr;
  }
  if (kind === "table" && Array.isArray(record.entries)) {
    extra.rows = record.entries.length;
  }
  if (kind === "world") {
    id = str(record.ref) || id;
  }
  return { kind, id, name, extra };
}

// The answer to a save: what it was, that it is an AI draft, and that
// nothing went anywhere but the GM's own workshop.
export function savedText(kind: DraftKind, text: string, updated: boolean): string {
  const saved = savedFrom(kind, text);
  return JSON.stringify({
    saved: { kind: saved.kind, id: saved.id, name: saved.name, ...saved.extra },
    updated,
    aiDrafted: true,
    published: false,
    note: "Saved in your workshop as an AI draft. Nothing is published or shared; the GM reviews it there before it is used.",
  });
}

// A refusal in the words the agent acts on. 400 and 409 are a call to fix
// (a field the editor's checks refused, a name already taken); 401, 403 and
// 404 are a no from the server; 413 and 429 a limit.
export function refusalText(status: number, text: string): string {
  const body = parse(text);
  const error = str(body.error) || text.slice(0, 400) || `The server answered ${status}.`;
  const field = str(body.field);
  if (status === 413 || status === 429) {
    return JSON.stringify({ error, refused: "limit", saved: null });
  }
  if (status === 401 || status === 403 || status === 404) {
    return JSON.stringify({ error, refused: "rules", saved: null });
  }
  // Another author saved it after the agent read it (the editors' own 409):
  // read it again, fold their words in, and send the new savedAt.
  if (status === 409) {
    const by = str(body.savedBy) || str((body.conflict as Record<string, unknown> | undefined)?.savedBy);
    return JSON.stringify({ error, ...(by ? { savedBy: by } : {}), retry: true, saved: null, next: "Read it again with odm_workshop_drafts, keep their changes, and send the new savedAt (or fields) as base." });
  }
  return JSON.stringify({ error, ...(field ? { field } : {}), retry: true, saved: null });
}
