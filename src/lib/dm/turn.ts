import { FIGHT_BEGUN_NOTE } from "@/lib/prompt-boundary";
import { unnumbered } from "@/lib/dm/encounter-logic";
import { dialogueAnswer, dialogueFallback, partyDialogueAnswers, type DirectQuestion } from "@/lib/dm/direct-npc-question";
import { readWords } from "@/lib/dm/player-word-read";
import { lineViolations } from "@/lib/dm/safety-lines-logic";
import { tableLine, tableT } from "@/lib/dm/lend-character";
import { TABLE_LANGUAGE_NAMES } from "@/lib/schemas/game-settings-options";
import { languageNoteFor, withLanguage } from "@/lib/dm/table-language-logic";
import { justRested } from "@/lib/db/clock";
import { leftAfter, turnLeft } from "@/lib/dm/turn-left";
import { unheldLine, unheldNote, unheldSpells } from "@/lib/dm/unheld-spell";
import { strikeDeclared, strikeNoteFor, strikeUnanswered } from "@/lib/dm/hero-strike";
import { unopenedStrikePrompt } from "@/lib/dm/first-strike-logic";
import { settleTimeTold } from "@/lib/dm/time-told";
import { placeAcrossRealms } from "@/lib/realms/realm-here";
import { hurtBy, moveBesideSpell, moveWithSpell } from "@/lib/dm/magic-arrival";
import { turnClockMinutes } from "@/lib/db/clock-moves";
import { timeShortPrompt, toldPastClock } from "@/lib/dm/time-short-logic";
import { armsWatchRow } from "@/lib/dm/after-roll-table";
import { noteToolCallHealth } from "@/lib/tool-call-health";
import { spellMechanicsFor } from "@/lib/content";
import { getCampaignById, getFloor, listMembers, setFloor, type Campaign, type Floor } from "@/lib/db/campaigns";
import { spotlightOn, spotlightWaiting as spotlightStillWaits } from "@/lib/dm/spotlight-logic";
import { isOocAnswer, isPrologue, moveAwaitsTurn, oocQuestionKind, type OocKind } from "@/lib/dm/ooc-question";
import { fightOwesTurn } from "@/lib/dm/quiet-handoff";
import { tableGathering } from "@/lib/dm/table-wait";
import {
  failStaleRunningTurns,
  getAwaitingTurn,
  getDmTurn,
  listPendingForTurn,
  saveDmTurn,
  dropHeldCalls,
  takeHeldCalls,
  type HeldCall,
  type WatchStop,
  type DmTurn,
  watchChoiceOf,
} from "@/lib/db/dm-turns";
import { ENEMY_TURN_NAME, turnOwner } from "@/lib/dm/turn-owner";
import { haltDmTurn } from "@/lib/dm/turn-halt";
import { assertJobLive, DmJobStopped, jobAbandoned, runInTurnScope, setJobStage } from "@/lib/dm/job-control";
import { noteTurnCall, turnCallOptions } from "@/lib/dm/turn-fit";
import { MORE_TOOLS } from "@/lib/dm/tool-profiles";
import { DECIDE_NOW_NOTE, REFUSED_THOUGHT_TOKENS, SMALL_MODEL_REASONING_CHARS } from "@/lib/dm/model-tuning-logic";
import { doneParts } from "@/lib/dm/action-parts-logic";
import { listRecentMessages, type CampaignMessage } from "@/lib/db/messages";
import { narrationShown, takeNarrationSeq } from "@/lib/dm/narration-slot";
import { getSheetById } from "@/lib/db/sheets";
import { forcerOfCall, holdBehindStop, parkForWatch, runWithForetold } from "@/lib/dm/foresight";
import { carryReactionNote, runReactionAtStop } from "@/lib/dm/reaction-stop";
import { beforeChoiceOf } from "@/lib/dm/foresight-before";
import { slayersCounterAtStop } from "@/lib/dm/slayers-counter";
import { layCloudTurn } from "@/lib/dm/cloud-rune";
import { runWithShift } from "@/lib/dm/chronal-shift";
import { heldRollUserIds } from "@/lib/dice/held-rolls";
import { publishEphemeral, publishPersisted } from "@/lib/events";
import { parseGenerateImageToolCall } from "@/lib/image-tool";
import { createStreamingArtifactFilter, extractReplyText, extractStoryText, stripReasoningArtifacts } from "@/lib/story-prompt";
import { salvageJsonToolCalls, salvageWrittenCalls } from "@/lib/dm/json-salvage";
import { imagesAvailable } from "@/lib/capabilities";
import { imageProducerReady } from "@/lib/image-generate";
import { startPlacing } from "@/lib/dm/fight-placement";
import { requestDmMessage, TOOLS_CLOSED_NOTE, type DmCallResult } from "@/lib/dm/model";
import type { ChatMessage } from "@/lib/model-client";
import { leftOut, leftOutPrompt } from "@/lib/dm/left-out-logic";
import { stopWordsFor } from "@/lib/language/language";
import { releaseHarnessConversation } from "@/lib/harness/bridge";
import { getDmStatus, setDmStatus } from "@/lib/dm/status";
import {
  extractToolCalls,
  type ParsedToolCall,
  madeRollsLine,
  rollAsksFromClaims,
  resolveSheetRef,
  rollsMade,
  rollsRecorded,
  salvageTextualToolCalls,
  salvageXmlToolCalls,
} from "@/lib/dm/rolls";
import { ARC_MARKER, stripToolText, withoutRollMarkers, withoutServerLines } from "@/lib/dm/tool-text";
import {
  earlierFigures,
  fakeEncounterPrompt,
  fightAnnounced,
  fightEnded,
  fleeingFoes,
  initiativeStartsFight,
  unpaidCast,
  unrolledBlowAt,
  unrolledBlowPrompt,
  unrolledEnemyBlowPrompt,
  unrolledFigure,
  unrolledDamagePrompt,
  struckByCall,
  uncheckedAttempt,
  uncheckedAttemptPrompt,
  movedParty,
  unmovedArrival,
  unmovedArrivalPrompt,
  passedTime,
  untoldTime,
  untoldTimePrompt,
  unendedFightPrompt,
  unfledFoePrompt,
} from "@/lib/dm/engine-boundary";
import { withoutAsides, withoutSentences, type PartRead } from "@/lib/dm/claims-logic";
import {
  createOrphanCloserFilter,
  arcBookkeepingPrompt,
  REPEAT_LOOKBACK,
  REPEATED_NARRATION_PROMPT,
  REPEATED_RESULT_PROMPT,
  freshPartOfRepeat,
  repeatsEarlierNarration,
  withoutOrphanClosers,
  withoutToolTalk,
} from "@/lib/dm/narration-tidy-logic";
import { liveStateFor, readAsides, readReply, readTurnEndInWords, registeringNames, ruledFor, turnOverFor } from "@/lib/dm/claims";
import type { SpokenLine } from "@/lib/dm/speech";
import { draftSpeech } from "@/lib/dm/draft-speech";
import { pcLineCuts, unsaidPlayerLines, writtenInEnglish, ENGLISH_LIGHT_WORDS } from "@/lib/dm/pc-speech-logic";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { withoutPlanningOpening } from "@/lib/dm/planning-talk-logic";
import { undoneLine } from "@/lib/dm/refused-calls-logic";
import { noteRefusedCalls } from "@/lib/dm/refused-calls";
import { notePassedOver } from "@/lib/dm/left-out";
import { calledBy, goesOnFrom, numbersIn, withKeptDrafts, type SetAsideDraft } from "@/lib/dm/draft-keep-logic";
import { clearWatchAnswered, markWatchAnswered } from "@/lib/dm/held-call";
import { backstopTurn } from "@/lib/dm/backstop-calls";
import { resumeBackstop } from "@/lib/dm/backstop-resume";
import { aiPlaysSheet } from "@/lib/dm/companion-command";
import { personRunsTable } from "@/lib/dm/enemies-due";
import { playerEndsTurnInWords, playerOnlyEndsTurn, prepareWordFor } from "@/lib/dm/player-word";
import { declaredTurnPrompt } from "@/lib/dm/turn-end-words-logic";
import {
  narratorKeepsPromptStart,
  noteTurnReuse,
  holdTurnWarmup,
  scheduleNextTurnCheck,
  takeTurnHead,
  type TurnHead,
} from "@/lib/dm/turn-warmup";
import { askedCheckPrompt, askedCheckRolls, checksAskedUnrolled } from "@/lib/dm/asked-check-logic";
import { formsAsked, formUnmade } from "@/lib/dm/form-told";
import { formToldPrompt } from "@/lib/dm/form-told-logic";
import { castToolHint, storedCastHint, unpaidCastPrompt } from "@/lib/dm/slotless-cast-logic";
import { storerHolding } from "@/lib/srd/spell-storing";
import { castAsked } from "@/lib/dm/cast-asked";
import { takeBackItemCast } from "@/lib/dm/item-use";
import { drawStopsCast, intentAnswered, intentCorrection, isStoredCast, returnedCardNote, unresolvedCards } from "@/lib/dm/intent-logic";
import { claimBeat } from "@/lib/dm/arc";
import { markActiveBeat, settleEarlyTicks, tickWaypointsFromCalls } from "@/lib/dm/waypoint-tick";
import { settleQuestPay } from "@/lib/dm/quest-reward";
import { enforceEngineBoundary, foughtThisTurn } from "@/lib/dm/narration-guard";
import { noteUnstartedFight, settleFightTold } from "@/lib/dm/fight-told";
import { UNWRITTEN, type SpokenWords } from "@/lib/language/spoken-logic";
import { lostBrackets, sealedStream, sealTakes, withOpenQuotes } from "@/lib/language/spoken-words";
import { mostlyEnglishNarration, textKey } from "@/lib/language/text-logic";
import { partingOwed, readParting, sceneCutDue, sceneHistory } from "@/lib/dm/party-split";
import { rejoinIfSaid } from "@/lib/dm/party-rejoin";
import { noteUnrecordedDeeds } from "@/lib/dm/deed-claims";
import { recordDeclaredDeeds, settleStoryMoves } from "@/lib/dm/story-moves-settle";
import { itemsReadable, openItems, readItemMoves, settleItemClaims, standingClaims } from "@/lib/dm/item-claims";
import { awardAlreadyPaid } from "@/lib/dm/ai-gate";
import { salesInPieces } from "@/lib/dm/sale-pieces";
import { coinBesidePurchases, handOffsBesideRolls, type WaitingCall, rollDecides, rollingBeat, tellingStands, unrecordedItemsPrompt } from "@/lib/dm/item-claims-logic";
import { callsAfterRoll, heldForRoll, rollPassed, waitsForRoll } from "@/lib/dm/roll-order-logic";
import type { ItemClaim } from "@/lib/dm/item-read-logic";
import { exchangeWords } from "@/lib/dm/story-moves";
import { sendWhisperTool, fightRulesText } from "@/lib/dm/prompt";
import {
  deliverWhisper,
  FALLBACK_WHISPER_MESSAGE,
  handleSendWhisper,
  WHISPER_CAP_PER_TURN,
} from "@/lib/dm/whispers";
import { listPendingPlayerWhispers } from "@/lib/db/dm-whispers";
import { storyMarkFor, tickWorldState } from "@/lib/dm/world-tick";
import { storyMoved, storyPeaked } from "@/lib/dm/world-tick-logic";
import { tickAdvances } from "@/lib/dm/advance-tick";
import { bumpAiTurns } from "@/lib/db/advances";
import { isStageEnabled } from "@/lib/dm/stages";
import { handleRecallStory } from "@/lib/dm/recall";
import { handleSearchLore } from "@/lib/dm/lore-search";
import { handleReadCard } from "@/lib/dm/prep-card-tool";
import { handleWriteCampaignNote } from "@/lib/dm/note-tools";
import { compactionEvicted } from "@/lib/dm/context-budget";
import { maybeCloseChapter } from "@/lib/dm/chapter-close";
import { chapterSummaryOwed } from "@/lib/dm/chapter-upkeep";
import { getCurrentLocation } from "@/lib/db/locations";
import { compactHistoryInBackground } from "@/lib/dm/compaction";
import { createDeltaBatcher } from "@/lib/dm/delta-buffer";
import {
  fightOwnsFloor,
  settleTurn,
  turnHolder,
  resolveTurnFromPlayerWords,
} from "@/lib/dm/encounter-tools";
import { askForInitiative } from "@/lib/dm/initiative-ask";
import { withInitiativeCards } from "@/lib/dm/initiative-cards-logic";
import { forgetSceneTime, passSceneTime } from "@/lib/dm/scene-time";
import { postHeldAutoFails } from "@/lib/dm/invoke-roll";
import { spendHitDiceInWords } from "@/lib/dm/rest-tools";
import { CHECK_TOOL_NAMES } from "@/lib/dm/check-tools";
import { HAZARD_TOOL_NAMES } from "@/lib/dm/hazard-tools";
import { SPLIT_DAMAGE_TOOL_NAMES } from "@/lib/dm/split-damage";
import { mergedCallText, offeredAs } from "@/lib/dm/tool-merge-logic";
import { PET_TOOL_NAMES } from "@/lib/dm/pet-tools";
import { SOCIAL_TOOL_NAMES, handleSetNpc } from "@/lib/dm/social-tools";
import { handleNpcState, NPC_STATE_TOOL_NAMES } from "@/lib/dm/npc-state-tools";
import { readStateGuard } from "@/lib/dm/npc-state-guard";
import { stateGuardPrompt } from "@/lib/dm/npc-state-guard-logic";
import { getNpcByName } from "@/lib/db/npcs";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { RELATIONSHIP_TOOL_NAMES } from "@/lib/dm/relationship-tools";
import { PARTY_TOOL_NAMES } from "@/lib/dm/party-tools";
import { SCENE_TOOL_NAMES } from "@/lib/dm/scene-tools";
import { AMBIENCE_TOOL_NAMES, handleSetAmbience } from "@/lib/dm/ambience-tools";
import { MOUNT_TOOL_NAMES } from "@/lib/dm/mount-tools";
import { GEAR_TOOL_NAMES } from "@/lib/dm/gear-tool";
import { BOARD_SECRET_TOOL_NAMES } from "@/lib/dm/board-secrets";
import { SHIFT_GROUND_TOOL_NAMES } from "@/lib/dm/shift-ground";
import { EFFECT_TOOL_NAMES } from "@/lib/dm/effect-tools";
import { WORLD_TOOL_NAMES } from "@/lib/dm/world-tools";
import { EXPLORE_TOOL_NAMES } from "@/lib/dm/explore-tools";
import { BINDER_TOOL_NAMES } from "@/lib/dm/binder-tools";
import { FACTION_TOOL_NAMES } from "@/lib/dm/faction-tools";
import { SHOP_TOOL_NAMES } from "@/lib/dm/shop-tools";
import { firedEventsNote } from "@/lib/dm/fight-events";
import { SETTLEMENT_TOOL_NAMES } from "@/lib/dm/settlement-tools";
import { COMPANION_TOOL_NAMES } from "@/lib/dm/companion-tools";
import { getActiveEncounter, listEnemies } from "@/lib/db/encounters";
import { turnAllSpent } from "@/lib/dm/turn-spent";
import { answerLandedCards } from "@/lib/dm/turn-roll-answers";
import { mendReply } from "@/lib/dm/known-ids";
import { answerModelCall, CARDS_OUT, forgetRefusals, PARKED, resolveModelCall, WATCH_HELD } from "@/lib/dm/turn-resolve";
import { argsObject, calledToolNames, companionQuestionTurn, ENCOUNTER_NAMES, linesOf, loadContext, MUTATION_NAMES, playerLinesSinceDm, proseOnlyTools, recentGmNarrations, recentRollsShown, rememberToolsSent, turnCalls, type TurnContext, turnLines, turnRolls } from "@/lib/dm/turn-context";
import { bindTurn, type CarriedTurn, haltOpeningTurn, type OpeningTurn, openTurn } from "@/lib/dm/turn-open";
import { buildMapText } from "@/lib/dm/turn-encounter-state";
import { cardReply, cardRolledHere, cardsPlayed, cardsToSettle, directCardKey, directCards, giveCardsBack } from "@/lib/dm/turn-cards";
import { castFillsArea, castListed, castSlotlessFor, ritualReadingHint, runItemCall } from "@/lib/dm/turn-casts";
import { compactToolsThatFit, dmTurnToolCatalogue, dmTurnTools, dmTurnTuning, handleMoreTools, keepsToolsThroughFightEnd, keepsToolsThroughFightStart, modelCallArguments, offersTool } from "@/lib/dm/turn-tools";
import { finalize, warmNextTurnFor } from "@/lib/dm/turn-finalize";
import { handleLocationCall } from "@/lib/dm/turn-location";
import { CLOSING_LINE_NOTE, askedBeforeTelling, closingLineOnly, handleRecordEvent, parseSpotlightSheets, playerInputResult } from "@/lib/dm/turn-player-tools";
import { cardsAtFightStart } from "@/lib/dm/direct-card-logic";

// World, party, scene, mount and gear calls: each one sends the turn to the
// follow-up branch, where it runs.
const WORLD_RUN_NAMES = new Set<string>([
  ...WORLD_TOOL_NAMES,
  ...EXPLORE_TOOL_NAMES,
  ...PARTY_TOOL_NAMES,
  ...EFFECT_TOOL_NAMES,
  ...SCENE_TOOL_NAMES,
  ...MOUNT_TOOL_NAMES,
  ...GEAR_TOOL_NAMES,
  ...BOARD_SECRET_TOOL_NAMES,
  ...SHIFT_GROUND_TOOL_NAMES,
  ...AMBIENCE_TOOL_NAMES,
  ...BINDER_TOOL_NAMES,
  ...FACTION_TOOL_NAMES,
  ...SHOP_TOOL_NAMES,
  ...SETTLEMENT_TOOL_NAMES,
]);
// Every call that sends a DM turn on to the follow-up branch, where the
// calls run (or that ran before it, as bookkeeping). A call outside it, with
// narration beside it, is answered "ok" and never run: each tool dmTurnTools
// offers must be here (scripts/test-turn-runs-every-tool.mjs holds them
// together).
export const TURN_RUN_NAMES: ReadonlySet<string> = new Set<string>([
  "request_roll",
  "request_player_input",
  ...MUTATION_NAMES,
  ...ENCOUNTER_NAMES,
  "cast_buff",
  "take_rest",
  ...COMPANION_TOOL_NAMES,
  "move_party",
  "update_location",
  "record_event",
  "complete_beat",
  "recall_story",
  "search_lore",
  "read_card",
  "story_mark",
  "write_campaign_note",
  "send_whisper",
  ...CHECK_TOOL_NAMES,
  ...HAZARD_TOOL_NAMES,
  ...SPLIT_DAMAGE_TOOL_NAMES,
  ...PET_TOOL_NAMES,
  ...SOCIAL_TOOL_NAMES,
  ...NPC_STATE_TOOL_NAMES,
  ...RELATIONSHIP_TOOL_NAMES,
  ...WORLD_RUN_NAMES,
  "generate_image",
  MORE_TOOLS,
]);

// The calls the loop answers itself, before the ones the engine carries out
// in the order sent (ranAbove in runAdvance holds the same names): look-ups,
// asks and the story's bookkeeping.
const RAN_BY_LOOP: ReadonlySet<string> = new Set([
  "request_player_input",
  "generate_image",
  "move_party",
  "update_location",
  "record_event",
  "complete_beat",
  "recall_story",
  "search_lore",
  "read_card",
  "write_campaign_note",
  "send_whisper",
  "set_npc",
  "npc_state",
  MORE_TOOLS,
]);

// One DM turn is a bounded tool loop: narrate -> maybe request rolls ->
// server rolls -> model interprets -> ... -> final narration. The model
// never invents dice results; every number comes from src/lib/dice.
//
// The turn is a PERSISTED state machine (dm_turns): when a roll belongs to
// a player using physical dice, the turn saves its conversation, parks as
// awaiting_rolls, and the queue job ends. Submitting the roll enqueues
// resumeDmTurn, which appends the results and continues. Parked turns
// survive restarts.
// Exported for the retry path (src/lib/dm/retry-turn.ts), which has to know
// where a resumed turn may re-enter the loop.
export const MAX_MODEL_CALLS = 4;

// Tools whose results decide an outcome the model cannot know yet (a hit, a
// save, a check, a contest, damage or healing rolled): narration written in
// the same model call is a premature guess and is withheld from players.
// Every roll and check is here, a plain request_roll too: the "set-up"
// beside one told what the check would find before it was rolled (Qwen3.6-35B
// described the hidden crawlway, the flooded chamber and the missing bell
// before the Investigation card, issue #531), and for a player on physical
// dice it stood on screen until they rolled. The roll card does the asking.
const OUTCOME_TOOLS = new Set([
  "request_roll",
  "group_check",
  "check_notice",
  "social_check",
  "npc_reaction",
  "pc_attack",
  "cast_at_enemy",
  "enemy_attack",
  "damage_enemy",
  "aoe_damage",
  "take_action",
  "cast_at_player",
  "legendary_action",
  "legendary_resist",
  "lair_action",
  "pet_attack",
  "apply_hazard",
  "use_reaction",
  "split_damage",
  "cast_buff",
  "heal",
  "apply_damage",
  "damage_pet",
  "use_item",
  "use_resource",
  "stabilize",
]);

// A relationship beat that rolls (a gift, a flirt) is a roll as much as
// request_roll is: the prose beside it told how the NPC took it before the
// dice did (issue 1165, where a gift's Persuasion roll failed).
function resolvesOutcome(toolCall: { name: string; rawArguments?: string }): boolean {
  return OUTCOME_TOOLS.has(toolCall.name) || rollingBeatCall(toolCall);
}

function rollingBeatCall(toolCall: { name: string; rawArguments?: string }): boolean {
  return toolCall.name === "relationship_beat" && rollingBeat(argsObject(toolCall.rawArguments ?? "{}").beat);
}

// The checks whose same-call prose is withheld since issue #531. Beside one
// that prose is often the scene the check happens in (an arrival written
// with check_notice), so the result that follows withheld text says so, as
// ROLL_RESULT_NOTE does for a roll, and the follow-up tells the scene too.
const UNSEEN_CHECKS = new Set(["group_check", "check_notice", "social_check", "npc_reaction"]);
const UNSEEN_CHECK_NOTE =
  "The table has seen nothing you wrote beside this check: narrate the moment and what the result decides together.";
// Calls whose result the prose beside them could not know, and often guessed
// (audit 2026-12-06 A1): plate armor "buckled on" beside a purchase refused
// for 5 gp against 1,500, "wake at dawn fully restored" beside a second long
// rest inside a day, which restores nobody; a journey's result may hold an
// encounter, a stretch of time what found the party in it. Their prose is
// kept until the call has run and then held back (runAdvance), not dropped
// as the text beside a roll is: each already sends the turn to a follow-up
// call, which tells it from the result, and a model that writes nothing
// after a rest or a wait leaves the held prose as the turn's story.
const TOLD_FROM_RESULT = new Set(["purchase", "take_rest", "travel", "pass_time"]);
// What the result of a call says when the prose beside it was held back, for
// one of those calls or for a call the engine carried out and answered with
// an error.
// And what the last result says when that prose was kept: a model shown only
// its own reply and a bare result wrote the homecoming out again from its
// first word (full arc run 2026-12-28, #4).
const SEEN_REPLY_NOTE =
  "The table has already read what you wrote beside this call. Go on from there: tell what the result adds, and repeat none of it.";
// The same for a telling that stood while its call was asked for, and could not.
const UNSEEN_TELLING_NOTE =
  "Your last telling is withdrawn and the table has not read it: tell the moment again, from what this result says really happened.";
const UNSEEN_REPLY_NOTE =
  "The table has seen nothing you wrote beside this call: tell the moment again, from what this result says really happened.";

