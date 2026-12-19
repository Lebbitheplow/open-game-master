import { isErrorResponse, requireVoice } from "@/lib/campaign-api";
import { suggestFightMoves, suggestSceneIdeas } from "@/lib/dm/suggest";
import { suggestSchema } from "@/lib/dm/suggest-logic";
import { refuseDuringBreak } from "@/lib/dm/table-break";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Suggest (issue 1410): a few good moves for the player whose turn it is in
// a fight, chosen among the cards their Hand holds, or a few things their
// character could try in the scene. Like Ask it spends no turn and stores
// nothing. Unlike Ask it never waits on the GM's queue: it answers at once
// that the GM is at work, since a suggestion for a moment that has passed
// is no use (src/lib/dm/suggest.ts).
export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireVoice(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  // A table on a break, or between sessions, plays nothing: said in the
  // break's own words (src/lib/dm/table-break.ts).
  const paused = refuseDuringBreak(campaignId, undefined, request);
  if (paused) {
    return paused;
  }
  const parsed = suggestSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("That request could not be read.") }, { status: 400 });
  }
  const result =
    parsed.data.mode === "fight"
      ? await suggestFightMoves(context.campaign, context.user.id, parsed.data, request.signal)
      : await suggestSceneIdeas(context.campaign, context.user.id, parsed.data, request.signal);
  if ("error" in result) {
    return Response.json({ error: t(result.error) }, { status: result.status });
  }
  return Response.json(result);
}
