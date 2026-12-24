// An enemy looks for the heroes its side has not found (issue 1501, step 2).
// A hidden hero is out of the enemies' reach (enemy-found.ts), so the enemies
// need the answer the rules give them: SRD 5.1, Hiding, a creature that
// searches makes a Wisdom (Perception) check against the hider's Stealth, and
// a tie keeps them hidden. Without it one Hide in a fight with no board, or
// behind a wall nobody walked round, held every enemy still for ten rounds.
//
// Reached two ways, as the rally is: take_action's "search" for an enemy
// (enemy-actions.ts, which pays for the action), and the turn the engine
// plays for a creature with nobody it may aim at (enemy-search-turn.ts).
//
// Imported by enemy-actions, so it must not import encounter-tools or
// enemy-search-turn.

import { keenSensesOf, passivePerceptionFor } from "@/lib/bestiary/enemy-numbers";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import type { Encounter, EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { d20Expression } from "@/lib/dice";
import { isSheetFoe, otherSide } from "@/lib/dm/combat-sides-logic";
import { sideOf, standingOn } from "@/lib/dm/combatant";
import { mergeAdvantage, rollDerivation } from "@/lib/dm/condition-logic";
import { rollCharacterCheck } from "@/lib/dm/contest-roll";
import { endHiding, findingFor } from "@/lib/dm/enemy-found";
import { searchRefusal, searchReport, stealthHeld, type Searched } from "@/lib/dm/enemy-found-logic";
import { enemyExhaustion } from "@/lib/dm/monster-abilities";
import { wordedDmRoll } from "@/lib/dm/roll-card";
import type { ToolError } from "@/lib/dm/tool-errors";
import { checkSaid, foeCheckParts, namedCheck } from "@/lib/roll-parts";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { computeSheetDerived } from "@/lib/srd";

// The heroes standing against this creature whom its side has not found. One
// already in its side's plain view is no secret: an attack settles that one
// (enemy-found.ts settleFinding), so no action is spent looking for them.
export function unfoundHeroes(campaign: Campaign, encounter: Encounter, enemy: EncounterEnemy): CharacterSheet[] {
  const side = sideOf(encounter, "enemy", enemy.id, enemy);
  return standingOn(campaign.id, encounter, otherSide(side)).flatMap((foe) =>
    foe.kind === "sheet" && !encounter.awayIds.includes(foe.id) && findingFor(campaign, encounter, side, foe.sheet).state === "unfound" ? [foe.sheet] : [],
  );
}

// The searcher's Wisdom (Perception): the block's own skill, else what its
// passive score says, with advantage for a Keen sense as its passive score
// has (enemy-numbers.ts watchfulPassivePerception). A character fighting the
// party looks as the character it is.
function perceptionCheck(campaign: Campaign, turn: DmTurn, enemy: EncounterEnemy): number {
  const said = checkSaid("search");
  const asSheet = isSheetFoe(enemy) ? getSheetById(enemy.id) : null;
  if (asSheet) {
    const check = rollCharacterCheck(campaign, asSheet, { skill: "perception" }, namedCheck(said), turn);
    return check.autoFailed ? 0 : check.total;
  }
  const advantage = mergeAdvantage([
    ...rollDerivation(enemy.conditions, "skill_check", "wis").sources,
    ...(enemyExhaustion(enemy.conditions) >= 1 ? ["disadvantage" as const] : []),
    ...(keenSensesOf(enemy.stats).length ? ["advantage" as const] : []),
  ]);
  const modifier = enemy.stats.skills?.perception ?? passivePerceptionFor(enemy.stats) - 10;
  return wordedDmRoll(campaign.id, turn, "skill_check", foeCheckParts(enemy, { skill: "perception" }, said), d20Expression(modifier, advantage), {
    roller: "enemy",
    kind: "check",
    who: enemy.displayName,
  }).total;
}

export type EnemySearch = { searched: Searched[]; report: string };

// One look round: one check, against each hidden hero's own Stealth. `spend`
// pays for the action, called once there is somebody to look for.
export function searchBy(campaign: Campaign, turn: DmTurn, encounter: Encounter, enemy: EncounterEnemy, spend: () => void): EnemySearch | ToolError {
  const hiders = unfoundHeroes(campaign, encounter, enemy);
  if (!hiders.length) {
    return searchRefusal(enemy.displayName);
  }
  spend();
  const total = perceptionCheck(campaign, turn, enemy);
  const searched = hiders.map((sheet): Searched => {
    // A hiding the storyteller laid by hand kept no roll: the passive score.
    const stealth = stealthHeld(sheet.conditionMeta) ?? 10 + (computeSheetDerived(sheet).skills.stealth ?? 0);
    const found = total > stealth;
    if (found) {
      endHiding(campaign, sheet);
    }
    return { name: sheet.name, stealth, found };
  });
  return { searched, report: searchReport(enemy.displayName, total, searched) };
}
