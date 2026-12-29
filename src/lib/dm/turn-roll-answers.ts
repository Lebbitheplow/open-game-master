// The calls a turn left waiting on a player's dice, answered once the cards
// have landed.
import type { PendingRoll, DmTurn } from "@/lib/db/dm-turns";
import { AWAITING_ROLL, fillQueuedParts, queuedResultsFor } from "@/lib/dm/pc-attack-parts";
import type { AttackRecord } from "@/lib/dm/attack-record";
import { getRoll, type StoredRoll } from "@/lib/db/rolls";
import { callAwaitsAnswer, callsGoUnnamed, tableRollNews } from "@/lib/dm/retry-turn-logic";
import { fillInitiativeCard, holdsInitiativeCard } from "@/lib/dm/initiative-cards-logic";
import { ladderOfLanded, meansOfLanded } from "@/lib/dm/check-memory";

// What the model reads with each roll's result, from the turn and from a
// retry alike (src/lib/dm/retry-turn.ts). The text it wrote beside the roll
// was withheld (OUTCOME_TOOLS), so the narration it writes now is the first
// the table hears of the attempt.
export const ROLL_RESULT_NOTE =
  "Narrate this real result, the attempt and what it decides together: the table has seen nothing you wrote beside the roll. Do not roll again for the same action.";

// A pc_attack answer with a part parked for the player's dice: the answer
// and that part's place, or null for any other tool answer.
function awaitingPart(content: unknown): { content: { attacks: Record<string, unknown>[] }; at: number } | null {
  if (typeof content !== "string") {
    return null;
  }
  const parsed = JSON.parse(content) as { attacks?: unknown };
  if (!Array.isArray(parsed.attacks)) {
    return null;
  }
  const attacks = parsed.attacks as Record<string, unknown>[];
  const at = attacks.findIndex((part) => part[AWAITING_ROLL] === true);
  return at >= 0 ? { content: { ...parsed, attacks }, at } : null;
}

// What the model is told of a roll that was parked for it.
export function pendingRollAnswer(pending: PendingRoll, roll: StoredRoll) {
  // What a missed check means, as a roll the server threw says it
  // (check-memory.ts).
  const means = meansOfLanded(pending, roll.total);
  const ladder = ladderOfLanded(pending, roll.total);
  return {
    total: roll.total,
    dice: roll.breakdown.terms,
    ...(pending.dc !== null ? { dc: pending.dc, success: roll.total >= pending.dc } : {}),
    ...(means ? { means } : {}),
    ...(ladder ? { ladder } : {}),
    ...(roll.breakdown.crit ? { crit: roll.breakdown.crit } : {}),
    rolledBy: pending.status === "submitted" ? "the player, with physical dice" : "the server",
    note: ROLL_RESULT_NOTE,
    // What the server already did with this roll (initiative locked,
    // damage applied); the model must narrate from it, not repeat it.
    ...(pending.combatNote ? { combat: pending.combatNote } : {}),
    // A spell's half on a miss (Acid Arrow): the figure that landed, which
    // the narration guard must find, as the server's dice answer it.
    ...((pending.attack as { halfOnMiss?: boolean } | null | undefined)?.halfOnMiss ? { damage: Math.floor(roll.total / 2) } : {}),
  };
}

type RollAnswer = ReturnType<typeof pendingRollAnswer>;
// A to-hit roll's answer with the damage roll its hit asked for
// (answerLandedCards).
type TableRollAnswer = RollAnswer & { damageRoll?: Omit<RollAnswer, "note"> & { note?: undefined } };

// What a landed roll card answers the model with: the one reading, taken by
// a turn that resumes and by a retry alike (answerLandedCards below, issue
// #1073). A card that held its whole call (src/lib/dm/held-call.ts) answers
// with what the call did when it ran again with the roll in hand, kept on the
// card as the roll landed. Any other card answers with its roll. Null while
// the card has nothing to tell: its dice are not in, it was taken off the
// table unrolled, or its call waited again on another roll, whose card
// answers for the call once that one lands.
//
// The two paths used to read a held card each their own way. The retry took
// it for a plain one and answered its call with the die, so the model knew
// the d20 and not what the call had done with it, and could narrate the
// wrong outcome.
function cardAnswer(pending: PendingRoll): { call: string } | { roll: ReturnType<typeof pendingRollAnswer> } | null {
  if (pending.carry?.call) {
    return pending.carry.answer ? { call: pending.carry.answer } : null;
  }
  const roll = pending.rollId ? getRoll(pending.rollId) : null;
  return roll ? { roll: pendingRollAnswer(pending, roll) } : null;
}

// Puts a held call's answer in the conversation. False when it has no place
// there: the call was sent with no id, which is also how the server's own
// held calls are kept (the enemy-turn backstop, backstop-calls.ts), so the
// answer cannot be told from one the model never asked for; or the
// conversation holds no call of that id still waiting (retry-turn-logic.ts
// callAwaitsAnswer).
function handCallAnswer(turn: DmTurn, pending: PendingRoll, content: string): boolean {
  if (!pending.toolCallId || !callAwaitsAnswer(turn.conversation, pending.toolCallId)) {
    return false;
  }
  turn.conversation.push({ role: "tool", tool_call_id: pending.toolCallId, content });
  return true;
}

