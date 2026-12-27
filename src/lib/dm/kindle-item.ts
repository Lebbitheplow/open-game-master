// A blade that burns only when told to. SRD 5.1, Flame Tongue: "You can use a
// bonus action to speak this magic sword's command word, causing flames to
// erupt from the blade ... While the sword is ablaze, it deals an extra 2d6
// fire damage to any target it hits. The flames last until you use a bonus
// action to speak the command word again or until you drop or sheathe the
// sword." use_item lights it and puts it out; the row keeps `ablaze`, which
// the attack engine asks for (src/lib/srd/magic-gear.ts burningRiders) and
// patchSheet takes off once the sword is out of the hand.
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { spendAction } from "@/lib/dm/action-budget";
import { canAct } from "@/lib/dm/can-act";
import { commandWordProblem } from "@/lib/dm/command-word";
import { heldTurnRefusal } from "@/lib/dm/held-turn";
import { writeCharges } from "@/lib/dm/item-charges";
import { toolError, type ToolResult } from "@/lib/dm/tool-errors";
import { attacksAllowedFor, budgetFor, storeBudget } from "@/lib/dm/turn-budget";
import { silenceAround } from "@/lib/dm/zone-rules";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { itemBarrier } from "@/lib/srd/item-barrier";
import { withoutFlames } from "@/lib/srd/magic-gear";

export function kindleUse(campaign: Campaign, turnId: string, sheet: CharacterSheet, item: EquipmentItem, dryRun: boolean): ToolResult {
  if (sheet.deathSaves?.dead || sheet.currentHp <= 0) {
    return { error: `${sheet.name} is ${sheet.deathSaves?.dead ? "dead" : "unconscious at 0 hit points"} and cannot use ${item.name}.`, refused: "rules" };
  }
  const barrier = itemBarrier(sheet, item) ?? commandWordProblem(sheet, item, silenceAround(campaign.id, sheet.id));
  if (barrier) {
    return { error: barrier, refused: "rules" };
  }
  const encounter = getActiveEncounter(campaign.id);
  let budget: ReturnType<typeof budgetFor> = null;
  if (encounter) {
    const able = canAct({ sheet, encounter, kind: "bonus" });
    if (!able.ok) {
      return toolError(able);
    }
    const heldOff = heldTurnRefusal(encounter, sheet);
    if (heldOff) {
      return heldOff;
    }
    budget = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions));
    if (budget) {
      const spent = spendAction(budget, "bonus", `speaking ${item.name}'s command word`, sheet.name);
      if (!spent.ok) {
        return toolError(spent);
      }
      budget = spent.budget;
    }
  }
  if (dryRun) {
    return { ok: true, dryRun: true, used: item.name };
  }
  if (encounter && budget) {
    storeBudget(encounter, budget);
  }
  const lit = !item.ablaze;
  const after: EquipmentItem = lit ? { ...item, ablaze: true } : withoutFlames(item);
  writeCharges(campaign.id, sheet, sheet.equipment.map((row) => (row === item ? after : row)), "use_item", `${item.name}: ${lit ? "ablaze" : "put out"}`, turnId);
  return {
    ok: true,
    used: item.name,
    ablaze: lit,
    note: lit
      ? `${sheet.name} speaks the command word and ${item.name} bursts into flame: pc_attack adds its fire to every hit from now on. It sheds bright light for 40 feet and dim light for 40 more, and burns until it is put out the same way, dropped or put away.`
      : `${sheet.name} speaks the command word and ${item.name}'s flames go out.`,
  };
}
