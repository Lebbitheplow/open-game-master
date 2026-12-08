// The Plan scope of Ask (issue 1227): the seat that holds the story's secrets
// talks the plan over with the AI GM, and the answer may propose changes the
// seat approves one at a time.
//
// Pure and free of alias imports, so scripts/test-ask-plan.mjs and the Ask
// panel both load it directly. Reading a model's `propose` field (zod) is in
// ask-proposals-logic.ts, which the panel never imports.
//
// The rule this module keeps: the model proposes and the server disposes. A
// proposal is plain data. Nothing here writes; approving one sends the same
// request a hand edit sends (the arc's PATCH, the facts' POST, the
// director's POST), so a proposal is held to every rule a hand edit is.

import type { BeatEdit } from "./arc-edit-logic.ts";
import { renderPlanForCourseCheck, type StoryArc } from "./arc-logic.ts";
import type { DmMode, ViewerCaps } from "./viewer.ts";
import type { AskScope } from "./ask-logic.ts";

// Not one of ASK_SCOPES on purpose: those are the scopes an "auto" answer may
// name for itself (ask-logic.ts filedScope), and an answer must never be able
// to file itself as a planning ask, which is read and listed under other
// rules.
export const PLAN_SCOPE = "plan" as const;
export type StoredAskScope = AskScope | typeof PLAN_SCOPE;

// The tables that have an AI GM to plan with: the AI narrates every turn,
// with nobody in a GM seat ("ai") or with a person steering beside it
// ("steered"). The ruling on issue 1227 is "at a table an AI narrates" and
// "not at a human-run table". An assisted table is run by a person too: they
// narrate and hand the AI parts of the job ("I run the game, with AI help"),
// no arc is planned there unless they ask for one, and a direction "for the
// next turn" would wait for a turn the AI may not take for hours. So it is
// left out with the table a person runs alone, which narratorIsAi (true for
// "assisted") would have let in.
const PLANNING_MODES: readonly DmMode[] = ["ai", "steered"];

export function tablePlans(dmMode: DmMode): boolean {
  return PLANNING_MODES.includes(dmMode);
}

// Who may plan: the seat that already reads the secret arc, at a table an AI
// narrates (Lebbi's ruling on issue 1227).
export function mayPlan(caps: Pick<ViewerCaps, "secretStory">, dmMode: DmMode): boolean {
  return caps.secretStory === true && tablePlans(dmMode);
}

// What the server says to a seat that asks for the scope and may not have it.
export function planRefusal(caps: Pick<ViewerCaps, "secretStory">, dmMode: DmMode): string | null {
  if (!tablePlans(dmMode)) {
    return "Planning with the GM is for tables an AI narrates. A person runs this one.";
  }
  if (!caps.secretStory) {
    return "Only the seat that keeps the story's secrets can plan with the GM.";
  }
  return null;
}

// A proposal waits ("open") until its asker approves or declines it. The
// state is bookkeeping for the panel: it changes nothing in the story.
export const PROPOSAL_STATES = ["open", "approved", "declined"] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];

// The most proposals one answer may carry. A planning answer that proposes
// more than a GM can weigh at once is a rewrite of the arc by another road.
export const MAX_PROPOSALS = 4;

export type PlanProposal = { state: ProposalState } & (
  | {
      kind: "reword_beat";
      // 1-based, as the plan's record numbers the beats.
      beat: number;
      text: string;
      // The beat's words when this was proposed, written by the server from
      // the arc (never by the model). The panel shows it beside the new
      // words, and approval is refused when the beat reads differently by
      // then: beat numbers shift when a beat is added before one.
      was: string;
    }
  | { kind: "skip_beat"; beat: number; was: string }
  | { kind: "add_beat"; act: number; text: string }
  | { kind: "fact"; subject: string; text: string }
  | { kind: "direction"; text: string }
);

// The hand edit a beat proposal stands for, or null for a fact or a
// direction. Only the three operations the ruling allows: no "move", no
// "setNow", and "add" names an act, which applyBeatEdit refuses when the act
// does not exist yet.
export function beatEditOf(proposal: PlanProposal): BeatEdit | null {
  if (proposal.kind === "reword_beat") {
    return { op: "rename", beat: proposal.beat, text: proposal.text };
  }
  if (proposal.kind === "skip_beat") {
    return { op: "skip", beat: proposal.beat };
  }
  if (proposal.kind === "add_beat") {
    return { op: "add", act: proposal.act, text: proposal.text };
  }
  return null;
}

