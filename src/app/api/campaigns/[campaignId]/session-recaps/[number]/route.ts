import { z } from "zod";
import { isErrorResponse, requireMember, steersStory, seesGmSide } from "@/lib/campaign-api";
import { deleteRecapRow, editPartyRecap, editSeat, getRecapRow, getSeat, markSeatRead } from "@/lib/db/session-recaps";
import { cancelSessionRecap, endedSpans, queueSessionRecapWrite } from "@/lib/dm/session-recap";
import { normalizeParty, normalizeSeat, partyIsEmpty } from "@/lib/dm/session-recap-logic";
import { recapView } from "@/lib/dm/session-recap-view";
import { publishPersisted } from "@/lib/events";
import { isPlaytest, isWorkshop } from "@/lib/workshop/kind";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One session's recap, as the reader may see it (src/lib/dm/session-recap-view.ts).
// Every member marks their own as read and may edit their own "What you
// did"; whoever steers the story edits the party's recap, writes it again,
// stops one being written, or deletes it.

type Params = { params: Promise<{ campaignId: string; number: string }> };

function sessionNumber(raw: string): number | null {
  const number = Number(raw);
  return Number.isInteger(number) && number > 0 && number < 100_000 ? number : null;
}

export async function GET(_request: Request, { params }: Params) {
  const { campaignId, number: raw } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const number = sessionNumber(raw);
  if (!number) {
    return Response.json({ error: "No such session." }, { status: 404 });
  }
  const view = recapView(campaignId, number, { userId: context.user.id, steersStory: seesGmSide(context) });
  if (!view) {
    const ended = endedSpans(campaignId).some((span) => span.number === number);
    return Response.json({ error: ended ? "No recap has been written for this session yet." : "No such session.", ended }, { status: 404 });
  }
  return Response.json({ recap: view });
}

const actionSchema = z.object({ action: z.enum(["read", "regenerate", "cancel"]) });

export async function POST(request: Request, { params }: Params) {
  const { campaignId, number: raw } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const number = sessionNumber(raw);
  const parsed = actionSchema.safeParse(await request.json().catch(() => ({})));
  if (!number || !parsed.success) {
    return Response.json({ error: "Say which session and what to do with its recap." }, { status: 400 });
  }
  const { action } = parsed.data;
  if (action === "read") {
    markSeatRead(campaignId, number, context.user.id);
    return Response.json({ ok: true });
  }
  if (!steersStory(context)) {
    return Response.json({ error: "Only whoever runs the story can write or stop a recap." }, { status: 403 });
  }
  if (isWorkshop(context.campaign) || isPlaytest(context.campaign)) {
    return Response.json({ error: "Only a campaign has sessions." }, { status: 400 });
  }
  if (action === "cancel") {
    return Response.json({ ok: cancelSessionRecap(campaignId, number) });
  }
  const current = getRecapRow(campaignId, number);
  if (current && (current.status === "queued" || current.status === "writing")) {
    return Response.json({ ok: true, already: true });
  }
  // Written again, or an old session written up late: nobody's bell rings
  // and nobody's "Recap ready" comes back for it. The newest session's
  // first recap is the one that is news.
  const spans = endedSpans(campaignId);
  const latest = spans.at(-1)?.number ?? 0;
  const quiet = Boolean(current?.party && !partyIsEmpty(current.party)) || number < latest;
  if (!queueSessionRecapWrite(campaignId, number, { quiet })) {
    return Response.json({ error: "That session has not ended." }, { status: 404 });
  }
  return Response.json({ ok: true });
}

const listSchema = z.array(z.string().trim().max(2_000)).max(30);
const editSchema = z.union([
  z.object({
    party: z.object({ leftOff: z.string().trim().max(1_000), inShort: listSchema, story: listSchema }),
  }),
  z.object({ mine: z.object({ did: listSchema, rest: listSchema }) }),
]);

export async function PATCH(request: Request, { params }: Params) {
  const { campaignId, number: raw } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const number = sessionNumber(raw);
  const parsed = editSchema.safeParse(await request.json().catch(() => ({})));
  if (!number || !parsed.success) {
    return Response.json({ error: "That recap edit could not be read." }, { status: 400 });
  }
  const row = getRecapRow(campaignId, number);
  if (!row || !row.party) {
    return Response.json({ error: "This session has no recap to edit yet." }, { status: 404 });
  }
  if ("party" in parsed.data) {
    if (!steersStory(context)) {
      return Response.json({ error: "Only whoever runs the story can edit the party's recap." }, { status: 403 });
    }
    const party = normalizeParty(parsed.data.party);
    if (partyIsEmpty(party)) {
      return Response.json({ error: "A recap needs at least a line. To remove it, delete it instead." }, { status: 400 });
    }
    editPartyRecap(campaignId, number, party, context.user.id);
  } else {
    const seat = getSeat(campaignId, number, context.user.id);
    if (!seat?.seat) {
      return Response.json({ error: "You have no recap of your own for this session." }, { status: 404 });
    }
    editSeat(campaignId, number, context.user.id, normalizeSeat(parsed.data.mine));
  }
  publishPersisted(campaignId, "session_recap_updated", { number, status: "ready" });
  return Response.json({ recap: recapView(campaignId, number, { userId: context.user.id, steersStory: seesGmSide(context) }) });
}

export async function DELETE(_request: Request, { params }: Params) {
  const { campaignId, number: raw } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const number = sessionNumber(raw);
  if (!number) {
    return Response.json({ error: "No such session." }, { status: 404 });
  }
  if (!steersStory(context)) {
    return Response.json({ error: "Only whoever runs the story can delete a recap." }, { status: 403 });
  }
  cancelSessionRecap(campaignId, number);
  const deleted = deleteRecapRow(campaignId, number);
  publishPersisted(campaignId, "session_recap_updated", { number, status: "none" });
  return Response.json({ ok: deleted });
}
