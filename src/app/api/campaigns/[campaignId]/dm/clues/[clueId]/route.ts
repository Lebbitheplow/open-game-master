import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { deleteStoryClue, getStoryClue, listRevelations, updateStoryClue } from "@/lib/db/story-clues";
import { clueTargetsFor, resolveClueTarget } from "@/lib/db/story-views";
import { deliverClue, undeliverClue } from "@/lib/dm/story-progress";
import { publishEphemeral } from "@/lib/events";
import { clueBodySchema, clueStateSchema } from "@/lib/schemas/story";
import { checkClue, type ClueDraft } from "@/lib/story/clues-logic";
import { keepRecordVersion } from "@/lib/db/record-versions";
import { noteEdit } from "@/lib/db/workshop-coauthors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One clue. PATCH with { text, revelationId, target } edits it; PATCH with
// { delivered } gives it to the party or takes that back (a campaign only:
// a workshop is prep, and nothing in it has been given to anyone). DELETE
// removes it.

export async function PATCH(request: Request, { params }: { params: Promise<{ campaignId: string; clueId: string }> }) {
  const { campaignId, clueId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const body = await request.json().catch(() => null);
  const state = clueStateSchema.safeParse(body);
  if (state.success) {
    if (context.campaign.kind === "workshop") {
      return Response.json({ error: "A workshop is prep: clues are given to a party in a campaign." }, { status: 400 });
    }
    const result = state.data.delivered
      ? deliverClue(context.campaign, clueId, state.data.how?.trim().slice(0, 160) ?? "")
      : undeliverClue(context.campaign, clueId);
    if ("error" in result) {
      return Response.json({ error: result.error }, { status: "retry" in result ? 404 : 409 });
    }
    return Response.json({ clue: result });
  }
  const parsed = clueBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "That clue could not be read." }, { status: 400 });
  }
  const current = getStoryClue(campaignId, clueId);
  if (!current) {
    return Response.json({ error: "That clue is gone. Read the list again." }, { status: 404 });
  }
  const checked = checkClue({ text: current.text, revelationId: current.revelationId, ...parsed.data });
  if ("error" in checked) {
    return Response.json({ error: checked.error }, { status: 400 });
  }
  const revelationId = listRevelations(campaignId).some((entry) => entry.id === checked.clue.revelationId) ? checked.clue.revelationId : "";
  const target = parsed.data.target === undefined ? current.target : resolveClueTarget(clueTargetsFor(context.campaign), parsed.data.target);
  const next: ClueDraft = { ...checked.clue, revelationId, target };
  // The clue as it stood is kept as an earlier version first, with who
  // wrote it (src/lib/db/record-versions.ts), and this save is noted as
  // this author's.
  const fields = (clue: ClueDraft) => ({ text: clue.text, revelationId: clue.revelationId, target: clue.target });
  keepRecordVersion("clue", campaignId, clueId, { name: current.text.slice(0, 80), data: fields(current) }, { name: next.text.slice(0, 80), data: fields(next) });
  const updated = updateStoryClue(campaignId, clueId, next);
  noteEdit(campaignId, `clue:${clueId}`, context.user.id);
  publishEphemeral(campaignId, "story_clues_updated", { at: Date.now() });
  return Response.json({ clue: updated });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ campaignId: string; clueId: string }> }) {
  const { campaignId, clueId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (!deleteStoryClue(campaignId, clueId)) {
    return Response.json({ error: "That clue is already gone." }, { status: 404 });
  }
  publishEphemeral(campaignId, "story_clues_updated", { at: Date.now() });
  return Response.json({ ok: true });
}
