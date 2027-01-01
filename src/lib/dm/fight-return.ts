import type { Campaign } from "@/lib/db/campaigns";
import { effectsUpdate } from "@/lib/db/active-effects";
import { getBattleMapForEncounter, getTokenByRef, insertToken, listTokens, type BattleMap } from "@/lib/db/battle-maps";
import { getDatabase, parseJson } from "@/lib/db/core";
import { getActiveEncounter, getEnemy, listEnemies, saveEncounter, turnKey, type Encounter, type EncounterEnemy, type OrderEntry } from "@/lib/db/encounters";
import { forgetRemoval, getRemoval, type FightRemoval } from "@/lib/db/fight-removals";
import { getSheetById } from "@/lib/db/sheets";
import { deleteRow, insertRow, readRow, writeRow, type KeptRow, type Row } from "@/lib/db/turn-rows";
import { enemyFootprint } from "@/lib/battlemap/footprint";
import { nearestOpenTile } from "@/lib/battlemap/paint";
import { footprintLookup, occupiedTiles } from "@/lib/battlemap/view";
import { publishPersisted } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import { holdForEnemies, personRunsTable } from "@/lib/dm/enemies-due";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { unseatLedMounts } from "@/lib/dm/enemy-riders";
import { instancesOf, removeConditionInstances, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { freeName, heldRowsBack, ownRow, owedInTurn, seatBack, type HeldPlan } from "@/lib/dm/fight-removal-logic";
import { nameForTheTable, saveFight, sayAtTheFight, spellsHeld, tellWaitingTurn } from "@/lib/dm/fight-removal";
import { releaseGrapplesOutOfReach } from "@/lib/dm/grapple";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";

// The Undo of "Take out of the fight" (fight-removal.ts): the creature is back
// where it stood, with the hit points, conditions and initiative it had, for
// as long as the fight runs.
//
// What it held on others comes back with it while the turn it left on still
// runs, and only where nobody has touched it since: a grapple, a rider's seat,
// a spell's area. Later than that the fight has moved on without it, and it
// comes back holding nothing, on foot. What was only a moment of the fight (a
// roll waiting on its player, a hit still open to a reaction) is not dealt
// again.

const LINKS = ["rides_enemy_id", "led_by_enemy_id"];
const same = (a: unknown, b: unknown) => (a ?? "") === (b ?? "");

function applyHeld(plan: HeldPlan) {
  plan.deletes.forEach((entry) => deleteRow(entry.table, entry.rowId));
  plan.inserts.forEach((entry) => insertRow(entry.table, entry.row));
  plan.updates.forEach((entry) => writeRow(entry.table, entry.rowId, entry.values));
}

// Whether it can sit its mount, or carry its rider, again: the other of the
// two is standing, has no other partner since, and the token they shared is
// as its going left it.
function pairStands(id: string, row: Row, plan: HeldPlan, rows: readonly KeptRow[]): boolean {
  const mountId = typeof row.rides_enemy_id === "string" ? row.rides_enemy_id : "";
  if (mountId) {
    const mount = getEnemy(mountId);
    const token = rows.find((kept) => kept.table === "battle_tokens" && ownRow(kept, id));
    const now = token ? readRow("battle_tokens", token.rowId) : null;
    const steered = rows.find((kept) => kept.table === "encounter_enemies" && kept.rowId === mountId);
    return (
      mount?.status === "alive" &&
      !listEnemies(mount.encounterId).some((other) => other.ridesEnemyId === mountId) &&
      (!token || same(now?.ref_id, mountId)) &&
      (!steered || plan.updates.some((entry) => entry.rowId === mountId && "led_by_enemy_id" in entry.values))
    );
  }
  return plan.updates.some((entry) => entry.table === "encounter_enemies" && entry.values.rides_enemy_id === id && getEnemy(entry.rowId)?.status === "alive");
}

function withoutLinks(plan: HeldPlan): HeldPlan {
  return {
    ...plan,
    updates: plan.updates.map((entry) =>
      entry.table === "encounter_enemies" ? { ...entry, values: Object.fromEntries(Object.entries(entry.values).filter(([column]) => !LINKS.includes(column))) } : entry,
    ),
  };
}

// The conditions it comes back with: all it had, but for a hold whose caster
// has let go of the spell since.
function conditionsNow(row: Row, removal: FightRemoval, campaignId: string): Row {
  const now = spellsHeld(campaignId, removal.encounterId);
  const lapsed = (source?: string, spell?: string) => {
    const held = source ? removal.snapshot.spells[source] : undefined;
    return Boolean(held && spell && textKey(held) === textKey(spell) && textKey(now[source ?? ""] ?? "") !== textKey(held));
  };
  let conditions = parseJson<string[]>(String(row.conditions_json ?? "[]"), []);
  let meta = parseJson<ConditionMetaMap>(String(row.condition_meta_json ?? "{}"), {});
  for (const name of [...conditions]) {
    if (instancesOf(meta[name]).some((entry) => lapsed(entry.source, entry.spell))) {
      const cleared = removeConditionInstances(conditions, meta, name, (entry) => lapsed(entry.source, entry.spell));
      conditions = cleared.conditions;
      meta = cleared.meta;
    }
  }
  return { ...row, conditions_json: JSON.stringify(conditions), condition_meta_json: JSON.stringify(meta) };
}

// Its square, or the nearest open one to it: somebody may stand there now,
// and the board may have been changed for another.
function spotFor(map: BattleMap, enemy: EncounterEnemy, stood: { x: number; y: number }) {
  const footprints = footprintLookup(new Map(listEnemies(enemy.encounterId).map((entry) => [entry.id, entry])));
  const from = { x: Math.min(stood.x, map.width - 1), y: Math.min(stood.y, map.height - 1) };
  return nearestOpenTile(map.terrain, map.width, map.height, from, occupiedTiles(map, listTokens(map.id), null, footprints), enemyFootprint(enemy));
}

function standAgain(campaign: Campaign, enemy: EncounterEnemy, removal: FightRemoval) {
  const renamed = enemy.displayName !== removal.name;
  const map = getBattleMapForEncounter(enemy.encounterId);
  const { stood, rows } = removal.snapshot;
  if (!map || !stood || getTokenByRef(map.id, enemy.id)) {
    return;
  }
  const spot = spotFor(map, enemy, stood);
  const token = rows.find((kept) => kept.table === "battle_tokens" && ownRow(kept, enemy.id))?.before;
  if (token && map.id === stood.mapId) {
    // A mount has the token they shared now, so its rider needs a new one.
    const id = readRow("battle_tokens", String(token.id)) ? crypto.randomUUID() : token.id;
    insertRow("battle_tokens", { ...token, id, ref_id: enemy.id, ...(renamed ? { name: enemy.displayName } : {}), x: spot.x, y: spot.y });
    return;
  }
  insertToken({ mapId: map.id, campaignId: campaign.id, kind: "enemy", refId: enemy.id, name: enemy.displayName, x: spot.x, y: spot.y, hidden: removal.hidden });
}

function entryFor(fight: Encounter, enemy: EncounterEnemy, removal: FightRemoval): OrderEntry | null {
  if (!fight.orderReady || enemy.ledBy) {
    return null;
  }
  const { slot: { entry: slot } = { entry: undefined }, aside } = removal.snapshot.traces;
  // Out of the order when they went (turn-seats.ts), and out of it still.
  if (aside && !slot) {
    return null;
  }
  return { ...(slot ?? { initiative: enemy.initiative ?? 0 }), kind: "enemy", enemyId: enemy.id, name: enemy.displayName } as OrderEntry;
}

export function putBackInFight(campaign: Campaign, enemyId: string): { name: string; hidden: boolean } | null {
  const fight = getActiveEncounter(campaign.id);
  const removal = fight ? getRemoval(fight.id, enemyId) : null;
  const row = removal?.snapshot.rows.find((kept) => kept.table === "encounter_enemies" && kept.rowId === enemyId)?.before;
  if (!fight || !removal || !row) {
    return null;
  }
  const { rows, turn, traces } = removal.snapshot;
  const sameTurn = turnKey(fight) === turn;
  const touched = getDatabase().transaction(() => {
    let plan = sameTurn ? heldRowsBack(rows, enemyId, readRow) : { updates: [], inserts: [], deletes: [] };
    const paired = sameTurn && pairStands(enemyId, row, plan, rows);
    if (!paired) {
      plan = withoutLinks(plan);
    }
    const name = freeName(
      String(row.display_name),
      listEnemies(fight.id).map((other) => other.displayName),
    );
    insertRow("encounter_enemies", {
      ...conditionsNow(row, removal, campaign.id),
      display_name: name,
      ...(paired ? {} : { rides_enemy_id: "", led_by_enemy_id: "" }),
      ...(sameTurn ? {} : { concentration: null, concentration_rounds: null }),
    });
    applyHeld(plan);
    rows.filter((kept) => kept.table === "active_effects" && ownRow(kept, enemyId) && kept.before).forEach((kept) => insertRow("active_effects", kept.before as Row));
    const token = rows.find((kept) => kept.table === "battle_tokens" && ownRow(kept, enemyId));
    if (paired && token?.before && token.after) {
      writeRow("battle_tokens", token.rowId, { ref_id: token.before.ref_id, name: token.before.name });
    }
    const enemy = getEnemy(enemyId);
    if (!enemy) {
      return null;
    }
    standAgain(campaign, enemy, removal);
    const now = getActiveEncounter(campaign.id) ?? fight;
    // The pass that walked past it is over once the pointer has moved on.
    const seated = seatBack(now, enemyId, sameTurn ? traces : { ...traces, walked: undefined }, entryFor(now, enemy, removal));
    unseatLedMounts(seated);
    saveFight(seated);
    forgetRemoval(removal.id);
    return { name, enemy, sheets: plan.updates.filter((entry) => entry.table === "character_sheets").map((entry) => entry.rowId) };
  })();
  if (!touched) {
    return null;
  }
  for (const id of touched.sheets) {
    const sheet = getSheetById(id);
    if (sheet) {
      publishPersisted(campaign.id, "sheet_updated", { sheet });
    }
  }
  // Its turn, still owed when it went, is owed again to a GM who takes the
  // slip back at once. The AI's table has gone on to the turn after it, and
  // the creature acts when its count comes round.
  const now = getActiveEncounter(campaign.id);
  if (now && sameTurn && traces.due && !(traces.acted?.took && traces.acted.round === now.round) && personRunsTable(campaign)) {
    if (holdForEnemies(campaign, now, [enemyId]).length) {
      now.legendary.due = owedInTurn(now.legendary.due ?? [], enemyId, traces.due);
      saveEncounter(now);
    }
  }
  // A grip on it, or of its, whose two no longer stand within reach.
  releaseGrapplesOutOfReach(campaign);
  tellWaitingTurn(campaign, `${touched.name} is back in the fight, as it was.`);
  if (!removal.hidden) {
    sayAtTheFight(campaign, `${nameForTheTable(touched.enemy)} is back in the fight.`);
  }
  publishPersisted(campaign.id, "effects_updated", effectsUpdate(campaign.id));
  publishEncounter(campaign.id);
  publishBattleMapUpdate(campaign.id);
  return { name: touched.name, hidden: removal.hidden };
}
