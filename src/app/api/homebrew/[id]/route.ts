import { withAiMark } from "@/lib/agents/ai-draft-logic";
import { currentUser, unauthorized } from "@/lib/auth";
import { archiveHomebrew, deleteHomebrew, getHomebrew, restoreHomebrew } from "@/lib/db/homebrew";
import { updateHomebrewCarried } from "@/lib/db/homebrew-rename";
import { serverPublishedNameProblem } from "@/lib/homebrew/published-names-server";
import { normalizeHomebrewForSave } from "@/lib/homebrew/species-choice-server";
import { raceGrantsFor, spellFactsFor } from "@/lib/characters/catalog";
import { homebrewLimitProblems } from "@/lib/homebrew/limits";
import { z } from "zod";
import { patchHomebrewSchema } from "@/lib/schemas/homebrew";
import { forgetSpeciesRules } from "@/lib/characters/species-rules";
import { resyncSpeciesSpeed, resyncSpeciesSpellCounters } from "@/lib/db/species-spell-resync";
import { forgetTableFeats } from "@/lib/db/table-feats";
import { forgetTableHazards } from "@/lib/db/table-hazards";
import { textKey } from "@/lib/language/text-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { id } = await params;
  const entry = getHomebrew(user.id, id);
  return entry
    ? Response.json({ entry })
    : Response.json({ error: "Not found." }, { status: 404 });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { id } = await params;
  const existing = getHomebrew(user.id, id);
  if (!existing) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }
  const raw = await request.json().catch(() => ({}));
  const parsed = patchHomebrewSchema.safeParse(raw);
  if (!parsed.success) {
    // An over-long description fails the schema as well: it is named (WA-02).
    const over = homebrewLimitProblems(existing.kind, (raw as { data?: unknown })?.data)[0];
    return Response.json(over ? { error: over.text, field: over.field } : { error: "Invalid homebrew patch." }, { status: 400 });
  }
  // A rename to a published name is refused; an entry saved under one before
  // the rule keeps its name (and the editor says what that means).
  const renamed = parsed.data.name !== undefined && textKey(parsed.data.name) !== textKey(existing.name);
  const published = renamed ? serverPublishedNameProblem(existing.kind, parsed.data.name ?? "") : null;
  if (published) {
    return Response.json({ error: published }, { status: 400 });
  }
  let data = parsed.data.data;
  if (data !== undefined && existing.kind === "race") {
    // A species' pictures are set through their own route the moment they
    // are added (pictures/route.ts), and a painting lands while the form is
    // open: a save carries the form's other fields and keeps the stored
    // pictures, or a save made mid-paint would take the new picture away.
    const kept = { ...data };
    delete kept.pictures;
    if (existing.data.pictures) kept.pictures = existing.data.pictures;
    data = kept;
  }
  if (data !== undefined) {
    // A list longer than its kind keeps is refused by name, not cut short.
    const over = homebrewLimitProblems(existing.kind, data)[0];
    if (over) {
      return Response.json({ error: over.text, field: over.field }, { status: 400 });
    }
    const normalized = normalizeHomebrewForSave(existing.kind, data, parsed.data.name ?? existing.name, (spell) => spellFactsFor(spell, user.id));
    if ("error" in normalized) {
      return Response.json({ error: normalized.error }, { status: 400 });
    }
    // A draft from the GM's own AI client marks the entry for good; a save
    // from the editor keeps an earlier mark (src/lib/db/homebrew.ts).
    data = withAiMark(normalized.data as Record<string, unknown>, (parsed.data.data as { provenance?: unknown } | undefined)?.provenance) as typeof normalized.data;
  }
  // A new name is carried to the sheets, entries and tables that held the
  // old one (src/lib/db/homebrew-rename.ts), so a renamed subclass keeps its
  // characters; `carried` says how many.
  const updated = updateHomebrewCarried(user.id, id, { name: parsed.data.name, data });
  forgetSpeciesRules(`homebrew:${id}`);
  // A species' spells reach the characters already at a table (issue #833).
  if (updated && existing.kind === "race") {
    resyncSpeciesSpellCounters(`homebrew:${id}`);
    // And its walking speed, as its size does (species-spell-resync.ts).
    const speed = raceGrantsFor(`homebrew:${id}`, [user.id])?.speed;
    if (speed !== undefined) {
      resyncSpeciesSpeed(`homebrew:${id}`, speed);
    }
  }
  forgetTableFeats();
  forgetTableHazards();
  if (!updated) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }
  return Response.json({ entry: updated.entry, carried: updated.carried });
}

// Forgets an entry: it is archived (src/lib/db/homebrew.ts archiveHomebrew),
// off the shelf and out of every picker, and whatever already carries it
// keeps its rules. ?purge=1 deletes a forgotten one for good. POST
// {restore: true} brings one back.
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { id } = await params;
  const purge = new URL(request.url).searchParams.get("purge") === "1";
  const done = purge ? deleteHomebrew(user.id, id) : archiveHomebrew(user.id, id) || Boolean(getHomebrew(user.id, id)?.archivedAt);
  if (!done) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }
  forgetSpeciesRules(`homebrew:${id}`);
  // A species purged for good takes its spells' counters with it; one only
  // archived keeps its rules, as everything carrying it does.
  if (purge) {
    resyncSpeciesSpellCounters(`homebrew:${id}`, { gone: true });
  }
  forgetTableFeats();
  forgetTableHazards();
  return Response.json({ ok: true });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const { id } = await params;
  const parsed = z.object({ restore: z.literal(true) }).safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Expected {restore: true}." }, { status: 400 });
  }
  if (!restoreHomebrew(user.id, id)) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }
  forgetSpeciesRules(`homebrew:${id}`);
  forgetTableFeats();
  forgetTableHazards();
  return Response.json({ entry: getHomebrew(user.id, id) });
}
