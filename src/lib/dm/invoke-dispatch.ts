// One switch from an adjudication name to the handler that performs it.
//
// Every arm calls exactly what turn.ts calls for the same tool. That is the
// point: there is one rules engine, and swapping the AI DM for a person
// swaps the caller, not the game.
import { maybeProposeItemChange } from "@/lib/dm/proposal-intercept";
import { maybeCloseChapter } from "@/lib/dm/chapter-close";
import { AGENT_MARK } from "@/lib/dm/agent-mark";
import { enqueueDmJob } from "@/lib/dm/queue";
import { claimBeat } from "@/lib/dm/arc";
import { handleCastBuff } from "@/lib/dm/cast-tools";
import { summonFamiliar } from "@/lib/dm/familiar-cast";
import { handleCheckNotice, handleGroupCheck } from "@/lib/dm/check-tools";
import { handleAddCompanion } from "@/lib/dm/companion-tools";
import { dismissCompanion } from "@/lib/dm/companion-dismissal";
import { applyEncounterCall, ENCOUNTER_TOOL_NAMES } from "@/lib/dm/encounter-tools";
import { playLegendaryAction, playsWhole } from "@/lib/dm/legendary-play";
import { handleApplyHazard } from "@/lib/dm/hazard-tools";
import { handleSearchLore } from "@/lib/dm/lore-search";
import { handleReadCard } from "@/lib/dm/prep-card-tool";
import { applyDmMutation, MUTATION_TOOL_NAMES } from "@/lib/dm/mutations";
import { handleWriteCampaignNote } from "@/lib/dm/note-tools";
import {
  handleDamagePet,
  handleDismissPet,
  handlePetAttack,
  handleSummonPet,
} from "@/lib/dm/pet-tools";
import { handleRecallStory } from "@/lib/dm/recall";
import { handleRelationshipScheme } from "@/lib/dm/scheme-tools";
import {
  handleRelationshipBeat,
  handleRelationshipEnd,
  handleRomanceAdvance,
} from "@/lib/dm/relationship-tools";
import { handleTakeRest } from "@/lib/dm/rest-tools";
import { handleNpcReaction, handleSetNpc, handleSocialCheck } from "@/lib/dm/social-tools";
import { handleNpcState } from "@/lib/dm/npc-state-tools";
import { handlePartyStash } from "@/lib/dm/party-tools";
import { handleClearEffect, handleSetEffect } from "@/lib/dm/effect-tools";
import { handleEndScene, handleSceneCheck, handleStartScene } from "@/lib/dm/scene-tools";
import { handlePlaySting, handleSetAmbience } from "@/lib/dm/ambience-tools";
import { takeStartleSting } from "@/lib/dm/scare";
import { handleDismount, handleMountUp } from "@/lib/dm/mount-tools";
import { grantForPickUp } from "@/lib/dm/gear-ground";
import { handleItemCall } from "@/lib/dm/gear-tool";
import { handleHideOrReveal } from "@/lib/dm/board-secrets";
import { handleShiftGround } from "@/lib/dm/shift-ground";
import {
  handleDamageObject,
  handlePassTime,
  handleRollTreasure,
  handleSetWeather,
  handleShowTitle,
  handleTravel,
  marchAskedIn,
} from "@/lib/dm/world-tools";
import { roadCastHeld, takeBackRoadCasts } from "@/lib/dm/journey-casts";
import { onTheWay } from "@/lib/dm/way-there";
import { handleSendWhisper } from "@/lib/dm/whispers";
import {
  handleDismissHandout,
  handleSetQuest,
  handleShowHandout,
  handleTickObjective,
} from "@/lib/dm/binder-tools";
import { handleAdjustReputation, handleFactionNote } from "@/lib/dm/faction-tools";
import { handleStoryMark } from "@/lib/dm/story-tool";
import { handleBuyItem, handleHaggle, handleOpenShop, handleSellItem } from "@/lib/dm/shop-tools";
import { handleGenerateSettlement } from "@/lib/dm/settlement-tools";
import { handleLocationCall } from "@/lib/dm/turn-location";
import { handleRecordEvent, handleRequestPlayerInput } from "@/lib/dm/turn-player-tools";
import { modelCallArguments, oneCastingCall } from "@/lib/dm/turn-tools";
import { imagesAvailable } from "@/lib/capabilities";
import { imageProducerReady } from "@/lib/image-generate";
import { handleGenerateImage } from "@/lib/dm/images";
import { handleRequestRoll } from "@/lib/dm/invoke-roll";
import { handleSplitDamage } from "@/lib/dm/split-damage";
import { strictBooleanArgs } from "@/lib/dm/arg-coerce";
import { listedCalls, listRefusal, oneCasting, PART_LISTS, partsResult, type OneCasting } from "@/lib/dm/action-parts-logic";
import { awayCall, gateAiCall } from "@/lib/dm/ai-gate";
import { sceneSheets } from "@/lib/dm/party-split";
import { afterArrival, hurtBy, moveWithSpell } from "@/lib/dm/magic-arrival";
import { conductGate } from "@/lib/dm/party-conduct";
import { placeFighters } from "@/lib/dm/fight-placement";
import { characterCallUnasked, moveHeldOff, prepareWordFor } from "@/lib/dm/player-word";
import { EXPLORE_TOOL_NAMES, handleExploreCall } from "@/lib/dm/explore-tools";
import { watchRungs } from "@/lib/dm/romance-stage-lines";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { registerHeldRunner, runHeld } from "@/lib/dm/held-call";
import { deedRefusal } from "@/lib/dm/deed-guard";
import { heldRollUserIds } from "@/lib/dice/held-rolls";
import { listMembers } from "@/lib/db/campaigns";
import { listSheets } from "@/lib/db/sheets";
import { landWaits } from "@/lib/dm/retort-wait";
import { settleBoard } from "@/lib/dm/board-settle";
import { adoptPetName } from "@/lib/dm/pet-name";
import { withTravellers } from "@/lib/dm/on-the-road";

