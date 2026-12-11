// A creature getting to what a character left on the board before it swings
// at it: an Echo Knight's echo (mt-fb-echo.ts enemyStrikesEcho) and the body
// a projected spirit left (spirit-projection.ts enemyStrikesBody). Each is a
// prop token and no combatant, so enemy_attack hands it to its own strike
// before the walk it makes for a combatant; without this the swing was rolled
// from wherever the creature stood, and a goblin 60 feet off clubbed the body
// without taking a step.
//
// The walk and the reach are the ones any target gets (enemy-approach.ts
// approachTarget, by the token's ref), and what enemy_attack does around that
// walk is done here the same way: a prone creature stands first, a readied
// action holds it where it is, a walk out of a grappled creature's reach lets
// go, one struck down on the way makes no attack, and an arrow into a Wind
// Wall is made and misses.

import type { EnemyAttack } from "@/lib/bestiary/statblock";
import type { BattleToken } from "@/lib/battlemap/types";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, saveEncounter, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { approachTarget, spendEnemyAction, standUpIfProne } from "@/lib/dm/enemy-approach";
import { resolveEnemyRef } from "@/lib/dm/enemy-damage";
import { enemyAttackProfile, swingMode } from "@/lib/dm/enemy-profile";
import { releaseGrapplesOutOfReach } from "@/lib/dm/grapple";
import { readiedHolder } from "@/lib/dm/readied-release";
import type { ToolResult } from "@/lib/dm/tool-errors";

// `stop`: the whole answer, when no swing is rolled. Otherwise `walk`, what
// getting there took, for the strike's result to carry beside its own.
export type PropApproach = { stop: ToolResult; walk?: undefined } | { stop?: undefined; walk: Record<string, unknown> };

export function approachProp(campaign: Campaign, encounter: Encounter, found: EncounterEnemy, prop: BattleToken, attack: EnemyAttack): PropApproach {
  const { enemy, stood } = standUpIfProne(encounter.id, found);
  const profile = enemyAttackProfile(attack, found.stats.traits ?? []);
  const spatial = approachTarget(campaign, encounter.id, enemy, prop.refId, profile, readiedHolder(campaign.id));
  const walk = {
    ...(stood ? { stood: `${enemy.displayName} stands up (half its speed)` } : {}),
    ...(spatial.movedTo ? { movedTo: spatial.movedTo } : {}),
    ...(spatial.opportunityAttacks?.length ? { opportunityAttacks: spatial.opportunityAttacks } : {}),
  };
  // Still out of reach or range: refused as an attack on a combatant is, the
  // action unspent, with where the walk left it and what the walk drew.
  if (spatial.blocked) {
    return { stop: { ...spatial.blocked, ...walk } };
  }
  releaseGrapplesOutOfReach(campaign);
  const standing = resolveEnemyRef(encounter.id, enemy.id);
  if (!standing || standing.status !== "alive") {
    return { stop: { ok: true, attack: attack.name, target: prop.name, hit: false, ...walk, note: `${enemy.displayName} was struck down on its way to ${prop.name} and never made the attack.` } };
  }
  // The shot is made, so the action is spent, and it misses: a spell attack
  // is no projectile.
  if (spatial.deflected && !attack.spellAttack && swingMode(profile, spatial.distance)?.ranged) {
    const live = getActiveEncounter(campaign.id) ?? encounter;
    spendEnemyAction(live, enemy.id);
    saveEncounter(live);
    return { stop: { hit: false, applied: spatial.deflected, ...walk } };
  }
  return { walk };
}
