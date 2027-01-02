// One of the model's calls carried out: its arguments read, the gates asked,
// the handler run, and the turn parked where a player's dice are owed.
import { cardAlone } from "@/lib/dm/typed-words-logic";
import { settleBoard } from "@/lib/dm/board-settle";
import { adoptPetName } from "@/lib/dm/pet-name";
import { saidAloud } from "@/lib/dm/ooc-question";
import { parseJson } from "@/lib/db/core";
import type { DmTurn } from "@/lib/db/dm-turns";
import { DmJobStopped } from "@/lib/dm/job-control";
import { PC_ATTACK_PARKED } from "@/lib/dm/pc-attack";
import { listedCalls, listRefusal, oneCasting, PART_LISTS, partsResult, type OneCasting } from "@/lib/dm/action-parts-logic";
import { strictBooleanArgs } from "@/lib/dm/arg-coerce";
import { listSheets } from "@/lib/db/sheets";
import type { ToolError, ToolResult } from "@/lib/dm/tool-errors";
import { callKey, sameCallAnswer } from "@/lib/dm/refused-calls-logic";
import { dispatchAdjudication } from "@/lib/dm/invoke-dispatch";
import { isHeldPark, runHeld, watchStopOf } from "@/lib/dm/held-call";
import { deedRefusal } from "@/lib/dm/deed-guard";
import { playsWhole } from "@/lib/dm/legendary-play";
import { awayCall, gateAiCall } from "@/lib/dm/ai-gate";
import { placeFighters } from "@/lib/dm/fight-placement";
import { prepareWordFor } from "@/lib/dm/player-word";
import { refusesVoluntaryItemHandoff } from "@/lib/language/text-logic";
import { maybeProposeItemChange } from "@/lib/dm/proposal-intercept";
import { applyDmMutation, MUTATION_CAP_PER_TURN, MUTATION_CAP_REFUSAL } from "@/lib/dm/mutations";
import {
  applyEncounterCall,
  ENCOUNTER_CAP_PER_TURN,
  ENCOUNTER_CAP_REFUSAL,
} from "@/lib/dm/encounter-tools";
import { handleRequestRoll } from "@/lib/dm/invoke-roll";
import { askForInitiative } from "@/lib/dm/initiative-ask";
import { withInitiativeCards } from "@/lib/dm/initiative-cards-logic";
import { routeToolCall } from "@/lib/dm/tool-merge";
import { applyCompanionCall, COMPANION_TOOL_NAMES } from "@/lib/dm/companion-tools";
import { dismissCompanion } from "@/lib/dm/companion-dismissal";
import { getActiveEncounter, listEnemies } from "@/lib/db/encounters";
import { ENCOUNTER_NAMES, linesOf, MUTATION_NAMES, type TurnContext } from "@/lib/dm/turn-context";
import { ROLL_RESULT_NOTE } from "@/lib/dm/turn-roll-answers";
import { directCardKey } from "@/lib/dm/turn-cards";
import { alreadySpent } from "@/lib/dm/typed-features";
import { modelCallArguments, oneCastingCall } from "@/lib/dm/turn-tools";

// Marks a call that parked for a player's physical dice: its tool result
// arrives when the turn resumes, so none is written now.
export const PARKED = "__turnParked";

// The answers of calls that opened a fight and sent initiative cards: each
// is written now, and the turn then waits on the cards (resolveModelCall).
export const CARDS_OUT = new WeakSet<object>();

