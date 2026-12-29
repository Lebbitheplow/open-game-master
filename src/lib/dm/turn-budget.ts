// The stored side of the action economy: the live budget of the combatant
// at the initiative pointer, read from and written to the encounter row.
// The arithmetic is src/lib/dm/action-budget.ts; this module is only the
// plumbing, kept apart from action-tools.ts so that anything may import it
// (resource-tools grants Action Surge through here) without pulling in the
// handlers.

import { awakenedArmsAttacks } from "@/lib/dm/mt-mr-turn";
import { endShadowInvisibility } from "@/lib/dm/one-with-shadows";
import { thirstingBladeAttacks } from "@/lib/srd/pact-weapon";
import { getActiveEncounter, orderEntryId, saveEncounter, type Encounter } from "@/lib/db/encounters";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { publishPersisted } from "@/lib/events";
import { lostToFormRefusal, reactingSheet, reactionRefusal } from "@/lib/dm/reaction-gate";
import { reactionTimingOf, type ReactionTiming } from "@/lib/dm/reaction-kinds";
import {
  actionsSpent,
  budgetApplies,
  freshBudget,
  grantAction,
  paidSwingsLeft,
  releaseHeldAction,
  THIRSTING,
  type StruckSwing,
  type TurnBudget,
} from "@/lib/dm/action-budget";
import { conditionExtraAttacks, conditionTurnShape, type TurnShape } from "@/lib/srd/condition-effects";
import { combatRiders } from "@/lib/srd/feature-effects";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { summonAttacksPerTurn } from "@/lib/dm/summon-rules";
import { findBeastForm } from "@/lib/srd/beast-forms";
import { formSees } from "@/lib/srd/form-sees";
import type { ToolError, ToolResult } from "@/lib/dm/tool-errors";
import { beginHeldTurnOf, releasesReadiedOffTurn, turnHeldForEnemies } from "@/lib/dm/held-turn";
import { getSheetById } from "@/lib/db/sheets";
import { turnExtraAttacks } from "@/lib/dm/turn-extra-attacks-logic";
import { earnedBonusSwing } from "@/lib/dm/attack-rules";
import { MARTIAL_ARTS_READY } from "@/lib/dm/pc-attack-options";
import { canAct } from "@/lib/dm/can-act";
import { acBreakdownFor } from "@/lib/srd";

// The combatant the initiative pointer is currently on, or null out of
// combat and while initiative is still being rolled.
export function currentCombatantId(encounter: Encounter | null): string | null {
  if (!encounter || !encounter.orderReady) {
    return null;
  }
  const entry = encounter.order[encounter.turnIndex];
  if (!entry) {
    return null;
  }
  return orderEntryId(entry);
}

// The live budget for a combatant, created on first use of their turn.
// Returns null when they are not the one acting: off their own turn a
// character has a reaction and nothing else, which src/lib/dm/can-act.ts
// enforces before anybody asks for a budget.
export function budgetFor(
  encounter: Encounter | null,
  ownerId: string,
  attacksAllowed: number,
  // What the owner's conditions make of the turn (conditionTurnShape):
  // Haste's extra action and Slow's limits, or a bare count of extra actions.
  shape: number | TurnShape = 0,
): TurnBudget | null {
  if (!encounter || currentCombatantId(encounter) !== ownerId) {
    return null;
  }
  // A turn held while an enemy before it is still to act has not begun: no
  // budget, so what the character does then is a reaction (a readied
  // release, Giant Killer), and their turn's own actions are refused
  // (held-turn.ts heldTurnRefusal).
  const owner = getSheetById(ownerId);
  if (turnHeldForEnemies(encounter, ownerId) || (owner && releasesReadiedOffTurn(encounter, owner))) {
    return null;
  }
  // A character acting on a turn held for the enemies before it: their turn
  // has begun (src/lib/dm/held-turn.ts), before what they do lays anything
  // that lasts until the start of their next one (a Dodge).
  beginHeldTurnOf(encounter, ownerId);
  const { extraActions, slowed, either, actionHeld } = typeof shape === "number" ? { extraActions: shape, slowed: false, either: false, actionHeld: false } : shape;
  // Slow: one attack a turn, whatever Extra Attack would give. A ranger's
  // archetype adds attacks on the turn's own record (Dread Ambusher, Stalker's
  // Flurry, Distant Strike: turn-extra-attacks-logic.ts); every door that
  // counts a turn's attacks asks this budget, so they are added here once.
  const record = budgetApplies(encounter.turnBudget, ownerId, encounter.round) ? encounter.turnBudget : null;
  const allowed = slowed ? 1 : attacksAllowed + (owner ? turnExtraAttacks(owner, record, encounter.round) : 0);
  if (budgetApplies(encounter.turnBudget, ownerId, encounter.round)) {
    // A casting that held this turn's action has ended (its concentration
    // broke, or was let go): the action was never spent on anything else, so
    // it is the caster's again. Only a caller that read the conditions knows.
    const held = typeof shape !== "number" && !actionHeld ? releaseHeldAction(encounter.turnBudget) : encounter.turnBudget;
    // Haste landing mid-turn gives its action on this turn; one already
    // given is not given again, and one spent stays spent. (A budget stored
    // before the count was kept was seeded with it if it carries the field.)
    const given = held.hasteGranted ?? (held.extraActions !== undefined ? extraActions : 0);
    const gained = Math.max(0, extraActions - given);
    // Read afresh when the caller knows: strife that eased, or an add-on
    // switched off, in the middle of a turn holds the rest of it no longer.
    const { either: strained, ...kept } = held;
    return withThirsting(owner, {
      ...kept,
      // attacksAllowed can change mid-turn (a level-up, a lead correction);
      // the higher of the two is the fair reading, unless Slow caps it.
      attacksAllowed: slowed ? 1 : Math.max(held.attacksAllowed, allowed),
      ...(gained ? { extraActions: (held.extraActions ?? 0) + gained, hasteGranted: extraActions } : {}),
      ...(slowed ? { slowed: true } : {}),
      ...((typeof shape === "number" ? strained : either) ? { either: true } : {}),
    });
  }
  return withThirsting(owner, freshBudget({ ownerId, round: encounter.round, attacksAllowed: allowed, extraActions, slowed, either, actionHeld }));
}

