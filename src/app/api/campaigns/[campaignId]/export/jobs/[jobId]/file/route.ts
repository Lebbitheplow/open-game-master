import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { exportJobFile, getExportJob } from "@/lib/export/export-jobs";
import { requestT } from "@/lib/request-locale";
import { attachmentDisposition } from "@/lib/serve-file";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The finished file, for the reader who asked for it.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string; jobId: string }> }) {
  const { campaignId, jobId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const job = getExportJob(jobId, context.user.id, campaignId);
  const file = job ? exportJobFile(job) : null;
  if (!file) {
    return Response.json({ error: requestT(request)("That export is no longer here. Start it again.") }, { status: 404 });
  }
  return new Response(file.bytes as BodyInit, {
    headers: {
      "Content-Type": file.contentType,
      "Content-Disposition": attachmentDisposition(file.filename),
      "Cache-Control": "private, no-store",
    },
  });
}
