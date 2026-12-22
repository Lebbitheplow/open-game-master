// What spending a limited-use feature costs of a turn in a fight.
//
// use_resource spent the use and applied the effect, and never looked at the
// turn: Second Wind left the bonus action free for an off-hand attack, and
// Action Surge bought nothing. The cost of each feature is on its definition
// (src/lib/srd/class-resources.ts ResourceDef.action); this module holds it
// against the live turn budget.
//
// The check comes first and the charge last: prepare() refuses before any
// die is rolled or any use is spent, and commit() writes the budget only once
// the spend has gone through, so a refusal costs nothing.
//
// This module must not import mutations.ts (which imports it).
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { withoutRageFirst } from "@/lib/dm/mt-srd-barbarian";
import { RAGING, type ResourceAction, sheetCounter } from "@/lib/srd/class-resources";
import { ACTION_SURGED, RAGE_ENTERED, spendAction, spendAttack } from "@/lib/dm/action-budget";
import { canAct } from "@/lib/dm/can-act";
import { heldTurnRefusal } from "@/lib/dm/held-turn";
import { readiedReleaseFor } from "@/lib/dm/readied-release";
import { EMBODIMENT_MARK, LEVELLED_SPELL, SURGE_MARK } from "@/lib/dm/cast-rules";
import {
  attacksAllowedFor,
  budgetFor,
  grantActionSurge,
  prepareReaction,
  storeBudget,
} from "@/lib/dm/turn-budget";
import { toolError, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { counterCost } from "@/lib/srd/counter-rules";

export type ResourceCharge =
  | ToolError
  | {
      // Writes the charge and returns what the tool result should say of it.
      commit: () => Record<string, unknown>;
      // A reaction taken as the hit that dropped the character lands, judged
      // as they stood before it (src/lib/dm/reaction-gate.ts, issue 233).
      beforeDrop?: boolean;
    };

const FREE: ResourceCharge = { commit: () => ({}) };

export function prepareResourceCharge(
  campaign: Campaign,
  sheet: CharacterSheet,
  resourceName: string,
  // What this particular use costs, for a counter whose options cost
  // different things (Channel Divinity's Turn Undead is an action).
  override?: ResourceAction,
): ResourceCharge {
  const found = sheetCounter(resourceName, sheet);
  const def = found && override ? { ...found, action: override } : found;
  const encounter = getActiveEncounter(campaign.id);
  // Out of a fight there is no turn to charge, and a feature whose uses cost
  // different things is left to the tool that resolves the use.
  if (!def?.action || !encounter || (encounter.kind ?? "fight") !== "fight") {
    return FREE;
  }
  // Asking for Wild Shape while shaped drops the form and spends no use
  // (src/lib/dm/resource-tools.ts); in a fight it is the bonus action the
  // SRD gives the early revert, which counterCost answers below.
  // The cost the Hand's card shows, from the same place (counter-rules.ts):
  // Combat Wild Shape (Circle of the Moon) makes the change a bonus action.
  const action = override ? def.action : counterCost(def, sheet);
  if (!action) {
    return FREE;
  }
  if (action === "reaction") {
    return prepareReaction(encounter, sheet, def.displayName);
  }
  const kind = action === "none" ? "free" : action;
  // Off their turn, a feature they readied: their reaction (readied-release.ts).
  const readied = kind === "action" ? readiedReleaseFor(sheet, encounter, "feature") : null;
  if (readied && "error" in readied) {
    return toolError(readied);
  }
  if (readied) {
    return { commit: () => readied.release() };
  }
  // Entering the rage is the one thing Feral Instinct's surprised first turn
  // allows (mt-srd-barbarian.ts).
  const entersRage = def.effect.kind === "condition" && def.effect.condition === RAGING;
  // A use made at 0 hit points answers its own moment there (Defy Death, on a
  // death save that has just succeeded: ResourceDef.atZeroHp). Its gate is
  // the record it answers (reaction-triggers.ts), not its holder being up:
  // in a fight the use was refused as "at 0 HP and cannot act", the one
  // place its trigger can happen.
  const downed = Boolean(def.atZeroHp) && sheet.currentHp <= 0 && !sheet.deathSaves?.dead;
  const able = downed ? null : canAct({ sheet: entersRage ? withoutRageFirst(sheet) : sheet, encounter, kind });
  if (able && !able.ok) {
    return toolError(able);
  }
  const heldOff = heldTurnRefusal(encounter, sheet);
  if (heldOff) {
    return heldOff;
  }
  if (def.id === "action_surge" || def.extraAction) {
    // SRD 5.1 fighter, Action Surge: "only once on the same turn", whatever
    // uses are left. Refused before the use is spent.
    const turn = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions));
    if (turn?.oncePerTurn.includes(ACTION_SURGED)) {
      return {
        error: `${sheet.name} has already used ${def.displayName} this turn, and it can be used only once on the same turn. The use is not spent; it is there on a later turn.`,
        refused: "rules",
      };
    }
    return {
      commit: () => {
        const granted = grantActionSurge(campaign.id, sheet);
        return granted ? { extraAction: granted } : {};
      },
    };
  }
  if (action === "none") {
    return FREE;
  }
  // Entering a rage marks the turn, so what answers "when you enter your
  // rage" (Call the Hunt) finds it on record (trigger-table.ts own_rage_entered).
  const raging = def.effect.kind === "condition" && def.effect.condition === RAGING;
  return turnPartCharge(campaign, encounter, sheet, def.displayName, action, { replacesAttack: def.replacesAttack, raging });
}