const MUTATIONS = new Set<string>(MUTATION_TOOL_NAMES);
const ENCOUNTERS = new Set<string>(ENCOUNTER_TOOL_NAMES);

export type DispatchContext = {
  campaign: Campaign;
  turn: DmTurn;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
  realDiceUserIds: Set<string>;
  // A call the server built itself from a stat block, inside a legendary
  // option it plays whole (src/lib/dm/legendary-play.ts): no number or
  // condition in it is the model's, so the AI's gate (ai-gate.ts), there to
  // keep the model's own numbers out, has nothing to hold back.
  serverBuilt?: boolean;
  // The model's tool call this answers, for a roll that holds it: the
  // resumed turn answers that call (turn.ts).
  toolCallId?: string | null;
  // An AI GM sent the call (src/lib/dm/invoke.ts: a connected agent program,
  // a delegated turn). Its request_roll is marked as asked for, as the turn
  // loop's is (invoke-roll.ts aiAsked).
  aiCall?: boolean;
  // The server's own call (ai-gate.ts GateContext.engine).
  engine?: boolean;
  // A start_encounter that opens a fight a person prepared
  // (encounter-templates.ts deployTemplate), as the storyteller's
  // run_prepared_encounter says of its own (encounter-tools.ts).
  prepared?: boolean;
};

export async function dispatchAdjudication(
  name: string,
  sentArguments: string,
  context: DispatchContext,
): Promise<ToolResult> {
  // An answer that would slay its attacker waits only on the reaction
  // decision right after the hit (retort-wait.ts): any other call lands it
  // first, at this one door, in the same GM turn as in a later one. Waiting
  // out the rest of the turn, the goblin it slays swung again in the same
  // reply, and a reply that ended the fight dropped it.
  const landed = name === "use_reaction" || !context.turn ? [] : landWaits(context.campaign, context.turn);
  // The call reads the sheets as the landing left them (Grim Harvest heals
  // the one whose spell slew).
  const sheets = landed.length ? listSheets(context.campaign.id) : context.sheets;
  const ready = landed.length ? { ...context, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])) } : context;
  // A romance rung the call moves, up or down, is told to the table here,
  // at the one door the AI's turn and a person's console share (issue 640).
  const result = await watchRungs(context.campaign, name, () => dispatchCall(name, sentArguments, ready));
  // Their owners' creatures come along (pet-walk.ts), and what that drew is
  // told with the call that drew it.
  const { notes } = settleBoard(context.campaign.id);
  return landed.length || notes.length
    ? { ...result, ...(landed.length ? { answersLanded: landed } : {}), ...(notes.length ? { petsOnTheWay: notes } : {}) }
    : result;
}

