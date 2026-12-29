import { z } from "zod";
import { isErrorResponse, requireDm } from "@/lib/campaign-api";
import { getActiveEncounter, getEnemy, setEnemyBroken } from "@/lib/db/encounters";
import { nerveBroken } from "@/lib/dm/combatant";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The person running the fight gives a broken creature its nerve back
// (src/lib/dm/morale.ts): the engine rolled the save, and how a creature
// feels is the GM's to say. It fights on, and is tested again when the side
// next is. The AI GM has no such tool: the dice decide for it.

const bodySchema = z.object({ enemyId: z.string().trim().min(1).max(80) });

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
  const encounter = getActiveEncounter(campaignId);
  const enemy = parsed.success ? getEnemy(parsed.data.enemyId) : null;
  if (!encounter || !enemy || enemy.encounterId !== encounter.id) {
    return Response.json({ error: t("That creature is not in the fight running now.") }, { status: 404 });
  }
  if (nerveBroken(encounter, enemy)) {
    setEnemyBroken(enemy.id, false);
    publishEncounter(campaignId);
    // The board marked it as about to flee.
    publishBattleMapUpdate(campaignId);
  }
  return Response.json({ ok: true, name: enemy.displayName });
}
