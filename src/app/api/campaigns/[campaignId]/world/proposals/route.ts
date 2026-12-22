import { z } from "zod";
import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { endedSessions, getProposalRun, listProposalRuns, settleStaleRuns } from "@/lib/db/session-proposals";
import { applyProposals, dismissProposals, queueSessionProposals } from "@/lib/dm/session-proposals";
import { isPlaytest, isWorkshop } from "@/lib/workshop/kind";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// What the sessions that ended propose for the campaign's world
// (src/lib/dm/session-proposals.ts), for whoever steers the story: the GM
// at a table a person runs, the party lead at an AI-run one. GET lists the
// sessions and each one's reading; ?session=N gives that session's list.
// POST reads a session again by hand ("run"), applies the ticked
// proposals with the GM's edits ("apply"), or sets some aside ("dismiss").
const editSchema = z.object({
  id: z.string().trim().min(1).max(20),
  name: z.string().trim().max(80).optional(),
  typeId: z.string().trim().max(80).optional(),
  summary: z.string().max(600).optional(),
  label: z.string().trim().max(40).optional(),
  text: z.string().max(400).optional(),
  direction: z.enum(["up", "down"]).optional(),
});
const session = z.number().int().min(1).max(100_000);
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("run"), session }),
  z.object({ action: z.literal("apply"), session, items: z.array(editSchema).min(1).max(60) }),
  z.object({ action: z.literal("dismiss"), session, ids: z.array(z.string().trim().min(1).max(20)).min(1).max(60) }),
]);

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) return context;
  settleStaleRuns(campaignId);
  const runs = new Map(listProposalRuns(campaignId).map((run) => [run.sessionNumber, run]));
  const sessions = endedSessions(campaignId).map((span) => {
    const run = runs.get(span.number);
    return {
      number: span.number,
      endedAt: span.endedAt,
      status: run?.status ?? "unread",
      open: run?.proposals.filter((proposal) => proposal.status === "open").length ?? 0,
    };
  });
  const wanted = Number(new URL(request.url).searchParams.get("session"));
  const run = Number.isInteger(wanted) && wanted > 0 ? getProposalRun(campaignId, wanted) : null;
  return Response.json({ sessions, ...(run ? { run } : {}) });
}

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) return context;
  if (isWorkshop(context.campaign) || isPlaytest(context.campaign)) {
    return Response.json({ error: "Only a campaign has sessions to read." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: "Say which session, and whether to read it, apply proposals or set them aside." }, { status: 400 });
  }
  const body = parsed.data;
  if (!endedSessions(campaignId).some((span) => span.number === body.session)) {
    return Response.json({ error: "That session has not ended yet." }, { status: 404 });
  }
  if (body.action === "run") {
    const started = queueSessionProposals(campaignId, body.session);
    return Response.json({ ok: true, ...(started ? {} : { already: true }) }, { status: 202 });
  }
  if (body.action === "dismiss") {
    if (!dismissProposals(campaignId, body.session, body.ids)) return Response.json({ error: "That session has not been read." }, { status: 404 });
    return Response.json({ run: getProposalRun(campaignId, body.session) });
  }
  const report = applyProposals(context.campaign, body.session, body.items);
  if ("error" in report) return Response.json({ error: report.error }, { status: report.status });
  return Response.json({ ...report, run: getProposalRun(campaignId, body.session) });
}