async function dispatchCall(
  name: string,
  sentArguments: string,
  context: DispatchContext,
  // One entry of a heal list: the casting its entries share.
  casting?: OneCasting,
): Promise<ToolResult> {
  const { campaign, turn, sheets, sheetsById } = context;
  // The arguments as every gate and handler reads them, as the model's turn
  // loop reads them (turn.ts modelCallArguments).
  const door = modelCallArguments(campaign, name, sentArguments, sheets);
  if ("refusal" in door) {
    return door.refusal;
  }
  sentArguments = door.rawArguments;
  // A chest's items, a shopping list, the creatures a healing spell
  // reaches: each entry the one-entry call it always was
  // (src/lib/dm/action-parts-logic.ts listedCalls), for a connected agent
  // program and the console as for the model's turn loop (turn.ts).
  const each = listedCalls(name, sentArguments);
  const refused = each ? (listRefusal(name, each) ?? awayCall(name, JSON.parse(sentArguments), context)) : null;
  if (refused) {
    return refused;
  }
  // One casting over several creatures goes on below as the one call it is
  // (turn.ts oneCastingCall).
  const whole = each ? oneCastingCall(campaign, name, sentArguments, each, sheets) : null;
  if (whole && "refusal" in whole) {
    return whole.refusal;
  }
  if (whole) {
    sentArguments = whole.rawArguments;
  }
  if (each && !whole) {
    const shared = oneCasting(name, each);
    const outcomes: Record<string, unknown>[] = [];
    for (const one of each) {
      outcomes.push(await dispatchCall(name, JSON.stringify(one), context, shared));
    }
    return partsResult(outcomes, PART_LISTS[name].key);
  }
  // "false" sent as a string is false (src/lib/dm/arg-coerce.ts).
  let coerced = strictBooleanArgs(sentArguments);
  adoptPetName(campaign, coerced, sheets, sheetsById);
  // A connected agent program is held to its player's words as the AI is
  // (src/lib/dm/player-word.ts); at a table in another language they are
  // read once first. A fight it opens places everyone as the AI's does
  // (src/lib/dm/fight-placement.ts).
  if (!context.engine) {
    [, coerced] = await Promise.all([prepareWordFor(campaign, turn ?? null, coerced, name), context.prepared ? coerced : placeFighters(campaign, turn ?? null, name, coerced)]);
  }
  // The model's damage, healing and binding conditions are the server's to
  // roll (src/lib/dm/ai-gate.ts); the console keeps its free hand.
  const gated = context.serverBuilt ? { args: coerced } : gateAiCall(name, coerced, { campaign, turn, sheetsById, engine: context.engine });
  if ("result" in gated) {
    return gated.result;
  }
  const rawArguments = gated.args;
  // A deed out of a fight by a character who cannot act (deed-guard.ts).
  const unable = deedRefusal(campaign.id, name, rawArguments, context.sheets, sheetsById);
  if (unable) {
    return unable;
  }
  // Held so a roll inside it may wait on its player (src/lib/dm/held-call.ts).
  return runHeld(campaign, turn, { name, rawArguments, toolCallId: context.toolCallId ?? null }, () => engineCall(name, rawArguments, context, casting));
}

// A pick-up of a thing the story laid down and no list holds is the grant it
// stands for (gear-ground.ts grantForPickUp), past every gate a grant passes.
function pickedUp(result: ToolResult, context: DispatchContext): ToolResult | Promise<ToolResult> {
  const grant = grantForPickUp(result);
  return grant ? dispatchCall("grant_item", JSON.stringify(grant), context) : result;
}

