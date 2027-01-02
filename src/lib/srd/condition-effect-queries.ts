// What a spell's condition stops or grants, asked of the registry
// (src/lib/srd/condition-effects.ts): a lost action, a condition or damage
// type kept off, advantage on death saves, magical strikes, no casting or
// attacks, sight of the invisible, a jump multiplier, a creature beyond
// reach, and what the next attack against a target spends. Split from the
// registry file so it does not grow past reading. Pure and database-free.

import { activeConditionEffects, conditionEffectsFor } from "@/lib/srd/condition-effects";
import { isConditionNamed } from "@/lib/srd/feature-names";

// The conditions on a TARGET that the next attack against it spends
// (Guiding Bolt's advantage).
export function conditionsSpentAgainst(targetConditions: string[]): string[] {
  return activeConditionEffects(targetConditions)
    .filter(({ row }) => row.consumedAgainst)
    .map(({ condition }) => condition);
}

// The conditions the holder's effects keep off it, each with the effect that
// does it. `sourceType` is the creature type of whatever lays the condition
// (Protection from Evil and Good answers only some).
export function conditionGrantedImmunity(
  conditions: string[],
  wanted: string,
  sourceType?: string,
  // The condition comes from magic (conditionImmunitiesMagic answers only then).
  magical = true,
): string | null {
  const name = wanted.trim().toLowerCase().replace(/\s+/g, " ");
  const type = (sourceType ?? "").toLowerCase();
  for (const { row, condition } of activeConditionEffects(conditions)) {
    if (row.conditionImmunities?.includes(name) || (magical && row.conditionImmunitiesMagic?.includes(name))) {
      return condition;
    }
    const from = row.conditionImmunitiesFrom;
    if (from && type && from.conditions.includes(name) && from.types.some((entry) => type.includes(entry))) {
      return condition;
    }
  }
  return null;
}

// Damage types the holder's effects make it immune to (Heroes' Feast: poison).
export function conditionDamageImmunities(conditions: string[]): string[] {
  return [...new Set(activeConditionEffects(conditions).flatMap(({ row }) => row.damageImmunities ?? []))];
}

// The effect giving the holder advantage on death saves, or null.
export function conditionDeathSaveAdvantage(conditions: string[]): string | null {
  return activeConditionEffects(conditions).find(({ row }) => row.deathSaveAdvantage)?.condition ?? null;
}

// Whether the holder's weapon strikes are magical (Magic Weapon, Shillelagh).
export function conditionStrikesMagical(conditions: string[]): boolean {
  return activeConditionEffects(conditions).some(({ row }) => row.magicalStrikes);
}

// The effect stopping the holder from casting, or from attacking, or null.
export function conditionBlocksCasting(conditions: string[]): string | null {
  return activeConditionEffects(conditions).find(({ row }) => row.noCasting)?.condition ?? null;
}

// Whether an effect its caster holds is about one creature it marked
// (Hunter's Mark, Hex). The Hand asks which creature, and cast_buff takes it
// as targetEnemyId, by this one answer.
export function conditionMarksCreature(condition: string | undefined): boolean {
  return Boolean(condition && conditionEffectsFor(condition)?.marksTarget);
}

// The effect that leaves the holder its cantrips and no other spell, or null.
export function conditionCantripsOnly(conditions: string[]): string | null {
  return activeConditionEffects(conditions).find(({ row }) => row.cantripsOnly)?.condition ?? null;
}

// The effect that keeps the holder from the Dash action, or null.
export function conditionBlocksDash(conditions: string[]): string | null {
  return activeConditionEffects(conditions).find(({ row }) => row.noDash)?.condition ?? null;
}

// The effect that puts saves to keep concentration at disadvantage, or null.
export function conditionConcentrationDisadvantage(conditions: string[]): string | null {
  return activeConditionEffects(conditions).find(({ row }) => row.concentrationDisadvantage)?.condition ?? null;
}

// How many hit dice the holder may have spent in all: half of them while an
// effect halves the pool, so the dice themselves are untouched when it ends.
export function conditionHitDiceCap(conditions: string[], total: number): number {
  return activeConditionEffects(conditions).some(({ row }) => row.halvedHitDice) ? Math.floor(total / 2) : total;
}

