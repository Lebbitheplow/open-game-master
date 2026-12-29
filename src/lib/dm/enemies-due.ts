import { campaignSeats, getFloor, setFloor, type Campaign, type Floor } from "@/lib/db/campaigns";
import { listEnemies, saveEncounter, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { canEnemyAct, enemyActedThisRound } from "@/lib/dm/can-act";
import { coverInEffect } from "@/lib/dm/delegation";
import { hasHumanDm } from "@/lib/dm/viewer";
import { publishPersisted } from "@/lib/events";

// The enemies' turns between two characters' turns.
//
// The pointer rests only on player characters; the enemies between two of
// them act "inside the DM's turn" as the pointer walks past (advanceOrder).
// A person has no turn that follows. Before this, the next player was
// handed the floor the moment the last one ended their turn, nothing told
// the DM the goblins in between were due, and nothing ever played them. The
// AI's turn follows its own end_turn at once (the model plays them, the
// backstop the ones it left), but not a pass made outside it (a player's
// End Turn, the lead's skip, someone leaving): there an enemy after the
// last character was refused to the model once the round wrapped, and
// played by nobody.
//
// So the pointer passing enemies who can act holds the floor (the fight's
// floor is kept under the hold, as a lead's hold keeps it), and the fight
// remembers who is due; the next player waits for them, End Turn included.
// A person plays them from the console or has the server play them, then
// hands the turn on; the AI's next turn reads them in the pass's table note
// and in GAME STATE (src/lib/dm/prompt.ts), may play them, and its end plays
// the rest (src/lib/dm/encounter-tools.ts advanceAfterTurn). Releasing the
// hold any other way hands it on too (src/lib/dm/initiative.ts).

// How the AI plays the enemies it is handed, said the same way by end_turn's
// result and by GAME STATE's line for the enemies due, so the two cues
// cannot drift. One enemy_attack is the whole Attack action: it walks the
// enemy into reach (src/lib/dm/enemy-approach.ts) and makes every swing of
// a Multiattack (src/lib/dm/enemy-profile.ts plannedSwings).
// An enemy left to the backstop is not the narration's to tell: in issue 931
// the model wrote the guard hitting the hero with no call, copying the round
// before, and the backstop's real swing after it missed.
export const ENEMY_TURNS_CUE =
  "Play each in order, one action apiece: enemy_attack (it walks the enemy into reach and makes every swing of a Multiattack), or cast_at_player / aoe_damage with casterEnemyId and enemyAbility or spell. Then narrate and stop; any you leave make their default attack after your narration, so never narrate an enemy you leave.";

// Whether a person is playing the monsters right now: a human DM in the seat
// and no AI cover stretch answering for them.
export function personRunsTable(campaign: Campaign): boolean {
  if (!hasHumanDm(campaignSeats(campaign))) {
    return false;
  }
  return !coverInEffect(campaign.gameSettings.dmMode, campaign.gameSettings.dmAssist, campaign.dmCover);
}

// Called once the pointer has moved (or the order has locked). Records the
// enemies due before the player now up and holds the floor for them.
// Returns the ids recorded.
export function holdForEnemies(campaign: Campaign | null, encounter: Encounter, enemyIds: string[]): string[] {
  if (!campaign) {
    return [];
  }
  const enemies = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const due = [...new Set(enemyIds)].filter((id) => {
    const enemy = enemies.get(id);
    return Boolean(enemy && !keepsAside(encounter, id) && canEnemyAct({ enemy, encounter, kind: "action" }).ok);
  });
  noteLostTurns(encounter, enemyIds, enemies);
  // Added to, never replaced: the enemies an earlier pass left due are owed
  // their turns still (a pass that goes on from someone who left as their
  // turn began holds both legs).
  const owed = [...new Set([...enemiesDue(encounter), ...due])];
  if (owed.length) {
    encounter.legendary.due = owed;
  }
  saveEncounter(encounter);
  if (!due.length) {
    return due;
  }
  const floor = getFloor(campaign.id);
  if (floor.mode === "initiative") {
    const held: Floor = { mode: "hold", next: floor };
    setFloor(campaign.id, held);
    publishPersisted(campaign.id, "floor_changed", { floor: held });
  }
  return due;
}

// One walked past while it could not act lost its turn: no hold for it, and
// no name among those who act, but a line saying so (issue #666: it passed
// in silence). Recorded on the encounter, which the caller saves. A pass
// that turns the round over records the ones it walked before the wrap
// before the new round can free them (issue 713).
export function noteLostTurns(
  encounter: Encounter,
  enemyIds: string[],
  enemies = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy])),
) {
  const lost = [...new Set(enemyIds)].filter((id) => {
    const enemy = enemies.get(id);
    const allowed = enemy ? canEnemyAct({ enemy, encounter, kind: "action" }) : null;
    return Boolean(allowed && !allowed.ok && allowed.reason === "incapacitated");
  });
  if (lost.length) {
    encounter.legendary.lost = [...new Set([...(encounter.legendary.lost ?? []), ...lost])];
  }
}

// A friend at the party's side who is no fighter (party-npcs-fight.ts): the
// pass walks by them, and nobody is asked, or woken, to play them.
export function keepsAside(encounter: Pick<Encounter, "legendary">, id: string): boolean {
  return encounter.legendary.aside?.includes(id) ?? false;
}

export function enemiesDue(encounter: Encounter): string[] {
  return encounter.legendary.due ?? [];
}

// The pointer is moving on, so the turns of the enemies due before it are
// over: the ones still owed their action stay due, and the rest are not.
// Run before a walk that may turn the round over. In issue 1145 the model
// played the goblins due before a companion and then the companion, whose
// turn ended the round in the same reply. The goblins were still listed,
// the new round gave them their action back, and the backstop played them
// again before the hero's turn. One a condition stopped after the pass named
// it loses its turn, and is noted for its line (issue #666). The caller
// saves the encounter. Returns the ids still owed.
export function settleDue(encounter: Encounter): string[] {
  const due = enemiesDue(encounter);
  if (!due.length) {
    return due;
  }
  const enemies = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  const owed = due.filter((id) => {
    const enemy = enemies.get(id);
    return Boolean(enemy && canEnemyAct({ enemy, encounter, kind: "action" }).ok);
  });
  noteLostTurns(
    encounter,
    due.filter((id) => !enemyActedThisRound(encounter, id)),
    enemies,
  );
  if (owed.length) {
    encounter.legendary.due = owed;
  } else {
    delete encounter.legendary.due;
  }
  return owed;
}

// The enemies due that still have their action this round (the round's
// ledger, whoever played them): no character's turn ends before theirs,
// whether End Turn or end_turn ends it.
export function enemiesOwedTurn(encounter: Encounter): EncounterEnemy[] {
  const enemies = new Map(listEnemies(encounter.id).map((enemy) => [enemy.id, enemy]));
  return enemiesDue(encounter).flatMap((id) => {
    const enemy = enemies.get(id);
    return enemy && canEnemyAct({ enemy, encounter, kind: "action" }).ok ? [enemy] : [];
  });
}