// What table talk put to the GM asks of the turn about to run
// (ooc-question.ts oocQuestionKind), read from the table as it stands: the
// moves a spotlight or the table's wait still holds, a whisper waiting, a
// fight that owes the GM a turn.
function oocTurnKind(campaign: Campaign): OocKind {
  const history = sceneHistory(campaign, listRecentMessages(campaign.id, 400));
  const floor = getFloor(campaign.id);
  return oocQuestionKind(history, {
    heldMoves: (floor.mode === "spotlight" && spotlightStillWaits(floor)) || tableGathering(campaign.id),
    turnOwed: listPendingPlayerWhispers(campaign.id).length > 0 || fightOwesTurn(campaign.id),
  });
}

// Whether the turn about to run only answers table talk: the table's window
// for its next answers then stays where it is (src/lib/dm/loop.ts). Moved,
// it forgot the moves already in, and the round ended on one hero's line.
export function answersTableTalkOnly(campaignId: string): boolean {
  const campaign = getCampaignById(campaignId);
  return Boolean(campaign && campaign.status === "active" && oocTurnKind(campaign) === "answer");
}

export async function startDmTurn(campaignId: string, carried: CarriedTurn = {}) {
  let campaign = getCampaignById(campaignId);
  if (!campaign || campaign.status !== "active") {
    // A turn asked of a table that is not playing (back in the lobby, ended)
    // has nothing to answer, and the "thinking" its request raised goes.
    if (getDmStatus(campaignId) === "thinking") {
      setDmStatus(campaignId, "idle");
    }
    return;
  }
  failStaleRunningTurns(campaignId);

  // A question put to the GM out of character is answered on its own, first,
  // whenever it comes (arc run 2026-12-26, #13 and #64): before any scene is
  // cut or parting read, with nobody's move spent on it. When a turn is owed
  // as well, it runs afterwards as it would have, the answer in front of it.
  const asked = oocTurnKind(campaign);
  if (asked !== "none") {
    setDmStatus(campaignId, "thinking");
    const answering: OpeningTurn = { stage: "setting_scene", turn: null };
    setJobStage("setting_scene");
    try {
      await openTurn(campaign, sceneHistory(campaign, listRecentMessages(campaignId, 400)), [], answering, {}, true);
    } catch (error) {
      haltOpeningTurn(campaignId, answering, error);
      return;
    }
    if (asked === "answer") {
      return;
    }
    campaign = getCampaignById(campaignId) ?? campaign;
  }

  // 400 recent messages always over-covers the prompt builder's 100k-char
  // budget; the full transcript stays in the DB for compaction and chapters.
  let history = listRecentMessages(campaignId, 400);
  // A party split up (issue 951): the scene goes to the group whose move has
  // waited longest before anything is read, so the prompt, the place and the
  // people in it are theirs. Then the transcript is read as this scene reads
  // it: a move by someone elsewhere waits for the scene to come to them.
  // Before any cut: those whose own words put them back with the others are
  // with them again (party-rejoin.ts), so one reply answers them all.
  // These reads call the table's own narrator. A prompt being read ahead for
  // this turn must not give way to them as it does to another table's turn:
  // the turn waits for it a moment later, and stopped here it read the state
  // and the transcript itself (turn-warmup.ts holdTurnWarmup).
  const letGo = holdTurnWarmup(campaignId);
  try {
    if (await rejoinIfSaid(campaign, history)) {
      campaign = getCampaignById(campaignId) ?? campaign;
      history = listRecentMessages(campaignId, 400);
    }
    if (cutSceneIfDue(campaign, history)) {
      campaign = getCampaignById(campaignId) ?? campaign;
      history = listRecentMessages(campaignId, 400);
    }
    history = sceneHistory(campaign, history);
    // And the players' own words are read for whether they part the party
    // this turn: a small narrator moves "the party" when one slips off alone.
    await readParting(campaign, history);
  } finally {
    letGo();
  }
  // Read again: the parting read is a call to the model, and a line posted
  // while it was out is this turn's to answer (issue 1103, openTurn).
  history = sceneHistory(campaign, listRecentMessages(campaignId, 400));
  // Coalesced follow-up turn with nothing new to answer (the previous turn
  // already covered every message): skip instead of narrating into silence.
  // Pending player whispers count as new input: they never appear in the
  // message history, so without this check a whisper-triggered turn would
  // wrongly skip itself.
  const pendingWhispers = listPendingPlayerWhispers(campaignId);
  // An out-of-character answer is the GM's line too, but no reply to a move
  // posted before it: that move is still owed its turn. Nor is the prologue a
  // reply: the opening scene follows it.
  const newest = history[history.length - 1];
  if (history.length && newest.authorType === "dm" && !isPrologue(newest) && !pendingWhispers.length && !(isOocAnswer(newest.content) && moveAwaitsTurn(history))) {
    setDmStatus(campaignId, "idle");
    return;
  }

  setDmStatus(campaignId, "thinking");
  // Everything between here and the first model call used to run
  // unguarded: a throw anywhere in the prompt build left the table on "DM
  // at work" with no turn row, no notice and no Retry, and the next action
  // hit the same throw (issue #383). It now ends in the halted notice every
  // other failed turn writes.
  const opening: OpeningTurn = { stage: "setting_scene", turn: null };
  setJobStage("setting_scene");
  let opened: { context: TurnContext; turn: DmTurn } | null;
  try {
    opened = await openTurn(campaign, history, pendingWhispers, opening, carried);
  } catch (error) {
    haltOpeningTurn(campaignId, opening, error);
    return;
  }
  if (opened) {
    await advance(opened.context, opened.turn);
  }
}

// The scene cut to the group of a split party that is owed the next reply
// (party-split-logic.ts cutDue), as the move_party a person would run for
// it: the place, its sound and its people change as on any move, and the
// table reads the cut as a line of its own. True when it cut.
function cutSceneIfDue(campaign: Campaign, history: CampaignMessage[]): boolean {
  const group = sceneCutDue(campaign, history);
  if (!group?.place) {
    return false;
  }
  const cut = handleLocationCall(campaign, "move_party", JSON.stringify({ name: group.place, characterIds: group.ids }), false, true);
  return !("error" in cut);
}

// A parked turn closed with nothing more said: the rolls it waited on have
// published themselves and applied what they apply.
function closeUntold(campaignId: string, turn: DmTurn) {
  if (takeNarrationSeq(campaignId, turn.id) !== null) {
    // A message posted while the turn waited reserved a place for its
    // narration, and nothing will fill it; the draft bubble lets it go.
    publishEphemeral(campaignId, "dm_draft_seq", { seq: null });
  }
  turn.status = "done";
  saveDmTurn(turn);
  setDmStatus(campaignId, "idle");
}

// A turn parked on a swing that landed on nothing, once the story has gone
// on without it (src/lib/dm/open-roll-logic.ts parkedTurnIsStale): closed
// untold, where resuming it had the GM narrate a lost attack turns later.
export async function closeStaleDmTurn(campaignId: string, turnId: string) {
  const turn = getDmTurn(turnId);
  if (!turn || turn.status !== "awaiting_rolls" || listPendingForTurn(turnId).some((pending) => pending.status === "pending")) {
    return;
  }
  closeUntold(campaignId, turn);
  // Another turn may still wait on dice of its own.
  if (getAwaitingTurn(campaignId)) {
    setDmStatus(campaignId, "awaiting_rolls");
  }
}

export async function resumeDmTurn(campaignId: string, turnId: string) {
  const campaign = getCampaignById(campaignId);
  const turn = getDmTurn(turnId);
  if (!campaign || campaign.status !== "active" || !turn || turn.status !== "awaiting_rolls") {
    return;
  }
  const pendings = listPendingForTurn(turnId);
  if (pendings.some((pending) => pending.status === "pending")) {
    return;
  }
  // The rolls waited on the enemy-turn backstop, after the narration
  // (backstop-calls.ts): the pass goes on, and no model is asked again.
  if (backstopTurn(pendings)) {
    await resumeBackstop(campaignId, turnId);
    return;
  }
  // A person holds the seat now: the table switched from the AI while this
  // turn waited on a roll, or it was a pass delegated on the person's behalf.
  // The rolls already published and applied what they apply; there is no
  // model to hand them to, so the turn closes as a person's does rather than
  // narrating at a table the AI no longer runs.
  if (personRunsTable(campaign)) {
    closeUntold(campaignId, turn);
    return;
  }

  answerLandedCards(turn, pendings);

  // What a watch stop held back runs now, and may park the turn again.
  for (const pending of pendings) {
    const stop = pending.parkedFor === "watch" && pending.characterId ? takeHeldCalls(pending.id) : null;
    if (!stop || !pending.characterId) {
      continue;
    }
    // The process died among these calls: those that never answered may have
    // happened or not, so the model is told and they do not run twice.
    if (stop.taken) {
      for (const call of stop.calls) {
        if (call.id && !turn.conversation.some((message) => message.role === "tool" && message.tool_call_id === call.id)) {
          turn.conversation.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: "The server restarted around this action, so it may not have happened. Check the current state and send it again only if it did not.", retry: true }) });
        }
      }
      dropHeldCalls(pending.id);
      saveDmTurn(turn);
      continue;
    }
    // As a turn's own calls run: what they change is filed under it.
    bindTurn(campaignId, turn.id);
    const watcherId = pending.characterId;
    const waiting = await runInTurnScope(turn.id, () => runHeldCalls(loadContext(campaign), turn, watcherId, stop));
    dropHeldCalls(pending.id);
    if (waiting) {
      turn.status = "awaiting_rolls";
      saveDmTurn(turn);
      setDmStatus(campaignId, "awaiting_rolls");
      return;
    }
  }

  // A fight a held call opened has asked nobody for initiative. The party's
  // ambush rolls its Stealth as the fight opens, and for a player on their
  // own dice the call waits on that card: it returns parked, past the ask
  // that follows a fight's opening (resolveModelCall), and the run that
  // finishes it once the dice land is not the turn loop's (held-call.ts
  // runHeldAgain). The fight then stood open with no initiative card, the
  // narration went out, and the table sat on "Rolling initiative" until the
  // next turn dealt the card (issue 1109). The seats the server does not roll
  // for get their cards now, written into the opening's answer as a fight
  // opened in the loop writes them, and the turn waits on them.
  const opened = getActiveEncounter(campaignId);
  if (opened && !opened.orderReady) {
    const opening = pendings.find((pending) => pending.carry?.call?.name === "start_encounter")?.carry?.call?.toolCallId ?? null;
    const ask = askForInitiative(campaign, turn, heldRollUserIds(campaign.gameSettings.dicePolicy, listMembers(campaignId)), { toolCallId: opening });
    const answer = opening ? turn.conversation.findLast((message) => message.role === "tool" && message.tool_call_id === opening) : undefined;
    if (ask && answer && typeof answer.content === "string") {
      try {
        answer.content = JSON.stringify(withInitiativeCards(JSON.parse(answer.content) as ToolResult, ask));
      } catch {
        // An answer that is not an object keeps its words; the cards still go out.
      }
    }
    if (ask?.waiting.length) {
      turn.status = "awaiting_rolls";
      saveDmTurn(turn);
      setDmStatus(campaignId, "awaiting_rolls");
      return;
    }
  }

  // Positions may have changed while the turn was parked (the mover's own
  // click-to-move never wakes the DM), so the map snapshot baked into the
  // turn's GAME STATE can be stale. Hand the model a fresh one.
  const context = loadContext(campaign);
  const encounter = getActiveEncounter(campaignId);
  if (encounter) {
    const mapText = buildMapText(encounter.id, context.sheets);
    if (mapText) {
      turn.conversation.push({
        role: "user",
        content: `[GAME STATE UPDATE] Combatants may have moved while you waited on rolls. Current battle map (authoritative, replaces the one above):\n${mapText}`,
      });
    }
  }

  turn.status = "running";
  saveDmTurn(turn);
  setDmStatus(campaignId, "narrating");
  // The place it held while parked, or a fresh one after a restart: a move
  // posted while the model reads the rolls sits after this narration.
  narrationShown(campaignId, turn.id);
  await advance(context, turn);
}

// Retry entry point (src/lib/dm/retry-turn.ts): re-enter a halted turn from
// its persisted conversation. Lives here because advance() and loadContext()
// are turn internals; the retry's own guards run before this is called.
export async function reenterDmTurn(campaign: Campaign, turn: DmTurn) {
  // A retried turn thinks again before it speaks; a move posted meanwhile
  // belongs after its narration, as on the turn's first run.
  narrationShown(campaign.id, turn.id);
  await advance(loadContext(campaign), turn);
}

// The calls a watch stop held back (src/lib/dm/foresight.ts), run as the loop
// runs any call, the first with the number the watcher chose. Each later one
// may stop again, and true means something is waiting once more.
async function runHeldCalls(context: TurnContext, turn: DmTurn, watcherId: string, stop: WatchStop): Promise<boolean> {
  const { campaign } = context;
  const campaignId = campaign.id;
  const standing = getActiveEncounter(campaignId);
  const enemyNames = standing ? listEnemies(standing.id).map((enemy) => enemy.displayName) : [];
  const beatBefore = markActiveBeat(campaignId);
  const accepted = new Set<HeldCall>();
  const refused = new Set<HeldCall>();
  const ran: HeldCall[] = [];
  let waiting = false;
  // The reaction picked at a reaction's stop runs before the calls it held
  // (reaction-stop.ts), and the GM is told of it with the first answer it
  // reads; one told at an earlier stop rides along until then.
  const own = runReactionAtStop(campaign, turn, getSheetById(watcherId)?.name ?? "A character", stop);
  let reactedFirst: Record<string, unknown> | null = own && stop.reactedFirst ? { ...own, earlier: stop.reactedFirst } : (own ?? stop.reactedFirst ?? null);
  for (const [at, toolCall] of stop.calls.entries()) {
    if (at > 0 && parkForWatch(campaign, turn, stop.calls.slice(at))) {
      carryReactionNote(turn.id, reactedFirst);
      waiting = true;
      break;
    }
    const holder = turnHolder(campaignId);
    const leftBefore = turnLeft(campaignId);
    // The creature the watcher picked (an area's saves are many), else the
    // call's one roll, whichever of its d20s comes first.
    const picked = watchChoiceOf(stop);
    // Every power but Portent's number is armed to answer the roll once it goes wrong.
    // Slayer's Counter arms nothing: its attack is made before the call (below).
    const shifting = armsWatchRow(stop.power);
    // Portent's number, Cosmic Omen or Restore Balance, set on the call's d20 (foresight-before.ts).
    const choice = at === 0 ? beforeChoiceOf(stop, watcherId) : null;
    const shift = at === 0 && shifting && stop.shift && picked && armsWatchRow(stop.power) ? { wizardId: watcherId, rolls: picked.rolls, power: stop.power } : null;
    // A call that throws is answered like any refusal: the loop's catch does
    // not reach this far, and the table would wait on it for good.
    let outcome: ToolResult;
    let portent: string | null = null;
    let chronalShift: string | null = null;
    try {
      // The stopped call does not stop again for the roll it stopped for.
      if (at === 0) {
        markWatchAnswered(campaignId, toolCall.tape ?? []);
      }
      // Slayer's Counter is made "before the save": the ranger's attack, then
      // the call that forces it, which reads a hit's mark (slayers-counter.ts).
      const countered = at === 0 && stop.power === "slayers_counter" && stop.shift ? slayersCounterAtStop(campaign, turn, watcherId, forcerOfCall(toolCall, standing?.id)) : null;
      // The Cloud Rune's answer, read at the hit the call stopped on (cloud-rune.ts).
      if (at === 0) {
        layCloudTurn(watcherId, stop);
      }
      const ran = await runWithShift(campaignId, shift, () => runWithForetold(campaign, turn.id, choice, () => resolveModelCall(context, turn, toolCall)));
      outcome = ran.result.result;
      portent = ran.result.portent;
      chronalShift = ran.shift ?? countered;
    } catch (error) {
      console.error(`[dm-turn] a held ${toolCall.name} threw:`, error);
      outcome = { error: `${toolCall.name} failed on the server, so nothing came of it.`, retry: true };
    } finally {
      // Taken by the call's own held run; a call refused before it ran
      // leaves it to no other.
      clearWatchAnswered(campaignId);
    }
    const happened = settleTurn(campaign, holder);
    // A later call stopped for a watcher at its own first d20: the rest wait
    // behind that stop.
    if (typeof outcome[WATCH_HELD] === "string") {
      holdBehindStop(outcome[WATCH_HELD] as string, stop.calls.slice(at + 1));
      carryReactionNote(turn.id, reactedFirst);
      waiting = true;
      break;
    }
    // A fight this held call opened has initiative cards out: its answer is
    // written below, and the turn waits on the cards (resolveModelCall).
    if (CARDS_OUT.has(outcome)) {
      waiting = true;
    }
    if (outcome[PARKED]) {
      ran.push(toolCall);
      waiting = true;
      if (Array.isArray(outcome.attacks)) {
        turn.conversation.push({ role: "tool", ...(toolCall.id ? { tool_call_id: toolCall.id } : {}), content: JSON.stringify({ attacks: outcome.attacks, ...(reactedFirst ? { reactedFirst } : {}) }) });
        reactedFirst = null;
      }
      continue;
    }
    // A list partly refused is credited with its done entries alone.
    const done = "error" in outcome ? toolCall.rawArguments : doneParts(toolCall.name, toolCall.rawArguments, outcome);
    const credited = done === toolCall.rawArguments ? toolCall : { ...toolCall, rawArguments: done };
    ran.push(credited);
    ("error" in outcome ? refused : accepted).add(credited);
    const left = "error" in outcome ? null : leftAfter(leftBefore, turnLeft(campaignId));
    // A save Flash of Genius or Favored by the Gods answered: the line says which.
    const helpKey = stop.power === "chronal_shift" ? "chronalShift" : "savedWith";
    const told = { ...outcome, ...(portent ? { portent } : {}), ...(chronalShift ? { [helpKey]: chronalShift } : {}), ...(happened.length ? { fightEvents: firedEventsNote(happened) } : {}), ...(reactedFirst ? { reactedFirst } : {}), ...(left ? { leftThisTurn: left } : {}) };
    reactedFirst = null;
    turn.conversation.push({ role: "tool", ...(toolCall.id ? { tool_call_id: toolCall.id } : {}), content: JSON.stringify(told) });
    saveDmTurn(turn);
  }
  await tickWaypointsFromCalls(campaignId, ran, { enemyNames, accepted, refused });
  settleEarlyTicks(campaignId, beatBefore, ran, { enemyNames, accepted, refused });
  return waiting;
}

// A throwing tool handler used to leave dm_turns stuck at 'running' until
// failStaleRunningTurns reaped it ten minutes later, with the table watching
// a DM that never speaks. Any unexpected throw now finalizes the turn at
// once. Parked turns return with status 'awaiting_rolls' and are left alone.
async function advance(context: TurnContext, turn: DmTurn) {
  bindTurn(context.campaign.id, turn.id);
  try {
    // The turn's own work, down to the pointer moved after the narration,
    // is the turn's in its audit rows whether or not a queue job runs it;
    // what it leaves running afterwards (a picture, a voice) is not (#622).
    await runInTurnScope(turn.id, async () => {
      const question = context.directQuestion;
      if (question && !getActiveEncounter(context.campaign.id) && !turn.playerWhisperIds.length && !turn.rollIds.length &&
          (!question.prefix || (await readWords(context.campaign, question.prefix).catch(() => null))?.acts === false)) {
        await runDialogueQuestion(context, turn, question);
      } else {
        await runAdvance(context, turn);
      }
    });
  } catch (error) {
    // A stop (the lead's button, a rewind, the watchdog) halts the turn in
    // its own words. One the queue already gave up on had its notice
    // written there, and writes nothing more.
    const stopped = error instanceof DmJobStopped ? error.reason : null;
    if (!stopped) {
      console.error("[dm-turn] advance failed", error);
    }
    if (jobAbandoned()) {
      return;
    }
    if (turn.status === "running") {
      finalize(context, turn, stopped ?? "The Game Master hit an internal error and had to stop this turn.", []);
    } else {
      setDmStatus(context.campaign.id, "idle");
    }
  } finally {
    // An agent program narrating this turn is stopped the moment the turn
    // is done, parked for dice or failed. A no-op for every other provider.
    releaseHarnessConversation(turn.conversation);
  }
}

// A question to a known NPC is a conversation, not an engine action.
async function runDialogueQuestion(context: TurnContext, turn: DmTurn, question: DirectQuestion) {
  const { campaign } = context;
  const language = campaign.gameSettings.tableLanguage;
  const party = question.party ?? (question.advice ? [question.speaker] : undefined);
  // Advice has no scene to narrate. The historical prompt may contain a
  // stale or conflicting recap, so the advice-only call sees just the ask
  // and its actual responders, not unverified history.
  const lastOpinions = new Map<string, string>();
  if (party && party.length > 1) {
    for (const message of listRecentMessages(campaign.id, 12).reverse()) {
      // Only a speech-only answer in the dialogue path's own shape. Full
      // narration and recaps can contain stale or unsupported claims.
      if (message.authorType !== "dm" || !message.speech.length
        || message.content !== message.speech.map(({ speaker, line }) => `${speaker.name}: “${line}”`).join("\n\n")) continue;
      for (const { speaker, line } of message.speech) {
        if (!lastOpinions.has(speaker.id)) lastOpinions.set(speaker.id, line.slice(0, 140));
      }
    }
  }
  const advisers = party?.map(({ id, name }) => {
    const sheet = context.sheetsById.get(id);
    const voice = sheet?.isCompanion
      ? ([sheet.persona?.trait, sheet.persona?.ideal, sheet.persona?.flaw].filter(Boolean).join("; ") || sheet.personality).slice(0, 220)
      : "";
    const previousReply = lastOpinions.get(id);
    return { name, ...(voice ? { voice } : {}), ...(previousReply ? { previousReply } : {}) };
  });
  const singleAdvice = party?.length === 1;
  const prompt = singleAdvice
    ? `Speak as ${JSON.stringify(advisers?.[0])}, in ${language}. Answer this particular question in the first person in one brief spoken sentence. Offer a suggestion, not an action; use no invented facts. Do not name yourself or narrate. Output a JSON array with exactly one string. Question: ${JSON.stringify(question.question)}`
    : party
    ? `Answer the player's request for advice in ${language}, using only these companions' own spoken opinions, in this order: ${JSON.stringify(advisers)}. Use each voice as a personality cue, never as evidence about this scene. The companions can weigh different priorities and disagree. A previousReply is only there to avoid repeating an earlier line, not as evidence. When the player gives alternatives, choose or compare them before adding a reason. Give a new, specific reason rather than repeating the same priority. If the question presumes clues but gives none, say you do not know which and suggest one way to find out. Every line is advice in terms of what the party could or should do, not an announcement of what the speaker starts doing. One short line per companion, speaking directly in the first person, as in a conversation. Do not write names or report what a companion might say. Suggestions or possibilities only. Use only what the player's line says, do not claim new facts or what already happened, and admit uncertainty. If a clue, object, or risk was not specified, suggest how to check instead of claiming it exists or what it means. Do not speak for any other character or the Game Master. Do not perform or narrate any action, check, spell, or movement. Return only a JSON array of strings. The question: ${JSON.stringify(question.question)}`
    : `Answer this as ${JSON.stringify(question.speaker.name)} in the table language, speech only. This is a question, not an action. Do not narrate a player character doing, thinking, or saying anything. No checks, saving throws, actions, spells, or movement. Say what this NPC already knows and admit uncertainty. Return only {"answer":"the NPC’s words"}, with no attribution line or other narration. The question: ${JSON.stringify(question.question)}`;
  // An answer from the turn's whole prompt keeps the tools its narrator read
  // it with, none of which it may call (proseOnlyTools): without them a local
  // narrator reads the prompt again, here and on the next turn.
  const tuning = dmTurnTuning(campaign);
  const heldTools =
    !party && narratorKeepsPromptStart(campaign.settings) && tuning.toolProfile !== "compact"
      ? dmTurnTools(campaign, false, campaign.settings.imageGenerationEnabled && campaign.settings.autoImages, tuning.leanTools, tuning.steadyTools)
      : [];
  // Read on the table's own slot, as the turn it is; advice carries none of
  // the turn's prompt and goes beside it.
  const { slot, opening }: TurnHead = heldTools.length ? await takeTurnHead(campaign.settings, campaign.id, turn.conversation, heldTools, { opens: true, pinned: !tuning.briefRules }) : {};
  const reply = await requestDmMessage(campaign.settings, [...(party ? [] : turn.conversation), {
    role: "user", content: prompt,
  }], { ...turnCallOptions(campaign, turn, "turn"), ...(slot !== undefined ? { slot } : {}), tools: heldTools, toolChoice: "none", thinking: false });
  if (slot !== undefined && !reply.error) {
    noteTurnReuse(campaign.settings, campaign.id, reply.usage?.cachedInputTokens, opening);
  }
  noteTurnCall(turn, "turn", heldTools, reply);
  assertJobLive();
  turn.callIndex += 1;
  const raw = typeof reply.message?.content === "string" && !reply.error ? stripReasoningArtifacts(reply.message.content) : "";
  const speakers = party ?? [question.speaker];
  const answers = party ? partyDialogueAnswers(raw, party.length) : [dialogueAnswer(raw, question.speaker, language === "english")];
  const spoken = speakers.flatMap(({ id, name, kind }, index): SpokenLine[] => {
    const line = answers[index];
    return line && !lineViolations(line, campaign.gameSettings.safety?.lines ?? [], language).length
      ? [{ line, speaker: { id, name, kind } }]
      : [];
  });
  // Reply once rather than making every companion repeat a fallback line.
  if (!spoken.length) {
    const { id, name, kind } = question.speaker;
    spoken.push({ line: dialogueFallback(language), speaker: { id, name, kind } });
  }
  turn.narrationParts = spoken.map(({ speaker, line }) => `${speaker.name}: “${line}”`);
  finalize(context, turn, "", spoken);
}

