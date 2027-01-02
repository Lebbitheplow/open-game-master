// Small pieces the action handlers share: a condition written onto a sheet
// with its duration, and an enemy's side of a contest rolled from its stat
// block. Split from action-tools.ts so the grapple, object and reaction
// modules can use them without importing the take_action handler.

import { recordRoll } from "@/lib/dm/roll-record";
import { foeCheckParts, namedCheck, type CheckSaid } from "@/lib/roll-parts";
import type { RollTag } from "@/lib/dice-script-logic";
import { isSheetFoe } from "@/lib/dm/combat-sides-logic";
import { rollCharacterCheck } from "@/lib/dm/contest-roll";
import { wornOnChecks } from "@/lib/dm/monster-abilities";
import type { Campaign } from "@/lib/db/campaigns";
import type { EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import type { DmTurn } from "@/lib/db/dm-turns";
import { d20Expression, rollExpression } from "@/lib/dice";
import { publishPersisted } from "@/lib/events";
import { abilityMod, computeSheetDerived } from "@/lib/srd";
import { saveModFor } from "@/lib/bestiary/enemy-numbers";
import { mergeAdvantage, rollDerivation } from "@/lib/dm/condition-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// Adds a condition to a sheet without disturbing the ones already there. It
// lasts a count of rounds, or until the start of the named combatant's next
// turn, which is how Dodge, Help, Shield and the Protection style are worded.
// `source` records who or what the condition is about (the creature a Help
// is against, a readied trigger).
export function addSheetCondition(
  campaign: Campaign,
  sheet: CharacterSheet,
  condition: string,
  // Null: until something takes it off (an order to the undead, undead-command.ts).
  lasts: { rounds: number } | { untilTurnOf: string } | { untilTurnEndOf: string; turnBegun?: true } | null,
  source?: string,
  // The Stealth total a Hide was made with (src/lib/dm/enemy-search.ts).
  stealth?: number,
) {
  // Written onto the sheet as it stands: the caller's was often read before
  // its action or reaction was spent, and gave back the invisibility or the
  // camouflage that spend had just ended (Dodge, Shield).
  const now = getSheetById(sheet.id) ?? sheet;
  if (now.conditions.some((entry) => entry.toLowerCase() === condition)) {
    return;
  }
  const meta = { ...lasts, ...(source?.trim() ? { source: source.trim().slice(0, 80) } : {}), ...(stealth !== undefined ? { stealth } : {}) };
  const updated = patchSheet(sheet.id, {
    conditions: [...now.conditions, condition],
    conditionMeta: { ...now.conditionMeta, [condition]: meta },
  });
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

// What an enemy contests a grapple, a shove or an escape with. `either`:
// the better of Strength (Athletics) and Dexterity (Acrobatics), which is
// the defender's choice against a grapple or shove and the escaper's own
// choice; `athletics`: Strength (Athletics) only, which is what a grappler
// holds an escape with. A printed skill bonus when the stat block has one,
// the bare ability modifier otherwise; a block with no ability scores (an
// old snapshot) falls back to its save modifiers.
export function contestModifier(
  stats: EncounterEnemy["stats"],
  which: "either" | "athletics" = "either",
): number {
  const skills = stats.skills ?? {};
  const bare = (ability: "str" | "dex") =>
    stats.abilities?.[ability] !== undefined
      ? abilityMod(stats.abilities[ability])
      : saveModFor(stats, ability);
  const athletics = skills.athletics ?? bare("str");
  return which === "athletics"
    ? athletics
    : Math.max(athletics, skills.acrobatics ?? bare("dex"));
}

// The tag an enemy's side of a contest rolls under: a character fighting the
// party rolls as the character it is (rollEnemyContest below).
export function enemyContestTag(enemy: EncounterEnemy): RollTag {
  return { roller: isSheetFoe(enemy) ? "hero" : "enemy", kind: "check", who: enemy.displayName };
}

// An enemy's side of a contest: the d20 with the modifier above, under the
// conditions that put its ability checks at disadvantage, stored and
// published as a dice card.
export function rollEnemyContest(
  campaign: Campaign,
  turn: DmTurn,
  enemy: EncounterEnemy,
  which: "either" | "athletics",
  // The check's words, in fields (src/lib/roll-parts.ts checkSaid).
  said: CheckSaid,
  // A feature of the creature it contests that hinders the roll (Immovable:
  // "your grapples escape at disadvantage").
  hindered = false,
): number {
  // A character fighting on the other side, seen as a foe (sheet-foe.ts),
  // makes the check as the character it is: its better skill, its riders.
  const asSheet = isSheetFoe(enemy) ? getSheetById(enemy.id) : null;
  if (asSheet) {
    const skills = computeSheetDerived(asSheet).skills;
    const skill = which === "either" && (skills.acrobatics ?? 0) > (skills.athletics ?? 0) ? "acrobatics" : "athletics";
    const checked = rollCharacterCheck(campaign, asSheet, { skill, ...(hindered ? { advantage: "disadvantage" as const } : {}) }, namedCheck(said), turn);
    return checked.autoFailed ? 0 : checked.total;
  }
  const worn = wornOnChecks(enemy.conditions, which === "either" ? "dex" : "str");
  const advantage = mergeAdvantage([...rollDerivation(enemy.conditions, "skill_check", "str").sources, ...(worn || hindered ? ["disadvantage" as const] : [])]);
  // Tagged as the creature's check, so a foretold number a watch stop armed
  // for its side of the contest lands on its d20 (foresight-saves.ts).
  const outcome = rollExpression(d20Expression(contestModifier(enemy.stats, which), advantage), undefined, { purpose: { roller: "enemy", kind: "check", who: enemy.displayName } });
  recordRoll({
    campaignId: campaign.id,
    characterId: null,
    requestedBy: "dm",
    kind: "skill_check",
    // Athletics where the contest names it; the better of two skills has no
    // one skill to say.
    parts: foeCheckParts(enemy, which === "athletics" ? { skill: "athletics" } : {}, said),
    result: outcome,
    turn,
    // Thrown here, on the server's dice.
    landing: null,
  });
  return outcome.total;
}

