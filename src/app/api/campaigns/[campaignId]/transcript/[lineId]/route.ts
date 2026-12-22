import { z } from "zod";
import { isErrorResponse, requireMember, requireStoryAuthority, steersStory } from "@/lib/campaign-api";
import { deleteTranscriptLine, getTranscriptLine, updateTranscriptLine } from "@/lib/db/voice-transcript";
import { publishEphemeral } from "@/lib/events";
import { requestT } from "@/lib/request-locale";
import { speakerDirectory } from "@/lib/voice/transcript-view";
import { cleanLineText, cleanSpeaker, mayDeleteLine, ownerOfSpeaker } from "@/lib/voice/transcript-view-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One line of the voice transcript: the GM corrects a misheard line or the
// wrong speaker; the GM removes any line and a player removes their own.
const patchSchema = z
  .object({
    speaker: z.string().max(200).optional(),
    text: z.string().max(4000).optional(),
  })
  .refine((body) => body.speaker !== undefined || body.text !== undefined);

type Params = { params: Promise<{ campaignId: string; lineId: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const { campaignId, lineId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: t("Say who spoke or what was said.") }, { status: 400 });
  }
  const line = getTranscriptLine(campaignId, lineId);
  if (!line) {
    return Response.json({ error: t("That line is no longer in the transcript.") }, { status: 404 });
  }
  const speaker = parsed.data.speaker === undefined ? undefined : cleanSpeaker(parsed.data.speaker);
  const text = parsed.data.text === undefined ? undefined : cleanLineText(parsed.data.text);
  if (speaker === "" || text === "") {
    return Response.json({ error: speaker === "" ? t("A line needs someone who said it.") : t("A line needs words. Remove it instead.") }, { status: 400 });
  }
  const owners = speaker ? speakerDirectory(context.campaign, []).owners : null;
  const updated = updateTranscriptLine(campaignId, lineId, {
    speaker,
    text,
    userId: speaker && owners ? ownerOfSpeaker(speaker, owners, line.userId) : undefined,
  });
  publishEphemeral(campaignId, "transcript_updated", { at: Date.now() });
  return Response.json({ line: updated });
}

export async function DELETE(request: Request, { params }: Params) {
  const { campaignId, lineId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const line = getTranscriptLine(campaignId, lineId);
  if (!line) {
    // Already gone (another device, or the GM): the outcome asked for.
    return Response.json({ ok: true });
  }
  if (!mayDeleteLine(line, { userId: context.user.id, steersStory: steersStory(context) })) {
    return Response.json({ error: t("Only the GM or the person who said it can remove a line.") }, { status: 403 });
  }
  deleteTranscriptLine(campaignId, lineId);
  publishEphemeral(campaignId, "transcript_updated", { at: Date.now() });
  return Response.json({ ok: true });
}
