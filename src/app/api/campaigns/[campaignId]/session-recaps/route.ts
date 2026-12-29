import { z } from "zod";
import { isErrorResponse, requireMember, steersStory, seesGmSide } from "@/lib/campaign-api";
import { queueBackfill } from "@/lib/dm/session-recap";
import { sessionList } from "@/lib/dm/session-recap-view";
import { isPlaytest, isWorkshop } from "@/lib/workshop/kind";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The table's sessions and their recaps (Story > Sessions). Every member
// reads the list; whoever steers the story may have recaps written for the
// sessions that ended before recaps were kept.

export async function GET(_request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json(sessionList(campaignId, { userId: context.user.id, steersStory: seesGmSide(context) }));
}

const bodySchema = z.object({ action: z.literal("backfill") });

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Say what to do with the earlier sessions." }, { status: 400 });
  }
  if (!steersStory(context)) {
    return Response.json({ error: "Only whoever runs the story can write recaps for earlier sessions." }, { status: 403 });
  }
  if (isWorkshop(context.campaign) || isPlaytest(context.campaign)) {
    return Response.json({ error: "Only a campaign has sessions." }, { status: 400 });
  }
  return Response.json({ ok: true, queued: queueBackfill(campaignId) });
}
