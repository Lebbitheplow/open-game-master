// Quests a table can read and a DM can write (docs/vtt-parity-
// implementation-plan.md section 5.7). The story arc still compiles its
// sub-arcs into quests; a human DM adds their own and ticks objectives by
// hand. Pure normalisation and the prompt block; storage is db/quests.ts.

import { containsPhrase, textKey } from "../language/text-logic.ts";
import { formatPrice } from "../srd/currency.ts";
import { paidTo, rewardDue, rewardText, type QuestReward } from "./quest-reward-logic.ts";

export const QUEST_STATUSES = ["active", "done", "failed", "hidden"] as const;
export type QuestStatus = (typeof QUEST_STATUSES)[number];

export type QuestObjective = { id: string; text: string; done: boolean };

export type Quest = {
  id: string;
  campaignId: string;
  title: string;
  status: QuestStatus;
  objectives: QuestObjective[];
  // "arc" rows mirror a sub-arc and follow it; "dm" rows are hand-written.
  source: "arc" | "dm";
  // The sub-arc id for arc rows, so a re-compile finds its own.
  sourceRef: string;
  // "party" for the quest log everyone reads, "dm" for the DM's own list.
  visibility: "party" | "dm";
  // What it pays, and what of that is paid; null for a quest that promised
  // nothing.
  reward: QuestReward | null;
  createdAt: string;
  updatedAt: string;
};

export const QUEST_TITLE_MAX = 120;
export const QUEST_OBJECTIVE_MAX = 240;
export const QUEST_OBJECTIVES_MAX = 12;

export function normalizeQuestStatus(raw: unknown): QuestStatus {
  return QUEST_STATUSES.includes(raw as QuestStatus) ? (raw as QuestStatus) : "active";
}

// A line that is filler, not a step: more dots than letters ("We ... ....?",
// ".. …..?"). A small model wrote a quest's steps that way when its thought
// was cut short, and they replaced the quest's real objective on the party's
// log (live table of 2026-12-12).
const FILLER = /\.{2,}|…/;

export function fillerLine(text: string): boolean {
  const dots = (text.match(/[.…]/g) ?? []).length;
  const letters = (text.match(/[\p{L}\p{N}]/gu) ?? []).length;
  return FILLER.test(text) && dots >= letters;
}

// A step as the log shows it: the filler a line trails off into is no part
// of it ("Accept the job … … ……" is "Accept the job").
function withoutTrailingFiller(text: string): string {
  return text.replace(/(?:\s*(?:\.{2,}|…))+\s*[?!]?\s*$/u, "").trim() || text;
}

// Whether a list sent as a quest's objectives holds any such line: the list
// was not written whole, and the quest's steps are not replaced by it.
export function garbledObjectives(raw: unknown): boolean {
  return Array.isArray(raw) && raw.some((item) => typeof item === "string" && fillerLine(item));
}

// Objectives from the wire: objects keep their id and tick, and a string is
// a line of the list. Against the list a quest already has (`previous`), a
// line whose text is one of its objectives is that objective, its id and
// tick kept: the model and the console restate the whole list to add a step
// or reword one, and a restatement used to clear every tick. Any other line
// is a fresh objective, numbered past every id the list holds.
export function normalizeObjectives(raw: unknown, previous: QuestObjective[] = []): QuestObjective[] {
  if (!Array.isArray(raw)) {
    return previous;
  }
  const items = raw.slice(0, QUEST_OBJECTIVES_MAX);
  const taken = new Set<string>(previous.map((objective) => objective.id));
  for (const item of items) {
    const id = item && typeof item === "object" ? (item as Record<string, unknown>).id : undefined;
    if (typeof id === "string" && id) {
      taken.add(id.slice(0, 24));
    }
  }
  let next = previous.length;
  const fresh = () => {
    do {
      next += 1;
    } while (taken.has(`o${next}`));
    taken.add(`o${next}`);
    return `o${next}`;
  };
  const kept = new Set<string>();
  const out: QuestObjective[] = [];
  for (const item of items) {
    if (typeof item === "string") {
      const text = withoutTrailingFiller(item.trim()).slice(0, QUEST_OBJECTIVE_MAX);
      if (!text || fillerLine(item)) {
        continue;
      }
      const same = previous.find((objective) => !kept.has(objective.id) && textKey(objective.text) === textKey(text));
      if (same) {
        kept.add(same.id);
        out.push({ id: same.id, text, done: same.done });
      } else {
        out.push({ id: fresh(), text, done: false });
      }
      continue;
    }
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      const text = typeof record.text === "string" ? record.text.trim().slice(0, QUEST_OBJECTIVE_MAX) : "";
      if (!text) {
        continue;
      }
      const id = typeof record.id === "string" && record.id ? record.id.slice(0, 24) : fresh();
      kept.add(id);
      out.push({ id, text, done: record.done === true });
    }
  }
  return out;
}

