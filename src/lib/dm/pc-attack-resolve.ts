// The server's dice for pc_attack: the to-hit expression is built, and the
// server throws the d20 and the damage. What the dice decide is resolved by
// the stages every attack runs, whoever throws its dice (attack-swing.ts for
// the hit, attack-blow.ts for the blow); pc-attack-parked.ts runs the same
// stages on a player's real dice. Split from pc-attack.ts, which has already
// refused or paid for everything this rolls; nothing here refuses the attack.

import { takeSeeking } from "@/lib/dm/mt-srd-metamagic";
import { rollsCanWait } from "@/lib/dm/after-roll";
import { attackHits } from "@/lib/dm/after-roll-logic";
import { tranceFloored } from "@/lib/dm/ar-ws-trance-floor";
import { spendWhisperedName } from "@/lib/dm/genre-gh-names";
import { noteShift, takeShift } from "@/lib/dm/chronal-shift";
import { takeLineage } from "@/lib/dm/lineage-watch";
import { settleAttackDie } from "@/lib/dm/forced-save";
import { settleRows } from "@/lib/dm/after-roll-settle";
import { settleAllyHelp } from "@/lib/dm/ally-settle";
import { settleHitExtra } from "@/lib/dm/hit-settle";
import { recordRoll } from "@/lib/dm/roll-record";
import { d20Expression, rollExpression, type RollResult } from "@/lib/dice";
import type { RollVisibility } from "@/lib/battlemap/fx-plan";
import { attacksLeft, pactSwingOnly } from "@/lib/dm/action-budget";
import { attackRecord, recordTargetAc, type AttackRecord, type DamageAsk } from "@/lib/dm/attack-record";
import { hitSwing, judgeSwing, missSwing, type SwingScene } from "@/lib/dm/attack-swing";
import { landSwingBlow } from "@/lib/dm/attack-blow";
import { throwDamage } from "@/lib/dm/attack-damage-dice";
import type { HeldMote } from "@/lib/dm/authored-mote";
import type { strikeDamage } from "@/lib/dm/pc-attack-damage";
import type { AttackPlan } from "@/lib/dm/pc-attack-plan";
import { hasElvenAccuracy, hasHalflingLuck } from "@/lib/srd/feature-effects";
import { foeTarget, noted, swingParts, type WordedParts } from "@/lib/roll-parts";

// The roll the attack makes and the damage it carries, built once the
// attack is paid for and shared by both dice paths.
export type Strike = ReturnType<typeof strikeToHit> & ReturnType<typeof strikeDamage>;

export function strikeToHit(plan: AttackPlan) {
  const { sheet, enemy, profile, advantage, maneuver, context } = plan;
  const toHitRiderSuffix = `${plan.attackRiders.diceSuffix}${
    maneuver?.precision ? `+1${maneuver.die}` : ""
  }`;

  // Elven Accuracy: advantage on a DEX/INT/WIS/CHA attack rolls a third d20
  // and keeps the highest. Spell attacks report their ability as "dex", so
  // excluding only Strength matches the feat's DEX/INT/WIS/CHA scope.
  const elvenAccuracy =
    advantage === "advantage" && profile.ability !== "str" && hasElvenAccuracy(sheet);
  if (elvenAccuracy) {
    context.notes.push("Elven Accuracy: rolls a third d20 and keeps the highest");
  }
  // Halfling Lucky rerolls a natural 1 on the attack roll once, so it rides
  // the leading d20 term as the grammar's "r1" suffix, before any rider dice.
  const lucky = hasHalflingLuck(sheet);
  if (lucky) {
    context.notes.push("Lucky: a natural 1 on the attack roll is rerolled once");
  }
  // Lucky's point: one more d20 in the pool, the best kept (the feat lets
  // them choose among all the dice, disadvantage or not).
  if (plan.extras.luck) {
    context.notes.push("Lucky: a luck point buys an extra d20, the best kept");
  }
  const toHitD20 = d20Expression(profile.toHit, advantage)
    .replace(/^2d20kh1/, elvenAccuracy ? "3d20kh1" : "2d20kh1")
    .replace(/^(\d+)d20(?:k[hl]\d+)?/, (whole, count) => (plan.extras.luck ? `${Number(count) + 1}d20kh1` : whole))
    .replace(/^(\d+d20(?:k[hl]\d+)?)/, lucky ? "$1r1" : "$1");
  // Trance of Order: a d20 of 9 or lower counts as 10 (ar-ws-trance-floor.ts).
  const toHitExpression = tranceFloored(sheet, `${toHitD20}${toHitRiderSuffix}`);
  // What the attack is, in fields: what it is made with and whom it is
  // against. Its words are made from them (src/lib/roll-words.ts), and the
  // weapon is what a fight's guess at the hand in use reads back
  // (src/lib/roll-parts.ts rollWeaponRow).
  const parts = swingParts(profile, foeTarget(enemy), { spell: plan.kind === "spell" });
  return { toHitExpression, parts };
}

