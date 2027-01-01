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
import { getNpcById } from "@/lib/db/npcs";
import { enemyActedThisRound } from "@/lib/dm/can-act";
import { dominatorOf } from "@/lib/dm/combat-sides-logic";
import { foeRows, sideOf } from "@/lib/dm/combatant";
import { incapacitatedBy, instancesOf, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { charmedBy } from "@/lib/dm/enemy-profile";
import { enemyMoveBudget } from "@/lib/dm/enemy-speed";
import { standingLeader, witsOf, type AimHold, type Wits } from "@/lib/dm/intent";
import { sideLeadWays } from "@/lib/dm/lead-ways";
import { isDefeated } from "@/lib/dm/knockout";
import { swallowerBetween, swallowerIn } from "@/lib/dm/swallow-logic";
import { conditionUntargetable } from "@/lib/srd/condition-effect-queries";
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
      leads: enemy.leads === true,
      standing: !isDefeated(enemy),
      broken: enemy.broken === true,
      helpless: incapacitatedBy(enemy.conditions) !== null,
    })),
    sideLeadWays(encounter, side).falls,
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

type Held = { id: string; conditions: string[]; conditionMeta?: unknown; npcId?: string | null };

// What keeps a creature from striking another, of what enemy_attack would
// refuse whatever the dice say (enemy-attack.ts): it is charmed by them, a
// spell has them off this plane, a swallower's wall is between the two. And
// what it is frightened of, which it does not walk toward. Without this the
// badge named a hero the blow could never land on: a swallowed one is always
// the most hurt.
export function aimHold(enemy: Held, foe: Held): AimHold {
  const meta = (enemy.conditionMeta ?? {}) as ConditionMetaMap;
  const frightened = enemy.conditions.find((entry) => isConditionNamed(entry, "frightened"));
  return {
    barred:
      charmedBy(enemy.conditions, meta, foe.id) ||
      conditionUntargetable(foe.conditions) !== null ||
      swallowerBetween(swallowerIn(enemy.conditions, enemy.conditionMeta), swallowerIn(foe.conditions, foe.conditionMeta), foe.id),
    feared: frightened !== undefined && instancesOf(meta[frightened]).some((instance) => instance.source === foe.id),
  };
}

// Whether a creature fighting beside the party leaves this foe be when nobody
// has told it whom to strike: one asleep, knocked out or lying unconscious, or
// one who gave up and is on record as a captive (npc_state), is no threat, and the party may want them alive. A clerk shot a man asleep
// from the wizard's spell, whom the party had put to sleep to question (arc
// run 2027-01-01). The GM still sends a blow at them when a hero asks for it.
// Not a creature under a Dominate spell, which has no mercy of its own.
export function leavesBe(encounter: Fight, enemy: EncounterEnemy, foe: Held): boolean {
  return (
    (foe.conditions.some((entry) => isConditionNamed(entry, "unconscious")) || Boolean(foe.npcId && getNpcById(foe.npcId)?.state.custody === "captive")) &&
    dominatorOf(enemy.conditions, enemy.conditionMeta) === null &&
    sideOf(encounter, "enemy", enemy.id, enemy) === "party"
  );
}

// The squares an enemy's next walk allows, from the count its walks use:
// what is left of its turn while its action is still to come, its speed once
// the action is spent and its next walk is next round's. Lying prone, it
// stands up first for half its speed, or crawls at half pace with too little
// left (enemy-approach.ts standUpCost).
export function walkTiles(encounter: Encounter, enemy: EncounterEnemy, token: BattleToken): number {
  const budget = enemyMoveBudget(encounter, enemy, token);
  const tiles = enemyActedThisRound(encounter, enemy.id) ? budget.speedTiles : budget.tilesLeft;
  if (!enemy.conditions.some((entry) => isConditionNamed(entry, "prone"))) {
    return tiles;
  }
  const standing = Math.ceil(budget.speedTiles / 2);
  return tiles >= standing ? tiles - standing : Math.floor(tiles / 2);
}