// The mark of a turn whose second attack is Thirsting Blade's, so every door
// that spends an attack holds it to the pact weapon (action-budget.ts
// swingsFor). It stays for the turn: the pact weapon put away does not turn
// the attack into one for another weapon.
function withThirsting(owner: CharacterSheet | null, budget: TurnBudget): TurnBudget {
  if (!owner || owner.wildShape || budget.oncePerTurn.includes(THIRSTING)) {
    return budget;
  }
  return thirstingBladeAttacks(owner) > combatRiders(owner).extraAttacks ? { ...budget, oncePerTurn: [...budget.oncePerTurn, THIRSTING] } : budget;
}

// One more attack in the Attack action the owner is now taking (Unleash
// Incarnation: "make one extra melee attack ... when you take the Attack
// action"). Refused before that action has begun (no attack of it made), once
// a spell took the action, or with one already added to this same action; a
// second Attack action (Action Surge) may take one again. Every feature that
// adds an attack to the Attack action goes through here, so the turn's count
// and the refusal stay one rule.
export function grantActionAttack(budget: TurnBudget | null, who: string, label: string): { error: string; refused: "rules" } | { budget: TurnBudget } {
  if (!budget || budget.attacksMade <= 0 || budget.castThisAction) {
    return { error: `${label} adds an attack to the Attack action, and ${who} has not taken it this turn: pc_attack first. Nothing was spent.`, refused: "rules" };
  }
  const key = `${ACTION_ATTACK_ADDED}${actionsSpent(budget)}`;
  if (budget.oncePerTurn.includes(key)) {
    return { error: `${label} has added its attack to this Attack action already. Nothing was spent.`, refused: "rules" };
  }
  return { budget: { ...budget, attacksAllowed: budget.attacksAllowed + 1, oncePerTurn: [...budget.oncePerTurn, key] } };
}
const ACTION_ATTACK_ADDED = "action attack added:";

export function storeBudget(encounter: Encounter, budget: TurnBudget) {
  encounter.turnBudget = budget;
  saveEncounter(encounter);
  publishTurnCount(encounter.campaignId);
}

// An attack this turn rolled, kept on the turn's budget beside what it spent
// (action-budget.ts TurnBudget.struck). Nothing when the budget is not this
// owner's turn: an attack off their turn spends no budget either.
export function noteSwing(campaignId: string, ownerId: string, result: ToolResult) {
  const encounter = getActiveEncounter(campaignId);
  const budget = encounter?.turnBudget ?? null;
  if (!encounter || !budgetApplies(budget, ownerId, encounter.round)) {
    return;
  }
  if (typeof result.target !== "string" || typeof result.hit !== "boolean") {
    return;
  }
  const swing: StruckSwing = {
    target: result.target,
    hit: result.hit,
    ...(typeof result.damage === "number" ? { damage: result.damage } : {}),
  };
  encounter.turnBudget = { ...budget, struck: [...(budget.struck ?? []), swing] };
  saveEncounter(encounter);
}

// The pips on the board and in the Hand read the count from the encounter
// projection, which a client pulls again on a roll or on this event: a spend
// that rolls nothing (a bonus-action buff, a feature, a Dash) is pushed here,
// or the table sees it only at the next roll. enemy-damage.ts's
// publishEncounter sends the same, but importing it would close a cycle
// (it imports mutations.ts, which imports this module).
function publishTurnCount(campaignId: string) {
  publishPersisted(campaignId, "encounter_updated", { encounter: activePublicEncounter(campaignId) });
}

// A character's reaction is spent until the start of their next turn. It
// lives in reactionsUsed, not in the turn budget, because it is mostly spent
// on somebody else's turn.
export function markReactionUsed(encounter: Encounter, characterId: string) {
  encounter.reactionsUsed = [...encounter.reactionsUsed, characterId];
  saveEncounter(encounter);
  // A reaction ends One with Shadows' invisibility (one-with-shadows.ts).
  endShadowInvisibility(encounter.campaignId, characterId, "takes a reaction");
  publishTurnCount(encounter.campaignId);
}

