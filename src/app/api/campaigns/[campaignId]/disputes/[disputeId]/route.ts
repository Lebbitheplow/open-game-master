import { z } from "zod";
import { capsFor, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { campaignSeats, listMembers } from "@/lib/db/campaigns";
import { castVote, getDispute, openVote, publicDispute, type RulingDispute } from "@/lib/db/disputes";
import { correctionsField } from "@/lib/correction-reasons";
import { tallyEarly, tallyVotes } from "@/lib/dm/dispute-logic";
import { settleRuling } from "@/lib/dm/dispute-settle";
import { isDmSeat } from "@/lib/dm/viewer";
import { publishPersisted } from "@/lib/events";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const actionSchema = z.object({
  // uphold / overrule / vote / tally: whoever steers the story.
  // cast: a member with a party slot, while the vote is open.
  // withdraw: the player who raised it.
  action: z.enum(["uphold", "overrule", "vote", "cast", "tally", "withdraw"]),
  vote: z.enum(["uphold", "overrule"]).optional(),
});

// The answer to a settling action: the dispute, and the ledger row's id
// for the reason chip when the one who settled it overruled the AI. A vote
// the last ballot settled offers no chip: the row is the raiser's, not the
// last voter's.
function settledAnswer(outcome: ReturnType<typeof settleRuling>, fallback?: RulingDispute, offerChip = true, t?: (key: string) => string) {
  if (!outcome) {
    return fallback ? Response.json({ dispute: publicDispute(fallback) }) : Response.json({ error: t ? t("Already settled.") : "Already settled." }, { status: 400 });
  }
  const ids = offerChip && outcome.correctionId ? [outcome.correctionId] : [];
  return Response.json({ dispute: publicDispute(outcome.settled), ...correctionsField(ids) });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; disputeId: string }> },
) {
  const { campaignId, disputeId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const parsed = actionSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Invalid action.") }, { status: 400 });
  }
  const dispute = getDispute(disputeId);
  if (!dispute || dispute.campaignId !== campaignId) {
    return Response.json({ error: t("Dispute not found.") }, { status: 404 });
  }
  if (dispute.status !== "open" && dispute.status !== "voting") {
    return Response.json({ error: t("That dispute is already settled.") }, { status: 400 });
  }
  const { action, vote } = parsed.data;
  const steers = capsFor(context).steersStory;
  const seats = campaignSeats(context.campaign);

  if (action === "withdraw") {
    if (dispute.raisedByUserId !== context.user.id) {
      return Response.json({ error: t("Only whoever raised it can withdraw it.") }, { status: 403 });
    }
    return settledAnswer(settleRuling(campaignId, dispute, "withdrawn", context.user.id, false), undefined, true, t);
  }

  if (action === "cast") {
    if (dispute.status !== "voting") {
      return Response.json({ error: t("There is no vote open on that dispute.") }, { status: 400 });
    }
    if (!vote) {
      return Response.json({ error: t("Say uphold or overrule.") }, { status: 400 });
    }
    const voted = castVote(disputeId, context.user.id, vote);
    if (!voted) {
      return Response.json({ error: t("You have no vote on this one.") }, { status: 403 });
    }
    const tally = tallyVotes(voted.votes, voted.voterIds);
    if (tally.outcome) {
      return settledAnswer(settleRuling(campaignId, voted, tally.outcome, null, true), voted, false, t);
    }
    publishPersisted(campaignId, "ruling_disputed", { dispute: publicDispute(voted) });
    return Response.json({ dispute: publicDispute(voted) });
  }

  if (!steers) {
    return Response.json({ error: t("Only whoever steers the story can rule on that.") }, { status: 403 });
  }
  if (action === "vote") {
    if (dispute.status !== "open") {
      return Response.json({ error: t("The vote is already open.") }, { status: 400 });
    }
    // Every seat with a party slot votes; the DM seats are who called it.
    const voterIds = listMembers(campaignId)
      .map((member) => member.userId)
      .filter((userId) => !isDmSeat(seats, userId));
    const opened = openVote(disputeId, voterIds);
    if (!opened) {
      return Response.json({ error: t("Already settled.") }, { status: 400 });
    }
    const tally = tallyVotes(opened.votes, opened.voterIds);
    if (tally.outcome) {
      return settledAnswer(settleRuling(campaignId, opened, tally.outcome, context.user.id, true), opened, true, t);
    }
    publishPersisted(campaignId, "ruling_disputed", { dispute: publicDispute(opened) });
    return Response.json({ dispute: publicDispute(opened) });
  }
  if (action === "tally") {
    if (dispute.status !== "voting") {
      return Response.json({ error: t("There is no vote to count.") }, { status: 400 });
    }
    return settledAnswer(settleRuling(campaignId, dispute, tallyEarly(dispute.votes, dispute.voterIds), context.user.id, true), undefined, true, t);
  }
  return settledAnswer(settleRuling(campaignId, dispute, action === "uphold" ? "upheld" : "overruled", context.user.id, false), undefined, true, t);
}
