import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, getEnemy, listEnemies, turnKey, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef, listStandings, listTokens } from "@/lib/db/battle-maps";
import { synthesizeStats } from "@/lib/bestiary/synthesize";
import type { AreaShape } from "@/lib/battlemap/area-shape";
import { enemyFootprint, footprintDistance, footprintTiles } from "@/lib/battlemap/footprint";
import { reachableTiles } from "@/lib/battlemap/movement";
import { footprintLookup, occupiedTiles } from "@/lib/battlemap/view";
import type { BattleToken } from "@/lib/battlemap/types";
import { handleAoeDamage } from "@/lib/dm/aoe-damage";
import { abilityAreaShape, placementCells, standingIn } from "@/lib/dm/aoe-shape";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { otherSide } from "@/lib/dm/combat-sides-logic";
import { sideOf, standingOn, type Combatant } from "@/lib/dm/combatant";
import type { ConditionMeta } from "@/lib/dm/condition-logic";
import { approachTarget, enemyMoveTraits, fearSourcesAt } from "@/lib/dm/enemy-approach";
import { charmedBy, plannedSwings } from "@/lib/dm/enemy-profile";
import {
  betterCatch,
  specialArea,
  specialLine,
  specialReachFeet,
  standInSpecials,
  unplacedCatch,
  worthUsing,
  type SaveRow,
  type SpecialCatch,
} from "@/lib/dm/enemy-special-logic";
import { enemyMoveBudget } from "@/lib/dm/enemy-speed";
import { handleMoveToken } from "@/lib/dm/map-tools";
import { abilityKey, abilityRefusal, type MonsterAbility } from "@/lib/dm/monster-abilities";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { averageOf } from "@/lib/srd/odds";

// A creature's special on a turn the server plays for it (encounter-tools.ts
// playSkippedEnemy): its breath, or another limited action of its block,
// when it is ready and worth the turn (enemy-special-logic.ts says when).
// This reads the board, picks who is caught, and plays it through
// aoe_damage's own handler, the one the storyteller's call and the GM's Hand
// card go through: the block's save, DC and dice, half on a success, its
// conditions, the recharge spent, the dice on the table's own path. Nothing
// is resolved here. Must not import encounter-tools (it imports this).

type XY = { x: number; y: number };

const TILE_FEET = 5;
// The squares a walk is weighed from, nearest first: a dragon's flight
// reaches a thousand, and the best cone is found among the near ones.
const SQUARES_WEIGHED = 240;

type Plan = {
  ability: MonsterAbility;
  caught: SpecialCatch;
  average: number;
  characterIds: string[];
  enemyIds: string[];
  toward?: XY;
  at?: XY;
  // The square it walks to first, when not where it stands.
  from?: XY;
  // A special aimed at one creature that has to close in: walked as an
  // attack's approach is (enemy-approach.ts), to this many squares.
  approach?: { targetId: string; tiles: number };
};

function average(expression: string | undefined): number {
  const value = expression ? averageOf(expression) : 0;
  return Number.isFinite(value) ? value : 0;
}

const unseen = (combatant: Combatant) =>
  (combatant.kind === "sheet" ? combatant.sheet.conditions : combatant.enemy.conditions).some((entry) => isConditionNamed(entry, "hidden", "invisible"));

// The area the engine's own check reads for the ability first, so the two
// never lay different shapes; then what only this reads (enemy-special-logic.ts).
function areaOf(enemy: EncounterEnemy, ability: MonsterAbility): AreaShape | null {
  return abilityAreaShape(enemy.stats, ability.name) ?? specialArea(enemy.stats, ability);
}

function inBounds(map: { width: number; height: number }, at: XY): boolean {
  return at.x >= 0 && at.y >= 0 && at.x < map.width && at.y < map.height;
}

// Every placement of an area for a creature standing at `at`, as the
// engine's check tries them (aoe-shape.ts areaProblem): a burst around it
// once; a cone, a line or a cube from each square it fills, toward each
// creature it fights and the eight ways around; a burst or a cube laid at a
// point, on each creature it fights.
function placements(map: { terrain: string; width: number; height: number }, area: AreaShape, space: XY[], at: XY, foeSpots: XY[]): Array<{ cells: number[]; toward?: XY; at?: XY }> {
  const shape = area.shape === "cylinder" ? "sphere" : area.shape;
  const reach = Math.max(1, Math.round(area.feet / TILE_FEET));
  const around = (origin: XY) => {
    const aims: XY[] = [];
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx || dy) aims.push({ x: origin.x + dx * reach, y: origin.y + dy * reach });
      }
    }
    return aims.filter((aim) => inBounds(map, aim));
  };
  if (area.self && shape === "sphere") {
    return [{ cells: placementCells(map, area, space, at, at) }];
  }
  if (area.self || shape === "cone" || shape === "line") {
    return space.flatMap((origin) =>
      [...foeSpots, ...around(origin)]
        .filter((aim) => aim.x !== origin.x || aim.y !== origin.y)
        .map((aim) => ({ cells: placementCells(map, area, space, origin, aim), toward: aim })),
    );
  }
  if (shape === "sphere") {
    return foeSpots.map((spot) => ({ cells: placementCells(map, area, space, spot, spot), at: spot }));
  }
  return foeSpots.flatMap((spot) => around(spot).map((aim) => ({ cells: placementCells(map, area, space, spot, aim), at: spot, toward: aim })));
}

