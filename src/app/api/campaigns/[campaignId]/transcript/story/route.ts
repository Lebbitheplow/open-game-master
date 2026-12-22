import { forSeat, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { listSheets } from "@/lib/db/sheets";
import { getTranscriptLine } from "@/lib/db/voice-transcript";
import { requestT } from "@/lib/request-locale";
import { storyAround } from "@/lib/voice/transcript-view";
import type { CampaignMessage } from "@/lib/db/messages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The story around a line of the transcript: what the chronicle said just
// before it was spoken and just after, so a reader can see what the table
// was talking about. The chronicle is the table's own, read as this seat
// reads it (a creature it has not seen stays unnamed).
const MAX_TEXT = 700;

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const lineId = new URL(request.url).searchParams.get("line") ?? "";
  const line = lineId.length <= 64 ? getTranscriptLine(campaignId, lineId) : null;
  if (!line) {
    return Response.json({ error: t("That line is no longer in the transcript.") }, { status: 404 });
  }
  const names = new Map(listSheets(campaignId).map((sheet) => [sheet.id, sheet.name]));
  const shape = (message: CampaignMessage) => ({
    seq: message.seq,
    kind: message.authorType === "dm" ? "dm" : "player",
    speaker:
      message.authorType === "dm"
        ? (message.speaker?.name ?? "")
        : (message.characterId && names.get(message.characterId)) || t("A player"),
    text: message.content.length > MAX_TEXT ? `${message.content.slice(0, MAX_TEXT).trimEnd()}...` : message.content,
  });
  const around = storyAround(campaignId, line.createdAt);
  return Response.json(forSeat(context, { before: around.before.map(shape), after: around.after.map(shape) }));
}
