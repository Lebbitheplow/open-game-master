// A goal that takes several successes, counted by the server whichever tool
// rolls its checks (arc run 2026-12-26, #32).
//
// A rite was spoken line by line inside a fight, one Arcana check a round,
// and neither the table nor the GM knew how many lines were left. The scene
// tracker already counts successes (scene-tracker-logic.ts), but it was
// refused inside a fight, only scene_check moved it, and the table read a
// line when it began and when it ended. So:
//   - a goal may run inside a fight (start_scene there, or a count the GM
//     writes in a roll's reason: "The rite: 1 of 3");
//   - a check rolled with request_roll that is a try at the goal moves it;
//   - every move posts the count to the table ("The rite: 2 of 3.");
//   - a fight's goal ends with its fight.

import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { insertCampaignMessage } from "@/lib/db/messages";
import { getSceneTracker, setSceneTracker } from "@/lib/db/scene-tracker";
import { sameTask, taskStems } from "@/lib/dm/check-memory-logic";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { abandonTracker, checkTracker, countCheck, goalFromReason, goalMatches, progressLine, type SceneTracker } from "@/lib/dm/scene-tracker-logic";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";

export function tellTable(campaign: Pick<Campaign, "id">, content: string) {
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "cue-bell", content });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

function store(campaignId: string, tracker: SceneTracker) {
  setSceneTracker(campaignId, tracker);
  publishPersisted(campaignId, "scene_tracker", { tracker });
}

// The tracker as it stands now: a fight's goal whose fight is over is called
// off, so it is not shown as running in the scenes that follow.
export function liveSceneTracker(campaignId: string): SceneTracker | null {
  const tracker = getSceneTracker(campaignId);
  if (tracker?.status === "running" && tracker.encounterId && getActiveEncounter(campaignId)?.id !== tracker.encounterId) {
    const ended = abandonTracker(tracker);
    store(campaignId, ended);
    return ended;
  }
  return tracker;
}

export type GoalCount = {
  // The count as the table was told it.
  goal: string;
  // What the GM narrates now that it is reached or lost.
  ended?: string;
};

// A check rolled outside scene_check, counted toward the running goal when
// it is a try at it, or opening the goal its reason writes ("The rite: 1 of
// 3"). Null when the roll counts toward nothing.
export function countTowardGoal(
  campaign: Campaign,
  sheet: Pick<CharacterSheet, "id" | "name">,
  partyNames: readonly string[],
  roll: { reason: string; stems: readonly string[]; check: string; dc: number; total: number; success: boolean },
): GoalCount | null {
  const encounter = getActiveEncounter(campaign.id);
  const running = liveSceneTracker(campaign.id);
  const written = goalFromReason(roll.reason);
  const entry = { characterId: sheet.id, characterName: sheet.name, approach: roll.reason.slice(0, 120), skill: roll.check, dc: roll.dc, total: roll.total, success: roll.success };
  let next: SceneTracker;
  if (running?.status === "running") {
    if (running.characterIds.length > 0 && !running.characterIds.includes(sheet.id)) {
      return null;
    }
    const title = taskStems(running.title, campaign.gameSettings.tableLanguage, partyNames);
    const tried =
      goalMatches(title, roll.stems) ||
      (running.stems ? sameTask(running.stems, roll.stems) : false) ||
      (written ? goalMatches(taskStems(written.title, campaign.gameSettings.tableLanguage, partyNames), title) : false);
    if (!tried) {
      return null;
    }
    // A fight's goal counts in the fight's own rounds.
    const advanced = countCheck({ ...running, round: running.encounterId && encounter ? encounter.round : running.round }, entry);
    next = { ...advanced.tracker, stems: running.stems ?? [...roll.stems] };
  } else if (written) {
    const made = checkTracker({ kind: "ritual", title: written.title, successesNeeded: written.of, ...(encounter ? { encounterId: encounter.id } : {}) });
    if ("error" in made) {
      return null;
    }
    // The count as written says which success this try would be.
    const before = roll.success ? written.step - 1 : Math.max(0, written.step - 1);
    const advanced = countCheck({ id: crypto.randomUUID(), campaignId: campaign.id, createdAt: new Date().toISOString(), ...made.tracker, successes: before, round: encounter?.round ?? 1 }, entry);
    next = { ...advanced.tracker, stems: [...roll.stems] };
  } else {
    return null;
  }
  store(campaign.id, next);
  const line = progressLine(next);
  // The table is told when the count moves: a miss at a goal with no failure
  // limit changes nothing it reads.
  if (!running || running.status !== "running" || next.successes !== running.successes || (next.failuresAllowed > 0 && next.failures !== running.failures)) {
    tellTable(campaign, line);
  }
  return {
    goal: line,
    ...(next.status === "won"
      ? { ended: `The goal is reached. ${next.onSuccess || "Narrate what that does."}` }
      : next.status === "lost"
        ? { ended: `The goal has failed. ${next.onFailure || "Narrate what that costs them."}` }
        : {}),
  };
}

// What a repeated try in a fight is told when no goal is being counted: how
// to have the server count one.
export const GOAL_HINT = 'If this takes several successes, open reason with the goal and its count ("The rite: 1 of 3"): the server then keeps the count and tells the table each step.';
