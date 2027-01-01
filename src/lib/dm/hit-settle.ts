// What a seat with no card adds to a hit's damage (the maintainer's ruling on
// issue #1789, point 2): "Once the damage is rolled, add the die only if the
// hit leaves the creature standing and the die could drop it. Otherwise it is
// kept for a miss or a failed save. Touch of Death takes the same test: it has
// no other way to be used on these seats."
//
// A player's own seat chooses both on the card the hit waits on
// (after-roll-logic.ts afterAttackOptions); a companion or an agent's seat has
// no card, so the server asks the same offers once the damage is rolled and
// before it is recorded and lands, and spends one of them only where its most
// reaches the hit points the roll would leave. One a hit, the first in the
// table's order.
//
// It joins the one damage roll, as a player's choice does (attack-swing.ts
// hitSwing), so the table sees the die on the card and the creature meets one
// blow: one Undead Fortitude against all of it, one save to hold a spell.
//
// "Could drop it" is read past what the creature is made of: Touch of Death is
// kept from a skeleton that necrotic damage cannot hurt, and a resisted die is
// counted at half.
import { getActiveEncounter, type EncounterEnemy } from "@/lib/db/encounters";
import type { Campaign } from "@/lib/db/campaigns";
import { getSheetById } from "@/lib/db/sheets";
import { rollExpression, type RollResult } from "@/lib/dice";
import { playedByPerson } from "@/lib/dm/after-roll";
import { afterAttackOptions, CHANNEL_DIVINITY, touchOfDeathDamage } from "@/lib/dm/after-roll-logic";
import { sayOnCall } from "@/lib/dm/after-roll-settle";
import { spendCombatDie } from "@/lib/dm/ar-wbf-bard-dice";
import { combatDie } from "@/lib/dm/ar-wbf-bard-dice-logic";
import { spendFeatureUse } from "@/lib/dm/attack-onhit";
import type { AttackRecord, DamageAsk } from "@/lib/dm/attack-record";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { resistsAllDamage } from "@/lib/dm/damage-logic";
import { damageParts, type TypedRider } from "@/lib/dm/damage-parts";
import { critDamageExpression } from "@/lib/dm/encounter-logic";
import { meetEnemyPart } from "@/lib/dm/enemy-defenses";
import { scaledParts } from "@/lib/dm/enemy-hit";
import { graveCurseFor } from "@/lib/dm/grave-curse";
import { getFoe } from "@/lib/dm/sheet-foe";

// The roll with the addition on it, and the ask whose riders read it back.
export type HitExtra = { outcome: RollResult; ask: DamageAsk; note: string };

// The roll with more terms put in at `at`, in its expression as in its dice.
export function withTermsAt(outcome: RollResult, added: RollResult, at: number): RollResult {
  const signed = (expression: string) => (expression.replace(/\s+/g, "").match(/[+-]?[^+-]+/g) ?? []).map((term) => (/^[+-]/.test(term) ? term : `+${term}`));
  const words = signed(outcome.expression);
  words.splice(at, 0, ...signed(added.expression));
  const terms = [...outcome.terms];
  terms.splice(at, 0, ...added.terms);
  return { ...outcome, expression: words.join("").replace(/^\+/, ""), total: outcome.total + added.total, terms };
}

// What of a damage roll gets through to the creature, as the blow lands it
// (pc-attack-damage.ts landBlow): each type past the creature's own defenses.
function getsThrough(campaign: Campaign, enemy: EncounterEnemy, record: AttackRecord, ask: DamageAsk, outcome: RollResult, riders: TypedRider[], halved: boolean): number {
  const trailingTerms = ask.crit ? (record.critExtraDice ?? 0) : 0;
  const typed = damageParts(outcome, record.damageType ?? "", riders, { crit: ask.crit, trailingTerms });
  const parts = halved ? scaledParts(typed, Math.floor(Math.max(0, outcome.total) / 2)) : typed;
  if (isSheetFoe(enemy)) {
    return parts.reduce((sum, part) => sum + part.amount, 0);
  }
  const met = graveCurseFor(enemy)?.enemy ?? enemy;
  const spell = record.blow?.spell === true;
  const landed = parts.reduce((sum, part, index) => {
    const own = { magical: record.magical === true, ...(record.material ?? {}), ...(record.blow ?? {}), ...(record.ignoreResistanceBy ? { ignoreResistanceBy: record.ignoreResistanceBy } : {}) };
    return sum + meetEnemyPart(campaign.id, met, part.amount, part.type, { ...(index === 0 ? own : { magical: true, spell }), partOfBlow: true }).amount;
  }, 0);
  return resistsAllDamage(met.conditions) ? Math.floor(landed / 2) : landed;
}

