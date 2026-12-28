// The 5e action economy as pure state: what the combatant whose turn it is
// has left to spend. Before this, "an action" was whatever the model felt
// like doing, so a level-1 wizard could attack four times and a fighter with
// Extra Attack was never told they had a second swing.
//
// Database-free like condition-logic.ts and encounter-logic.ts so
// scripts/test-action-budget.mjs can exercise every branch. The encounters
// table stores one of these at a time (turn_budget_json), reset whenever the
// initiative pointer lands on a new combatant.

import type { ToolError } from "@/lib/dm/tool-errors";

export type ActionKind = "action" | "bonus" | "reaction";

export type TurnBudget = {
  // Whose turn this budget belongs to: a character sheet id or an enemy id.
  // The budget is discarded and rebuilt when the pointer moves, so a stale
  // owner means the state is from a previous turn and must be ignored.
  ownerId: string;
  round: number;
  actionUsed: boolean;
  bonusUsed: boolean;
  // Reactions refresh at the start of the owner's turn, so this is the only
  // field that matters between their turns too.
  reactionUsed: boolean;
  // Attacks already made with the Attack action this turn.
  attacksMade: number;
  // Total attacks the Attack action grants (1 + Extra Attack).
  attacksAllowed: number;
  // Sneak Attack, and anything else limited to once per turn, by key.
  oncePerTurn: string[];
  // The latest weapon hit this turn: the creature and the die it rolled
  // with, for Orcish Fury spent with no card (src/lib/dm/orcish-fury.ts).
  lastWeaponDie?: { enemyId: string; sides: number; type: string; crit: boolean; magical: boolean };
  // Set by the Dash action. Movement itself is NOT tracked here: the battle
  // map owns it (battle_tokens.moved_this_round), and the Dashes taken are
  // what grow that allowance for the turn.
  dashed: boolean;
  // How many times the turn has Dashed. Each Dash (the action, a Cunning
  // Action bonus action, Action Surge's extra action) adds the speed again,
  // so one flag was not enough: a second Dash bought nothing. A budget
  // stored before this field reads as one Dash when `dashed` is set.
  dashes?: number;
  // Set by the Disengage action: leaving a reach provokes nothing this turn.
  disengaged: boolean;
  // Extra actions still available this turn (Haste grants one, usable for
  // one weapon attack, Dash, Disengage, Hide, or Use an Object).
  extraActions?: number;
  // Whole actions granted on top of the turn's own (Action Surge). Unlike
  // Haste's these are unrestricted: a second Attack action with every swing
  // of Extra Attack, a spell, a Dodge.
  grantedActions?: number;
  // Weapons the turn's attacks threw away (pc-attack.ts): gone from the
  // sheet, but the one thrown still counts as held in the first hand when
  // two-weapon fighting asks for a weapon in each.
  thrownAway?: number;
  // The Attack action was taken this turn with a light melee weapon, which
  // is what earns the bonus-action swing of two-weapon fighting.
  lightMeleeAttack?: boolean;
  // ... or with a melee weapon held in one hand, which is what earns it
  // with Dual Wielder (the feat lifts "light", not "one-handed").
  oneHandMeleeAttack?: boolean;
  // Loading weapons already fired inside the action now being spent. One
  // shot each per action, however many attacks the action holds.
  loadingFired?: string[];
  // This turn's action went on casting a spell (an attack-roll spell through
  // pc_attack), so the swings of Extra Attack are not there to take.
  castThisAction?: boolean;
  // Actions this turn that went on a held beam (src/lib/dm/witch-bolt.ts), so
  // an action spent on anything else can be told from them.
  beamActions?: number;
  // Flurry of Blows: bonus-action unarmed strikes still to make this turn,
  // bought with 1 ki after the Attack action (src/lib/dm/bonus-actions.ts).
  flurryStrikes?: number;
  // Haste's extra actions given this turn so far, spent or not: an effect
  // that lands mid-turn adds only what is new (turn-budget.ts budgetFor).
  hasteGranted?: number;
  // Slow: an action OR a bonus action this turn, and one attack.
  slowed?: boolean;
  // Strife: an action OR a bonus action this turn, and nothing else of Slow's.
  either?: boolean;
  // The attacks this turn has rolled, with what they did: a narration that
  // recalls an earlier swing of the same turn ("you already struck it")
  // tells what happened, not a blow nobody rolled (engine-boundary.ts).
  struck?: StruckSwing[];
  // The one free object interaction of the turn (SRD 5.1, Actions in
  // Combat): what it went on, and how many one-handed weapons it drew or
  // stowed (Dual Wielder's two). A second object takes the Use an Object
  // action (src/lib/dm/gear-hands.ts spendInteraction).
  interaction?: { what: string; weapons: number };
};

