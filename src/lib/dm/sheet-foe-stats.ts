// A character sheet read as a stat block (issue 503): the numbers an enemy
// row carries, built from the sheet's own derivations, so everything that
// reads a foe's block (an attack's advantage, Divine Smite's undead check, a
// rider's size limit, the encounter's rating) reads a character who fights
// against the party the same way. Phase 2 of the issue rates a wavering
// companion as a foe through deriveCr with this; Phase 6 gives the foe view
// (src/lib/dm/sheet-foe.ts) its block.
//
// The block carries no resistances, immunities or vulnerabilities: damage to
// a sheet always lands through the sheet's own damage path
// (src/lib/dm/pc-damage.ts), which applies them, and a block that carried
// them too would halve a blow twice. A summon is its stat block already
// (summon-rules.ts enemyStatsFromSummon).
//
// No database access.

import type { EnemyAttack, EnemyStats } from "@/lib/bestiary/statblock";
import { deriveCr } from "@/lib/bestiary/derive-cr";
import { resolveAttackWeapon, weaponAttackProfile } from "@/lib/dm/attack-logic";
import { swingBasis } from "@/lib/dm/attack-features";
import { enemyStatsFromSummon, sheetCreatureType } from "@/lib/dm/summon-rules";
import { attacksAllowedFor } from "@/lib/dm/turn-budget";
import { acBreakdownFor, computeSheetDerived, sheetSize as srdSheetSize } from "@/lib/srd";
import { combatRiders } from "@/lib/srd/feature-effects";
import { magicItemRiders } from "@/lib/srd/magic-items";
import { martialArtsApplies } from "@/lib/dm/pc-attack-options";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// ODM keeps no size on a sheet: the race says it, or the size its lineage
// let the player pick, or the form or creature it stands as (srd sheetSize).
export function sheetSize(sheet: Pick<CharacterSheet, "race" | "features"> & Partial<Pick<CharacterSheet, "wildShape" | "summon">>): string {
  return srdSheetSize(sheet);
}

// The best weapon the sheet carries as the block's attack, or an unarmed
// strike for one carrying none.
function weaponAttack(sheet: CharacterSheet, derived: ReturnType<typeof computeSheetDerived>): EnemyAttack {
  try {
    const resolved = resolveAttackWeapon(sheet.equipment, sheet.proficiencies.weapons, undefined, {
      shieldOnArm: acBreakdownFor(sheet).shieldName !== null,
    });
    // Swung as pc_attack swings it: a worn item's bonus (a pair of wraps,
    // Bracers of Archery) and Martial Arts only out of armor.
    const basis = swingBasis(sheet, resolved, derived);
    const profile = weaponAttackProfile(basis.derived, basis.weapons, basis.resolved, {
      riders: combatRiders(sheet),
      martialArts: martialArtsApplies(sheet),
      worn: magicItemRiders(sheet.equipment, sheet).weaponRiders,
    });
    // The weapon's reach and range in feet, as a block prints them: without
    // them every reader of a foe's block (an opportunity attack's reach,
    // Confusion's creature in reach, a ranged swing's range) saw a glaive
    // reach 5 feet and a longbow shoot no farther than a block with no range.
    const shoots = profile.ranged || profile.thrown;
    return {
      name: profile.weapon,
      toHit: profile.toHit,
      damage: profile.damageExpression,
      type: profile.damageType,
      mode: profile.ranged ? "ranged" : profile.thrown ? "both" : "melee",
      reach: profile.ranged ? 5 : profile.reachTiles * 5,
      ...(shoots ? { range: { normal: profile.rangeTiles * 5, long: (profile.longRangeTiles ?? profile.rangeTiles * 2) * 5 } } : {}),
    };
  } catch {
    const str = derived.abilityMods.str;
    return { name: "Unarmed strike", toHit: str + derived.proficiencyBonus, damage: `${Math.max(1, 1 + str)}`, type: "bludgeoning", mode: "melee" };
  }
}

export function sheetEnemyStats(sheet: CharacterSheet): EnemyStats {
  if (sheet.summon) {
    return enemyStatsFromSummon(sheet);
  }
  const derived = computeSheetDerived(sheet);
  const attack = weaponAttack(sheet, derived);
  const base: EnemyStats = {
    ac: sheet.ac,
    maxHp: sheet.maxHp,
    dexMod: derived.abilityMods.dex,
    saveMods: { ...derived.saves },
    speed: `${sheet.speed} ft.`,
    attacks: [attack],
    traits: [],
    resist: "",
    immune: "",
    vulnerable: "",
    conditionImmune: "",
    cr: 0,
    xp: 0,
    attacksPerTurn: Math.max(1, attacksAllowedFor(sheet)),
    size: sheetSize(sheet),
    // What the character is (a satyr, centaur or fairy is fey; a druid's
    // bear a beast), so a spell for some creature types (Hold Person, Divine
    // Word's sending home) reads them as it reads any creature.
    type: sheetCreatureType(sheet),
    abilities: { ...sheet.abilities },
    skills: { ...derived.skills },
    senses: { passivePerception: derived.passivePerception },
    ...(sheet.alignment ? { alignment: sheet.alignment } : {}),
  };
  // Rated as the DMG rates a monster: its hit points and AC against its
  // attack routine. A caster's best spell is Phase 2's to add
  // (extraDamagePerRound); the weapon routine alone is a floor.
  const rated = deriveCr(base);
  return { ...base, cr: rated.cr, xp: rated.xp };
}
