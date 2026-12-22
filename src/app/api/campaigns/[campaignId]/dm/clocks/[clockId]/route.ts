import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { deleteStoryClock, getStoryClock, updateStoryClockDraft } from "@/lib/db/story-clocks";
import { clockAttachOptions } from "@/lib/db/story-views";
import { moveStoryClock } from "@/lib/dm/story-progress";
import { publishEphemeral } from "@/lib/events";
import { clockBodySchema, clockMoveSchema } from "@/lib/schemas/story";
import { checkClock, type ClockDraft } from "@/lib/story/clocks-logic";
import { keepRecordVersion } from "@/lib/db/record-versions";
import { noteEdit } from "@/lib/db/workshop-coauthors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One clock. POST { by, reason } moves it (the GM's hand, recorded in its
// history like the storyteller's); PATCH edits what it is; DELETE removes it.

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string; clockId: string }> }) {
  const { campaignId, clockId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = clockMoveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Say how many segments to move it, forward or back." }, { status: 400 });
  }
  const moved = moveStoryClock(context.campaign, clockId, parsed.data.by, "gm", parsed.data.reason?.trim() ?? "");
  if ("error" in moved) {
    return Response.json({ error: moved.error }, { status: "retry" in moved ? 404 : 409 });
  }
  return Response.json(moved);
}

export async function PATCH(request: Request, { params }: { params: Promise<{ campaignId: string; clockId: string }> }) {
  const { campaignId, clockId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = clockBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "That clock could not be read." }, { status: 400 });
  }
  const current = getStoryClock(campaignId, clockId);
  if (!current) {
    return Response.json({ error: "That clock is gone. Read the list again." }, { status: 404 });
  }
  const checked = checkClock({ ...current, ...parsed.data });
  if ("error" in checked) {
    return Response.json({ error: checked.error }, { status: 400 });
  }
  const { clock } = checked;
  if (clock.attachKind !== "threat" && !clockAttachOptions(context.campaign)[clock.attachKind].some((entry) => entry.id === clock.attachId)) {
    return Response.json({ error: "What that clock belongs to is not in this campaign. Pick again." }, { status: 400 });
  }
  // The clock's own fields as they stood are kept as an earlier version
  // first, with who wrote them (src/lib/db/record-versions.ts); its ticks
  // are play, kept in its own history.
  // The place it changes when it fills is one of those fields: a save that
  // only changes it keeps a version too, and opening one brings it back.
  const fields = (draft: ClockDraft) => ({ name: draft.name, segments: draft.segments, attachKind: draft.attachKind, attachId: draft.attachId, fills: draft.fills, pace: draft.pace, placeEffect: draft.placeEffect ?? null });
  keepRecordVersion("clock", campaignId, clockId, { name: current.name, data: fields(current), savedAt: current.updatedAt }, { name: clock.name, data: fields(clock) });
  const updated = updateStoryClockDraft(campaignId, clockId, clock);
  noteEdit(campaignId, `clock:${clockId}`, context.user.id);
  publishEphemeral(campaignId, "story_clocks_updated", { at: Date.now() });
  return Response.json({ clock: updated });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ campaignId: string; clockId: string }> }) {
  const { campaignId, clockId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (!deleteStoryClock(campaignId, clockId)) {
    return Response.json({ error: "That clock is already gone." }, { status: 404 });
  }
  publishEphemeral(campaignId, "story_clocks_updated", { at: Date.now() });
  return Response.json({ ok: true });
}