export type StruckSwing = { target: string; hit: boolean; damage?: number };

// The turn's action went on a spell of a minute or more being cast before
// the turn began (SRD 5.1, Longer Casting Times: "you must spend your action
// each turn casting the spell"; src/lib/dm/long-casting-logic.ts). Kept in
// the once-per-turn list, so the action comes back if the casting ends on
// this turn before anything else spends it (turn-budget.ts budgetFor).
export const CASTING_HELD = "casting:held";

// The creatures a character's weapon hit on their own turn, one budget key each,
// for the spend that rides such a hit (Arcane Jolt).
export const WEAPON_HIT = "weapon-hit:";
// The creatures an unarmed strike of theirs hit, for what an unarmed strike
// alone opens (Quivering Palm, src/lib/dm/unarmed-hit.ts).
export const UNARMED_HIT = "unarmed-hit:";
// The creature a hit carrying the turn's Sneak Attack struck: what answers a
// Sneak Attack (Wails from the Grave) reads it, since any other weapon hit
// leaves only WEAPON_HIT.
export const SNEAK_HIT = "sneak-hit:";

// Thirsting Blade: "You can attack with your pact weapon twice, instead of
// once, whenever you take the Attack action on your turn." THIRSTING marks a
// turn one of whose attacks comes from it (turn-budget.ts), and PACT_SWING is
// there once for each attack the Attack action has made with the pact weapon.
export const THIRSTING = "thirsting blade";
export const PACT_SWING = "pact weapon attack";

const pactSwings = (budget: TurnBudget) => budget.oncePerTurn.filter((key) => key === PACT_SWING).length;

// The attacks the Attack action holds for a swing with the pact weapon, or
// with anything else (another weapon, a grapple, a cantrip): the one Thirsting
// Blade adds is the pact weapon's second, so it is there for that weapon once
// it has attacked, and for nothing else.
export function swingsFor(budget: TurnBudget, pact: boolean): number {
  if (!budget.oncePerTurn.includes(THIRSTING) || budget.attacksAllowed <= 1) {
    return budget.attacksAllowed;
  }
  const own = budget.attacksAllowed - 1;
  const made = pactSwings(budget);
  if (pact) {
    return made >= 1 || budget.attacksMade < own ? budget.attacksAllowed : own;
  }
  return own + (made >= 2 ? 1 : 0);
}

// Whether what is left of the Attack action is the pact weapon's alone.
export function pactSwingOnly(budget: TurnBudget): boolean {
  return attacksLeft(budget) > 0 && budget.attacksMade >= swingsFor(budget, false);
}

export function freshBudget(input: {
  ownerId: string;
  round: number;
  attacksAllowed?: number;
  extraActions?: number;
  slowed?: boolean;
  either?: boolean;
  actionHeld?: boolean;
}): TurnBudget {
  return {
    ownerId: input.ownerId,
    round: input.round,
    actionUsed: Boolean(input.actionHeld),
    bonusUsed: false,
    reactionUsed: false,
    attacksMade: 0,
    attacksAllowed: Math.max(1, input.attacksAllowed ?? 1),
    oncePerTurn: input.actionHeld ? [CASTING_HELD] : [],
    dashed: false,
    disengaged: false,
    ...(input.extraActions ? { extraActions: input.extraActions, hasteGranted: input.extraActions } : {}),
    ...(input.slowed ? { slowed: true } : {}),
    ...(input.either ? { either: true } : {}),
    ...(input.actionHeld ? { castThisAction: true } : {}),
  };
}

// The action a casting held, given back: the casting ended on this turn
// before the turn spent the action on anything else.
export function releaseHeldAction(budget: TurnBudget): TurnBudget {
  if (!budget.oncePerTurn.includes(CASTING_HELD)) {
    return budget;
  }
  return {
    ...budget,
    actionUsed: false,
    castThisAction: false,
    oncePerTurn: budget.oncePerTurn.filter((entry) => entry !== CASTING_HELD),
  };
}

