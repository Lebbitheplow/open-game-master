import { z } from "zod";
import { pluralOf } from "@/lib/messages-logic";
import { requestT } from "@/lib/request-locale";
import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { refuseDuringBreak } from "@/lib/dm/table-break";
import { getCampaignById } from "@/lib/db/campaigns";
import { inShortRestWindow } from "@/lib/db/clock";
import { dicePreferencesOf } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { ownSheetFor } from "@/lib/character-seat";
import { entryDice } from "@/lib/dice";
import { parkReasonFor } from "@/lib/dice/held-rolls";
import { claimWindowRestDice, hitDiceRoll, spendHitDice, windowRestDice } from "@/lib/dm/hit-dice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A player spends their own hit dice at the end of a short rest (SRD 5.1,
// Short Rest: the player rolls a die, adds Constitution, and may decide to
// spend another after each roll). The DM's take_rest opens the choice for
// every character whose player is at the table; it closes when the clock
// next moves. A player never writes the spent count or the hit points
// themselves. `characterId` names which of the player's own characters
// spends (the sheet on screen); unnamed, the selected one.
//
// Whose dice: this is the player's own request, with no call of the GM's to
// hold and no turn for a roll card to wait on, so the dice are taken where
// the player asks. A seat on physical dice is told what to roll (GET) and
// sends the faces with the spend (`faces`); the server rolls for every other
// seat, and for any spend that sends none ("Roll digitally instead", an
// older screen, an agent's seat). Before this the server rolled every hit
// die of a seat that was told it rolls its own (issue 902).
const spendSchema = z.object({
  dice: z.number().int().min(1).max(20),
  characterId: z.string().max(80).optional(),
  // One entry for each die of the roll GET described: a face, or "digital"
  // for a die the server draws (the pending-roll route's own shape).
  faces: z
    .array(z.union([z.number().int().min(1).max(100), z.literal("digital")]))
    .min(1)
    .max(60)
    .optional(),
});

const refuse = (error: string, status = 409) => Response.json({ error }, { status });

// Whether this player enters the faces of their own dice: they asked to roll
// real dice, at a table that allows them.
function typesFaces(campaignId: string, userId: string): boolean {
  const preferences = dicePreferencesOf(campaignId, userId);
  // Hit dice are among the "other" dice of a character (held-rolls.ts).
  return parkReasonFor(preferences.dicePolicy, preferences.member, "custom") === "real_dice";
}

// Whether the asking player's character is in the short-rest window now, so
// the sheet offers "Spend a hit die" only while the engine would take it.
// For a seat on physical dice it also says what the next hit die rolls, so
// the sheet can ask for those dice: the expression the spend will score, and
// which of its dice a song or a meal added.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const asked = new URL(request.url).searchParams.get("characterId")?.slice(0, 80);
  const sheet = ownSheetFor(campaignId, context.user.id, asked);
  const open = Boolean(sheet && !getActiveEncounter(campaignId) && inShortRestWindow(campaignId, sheet.id));
  if (!open || !sheet || !typesFaces(campaignId, context.user.id)) {
    return Response.json({ open });
  }
  const extra = windowRestDice(campaignId, sheet);
  const ask = hitDiceRoll(sheet, 1, extra);
  return Response.json({
    open,
    ...(ask
      ? {
          roll: {
            expression: ask.expression,
            extras: [
              ...(extra.songDie ? [{ die: extra.songDie, from: "Song of Rest" }] : []),
              ...(extra.chefDie ? [{ die: extra.chefDie, from: "the cook's meal" }] : []),
            ],
          },
        }
      : {}),
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  // The refusals below are this route's own words, shown on the sheet as they
  // come (SheetState.tsx): they read in the player's language (issue #1499).
  // The engine's refusals from spendHitDice stay as the engine wrote them.
  const t = requestT(request);
  const tp = pluralOf(t);
  const parsed = spendSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Send the number of hit dice to spend, 1 or more, and with faces one whole number for each die rolled.") }, { status: 400 });
  }
  // A short rest's hit dice roll and heal: play, which waits out a break.
  const paused = refuseDuringBreak(campaignId);
  if (paused) {
    return paused;
  }
  const sheet = ownSheetFor(campaignId, context.user.id, parsed.data.characterId);
  if (!sheet) {
    return Response.json(
      { error: parsed.data.characterId ? t("That is not one of your characters.") : t("You have no character in this campaign.") },
      { status: 404 },
    );
  }
  if (getActiveEncounter(campaignId)) {
    return refuse(t("Hit dice are spent at the end of a short rest, and a fight is going on."));
  }
  if (!inShortRestWindow(campaignId, sheet.id)) {
    return refuse(
      t("Hit dice are spent at the end of a short rest. {name} is not resting now; ask the GM for a short rest and spend them when it ends.", { name: sheet.name }),
    );
  }
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return Response.json({ error: t("Campaign not found.") }, { status: 404 });
  }
  // Song of Rest and a Chef's meal: one extra die each for a creature that
  // spends hit dice, once per rest. The GM's own spend added the meal's die
  // (rest-tools.ts) and this route never did, so a player who chose their
  // own hit dice ate the meal for nothing.
  const extra = windowRestDice(campaignId, sheet);
  const sent = parsed.data.faces;
  if (sent?.some((face) => face !== "digital") && !typesFaces(campaignId, context.user.id)) {
    // As a roll card refuses them (pending-rolls/[pendingRollId]/route.ts).
    return refuse(
      t("These hit dice are rolled by the server: typed dice count only for a player rolling real dice at a table that allows them. Spend the hit die without them."),
      403,
    );
  }
  if (sent) {
    // What the sheet asked for may have changed while the dice were in the
    // air: the song's die went to an earlier spend, a level changed the
    // modifier. The faces are scored against the roll as it is now, and one
    // that no longer fits is asked for again rather than guessed at.
    const ask = hitDiceRoll(sheet, parsed.data.dice, extra);
    const sides = ask ? entryDice(ask.expression) : [];
    if (ask && sides.length !== sent.length) {
      return refuse(
        tp(
          "The dice for this hit die changed while you rolled: it is {expression} now, {count} die, and {sent} came in. No hit die was spent; roll what the sheet shows now.",
          "The dice for this hit die changed while you rolled: it is {expression} now, {count} dice, and {sent} came in. No hit die was spent; roll what the sheet shows now.",
          { count: sides.length, expression: ask.expression, sent: sent.length },
        ),
      );
    }
    const wrong = sent.findIndex((face, index) => face !== "digital" && face > sides[index]);
    if (wrong >= 0) {
      return refuse(t("Die {n} is a d{sides}: enter a whole number from 1 to {sides}. No hit die was spent.", { n: wrong + 1, sides: sides[wrong] }), 400);
    }
  }
  const spent = spendHitDice({
    campaign,
    turnId: null,
    sheetId: sheet.id,
    requested: parsed.data.dice,
    ...extra,
    reason: `Short rest: hit dice spent by ${context.user.username}`,
    requestedBy: "player",
    ...(sent ? { faces: sent.map((face) => (face === "digital" ? null : face)) } : {}),
  });
  if ("error" in spent) {
    return refuse(spent.error);
  }
  claimWindowRestDice(campaignId, sheet.id, extra);
  return Response.json({ ok: true, ...spent });
}