export function tickObjective(objectives: QuestObjective[], objectiveId: string, done: boolean): QuestObjective[] {
  return objectives.map((objective) => (objective.id === objectiveId ? { ...objective, done } : objective));
}

// A quest settled done has done its steps: the story finishes a job far
// more often than the storyteller ticks the steps on the way (play-test
// 2026-12-19, done quests with every step open). A failed one keeps the
// steps it got to. How a quest reads, not what its row holds (db/quests.ts
// mapQuest): opened again, it shows the steps the party had reached.
export function settledObjectives(objectives: QuestObjective[], status: QuestStatus | undefined): QuestObjective[] {
  return status === "done" && objectives.some((objective) => !objective.done) ? objectives.map((objective) => ({ ...objective, done: true })) : objectives;
}

export const DM_ONLY_MARK = "[GM only] ";

// What a quest pays, on its line of the prompt: nothing for one that promised
// no coin, or whose promise is paid.
function promiseLine(quest: Quest, heroIds: readonly string[]): string {
  if (!quest.reward?.copper) {
    return "";
  }
  const due = rewardDue(quest.reward, heroIds);
  if (heroIds.length && !due.size) {
    return quest.status === "active" ? ` {pays ${rewardText(quest.reward)}: paid}` : "";
  }
  const paid = heroIds.reduce((sum, id) => sum + paidTo(quest.reward!, id), 0);
  return ` {pays ${rewardText(quest.reward)}${paid ? `, ${formatPrice(paid)} of it paid` : ""}${quest.status === "done" ? "; done, and the server pays the rest when they meet whoever owes it" : ""}}`;
}

// The quest block the model reads: active party quests with their ticks,
// then the DM's own with a mark. Bounded so it never crowds the turn.
export function renderQuestsForPrompt(quests: Quest[], budget = 1_200, heroIds: readonly string[] = []): string {
  const lines: string[] = [];
  let used = 0;
  for (const quest of quests) {
    // A finished quest leaves the list once it has paid; one still owed for
    // stays, so the GM knows who owes it and that the server pays it.
    const pay = promiseLine(quest, heroIds);
    if (quest.status !== "active" && !(quest.status === "done" && pay)) {
      continue;
    }
    const ticks = quest.objectives.length
      ? ` (${quest.objectives.map((objective) => `${objective.done ? "[x]" : "[ ]"} ${objective.text}`).join("; ")})`
      : "";
    const line = `- ${quest.visibility === "dm" ? DM_ONLY_MARK : ""}${quest.title}${ticks}${pay}`;
    if (used + line.length > budget) {
      break;
    }
    lines.push(line);
    used += line.length;
  }
  return lines.length ? `Quests (the party's log; a ticked objective is done):\n${lines.join("\n")}` : "";
}

