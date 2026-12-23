import { z } from "zod";
import { capsFor, isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { correctionsField } from "@/lib/correction-reasons";
import { getActiveEncounter, getEnemy } from "@/lib/db/encounters";
import { recordFightCorrection } from "@/lib/db/turn-ledger";
import { getRemoval } from "@/lib/db/fight-removals";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { foughtHere, takeOutOfFight } from "@/lib/dm/fight-removal";
import { putBackInFight } from "@/lib/dm/fight-return";
import { refuseDuringBreak } from "@/lib/dm/table-break";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// "Take out of the fight" and its Undo (src/lib/dm/fight-removal.ts): whoever
// steers the story picks up a creature that should not be in this fight. At a
// table the AI runs that is the party lead, who sees the board as the players
// do, so a creature the storyteller keeps hidden is not theirs to name.

const bodySchema = z.object({
  op: z.enum(["take_out", "put_back"]),
  enemyId: z.string().trim().min(1).max(80),
  // Said yes to the question asked of a creature that has traded blows.
  confirm: z.boolean().optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const t = requestT(request);
  const context = await requireStoryAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Name the creature to take out or put back.") }, { status: 400 });
  }
  const paused = refuseDuringBreak(campaignId, undefined, request);
  if (paused) {
    return paused;
  }
  const { op, enemyId, confirm } = parsed.data;
  const encounter = getActiveEncounter(campaignId);
  const seesHidden = capsFor(context).enemyNumbers;
  if (op === "put_back") {
    const removal = encounter ? getRemoval(encounter.id, enemyId) : null;
    const back = removal && (seesHidden || !removal.hidden) ? putBackInFight(context.campaign, enemyId) : null;
    return back
      ? Response.json({ ok: true, name: back.name })
      : Response.json({ error: t("That creature can no longer be put back in this fight.") }, { status: 404 });
  }
  const enemy = getEnemy(enemyId);
  if (!encounter || !enemy || enemy.encounterId !== encounter.id || (!seesHidden && hiddenNow(encounter.id).has(enemy.id))) {
    return Response.json({ error: t("That creature is not in the fight running now.") }, { status: 404 });
  }
  if (!confirm && foughtHere(enemy)) {
    return Response.json(
      { error: t("{name} has dealt or taken damage in this fight.", { name: enemy.displayName }), confirm: true },
      { status: 409 },
    );
  }
  const out = takeOutOfFight(context.campaign, enemy.id);
  if (!out) {
    return Response.json({ error: t("That creature is not in the fight running now.") }, { status: 404 });
  }
  // A correction of the fight the AI kept (issue #460); nothing is recorded
  // at a table a person runs.
  const correctionId = recordFightCorrection({
    campaignId,
    fightStartedAt: encounter.createdAt,
    kind: "taken_out",
    userId: context.user.id,
    refId: enemy.id,
  });
  return Response.json({ ok: true, name: out.name, lastFoe: out.lastFoe, ...correctionsField(correctionId ? [correctionId] : []) });
}