// The handler a call names, past the gates: the part of the call a held roll
// runs again (held-call.ts registerHeldRunner, below).
function engineCall(
  name: string,
  rawArguments: string,
  context: DispatchContext,
  casting?: OneCasting,
): ToolResult | Promise<ToolResult> {
  const { campaign, turn, sheets, sheetsById } = context;
  if (MUTATIONS.has(name)) {
    // inventoryApprovals holds for whoever runs the table: an item or gold
    // change to a player character is an offer they answer, from the console
    // as from the AI's turn (turn.ts).
    return (
      maybeProposeItemChange(campaign, turn.id, name, rawArguments, sheetsById) ??
      applyDmMutation(campaign, turn.id, name, rawArguments, sheets, sheetsById, turn, casting).result
    );
  }
  // A legendary action named with what it buys needs (the GM's card, the
  // console's form filled in): the spend and its follow-up as one step,
  // the action given back if the engine refuses the follow-up
  // (src/lib/dm/legendary-play.ts, issue 685 audit).
  if (name === "legendary_action" && playsWhole(rawArguments)) {
    return playLegendaryAction(campaign, turn, rawArguments, (tool, args) => dispatchCall(tool, JSON.stringify(args), { ...context, serverBuilt: true }));
  }
  if (ENCOUNTERS.has(name)) {
    return applyEncounterCall(campaign, turn, name, rawArguments, sheets, sheetsById, {
      realDiceUserIds: context.realDiceUserIds,
      toolCallId: context.toolCallId ?? null,
      ...(context.prepared ? { prepared: true } : {}),
    }).result;
  }

  // Lifting, lifestyles, downtime and afflictions (src/lib/dm/explore-tools.ts).
  if ((EXPLORE_TOOL_NAMES as readonly string[]).includes(name)) {
    return handleExploreCall(campaign, turn, name, rawArguments, sheets, sheetsById);
  }

  switch (name) {
    case "request_roll":
      return handleRequestRoll(
        campaign,
        turn,
        rawArguments,
        sheets,
        sheetsById,
        context.realDiceUserIds,
        undefined,
        // Not a call the server built or runs again itself.
        context.aiCall === true && !context.serverBuilt,
      );
    case "cast_buff": {
      const unasked = characterCallUnasked(campaign.id, turn, rawArguments, "characterId");
      // A march the players have not chosen yet is no road to cast for
      // (journey-casts.ts).
      const held = marchAskedIn(campaign.id, turn.id) ? roadCastHeld(campaign, turn, rawArguments) : null;
      return unasked ?? conductGate(campaign, name, rawArguments) ?? held ?? handleCastBuff(campaign, turn, rawArguments, sheets, sheetsById);
    }
    // "Everyone" is everyone in the scene while the party is split up (issue
    // 951): a rest, a group check, what there is to notice, a hoard and a
    // road are the scene's, and a call that names someone elsewhere has been
    // refused by now (ai-gate.ts awayCall).
    case "take_rest":
      return handleTakeRest(campaign, turn.id, rawArguments, sceneSheets(campaign.id, sheets), sheetsById);
    case "group_check":
      return handleGroupCheck(campaign, turn, rawArguments, sceneSheets(campaign.id, sheets), sheetsById);
    case "check_notice":
      return handleCheckNotice(campaign, turn, rawArguments, sceneSheets(campaign.id, sheets), sheetsById);
    case "split_damage":
      return handleSplitDamage(campaign, turn, rawArguments, sheets, sheetsById);
    case "apply_hazard":
      return handleApplyHazard(campaign, turn, rawArguments, sceneSheets(campaign.id, sheets), sheetsById);
    case "summon_pet":
      // A familiar is Find Familiar cast (familiar-cast.ts); the other pets bind.
      return (
        summonFamiliar(campaign, rawArguments, sheets, sheetsById, (cast) => applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify(cast), sheets, sheetsById).result) ??
        handleSummonPet(campaign, rawArguments, sheets, sheetsById)
      );
    case "pet_attack": {
      const unasked = characterCallUnasked(campaign.id, turn, rawArguments, "characterId");
      return unasked ? unasked : handlePetAttack(campaign, turn, rawArguments, sheets, sheetsById);
    }
    case "damage_pet":
      return handleDamagePet(campaign, rawArguments, sheets, sheetsById);
    case "dismiss_pet":
      return handleDismissPet(campaign, rawArguments, sheets, sheetsById);
    case "set_npc":
      return handleSetNpc(campaign, rawArguments);
    case "npc_state":
      return handleNpcState(campaign, rawArguments);
    case "npc_reaction":
      return handleNpcReaction(campaign, turn, rawArguments);
    case "social_check":
      return handleSocialCheck(campaign, turn, rawArguments, sheets, sheetsById);
    case "relationship_beat":
      return handleRelationshipBeat(campaign, turn, rawArguments, sheets, sheetsById);
    case "romance_advance":
      return handleRomanceAdvance(campaign, turn, rawArguments, sheets, sheetsById);
    case "relationship_end":
      return handleRelationshipEnd(campaign, rawArguments, sheets, sheetsById);
    case "relationship_scheme":
      return handleRelationshipScheme(campaign, rawArguments, sheets, sheetsById);
    case "roll_treasure":
      return handleRollTreasure(campaign, turn, rawArguments, sceneSheets(campaign.id, sheets), sheetsById);
    case "travel": {
      const set = handleTravel(campaign, turn, rawArguments, sceneSheets(campaign.id, sheets), sheetsById);
      if (typeof set.error === "string" && (set.refused || marchAskedIn(campaign.id, turn.id))) {
        return { ...set, error: `${set.error}${takeBackRoadCasts(campaign, turn, sceneSheets(campaign.id, sheets))}` };
      }
      const travelled = onTheWay(campaign.id, rawArguments, set);
      // A crossing that reached the far shore lands the party there itself
      // (issue 1352): the arrival is the server's, through the same gated
      // move a move_party call makes, so a small model that forgets the
      // move_party never leaves the party at sea, and none other can skip the
      // voyage.
      if (typeof travelled.arriveAt === "string" && typeof travelled.error !== "string") {
        // Only those who sailed: a friend left on the quay is on it still.
        const landed = handleLocationCall(campaign, "move_party", withTravellers(JSON.stringify({ name: travelled.arriveAt, visionClear: false }), JSON.parse(rawArguments || "{}"), campaign), false);
        if (typeof landed.location === "string") {
          afterArrival(campaign, landed.location, sheets);
        }
        const { arriveAt: _arriveAt, ...rest } = travelled;
        void _arriveAt;
        return {
          ...rest,
          arrived: typeof landed.error === "string" ? undefined : landed.location,
          note: `${typeof rest.note === "string" ? rest.note : ""}${typeof landed.error === "string" ? ` The landing failed: ${landed.error}` : ` The party is now at ${String(landed.location)}; no move_party is needed.`}`,
        };
      }
      return travelled;
    }
    case "pass_time":
      return handlePassTime(campaign, turn.id, rawArguments, sheets);
    case "set_weather":
      return handleSetWeather(campaign, rawArguments);
    case "show_title":
      return handleShowTitle(campaign, rawArguments);
    case "show_handout":
      return handleShowHandout(campaign, turn, rawArguments);
    case "dismiss_handout":
      return handleDismissHandout(campaign, rawArguments);
    case "set_quest":
      return handleSetQuest(campaign, rawArguments);
    case "tick_objective":
      return handleTickObjective(campaign, rawArguments);
    case "adjust_reputation":
      return handleAdjustReputation(campaign, rawArguments);
    case "open_shop":
      return handleOpenShop(campaign, rawArguments);
    case "generate_settlement":
      return handleGenerateSettlement(campaign, rawArguments);
    case "buy_item":
      return handleBuyItem(campaign, rawArguments);
    case "sell_item":
      return handleSellItem(campaign, rawArguments);
    case "haggle":
      return handleHaggle(campaign, rawArguments);
    case "faction_note":
      return handleFactionNote(campaign, rawArguments);
    case "story_mark":
      return handleStoryMark(campaign, rawArguments);
    case "party_stash":
      return handlePartyStash(campaign, rawArguments, sheets, sheetsById);
    case "set_effect":
      return handleSetEffect(campaign, rawArguments, sheets, sheetsById);
    case "clear_effect":
      return handleClearEffect(campaign, rawArguments, sheets, sheetsById);
    case "start_scene":
      return handleStartScene(campaign, rawArguments, sceneSheets(campaign.id, sheets), sheetsById);
    case "scene_check":
      return handleSceneCheck(campaign, rawArguments, sheets, sheetsById);
    case "end_scene":
      return handleEndScene(campaign, rawArguments);
    case "set_ambience":
      return handleSetAmbience(campaign, rawArguments);
    case "play_sting":
      return handlePlaySting(campaign, rawArguments, turn, (cueId) => takeStartleSting(campaign, turn, cueId));
    case "mount_up":
      return handleMountUp(campaign, rawArguments, sheets, sheetsById, turn);
    case "dismount":
      return handleDismount(campaign, rawArguments, sheets, sheetsById, turn);
    case "handle_item":
      return pickedUp(handleItemCall(campaign, rawArguments, sheets, sheetsById, turn), context);
    case "hide_or_reveal":
      return handleHideOrReveal(campaign, rawArguments);
    case "shift_ground":
      return handleShiftGround(campaign, turn, rawArguments);
    case "damage_object":
      return handleDamageObject(rawArguments, campaign, turn);
    case "add_companion":
      return handleAddCompanion(campaign, rawArguments, sheets);
    case "dismiss_companion":
      return dismissCompanion(campaign, rawArguments, sheets, turn.actor === "ai" ? "ai" : "person");
    case "move_party":
    case "update_location":
      return (async () => {
        // Players who said they are not going yet stay where they stand.
        const held = name === "move_party" ? moveHeldOff(campaign.id, turn) : null;
        if (held) {
          return held;
        }
        const pictures =
          campaign.gameSettings.mapsEnabled &&
          imageProducerReady(campaign.settings) &&
          (await imagesAvailable(campaign.settings));
        // A travel spell cast this turn lands the AI's move where the spell
        // takes it (src/lib/dm/magic-arrival.ts): Teleport's d100, a plane
        // the rod names, a ward in the way. A person at the console moves the
        // party where they say.
        const result =
          name === "move_party"
            ? moveWithSpell(campaign, rawArguments, { sheets, sheetsById }, turn.actor === "ai", (raw) => handleLocationCall(campaign, name, raw, pictures, turn.actor !== "ai"), hurtBy(campaign, turn.id, sheets, sheetsById))
            : handleLocationCall(campaign, name, rawArguments, pictures, turn.actor !== "ai");
        // Bookkeeping the model's turn uses to link its narration to a map;
        // a person's narration is a separate message, so it goes no further.
        delete result.movedToNewLocation;
        delete result._locationId;
        delete result._mapAvailable;
        return result;
      })();
    case "request_player_input":
      return handleRequestPlayerInput(campaign, rawArguments, sheets, sheetsById);
    case "generate_image":
      return handleGenerateImage(campaign, rawArguments, context.aiCall && turn ? turn.id : undefined);
    case "record_event":
      return handleRecordEvent(campaign, rawArguments, sheets, sheetsById);
    case "complete_beat":
      // A person at the console is the record: their word ticks the beat's
      // steps. An AI's claim is checked against the act's record (arc.ts).
      return claimBeat(campaign.id, rawArguments, false, { believed: turn.actor !== "ai" }).then((outcome) => {
        // A person's "Beat achieved" counts toward the chapter the way the
        // AI's does at the end of its turn (turn.ts): the console used to
        // drop the flags, so a human table's chapters only closed at the
        // message cap. A connected agent program's turn is an AI turn with
        // no end of the loop to count it there, so its beat counts here too.
        if ((turn.actor !== "ai" || turn.conversation[0]?.content === AGENT_MARK) && outcome.completed) {
          enqueueDmJob(campaign.id, () => maybeCloseChapter(campaign.id, { beatCompleted: true, beatGated: outcome.gated }));
        }
        return outcome.result;
      });
    case "write_campaign_note":
      return handleWriteCampaignNote(campaign, rawArguments);
    case "send_whisper":
      return handleSendWhisper(campaign, turn.id, rawArguments, sheets, sheetsById);
    case "recall_story":
      return handleRecallStory(campaign, rawArguments);
    case "search_lore":
      return handleSearchLore(campaign.id, rawArguments);
    case "read_card":
      return handleReadCard(campaign, rawArguments);
    default:
      return { error: `The engine has no action called "${name}".`, retry: true };
  }
}

// A held roll landed: its call runs again by the same handler, past the gates
// it already passed (src/lib/dm/held-call.ts). A call whose handler waits on
// something else (a picture's backend) holds no roll, so it never comes back.
registerHeldRunner((campaign, turn, call) => {
  const sheets = listSheets(campaign.id);
  const sheetsById = new Map(sheets.map((sheet) => [sheet.id, sheet]));
  const realDiceUserIds = heldRollUserIds(campaign.gameSettings.dicePolicy, listMembers(campaign.id));
  const result = engineCall(call.name, call.rawArguments, { campaign, turn, sheets, sheetsById, realDiceUserIds, toolCallId: call.toolCallId, serverBuilt: true });
  if (result instanceof Promise) {
    void result.catch(() => {});
    return { error: `${call.name} cannot be run again once a roll lands.`, retry: true };
  }
  return result;
});
