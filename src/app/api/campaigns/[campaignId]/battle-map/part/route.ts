import { z } from "zod";
import { actingSheetFor, lentRefusal } from "@/lib/character-seat";
import { capsFor, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { getActiveBoard } from "@/lib/db/encounters";
import { buildPlayerMapView } from "@/lib/battlemap/view";
import { dominatedRefusal } from "@/lib/dm/companion-command";
import { workPart } from "@/lib/dm/moving-parts-worked";
import { refuseDuringBreak } from "@/lib/dm/table-break";
import { requestT } from "@/lib/request-locale";
import { engineLine } from "@/lib/i18n/engine-lines";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const partSchema = z.object({ partId: z.string().min(1).max(40) });

// A player's character works a lever, a wheel or a lock on the board beside
// them (src/lib/dm/moving-parts-worked.ts workPart, which holds every rule of it).
export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const paused = refuseDuringBreak(campaignId, undefined, request);
  if (paused) {
    return paused;
  }
  const parsed = partSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Choose what to work on the board.") }, { status: 400 });
  }
  const board = getActiveBoard(campaignId);
  const sheet = board ? actingSheetFor(campaignId, context.user.id, undefined, board) : null;
  if (!board || !sheet) {
    return Response.json({ error: t("You have no token on this map.") }, { status: 404 });
  }
  const refused = lentRefusal(sheet, context.user.id) ?? dominatedRefusal(campaignId, sheet);
  if (refused) {
    return Response.json({ error: engineLine(refused, t) }, { status: 409 });
  }
  const worked = workPart(context.campaign, sheet, parsed.data.partId);
  if ("error" in worked) {
    return Response.json({ error: engineLine(worked.error, t) }, { status: 409 });
  }
  return Response.json({ ok: true, note: worked.note, view: buildPlayerMapView(campaignId, context.user.id, { enemyNumbers: capsFor(context).enemyNumbers }) });
}
