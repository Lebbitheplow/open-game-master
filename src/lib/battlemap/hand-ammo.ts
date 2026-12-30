// The Hand's pick of magic ammunition on a weapon's card (SRD 5.1,
// Ammunition, +1, +2, or +3: "You have a bonus to attack and damage rolls
// made with this piece of magic ammunition"). A shot fires ordinary
// ammunition unless it names the magic line (pc_attack `ammo`,
// src/lib/srd/ammunition.ts namedAmmo), so the card asks only when the hero
// carries magic ammunition the weapon can fire, ordinary first. The pick
// rides the intent's `item`, which the attack card sends as `ammo`
// (src/lib/dm/intent-logic.ts).
//
// Pure, so the Hand and the test scripts read the same pick.

import type { HandChoice } from "@/lib/battlemap/hand-core";
import { translate } from "@/lib/messages-logic";
import { AMMO_LABELS, ammoKindForWeapon, magicAmmoFor } from "@/lib/srd/ammunition";
import type { CharacterSheet } from "@/lib/schemas/sheet";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

export function ammoChoice(equipment: CharacterSheet["equipment"], weaponBase: string | undefined, t: T = enT): HandChoice | null {
  const kind = ammoKindForWeapon(weaponBase);
  const magic = magicAmmoFor(equipment, weaponBase);
  if (!kind || !magic.length) {
    return null;
  }
  const ammo = t(AMMO_LABELS[kind]);
  return {
    arg: "item",
    label: t("Ammunition"),
    options: [
      { value: "", label: t("Ordinary {ammo}", { ammo }), note: t("Fire ordinary {ammo}.", { ammo }) },
      ...magic.map((line) => ({ value: line.name, label: `${line.name} (${line.count})`, note: t("+{bonus} to hit and damage on this shot. One is spent.", { bonus: line.bonus }) })),
    ],
    fallback: "",
  };
}