// The server's throw of the to-hit roll, tagged as the hero's attack.
export function throwToHit(plan: AttackPlan, strike: Strike): RollResult {
  return rollExpression(strike.toHitExpression, undefined, { purpose: { roller: "hero", kind: "attack", who: plan.sheet.name } });
}

// The to-hit throw, answered by a Chronal Shift a watching wizard set on it
// at the stop before the call (src/lib/dm/chronal-shift.ts): a miss is
// thrown again when the wizard asked for that, and the new roll stands.
export function shiftedThrow(plan: AttackPlan, strike: Strike, ac: number, critRange: number): RollResult {
  const thrown = throwToHit(plan, strike);
  const natural = thrown.natural ?? 0;
  // A natural 20 hits whatever the AC; a Champion's 19 by its total, as the
  // attack rules it (attack-logic.ts adjudicateHit), so a 19 that misses may
  // be thrown again.
  const hits = natural !== 1 && (natural === 20 || thrown.total >= ac);
  const tag = { roller: "hero" as const, kind: "attack" as const, who: plan.sheet.name };
  const by = takeShift(plan.campaign.id, tag, hits);
  if (!by) {
    // A miss Saving Face carries, or an ally's 1 Bountiful Luck rolls again,
    // set on it at the stop (lineage-watch.ts).
    return hits ? thrown : (takeLineage(plan.campaign.id, tag, plan.sheet.name, thrown, { ac, critRange })?.outcome ?? thrown);
  }
  const again = throwToHit(plan, strike);
  noteShift(plan.campaign.id, `${by} used Chronal Shift: ${plan.sheet.name} rolled the attack again (${thrown.total} became ${again.total}), and the new roll stands.`);
  return again;
}