// The action or bonus action a use takes, held against the live budget and
// written on commit.
function turnPartCharge(
  campaign: Campaign,
  encounter: NonNullable<ReturnType<typeof getActiveEncounter>>,
  sheet: CharacterSheet,
  label: string,
  action: "action" | "bonus",
  options: { replacesAttack?: boolean; raging?: boolean } = {},
): ResourceCharge {
  const budget = budgetFor(
    encounter,
    sheet.id,
    attacksAllowedFor(sheet),
    conditionTurnShape(sheet.conditions),
  );
  if (!budget) {
    return FREE;
  }
  // One attack of the Attack action, not the whole action (Breath of the
  // Dragon): a monk with Extra Attack still has the other swing.
  const spent = options.replacesAttack && action === "action" ? spendAttack(budget, sheet.name) : spendAction(budget, action, label, sheet.name);
  if (!spent.ok) {
    return toolError(spent);
  }
  return {
    commit: () => {
      // Read again: the spend itself may have written to the encounter.
      const live = getActiveEncounter(campaign.id);
      if (live) {
        storeBudget(live, options.raging && !spent.budget.oncePerTurn.includes(RAGE_ENTERED) ? { ...spent.budget, oncePerTurn: [...spent.budget.oncePerTurn, RAGE_ENTERED] } : spent.budget);
      }
      return {
        cost: action === "bonus" ? "their bonus action" : "their action",
        ...(spent.note ? { costNote: spent.note } : {}),
      };
    },
  };
}

// What a workshop feature's action costs of the turn
// (src/lib/dm/feature-action-cast.ts): the gates a counter's use meets, for
// an action with no counter of its own. A reaction is use_reaction's to
// spend, which plays the action's trigger.
export function prepareActionCharge(campaign: Campaign, sheet: CharacterSheet, label: string, action: "action" | "bonus" | "none"): ResourceCharge {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || (encounter.kind ?? "fight") !== "fight") {
    return FREE;
  }
  const kind = action === "none" ? "free" : action;
  const readied = kind === "action" ? readiedReleaseFor(sheet, encounter, "feature") : null;
  if (readied && "error" in readied) {
    return toolError(readied);
  }
  if (readied) {
    return { commit: () => readied.release() };
  }
  const able = canAct({ sheet, encounter, kind });
  if (!able.ok) {
    return toolError(able);
  }
  const heldOff = heldTurnRefusal(encounter, sheet);
  if (heldOff) {
    return heldOff;
  }
  return action === "none" ? FREE : turnPartCharge(campaign, encounter, sheet, label, action);
}

// A use that moves the turn's next spell to the bonus action (issue 233):
// Embodiment of the Law's enchantment, the genre classes' cantrip after a
// levelled spell. Checked before the use is spent; the mark is written once
// it is, and the cast guard spends it (cast-rules.ts bonusCastOf).
export function castMarkCharge(
  campaign: Campaign,
  sheet: CharacterSheet,
  defId: string | undefined,
): ToolError | { apply: () => ToolResult } | null {
  const surge = defId ? SURGE_COUNTERS.has(defId) : false;
  const mark = defId === "sub_embodiment_of_the_law" ? EMBODIMENT_MARK : surge ? SURGE_MARK : null;
  if (!mark) {
    return null;
  }
  const encounter = getActiveEncounter(campaign.id);
  // The turn's budget as every door reads it: a turn nothing has been done
  // in yet has no stored budget, and the raw read refused Embodiment of the
  // Law as the first thing of the cleric's own turn.
  const budget = encounter && (encounter.kind ?? "fight") === "fight" ? budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions)) : null;
  if (!budget || budget.ownerId !== sheet.id) {
    return { error: `${sheet.name} uses this on their own turn in a fight, as the spell it changes is cast. Nothing was spent.`, refused: "rules" };
  }
  if (surge && !budget.oncePerTurn.includes(LEVELLED_SPELL)) {
    return { error: `This casts a cantrip as a bonus action after a levelled spell, and ${sheet.name} has cast none this turn. Nothing was spent.`, refused: "rules" };
  }
  return {
    apply: () => {
      const live = getActiveEncounter(campaign.id);
      const now = live ? budgetFor(live, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions)) : null;
      if (live && now && now.ownerId === sheet.id && !now.oncePerTurn.includes(mark)) {
        storeBudget(live, { ...now, oncePerTurn: [...now.oncePerTurn, mark] });
      }
      return {
        next: mark === SURGE_MARK
          ? "The next cantrip of one action they cast this turn takes the bonus action."
          : "The next enchantment spell of 1st level or higher of one action they cast this turn takes the bonus action.",
      };
    },
  };
}

const SURGE_COUNTERS = new Set(["steampunk_surge_casting", "cyberpunk_surge_momentum", "post_apocalyptic_surge_of_change", "horror_the_rite_remembers"]);
