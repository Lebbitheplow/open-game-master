// Spells cast through a weapon: Booming Blade and Green-Flame Blade, and the
// packs' kin (Deep Magic's Biting Arrow and Clockwork Bolt, Level Up's Air
// Wave). Their casting is an attack with the caster's own weapon: the
// weapon's roll, its damage and its reach, a melee one with no penalty for a
// foe beside the caster, plus what the spell adds on a hit. They are not spell
// attacks, and read as one (issue 1224) Booming Blade rolled the spell attack
// bonus, dealt no weapon damage and, its range being Self, counted as a ranged
// attack at disadvantage against the creature beside the caster.
//
// Pure, so the cast tools, the Hand and the tests read one rule.

import type { SpellMech } from "@/lib/srd/spell-mech-types";

export type WeaponSpell = NonNullable<SpellMech["weapon"]>;

// "Make a melee attack with a weapon", "you make a ranged weapon attack with
// a bow", "Make a melee weapon attack against the target". "Make a melee
// spell attack" is a spell attack and does not match.
const CAST_SWING = /\bmake\s+(?:a|one)\s+(melee|ranged)\s+(?:weapon\s+)?attack\b/gi;
// The attack is the casting's own only when the caster makes it now: the
// words tell them to ("Make a melee weapon attack"), or "you" make it. A
// clause that hands it to something else ("The hawk and dagger fly into the
// air and make a melee attack", "it can use its reaction to make one"), to a
// later hit ("The next time you make", "If you make a melee attack that
// scores a critical hit") or to an action the spell grants ("By using your
// action to make a melee attack") is not.
const NOT_THE_CASTING = /\b(?:it|its|they|which|can|may|could|might|if|next time|whenever|when|until)\b/i;

// Whether a spell's words make it a weapon attack, and of which kind; null
// for any other spell.
export function weaponSpellReach(desc: string): "melee" | "ranged" | null {
  for (const match of desc.matchAll(CAST_SWING)) {
    const clause = desc.slice(0, match.index).split(/[.,;:!?\n]/).pop() ?? "";
    if (!clause.trim() || (/\byou\b/i.test(clause) && !NOT_THE_CASTING.test(clause))) {
      return match[1].toLowerCase() as "melee" | "ranged";
    }
  }
  return null;
}

// The damage the spell adds to the weapon's on a hit at this caster level,
// or null below its first step (Booming Blade adds nothing before 5th level).
export function weaponSpellExtra(weapon: WeaponSpell, casterLevel: number): { dice: string; type: string } | null {
  let dice: string | null = null;
  for (const [from, step] of weapon.extra?.tiers ?? []) {
    if (casterLevel >= from) {
      dice = step;
    }
  }
  return dice && weapon.extra ? { dice, type: weapon.extra.type } : null;
}

// How far the weapon may strike for this spell, in tiles. A Self range with a
// radius (Booming Blade's 5 feet) holds the attack to that radius, whatever
// the weapon reaches; a range in feet carries a melee swing that far (Air
// Wave's wave of air, 30 feet); any other range leaves the weapon's own.
export function weaponSpellReachTiles(
  weaponTiles: number,
  range: { kind: string; feet?: number; areaFeet?: number } | undefined,
): number {
  if (range?.kind === "self" && range.areaFeet) {
    return Math.max(1, Math.min(weaponTiles, Math.round(range.areaFeet / 5)));
  }
  if (range?.kind === "feet" && range.feet && range.feet > 5) {
    return Math.max(weaponTiles, Math.round(range.feet / 5));
  }
  return weaponTiles;
}

// Whether a weapon can carry the spell: a melee one for a melee spell (a
// thrown dagger is swung, not thrown), a ranged or thrown one for a ranged
// spell.
export function weaponFitsSpell(reach: WeaponSpell["reach"], weapon: { kind: "melee" | "ranged"; properties?: string[] }): boolean {
  return reach === "melee" ? weapon.kind === "melee" : weapon.kind === "ranged" || (weapon.properties ?? []).includes("thrown");
}