const squashed = (text: string) => text.replace(/\s+/g, " ").trim();

// Each call's text reaches the table's draft bubble as it streams
// (dm_delta), before the turn has read it. Some of it is then withheld from
// the narration: the narrator's asides or a reply that was only a plan,
// text beside an attack, a fight or a blow told in prose alone and sent
// back, a card the prose played without its tool, a loop cut to its first
// copy, a call that failed partway. The draft would show that text, run
// into the next call's, until the turn ended. So when what a call streamed
// is not what it left in the narration (the parts from keptFrom on), the
// table is sent the narration kept so far to show in its place, possibly
// nothing. A client that does not know the event ignores it.
function resetDraftIfWithheld(campaignId: string, turn: DmTurn, shown: string, keptFrom: number) {
  if (!shown.trim() || squashed(turn.narrationParts.slice(keptFrom).join(" ")) === squashed(shown)) {
    return;
  }
  const { texts, spoken } = sealTakes(campaignId, [turn.narrationParts.join("\n\n").trim()]);
  publishEphemeral(campaignId, "dm_draft_reset", { text: texts[0], ...(spoken.length ? { spoken } : {}) });
}

// Puts a model call's words in the table's draft bubble as they stream, each
// with the lines whose speaker they settled (draft-speech.ts). A second
// narrating call opens a new paragraph, as the finished passage has it: run
// straight on, "...the door shuts.The orc turns", it broke apart only when the
// passage landed (issue 1612). The turn's dice go with its first words, since
// their cards stand over the call that tells them (turn-finalize.ts): coming
// with the finished passage, they pushed it down under whoever was reading it.
// Whitespace before the first word is nobody's to read. `push` returns what
// the table was sent; `end` says the call has no more words.
function draftStreamer(campaign: Campaign, turn: DmTurn): { push: (text: string) => string; end: () => void } {
  const speech = draftSpeech(campaign);
  const sealing = sealedStream(campaign.id);
  // What this call has said so far in a language of the world.
  const said: SpokenWords[] = [];
  let opened = false;
  // What is said in such a language goes out sealed (spoken-logic.ts), and
  // who speaks is read from the sealed words alone, so a line never carries
  // words its seat may not have. A seat that follows the language is sent the
  // words in both places (src/lib/table-delivery.ts heardBySeat).
  const send = (pieces: ReadonlyArray<string | SpokenWords>, rolls: string[] = [], over = false) => {
    const text = pieces.map((piece) => (typeof piece === "string" ? piece : piece.shown)).join("");
    const spoken = pieces.filter((piece) => typeof piece !== "string");
    said.push(...spoken);
    const settled = [...(text ? speech.push(text) : []), ...(over ? speech.end() : [])];
    const lines = said.length ? settled.filter((entry) => entry.line !== UNWRITTEN) : settled;
    if (text || lines.length || rolls.length) {
      publishEphemeral(campaign.id, "dm_delta", {
        text,
        ...(lines.length ? { lines } : {}),
        ...(rolls.length ? { rolls } : {}),
        ...(spoken.length ? { spoken } : {}),
        ...(lines.length && said.length ? { said: [...said] } : {}),
      });
    }
  };
  return {
    push(text) {
      if (!opened && !text.trim()) {
        return "";
      }
      const words = !opened && turn.narrationParts.length ? `\n\n${text.trimStart()}` : text;
      const rolls = opened ? [] : [...turn.rollIds];
      opened = true;
      narrationShown(campaign.id, turn.id);
      send(sealing.push(words), rolls);
      return words;
    },
    end: () => send(sealing.flush(), [], true),
  };
}

// Why a draft is taken back (draft-keep-logic.ts SetAsideDraft): the guard's
// quotes, whether what follows a quote rests on it, whom the dice or the
// correction decide for, and the tools that make the quotes true. `premised`:
// all of it rests on a result nobody had (a night's rest, a journey), so
// none of it is kept.
// `beside`: it stood beside dice or a call the engine turned down. `deed`:
// one hero's deed told with nothing behind it, so only what plainly belongs
// to another hero is kept. `from`: where the turn's conversation stood when it
// was sent back, for a telling that stood while its calls were made.
type Aside = { quotes?: readonly string[]; rests?: boolean; ruledFor?: readonly string[]; mends?: readonly string[]; premised?: boolean; beside?: boolean; deed?: boolean; from?: number };
// Any call after the draft makes it true, so long as none was refused.
const ANY_CALL = "*";
const ITEM_TOOLS = ["grant_item", "remove_item", "handle_item", "use_item", "purchase", "modify_gold"] as const;
// The calls that only write down what a telling already told: answered, they
// leave nothing new to tell (`booking` in runAdvance).
const BOOKS_ONLY: ReadonlySet<string> = new Set([...ITEM_TOOLS, "move_party", "update_location", "record_event", "set_npc", "npc_state", "complete_beat", "set_ambience", "request_player_input", "generate_image", "write_campaign_note"]);

