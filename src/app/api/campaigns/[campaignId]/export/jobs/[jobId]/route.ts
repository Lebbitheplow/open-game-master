import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { cancelExportJob, getExportJob, touchExportJob, viewOf } from "@/lib/export/export-jobs";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ campaignId: string; jobId: string }> };

// How far an export has got. Only the reader who started it sees it.
export async function GET(request: Request, { params }: Params) {
  const { campaignId, jobId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const job = getExportJob(jobId, context.user.id, campaignId);
  if (!job) {
    return Response.json({ error: requestT(request)("That export is no longer here. Start it again.") }, { status: 404 });
  }
  touchExportJob(job);
  return Response.json({ job: viewOf(job) });
}

// Stops an export still running.
export async function DELETE(request: Request, { params }: Params) {
  const { campaignId, jobId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const job = getExportJob(jobId, context.user.id, campaignId);
  if (job) {
    cancelExportJob(job);
  }
  return Response.json({ ok: true });
}