// The refusal of an action a casting holds: what it went on, and how to get
// it back. Null when the casting does not hold this turn's action.
function heldActionRefusal(budget: TurnBudget, what: string, who: string): ({ ok: false } & ToolError) | null {
  if (!budget.oncePerTurn.includes(CASTING_HELD)) {
    return null;
  }
  return {
    ok: false,
    error: `${who}'s action this turn goes on the spell they are casting (a spell of a minute or more takes their action on each of their turns), so ${what} cannot have it. To act otherwise they stop casting first (clear_condition "concentration"): the spell fails, no slot is spent, and the action is theirs again. They can still move${budget.bonusUsed ? "" : " or take a bonus action"}.`,
    refused: "rules",
  };
}

// The Dashes this turn has taken (SRD 5.1, Dash: "an amount equal to your
// speed" each time it is taken).
export function dashCount(budget: Pick<TurnBudget, "dashed" | "dashes">): number {
  return budget.dashes ?? (budget.dashed ? 1 : 0);
}

// Whether the turn holds an action or a bonus action and not both: Slow's
// rule, and strife's third level (src/lib/srd/level-up-conditions.ts).
export function oneActOnly(budget: Pick<TurnBudget, "slowed" | "either">): boolean {
  return Boolean(budget.slowed || budget.either);
}

// Slow's refusal of the other half of the turn, or null (SRD 5.1: an action
// or a bonus action, not both; one attack at most), and strife's.
function slowedProblem(budget: TurnBudget, kind: ActionKind | "attack", what: string, who: string): ({ ok: false } & ToolError) | null {
  if (!oneActOnly(budget)) {
    return null;
  }
  const other = kind === "bonus" ? budget.actionUsed || budget.attacksMade > 0 : kind !== "reaction" && budget.bonusUsed;
  if (other) {
    return {
      ok: false,
      error: `${who} is ${budget.slowed ? "slowed" : "worn down by strife"}: an action or a bonus action this turn, not both, and the ${kind === "bonus" ? "action" : "bonus action"} is already spent. ${what} does not happen.`,
      refused: "rules",
    };
  }
  if (budget.slowed && kind === "attack" && budget.attacksMade >= 1) {
    return { ok: false, error: `${who} is slowed and makes no more than one attack a turn. ${what} does not happen.`, refused: "rules" };
  }
  return null;
}

// Whether a stored budget still describes the combatant currently acting.
// Anything else is left over from an earlier turn.
export function budgetApplies(
  budget: TurnBudget | null,
  ownerId: string,
  round: number,
): budget is TurnBudget {
  return budget !== null && budget.ownerId === ownerId && budget.round === round;
}

export type SpendResult =
  | { ok: true; budget: TurnBudget; note?: string }
  | ({ ok: false } & ToolError);

// What Haste's extra action may be spent on (SRD 5.1, Haste): one weapon
// attack, Dash, Disengage, Hide, or Use an Object.
const HASTE_ACTIONS = /^(one weapon attack|dash|disengage|hide|use an object)$/i;

// A whole action granted on top of the turn's own (Action Surge), spent
// when the normal slot is gone. Null when none remains.
function spendGrantedAction(budget: TurnBudget, what: string, who: string): SpendResult | null {
  if ((budget.grantedActions ?? 0) <= 0) {
    return null;
  }
  return {
    ok: true,
    budget: {
      ...budget,
      grantedActions: (budget.grantedActions ?? 0) - 1,
      // A new action: loading weapons may fire again.
      loadingFired: [],
    },
    note: `${who} spends their additional action (Action Surge) on ${what}.`,
  };
}

// The turn's mark that Action Surge was used on it. SRD 5.1 fighter, Action
// Surge: "you can use it twice before a rest, but only once on the same
// turn", so the 17th level fighter's second use waits for another turn
// (resource-turn.ts refuses it, the Hand greys its card).
export const ACTION_SURGED = "action surge";

// The turn's mark that the monk spent Step of the Wind on it. SRD 5.1 monk,
// Step of the Wind: "your jump distance is doubled for the turn"
// (jump-move.ts reads it).
export const WIND_STEP = "step of the wind";

// The turn's mark that the barbarian entered their rage on it: what "when you
// enter your rage" answers (Call the Hunt), read by reaction-triggers.ts
// turnMarks. Written by the Rage spend's turn charge (resource-turn.ts).
export const RAGE_ENTERED = "rage entered";

