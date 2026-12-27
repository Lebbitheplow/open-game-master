// The weapon a character swings as an opportunity attack (opportunity.ts
// resolvePcOpportunityWalk), and the grip it is swung in
// (opportunity-strike.ts). The reaction is "one melee attack against the
// provoking creature" (SRD 5.1, Opportunity Attacks): the best melee weapon
// the hands can use, as the turn's swing picks one with no weapon named
// (attack-logic.ts resolveAttackWeapon), else an unarmed strike, which is a
// melee attack too.

import { resolveAttackWeapon, weaponOf, type ResolvedWeapon } from "@/lib/dm/attack-logic";
import { magicWeaponOfRow } from "@/lib/dm/gear-attack";
import { inHand } from "@/lib/dm/gear-hands";
import { matchWeapon, SPECIAL_WEAPONS } from "@/lib/srd/weapons";
import { getMounts } from "@/lib/db/mounts";
import { acBreakdownFor } from "@/lib/srd";
import { otherHandArmed } from "@/lib/dm/attack-rules";
import type { CombatRiders } from "@/lib/srd/feature-effects";
import type { CharacterSheet } from "@/lib/schemas/sheet";

const UNARMED: ResolvedWeapon = { displayName: "Unarmed strike", srd: null, unarmed: true, carried: true };

// The best melee weapon in hand, one-handed beside a shield; a magic weapon
// is its base weapon (a Flame Tongue is a longsword, gear-attack.ts). A
// character holding only a bow strikes unarmed: SRD 5.1, Unarmed Strike,
// "1 + your Strength modifier". It made no opportunity attack at all, though
// one carrying nothing struck unarmed.
//
// In hand, not merely carried: a reaction has no object interaction to draw
// with (SRD 5.1, Actions in Combat: one object "during either your move or
// your action"). Every carried weapon counted, so a cleric who had hung his
// warhammer on his belt to cast kept the free hand and still swung the
// hammer when a foe walked off (arc run F82). A sheet that marks nothing as
// equipped holds all it carries, as everywhere else (gear-hands.ts inHand).
export function opportunityWeaponFor(sheet: CharacterSheet): ResolvedWeapon {
  const shieldName = acBreakdownFor(sheet).shieldName;
  const shieldOnArm = shieldName !== null;
  const mounted = Boolean(getMounts(sheet.campaignId)[sheet.id]);
  const melee = sheet.equipment.filter((item) => {
    const weapon = magicWeaponOfRow(item).srd ?? weaponOf(item) ?? matchWeapon(item);
    if (weapon === null || weapon.kind !== "melee" || !inHand(item, sheet.equipment)) {
      return false;
    }
    // SRD 5.1, Lance: "a lance requires two hands to wield when you aren't
    // mounted." On foot the turn's swing refuses it beside a shield
    // (attack-rules.ts handsRuling); the reaction's swing took it there, and
    // with a weapon held in the other hand. It swings what the hands allow.
    return weapon.name !== SPECIAL_WEAPONS.lance || mounted || (!shieldOnArm && !otherHandArmed({ equipment: sheet.equipment, weapon: item.name, shieldName }));
  });
  if (!melee.length) {
    return UNARMED;
  }
  const resolved = resolveAttackWeapon(melee, sheet.proficiencies.weapons, undefined, { shieldOnArm });
  // SRD 5.1, Two-Handed: "This weapon requires two hands when you attack
  // with it." With only a greatsword and a shield on the arm, the best pick
  // is still the greatsword, and the turn's swing refuses it (attack-rules.ts
  // handsRuling); the reaction's swing took it beside the shield. It strikes
  // unarmed instead, the melee attack the hands still allow.
  if (shieldOnArm && (resolved.srd?.properties ?? []).includes("two-handed")) {
    return UNARMED;
  }
  return resolved;
}

// The grip the reaction's swing takes. SRD 5.1, Versatile: "This weapon can
// be used with one or two hands ... the damage when the weapon is used with
// two hands to make a melee attack." With the other hand free (no shield,
// no second weapon) the swing takes both hands, as a player would: the
// reaction's swing never did, so a free-handed longsword rolled a d8 on
// every opportunity attack. A Dueling fighter keeps one hand, as the style's
// +2 outweighs the larger die (Dueling: "wielding a melee weapon in one hand
// and no other weapons").
export function opportunityTwoHanded(sheet: CharacterSheet, resolved: ResolvedWeapon, riders: Pick<CombatRiders, "oneHandedMeleeDamageBonus">): boolean {
  if (!resolved.srd || resolved.unarmed || !(resolved.srd.properties ?? []).includes("versatile") || riders.oneHandedMeleeDamageBonus > 0) {
    return false;
  }
  const shieldName = acBreakdownFor(sheet).shieldName;
  return shieldName === null && !otherHandArmed({ equipment: sheet.equipment, weapon: resolved.displayName, shieldName });
}
