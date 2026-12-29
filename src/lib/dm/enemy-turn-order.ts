// An enemy acts on its own turn (SRD 5.1, Combat: "on your turn"). ODM's
// pointer rests on characters; the enemies between two characters take their
// turns as the pointer passes them (end_turn hands them to the model, the
// backstop plays the rest). So for the AI DM an enemy's action is refused
// while its place in the order is still ahead of the pointer this round:
// it may act when the pointer has passed it, when end_turn just handed it
// over or an earlier pass left it due (src/lib/dm/enemies-due.ts), when it
// is owed an action (a surprised party's lost round), or with a legendary
// action that buys an attack. Reactions and legendary actions
// are not actions and never come here. A person at the console keeps a free
// hand, as with every correction.

import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { resolveEnemyRef } from "@/lib/dm/enemy-damage";
import { controlledMountRefusal } from "@/lib/dm/enemy-riders";
import type { ToolError } from "@/lib/dm/tool-errors";
import type { AttackStop } from "@/lib/dm/turn-lines-logic";

// The creature whose turn the server is playing right now. The close of a turn
// takes the handoff (or the list of the enemies due) off the encounter before
// it plays the ones left, and by then the pointer may have come round to a
// character ahead of them: the server's own Dash, flight, Rally or Search was
// refused as off its turn, and three broken goblins stood still with the
// refusal read out to the table. Playing a turn is one synchronous call, so
// nothing else runs while this is set.
let playing: string | null = null;

export function onItsOwnTurn<T>(enemyId: string, play: () => T): T {
  const before = playing;
  playing = enemyId;
  try {
    return play();
  } finally {
    playing = before;
  }
}

export function enemyTurnRefusal(
  encounter: Encounter | null,
  enemy: Pick<EncounterEnemy, "id" | "displayName" | "status" | "ledBy">,
  turn: Pick<DmTurn, "id" | "actor">,
): (ToolError & { stop?: AttackStop }) | null {
  if (turn.actor !== "ai") {
    return null;
  }
  return offTurnRefusal(encounter, enemy, turn);
}

// The same rule without the console's free hand, and the words it gives.
function offTurnRefusal(
  encounter: Encounter | null,
  enemy: Pick<EncounterEnemy, "id" | "displayName" | "status" | "ledBy">,
  turn: Pick<DmTurn, "id" | "actor">,
  ownTurnWords?: (current: string, before: string | null) => string,
): (ToolError & { stop?: AttackStop }) | null {
  if (!encounter || !encounter.orderReady || encounter.kind === "scene") {
    return null;
  }
  // The dead are told they are dead before they are told whose turn it is
  // (src/lib/dm/can-act.ts). "Its turn has not come yet" would promise the
  // model a turn that never comes, and whether it heard that or "is dead"
  // would hang on where the corpse sat in the order.
  if (enemy.status !== "alive") {
    return { error: `${enemy.displayName} is ${enemy.status} and cannot act.`, retry: true };
  }
  // A controlled mount has no place in the order: its turn is its rider's
  // (issue 1055, ruling 2: enemy-riders.ts), so it is asked of that slot.
  const turnOf = enemy.ledBy ?? enemy.id;
  const slot = encounter.order.findIndex((entry) => entry.kind === "enemy" && entry.enemyId === turnOf);
  if (slot < 0 || slot < encounter.turnIndex || playing === turnOf) {
    return null;
  }
  const legendary = encounter.legendary;
  const handedOver =
    (legendary.handoff?.turnId === turn.id && legendary.handoff.enemyIds.includes(turnOf)) ||
    (legendary.due ?? []).includes(turnOf);
  const owed = legendary.acted?.round === encounter.round && (legendary.acted.owed ?? []).includes(turnOf);
  const strike = (legendary.strikes ?? []).includes(enemy.id);
  if (handedOver || owed || strike) {
    return null;
  }
  const current = encounter.order[encounter.turnIndex];
  // Tagged so a line for the table says so (turn-lines-logic.ts): a person's
  // "run the monsters" read "does not attack this turn" with no reason
  // (issue #666).
  // A controlled mount waits for its rider's turn, told so to a person too.
  if (enemy.ledBy) {
    return { error: `${enemy.displayName} is a controlled mount and moves on ${encounter.order[slot].name}'s turn, which has not come yet this round: it is ${current?.name ?? "another combatant"}'s turn.`, retry: true, stop: "turn" };
  }
  if (ownTurnWords) {
    return { error: ownTurnWords(current?.name ?? "another combatant", slot > 0 ? (encounter.order[slot - 1]?.name ?? null) : null), retry: true, stop: "turn" };
  }
  return { error: `${enemy.displayName}'s turn has not come yet this round: it is ${current?.name ?? "another combatant"}'s turn. An enemy acts when end_turn hands it to you; off its turn it only reacts (opportunity attacks are automatic) or takes a legendary action.`, retry: true, stop: "turn" };
}

// enemy_flees: a creature leaves the fight with its own movement (or its own
// spell), on its own turn (SRD 5.1, Movement and Position: "on your turn,
// you can move"). Unlike every other correction this holds at the console
// as well: since fleeing draws opportunity attacks, a goblin run off on a
// character's turn spent that character's reaction there and could leave
// from under an attack whose d20 was still with its player. The AI hears
// move_token's words; a person is told where in the order its turn comes.
// A creature the pointer rests on is on its turn.
export function enemyFleeTurnRefusal(
  encounter: Encounter | null,
  enemy: Pick<EncounterEnemy, "id" | "displayName" | "status" | "ledBy">,
  turn: Pick<DmTurn, "id" | "actor">,
): (ToolError & { stop?: AttackStop }) | null {
  if (turn.actor === "ai") {
    return enemyTurnRefusal(encounter, enemy, turn);
  }
  const resting = encounter?.order[encounter.turnIndex];
  if (resting?.kind === "enemy" && resting.enemyId === (enemy.ledBy ?? enemy.id)) {
    return null;
  }
  return offTurnRefusal(encounter, enemy, turn, (current, before) =>
    `${enemy.displayName}'s turn has not come yet this round: it is ${current}'s turn. It can flee on its own turn, ${before ? `after ${before}'s` : "at the top of the order"}; off its turn it only reacts (opportunity attacks are automatic) or takes a legendary action.`,
  );
}

// The same, read from a tool call's arguments (enemyId for enemy_attack,
// casterEnemyId for a spell or ability): the refusal, or null.
export function enemyCallOutOfTurn(
  campaignId: string,
  turn: Pick<DmTurn, "id" | "actor">,
  rawArguments: string,
  key: "enemyId" | "casterEnemyId",
): ToolError | null {
  let ref: unknown;
  try {
    ref = (JSON.parse(rawArguments || "{}") as Record<string, unknown>)[key];
  } catch {
    return null;
  }
  if (typeof ref !== "string" || !ref.trim()) {
    return null;
  }
  const encounter = getActiveEncounter(campaignId);
  const enemy = encounter ? resolveEnemyRef(encounter.id, ref) : null;
  // A controlled mount makes no attack and uses no ability, on any turn and
  // at the console too: the rule, not the order (enemy-riders.ts).
  const steered = enemy && enemy.status === "alive" ? controlledMountRefusal(enemy, key === "enemyId" ? "attack" : "use of a spell or ability") : null;
  if (steered) {
    return { error: steered, refused: "rules" };
  }
  return enemy ? enemyTurnRefusal(encounter, enemy, turn) : null;
}