type Field = {
  encounter: Encounter;
  enemy: EncounterEnemy;
  foes: Combatant[];
  foeIds: Set<string>;
  allyIds: Set<string>;
  // Who it may not catch: itself, and whoever charmed it (SRD 5.1, Charmed).
  barred: Set<string>;
  routineAverage: number;
};

// The best use of one ability from one square, or null when none is worth
// the turn.
function bestFrom(field: Field, map: { id: string; terrain: string; width: number; height: number }, tokens: BattleToken[], ability: MonsterAbility, area: AreaShape, at: XY, cost: number): Plan | null {
  const space = footprintTiles(at, enemyFootprint(field.enemy));
  const foeSpots = field.foes.flatMap((foe) => {
    const token = tokens.find((entry) => entry.refId === foe.id);
    return token ? [{ x: token.x, y: token.y }] : [];
  });
  const dice = average(ability.damage);
  let best: Plan | null = null;
  for (const placement of placements(map, area, space, at, foeSpots)) {
    const caught = standingIn(map.width, tokens, new Set(placement.cells), { skip: area.self ? field.enemy.id : null, spareParty: false });
    // A pet in the breath is caught, and counts for nothing in its choice: the
    // creature aims at the party, not at their owl.
    const ids = [...caught.enemyIds, ...caught.characterIds];
    if (ids.some((id) => field.barred.has(id))) {
      continue;
    }
    const count: SpecialCatch = { foes: ids.filter((id) => field.foeIds.has(id)).length, allies: ids.filter((id) => field.allyIds.has(id)).length, cost };
    if (!worthUsing(count, { standing: field.foeIds.size, average: dice, routineAverage: field.routineAverage, condition: Boolean(ability.condition) })) {
      continue;
    }
    if (!best || betterCatch(count, best.caught)) {
      best = { ability, caught: count, average: dice, characterIds: [...caught.characterIds, ...caught.petRefs], enemyIds: caught.enemyIds, ...(placement.toward ? { toward: placement.toward } : {}), ...(placement.at ? { at: placement.at } : {}), ...(cost ? { from: at } : {}) };
    }
  }
  return best;
}

const better = (a: Plan, b: Plan | null) => !b || betterCatch(a.caught, b.caught) || (!betterCatch(b.caught, a.caught) && a.average > b.average);

// The squares it could walk to this turn, nearest first. None for a creature
// that would leave a foe's side to get there (the walk draws that foe's
// opportunity attack, and a table's dragon breathes where it stands or
// bites), one lying prone, or one that fears something on the board.
function squaresInReach(field: Field, map: NonNullable<ReturnType<typeof getBattleMapForEncounter>>, tokens: BattleToken[], token: BattleToken): Array<XY & { cost: number }> {
  const { enemy, encounter } = field;
  const mine = enemyFootprint(enemy);
  const beside = field.foes.some((foe) => {
    const theirs = tokens.find((entry) => entry.refId === foe.id);
    return theirs ? footprintDistance(token, mine, theirs, tokenFootprint(theirs)) <= 1 : false;
  });
  const prone = enemy.conditions.some((entry) => isConditionNamed(entry, "prone"));
  const afraid = fearSourcesAt(map.id, enemy.conditions, enemy.conditionMeta as Record<string, ConditionMeta>).length > 0;
  const budget = enemyMoveBudget(encounter, enemy, token).tilesLeft;
  if (beside || prone || afraid || budget <= 0 || enemy.ridesEnemyId) {
    return [];
  }
  const pieces = listTokens(map.id);
  const footprints = footprintLookup(new Map(listEnemies(encounter.id).map((entry) => [entry.id, entry])));
  const reached = reachableTiles(map.terrain, map.width, map.height, occupiedTiles(map, pieces, token, footprints), token, budget, mine, token.movement === "fly", enemyMoveTraits(map.width, pieces, token, encounter.id));
  return [...reached.entries()]
    .map(([index, cost]) => ({ x: index % map.width, y: Math.floor(index / map.width), cost }))
    .sort((a, b) => a.cost - b.cost)
    .slice(0, SQUARES_WEIGHED);
}

