// The numbers a spell an item casts takes from its user, where the item prints
// none of its own. SRD 5.1, Magic Items, Spells: "A magic item, such as certain
// staffs, may require you to use your own spellcasting ability when you cast a
// spell from the item. If you have more than one spellcasting ability, you
// choose which one to use with the item. If you don't have a spellcasting
// ability ... your spellcasting ability modifier is +0 for the item, and your
// proficiency bonus does apply."
//
// Null for a user with one spellcasting ability, whose own save DC and attack
// bonus already are these. Of several the best is taken: nobody chooses less.
//
// Pure: use_item writes them on the cast's credit (src/lib/dm/item-use.ts) and
// the Hand prints them on the item's card.
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { computeSheetDerived } from "@/lib/srd";

export function userSpellNumbers(sheet: CharacterSheet): { saveDc: number; attackBonus: number; abilityMod: number } | null {
  const casting = sheet.spellcasting;
  const abilities = casting ? [...new Set([casting.ability, ...(casting.casters ?? []).map((entry) => entry.ability)])] : [];
  if (abilities.length === 1) {
    return null;
  }
  const { abilityMods, proficiencyBonus, spellSaveDc, spellAttack } = computeSheetDerived(sheet);
  const abilityMod = abilities.length ? Math.max(...abilities.map((ability) => abilityMods[ability])) : 0;
  // What else raises them (a Robe of the Archmagi's +2) is in the sheet's own.
  const lift = casting ? abilityMod - abilityMods[casting.ability] : 0;
  return {
    saveDc: casting && spellSaveDc ? spellSaveDc + lift : 8 + proficiencyBonus,
    attackBonus: casting && spellAttack !== null ? spellAttack + lift : proficiencyBonus,
    abilityMod,
  };
}
