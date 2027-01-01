// The turns that begin as the initiative pointer lands: every combatant from
// the one after the last turn to the one it rests on. Each gets its reaction
// back, what lasted until the start of its turn ends, and what its turn's
// start brings happens (Survivor, Spirit Guardians, Regeneration).
//
// The pointer's walk (encounter-tools.ts advancePointer) and the opening of a
// fight both come here. The opening set the pointer by itself and began
// nobody's turn: the first turn of a fight gave a Champion no Survivor, burned
// nobody in a paladin's aura, and a Shield cast against the enemies ahead of
// the first character ran on through that character's own turn.

import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, getEncounter, orderEntryId, saveEncounter, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { canEnemyAct, markEnemyActed } from "@/lib/dm/can-act";
import { startTurnConditions, turnHoldKeys } from "@/lib/dm/condition-tick";
import { comeThroughDoor } from "@/lib/dm/fight-away";
import { castingTurnBudget } from "@/lib/dm/long-casting";
import { turnStartEffects } from "@/lib/dm/turn-start-effects";
import { PET_REACTION_PREFIX, VIGILANT_PREFIX } from "@/lib/srd/authored-effects-more";
import type { TurnBudget } from "@/lib/dm/action-budget";

export type TurnsBeginning = {
  // Everyone whose turn begins, in order; the pointer lands on `landing`.
  starting: string[];
  // Null when the walk stopped before reaching anybody's turn.
  landing: string | null;
  // The enemies among them whose turns are played after the pointer lands.
  handedOut: string[];
  enemiesById: Map<string, EncounterEnemy>;
  // The turn that ended just before, null when none did (a fight opening).
  endedTurn: { budget: TurnBudget | null } | null;
  // What ended with that turn, posted first.
  endedLines: string[];
};

// The saves rolled as turns end and begin may cost a reaction (a companion's
// Flash of Genius, after-roll-settle.ts), which is written on the stored row
// while the encounter in hand is still to be saved over it: the reaction came
// back the moment it was spent. Runs those saves, and puts what they newly
// spent on the encounter in hand.
export function keepingReactions<T>(encounter: Encounter, saves: () => T): T {
  const before = getEncounter(encounter.id)?.reactionsUsed ?? [];
  const result = saves();
  const spent = (getEncounter(encounter.id)?.reactionsUsed ?? []).filter((id) => !before.includes(id) && !encounter.reactionsUsed.includes(id));
  if (spent.length) encounter.reactionsUsed = [...encounter.reactionsUsed, ...spent];
  return result;
}

// Changes the encounter in hand, which the caller saves. Returns the enemies
// that could not act as their turn came.
export function beginTurnsOf(campaign: Campaign, encounter: Encounter, turns: TurnsBeginning): string[] {
  const { starting, landing, handedOut, enemiesById } = turns;
  // The character landed on after enemies this walk hands out, who act
  // first: their turn begins once those enemies have acted
  // (src/lib/dm/held-turn.ts). Until then their spent reaction stays spent
  // and what lasts until the start of their turn holds, so a Shield cast
  // against those enemies no longer runs on through the character's turn.
  const heldTurn =
    landing &&
    !enemiesById.has(landing) &&
    handedOut.some((id) => {
      const enemy = enemiesById.get(id);
      return Boolean(enemy && canEnemyAct({ enemy, encounter, kind: "action" }).ok);
    })
      ? landing
      : null;
  // A reaction comes back at the start of its owner's turn, and what lasted
  // until that turn (Dodge, Shield) ends with it.
  // Vigilant Defender's per-turn reactions ("vigilant:<id>:<mover>") come
  // back with the defender's own turn too.
  const startsNow = starting.filter((id) => id !== heldTurn);
  encounter.reactionsUsed = encounter.reactionsUsed.filter(
    (id) => !startsNow.includes(id) && !startsNow.some((owner) => id.startsWith(`${VIGILANT_PREFIX}${owner}:`) || id.startsWith(`${PET_REACTION_PREFIX}${owner}:`)),
  );
  const { lostTurns } = keepingReactions(encounter, () => startTurnConditions(campaign, encounter, starting, turns.endedTurn, heldTurn ? [heldTurn] : []));
  if (heldTurn) {
    encounter.legendary.turnStart = heldTurn;
  } else if (landing) {
    // Behind a door they can open, they open it now it is their turn.
    comeThroughDoor(campaign, encounter, landing);
  }
  // What the turns now starting bring, posted as one table note
  // (src/lib/dm/turn-start-effects.ts).
  keepingReactions(encounter, () => turnStartEffects(campaign, encounter, starting, enemiesById, turns.endedLines));
  // What holds the enemies walked past now that their turns have begun,
  // read after what their turns' starts lay: the saves at the next move are
  // against these only.
  const walked = encounter.legendary.walked ?? [];
  if (walked.length) {
    encounter.legendary.walkedHolds = turnHoldKeys(campaign, encounter.id, walked);
  } else {
    delete encounter.legendary.walkedHolds;
  }
  return lostTurns;
}

