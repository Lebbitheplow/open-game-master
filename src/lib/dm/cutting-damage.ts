// Cutting Words off a damage roll no attack came before (SRD 5.1: "When a
// creature that you can see within 60 feet of you makes an attack roll, an
// ability check, or a damage roll, you can use your reaction to expend one of
// your uses of Bardic Inspiration, rolling a Bardic Inspiration die and
// subtracting the number rolled from the creature's roll"): a creature's
// spell or breath that hurt through a save (last-hit.ts openEffect, `dealer`).
//
// The die comes off the creature's roll, so it lessens what everybody those
// dice hurt took, and half of it for one who took half.
import { cutBlow, openHits, type LastHit } from "@/lib/dm/last-hit";
import { settleLastHit } from "@/lib/dm/reaction-refund";
import type { Ctx } from "@/lib/dm/reaction-tools";

// What one creature takes of the lessened roll: the share of it they took of
// the whole one (all of it, half rounded down, or half again of that).
export function shareOfCut(taken: number, rolled: number, die: number): number {
  const left = Math.max(0, rolled - die);
  if (taken >= rolled) return Math.max(0, taken - die);
  if (taken === Math.floor(rolled / 2)) return Math.floor(left / 2);
  return rolled > 0 ? Math.min(taken, Math.floor((taken * left) / rolled)) : taken;
}

export function cutDamageRoll(ctx: Ctx, record: LastHit, die: number, label: string): { applied: string; notes?: string[] } {
  const dealer = record.dealer!;
  const hurt = ctx.sheets.flatMap((sheet) => {
    const theirs = sheet.id === record.characterId ? record : openHits(ctx.campaign.id, sheet.id).find((hit) => hit.dealer?.throwId === dealer.throwId);
    return theirs ? [{ sheet, theirs }] : [];
  });
  const notes: string[] = [];
  const lines = hurt.map(({ sheet, theirs }) => {
    const settled = settleLastHit(
      ctx.campaign,
      ctx.turn.id,
      theirs,
      theirs.swings.map((swing) => cutBlow(swing, swing.raw - shareOfCut(swing.raw, dealer.rolled, die))),
      label,
      ctx.sheets,
      ctx.sheetsById,
    );
    notes.push(...settled.notes);
    return `${settled.given} hit points come back to ${sheet.name} (HP ${settled.hp})`;
  });
  return {
    applied: `${dealer.name}'s damage roll falls from ${dealer.rolled} to ${Math.max(0, dealer.rolled - die)}: ${lines.join(", ")}.`,
    ...(notes.length ? { notes } : {}),
  };
}