async function runAdvance(context: TurnContext, turn: DmTurn) {
  const { campaign, sheets, sheetsById } = context;
  const campaignId = campaign.id;
  // Where the story stood when this run began, for the stall clock.
  const markBefore = storyMarkFor(campaignId);
  let failed = "";
  let spotlightSet = false;
  // The question this turn has put to the players (request_player_input):
  // the floor as it stood before it, and the telling it was asked beside.
  // The last question of a turn is the one the table reads, and a question
  // asked beside a telling a correction takes back goes with it: "It is
  // dawn, the party is rested" stood over a midnight scene, naming all four,
  // while the real question was Pip's (arc run 2026-12-26, turn 5a4722).
  let asked = null as { before: Floor; floor: Floor; beside: string } | null;
  // A question taken back with its telling, asked again if that telling
  // turns out to be the turn's story after all.
  let unasked = null as { floor: Floor; beside: string } | null;
  const putFloor = (floor: Floor) => {
    setFloor(campaignId, floor);
    publishPersisted(campaignId, "floor_changed", { floor });
  };

  const imageEnabled =
    campaign.settings.imageGenerationEnabled && campaign.settings.autoImages;
  // The trimmed tool set and the thinking request follow the model
  // (dmTurnTuning); DM_LEAN_TOOLS and DM_THINKING in the environment still
  // decide when set.
  const tuning = dmTurnTuning(campaign);
  const leanTools = tuning.leanTools;
  // The compact profile: the groups the players' words opened when the turn
  // began, and the ones more_tools opened since (kept on the trace, so a
  // resumed turn keeps them). Two openings a run cost no call of the budget.
  const compact = tuning.toolProfile === "compact";
  // The compact set and the short rules follow the players' words, and an
  // agent program is handed one catalogue for the whole turn: only the full
  // and the trimmed sets ride in a first message a narrator keeps from one
  // turn to the next, and only they are handed a fight's rules when it
  // begins mid-turn (below).
  const rulesFollowTools = !compact && !tuning.briefRules && campaign.settings.textProvider !== "harness";
  let freeOpens = 2;
  // Chapters close on story progress, not message volume: the DM reports a
  // finished beat with complete_beat and that ends the chapter. One per
  // advance() run, so a single reply can never burn several beats.
  let beatCompleted = false;
  // Whether the beat that completed carried waypoints (a whole chapter's
  // worth of story, chapter-close.ts weighs it so). A beat claimed with
  // steps still open is checked against the act's record at the call
  // (arc.ts claimBeat), so nothing of it is left for the turn's end.
  let beatGated = false;
  // Whisper cap is per advance() run, not persisted: a resumed turn simply
  // gets a fresh allowance, which the bounded call loop keeps small.
  let whisperCount = 0;
  // One suggested note per advance() run keeps the DM from papering the
  // lead's approval queue in a single reply.
  let noteCount = 0;
  // One shot at fixing a fight announced in prose without start_encounter; a
  // model that ignores the correction keeps its text rather than looping.
  let encounterNudged = false;
  // The same, sent for a strike a player declared: its narrator was told of
  // the one way to settle it, and is not asked a second time.
  let strikeNudged = false;
  // And the same single shot for a fight the prose ended while the encounter
  // runs on, with no end_encounter behind it (issue 1316).
  let endNudged = false;
  // And for a foe the prose took out of the fight with no enemy_flees.
  let fleeNudged = false;
  // The same single shot for a blow landed in prose alone: a damage figure
  // that no tool rolled this turn (unrolledFigure).
  let damageNudged = false;
  // And for an attack resolved in prose alone during a fight: a hit or a
  // miss on an enemy no tool touched this turn (unrolledBlow).
  let attackNudged = false;
  // And out of a fight for a deed the prose settled with no check: a sneak
  // past watchers or a climb let through or failed with no die (issue 1226).
  let attemptNudged = false;
  // And for the party arriving somewhere in prose alone, while the map keeps
  // them where they were (issue 1315).
  let arrivalNudged = false;
  // And for a rest or hours the prose tells passing while the clock stands:
  // a night slept with no take_rest gave back no slot and brought no dawn.
  let clockNudged = false;
  // And once for far more time told than the turn's clock passed
  // (time-short-logic.ts).
  let hoursNudged = false;
  // And for words a player said aloud that the telling passes over while it
  // answers another's line (left-out-logic.ts).
  let leftOutNudged = false;
  // Where the answer to those words starts among the turn's passages, when
  // the telling they were left out of moved the party on: it is told in front
  // of that telling. Ode's answer in the sealed chamber stood after the
  // party's hours on the road (full arc run 2026-12-28, #4).
  let answeredFrom: number | null = null;
  // What each kept reply was read for, by its persisted text, so the guard
  // at the end of the turn reads only what no read covered.
  const partReads = new Map<string, PartRead>();
  // Whether the last call, sent with toolChoice "none", came back with tool
  // calls anyway (see narrateAfterToolLeak).
  let finalCallLeaked = false;
  // The tool list this turn's calls were last sent, and whether it was the
  // list for no fight (keepsToolsThroughFightStart).
  let sentTools = null as { tools: unknown[]; noFight: boolean } | null;
  // The cards the players played since the DM last spoke, when their actions
  // came from the Hand as an attack or a cast, and whether the one corrective
  // call for them was spent.
  const cards = cardsPlayed(context);
  let intentNudged = false;
  // The NPC state guard sends the narrator back once (npc-state-guard.ts).
  let stateNudged = false;
  // The same single shot for a spell a reply cast with nothing behind it,
  // which its caster's player asked for (issue 570).
  let castNudged = false;
  // And for a druid told in a beast's shape that no Wild Shape made.
  let formNudged = false;
  // And for a thing or money the reply moved with no tool behind it, which
  // the engine does not settle itself (issue 1097, item-claims-logic.ts).
  let itemNudged = false;
  // And for a check a player asked for by name that the reply told with no
  // roll (issue 1219, asked-check-logic.ts).
  let askedCheckNudged = false;
  // What each passage of the turn's narration was read as moving, by its
  // text, so the end of the turn reads only what no read covered. Read only
  // where it can matter (item-claims.ts itemsReadable), beside what the
  // players wrote this exchange.
  const partItems = new Map<string, Promise<ItemClaim[]>>();
  let saidThisTurn: ReturnType<typeof exchangeWords> | null = null;
  const itemsIn = (text: string): Promise<ItemClaim[]> => {
    const known = partItems.get(text);
    if (known) {
      return known;
    }
    saidThisTurn ??= exchangeWords(campaignId, sheets, turn.createdAt);
    const read = itemsReadable(campaign, sheets, saidThisTurn, text) ? readItemMoves(campaign, { label: `turn ${turn.id}`, text, sheets, words: saidThisTurn }) : Promise.resolve([]);
    partItems.set(text, read);
    return read;
  };
  // What of the narrator's share stands on a second look, against the
  // narration it was read in.
  const itemsStanding = (text: string, owed: readonly ItemClaim[]): Promise<ItemClaim[]> =>
    owed.length
      ? standingClaims(campaign, { label: `turn ${turn.id}`, text, words: (saidThisTurn ??= exchangeWords(campaignId, sheets, turn.createdAt)), claims: owed })
      : Promise.resolve([]);
  // Every complete card from the Hand is resolved by the engine as the turn's
  // first step, with no model call to choose the tool (directCards), on a
  // turn that has run nothing yet.
  const direct = turn.callIndex > 0 || calledToolNames(turn.conversation).length ? [] : directCards(context);
  // A recent turn's narration said again with no tool is sent back once.
  // Held against the GM's newest passages, not the last alone: a copy of one
  // four replies back read as the story jumping backwards (issue 942).
  let repeatNudged = false;
  let earlier: string[] | null = null;
  const earlierNarrations = () => (earlier ??= recentGmNarrations(campaignId));
  // Whether the last call's prose, the only narration it could give, was an
  // earlier passage again: nothing of it is kept, and the narration is asked
  // for once more (narrateAfterToolLeak).
  let finalRepeated = false;
  // Whether an empty reply was already asked again, and whether the call
  // that ended the loop came back empty (see narrateAfterToolLeak).
  let emptyRetried = false;
  let lastReplyEmpty = false;
  // A reply that ran to the output cap with nothing said or called thought
  // all the way there (479 seconds for one turn, 2026-12-26): the ask that
  // follows does not think, and is told to decide.
  let decidesNow = false;
  // One shot at a reply that was only the model's plan, not narration (the
  // reader's aside claims: src/lib/dm/claims-logic.ts).
  let planNudged = false;
  // One shot at a reply that wrote a roll as text and called nothing
  // (writtenRollCorrection).
  let rollTextNudged = false;
  // One shot at a fight turn the player declared and ended in words that
  // the reply told with no call (declaredTurnPrompt).
  let declaredNudged = false;
  // One shot at a reply that wrote the story arc's bookkeeping instead of
  // making the calls it stands for (arcBookkeepingPrompt, issue 941).
  let arcNudged = false;
  // The newest narration a correction held back, with its read. The model
  // is sent to put right what that reply told with nothing behind it, and
  // the telling that follows takes its place. When nothing follows (the call
  // it was sent to make is refused, the calls run out, the last reply is a
  // note to itself), the held reply is the only story the turn was told, and
  // it goes to the table after all: a fighter's killing blow was told, taken
  // back for the fight the same reply announced, and the table read "the GM
  // gave no narration" (issue 1100). What it claims is still held to the
  // turn's results by the guard below.
  let withheld = null as { narration: string; read: PartRead | null } | null;
  // A telling sent back only for a call that writes down what it told: a
  // thing that changed hands, a place reached, a step of the story. It was
  // true but for that call, so it stays on the table while the call is made,
  // and the turn ends on it. It used to be taken back and told again: three
  // in four came back word for word ten seconds later, and the best scene of
  // the full epic run of 2027-01-01 came back as its last paragraph, for a
  // strand of sea-rope nobody had granted (#9). `why` is what it is held back
  // for after all, when the call is refused or the answer is another telling.
  // `after`: what a reply sent for those calls told beyond it.
  let booking = null as { narration: string; why: Aside; after?: string } | null;
  // Every draft the turn takes back is set aside with what it was taken back
  // for, and what the final narration does not tell again goes back in front
  // of it when the turn ends (draft-keep-logic.ts): the reply after a
  // correction goes on from the hidden draft, and the answers, results and
  // events of that draft were lost to the table (arc run 2026-12-26, #8).
  // Kept on the turn's row, so a turn that waits on dice still has them.
  const setAside: SetAsideDraft[] = turn.contextTrace?.drafts ?? [];
  // Whether a call of this turn had resolved before the reply being read.
  let resolvedBefore = false;
  const setDraftAside = (text: string, why: Aside) => {
    if (why.premised) {
      return;
    }
    const ruledFor = why.ruledFor ?? [];
    setAside.push({
      text,
      at: turn.narrationParts.length,
      quotes: (why.quotes ?? []).filter(Boolean),
      rests: why.rests ?? false,
      mended: false,
      ruledFor,
      ...(why.deed ? { others: sheets.filter((sheet) => !sheet.isCompanion).map((sheet) => calledBy(sheet.name, true)).filter((word) => word && !ruledFor.includes(word)) } : {}),
      ...(why.beside ? { beside: resolvedBefore ? ("later" as const) : ("first" as const) } : {}),
      mends: why.mends ?? [],
      from: why.from ?? turn.conversation.length,
    });
    if (turn.contextTrace) {
      turn.contextTrace.drafts = setAside;
    }
  };
  // The word a telling calls each one a call or a correction names.
  const calledAs = (ids: readonly string[], extra: readonly string[] = []): string[] => {
    const fight = getActiveEncounter(campaignId);
    const foes = fight ? listEnemies(fight.id) : [];
    return [
      ...sheets.filter((sheet) => ids.some((id) => id === sheet.id)).map((sheet) => calledBy(sheet.name, true)),
      ...foes.filter((enemy) => ids.some((id) => id === enemy.id)).map((enemy) => calledBy(unnumbered(enemy.displayName).base, false)),
      ...extra.map((name) => calledBy(name, sheets.some((sheet) => sheet.name === name))),
    ].filter(Boolean);
  };
  // Whom a reply's calls roll or rule for: everyone their arguments name.
  const ruledBy = (calls: ReadonlyArray<{ name: string; rawArguments: string }>): string[] => {
    const fight = getActiveEncounter(campaignId);
    const known = [...sheets.map((sheet) => sheet.id), ...(fight ? listEnemies(fight.id).map((enemy) => enemy.id) : [])];
    return calls.flatMap((sent) => {
      const args = argsObject(sent.rawArguments);
      const named = ["npc", "name"].flatMap((key) => (["npc_reaction", "social_check"].includes(sent.name) && typeof args[key] === "string" ? [String(args[key])] : []));
      return calledAs(known.filter((id) => sent.rawArguments.includes(id)), named);
    });
  };
  // The heroes a call of the turn was made for, by name: their post was
  // acted on, whatever the telling says of it (left-out-logic.ts).
  const actedFor = (made: ReadonlyArray<{ args: Record<string, unknown> }>): string[] => {
    const sent = made.map((entry) => JSON.stringify(entry.args));
    return sheets.filter((sheet) => sent.some((args) => args.includes(sheet.id))).map((sheet) => sheet.name);
  };
  const holdBack = (why: Aside = {}) => {
    const narration = turn.narrationParts.pop();
    if (narration) {
      withheld = { narration, read: partReads.get(narration) ?? null };
      setDraftAside(narration, why);
      if (asked && asked.beside === narration) {
        unasked = { floor: asked.floor, beside: narration };
        putFloor(asked.before);
        asked = null;
        spotlightSet = false;
      }
    }
  };
  // A telling that stood while its calls were asked for (`booking`), taken
  // back after all: off the table's draft too, where it was left.
  const retractStanding = (stood: { narration: string; why: Aside }) => {
    const at = turn.narrationParts.length;
    if (!at || turn.narrationParts[at - 1] !== stood.narration) {
      return;
    }
    holdBack(stood.why);
    resetDraftIfWithheld(campaignId, turn, stood.narration, at - 1);
  };
  // What the current call streamed to the draft, and how many narration
  // parts the turn held before it. Settled once the call's text is kept or
  // withheld for good: before the next call (a correction sends the model
  // straight back), before its tools run, and when the loop ends.
  let shown = "";
  let shownFrom = turn.narrationParts.length;
  const settleDraft = () => {
    resetDraftIfWithheld(campaignId, turn, shown, shownFrom);
    shown = "";
    shownFrom = turn.narrationParts.length;
  };

  // A spell a player casts in words that their hero does not have: said at the
  // table by the server, once, before the story is asked for (unheld-spell.ts).
  if (turn.callIndex === 0) {
    const began = Date.parse(turn.createdAt);
    const unheld = unheldSpells(campaign, context.sheetsById, playerLinesSinceDm(campaignId).filter((line) => Date.parse(line.createdAt) <= began));
    const note = unheld.length ? unheldNote(unheld) : "";
    if (note && !turn.conversation.some((message) => message.content === note)) {
      turn.conversation.push({ role: "user", content: note });
      saveDmTurn(turn);
      for (const spell of unheld) {
        tableLine(campaign, unheldLine(campaign, spell));
      }
    }
    // A strike that could be lost to something small (a shield nobody
    // carries, "I lunge" with nobody named): the narrator hears that it goes
    // ahead, and whom it can only mean, before it rules (hero-strike.ts).
    const strikeLine = getActiveEncounter(campaignId) ? "" : strikeNoteFor(campaign, context.sheetsById, turn.createdAt);
    if (strikeLine && !turn.conversation.some((message) => message.content === strikeLine)) {
      turn.conversation.push({ role: "user", content: strikeLine });
      saveDmTurn(turn);
    }
  }

  while (turn.callIndex < MAX_MODEL_CALLS) {
    settleDraft();
    // A stopped turn makes no further call: it unwinds into its halted
    // notice (advance) with whatever it already applied kept.
    assertJobLive();
    // The list the turn's calls were sent holds for the turn. It rides in
    // the prompt's first message, and a narrator that keeps the prompt's
    // start reads the whole prompt again when it changes (33K to 42K tokens,
    // 80 to 125 seconds each on a BC-250, 2026-11-14): so only a fight
    // starting in the turn builds it anew, and not even then when
    // keepsToolsThroughFightStart covers it; one ending in the turn keeps it
    // unless the players already asked for what follows
    // (keepsToolsThroughFightEnd).
    const encounterNow = getActiveEncounter(campaignId);
    const inEncounter = Boolean(encounterNow);
    const sentBefore = sentTools;
    const keptTools: unknown[] | null =
      !compact &&
      sentBefore &&
      (sentBefore.noFight === !inEncounter ||
        (sentBefore.noFight && encounterNow && keepsToolsThroughFightStart(encounterNow, sheets)) ||
        keepsToolsThroughFightEnd(sentBefore.noFight, inEncounter, playerLinesSinceDm(campaignId).map((line) => line.content)))
        ? sentBefore.tools
        : null;
    const fitted: { tools: unknown[]; fits: boolean } = keptTools
      ? { tools: keptTools, fits: true }
      : compact
        ? compactToolsThatFit(campaign, turn, inEncounter, imageEnabled, sheets)
        : { tools: dmTurnTools(campaign, inEncounter, imageEnabled, leanTools, tuning.steadyTools), fits: true };
    // When the turn has already acted and not even the narrowest compact set
    // leaves the reply its room, the call narrates what those tools did with
    // none offered, as the last permitted call does, rather than halting the
    // turn for a few tokens. A first call that fits no set is refused for
    // room (model.ts): narrating without tools would decide what dice must.
    const toolsClosed = !fitted.fits && turn.callIndex > 0;
    const finalCall = turn.callIndex === MAX_MODEL_CALLS - 1 || toolsClosed;
    const tools = toolsClosed ? [] : fitted.tools;
    if (!toolsClosed) {
      sentTools = { tools, noFight: keptTools && sentBefore ? sentBefore.noFight : !inEncounter };
      rememberToolsSent(turn.id, tools);
    }
    const resolvesCard = direct.length > 0 && turn.callIndex === 0;
    const callTask = resolvesCard ? "card" : toolsClosed ? "turn_without_tools" : "turn";
    if (toolsClosed) {
      console.warn(`[dm-turn] call ${turn.callIndex}: no compact tool set leaves the reply room in this window; this call narrates without tools.`);
    }
    // The call that narrates with no tools is told first what the turn was
    // refused and never made good, so it does not tell it as done
    // (refused-calls-logic.ts undoneLine): once, and only on such a turn.
    let refusedFirst = false;
    if (finalCall && !resolvesCard) {
      const undone = undoneLine(turnCalls(turn.conversation, []), [...sheets, ...(encounterNow ? listEnemies(encounterNow.id).map((enemy) => ({ id: enemy.id, name: enemy.displayName })) : [])]);
      if (undone && !turn.conversation.some((message) => message.role === "user" && message.content === undone)) {
        turn.conversation.push({ role: "user", content: undone });
      }
      refusedFirst = undone !== null;
    }
    // Fresh reasoning-artifact filter per model call; each call is its own
    // stream. Withheld trailing text is flushed after the call completes.
    const filter = createStreamingArtifactFilter();
    const closers = createOrphanCloserFilter();
    const stream = draftStreamer(campaign, turn);
    // What is written beside a call asked for alone is not the table's: the
    // telling it stands under is (`booking`). One that takes that telling's
    // place is put there whole, when it is known to.
    const booked = booking;
    booking = null;
    const batcher = createDeltaBatcher((text) => {
      if (!booked) {
        shown += stream.push(text);
      }
    });
    // A fight begun after the turn's prompt was built has its rules said once,
    // at the end of the conversation (issue 1401): the rules and the tools at
    // the start of the prompt stay as the narrator read them, where they used
    // to be swapped for the fight's and the whole prompt read again. The next
    // turn carries them in their own message after the rules (prompt.ts
    // buildDmMessages). A call kept on the list it had before the fight
    // (keepsToolsThroughFightStart) narrates the opening with no combat tool,
    // so they wait for the call that has them; a fight that ends mid-turn
    // leaves them, and end_encounter's result says it is over.
    if (rulesFollowTools && !toolsClosed && inEncounter && (tuning.steadyTools || sentTools?.noFight === false)) {
      const fightRules = fightRulesText(campaign);
      const begun = `${FIGHT_BEGUN_NOTE}${fightRules}`;
      // The prompt's own message after the rules, or this note said earlier.
      if (!turn.conversation.some((message) => message.content === fightRules || message.content === begun)) {
        turn.conversation.push({ role: "user", content: begun });
      }
    }
    // A narrator that keeps prompt snapshots has the first message put back
    // from one when its slot holds another (src/lib/dm/prompt-snapshot.ts):
    // a fight's trimmed list after the first fight, the table's own after another
    // table's turn or a restart. The compact set's first message follows the
    // players' words, so it is never the same twice and is left alone.
    // A card the engine resolved stood in for the first reply: the call after
    // it is the turn's first to the narrator.
    const { slot, opening }: TurnHead = resolvesCard
      ? {}
      : await takeTurnHead(campaign.settings, campaignId, turn.conversation, tools, {
          opens: turn.callIndex === (direct.length > 0 ? 1 : 0),
          pinned: rulesFollowTools && !toolsClosed,
        });
    // The card's own tool call stands in for the first reply: the engine
    // resolves it below exactly as a call the model made, and the next call
    // narrates from the result (directCard).
    // After long tool exchanges the last instruction and tool outputs are
    // often English, so every narrator call ends on the table's language. It
    // stays in the turn's conversation where it was sent. Added to a copy for
    // the one call, it was gone from the next, which then departed from what
    // the narrator had read before that prompt's end; a hybrid model goes back
    // only to a checkpoint, and read 55K tokens again (82 seconds) inside one
    // turn. A call asked again finds it last and adds none.
    const languageNote = resolvesCard ? "" : languageNoteFor(turn.conversation, campaign.gameSettings.tableLanguage);
    if (languageNote) {
      turn.conversation.push({ role: "user", content: languageNote });
    }
    let toldFirst = false;
    const reply: DmCallResult = resolvesCard ? cardReply(direct) : await requestDmMessage(campaign.settings, turn.conversation, {
      tools,
      harness: {
        campaignId,
        catalogue: dmTurnToolCatalogue(campaign, imageEnabled, leanTools),
        turn: true,
        // The program is kept under the turn's own conversation (issue 1308).
        conversation: turn.conversation,
      },
      // Fitted again to the window before it goes: the prompt has grown by
      // every call and result so far (src/lib/dm/turn-fit.ts).
      ...turnCallOptions(campaign, turn, "turn"),
      ...(slot !== undefined ? { slot } : {}),
      // Force pure narration on the last permitted call so a tool-happy
      // model cannot loop forever.
      toolChoice: finalCall ? "none" : "auto",
      // Thinking mode on tool-decision calls only: without it qwen3.6-35b
      // narrates right past its tools (0/11 tool calls in live combat);
      // with it, rolls and encounters fire reliably. The forced-narration
      // final call skips it to keep turns snappy. DM_THINKING=0 disables.
      // A turn that is only a question to a companion answers without
      // thinking on its first call (src/lib/dm/dialogue-turn-logic.ts).
      thinking: !finalCall && !decidesNow && tuning.thinking && !(turn.callIndex === 0 && !inEncounter && companionQuestionTurn(context, turn)),
      // Told what it was refused, it has something to work out, and worked it
      // out in the reply: a short thought takes that, where the server holds
      // one to its length (planning-talk-logic.ts has what the table read).
      ...(refusedFirst && !decidesNow && tuning.thinking ? { thinking: true, thinkingTokens: REFUSED_THOUGHT_TOKENS, thinkingWhereHeld: true as const } : {}),
      // A small model's thought is cut and the call asked again without it
      // when it runs long, on a server that sets no budget of its own.
      ...(tuning.briefRules ? { reasoningBudgetChars: SMALL_MODEL_REASONING_CHARS } : {}),
      // Words told before the call belong in the question, and are whole only
      // once the reply is: then the call itself asks.
      onToolCall: (name) => {
        if (!toldFirst) {
          startPlacing(campaign, turn, name);
        }
      },
      onDelta: (text) => {
        toldFirst ||= text.trim() !== "";
        const visible = closers.push(filter.push(text));
        if (visible) {
          batcher.push(visible);
        }
      },
    });

    const { message, error, finishReason } = reply;
    if (slot !== undefined && !error) {
      noteTurnReuse(campaign.settings, campaignId, reply.usage?.cachedInputTokens, opening);
    }
    // A call the server answered with its tools taken off is kept on the
    // turn's trace and shown on the admin text-model panel (tool-call-health.ts).
    if (!resolvesCard && tools.length && !error) {
      noteToolCallHealth(Boolean(reply.toolsDropped));
      if (reply.toolsDropped) {
        const trace = (turn.contextTrace ??= { limitTokens: 0, promptTokens: 0, blocks: [] });
        trace.toolsDropped = (trace.toolsDropped ?? 0) + 1;
      }
    }
    // The provider's own continuation items (the Responses API's encrypted
    // reasoning), echoed with the assistant turn they belong to.
    const carried = message?.provider_items?.length ? { provider_items: message.provider_items } : {};
    if (error) {
      batcher.flush();
      const payload = (await error.json().catch(() => null)) as { error?: string; detail?: string } | null;
      failed = payload?.error || "The Game Master could not reach the model backend.";
      noteTurnCall(turn, callTask, tools, reply, failed);
      // The table reads one line; the server log keeps the status and what
      // the backend itself said (out of memory, a crash), so an operator can
      // tell a blip from a server that is down. The backend's words stay out
      // of the notice: they can name internal hosts.
      console.error(
        `[dm-turn] call ${turn.callIndex}: the model call failed (${error.status}): ${failed}${payload?.detail ? ` The backend said: ${payload.detail}` : ""}`,
      );
      break;
    }

    batcher.push(closers.push(filter.flush()) + closers.flush());
    batcher.flush();
    stream.end();
    noteTurnCall(turn, callTask, tools, reply);
    // An empty last reply was asked again with a note after the conversation:
    // the narrator read it, so what the turn still sends goes on from it.
    if (reply.toolsClosedRetried) {
      turn.conversation.push({ role: "user", content: TOOLS_CLOSED_NOTE });
    }
    // So was a reply decided on the second ask, its thought cut.
    if (reply.decidedNow) {
      turn.conversation.push({ role: "user", content: DECIDE_NOW_NOTE });
    }
    decidesNow = false;
    setJobStage("resolving");
    if (process.env.DM_DEBUG) {
      console.log(
        `[dm-debug] call ${turn.callIndex}: content=${JSON.stringify(String(message?.content ?? "").slice(0, 300))} tool_calls=${JSON.stringify(message?.tool_calls ?? null).slice(0, 500)}`,
      );
    }
    // gpt-oss on vLLM sometimes ends a call on its reasoning alone: no text
    // and no tool call (PR #53). Nothing was said or done, so the same call
    // is simply asked again, once a turn and outside the call budget. An
    // empty last call is caught after the loop instead.
    // A reply that is only an object of arguments no offered tool takes (a
    // small model's call written as JSON, with no name and a key the tool
    // lacks: Gemma4 e4b at 24K) says and does nothing either, and so does a
    // reply that was only a call written as text and not run (issue 794).
    // So does a reply that is only the card line the model read under the
    // player's words, or another line of the server's, copied back (issue
    // 900): asked again, it narrates.
    // An id copied a letter off is put right before anything reads the calls.
    mendReply(campaignId, message, sheets);
    const replyText = extractReplyText(message?.content);
    const onlyStrayJson = (text: string) => {
      const xml = salvageXmlToolCalls(text);
      const written = salvageWrittenCalls(xml.text, tools);
      const salvaged = salvageJsonToolCalls(written.text, tools);
      return !xml.calls.length && !written.calls.length && !salvaged.calls.length && !withoutServerLines(extractStoryText(salvaged.text)).trim();
    };
    lastReplyEmpty =
      !extractToolCalls(message?.tool_calls).length && (!replyText.trim() || onlyStrayJson(replyText));
    // An empty reply that stopped at the output cap is the window running
    // out, not the model declining to speak (issue #120: the prompt filled
    // the window and a thinking model hit the cap mid-thought). Named in the
    // log so an operator finds it without recording the requests.
    if (lastReplyEmpty && finishReason === "length") {
      const trace = turn.contextTrace;
      console.warn(
        `[dm-turn] call ${turn.callIndex}: the model hit its output cap before any text or tool call (finish_reason=length)` +
          (trace ? `; the prompt was packed at ~${trace.promptTokens} of ${trace.limitTokens} tokens` : "") +
          ". The context window is likely too small for the prompt plus a reply: raise it (OPENAI_COMPAT_CONTEXT) or set DM_LEAN_TOOLS=1.",
      );
    }
    if (lastReplyEmpty && !finalCall && !emptyRetried && !booked) {
      emptyRetried = true;
      // Cut at the cap mid-thought: asked again at once, without thinking,
      // the note last so what the narrator read still stands before it.
      if (finishReason === "length") {
        decidesNow = true;
        turn.conversation.push({ role: "user", content: DECIDE_NOW_NOTE });
      }
      continue;
    }
    turn.callIndex += 1;
    resolvedBefore = turnCalls(turn.conversation, []).some((made) => made.result !== null);

    // Salvage tool calls the model wrote as literal text so they still run
    // (and never reach players as raw text), then merge them with the
    // structured calls under synthetic ids for tool-result pairing. Five
    // nets, in order: the model's native XML dialect (llama-server's
    // extraction intermittently misses it), a call written as a function or
    // as argument lines (issue 1025; before the JSON, so a function's JSON
    // arguments keep the name it gives them), bare JSON arguments (read
    // before extractStoryText, which takes a reply that is one JSON object
    // for the structured story format and would swallow it), bracket leaks,
    // prose roll-asks.
    const xmlSalvage = salvageXmlToolCalls(extractReplyText(message?.content));
    const writtenSalvage = salvageWrittenCalls(xmlSalvage.text, tools);
    const jsonSalvage = salvageJsonToolCalls(writtenSalvage.text, tools);
    const salvage = salvageTextualToolCalls(extractStoryText(jsonSalvage.text));
    // The reply's prose, read once by the claims reader (src/lib/dm/claims.ts)
    // for the rolls it asks in words, a fight it announces, a blow it lands,
    // who speaks its quoted lines, the narrator's asides to itself and, with
    // the guard on, what it claims. Not read on the forced final call, where
    // nothing found could run (only its asides are read, below); nor beside
    // a roll, a check or an attack, whose text is dropped below (and a reply
    // that already rolls must not roll twice). Kept prose left unread is
    // read by the guard at the end of the turn.
    const structuredCalls = [
      ...extractToolCalls(message?.tool_calls),
      ...xmlSalvage.calls,
      ...writtenSalvage.calls,
      ...jsonSalvage.calls,
      ...salvage.calls,
    ];
    const replyRead = !finalCall && Boolean(salvage.text.trim()) && !structuredCalls.some(resolvesOutcome);
    // Where the map has the party, while an arrival told with no move can
    // still be sent back to move_party: nothing moved them this turn (or
    // moves them in this reply), the players' own parting is not owed a move
    // the server makes at the end of the turn, and a call is left to move in.
    const here =
      replyRead && !inEncounter && !arrivalNudged && turn.callIndex < MAX_MODEL_CALLS - 1 && !movedParty(turn.conversation, structuredCalls) && !partingOwed(campaign)
        ? getCurrentLocation(campaignId)?.name
        : undefined;
    // And whether a rest or hours told with no clock can still be sent back
    // to take_rest or pass_time: nothing passed an hour this turn (or passes
    // time in this reply), the party is not waking from a rest the clock has
    // not moved on from, and a call is left to pass it in. Read after that
    // correction too: the time told again is the server's to pass
    // (time-told.ts).
    const clockOpen =
      replyRead &&
      !inEncounter &&
      turn.callIndex < MAX_MODEL_CALLS - 1 &&
      !passedTime(turn.conversation, structuredCalls) &&
      turnClockMinutes(campaignId, turn.id) < 60 &&
      !sheets.some((sheet) => justRested(campaignId, sheet.id));
    // Or, once the turn did pass an hour, whether the story tells far more
    // than that. Never both: the clock stood or it moved.
    const hoursPassed =
      replyRead && !inEncounter && !hoursNudged && turn.callIndex < MAX_MODEL_CALLS - 1 && !passedTime([], structuredCalls) && turnClockMinutes(campaignId, turn.id) >= 60;
    const read = replyRead
      ? await readReply(campaign, sheets, turn, salvage.text, {
          inEncounter,
          encounterNudged,
          endNudged,
          fleeNudged,
          damageNudged,
          registering: registeringNames(structuredCalls),
          ritual: !structuredCalls.length ? ritualReadingHint(context, turn) : undefined,
          // A deed is read for only while a correction can still roll it:
          // the next call rolls and the one after narrates. The last call is
          // sent with no tools, so a roll asked of it is never made.
          attempts: !attemptNudged && turn.callIndex < MAX_MODEL_CALLS - 1,
          arrival: here,
          clock: clockOpen,
          hours: hoursPassed,
        })
      : null;
    const claims = inEncounter ? read?.claims ?? [] : initiativeStartsFight(read?.claims ?? []);
    // Not a roll the turn already made (issue 1193): the reply that tells its
    // result is read as asking it again. A roll made inside any other tool
    // is read from the rolls the turn recorded (rolls.ts rollsRecorded).
    const asksRoll = claims.some((claim) => claim.kind === "roll_ask");
    // And not a recent roll's result told again (rolls.ts rollAsksFromClaims).
    const proseRolls = rollAsksFromClaims(
      salvage.text,
      claims,
      sheets,
      asksRoll ? [...rollsMade(turn.conversation, sheets), ...rollsRecorded(turnRolls(turn), sheets)] : [],
      asksRoll ? rollsRecorded(recentRollsShown(campaignId), sheets) : [],
      campaign.gameSettings.tableLanguage,
    );
    // Whether a call with tools follows this reply: the turn's last call is
    // sent with none, so an order to call one that goes into it cannot be
    // obeyed and spends the call (audit 2026-12-06 A6).
    const toolsLeft = turn.callIndex < MAX_MODEL_CALLS - 1;
    // The checks the players asked for by name that nothing this turn has
    // rolled (issue 1219), counting the calls this reply sends that have not
    // run yet (`sent`). A check's call the engine sent back as a mistake
    // answers no ask (asked-check-logic.ts).
    // Each ask is held to its own character (asked-check-logic.ts): a call
    // answers for whoever its characterId or characterIds name, and for the
    // whole party when it names nobody.
    const askedUnrolled = (sent: readonly ParsedToolCall[]) =>
      checksAskedUnrolled(
        sheets
          .filter((sheet) => !aiPlaysSheet(campaign, sheet))
          .map((sheet) => ({
            characterId: sheet.id,
            name: sheet.name,
            lines: linesOf(context, turn, sheet.id).filter((line) => !line.intent?.card).map((line) => line.content),
          })),
        turnCalls(turn.conversation, sent).map((made) => {
          const refs = [made.args.characterId, ...(Array.isArray(made.args.characterIds) ? made.args.characterIds : [])].filter((ref): ref is string => typeof ref === "string" && ref.trim() !== "");
          const ids = refs.flatMap((ref) => resolveSheetRef(ref, sheets, sheetsById)?.id ?? []);
          return { name: made.name, result: made.result, rolledFor: ids.length ? ids : null };
        }),
        rollsRecorded(turnRolls(turn), sheets).map((roll) => roll.characterId),
      );
    // On the last reply whose calls still run, a check asked for that is
    // still unrolled can no longer be sent back to the model: the order would
    // reach the call that has no tools. The server rolls it itself, as it
    // rolls a check asked in prose (rollAsksFromClaims), where the player's
    // line names the one skill; the text beside it is withheld as beside
    // any roll, and the last call narrates from the dice. A model already
    // sent back for it has ruled, and a character with a pet may have asked
    // for the pet's check, which only the model can tell apart.
    const askedRolls: ParsedToolCall[] =
      !finalCall && !toolsLeft && !askedCheckNudged && !structuredCalls.some((sent) => sent.name === MORE_TOOLS)
        ? askedCheckRolls(askedUnrolled([...structuredCalls, ...proseRolls.calls]))
            .filter((roll) => !sheetsById.get(roll.characterId)?.pets?.length)
            .map((roll, at) => ({ id: `asked-roll-${at}`, name: "request_roll", rawArguments: JSON.stringify({ kind: "skill_check", ...roll }) }))
        : [];
    if (askedRolls.length) {
      askedCheckNudged = true;
    }
    // A Wild Shape a druid's player declared with its beast, which no call
    // made: the server makes it, ahead of what the reply sends, so what
    // follows is the wolf's (form-told.ts).
    const askedForms: ParsedToolCall[] =
      !finalCall && toolsLeft
        ? formsAsked(campaign, turnCalls(turn.conversation, structuredCalls), (id) => linesOf(context, turn, id).filter((line) => !line.intent?.card).map((line) => line.content)).map((asked, at) => ({
            id: `asked-form-${turn.callIndex}-${at}`,
            name: "use_resource",
            rawArguments: JSON.stringify({ characterId: asked.characterId, resource: "Wild Shape", form: asked.form }),
          }))
        : [];
    const salvagedCalls = [...askedForms, ...xmlSalvage.calls, ...writtenSalvage.calls, ...jsonSalvage.calls, ...salvage.calls, ...proseRolls.calls, ...askedRolls];
    const visibleText = proseRolls.text;
    const echoedToolCalls = salvagedCalls.length
      ? [
          ...(Array.isArray(message?.tool_calls) ? message.tool_calls : []),
          ...salvagedCalls.map((call) => ({
            id: call.id,
            type: "function",
            function: { name: call.name, arguments: call.rawArguments },
          })),
        ]
      : message?.tool_calls;
    const toolCalls = [...askedForms, ...extractToolCalls(message?.tool_calls), ...salvagedCalls.slice(askedForms.length)];
    // Only an action this table's turn can be offered is run. The lists
    // below sort calls by name alone, so without this a model could reach a
    // tool the table's settings had taken off its list (pictures switched
    // off, a stage disabled, the lean set) simply by naming it. A call from
    // the other side of a fight still runs, as it always has: the model
    // often starts a fight and swings in one reply, and each action checks
    // the state it needs. A refused call is answered with an error below.
    const catalogue = dmTurnToolCatalogue(campaign, imageEnabled, leanTools);
    const runnable = toolCalls.filter((toolCall) => offersTool(catalogue, toolCall.name));
    if (finalCall && toolCalls.length) {
      finalCallLeaked = true;
    }
    // The foes as they stand before the calls run: end_encounter names
    // none of its own, and a fight waypoint needs them (waypoint-tick.ts).
    const foesBefore = (() => {
      const standing = getActiveEncounter(campaignId);
      return standing ? listEnemies(standing.id).map((enemy) => enemy.displayName) : [];
    })();
    // Text streamed alongside a roll, a check or an attack is the model
    // guessing the outcome before the dice exist ("the blade bites deep" on
    // what turns out to be a miss, the secret door found before the
    // Investigation roll). Drop it from the persisted narration; the tool
    // result comes back (at once, or when a player enters their dice) and
    // the follow-up call narrates from the real numbers. It stays in the
    // echoed assistant message, so the model keeps its own context. So does
    // the plan a model sometimes writes out beside the call once its thought
    // was cut short (Qwen3.6-35B, issue #531).
    const calledOutcomeTool = toolCalls.some(resolvesOutcome);
    // Hand-written "[roll:...]" markers rolled nothing (real markers are
    // appended by finalize() from actual roll ids); drop them before the
    // text is persisted so players never see dead bookkeeping tokens.
    // A line of stray closers goes here, as the draft dropped it (issue 744):
    // a part kept as the model wrote it would differ from what streamed, and
    // the draft would be reset to show it.
    const prose = withoutOrphanClosers(withoutRollMarkers(visibleText ?? "")).trim();
    // The narrator's asides ("I'll check how the table records that before
    // she answers") are the model talking to itself, not the story: the
    // sentences the reader quoted as asides are cut from what the table
    // reads, and the echoed message keeps the reply whole for the model's
    // own context. The final call's prose was not read above, so its asides
    // are read on their own: it goes to the table as it is.
    const story = withoutOrphanClosers(
      withoutPlanningOpening(withoutAsides(prose, read ? claims : finalCall && prose ? await readAsides(campaign, sheets, turn, prose) : [], campaign.gameSettings.tableLanguage)),
    );
    // Words that only name a tool ("send_whisper" beside that call,
    // Qwen4-35B, issue 1609) are cut from what the table reads when the turn
    // closes. Kept here as the turn's story, they stood in for the narration
    // nobody was then asked for, and the turn ended on the empty-turn line.
    const told = withoutToolTalk(story).trim() ? story : "";
    // Sent to write down what the standing telling told, the reply made those
    // calls and no other: what it says beside them was said already, or goes on
    // from there (`after` below). A reply of words alone is the telling put right (nothing changed hands,
    // nobody arrived), and any other call has a result to tell: either way
    // the telling goes back, and what stands is what follows.
    const booksOnly = booked !== null && toolCalls.length > 0 && toolCalls.every((toolCall) => BOOKS_ONLY.has(offeredAs(toolCall.name)));
    if (booked && !booksOnly && (told || toolCalls.length)) {
      retractStanding(booked);
    }
    const narration = booksOnly ? "" : told;
    // Nothing of the story left: the reply was only the model's plan. Beside
    // tool calls nothing of it is kept, and the turn owes the narration of
    // what those calls did (needsFollowUp below); with none, it is sent back
    // once (planNudged). On the final call it is simply not kept.
    const planOnly = Boolean(prose) && !story;
    const planBesideCalls = planOnly && toolCalls.length > 0 && !finalCall && !booksOnly;
    // On the last call the tools never run (toolChoice "none"; a leaked call
    // is dropped), so its prose is the only narration there will be, unless
    // it is an earlier passage said again (issue 942): that is asked for
    // anew below rather than posted as this turn's story.
    const finalRepeat = finalCall && Boolean(narration) && repeatsEarlierNarration(narration, earlierNarrations());
    if (finalRepeat) {
      finalRepeated = true;
    }
    if (narration && !finalRepeat && (!calledOutcomeTool || finalCall)) {
      turn.narrationParts.push(narration);
      if (read) {
        partReads.set(narration, read);
      }
    } else if (narration && calledOutcomeTool && !finalCall) {
      // Set aside, not thrown away: beside the next check it is often the
      // telling of the roll before it ("The lock gives", beside npc_reaction:
      // turn 00940b). What it says of those these calls roll for is not kept.
      setDraftAside(narration, { beside: true, ruledFor: ruledBy(toolCalls.filter(resolvesOutcome)) });
    }
    const rollCalls = runnable.filter((toolCall) => toolCall.name === "request_roll");
    const inputCalls = runnable.filter(
      (toolCall) => toolCall.name === "request_player_input",
    );
    const mutationCalls = runnable.filter((toolCall) => MUTATION_NAMES.has(toolCall.name));
    const encounterCalls = runnable.filter((toolCall) => ENCOUNTER_NAMES.has(toolCall.name));
    const castBuffCalls = runnable.filter((toolCall) => toolCall.name === "cast_buff");
    const restCalls = runnable.filter((toolCall) => toolCall.name === "take_rest");
    const companionCalls = runnable.filter((toolCall) =>
      COMPANION_TOOL_NAMES.has(toolCall.name),
    );
    const locationCalls = runnable.filter(
      (toolCall) => toolCall.name === "move_party" || toolCall.name === "update_location",
    );
    const eventCalls = runnable.filter((toolCall) => toolCall.name === "record_event");
    const beatCalls = runnable.filter((toolCall) => toolCall.name === "complete_beat");
    const recallCalls = runnable.filter((toolCall) => toolCall.name === "recall_story");
    const searchLoreCalls = runnable.filter((toolCall) => toolCall.name === "search_lore");
    const readCardCalls = runnable.filter((toolCall) => toolCall.name === "read_card");
    const noteCalls = runnable.filter((toolCall) => toolCall.name === "write_campaign_note");
    const whisperCalls = runnable.filter((toolCall) => toolCall.name === "send_whisper");
    const checkCalls = runnable.filter((toolCall) =>
      (CHECK_TOOL_NAMES as readonly string[]).includes(toolCall.name),
    );
    const hazardCalls = runnable.filter((toolCall) =>
      (HAZARD_TOOL_NAMES as readonly string[]).includes(toolCall.name),
    );
    const splitCalls = runnable.filter((toolCall) =>
      (SPLIT_DAMAGE_TOOL_NAMES as readonly string[]).includes(toolCall.name),
    );
    const petCalls = runnable.filter((toolCall) =>
      (PET_TOOL_NAMES as readonly string[]).includes(toolCall.name),
    );
    const socialCalls = runnable.filter((toolCall) =>
      (SOCIAL_TOOL_NAMES as readonly string[]).includes(toolCall.name),
    );
    // A social_check or npc_reaction produces a roll the model must narrate
    // from; a lone set_npc is bookkeeping like record_event.
    const socialRollCalls = socialCalls.filter((toolCall) => toolCall.name !== "set_npc");
    const setNpcCalls = socialCalls.filter((toolCall) => toolCall.name === "set_npc");
    // npc_state is bookkeeping too: a prisoner taken beside the narration.
    const npcStateCalls = runnable.filter((toolCall) => toolCall.name === "npc_state");
    const relationshipCalls = runnable.filter((toolCall) =>
      (RELATIONSHIP_TOOL_NAMES as readonly string[]).includes(toolCall.name),
    );
    const worldCalls = runnable.filter((toolCall) => WORLD_RUN_NAMES.has(toolCall.name));

    const rolledBefore = turn.rollIds.length;
    const accepted = new Set<(typeof toolCalls)[number]>();
    // The calls the engine ran and turned down, which tick no waypoint.
    const refused = new Set<(typeof toolCalls)[number]>();
    // A call sent after the roll that decides it waits for the result, as a
    // thing or coin does (audit 2026-12-06 E3, roll-order-logic.ts): a failed
    // Stealth roll left the party in the vault it was sneaking into, the
    // quest done and the XP awarded. Held here, ahead of the bookkeeping
    // below, which ran such a call before the roll whatever their order; a
    // held call ticks no waypoint. Read under the names the engine reads.
    const heldAfterRoll = new Map<object, WaitingCall>();
    const whoIs = (value: string) => resolveSheetRef(value, sheets, sheetsById)?.id ?? null;
    const sentCalls = toolCalls.map((toolCall) => {
      const merged = mergedCallText(toolCall.name, toolCall.rawArguments);
      return { name: merged.name, args: argsObject(merged.rawArguments) };
    });
    for (const [at, held] of callsAfterRoll(sentCalls, (name) => Boolean(getNpcByName(campaignId, name)), whoIs)) {
      // An award for a fight already paid waits on no roll: its own answer
      // says so, where "send it again then" had it sent again.
      if (awardAlreadyPaid({ campaign, turn, sheetsById }, sentCalls[at].name, sentCalls[at].args)) {
        continue;
      }
      heldAfterRoll.set(toolCalls[at], held);
      refused.add(toolCalls[at]);
    }
    // Location bookkeeping is synchronous and cheap; maps render async on
    // the media queue when vision allows.
    const locationResults = new Map<string, Record<string, unknown>>();
    // Asked only when a map could be drawn at all, so a table with maps off
    // or no image backend never waits on a probe.
    const picturesAvailable =
      locationCalls.length > 0 &&
      campaign.gameSettings.mapsEnabled &&
      imageProducerReady(campaign.settings) &&
      (await imagesAvailable(campaign.settings));
    // A move sent after a call the engine carries out runs in its place in
    // the order sent, not ahead of it (arc run 2026-12-26). "Ilvane buys her
    // ink" came before the move that took two others across the row, and the
    // move, run first, left her out of the scene: the purchase was refused
    // for "not in this scene" (turn f9810f), as were a Cure Wounds before a
    // boat left (e2dc1c) and a find before the party went on (dbac6c). In
    // all twenty replies of that run that held a move and another call,
    // whatever came before the move belonged to the scene it left. A move
    // sent first, or with only bookkeeping before it, runs here as it did.
    const movesInOrder = new Set(
      finalCall
        ? []
        : locationCalls.filter((locationCall) =>
            toolCalls
              .slice(0, toolCalls.indexOf(locationCall))
              .some((sent) => !RAN_BY_LOOP.has(sent.name) && !heldAfterRoll.has(sent) && offersTool(catalogue, sent.name)),
          ),
    );
    const runLocationCall = (locationCall: (typeof toolCalls)[number]): ToolResult => {
      // Through the argument door every other call passes (play-test
      // 2026-12-19): a who-goes id cut short in its middle reached
      // planPartyMove, which reads a ref naming nobody as no ref, and the
      // move answered ok.
      const door = modelCallArguments(campaign, locationCall.name, locationCall.rawArguments, sheets);
      const rawArguments = "refusal" in door ? "" : door.rawArguments;
      // A move_party lands where a travel spell cast earlier takes it, and
      // one sent beside that spell's cast waits for it (issue 1352,
      // src/lib/dm/magic-arrival.ts).
      const result: ReturnType<typeof handleLocationCall> =
        "refusal" in door
          ? door.refusal
          : locationCall.name !== "move_party"
            ? handleLocationCall(campaign, locationCall.name, rawArguments, picturesAvailable)
            : (moveBesideSpell(toolCalls) ??
              moveWithSpell(campaign, rawArguments, { sheets, sheetsById }, true, (raw) => handleLocationCall(campaign, "move_party", raw, picturesAvailable), hurtBy(campaign, turn.id, sheets, sheetsById)));
      if (result.movedToNewLocation) {
        delete result.movedToNewLocation;
        // Link the narration message finalize() writes to the new area so
        // the chat can show its map inline; only when a map exists or one
        // was just enqueued, so the placeholder can never dangle forever.
        if (result._mapAvailable && typeof result._locationId === "string") {
          turn.locationId = result._locationId;
        }
      }
      delete result._locationId;
      delete result._mapAvailable;
      locationResults.set(locationCall.id ?? locationCall.name, result);
      if (!("error" in result)) {
        accepted.add(locationCall);
        // Where the party is has changed: what was refused for the old scene
        // is asked afresh (turn-resolve.ts forgetRefusals).
        forgetRefusals(turn);
      } else {
        refused.add(locationCall);
      }
      return result;
    };
    for (const locationCall of locationCalls) {
      if (heldAfterRoll.has(locationCall) || movesInOrder.has(locationCall)) {
        continue;
      }
      runLocationCall(locationCall);
    }
    const moreToolsResults = new Map<string, ToolResult>();
    for (const moreCall of toolCalls.filter((toolCall) => toolCall.name === MORE_TOOLS)) {
      moreToolsResults.set(moreCall.id ?? MORE_TOOLS, handleMoreTools(campaign, turn, imageEnabled, moreCall.rawArguments));
    }
    // A reply that only asked for more actions spends none of the turn's
    // calls, twice a run: it is the compact profile's lookup, not a move.
    if (moreToolsResults.size && toolCalls.every((toolCall) => toolCall.name === MORE_TOOLS) && freeOpens > 0 && !finalCall) {
      freeOpens -= 1;
      turn.callIndex -= 1;
    }
    const recallResults = new Map<string, Record<string, unknown>>();
    for (const recallCall of recallCalls) {
      recallResults.set(
        recallCall.id ?? "recall_story",
        await handleRecallStory(campaign, recallCall.rawArguments),
      );
    }
    const searchLoreResults = new Map<string, Record<string, unknown>>();
    for (const searchLoreCall of searchLoreCalls) {
      searchLoreResults.set(
        searchLoreCall.id ?? "search_lore",
        await handleSearchLore(campaignId, searchLoreCall.rawArguments),
      );
    }
    const readCardResults = new Map<string, Record<string, unknown>>();
    for (const readCardCall of readCardCalls) {
      readCardResults.set(readCardCall.id ?? "read_card", handleReadCard(campaign, readCardCall.rawArguments));
    }
    // Notes deliver as pending suggestions immediately (like whispers); the
    // lead approves them in the notes panel.
    const noteResults = new Map<string, ToolResult>();
    for (const noteCall of noteCalls) {
      let result: ToolResult;
      if (noteCount >= 1) {
        result = { error: "Note limit reached for this turn.", refused: "limit" };
      } else {
        result = handleWriteCampaignNote(campaign, noteCall.rawArguments);
        if (!("error" in result)) {
          noteCount += 1;
        }
      }
      noteResults.set(noteCall.id ?? "write_campaign_note", result);
    }
    const eventResults = new Map<string, Record<string, unknown>>();
    const runEventCall = (eventCall: (typeof toolCalls)[number]): ToolResult => {
      const result = handleRecordEvent(campaign, eventCall.rawArguments, sheets, sheetsById);
      eventResults.set(eventCall.id ?? "record_event", result);
      return result;
    };
    for (const eventCall of eventCalls) {
      if (heldAfterRoll.has(eventCall)) {
        continue;
      }
      runEventCall(eventCall);
    }
    // set_npc is bookkeeping like record_event: it runs here, before the
    // follow-up decision, so a roster entry sent beside narration is never
    // dropped for want of a follow-up call.
    const setNpcResults = new Map<string, Record<string, unknown>>();
    const runSetNpcCall = (npcCall: (typeof toolCalls)[number]): ToolResult => {
      const result = handleSetNpc(campaign, npcCall.rawArguments);
      setNpcResults.set(npcCall.id ?? "set_npc", result);
      if (!("error" in result)) {
        accepted.add(npcCall);
        // A social_check refused for a name the roster lacked runs when it
        // is sent again after this.
        forgetRefusals(turn);
      } else {
        refused.add(npcCall);
      }
      return result;
    };
    for (const npcCall of setNpcCalls) {
      if (heldAfterRoll.has(npcCall)) {
        continue;
      }
      runSetNpcCall(npcCall);
    }
    const npcStateResults = new Map<string, Record<string, unknown>>();
    const runNpcStateCall = (stateCall: (typeof toolCalls)[number]): ToolResult => {
      const result = handleNpcState(campaign, stateCall.rawArguments);
      npcStateResults.set(stateCall.id ?? "npc_state", result);
      if (!("error" in result)) {
        accepted.add(stateCall);
        forgetRefusals(turn);
      } else {
        refused.add(stateCall);
      }
      return result;
    };
    for (const stateCall of npcStateCalls) {
      if (heldAfterRoll.has(stateCall)) {
        continue;
      }
      runNpcStateCall(stateCall);
    }
    // Waypoints tick before the beat is judged, so an arrival and the beat
    // it lands in the same reply resolve in order (issue #31). The location
    // calls above already ran; the rest of the tools tick again below, and a
    // step only a call refused there named is opened again (settleEarlyTicks).
    const beatBefore = markActiveBeat(campaignId);
    await tickWaypointsFromCalls(campaignId, toolCalls, { enemyNames: foesBefore, accepted, refused });
    const beatResults = new Map<string, Record<string, unknown>>();
    // A claim on a beat with steps still open is read against the act's
    // record before it is answered (arc.ts claimBeat), so the call waits on
    // that read wherever it runs: here, or behind a roll it was sent beside.
    const runBeatCall = async (beatCall: (typeof toolCalls)[number]): Promise<ToolResult> => {
      const outcome = await claimBeat(campaignId, beatCall.rawArguments, beatCompleted);
      if (outcome.completed) {
        forgetRefusals(turn);
      }
      beatCompleted = beatCompleted || outcome.completed;
      beatGated = beatGated || (outcome.completed && outcome.gated);
      beatResults.set(beatCall.id ?? "complete_beat", outcome.result);
      return outcome.result;
    };
    for (const beatCall of beatCalls) {
      if (heldAfterRoll.has(beatCall)) {
        continue;
      }
      await runBeatCall(beatCall);
    }
    // Whispers deliver immediately (like events); recipients are notified
    // via a contentless ephemeral, so narration never carries the secret.
    const whisperResults = new Map<string, ToolResult>();
    for (const whisperCall of whisperCalls) {
      let result: ToolResult;
      if (whisperCount >= WHISPER_CAP_PER_TURN) {
        result = { error: "Whisper limit reached for this turn.", refused: "limit" };
      } else {
        // Through the argument door, as the location calls above and the
        // console's send_whisper go: a list with an id cut short in its
        // middle reached one hero of two, and the model read the secret as
        // told to both. Refused whole, it is sent again while the turn still
        // has calls. (The backstop below is the last call a whisper gets, so
        // it still reaches whoever it names.)
        const door = modelCallArguments(campaign, "send_whisper", whisperCall.rawArguments, sheets);
        result = "refusal" in door ? door.refusal : handleSendWhisper(campaign, turn.id, door.rawArguments, sheets, sheetsById);
        if (!("error" in result)) {
          whisperCount += 1;
          // Track which senders were actually answered so finalize() (and the
          // reply backstop) never mark an unanswered player whisper as done.
          for (const characterId of (result.whisperedCharacterIds as string[] | undefined) ?? []) {
            if (!turn.answeredWhisperCharacterIds.includes(characterId)) {
              turn.answeredWhisperCharacterIds.push(characterId);
            }
          }
        }
      }
      whisperResults.set(whisperCall.id ?? "send_whisper", result);
    }
    if (!turn.imageArgs) {
      const parsedImage = parseGenerateImageToolCall(echoedToolCalls);
      if (parsedImage?.prompt) {
        // A scare is the server's to make (scare.ts takeStartleSting), so
        // a scare field a model sends anyway is not read.
        turn.imageArgs = { prompt: parsedImage.prompt, reason: parsedImage.reason };
      }
    }

    // Spotlight: hand the floor to the named characters. Not during a
    // fight: the initiative order owns the floor there, and a spotlight
    // would block the player whose turn it is (issue 17).
    // The newest question wins, in a reply and in a turn: a second one was
    // answered "Floor updated" and changed nothing.
    if (inputCalls.length && !fightOwnsFloor(campaignId)) {
      const named = inputCalls.map((inputCall) => parseSpotlightSheets(inputCall.rawArguments, sheets, sheetsById)).findLast((entry) => entry?.sheets.length);
      if (named) {
        const floor = spotlightOn(named.sheets, named.prompt, campaign.gameSettings.multiCharacter === "all_active");
        const before: Floor = asked?.before ?? getFloor(campaignId);
        putFloor(floor);
        asked = { before, floor, beside: turn.narrationParts[turn.narrationParts.length - 1] === narration ? narration : "" };
        unasked = null;
        spotlightSet = true;
      }
    }

    // Filled below, once it is known that nothing else sends the turn on.
    const ambienceResults = new Map<string, ToolResult>();
    // What a bookkeeping call already returned above, before the follow-up
    // decision: these ran first because the beat check and the narration
    // link depend on them. Null for a call that resolves below.
    const ranAbove = (
      toolCall: { id?: string; name: string },
      inFight: boolean,
      narrateNow: boolean | "after",
    ): ToolResult | null => {
      // A call held for the roll before it did not run, here or below.
      const waits = heldAfterRoll.get(toolCall);
      if (waits) {
        return waits.answer;
      }
      switch (toolCall.name) {
        case "request_player_input":
          return playerInputResult(spotlightSet, inFight, narrateNow, parseSpotlightSheets(inputCalls.find((call) => call === toolCall)?.rawArguments ?? "", sheets, sheetsById), unasked !== null);
        case "generate_image":
          return { ok: true, note: "The picture is queued with this turn." };
        case "move_party":
        case "update_location":
          // One kept for its place in the order (movesInOrder) is answered
          // there, by the loop below.
          return locationResults.get(toolCall.id ?? toolCall.name) ?? (movesInOrder.has(toolCall as (typeof toolCalls)[number]) ? null : { ok: true });
        case "record_event":
          return eventResults.get(toolCall.id ?? "record_event") ?? { ok: true };
        case "complete_beat":
          return beatResults.get(toolCall.id ?? "complete_beat") ?? { ok: true };
        case "recall_story":
          return recallResults.get(toolCall.id ?? "recall_story") ?? { ok: true };
        case "search_lore":
          return searchLoreResults.get(toolCall.id ?? "search_lore") ?? { ok: true };
        case "read_card":
          return readCardResults.get(toolCall.id ?? "read_card") ?? { ok: true };
        case "write_campaign_note":
          return noteResults.get(toolCall.id ?? "write_campaign_note") ?? { ok: true };
        case "send_whisper":
          return whisperResults.get(toolCall.id ?? "send_whisper") ?? { ok: true };
        case "set_npc":
          return setNpcResults.get(toolCall.id ?? "set_npc") ?? { ok: true };
        case "npc_state":
          return npcStateResults.get(toolCall.id ?? "npc_state") ?? { ok: true };
        case "set_ambience":
          return ambienceResults.get(toolCall.id ?? toolCall.name) ?? null;
        case MORE_TOOLS:
          return moreToolsResults.get(toolCall.id ?? MORE_TOOLS) ?? { ok: true };
        default:
          return null;
      }
    };
    // Every echoed call gets its result: a strict endpoint (OpenAI) refuses
    // a history with an unanswered tool call.
    const answerRanAbove = (inFight: boolean, narrateNow: boolean) => {
      for (const toolCall of toolCalls) {
        turn.conversation.push({
          role: "tool",
          ...(toolCall.id ? { tool_call_id: toolCall.id } : {}),
          content: JSON.stringify(
            ranAbove(toolCall, inFight, narrateNow) ??
              (offersTool(tools, toolCall.name)
                ? { ok: true }
                : { error: `The engine has no action called "${toolCall.name}".`, retry: true }),
          ),
        });
      }
    };

    // The music changed and nothing else asked of the engine: there is no
    // result to tell, and the reply sent for one told the same stair a second
    // time in other words (full arc run 2026-12-28, #4). It runs here, and the
    // story it stood beside is the turn's.
    const soundAlone = worldCalls.length > 0 && worldCalls.every((toolCall) => toolCall.name === "set_ambience") && turn.narrationParts.length > 0;
    // Location-only calls with narration already in hand are pure
    // bookkeeping (applied above); the turn can end without another call.
    const needsFollowUp =
      // Calls asked for alone are answered below, where one refused is seen.
      booksOnly ||
      // A move kept for its place in the order runs with the engine's calls.
      movesInOrder.size > 0 ||
      rollCalls.length > 0 ||
      checkCalls.length > 0 ||
      hazardCalls.length > 0 ||
      petCalls.length > 0 ||
      socialRollCalls.length > 0 ||
      // Every relationship call reports an outcome (how the deed landed, a
      // yes, a refusal) the model must narrate from rather than guess at.
      relationshipCalls.length > 0 ||
      (worldCalls.length > 0 && !soundAlone) ||
      mutationCalls.length > 0 ||
      encounterCalls.length > 0 ||
      restCalls.length > 0 ||
      companionCalls.length > 0 ||
      // A buff spends a slot and a split lands damage: both resolve in the
      // follow-up branch below, so without this they never ran at all.
      castBuffCalls.length > 0 ||
      splitCalls.length > 0 ||
      // The model asked for a chapter recall or lore search in order to
      // use the answer.
      recallCalls.length > 0 ||
      searchLoreCalls.length > 0 ||
      // more_tools was asked for actions the model means to use.
      moreToolsResults.size > 0 ||
      // A reply that was only a plan beside its calls told the table
      // nothing of them, whatever the turn already narrated.
      planBesideCalls ||
      ((locationCalls.length > 0 ||
        eventCalls.length > 0 ||
        whisperCalls.length > 0 ||
        noteCalls.length > 0 ||
        setNpcCalls.length > 0 ||
        npcStateCalls.length > 0) &&
        !turn.narrationParts.length);

    if (!needsFollowUp && soundAlone) {
      for (const soundCall of worldCalls) {
        const result = handleSetAmbience(campaign, soundCall.rawArguments);
        ambienceResults.set(soundCall.id ?? soundCall.name, result);
        ("error" in result ? refused : accepted).add(soundCall);
      }
    }

    // Two send-backs decided in one place, for a reply told with no call
    // (below) and for the prose a reply kept beside calls that send the turn
    // to a follow-up (after those calls ran): the checks sat only in the
    // first, so "You slip past the dozing guard unseen and lift the jade
    // idol" beside grant_item was read as a settled sneak and nothing acted
    // on it (audit 2026-12-06 A2).
    const keptProse = () => Boolean(narration) && turn.narrationParts[turn.narrationParts.length - 1] === narration;
    // Out of a fight, a deed the prose let succeed or fail with no check of
    // its character this turn (issue 1226).
    const deedUnrolled = () =>
      !finalCall && !attemptNudged && !inEncounter && read && keptProse() ? uncheckedAttempt(claims, rollsMade(turn.conversation, sheets), strikeNudged || foughtThisTurn(campaignId, turn) || struckByCall(turn.conversation)) : null;
    // A check a player asked for by name that nothing this turn rolled
    // (issue 1219). A turn that rolled any die or called a check's tool
    // answered it, with the dice or the engine's refusal; a character the AI
    // plays asks nothing of it. Sent back only while a call is left to roll
    // it in.
    const checksUnrolled = (sent: readonly ParsedToolCall[]) => (!finalCall && toolsLeft && !askedCheckNudged && keptProse() ? askedUnrolled(sent) : []);
    // The party told arriving somewhere with nothing moving them: the map
    // kept them at the signpost while the story stood them at the pasture's
    // blue bench (issue 1315). Read only when the turn could still move them.
    const arrivalUnmoved = () => (here && !finalCall && toolsLeft && !arrivalNudged && read && keptProse() ? unmovedArrival(claims) : null);
    // A rest or hours told while the clock stood still. Read only when the
    // turn could still pass the time; asked again after this reply's calls
    // ran, since one that moved the clock an hour (a downtime week, a ritual)
    // told its time on it.
    const timeUntold = () =>
      clockOpen && !finalCall && toolsLeft && !clockNudged && read && keptProse() && turnClockMinutes(campaignId, turn.id) < 60 ? untoldTime(claims) : null;
    const timeShort = () => (hoursPassed && !finalCall && toolsLeft && !hoursNudged && read && keptProse() ? toldPastClock(claims, turnClockMinutes(campaignId, turn.id)) : null);

    if (!needsFollowUp) {
      saveDmTurn(turn);
      // A roll written as text ("[roll:...]") with no call beside it was a
      // roll the model meant and never made: the marker was cut, and the
      // turn went on to narrate the check with no dice (Qwen3.6-35B, asked
      // "Roll for a perception check"). Sent back once while its tools are
      // still open, to make the roll; whatever it told beside the marker is
      // held back for the telling that follows the dice.
      if (!finalCall && !rollTextNudged && !toolCalls.length && turn.callIndex < MAX_MODEL_CALLS - 1 && withoutRollMarkers(replyText) !== replyText) {
        rollTextNudged = true;
        if (narration && turn.narrationParts[turn.narrationParts.length - 1] === narration) {
          // It told what a roll nobody made decided.
          holdBack({ premised: true });
        }
        turn.conversation.push({ role: "assistant", content: visibleText || "", ...carried });
        // A marker beside the telling of a roll the turn already made labels
        // that roll: the correction names what was rolled, so it is not
        // thrown again (issue 1193).
        const madeLine = madeRollsLine(rollsMade(turn.conversation, sheets), sheets);
        turn.conversation.push({ role: "user", content: madeLine ? `${WRITTEN_ROLL_CORRECTION} ${madeLine}` : WRITTEN_ROLL_CORRECTION });
        saveDmTurn(turn);
        continue;
      }
      // A note to itself ("I will set the landing first") is not narration
      // and ends nothing; none of it was kept. Send the model once to do
      // what it planned and narrate. A model that plans again keeps no
      // narration, so the turn ends on the empty-turn line, not the plan.
      if (!finalCall && !planNudged && !toolCalls.length && planOnly) {
        planNudged = true;
        turn.conversation.push({ role: "assistant", content: visibleText || "", ...carried });
        turn.conversation.push({ role: "user", content: planCorrection(turn.callIndex === MAX_MODEL_CALLS - 1) });
        saveDmTurn(turn);
        continue;
      }
      // The last turn's paragraph said again, with no tool: the player's new
      // action never happened. Held back, and the model is sent once to
      // resolve it and narrate what is new (src/lib/dm/narration-tidy-logic.ts).
      // Not when dice fell for a card the engine played: that roll is what the
      // reply tells, however like the last blow it reads (arc run 2026-12-28, #90).
      if (
        !finalCall &&
        !repeatNudged &&
        !cardRolledHere(turn) &&
        !toolCalls.length &&
        narration &&
        turn.narrationParts[turn.narrationParts.length - 1] === narration &&
        repeatsEarlierNarration(narration, earlierNarrations())
      ) {
        repeatNudged = true;
        turn.narrationParts.pop();
        turn.conversation.push({ role: "assistant", content: visibleText || "", ...carried });
        turn.conversation.push({ role: "user", content: turnCalls(turn.conversation, []).some((made) => OUTCOME_TOOLS.has(made.name) && made.result !== null && typeof made.result.error !== "string") ? REPEATED_RESULT_PROMPT : REPEATED_NARRATION_PROMPT });
        saveDmTurn(turn);
        continue;
      }
      // The player declared their character's move and said the turn ends
      // ("Ich laufe zum nächsten Goblin, greife an und beende meinen Zug"),
      // and the reply only told it ("Sera eilt vorwärts ... kommt nur bis auf
      // 25 Fuß heran"): no call moved them or ruled on anything, so nothing
      // may end the turn (ruledFor) and the player's next line went to the
      // same character. Qwen3.6-35B did so four turns in a row (play test
      // 2026-12-20, J#11-14). Held back and sent once, while a call is left,
      // to resolve what they declared with the tools.
      const declaredBy =
        !finalCall && toolsLeft && !declaredNudged && !toolCalls.length && keptProse() ? turnOverFor(campaignId, turn) : null;
      const declarer = declaredBy ? sheets.find((sheet) => sheet.id === declaredBy) : undefined;
      // Words that only end the turn hold nothing to resolve: the server ends
      // it once this reply stands (playerOnlyEndsTurn, below). A table in a
      // language with no list of phrasings has the words read once.
      if (declarer && !ruledFor(turn.conversation, declarer) && !playerOnlyEndsTurn(campaign, declarer)) {
        await prepareWordFor(campaign, turn, JSON.stringify({ characterId: declarer.id }), "end_turn");
      }
      if (declarer && !ruledFor(turn.conversation, declarer) && !playerOnlyEndsTurn(campaign, declarer) && playerEndsTurnInWords(campaign, declarer)) {
        declaredNudged = true;
        holdBack({ ruledFor: calledAs([declarer.id]), deed: true });
        turn.conversation.push({ role: "assistant", content: visibleText || "", ...carried });
        turn.conversation.push({ role: "user", content: declaredTurnPrompt(declarer.name) });
        saveDmTurn(turn);
        continue;
      }
      // A reply that ticked a waypoint or closed the beat in words ("[waypoint=3]",
      // "The [NOW] beat is complete.") made none of the calls those stand
      // for: the journal it handed over never reached the sheet and the step
      // stayed open (issue 941). The markers were cut from the narration;
      // the reply is held back and the model sent once to make the calls and
      // narrate the moment.
      if (!finalCall && toolsLeft && !arcNudged && !toolCalls.length && narration && turn.narrationParts[turn.narrationParts.length - 1] === narration && ARC_MARKER.test(prose)) {
        arcNudged = true;
        // The story it told stands while the calls behind it are made.
        booking = { narration, why: { rests: true, mends: [ANY_CALL], from: turn.conversation.length } };
        turn.conversation.push({ role: "assistant", content: visibleText || "", ...carried });
        turn.conversation.push({ role: "user", content: arcBookkeepingPrompt(prose) });
        saveDmTurn(turn);
        continue;
      }
      // A fight announced in prose alone does not exist: no enemies, no
      // initiative, no HP. Hold the announcement back and send the model to
      // start_encounter for real; the follow-up narrates from tool results.
      if (
        !finalCall &&
        toolsLeft &&
        !encounterNudged &&
        !inEncounter &&
        narration &&
        turn.narrationParts[turn.narrationParts.length - 1] === narration &&
        fightAnnounced(claims)
      ) {
        encounterNudged = true;
        holdBack({ quotes: claims.flatMap((claim) => (claim.kind === "fight_start" ? [claim.quote] : [])), rests: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: fakeEncounterPrompt(claims) });
        // Saved again: the save above still carried the withheld announcement.
        saveDmTurn(turn);
        continue;
      }
      // And a hero who struck first while the reply let it come to nothing:
      // "I lunge" answered "at whom?", a swing at nobody in the dark. It
      // shares the one correction above, and runs only when nothing of the
      // turn took the strike up (strikeUnanswered). A blow the reply told as
      // settled has its own, closer correction below (deedUnrolled).
      const struck =
        !finalCall && toolsLeft && !encounterNudged && !inEncounter && keptProse() && strikeUnanswered(turn.conversation, turnRolls(turn).length, narration) && !claims.some((claim) => claim.kind === "settled" && claim.skill === "attack")
          ? await strikeDeclared(campaign, context.sheetsById, turn.createdAt)
          : null;
      if (struck) {
        encounterNudged = true;
        strikeNudged = true;
        holdBack({ rests: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: unopenedStrikePrompt(struck.name, struck.strike) });
        saveDmTurn(turn);
        continue;
      }
      // A fight the prose ended is not over either: the board keeps the
      // initiative, the turn and the foes (issue 1316). Held back the same
      // way, once a turn, and the model is sent to end_encounter or to tell
      // the moment again with the fight still on. The encounter is looked up
      // again: the server ends a fight itself (the whole party dead), and
      // one it ended needs no call.
      if (!finalCall && toolsLeft && !endNudged && inEncounter && keptProse() && fightEnded(claims) && getActiveEncounter(campaignId)) {
        endNudged = true;
        holdBack({ quotes: claims.flatMap((claim) => (claim.kind === "fight_end" ? [claim.quote] : [])), rests: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: unendedFightPrompt(claims) });
        saveDmTurn(turn);
        continue;
      }
      // One foe the prose ran off, with its token, its hit points and its
      // turn still on the board. Held back the same way, once a turn; the
      // live board says which foes still stand (one that enemy_flees already
      // took out is gone from it).
      const fleeing =
        !finalCall && toolsLeft && !fleeNudged && inEncounter && keptProse()
          ? fleeingFoes(claims, liveStateFor(campaignId), campaign.gameSettings.tableLanguage)
          : [];
      if (fleeing.length) {
        fleeNudged = true;
        holdBack({ quotes: fleeing.map((foe) => foe.quote), rests: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: unfledFoePrompt(fleeing) });
        saveDmTurn(turn);
        continue;
      }
      // A blow that only the prose landed did not happen either: the sheet
      // keeps its hit points while the table reads "Hit! 8 damage." (issue
      // 91). Hold it back and send the model to the tool that resolves it.
      const unrolled =
        !finalCall && toolsLeft && !damageNudged && narration && turn.narrationParts[turn.narrationParts.length - 1] === narration
          ? unrolledFigure(claims, turn.conversation, campaign.gameSettings.tableLanguage, earlierFigures(liveStateFor(campaignId)))
          : null;
      if (unrolled) {
        damageNudged = true;
        holdBack({ quotes: [unrolled], rests: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: unrolledDamagePrompt(unrolled) });
        saveDmTurn(turn);
        continue;
      }
      // In a fight, a swing only the prose resolved did not happen either:
      // no dice, no hit points. Held back the same way, once a turn, and
      // the model is sent to the tool for the attack the player declared.
      const blow =
        !finalCall && toolsLeft && !attackNudged && read && narration && turn.narrationParts[turn.narrationParts.length - 1] === narration
          ? unrolledBlowAt(claims, read.outcomes)
          : null;
      if (blow) {
        attackNudged = true;
        holdBack({ quotes: [blow.quote], rests: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        // A blow on one of the party is an enemy's: its tool is
        // enemy_attack, which the hand-off end_turn made lets through
        // (enemy-turn-order.ts), not the player's attack (issue 931).
        turn.conversation.push({ role: "user", content: blow.onParty ? unrolledEnemyBlowPrompt(blow.quote) : unrolledBlowPrompt(blow.quote) });
        saveDmTurn(turn);
        continue;
      }
      // Out of a fight, a deed the prose let succeed or fail with no check of
      // its character this turn was decided by nobody: the hero's sneak back
      // into the searched camp went through on two check_notice calls and no
      // Stealth roll (issue 1226). Held back and sent once to the dice, or to
      // be told again as it was when nothing could have stopped it.
      const attempt = deedUnrolled();
      if (attempt) {
        attemptNudged = true;
        holdBack({ quotes: [attempt.quote], ruledFor: calledAs([], [attempt.name]), deed: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: uncheckedAttemptPrompt(attempt) });
        saveDmTurn(turn);
        continue;
      }
      // An arrival the prose told with no move_party is on no map: the party
      // stood at the pasture in the story and at the signpost on the board,
      // before and after a reload (issue 1315). Held back and sent once to
      // move_party, or to be told again without the arrival.
      const arrival = arrivalUnmoved();
      if (arrival && here) {
        arrivalNudged = true;
        const across = placeAcrossRealms(campaignId, arrival.place);
        const why: Aside = { quotes: [arrival.quote], rests: true, mends: ["move_party"], from: turn.conversation.length };
        if (across) {
          // Another realm is days of travel away: what was told there rests on them.
          holdBack(why);
        } else {
          booking = { narration, why };
        }
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: unmovedArrivalPrompt(arrival, here, across, !across) });
        saveDmTurn(turn);
        continue;
      }
      // A rest or hours told with no take_rest or pass_time: the sheets kept
      // their wounds and spent slots and the sky its hour while the story
      // slept the night through. Held back and sent once to the tool, or to
      // be told again without the time.
      const untold = timeUntold();
      if (untold) {
        clockNudged = true;
        holdBack({ quotes: [untold.quote], rests: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: untoldTimePrompt(untold) });
        saveDmTurn(turn);
        continue;
      }
      // Days told over a clock that passed hours: sent once to pass the rest
      // of them, or to tell it as the hours they were.
      const short = timeShort();
      if (short) {
        hoursNudged = true;
        holdBack({ quotes: [short.quote], rests: true });
        turn.conversation.push({ role: "assistant", ...carried, content: visibleText || "", tool_calls: echoedToolCalls });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: timeShortPrompt(short) });
        saveDmTurn(turn);
        continue;
      }
      // Words a player said aloud that the telling passes over while it
      // answers another: three wrote a line each, one was rolled for and
      // told, and the two who had spoken were never answered
      // (left-out-logic.ts). The telling stands, and the storyteller is
      // asked once to add the reply those words are owed.
      const passedOver =
        // The reply it asks for needs no tool, so the turn's last call will do.
        !finalCall && turn.callIndex < MAX_MODEL_CALLS && !leftOutNudged && !inEncounter && !getActiveEncounter(campaignId) && keptProse()
          ? leftOut(turn.narrationParts.join("\n"), turnLines(context, turn), stopWordsFor(campaign.gameSettings.tableLanguage), actedFor(turnCalls(turn.conversation, toolCalls)))
          : [];
      if (passedOver.length) {
        leftOutNudged = true;
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        // Words spoken before the party set out are answered before it does.
        const setOut = movedParty(turn.conversation, toolCalls);
        if (setOut) {
          answeredFrom = turn.narrationParts.length;
        }
        turn.conversation.push({ role: "user", content: leftOutPrompt(passedOver, setOut) });
        saveDmTurn(turn);
        continue;
      }
      // A cast the reply narrated with no tool behind it, which its caster's
      // player asked for, has not happened either: the prose is held back
      // and the model is sent once to the spell's tool (issue 570,
      // slotless-cast-logic.ts). One the player never asked for is the
      // guard's to write out of the story.
      const unpaid =
        !finalCall && toolsLeft && !castNudged && read && narration && turn.narrationParts[turn.narrationParts.length - 1] === narration
          ? unpaidCast(claims, read.outcomes)
          : null;
      const owed = unpaid && (await castAsked(campaign, unpaid, linesOf(context, turn, unpaid.casterId), castListed(context, unpaid.casterId).names)) ? unpaid : null;
      if (owed) {
        castNudged = true;
        holdBack({ quotes: [owed.quote], ruledFor: calledAs([owed.casterId]), deed: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        const owedMech = spellMechanicsFor({ spell: owed.spell, userIds: spellAuthorsFor(campaign) })?.mech ?? null;
        const owedTool = castToolHint(owedMech, castFillsArea(campaign, owed.spell, owedMech));
        const owedRing = storerHolding(context.sheetsById.get(owed.casterId)?.equipment ?? [], owed.spell);
        turn.conversation.push({ role: "user", content: unpaidCastPrompt(owed, owedRing ? storedCastHint(owedRing, owed.spell, owedTool) : owedTool) });
        saveDmTurn(turn);
        continue;
      }
      // A druid told in a beast's shape with no Wild Shape made is still on
      // two feet to every rule (form-told-logic.ts): held back once, to make
      // the change or tell the scene without it.
      const unmade = !finalCall && toolsLeft && !formNudged && narration && turn.narrationParts[turn.narrationParts.length - 1] === narration ? formUnmade(campaign, turnCalls(turn.conversation, toolCalls), narration) : null;
      if (unmade) {
        formNudged = true;
        holdBack({ quotes: [unmade.quote], ruledFor: calledAs([unmade.id]), deed: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: formToldPrompt(unmade, unmade.left) });
        saveDmTurn(turn);
        continue;
      }
      // A check a player asked for by name ("Can I make a Stealth check?",
      // "my wolf's Perception") that nothing this turn rolled has not been
      // made: the reply told what the wolf noticed and moved the party on,
      // with no dice (issue 1219). Held back, and the model is sent once to
      // roll it and narrate from the result.
      const checksOwed = checksUnrolled(toolCalls);
      if (checksOwed.length) {
        askedCheckNudged = true;
        holdBack({ ruledFor: calledAs(checksOwed.map((check) => check.characterId)), deed: true });
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: askedCheckPrompt(checksOwed) });
        saveDmTurn(turn);
        continue;
      }
      // A thing or money the reply moved with no tool behind it has not moved
      // either: the pack still holds the ration the story gave away, and the
      // ledger pressed into a hero's hands is on no sheet (issue 1097). What a
      // player's own words declared the engine carries out itself once the
      // turn is told (settleItemClaims below), with no call spent here; for
      // the rest the prose is held back and the model is sent once to its
      // tools, or to say that nothing changed hands. A gain or a payment is
      // looked at once more first (standingClaims): a lantern only held out
      // sends nobody back.
      const itemsOwed =
        !finalCall && toolsLeft && !itemNudged && narration && turn.narrationParts[turn.narrationParts.length - 1] === narration
          ? await itemsStanding(
              narration,
              openItems(campaign, {
                turn,
                sheets,
                claims: await itemsIn(narration),
                pending: toolCalls.map((toolCall) => ({ name: toolCall.name, args: argsObject(toolCall.rawArguments), result: null })),
                told: narration,
              }).owed,
            )
          : [];
      if (itemsOwed.length) {
        itemNudged = true;
        // Once the things it moved are on the sheets, all of it was true: it
        // stands while they are put there. An amount told that is not the
        // amount that moved is told again.
        const why: Aside = { quotes: itemsOwed.map((claim) => claim.quote), mends: ITEM_TOOLS, from: turn.conversation.length };
        if (tellingStands(itemsOwed)) {
          booking = { narration, why };
        } else {
          holdBack(why);
        }
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: unrecordedItemsPrompt(itemsOwed) });
        saveDmTurn(turn);
        continue;
      }
      // A card played from the Hand as an attack or a cast that no tool
      // resolved has not happened, however the prose tells it. The prose is
      // held back and the model is sent once to the tool the card names;
      // the follow-up narrates from its result (src/lib/dm/intent-logic.ts).
      // The first unanswered card is chased; the correction is one call.
      const card = finalCall || !toolsLeft || intentNudged ? null : cards.find((played) => !intentAnswered(played, turnCalls(turn.conversation, toolCalls)));
      if (card) {
        intentNudged = true;
        if (narration && turn.narrationParts[turn.narrationParts.length - 1] === narration) {
          holdBack({ ruledFor: calledAs(card.characterId ? [card.characterId] : [], [card.name]), deed: true });
        }
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({
          role: "user",
          content: intentCorrection(card.intent, card.characterId, card.name, card.resolution),
        });
        saveDmTurn(turn);
        continue;
      }
      // The prose held to the NPC state record (src/lib/dm/npc-state-guard.ts):
      // a body changed on screen with no npc_state, or a line the record
      // makes impossible, sends the narrator back once. A change alone keeps
      // the narration and asks for the calls; a clash withdraws this reply's
      // narration to be told again. A read that fails lets it all stand.
      const stateRead =
        !finalCall && !stateNudged && turn.narrationParts.length > 0
          ? await readStateGuard(campaign, turn, sheets.map((sheet) => sheet.name), turn.narrationParts.join("\n\n"), turnCalls(turn.conversation, toolCalls))
          : null;
      // With no tools left, only a clash is sent: its retelling needs none,
      // and the npc_state calls a change asks for could not be made.
      const stateOwed = stateRead && !toolsLeft ? { ...stateRead, unrecorded: [] } : stateRead;
      if (stateOwed && (stateOwed.clashes.length || stateOwed.unrecorded.length)) {
        stateNudged = true;
        if (stateOwed.clashes.length && narration && turn.narrationParts[turn.narrationParts.length - 1] === narration) {
          holdBack({ quotes: stateOwed.clashes.map((clash) => clash.quote), rests: true });
        }
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          ...(toolCalls.length ? { tool_calls: echoedToolCalls } : {}),
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: stateGuardPrompt(stateOwed) });
        saveDmTurn(turn);
        continue;
      }
      // A spotlight or a question with no narration yet gets one
      // forced-narration call so the turn never lands empty. That covers a
      // question put during a fight (no spotlight is set there, the
      // initiative order owns the floor) and one naming no player's
      // character (nobody was handed the floor), which used to close the
      // turn on the empty-turn line. A reply of other calls that need no
      // follow-up (complete_beat, generate_image, a tool that does not
      // exist) and no prose ended the same way, and is narrated the same way.
      if ((spotlightSet || toolCalls.length > 0) && !turn.narrationParts.length && !finalCall) {
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(!spotlightSet && fightOwnsFloor(campaignId), true);
        // Saved before the call that narrates it, as the branches above are:
        // the calls already ran, and a restart during that call must leave a
        // turn whose Retry sees them, not one that runs them again.
        saveDmTurn(turn);
        continue;
      }
      // The turn ends on this reply, but its calls already ran (a whisper
      // sent, an event recorded, a note left) and the closing steps below
      // still wait on the model: the whisper backstop, the guard's reads, the
      // turn ended in words. Recorded now, a restart or a stall there leaves
      // a turn whose Retry is shown what was done rather than asking for it
      // again. The reply's words stay out: they are the narration the turn
      // closes on, which a retry writes afresh (rewindHaltedCall).
      if (toolCalls.length) {
        turn.conversation.push({ role: "assistant", ...carried, content: "", tool_calls: echoedToolCalls });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        saveDmTurn(turn);
      }
      break;
    }
    if (finalCall) {
      saveDmTurn(turn);
      break;
    }
    // Text beside a roll or an attack is withheld now, before the dice: a
    // request_roll or pc_attack can park for a player's physical roll and
    // leave the draft up for long, so the roll card stands alone meanwhile.
    // What this reply streamed is kept beside it: prose a call's result takes
    // back below (withdraw) leaves the draft the same way.
    const streamed = { text: shown, from: shownFrom };
    settleDraft();
    // This reply's prose, kept above, is held back after all, and the draft
    // is sent what stands without it. Whether it did so says a result must
    // tell the model the table saw none of it.
    const withdraw = (why: Aside = {}): boolean => {
      if (!narration || turn.narrationParts[turn.narrationParts.length - 1] !== narration) {
        return false;
      }
      holdBack(why);
      resetDraftIfWithheld(campaignId, turn, streamed.text, streamed.from);
      return true;
    };

    setDmStatus(campaignId, "rolling");

    // Echo the assistant turn (with its tool calls) then answer each call
    // with a tool result carrying the real dice outcome.
    turn.conversation.push({
      role: "assistant",
      ...carried,
      content: visibleText || "",
      tool_calls: echoedToolCalls,
    });

    // The calls resolve in the order the model sent them: a Rage, a Bless or
    // a Hunter's Mark called before the attack in the same reply is on the
    // sheet when the attack reads it. An error goes back with the kind its
    // handler stated (src/lib/dm/tool-errors.ts).
    // A pc_attack or roll for a physical-dice player parks instead: its
    // result arrives when the turn resumes with the adjudicated roll.
    const inputInFight = !spotlightSet && fightOwnsFloor(campaignId);
    // What a look-up, an ask or a piece of bookkeeping already answered above;
    // null for a call the engine carries out here. A question beside such a
    // call is told, like one sent alone, when the table has read nothing yet,
    // whether the call runs now or waits behind somebody's dice. Not on a turn
    // that answers a player's whisper, which may owe the table no telling.
    const answeredAbove = (toolCall: { id?: string; name: string }) =>
      ranAbove(toolCall, inputInFight, turn.narrationParts.length || turn.playerWhisperIds.length ? false : "after");
    let parkedAny = false;
    // A list partly refused is credited with its done entries alone.
    const credited = new Map<(typeof toolCalls)[number], (typeof toolCalls)[number]>();
    // A card whose use_item did not pay for its cast runs no spell's tool after it.
    const castStopped = new Map<string, ToolResult>();
    // A thing or coin sent beside the roll that decides it waits for the
    // result (issue 1165, item-claims-logic.ts): read under the names the
    // engine reads, so a retired name is held too. A coin move beside a
    // purchase for the same character is refused (issue 1317).
    const replyCalls = toolCalls.map((toolCall) => {
      const merged = mergedCallText(toolCall.name, toolCall.rawArguments);
      return { name: merged.name, args: argsObject(merged.rawArguments) };
    });
    const sellerSaid = (id: string) => turnLines(context, turn).filter((line) => line.name === context.sheetsById.get(id)?.name).map((line) => line.content).join("\n");
    const handOffsHeld = new Map([...salesInPieces(campaign, replyCalls, turnCalls(turn.conversation, []), sellerSaid), ...coinBesidePurchases(replyCalls)]);
    const handOffsBesideRoll = handOffsBesideRolls(replyCalls, whoIs);
    // What waits for rolls of this reply is carried out by the server once
    // those have all come back a success, in the order sent, and refused as it
    // was when one did not (roll-order-logic.ts rollPassed): no call of the
    // model is spent on sending it again.
    const deciders = new Set([...handOffsBesideRoll.values(), ...heldAfterRoll.values()].flatMap((held) => held.rolls));
    const decided = new Map<number, ToolResult>();
    const waitingOnRolls: Array<{ at: number; toolCall: (typeof toolCalls)[number]; held: WaitingCall }> = [];
    const runWaitingCall = async (toolCall: (typeof toolCalls)[number]): Promise<ToolResult> => {
      switch (toolCall.name) {
        case "move_party":
        case "update_location":
          return runLocationCall(toolCall);
        case "record_event":
          return runEventCall(toolCall);
        case "set_npc":
          return runSetNpcCall(toolCall);
        case "npc_state":
          return runNpcStateCall(toolCall);
        case "complete_beat":
          return runBeatCall(toolCall);
        default:
          return offersTool(catalogue, toolCall.name) ? await answerModelCall(context, turn, toolCall) : { error: `The engine has no action called "${toolCall.name}".`, retry: true };
      }
    };
    // The first call of this reply that waits on a player's own dice out of
    // a fight (audit 2026-12-06 E4): XP and a quest written as done stood on
    // screen while the die was still in the player's hand. What a roll's
    // result can turn down (roll-order-logic.ts) waits behind it, as behind
    // a check sent before it; a fight's open cards keep their own handling.
    let waitsOnDice: number | null = null;
    let ranCalls = toolCalls.length;
    for (const [at, toolCall] of toolCalls.entries()) {
      // Someone watching for Portent may answer this roll before it is made:
      // this call and those after it wait, in order (src/lib/dm/foresight.ts).
      // The calls already resolved above and those no table offers are answered
      // now, since nothing on resume can.
      const later = toolCalls.slice(at);
      const leftBefore = turnLeft(campaignId);
      const heldBack = later.filter((call) => offersTool(catalogue, call.name) && answeredAbove(call) === null);
      if (heldBack[0] === toolCall && parkForWatch(context.campaign, turn, heldBack)) {
        for (const call of later) {
          if (!heldBack.includes(call)) {
            const answer = answeredAbove(call) ?? { error: `The engine has no action called "${call.name}".`, retry: true };
            turn.conversation.push({ role: "tool", ...(call.id ? { tool_call_id: call.id } : {}), content: JSON.stringify(answer) });
          }
        }
        parkedAny = true;
        ranCalls = at;
        break;
      }
      const holder = turnHolder(campaignId);
      const cardKey = directCardKey(toolCall.id);
      const waitsOnRoll = handOffsBesideRoll.get(at) ?? heldAfterRoll.get(toolCall);
      if (waitsOnRoll && !(cardKey && castStopped.get(cardKey))) {
        waitingOnRolls.push({ at, toolCall, held: waitsOnRoll });
        continue;
      }
      const above = answeredAbove(toolCall);
      const outcome: ToolResult =
        (cardKey ? castStopped.get(cardKey) : null) ??
        handOffsHeld.get(at) ??
        above ??
        (waitsOnDice !== null && waitsForRoll(offeredAs(toolCall.name)) && rollDecides(replyCalls[waitsOnDice], replyCalls[at], whoIs) ? heldForRoll(offeredAs(toolCall.name), offeredAs(toolCalls[waitsOnDice].name)) : null) ??
        (movesInOrder.has(toolCall)
          ? runLocationCall(toolCall)
          : offersTool(catalogue, toolCall.name)
            ? await answerModelCall(context, turn, toolCall)
            : { error: `The engine has no action called "${toolCall.name}".`, retry: true });
      if (cardKey) {
        const stop = drawStopsCast(toolCall.name, outcome);
        if (stop) castStopped.set(cardKey, stop);
      }
      // A combatant who left the fight during the call takes no turn with them.
      // The prepared events it brought on (fight-events.ts) ride back in its
      // result, so the model narrates them in this very reply.
      const happened = settleTurn(context.campaign, holder);
      // A fight that opened with initiative cards out answers now and the
      // turn waits for the cards, as for a request_roll's.
      if (CARDS_OUT.has(outcome)) {
        parkedAny = true;
      }
      // The call stopped for a watcher at its first d20 (held-call.ts): the
      // calls after it wait behind the stop, as a stop made before the call
      // holds them above.
      if (typeof outcome[WATCH_HELD] === "string") {
        const behind = later.slice(1);
        const held = behind.filter((call) => offersTool(catalogue, call.name) && answeredAbove(call) === null);
        holdBehindStop(outcome[WATCH_HELD] as string, held);
        for (const call of behind) {
          if (!held.includes(call)) {
            const answer = answeredAbove(call) ?? { error: `The engine has no action called "${call.name}".`, retry: true };
            turn.conversation.push({ role: "tool", ...(call.id ? { tool_call_id: call.id } : {}), content: JSON.stringify(answer) });
          }
        }
        parkedAny = true;
        ranCalls = at;
        break;
      }
      if (!outcome[PARKED] && deciders.has(at)) {
        decided.set(at, outcome);
      }
      if (outcome[PARKED]) {
        parkedAny = true;
        if (!getActiveEncounter(campaignId)) {
          waitsOnDice ??= at;
        }
        // The parts of a pc_attack that needed no roll are answered now;
        // each roll takes its part's place when the turn resumes.
        if (Array.isArray(outcome.attacks)) {
          turn.conversation.push({
            role: "tool",
            ...(toolCall.id ? { tool_call_id: toolCall.id } : {}),
            content: JSON.stringify({ attacks: outcome.attacks }),
          });
        }
        continue;
      }
      if (!("error" in outcome)) {
        const done = doneParts(toolCall.name, toolCall.rawArguments, outcome);
        const call = done === toolCall.rawArguments ? toolCall : { ...toolCall, rawArguments: done };
        credited.set(toolCall, call);
        accepted.add(call);
      } else {
        refused.add(toolCall);
      }
      // Prose beside a call that was refused, or whose result it could not
      // know, was already the table's story (audit 2026-12-06 A1): held back
      // as the text beside a roll is, with the result saying so, and told
      // again by the follow-up this reply's calls send the turn to anyway.
      // Only for a call the engine was asked to carry out here: a look into
      // the story that finds nothing, or bookkeeping answered above, takes no
      // prose back, as it never did when it ended the turn (issue 68's
      // passage beside recall_story stays on screen through the turn's tail).
      // (A move kept for its place in the order is bookkeeping still.)
      // Of a telling beside a rest, a journey or hours passing nothing is
      // kept: all of it rests on the result. Beside a purchase or dice, what
      // it says of whom the call was for is not.
      const unseen =
        ((above === null && !movesInOrder.has(toolCall) && "error" in outcome) || TOLD_FROM_RESULT.has(offeredAs(toolCall.name))) &&
        withdraw(
          TOLD_FROM_RESULT.has(offeredAs(toolCall.name)) && offeredAs(toolCall.name) !== "purchase"
            ? { premised: true }
            : { beside: true, ruledFor: resolvesOutcome(toolCall) || offeredAs(toolCall.name) === "purchase" ? ruledBy([toolCall]) : [] },
        );
      const told =
        narration && (UNSEEN_CHECKS.has(toolCall.name) || rollingBeatCall(toolCall)) && !("error" in outcome)
          ? { ...outcome, table: UNSEEN_CHECK_NOTE }
          : unseen
            ? { ...outcome, table: UNSEEN_REPLY_NOTE }
            : outcome;
      const left = "error" in outcome ? null : leftAfter(leftBefore, turnLeft(campaignId));
      // A fight this call opened, with cards already on the table: whose
      // counts now (direct-card-logic.ts cardsAtFightStart).
      const fightOpened = offeredAs(toolCall.name) === "start_encounter" && !("error" in outcome) ? getActiveEncounter(campaignId) : null;
      // Whose turn it is, not who the pointer rests on: with enemies due
      // before the first hero, no hero's card counts yet (turn-owner.ts).
      const opening = fightOpened ? turnOwner(fightOpened) : null;
      const queued = opening ? cardsAtFightStart(cards, opening.enemies.length ? { kind: "enemy", name: ENEMY_TURN_NAME } : opening.next) : null;
      turn.conversation.push({
        role: "tool",
        ...(toolCall.id ? { tool_call_id: toolCall.id } : {}),
        content: JSON.stringify({ ...told, ...(left ? { leftThisTurn: left } : {}), ...(queued ? { cards: queued } : {}), ...(happened.length ? { fightEvents: firedEventsNote(happened) } : {}) }),
      });
    }

    // The calls that waited on rolls of this reply: carried out now when every
    // roll that decides them came back a success, answered "nothing changed" otherwise.
    // A roll parked for a player's dice, or a stop for a watcher, is no result.
    const heldByDice = parkedAny;
    for (const waiting of waitingOnRolls) {
      const rollsPassed = !heldByDice && waiting.held.rolls.every((at) => rollPassed(decided.get(at)));
      const outcome: ToolResult = rollsPassed ? (handOffsHeld.get(waiting.at) ?? (await runWaitingCall(waiting.toolCall))) : waiting.held.answer;
      if (outcome[PARKED]) {
        parkedAny = true;
        continue;
      }
      if (!("error" in outcome)) {
        refused.delete(waiting.toolCall);
        accepted.add(waiting.toolCall);
      } else {
        refused.add(waiting.toolCall);
      }
      turn.conversation.push({ role: "tool", ...(waiting.toolCall.id ? { tool_call_id: waiting.toolCall.id } : {}), content: JSON.stringify(outcome) });
    }
    // The NPC, item, objective and combat tools ran after the beat check:
    // their waypoints tick now, for the next reply's checklist, and before
    // a park so a resumed turn does not lose them.
    const ran = toolCalls.slice(0, ranCalls).map((call) => credited.get(call) ?? call);
    await tickWaypointsFromCalls(campaignId, ran, { enemyNames: foesBefore, accepted, refused });
    settleEarlyTicks(campaignId, beatBefore, ran, { enemyNames: foesBefore, accepted, refused });

    if (booked && booksOnly) {
      const after = [booked.after, goesOnFrom(`${booked.narration}\n\n${booked.after ?? ""}`, told, numbersIn(turn.conversation.flatMap((message) => (message.role === "tool" && typeof message.content === "string" ? [message.content] : []))))].filter(Boolean).join("\n\n");
      // Every call was carried out and nothing else came of them: no dice, no
      // fight, nobody's card. The telling that stands is the turn's.
      if (!refused.size && !parkedAny && turn.rollIds.length === rolledBefore && Boolean(getActiveEncounter(campaignId)) === inEncounter) {
        if (after) {
          turn.narrationParts.push(after);
          if (read) {
            partReads.set(after, read);
          }
        }
        saveDmTurn(turn);
        break;
      }
      const answers = turn.conversation.slice(-toolCalls.length).map((message) => (message.role === "tool" && typeof message.content === "string" ? argsObject(message.content) : {}));
      if (!parkedAny && turn.callIndex < MAX_MODEL_CALLS - 1 && answers.every((answer) => typeof answer.error !== "string" || answer.retry === true)) {
        // A slip in the call itself is sent again, and the telling waits for it.
        booking = { ...booked, ...(after ? { after } : {}) };
      } else {
        // Turned down, or with a result of its own: told again from that.
        retractStanding(booked);
        const last = turn.conversation[turn.conversation.length - 1];
        if (last?.role === "tool" && typeof last.content === "string") {
          last.content = JSON.stringify({ ...argsObject(last.content), table: UNSEEN_TELLING_NOTE });
        }
      }
    }

    if (parkedAny) {
      // Park: the queue job ends here. Submissions resume the turn.
      turn.status = "awaiting_rolls";
      saveDmTurn(turn);
      setDmStatus(campaignId, "awaiting_rolls");
      return;
    }

    // The prose this reply kept beside its calls is held to the same two
    // checks (audit 2026-12-06 A2). It is held back, and the send to the dice
    // goes after the tool results, into the follow-up those calls make
    // anyway: no model call is added. Each is sent only while the call it
    // rides still has tools to roll it with (checksUnrolled; the deed was
    // read for only then, readReply attempts).
    const deedOwed = getActiveEncounter(campaignId) ? null : deedUnrolled();
    // This reply's calls are in the conversation by now, each with its answer.
    const asksOwed = deedOwed ? [] : checksUnrolled([]);
    // And an arrival the prose told beside calls that moved nobody (issue
    // 1315): a fight one of them started owns the scene instead.
    const arrivalOwed = deedOwed || asksOwed.length || getActiveEncounter(campaignId) ? null : arrivalUnmoved();
    // And a rest or hours told beside calls that passed no time.
    const timeOwed = deedOwed || asksOwed.length || arrivalOwed || getActiveEncounter(campaignId) ? null : timeUntold();
    const shortOwed = deedOwed || asksOwed.length || arrivalOwed || timeOwed || getActiveEncounter(campaignId) ? null : timeShort();
    if (deedOwed || asksOwed.length) {
      if (deedOwed) {
        attemptNudged = true;
      } else {
        askedCheckNudged = true;
      }
      withdraw(deedOwed ? { quotes: [deedOwed.quote], ruledFor: calledAs([], [deedOwed.name]), deed: true } : { ruledFor: calledAs(asksOwed.map((check) => check.characterId)), deed: true });
      turn.conversation.push({ role: "user", content: deedOwed ? uncheckedAttemptPrompt(deedOwed) : askedCheckPrompt(asksOwed) });
    } else if (arrivalOwed && here) {
      arrivalNudged = true;
      withdraw({ quotes: [arrivalOwed.quote], rests: true, mends: ["move_party"] });
      turn.conversation.push({ role: "user", content: unmovedArrivalPrompt(arrivalOwed, here, placeAcrossRealms(campaignId, arrivalOwed.place)) });
    } else if (timeOwed) {
      clockNudged = true;
      withdraw({ quotes: [timeOwed.quote], rests: true });
      turn.conversation.push({ role: "user", content: untoldTimePrompt(timeOwed) });
    } else if (shortOwed) {
      hoursNudged = true;
      withdraw({ quotes: [shortOwed.quote], rests: true });
      turn.conversation.push({ role: "user", content: timeShortPrompt(shortOwed) });
    } else if (keptProse()) {
      const last = turn.conversation[turn.conversation.length - 1];
      const result = last?.role === "tool" && typeof last.content === "string" ? argsObject(last.content) : null;
      if (last && result && !result.table) {
        last.content = JSON.stringify({ ...result, alreadyTold: SEEN_REPLY_NOTE });
      }
    }

    saveDmTurn(turn);
    setDmStatus(campaignId, "narrating");
  }
  settleDraft();

  // An agent program that asked its question first and then told only the
  // line it ends on thought the scene out and left it there
  // (turn-player-tools.ts closingLineOnly). That line is held back and the
  // whole passage asked for once, outside the call budget: the question is
  // often the turn's last call but one. Should nothing better come, the line
  // stands after all, as every held reply does (`kept` below). It is not set
  // aside to be put back (`premised`): it ends the passage asked for, and
  // could be told in front of it as well.
  // A turn with a secret in it is left as it is: asked for "the whole passage",
  // the narrator would tell the table what was whispered.
  const closingLine =
    !failed &&
    campaign.settings.textProvider === "harness" &&
    turn.narrationParts.length === 1 &&
    !turn.playerWhisperIds.length &&
    closingLineOnly(turn.narrationParts[0]) &&
    askedBeforeTelling(turn.conversation) &&
    !calledToolNames(turn.conversation).includes("send_whisper")
      ? turn.narrationParts[0]
      : "";
  if (closingLine) {
    console.warn(`[dm-turn] turn ${turn.id}: a question and its closing line, with no scene before it; asking once for the whole passage.`);
    holdBack({ premised: true });
    resetDraftIfWithheld(campaignId, turn, closingLine, 0);
  }

  // A turn that would end with nothing told is asked once more for its
  // narration, with its tools closed. That was done only for a last call
  // that leaked a tool call, repeated an earlier passage or came back empty;
  // a last reply that held words and no story (a note to itself on the final
  // call, a hand-written roll marker, a bracketed call nothing could run)
  // ended the turn on "The GM had no answer to that", and did so after a
  // fight had opened and its checks were rolled (issues 1105 and 1108).
  // A private exchange (whispers only) is allowed to end without narration
  // (finalize() writes nothing to the table for it), so a reply with no
  // story there gets no call asking for some.
  if (
    !failed &&
    !turn.narrationParts.length &&
    (closingLine || finalCallLeaked || finalRepeated || !turn.playerWhisperIds.length)
  ) {
    if (!closingLine && !finalCallLeaked && !finalRepeated && !lastReplyEmpty) {
      // Named in the log: turns that ran pass_time or take_rest reached the
      // table as "The GM had no answer" with nothing to say why (fork PR 1019).
      console.warn(`[dm-turn] turn ${turn.id}: the loop ended after ${turn.callIndex} call(s) with words and no narration; asking once more for the narration.`);
    }
    const stopped = await narrateAfterToolLeak(
      context,
      turn,
      finalRepeated,
      // The line itself, which the note speaks of: a reply that ends a turn is
      // not in the turn's conversation.
      closingLine ? [{ role: "assistant", content: closingLine }] : [],
      closingLine ? CLOSING_LINE_NOTE : "",
    );
    // A second telling that went wrong costs the table nothing it had: the
    // held closing line stands (`kept` below), and the turn is not stopped.
    failed = closingLine ? "" : stopped;
  }
  // Still nothing: the reply a correction held back is the turn's story,
  // unless it was an earlier passage again, which the table never reads twice
  // (narrateAfterToolLeak).
  const kept = withheld as { narration: string; read: PartRead | null } | null;
  if (!failed && !turn.narrationParts.length && kept && !repeatsEarlierNarration(kept.narration, earlierNarrations())) {
    console.warn(`[dm-turn] turn ${turn.id}: nothing was told after the correction; the narration it held back stands.`);
    turn.narrationParts.push(kept.narration);
    if (kept.read) {
      partReads.set(kept.narration, kept.read);
    }
    // And the question it asked is asked after all, unless the turn has
    // asked another since.
    const again = unasked as { floor: Floor; beside: string } | null;
    if (again && again.beside === kept.narration && !spotlightSet && !fightOwnsFloor(campaignId)) {
      putFloor(again.floor);
      spotlightSet = true;
    }
    saveDmTurn(turn);
  }
  if (!failed && answeredFrom !== null && turn.narrationParts.length > answeredFrom) {
    const answer = turn.narrationParts.splice(answeredFrom);
    turn.narrationParts.unshift(...answer);
    for (const draft of setAside) {
      draft.at = draft.at >= answeredFrom ? draft.at - answeredFrom : draft.at + answer.length;
    }
    saveDmTurn(turn);
  }
  // What the drafts this turn took back still hold that the narration which
  // stands does not tell, put back where each stood (draft-keep-logic.ts).
  // Before the outcome check below, which reads all of it.
  if (!failed && turn.narrationParts.length && setAside.length) {
    for (const draft of setAside) {
      const after = turnCalls(turn.conversation.slice(draft.from ?? 0), []).filter((made) => made.result !== null);
      const ran = (made: (typeof after)[number]) => typeof made.result?.error !== "string";
      draft.mended = draft.mends?.includes(ANY_CALL) ? after.length > 0 && after.every(ran) : after.some((made) => draft.mends?.includes(made.name) && ran(made));
    }
    const results = turn.conversation.flatMap((message) => (message.role === "tool" && typeof message.content === "string" ? [message.content] : []));
    const whole = withKeptDrafts(turn.narrationParts, setAside, numbersIn(results));
    if (whole) {
      console.warn(`[dm-turn] turn ${turn.id}: put back ${whole.length - turn.narrationParts.length} passage(s) of the ${setAside.length} draft(s) the turn took back, which the narration that stands did not tell again`);
      turn.narrationParts = whole;
      saveDmTurn(turn);
    }
  }
  // A card no call carried out, the correction included, did not happen: it
  // goes back to its player, and the guard keeps the story from telling it
  // (issue 570).
  const callsMade = turnCalls(turn.conversation, []);
  const unresolved = failed ? [] : unresolvedCards(cardsToSettle(context, turn), callsMade);
  // A spell an item paid for and no tool cast did not happen, whether the card goes
  // back or the rules refused it: what the item spent comes back (item-use.ts).
  if (!failed) {
    for (const { intent, characterId } of cardsToSettle(context, turn)) {
      if (characterId && isStoredCast(intent)) {
        takeBackItemCast(campaign, characterId, intent.spell ?? "");
      }
    }
  }
  let spoken: SpokenLine[] = [];
  if (!failed) {
    await ensureWhisperReplies(context, turn);
    // Sustained English at a German, French or Spanish table is put into
    // the table's language once, with no tools (mostlyEnglishNarration
    // flags nothing at another table).
    const draftLanguageCheck = turn.narrationParts.join("\n\n");
    const tableLanguage = campaign.gameSettings.tableLanguage;
    if (mostlyEnglishNarration(draftLanguageCheck, tableLanguage)) {
      const languageName = TABLE_LANGUAGE_NAMES[tableLanguage].english;
      const languageRetry = await requestDmMessage(campaign.settings, [
        { role: "system", content: withLanguage(`Translate the supplied narration into natural ${languageName} without adding or removing facts or actions. Keep original character and place names. Return only translated narration.`, tableLanguage) },
        { role: "user", content: draftLanguageCheck },
      ], { tools: [], toolChoice: "none", thinking: false, timeoutMs: 20000, meta: { task: "narration_language_retry", turnId: turn.id } }).catch(() => null);
      assertJobLive();
      const translated = languageRetry?.error ? "" : stripToolText(stripReasoningArtifacts(extractStoryText(languageRetry?.message?.content))).trim();
      // A translation that failed or came back English leaves the English
      // standing: the story in the wrong language reads better than none
      // (the maintainer's ruling, 2026-12-08).
      // So does one that let a line's brackets go, and with them the words
      // only some of the heroes follow (spoken-words.ts).
      if (translated && !mostlyEnglishNarration(translated, tableLanguage) && !lostBrackets(campaign.id, draftLanguageCheck, translated, true)) {
        turn.narrationParts = [translated];
      } else {
        console.warn(`[dm-turn] turn ${turn.id}: the language retry gave nothing to show; the narration stays in English, shown as written.`);
      }
    }
    // Last stop before the narration is persisted: cross-check the prose
    // against the outcomes this turn's tools actually resolved and against
    // the encounter as it now stands, and spend the one call held in
    // reserve for it (outside MAX_MODEL_CALLS) on a rewrite when they
    // disagree. Its reads also say who speaks the narration's lines.
    const guarded = await enforceEngineBoundary(campaign, turn, sheets, partReads, proseOnlyTools(turn.id), unresolved.map(returnedCardNote), castSlotlessFor(context, turn), ritualReadingHint(context, turn));
    spoken = guarded.spoken;
    // What the guard did goes with the turn to its narrator quality row
    // (issue #460), written when finalize() saves it as done.
    turn.guard = guarded.guard;
    // A line the story gave a player's character that no player wrote this
    // turn is cut, read off the speakers the guard's reads already named
    // (play-test 2026-12-19, src/lib/dm/pc-speech-logic.ts).
    const began = Date.parse(turn.createdAt);
    const playerWords = playerLinesSinceDm(campaign.id)
      .filter((line) => Date.parse(line.createdAt) <= began)
      .map((line) => line.content);
    // Words written in English at a table of another language share none
    // with the story told in that language: nothing is compared, nothing cut.
    const unsaid = writtenInEnglish(playerWords, stopWordsFor(tableLanguage), stopWordsFor("english"))
      ? []
      : unsaidPlayerLines(
          spoken,
          // A companion is never a player's to voice, commanded or not: in solo
          // play the player commands it, and its answers were cut (r14 play).
          new Set(sheets.filter((sheet) => !sheet.isCompanion && !aiPlaysSheet(campaign, sheet)).map((sheet) => sheet.id)),
          playerWords,
          tableLanguage === "english" ? new Set([...stopWordsFor(tableLanguage), ...ENGLISH_LIGHT_WORDS]) : stopWordsFor(tableLanguage),
          // Held to its own character's player, not to the table
          // (pc-speech-logic.ts).
          (characterId) => playerLinesSinceDm(campaign.id).filter((line) => line.characterId === characterId && Date.parse(line.createdAt) <= began).map((line) => line.content),
        );
    // Only where the prose itself makes the line theirs: the reader's
    // speaker alone gave a companion's answers to the player's character.
    // Each line is cut from its own span of the passage, and the passage is
    // read again for the next.
    const cutLines: SpokenLine[] = [];
    const unsaidLines = new Set(unsaid.map((entry) => entry.line));
    const voiced = turn.narrationParts
      .map((part) => {
        let text = part;
        for (const entry of unsaid) {
          const name = entry.speaker.name.trim();
          const found = pcLineCuts(text, entry.line, [name, name.split(/\s+/)[0], ...(entry.speaker.aliases ?? [])].filter(Boolean), unsaidLines);
          if (found) {
            const span = text.slice(found.from, found.to);
            cutLines.push(entry, ...(found.pieces.length ? [] : unsaid.filter((other) => other !== entry && span.includes(other.line))));
            text = `${text.slice(0, found.from)}${found.pieces.length ? withoutSentences(span, found.pieces) : ""}${text.slice(found.to)}`
              .replace(/[ \t]{2,}/g, " ")
              .replace(/[ \t]+\n/g, "\n")
              .replace(/\n{3,}/g, "\n\n")
              .trim();
          }
        }
        // What the passage was read as moving covers what is left of it,
        // less a claim quoted from the cut line: read again at the turn's end
        // as a passage no read covered, each cut cost one more reader call.
        const read = text && text !== part ? partItems.get(part) : undefined;
        if (read) {
          const left = textKey(text);
          partItems.set(text, read.then((claims) => claims.filter((claim) => left.includes(textKey(claim.quote)))));
        }
        return text;
      })
      .filter(Boolean);
    if (cutLines.length && voiced.length) {
      turn.narrationParts = voiced;
      spoken = spoken.filter((entry) => !cutLines.includes(entry));
      console.warn(`[dm-turn] turn ${turn.id}: cut ${cutLines.length} line(s) the story gave a player's character that no player wrote`);
    }
    // A deed the narration showed that no relationship_beat recorded is
    // noted for the DM (issue 503, src/lib/dm/deed-claims.ts).
    // One the player declared, naming who it touched, the server records
    // first (src/lib/dm/story-moves-settle.ts recordDeclaredDeeds).
    // What it quotes is kept where every seat reads it, so without the words
    // of a line only some of the heroes follow.
    const told = turn.narrationParts.join("\n\n");
    const deeds = withOpenQuotes(campaign.id, told, guarded.deeds);
    recordDeclaredDeeds(campaign, { turn, sheets, deeds });
    noteUnrecordedDeeds(campaign, turn.conversation, deeds);
    // A romantic move or a kindness the story showed and no call recorded:
    // the engine records a declared one, or the GM reads a note next turn
    // (issue 641, src/lib/dm/story-moves-settle.ts).
    settleStoryMoves(campaign, { turn, sheets, claims: [...deeds, ...withOpenQuotes(campaign.id, told, guarded.bonds ?? [])], record: true });
    // A fight the narration that stands ended, or a foe it ran off, with no
    // call left to make it so (issue 1316, src/lib/dm/fight-told.ts): the
    // server makes the call the story made.
    await settleFightTold(campaign, turn, guarded.fight ?? [], (call) => runItemCall(context, turn, call));
    // A rest or hours it still tells after the correction for them: the server
    // makes the call, or leaves the next turn's GM a note (time-told.ts).
    await settleTimeTold(campaign, turn, sheets, [...partReads.values()].flatMap((read) => read.claims), playerWords, (call) => runItemCall(context, turn, call));
    // A fight it started that no call was left to start: a note for the GM's
    // next turn (play-test 2026-12-19, src/lib/dm/fight-told.ts).
    noteUnstartedFight(campaign, turn, guarded.fight ?? []);
    // A post the narration that stands still passes over, which this turn
    // can no longer be asked for: the GM is told next turn whose it was
    // (src/lib/dm/left-out.ts). Out of a fight, where everyone acts at once.
    notePassedOver(campaign, getActiveEncounter(campaignId) ? [] : leftOut(told, turnLines(context, turn), stopWordsFor(tableLanguage), actedFor(callsMade)));
    // And what the engine refused this turn and nothing made good, for the
    // next turn and for a question about it (src/lib/dm/refused-calls.ts).
    const fightNow = getActiveEncounter(campaignId);
    noteRefusedCalls(campaign, callsMade, [...sheets, ...(fightNow ? listEnemies(fightNow.id).map((enemy) => ({ id: enemy.id, name: enemy.displayName })) : [])]);
    // A thing or money the narration that stands moved and no call recorded
    // (issue 1097, src/lib/dm/item-claims.ts): what a player's own words
    // declared is carried out now, through the turn's own rails, and the rest
    // is a note the GM reads next turn.
    const unreadParts = turn.narrationParts.filter((part) => !partItems.has(part));
    const itemClaims = [
      ...(await Promise.all(turn.narrationParts.flatMap((part) => partItems.get(part) ?? []))).flat(),
      ...(unreadParts.length ? await itemsIn(unreadParts.join("\n\n")) : []),
    ];
    const transfers = await settleItemClaims(campaign, {
      turn,
      sheets,
      claims: itemClaims,
      run: (call) => runItemCall(context, turn, call),
      look: (owed) => itemsStanding(turn.narrationParts.join("\n\n"), owed),
      unasked: !itemNudged,
      told: turn.narrationParts.join("\n\n"),
    });
    if (campaign.gameSettings.inventoryApprovals) {
      // If the offer was never made, the player had no chance to accept.
      // Keep neither a success sentence nor its spoken copy on the table.
      // Actual offers and settled transfers have already been excluded
      // from unresolved; do not touch the sheet or unrelated prose.
      const pendingQuotes = transfers.pendingTransfers.map((claim) => claim.quote);
      const unconfirmedQuotes = transfers.unresolved
        .filter((claim) => claim.change === "gains" && claim.copper === undefined && !pendingQuotes.includes(claim.quote))
        .map((claim) => claim.quote);
      const quotes = [...unconfirmedQuotes, ...pendingQuotes];
      const revised = turn.narrationParts.map((part) => withoutSentences(part, quotes));
      if (revised.some((part, i) => part !== turn.narrationParts[i])) {
        // Lines of the table's, in its language from the catalogs.
        const note = tableT(campaign)("An unconfirmed item was not added to the inventory.");
        const waiting = tableT(campaign)("The item still awaits your confirmation.");
        const changed = (candidates: readonly string[]) =>
          turn.narrationParts.some((part) => withoutSentences(part, candidates) !== part);
        turn.narrationParts = [
          ...revised.filter(Boolean),
          ...(changed(unconfirmedQuotes) ? [note] : []),
          ...(changed(pendingQuotes) ? [waiting] : []),
        ];
        spoken = spoken.filter((line) => withoutSentences(line.line, quotes) === line.line);
      }
    }
    // The player's own words ended it ("...then I end my turn"), or their
    // action, bonus action and movement are all spent (turn-spent.ts), and
    // the DM ruled on what they did, but nothing ended it: it ends now. Words
    // that only end the turn leave nothing to rule on (playerOnlyEndsTurn). An
    // announcement written by the narrator cannot take the player's turn.
    const waiting = turnOverFor(campaignId, turn);
    const walker = waiting ? sheets.find((sheet) => sheet.id === waiting) : undefined;
    const bareEnd = Boolean(walker && playerOnlyEndsTurn(campaign, walker));
    if (waiting && walker && (bareEnd || ruledFor(turn.conversation, walker))) {
      const spent = turnAllSpent(campaignId, waiting);
      if (spent || bareEnd || playerEndsTurnInWords(campaign, walker) || (await readTurnEndInWords(campaign, sheets, turn, waiting))) {
        console.warn(`[dm-turn] turn ${turn.id}: ${spent ? "the turn's action, bonus action and movement are spent" : "the player ended the turn in words"} and nothing ended it; it ends after the narration.`);
        resolveTurnFromPlayerWords(turn, waiting, spent ? "spent" : "word");
      }
    }
    // Hit dice a player named in words inside the short rest just taken,
    // which the turn did not spend (rest-tools.ts spendHitDiceInWords).
    if (turn.actor === "ai") {
      for (const row of spendHitDiceInWords(campaign, turn, context.realDiceUserIds)) {
        console.warn(`[dm-turn] turn ${turn.id}: ${row.name}'s player named ${row.diceSpent} hit dice and nothing spent them; spent at the turn's end (${row.hp}).`);
      }
    }
  }
  // A turn the queue gave up on writes nothing if it ever wakes: its notice
  // is already in the transcript (src/lib/dm/turn-halt.ts).
  if (jobAbandoned()) {
    throw new DmJobStopped("the turn was abandoned.");
  }
  // The minutes the turn's moves and its scene took pass now, unless the
  // storyteller set the time itself (scene-time.ts).
  if (!failed && turn.actor === "ai") {
    passSceneTime(campaign, turn, callsMade);
  } else {
    forgetSceneTime(turn.id);
  }
  // A check that failed for the dark and was not sent again is told now
  // (invoke-roll.ts postHeldAutoFails).
  postHeldAutoFails(turn.id);
  finalize(context, turn, failed, spoken);
  if (!failed) {
    // Pay for a quest is counted on it and shared, and a finished quest pays
    // what it owes when whoever promised it is there (quest-reward.ts).
    if (turn.actor === "ai") {
      settleQuestPay(campaign, turn, spoken.map((entry) => entry.speaker.name));
    }
    giveCardsBack(campaignId, unresolved, callsMade);
    setJobStage("closing_chapter");
    await maybeCloseChapter(campaignId, { beatCompleted, beatGated });
    // Not while a chapter just sealed still owes its summary: that summary
    // takes the running one's place, and a compaction started now would
    // write across it (chapter-upkeep.ts).
    if (isStageEnabled(context.campaign.gameSettings.stages, "compaction") && !chapterSummaryOwed(campaignId)) {
      compactHistoryInBackground(campaignId, undefined, Date.now(), { evicted: compactionEvicted(turn.contextTrace) });
    }
    // The world-simulation heartbeat: pure dice, sparks land in the NEXT
    // turn's prompt, so background clocks never trigger model calls. A turn
    // that moved the story restarts the stall clock, and one that ended a
    // fight or settled a beat lets the win land (issue #1330).
    const markAfter = storyMarkFor(campaignId);
    tickWorldState(campaignId, { moved: storyMoved(markBefore, markAfter), peaked: storyPeaked(markBefore, markAfter) });
    // NPC advances (issue 501) count AI turns whether or not world
    // simulation is on, and roll beside the world tick, not inside it.
    tickAdvances(context.campaign, bumpAiTurns(campaignId), turn.narrationParts.join("\n\n"));
  }
}

