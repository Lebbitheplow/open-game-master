// The Hand's card for a spell cast through a weapon (Booming Blade,
// Green-Flame Blade: src/lib/srd/weapon-spell.ts). pc_attack swings the
// weapon (src/lib/dm/pc-attack-weapon-spell.ts), so the card shows that
// weapon's own card's roll and damage, the spell's dice on a hit beside them,
// and the reach the spell allows. It showed the spell attack bonus, the
// spell's dice alone and a Self range, and the swing that followed was the
// weapon's (issue 1224).

import { translate } from "@/lib/messages-logic";
import { gated, type HandCard } from "@/lib/battlemap/hand-core";
import { spellWeaponName } from "@/lib/dm/pc-attack-weapon-spell";
import { resolveAttackWeapon } from "@/lib/dm/attack-logic";
import { textKey } from "@/lib/language/text-logic";
import { weaponSpellReachTiles } from "@/lib/srd/weapon-spell";
import type { CharacterSheet } from "@/lib/schemas/sheet";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

export function throughWeapon(card: HandCard, sheet: CharacterSheet, attacks: HandCard[], t: T = enT): HandCard {
  const through = card.castThrough;
  if (!through) return card;
  const name = spellWeaponName(sheet, through.reach);
  const swing = name ? attacks.find((attack) => attack.id === `attack:${textKey(name)}`) : undefined;
  if (!name || !swing) {
    const none = through.reach === "melee" ? t("Cast through a melee weapon, and you carry none.") : t("Cast through a ranged weapon, and you carry none.");
    return gated(card, { reason: none, spent: false });
  }
  const note = t("Cast through your {weapon}.", { weapon: name });
  const extra = through.extra;
  // A melee swing reaches as far as the spell lets it: Booming Blade's 5
  // feet whatever a glaive reaches, Air Wave's 30.
  const srd = resolveAttackWeapon(sheet.equipment, sheet.proficiencies.weapons, name).srd;
  const weaponTiles = srd?.properties?.includes("reach") ? 2 : 1;
  const reachFt = weaponSpellReachTiles(weaponTiles, through.range ?? undefined) * 5;
  return {
    ...card,
    toHit: swing.toHit,
    roll: swing.roll,
    ...(swing.toHitDice ? { toHitDice: swing.toHitDice } : {}),
    ...(swing.rollAdvantage ? { rollAdvantage: swing.rollAdvantage } : {}),
    damage: swing.damage && extra ? `${swing.damage}+${extra.dice}` : swing.damage,
    damageType: swing.damageType,
    dice: extra ? `${swing.dice} + ${extra.dice} ${t(extra.type)}` : swing.dice,
    melee: through.reach === "melee",
    ...(through.reach === "melee" ? { range: t("{feet} ft", { feet: reachFt }) } : { range: swing.range, ...(swing.shot ? { shot: swing.shot } : {}) }),
    rules: [note, card.rules].filter(Boolean).join(" "),
    description: [note, card.description].filter(Boolean).join("\n\n"),
  };
}
