import { z } from "zod";
import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { campaignSeats, isCampaignMember } from "@/lib/db/campaigns";
import { allowRejoin, getDeparture } from "@/lib/db/departures";
import { leaveTable } from "@/lib/dm/leave-table";
import { publishPersisted } from "@/lib/events";
import { leaveRefusal, rejoinRefusal } from "@/lib/leave-table-logic";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Remove a player from the table for good (issue 997,
// src/lib/leave-table-logic.ts): the person running the game where a person
// holds the GM seat, otherwise the party lead. The player's character is
// kept, out of play; the invite code refuses them until PATCH lets them back.
// A player leaving by themselves is DELETE /members/me.
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; userId: string }> },
) {
  const { campaignId, userId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const refusal = leaveRefusal({
    seats: campaignSeats(context.campaign),
    askedBy: context.user.id,
    target: userId,
    targetIsMember: isCampaignMember(campaignId, userId),
  });
  if (refusal) {
    return Response.json({ error: t(refusal.key, refusal.vars) }, { status: refusal.status });
  }
  // Removed by somebody else, or gone by their own choice when whoever
  // decides presses it on their own name.
  if (!leaveTable(context.campaign, userId, userId === context.user.id ? null : context.user.id)) {
    return Response.json({ error: t("That player is not at this table.") }, { status: 404 });
  }
  return Response.json({ ok: true });
}

const patchSchema = z.object({ mayRejoin: z.literal(true) });

// Let a removed player use the invite code again. The same person who may
// remove decides it.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; userId: string }> },
) {
  const { campaignId, userId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Say what changes: mayRejoin, true.") }, { status: 400 });
  }
  const refusal = rejoinRefusal(campaignSeats(context.campaign), context.user.id);
  if (refusal) {
    return Response.json({ error: t(refusal.key, refusal.vars) }, { status: refusal.status });
  }
  if (!getDeparture(campaignId, userId) || !allowRejoin(campaignId, userId)) {
    return Response.json({ error: t("That player has not left this table.") }, { status: 404 });
  }
  // The Gone list reads itself again on every seat.
  publishPersisted(campaignId, "member_left", { userId, mayRejoin: true });
  return Response.json({ ok: true });
}