// The last call goes out with toolChoice "none", yet some servers still
// answer it with a tool call and no text (vLLM serving gpt-oss; Ollama has
// no tool_choice at all), and the turn closed on the empty-turn line. One
// more call with no tools offered asks for the narration. The leaked calls
// never ran and are not echoed, so the history stays well-formed. The same
// call answers a turn whose last reply came back empty after its one retry.
const TOOLS_CLOSED_PROMPT =
  "[System] Tools are closed for this turn: nothing you call now will run. Narrate the moment to the table in prose, from what has already resolved, and do not describe the outcome of anything that did not. If you need something from a player, ask it in the narration.";
// Added when the reply this call stands in for was an earlier passage said
// again (issue 942): told so, the model narrates the new moment.
const TOOLS_CLOSED_REPEAT_NOTE =
  " Your last reply repeated one of your earlier narrations almost word for word: this is a new moment, so answer the players' newest lines, tell only what is new since them, and never repeat an earlier passage.";
// Sent once a turn when a reply was only a plan. It was streamed, so it
// does not claim the players never saw it, and it leaves the table's tone
// to the system prompt. When the next call is the last one its tools are
// closed, so it does not send the model to them.
function planCorrection(toolsClosed: boolean): string {
  return `[System] That reply was a note about what you plan to do, not narration for the table. ${
    toolsClosed
      ? "Tools are closed for this turn: narrate the moment to the players from what has already resolved"
      : "Do it now: call the tools the scene needs, then narrate the moment to the players"
  }, ending on what they decide next. Never describe your own next steps to the table.`;
}

