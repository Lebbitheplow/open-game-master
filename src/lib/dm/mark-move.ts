// Hunter's Mark and Hex cast again at a new creature once the marked one has
// fallen. SRD 5.1: "If the target drops to 0 hit points before this spell ends,
// you can use a bonus action on a subsequent turn of yours to mark a new
// creature"; Hex the same. An attack moves the mark by itself (attack-marks.ts
// planMarks); the spell's card, aimed at a new creature, paid for a whole new
// casting and its slot.

import { getActiveEncounter, listEnemies, type Encounter } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { budgetApplies, spendAction } from "@/lib/dm/action-budget";
import { MARK_FELL, quarryOf, writeMarks } from "@/lib/dm/attack-marks";
import { isIncapacitated, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { isDefeated } from "@/lib/dm/knockout";
import { getFoe } from "@/lib/dm/sheet-foe";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { attacksAllowedFor, budgetFor, currentCombatantId, storeBudget } from "@/lib/dm/turn-budget";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { conditionMarksCreature } from "@/lib/srd/condition-effect-queries";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { textKey } from "@/lib/language/text-logic";

type Movable = { spell: string; condition: string; fallen: string };

// The marks this character may move now: still concentrated on, on their own
// turn, on a creature that fell on an earlier one.
function movableMarks(encounter: Encounter, sheet: CharacterSheet): Movable[] {
  const spell = sheet.concentratingOn;
  if (!spell || currentCombatantId(encounter) !== sheet.id || isIncapacitated(sheet.conditions)) {
    return [];
  }
  const turn = budgetApplies(encounter.turnBudget, sheet.id, encounter.round) ? encounter.turnBudget.oncePerTurn : [];
  const meta = sheet.conditionMeta as ConditionMetaMap;
  const enemies = listEnemies(encounter.id);
  return sheet.conditions.filter(conditionMarksCreature).flatMap((condition) => {
    const quarry = textKey(meta[condition]?.spell ?? "") === textKey(spell) ? quarryOf(condition, meta, enemies) : null;
    const foe = quarry ? getFoe(quarry) : null;
    if (!quarry || (foe && !isDefeated(foe)) || turn.includes(`${MARK_FELL}${quarry}`)) {
      return [];
    }
    return [{ spell, condition, fallen: foe?.displayName ?? "the marked creature" }];
  });
}

// The spells whose card moves a mark now, for the Hand (HandBoardFacts.markMoves).
export function markMovesFor(campaignId: string, sheet: CharacterSheet): string[] {
  const encounter = getActiveEncounter(campaignId);
  return encounter ? movableMarks(encounter, sheet).map((mark) => textKey(mark.spell)) : [];
}

// cast_buff with a marking spell at `foe`: the mark moved for the bonus action,
// or null when this is a casting of its own (the marked creature stands, it
// fell this very turn, or a higher slot is asked for).
export function moveMarkByCast(campaignId: string, caster: CharacterSheet, spell: string, level: number | undefined, foe: { id: string; displayName: string }): ToolResult | null {
  const encounter = getActiveEncounter(campaignId);
  const sheet = getSheetById(caster.id) ?? caster;
  const mark = encounter ? movableMarks(encounter, sheet).find((entry) => textKey(entry.spell) === textKey(spell)) : undefined;
  if (!encounter || !mark) {
    return null;
  }
  const heldAt = (sheet.conditionMeta as ConditionMetaMap)[mark.condition]?.slotLevel ?? 0;
  if (level && heldAt && level > heldAt) {
    return null;
  }
  const budget = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet), conditionTurnShape(sheet.conditions));
  if (!budget) {
    return null;
  }
  const spent = spendAction(budget, "bonus", "moving the mark", sheet.name);
  if (!spent.ok) {
    return { error: `${spent.error} Nothing was spent.`, refused: "rules" };
  }
  storeBudget(encounter, spent.budget);
  writeMarks(campaignId, sheet.id, [{ condition: mark.condition, enemyId: foe.id }]);
  return {
    ok: true,
    spell: mark.spell,
    target: foe.displayName,
    note: `${mark.spell} moves from ${mark.fallen}, who is down, to ${foe.displayName} for ${sheet.name}'s bonus action. It is the same casting: no slot was spent, and it lasts no longer than before.`,
  };
}
