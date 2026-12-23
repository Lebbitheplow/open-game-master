import { z } from "zod";
import { capsFor, isErrorResponse, requireMember, requireVoice } from "@/lib/campaign-api";
import { getAskById, insertAsk, listAsksForUser, setProposalState } from "@/lib/db/asks";
import { getSheetForUser } from "@/lib/db/sheets";
import { publishEphemeral } from "@/lib/events";
import { runAsk } from "@/lib/dm/ask";
import {
  ASK_SCOPES,
  ASK_VISIBILITIES,
  QUESTION_MAX_CHARS,
  clampQuestion,
  filedScope,
  questionProblem,
} from "@/lib/dm/ask-logic";
import { PLAN_SCOPE, mayPlan, planRefusal } from "@/lib/dm/ask-plan-logic";
import { refuseBetweenSessions } from "@/lib/dm/session-hold";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Ask: put a question to the DM without spending a turn on it.
//
// Deliberately NO floor check. Ask behaves like ooc: it works during a hold,
// a spotlight, an initiative order, and while the DM is mid-narration. A
// question that has to wait for your turn is not much use, and since nothing
// here progresses the story there is nothing for floor control to protect.

// The question's length is checked after the shape, so an over-long one
// hears the limit rather than "Invalid question." (issue 207). The body is
// already bounded by the route's request limit.
//
// The "plan" scope (issue 1227) is the planning talk of the seat that keeps
// the story's secrets at a table an AI narrates. It is refused for every
// other seat and at a table a person runs, and it is private whatever
// visibility the request names.
const askSchema = z.object({
  question: z.string(),
  scope: z.enum(["auto", ...ASK_SCOPES, PLAN_SCOPE]).default("auto"),
  visibility: z.enum(ASK_VISIBILITIES).default("private"),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireVoice(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  // Between sessions the storyteller's queue runs nothing: answered now
  // rather than left hanging until the next session (session-hold.ts).
  const between = refuseBetweenSessions(campaignId);
  if (between) {
    return between;
  }
  const { user } = context;

  const raw = await request.json().catch(() => ({}));
  const parsed = askSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: t("Invalid question.") }, { status: 400 });
  }
  const problem = questionProblem(parsed.data.question);
  if (problem) {
    return Response.json({ error: problem, maxChars: QUESTION_MAX_CHARS }, { status: 400 });
  }

  const plan = parsed.data.scope === PLAN_SCOPE;
  if (plan) {
    // Before the model is called and before anything is stored: a seat that
    // may not plan leaves no row and costs no call.
    const refusal = planRefusal(capsFor(context), context.campaign.gameSettings.dmMode);
    if (refusal) {
      return Response.json({ error: t(refusal) }, { status: 403 });
    }
  }

  const question = clampQuestion(parsed.data.question);

  const result = await runAsk({ campaignId, userId: user.id, question, scope: parsed.data.scope, forTable: !plan && parsed.data.visibility === "table" });
  const sheet = getSheetForUser(campaignId, user.id);
  const failed = "error" in result;
  const visibility = plan ? "private" : parsed.data.visibility;

  const ask = insertAsk({
    campaignId,
    userId: user.id,
    characterId: sheet?.id ?? null,
    visibility,
    scope: parsed.data.scope === PLAN_SCOPE ? PLAN_SCOPE : failed ? filedScope(parsed.data.scope) : result.scope,
    question,
    answer: failed ? "" : result.answer,
    citations: failed ? [] : result.citations,
    proposals: !failed && "proposals" in result ? result.proposals : [],
    status: failed ? "failed" : "answered",
  });

  // Only a table-visible ask tells anyone else anything happened, and even
  // then the event carries no content: each client refetches its own rows,
  // the same privacy pattern as whispers and facts.
  if (!failed && visibility === "table") {
    publishEphemeral(campaignId, "ask_activity", {});
  }

  if (failed) {
    return Response.json({ error: result.error, ask }, { status: 502 });
  }
  return Response.json({ ask });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  // A seat's own planning asks are listed only while it may still plan.
  const plans = mayPlan(capsFor(context), context.campaign.gameSettings.dmMode);
  return Response.json({ asks: listAsksForUser(campaignId, context.user.id, plans) });
}

// Declines one proposal of the asker's own planning ask, so the panel does
// not offer it again after a reload. This changes nothing in the story.
// Approving is not done here: it is the request a hand edit sends (the arc's
// PATCH, the facts' POST, the director's POST), which marks the proposal
// approved in the same step as the change (src/lib/dm/ask-approval.ts). A
// mark sent apart from its change could be lost between the two, and the
// change then made twice.
const markSchema = z.object({
  askId: z.string().min(1).max(80),
  proposal: z.number().int().min(0).max(31),
  state: z.literal("declined"),
});

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const parsed = markSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Invalid proposal.") }, { status: 400 });
  }
  const refusal = planRefusal(capsFor(context), context.campaign.gameSettings.dmMode);
  if (refusal) {
    return Response.json({ error: t(refusal) }, { status: 403 });
  }
  // Someone else's ask is "not found", as it is in the list.
  const ask = getAskById(parsed.data.askId);
  const proposal = ask && ask.campaignId === campaignId && ask.userId === context.user.id ? ask.proposals[parsed.data.proposal] : undefined;
  if (!ask || !proposal) {
    return Response.json({ error: t("Proposal not found.") }, { status: 404 });
  }
  if (proposal.state !== "open") {
    return Response.json({ error: t("That proposal is already settled.") }, { status: 409 });
  }
  return Response.json({ ask: setProposalState(ask.id, parsed.data.proposal, parsed.data.state) });
}