// Puts a plain card's roll where the conversation waits for it. False when
// it would be a tool answer to a call the conversation does not hold.
//
// A pc_attack of several parts parked a roll per part under one call: its
// answer, written when it parked with the parts that needed no roll, takes
// each roll in the part's place, so the call has one answer, as the API
// requires.
//
// A card that names no call answers none: the initiative a fight asks for
// before the model has spoken, a damage roll told apart from its to-hit
// roll. A tool message is an answer to a call, and a strict backend (OpenAI,
// Anthropic behind LiteLLM) refuses the whole request for one that names
// none, where llama.cpp takes it: every such roll halted the turn there with
// a 400, and Retry sent the same message again (issue 1417). It is told as
// the moment's news instead, unless the backend itself sends calls with no
// id and so reads an answer by its place.
function handRollAnswer(turn: DmTurn, pending: PendingRoll, answer: TableRollAnswer): boolean {
  // A card the AI's fight sent when it opened: the call that opened it was
  // answered then, and the total joins that answer (initiative-cards-logic.ts).
  const opened =
    pending.kind === "initiative" && pending.toolCallId && pending.characterId
      ? turn.conversation.findLast(
          (message) => message.role === "tool" && message.tool_call_id === pending.toolCallId && holdsInitiativeCard(message.content, pending.characterId as string),
        )
      : undefined;
  if (opened && typeof opened.content === "string" && pending.characterId) {
    opened.content = fillInitiativeCard(opened.content, pending.characterId, answer);
    return true;
  }
  // The call whose parts wait on this roll: a tool answer of its id that
  // still holds a part awaiting one (a backend may reuse an id across
  // replies, and an earlier answer of that id holds no parts).
  const waiting = pending.toolCallId
    ? turn.conversation.findLast((message) => message.role === "tool" && message.tool_call_id === pending.toolCallId && awaitingPart(message.content) !== null)
    : undefined;
  const held = waiting ? awaitingPart(waiting.content) : null;
  if (waiting && held) {
    const { content, at } = held;
    content.attacks[at] = { ...answer, ...(content.attacks[at].spent ? { spent: content.attacks[at].spent } : {}) };
    // The attacks that waited behind this roll, made once it landed.
    if ((pending.attack as AttackRecord | null)?.queue) {
      fillQueuedParts(content.attacks, at, queuedResultsFor(pending.attack as AttackRecord));
    }
    waiting.content = JSON.stringify(content);
    return true;
  }
  if (pending.toolCallId) {
    if (!callAwaitsAnswer(turn.conversation, pending.toolCallId)) {
      return false;
    }
    turn.conversation.push({ role: "tool", tool_call_id: pending.toolCallId, content: JSON.stringify(answer) });
    return true;
  }
  if (callsGoUnnamed(turn.conversation)) {
    turn.conversation.push({ role: "tool", content: JSON.stringify(answer) });
    return true;
  }
  // The history a prompt opens with holds the GM's earlier messages as the
  // assistant's, so "the model has not spoken yet" is no test of whether a
  // call waits: a fight opened outside a model call (issue 503) sent its
  // initiative as a tool message whenever the GM had ever spoken.
  turn.conversation.push({ role: "user", content: tableRollNews(pending.kind, JSON.stringify(answer)) });
  return true;
}

// The damage roll a to-hit roll's hit (or a spell's graze) asked of its
// player, among the turn's cards: it carries the to-hit roll's id
// (pc-attack-parked.ts parkDamage).
function damageCardOf(toHit: PendingRoll, pendings: readonly PendingRoll[]): PendingRoll | null {
  if (toHit.kind !== "attack" || !toHit.rollId) {
    return null;
  }
  return pendings.find((entry) => entry.kind === "damage" && !entry.toolCallId && (entry.attack as AttackRecord | null)?.toHitRollId === toHit.rollId) ?? null;
}

// Hands the turn's conversation the answer of each landed card it has not
// been handed yet, in the order the cards were dealt, and lists each card it
// handed on as answered (DmTurn.answeredPendingIds): a turn that waits on
// dice more than once, or is retried and then waits, answers each card once.
// The caller saves the turn. Each card's roll joined the turn's cards as it
// landed, ahead of the dice its landing threw (pending-roll-land.ts): nothing
// is added to them here.
//
// The list says which cards are answered, a held call's card among them. A
// held card used to count as answered when any tool answer in the
// conversation carried its call's id, and a backend may give the calls of
// two replies the same id: the held call then went unanswered, behind the
// earlier call's answer.
//
// A card whose answer has no place in the conversation is left unlisted and
// untold, as it was before: a turn halted from its stored row can hold a
// card for a call the row never recorded.
//
// A hit's damage roll has no call of its own: the attack's call is answered
// by its to-hit roll, and a call takes one answer. The damage rides in that
// answer as `damageRoll`, so the model reads the hit and what it did
// together, as the server's dice answer an attack. It used to follow as a
// tool message with no id (issue 1417, above handRollAnswer). Told alone only
// when its to-hit roll was answered on an earlier pass (a retry made between
// the two rolls).
export function answerLandedCards(turn: DmTurn, pendings: readonly PendingRoll[]) {
  for (const pending of pendings) {
    if (turn.answeredPendingIds.includes(pending.id)) {
      continue;
    }
    const told = cardAnswer(pending);
    if (!told) {
      continue;
    }
    if ("call" in told) {
      if (handCallAnswer(turn, pending, told.call)) {
        turn.answeredPendingIds.push(pending.id);
      }
      continue;
    }
    const damage = damageCardOf(pending, pendings);
    const blow = damage && !turn.answeredPendingIds.includes(damage.id) ? cardAnswer(damage) : null;
    // The part's own note says how to narrate the roll; once is enough.
    const damageRoll = blow && "roll" in blow ? { ...blow.roll, note: undefined } : null;
    if (handRollAnswer(turn, pending, damageRoll ? { ...told.roll, damageRoll } : told.roll)) {
      turn.answeredPendingIds.push(pending.id);
      if (damage && damageRoll) {
        turn.answeredPendingIds.push(damage.id);
      }
    }
  }
}