// Sent once a turn when a reply wrote a roll as text and made no call. It
// leaves the choice to the model: a moment that needs no dice is narrated.
export const WRITTEN_ROLL_CORRECTION =
  "[System] That reply wrote a roll as text, which rolls nothing and was deleted. If the moment needs dice, call request_roll (or the check tool that fits) now and narrate from its result; if it needs none, narrate it.";

async function narrateAfterToolLeak(context: TurnContext, turn: DmTurn, repeated = false, asked: ChatMessage[] = [], note = "") {
  const { campaign, sheets } = context;
  const campaignId = campaign.id;
  let filter = createStreamingArtifactFilter();
  const closers = createOrphanCloserFilter();
  let shown = "";
  const shownFrom = turn.narrationParts.length;
  const stream = draftStreamer(campaign, turn);
  const batcher = createDeltaBatcher((text) => {
    shown += stream.push(text);
  });
  // What this call and a first one before it (`asked`) added to the turn's
  // conversation. It joins it once a narration came of it, so the guard's
  // rewrite goes on from what the narrator read; a turn left to a retry,
  // whose tools are open again, never holds it.
  asked = [...asked, { role: "user", content: withLanguage(`${TOOLS_CLOSED_PROMPT}${repeated ? TOOLS_CLOSED_REPEAT_NOTE : ""}${note}`, campaign.gameSettings.tableLanguage) }];
  const ask = (tools: unknown[]) =>
    requestDmMessage(campaign.settings, [...turn.conversation, ...asked], {
      tools,
      toolChoice: "none",
      harness: { campaignId, turn: true, conversation: turn.conversation },
      thinking: false,
      ...turnCallOptions(campaign, turn, "tools_closed_rescue"),
      onDelta: (text) => {
        const visible = closers.push(filter.push(text));
        if (visible) {
          batcher.push(visible);
        }
      },
    });
  // The turn's tools stay in the prompt (proseOnlyTools). A model that
  // calls one anyway with nothing said is asked once more with none, whether
  // the server read the call or passed it on as text (issue 1581).
  let tools = proseOnlyTools(turn.id);
  let rescue = await ask(tools);
  const calledInstead = ({ message }: typeof rescue) =>
    (extractToolCalls(message?.tool_calls).length > 0 || salvageXmlToolCalls(extractReplyText(message?.content)).calls.length > 0) &&
    !stripToolText(extractStoryText(message?.content)).trim();
  if (tools.length && !rescue.error && calledInstead(rescue)) {
    noteTurnCall(turn, "tools_closed_rescue", tools, rescue);
    turn.callIndex += 1;
    tools = [];
    // A filter that met a call shows nothing after it.
    filter = createStreamingArtifactFilter();
    rescue = await ask(tools);
  }
  const { message, error } = rescue;
  batcher.push(closers.push(filter.flush()) + closers.flush());
  batcher.flush();
  stream.end();
  noteTurnCall(turn, "tools_closed_rescue", tools, rescue);
  turn.callIndex += 1;
  if (rescue.toolsClosedRetried) {
    asked.push({ role: "user", content: TOOLS_CLOSED_NOTE });
  }
  if (rescue.decidedNow) {
    asked.push({ role: "user", content: DECIDE_NOW_NOTE });
  }
  if (process.env.DM_DEBUG) {
    console.log(
      `[dm-debug] tool-leak rescue: content=${JSON.stringify(String(message?.content ?? "").slice(0, 300))} error=${Boolean(error)}`,
    );
  }
  const failure = error
    ? ((await error.json().catch(() => null)) as { code?: string; error?: string } | null)
    : null;
  const prose = error ? "" : withoutOrphanClosers(stripToolText(extractStoryText(message?.content))).trim();
  // Read for the narrator's asides like the final call: a reply that was
  // only a plan keeps nothing, and finalize writes the empty-turn line
  // rather than the plan. There is no second rescue.
  const read = prose ? withoutOrphanClosers(withoutAsides(prose, await readAsides(campaign, sheets, turn, prose), campaign.gameSettings.tableLanguage)) : "";
  // An earlier passage said again is no narration of this turn (issue 942).
  const earlierPassages = recentGmNarrations(campaignId);
  const again = Boolean(read) && repeatsEarlierNarration(read, earlierPassages);
  // A second copy keeps what is new in it, if anything: the table is answered
  // and never shown an error for a repeat (freshPartOfRepeat).
  const narration = again ? (repeated ? freshPartOfRepeat(read, earlierPassages) : "") : read;
  if (!narration) {
    // Why the rescue left the turn empty, for whoever runs the server.
    console.warn(`[dm-turn] turn ${turn.id}: tools-closed narration empty (${error ? `error ${failure?.code ?? "?"}` : !prose ? "no prose" : !read ? "all asides" : "a repeat"}).`);
  }
  if (narration) {
    turn.narrationParts.push(narration);
    turn.conversation.push(...asked);
  }
  saveDmTurn(turn);
  resetDraftIfWithheld(campaignId, turn, shown, shownFrom);
  // A copy of an earlier passage is asked for once more, told so.
  if (again && !repeated) {
    return narrateAfterToolLeak(context, turn, true, asked);
  }
  if (again) {
    // Not an error: with nothing new in the copy the turn ends empty and the
    // table reads the line its tools' results make (finalize: emptyTurnLine).
    console.warn(`[dm-turn] the tools-closed narration repeated one of the last ${REPEAT_LOOKBACK} GM passages; ${narration ? "its new part stands" : "the turn is answered from what its tools did"}.`);
    return "";
  }
  // Other rescue errors retain the existing empty-turn fallback. A stopped
  // repetition is different: the model produced a harmful partial stream,
  // so finalize must leave this turn failed and available for retry. (A
  // loop in the narration comes back as its first copy, since this call may
  // only narrate; the error is a loop with nothing to keep, inside the
  // model's reasoning.)
  return failure?.code === "stream_repetition"
    ? failure.error || "The model repeated its narration and this turn was stopped."
    : "";
}

