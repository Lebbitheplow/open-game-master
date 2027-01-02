import { CREATURE_TYPES } from "@/lib/bestiary/creature-type";
import { PLAN_SCHEMAS, type PlanSchema } from "@/lib/dm/arc-schemas";
import type { StoryArc } from "@/lib/dm/arc-logic";
import {
  parseQuestOutline,
  parseQuestRevision,
  partNow,
  partsAhead,
  questOutlineProblems,
  questRevisionProblems,
  questSizes,
  renderMainQuest,
  withFace,
  type MainQuest,
  type QuestOutline,
  type QuestRevision,
  type Villain,
} from "@/lib/dm/main-quest-logic";
import { TABLE_LIMITS_RULE } from "@/lib/dm/table-terms-logic";

// The two asks of a main quest (main-quest-logic.ts): its outline, before the
// first scene of an epic campaign, and what is left of it each time a part has
// been played. arc.ts runs them on the campaign's queue and plots each part as
// a saga of its own.

// arc.ts askPlanner, given by its caller: it holds the storyteller's route and
// the one more ask a wrong reply gets.
export type AskPlanner = <Plan>(
  campaignId: string,
  ask: { system: string; user: string; label: string; what: string; schema?: PlanSchema; parse: (raw: string) => Plan | null; problems?: (plan: Plan) => string[] },
) => Promise<{ plan: Plan; raw: string; problems: string[] } | null>;

export const VILLAIN_SHAPE = `{"name": string, "kind": "person"|"group", "face": string, "goal": string, "reason": string, "steps": string[], "successor": string}`;

// Every plan that is not one part of a longer one names its villain by this.
export const VILLAIN_RULE = `villain: who is behind the story's trouble, the same one from its first act to its finale. kind is "person", or "group" for a faction, a cult, a court, a company. face is the one person who leads a group, by name: a group always has one, whom the party hears of and can meet in the end; leave it empty for a person. When a faction of this world already fits, the villain is that faction under its exact name, not a new one like it, and when the premise says whose doing the trouble is, the villain is them. goal is what they want, and reason is why, as they would say it themselves. steps is their plan: 3 or 4 steps in order, each one thing their people do in a place the plan names, so that whoever comes there sees or feels it; never a rule, a secret or a wish. successor is a named lieutenant who would carry the plan on if they fell early. The finale is won against the villain, or against something they caused, by name. The villain is null only when the premise rules a villain out.`;

const PART_SHAPE = `{"title": string, "place": string, "goal": string, "boss": {"name": string, "detail": string, "kind": string}|null}`;

const PART_RULE = `Each part is a whole adventure story of several sessions, set in a region of its own (place), with its own trouble and its own ending, and winning it matters even though the villain is still out there. title is short, evocative and safe to show the players: never a plan, a reveal or a villain's name. goal is one sentence saying what the party has to bring about in it. boss is who the part ends on, with one sentence of detail: a lieutenant, an ally or a creature of the villain's, a different one each time, and the villain in the last part alone. A boss's kind is exactly one of: ${CREATURE_TYPES.join(", ")}. The parts grow: from trouble in one town or valley, to a danger to a whole region, to one that reaches across the world, and the last is the heroes at the height of their powers against the villain. Each part is won in a way that shows the party who stands behind it and why the next one cannot wait.`;

const QUEST_SYSTEM = (parts: number) => `You plan the main quest of a very long D&D 5e campaign for an AI Game Master: dozens of sessions in one story, with heroes who begin at low level and end near the highest one. You write its outline only; every part is planned in full when the table gets there.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"title": string, "premise": string, "stakes": string, "villain": ${VILLAIN_SHAPE}, "parts": [${PART_SHAPE}], "finale": string, "finaleBoss": {"name": string, "detail": string, "kind": string}|null}

title: a name for the whole campaign's quest, safe to show the players. premise: what is wrong in the world and how the party comes into it. stakes: what is lost if nobody stops it.
${VILLAIN_RULE} Give one step of the plan for each part, set in that part's place.
parts: exactly ${parts}, in order. ${PART_RULE}
finale: how the whole quest ends, in its last part. finaleBoss: who is fought there.

${TABLE_LIMITS_RULE}

Name concrete people, factions and places instead of roles, and stay consistent with any premise or outline you are given. The first part begins exactly where the premise puts the party. Every string under 200 characters. Players never see any of this.`;

