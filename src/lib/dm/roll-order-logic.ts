// What a reply's calls sent after the roll that decides them are answered
// (audit 2026-12-06, findings E3 and E4). Pure: no database, no model.
//
// "Kaia slips past the guards into the vault" came with request_roll
// (Stealth), move_party, set_npc, record_event, set_quest done and award_xp in
// one reply. The Stealth roll failed against DC 15, and the party stood in the
// Inner Vault with the quest done and 50 XP: the calls of a reply run in the
// order sent, nothing between them reads the roll, and the story's bookkeeping
// (the place, an event, an NPC's record, the beat) ran ahead of them all.
// Issue 1165 held a thing or coin sent beside such a roll
// (roll-decides-logic.ts handOffsBesideRolls). The story's own record waits the
// same way: a call that says where the party is, what happened, how an NPC
// stands, what was earned or how far a quest has come, sent after the roll in
// the same reply, waits for the roll. Once every roll that decides it
// has come back a success the server runs it itself, in the order sent
// (rollPassed, turn.ts): refused whatever the dice said, a milestone for one
// hero beside another's Insight check took three sendings, and a found
// journal was given up on (arc run 2026-12-26, turns e34339 and 848909). When
// a roll failed or is still in a player's hand, the call is told nothing
// changed and is sent again once the narrator has read the result. A roll that
// was refused decided nothing, and holds nothing.
//
// Only what comes after the roll waits. Sent before it, a call is what the
// roll happens in: the party arrives, then looks around.

import type { ItemCall } from "./item-claims-logic.ts";
import { type CallReader, rollDecides, rollFamily, type WaitingCall } from "./roll-decides-logic.ts";
import type { ToolError } from "./tool-errors.ts";

type SentCall = Pick<ItemCall, "name" | "args">;

// The calls a roll's result can turn down, by the names the engine reads
// (tool-merge-logic.ts: award_xp is party_award).
const WAITS_FOR_ROLL: ReadonlySet<string> = new Set([
  "move_party",
  "update_location",
  "travel",
  "record_event",
  "npc_state",
  "set_npc",
  "complete_beat",
  "party_award",
  "set_quest",
  "tick_objective",
]);

export function waitsForRoll(name: string): boolean {
  return WAITS_FOR_ROLL.has(name);
}

// The rolls that decide what follows them: those that decide a hand-off, but
// for check_notice. It settles only what the party notices, and is sent with
// the arrival it happens in as often as before it.
function decidesWhatFollows(call: SentCall): boolean {
  return call.name !== "check_notice" && rollFamily(call) !== null;
}

// What a held call is answered: a mistake in the order, so it is sent again.
export function heldForRoll(name: string, roll: string): ToolError {
  return {
    error: `Nothing changed: ${name} was sent in the same reply as ${roll}, whose result decides whether this happens, before that result was known. Narrate from the result; if it still happens, send ${name} again then.`,
    retry: true,
  };
}

// The calls of one reply that wait for a roll sent before them, by their place
// in the reply: every call such a roll's result can turn down, when the roll
// is about the same thing or person (roll-decides-logic.ts rollDecides).
// A set_npc for someone the roster does not hold yet (`onRoster` says who it
// holds) registers them and turns on no result: social_check refuses a name
// the roster lacks, so the set_npc beside it is what lets the roll be made
// when it is sent again.
export function callsAfterRoll(calls: readonly SentCall[], onRoster: (name: string) => boolean, read: CallReader = {}): Map<number, WaitingCall> {
  const held = new Map<number, WaitingCall>();
  calls.forEach((call, at) => {
    const registers = call.name === "set_npc" && !(typeof call.args.name === "string" && onRoster(call.args.name));
    if (!waitsForRoll(call.name) || registers) {
      return;
    }
    const rolls = calls.slice(0, at).flatMap((roll, place) => (decidesWhatFollows(roll) && rollDecides(roll, call, read) ? [place] : []));
    if (rolls.length) {
      held.set(at, { rolls, answer: heldForRoll(call.name, calls[rolls[0]].name) });
    }
  });
  return held;
}

// Whether a deciding roll's answer lets what waited for it run: a check that
// met its DC, a social roll that swayed, a group that passed, a hidden thing
// noticed, or a roll that was refused, which was never made and decides
// nothing. Anything else (a failure, a result with no pass or fail in it, a
// roll still in a player's hand) holds.
export function rollPassed(result: Record<string, unknown> | null | undefined): boolean {
  if (!result) {
    return false;
  }
  return typeof result.error === "string" || result.success === true || result.passed === true || result.anyNoticed === true;
}
