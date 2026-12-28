import { getCampaignById } from "@/lib/db/campaigns";
import { notifyUsers } from "@/lib/db/notifications";
import { planningFailureNotice, type PlanningFailure, type PlanningReason, type PlanningWhat } from "@/lib/dm/arc-planning-logic";

// The last time a campaign's story plan could not be written, kept in memory
// beside the GM's status (status.ts): the Story panel reads it with the arc,
// and whoever steers the story is told once when it happens. A restart
// forgets it, which is right: the next chapter close plans again, and a
// campaign with no arc still shows the panel's own "generate one now".
// Lives on globalThis so dev-mode HMR cannot fork the map.

declare global {
  var __odmArcPlanningFailures: Map<string, PlanningFailure> | undefined;
}

function failures() {
  return (globalThis.__odmArcPlanningFailures ??= new Map<string, PlanningFailure>());
}

export function planningFailure(campaignId: string): PlanningFailure | null {
  return failures().get(campaignId) ?? null;
}

// A plan failed. The lead is told when this is news: the same plan failing
// again at the next chapter close, or at the lead's own second ask, is the
// trouble they already know of.
export function notePlanningFailed(campaignId: string, what: PlanningWhat, reason: PlanningReason): void {
  const known = failures().get(campaignId);
  failures().set(campaignId, { at: new Date().toISOString(), what, reason });
  if (known?.what === what) {
    return;
  }
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return;
  }
  // Whoever steers the story: the Game Master's seat when a person holds
  // it, the party lead otherwise (campaign-api.ts requireStoryAuthority).
  notifyUsers([campaign.dmUserId ?? campaign.leadUserId], {
    campaignId,
    kind: "story_plan_failed",
    body: planningFailureNotice(campaign.title, { what, reason }),
    href: `/campaigns/${campaignId}`,
  });
}

// A plan was written: the trouble is over.
export function notePlanningDone(campaignId: string): void {
  failures().delete(campaignId);
}
