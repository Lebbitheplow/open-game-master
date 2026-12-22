import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { forgetRevelation, learnRevelation } from "@/lib/dm/story-progress";
import { learnedBodySchema } from "@/lib/schemas/story";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The GM marking a secret as worked out by the party, or taking that back.
// The storyteller does the same with story_mark; both go through
// src/lib/dm/story-progress.ts, so the chronicle line and the event are one.

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (context.campaign.kind === "workshop") {
    return Response.json({ error: "A workshop is prep: a party learns secrets in a campaign." }, { status: 400 });
  }
  const parsed = learnedBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Say which secret, and whether the party knows it." }, { status: 400 });
  }
  if (!parsed.data.learned) {
    const refused = forgetRevelation(context.campaign, parsed.data.revelationId);
    return refused ? Response.json({ error: refused.error }, { status: 404 }) : Response.json({ ok: true });
  }
  const result = learnRevelation(context.campaign, parsed.data.revelationId, parsed.data.how?.trim().slice(0, 160) ?? "");
  if ("error" in result) {
    return Response.json({ error: result.error }, { status: "retry" in result ? 404 : 409 });
  }
  return Response.json({ revelation: result });
}
