import { z } from "zod";
import { isErrorResponse, requirePrepAuthority } from "@/lib/campaign-api";
import { listMembers } from "@/lib/db/campaigns";
import { getCampaignUpload } from "@/lib/db/session-uploads";
import { deleteUploadLine, listUploadLines, updateUploadLine } from "@/lib/db/voice-transcript";
import { announceTranscriptChange } from "@/lib/voice/transcript-view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// An uploaded session's lines, for the GM to name who spoke (a recording
// from one microphone comes in as "Speaker") and to fix a line heard wrong.
// The transcript a player reads is the same lines.

type Params = { params: Promise<{ campaignId: string; uploadId: string }> };

async function load(request: Request, params: Params["params"]) {
  const { campaignId, uploadId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const upload = getCampaignUpload(campaignId, uploadId);
  if (!upload) {
    return Response.json({ error: "That upload is gone." }, { status: 404 });
  }
  return { ...context, upload };
}

export async function GET(request: Request, { params }: Params) {
  const loaded = await load(request, params);
  if (loaded instanceof Response) return loaded;
  return Response.json({ lines: listUploadLines(loaded.upload.id) });
}

const patchSchema = z.object({
  // One line, or several at once ("these six are Mara").
  ids: z.array(z.string().max(80)).min(1).max(500),
  speaker: z.object({ label: z.string().trim().min(1).max(80), userId: z.string().max(80).optional() }).optional(),
  text: z.string().trim().min(1).max(1200).optional(),
});

export async function PATCH(request: Request, { params }: Params) {
  const loaded = await load(request, params);
  if (loaded instanceof Response) return loaded;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.speaker && parsed.data.text === undefined)) {
    return Response.json({ error: "Say who said the line, or what it should read." }, { status: 400 });
  }
  const { ids, speaker, text } = parsed.data;
  if (text !== undefined && ids.length !== 1) {
    return Response.json({ error: "Fix one line's words at a time." }, { status: 400 });
  }
  if (speaker?.userId && !listMembers(loaded.campaign.id).some((member) => member.userId === speaker.userId)) {
    return Response.json({ error: "That person is not at this table." }, { status: 400 });
  }
  let changed = 0;
  for (const id of ids) {
    if (updateUploadLine(loaded.upload.id, id, { speaker: speaker ? { label: speaker.label, userId: speaker.userId ?? "" } : undefined, text })) {
      changed += 1;
    }
  }
  if (changed) announceTranscriptChange(loaded.campaign.id);
  return Response.json({ changed });
}

const deleteSchema = z.object({ ids: z.array(z.string().max(80)).min(1).max(500) });

export async function DELETE(request: Request, { params }: Params) {
  const loaded = await load(request, params);
  if (loaded instanceof Response) return loaded;
  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Say which lines to delete." }, { status: 400 });
  }
  let deleted = 0;
  for (const id of parsed.data.ids) {
    if (deleteUploadLine(loaded.upload.id, id)) deleted += 1;
  }
  if (deleted) announceTranscriptChange(loaded.campaign.id);
  return Response.json({ deleted });
}
