// A creature's Help in a fight (SRD 5.1, Help): "you can aid a friendly
// creature in attacking a creature within 5 feet of you ... the first attack
// roll is made with advantage." It was the one source of advantage the rules
// give a creature that the server could not read, so it came only as the
// narrator's word (first-strike.ts creatureClaim). It is now the same
// "helped" condition a character holds (help-logic.ts), laid on the friend,
// with whom it is against as its source, until the helper's next turn.

import type { Campaign } from "@/lib/db/campaigns";
import { getEnemy, listEnemies, patchEnemyConditions, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { listSheets } from "@/lib/db/sheets";
import { allyRowIds } from "@/lib/dm/combatant";
import { heldHelp, HELPED } from "@/lib/dm/help-logic";
import { resolveEnemyRef } from "@/lib/dm/enemy-damage";
import { tilesBetween, wallBetween } from "@/lib/dm/attack-spatial";
import { resolveSheetRef } from "@/lib/dm/rolls";
import type { ToolError } from "@/lib/dm/tool-errors";

const beside = (encounterId: string, one: string, other: string) => (tilesBetween(encounterId, one, other) ?? 1) <= 1 && !wallBetween(encounterId, one, other);

// Whom the helper aids and against whom, or the refusal. Nothing is spent here.
export function foeHelpPlan(
  campaign: Campaign,
  encounter: Encounter,
  helper: EncounterEnemy,
  args: { targetCharacterId?: string; targetEnemyId?: string },
): { friend: EncounterEnemy; against: { id: string; name: string } } | ToolError {
  const rows = listEnemies(encounter.id);
  const allies = allyRowIds(encounter, rows);
  const friends = rows.filter((row) => row.id !== helper.id && row.status === "alive" && allies.has(row.id) === allies.has(helper.id));
  const friend = args.targetEnemyId ? resolveEnemyRef(encounter.id, args.targetEnemyId) : null;
  if (!friend || !friends.some((row) => row.id === friend.id)) {
    return {
      error: friends.length
        ? `${helper.displayName} helps another creature on its side attack: name it in targetEnemyId (${friends.map((row) => `${row.displayName}: ${row.id}`).join(", ")}). Nothing was spent.`
        : `${helper.displayName} has nobody on its side to help. Nothing was spent.`,
      ...(friends.length ? { retry: true as const } : { refused: "rules" as const }),
    };
  }
  const sheets = listSheets(campaign.id);
  const against = args.targetCharacterId ? resolveSheetRef(args.targetCharacterId, sheets, new Map(sheets.map((sheet) => [sheet.id, sheet]))) : null;
  if (!against) {
    return { error: `Help on an attack is against one character within 5 feet of ${helper.displayName}: name them in targetCharacterId. Nothing was spent.`, retry: true };
  }
  if (!beside(encounter.id, helper.id, against.id)) {
    return { error: `${helper.displayName} is not within 5 feet of ${against.name}, with no wall between: it moves next to them first. Nothing was spent.`, retry: true };
  }
  return { friend, against: { id: against.id, name: against.name } };
}

export function layFoeHelp(helperId: string, friend: EncounterEnemy, againstId: string) {
  const fresh = getEnemy(friend.id) ?? friend;
  patchEnemyConditions(fresh.id, [...fresh.conditions.filter((entry) => entry !== HELPED), HELPED], {
    ...fresh.conditionMeta,
    [HELPED]: { source: againstId, untilTurnOf: helperId },
  });
}

// Whether this creature's next attack at this target was helped.
export function foeHelped(enemyId: string, targetId: string): boolean {
  const live = getEnemy(enemyId);
  return Boolean(live && heldHelp(live, { enemyId: targetId }));
}

// The first attack roll takes it. Returns what the creature still holds, or
// null when no help rode the roll.
export function spendFoeHelp(enemyId: string, targetId: string): { conditions: string[]; conditionMeta: EncounterEnemy["conditionMeta"] } | null {
  const live = getEnemy(enemyId);
  const held = live ? heldHelp(live, { enemyId: targetId }) : null;
  if (!live || !held) {
    return null;
  }
  const conditions = live.conditions.filter((entry) => entry !== held);
  const conditionMeta = { ...live.conditionMeta };
  delete conditionMeta[held];
  patchEnemyConditions(enemyId, conditions, conditionMeta);
  return { conditions, conditionMeta };
}