// The fastest pace the holder can keep, with the effect that sets it, or null.
export function conditionPaceCap(conditions: string[]): { pace: "normal" | "slow" | "none"; condition: string } | null {
  const order = ["none", "slow", "normal"] as const;
  return activeConditionEffects(conditions).reduce<{ pace: "normal" | "slow" | "none"; condition: string } | null>((held, { row, condition }) => {
    if (!row.paceCap || (held && order.indexOf(held.pace) <= order.indexOf(row.paceCap))) {
      return held;
    }
    return { pace: row.paceCap, condition };
  }, null);
}

export function conditionBlocksAttacks(conditions: string[]): string | null {
  return activeConditionEffects(conditions).find(({ row }) => row.noAttacks)?.condition ?? null;
}

// The effect that lets the holder see invisible creatures, or null; the
// truesight in feet the holder's effects give (0 for none).
export function conditionSeesInvisible(conditions: string[]): string | null {
  return activeConditionEffects(conditions).find(({ row }) => row.seesInvisible)?.condition ?? null;
}

// Whether the holder's invisibility counts: invisible, and nothing on it
// that keeps it from benefiting (Faerie Fire: "can't benefit from being
// invisible", SRD 5.1). Outlined, an invisible imp still cancelled the
// advantage Faerie Fire gives against it, and kept its own on its attacks.
export function benefitsFromInvisible(conditions: string[]): boolean {
  return conditions.some((entry) => isConditionNamed(entry, "invisible")) && !activeConditionEffects(conditions).some(({ row }) => row.revealsInvisible);
}

// What Enlarge/Reduce does to the holder's weapon attacks, for a creature
// whose attacks are stat-block lines (a character's ride conditionOnHitDice):
// the die as a term to append ("+1d4", "-1d4") and the least the hit deals.
// SRD 5.1, Enlarge/Reduce: "the target's attacks with them deal 1d4 extra
// damage" / "1d4 less damage (this can't reduce the damage below 1)". A
// reduced ogre's greatclub hit as hard as ever.
export function conditionWeaponSize(conditions: string[]): { term: string; floor: number } {
  let term = "";
  let floor = 0;
  for (const { row } of activeConditionEffects(conditions)) {
    if (row.sizesWeapons && row.onHitDice) {
      term += row.onHitDice.dice.startsWith("-") ? row.onHitDice.dice : `+${row.onHitDice.dice}`;
    }
    floor = Math.max(floor, row.damageFloor ?? 0);
  }
  return { term, floor };
}

// The least a hit with a weapon deals while the holder's conditions set a
// floor (Reduce: 1), else 0.
export function conditionDamageFloor(conditions: string[]): number {
  return conditionWeaponSize(conditions).floor;
}

export function conditionTruesightFeet(conditions: string[]): number {
  return activeConditionEffects(conditions).reduce((most, { row }) => Math.max(most, row.truesightFeet ?? 0), 0);
}

// How far the holder's sight reaches when an effect cuts it short (Shadow
// Arrow), in feet; null when nothing does.
export function conditionSightFeet(conditions: string[]): number | null {
  const limits = activeConditionEffects(conditions).map(({ row }) => row.sightFeet).filter((feet): feet is number => feet !== undefined);
  return limits.length ? Math.min(...limits) : null;
}

// What the holder's effects multiply its jump distances by (1 for none).
export function conditionJumpMultiplier(conditions: string[]): number {
  return activeConditionEffects(conditions).reduce((most, { row }) => Math.max(most, row.jumpMultiplier ?? 1), 1);
}

// The effect that puts the holder beyond reach of attacks and spells, or null.
export function conditionUntargetable(conditions: string[]): string | null {
  return activeConditionEffects(conditions).find(({ row }) => row.untargetable)?.condition ?? null;
}

// The effect that stops this kind of act this turn, or null: a lost action
// (Stinking Cloud's retching, Command's Halt) stops actions, attacks and
// casting; Gaseous Form stops attacks and casting.
export function spellTurnHold(conditions: string[], kind: string): string | null {
  const acting = kind === "action" || kind === "attack" || kind === "cast";
  for (const { row, condition } of activeConditionEffects(conditions)) {
    if ((row.noAction && acting) || (row.noMove && kind === "move") || (row.noAttacks && kind === "attack") || (row.noCasting && kind === "cast")) {
      return condition;
    }
  }
  return null;
}
