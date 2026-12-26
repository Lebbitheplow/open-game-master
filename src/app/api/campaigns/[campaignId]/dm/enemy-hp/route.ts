import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { correctionsField } from "@/lib/correction-reasons";
import { getDatabase } from "@/lib/db/core";
import { getActiveEncounter, getEnemy } from "@/lib/db/encounters";
import { recordFightCorrection } from "@/lib/db/turn-ledger";
import { enemyHpCorrection } from "@/lib/dm/catalog-enemy-hp";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { fixEnemyHp } from "@/lib/dm/enemy-hp-fix";
import { engineLine } from "@/lib/i18n/engine-lines";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The human DM's correction of an enemy's hit points (U:UD9). DM seat only;
// the AI DM has no such tool (src/lib/dm/catalog-enemy-hp.ts says why).

const bodySchema = z.object({
  enemyId: z.string().trim().min(1).max(80),
  currentHp: z.number().int().min(0).max(10000),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const t = requestT(request);
  const context = await requireDm(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Name the enemy and the hit points it now has.") }, { status: 400 });
  }
  const encounter = getActiveEncounter(campaignId);
  const enemy = getEnemy(parsed.data.enemyId);
  if (!encounter || !enemy || enemy.encounterId !== encounter.id) {
    return Response.json({ error: t("That enemy is not in the fight running now.") }, { status: 404 });
  }
  const correction = enemyHpCorrection(enemy, parsed.data.currentHp);
  if ("error" in correction) {
    return Response.json({ error: engineLine(correction.error, t) }, { status: 409 });
  }
  // The fix and its ledger row (issue #460) land together: the fight's
  // latest AI turn is the one corrected, inferred, since the fix names only
  // the enemy. Nothing is recorded at a table a person runs.
  const correctionId = getDatabase().transaction(() => {
    fixEnemyHp(enemy, correction.currentHp);
    return recordFightCorrection({
      campaignId,
      fightStartedAt: encounter.createdAt,
      kind: "enemy_hp",
      userId: context.user.id,
      refId: enemy.id,
    });
  })();
  publishEncounter(campaignId);
  return Response.json({
    ok: true,
    name: enemy.displayName,
    hp: `${correction.currentHp}/${enemy.maxHp}`,
    ...(correction.wakes ? { woke: true } : {}),
    ...correctionsField(correctionId ? [correctionId] : []),
  });
}