// The open list is not the whole log. A settled quest named in the current
// turn (or one of the most recently updated settled quests) can settle a
// contradiction with stale dialogue. Keep this brief and omit private rows.
export function renderSettledQuestsForPrompt(quests: Quest[], playerText: string, budget = 600): string {
  const groups = new Map<string, Quest[]>();
  for (const quest of questsVisibleTo(quests, false)) {
    const key = textKey(quest.title);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(quest);
    else groups.set(key, [quest]);
  }
  const candidates = [...groups].flatMap(([key, group]) => {
    const settled = group.filter((quest) => quest.status === "done" || quest.status === "failed");
    if (!settled.length) return [];
    const updatedMs = settled.reduce((latest, quest) => Math.max(latest, Date.parse(quest.updatedAt) || 0), 0);
    return [{ group, named: containsPhrase(playerText, key), updatedMs }];
  }).sort((a, b) => Number(b.named) - Number(a.named) || b.updatedMs - a.updatedMs);

  const heading = "Quest book status (authoritative over earlier narration and NPC dialogue; omission is not evidence that a quest is open):";
  let used = heading.length;
  let recent = 0;
  const lines: string[] = [];
  for (const { group, named } of candidates) {
    if (lines.length === 5) break;
    if (!named && recent >= 3) continue;
    const title = group[0].title.replace(/\s+/gu, " ").trim();
    const counts = (["active", "done", "failed"] as const)
      .map((status) => ({ status: status === "active" ? "open" : status === "done" ? "completed" : "failed", count: group.filter((q) => q.status === status).length }))
      .filter(({ count }) => count > 0);
    const line = group.length === 1
      ? `- ${title}: ${counts[0].status}`
      : `- ${title}: ${group.length} distinct quests (${counts.map(({ status, count }) => `${count} ${status}`).join(", ")}); clarify which quest before giving a single status.`;
    if (used + line.length + 1 > budget) continue;
    lines.push(line);
    used += line.length + 1;
    if (!named) recent += 1;
  }
  return lines.length ? [heading, ...lines].join("\n") : "";
}

// What a player's quest log holds: party quests, never the DM's own.
export function questsVisibleTo(quests: Quest[], steersStory: boolean): Quest[] {
  return steersStory ? quests : quests.filter((quest) => quest.visibility === "party" && quest.status !== "hidden");
}

// A journal lookup is an out-of-story table note, not a model turn. Always
// use the party view, even when the person asking could see GM-only rows in
// their own panel: this answer is published to the entire table. `t` is the
// table's own language (lend-character.ts tableT), as for every stored line.
const JOURNAL_STATUS = {
  active: "{title} (open)",
  done: "{title} (completed)",
  failed: "{title} (failed)",
  hidden: "{title}",
} as const;

export function questLogReadback(quests: Quest[], scope: "all" | "open", t: (key: string, vars?: Record<string, string | number>) => string): string {
  const title = t("Quest log (saved state)");
  const visible = questsVisibleTo(quests, false).filter((quest) => scope === "all" || quest.status === "active");
  if (!visible.length) return `${title}\n${scope === "open" ? t("No open quests in the party log.") : t("No quests in the party log.")}`;
  const lines = visible.slice(0, 6).map((quest) => [
    t(JOURNAL_STATUS[quest.status], { title: quest.title }),
    ...quest.objectives.map(({ text, done }) => `${done ? "✓" : "□"} ${text}`),
  ].join("\n"));
  if (visible.length > lines.length) lines.push(t("Open the quest log to see more entries."));
  return `${title}\n\n${lines.join("\n\n")}`;
}

// ---- the arc's quests ----
//
// An arc row mirrors a sub-arc of the story arc (db/quests.ts syncArcQuests),
// but the table's word on it stands: a quest someone marked done, failed or
// hidden keeps that mark, and its title keeps the name it was given. Before
// this, the next write of the arc (a waypoint ticked, a beat completed) put
// every arc quest back to active under its first name, so a quest the party
// finished came back on the log (issue 581).

// A sub-arc's status, as arc-logic.ts SubArc has it (kept here so this
// module stays free of the arc's imports).
type SubArcStatus = "pending" | "active" | "resolved" | "abandoned";
type SubArcLike = { id: string; name: string; status: SubArcStatus; goal?: string };

function settled(status: SubArcStatus): boolean {
  return status === "resolved" || status === "abandoned";
}

// The status an arc row takes from its sub-arc. A row the table settled or
// hid keeps its own; an open row follows the arc closing the thread.
export function arcQuestStatus(subArcStatus: SubArcStatus, current: QuestStatus | undefined): QuestStatus {
  if (current && current !== "active") {
    return current;
  }
  return subArcStatus === "resolved" ? "done" : subArcStatus === "abandoned" ? "failed" : "active";
}

// The sub-arc after its quest was edited (set_quest, tick_objective, the
// Quests panel), so the storyteller stops steering toward a thread the table
// closed, and picks it up again when they reopen it. A hidden quest says
// nothing about the story, only about who reads it, and nor does a null
// status.
export function subArcAfterQuestEdit<T extends SubArcLike>(subArc: T, quest: { title: string; status: QuestStatus | null }): T {
  const status: SubArcStatus =
    quest.status === "done"
      ? "resolved"
      : quest.status === "failed"
        ? "abandoned"
        : quest.status === "active" && settled(subArc.status)
          ? "active"
          : subArc.status;
  const name = quest.title.trim() && quest.title !== subArc.name.slice(0, QUEST_TITLE_MAX) ? quest.title : subArc.name;
  return status === subArc.status && name === subArc.name ? subArc : { ...subArc, status, name };
}

