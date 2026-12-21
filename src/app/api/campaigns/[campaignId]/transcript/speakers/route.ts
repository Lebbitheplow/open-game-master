import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { campaignSessionSpans, listAllTranscriptLines, renameTranscriptSpeaker } from "@/lib/db/voice-transcript";
import { publishEphemeral } from "@/lib/events";
import { requestT } from "@/lib/request-locale";
import { speakerDirectory } from "@/lib/voice/transcript-view";
import { cleanSpeaker, ownerOfSpeaker, sessionOfLine } from "@/lib/voice/transcript-view-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Every line one speaker label has in a session, given another name at
// once: a recording that came in as "Speaker", or a microphone that was
// someone else's for the night. The GM only.
const bodySchema = z.object({
  session: z.number().int().min(1).max(100_000),
  from: z.string().min(1).max(200),
  to: z.string().min(1).max(200),
});

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  const to = parsed.success ? cleanSpeaker(parsed.data.to) : "";
  if (!parsed.success || !to) {
    return Response.json({ error: t("Say whose lines these are.") }, { status: 400 });
  }
  const spans = campaignSessionSpans(campaignId);
  const ids = listAllTranscriptLines(campaignId)
    .filter((line) => line.speaker === parsed.data.from && sessionOfLine(spans, line) === parsed.data.session)
    .map((line) => line.id);
  // The lines become the player's behind the new name, so they can remove
  // their own; a name nobody at the table owns leaves them where they were.
  const owner = ownerOfSpeaker(to, speakerDirectory(context.campaign, []).owners, "");
  const changed = renameTranscriptSpeaker(campaignId, ids, to, owner || null);
  publishEphemeral(campaignId, "transcript_updated", { at: Date.now() });
  return Response.json({ changed });
}
