// The door a model finds a workshop feature's actions by (src/lib/srd/
// feature-actions.ts), costing the prompt nothing: use_resource sent with an
// action's name, or with the feature whose uses its actions spend, is sent to
// the spell tool that plays it, in its own words. A companion's and an NPC
// sheet's actions are the storyteller's to play the same way.
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolError } from "@/lib/dm/tool-errors";
import { heldFeatureActions, type HeldAction } from "@/lib/srd/workshop-actions";
import { actionMech } from "@/lib/srd/feature-actions";
import { actionPrice } from "@/lib/srd/action-cost";
import { sheetCounter } from "@/lib/srd/class-resources";
import { textKey } from "@/lib/language/text-logic";

// The call that plays an action, in words a model can follow.
export function actionCallWords(held: HeldAction): string {
  const { action } = held;
  if (action.activation === "reaction") return `use_reaction with feature "${action.name}" when its trigger comes`;
  const mech = actionMech(action);
  switch (mech.resolution) {
    case "attack":
      return `pc_attack with spell "${action.name}" and the target's targetEnemyId`;
    case "heal":
      return `heal with spell "${action.name}", the healed characterId and casterId`;
    case "save":
    case "auto":
      return mech.area ? `aoe_damage with casterCharacterId and spell "${action.name}"` : `cast_at_enemy with spell "${action.name}" and targetEnemyId`;
    default:
      return `cast_buff with spell "${action.name}"`;
  }
}

export function actionDoorRefusal(sheet: CharacterSheet, resourceName: string): ToolError | null {
  const held = heldFeatureActions(sheet);
  if (!held.length) return null;
  const key = textKey(resourceName);
  const named = held.filter((entry) => textKey(entry.action.name) === key);
  const counter = named.length ? null : sheetCounter(resourceName, sheet);
  const spending = named.length
    ? named
    : held.filter((entry) => {
        const price = actionPrice(sheet, entry);
        return "kind" in price && price.kind === "counter" && entry.action.cost.kind === "use" && (price.id === counter?.id || textKey(entry.source) === key);
      });
  if (!spending.length) return null;
  const calls = spending.map((entry) => `${entry.action.name}: ${actionCallWords(entry)}`).join("; ");
  return {
    error: `${named.length ? `${named[0].action.name} is an action of ${named[0].source}` : `${resourceName}'s uses are spent by its actions`}, played through the spell tools with its own cost and numbers. ${calls}. Nothing was spent.`,
    retry: true,
  };
}
