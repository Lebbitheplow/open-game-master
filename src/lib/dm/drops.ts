import type { Campaign } from "@/lib/db/campaigns";
import { closeStandInTurn, openStandInTurn, type DmTurn } from "@/lib/db/dm-turns";
import { publishEphemeral } from "@/lib/events";
import { getActiveBoard, getEnemy, listEnemies, patchEnemyHp } from "@/lib/db/encounters";
import { deleteToken, getBattleMapForEncounter, getTokenByRef, listStandings, type BattleMap } from "@/lib/db/battle-maps";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { dropFeetOf, hasDrop, heldAloft, inPit, overDrop } from "@/lib/battlemap/drop-logic";
import { PIT_FEET, type XY } from "@/lib/battlemap/types";
import { footprintLookup } from "@/lib/battlemap/view";
import { enemyFalls } from "@/lib/dm/enemy-fall";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { openFall } from "@/lib/dm/last-hit";
import { sourceDamage } from "@/lib/dm/roll-card";
import { keptTarget, sheetTarget, thrownSaid } from "@/lib/roll-parts";
import { isPetToken } from "@/lib/battlemap/pet-ref";
import { layPetCondition } from "@/lib/dm/pet-condition-lay";
import { petOfRef } from "@/lib/dm/pet-on-board";
import { hurtPet } from "@/lib/dm/pet-tools";
import { fallSource } from "@/lib/roll-sources";
import { fallingDamageDice } from "@/lib/srd/hazards";

