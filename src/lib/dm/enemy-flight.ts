// A creature that has to run, run for it (issue #621). A turned undead, a
// creature fleeing Fear or Command's flee spends its turn on the Dash and
// running from what it flees (src/lib/dm/flee-logic.ts); a turn the model
// skipped used to play its attack instead, which its condition refuses, so
// the turn passed with the creature standing still. The backstop
// (encounter-tools.ts autoActSkippedEnemies) and the console's "run the
// monsters" helper (delegate.ts) play it here, through the same take_action
// and move_token every other caller uses: the turn order, the Dash's
// movement, the opportunity attacks it draws, the spell areas it crosses.
//
// Must not be imported by map-tools or enemy-actions (it imports them).

import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, getEnemy, listEnemies, saveEncounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef, listTokens } from "@/lib/db/battle-maps";
import { findPath, reachableTiles } from "@/lib/battlemap/movement";
import { footprintLookup, occupiedTiles } from "@/lib/battlemap/view";
import { chebyshev } from "@/lib/battlemap/types";
import { enemyMoveTraits, fearSourcesAt } from "@/lib/dm/enemy-approach";
import type { ConditionMeta } from "@/lib/dm/condition-logic";
import { handleEnemyTakeAction } from "@/lib/dm/enemy-actions";
import { enemyMoveBudget } from "@/lib/dm/enemy-speed";
import { approachHold, farthestFrom, fleeHold, nearerAnySquares, TURNED } from "@/lib/dm/flee-logic";
import { approachSourceAt } from "@/lib/dm/enemy-aggressive";
import { canEnemyAct, markEnemyActed } from "@/lib/dm/can-act";
import { handleMoveToken } from "@/lib/dm/map-tools";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { tableName } from "@/lib/dm/turn-lines-logic";
import { otherSide } from "@/lib/dm/combat-sides-logic";
import { sideOf, standingOn } from "@/lib/dm/combatant";
import { isConditionNamed } from "@/lib/srd/feature-names";
import type { CharacterSheet } from "@/lib/schemas/sheet";

type XY = { x: number; y: number };

// What it runs from: the one it fears or was turned by, else the nearest
// creature of the other side.
function runFrom(campaignId: string, enemy: EncounterEnemy, mapId: string, at: XY): XY | null {
  const [feared] = fearSourcesAt(mapId, enemy.conditions, enemy.conditionMeta as Record<string, ConditionMeta>);
  if (feared) {
    return feared;
  }
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return null;
  }
  const foes = standingOn(campaignId, encounter, otherSide(sideOf(encounter, "enemy", enemy.id, enemy)));
  let nearest: XY | null = null;
  for (const foe of foes) {
    const token = getTokenByRef(mapId, foe.id);
    if (token && (!nearest || chebyshev(at.x, at.y, token.x, token.y) < chebyshev(at.x, at.y, nearest.x, nearest.y))) {
      nearest = { x: token.x, y: token.y };
    }
  }
  return nearest;
}

// The square it can reach this turn farthest from `source`, or null when
// nowhere is farther than where it stands.
function escapeSquare(enemy: EncounterEnemy, source: XY, extraTiles: number): XY | null {
  const encounter = getActiveEncounter(enemy.campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, enemy.id) : null;
  if (!encounter || !map || !token) {
    return null;
  }
  const tokens = listTokens(map.id);
  const enemiesById = new Map(listEnemies(encounter.id).map((entry) => [entry.id, entry]));
  const footprints = footprintLookup(enemiesById);
  // Never through a square nearer what it runs from, nor nearer anything
  // else it fears: move_token takes the same way round (map-tools.ts), so
  // the square picked is one it reaches.
  const feared = fearSourcesAt(map.id, enemy.conditions, enemy.conditionMeta as Record<string, ConditionMeta>);
  const occupied = new Set([...occupiedTiles(map, tokens, token, footprints), ...nearerAnySquares(map.width, map.height, token, [source, ...feared])]);
  const budget = enemyMoveBudget(encounter, enemy, token).tilesLeft + extraTiles;
  const reached = reachableTiles(map.terrain, map.width, map.height, occupied, token, budget, footprints(token), token.movement === "fly", enemyMoveTraits(map.width, tokens, token, encounter.id));
  const squares = [...reached.entries()].map(([index, cost]) => ({ x: index % map.width, y: Math.floor(index / map.width), cost }));
  return farthestFrom(token, source, squares);
}

// Whether a creature that would run is cornered: on the board, with someone
// to run from and movement to spend, and no square within a Dash farther
// from them than where it stands. What runAway reads before it Dashes, for a
// caller that plays the cornered creature its own way (morale-turn.ts).
export function nowhereToRun(campaignId: string, enemy: EncounterEnemy): boolean {
  const encounter = getActiveEncounter(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, enemy.id) : null;
  const source = map && token ? runFrom(campaignId, enemy, map.id, token) : null;
  const speed = encounter && token ? enemyMoveBudget(encounter, enemy, token).speedTiles : 0;
  return Boolean(map && token && source && speed > 0 && !escapeSquare(enemy, source, speed));
}

function outcome(result: Record<string, unknown>): string {
  return typeof result.error === "string" ? result.error : "";
}

