// A situational bonus to AC (src/lib/srd/situational-bonus.ts), asked when an
// attack hits its holder: the Hand deals its card on the hit as it deals
// Shield's (hand-react.ts), the player taps it if the condition holds, and
// each swing the bonus beats becomes a miss that deals nothing, settled as
// Shield's +5 is (reaction-refund.ts settleHits). It costs no reaction: a
// standing bonus that holds is no action at all.
import type { ToolResult } from "@/lib/dm/tool-errors";
import { answerKey, freshLastHit, hitIdOf } from "@/lib/dm/last-hit";
import { settle, type Ctx } from "@/lib/dm/reaction-tools";
import { heldSituational, SITUATIONAL_AC } from "@/lib/srd/situational-bonus";
import { textKey } from "@/lib/language/text-logic";

export function situationalAcAnswer(ctx: Ctx): ToolResult | null {
  if (textKey(ctx.args.feature) !== textKey(SITUATIONAL_AC)) {
    return null;
  }
  const { campaign, sheet } = ctx;
  const held = heldSituational(sheet).find((entry) => entry.key === ctx.args.variant && entry.bonus.applies === "ac");
  if (!held) {
    return { error: `${sheet.name} holds no bonus to AC of that name: send variant with the key the card names. Nothing changed.`, retry: true };
  }
  const label = answerKey(textKey(held.key), sheet.id);
  const amount = Number(held.bonus.amount);
  const record = freshLastHit(campaign.id, sheet.id, (hit) => hit.source === "attack" && (!ctx.args.hit || hitIdOf(hit) === ctx.args.hit) && !(hit.answered ?? []).includes(label));
  if (!record) {
    return { error: `${held.source}'s +${amount} AC answers an attack that has just hit ${sheet.name}, and none is open. Nothing changed.`, refused: "rules" };
  }
  const corrected = record.swings.map((swing) =>
    swing.hit && swing.natural !== 20 && swing.total < swing.vsAc + amount ? { ...swing, vsAc: swing.vsAc + amount, hit: false, raw: 0 } : { ...swing, vsAc: swing.vsAc + amount },
  );
  if (!corrected.some((swing, at) => swing.hit !== record.swings[at].hit)) {
    return { error: `+${amount} AC from ${held.source} does not turn that hit into a miss: it still lands. Nothing changed.`, refused: "rules" };
  }
  const settled = settle(ctx, record, corrected, label) as Record<string, unknown> | void;
  return { ok: true, ...(settled ?? {}), applied: `${held.source}: +${amount} AC, as ${held.bonus.when}. The swing it beats misses.` };
}
