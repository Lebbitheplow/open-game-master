import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { campaignSessionSpans } from "@/lib/db/voice-transcript";
import { sectionCounts } from "@/lib/export/export-collect";
import { latestExportJob, viewOf } from "@/lib/export/export-jobs";
import { exportReaderFor, exportScopeFor } from "@/lib/export/export-request";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// What the export dialog offers this reader: each section with how much it
// holds for them (so an empty one is said to be empty, not offered), the
// sessions the table has had, whether a GM's copy is theirs to take, and
// the export of theirs that finished while the dialog was closed.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const search = new URL(request.url).searchParams;
  const rawSession = Number(search.get("session") ?? "");
  const session = Number.isInteger(rawSession) && rawSession > 0 ? rawSession : null;
  const reader = exportReaderFor(context, search.get("copy") === "gm");
  const scope = exportScopeFor(campaignId, session);
  if (!scope) {
    return Response.json({ error: t("This table has not had that session.") }, { status: 404 });
  }
  const spans = campaignSessionSpans(campaignId);
  const latest = latestExportJob(context.user.id, campaignId);
  return Response.json({
    sections: sectionCounts({ campaignId, reader, scope }),
    // Only a session that ended, or the one in play once it has begun.
    sessions: spans.filter((span) => span.ended || spans.length > 1).map((span) => ({ number: span.number, ended: span.ended, endedAt: span.endedAt })),
    canGmCopy: reader.steersStory,
    latestJob: latest ? viewOf(latest) : null,
  });
}