// Guarantees every private player message this turn carried gets a private
// reply. The model often narrates instead of calling send_whisper (or does
// nothing), which used to silently consume the message; here we nudge it once
// with an explicit whisper prompt, then fall back to a canned whisper so the
// player is never left in silence.
async function ensureWhisperReplies(context: TurnContext, turn: DmTurn) {
  if (!turn.playerWhisperIds.length) {
    return;
  }
  const { campaign, sheets, sheetsById } = context;
  const pending = listPendingPlayerWhispers(campaign.id).filter((whisper) =>
    turn.playerWhisperIds.includes(whisper.id),
  );
  const unanswered = () =>
    pending.filter(
      (whisper) =>
        whisper.characterId && !turn.answeredWhisperCharacterIds.includes(whisper.characterId),
    );
  if (!unanswered().length) {
    return;
  }

  // One forced follow-up call: name the messages still owed a reply and ask
  // for send_whisper explicitly. toolChoice stays "auto" (the llama.cpp /v1
  // path only exercises auto/none) with a strong nudge instead.
  const owed = unanswered()
    .map((whisper) => `- ${whisper.characterName}: "${whisper.content}"`)
    .join("\n");
  const turnTools = narratorKeepsPromptStart(campaign.settings) ? proseOnlyTools(turn.id) : [];
  const whisperTools = turnTools.length ? turnTools : [sendWhisperTool];
  const backstop = await requestDmMessage(
    campaign.settings,
    [
      ...turn.conversation,
      {
        role: "user",
        content: `[System] You have not yet privately answered these player messages. Reply to each one now using the send_whisper tool addressed to that character. Refuse any out-of-character request for levels, XP, perks, items, or abilities in-fiction, but resolve legitimate secret actions. Do not narrate anything to the shared table.\n${owed}`,
      },
    ],
    {
      // Only a whisper is read out of the reply, below; the turn's own list
      // goes along where the narrator holds it (proseOnlyTools), since one
      // tool in its place has the whole prompt read again.
      tools: whisperTools,
      toolChoice: "auto",
      thinking: true,
      // The program that ran the turn answers it, and one started here is
      // held to the campaign's agent policy and stopped with the turn.
      harness: { campaignId: campaign.id, turn: true, conversation: turn.conversation },
      ...turnCallOptions(campaign, turn, "whisper_backstop"),
    },
  );
  noteTurnCall(turn, "whisper_backstop", whisperTools, backstop);
  const { message } = backstop;
  const xmlSalvage = salvageXmlToolCalls(extractReplyText(message?.content));
  const writtenSalvage = salvageWrittenCalls(xmlSalvage.text, [sendWhisperTool]);
  const jsonSalvage = salvageJsonToolCalls(writtenSalvage.text, [sendWhisperTool]);
  const salvage = salvageTextualToolCalls(extractStoryText(jsonSalvage.text));
  const whisperCalls = [
    ...extractToolCalls(message?.tool_calls),
    ...xmlSalvage.calls,
    ...writtenSalvage.calls,
    ...jsonSalvage.calls,
    ...salvage.calls,
  ].filter((toolCall) => toolCall.name === "send_whisper");
  for (const whisperCall of whisperCalls) {
    const result = handleSendWhisper(
      campaign,
      turn.id,
      whisperCall.rawArguments,
      sheets,
      sheetsById,
    );
    if (!("error" in result)) {
      for (const characterId of (result.whisperedCharacterIds as string[] | undefined) ?? []) {
        if (!turn.answeredWhisperCharacterIds.includes(characterId)) {
          turn.answeredWhisperCharacterIds.push(characterId);
        }
      }
    }
  }

  // Anyone still unanswered gets a deterministic fallback whisper so the
  // private line never goes silent.
  for (const whisper of unanswered()) {
    if (!whisper.characterId) {
      continue;
    }
    deliverWhisper(
      campaign.id,
      turn.id,
      [
        {
          userId: whisper.userId,
          characterId: whisper.characterId,
          characterName: whisper.characterName,
        },
      ],
      FALLBACK_WHISPER_MESSAGE,
    );
    turn.answeredWhisperCharacterIds.push(whisper.characterId);
  }
  saveDmTurn(turn);
}

// Between turns too (scheduleNextTurnCheck, issue 942). A turn running or
// parked on dice is left alone: its first message is already sent, and its
// end checks again.
globalThis.__odmTurnHeadHook = (campaignId: string) =>
  scheduleNextTurnCheck(campaignId, () => {
    if (getDmStatus(campaignId) === "idle") {
      warmNextTurnFor(campaignId);
    }
  });

// The halted notice lives beside the queue's own halts
// (src/lib/dm/turn-halt.ts); restart recovery still reaches it here.
export { haltDmTurn };
