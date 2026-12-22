import type { ActionStep, ActionTarget, FeatureAction } from "../srd/feature-actions.ts";
import { activity, damagePart, saveActivity, type Activation } from "./foundry-common-logic.ts";

// A workshop feature's actions (src/lib/srd/feature-actions.ts) as Foundry
// dnd5e activities, the system's own unit for "a thing this item does": the
// attack, the save, the damage, the healing, with its activation, range,
// target and what it spends. One action is one activity; the engine steps
// the activity has no field for (a condition, a push, a summoning, ending a
// condition) are named in `lost` and stay in the entry's text. Pure.

type Json = Record<string, unknown>;

const ACTIVATION: Record<FeatureAction["activation"], string> = { action: "action", bonus: "bonus", reaction: "reaction", minute: "minute", hour: "hour", special: "special" };

// The system's template shapes by OGM's area shapes.
const TEMPLATE: Record<string, string> = { sphere: "sphere", cube: "cube", cone: "cone", line: "line", cylinder: "cylinder" };

const abilityMod = (ability: string | undefined) => (ability && ability !== "spell" ? `@abilities.${ability}.mod` : ability === "spell" ? "@mod" : "");

function partOf(step: Extract<ActionStep, { kind: "damage" | "heal" | "temp_hp" }>, type: string): Json {
  const part = damagePart(step.dice, type);
  const add = "addAbility" in step ? abilityMod(step.addAbility) : "";
  const scaled = "perSlot" in step && step.perSlot ? { scaling: { mode: "whole", number: null, formula: step.perSlot } } : {};
  return { ...part, ...(add ? { bonus: add } : {}), ...scaled };
}

function rangeOf(action: FeatureAction): Json {
  switch (action.range.kind) {
    case "feet":
      return { value: String(action.range.feet), units: "ft", special: "", override: true };
    case "touch":
      return { units: "touch", special: "", override: true };
    default:
      return { units: "self", special: "", override: true };
  }
}

function targetOf(target: ActionTarget): Json {
  const template = { count: "", contiguous: false, type: "", size: "", width: "", height: "", units: "ft" };
  switch (target.kind) {
    case "creature":
      return { template, affects: { count: String(target.count), type: "creature", choice: false, special: "" }, prompt: true, override: true };
    case "area":
      return { template: { ...template, count: "1", type: TEMPLATE[target.shape] ?? "", size: String(target.feet) }, affects: { count: "", type: "creature", choice: false, special: "" }, prompt: true, override: true };
    case "self":
      return { template, affects: { count: "", type: "self", choice: false, special: "" }, prompt: false, override: true };
    default:
      return { template, affects: { count: "", type: "space", choice: false, special: "" }, prompt: true, override: true };
  }
}

// What one action spends: a use of its feature (an item's charge), or, for
// costs only a character sheet keeps, nothing, said in `lost`.
function consumptionOf(action: FeatureAction, hasUses: boolean, lost: string[]): Json {
  const none = { targets: [], scaling: { allowed: false, max: "" }, spellSlot: false };
  switch (action.cost.kind) {
    case "use":
      if (hasUses) return { ...none, targets: [{ type: "itemUses", value: "1", target: "", scaling: { mode: "", formula: "" } }] };
      return none;
    case "slot":
      lost.push(`${action.name} spends a spell slot of level ${action.cost.level} or higher: Foundry spends slots from spells, so it is in the text.`);
      return none;
    case "points":
      lost.push(`${action.name} spends ${action.cost.amount} ${action.cost.resource}: Foundry counts that on the character, so it is in the text.`);
      return none;
    default:
      return none;
  }
}