// The addition a hit's damage roll takes before it lands, paid for; null when
// the seat has a card, holds neither, or neither could drop the creature (then
// nothing is spent, and the die is kept). `lines`: where a landing outside any
// call wants the line.
export function settleHitExtra(campaign: Campaign, record: AttackRecord, targetId: string, ask: DamageAsk, toHit: RollResult | null, outcome: RollResult, lines?: string[]): HitExtra | null {
  const sheet = record.attackerId ? getSheetById(record.attackerId) : null;
  const enemy = getActiveEncounter(campaign.id) ? getFoe(targetId) : null;
  // A graze is no hit, and a creature already down has nothing to drop from.
  if (!sheet || !toHit || ask.half || playedByPerson(sheet) || !enemy || enemy.status !== "alive" || enemy.currentHp <= 0) {
    return null;
  }
  // As the card asks: a melee hit for Touch of Death, a held die for Combat Inspiration.
  const offered = afterAttackOptions(sheet, { outcome: toHit, ac: Math.min(record.targetAc, toHit.total), critRange: record.critRange ?? 20, melee: record.melee === true && record.ranged !== true, weapon: record.weaponAttack === true }).map((option) => option.id);
  const held = offered.includes("combat_inspiration") ? combatDie(sheet) : null;
  if (!offered.includes("touch_of_death") && !held) {
    return null;
  }
  const halved = record.strength === true && sheet.conditions.includes("enfeebled");
  const variant = campaign.gameSettings.variantRules;
  // The dice a critical adds at the end stay the last: the riders are read off
  // the roll before them (damage-parts.ts).
  const last = outcome.terms.length - (ask.crit && !ask.stunShot ? (record.critExtraDice ?? 0) : 0);
  const drops = (roll: RollResult, riders: TypedRider[]) => getsThrough(campaign, enemy, record, ask, roll, riders, halved) >= enemy.currentHp;
  if (drops(outcome, ask.riders)) {
    return null;
  }
  const say = (line: string) => (lines ? lines.push(`${sheet.name}: ${line}`) : sayOnCall(`${sheet.name}: ${line}`));
  if (offered.includes("touch_of_death")) {
    // Flat, so a critical does not double it, save at a table whose criticals double numbers.
    const amount = touchOfDeathDamage(sheet);
    const added = rollExpression(String(ask.crit && !ask.stunShot && variant.criticalDamageMods ? amount * 2 : amount));
    const roll = withTermsAt(outcome, added, last);
    const riders: TypedRider[] = [...ask.riders, { dice: "", type: "necrotic", flat: amount }];
    if (drops(roll, riders) && spendFeatureUse(campaign, sheet.id, CHANNEL_DIVINITY, "Channel Divinity: Touch of Death", "player")) {
      const state = getSheetById(sheet.id)?.resources?.[CHANNEL_DIVINITY];
      say(`Touch of Death added ${added.total} necrotic damage to the hit, which could drop the creature it left standing${state ? `, Channel Divinity ${state.max - state.used}/${state.max} left` : ""}`);
      return { outcome: roll, ask: { ...ask, expression: roll.expression, riders }, note: `Touch of Death: +${added.total} necrotic damage` };
    }
  }
  if (held) {
    // A die, so a critical doubles it, by the table's own way of doubling.
    const dice = ask.crit && !ask.stunShot ? critDamageExpression(`1${held.die}`, 0, { powerfulCritical: variant.powerfulCritical, multiplyNumeric: variant.criticalDamageMods }) : `1${held.die}`;
    // Put first: it is the weapon's own damage, and a rider of the same die
    // (Divine Strike's 1d8) is read from the end of the roll.
    const most = withTermsAt(outcome, rollExpression(dice, (sides) => sides), 0);
    if (drops(most, ask.riders) && spendCombatDie(campaign.id, sheet.id)) {
      const added = rollExpression(dice, undefined, { purpose: { roller: "hero", kind: "damage", who: sheet.name } });
      const roll = withTermsAt(outcome, added, 0);
      say(`Combat Inspiration added ${dice} (${added.total}) to the hit's damage, which could drop the creature it left standing; the die is spent`);
      return { outcome: roll, ask: { ...ask, expression: roll.expression }, note: `Combat Inspiration: +${dice} damage` };
    }
  }
  return null;
}
