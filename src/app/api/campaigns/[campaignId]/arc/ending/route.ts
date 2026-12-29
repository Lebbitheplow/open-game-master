import { z } from "zod";
import { isErrorResponse, requireLead } from "@/lib/campaign-api";
import { answerEnding } from "@/lib/dm/story-ending";
import { ENDING_ANSWERS } from "@/lib/dm/story-ending-logic";
import { refuseBetweenSessions } from "@/lib/dm/session-hold";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The party lead's answer when the story has reached its end
// (src/lib/dm/story-ending.ts): it goes on with a new saga, it ends here, or
// not now. The lead's alone: it is their table's story to close or carry on.
const schema = z.object({ answer: z.enum(ENDING_ANSWERS) });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireLead(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Choose to keep playing, to end the story here, or to decide later.") }, { status: 400 });
  }
  // A new saga is plotted on the storyteller's queue, which runs nothing
  // between sessions (session-hold.ts): answered now instead.
  if (parsed.data.answer === "continue") {
    const between = refuseBetweenSessions(campaignId);
    if (between) {
      return between;
    }
  }
  const result = answerEnding(campaignId, parsed.data.answer);
  if ("error" in result) {
    return Response.json({ error: t(result.error) }, { status: 409 });
  }
  return Response.json({ ok: true }, { status: parsed.data.answer === "continue" ? 202 : 200 });
}
