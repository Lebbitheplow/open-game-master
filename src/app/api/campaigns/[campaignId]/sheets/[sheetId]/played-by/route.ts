import { z } from "zod";
import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { campaignSeats } from "@/lib/db/campaigns";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { lendCharacter } from "@/lib/dm/lend-character";
import { sheetForViewer } from "@/lib/dm/sheet-view";
import { refuseDuringBreak } from "@/lib/dm/table-break";
import { lendRefusal } from "@/lib/lent-character-logic";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({ playedBy: z.string().trim().min(1).max(120).nullable() });

// Who plays a player's character for a while (issue 997,
// src/lib/lent-character-logic.ts): another player at the table, or null to
// give the character back to its own player. The person running the game
// decides where a person holds the GM seat, the party lead otherwise, and a
// player may always take their own character back. Only the play changes
// hands: the sheet stays its owner's.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; sheetId: string }> },
) {
  const { campaignId, sheetId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Say who plays them: a player at the table, or nobody to give them back.") }, { status: 400 });
  }
  // A break stops play where it stands, and a hand-over moves a turn.
  const paused = refuseDuringBreak(campaignId, undefined, request);
  if (paused) {
    return paused;
  }
  const sheet = getSheetById(sheetId);
  if (!sheet || sheet.campaignId !== campaignId) {
    return Response.json({ error: t("That character is not at this table.") }, { status: 404 });
  }
  const seats = campaignSeats(context.campaign);
  const refusal = lendRefusal({
    sheet,
    sheets: listSheets(campaignId),
    seats,
    askedBy: context.user.id,
    next: parsed.data.playedBy,
  });
  if (refusal) {
    return Response.json({ error: t(refusal.key, refusal.vars) }, { status: refusal.status });
  }
  const updated = lendCharacter(context.campaign, sheet.id, parsed.data.playedBy);
  if (!updated) {
    return Response.json({ error: t("Could not change who plays them.") }, { status: 500 });
  }
  return Response.json({ sheet: sheetForViewer(updated, seats, context.user.id) });
}