// Dash, then run to the farthest square it reaches from what it runs from.
// The line for the table, or the reason it could not.
export function runAway(
  campaign: Campaign,
  turn: DmTurn,
  enemy: EncounterEnemy,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  why: string,
): string {
  const encounter = getActiveEncounter(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  // One the GM keeps off the board is "Someone unseen" to the table, and the
  // square it ran to is not said either.
  const unseen = Boolean(encounter && hiddenNow(encounter.id).has(enemy.id));
  const name = tableName(enemy.displayName, unseen);
  const token = map ? getTokenByRef(map.id, enemy.id) : null;
  const source = map && token ? runFrom(campaign.id, enemy, map.id, token) : null;
  const speed = encounter && token ? enemyMoveBudget(encounter, enemy, token).speedTiles : 0;
  // Turn Undead: "If there's nowhere to move, the creature can use the Dodge
  // action"; held fast, it tries to escape what holds it.
  if (map && token && source && speed > 0 && !escapeSquare(enemy, source, speed)) {
    if (enemy.conditions.some((entry) => isConditionNamed(entry, TURNED))) {
      const dodged = handleEnemyTakeAction(campaign, turn, { enemyId: enemy.id, action: "dodge" });
      return dodged.error ? `${name} is cornered and cannot run: ${outcome(dodged)}` : `${name} is ${why}, cornered with nowhere to run: it takes the Dodge action.`;
    }
    return `${name} is ${why} but has nowhere to run.`;
  }
  if (speed <= 0 && encounter && token && enemy.conditions.some((entry) => isConditionNamed(entry, "grappled", "restrained"))) {
    const freed = handleEnemyTakeAction(campaign, turn, { enemyId: enemy.id, action: "escape" });
    return freed.error ? `${name} is ${why} and held fast: ${outcome(freed)}` : `${name} is ${why} and held fast: it tries to escape (${freed.success ? "and breaks free" : "and fails"}).`;
  }
  const dashed = handleEnemyTakeAction(campaign, turn, { enemyId: enemy.id, action: "dash" });
  if (!map || !token || !source) {
    return dashed.error ? `${name} is ${why} but cannot run: ${outcome(dashed)}` : `${name} is ${why}: it takes the Dash action and runs.`;
  }
  const live = getEnemy(enemy.id) ?? enemy;
  const to = escapeSquare(live, source, 0);
  if (!to) {
    return dashed.error ? `${name} is ${why} but cannot run: ${outcome(dashed)}` : `${name} is ${why}: it Dashes, but no square takes it farther away.`;
  }
  const walked = handleMoveToken(campaign, JSON.stringify({ token: enemy.id, x: to.x, y: to.y }), sheets, sheetsById, turn);
  if (walked.error) {
    return `${name} is ${why} but cannot run: ${outcome(walked)}`;
  }
  const struck = Array.isArray(walked.opportunityAttacks) ? ` ${(walked.opportunityAttacks as string[]).join(" ")}` : "";
  return `${name} is ${why}: it ${dashed.error ? "runs" : "takes the Dash action and runs"}${unseen ? "" : ` to ${String(walked.at)}`}.${struck}`;
}

// A creature whose condition makes it run takes its turn running: the line
// for the table, or null for one that does not have to.
export function fleeTurn(
  campaign: Campaign,
  turn: DmTurn,
  enemy: EncounterEnemy,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): string | null {
  const hold = fleeHold(enemy.conditions);
  return hold ? runAway(campaign, turn, enemy, sheets, sheetsById, hold) : null;
}

// Command's Approach (SRD 5.1: "moves toward you by the shortest and most
// direct route, ending its turn if it moves within 5 feet of you"), played
// for a creature on its turn: it walks toward the caster as far as its
// movement goes, and once within 5 feet its turn is over (its action
// spent). The line for the table and whether its turn ended there; null for
// a creature not commanded to approach, or with no caster on the board.
export function approachTurn(
  campaign: Campaign,
  turn: DmTurn,
  enemy: EncounterEnemy,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): { line: string; ended: boolean } | null {
  const encounter = getActiveEncounter(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, enemy.id) : null;
  const caster = map && approachHold(enemy.conditions) ? approachSourceAt(map, enemy) : null;
  if (!encounter || !map || !token || !caster) {
    return null;
  }
  const unseen = hiddenNow(encounter.id).has(enemy.id);
  let line = `${tableName(enemy.displayName, unseen)} obeys Command and comes toward its caster`;
  if (chebyshev(token.x, token.y, caster.x, caster.y) > 1) {
    const tokens = listTokens(map.id);
    const footprints = footprintLookup(new Map(listEnemies(encounter.id).map((entry) => [entry.id, entry])));
    const path = findPath(map.terrain, map.width, map.height, occupiedTiles(map, tokens, token, footprints), token, caster, footprints(token), token.movement === "fly", enemyMoveTraits(map.width, tokens, token, encounter.id));
    const to = path && path.length > 1 ? path[path.length - 2] : null;
    const walked: Record<string, unknown> = to ? handleMoveToken(campaign, JSON.stringify({ token: enemy.id, x: to.x, y: to.y }), sheets, sheetsById, turn) : { error: "no way through to its caster" };
    line = typeof walked.error === "string" ? `${line} but cannot move: ${outcome(walked)}` : unseen ? line : `${line}, walking to ${String(walked.at)}`;
  }
  const now = getTokenByRef(map.id, enemy.id);
  const live = getActiveEncounter(campaign.id);
  const beside = Boolean(now && chebyshev(now.x, now.y, caster.x, caster.y) <= 1);
  if (beside && live && canEnemyAct({ enemy: getEnemy(enemy.id) ?? enemy, encounter: live, kind: "action" }).ok) {
    markEnemyActed(live, enemy.id);
    saveEncounter(live);
  }
  return { line: `${line}${beside ? ": within 5 feet of them, its turn ends." : "."}`, ended: beside };
}