// A special aimed at one creature: the foe its turn would attack, within the
// special's reach from where it stands, or after the walk an attack would make.
function aimedAtOne(campaign: Campaign, field: Field, ability: MonsterAbility, targetId: string | undefined, walk: boolean): Plan | null {
  const target = targetId ? field.foes.find((foe) => foe.id === targetId) : undefined;
  if (!target || field.barred.has(target.id)) {
    return null;
  }
  const dice = average(ability.damage);
  const count: SpecialCatch = { foes: 1, allies: 0, cost: 0 };
  if (!worthUsing(count, { standing: field.foeIds.size, average: dice, routineAverage: field.routineAverage, condition: Boolean(ability.condition) })) {
    return null;
  }
  const tiles = Math.max(1, Math.round(specialReachFeet(field.enemy.stats, ability) / TILE_FEET));
  const dry = approachTarget(campaign, field.encounter.id, field.enemy, target.id, { melee: false, ranged: true, reachTiles: 0, rangeTiles: tiles, longRangeTiles: tiles }, null, { dryRun: true });
  if (dry.blocked || (dry.movedTo && !walk)) {
    return null;
  }
  return {
    ability,
    caught: { ...count, cost: dry.movedTo ? 1 : 0 },
    average: dice,
    characterIds: target.kind === "sheet" ? [target.id] : [],
    enemyIds: target.kind === "enemy" ? [target.id] : [],
    ...(dry.movedTo ? { approach: { targetId: target.id, tiles } } : {}),
  };
}

// The best special for the turn: from where it stands first, and only when
// nothing there is worth it, from a square it can walk to (`walk`: it has
// not made its walk yet).
function plan(campaign: Campaign, field: Field, ready: MonsterAbility[], ranked: string[], walk: boolean): Plan | null {
  const { enemy, encounter } = field;
  const map = getBattleMapForEncounter(encounter.id);
  const token = map ? getTokenByRef(map.id, enemy.id) : null;
  let best: Plan | null = null;
  if (!map || !token) {
    // No board places anybody: the foes its turn would attack, as many as
    // the area holds by the table's rule of thumb.
    for (const ability of ready) {
      const targets = ranked.filter((id) => field.foeIds.has(id) && !field.barred.has(id)).slice(0, unplacedCatch(areaOf(enemy, ability)));
      const count: SpecialCatch = { foes: targets.length, allies: 0, cost: 0 };
      const dice = average(ability.damage);
      const found: Plan = { ability, caught: count, average: dice, characterIds: targets.filter((id) => !getEnemy(id)), enemyIds: targets.filter((id) => Boolean(getEnemy(id))) };
      if (worthUsing(count, { standing: field.foeIds.size, average: dice, routineAverage: field.routineAverage, condition: Boolean(ability.condition) }) && better(found, best)) {
        best = found;
      }
    }
    return best;
  }
  const tokens = listStandings(map.id);
  const here = { x: token.x, y: token.y };
  const areas = ready.map((ability) => ({ ability, area: areaOf(enemy, ability) }));
  for (const { ability, area } of areas) {
    const found = area ? bestFrom(field, map, tokens, ability, area, here, 0) : aimedAtOne(campaign, field, ability, ranked[0], false);
    if (found && better(found, best)) {
      best = found;
    }
  }
  if (best || !walk) {
    return best;
  }
  const squares = areas.some((entry) => entry.area) ? squaresInReach(field, map, tokens, token) : [];
  for (const { ability, area } of areas) {
    if (!area) {
      const found = aimedAtOne(campaign, field, ability, ranked[0], true);
      if (found && better(found, best)) {
        best = found;
      }
      continue;
    }
    for (const square of squares) {
      const found = bestFrom(field, map, tokens, ability, area, square, square.cost);
      if (found && better(found, best)) {
        best = found;
      }
    }
  }
  return best;
}

function fieldOf(campaign: Campaign, encounter: Encounter, enemy: EncounterEnemy): Field | null {
  const side = sideOf(encounter, "enemy", enemy.id, enemy);
  // Those it can see: it does not aim at a creature it would have to guess
  // at, though its breath catches whoever stands in it.
  const foes = standingOn(campaign.id, encounter, otherSide(side)).filter((foe) => !unseen(foe));
  if (!foes.length) {
    return null;
  }
  const attacks = (enemy.stats.attacks.length ? enemy.stats.attacks : synthesizeStats(enemy.cr).attacks).filter((attack) => !attack.bonusAction);
  return {
    encounter,
    enemy,
    foes,
    foeIds: new Set(foes.map((foe) => foe.id)),
    allyIds: new Set(standingOn(campaign.id, encounter, side).map((ally) => ally.id).filter((id) => id !== enemy.id)),
    barred: new Set([enemy.id, ...foes.filter((foe) => charmedBy(enemy.conditions, enemy.conditionMeta, foe.id)).map((foe) => foe.id)]),
    routineAverage: plannedSwings(enemy.stats, attacks, null).reduce((sum, swing) => sum + average(swing.damage), 0),
  };
}