// A creature over the drop falls (TERRAIN.chasm, docs/mirror-canyon-audit-
// 2026-12-13.md). Every door that can leave a creature there asks here once
// it has put it there: a walk that stepped off the edge, a jump that landed
// on open air, a shove, a push, a pull, a drag, a flight that ended, ground
// that gave way. One scan of the board, so a door that forgot one creature
// cannot leave it standing on nothing.
//
// The fall is the one a pit trap's is (trap-run.ts): falling damage for the
// map's drop depth (SRD 5.1: 1d6 per 10 feet, at most 20d6), rolled by the
// server and landed through the same engines, so Feather Fall and Slow Fall
// answer it (last-hit.ts openFall) and the roll is in the log for the GM
// and the table. The chasm is too deep to climb out of in a fight, so the
// creature lands prone at the bottom and its token leaves the board: an
// enemy has left the fight, and a character is the GM's to place back once
// they climb out.
//
// The lines say what happened, for whichever door made the fall to hand on
// (a walk's toast, a tool's result). `turn`: the GM turn the fall is part of,
// when a tool made it; otherwise the engine opens its own for the rolls.
export function settleDrops(campaign: Campaign, turn?: DmTurn): string[] {
  const encounter = getActiveBoard(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  if (!encounter || !map || !hasDrop(map.terrain)) {
    return [];
  }
  const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const footprintOf = footprintLookup(enemiesById);
  const falling = listStandings(map.id).filter((token) => {
    if ((token.kind !== "pc" && token.kind !== "enemy" && !isPetToken(token)) || token.movement === "fly") {
      return false;
    }
    const conditions = conditionsOn(token, enemiesById);
    if (heldAloft(conditions)) {
      return false;
    }
    if (token.kind === "enemy" && enemiesById.get(token.refId)?.status !== "alive") {
      return false;
    }
    return overDrop(map.terrain, map.width, map.height, token, footprintOf(token));
  });
  if (!falling.length) {
    return [];
  }
  const lines: string[] = [];
  const rolls = turn ?? openStandInTurn(campaign.id);
  try {
    const sheets = listSheets(campaign.id);
    const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
    for (const token of falling) {
      lines.push(fall(campaign, rolls, map, encounter, token, sheets, sheetsById));
    }
    // A rider and the mount under them share one token (listStandings): it
    // leaves the board once, after both have fallen.
    for (const id of new Set(falling.map((token) => token.id))) {
      deleteToken(id);
    }
  } finally {
    if (!turn) {
      closeStandInTurn(rolls);
    }
  }
  publishEphemeral(campaign.id, "battle_map_updated", {});
  publishEncounter(campaign.id);
  return lines;
}

// A creature that a floor dropped into a pit, or a push sent over its edge,
// falls the pit's ten feet and stays in it, prone and still in the fight: it
// climbs out on its own turn. `refIds` are the ones that fell; whoever flies
// or is held aloft does not.
export function fallIntoPit(campaign: Campaign, refIds: readonly string[], turn?: DmTurn): string[] {
  const encounter = getActiveBoard(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  if (!encounter || !map || !refIds.length) {
    return [];
  }
  const enemiesById = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const footprintOf = footprintLookup(enemiesById);
  const falling = listStandings(map.id).filter((token) => {
    if (!refIds.includes(token.refId) || token.movement === "fly" || (token.kind === "enemy" && enemiesById.get(token.refId)?.status !== "alive")) {
      return false;
    }
    const conditions = conditionsOn(token, enemiesById);
    return !heldAloft(conditions) && inPit(map.terrain, map.width, map.height, token, footprintOf(token));
  });
  if (!falling.length) {
    return [];
  }
  const rolls = turn ?? openStandInTurn(campaign.id);
  try {
    const sheets = listSheets(campaign.id);
    const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
    return falling.map((token) => fall(campaign, rolls, map, encounter, token, sheets, sheetsById, PIT_FEET));
  } finally {
    if (!turn) {
      closeStandInTurn(rolls);
    }
    publishEncounter(campaign.id);
  }
}

// A push or a pull over the edge of a pit: the creature falls in. One that
// was already down there is only shoved along its floor.
export function pushedIntoPit(campaign: Campaign, refId: string, from: XY, turn?: DmTurn): string[] {
  const encounter = getActiveBoard(campaign.id);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, refId) : null;
  if (!map || !token) {
    return [];
  }
  const footprint = footprintLookup(new Map(listEnemies(map.encounterId).map((enemy) => [enemy.id, enemy])))(token);
  return inPit(map.terrain, map.width, map.height, from, footprint) ? [] : fallIntoPit(campaign, [refId], turn);
}

const conditionsOn = (token: { kind: string; refId: string }, enemiesById: Map<string, { conditions: string[] }>): string[] =>
  token.kind === "pc" ? (getSheetById(token.refId)?.conditions ?? []) : (enemiesById.get(token.refId)?.conditions ?? petOfRef(token.refId)?.pet.conditions ?? []);

function fall(
  campaign: Campaign,
  turn: DmTurn,
  map: BattleMap,
  encounter: NonNullable<ReturnType<typeof getActiveBoard>>,
  token: ReturnType<typeof listStandings>[number],
  sheets: ReturnType<typeof listSheets>,
  sheetsById: Map<string, ReturnType<typeof listSheets>[number]>,
  // A pit's depth: they land in it and stay on the board. Absent, the chasm.
  pitFeet?: number,
): string {
  const feet = pitFeet ?? dropFeetOf(map);
  const into = pitFeet ? "pit" : "chasm";
  const where = `(${token.x},${token.y})`;
  if (token.kind === "enemy") {
    const enemy = getEnemy(token.refId);
    if (!enemy) {
      return `${token.name} falls into the ${into} at ${where}.`;
    }
    const outcome = enemyFalls(campaign, turn, encounter, enemy, feet, sheets, sheetsById);
    const after = getEnemy(enemy.id);
    if (pitFeet) {
      const hurt = typeof outcome.fall === "string" ? ` (${outcome.fall})` : "";
      return `${enemy.displayName} falls ${feet} feet into the pit at ${where}${hurt}${after?.status === "alive" ? " and has to climb out" : ""}.`;
    }
    // Down there it is out of the fight, alive or not.
    if (after && after.status === "alive") {
      patchEnemyHp(after.id, after.currentHp, "fled");
    }
    const hurt = typeof outcome.fall === "string" ? ` (${outcome.fall})` : "";
    return `${enemy.displayName} falls ${feet} feet into the chasm at ${where}${hurt} and is out of the fight.`;
  }
  const own = petOfRef(token.refId);
  if (own) {
    // A pet out of the fight for good would be a bond ended by a ledge: it
    // takes the fall, and makes its way back to its owner's side
    // (pet-token.ts settlePetTokens).
    const rolled = sourceDamage(campaign, turn, fallSource(), { characterId: own.owner.id, targets: [keptTarget("pet", own.pet)] }, thrownSaid("fall", fallingDamageDice(feet), { type: "bludgeoning", at: feet }));
    const hurt = hurtPet(campaign, own.owner, own.pet, { parts: [{ amount: rolled.total, type: "bludgeoning" }], magical: false });
    const left = petOfRef(token.refId)?.pet;
    if (left && left.hp > 0) {
      layPetCondition(campaign, own.owner, left, { condition: "prone", magical: false });
    }
    return `${own.pet.name} falls ${feet} feet into the ${into} at ${where}: ${Number(hurt.damage) || 0} bludgeoning${typeof hurt.vanished === "string" ? `. ${hurt.vanished}` : pitFeet ? ", prone at the bottom." : `, and makes its way back up to ${own.owner.name}.`}`;
  }
  const sheet = getSheetById(token.refId);
  if (!sheet) {
    return `${token.name} falls into the ${into} at ${where}.`;
  }
  const dice = fallingDamageDice(feet);
  if (dice === "0") {
    return `${sheet.name} drops into the ${into} at ${where}, unhurt${pitFeet ? "" : ", and is off the board until the GM places them back"}.`;
  }
  // "fall", not "fall_into": that sentence names a trap, and here there is none.
  const rolled = sourceDamage(campaign, turn, fallSource(), { characterId: sheet.id, targets: [sheetTarget(sheet)] }, thrownSaid("fall", dice, { type: "bludgeoning", at: feet }));
  const watch = openFall(campaign.id, sheet.id);
  applyPcDamage(campaign, turn.id, getSheetById(sheet.id) ?? sheet, { noCreature: true, amount: rolled.total, type: "bludgeoning", knocksProne: true, reason: `the ${into}` });
  watch.close(rolled.total);
  return pitFeet
    ? `${sheet.name} falls ${feet} feet into the pit at ${where}: ${rolled.total} bludgeoning, prone at the bottom, and has to climb out.`
    : `${sheet.name} falls ${feet} feet into the chasm at ${where}: ${rolled.total} bludgeoning, prone at the bottom, off the board until the GM places them back.`;
}
