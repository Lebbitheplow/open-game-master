import { getCampaignById, latestSeq, type Campaign } from "@/lib/db/campaigns";
import { listMessagesInSeqRange } from "@/lib/db/messages";
import { sagaIndexOf, storyRests } from "@/lib/dm/arc-logic";
import { continueStory } from "@/lib/dm/arc";
import { endCampaign } from "@/lib/dm/campaign-end";
import { enqueueDmJob } from "@/lib/dm/queue";
import { hasHumanDm, narratorIsAi } from "@/lib/dm/viewer";
import { campaignSeats } from "@/lib/db/campaigns";
import { latestEventOfType, publishPersisted } from "@/lib/events";
import { endingDue, endingOpen, endingRecordOf, type EndingAnswer, type EndingRecord, type StoryEnding } from "@/lib/dm/story-ending-logic";

// The story can end (arc-logic.ts, "the story can end"). When the saga is
// played out the story rests, and after the homecoming the party lead is
// asked once, in plain words, whether it ends here or goes on. The question
// and its answer are the table's own events, as a table break's are, so a
// reload finds them and nothing of the arc has to be written to ask.

function recordOf(campaignId: string): EndingRecord | null {
  return endingRecordOf(latestEventOfType(campaignId, ["story_ending"])?.payload);
}

// Only where the engine keeps the plan: a person in the GM's seat ends their
// own story, from the settings, when they say so.
function engineKeepsPlan(campaign: Campaign): boolean {
  return narratorIsAi(campaign.gameSettings.dmMode) && !hasHumanDm(campaignSeats(campaign));
}

function endingOf(campaign: Campaign): StoryEnding | null {
  const arc = campaign.storyArc;
  return arc?.saga ? { saga: arc.saga.title, sagaIndex: sagaIndexOf(arc) } : null;
}

// The question standing open, for the lead's snapshot; null otherwise.
export function storyEndingOn(campaign: Campaign): StoryEnding | null {
  const arc = campaign.storyArc;
  if (campaign.status !== "active" || !arc || !engineKeepsPlan(campaign)) {
    return null;
  }
  return endingOpen(storyRests(arc), sagaIndexOf(arc), recordOf(campaign.id)) ? endingOf(campaign) : null;
}

// Whether the story rests with the choice still to make, for the Story
// panel: the question put away ("Not now") leaves the choice there.
export function storyAtRest(campaign: Campaign): StoryEnding | null {
  const arc = campaign.storyArc;
  return campaign.status === "active" && arc && engineKeepsPlan(campaign) && storyRests(arc) ? endingOf(campaign) : null;
}

// Asks the lead when the time has come. Called at the end of every turn
// (chapter-close.ts), with whether the table is in the middle of something.
// True when the question went up.
export function askEndingWhenDue(campaignId: string, held: boolean): boolean {
  const campaign = getCampaignById(campaignId);
  const arc = campaign?.storyArc;
  if (!campaign || campaign.status !== "active" || !arc?.saga || !engineKeepsPlan(campaign)) {
    return false;
  }
  const rests = storyRests(arc);
  const since = arc.saga.rest?.since ?? latestSeq(campaignId);
  const due = endingDue({
    rests,
    sagaIndex: sagaIndexOf(arc),
    record: recordOf(campaignId),
    linesSinceEnd: rests ? listMessagesInSeqRange(campaignId, since + 1, latestSeq(campaignId)).filter((message) => message.authorType !== "system").length : 0,
    held,
  });
  if (!due) {
    return false;
  }
  const ending = endingOf(campaign);
  publishPersisted(campaignId, "story_ending", { sagaIndex: sagaIndexOf(arc), state: "asked", storyEnding: ending } satisfies EndingRecord & { storyEnding: StoryEnding | null });
  return true;
}

// The lead's answer. "end" closes the campaign the way the settings do;
// "continue" plots the next saga on the storyteller's queue and announces
// it; "later" puts the question away and the story rests. Returns an error
// in plain words when the story is not at its end.
export function answerEnding(campaignId: string, answer: EndingAnswer): { ok: true } | { error: string } {
  const campaign = getCampaignById(campaignId);
  const arc = campaign?.storyArc;
  if (!campaign || campaign.status !== "active" || !arc || !engineKeepsPlan(campaign) || !storyRests(arc)) {
    return { error: "The story has not reached its end." };
  }
  publishPersisted(campaignId, "story_ending", { sagaIndex: sagaIndexOf(arc), state: answer, storyEnding: null } satisfies EndingRecord & { storyEnding: null });
  if (answer === "end") {
    endCampaign(campaignId);
  } else if (answer === "continue") {
    enqueueDmJob(campaignId, async () => {
      await continueStory(campaignId);
    });
  }
  return { ok: true };
}