// One model call that did not run above, resolved against the engine with
// the loop's own rails: the per-turn caps, the item-approval offers, the
// companion roster refresh, and parking for physical dice. Everything else
// goes through the same dispatch the DM console uses
// (src/lib/dm/invoke-dispatch.ts), so the two callers cannot drift.
// A handler that throws on one malformed argument answers that call with a
// retry, and the turn goes on: handle_item with its item sent as a list
// threw a TypeError that ended the whole turn as failed, and the table got
// no narration (gap sweep 2026-11-09). The crash's own text stays in the
// server log; the model is told which call to send again. A stopped job
// still stops the turn.
export async function answerModelCall(
  context: TurnContext,
  turn: DmTurn,
  toolCall: { id?: string; name: string; rawArguments: string; casting?: OneCasting; engine?: boolean },
): Promise<ToolResult> {
  // The same call sent again after an error, with nothing done in between,
  // is not run again (refusedCalls below).
  const key = callKey(toolCall.name, toolCall.rawArguments);
  const said = refusedCalls.get(turn)?.get(key);
  if (said) {
    const fight = getActiveEncounter(context.campaign.id);
    return sameCallAnswer(said, {
      party: context.sheets,
      enemies: fight ? listEnemies(fight.id).filter((enemy) => enemy.status === "alive").map((enemy) => ({ id: enemy.id, name: enemy.displayName })) : [],
    });
  }
  // A feature the engine spent for the player's own words, called again.
  const spent = toolCall.name === "use_resource" && !toolCall.engine && !directCardKey(toolCall.id) ? alreadySpent(context, turn.conversation, toolCall.rawArguments) : null;
  if (spent) {
    return spent;
  }
  let result: ToolResult;
  try {
    result = await resolveModelCall(context, turn, toolCall);
  } catch (error) {
    if (error instanceof DmJobStopped) {
      throw error;
    }
    console.error(`[dm-turn] ${toolCall.name} threw:`, error);
    result = { error: `${toolCall.name} could not read these arguments, so nothing came of it. Check each field against the tool's description (one value where it asks one, a list where it asks a list) and send it again.`, retry: true };
  }
  if (typeof result.error === "string") {
    refusedCalls.set(turn, (refusedCalls.get(turn) ?? new Map<string, ToolError>()).set(key, result));
  } else {
    // A call that ran may have changed what an earlier one was refused for
    // (the purse filled, the turn passed on): every call is run afresh.
    refusedCalls.delete(turn);
  }
  return result;
}

// The calls this run of a turn answered with an error since a call last ran,
// by tool and arguments (refused-calls-logic.ts callKey). gpt-oss-20b sent a
// refused call back unchanged until the turn's calls ran out (audit
// 2026-12-06, A3: Second Wind with no use left, three times, then told as
// done): each copy ran again and read the same words. A copy now gets the
// first answer and is told it is the same call. Kept beside the turn in
// memory, not read from its conversation: an answer the server wrote there
// itself (a restart's "send it again only if it did not happen") must run
// when it is sent again, and dice that land start the turn's run anew.
const refusedCalls = new WeakMap<DmTurn, Map<string, ToolError>>();

// A call the loop carries out itself (a move, a scene cut, a person put on
// the roster, a beat closed: turn.ts) changes the game as much as one run
// above, and never passed through answerModelCall: a purchase refused for a
// hero "not in this scene" was sent again after the move_party its refusal
// asked for, and was answered from memory (arc run 2026-12-26, turn f9810f).
// Every such call that goes through forgets the refusals here.
export function forgetRefusals(turn: DmTurn): void {
  refusedCalls.delete(turn);
}

