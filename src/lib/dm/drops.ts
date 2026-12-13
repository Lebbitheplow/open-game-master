import type { Campaign } from "@/lib/db/campaigns";
import { closeStandInTurn, openStandInTurn, type DmTurn } from "@/lib/db/dm-turns";
import { publishEphemeral } from "@/lib/events";
import { getActiveBoard, getEnemy, listEnemies, patchEnemyHp } from "@/lib/db/encounters";
import { deleteToken, getBattleMapForEncounter, listStandings, type BattleMap } from "@/lib/db/battle-maps";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { dropFeetOf, hasDrop, heldAloft, overDrop } from "@/lib/battlemap/drop-logic";
import { footprintLookup } from "@/lib/battlemap/view";
import { enemyFalls } from "@/lib/dm/enemy-fall";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { openFall } from "@/lib/dm/last-hit";
import { sourceDamage } from "@/lib/dm/roll-card";
import { sheetTarget, thrownSaid } from "@/lib/roll-parts";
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
    if ((token.kind !== "pc" && token.kind !== "enemy") || token.movement === "fly") {
      return false;
    }
    const conditions = token.kind === "pc" ? (getSheetById(token.refId)?.conditions ?? []) : (enemiesById.get(token.refId)?.conditions ?? []);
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

function fall(
  campaign: Campaign,
  turn: DmTurn,
  map: BattleMap,
  encounter: NonNullable<ReturnType<typeof getActiveBoard>>,
  token: ReturnType<typeof listStandings>[number],
  sheets: ReturnType<typeof listSheets>,
  sheetsById: Map<string, ReturnType<typeof listSheets>[number]>,
): string {
  const feet = dropFeetOf(map);
  const where = `(${token.x},${token.y})`;
  if (token.kind === "enemy") {
    const enemy = getEnemy(token.refId);
    if (!enemy) {
      return `${token.name} falls into the chasm at ${where}.`;
    }
    const outcome = enemyFalls(campaign, turn, encounter, enemy, feet, sheets, sheetsById);
    const after = getEnemy(enemy.id);
    // Down there it is out of the fight, alive or not.
    if (after && after.status === "alive") {
      patchEnemyHp(after.id, after.currentHp, "fled");
    }
    const hurt = typeof outcome.fall === "string" ? ` (${outcome.fall})` : "";
    return `${enemy.displayName} falls ${feet} feet into the chasm at ${where}${hurt} and is out of the fight.`;
  }
  const sheet = getSheetById(token.refId);
  if (!sheet) {
    return `${token.name} falls into the chasm at ${where}.`;
  }
  const dice = fallingDamageDice(feet);
  if (dice === "0") {
    return `${sheet.name} drops into the chasm at ${where}, unhurt, and is off the board until the GM places them back.`;
  }
  const rolled = sourceDamage(campaign, turn, fallSource(), { characterId: sheet.id, targets: [sheetTarget(sheet)] }, thrownSaid("fall_into", dice, { type: "bludgeoning", at: feet }));
  const watch = openFall(campaign.id, sheet.id);
  applyPcDamage(campaign, turn.id, getSheetById(sheet.id) ?? sheet, { noCreature: true, amount: rolled.total, type: "bludgeoning", knocksProne: true, reason: "the chasm" });
  watch.close(rolled.total);
  return `${sheet.name} falls ${feet} feet into the chasm at ${where}: ${rolled.total} bludgeoning, prone at the bottom, off the board until the GM places them back.`;
}
