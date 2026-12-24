// Wits, read off a fight (issue 1501, step 4): a creature's band and the
// squares its walk allows, for the rules in src/lib/dm/intent.ts. The board's
// view asks here for its badges, and the turns the server plays ask through
// src/lib/dm/wits-turn.ts, so both feed the one ranking the same reading.
//
// Database reads at most, and imported by the board's view
// (src/lib/battlemap/view.ts): it must not import morale.ts, map-tools or
// anything else that reaches the view.

import type { BattleToken } from "@/lib/battlemap/types";
import { listEnemies, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { enemyActedThisRound } from "@/lib/dm/can-act";
import { foeRows } from "@/lib/dm/combatant";
import { incapacitatedBy } from "@/lib/dm/condition-logic";
import { enemyMoveBudget } from "@/lib/dm/enemy-speed";
import { standingLeader, witsOf, type Wits } from "@/lib/dm/intent";
import { isDefeated } from "@/lib/dm/knockout";
import { isConditionNamed } from "@/lib/srd/feature-names";

type Fight = Pick<Encounter, "id" | "sides">;

// The leader lifting the enemies' wits now, or null (intent.ts
// standingLeader says when it does). `rows`: every enemy row of the fight.
export function leaderOfFoes(encounter: Fight, rows: readonly EncounterEnemy[]): EncounterEnemy | null {
  const side = foeRows(encounter, rows);
  const leader = standingLeader(
    side.map((enemy) => ({
      id: enemy.id,
      cr: enemy.cr,
      standing: !isDefeated(enemy),
      broken: enemy.broken === true,
      helpless: incapacitatedBy(enemy.conditions) !== null,
    })),
  );
  return side.find((enemy) => enemy.id === leader) ?? null;
}

// A creature's band in this fight. Only the side against the party has a
// leader to lift it: one fighting for the party looks to no enemy.
export function witsIn(encounter: Fight, enemy: EncounterEnemy, rows: readonly EncounterEnemy[] = listEnemies(encounter.id)): Wits | null {
  const led = foeRows(encounter, [enemy]).length > 0 && leaderOfFoes(encounter, rows) !== null;
  return witsOf(enemy.stats.abilities?.int, led);
}

// Whether a creature's place is known while it is not seen (intent.ts Aim):
// invisible, or an enemy row that hides. A hero who hides is found or not
// (enemy-found.ts) and never merely unseen: one in a side's plain view stops
// hiding the moment the server aims for that side.
export function unseenAim(kind: "sheet" | "enemy", conditions: readonly string[]): boolean {
  return conditions.some((entry) => isConditionNamed(entry, "invisible") || (kind === "enemy" && isConditionNamed(entry, "hidden")));
}

// The squares an enemy's next walk allows, from the count its walks use:
// what is left of its turn while its action is still to come, its speed once
// the action is spent and its next walk is next round's.
export function walkTiles(encounter: Encounter, enemy: EncounterEnemy, token: BattleToken): number {
  const budget = enemyMoveBudget(encounter, enemy, token);
  return enemyActedThisRound(encounter, enemy.id) ? budget.speedTiles : budget.tilesLeft;
}