// The whole actions this turn has spent: its own, and the one Action Surge
// added once that is gone. Haste's restricted extra action is not one of them.
export function actionsSpent(budget: TurnBudget): number {
  const surged = budget.oncePerTurn.includes(ACTION_SURGED) ? 1 : 0;
  return Math.max(0, (budget.actionUsed ? 1 : 0) + surged - (budget.grantedActions ?? 0));
}

// Grants one more action this turn. Called when Action Surge is spent
// (src/lib/dm/action-tools.ts grantActionSurge).
export function grantAction(budget: TurnBudget): TurnBudget {
  return {
    ...budget,
    grantedActions: (budget.grantedActions ?? 0) + 1,
    oncePerTurn: budget.oncePerTurn.includes(ACTION_SURGED) ? budget.oncePerTurn : [...budget.oncePerTurn, ACTION_SURGED],
  };
}

// The Haste extra action, spent when the normal slot is gone. Null when
// none remains or when Haste does not allow this use of it.
function spendExtraAction(budget: TurnBudget, what: string, who: string): SpendResult | null {
  if ((budget.extraActions ?? 0) <= 0 || !HASTE_ACTIONS.test(what.trim())) {
    return null;
  }
  return {
    ok: true,
    budget: { ...budget, extraActions: (budget.extraActions ?? 0) - 1 },
    note: `${who} spends their extra action (Haste) on ${what}.`,
  };
}

// Spends the action, bonus action, or reaction. The refusal text is written
// for the model: it says what is gone and what remains, so it narrates a
// real limit rather than inventing one.
export function spendAction(
  budget: TurnBudget,
  kind: ActionKind,
  what: string,
  who: string,
): SpendResult {
  const slowed = slowedProblem(budget, kind, what, who);
  if (slowed) {
    return slowed;
  }
  if (kind === "action" && budget.actionUsed) {
    const extra = spendGrantedAction(budget, what, who) ?? spendExtraAction(budget, what, who);
    if (extra) {
      return extra;
    }
    const casting = heldActionRefusal(budget, what, who);
    if (casting) {
      return casting;
    }
    const hasted = (budget.extraActions ?? 0) > 0;
    return {
      ok: false,
      error: `${who} has already used their action this turn; ${what} needs one.${
        hasted
          ? " The extra action from Haste is only for one weapon attack, Dash, Disengage, Hide or Use an Object."
          : ""
      } They can still move${budget.bonusUsed ? "" : " or take a bonus action"}, or end their turn.`,
      refused: "rules",
    };
  }
  if (kind === "bonus" && budget.bonusUsed) {
    return {
      ok: false,
      error: `${who} has already used their bonus action this turn; ${what} needs one.`,
      refused: "rules",
    };
  }
  if (kind === "reaction" && budget.reactionUsed) {
    return {
      ok: false,
      error: `${who} has already used their reaction; it comes back at the start of their next turn. ${what} does not happen.`,
      refused: "rules",
    };
  }
  return {
    ok: true,
    budget: {
      ...budget,
      actionUsed: kind === "action" ? true : budget.actionUsed,
      bonusUsed: kind === "bonus" ? true : budget.bonusUsed,
      reactionUsed: kind === "reaction" ? true : budget.reactionUsed,
    },
  };
}

// What kind of attack a swing is, for the spends that care. `unarmed` lets
// a Flurry of Blows strike be spent once the Attack action's own swings are
// gone; `hasteOk: false` keeps Haste's extra action, which buys one WEAPON
// attack, from paying for a grapple or a shove. `flurry` is an unarmed
// strike the player declared as one of Flurry of Blows'. `pact` is a swing with
// a warlock's pact weapon (Thirsting Blade).
export type AttackSpendOptions = { unarmed?: boolean; hasteOk?: boolean; flurry?: boolean; pact?: boolean };

