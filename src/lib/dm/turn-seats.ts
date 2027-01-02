// Who of a fight stands on the board with no place in the turn order (issue
// 1786): a prisoner in bonds, one lying senseless, a friend of the scene who
// is no fighter. They held a place like anyone, so every round the table read
// that a bound prisoner lost their turn, and a foe looking for the nearest or
// the weakest found them. They can still be struck, and a blast takes them
// with everyone in it; they are given a place once they act, or once what
// kept them out of it is over.
//
// `legendary.aside` holds them all; `legendary.helpless` those of them who
// are out only for as long as they are bound or senseless. Every function
// here changes the encounter it is handed, and the caller saves it. Must not
// import encounter-tools, encounter-spawn or enemy-damage (they call in).

import { getActiveEncounter, listEnemies, patchEnemyConditions, saveEncounter, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { getNpcById, type Npc } from "@/lib/db/npcs";
import { creatureTypeOf } from "@/lib/bestiary/creature-type";
import { incapacitatedBy } from "@/lib/dm/condition-logic";
import { spliceIntoOrder } from "@/lib/dm/encounter-logic";
import { isKnockedOut } from "@/lib/dm/knockout";
import { outWhy, type OutWhy } from "@/lib/dm/ally-turn-logic";
import { allyField } from "@/lib/dm/party-npcs-fight-logic";
import type { NpcState } from "@/lib/dm/npc-state-logic";

const slotOf = (encounter: Encounter, id: string) => encounter.order.findIndex((entry) => entry.kind === "enemy" && entry.enemyId === id);

const without = (ids: string[] | undefined, gone: string) => {
  const left = (ids ?? []).filter((id) => id !== gone);
  return left.length ? left : undefined;
};

function drop(encounter: Encounter, key: "aside" | "helpless" | "due" | "lost", id: string) {
  const left = without(encounter.legendary[key], id);
  if (left) {
    encounter.legendary[key] = left;
  } else {
    delete encounter.legendary[key];
  }
}

// Out of the order. The pointer stays with whoever holds it.
function standAside(encounter: Encounter, id: string, helpless: boolean) {
  encounter.legendary.aside = [...new Set([...(encounter.legendary.aside ?? []), id])];
  if (helpless) {
    encounter.legendary.helpless = [...new Set([...(encounter.legendary.helpless ?? []), id])];
  }
  drop(encounter, "due", id);
  drop(encounter, "lost", id);
  const slot = slotOf(encounter, id);
  if (slot >= 0) {
    encounter.order = encounter.order.filter((_, index) => index !== slot);
    encounter.turnIndex = Math.max(0, encounter.turnIndex - (slot <= encounter.turnIndex ? 1 : 0));
  }
}

// Into the fight, on the count rolled for them as it opened. Before the
// order is locked, the lock reads who takes a turn.
export function takeSeat(encounter: Encounter, row: Pick<EncounterEnemy, "id" | "displayName" | "initiative">) {
  drop(encounter, "aside", row.id);
  drop(encounter, "helpless", row.id);
  if (encounter.orderReady && slotOf(encounter, row.id) < 0) {
    const spliced = spliceIntoOrder(encounter.order, encounter.turnIndex, [{ kind: "enemy", enemyId: row.id, name: row.displayName, initiative: row.initiative ?? 0 }]);
    encounter.order = spliced.order;
    encounter.turnIndex = spliced.turnIndex;
  }
}

// As the fight opens: who of those fielded beside the party takes no turn.
export function openAside(encounter: Encounter, rows: ReadonlyArray<{ id: string; helpless: boolean }>) {
  for (const row of rows) {
    standAside(encounter, row.id, row.helpless);
  }
}

// Whether somebody no longer bound or senseless takes up the fight: not one
// still a prisoner, nor a person with nothing to fight with. A beast's claws
// are its own.
function fightsOn(row: EncounterEnemy): boolean {
  const state = row.npcId ? getNpcById(row.npcId)?.state : undefined;
  return state?.custody !== "captive" && !(state?.disarmed && creatureTypeOf(row.stats) === "humanoid");
}

// Those who can act again since the order was last walked: cut loose, healed.
// Returns the ones who took a place.
export function seatRecovered(encounter: Encounter): string[] {
  const helpless = encounter.legendary.helpless ?? [];
  if (!helpless.length) {
    return [];
  }
  const joined: string[] = [];
  for (const row of listEnemies(encounter.id)) {
    if (!helpless.includes(row.id) || row.status !== "alive" || isKnockedOut(row) || row.currentHp <= 0 || incapacitatedBy(row.conditions)) {
      continue;
    }
    if (fightsOn(row)) {
      takeSeat(encounter, row);
      joined.push(row.displayName);
    } else {
      drop(encounter, "helpless", row.id);
    }
  }
  return joined;
}

// Why each of them has no turn, for the table and the GM.
export function outOfOrder(encounter: Encounter, rows: readonly EncounterEnemy[]): Array<{ id: string; name: string; why: OutWhy }> {
  const aside = new Set(encounter.legendary.aside ?? []);
  return rows.filter((row) => row.status === "alive" && aside.has(row.id)).map((row) => ({ id: row.id, name: row.displayName, why: outWhy(row.conditions) }));
}

const BONDS = ["restrained", "incapacitated"];

// Somebody tied up or cut loose while a fight runs (npc_state): their row
// says so too, and they leave the turn order or take their place in it. The
// record alone changed before, so one just freed stood restrained to the end
// of the fight, and one just tied kept a turn to lose. Returns what to tell
// the GM, or "".
export function bondsInFight(npc: Pick<Npc, "id" | "campaignId">, before: NpcState, after: NpcState): string {
  const encounter = getActiveEncounter(npc.campaignId);
  const row = encounter ? listEnemies(encounter.id).find((enemy) => enemy.npcId === npc.id && enemy.status === "alive") : undefined;
  const tied = (state: NpcState) => Boolean(allyField(state)?.conditions.includes(BONDS[0]));
  if (!encounter || !row || tied(before) === tied(after)) {
    return "";
  }
  if (tied(after)) {
    patchEnemyConditions(row.id, [...new Set([...row.conditions, ...BONDS])]);
    standAside(encounter, row.id, true);
    saveEncounter(encounter);
    return ` In this fight ${row.displayName} is bound: no turn and no place in the order until they are freed.`;
  }
  patchEnemyConditions(row.id, row.conditions.filter((condition) => !BONDS.includes(condition)));
  const joined = seatRecovered(encounter);
  saveEncounter(encounter);
  return joined.length ? ` In this fight ${row.displayName} is free and takes a place in the order.` : "";
}
