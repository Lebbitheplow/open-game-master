import { z } from "zod";
import { isDm, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { actingSheetFor } from "@/lib/character-seat";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { awayIdsOf } from "@/lib/dm/party-split-logic";
import { moveStash } from "@/lib/dm/party-stash";
import { awayFromCounter } from "@/lib/dm/shop-tools";
import { refuseDuringBreak } from "@/lib/dm/table-break";
import { borrows } from "@/lib/lent-character-logic";
import { requestT } from "@/lib/request-locale";
import { formatPrice } from "@/lib/srd/currency";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A player putting things in the party stash or taking them out (issue
// #1593), by the same move the storyteller's party_stash makes. It wakes no
// storyteller: the table reads one line, and the stash is in GAME STATE.
//
// Players move things for a character they play, with nobody's leave: what is
// in the stash is the party's. The GM moves them for any character, whatever
// the scene.
const lines = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(300),
      qty: z.number().int().min(1).max(9999),
      row: z.number().int().min(0).max(999).optional(),
    }),
  )
  .max(120)
  .default([]);
const coins = z.number().int().min(0).max(100_000_000).default(0);
const bodySchema = z
  .object({ characterId: z.string().trim().min(1).max(80).optional(), put: lines, putCp: coins, take: lines, takeCp: coins })
  .refine((body) => body.put.length + body.take.length + body.putCp + body.takeCp > 0);

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const t = requestT(request);
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Pick what to move.") }, { status: 400 });
  }
  const paused = refuseDuringBreak(campaignId, undefined, request);
  if (paused) {
    return paused;
  }
  const { characterId, ...move } = parsed.data;
  const sheets = listSheets(campaignId);
  const gm = isDm(context);
  const sheet = gm ? sheets.find((entry) => entry.id === characterId && !entry.summon) : actingSheetFor(campaignId, context.user.id, characterId, null);
  if (!sheet) {
    return Response.json({ error: t("That is not one of your characters.") }, { status: 404 });
  }
  const refuse = (error: string) => Response.json({ error }, { status: 409 });
  if (!gm) {
    // The rest are the player's own rules: the stash is with the party, so
    // the character has to be there and able to reach into it.
    if (getActiveEncounter(campaignId)) {
      return refuse(t("Nothing moves in or out of the stash while a fight is on."));
    }
    if (awayIdsOf(getParty(campaignId).away, sheets).has(sheet.id)) {
      return refuse(t("{name} is away from the party, and the stash is with the others.", { name: sheet.name }));
    }
    if (awayFromCounter(context.campaign, sheet)) {
      return refuse(t("{name} cannot reach the stash right now.", { name: sheet.name }));
    }
    // A stand-in plays the hero with what the hero carries and gives none of
    // it away (lent-character-logic.ts gearLeaving).
    if (borrows(sheet, context.user.id) && (move.put.length || move.putCp)) {
      return refuse(t("{name}'s own player keeps their gear: you can take things out for {name}, not put theirs in.", { name: sheet.name }));
    }
  }
  const moved = moveStash(context.campaign, sheet, move, gm ? "dm" : "player");
  if ("tool" in moved) {
    return refuse(t(moved.key, moved.cp === undefined ? moved.vars : { ...moved.vars, amount: formatPrice(moved.cp, " ", t.locale) }));
  }
  return Response.json({ ok: true });
}