// One swing of the Attack action. The first attack spends the action; the
// rest come free until Extra Attack runs out. Off-hand attacks are a bonus
// action instead and go through spendAction.
export function spendAttack(
  budget: TurnBudget,
  who: string,
  options: AttackSpendOptions = {},
): SpendResult {
  const slowed = slowedProblem(budget, "attack", "Another attack", who);
  if (slowed) {
    return slowed;
  }
  const swings = swingsFor(budget, options.pact === true);
  const swingsGone = budget.attacksMade >= swings || budget.castThisAction === true;
  // Flurry of Blows is spent only once the Attack action has no swing left
  // to give, so a monk with Extra Attack uses both before the flurry. A
  // strike declared as the flurry's is one of its strikes whatever is left:
  // counted as the action's swing, a monk's one swing and then a flurry spent
  // the ki and had its Open Hand Technique refused on both strikes.
  if (
    options.unarmed &&
    (budget.flurryStrikes ?? 0) > 0 &&
    (swingsGone || (budget.attacksMade === 0 && budget.actionUsed) || options.flurry)
  ) {
    const left = (budget.flurryStrikes ?? 0) - 1;
    return {
      ok: true,
      budget: { ...budget, flurryStrikes: left },
      note: `${who} makes a Flurry of Blows strike (${left} left this turn).`,
    };
  }
  if (swingsGone || (budget.attacksMade === 0 && budget.actionUsed)) {
    // An additional action (Action Surge) is a whole Attack action: the
    // first swing spends it and Extra Attack counts again from one.
    const granted = spendGrantedAction(budget, "the Attack action", who);
    if (granted && granted.ok) {
      return {
        ...granted,
        budget: withPactSwing(
          { ...granted.budget, actionUsed: true, attacksMade: 1, castThisAction: false, oncePerTurn: granted.budget.oncePerTurn.filter((key) => key !== PACT_SWING) },
          options.pact === true,
        ),
      };
    }
    // The normal Attack action is gone; the Haste extra action buys exactly
    // one more weapon attack.
    const extra =
      options.hasteOk === false ? null : spendExtraAction(budget, "one weapon attack", who);
    if (extra && extra.ok) {
      return {
        ...extra,
        budget: {
          ...extra.budget,
          actionUsed: true,
          // The pact weapon's second attack is still there after another
          // weapon's took Haste's.
          attacksMade: Math.max(extra.budget.attacksMade, swings),
        },
      };
    }
  }
  if (budget.castThisAction) {
    return heldActionRefusal(budget, "the Attack action", who) ?? {
      ok: false,
      error: `${who} spent this turn's action casting a spell, so they cannot also take the Attack action. Extra Attack belongs to the Attack action.`,
      refused: "rules",
    };
  }
  if (budget.attacksMade >= swings && budget.attacksMade < budget.attacksAllowed) {
    return { ok: false, error: thirstingRefusal(who), refused: "rules" };
  }
  if (budget.attacksMade >= budget.attacksAllowed) {
    // The action is spent AND the swings are gone: no more attacking.
    return {
      ok: false,
      error: `${who} has already made all ${budget.attacksAllowed} of their attack${
        budget.attacksAllowed === 1 ? "" : "s"
      } this turn. They cannot attack again; move, take a bonus action, or end their turn.`,
      refused: "rules",
    };
  }
  if (budget.attacksMade === 0 && budget.actionUsed) {
    return {
      ok: false,
      error: `${who} has already used their action this turn, so they cannot take the Attack action.`,
      refused: "rules",
    };
  }
  return {
    ok: true,
    budget: withPactSwing(
      {
        ...budget,
        actionUsed: true,
        attacksMade: budget.attacksMade + 1,
      },
      options.pact === true,
    ),
  };
}

const withPactSwing = (budget: TurnBudget, pact: boolean): TurnBudget =>
  pact && budget.oncePerTurn.includes(THIRSTING) ? { ...budget, oncePerTurn: [...budget.oncePerTurn, PACT_SWING] } : budget;

// Said by the Hand's card too, through the reader's language (hand-core.ts).
export function thirstingRefusal(who: string): string {
  return `${who} has made the attacks of their Attack action. Thirsting Blade adds a second one with the pact weapon, after a first one with it, and none with anything else.`;
}

