// The turn of a creature whose nerve broke, when nobody plays it (issue
// 1501, step 1): the backstop for a turn the storyteller skipped
// (encounter-tools.ts) and the console's "run the monsters" helper
// (delegate.ts) both come here before they would swing for it.
//
// It gets away with what already exists. On the board it Dashes from the
// party (enemy-flight.ts runAway); once it stands on the board's edge, or
// with no board at all, it leaves the fight through enemy_flees, which
// rolls the opportunity attacks its going draws; with nowhere farther to
// run, it yields where it stands.
//
// Imports the flee tool and the flight, so neither they nor enemy-damage
// may import this (morale.ts is the half the damage code calls).

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { tableName } from "@/lib/dm/turn-lines-logic";
import { getActiveEncounter, getEnemy, listEnemies, type EncounterEnemy } from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { footprintLookup } from "@/lib/battlemap/view";
import { handleEnemyFlees } from "@/lib/dm/encounter-tools-extra";
import { nowhereToRun, runAway } from "@/lib/dm/enemy-flight";
import { nerveBroken } from "@/lib/dm/combatant";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// The line for the table, or null for a creature whose nerve holds.
export function brokenTurn(
  campaign: Campaign,
  turn: DmTurn,
  stale: EncounterEnemy,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): string | null {
  const enemy = getEnemy(stale.id) ?? stale;
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !nerveBroken(encounter, enemy)) {
    return null;
  }
  // "Someone unseen" to the table, for one the GM keeps off its board.
  const name = tableName(enemy.displayName, hiddenNow(encounter.id).has(enemy.id));
  // A rider has no movement of its own (issue 1055): a mount it steers
  // carries the pair out, and one that goes as it wishes decides for both.
  const steed = enemy.ridesEnemyId ? getEnemy(enemy.ridesEnemyId) : null;
  if (steed && steed.ledBy !== enemy.id) {
    return `${name} is broken, and goes where ${steed.displayName} carries it.`;
  }
  const map = getBattleMapForEncounter(encounter.id);
  const token = map ? getTokenByRef(map.id, enemy.id) : null;
  const size = token ? footprintLookup(new Map(listEnemies(encounter.id).map((entry) => [entry.id, entry])))(token) : 1;
  // The board's edge is the way out: past it nothing on this board follows.
  const atEdge = Boolean(map && token && (token.x <= 0 || token.y <= 0 || token.x + size >= map.width || token.y + size >= map.height));
  if (!map || !token || atEdge || steed) {
    const left = handleEnemyFlees(campaign, turn, JSON.stringify({ enemyId: (steed ?? enemy).id, reason: "Its nerve broke." }), sheets, sheetsById);
    if (typeof left.error === "string") {
      return `${name} is broken but cannot get away: ${left.error}`;
    }
    const struck = Array.isArray(left.opportunityAttacks) && left.opportunityAttacks.length ? ` ${left.opportunityAttacks.map(String).join(" ")}` : "";
    return typeof left.stopped === "string" ? `${name} is broken and runs for it.${struck} ${String(left.note ?? "")}`.trim() : `${name} is broken and flees the fight.${struck}`;
  }
  if (nowhereToRun(campaign.id, enemy)) {
    return `${name} is broken and has nowhere to run: it yields.`;
  }
  return runAway(campaign, turn, enemy, sheets, sheetsById, "broken");
}
