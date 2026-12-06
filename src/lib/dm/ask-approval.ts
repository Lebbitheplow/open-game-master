import { z } from "zod";
import { getAskById, setProposalState } from "@/lib/db/asks";
import { APPROVAL_KINDS, PLAN_SCOPE, type ApprovalRequest, type ProposalRef } from "@/lib/dm/ask-plan-logic";

// Approving a planning proposal (issue 1227) is the request its hand control
// sends: the arc's PATCH, the facts' POST, the director's POST. That request
// names the proposal it settles (`approves`), and the route marks it approved
// in the same step as the change, with nothing awaited between the two.
//
// Approve was two requests at first, the change and then the mark. An arc
// edit waits on the storyteller's queue behind a turn that may take a minute
// on a local model, and a page closed or reloaded while it waited made the
// change and never sent the mark. The card then read open again, and a second
// Approve added the beat or the fact a second time. Now a proposal that is no
// longer open is refused before anything is changed.
//
// A hand edit sends no `approves` and none of this runs for it.
export const approvesSchema = z.object({
  askId: z.string().min(1).max(80),
  proposal: z.number().int().min(0).max(31),
});

export type ApprovalHold = { error: string; status: 404 | 409 };

// Why this request may not settle the proposal it names, or null when it
// may: the caller's own planning ask at this table, a proposal of a kind this
// route makes, still open. Someone else's ask is "not found", as it is in the
// list. The error is English; the route says it in the asker's language.
export function approvalHold(
  campaignId: string,
  userId: string,
  ref: ProposalRef,
  route: ApprovalRequest["route"],
): ApprovalHold | null {
  const ask = getAskById(ref.askId);
  const proposal =
    ask && ask.campaignId === campaignId && ask.userId === userId && ask.scope === PLAN_SCOPE ? ask.proposals[ref.proposal] : undefined;
  if (!proposal || !APPROVAL_KINDS[route].includes(proposal.kind)) {
    return { error: "Proposal not found.", status: 404 };
  }
  if (proposal.state !== "open") {
    return { error: "That proposal is already settled.", status: 409 };
  }
  return null;
}

// Called by the route once its change is made, in the same synchronous step.
export function markApproved(ref: ProposalRef): void {
  setProposalState(ref.askId, ref.proposal, "approved");
}