export async function resolveModelCall(
  context: TurnContext,
  turn: DmTurn,
  toolCall: { id?: string; name: string; rawArguments: string; casting?: OneCasting; engine?: boolean },
): Promise<ToolResult> {
  const { campaign, sheets, sheetsById, realDiceUserIds } = context;
  // The call's arguments as every gate and handler below reads them.
  const door = modelCallArguments(campaign, toolCall.name, toolCall.rawArguments, sheets);
  if ("refusal" in door) {
    return door.refusal;
  }
  toolCall = { ...toolCall, rawArguments: door.rawArguments };
  // A chest's items, a shopping list, the creatures a healing spell
  // reaches: each entry the one-entry call it always was
  // (src/lib/dm/action-parts-logic.ts listedCalls).
  const each = listedCalls(toolCall.name, toolCall.rawArguments);
  const refusedList = each ? (listRefusal(toolCall.name, each) ?? awayCall(toolCall.name, JSON.parse(toolCall.rawArguments), { campaign, sheetsById })) : null;
  if (refusedList) {
    return refusedList;
  }
  // One casting over several creatures goes on below as the one call it is.
  const whole = each ? oneCastingCall(campaign, toolCall.name, toolCall.rawArguments, each, sheets) : null;
  if (whole && "refusal" in whole) {
    return whole.refusal;
  }
  if (whole) {
    toolCall = { ...toolCall, rawArguments: whole.rawArguments };
  }
  if (each && !whole) {
    if (turn.mutationCount >= MUTATION_CAP_PER_TURN) {
      return MUTATION_CAP_REFUSAL;
    }
    // The list is one change against the turn's cap, as one call from a
    // connected agent program is (src/lib/dm/invoke.ts); MAX_PARTS bounds
    // it. Counted per entry, a chest of twelve lost its last two and every
    // change after it.
    const counted = turn.mutationCount;
    const casting = oneCasting(toolCall.name, each);
    const outcomes: Record<string, unknown>[] = [];
    for (const one of each) {
      outcomes.push(await resolveModelCall(context, turn, { ...toolCall, rawArguments: JSON.stringify(one), casting }));
      turn.mutationCount = counted;
    }
    if (outcomes.some((outcome) => typeof outcome.error !== "string")) {
      turn.mutationCount = counted + 1;
    }
    return partsResult(outcomes, PART_LISTS[toolCall.name].key);
  }
  // "false" sent as a string is false (src/lib/dm/arg-coerce.ts).
  // A merged tool reaches the handler its arguments name, and a retired
  // name the one it always reached (src/lib/dm/tool-merge.ts): the caps,
  // gates and offers below are that handler's own.
  const routed = routeToolCall(campaign, toolCall.name, strictBooleanArgs(toolCall.rawArguments));
  if ("refusal" in routed) {
    return routed.refusal;
  }
  const { name } = routed;
  let { rawArguments } = routed;
  adoptPetName(campaign, rawArguments, sheets, sheetsById);
  // At a table in another language, the words of the character this call
  // names are read once before the gates below run (src/lib/dm/player-word.ts).
  // And as a fight opens, the story is read for who is not where it breaks
  // out (src/lib/dm/fight-placement.ts), beside that and not after it.
  if (!toolCall.engine) {
    [, rawArguments] = await Promise.all([prepareWordFor(campaign, turn, rawArguments, name), placeFighters(campaign, turn, name, rawArguments)]);
  }
  // The model's damage, healing and binding conditions are the server's to
  // roll (src/lib/dm/ai-gate.ts). The encounter and mutation calls and
  // request_roll below run their handlers directly, so they are held to it
  // here, a capped call once it is past its cap (the gate may roll dice or a
  // save the table sees); the rest reach the gate in dispatchAdjudication,
  // and are not gated twice.
  const gate = () => gateAiCall(name, rawArguments, { campaign, turn, sheetsById, engine: toolCall.engine });
  if (ENCOUNTER_NAMES.has(name)) {
    if (turn.encounterCount >= ENCOUNTER_CAP_PER_TURN) {
      return ENCOUNTER_CAP_REFUSAL;
    }
    const gated = gate();
    if ("result" in gated) {
      return gated.result;
    }
    // A legendary option named with the creature it acts on is played whole
    // at the console's own door (src/lib/dm/legendary-play.ts): the spend and
    // what it buys in one call, given back if the engine refuses the rest.
    // Fling and Swallow have no other call to make them (issue 685).
    const fightBefore = getActiveEncounter(campaign.id)?.id ?? null;
    // Held so a roll inside it may wait on its player (src/lib/dm/held-call.ts).
    const applied =
      name === "legendary_action" && playsWhole(gated.args)
        ? await dispatchAdjudication(name, gated.args, { campaign, turn, sheets, sheetsById, realDiceUserIds, toolCallId: toolCall.id ?? null, engine: toolCall.engine })
        : runHeld(campaign, turn, { name, rawArguments: gated.args, toolCallId: toolCall.id ?? null }, () =>
            applyEncounterCall(campaign, turn, name, gated.args, sheets, sheetsById, {
              realDiceUserIds,
              toolCallId: toolCall.id ?? null,
            }).result,
          );
    const { notes } = settleBoard(campaign.id);
    const result = notes.length ? { ...applied, petsOnTheWay: notes } : applied;
    if (!("error" in result)) {
      turn.encounterCount += 1;
    }
    if (result[PC_ATTACK_PARKED] || isHeldPark(result)) {
      return { [PARKED]: true, ...heldStop(result), ...(Array.isArray(result.attacks) ? { attacks: result.attacks } : {}) };
    }
    // A fight this call opened asks the seats the server does not roll for
    // with their initiative cards now, as a fight a person opens does
    // (initiative-ask.ts): left to the model, a reply that went on with the
    // story asked nobody, and the deadlock guard rolled those players' dice
    // for them on the next turn (play-test 2026-11-07, B3).
    const fight = getActiveEncounter(campaign.id);
    if (!("error" in result) && fight && fight.id !== fightBefore && !fight.orderReady) {
      const ask = askForInitiative(campaign, turn, realDiceUserIds, { toolCallId: toolCall.id ?? null });
      if (ask) {
        const told = withInitiativeCards(result, ask);
        if (ask.waiting.length) {
          CARDS_OUT.add(told);
        }
        return told;
      }
    }
    return result;
  }
  // Companion recruit/dismiss resolves synchronously: the sheet, order
  // slot, and token exist before the model narrates the arrival. The shared
  // snapshot is refreshed in place so a pc_attack later in the same reply
  // resolves the new (or removed) companion.
  if (COMPANION_TOOL_NAMES.has(name)) {
    // The AI's dismissal answers to a companion's conscience (issue 563).
    const result =
      name === "dismiss_companion"
        ? dismissCompanion(campaign, rawArguments, listSheets(campaign.id), "ai")
        : applyCompanionCall(campaign, name, rawArguments, listSheets(campaign.id));
    if (!("error" in result)) {
      const fresh = listSheets(campaign.id);
      sheets.length = 0;
      sheets.push(...fresh);
      sheetsById.clear();
      for (const freshSheet of fresh) {
        sheetsById.set(freshSheet.id, freshSheet);
      }
    }
    return result;
  }
  // Stat mutations resolve synchronously under a hard per-turn cap. With
  // inventoryApprovals, item and gold changes to player characters stage as
  // offers the owning player answers.
  if (MUTATION_NAMES.has(name)) {
    if (turn.mutationCount >= MUTATION_CAP_PER_TURN) {
      return MUTATION_CAP_REFUSAL;
    }
    const gated = gate();
    if ("result" in gated) {
      return gated.result;
    }
    // A deed out of a fight by a character who cannot act (deed-guard.ts),
    // as dispatchAdjudication holds the console's path.
    const unable = deedRefusal(campaign.id, name, gated.args, sheets, sheetsById);
    if (unable) {
      return unable;
    }
    if (name === "remove_item") {
      const proposed = parseJson<{ characterId?: string; reason?: string }>(gated.args, {});
      if (proposed?.characterId && typeof proposed.reason === "string") {
        const last = linesOf(context, turn, proposed.characterId).at(-1);
        if (last && !cardAlone(last.intent) && !saidAloud(last.content) && !last.content.startsWith("(ooc)")
            && refusesVoluntaryItemHandoff(last.content, proposed.reason, campaign.gameSettings.tableLanguage)) {
          return { error: "The player explicitly declined to hand anything over. Do not remove the item or narrate a handoff.", refused: "rules" };
        }
      }
    }
    const result =
      maybeProposeItemChange(campaign, turn.id, name, gated.args, sheetsById) ??
      runHeld(campaign, turn, { name, rawArguments: gated.args, toolCallId: toolCall.id ?? null }, () => applyDmMutation(campaign, turn.id, name, gated.args, sheets, sheetsById, turn, toolCall.casting).result);
    if (!("error" in result)) {
      turn.mutationCount += 1;
    }
    return isHeldPark(result) ? { [PARKED]: true, ...heldStop(result) } : result;
  }
  // One request_roll for both callers (src/lib/dm/invoke-roll.ts); the
  // model's parks remember the call they answer. Held to the gate here, as
  // dispatchAdjudication holds the console's path.
  if (name === "request_roll") {
    const gated = gate();
    if ("result" in gated) {
      return gated.result;
    }
    const unable = deedRefusal(campaign.id, name, gated.args, sheets, sheetsById);
    if (unable) {
      return unable;
    }
    // Held, so a watcher's stop before its d20 holds it like any call.
    const result = runHeld(campaign, turn, { name, rawArguments: gated.args, toolCallId: toolCall.id ?? null }, () =>
      // The model's own request_roll: the roll it asks for is marked so
      // (invoke-roll.ts aiAsked).
      handleRequestRoll(campaign, turn, gated.args, sheets, sheetsById, realDiceUserIds, { toolCallId: toolCall.id ?? null }, true),
    );
    if (isHeldPark(result)) {
      return { [PARKED]: true, ...heldStop(result) };
    }
    if (result.parked) {
      return { [PARKED]: true };
    }
    // A Stealth check made by several answers as their group_check does
    // (invoke-roll.ts), in its own words.
    return typeof result.total === "number" && !("passed" in result)
      ? { ...result, note: ROLL_RESULT_NOTE }
      : result;
  }
  const result = await dispatchAdjudication(name, rawArguments, { campaign, turn, sheets, sheetsById, realDiceUserIds, toolCallId: toolCall.id ?? null, engine: toolCall.engine });
  return isHeldPark(result) ? { [PARKED]: true, ...heldStop(result) } : result;
}

// A held call that stopped for a player watching for Portent (held-call.ts):
// the stop's card, so the loop holds the calls after it behind it.
export const WATCH_HELD = "__watchHeld";
function heldStop(result: ToolResult): Record<string, string> {
  const stop = watchStopOf(result);
  return stop ? { [WATCH_HELD]: stop } : {};
}
