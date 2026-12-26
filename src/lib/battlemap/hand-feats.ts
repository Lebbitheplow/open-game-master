// The feats' own moves in a fight, as the Hand deals them: the bonus-action
// attacks Polearm Master, Crossbow Expert, Charger and Great Weapon Master
// open, the grapple and shove Tavern Brawler, Shield Master and Charger move
// to the bonus action, and the choices a feat puts on a swing (the power
// attack, a luck point, Stunning Sniper's stun). pc_attack and take_action
// resolved every one of them, but the Hand dealt no card or chip for any:
// a player with Polearm Master could only type the butt-end strike in the
// chat. Each is judged by the engine's own checks (src/lib/srd/feat-combat.ts),
// so a card opens when the engine would take it and is shut, until then, in
// the sentence the engine refuses it with. Pure; scripts/test-hand-feats.mjs
// drives it.
import type { AttackProfile } from "@/lib/dm/attack-logic";
import type { BonusRoute } from "@/lib/dm/bonus-routes";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { acBreakdownFor, type SheetDerived } from "@/lib/srd";
import { luckPointsLeft } from "@/lib/srd/class-resources";
import {
  FEAT_BONUS_ATTACK_RULES,
  FEAT_BONUS_ROUTES,
  featBonusRoute,
  isPolearm,
  polearmButtDamage,
  powerAttackFeat,
  stunningSniperApplies,
} from "@/lib/srd/feat-combat";
import { holdsFeat } from "@/lib/srd/feat-effects";
import type { SrdWeapon } from "@/lib/srd/weapons";
import { budgetOf, type Gate, type HandAttackOption, type HandTurn } from "@/lib/battlemap/hand-core";
import { translate } from "@/lib/messages-logic";

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

type Carried = { name: string; srd: SrdWeapon };

export type FeatBonusFeat = keyof typeof FEAT_BONUS_ATTACK_RULES;

export type FeatStrike = {
  feat: FeatBonusFeat;
  // The weapon the attack is made with; null for an unarmed strike.
  weapon: Carried | null;
  // The card's rules line, an English key.
  rules: string;
  // The swing as pc_attack shapes it (pc-attack-plan.ts): Polearm Master's
  // butt end is 1d4 bludgeoning, whatever the head deals.
  shape?: (profile: AttackProfile) => AttackProfile;
};

const melee = (entry: Carried) => entry.srd.kind === "melee";

const buttEnd = (profile: AttackProfile): AttackProfile => ({
  ...profile,
  damageExpression: polearmButtDamage(profile.damageExpression),
  damageType: "bludgeoning",
  heavy: false,
});

// The feat bonus attacks this sheet can make, each with the weapon it is made
// with. `pick` finds a carried weapon that fits, one the hands allow first.
// Polearm Master and Crossbow Expert need their own weapon in the pack;
// Great Weapon Master and Charger take any melee weapon, or a fist.
export function featBonusStrikes(sheet: CharacterSheet, pick: (fits: (entry: Carried) => boolean) => Carried | undefined): FeatStrike[] {
  const out: FeatStrike[] = [];
  if (holdsFeat(sheet, "Polearm Master")) {
    const polearm = pick((entry) => isPolearm(entry.srd.name));
    if (polearm) {
      out.push({
        feat: "Polearm Master",
        weapon: polearm,
        rules: "After the Attack action with a glaive, halberd, pike, quarterstaff or spear: the butt end, 1d4 bludgeoning, as a bonus action.",
        shape: buttEnd,
      });
    }
  }
  if (holdsFeat(sheet, "Crossbow Expert")) {
    const crossbow = pick((entry) => entry.srd.name === "Hand Crossbow");
    if (crossbow) {
      out.push({ feat: "Crossbow Expert", weapon: crossbow, rules: "After the Attack action with a one-handed weapon: a hand crossbow shot as a bonus action." });
    }
  }
  if (holdsFeat(sheet, "Great Weapon Master")) {
    const weapon = pick((entry) => melee(entry) && Boolean(entry.srd.properties?.includes("heavy"))) ?? pick(melee) ?? null;
    out.push({ feat: "Great Weapon Master", weapon, rules: "After a melee critical hit, or dropping a creature to 0 hit points with a melee weapon, this turn: one melee weapon attack as a bonus action." });
  }
  if (holdsFeat(sheet, "Charger")) {
    out.push({ feat: "Charger", weapon: pick(melee) ?? null, rules: "After a Dash: one melee weapon attack as a bonus action, +5 damage when you ran at least 10 feet straight at the target." });
  }
  return out;
}

// The feat that moves this grapple or shove to the bonus action now
// (featBonusRoute, as take_action asks it), or the first one the sheet holds,
// with the sentence that shuts the card until the turn opens it. Null when no
// feat of the sheet's moves it.
export function featContestRoute(
  sheet: CharacterSheet,
  turn: HandTurn,
  action: "grapple" | "shove",
  t: T = enT,
): { route: BonusRoute; gate: Gate } | null {
  const held = FEAT_BONUS_ROUTES.filter((entry) => entry.action === action && holdsFeat(sheet, entry.feat));
  if (!held.length) return null;
  const open = turn.myTurn ? featBonusRoute(sheet, action, budgetOf(turn, sheet), Boolean(acBreakdownFor(sheet).shieldName)) : null;
  return {
    route: { feature: open?.feature ?? held[0].feat, ki: 0 },
    gate: open ? null : { reason: held.map((entry) => t(entry.rule)).join(" "), spent: false },
  };
}

// The chips a feat puts on a weapon swing, each only where it can matter: the
// accuracy-for-damage trade on a weapon its feat covers (Great Weapon Master
// and Powerful Attacker on a heavy melee weapon, Sharpshooter and Deadeye on
// a ranged one), Lucky's point, Stunning Sniper's stun on a ranged attack.
export function featAttackOptions(sheet: CharacterSheet, profile: AttackProfile, derived: SheetDerived, t: T = enT): HandAttackOption[] {
  const options: HandAttackOption[] = [];
  const power = powerAttackFeat(sheet, {
    weaponAttack: true,
    ranged: profile.ranged,
    heavy: profile.heavy,
    proficient: profile.proficient,
    proficiencyBonus: derived.proficiencyBonus,
  });
  if (!("refused" in power)) {
    const feat = t(power.feat);
    options.push({
      id: "powerAttack",
      label: feat,
      note: power.disadvantage
        ? t("{feat}: the attack roll at disadvantage, +{damage} damage.", { feat, damage: power.damage })
        : t("{feat}: {toHit} to hit, +{damage} damage on this attack.", { feat, toHit: power.toHit, damage: power.damage }),
      disabled: null,
      trade: { toHit: power.toHit, damage: power.damage, ...(power.disadvantage ? { disadvantage: true } : {}) },
    });
  }
  if (holdsFeat(sheet, "Lucky")) {
    options.push({
      id: "luck",
      label: t("Lucky"),
      note: t("Spend a luck point: roll an extra d20 and keep the best."),
      disabled: luckPointsLeft(sheet.resources) > 0 ? null : t("{name} has no luck point left. They come back after a long rest.", { name: sheet.name }),
    });
  }
  if (stunningSniperApplies(sheet, { weaponAttack: true, ranged: profile.ranged })) {
    options.push({
      id: "stunShot",
      label: t("Stunning Sniper"),
      note: t("On a critical hit: stunned until the start of your next turn, instead of double damage."),
      disabled: null,
    });
  }
  return options;
}
