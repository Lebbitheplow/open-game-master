import { z } from "zod";
import { capsFor, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { campaignSeats } from "@/lib/db/campaigns";
import { hasHumanDm } from "@/lib/dm/viewer";
import {
  countPendingPlayerWhispers,
  countUnreadWhispers,
  insertPlayerWhisper,
  listInboxWhispers,
  listWhispersForUser,
} from "@/lib/db/dm-whispers";
import { getSheetById, getSheetForUser, ownLivingSheet } from "@/lib/db/sheets";
import { borrows } from "@/lib/lent-character-logic";
import { requestDmTurn } from "@/lib/dm/loop";
import { publishEphemeral } from "@/lib/events";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A member's own private line with the DM: DM-sent whispers plus the
// member's own private messages to the DM. Always scoped to the caller.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  return Response.json({
    whispers: listWhispersForUser(campaignId, context.user.id),
    unread: countUnreadWhispers(campaignId, context.user.id),
    // A person in the DM seat reads the players' private messages here; the
    // AI reads them from GAME STATE instead.
    ...(capsFor(context).adjudicates && hasHumanDm(campaignSeats(context.campaign))
      ? { inbox: listInboxWhispers(campaignId) }
      : {}),
  });
}

const playerWhisperSchema = z.object({
  message: z.string().trim().min(1).max(500),
  // Which of the player's characters whispers. Left out, the one they have
  // selected. A connected agent names the character its link wakes, which
  // at a table of several characters each need not be that one (issue 654).
  characterId: z.string().trim().min(1).max(80).optional(),
});

// Cap of unanswered player whispers per player. Combined with DM-turn
// coalescing (all pending whispers ride one serialized turn) this keeps the
// AI from ever juggling parallel private conversations.
const PENDING_PLAYER_WHISPER_CAP = 2;

// A private message from a player to the DM, e.g. slipping away from the
// group to act in secret. Never touches campaign_messages; the next
// coalesced DM turn reads it from GAME STATE and answers via send_whisper.
export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);

  const { campaign, user } = context;
  if (campaign.status !== "active") {
    return Response.json({ error: t("The adventure has not started yet.") }, { status: 400 });
  }

  const raw = await request.json().catch(() => ({}));
  const parsed = playerWhisperSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: t("Invalid message.") }, { status: 400 });
  }

  const named = parsed.data.characterId;
  // A hero this player stands in for whispers as their own does: the GM's
  // answer comes back to whoever plays them (src/lib/dm/whispers.ts).
  const lent = named ? getSheetById(named) : null;
  const borrowed = lent && lent.campaignId === campaignId && borrows(lent, user.id) && lent.deathSaves?.dead !== true ? lent : null;
  const sheet = named ? (ownLivingSheet(campaignId, user.id, named) ?? borrowed) : getSheetForUser(campaignId, user.id);
  if (named && !sheet) {
    return Response.json({ error: t("That is not one of your characters at this table.") }, { status: 404 });
  }
  if (!sheet) {
    return Response.json({ error: t("You need a character to whisper to the GM.") }, { status: 400 });
  }

  if (countPendingPlayerWhispers(campaignId, user.id) >= PENDING_PLAYER_WHISPER_CAP) {
    return Response.json(
      { error: t("The GM has not answered your last private messages yet.") },
      { status: 429 },
    );
  }

  insertPlayerWhisper(campaignId, user.id, sheet.id, parsed.data.message);
  // Contentless ping; each client re-fetches its own filtered rows.
  publishEphemeral(campaignId, "whisper_activity", {});
  // Coalesced: never interrupts a running turn, at most one follow-up.
  requestDmTurn(campaignId);

  return Response.json({ ok: true }, { status: 202 });
}