// An enemy handed its turn while it could not act lost that turn, though
// what held it may end as the turn landed on begins (condition-tick.ts):
// a stun of one round from that character's turn has cost the turn it was
// meant to cost, and the creature does not take it once freed.
export function costLostTurns(encounter: Encounter, lostTurns: string[], handedOut: string[]) {
  for (const id of lostTurns.filter((each) => handedOut.includes(each))) {
    markEnemyActed(encounter, id);
    encounter.legendary.lost = [...new Set([...(encounter.legendary.lost ?? []), id])];
  }
}

// The saves rolled as turns begin write the encounter row themselves (a
// Legendary Resistance spent, the failed save legendary_resist answers);
// the row the caller saves must carry them. Resistances only ever go down
// in a fight, so the lower count is the true one; the actions are this
// move's own (a creature whose turn began refilled them here).
export function carryStoredSaves(encounter: Encounter) {
  const stored = getEncounter(encounter.id);
  if (!stored) {
    return;
  }
  for (const [id, pool] of Object.entries(stored.legendary.pools)) {
    const own = encounter.legendary.pools[id];
    encounter.legendary.pools[id] = own ? { ...own, resistances: Math.min(own.resistances, pool.resistances) } : pool;
  }
  if (stored.legendary.failedSave) {
    encounter.legendary.failedSave = stored.legendary.failedSave;
  }
}

// The first turns of a fight, once its order is locked and saved: those of
// the enemies and the fallen ahead of the first character, and that
// character's own. `lostRound`: the whole party was surprised, so every turn
// of round 1 has begun as well (openAfterAmbush). No turn ended before them,
// so a rage begun before the fight is not asked what it was fed. Saves the
// encounter, and says whether the fight still runs.
export function beginFirstTurns(campaign: Campaign, encounter: Encounter, enemies: EncounterEnemy[], lostRound = false): boolean {
  const enemiesById = new Map(enemies.map((enemy) => [enemy.id, enemy]));
  // A controlled mount's turn is its rider's (enemy-riders.ts).
  const withMounts = (ids: string[]) => {
    const each = [...new Set(ids)];
    return [...enemies.filter((enemy) => enemy.ledBy && enemy.status === "alive" && each.includes(enemy.ledBy)).map((enemy) => enemy.id), ...each];
  };
  const all = encounter.order.map(orderEntryId);
  const landing = all[encounter.turnIndex];
  const ahead = all.slice(0, encounter.turnIndex).filter((id) => enemiesById.has(id));
  if (lostRound) {
    beginTurnsOf(campaign, encounter, { starting: withMounts(all), landing: null, handedOut: [], enemiesById, endedTurn: null, endedLines: [] });
  }
  // Nobody walked past leaves no list, as a fight saved without one reads.
  if (ahead.length) encounter.legendary.walked = ahead;
  else delete encounter.legendary.walked;
  const starting = withMounts(all.slice(0, encounter.turnIndex + 1));
  // The ambushers ahead of nobody in the order act before the first turn too:
  // they are owed the round the party lost.
  const handedOut = lostRound ? all.filter((id) => enemiesById.has(id)) : ahead;
  costLostTurns(encounter, beginTurnsOf(campaign, encounter, { starting, landing, handedOut, enemiesById, endedTurn: null, endedLines: [] }), ahead);
  carryStoredSaves(encounter);
  encounter.turnBudget = castingTurnBudget(encounter, landing) ?? encounter.turnBudget;
  // What the first turns brought may have ended the fight (the last foe
  // falls to the light it stood in): the row that ended it stands.
  if (getActiveEncounter(campaign.id)?.id !== encounter.id) {
    return false;
  }
  saveEncounter(encounter);
  return true;
}
