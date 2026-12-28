// pet_attack's price: what commanding a pet's attack costs its owner in a
// fight. Split from pet-tools.ts, whose handler asks this before the roll and
// commits it once the attack is made.

import { getActiveEncounter } from "@/lib/db/encounters";
import { claimOncePerTurn, spendAction, spendAttack } from "@/lib/dm/action-budget";
import { canAct } from "@/lib/dm/can-act";
import { heldTurnRefusal } from "@/lib/dm/held-turn";
import { attacksAllowedFor, budgetFor, storeBudget } from "@/lib/dm/turn-budget";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";
import { toolError, type ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { holdsFeature } from "@/lib/srd/feature-names";
import { investedFamiliar } from "@/lib/dm/chain-master";

// The turn-budget mark a pet's attack leaves (Bestial Fury, Exceptional
// Training read it).
export const petAttackedKey = (name: string) => `pet-attacked:${textKey(name)}`;

// The mark of a familiar's own action this turn: its Help (familiar-help.ts),
// or the attack an invested one is commanded to.
export const familiarActionKey = (name: string) => `familiar-action:${textKey(name)}`;

// What commanding a pet's attack costs its owner in a fight (SRD 5.1 and
// the subclasses' own text): a Beast Master's companion takes the ranger's
// action (one swing of their Attack action once they have Extra Attack), a
// drake the bonus action, a Pact of the Chain familiar attacks
// with its reaction in place of one of the warlock's attacks of the Attack
// action (once a turn; or with its action, for the warlock's bonus action,
// once Investment of the Chain Master is known), and a story pet the owner's action. The owner must
// be able to act, on their own turn. Out of a fight there is no turn to
// charge. Checked before the roll; commit() writes the charge.
export function petAttackCost(
  sheet: CharacterSheet,
  pet: SheetPet,
  encounter: NonNullable<ReturnType<typeof getActiveEncounter>>,
): ToolError | { commit: () => string } {
  const allowed = canAct({ sheet, encounter, kind: pet.kind === "drake" ? "bonus" : "action" });
  if (!allowed.ok) {
    return { ...toolError(allowed), error: `${allowed.error} ${pet.name} attacks when ${sheet.name} commands it on their turn.` };
  }
  const heldOff = heldTurnRefusal(encounter, sheet);
  if (heldOff) {
    return heldOff;
  }
  const budget = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions));
  if (!budget) {
    return { commit: () => `${pet.name} attacks; there is no turn in play to charge.` };
  }
  let spent;
  let economy: string;
  // The turn's mark that this creature attacked: Bestial Fury's second
  // attack follows it, and Exceptional Training's bonus command is refused
  // after it (src/lib/dm/pet-command.ts).
  const attacked = petAttackedKey(pet.name);
  const furyKey = `pet-fury:${textKey(pet.name)}`;
  // Bestial Fury (Beast Master 11): "Your companion makes two attacks when
  // you command it to attack": the second costs nothing more.
  const fury = pet.kind === "beast_companion" && holdsFeature(sheet, "Bestial Fury") && budget.oncePerTurn.includes(attacked) ? claimOncePerTurn(budget, furyKey) : null;
  // Investment of the Chain Master: the familiar's own action, commanded with
  // the warlock's bonus action. With either of them gone, the pact's way
  // stays open: its reaction, for one of the warlock's attacks.
  const own = investedFamiliar(sheet, pet) ? claimOncePerTurn(budget, familiarActionKey(pet.name)) : null;
  const asked = own ? spendAction(own, "bonus", `commanding ${pet.name}`, sheet.name) : null;
  const bidden = asked?.ok ? asked : null;
  if (fury) {
    spent = { ok: true as const, budget: fury };
    economy = `${pet.name} makes its second attack of the command (Bestial Fury).`;
  } else if (bidden) {
    spent = bidden;
    economy = `Commanding ${pet.name} used ${sheet.name}'s bonus action (Investment of the Chain Master).`;
  } else if (pet.kind === "familiar") {
    const once = claimOncePerTurn(budget, `familiar:${textKey(pet.name)}`);
    if (!once) {
      return { error: `${pet.name} has already attacked with its reaction this turn.`, refused: "rules" };
    }
    spent = spendAttack(once, sheet.name, { hasteOk: false });
    economy = `${pet.name} attacked with its reaction in place of one of ${sheet.name}'s attacks.`;
  } else if (pet.kind === "beast_companion" && budget.attacksAllowed > 1) {
    // Ranger's Companion: "Once you have the Extra Attack feature, you can
    // make one weapon attack yourself when you command the beast to take
    // the Attack action." The command is a swing of the ranger's Attack
    // action; it took the whole action, and the 5th-level ranger's own
    // attack beside it was refused. It is still one command a turn (the
    // second swing is the ranger's, Bestial Fury's above).
    if (budget.oncePerTurn.includes(attacked)) {
      return { error: `${pet.name} already attacked at ${sheet.name}'s command this turn; the Attack action's other swing is ${sheet.name}'s own.`, refused: "limit" };
    }
    // One weapon attack of the ranger's own, however many the Attack action
    // holds: a ranger with a third attack from another class (a fighter's
    // Extra Attack (2)) kept two beside the command. Swings already made in
    // this Attack action are the ranger's own (a second command is refused).
    const ownSoFar = budget.actionUsed && budget.attacksMade < budget.attacksAllowed ? budget.attacksMade : 0;
    if (ownSoFar > 1) {
      return { error: `${sheet.name} has made ${ownSoFar} weapon attacks of their own this Attack action, and commanding ${pet.name} leaves them one. Nothing was spent.`, refused: "limit" };
    }
    spent = spendAttack(budget, sheet.name, { hasteOk: false });
    if (spent.ok && spent.budget.attacksAllowed > 2) {
      const ownLeft = Math.max(0, 1 - (spent.budget.attacksMade - 1));
      spent = { ...spent, budget: { ...spent.budget, attacksMade: Math.max(spent.budget.attacksMade, spent.budget.attacksAllowed - ownLeft) } };
    }
    economy = `Commanding ${pet.name} took ${sheet.name}'s Attack action; one weapon attack of their own goes with it.`;
  } else if (pet.kind === "drake") {
    spent = spendAction(budget, "bonus", `commanding ${pet.name}`, sheet.name);
    economy = `Commanding ${pet.name} used ${sheet.name}'s bonus action.`;
  } else {
    spent = spendAction(budget, "action", `commanding ${pet.name}`, sheet.name);
    economy = `Commanding ${pet.name} used ${sheet.name}'s action.`;
  }
  if (!spent.ok) {
    return toolError(spent);
  }
  const priced = spent.budget.oncePerTurn.includes(attacked) ? spent.budget : { ...spent.budget, oncePerTurn: [...spent.budget.oncePerTurn, attacked] };
  return {
    commit: () => {
      const live = getActiveEncounter(encounter.campaignId) ?? encounter;
      storeBudget(live, priced);
      return economy;
    },
  };
}
