// What a seat with no card adds to a hit's damage (the maintainer's ruling on
// issue #1789, point 2): "Once the damage is rolled, add the die only if the
// hit leaves the creature standing and the die could drop it. Otherwise it is
// kept for a miss or a failed save. Touch of Death takes the same test: it has
// no other way to be used on these seats."
//
// A player's own seat chooses both on the card the hit waits on
// (after-roll-logic.ts afterAttackOptions); a companion or an agent's seat has
// no card, so the server asks the same offers once the blow has landed and
// the creature still stands, and spends one of them only where its most
// reaches the hit points left. One a hit, the first in the table's order.
//
// "Could drop it" is read on the dice: the die's top face (two of them on a
// critical hit, which doubles dice) or Touch of Death's number against the hit
// points the blow left. What the creature resists is met as the damage lands,
// as for any blow.
import type { Campaign } from "@/lib/db/campaigns";
import { getSheetById } from "@/lib/db/sheets";
import { rollExpression, type RollResult } from "@/lib/dice";
import { playedByPerson } from "@/lib/dm/after-roll";
import { afterAttackOptions, CHANNEL_DIVINITY, sidesOf, touchOfDeathDamage } from "@/lib/dm/after-roll-logic";
import { sayOnCall } from "@/lib/dm/after-roll-settle";
import { spendCombatDie } from "@/lib/dm/ar-wbf-bard-dice";
import { combatDie } from "@/lib/dm/ar-wbf-bard-dice-logic";
import { spendFeatureUse } from "@/lib/dm/attack-onhit";
import type { AttackRecord } from "@/lib/dm/attack-record";

// Whether damage added to a hit would drop a creature it left standing: the
// one test both rows take. `most`: the most the addition could deal.
export function wouldDrop(hpLeft: number, most: number): boolean {
  return hpLeft > 0 && most >= hpLeft;
}

export type HitExtra = { outcome: RollResult; type: string; note: string };

// The addition to land on a creature this hit left standing with `hpLeft`,
// paid for; null when the seat has a card, holds neither, or neither could
// drop it (then nothing is spent, and the die is kept).
export function settleHitExtra(campaign: Campaign, sheetId: string, record: AttackRecord, toHit: RollResult | null, hit: { hpLeft: number; crit: boolean }): HitExtra | null {
  const sheet = getSheetById(sheetId);
  if (!sheet || !toHit || playedByPerson(sheet) || hit.hpLeft <= 0) {
    return null;
  }
  // As the card asks: a melee hit for Touch of Death, a held die for Combat Inspiration.
  const offered = afterAttackOptions(sheet, { outcome: toHit, ac: Math.min(record.targetAc, toHit.total), critRange: record.critRange ?? 20, melee: record.melee === true && record.ranged !== true, weapon: record.weaponAttack === true }).map((option) => option.id);
  if (offered.includes("touch_of_death")) {
    // Flat, so a critical does not double it.
    const amount = touchOfDeathDamage(sheet);
    if (wouldDrop(hit.hpLeft, amount) && spendFeatureUse(campaign, sheet.id, CHANNEL_DIVINITY, "Channel Divinity: Touch of Death", "player")) {
      const state = getSheetById(sheet.id)?.resources?.[CHANNEL_DIVINITY];
      sayOnCall(`${sheet.name}: Touch of Death added ${amount} necrotic damage to the hit, which could drop the creature it left standing${state ? `, Channel Divinity ${state.max - state.used}/${state.max} left` : ""}`);
      return { outcome: rollExpression(String(amount)), type: "necrotic", note: `Touch of Death: +${amount} necrotic damage` };
    }
  }
  const held = offered.includes("combat_inspiration") ? combatDie(sheet) : null;
  if (held) {
    // Dice, so a critical doubles them.
    const count = hit.crit ? 2 : 1;
    if (wouldDrop(hit.hpLeft, count * sidesOf(held.die)) && spendCombatDie(campaign.id, sheet.id)) {
      const outcome = rollExpression(`${count}${held.die}`);
      sayOnCall(`${sheet.name}: Combat Inspiration added ${count}${held.die} (${outcome.total}) to the hit's damage, which could drop the creature it left standing; the die is spent`);
      return { outcome, type: record.damageType ?? "", note: `Combat Inspiration: +${count}${held.die} damage` };
    }
  }
  return null;
}
