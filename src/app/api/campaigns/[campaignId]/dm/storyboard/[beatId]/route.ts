import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { storyboardBeatBodySchema } from "@/lib/schemas/storyboard-beat";
import { deleteBeat, getBeatIn, updateBeat } from "@/lib/db/workshop-beats";
import { recordClash, recordSaved, takeBase } from "@/lib/workshop/record-guard";
import { sharedSecretRefusal, worldSecretSaved } from "@/lib/workshop/card-secret-guard";
import { checkBeat, linksWithin } from "@/lib/workshop/board";
import { storyboardInventory } from "@/lib/db/workshop-common";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One card on the board. PATCH takes the whole card, including where it sits
// and what it points at, because dragging a card and retyping its title are
// the same edit as far as storage is concerned.

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; beatId: string }> },
) {
  const { campaignId, beatId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const { base, rest } = takeBase(await request.json().catch(() => ({})));
  const parsed = storyboardBeatBodySchema.safeParse(rest);
  if (!parsed.success) {
    return Response.json({ error: "That card could not be read." }, { status: 400 });
  }
  // In a shared workshop: a save over another author's newer one (a rewrite
  // or a move of the card) is refused with theirs (record-guard.ts).
  const clash = recordClash(campaignId, "story", beatId, base, context.user.id, () => getBeatIn(campaignId, beatId));
  if (clash) return clash;
  const checked = checkBeat(parsed.data);
  if ("error" in checked) {
    return Response.json({ error: checked.error }, { status: 400 });
  }
  // A link is kept only when it names a row this board may point at: its
  // own, or its shared workshop's (#159). Anything else is dropped here
  // rather than stored as sent.
  const { inventory } = storyboardInventory(context.campaign, context.user.id);
  const links = linksWithin(checked.beat.links, inventory);
  const refused = sharedSecretRefusal(context.campaign, context.user.id, { ...checked.beat, links });
  if (refused) return refused;
  // updateBeat is scoped to the campaign, so a card id from another
  // workshop reads as missing rather than as editable.
  const beat = updateBeat(campaignId, beatId, {
    ...checked.beat,
    links,
  });
  if (beat) recordSaved(campaignId, "story", beatId, context.user.id);
  if (beat?.links.secretId) worldSecretSaved(campaignId, beat.links.secretId);
  return beat
    ? Response.json({ beat })
    : Response.json({ error: "No such card." }, { status: 404 });
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string; beatId: string }> },
) {
  const { campaignId, beatId } = await params;
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  return deleteBeat(campaignId, beatId)
    ? Response.json({ ok: true })
    : Response.json({ error: "No such card." }, { status: 404 });
}