// A reaction as the cost of a feature, checked first and written last so a
// refusal costs nothing (the resource-turn.ts pattern). Who may react is
// asked as use_reaction asks it (src/lib/dm/reaction-gate.ts), with the
// feature's own timing (src/lib/dm/reaction-kinds.ts). `beforeDrop` says the
// character was judged as they stood before the hit that dropped them, which
// is what lets a use at 0 hit points through (issue 233).
export function prepareReaction(
  encounter: Encounter,
  sheet: CharacterSheet,
  label: string,
  timing: ReactionTiming = reactionTimingOf(label),
): ToolError | { commit: () => ToolResult; beforeDrop: boolean } {
  const refused = lostToFormRefusal(sheet, label) ?? reactionRefusal(encounter.campaignId, sheet, encounter, label, timing);
  if (refused) {
    return refused;
  }
  const { beforeDrop } = reactingSheet(encounter.campaignId, sheet, timing);
  if (encounter.reactionsUsed.includes(sheet.id)) {
    return { error: `${sheet.name} has already used their reaction; it comes back at the start of their next turn. ${label} does not happen.`, refused: "rules" };
  }
  return {
    beforeDrop,
    commit: () => {
      const live = getActiveEncounter(encounter.campaignId);
      if (live && !live.reactionsUsed.includes(sheet.id)) {
        markReactionUsed(live, sheet.id);
      }
      return { cost: "their reaction" };
    },
  };
}

// Attacks the Attack action grants this character: 1 plus Extra Attack.
export function attacksAllowedFor(sheet: CharacterSheet): number {
  // A summoned creature's Attack action is its Multiattack (summon-rules.ts).
  const summoned = summonAttacksPerTurn(sheet);
  if (summoned !== null) {
    return summoned;
  }
  // A beast form attacks as its Multiattack lets it; a Polymorph's beast
  // has no Extra Attack of the character's (form-sees.ts).
  // The record carries the form's Multiattack; one written before it did
  // reads the table's form of that name.
  const shaped = sheet.wildShape ? (sheet.wildShape.attacksPerTurn ?? findBeastForm(sheet.wildShape.form)?.attacksPerTurn ?? 1) : null;
  // Thirsting Blade's second pact weapon attack (pact-weapon.ts); Extra
  // Attack features do not add together.
  const seen = formSees(sheet);
  // A condition's extra attack (Invincible Conqueror) comes on top, and
  // Awakened Astral Self's extra Arms attack rides the Attack action (mt-mr-turn.ts).
  const own = 1 + Math.max(combatRiders(seen).extraAttacks, thirstingBladeAttacks(seen)) + conditionExtraAttacks(sheet.conditions ?? []) + awakenedArmsAttacks(seen);
  return shaped !== null ? Math.max(shaped, own) : own;
}

// Action Surge: one additional action on the turn it is used. Called by
// use_resource once the use is spent. Returns a line for the tool result, or
// null when there is no turn to add it to (out of combat, or not the
// fighter's own turn), in which case the surge is narration only.
export function grantActionSurge(campaignId: string, sheet: CharacterSheet): string | null {
  const encounter = getActiveEncounter(campaignId);
  const budget = budgetFor(
    encounter,
    sheet.id,
    attacksAllowedFor(sheet),
    conditionTurnShape(sheet.conditions),
  );
  if (!encounter || !budget) {
    return null;
  }
  storeBudget(encounter, grantAction(budget));
  return `${sheet.name} has one additional action this turn: a second Attack action with every attack it holds, or any other action. The server tracks it.`;
}

// What the character's live turn still owes them, which a narration that
// tells the turn over does not take away (narration-guard.ts, the attack's
// endTurn in encounter-tools.ts): the swings it has paid for and not made,
// and the bonus-action swing its Attack action earned (attack-rules.ts
// earnedBonusSwing). Nothing when it is not their turn or they cannot act.
export function turnStillOwes(campaignId: string, characterId: string): { swings: number; bonusSwing: string | null } {
  const encounter = getActiveEncounter(campaignId);
  const budget = encounter?.turnBudget ?? null;
  const sheet = getSheetById(characterId);
  if (!encounter || !sheet || !budgetApplies(budget, characterId, encounter.round)) {
    return { swings: 0, bonusSwing: null };
  }
  // A hero dropped or stunned mid-turn makes no more of it ("An
  // incapacitated creature can't take actions or reactions"): the second
  // swing of Extra Attack held the turn open for an unconscious fighter.
  if (!canAct({ sheet, encounter, kind: "action" }).ok) {
    return { swings: 0, bonusSwing: null };
  }
  const bonusSwing = canAct({ sheet, encounter, kind: "bonus" }).ok
    ? earnedBonusSwing({
        who: sheet.name,
        budget,
        equipment: sheet.equipment,
        feats: sheet.feats,
        campaignId,
        shieldName: acBreakdownFor(sheet).shieldName,
        martialArtsReady: budget.oncePerTurn.includes(MARTIAL_ARTS_READY),
      })
    : null;
  return { swings: paidSwingsLeft(budget), bonusSwing };
}

