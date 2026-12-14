import { capsFor, isErrorResponse, requireMember, requireStoryAuthority } from "@/lib/campaign-api";
import { finishCastingsAtFightEnd } from "@/lib/dm/long-casting";
import { endEncounter, getActiveEncounter, listEnemies, patchEnemyHp } from "@/lib/db/encounters";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { hiddenFromSeat } from "@/lib/table-delivery";
import { afterTheFight, sayFightOver, settleFightState } from "@/lib/dm/enemy-damage";
import { getClock } from "@/lib/db/clock";
import { isKnockedOut } from "@/lib/dm/knockout";
import { landWaits } from "@/lib/dm/retort-wait";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The caller's projection of the active fight. The shared stream carries
// only the player-safe payload, so a DM (who is allowed the real hit points
// and AC) re-fetches here after every encounter_updated ping, the same
// ping-and-self-fetch pattern the fogged battle map already uses.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const caps = capsFor(context);
  // The whole answer is the fight, which the stream sends with a creature
  // the GM keeps off the board as "someone unseen" (encounter_updated,
  // src/lib/table-delivery.ts): the last hit's attacker named it here.
  return Response.json(
    hiddenFromSeat(campaignId, caps.fullMap, {
      encounter: activePublicEncounter(campaignId, { enemyNumbers: caps.enemyNumbers, actionRules: true }),
    }),
  );
}

// Lead escape hatch: force-end a wedged encounter. No XP, no outcome
// narration; the fiction is the lead's to patch up with a direction. What
// follows any fight's end follows this one too (enemy-damage.ts
// afterTheFight, issue 657): the fight music stopped only for a fight that
// ended in play, and a guest ally stayed on in the party.
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  // An answer still waiting on the reaction to a hit lands before the fight
  // is called off (retort-wait.ts): the creature dies as the hit stood, not
  // scattering below as a survivor.
  landWaits(context.campaign, null, { holdVictory: true, tell: true });
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return Response.json({ error: "No active encounter." }, { status: 404 });
  }
  const enemies = listEnemies(encounter.id);
  // Survivors scatter, but one lying knocked out stays where it fell, and
  // the end is stamped on the world clock, as finishEncounter does: a later
  // fight finds them as this one left them (issue #667).
  for (const enemy of enemies) {
    if (enemy.status === "alive" && !isKnockedOut(enemy)) {
      patchEnemyHp(enemy.id, enemy.currentHp, "fled");
    }
  }
  endEncounter(encounter.id, "aborted", getClock(campaignId).instant);
  // The Battle panel's Force-end: the table is told the fight is over, and
  // who is still dying, as any other end tells it (issue 713).
  sayFightOver(context.campaign, encounter, false);
  // A fight called off is over all the same: what lasted until its end ends,
  // and a spell of a minute or more still being cast takes effect, as when a
  // fight ends any other way (long-casting.ts).
  settleFightState(context.campaign, encounter.id);
  finishCastingsAtFightEnd(context.campaign);
  afterTheFight(context.campaign, encounter, enemies);
  return Response.json({ ok: true });
}