const REVISE_SYSTEM = `The table of a very long D&D 5e campaign has just finished one part of the AI GM's secret main quest. Write what is left of the quest again, from what the table actually did. Keep it brief and answer quickly.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"villain": ${VILLAIN_SHAPE}, "stakes": string, "parts": [${PART_SHAPE}], "finale": string, "finaleBoss": {"name": string, "detail": string, "kind": string}|null}

villain: the same one, with the plan as it stands now: what the party stopped is no longer in steps, and what it set in motion is. Only a villain who is dead, or who stands with the party now, is replaced: by their successor, or by whoever gained from their fall, with a reason of their own.
${VILLAIN_RULE}
parts: every part still ahead, in order, as many as you are given. Keep a part that still fits, word for word. Change what the party's deeds have made impossible or already done, and build on what they did: whom they saved or wronged, what they left burning, who now owes or hunts them. ${PART_RULE}
finale, finaleBoss: how the whole quest ends now, in its last part.

${TABLE_LIMITS_RULE}

Nothing the story shows as done, won or lost is planned again, and nobody dead comes back. Every string under 200 characters. Players never see any of this.`;

// The outline of a new quest, sized to the levels its heroes still have to
// gain. Null when none could be read: the campaign is then one saga, as every
// epic campaign was before.
export async function plotMainQuest(ask: AskPlanner, campaignId: string, input: { context: string; level: number; against?: (outline: QuestOutline) => string[] }): Promise<QuestOutline | null> {
  const sizes = questSizes(input.level);
  const written = await ask(campaignId, {
    system: QUEST_SYSTEM(sizes.length),
    user: `${input.context}\n\nThe highest hero is level ${input.level}. Plan ${sizes.length} parts.`,
    label: "main quest",
    what: "outline",
    schema: PLAN_SCHEMAS.quest,
    parse: (raw) => parseQuestOutline(raw, sizes),
    problems: (outline) => [...questOutlineProblems(outline, sizes.length), ...(input.against?.(outline) ?? [])],
  });
  return written ? { ...written.plan, villain: withFace(written.plan.villain, written.plan.quest.finaleBoss) } : null;
}

// The parts ahead, written again now that one is over. Null leaves them as
// they stood.
export async function reviseMainQuest(ask: AskPlanner, campaignId: string, arc: StoryArc, input: { context: string; gone: readonly string[] }): Promise<QuestRevision | null> {
  const ahead = partsAhead(arc);
  if (!arc.mainQuest || !ahead.length) {
    return null;
  }
  const written = await ask(campaignId, {
    system: REVISE_SYSTEM,
    user: `${renderMainQuest(arc.mainQuest, arc.villain)}\n\n${input.context}\n\nThe part marked NOW is over. Write the ${ahead.length === 1 ? "one part" : `${ahead.length} parts`} marked ahead.`,
    label: "main quest revision",
    what: "outline",
    schema: PLAN_SCHEMAS.questRevision,
    parse: (raw) => parseQuestRevision(raw, ahead),
    problems: (revision) => questRevisionProblems(revision, ahead, input.gone),
  });
  return written ? { ...written.plan, villain: withFace(written.plan.villain, written.plan.finaleBoss) } : null;
}

// What the planner of one part is told of the quest around it.
export function partBrief(quest: MainQuest, villain: Villain): string {
  const now = partNow(quest);
  if (!now) {
    return "";
  }
  const last = now.part === quest.parts.length;
  return [
    renderMainQuest(quest, villain),
    `Plan part ${now.part}, "${now.title}", and nothing of the others: exactly ${now.acts} acts, set in ${now.place || "its own region"}, that bring about its goal (${now.goal})${now.boss ? ` and end on ${now.boss.name}` : ""}.`,
    last
      ? `This is the last part: the villain is met in it, and its finale is the finale of the whole quest.`
      : `The villain is not met, fought or beaten in this part: the party finds their mark, their servants and what they have done, and hears their name. The part's own antagonist is ${now.boss ? now.boss.name : "somebody who serves the villain"}.`,
  ].join("\n");
}
