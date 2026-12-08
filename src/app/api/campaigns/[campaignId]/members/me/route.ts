import { z } from "zod";
import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { campaignSeats, listMembers, setMemberDiceRolls, setMemberHoldRolls, setMemberPartyOrder, setMemberRealDice } from "@/lib/db/campaigns";
import { leaveTable } from "@/lib/dm/leave-table";
import { leaveRefusal } from "@/lib/leave-table-logic";
import { requestT } from "@/lib/request-locale";
import { DICE_HANDS, ROLL_GROUPS, diceChoicesOf, sameDiceForAll, type DiceChoices } from "@/lib/dice/held-rolls";
import { listSheets } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { normalizePartyOrder } from "@/lib/party-order";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const diceHand = z.enum(DICE_HANDS);

const patchMeSchema = z
  .object({
    useRealDice: z.boolean().optional(),
    // Digital dice for every roll, as a screen older than the dice picker
    // asks for them (shake to roll). Not gated by the dice policy because the
    // server still draws the numbers.
    holdRolls: z.boolean().optional(),
    // Who throws each kind of this player's rolls: server, digital or
    // physical dice (src/lib/dice/held-rolls.ts). The kinds left out keep
    // what they had. Sent with the two flags above by the picker, so a host
    // older than it still takes a choice that is the same for every kind;
    // here the flags are then left unread.
    diceRolls: z
      .object({ initiative: diceHand, attack: diceHand, check: diceHand, save: diceHand, other: diceHand })
      .partial()
      .optional(),
    // This member's own order for the Party panel's cards (issue 240):
    // sheet ids, first card first; an empty list restores the default.
    partyOrder: z.array(z.string().min(1).max(80)).max(60).optional(),
  })
  .refine((data) => data.useRealDice !== undefined || data.holdRolls !== undefined || data.diceRolls !== undefined || data.partyOrder !== undefined);

// Per-member preferences: who rolls their dice, and their party order.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }

  const raw = await request.json().catch(() => ({}));
  const parsed = patchMeSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "Invalid member update." }, { status: 400 });
  }

  const mine = listMembers(campaignId).find((entry) => entry.userId === context.user.id);
  const chosen = mine?.diceRolls ?? null;
  // What the request asks the dice to be, kind by kind, or null when it
  // leaves them alone.
  let next: DiceChoices | null = null;
  if (parsed.data.diceRolls !== undefined) {
    next = { ...diceChoicesOf(mine), ...parsed.data.diceRolls };
  } else if (chosen && parsed.data.useRealDice !== undefined) {
    // An older screen's physical-dice switch, for a player who has since
    // chosen by kind: on is physical dice for every roll, off sends the
    // physical kinds back to the server and leaves the rest as chosen.
    next = parsed.data.useRealDice
      ? sameDiceForAll("physical")
      : (Object.fromEntries(ROLL_GROUPS.map((group) => [group, chosen[group] === "physical" ? "server" : chosen[group]])) as DiceChoices);
  }
  const asksPhysical = next ? ROLL_GROUPS.some((group) => next[group] === "physical" && diceChoicesOf(mine)[group] !== "physical") : parsed.data.useRealDice === true;
  if (context.campaign.gameSettings.dicePolicy !== "real_allowed" && asksPhysical) {
    return Response.json(
      { error: "This campaign does not allow physical dice." },
      { status: 400 },
    );
  }

  if (next) {
    setMemberDiceRolls(campaignId, context.user.id, next);
  } else if (!chosen) {
    // Nobody has chosen by kind here: the two flags are the whole choice, as
    // they always were. Once a player has chosen, an older screen's
    // holdRolls is left unread: it is sent on arrival from a phone's shake
    // switch, and would undo the choice each time the table opened there.
    if (parsed.data.useRealDice !== undefined) {
      setMemberRealDice(campaignId, context.user.id, parsed.data.useRealDice);
    }
    if (parsed.data.holdRolls !== undefined) {
      setMemberHoldRolls(campaignId, context.user.id, parsed.data.holdRolls);
    }
  }
  if (parsed.data.partyOrder !== undefined) {
    // Only this table's sheets, each once; a card that left is forgotten.
    const known = listSheets(campaignId).map((sheet) => sheet.id);
    setMemberPartyOrder(campaignId, context.user.id, normalizePartyOrder(parsed.data.partyOrder, known));
  }
  const member = listMembers(campaignId).find((entry) => entry.userId === context.user.id);
  publishPersisted(campaignId, "member_updated", { member });
  return Response.json({ member });
}

// Leave this table for good (issue 997, src/lib/leave-table-logic.ts).
// Anybody may, except the player who started it and the person in the GM's
// seat, who hands the seat on first. The character is kept, out of play,
// and comes back with its player if the invite code seats them again.
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const refusal = leaveRefusal({
    seats: campaignSeats(context.campaign),
    askedBy: context.user.id,
    target: context.user.id,
    targetIsMember: true,
  });
  if (refusal) {
    return Response.json({ error: t(refusal.key, refusal.vars) }, { status: refusal.status });
  }
  if (!leaveTable(context.campaign, context.user.id, null)) {
    return Response.json({ error: t("That player is not at this table.") }, { status: 404 });
  }
  return Response.json({ ok: true });
}
