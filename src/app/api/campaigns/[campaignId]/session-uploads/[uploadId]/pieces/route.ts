import { isErrorResponse, requirePrepAuthority } from "@/lib/campaign-api";
import { getCampaignUpload, updateUpload } from "@/lib/db/session-uploads";
import { writePiece } from "@/lib/session-upload/storage";
import { MAX_UPLOAD_BYTES, UPLOAD_PIECE_BYTES } from "@/lib/session-upload/upload-logic";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One piece of a recording on its way in, written where it belongs: an
// uploaded file in 8 MB pieces (a dropped connection resumes from the last
// piece the server has), or a "Record here" take every few seconds (a
// closed tab loses at most the last few seconds). The body is the raw
// bytes; ?offset= says where they go.
const querySchema = z.object({ offset: z.coerce.number().int().min(0).max(MAX_UPLOAD_BYTES) });

export async function PUT(request: Request, { params }: { params: Promise<{ campaignId: string; uploadId: string }> }) {
  const { campaignId, uploadId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const upload = getCampaignUpload(campaignId, uploadId);
  if (!upload) {
    return Response.json({ error: "That upload is gone." }, { status: 404 });
  }
  if (upload.status !== "receiving") {
    return Response.json({ error: "That upload is already complete.", status: upload.status }, { status: 409 });
  }
  const query = querySchema.safeParse({ offset: new URL(request.url).searchParams.get("offset") });
  if (!query.success) {
    return Response.json({ error: "Say where the piece goes (?offset=)." }, { status: 400 });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length || bytes.length > UPLOAD_PIECE_BYTES) {
    return Response.json({ error: "A piece must hold between 1 byte and 8 MB." }, { status: 400 });
  }
  const file = upload.files[0];
  const offset = query.data.offset;
  const limit = upload.kind === "upload" ? file.bytes : MAX_UPLOAD_BYTES;
  if (offset + bytes.length > limit) {
    return Response.json({ error: "That piece runs past the end of the file." }, { status: 400 });
  }
  let received: number;
  try {
    received = await writePiece(upload.id, file.stored, offset, bytes);
  } catch (error) {
    if (error instanceof RangeError) {
      // A piece went missing: say where to carry on from.
      return Response.json({ error: "A piece is missing.", received: upload.progress.received ?? 0 }, { status: 409 });
    }
    throw error;
  }
  updateUpload(upload.id, {
    progress: { ...upload.progress, received },
    ...(upload.kind === "record" ? { files: [{ ...file, bytes: received }] } : {}),
  });
  return Response.json({ received });
}