function stepWords(action: FeatureAction, step: ActionStep): string | null {
  switch (step.kind) {
    case "condition":
      return `${action.name} leaves the ${step.condition} condition for ${step.rounds} round${step.rounds === 1 ? "" : "s"}${step.saveEnds ? ", a save ending it" : ""}: Foundry applies it from an effect, which is not written.`;
    case "end_condition":
      return `${action.name} ends ${step.conditions.join(", ")}: in its text only.`;
    case "move":
      return `${action.name} ${step.direction === "push" ? "pushes" : "pulls"} the target ${step.feet} feet: in its text only.`;
    case "summon":
      return `${action.name} summons ${step.count} ${step.creature} for ${step.rounds} rounds: Foundry's summon needs the creature in the world, so it is in the text.`;
    default:
      return null;
  }
}

// The actions an entry's data holds (feature-action-data.ts entryActions
// keeps them under `actions` on a feat and an item), as saved: the save door
// already checked them.
export function actionsOf(data: Record<string, unknown>): FeatureAction[] {
  return Array.isArray(data.actions) ? (data.actions as FeatureAction[]).filter((action) => action && typeof action === "object" && Array.isArray(action.steps)) : [];
}

export function actionActivities(owner: string, actions: readonly FeatureAction[], hasUses: boolean, lost: string[]): Json[] {
  return actions.map((action, index) => {
    const seed = `${owner}|action|${index}|${action.name}`;
    const activation: Activation = {
      type: ACTIVATION[action.activation] ?? "action",
      value: action.activation === "special" ? null : 1,
      ...(action.activation === "reaction" && action.trigger ? { condition: action.trigger.replace(/_/g, " ") } : {}),
    };
    const shared = { name: action.name, consumption: consumptionOf(action, hasUses, lost), range: rangeOf(action), target: targetOf(action.target) };
    for (const step of action.steps) {
      const words = stepWords(action, step);
      if (words) lost.push(words);
    }
    const damage = action.steps.filter((step): step is Extract<ActionStep, { kind: "damage" }> => step.kind === "damage").map((step) => partOf(step, step.type));
    const attack = action.steps.find((step): step is Extract<ActionStep, { kind: "attack" }> => step.kind === "attack");
    const save = action.steps.find((step): step is Extract<ActionStep, { kind: "save" }> => step.kind === "save");
    const heal = action.steps.find((step): step is Extract<ActionStep, { kind: "heal" | "temp_hp" }> => step.kind === "heal" || step.kind === "temp_hp");
    if (attack) {
      if (save) lost.push(`${action.name} also forces a save after the hit: Foundry rolls one activity, so the save is in the text.`);
      if (attack.wielded) lost.push(`${action.name} is made with the weapon in hand, at its own roll: Foundry rolls it from this item's numbers.`);
      return activity(seed, "attack", activation, {
        ...shared,
        attack: { ability: attack.ability === "spell" ? "spellcasting" : attack.ability, bonus: "", critical: { threshold: null }, flat: false, type: { value: attack.reach, classification: attack.style === "spell" ? "spell" : "weapon" } },
        damage: { critical: { bonus: "" }, includeBase: false, parts: damage },
      });
    }
    if (save) {
      const made = saveActivity(seed, activation, { ability: save.ability, dc: "fixed" in save.dc ? save.dc.fixed : null, damage: [], half: save.onSuccess === "half" });
      const dc = "fixed" in save.dc ? { calculation: "", formula: String(save.dc.fixed) } : { calculation: save.dc.from === "spell" ? "spellcasting" : save.dc.from, formula: "" };
      return { ...made, ...shared, save: { ability: [save.ability], dc }, damage: { onSave: save.onSuccess === "half" ? "half" : "none", parts: damage } };
    }
    if (heal) {
      return activity(seed, "heal", activation, { ...shared, healing: { ...partOf(heal, "healing"), types: [heal.kind === "temp_hp" ? "temphp" : "healing"] } });
    }
    if (damage.length) {
      return activity(seed, "damage", activation, { ...shared, damage: { critical: { allow: false, bonus: "" }, parts: damage } });
    }
    return activity(seed, "utility", activation, { ...shared, roll: { formula: "", name: "", prompt: false, visible: false } });
  });
}
