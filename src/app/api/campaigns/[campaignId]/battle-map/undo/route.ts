import { capsFor, isErrorResponse, requireMember } from "@/lib/campaign-api";
import { actingSheetFor, lentRefusal } from "@/lib/character-seat";
import { dominatedRefusal } from "@/lib/dm/companion-command";
import { getBattleMapForEncounter } from "@/lib/db/battle-maps";
import { getActiveBoard } from "@/lib/db/encounters";
import { takeBack, undoableMove } from "@/lib/battlemap/move-undo";
import { buildPlayerMapView } from "@/lib/battlemap/view";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { refuseDuringBreak } from "@/lib/dm/table-break";
import { engineLine } from "@/lib/i18n/engine-lines";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Takes back the acting character's last walk this turn
// (src/lib/battlemap/move-undo.ts): the figure returns to where it stood and
// the movement comes back, while nothing else has happened since. Like the
// walk itself, this never wakes the DM.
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
  // Tokens stay where they stood while the table is on a break.
  const paused = refuseDuringBreak(campaignId, undefined, request);
  if (paused) {
    return paused;
  }
  const encounter = getActiveBoard(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  if (!encounter || !map) {
    return Response.json({ error: t("No active battle map.") }, { status: 404 });
  }
  const sheet = actingSheetFor(campaignId, context.user.id, undefined, encounter);
  // A character somebody plays for its own player is theirs to walk back.
  const lent = lentRefusal(sheet, context.user.id);
  if (lent) {
    return Response.json({ error: engineLine(lent, t) }, { status: 409 });
  }
  // A dominated character's walk is the GM's (companion-command.ts), so is
  // taking one back, as the move route refuses its player the walk.
  const held = sheet ? dominatedRefusal(campaignId, sheet) : null;
  if (held) {
    return Response.json({ error: engineLine(held, t), dominated: true }, { status: 409 });
  }
  const step = sheet ? undoableMove(encounter, map.id, sheet.id) : null;
  if (!step) {
    return Response.json(
      { error: t("That move stands: something has happened since it was made, so it cannot be taken back.") },
      { status: 409 },
    );
  }
  takeBack(campaignId, encounter.id, step);
  publishBattleMapUpdate(campaignId);
  return Response.json({
    view: buildPlayerMapView(campaignId, context.user.id, { enemyNumbers: capsFor(context).enemyNumbers }),
    undone: { feet: step.feet },
  });
}
