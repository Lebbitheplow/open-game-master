// The threads the plan keeps off the party's quest log (arc-logic.ts
// holdSpoilerThreads), opened by the story itself: once a narration has said
// the name a thread was held for, the quest that names it tells the table
// nothing new, and it goes on the log.
import { getCampaignById, setStoryArc } from "@/lib/db/campaigns";
import { releaseThreadsNamedIn, threadHeld } from "@/lib/dm/arc-logic";
import { publishEphemeral } from "@/lib/events";

// True when a thread was opened. `told` is what the table just read.
export function releaseHeldThreads(campaignId: string, told: string): boolean {
  const arc = getCampaignById(campaignId)?.storyArc;
  if (!arc || !told.trim() || !arc.subArcs.some(threadHeld)) {
    return false;
  }
  const next = releaseThreadsNamedIn(arc, told);
  if (!next) {
    return false;
  }
  setStoryArc(campaignId, next, arc);
  publishEphemeral(campaignId, "quests_updated", { at: Date.now() });
  return true;
}
