import type { ActionStep, FeatureAction } from "../srd/feature-actions.ts";

// A workshop feature's action (src/lib/srd/feature-actions.ts) as one line of
// words, for the formats that keep an entry's rules as text (5etools'
// entries, Homebrewery's Markdown): what it takes, how far, whom, and each
// step in order. A reader at another table runs it from these words; the
// numbers are the action's own. Pure.

const ABILITY: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma", spell: "spellcasting ability" };

const ACTIVATION: Record<FeatureAction["activation"], string> = { action: "an action", bonus: "a bonus action", reaction: "a reaction", minute: "1 minute", hour: "1 hour", special: "a special action" };

function costWords(action: FeatureAction): string {
  switch (action.cost.kind) {
    case "use":
      return "spends one use";
    case "slot":
      return `spends a level ${action.cost.level} spell slot or higher`;
    case "points":
      return `spends ${action.cost.amount} ${action.cost.resource}`;
    default:
      return "";
  }
}

function rangeWords(action: FeatureAction): string {
  if (action.range.kind === "feet") return `range ${action.range.feet} feet`;
  return action.range.kind === "touch" ? "touch" : "self";
}

function targetWords(action: FeatureAction): string {
  const target = action.target;
  switch (target.kind) {
    case "creature":
      return target.count === 1 ? "one creature" : `up to ${target.count} creatures`;
    case "area":
      return `each creature in a ${target.feet}-foot ${target.shape}`;
    case "point":
      return "a point in range";
    default:
      return "the user";
  }
}

const plus = (ability: string | undefined) => (ability ? ` + ${ability === "spell" ? "spellcasting" : ABILITY[ability] ?? ability} modifier` : "");

function stepWords(step: ActionStep): string {
  switch (step.kind) {
    case "attack":
      return `${step.reach} ${step.style === "spell" ? "spell" : "weapon"} attack${step.wielded ? " with the weapon in hand" : ""} (${ABILITY[step.ability] ?? step.ability})`;
    case "save":
      return `${ABILITY[step.ability]} saving throw against ${"fixed" in step.dc ? `DC ${step.dc.fixed}` : `8 + proficiency + ${ABILITY[step.dc.from] ?? step.dc.from} modifier`}${step.onSuccess === "half" ? ", half on a success" : ", nothing on a success"}`;
    case "damage":
      return `${step.dice}${plus(step.addAbility)} ${step.type} damage${step.perSlot ? ` (+${step.perSlot} per slot level above)` : ""}`;
    case "heal":
      return `regains ${step.dice}${plus(step.addAbility)} hit points${step.perSlot ? ` (+${step.perSlot} per slot level above)` : ""}`;
    case "temp_hp":
      return `gains ${step.dice} temporary hit points`;
    case "condition":
      return `${step.condition} for ${step.rounds} round${step.rounds === 1 ? "" : "s"}${step.saveEnds ? " (a save at the end of each turn ends it)" : ""}`;
    case "end_condition":
      return `ends ${step.conditions.join(", ")}`;
    case "move":
      return `${step.direction === "push" ? "pushed" : "pulled"} ${step.feet} feet`;
    case "summon":
      return `summons ${step.count} ${step.creature} for ${step.rounds} rounds`;
  }
}

export function actionLine(action: FeatureAction): string {
  const how = [ACTIVATION[action.activation] ?? "an action", costWords(action), rangeWords(action), targetWords(action)].filter(Boolean).join("; ");
  const trigger = action.activation === "reaction" && action.trigger ? ` Trigger: ${action.trigger.replace(/_/g, " ")}.` : "";
  return `${action.name} (${how}).${trigger} ${action.steps.map(stepWords).join("; ")}.`.replace(/\s+/g, " ").trim();
}
