import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { startExportJob, viewOf } from "@/lib/export/export-jobs";
import { pickSections } from "@/lib/export/export-model";
import { exportBodySchema, exportReaderFor, exportScopeFor } from "@/lib/export/export-request";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Starts an export and answers at once with the job to watch
// (./[jobId]/route.ts). A player's copy holds only what that player may
// see; the GM's copy is refused to anyone who does not steer the story.
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const parsed = exportBodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: t("Choose a format and what to put in it.") }, { status: 400 });
  }
  const reader = exportReaderFor(context, parsed.data.copy === "gm");
  if (parsed.data.copy === "gm" && !reader.gmCopy) {
    return Response.json({ error: t("Only the GM can export the GM's copy.") }, { status: 403 });
  }
  const scope = exportScopeFor(campaignId, parsed.data.session);
  if (!scope) {
    return Response.json({ error: t("This table has not had that session.") }, { status: 404 });
  }
  const job = startExportJob({ campaignId, reader, scope, sections: pickSections(parsed.data.sections) }, parsed.data.format);
  return Response.json({ job: viewOf(job) }, { status: 202 });
}