// An attack-roll spell cast through pc_attack: the whole action, never one
// swing of Extra Attack.
export function spendCastAttack(budget: TurnBudget, spell: string, who: string): SpendResult {
  const slowed = slowedProblem(budget, "action", `Casting ${spell}`, who);
  if (slowed) {
    return slowed;
  }
  if (budget.actionUsed) {
    const granted = spendGrantedAction(budget, `casting ${spell}`, who);
    if (granted && granted.ok) {
      return {
        ...granted,
        budget: {
          ...granted.budget,
          castThisAction: true,
          attacksMade: Math.max(granted.budget.attacksMade, granted.budget.attacksAllowed),
        },
      };
    }
    return heldActionRefusal(budget, `casting ${spell}`, who) ?? {
      ok: false,
      error: `${who} has already used their action this turn; casting ${spell} needs one. Extra Attack gives more weapon attacks, not a second casting.`,
      refused: "rules",
    };
  }
  return { ok: true, budget: { ...budget, actionUsed: true, castThisAction: true } };
}

// How many attacks are left, for the reminder the tool result carries.
export function attacksLeft(budget: TurnBudget): number {
  if (budget.castThisAction) {
    return 0;
  }
  return Math.max(0, swingsFor(budget, true) - budget.attacksMade);
}

// Swings the turn has already paid for and not yet made: the rest of an
// Attack action begun (Extra Attack), and Flurry of Blows strikes bought
// with ki. The turn's other parts (movement, a bonus action never begun) are
// the player's to leave unused; these are a declared action still under way.
export function paidSwingsLeft(budget: TurnBudget): number {
  const action = budget.attacksMade > 0 ? attacksLeft(budget) : 0;
  return action + Math.max(0, budget.flurryStrikes ?? 0);
}

// The turn's action and bonus action are both gone, with nothing bought
// still to come: no swing paid for and not made, no Action Surge or Haste
// action left. Slowed, the turn has an action or a bonus action, so either
// one spent is all of it. Movement is the board's (turn-spent.ts asks it).
export function actionsAllSpent(budget: TurnBudget): boolean {
  if (paidSwingsLeft(budget) > 0 || (budget.grantedActions ?? 0) > 0 || (budget.extraActions ?? 0) > 0) {
    return false;
  }
  if (oneActOnly(budget)) {
    return budget.actionUsed || budget.bonusUsed || budget.attacksMade > 0;
  }
  return budget.actionUsed && budget.bonusUsed;
}

// Once-per-turn riders (Sneak Attack). Returns null when already spent.
export function claimOncePerTurn(budget: TurnBudget, key: string): TurnBudget | null {
  if (budget.oncePerTurn.includes(key)) {
    return null;
  }
  return { ...budget, oncePerTurn: [...budget.oncePerTurn, key] };
}

// A one-line summary for the DM prompt's GAME STATE block, so the model can
// see what the acting character still has before it decides anything.
export function describeBudget(budget: TurnBudget): string {
  const parts: string[] = [];
  // Slow: "either an action or a bonus action, not both", and "it can't use
  // reactions" (SRD 5.1). The engine refused both (slowedProblem, the
  // reaction gate), and this line still offered them to the model.
  const acted = budget.actionUsed || budget.attacksMade > 0;
  if (budget.attacksMade > 0 && attacksLeft(budget) > 0) {
    parts.push(`${attacksLeft(budget)} attack${attacksLeft(budget) === 1 ? "" : "s"} left${pactSwingOnly(budget) ? " (with the pact weapon)" : ""}`);
  } else if (!budget.actionUsed && !(oneActOnly(budget) && budget.bonusUsed)) {
    parts.push("action");
  }
  if (!budget.bonusUsed && !(oneActOnly(budget) && acted)) {
    parts.push("bonus action");
  }
  if (!budget.reactionUsed && !budget.slowed) {
    parts.push("reaction");
  }
  if ((budget.grantedActions ?? 0) > 0) {
    parts.push("an additional action (Action Surge)");
  }
  if ((budget.flurryStrikes ?? 0) > 0) {
    parts.push(`${budget.flurryStrikes} Flurry of Blows strike${budget.flurryStrikes === 1 ? "" : "s"}`);
  }
  if ((budget.extraActions ?? 0) > 0) {
    parts.push("an extra action (Haste)");
  }
  if (!budget.interaction) {
    parts.push("free object interaction");
  }
  const dashes = dashCount(budget);
  if (dashes > 0) {
    parts.push(dashes === 1 ? "doubled movement (Dash)" : `movement of ${dashes + 1} times their speed (Dash taken ${dashes} times)`);
  }
  if (budget.disengaged) {
    parts.push("disengaged (provokes nothing)");
  }
  return parts.length ? `has ${parts.join(", ")} remaining` : "has nothing left to spend";
}
