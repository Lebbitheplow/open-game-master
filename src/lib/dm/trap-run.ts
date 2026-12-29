import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getSheetById } from "@/lib/db/sheets";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { handleCastAtPlayer } from "@/lib/dm/cast-tools";
import { afflictCondition } from "@/lib/dm/afflictions";
import { canonicalCondition } from "@/lib/dm/set-condition";
import { wakesOnDamage } from "@/lib/dm/condition-logic";
import { openFall } from "@/lib/dm/last-hit";
import { sourceAttack, sourceDamage } from "@/lib/dm/roll-card";
import { sheetTarget, thrownSaid, trapUsed } from "@/lib/roll-parts";
import { fallSource, trapSource } from "@/lib/roll-sources";
import { acWithEffects } from "@/lib/dm/ac-effects";
import { critDamageExpression } from "@/lib/dm/encounter-logic";
import { wornArmorTurnsCrits } from "@/lib/srd/armor";
import { fallingDamageDice } from "@/lib/srd/hazards";
import type { TrapSpec } from "@/lib/srd/trap-specs";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// One victim of a named trap (apply_hazard with `trap`: an SRD sample trap or
// one of the table's workshop traps), in the trap's own order: the attack it
// makes, the fall it opens, the damage nobody saves against, the conditions
// it leaves on everyone, then the save and what a failure costs. Every roll
// is the server's and every point lands through the same engines a monster's
// do (pc-damage, cast_at_player).
export function springTrapOn(
  campaign: Campaign,
  turn: DmTurn,
  victim: CharacterSheet,
  name: string,
  trap: TrapSpec,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // The square the trap fires from, for cover on its DEX save.
  from: { fromX?: number; fromY?: number } = {},
): Record<string, unknown> {
  const lines: string[] = [];
  const sheet = () => getSheetById(victim.id) ?? victim;
  // An attack roll is an attack roll (SRD 5.1): a natural 1 misses, a
  // natural 20 hits and is a critical hit, whose hit dice are rolled twice.
  // The AC is the one every other attack on the character faces (a pinned
  // AC, Shield, a beast form, the table's effects: ac-effects.ts). A missile it looses is a ranged attack (Poison
  // Darts: "Each dart makes a ranged attack").
  let crit = false;
  if (trap.attackBonus !== undefined) {
    const ac = acWithEffects(campaign.id, sheet(), null, trap.volley !== undefined);
    const sign = trap.attackBonus >= 0 ? "+" : "-";
    // The trap's own roll: it is named in front, and the character is its
    // target, not its roller.
    const attack = sourceAttack(campaign, turn, trapSource(name), { characterId: victim.id, target: sheetTarget(victim) }, ac, `1d20${sign}${Math.abs(trap.attackBonus)}`);
    const natural = attack.crit;
    const hit = natural !== "nat1" && (natural === "nat20" || attack.total >= ac);
    if (!hit) {
      return {
        name: victim.name,
        hit: false,
        ...(natural === "nat1" ? { fumble: true } : {}),
        note: `${name} misses ${victim.name} (${natural === "nat1" ? "a natural 1" : `${attack.total} vs AC ${ac}`}).`,
      };
    }
    // Adamantine armour turns a critical hit into a normal one.
    crit = natural === "nat20" && !wornArmorTurnsCrits(sheet().equipment ?? []);
    lines.push(`${name} hits ${victim.name} (${natural === "nat20" ? "a natural 20" : `${attack.total} vs AC ${ac}`})${crit ? ": a critical hit" : ""}.`);
  }
  if (trap.fallFeet) {
    const dice = fallingDamageDice(trap.fallFeet);
    if (dice !== "0") {
      const rolled = sourceDamage(campaign, turn, fallSource(), { characterId: victim.id, targets: [sheetTarget(victim)] }, thrownSaid("fall_into", dice, { type: "bludgeoning", at: trap.fallFeet, from: trapUsed(name) }));
      const fall = openFall(campaign.id, victim.id);
      applyPcDamage(campaign, turn.id, sheet(), { noCreature: true, amount: rolled.total, type: "bludgeoning", knocksProne: true, reason: name });
      fall.close(rolled.total);
      lines.push(`${victim.name} falls ${trap.fallFeet} feet: ${rolled.total} bludgeoning, prone.`);
    }
  }
  // The hit's own dice double on a critical; a save the hit calls for (a
  // needle's poison) is rolled below at its own dice.
  const critical = (dice: string) =>
    crit
      ? critDamageExpression(dice, 0, {
          powerfulCritical: campaign.gameSettings?.variantRules?.powerfulCritical,
          multiplyNumeric: campaign.gameSettings?.variantRules?.criticalDamageMods,
        })
      : dice;
  for (const part of trap.hit ?? []) {
    const dice = critical(part.dice);
    const amount = /^\d+$/.test(dice)
      ? Number(dice)
      : sourceDamage(campaign, turn, trapSource(name), { characterId: victim.id, targets: [sheetTarget(victim)] }, thrownSaid("plain", dice, { type: part.type })).total;
    if (amount > 0) {
      applyPcDamage(campaign, turn.id, sheet(), { noCreature: true, amount, type: part.type, reason: name });
      lines.push(`${amount} ${part.type}.`);
    }
  }
  // A mechanical trap's hold is no magic (a falling net, a hunting trap's
  // jaws): what keeps only magic off (Freedom of Movement) does not keep it
  // off, and that spell's slip takes it off (ar-ws-squeeze.ts).
  const nonmagical = trap.kind === "mechanical";
  for (const condition of trap.conditionsAlways ?? []) {
    // A trap's block has no word on damage, so a sleep it lays wakes when
    // hurt, as one laid by name does (set-condition.ts) and as the sleep the
    // same trap's failed save lays through cast_at_player does.
    const wakes = wakesOnDamage(canonicalCondition(condition), sheet().currentHp);
    if (afflictCondition(campaign, turn.id, victim.id, condition, { ...(trap.rounds ? { rounds: trap.rounds } : {}), ...(wakes ? { endsOnDamage: true } : {}), source: name, nonmagical })) {
      lines.push(`${victim.name} is ${condition}.`);
    }
  }
  if (!trap.save) {
    return { name: victim.name, hit: true, ...(crit ? { crit: true } : {}), note: lines.join(" ") };
  }
  const saved = handleCastAtPlayer(
    campaign,
    turn,
    JSON.stringify({
      characterId: victim.id,
      source: name,
      saveAbility: trap.save.ability,
      dc: trap.save.dc,
      ...(trap.damage ? { damage: trap.damage.dice, damageType: trap.damage.type } : {}),
      halfOnSave: trap.save.halfOnSave,
      ...(trap.condition ? { condition: trap.condition, conditionByTrap: true } : {}),
      hazard: "trap",
      ...from,
    }),
    sheets,
    sheetsById,
    // The same trap its darts were.
    trapSource(name),
  );
  // What a failed save leaves is the trap's, for as long as the trap says,
  // with the trap as its source (a hunting trap's jaws are then the hold its
  // own escape ends: trap-escape.ts). Through cast_at_player it lasted at
  // most 100 rounds, so a Poison Needle's hour of poison was ten minutes,
  // and it became save-ends: a Dexterity save at each turn's end shook off a
  // Rolling Sphere's prone and a hunting trap's jaws, which the SRD ends by
  // standing up and by a Strength check.
  if (trap.condition && (saved as { saved?: boolean }).saved === false && !sheet().deathSaves?.dead) {
    const lasts = !trap.rounds ? {} : trap.rounds > 100 ? { minutes: Math.round(trap.rounds / 10) } : { rounds: trap.rounds };
    const wakes = wakesOnDamage(canonicalCondition(trap.condition), sheet().currentHp);
    if (afflictCondition(campaign, turn.id, victim.id, trap.condition, { ...lasts, ...(wakes ? { endsOnDamage: true } : {}), source: name, nonmagical })) {
      lines.push(`${victim.name} is ${trap.condition}${trap.rounds ? ` for ${trap.rounds >= 600 && trap.rounds % 600 === 0 ? `${trap.rounds / 600} hour${trap.rounds === 600 ? "" : "s"}` : trap.rounds >= 10 && trap.rounds % 10 === 0 ? `${trap.rounds / 10} minute${trap.rounds === 10 ? "" : "s"}` : `${trap.rounds} rounds`}` : ""}.`);
    }
  }
  return { name: victim.name, hit: true, ...(crit ? { crit: true } : {}), note: lines.join(" "), ...saved };
}
