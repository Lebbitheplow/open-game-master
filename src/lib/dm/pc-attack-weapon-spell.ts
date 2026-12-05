// pc_attack's spell cast through a weapon (Booming Blade, Green-Flame Blade,
// Biting Arrow: src/lib/srd/weapon-spell.ts). The casting is the weapon's own
// attack, built as any swing of it is (the weapon's roll, damage, riders and
// hands), held to the kind and the reach the spell gives it, with the spell's
// extra damage on a hit. Split from pc-attack-profile.ts, which calls it for
// a spell whose block names a weapon. It is still a casting: the cast guard
// charges its action (pc-attack-spell.ts), never a swing of the Attack action
// (pc-attack-spend.ts reads `weaponSpell`).

import { acBreakdownFor } from "@/lib/srd";
import { resolveAttackWeapon } from "@/lib/dm/attack-logic";
import type { BuiltAttack } from "@/lib/dm/pc-attack-profile";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { SpellRange } from "@/lib/srd/spell-facts";
import { weaponFitsSpell, weaponSpellExtra, weaponSpellReachTiles, type WeaponSpell } from "@/lib/srd/weapon-spell";
import { lineNamed } from "@/lib/srd/item-row";

// The weapon an unnamed casting goes through: the best carried weapon of the
// kind the spell needs, picked as pc_attack picks one for a plain swing, or
// null when the character carries none. The Hand's card names the same one.
export function spellWeaponName(sheet: CharacterSheet, reach: WeaponSpell["reach"]): string | null {
  const fitting = sheet.equipment.filter((item) => {
    const srd = resolveAttackWeapon([item], [], undefined).srd;
    return srd !== null && weaponFitsSpell(reach, srd);
  });
  if (!fitting.length) {
    return null;
  }
  const picked = resolveAttackWeapon(fitting, sheet.proficiencies.weapons, undefined, { shieldOnArm: acBreakdownFor(sheet).shieldName !== null });
  return picked.unarmed ? null : picked.displayName;
}

export function weaponSpellSwing(input: {
  sheet: CharacterSheet;
  spell: string;
  weapon: WeaponSpell;
  // The spell's own words for what the hit leaves the DM to do (Booming
  // Blade's thunder when the target moves).
  note?: string;
  range: SpellRange | undefined;
  // The weapon the call named, if it named one.
  named: string | undefined;
  swing: (weapon: string) => BuiltAttack | ToolError;
}): BuiltAttack | ToolError {
  const { sheet, spell, weapon } = input;
  const kind = weapon.reach === "melee" ? "melee" : "ranged";
  const name = input.named?.trim() || spellWeaponName(sheet, weapon.reach);
  if (!name) {
    return { error: `${spell} is cast through a ${kind} weapon, and ${sheet.name} carries none. Nothing was cast or rolled.`, refused: "rules" };
  }
  const built = input.swing(name);
  if ("error" in built) {
    return built;
  }
  const profile = built.profile;
  // A fist, a claw or an object picked up is no weapon to cast it through.
  const carried = !profile.unarmed && lineNamed(sheet.equipment, profile.weapon) >= 0;
  const fits = weapon.reach === "melee" ? !profile.ranged : profile.ranged || profile.thrown;
  if (!carried || !fits) {
    return {
      error: `${spell} is cast through a ${kind} weapon ${sheet.name} carries, and ${profile.weapon} is not one. Send it with one of theirs in weapon, or leave weapon out for their best. Nothing was cast or rolled.`,
      retry: true,
    };
  }
  const extra = weaponSpellExtra(weapon, sheet.level);
  const notes = [
    `${spell}: cast through the ${profile.weapon}${extra ? `, +${extra.dice} ${extra.type} on a hit` : ""}`,
    ...(input.note ? [`${spell}: ${input.note}`] : []),
  ];
  return {
    ...built,
    profile: {
      ...profile,
      // Swung, never thrown, and only as far as the spell reaches (Booming
      // Blade's 5 feet, whatever a glaive reaches).
      ...(weapon.reach === "melee" ? { thrown: false, reachTiles: weaponSpellReachTiles(profile.reachTiles, input.range) } : {}),
      // The spell's dice ride the blow under their own type, as a magic
      // weapon's do: resistance meets each, and a critical doubles them.
      ...(extra ? { damageExpression: `${profile.damageExpression}+${extra.dice}`, gearTyped: [...(profile.gearTyped ?? []), extra] } : {}),
      riderNotes: [...profile.riderNotes, ...notes],
    },
    weaponSpell: spell,
  };
}
