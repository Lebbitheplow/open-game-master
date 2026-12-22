import { z } from "zod";
import { hasPrepAuthority, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { listMembers } from "@/lib/db/campaigns";
import { forgetVoicePrint, voicePrintFor } from "@/lib/speaker-separation/voices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A member's voice print at this table (servers with speakerSeparation):
// kept when the GM names their voice in a recording of a session, so a
// later recording recognises them. GET says whether one is kept and from
// how many sessions; DELETE forgets it. A member forgets their own; the GM
// may forget anyone's (a voice named wrong).

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json({ sessions: voicePrintFor(context.campaign, context.user.id) });
}

const deleteSchema = z.object({ userId: z.string().max(80).optional() });

export async function DELETE(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = deleteSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Say whose voice print to forget." }, { status: 400 });
  }
  const userId = parsed.data.userId ?? context.user.id;
  if (userId !== context.user.id) {
    if (!hasPrepAuthority(context)) {
      return Response.json({ error: "Only the Game Master can forget another person's voice print." }, { status: 403 });
    }
    if (!listMembers(campaignId).some((member) => member.userId === userId)) {
      return Response.json({ error: "That person is not at this table." }, { status: 400 });
    }
  }
  return Response.json({ forgotten: forgetVoicePrint(context.campaign, userId), sessions: 0 });
}