// Digital path: the server throws the d20 and the damage, and the attack runs
// the same stages a player's real dice do (attack-swing.ts, attack-blow.ts).
// `thrown`: a to-hit roll already thrown for a player whose rolls can wait
// (pc-attack-parked.ts throwForChoice) and that offered nothing to choose. A
// held Bardic die is theirs to spend then, never the server's: it stays held.
// One thrown there for the GM to answer for a companion's bonus, with nothing
// to ask, is still the roll of a seat with no card, and settles as one.
export function rollPcAttack(plan: AttackPlan, strike: Strike, mote: HeldMote | null = null, thrownForPlayer: RollResult | null = null): Record<string, unknown> {
  const { campaign, turn, sheet, enemy, budget, context } = plan;
  const record = attackRecord(plan, strike, mote);
  // Whispered Names' advantage rode this spell attack: its use this fight is spent.
  if (plan.kind === "spell") {
    spendWhisperedName(plan.encounter, sheet, enemy.id);
  }
  const scene: SwingScene = { campaign, turn, sheet, enemy, sheets: plan.sheets, sheetsById: plan.sheetsById };
  // Notes written from here on; the plan's own ride the answer before them.
  const notes = context.notes;
  const theirs = thrownForPlayer !== null && rollsCanWait(sheet);
  let thrown = thrownForPlayer ?? shiftedThrow(plan, strike, recordTargetAc(campaign.id, record), record.critRange ?? 20);
  // Seeking Spell paid before the cast, by a character whose rolls do not wait
  // on a choice (mt-srd-metamagic.ts).
  if (!theirs && plan.kind === "spell" && !attackHits(thrown, recordTargetAc(campaign.id, record)) && takeSeeking(campaign, sheet.id)) {
    const missed = thrown.total;
    thrown = throwToHit(plan, strike);
    notes.push(`Seeking Spell: the miss (${missed}) is rolled again for ${thrown.total}, and the new roll stands`);
  }
  const withDie = theirs ? thrown : settleAttackDie(campaign.id, sheet, thrown, recordTargetAc(campaign.id, record));
  if (withDie !== thrown) {
    notes.push(`spends their Bardic Inspiration die on the miss: ${thrown.total} becomes ${withDie.total}`);
  }
  // A miss a seat with no card would turn with Guided Strike, Master Duelist
  // or Favored by the Gods (after-roll-settle.ts); a player's own waited on
  // their card above. The record goes with it, for the rows that read the
  // weapon, the turn and the creature attacked (Unerring Accuracy, Extinction,
  // Homing Strikes), as the card reads them.
  const ownOutcome = theirs ? withDie : settleRows(campaign, sheet, withDie, { kind: "attack", ac: recordTargetAc(campaign.id, record), critRange: record.critRange ?? 20, advantage: plan.advantage, elvenAccuracy: record.elvenAccuracy === true, swing: record });
  // Then one seat with no card may help a miss that stands (ally-settle.ts):
  // a player's own card, where there was one, has closed by now.
  const hitOutcome = settleAllyHelp(campaign, sheet, ownOutcome, { kind: "attack", ac: recordTargetAc(campaign.id, record), critRange: record.critRange ?? 20, advantage: plan.advantage, elvenAccuracy: record.elvenAccuracy === true });
  const hitRoll = recordRoll({
    campaignId: campaign.id,
    characterId: sheet.id,
    requestedBy: "dm",
    kind: "attack",
    parts: strike.parts,
    advantage: plan.advantage,
    result: hitOutcome,
    attacker: { kind: "sheet", id: sheet.id, name: sheet.name },
    turn,
    // Thrown here, on the server's dice.
    landing: null,
  });
  const judged = judgeSwing(scene, record, hitOutcome, notes);
  const base = () => ({
    attacker: sheet.name,
    weapon: plan.profile.weapon,
    rolled: hitOutcome.total,
    vsAc: judged.targetAc,
    target: enemy.displayName,
    ...(plan.profile.improvised ? { improvised: true } : {}),
    ...(budget ? {} : { reaction: true }),
    ...(notes.length ? { conditionEffects: notes } : {}),
    // Extra Attack: the model has no way to know a level-5 fighter swings
    // twice unless the engine says so on every swing.
    ...(budget && attacksLeft(budget) > 0 && budget.attacksMade > 0
      ? {
          attacksRemaining: attacksLeft(budget),
          extraAttack: `${sheet.name} has ${attacksLeft(budget)} more attack${attacksLeft(budget) === 1 ? "" : "s"} this turn${pactSwingOnly(budget) ? ", with the pact weapon" : ""}: one more entry each in pc_attack's attacks, before ending their turn.`,
        }
      : {}),
  });
  if (!judged.hit) {
    const { graze } = missSwing(scene, record, judged, hitOutcome, hitRoll.visibility, notes);
    // Acid Arrow: a miss still deals half the damage.
    const grazed = graze ? serverBlow(scene, record, graze, hitOutcome, hitRoll.visibility, noted(strike.parts, "half_on_miss"), notes) : null;
    return {
      ...base(),
      hit: false,
      ...(judged.natural1 ? { fumble: true } : {}),
      ...(grazed ?? {}),
      note: grazed
        ? "The attack misses, and the spell still deals half its damage; the server already applied it."
        : `The attack misses; narrate the miss.${notes.some((note) => note.startsWith("Divine Smite")) ? " No smite was spent and none shows: its light is still theirs." : ""}`,
    };
  }
  const prepared = hitSwing(scene, record, judged, hitRoll.visibility, notes);
  if ("done" in prepared) {
    return { ...base(), hit: true, ...prepared.done };
  }
  const landed = serverBlow(scene, record, prepared.ask, hitOutcome, hitRoll.visibility, strike.parts, notes);
  const crit = prepared.ask.crit;
  const dealt = Number(landed.damage ?? 0);
  return {
    ...landed,
    ...base(),
    hit: true,
    ...(crit ? { crit: true } : {}),
    damage: dealt,
    ...(plan.profile.damageType ? { damageType: plan.profile.damageType } : {}),
    note: typeof landed.warning === "string"
      ? landed.warning
      : landed.dead
        ? `${enemy.displayName} is slain; the server already applied this damage. Narrate the killing blow.`
        : landed.down
          ? `${String(landed.note ?? `${enemy.displayName} falls.`)} The server already applied this damage.`
          : landed.knockedOut
            ? `${enemy.displayName} is knocked out, unconscious at 0 hit points and out of the fight; the server already applied this. Narrate it falling senseless, not dying.`
            : dealt === 0
              ? `The blow lands and does no harm: its damage came to 0. Narrate a hit that fails to hurt ${enemy.displayName}.`
              : `The server already applied this damage to ${enemy.displayName}. Do NOT call apply_damage for this hit; narrate from this state, in words: no hit points and no damage figure.`,
  };
}

// The server's damage dice for a hit or a graze: thrown, shown, and landed.
// `parts` is what the damage roll says of itself, which makes its words.
export function serverBlow(scene: SwingScene, record: AttackRecord, asked: DamageAsk, hitOutcome: RollResult, visibility: RollVisibility, parts: WordedParts, notes: string[]): Record<string, unknown> {
  const { campaign, turn, sheet } = scene;
  const thrown = throwDamage(asked, sheet.name, notes);
  // What a seat with no card adds now the damage is known (hit-settle.ts).
  const extra = settleHitExtra(campaign, { ...record, attackerId: record.attackerId ?? sheet.id }, scene.enemy.id, asked, hitOutcome, thrown);
  if (extra) {
    notes.push(extra.note);
  }
  const { outcome, ask } = extra ?? { outcome: thrown, ask: asked };
  const damageRoll = recordRoll({
    campaignId: campaign.id,
    characterId: sheet.id,
    requestedBy: "dm",
    kind: "damage",
    parts,
    result: outcome,
    attacker: { kind: "sheet", id: sheet.id, name: sheet.name },
    turn,
    // Thrown here, on the server's dice.
    landing: null,
  });
  return landSwingBlow(scene, record, ask, damageRoll, hitOutcome, visibility, notes);
}
