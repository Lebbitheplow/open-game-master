// The action economy of one player attack: which part of the turn it
// spends (the Attack action, Extra Attack, a bonus action, the whole action
// for Whirlwind Attack and Volley) and the once-a-turn marks the swing
// leaves on the budget. Split from pc-attack-plan.ts, which calls this once
// the attack's profile and options are known. The budget is a copy; nothing
// is stored until pc-attack.ts stores it.

import { weaponNamed } from "@/lib/srd/weapons";
import { reloadsFreely } from "@/lib/srd/genre-b-steampunk-moves";
import { markAttackedWith } from "@/lib/dm/mt-srd-ranger";
import { MELEE_ATTACKED, SECOND_BONUS_ATTACK } from "@/lib/dm/feature-bonus-attacks";
import { holdsFeat } from "@/lib/srd/feat-effects";
import { evadesOpportunityAttacksAfterMelee, isPolearm, MOBILE_ATTACKED, ONE_HANDED_ATTACKED, POLEARM_READY } from "@/lib/srd/feat-combat";
import { ACTION_SURGED, attacksLeft, spendAction, spendAttack, type SpendResult, type TurnBudget } from "@/lib/dm/action-budget";
import { usesLeft } from "@/lib/dm/bonus-routes";
import type { AttackProfile } from "@/lib/dm/attack-logic";
import { OPEN_HAND_NOT_FLURRY } from "@/lib/dm/attack-choice-rules";
import { flurryStrikeRefusal, holdsRow, sunBoltStrike, swingMarks } from "@/lib/dm/mt-mr-turn";
import { loadingProblem, withLoadingFired } from "@/lib/dm/attack-rules";
import { withClawsExtra } from "@/lib/dm/authored-attacks";
import { autoLoaderSwing } from "@/lib/srd/genre-b-steampunk-attacks";
import type { PcAttackArgs } from "@/lib/dm/pc-attack";
import {
  ATTACKED,
  claimHordeBreaker,
  hasHordeBreaker,
  MARTIAL_ARTS_READY,
  type AttackOptions,
} from "@/lib/dm/pc-attack-options";
import type { BuiltAttack } from "@/lib/dm/pc-attack-profile";
import { hunterMultiattack } from "@/lib/dm/srd-attacks";
import { broadsideAttack, holdsBroadside } from "@/lib/dm/genre-gb-broadside";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { toolError, type ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { SPECIAL_WEAPONS } from "@/lib/srd/weapons";
import { pactWeaponAttack } from "@/lib/srd/pact-weapon";

// SRD 5.1 Weapons, Special Weapons (Net): "When you use an action, bonus
// action, or reaction to attack with a net, you can make only one attack
// regardless of the number of attacks you can normally make." A net thrown
// in the Attack action is its only attack, and it cannot follow another
// (issue #570, EQP-12: Extra Attack swung a longsword after the net). A new
// action (Action Surge) brings attacks of its own.
const isNet = (profile: AttackProfile) => profile.base === SPECIAL_WEAPONS.net;

export function spendAttackEconomy(input: {
  sheet: CharacterSheet;
  args: PcAttackArgs;
  profile: AttackProfile;
  kind: BuiltAttack["kind"];
  atRange: boolean;
  weaponAttack: boolean;
  budget: TurnBudget | null;
  options: AttackOptions;
  grantedBonusAction: BuiltAttack["grantedBonusAction"];
  // A granted attack that is the whole action (Flame Blade): no swing of the
  // Attack action, so Extra Attack gives it no second.
  grantedWholeAction?: boolean;
  // A swing that is itself the bonus action (Quick Toss), by its name.
  bonusSwing?: string;
  // A granted attack that comes with its activation (pc-attack-profile.ts),
  // and what that activation spent (an action for Arcane Sword).
  grantedWithActivation?: string | null;
  grantedActivation?: "action" | "bonus";
  // A weapon swing that is a spell's casting (Booming Blade): the cast guard
  // charges its casting time, as for any attack-roll spell.
  castSwing?: boolean;
  encounterId: string;
  enemyId: string;
}):
  | { budget: TurnBudget | null; spendNote: string | undefined; notes: string[] }
  | { refused: ToolError } {
  const { sheet, args, profile, kind, atRange, weaponAttack, options, grantedBonusAction, bonusSwing, encounterId, enemyId } = input;
  // Once a turn, and only when the activation spent its part of the turn:
  // the bonus action, or the action of a spell cast as one (Arcane Sword).
  const activationSpent = (budget: TurnBudget) => (input.grantedActivation === "action" ? budget.actionUsed : budget.bonusUsed);
  const ridesActivation = (budget: TurnBudget) =>
    input.grantedWithActivation && activationSpent(budget) && !budget.oncePerTurn.includes(`granted:${input.grantedWithActivation.toLowerCase()}`)
      ? input.grantedWithActivation
      : null;
  let budget = input.budget;
  // Notes the spends leave before the roll's situation is known.
  const notes: string[] = [];
  let spendNote: string | undefined;
  let flurryStrike = false;
  // Whirlwind Attack and Volley: the whole action, one attack a creature
  // (src/lib/dm/srd-attacks.ts).
  // A Sky Corsair's Broadside rides the same `volley` (genre-gb-broadside.ts).
  const multiattack =
    args.volley && holdsBroadside(sheet)
      ? broadsideAttack({ sheet, budget, profile, weaponAttack, atRange, enemyId })
      : args.whirlwind || args.volley
      ? hunterMultiattack({
          sheet,
          kind: args.whirlwind ? "whirlwind" : "volley",
          budget,
          profile,
          weaponAttack,
          atRange,
          encounterId,
          enemyId,
        })
      : null;
  if (multiattack && "refused" in multiattack) {
    return { refused: multiattack.refused };
  }
  if (budget) {
    const usesAttackAction =
      !grantedBonusAction && !input.grantedWholeAction && !bonusSwing && !args.offHand && !options.bonusAttack && !options.hordeBreaker && kind !== "spell" && !input.castSwing && !multiattack;
    if (usesAttackAction) {
      // Powder Discipline: a firearm reloads without costing the attack (genre-b-steampunk-moves.ts).
      const loading = reloadsFreely(sheet, weaponNamed(profile.base ?? "")) ? null : loadingProblem({ who: sheet.name, profile, budget, feats: sheet.feats, campaignId: sheet.campaignId });
      // A new action (Action Surge, Haste) reloads; only a swing that would
      // ride the action already fired from is refused.
      if (loading && attacksLeft(budget) > 0 && budget.attacksMade > 0) {
        return { refused: loading };
      }
      if (isNet(profile) && attacksLeft(budget) > 0 && budget.attacksMade > 0) {
        return { refused: { error: `A net is the only attack of the action it is thrown in, and ${sheet.name} has already attacked in this one. They attack with another weapon, or throw the net in a new action.`, refused: "rules" } };
      }
    }
    const flurryBefore = budget.flurryStrikes ?? 0;
    const riding = grantedBonusAction ? ridesActivation(budget) : null;
    const spend = multiattack
      ? { ok: true as const, budget: multiattack.budget, note: multiattack.note }
      : riding
      ? {
          ok: true as const,
          budget: { ...budget, oncePerTurn: [...budget.oncePerTurn, `granted:${riding.toLowerCase()}`] },
          note: `${riding}: the attack that comes with its activation${input.grantedActivation === "action" ? "" : ", no second bonus action"}`,
        }
      : grantedBonusAction
      ? spendAction(budget, "bonus", `the ${profile.weapon} attack`, sheet.name)
      : input.grantedWholeAction
      ? spendAction(budget, "action", `the ${profile.weapon} attack`, sheet.name)
      : bonusSwing
      ? spendAction(budget, "bonus", bonusSwing, sheet.name)
      : options.bonusAttack
        ? pairedBonusAttack(budget, options.featureBonus?.pair ? options.featureBonus.feature : null, (open) =>
            spendAction(
              open,
              "bonus",
              options.bonusAttack === "martial arts" ? "the Martial Arts strike" : options.bonusAttack === "feature" ? "the feature's bonus attack" : "the frenzy's attack",
              sheet.name,
            ),
          )
        : options.hordeBreaker
        ? { ok: true as const, budget: claimHordeBreaker(budget), note: "Horde Breaker: an extra attack, once a turn" }
        : args.offHand
        ? spendAction(budget, "bonus", "an off-hand attack", sheet.name)
        : kind === "spell" || input.castSwing
          ? // The cast guard charges the casting time in pc-attack.ts.
            { ok: true as const, budget }
          : // The Auto-Loader Harness's extra firearm attack rides this spend
            // (src/lib/srd/genre-b-steampunk-attacks.ts).
            autoLoaderSwing(sheet, profile, budget, (open) => spendAttack(open, sheet.name, { unarmed: profile.weapon === "Unarmed strike" || sunBoltStrike(sheet, profile.weapon), flurry: args.flurryStrike === true, pact: pactWeaponAttack(sheet, kind, profile) }));
    if (!spend.ok) {
      return { refused: usesAttackAction ? withSurgeOpen(toolError(spend), sheet, budget) : toolError(spend) };
    }
    flurryStrike = (spend.budget.flurryStrikes ?? 0) < flurryBefore;
    // The monk and rogue subclasses' marks on the swing, and Intoxicated
    // Frenzy's different creatures (mt-mr-turn.ts).
    const frenzy = flurryStrike ? flurryStrikeRefusal(sheet, budget, enemyId) : null;
    if (frenzy) {
      return { refused: frenzy };
    }
    budget = swingMarks(spend.budget, { unarmed: profile.weapon === "Unarmed strike", inAttackAction: usesAttackAction && !flurryStrike, flurryStrike, enemyId, psychicBlade: textKey(profile.weapon) === "psychic blade" });
    // Form of the Beast's claws: one more claw attack in the Attack action,
    // once a turn (src/lib/dm/authored-attacks.ts).
    if (usesAttackAction) {
      budget = withClawsExtra(sheet, args.weapon, budget, notes);
    }
    if (usesAttackAction) {
      budget = withLoadingFired(budget, profile);
      if (isNet(profile)) {
        budget = { ...budget, attacksMade: Math.max(budget.attacksMade, budget.attacksAllowed) };
        notes.push("a net is the action's only attack: the rest of the Attack action is spent");
      }
      if (!profile.ranged && (profile.properties ?? []).includes("light")) {
        budget = { ...budget, lightMeleeAttack: true };
      }
      if (!profile.ranged && !profile.twoHanded && profile.weapon !== "Unarmed strike") {
        budget = { ...budget, oneHandMeleeAttack: true };
      }
      // The Attack action taken with an unarmed strike or a monk weapon opens
      // Martial Arts' bonus strike for the rest of the turn.
      if (profile.martialArts && !budget.oncePerTurn.includes(MARTIAL_ARTS_READY)) {
        budget = { ...budget, oncePerTurn: [...budget.oncePerTurn, MARTIAL_ARTS_READY] };
      }
    }
    // A melee weapon attack this turn opens Pistol and Blade's shot
    // (src/lib/dm/feature-bonus-attacks.ts).
    // Melee is where the attack is made from: a dagger thrown at range is a
    // ranged attack, whatever its kind.
    if (weaponAttack && !atRange && holdsPistolAndBlade(sheet) && !budget.oncePerTurn.includes(MELEE_ATTACKED)) {
      budget = { ...budget, oncePerTurn: [...budget.oncePerTurn, MELEE_ATTACKED] };
    }
    // Who was attacked this turn, for Horde Breaker's second target (kept
    // only for a ranger who can use it).
    if (hasHordeBreaker(sheet) && !budget.oncePerTurn.includes(`${ATTACKED}${enemyId}`)) {
      budget = { ...budget, oncePerTurn: [...budget.oncePerTurn, `${ATTACKED}${enemyId}`] };
    }
    if (hasHordeBreaker(sheet) && weaponAttack) {
      budget = markAttackedWith(budget, enemyId, profile.weapon);
    }
    // Mobile and Skirmisher: the creature attacked in melee makes no
    // opportunity attack against them this turn (opportunity.ts).
    // Fancy Footwork is the same rule for a Swashbuckler (mt-mr-turn.ts).
    if (!atRange && (evadesOpportunityAttacksAfterMelee(sheet) || holdsRow(sheet, "rogue::Fancy Footwork")) && !budget.oncePerTurn.includes(`${MOBILE_ATTACKED}${enemyId}`)) {
      budget = { ...budget, oncePerTurn: [...budget.oncePerTurn, `${MOBILE_ATTACKED}${enemyId}`] };
    }
    if (usesAttackAction) {
      // Polearm Master's butt-end strike and Crossbow Expert's hand crossbow
      // shot follow the Attack action (pc-attack-options.ts).
      if (holdsFeat(sheet, "Polearm Master") && isPolearm(profile.base) && !budget.oncePerTurn.includes(POLEARM_READY)) {
        budget = { ...budget, oncePerTurn: [...budget.oncePerTurn, POLEARM_READY] };
      }
      if (holdsFeat(sheet, "Crossbow Expert") && !profile.twoHanded && !budget.oncePerTurn.includes(ONE_HANDED_ATTACKED)) {
        budget = { ...budget, oncePerTurn: [...budget.oncePerTurn, ONE_HANDED_ATTACKED] };
      }
    }
    spendNote = spend.note;
  }

  // Open Hand Technique rides a Flurry of Blows strike only.
  if (args.openHand && !flurryStrike) {
    return { refused: OPEN_HAND_NOT_FLURRY };
  }
  return { budget, spendNote, notes };
}

const holdsPistolAndBlade = (sheet: CharacterSheet) => sheet.features.some((feature) => textKey(feature.name) === "pistol and blade");

// Said after a refusal, and taken off it again where the same call goes on to
// make those strikes itself (pc-attack-parts.ts makeParts).
export const strikesPaidFor = (name: string, count: number) =>
  ` ${name} still has ${count} Flurry of Blows strike${count === 1 ? "" : "s"} paid for: unarmed strikes with feature "Flurry of Blows".`;

// The Attack action's swings are gone, and an Action Surge still waits, or
// Flurry of Blows strikes already paid for: the refusal says so, or the turn
// ends with them unspent (it did, live).
function withSurgeOpen(refusal: ToolError, sheet: CharacterSheet, budget: TurnBudget): ToolError {
  if ((budget.flurryStrikes ?? 0) > 0) {
    return { ...refusal, error: `${refusal.error}${strikesPaidFor(sheet.name, budget.flurryStrikes ?? 0)}` };
  }
  const open = budget.attacksMade >= budget.attacksAllowed && !budget.oncePerTurn.includes(ACTION_SURGED) && (usesLeft(sheet, "action_surge") ?? 0) > 0;
  return open ? { ...refusal, error: `${refusal.error} ${sheet.name} has Action Surge unused: an attack with feature "Action Surge" spends it and opens another Attack action.` } : refusal;
}

// A bonus action that buys two attacks (Swift Quiver): the first spends it
// and leaves the second owed on the turn; the second spends that mark.
function pairedBonusAttack(budget: TurnBudget, pair: string | null, spend: (budget: TurnBudget) => SpendResult): SpendResult {
  const mark = pair ? `${SECOND_BONUS_ATTACK}${textKey(pair)}` : null;
  if (mark && budget.oncePerTurn.includes(mark)) {
    return { ok: true, budget: { ...budget, oncePerTurn: budget.oncePerTurn.filter((key) => key !== mark) }, note: `${pair}: the second attack of its bonus action` };
  }
  const spent = spend(budget);
  return spent.ok && mark ? { ...spent, budget: { ...spent.budget, oncePerTurn: [...spent.budget.oncePerTurn, mark] } } : spent;
}
