// The quest check (src/lib/dm/quest-check.ts): pure halves, so a suite can
// read the list a model is shown and the answer it gives without a database.
//
// A table finished its saga with the main quest standing open, every goal
// unticked, and five of six quests active (arc run of 2026-12-26). The arc
// knew the beats were done; nothing carried that to the quest log, because
// a quest is ticked only when the GM calls tick_objective or the chapter's
// refresh names its thread, and a model does both about one time in ten. The
// check asks one small question at each chapter close: which of the open
// steps has the story finished, and did the party take on a job that is on
// no log?
//
// It answered with numbers, and each act's close swept quests shut that
// nobody had finished: a caravan's thirty people still in their glass, a
// surveyor's trail not yet walked (full campaign of 2026-12-28). It answers
// with the words of the story now, and the server looks them up.

import { stems } from "../language/language.ts";
import { textKey } from "../language/text-logic.ts";
import { parseJsonLeniently } from "./lenient-json.ts";
import type { Quest } from "./quest-logic.ts";
import { mendCopiedLines, parseClaims, type StepClaim } from "./story-evidence-logic.ts";
import { rewardText } from "./quest-reward-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

// One open step as the model is shown it: the number it answers with, and
// the quest and objective it stands for.
// `since`: when the quest was made; what was told before is no answer to it.
export type QuestStep = { questId: string; objectiveId: string; quest: string; text: string; since: string; pay?: string };

// The open steps of the quests still in play, numbered in the order they are
// listed. A quest with no step written is listed by its title, as its own
// one step. Bounded: a log of forty quests is not read out whole.
export const QUEST_CHECK_STEPS = 24;

// `sealed`: when the chapter that just closed did. The work behind a close
// writes new quests and checks the log right after, and three of eleven were
// closed by the very line that had just opened them (full campaign of
// 2027-01-01): a quest made since then waits for the next close.
export function questSteps(quests: readonly Quest[], sealed = ""): QuestStep[] {
  const steps: QuestStep[] = [];
  for (const quest of quests) {
    if (quest.status !== "active" || (sealed && quest.createdAt >= sealed)) {
      continue;
    }
    const pay = quest.reward?.copper ? { pay: rewardText(quest.reward) } : {};
    const open = quest.objectives.filter((objective) => !objective.done);
    if (!quest.objectives.length) {
      steps.push({ questId: quest.id, objectiveId: "", quest: quest.title, text: quest.title, since: quest.createdAt, ...pay });
    }
    for (const objective of open) {
      steps.push({ questId: quest.id, objectiveId: objective.id, quest: quest.title, text: objective.text, since: quest.createdAt, ...pay });
    }
    if (steps.length >= QUEST_CHECK_STEPS) {
      break;
    }
  }
  return steps.slice(0, QUEST_CHECK_STEPS);
}

// The list as the model reads it: each quest's title, its open steps under
// it, numbered straight through.
export function renderQuestSteps(steps: readonly QuestStep[]): string {
  const lines: string[] = [];
  let shown = "";
  steps.forEach((step, at) => {
    if (step.questId !== shown) {
      shown = step.questId;
      lines.push(`Quest: ${step.quest}${step.pay ? ` (pays ${step.pay})` : ""}`);
    }
    lines.push(`${at + 1}. ${step.text}`);
  });
  return lines.join("\n");
}

export type QuestCheck = {
  // The steps claimed finished, each with the words of the play given for it.
  done: StepClaim[];
  // A job the party took on that is on no log, or null.
  taken: { title: string; goal: string; pay: string } | null;
  // Coin the story promised for a listed quest: a step of it, 0-based, and
  // the promise in words.
  promised: Array<{ step: number; pay: string }>;
};

const TITLE_MAX = 120;
const GOAL_MAX = 240;

// The reply: {"done": [{"step", "quote", "answer"}], "taken": {"title", "goal", "pay"} | null,
// "promised": [{"step", "pay"}]}.
// Bare numbers are read as done with no words to show for it, which finishes
// nothing (story-evidence-logic.ts). Anything else is nothing done and
// nothing taken, so a model that cannot answer changes no quest.
export function parseQuestCheck(raw: string, stepCount: number): QuestCheck {
  const none: QuestCheck = { done: [], taken: null, promised: [] };
  const cleaned = mendCopiedLines(raw.replace(/```[a-z]*/gi, "").trim());
  if (cleaned.startsWith("[")) {
    return { ...none, done: parseClaims(cleaned, stepCount) };
  }
  const parsed = parseJsonLeniently(cleaned) as unknown;
  if (!parsed || typeof parsed !== "object") {
    return none;
  }
  const record = parsed as Record<string, unknown>;
  const job = record.taken && typeof record.taken === "object" ? (record.taken as Record<string, unknown>) : null;
  const title = typeof job?.title === "string" ? job.title.trim().slice(0, TITLE_MAX) : "";
  const goal = typeof job?.goal === "string" ? job.goal.trim().slice(0, GOAL_MAX) : "";
  const pay = typeof job?.pay === "string" ? job.pay.trim().slice(0, GOAL_MAX) : "";
  const promised = (Array.isArray(record.promised) ? (record.promised as unknown[]) : []).flatMap((entry) => {
    const { step, pay: words } = (entry && typeof entry === "object" ? entry : {}) as { step?: unknown; pay?: unknown };
    const n = Number(step);
    return Number.isInteger(n) && n >= 1 && n <= stepCount && typeof words === "string" && words.trim() ? [{ step: n - 1, pay: words.trim().slice(0, GOAL_MAX) }] : [];
  });
  return { done: Array.isArray(record.done) ? parseClaims(JSON.stringify(record.done), stepCount) : [], taken: title && goal ? { title, goal, pay } : null, promised };
}

// Whether the log already holds the job, open or settled: by its title, or
// by most of its words (stems in the table's language, function words
// dropped). A job the log holds is never added a second time, whatever the
// model calls it.
export function jobAlreadyLogged(job: { title: string; goal: string }, quests: readonly Quest[], language: TableLanguage): boolean {
  const wanted = new Set(stems(`${job.title} ${job.goal}`, language));
  if (!wanted.size) {
    return true;
  }
  return quests.some((quest) => {
    if (textKey(quest.title) === textKey(job.title)) {
      return true;
    }
    const held = new Set(stems(`${quest.title} ${quest.objectives.map((objective) => objective.text).join(" ")}`, language));
    const shared = [...wanted].filter((stem) => held.has(stem)).length;
    return shared / Math.min(wanted.size, held.size || 1) >= 0.6;
  });
}
