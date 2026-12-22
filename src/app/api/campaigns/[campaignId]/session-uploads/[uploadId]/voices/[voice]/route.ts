import { isErrorResponse, requirePrepAuthority } from "@/lib/campaign-api";
import { getCampaignUpload } from "@/lib/db/session-uploads";
import { readVoiceSample } from "@/lib/speaker-separation/voices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A few seconds of one voice of a one-microphone recording, for the GM to
// hear who it is (servers with speakerSeparation). Only whoever brings
// sessions in may listen, and only until every voice is named.

type Params = { params: Promise<{ campaignId: string; uploadId: string; voice: string }> };

export async function GET(request: Request, { params }: Params) {
  const { campaignId, uploadId, voice } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const upload = getCampaignUpload(campaignId, uploadId);
  const number = Number(voice);
  if (!upload || !/^[1-9]\d?$/.test(voice)) {
    return Response.json({ error: "That voice is gone." }, { status: 404 });
  }
  const bytes = await readVoiceSample(upload.id, number);
  if (!bytes) {
    return Response.json({ error: "That voice's sample is gone: every voice was named, or it was too short to keep." }, { status: 404 });
  }
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": "audio/wav", "Cache-Control": "private, no-store", "Content-Length": String(bytes.byteLength) },
  });
}
