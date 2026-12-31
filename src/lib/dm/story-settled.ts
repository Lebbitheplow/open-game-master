// What an act's or a saga's end settles off stage (arc run 2026-12-28, #11).
// The people the act was about kept the goals they were given in it, and the
// off-screen threads kept climbing: after the story was over the run read that
// someone had "achieved" what they wanted in act one, and that a lamp had
// fallen to a warden the party had destroyed two acts before. Zero model calls.
import { campaignLanguage, getCampaignById } from "@/lib/db/campaigns";
import { slainFoeNames } from "@/lib/db/encounters";
import { listNewsFacts, retireUntoldNews } from "@/lib/db/facts";
import { listNpcs, patchNpcAgency } from "@/lib/db/npcs";
import type { StoryArc } from "@/lib/dm/arc-logic";
import { isAvengeGoal } from "@/lib/dm/departure-logic";
import { goalIsStorys, goalOnStage } from "@/lib/dm/npc-goal-logic";
import { stageRecords } from "@/lib/dm/stage";
import { drivenBy, type WorldArc } from "@/lib/dm/world-arc-logic";
import { publishEphemeral } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";

// What the story is called and who it is against, and what it says more
// widely (npc-goal-logic.ts goalIsStorys).
export function storyWords(campaign: { title: string; description: string; storyArc: StoryArc | null } | null, threads: readonly WorldArc[]): { core: string[]; wider: string[] } {
  const story = campaign?.storyArc ?? null;
  return {
    core: [campaign?.title ?? "", story?.antagonist ?? "", story?.villain?.name ?? "", ...threads.map((thread) => thread.name)].filter(Boolean),
    wider: [campaign?.description ?? "", story?.premise ?? "", story?.stakes ?? "", ...threads.flatMap((thread) => [thread.driver, ...thread.rungs])].filter(Boolean),
  };
}

// The threads with those of `ended` settled, and what nobody has heard of
// them gone from the news.
function settleThreads(campaignId: string, threads: readonly WorldArc[], ended: (thread: WorldArc) => boolean): WorldArc[] {
  const over = threads.filter((thread) => thread.status !== "resolved" && ended(thread));
  if (!over.length) {
    return [...threads];
  }
  const names = new Set(over.map((thread) => textKey(thread.name)));
  const stale = listNewsFacts(campaignId).filter((fact) => fact.category === "world" && names.has(textKey(fact.subject)));
  if (retireUntoldNews(campaignId, stale.map((fact) => fact.id))) {
    publishEphemeral(campaignId, "facts_updated", {});
  }
  return threads.map((thread) => (over.includes(thread) ? { ...thread, status: "resolved" as const } : thread));
}

// An act has ended: the goals that were its business (the story's own, and
// those the party played out with the person at the table) are over, with no
// news of it. With a saga's end every goal of someone the party knows is, and
// so is every thread that ran beside it (`before`: the threads of the story
// that ended; a sequel's new ones run on). A departed companion's revenge is
// theirs and stays. Returns the arc to store.
export function settleActEnd(campaignId: string, before: StoryArc, arc: StoryArc, saga: boolean): StoryArc {
  const language = campaignLanguage(campaignId);
  const campaign = getCampaignById(campaignId);
  const { core, wider } = storyWords(campaign ? { ...campaign, storyArc: before } : null, before.worldArcs);
  const stage = stageRecords(campaignId);
  for (const npc of listNpcs(campaignId)) {
    const goal = npc.agency.goals.session;
    if (!goal || isAvengeGoal(npc.name, goal.text)) {
      continue;
    }
    const played = stage.get(npc.id);
    const known = Boolean(played || npc.metAt || npc.heardAt);
    if ((saga && known) || goalIsStorys(goal.text, language, core, wider) || (played && goalOnStage(goal.text, language, played.passages, [npc.name, ...npc.aliases]))) {
      patchNpcAgency(npc.id, { goals: { ...npc.agency.goals, session: undefined } });
    }
  }
  if (!saga) {
    return arc;
  }
  const ran = new Set(before.worldArcs.map((thread) => thread.id));
  return { ...arc, worldArcs: settleThreads(campaignId, arc.worldArcs, (thread) => ran.has(thread.id)) };
}

// The threads still running, those whose driver is dead settled: on the
// record, or slain in a fight without ever being on it.
export function settleDriverless(campaignId: string, threads: readonly WorldArc[]): WorldArc[] {
  if (!threads.some((thread) => thread.status !== "resolved")) {
    return [...threads];
  }
  const dead = [...listNpcs(campaignId).filter((npc) => npc.state.condition === "dead").flatMap((npc) => [npc.name, ...npc.aliases]), ...slainFoeNames(campaignId, "")];
  return settleThreads(campaignId, threads, (thread) => drivenBy(thread, dead));
}
