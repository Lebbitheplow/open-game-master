import { isErrorResponse, requireStoryAuthority, requireMember } from "@/lib/campaign-api";
import { ensureOpenChapter, listChapters, listChaptersOwed } from "@/lib/db/chapters";
import { listRewindableChapters } from "@/lib/db/snapshots";
import { countMessagesUpToSeq } from "@/lib/db/messages";
import { latestSeq } from "@/lib/db/campaigns";
import { maybeCloseChapter } from "@/lib/dm/chapter-close";
import { enqueueDmJob } from "@/lib/dm/queue";
import { publicActs } from "@/lib/dm/arc-logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Story so far: every chapter plus how far the open one has progressed.
export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const open = ensureOpenChapter(campaignId);
  const openMessageCount =
    countMessagesUpToSeq(campaignId, latestSeq(campaignId)) -
    (open.seqStart > 0 ? countMessagesUpToSeq(campaignId, open.seqStart - 1) : 0);
  return Response.json({
    chapters: listChapters(campaignId),
    // The saga's shape with nothing secret in it: act numbers, the names
    // the table was shown, and the recaps of the acts that ended.
    acts: context.campaign.storyArc ? publicActs(context.campaign.storyArc) : [],
    openMessageCount,
    // Chapters the lead may rewind to (a boundary snapshot exists).
    rewindableChapters: listRewindableChapters(campaignId),
    // Closed chapters whose title and summary are still being written behind
    // play (src/lib/dm/chapter-upkeep.ts).
    summariesOwed: listChaptersOwed(campaignId).filter((owed) => owed.upkeep === "summary").map((owed) => owed.chapter.id),
  });
}

// Party lead: close the current chapter now. Runs on the DM queue so the
// summarizing model call never interleaves with a turn in flight.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  enqueueDmJob(campaignId, () => maybeCloseChapter(campaignId, { beatCompleted: false, manual: true }));
  return Response.json({ ok: true }, { status: 202 });
}