function ready(encounter: Encounter, enemy: EncounterEnemy): MonsterAbility[] {
  const ledger = encounter.legendary.abilities?.[enemy.id];
  const now = { turn: turnKey(encounter), round: encounter.round };
  return standInSpecials(enemy.stats).filter((ability) => !abilityRefusal(enemy.displayName, ability, ledger, now));
}

// Plays the creature's special for its turn when one is ready and worth it:
// the lines for the table, or null when its attacks are the turn (none
// ready, nobody worth catching, the walk cut short, the engine's refusal).
// `ranked`: the foes its turn would attack, best first. `name`: how the
// table is told of it (someone unseen stays so).
export function playStandInSpecial(
  campaign: Campaign,
  turn: DmTurn,
  enemyId: string,
  ranked: string[],
  name: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): string[] | null {
  let encounter = getActiveEncounter(campaign.id);
  let enemy = getEnemy(enemyId);
  if (!encounter || !enemy || enemy.status !== "alive") {
    return null;
  }
  const usable = ready(encounter, enemy);
  let field = usable.length ? fieldOf(campaign, encounter, enemy) : null;
  let chosen = field ? plan(campaign, field, usable, ranked, true) : null;
  if (!field || !chosen) {
    return null;
  }
  let movedTo: string | undefined;
  if (chosen.from || chosen.approach) {
    // The walk is the engine's own (move_token's, or an attack's approach):
    // its speed, the ground, the opportunity attacks it draws.
    if (chosen.from) {
      const walked = handleMoveToken(campaign, JSON.stringify({ token: enemy.id, x: chosen.from.x, y: chosen.from.y }), sheets, sheetsById, turn);
      if (walked.error) {
        return null;
      }
    } else if (chosen.approach) {
      const tiles = chosen.approach.tiles;
      const walked = approachTarget(campaign, encounter.id, enemy, chosen.approach.targetId, { melee: false, ranged: true, reachTiles: 0, rangeTiles: tiles, longRangeTiles: tiles });
      if (walked.blocked) {
        return null;
      }
    }
    // Read again: a blow on the way may have dropped it, stopped it short or
    // changed its block (a phase), and what it catches is counted from
    // where it now stands.
    encounter = getActiveEncounter(campaign.id);
    enemy = getEnemy(enemyId);
    if (!encounter || !enemy || enemy.status !== "alive") {
      return null;
    }
    const map = getBattleMapForEncounter(encounter.id);
    const token = map ? getTokenByRef(map.id, enemy.id) : null;
    movedTo = token ? `(${token.x},${token.y})` : undefined;
    const still = ready(encounter, enemy);
    field = still.length ? fieldOf(campaign, encounter, enemy) : null;
    // Only from where it stands now: it has made its walk.
    chosen = field ? plan(campaign, field, still, ranked, false) : null;
    if (!field || !chosen) {
      return null;
    }
  }
  const lines: string[] = [];
  const play = (ability: string) =>
    handleAoeDamage(
      campaign,
      turn,
      JSON.stringify({
        casterEnemyId: enemyId,
        enemyAbility: ability,
        ...(chosen?.characterIds.length ? { characterIds: chosen.characterIds } : {}),
        ...(chosen?.enemyIds.length ? { enemyIds: chosen.enemyIds } : {}),
        ...(chosen?.at ? { atX: chosen.at.x, atY: chosen.at.y } : {}),
        ...(chosen?.toward ? { towardX: chosen.toward.x, towardY: chosen.toward.y } : {}),
      }),
      sheets,
      sheetsById,
    );
  const said = (ability: MonsterAbility, result: Record<string, unknown>, walked?: string) =>
    specialLine({
      name,
      ability: ability.name,
      save: String(result.saveAbility ?? ability.save ?? ""),
      dc: Number(result.dc ?? ability.dc ?? 0),
      ...(ability.damageType ? { type: ability.damageType } : {}),
      rows: Array.isArray(result.results) ? (result.results as SaveRow[]) : [],
      ...(walked ? { movedTo: walked } : {}),
    });
  const result = play(chosen.ability.name);
  if (result.error) {
    return null;
  }
  lines.push(said(chosen.ability, result, movedTo));
  // The second save the same use forces rides on it (ability-entries.ts): on
  // the same creatures, with no action of its own.
  const key = abilityKey(chosen.ability.name);
  const second = (enemy.stats.specials ?? []).find((entry) => entry.partOf && abilityKey(entry.partOf) === key);
  if (second && getActiveEncounter(campaign.id)) {
    const more = play(second.name);
    if (!more.error) {
      lines.push(said(second, more));
    }
  }
  return lines;
}