// Whether a beat no longer reads as it did when an edit to it was proposed.
// "Reword beat 4" approved after a beat was added before it would otherwise
// reword the wrong beat, so the arc's PATCH is sent the words the proposal
// was made about and refuses the edit when the beat reads differently by
// then (src/app/api/campaigns/[campaignId]/arc/route.ts). Checked there, on
// the storyteller's queue, so nothing moves the arc between the check and
// the edit.
export function beatChanged(arc: Pick<StoryArc, "beats"> | null, beat: number, was: string): boolean {
  const now = arc?.beats[beat - 1];
  return !now || now.text !== was;
}

// The request that approving a proposal sends: the one its hand control
// sends. Here, and not in the panel, so the route suite sends exactly what
// the panel does.
//
// `approves` names the proposal the request settles, and the route that
// makes the change marks it approved in the same step (ask-approval.ts).
// Approve used to be two requests, the change and then the mark. An arc edit
// waits on the storyteller's queue, so a page closed or reloaded while it
// waited made the change and never sent the mark: the card read open again,
// and a second Approve added the beat or the fact twice.
export type ProposalRef = { askId: string; proposal: number };
export type ApprovalRequest = { route: "arc" | "facts" | "director"; method: "PATCH" | "POST"; body: Record<string, unknown> };

export function approvalRequest(proposal: PlanProposal, approves: ProposalRef): ApprovalRequest {
  if (proposal.kind === "fact") {
    // Filed under the world and kept from the players: a planning fact is a
    // secret until the GM says otherwise in Story, Facts.
    return { route: "facts", method: "POST", body: { category: "world", subject: proposal.subject, fact: proposal.text, secret: true, approves } };
  }
  if (proposal.kind === "direction") {
    // The composer's private direction for the next turn.
    return { route: "director", method: "POST", body: { oneShot: null, absoluteCommand: proposal.text, approves } };
  }
  const edit = beatEditOf(proposal) as BeatEdit;
  return {
    route: "arc",
    method: "PATCH",
    body: proposal.kind === "add_beat" ? { ...edit, approves } : { ...edit, was: proposal.was, approves },
  };
}

// The route each kind of proposal is approved through, for the routes
// themselves: an arc edit settles no fact's card.
export const APPROVAL_KINDS: Record<ApprovalRequest["route"], readonly PlanProposal["kind"][]> = {
  arc: ["reword_beat", "skip_beat", "add_beat"],
  facts: ["fact"],
  director: ["direction"],
};

const SETTLED_CLIP = 90;

// The arc as the planning call reads it. Every beat is numbered as
// applyBeatEdit numbers it (1-based across all acts), because the number is
// what a proposal names. Played and skipped beats are clipped: they are the
// record, no proposal may touch them, and a small model's window is better
// spent on what is still ahead.
export function renderArcForPlan(arc: StoryArc): string {
  const lines: string[] = [];
  if (arc.premise) {
    lines.push(`Premise: ${arc.premise}`);
  }
  lines.push(renderPlanForCourseCheck(arc));
  lines.push(`Acts written so far: ${arc.acts} (a beat can be added to act 1${arc.acts > 1 ? ` to ${arc.acts}` : ""} only).`);
  lines.push("Beats, numbered as a proposal names them:");
  arc.beats.forEach((beat, index) => {
    const settled = beat.status === "done" || beat.status === "skipped";
    const status = beat.status === "active" ? "NOW" : beat.status;
    const text = settled && beat.text.length > SETTLED_CLIP ? `${beat.text.slice(0, SETTLED_CLIP).trimEnd()}...` : beat.text;
    lines.push(`[beat:${index + 1}] (act ${beat.act}, ${status}) ${text}`);
  });
  const cast = arc.cast.filter((npc) => npc.status === "active").slice(0, 10);
  if (cast.length) {
    lines.push(`Cast the plan leans on:\n${cast.map((npc) => `- ${npc.name} (${npc.role}): wants ${npc.agenda.slice(0, 160)}`).join("\n")}`);
  }
  const events = arc.events.filter((event) => event.status === "pending").slice(0, 8);
  if (events.length) {
    lines.push(
      `Planned moments not yet played:\n${events
        .map((event) => `- ${event.name}: ${event.detail.slice(0, 160)}${event.trigger ? ` (when: ${event.trigger.slice(0, 100)})` : ""}`)
        .join("\n")}`,
    );
  }
  return lines.filter(Boolean).join("\n");
}