// The arc as its quest rows have it: a row settled or renamed while some
// other job held an older copy of the arc (a chapter-close refresh waits on
// the model) wins over that copy, rather than the copy reopening the quest.
// A row still open leaves its sub-arc alone, which is how the arc's own
// refresh closes a thread.
export function reconcileSubArcs<T extends SubArcLike>(subArcs: readonly T[], rows: readonly Quest[]): T[] {
  const byRef = new Map(rows.filter((row) => row.source === "arc").map((row) => [row.sourceRef, row]));
  return subArcs.map((subArc) => {
    const row = byRef.get(subArc.id);
    if (!row) {
      return subArc;
    }
    return subArcAfterQuestEdit(subArc, { title: row.title, status: row.status === "done" || row.status === "failed" ? row.status : null });
  });
}

// A sub-arc is the same thread across two copies of the arc while its id
// and its goal match: ids are numbered from the arc's highest, so a sequel
// saga, a regenerated arc or a thread given a shed id reuses one, and the
// goal is what tells the new thread from the old.
export function sameThread(a: SubArcLike, b: SubArcLike): boolean {
  return a.id === b.id && (a.goal === undefined || b.goal === undefined || a.goal === b.goal);
}

// The arc a job writes back after awaiting the model (a chapter-close
// refresh, the beat judge), rebased on the arc as stored now: a sub-arc's
// status or name the job did not change is taken from the stored arc, so a
// quest the table reopened, settled or renamed meanwhile is kept, and one
// the job did change is the job's. `base` is the copy the job read.
export function rebaseSubArcs<T extends SubArcLike>(next: readonly T[], base: readonly SubArcLike[], current: readonly SubArcLike[]): T[] {
  const read = new Map(base.map((subArc) => [subArc.id, subArc]));
  const stored = new Map(current.map((subArc) => [subArc.id, subArc]));
  return next.map((subArc) => {
    const was = read.get(subArc.id);
    const now = stored.get(subArc.id);
    if (!was || !now || !sameThread(was, subArc) || !sameThread(now, subArc)) {
      return subArc;
    }
    const status = subArc.status !== was.status ? subArc.status : now.status;
    const name = subArc.name !== was.name ? subArc.name : now.name;
    return status === subArc.status && name === subArc.name ? subArc : { ...subArc, status, name };
  });
}

// ---- the quest, in a line ----

// The next step of a quest: its first objective not yet ticked.
function openStep(quest: Quest): string {
  return quest.objectives.find((objective) => !objective.done)?.text ?? "";
}

// The quest the table's glance shows (CinematicParts.tsx QuestGlance): the
// oldest open quest everyone may read, with its next step. Read from the
// quest log itself, never from a copy: the copy on the campaign row went
// stale and kept a finished quest on screen for good (issue 581).
export function questGlanceOf(quests: readonly Quest[]): { title: string; step: string } | null {
  const quest = quests.find((entry) => entry.status === "active" && entry.visibility === "party");
  return quest ? { title: quest.title, step: openStep(quest) } : null;
}

// The open party quests as "Title: next step" lines, the shape the campaign
// payload's questLog has always had, so an app built before the glance read
// the quest log still shows the live quest.
export function questLogLines(quests: readonly Quest[]): string[] {
  return quests
    .filter((quest) => quest.status === "active" && quest.visibility === "party")
    .slice(0, 20)
    .map((quest) => {
      const step = openStep(quest);
      return step ? `${quest.title}: ${step}` : quest.title;
    });
}

// The party's quests for the exported story: what they took on and how
// each ended. Never a GM-only or hidden one.
export function questLogForExport(quests: readonly Quest[]): string[] {
  return quests
    .filter((quest) => quest.visibility === "party" && quest.status !== "hidden")
    .map((quest) => (quest.status === "done" ? `${quest.title} (done)` : quest.status === "failed" ? `${quest.title} (failed)` : quest.title));
}
