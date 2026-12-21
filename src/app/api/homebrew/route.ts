import { withAiMark } from "@/lib/agents/ai-draft-logic";
import { currentUser, unauthorized } from "@/lib/auth";
import { createHomebrew, listHomebrew, markHomebrewEditor } from "@/lib/db/homebrew";
import { shelfOwnerFor } from "@/lib/db/workshop-coauthors";
import { getUserById } from "@/lib/db/users";
import { normalizeHomebrewForSave } from "@/lib/homebrew/species-choice-server";
import { findHomebrewMonster } from "@/lib/bestiary/homebrew-monsters";
import { spellFactsFor } from "@/lib/characters/catalog";
import { homebrewLimitProblems } from "@/lib/homebrew/limits";
import { serverPublishedNameProblem } from "@/lib/homebrew/published-names-server";
import { forgetTableFeats } from "@/lib/db/table-feats";
import { forgetTableHazards } from "@/lib/db/table-hazards";
import { createHomebrewSchema, HOMEBREW_KINDS, type HomebrewKind } from "@/lib/schemas/homebrew";
import { readSpeciesPictures } from "@/lib/homebrew/species-pictures-logic";
import { mayReadMedia } from "@/lib/media-access";
import { provenanceForCreate } from "@/lib/provenance/provenance-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The user's homebrew: items, spells and character options the pickers
// search beside the SRD and the engines read like SRD gear. Every write is
// normalized per kind (src/lib/homebrew/gear.ts), so a weapon whose damage
// the dice engine cannot roll is refused here, where a person can fix it,
// rather than mid-fight.
//
// ?workshop=<id> asks from inside a workshop: a co-author of that workshop
// reads and writes its owner's shelf, which is the workshop's Homebrew
// (src/lib/db/workshop-coauthors.ts shelfOwnerFor). Anyone else, and any
// request without it, keeps their own.

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const kindParam = new URL(request.url).searchParams.get("kind");
  const kind = HOMEBREW_KINDS.includes(kindParam as HomebrewKind)
    ? (kindParam as HomebrewKind)
    : undefined;
  // ?archived=1: the forgotten entries, for the shelf's Forgotten view.
  const archived = new URL(request.url).searchParams.get("archived") === "1";
  const shelf = shelfOwnerFor(new URL(request.url).searchParams.get("workshop"), user.id);
  // Who saved each entry last, by name, for a shared workshop's list.
  const names = new Map<string, string>();
  const nameOf = (id: string) => {
    if (!names.has(id)) names.set(id, getUserById(id)?.username ?? "Someone");
    return names.get(id)!;
  };
  const entries = listHomebrew(shelf, kind, archived ? { archived: "only" } : {}).map((entry) =>
    entry.updatedBy ? { ...entry, updatedByName: nameOf(entry.updatedBy) } : entry,
  );
  return Response.json({ entries });
}

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const raw = await request.json().catch(() => ({}));
  const parsed = createHomebrewSchema.safeParse(raw);
  if (!parsed.success) {
    // A description past what an entry keeps fails the schema as well: it is
    // named, as the limits check below names it (WA-02).
    const kind = (raw as { kind?: unknown })?.kind;
    const problems = HOMEBREW_KINDS.includes(kind as HomebrewKind) ? homebrewLimitProblems(kind as HomebrewKind, (raw as { data?: unknown }).data) : [];
    const over = problems[0];
    return Response.json(over ? { error: over.text, field: over.field } : { error: "Invalid homebrew entry." }, { status: 400 });
  }
  const published = serverPublishedNameProblem(parsed.data.kind, parsed.data.name);
  if (published) {
    return Response.json({ error: published }, { status: 400 });
  }
  // A list longer than its kind keeps is refused by name, not cut short.
  const over = homebrewLimitProblems(parsed.data.kind, parsed.data.data)[0];
  if (over) {
    return Response.json({ error: over.text, field: over.field }, { status: 400 });
  }
  // A new species' faces (issue 1375) are its author's own uploads: an
  // address of a picture they may not open is dropped, so a species cannot
  // lend itself another table's art.
  if (parsed.data.kind === "race" && parsed.data.data.pictures !== undefined) {
    const own = Object.entries(readSpeciesPictures(parsed.data.data.pictures)).filter(([, url]) => mayReadMedia(user, url));
    parsed.data.data.pictures = own.length ? Object.fromEntries(own) : undefined;
  }
  const shelf = shelfOwnerFor(new URL(request.url).searchParams.get("workshop"), user.id);
  const normalized = normalizeHomebrewForSave(parsed.data.kind, parsed.data.data, parsed.data.name, (spell) => spellFactsFor(spell, shelf), (name) => findHomebrewMonster(shelf, name)?.draft.name ?? null);
  if ("error" in normalized) {
    return Response.json({ error: normalized.error }, { status: 400 });
  }
  // Where it came from: what the maker declared (an import, a duplicate's
  // inherited chain), a catalog copy's source, else made here. A draft from
  // the GM's own AI client carries its mark through the normalizer, which
  // keeps only the fields it knows (ai-draft-logic.ts).
  const data = withAiMark(normalized.data as Record<string, unknown>, (parsed.data.data as { provenance?: unknown }).provenance) as typeof normalized.data;
  const made = createHomebrew(shelf, { ...parsed.data, data }, { provenance: provenanceForCreate(data) });
  markHomebrewEditor(made.id, user.id);
  const entry = { ...made, updatedBy: user.id };
  forgetTableFeats();
  forgetTableHazards();
  return Response.json({ entry }, { status: 201 });
}
