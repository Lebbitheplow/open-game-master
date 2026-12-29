import { z } from "zod";
import { isErrorResponse, requireGmSide, requireStoryAuthority } from "@/lib/campaign-api";
import { getCampaignById, setStoryArc } from "@/lib/db/campaigns";
import { generateStoryArc, planExhaustedArc } from "@/lib/dm/arc";
import { planningFailure } from "@/lib/dm/arc-planning";
import { getDmStatus } from "@/lib/dm/status";
import { enqueueDmJob } from "@/lib/dm/queue";
import { maybeCloseChapter } from "@/lib/dm/chapter-close";
import {
  MAX_BEAT_TEXT,
  applyBeatEdit,
  isEditError,
  type BeatEdit,
  type EditResult,
} from "@/lib/dm/arc-edit-logic";
import { refuseBetweenSessions } from "@/lib/dm/session-hold";
import { beatChanged } from "@/lib/dm/ask-plan-logic";
import { approvalHold, approvesSchema, markApproved } from "@/lib/dm/ask-approval";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The DM's secret story arc. Lead-only on both verbs: the arc is the spine
// the AI steers by and players must never see it (publicCampaign strips it
// from every campaign payload for the same reason).
export async function GET(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireGmSide(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return Response.json({ error: t("Campaign not found.") }, { status: 404 });
  }
  // `planning`: the last plan that could not be written, until one is
  // (src/lib/dm/arc-planning.ts); `plotting`: one is being written now.
  return Response.json({
    arc: campaign.storyArc,
    dmOutline: campaign.dmOutline,
    planning: planningFailure(campaignId),
    plotting: getDmStatus(campaignId) === "plotting_arc",
  });
}

// Party lead: throw the arc away and generate a fresh one from the current
// premise/outline. Runs on the DM queue so it never interleaves with a turn.
//
// With `{"action": "plan_next"}` nothing is thrown away: the act (or the
// sequel) the story is waiting for is planned now, for a lead told that it
// could not be (src/lib/dm/arc-planning.ts). No body is the regenerate it
// always was, which is what a client from before this sends.
const planSchema = z.object({ action: z.enum(["regenerate", "plan_next"]).default("regenerate") });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = planSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: requestT(request)("Invalid request.") }, { status: 400 });
  }
  if (parsed.data.action === "plan_next") {
    enqueueDmJob(campaignId, async () => {
      await planExhaustedArc(campaignId);
    });
  } else {
    enqueueDmJob(campaignId, () => generateStoryArc(campaignId, { force: true }));
  }
  return Response.json({ ok: true }, { status: 202 });
}

// Party lead: edit one main beat, without regenerating anything.
//
// POST above is the sledgehammer, and until now it was the only tool: a lead
// who disliked a single beat lost the antagonist, the cast, the events, and
// every act sketch along with it. One edit at a time, so a rejected operation
// says exactly which one it was and why.
//
// `was` on a reword or a skip is the beat's words as the sender last read
// them. Beats are named by number and numbers shift when one is added, so an
// edit decided on earlier (a proposal approved from Ask, issue 1227) says
// which beat it meant, and is refused when that number names other words now.
//
// `approves` on a reword, a skip or an add names the planning proposal the
// edit settles, which is marked approved in the same step as the edit
// (src/lib/dm/ask-approval.ts), so one proposal is never applied twice.
const was = z.string().max(4_000).optional();
const approves = approvesSchema.optional();
const editSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("rename"),
    beat: z.number().int().positive(),
    text: z.string().trim().min(1).max(MAX_BEAT_TEXT),
    was,
    approves,
  }),
  z.object({
    op: z.literal("move"),
    beat: z.number().int().positive(),
    direction: z.enum(["up", "down"]),
  }),
  z.object({ op: z.literal("skip"), beat: z.number().int().positive(), was, approves }),
  z.object({ op: z.literal("setNow"), beat: z.number().int().positive() }),
  z.object({
    op: z.literal("waypoint"),
    beat: z.number().int().positive(),
    index: z.number().int().min(0).max(7),
    done: z.boolean(),
  }),
  z.object({
    op: z.literal("add"),
    act: z.number().int().positive(),
    text: z.string().trim().min(1).max(MAX_BEAT_TEXT),
    approves,
  }),
]);

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireGmSide(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  // An arc edit waits on the storyteller's queue, which runs nothing
  // between sessions (session-hold.ts): answered now instead.
  const between = refuseBetweenSessions(campaignId);
  if (between) {
    return between;
  }
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return Response.json({ error: t("Campaign not found.") }, { status: 404 });
  }
  // applyBeatEdit is pure and says no in English; the Chapters tab and a
  // proposal's card show the refusal as it comes, so it is put in the
  // asker's language here.
  if (!campaign.storyArc) {
    return Response.json({ error: t("This campaign has no arc yet.") }, { status: 409 });
  }

  const raw = await request.json().catch(() => ({}));
  const parsed = editSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: t("Invalid edit.") }, { status: 400 });
  }

  // Queued, so an edit and a live turn never write story_arc_json at once:
  // the turn's complete_beat and this both read-modify-write the whole blob.
  // The arc is re-read inside the job rather than reused from above, because
  // a turn may have advanced [NOW] while this request sat in the queue.
  let result = { error: t("This campaign has no arc yet.") } as EditResult;
  let status = 409;
  await enqueueDmJob(campaignId, async () => {
    const current = getCampaignById(campaignId)?.storyArc;
    if (!current) {
      return;
    }
    // A proposal already settled is refused before anything is changed: its
    // edit was made by the request that settled it.
    const settles = "approves" in parsed.data ? parsed.data.approves : undefined;
    const hold = settles ? approvalHold(campaignId, context.user.id, settles, "arc") : null;
    if (hold) {
      result = { error: t(hold.error) };
      status = hold.status;
      return;
    }
    // A beat that is not there at all is left to applyBeatEdit's own words.
    const meant = parsed.data.op === "rename" || parsed.data.op === "skip" ? parsed.data : null;
    if (meant && meant.was !== undefined && current.beats[meant.beat - 1] && beatChanged(current, meant.beat, meant.was)) {
      result = { error: t("That beat has changed since this was proposed. Ask again to get a fresh proposal.") };
      return;
    }
    const edited = applyBeatEdit(current, parsed.data as BeatEdit);
    if (isEditError(edited)) {
      result = { error: t(edited.error) };
      return;
    }
    result = edited;
    // The edit and the mark, with nothing awaited between them.
    setStoryArc(campaignId, edited.arc);
    if (settles) {
      markApproved(settles);
    }
  });

  if (isEditError(result)) {
    return Response.json({ error: result.error }, { status });
  }
  // A step ticked by hand can be the last one a beat was waiting for, and a
  // beat with every step ticked closes by itself (waypoint-logic.ts
  // closeTickedBeats): it does so now, counted for the chapter as any beat
  // is, instead of standing [NOW] and finished until the next turn ends.
  if (parsed.data.op === "waypoint" && parsed.data.done) {
    enqueueDmJob(campaignId, () => maybeCloseChapter(campaignId, { beatCompleted: false }));
  }
  return Response.json({ arc: result.arc });
}
