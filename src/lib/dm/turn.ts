import { FIGHT_BEGUN_NOTE, THIS_FIGHT_HEADING } from "@/lib/prompt-boundary";
import { dialogueAnswer, dialogueFallback, directQuestion, partyDialogueAnswers, type DirectQuestion } from "@/lib/dm/direct-npc-question";
import { readWords } from "@/lib/dm/player-word-read";
import { fightingParty } from "@/lib/dm/party-budget";
import { lineViolations } from "@/lib/dm/safety-lines-logic";
import { questLogReadback } from "@/lib/dm/quest-logic";
import { saidAloud } from "@/lib/dm/ooc-question";
import { withoutUnconfirmedArrival } from "@/lib/dm/confirmed-travel-arrival";
import { tableT } from "@/lib/dm/lend-character";
import { TABLE_LANGUAGE_NAMES } from "@/lib/schemas/game-settings-options";
import { languageDirective, withLanguage } from "@/lib/dm/table-language-logic";
import { parseJson } from "@/lib/db/core";
import { sharedRitualOutcomes } from "@/lib/dm/ritual-outcome";
import { getClock, justRested, setArrival, setTravelPace } from "@/lib/db/clock";
import { HOME_REALM } from "@/lib/realms/realm-logic";
import { discoverRealm, getRealmByName } from "@/lib/db/realms";
import { arrivalAllows, crossingNeeded } from "@/lib/dm/realm-travel";
import { climateOfRealm, placeAcrossRealms, placeRealms, realmScope, settingHere } from "@/lib/realms/realm-here";
import { inRealm } from "@/lib/realms/realm-scope-logic";
import { awayFrom, realmLineFor } from "@/lib/realms/realm-prompt";
import { refreshSky } from "@/lib/dm/sky";
import { hurtBy, moveBesideSpell, moveWithSpell } from "@/lib/dm/magic-arrival";
import { turnClockMinutes } from "@/lib/db/clock-moves";
import { mountOf, riderOf } from "@/lib/dm/enemy-riders";
import { carryDroppedItems } from "@/lib/db/dropped-items";
import { armsWatchRow } from "@/lib/dm/after-roll-table";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { emptyTurnLine, type EmptyTurnPlayer } from "@/lib/dm/empty-turn";
import { noteToolCallHealth } from "@/lib/tool-call-health";
import { foesAboutBlock, lastFightBlock } from "@/lib/dm/foe-return";
import { hostilesNotInBlock } from "@/lib/dm/cast-foes-scene";
import { legendaryLairLines } from "@/lib/dm/legendary-tools";
import { owedBondLines } from "@/lib/dm/pet-build";
import { defaultSide } from "@/lib/dm/combat-sides-logic";
import { combatantsOf } from "@/lib/dm/combatant";
import { manualTraits } from "@/lib/dm/monster-traits";
import { coordinationForPrompt } from "@/lib/dm/coordination";
import { clipKeepingEnds } from "@/lib/dm/ask-logic";
import { findSpellByName, spellFactsFor, spellMechanicsFor } from "@/lib/content";
import { contentName } from "@/lib/content/names";
import { allSpellNames, spellLevelOf } from "@/lib/srd/spell-lists";
import { notReadyReason } from "@/lib/srd/spell-prep";
import {
  allocateSeq,
  campaignLanguage,
  getCampaignById,
  getCampaignSummaryState,
  getFloor,
  listMembers,
  markSceneStart,
  setCampaignScene,
  setFloor,
  type Campaign,
} from "@/lib/db/campaigns";
import { spotlightOn, spotlightWaiting as spotlightStillWaits } from "@/lib/dm/spotlight-logic";
import {
  createDmTurn,
  failStaleRunningTurns,
  getAwaitingTurn,
  getDmTurn,
  getLatestDmTurnId,
  listPendingForTurn,
  type PendingRoll,
  saveDmTurn,
  dropHeldCalls,
  takeHeldCalls,
  type HeldCall,
  type WatchStop,
  type DmTurn,
  watchChoiceOf,

} from "@/lib/db/dm-turns";
import { haltDmTurn, haltUnbuiltTurn } from "@/lib/dm/turn-halt";
import { assertJobLive, bindJobTurn, DmJobStopped, jobAbandoned, runInTurnScope, setJobStage } from "@/lib/dm/job-control";
import { describeStage, unbuiltReason, type DmJobStage } from "@/lib/dm/job-stage-logic";
import { modelTuningFor } from "@/lib/dm/model-tuning";
import { noteTurnCall, turnCallFit, turnCallOptions, turnMinOutputTokens } from "@/lib/dm/turn-fit";
import {
  autoGroups,
  closedGroups,
  COMBAT_SPARE_TOOLS,
  ESSENTIAL_COMBAT_TOOLS,
  EXPLORE_SPARE_TOOLS,
  ESSENTIAL_TOOLS,
  compactTool,
  compactToolNames,
  MORE_TOOLS,
  moreToolsTool,
  readMoreToolsCall,
  shareSceneChoices,
  TOOL_GROUPS,
  toolHelp,
  type ProfileSignals,
  type ToolDefLike,
  type ToolGroupId,
  type ToolProfile,
  withoutPetFields,
} from "@/lib/dm/tool-profiles";
import { casts, ruleContextFor } from "@/lib/dm/rule-context";
import { companionMode } from "@/lib/dm/companion-tools";
import { groupGuidance, tracksAmmunition, type RuleContext } from "@/lib/dm/prompt-rules";
import { getMounts } from "@/lib/db/mounts";
import { peakImportanceByChapter } from "@/lib/db/scene-chunks";
import { getSceneTracker } from "@/lib/db/scene-tracker";
import { listQuests } from "@/lib/db/quests";
import { SMALL_MODEL_REASONING_CHARS, type ModelTuning } from "@/lib/dm/model-tuning-logic";
import { PC_ATTACK_PARKED } from "@/lib/dm/pc-attack";
import { doneParts, listedCalls, listRefusal, oneCasting, PART_LISTS, partsResult, type OneCasting } from "@/lib/dm/action-parts-logic";
import { AWAITING_ROLL, fillQueuedParts, queuedResultsFor } from "@/lib/dm/pc-attack-parts";
import type { AttackRecord } from "@/lib/dm/attack-record";
import { doorArgs, strictBooleanArgs, type DoorField } from "@/lib/dm/arg-coerce";
import { sideAllyInList } from "@/lib/dm/cast-buff-allies";
import { insertCampaignMessage, listMessagesPage, listRecentMessages, markCardReturned, type CampaignMessage } from "@/lib/db/messages";
import { heldNarrationSeq, narrationShown, takeNarrationSeq, takeNarrationSlot } from "@/lib/dm/narration-slot";
import { getRoll, listRecentRolls, type StoredRoll } from "@/lib/db/rolls";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { forcerOfCall, holdBehindStop, parkForWatch, runWithForetold } from "@/lib/dm/foresight";
import { carryReactionNote, runReactionAtStop } from "@/lib/dm/reaction-stop";
import { beforeChoiceOf } from "@/lib/dm/foresight-before";
import { slayersCounterAtStop } from "@/lib/dm/slayers-counter";
import { layCloudTurn } from "@/lib/dm/cloud-rune";
import { runWithShift } from "@/lib/dm/chronal-shift";
import { adoptTurnAudit } from "@/lib/db/sheet-audit";
import { describeConditionDuration, incapacitatedBy } from "@/lib/dm/condition-logic";
import { canAct } from "@/lib/dm/can-act";
import { ownTurnOf } from "@/lib/dm/held-turn";
import { heldRollUserIds } from "@/lib/dice/held-rolls";
import { publishEphemeral, publishPersisted, publishWithSeq } from "@/lib/events";
import { generateImageTool, parseGenerateImageToolCall } from "@/lib/image-tool";
import { playHeldSting, scareCouldLand, scareForRequest } from "@/lib/dm/scare";
import { fightBegan, judgeTurnScare } from "@/lib/dm/scare-judge";
import type { ImageRequest } from "@/lib/types";
import { createStreamingArtifactFilter, extractReplyText, extractStoryText, stripReasoningArtifacts } from "@/lib/story-prompt";
import { salvageJsonToolCalls, salvageWrittenCalls } from "@/lib/dm/json-salvage";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { fulfillAutoImage } from "@/lib/dm/images";
import { imagesAvailable } from "@/lib/capabilities";
import { imageProducerReady } from "@/lib/image-generate";
import { enqueueNarrationAudio } from "@/lib/tts";
import { fitsStoryWindow, requestDmMessage, type DmCallResult } from "@/lib/dm/model";
import { requestTokens, sharedPrefixTokens } from "@/lib/dm/request-fit";
import { OOC_ANSWER_INSTRUCTION, OOC_UNANSWERED_PREFIX, isOocAnswer, oocAnswer, oocQuestionPending } from "@/lib/dm/ooc-question";
import { leftOut, leftOutPrompt, type TurnLine } from "@/lib/dm/left-out-logic";
import { stopWordsFor } from "@/lib/language/language";
import { releaseHarnessConversation } from "@/lib/harness/bridge";
import { toMcpTools } from "@/lib/harness/render";
import { getDmStatus, setDmStatus } from "@/lib/dm/status";
import {
  extractToolCalls,
  resolveSheetRef,
  type ParsedToolCall,
  madeRollsLine,
  rollAsksFromClaims,
  rollsMade,
  rollsRecorded,
  salvageTextualToolCalls,
  salvageXmlToolCalls,
  unknownSheetRef,
} from "@/lib/dm/rolls";
import { ARC_MARKER, stripToolText, withoutRollMarkers, withoutServerLines } from "@/lib/dm/tool-text";
import {
  collectExchanges,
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
  repeatsEarlierNarration,
  withoutEarlierPassages,
  withoutPlayerEchoes,
  tableNarrationParts,
  withoutOrphanClosers,
} from "@/lib/dm/narration-tidy-logic";
import { liveStateFor, readAsides, readReply, readTurnEndInWords, registeringNames, ruledFor, turnOverFor } from "@/lib/dm/claims";
import { modelTextLines } from "@/lib/dm/speech-lines";
import { meetSpeakers } from "@/lib/dm/party-bonds";
import { voiceOwedConscience } from "@/lib/dm/conscience-voice";
import { readRomanceScene, romanceSceneNotes } from "@/lib/dm/romance-scenes";
import type { Speaker, SpokenLine } from "@/lib/dm/speech";
import { pcLineCuts, unsaidPlayerLines, writtenInEnglish } from "@/lib/dm/pc-speech-logic";
import { companionQuestionOnly } from "@/lib/dm/dialogue-turn-logic";
import { badArguments, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { callKey, sameCallAnswer, undoneLine } from "@/lib/dm/refused-calls-logic";
import { dispatchAdjudication } from "@/lib/dm/invoke-dispatch";
import { clearWatchAnswered, isHeldPark, markWatchAnswered, runHeld, watchStopOf } from "@/lib/dm/held-call";
import { callAwaitsAnswer, callsGoUnnamed, tableRollNews } from "@/lib/dm/retry-turn-logic";
import { backstopTurn, backstopWaiting } from "@/lib/dm/backstop-calls";
import { resumeBackstop } from "@/lib/dm/backstop-resume";
import { deedRefusal } from "@/lib/dm/deed-guard";
import { playsWhole } from "@/lib/dm/legendary-play";
import { awayCall, gateAiCall, healListRolledByServer } from "@/lib/dm/ai-gate";
import { awaitingPlayerState, characterHeld, prepareWordFor } from "@/lib/dm/player-word";
import { hitIdOf, openHits } from "@/lib/dm/last-hit";
import { aiPlaysSheet, commanderOf } from "@/lib/dm/companion-command";
import { enemiesDue, enemiesOwedTurn, personRunsTable } from "@/lib/dm/enemies-due";
import {
  narratorKeepsPromptStart,
  noteTurnHead,
  noteTurnReuse,
  readyTurnHead,
  scheduleNextTurnCheck,
  settleTurnWarmup,
  turnHeadKey,
  warmNextTurn,
} from "@/lib/dm/turn-warmup";
import { directContextFor } from "@/lib/dm/direct-context";
import { askedCheckPrompt, askedCheckRolls, checksAskedUnrolled } from "@/lib/dm/asked-check-logic";
import { castCarded, castRolled, castToolHint, companionRitualRequest, namedCreature, slotlessCastCall, storedCastHint, unpaidCastPrompt, type CastCreature } from "@/lib/dm/slotless-cast-logic";
import { storerHolding } from "@/lib/srd/spell-storing";
import type { SlotlessCast } from "@/lib/dm/narration-guard";
import { castAsked, readCastAsked } from "@/lib/dm/cast-asked";
import { NPC_CAST } from "@/lib/dm/cast-redirect";
import { aimedAt } from "@/lib/dm/cast-asked-logic";
import { takeBackItemCast } from "@/lib/dm/item-use";
import { DIRECT_CALL_ID_PREFIX, directCardCalls, drawStopsCast, intentAnswered, intentCorrection, intentNeedsTool, isStoredCast, returnedCardNote, returnReason, unresolvedCards, type MessageIntent, type PlayedCard, type TurnCall } from "@/lib/dm/intent-logic";
import { cardStillDue } from "@/lib/dm/direct-card-logic";
import { cardMoment } from "@/lib/dm/intent-check";
import type { SpellMech } from "@/lib/srd/spell-mech-types";
import { handleCompleteBeat } from "@/lib/dm/arc";
import { markActiveBeat, settleEarlyTicks, tickWaypointsFromCalls } from "@/lib/dm/waypoint-tick";
import { enforceEngineBoundary } from "@/lib/dm/narration-guard";
import { fightNoteAnswered, noteUnstartedFight, settleFightTold, type FightCall } from "@/lib/dm/fight-told";
import { spellAreaShape } from "@/lib/dm/aoe-shape";
import { mostlyEnglishNarration, refusesVoluntaryItemHandoff, separateQuestLogTail, textKey } from "@/lib/language/text-logic";
import { conscienceSecretLines, souredLeaving } from "@/lib/dm/conscience";
import { companionMomentBlock, settleCompanionLeaving } from "@/lib/dm/departure-turn";
import { intentLinesForPrompt } from "@/lib/dm/departure";
import { releaseHeldThreads } from "@/lib/dm/held-threads";
import { clearParting, elsewhereBySheet, followersOf, isUnnamedPlace, noteWalk, partingOwed, planPartyMove, readParting, sceneCutDue, sceneHistory, settlePartyMove, splitBlockFor } from "@/lib/dm/party-split";
import { ridingAboard } from "@/lib/dm/march-state";
import { agendaLinesForPrompt } from "@/lib/dm/companion-agenda";
import { pactLinesForPrompt } from "@/lib/dm/pacts";
import { returnDirectorNotes } from "@/lib/dm/companion-revenge";
import { noteUnrecordedDeeds } from "@/lib/dm/deed-claims";
import { recordDeclaredDeeds, settleStoryMoves } from "@/lib/dm/story-moves-settle";
import { itemsReadable, openItems, readItemMoves, settleItemClaims, standingClaims } from "@/lib/dm/item-claims";
import { coinBesidePurchases, handOffsBesideRolls, rollingBeat, unrecordedItemsPrompt, type EngineItemCall } from "@/lib/dm/item-claims-logic";
import { callsAfterRoll, heldForRoll, waitsForRoll } from "@/lib/dm/roll-order-logic";
import type { ItemClaim } from "@/lib/dm/item-read-logic";
import { exchangeWords } from "@/lib/dm/story-moves";
import {
  buildDmMessages,
  type DmGameState,
  companionRules,
  relationshipRules,
  tableConscienceRules,
  completeBeatTool,
  firstMovePartyTool,
  movePartyTool,
  recallStoryTool,
  recordEventTool,
  requestPlayerInputTool,
  requestRollTool,
  sendWhisperTool,
  updateLocationTool,
  fightRulesText,
} from "@/lib/dm/prompt";
import {
  deliverWhisper,
  FALLBACK_WHISPER_MESSAGE,
  handleSendWhisper,
  WHISPER_CAP_PER_TURN,
} from "@/lib/dm/whispers";
import {
  listPendingPlayerWhispers,
  listRecentWhispersForPrompt,
  markPlayerWhispersAnswered,
} from "@/lib/db/dm-whispers";
import { listChapters } from "@/lib/db/chapters";
import { listDmPrepNotes, listPublicCampaignNotes } from "@/lib/db/notes";
import { listActiveFacts } from "@/lib/db/facts";
import { factQuestionCue, matchFactQuestion } from "@/lib/dm/fact-question";
import { consumePendingSparks, storyMarkFor, tickWorldState } from "@/lib/dm/world-tick";
import { storyMoved, storyPeaked } from "@/lib/dm/world-tick-logic";
import { conversationInFlight } from "@/lib/dm/conversation-logic";
import { advanceDirectorNotes, advanceWindowOpen, tickAdvances } from "@/lib/dm/advance-tick";
import { heldStepNotes, romanceAnswerOwed } from "@/lib/dm/romance-held";
import { exclusiveLinesForPrompt } from "@/lib/dm/romance-exclusive";
import { storytellerLinesForPrompt } from "@/lib/dm/scheme-tools";
import { isStorytellerFact } from "@/lib/dm/fact-logic";
import { bumpAiTurns } from "@/lib/db/advances";
import { buildDirectorBlock } from "@/lib/dm/director-logic";
import { takeDirectorArm } from "@/lib/db/director-arms";
import { listPins } from "@/lib/db/pins";
import { isStageEnabled } from "@/lib/dm/stages";
import { renderVariantRules } from "@/lib/dm/rules-logic";
import { knownCustomModel, storyContextTokens, storyEndpointUnreachable, storyWindowAssumed } from "@/lib/model-client";
import { measureToolTokens, measuredToolTokens } from "@/lib/dm/tool-cost";
import { restoreMentionedNpcs } from "@/lib/dm/npc-archive";
import { handleRecallStory } from "@/lib/dm/recall";
import { disguiseNote } from "@/lib/dm/reveal-tools";
import { currentPhase } from "@/lib/bestiary/phase-logic";
import { everyFoeBroken, nerveBroken } from "@/lib/dm/morale";
import { settleRegionalMarks } from "@/lib/dm/regional-marks";
import { handleSearchLore, searchLoreTool } from "@/lib/dm/lore-search";
import { handleReadCard, readCardTool } from "@/lib/dm/prep-card-tool";
import { countPrepCards } from "@/lib/db/prep-cards";
import { storyMarkTool, storyPrepHeld } from "@/lib/dm/story-tool";
import { handleWriteCampaignNote, writeCampaignNoteTool } from "@/lib/dm/note-tools";
import { buildTurnRetrieval, probeStoryWindow } from "@/lib/dm/context-retrieval";
import { compactionEvicted, estimateTokens, promptWindowTokens, type ContextTrace } from "@/lib/dm/context-budget";
import { maybeProposeItemChange, offerLinesForPrompt } from "@/lib/dm/proposal-intercept";
import { maybeCloseChapter } from "@/lib/dm/chapter-close";
import {
  hasRecentIdenticalEvent,
  insertCharacterEvent,
  eventsForPrompt,
  CHARACTER_EVENT_KINDS,
} from "@/lib/db/character-events";
import { enqueueLocationMap } from "@/lib/dm/maps";
import {
  getCurrentLocation,
  getLocationByName,
  listLocations,
  setLocationLinks,
  updateCurrentLocationDetails,
  upsertCurrentLocation,
  withNewNames,
} from "@/lib/db/locations";
import { placeArrival } from "@/lib/db/overworld-arrival";
import { regionLinesFor, settleArrival } from "@/lib/db/overworld-here";
import { filePlace } from "@/lib/dm/place-filing";
import { normalizeDirection, normalizeDistance, placeTree } from "@/lib/overworld/places";
import { sceneHoldsSettlement, villageTerrainOf } from "@/lib/overworld/settlement";
import { hearNewsOnArrival } from "@/lib/world/news";
import { placeStateLinesFor } from "@/lib/world/place-changes";
import { sceneIds } from "@/lib/ambience/catalog";
import { compactHistoryInBackground } from "@/lib/dm/compaction";
import { createDeltaBatcher } from "@/lib/dm/delta-buffer";
import {
  applyDmMutation,
  MUTATION_CAP_PER_TURN,
  MUTATION_CAP_REFUSAL,
  MUTATION_TOOL_NAMES,
  mutationTools,
} from "@/lib/dm/mutations";
import { describeBudget } from "@/lib/dm/action-budget";
import { enemyAcWithEffects } from "@/lib/dm/ac-effects";
import { turnStillOwes } from "@/lib/dm/turn-budget";
import { castBuffTool } from "@/lib/dm/cast-tools";
import {
  advanceAfterTurn,
  fightOwnsFloor,
  settleTurn,
  turnHolder,
  applyEncounterCall,
  ENCOUNTER_CAP_PER_TURN,
  ENCOUNTER_CAP_REFUSAL,
  ENCOUNTER_TOOL_NAMES,
  encounterTools,
  ensureInitiativeProgress,
  resolveTurnFromPlayerWords,
} from "@/lib/dm/encounter-tools";
import { handleRequestRoll } from "@/lib/dm/invoke-roll";
import { askForInitiative } from "@/lib/dm/initiative-ask";
import { fillInitiativeCard, holdsInitiativeCard, withInitiativeCards } from "@/lib/dm/initiative-cards-logic";
import { restTools, spendHitDiceInWords } from "@/lib/dm/rest-tools";
import { checkTools, CHECK_TOOL_NAMES } from "@/lib/dm/check-tools";
import { hazardTools, HAZARD_TOOL_NAMES, partyCanSlowAFall } from "@/lib/dm/hazard-tools";
import { SPLIT_DAMAGE_TOOL_NAMES } from "@/lib/dm/split-damage";
import { routeToolCall } from "@/lib/dm/tool-merge";
import { acceptsCall, mergedCallText, offeredAs } from "@/lib/dm/tool-merge-logic";
import { petTools, PET_TOOL_NAMES } from "@/lib/dm/pet-tools";
import { socialTools, SOCIAL_TOOL_NAMES, handleSetNpc, npcRosterForPrompt } from "@/lib/dm/social-tools";
import { handleNpcState, npcStateTools, NPC_STATE_TOOL_NAMES } from "@/lib/dm/npc-state-tools";
import { readStateGuard } from "@/lib/dm/npc-state-guard";
import { stateGuardPrompt } from "@/lib/dm/npc-state-guard-logic";
import { listNpcs, getNpcByName } from "@/lib/db/npcs";
import { worldForPrompt } from "@/lib/dm/world-prompt";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import {
  relationshipTools,
  RELATIONSHIP_TOOL_NAMES,
  relationshipRosterForPrompt,
  romanceEnabled,
} from "@/lib/dm/relationship-tools";
import { PARTY_TOOL_NAMES, partyTools } from "@/lib/dm/party-tools";
import { SCENE_TOOL_NAMES, sceneTools } from "@/lib/dm/scene-tools";
import { AMBIENCE_TOOL_NAMES, ambienceTools, followSceneAmbience } from "@/lib/dm/ambience-tools";
import { MOUNT_TOOL_NAMES, mountTools } from "@/lib/dm/mount-tools";
import { describeGround, GEAR_TOOL_NAMES, handleItemTool } from "@/lib/dm/gear-tool";
import { BOARD_SECRET_TOOL_NAMES, boardSecretsNow, hideOrRevealTool, sceneSecretsLine } from "@/lib/dm/board-secrets";
import { SHIFT_GROUND_TOOL_NAMES, shiftGroundTool } from "@/lib/dm/shift-ground";
import { effectTools, EFFECT_TOOL_NAMES } from "@/lib/dm/effect-tools";
import { worldTools, WORLD_TOOL_NAMES } from "@/lib/dm/world-tools";
import { exploreTools, EXPLORE_TOOL_NAMES } from "@/lib/dm/explore-tools";
import { betweenLinesBySheet } from "@/lib/dm/between-lines";
import { BINDER_TOOL_NAMES, binderTools } from "@/lib/dm/binder-tools";
import { FACTION_TOOL_NAMES, factionToolsFor } from "@/lib/dm/faction-tools";
import { actionTools } from "@/lib/dm/action-tools";
import { SHOP_TOOL_NAMES, shopTools, shopsBlock } from "@/lib/dm/shop-tools";
import { preparedEncounterTools, preparedFightsBlock, runPreparedEncounterTool } from "@/lib/dm/prepared-encounter-tool";
import { fireFightEvents, firedEventsNote } from "@/lib/dm/fight-events";
import { SETTLEMENT_TOOL_NAMES, settlementTools } from "@/lib/dm/settlement-tools";
import { placeIsWritten, populateSettlement } from "@/lib/dm/settlement";
import { factionsBlockFor, factionsInPlay } from "@/lib/dm/faction-attention";
import {
  applyCompanionCall,
  COMPANION_TOOL_NAMES,
  companionTools,
} from "@/lib/dm/companion-tools";
import { dismissCompanion } from "@/lib/dm/companion-dismissal";
import { fightNames, getActiveBoard, getActiveEncounter, listEnemies, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { atTheFight } from "@/lib/dm/fight-away-logic";
import { takesOwnTurn } from "@/lib/dm/mount-link";
import { enemyMoveBudget, enemyMovementNote } from "@/lib/dm/enemy-speed";
import { getBattleMapForEncounter, getTokenByRef, listHiddenRefIds, listStandings, type BattleMap } from "@/lib/db/battle-maps";
import { pcMoveBudget } from "@/lib/battlemap/view";
import { turnAllSpent } from "@/lib/dm/turn-spent";
import { serializeMapForPrompt } from "@/lib/battlemap/serialize";
import { suggestEnemies } from "@/lib/bestiary";
import { extraBlockLines } from "@/lib/bestiary/block-sections";
import { unprintedAbilityLines } from "@/lib/dm/enemy-actions-view";
import { settleTableWait } from "@/lib/dm/table-wait";
import { heroFell } from "@/lib/characters/fallen-logic";
import { wakeDm } from "@/lib/dm/wake";

const MUTATION_NAMES = new Set<string>(MUTATION_TOOL_NAMES);
const ENCOUNTER_NAMES = new Set<string>(ENCOUNTER_TOOL_NAMES);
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

// What the model reads with each roll's result, from the turn and from a
// retry alike (src/lib/dm/retry-turn.ts). The text it wrote beside the roll
// was withheld (OUTCOME_TOOLS), so the narration it writes now is the first
// the table hears of the attempt.
export const ROLL_RESULT_NOTE =
  "Narrate this real result, the attempt and what it decides together: the table has seen nothing you wrote beside the roll. Do not roll again for the same action.";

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
const UNSEEN_REPLY_NOTE =
  "The table has seen nothing you wrote beside this call: tell the moment again, from what this result says really happened.";

type TurnContext = {
  campaign: Campaign;
  sheets: CharacterSheet[];
  sheetsById: Map<string, CharacterSheet>;
  directQuestion?: DirectQuestion | null;
  realDiceUserIds: Set<string>;
};

// Compact snapshot of the active encounter for the GAME STATE block. Exact
// HP is model-facing only; clients get vague health states elsewhere.
export function buildEncounterState(campaignId: string, sheets: CharacterSheet[]) {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return null;
  }
  const enemies = listEnemies(encounter.id);
  const due = enemiesOwedTurn(encounter);
  const board = getBattleMapForEncounter(encounter.id);
  // For the line of an enemy the genre draws in disguise (reveal-tools.ts).
  const genre = getCampaignById(campaignId)?.genre;
  const lair = encounter.legendary.lair ? legendaryLairLines(enemies) : [];
  // The bonus swing the acting hero's Attack action earned (issue 966): told
  // here, the turn's end waits for it rather than the narration's say-so.
  const actingSheet = encounter.turnBudget ? sheets.find((sheet) => sheet.id === encounter.turnBudget?.ownerId) : undefined;
  const bonusSwing = actingSheet ? turnStillOwes(campaignId, actingSheet.id).bonusSwing : null;
  const staged = new Set(
    encounter.order
      .filter((entry) => entry.kind === "pc")
      .map((entry) => (entry.kind === "pc" ? entry.characterId : "")),
  );
  return {
    round: encounter.round,
    orderReady: encounter.orderReady,
    order: encounter.orderReady
      ? encounter.order.map((entry, index) => ({
          name: entry.name,
          current: index === encounter.turnIndex,
        }))
      : [],
    awaitingInitiative: encounter.orderReady
      ? []
      : takesOwnTurn(campaignId, atTheFight(encounter, sheets)).filter((sheet) => !staged.has(sheet.id)).map((sheet) => sheet.name),
    // Named while they stay away, so the GM can still bring them in: nothing
    // else in the state says they exist once the order has closed.
    ...(encounter.awayIds.length ? { away: sheets.filter((sheet) => encounter.awayIds.includes(sheet.id)).map((sheet) => sheet.name) } : {}),
    // A reaction is spent in reactionsUsed (turn-budget.ts markReactionUsed),
    // never on the budget's own flag: read from the budget alone, a hero who
    // took Shield on their own turn was told to the model as still holding
    // their reaction.
    // One dropped or stunned mid-turn has nothing left to spend: the line
    // still offered an unconscious fighter "1 attack left, bonus action,
    // reaction" (can-act.ts refuses them all).
    turnBudget: encounter.turnBudget
      ? stoppedMidTurn(actingSheet, encounter) ?? describeBudget({ ...encounter.turnBudget, reactionUsed: encounter.turnBudget.reactionUsed || encounter.reactionsUsed.includes(encounter.turnBudget.ownerId) })
      : null,
    ...(actingSheet && bonusSwing ? { bonusSwingOpen: `${actingSheet.name}'s Attack action earned ${bonusSwing}. Their turn is not over until their player makes it or ends the turn: never narrate the turn ending or the next combatant acting.` } : {}),
    // The printed lair options lair_action takes by number: a block's own
    // list never reaches its traits whole.
    ...(lair.length ? { lairOptions: lair.map((line, at) => `${at + 1}. ${line}`) } : {}),
    movementLeft: encounter.orderReady ? movementLeft(campaignId, encounter, sheets) : null,
    ...awaitingPlayerState(campaignId),
    holding: characterHeld(campaignId)?.name ?? null,
    ...openHitsForState(campaignId, encounter, sheets),
    ...(due.length
      ? {
          enemiesDue: {
            before: encounter.order[encounter.turnIndex].name,
            enemies: due.map((enemy) => ({ enemyId: enemy.id, name: enemy.displayName })),
            // Enemies before the end of the order act in this round, which
            // turns over once they have (issue 713): they close it, and the
            // one they come before opens the next (issue 931).
            round: encounter.round + (encounter.legendary.rest?.wrap ? 1 : 0),
            ...(encounter.legendary.rest?.wrap ? { endsRound: encounter.round } : {}),
          },
        }
      : {}),
    enemies: enemies.map((enemy) => ({
      enemyId: enemy.id,
      name: enemy.displayName,
      hp: `${enemy.currentHp}/${enemy.maxHp}`,
      // The AC its attackers roll against (Slow's -2, Shield's +5, an
      // effect's change): the bare column told the GM a slowed goblin was AC
      // 15 while every swing was rolled against 13.
      ac: enemyAcWithEffects(campaignId, enemy),
      status: enemy.status,
      // Durations render inline so the model sees "stunned (2 more rounds)".
      conditions: enemy.conditions.map((condition) => {
        const meta = enemy.conditionMeta[condition];
        if (meta?.rounds) {
          return `${condition} (${describeConditionDuration(meta.rounds)} left)`;
        }
        if (meta?.saveEnds) {
          return `${condition} (save ends: ${meta.saveEnds.ability.toUpperCase()} DC ${meta.saveEnds.dc})`;
        }
        return condition;
      }),
      attacks: enemy.stats.attacks,
      // The trait lines, then the printed half of the block (scores,
      // skills, senses, languages, spells) for blocks that carry one.
      traits: [...enemy.stats.traits, ...unprintedAbilityLines(encounter, enemy), ...extraBlockLines(enemy.stats)],
      // What the engine does not resolve on this block: the DM's to apply
      // (src/lib/dm/monster-traits.ts).
      ...(manualTraits(enemy.stats).length ? { byHand: manualTraits(enemy.stats) } : {}),
      resist: enemy.stats.resist,
      immune: enemy.stats.immune,
      vulnerable: enemy.stats.vulnerable,
      concentration: enemy.concentration,
      // A rider is carried: its movement is its mount's, told on the pair's line.
      ...(enemy.ridesEnemyId ? {} : enemyMoving(encounter, enemy, board)),
      ...pairNote(enemies, enemy),
      ...(genre ? disguiseNote({ genre }, enemy) : {}),
      // Only once its block has switched (phase-logic.ts): a fight without
      // phases costs the prompt nothing.
      ...(currentPhase(enemy.stats) ? { phase: currentPhase(enemy.stats)!.name } : {}),
      // Only once its nerve has broken (morale.ts): a fight where nobody
      // breaks costs the prompt nothing.
      ...(enemy.status === "alive" && nerveBroken(encounter, enemy) ? { broken: true as const } : {}),
    })),
    ...(everyFoeBroken(encounter) ? { allBroken: true as const } : {}),
    ...sidesForState(encounter),
    map: buildMapText(encounter.id, sheets),
  };
}

// The turn line of a character who can no longer act on it, or null.
function stoppedMidTurn(sheet: CharacterSheet | undefined, encounter: Encounter): string | null {
  const refused = sheet ? canAct({ sheet, encounter, kind: "action" }) : null;
  if (!refused || refused.ok || !["dead", "down", "incapacitated"].includes(refused.reason)) {
    return null;
  }
  return `can take no action, bonus action or reaction (${refused.reason === "down" ? "at 0 HP" : refused.reason === "dead" ? "dead" : incapacitatedBy(sheet!.conditions) ?? "held"})`;
}

// The hits a reaction may still answer (src/lib/dm/last-hit.ts), by the
// character hit, each with the id use_reaction's `hit` takes: the model was
// told of none, so with two open on one hero it could not name the one a
// player answered, and it never knew a companion nobody commands could answer
// one (issue 685). `ai`: the AI plays that character's reactions.
function openHitsForState(campaignId: string, encounter: Encounter, sheets: CharacterSheet[]) {
  const campaign = getCampaignById(campaignId);
  const open = encounter.order.flatMap((entry) => {
    const sheet = entry.kind === "pc" ? sheets.find((candidate) => candidate.id === entry.characterId) : undefined;
    const hits = sheet ? openHits(campaignId, sheet.id) : [];
    return sheet && hits.length
      ? [{
          characterId: sheet.id,
          name: sheet.name,
          ai: Boolean(sheet.isCompanion && aiPlaysSheet(campaign, sheet)),
          hits: hits.map((hit) => {
            const landed = hit.swings.filter((swing) => swing.hit);
            const damage = landed.reduce((sum, swing) => sum + swing.raw, 0);
            return {
              hitId: hitIdOf(hit),
              what: hit.source === "fall"
                ? `a fall, ${damage} damage`
                : hit.source === "effect"
                  ? `${damage} ${hit.type} damage from ${hit.attacker.name}`
                : `${hit.attacker.name}'s ${hit.attack}${landed.length ? `, ${damage} ${hit.type}` : ", a miss"}`,
            };
          }),
        }]
      : [];
  });
  return open.length ? { openHits: open } : {};
}

// Who an enemy rides or carries (issue 1055, enemy-riders.ts): the pair has
// one token, and only the mount's move_token moves it.
function pairNote(enemies: EncounterEnemy[], enemy: EncounterEnemy): { pair?: string } {
  if (enemy.status !== "alive") {
    return {};
  }
  const mount = mountOf(enemies, enemy);
  if (mount?.ledBy === enemy.id) {
    return { pair: `rides ${mount.displayName} [enemyId=${mount.id}], a controlled mount: one token for the pair, moved on this turn by ${mount.displayName}'s move_token at ${mount.displayName}'s speed; attacks reach it and ${mount.displayName} each by their own enemyId` };
  }
  if (enemy.ledBy) {
    const steers = enemies.find((entry) => entry.id === enemy.ledBy);
    return { pair: `controlled mount of ${steers?.displayName ?? "its rider"} [enemyId=${enemy.ledBy}], on their token: no turn of its own and no attacks; on ${steers?.displayName ?? "its rider"}'s turn its move_token moves both and it may take_action dash, disengage or dodge` };
  }
  if (mount) {
    return { pair: `rides ${mount.displayName} [enemyId=${mount.id}]: one token for the pair, no movement of its own (${mount.displayName}'s move_token on its turn moves both); attacks reach it and ${mount.displayName} each by their own enemyId` };
  }
  const rider = riderOf(enemies, enemy.id);
  return rider ? { pair: `carries ${rider.displayName} [enemyId=${rider.id}] on ${rider.displayName}'s token: its own turn, its own attacks, and its move_token moves both` } : {};
}

// An enemy's movement left this turn when it is not its plain speed (a
// Dash, a walk already made, a Disengage), from the count its walks use.
function enemyMoving(encounter: Encounter, enemy: EncounterEnemy, board: BattleMap | null): { moving?: string } {
  const token = board && enemy.status === "alive" ? getTokenByRef(board.id, enemy.id) : null;
  const note = token ? enemyMovementNote(enemyMoveBudget(encounter, enemy, token)) : null;
  return note ? { moving: note } : {};
}

// The combatants fighting on the side their kind does not (issue 503,
// src/lib/dm/combatant.ts), for the model to play and target by.
function sidesForState(encounter: Encounter) {
  const turned = combatantsOf(encounter.campaignId, encounter)
    .filter((combatant) => combatant.side !== defaultSide(combatant.kind))
    .map((combatant) => ({ id: combatant.id, name: combatant.name, kind: combatant.kind, side: combatant.side }));
  return turned.length ? { sides: turned } : {};
}

// The acting character's movement left this turn, from the budget the
// board lights and the move route enforces, so a typed move is answered
// with the board's number rather than a guess.
function movementLeft(campaignId: string, encounter: Encounter, sheets: CharacterSheet[]): string | null {
  const entry = encounter.order[encounter.turnIndex];
  const sheet = entry.kind === "pc" ? sheets.find((candidate) => candidate.id === entry.characterId) : undefined;
  const map = sheet ? getBattleMapForEncounter(encounter.id) : null;
  const token = sheet && map ? getTokenByRef(map.id, sheet.id) : null;
  if (!sheet || !map || !token) {
    return null;
  }
  const { speed, tiles } = pcMoveBudget(campaignId, encounter, map, sheet, token);
  return `${sheet.name} ${tiles * 5} ft (speed ${speed} ft)`;
}

// The DM is omniscient on the battle map: full grid, all positions, plus
// per-combatant status notes (downed PCs, enemy conditions).
function buildMapText(encounterId: string, sheets: CharacterSheet[]): string | null {
  const map = getBattleMapForEncounter(encounterId);
  if (!map) {
    return null;
  }
  const statuses = new Map<string, string>();
  for (const sheet of sheets) {
    if (sheet.deathSaves?.dead) {
      statuses.set(sheet.id, "DEAD");
    } else if (sheet.deathSaves?.stable) {
      statuses.set(sheet.id, "STABLE at 0 HP");
    } else if (sheet.currentHp <= 0) {
      statuses.set(sheet.id, "DYING at 0 HP");
    }
  }
  for (const enemy of listEnemies(encounterId)) {
    if (enemy.status === "alive" && enemy.conditions.length) {
      statuses.set(enemy.id, enemy.conditions.join(", "));
    }
  }
  // Who the players cannot see (board-secrets.ts): the model sees the whole
  // board, and without the mark it narrated a lurker the table was never
  // shown, or never knew there was one left to reveal.
  for (const refId of listHiddenRefIds(map.id)) {
    const known = statuses.get(refId);
    statuses.set(refId, known ? `${known}; off the players' board` : "off the players' board");
  }
  // The drawn board, so the model sees the doors, with the shut ones named.
  // A mount under a rider has a line of its own, with its conditions and
  // the ranges to it (listStandings): it had none, and only the rider's
  // note said it was there.
  return serializeMapForPrompt({ ...map, terrain: map.drawnTerrain }, listStandings(map.id), statuses, tokenFootprint);
}

function loadContext(campaign: Campaign): TurnContext {
  const sheets = listSheets(campaign.id);
  const members = listMembers(campaign.id);
  const realDiceUserIds = heldRollUserIds(campaign.gameSettings.dicePolicy, members);
  return {
    campaign,
    sheets,
    sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])),
    realDiceUserIds,
  };
}

// What a turn started over by Retry carries from the prompt it replaces
// (src/lib/dm/retry-turn.ts): the director's one-turn steer, which that
// prompt already took, so it is neither lost nor taken twice.
export type CarriedTurn = { directorBlock?: string };

// The halt for a narrator that is not up yet (issue #925): the turn waits
// for it rather than packing its prompt against a window nobody reported.
export const NARRATOR_NOT_ANSWERING =
  "the narrator's server is not answering yet (it may still be loading). Press Retry once it is up.";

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

  // 400 recent messages always over-covers the prompt builder's 100k-char
  // budget; the full transcript stays in the DB for compaction and chapters.
  let history = listRecentMessages(campaignId, 400);
  // A party split up (issue 951): the scene goes to the group whose move has
  // waited longest before anything is read, so the prompt, the place and the
  // people in it are theirs. Then the transcript is read as this scene reads
  // it: a move by someone elsewhere waits for the scene to come to them.
  if (cutSceneIfDue(campaign, history)) {
    campaign = getCampaignById(campaignId) ?? campaign;
    history = listRecentMessages(campaignId, 400);
  }
  history = sceneHistory(campaign, history);
  // And the players' own words are read for whether they part the party
  // this turn: a small narrator moves "the party" when one slips off alone.
  await readParting(campaign, history);
  // Read again: the parting read is a call to the model, and a line posted
  // while it was out is this turn's to answer (issue 1103, openTurn).
  history = sceneHistory(campaign, listRecentMessages(campaignId, 400));
  // Coalesced follow-up turn with nothing new to answer (the previous turn
  // already covered every message): skip instead of narrating into silence.
  // Pending player whispers count as new input: they never appear in the
  // message history, so without this check a whisper-triggered turn would
  // wrongly skip itself.
  const pendingWhispers = listPendingPlayerWhispers(campaignId);
  if (
    history.length &&
    history[history.length - 1].authorType === "dm" &&
    !pendingWhispers.length
  ) {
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

// Whether a reply is owed to a group the scene is not with, once this one is
// written: the turn that follows cuts to them.
function sceneOwesReply(campaign: Campaign): boolean {
  return Boolean(sceneCutDue(campaign, listRecentMessages(campaign.id, 60)));
}

// How far a turn got before its first model call: the stage it was on, and
// its row once it has one.
type OpeningTurn = { stage: DmJobStage; turn: DmTurn | null };

// The turn up to its first model call: the prompt, built against the moment,
// and the row that carries it. Null when the turn was an out-of-character
// answer, which is finished here, or parked on initiative cards before the
// model speaks (resumeDmTurn picks it up).
async function openTurn(
  campaign: Campaign,
  history: CampaignMessage[],
  pendingWhispers: ReturnType<typeof listPendingPlayerWhispers>,
  opening: OpeningTurn,
  carried: CarriedTurn = {},
): Promise<{ context: TurnContext; turn: DmTurn } | null> {
  const campaignId = campaign.id;
  // The window decides the tool profile and every budget below, so the
  // endpoint is asked for it first: the first turn after a restart (or with
  // retrieval switched off) planned against the assumed default otherwise.
  // Asked before anything of the turn is spent (a companion's leaving, the
  // initiative stragglers), since a narrator that is not up stops it here.
  await probeStoryWindow(campaign.settings);
  // Issue #925: the app's own llama-server was still starting, the prompt
  // was packed against the 16K stand-in on a 64K server, and the GM told a
  // scene an hour old. Nothing listening and no window ever reported: the
  // turn is halted unbuilt, its notice offers Retry, and the Retry starts
  // over from the transcript once the server is up. A server that answers
  // without a window (not llama.cpp) still plays on the stand-in.
  if (storyWindowAssumed(campaign.settings) && storyEndpointUnreachable(campaign.settings)) {
    console.warn(`[dm-turn] campaign ${campaignId}: the narrator's server did not answer; the turn waits for it instead of guessing its window.`);
    throw new DmJobStopped(NARRATOR_NOT_ANSWERING);
  }
  // Optional stages (src/lib/dm/stages.ts): all default on, so this changes
  // nothing until an operator opts out.
  const stages = campaign.gameSettings.stages;
  // The tool definitions ride on every call of this turn and were never
  // budgeted (issue #120), so they come off the window before any block is
  // packed, here and in the retrieval budget. The window was asked for at
  // the top of the turn.
  await measureTurnTools(campaign);
  const toolTokens = dmTurnToolTokens(campaign);
  // Variant rules always ride; house rules and world lore are retrieved
  // against the current moment (one local embed, keyword fallback).
  //
  // Searched before anything else of the turn is read or spent, as the last
  // thing the opening waits on (issue 1103). The transcript used to be read
  // once, ahead of this search and the parting read before it, and the place
  // of the narration was held only once the turn had its row. A line posted
  // in between was in neither: not in the prompt, and stored above the
  // narration, so the follow-up turn it had asked for found the GM's message
  // last and answered nothing. The player read a reply that ignored their
  // move, and no error. Now the transcript is read after the last wait, and
  // everything from here to the row runs without one, so a line is either in
  // this prompt or below this narration.
  opening.stage = "searching_lore";
  setJobStage("searching_lore");
  const retrieval = isStageEnabled(stages, "retrieval")
    ? await buildTurnRetrieval(campaign, history, toolTokens)
    : { variantRulesBlock: renderVariantRules(campaign.gameSettings.variantRules), houseRulesBlock: "", loreBlock: "" };
  opening.stage = "setting_scene";
  setJobStage("setting_scene");
  history = sceneHistory(campaign, listRecentMessages(campaignId, 400));
  // Table talk put to the DM and nothing else since it last spoke: the turn
  // is an out-of-character answer, which spends nothing a real turn would
  // (src/lib/dm/ooc-question.ts).
  //
  // A spotlight still waiting on other players holds the moves already in
  // for the turn its last answer wakes, so a question asked meanwhile is
  // still only a question.
  const floor = getFloor(campaignId);
  const spotlightWaiting = floor.mode === "spotlight" && spotlightStillWaits(floor);
  const oocOnly = !pendingWhispers.length && oocQuestionPending(history, { heldMoves: spotlightWaiting });

  // A companion's leaving (issue 503): decided and acted on before the
  // context is read, so the prompt sees the party as it now stands.
  const leavingNotes = oocOnly ? [] : settleCompanionLeaving(campaign);
  const context = loadContext(campaign);
  // Asked before the opening rolls anyone's initiative, which may move the
  // pointer: what the fight was when the turn began is what a card is held to.
  if (!oocOnly) {
    returnStaleCards(campaignId, history);
  }
  // Combat can never wedge on missing initiative: when nothing is pending,
  // stragglers are auto-rolled before the prompt is built.
  if (!oocOnly) {
    ensureInitiativeProgress(campaign);
    // Whatever moved the fight since the last turn (a player's End Turn, a
    // pass the lead released) has had its prepared events by now; this
    // catches any that a path outside an engine call left due, before the
    // prompt reads the fight (fight-events.ts).
    fireFightEvents(campaign);
  }
  const { summary, coveredCount } = getCampaignSummaryState(campaignId);
  const currentLocation = getCurrentLocation(campaignId);
  // A Cast creature's regional effects, settled on the clock and the party's
  // place (regional-marks.ts): the facts of a region the party is not in
  // stay out of this prompt.
  const regionalAway = settleRegionalMarks(campaign);
  const knownPlaces = listLocations(campaignId);
  // The bigger place the party's area is part of, said or read from its
  // name, so the model files the next room of the same vault under the
  // same name (issue 548).
  const knownTree = placeTree(knownPlaces);
  const currentParentId = currentLocation ? knownTree.parentOf.get(currentLocation.id) : null;
  const currentPartOf = currentParentId ? (knownPlaces.find((place) => place.id === currentParentId)?.name ?? "") : "";
  // The party's realm on a table of several, null on a table of one (issue
  // 1352): memory of other realms stays out of the prompt, and the realm's
  // own setting and ways onward come in. Null changes nothing below.
  const scope = realmScope(campaignId);
  const realmOfPlaceKey = scope === null ? null : placeRealms(campaignId);
  // Naming an archived NPC brings them back before the prompt is built, so
  // the DM sees them on the very turn the party asks after them rather than
  // one turn late.
  restoreMentionedNpcs(campaignId, history.slice(-4).map((entry) => entry.content).join("\n"));
  if (campaign.gameSettings.narrationGuard && !oocOnly && !pendingWhispers.length && !getActiveEncounter(campaignId)) {
    const npcs = listNpcs(campaignId).filter((npc) => !npc.archived);
    // Only a companion here with the party is answered without the GM's
    // tools. A question to an NPC keeps the whole turn: "what do you sell?"
    // opens a shop and "what do you need from us?" sets a quest, which a
    // reply with no tools cannot do, and an NPC (or a companion) who is not
    // in the scene would have answered as if they stood beside the party.
    const elsewhere = elsewhereBySheet(campaignId, context.sheets);
    const cast = context.sheets
      .filter((sheet) => !sheet.isCompanion || (!sheet.summon && !heroFell(sheet) && !elsewhere.has(sheet.id)))
      .map((sheet) => ({
        id: sheet.id,
        name: sheet.name,
        kind: "pc" as const,
        human: !sheet.isCompanion,
        aliases: npcs.filter((npc) => npc.companionSheetId === sheet.id).flatMap((npc) => npc.aliases),
      }));
    context.directQuestion = directQuestion(history, cast, campaign.gameSettings.tableLanguage, () =>
      fightingParty(campaign, context.sheets)
        .filter((sheet) => sheet.isCompanion && sheet.companionKind === "party" && !sheet.summon && !heroFell(sheet) && !elsewhere.has(sheet.id))
        .map((sheet): Speaker => ({ id: sheet.id, kind: "pc", name: sheet.name })));
  }
  // A spoken question to one NPC or companion about something the party has
  // on record: the records ride after the transcript, beside the question
  // (src/lib/dm/fact-question.ts). Both the full turn and the companion's
  // answer above read them, as both start from this prompt.
  let factCue = "";
  if (!oocOnly && !pendingWhispers.length && !getActiveEncounter(campaignId)) {
    const npcs = listNpcs(campaignId).filter((npc) => !npc.archived);
    factCue = factQuestionCue(matchFactQuestion(history, [
      ...npcs.filter((npc) => !npc.companionSheetId),
      ...context.sheets.map((sheet) => ({
        id: sheet.id,
        name: sheet.name,
        human: !sheet.isCompanion,
        aliases: npcs.filter((npc) => npc.companionSheetId === sheet.id).flatMap((npc) => npc.aliases),
        witnessIds: npcs.filter((npc) => npc.companionSheetId === sheet.id).map((npc) => npc.id),
      })),
    ], listActiveFacts(campaignId), campaign.gameSettings.tableLanguage));
  }

  // A player answering someone who just spoke to them
  // (src/lib/dm/conversation-logic.ts): the reply is that person's answer,
  // and nothing cuts in. The world's sparks stay in the tick state until
  // the talk pauses.
  const talk = oocOnly
    ? null
    : conversationInFlight({
        history,
        inEncounter: Boolean(getActiveEncounter(campaignId)),
        companionIds: new Set(context.sheets.filter((sheet) => sheet.isCompanion).map((sheet) => sheet.id)),
        names: new Map(context.sheets.map((sheet) => [sheet.id, sheet.name])),
      });

  // Taken (read and deleted in one statement) rather than read-then-clear, so
  // two turns racing cannot both fire the same directive. It is consumed here,
  // before the conversation is persisted below, which is what makes a retry
  // correct: retry-turn.ts replays that stored conversation, so the directive
  // is still in the prompt it re-runs, neither lost nor applied twice.
  // A turn Retry started over carries the steer its first prompt took, and
  // leaves any steer armed since for the turn after.
  const directorArm = oocOnly || carried.directorBlock !== undefined ? null : takeDirectorArm(campaignId);
  // A Romance cue armed before romance went off is dropped (issue 501).
  const directorBlock = carried.directorBlock ?? buildDirectorBlock(directorArm, campaign.gameSettings);
  if (directorArm) {
    // Clear the armed badge for every client now that the steer is spent.
    publishPersisted(campaignId, "director_armed", {
      armed: false,
      oneShot: null,
      absoluteCommand: "",
    });
  }
  // The table's WorldForge: what it says of who and what the newest messages
  // and the scene put in play, then hidden truths, ties and secrets.
  const world = worldForPrompt(campaignId, {
    ...(realmOfPlaceKey && scope !== null ? { realm: { party: scope, ofPlace: (name: string) => realmOfPlaceKey.get(textKey(name)) } } : {}),
    // The newest message whole (to a bound) and the end of each older one:
    // what a passage ends on is what is in play now, and the first 600
    // characters of each left out a figure the narration introduced last
    // (the same cut issue 250 found in Ask).
    text: [
      campaign.scene,
      ...history.slice(-6).map((entry, index, recent) =>
        clipKeepingEnds(entry.content, index === recent.length - 1 ? 2_400 : 600, 150, () => "..."),
      ),
    ]
      .filter(Boolean)
      .join("\n"),
  });
  // The tools this turn's calls are offered, and for the compact profile the
  // groups open from the start: the ones the table's state calls for and the
  // ones the players' newest words name (src/lib/dm/tool-profiles.ts). The
  // rules then carry only the lines those tools and this party need.
  const tuning = dmTurnTuning(campaign);
  const encounterNow = buildEncounterState(campaignId, context.sheets);
  let profileTrace: NonNullable<ContextTrace["profile"]> = { name: tuning.toolProfile };
  let ruleContext: RuleContext | null = null;
  if (tuning.toolProfile === "compact") {
    // Read for English words only at an English table (ENGLISH_INTENT).
    const englishPlayerText =
      campaign.gameSettings.tableLanguage === "english"
        ? history
            .slice(-6)
            .filter((message) => message.authorType === "player")
            .map((message) => message.content)
            .join("\n")
        : "";
    const intent = [...autoGroups({ inEncounter: false, englishPlayerText })];
    const signals = profileSignals(campaign, context.sheets, Boolean(encounterNow));
    const { offered, closed } = compactTurnTools(campaign, Boolean(encounterNow), campaign.settings.imageGenerationEnabled && campaign.settings.autoImages, signals, intent);
    const groups = Object.keys(TOOL_GROUPS).filter((group) => TOOL_GROUPS[group as ToolGroupId].tools.some((name) => offered.has(name)));
    profileTrace = { name: "compact", intent, groups, opened: [] };
    ruleContext = ruleContextFor({
      sheets: context.sheets,
      inEncounter: Boolean(encounterNow),
      groups,
      arc: Boolean(campaign.storyArc),
      recall: isStageEnabled(stages, "recall"),
      map: Boolean(encounterNow?.map),
      legendary: Boolean(signals.legendary),
      moreTools: closed.length > 0,
      brief: tuning.briefRules,
    });
  } else if (tuning.briefRules) {
    // The short rules forced beside a larger tool set: every group is
    // offered, so every line a group needs rides.
    ruleContext = ruleContextFor({
      sheets: context.sheets,
      inEncounter: Boolean(encounterNow),
      groups: Object.keys(TOOL_GROUPS),
      arc: Boolean(campaign.storyArc),
      recall: isStageEnabled(stages, "recall"),
      map: Boolean(encounterNow?.map),
      legendary: true,
      moreTools: false,
      brief: true,
    });
  }
  const chapterImportance = peakImportanceByChapter(campaignId);
  const promptState: DmGameState = {
      campaign,
      factCue,
      ruleContext,
      steadyRules: tuning.steadyTools,
      // The window the prompt is actually being built against; without this
      // every budget silently fell back to the default rather than the
      // campaign's configured model. Less the tool definitions and the reply
      // reserve (promptWindowTokens), which the packer cannot see.
      contextLimitTokens: promptWindowTokens(storyContextTokens(campaign.settings), toolTokens),
      toolTokens,
      windowTokens: storyContextTokens(campaign.settings),
      variantRulesBlock: retrieval.variantRulesBlock,
      houseRulesBlock: retrieval.houseRulesBlock,
      loreBlock: retrieval.loreBlock,
      loreTrace: retrieval.loreTrace,
      rulesTrace: retrieval.rulesTrace,
      factionsBlock: factionsBlockFor(campaign.id, { forTable: oocOnly }),
      worldBlock: world.block,
      shopsBlock: shopsBlock(campaign),
      preparedFightsBlock: preparedFightsBlock(campaign),
      members: listMembers(campaignId),
      sheets: context.sheets,
      encounter: encounterNow,
      enemySuggestions: suggestEnemies(
        campaign.gameSettings,
        context.sheets.map((sheet) => sheet.level),
        10,
      ),
      // Who the last fight left about, so the next fight brings them back as
      // they were rather than fresh (issue #667).
      // And who fell in it, so the aftermath counts no one twice (issue #1094).
      // And who is hostile and here but in no fight of it (issue 1567).
      foesAbout: [lastFightBlock(campaign, Boolean(encounterNow)), foesAboutBlock(campaign, Boolean(encounterNow)), hostilesNotInBlock(campaign)].filter(Boolean).join("\n"),
      boardSecrets: encounterNow ? "" : sceneSecretsLine(campaignId),
      // A storyteller-secret roll (a pact's, issue 503) stays out of the
      // part of the prompt the lead of an AI table reads in the Context tab.
      recentRolls: recentRollsShown(campaignId),
      storySummary: summary,
      // The newest message the summaries cover, by the compaction watermark's
      // own offset semantics. A watermark past the transcript (a hand-edited
      // or imported database) covers everything there is, and a turn is
      // never lost to it.
      summaryCoveredSeq: coveredCount
        ? (listMessagesPage(campaignId, coveredCount - 1, 1)[0]?.seq ?? history.at(-1)?.seq ?? null)
        : null,
      // Off unless asked: with the turn-to-turn state after the history, the
      // default local model (Qwen3.6-35B, llama-server) skipped the roll on an
      // explicit search in five of six scripted runs, narrating what was found
      // with no dice; with the state in the system message it rolled in three
      // of three, and on main in three of four. DM_MOMENT_AFTER_HISTORY=1
      // sends it after the history, so a server that caches the prompt's
      // start reuses the whole history from one turn to the next; an agent
      // program moves it itself (src/lib/harness/render.ts).
      momentAfterHistory: campaign.settings.textProvider !== "harness" && process.env.DM_MOMENT_AFTER_HISTORY === "1",
      // The state keeps its place before the transcript, as its own message
      // (src/lib/dm/prompt.ts stateAfterRules).
      stateAfterRules: campaign.settings.textProvider !== "harness",
      currentLocation: currentLocation
        ? {
            name: currentLocation.name,
            layoutDescription: currentLocation.layoutDescription,
            connections: currentLocation.connections,
            partOf: currentPartOf,
            ...(scope !== null ? { realmLine: realmLineFor(campaignId, scope) } : {}),
            regionLines: regionLinesFor(campaignId),
            // What has happened here and where the routes lead (the living
            // world): only places that have a state, so most tables send none.
            placeLines: placeStateLinesFor(campaignId),
          }
        : null,
      ...(scope !== null ? { setting: settingHere(campaign) } : {}),
      recentPlayerLine: [...history].reverse().find((message) => message.authorType === "player")?.content.slice(0, 400) ?? "",
      npcMomentText: history.slice(-6).map((entry) => clipKeepingEnds(entry.content, 600, 150, () => " ")).join("\n"),
      // Only this realm's places on a table of several: the GM is not
      // reminded of a harbour an ocean away as somewhere to walk to.
      visitedLocationNames: knownPlaces
        .filter((location) => location.visited && (scope === null || realmOfPlaceKey?.get(textKey(location.name)) === scope))
        .map((location) => location.name)
        .slice(0, 15),
      // This table's recent events per hero, topped up with its earlier
      // deeds from the campaigns before (a sequel's heroes, issue 1352).
      recentEventsByCharacter: eventsForPrompt(campaignId, context.sheets, 3),
      // Afflictions, lifestyle and downtime (src/lib/dm/between-lines.ts).
      betweenBySheet: betweenLinesBySheet(campaignId, context.sheets),
      pins: listPins(campaignId).map((pin) => ({ text: pin.text })),
      chapters: listChapters(campaignId)
        .filter((chapter) => chapter.status === "closed")
        .map((chapter) => ({
          id: chapter.id,
          index: chapter.index,
          title: chapter.title,
          oneLiner: chapter.highlights[0] ?? "",
          // The full sealed summary; the LOD renderer decides per chapter
          // whether the prompt gets all of it or just its first sentence.
          summary: chapter.summary || chapter.highlights[0] || "",
          // Its scenes' peak importance, which keeps an eventful chapter in
          // full longer (src/lib/dm/chapter-lod.ts effectiveAge).
          importance: chapterImportance.get(chapter.id),
        })),
      publicNotes: listPublicCampaignNotes(campaignId, 10).map((note) => ({
        pinned: note.pinned,
        title: note.title,
        body: note.body,
      })),
      dmPrepNotes: listDmPrepNotes(campaignId, 8).map((note) => ({ title: note.title, body: note.body })),
      groundItems: describeGround(campaignId),
      // An out-of-character answer goes to the whole table, so its prompt
      // carries none of the storyteller's own secrets (src/lib/dm/viewer.ts).
      facts: listActiveFacts(campaignId)
        .filter((fact) => (!oocOnly || (!isStorytellerFact(fact.knownBy) && !Array.isArray(fact.knownBy))) && inRealm(fact.realmId, scope) && !fightNoteAnswered(campaignId, fact.subject) && !regionalAway.has(fact.id))
        .map((fact) => ({
          category: fact.category,
          subject: fact.subject,
          fact: fact.fact,
          pinned: fact.pinned,
          knownBy: fact.knownBy,
        })),
      // The world's sparks, a departed companion's return once it is cued
      // (issue 503), and a scene a romance's other side starts (issue 643);
      // all wait out a conversation. A romantic step asked in a fight that
      // just ended (issue 640) is conversation itself, so it does not wait.
      directorNotes: oocOnly
        ? []
        : [
            ...(talk ? [] : [...consumePendingSparks(campaignId).map((spark) => spark.text), ...returnDirectorNotes(campaign), ...romanceSceneNotes(campaign)]),
            ...heldStepNotes(campaign),
          ],
      conversation: talk,
      // A party split up (issue 951): who the scene is with, and who is not
      // in it.
      splitBlock: oocOnly ? "" : splitBlockFor(campaign, context.sheets, currentLocation?.name ?? "", history),
      elsewhere: elsewhereBySheet(campaignId, context.sheets),
      // The storyteller's section: who is open to advances, an NPC ready to
      // make a move (issue 501, said while its window is open), an NPC's act,
      // and a companion's plan to leave (issue 503).
      storytellerLines: oocOnly
        ? []
        : [
            ...storytellerLinesForPrompt(campaign, context.sheets, advanceDirectorNotes(campaign)),
            ...intentLinesForPrompt(campaign, context.sheets),
            ...agendaLinesForPrompt(context.sheets),
            ...pactLinesForPrompt(campaign, context.sheets),
            ...conscienceSecretLines(campaign, context.sheets),
          ],
      withholdStorytellerSecrets: oocOnly,
      directorBlock,
      npcs: npcRosterForPrompt(campaignId, { romance: romanceEnabled(campaign) }).map((npc) => ({
        ...npc,
        world: world.npcNotes.get(npc.name),
        ...(realmOfPlaceKey && scope !== null && awayFrom(scope, realmOfPlaceKey, npc.location) ? { away: true } : {}),
      })),
      relationships:
        campaign.gameSettings.relationships === "off"
          ? []
          : [
              ...relationshipRosterForPrompt(campaignId, { storyteller: !oocOnly, leaving: souredLeaving(campaign) }),
              // Who is spoken for, and exclusive (issue 642): only while anyone is.
              ...(romanceEnabled(campaign) ? exclusiveLinesForPrompt(campaignId) : []),
            ],
      recentWhispers: oocOnly ? [] : listRecentWhispersForPrompt(campaignId, 10),
      pendingPlayerWhispers: pendingWhispers.map((whisper) => ({
        from: whisper.characterName,
        content: whisper.content,
      })),
      // What waits on a player's answer and what was settled lately
      // (issue 239), so an accepted offer is never asked about again.
      offers: offerLinesForPrompt(campaignId, context.sheetsById),
      coordinationBlock: coordinationForPrompt(campaignId),
      // Each lasting companion's values and conscience, who has left and
      // what the server just had them do (issue 503).
      conscienceBlock: companionMomentBlock(campaign, context.sheets, leavingNotes),
      // The cards the engine will resolve before the first model call, so
      // their lines in the transcript ask for no call.
      engineCardIds: new Set(directCards(context).map((card) => card.messageId)),
  };
  const conversation = buildDmMessages(promptState, history);
  if (oocOnly) {
    await answerOutOfCharacter(
      campaign,
      conversation,
      promptState.contextTrace,
      tuning.toolProfile === "compact"
        ? []
        : dmTurnTools(campaign, Boolean(encounterNow), campaign.settings.imageGenerationEnabled && campaign.settings.autoImages, tuning.leanTools, tuning.steadyTools),
    );
    return null;
  }

  // What this turn's prompt shares with the previous turn's from its first
  // token: the most a prompt cache could reuse (the context audit's F08).
  const previousId = getLatestDmTurnId(campaignId);
  const previous = previousId ? getDmTurn(previousId) : null;
  const prefix = previous
    ? {
        sharedTokens: sharedPrefixTokens(
          previous.conversation.slice(0, previous.contextTrace?.shape?.promptMessages || 1),
          conversation,
        ),
        promptTokens: requestTokens(conversation),
      }
    : null;

  // A stop asked for while the scene was being set ends the turn here,
  // before it has a row or a model call.
  assertJobLive();
  const turn = createDmTurn(campaignId, conversation);
  opening.turn = turn;
  bindTurn(campaignId, turn.id);
  // The narration holds its place from the start, not only once words are on
  // screen: a move posted while the model is still thinking was not in this
  // prompt, so it belongs after this turn's narration, and it is still the
  // last message when the coalesced follow-up turn looks for something to
  // answer (src/lib/dm/narration-slot.ts).
  narrationShown(campaignId, turn.id);
  // buildDmMessages fills this in on the state object it was handed, so the
  // trace is carried onto the turn row rather than recomputed. What the turn
  // changed for the model rides with it, for the Context panel.
  // The window rides too, so Retry can tell a prompt packed against a guess
  // (retry-turn-logic.ts promptOutgrown) and compaction never trusts one.
  const window = { tokens: storyContextTokens(campaign.settings), assumed: storyWindowAssumed(campaign.settings) };
  turn.contextTrace = promptState.contextTrace
    ? { ...promptState.contextTrace, window, profile: profileTrace, ...(prefix ? { prefix } : {}), ...(tuning.notes.length ? { tuning: tuning.notes } : {}) }
    : null;
  // Remember which player whispers this turn's prompt carries; finalize()
  // marks them answered only when the turn succeeds.
  turn.playerWhisperIds = pendingWhispers.map((whisper) => whisper.id);
  saveDmTurn(turn);
  // A fight still collecting initiative that no call of the model opened (a
  // companion turning on the party, issue 503) or whose opening asked nobody:
  // the players who roll their own dice get their cards now, and the model
  // speaks once every initiative is in (resumeDmTurn hands it the totals).
  // The deadlock guard above rolled everyone else.
  const ask = askForInitiative(campaign, turn, heldRollUserIds(campaign.gameSettings.dicePolicy, listMembers(campaignId)), { toolCallId: null });
  if (ask?.waiting.length) {
    turn.status = "awaiting_rolls";
    saveDmTurn(turn);
    setDmStatus(campaignId, "awaiting_rolls");
    return null;
  }
  return { context, turn };
}

// The turn this job drives, named so every audit row it writes carries it.
// What the job wrote before the row existed (a companion's leaving, death
// saves the initiative pointer rolled ahead of the prompt) is filed under
// it too, and shown again under it in the event log (issue #622).
function bindTurn(campaignId: string, turnId: string) {
  for (const entry of adoptTurnAudit(turnId, bindJobTurn(turnId))) {
    publishPersisted(campaignId, "sheet_audit", { entry, characterName: getSheetById(entry.characterId)?.name });
  }
}

// A turn that failed or was stopped before its first model call. A stop
// (the lead's button, a rewind, the watchdog) says why in its own words; an
// error is logged whole and the table reads which step it broke on. A turn
// the queue already gave up on has had its notice written there.
function haltOpeningTurn(campaignId: string, opening: OpeningTurn, error: unknown) {
  const stopped = error instanceof DmJobStopped ? error.reason : null;
  if (!stopped) {
    console.error(`[dm-turn] campaign ${campaignId}: the turn failed while ${describeStage(opening.stage).toLowerCase()}, before the model was asked`, error);
  }
  if (jobAbandoned()) {
    return;
  }
  const reason = stopped ?? unbuiltReason(opening.stage);
  if (opening.turn && opening.turn.status === "running") {
    haltDmTurn(campaignId, opening.turn, reason, takeNarrationSeq(campaignId, opening.turn.id));
    return;
  }
  haltUnbuiltTurn(campaignId, reason);
}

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
  return {
    total: roll.total,
    dice: roll.breakdown.terms,
    ...(pending.dc !== null ? { dc: pending.dc, success: roll.total >= pending.dc } : {}),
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
    // A save Flash of Genius or Favored by the Gods answered: the line says which.
    const helpKey = stop.power === "chronal_shift" ? "chronalShift" : "savedWith";
    const told = { ...outcome, ...(portent ? { portent } : {}), ...(chronalShift ? { [helpKey]: chronalShift } : {}), ...(happened.length ? { fightEvents: firedEventsNote(happened) } : {}), ...(reactedFirst ? { reactedFirst } : {}) };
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
  const reply = await requestDmMessage(campaign.settings, [...(party ? [] : turn.conversation), {
    role: "user", content: prompt,
  }], { ...turnCallOptions(campaign, turn, "turn"), tools: heldTools, toolChoice: "none", thinking: false });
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

// The trimmed set leaves the sheet's tools out, but for the merged tools
// that took over a sibling it always offered (issue #471): damage and
// conditions on an enemy in a fight, a pet's damage, a shop's trade out of
// one. Each is offered where that sibling was.
function keptWhenTrimmed(name: string, inEncounter: boolean): boolean {
  switch (name) {
    case "apply_damage":
      return true;
    case "set_condition":
    case "clear_condition":
      return inEncounter;
    case "purchase":
      return !inEncounter;
    default:
      return false;
  }
}

// The tools one DM model call is offered. Rebuilt on every call in the loop:
// the moment start_encounter succeeds mid-turn, the combat tools must appear
// on the very next call. Encounter tools ignore DM_LEAN_TOOLS; they are the
// point of combat. Rest tools only exist outside combat.
export function dmTurnTools(
  campaign: Campaign,
  inEncounter: boolean,
  imageEnabled: boolean,
  leanTools: boolean,
  steady = false,
): unknown[] {
  if (steady && !leanTools) {
    return steadyTurnTools(campaign, imageEnabled);
  }
  return shareSceneChoices(turnToolDefinitions(campaign, inEncounter, imageEnabled, leanTools));
}


// The full set's one list for both sides of a fight (issue 1401), offered
// where the window holds it (model-tuning-logic.ts steadyTools). The list
// rides at the very start of the request, so the two lists a fight swapped
// between made a narrator that keeps the prompt it read (a hosted prompt
// cache, llama-server's prompt reuse) read all of it again at the fight's
// start and again at its end: about $0.30 a fight on a 100K Sonnet prompt.
// A tool offered on the wrong side refuses itself (start_encounter in a
// fight, pc_attack out of one, a rest or a chase mid-round), as it does when
// called by name; pass_time and travel run in a fight by design, as the
// fast-forward the scripted suites use. A tool both sides offer in two shapes
// (relationship_beat, add_companion) goes in its shape out of a fight, the
// larger one; its handler holds a fight to the smaller.
function steadyTurnTools(campaign: Campaign, imageEnabled: boolean): unknown[] {
  const outside = turnToolDefinitions(campaign, false, imageEnabled, false, true);
  const named = new Set(outside.map((tool) => tool.function.name));
  const fightOnly = turnToolDefinitions(campaign, true, imageEnabled, false, true).filter((tool) => !named.has(tool.function.name));
  return shareSceneChoices([...outside, ...fightOnly]);
}

function turnToolDefinitions(
  campaign: Campaign,
  inEncounter: boolean,
  imageEnabled: boolean,
  leanTools: boolean,
  steady = false,
): ToolDefLike[] {
  const sheets = listSheets(campaign.id);
  // The GM's clues, secrets and clocks (src/lib/dm/story-tool.ts): marked
  // between fights, only on a table that has any, and not on the trimmed
  // set, which had 2 tokens to spare on the busiest table
  // (scripts/test-enforce-sweep-modelio-schema.mjs, every-family-scares-
  // story). There, as complete_beat in a trimmed fight, story_mark still runs
  // when called by name, a filled clock still reaches the arc as a planned
  // moment, and days still move the clocks that run with time.
  const storyTools = !inEncounter && !leanTools && storyPrepHeld(campaign.id);
  const tools = [
    requestRollTool,
    requestPlayerInputTool,
    // One move_party from the first scene on. The list rides in the prompt's
    // first message, and a narrator that keeps the prompt's start reads the
    // whole prompt again when it changes: the shorter tool of a table with no
    // place yet (issue 548) became this one after the campaign's first
    // move_party, and the opening turn read 33K tokens twice, 199 seconds on
    // a BC-250 (2026-11-14). The handler reads no split into a first move;
    // the compact set still offers the shorter tool (compactTurnTools). So
    // does a fight's trimmed set, which is the one with no room to spare on
    // a 48K window (scripts/test-prompt-window.mjs): a party that moves on in
    // the middle of a round files the place once the fight is over, and the
    // list changes with a fight's start and end anyway.
    leanTools && inEncounter ? firstMovePartyTool : movePartyTool,
    updateLocationTool,
    recordEventTool,
    ...(isStageEnabled(campaign.gameSettings.stages, "recall") ? [recallStoryTool] : []),
    searchLoreTool,
    // Only a campaign with prep cards can answer it (issue #301), or one
    // the GM's clues and clocks are offered at (below), which it lists.
    ...(countPrepCards(campaign.id) || storyTools ? [readCardTool] : []),
    ...(storyTools ? [storyMarkTool] : []),
    writeCampaignNoteTool,
    sendWhisperTool,
    // A beat is closed and a picture painted between rounds: the trimmed set
    // of a fight leaves both out (either still runs when called by name), as
    // the fight's sets leave out the binder. With world simulation, the sound
    // library and pictures all on, they left a 48K window 1,223 tokens above
    // the trimmed profile's floor, under the 1,500 scripts/test-prompt-
    // window.mjs keeps for the next rules fix (gap sweep 2026-11-09).
    ...(campaign.storyArc && !(leanTools && inEncounter) ? [completeBeatTool] : []),
    ...checkTools,
    ...hazardTools,
    // The map itself changing, while one is up (shift-ground.ts). The trimmed
    // set has no room for it: there a part of the map is worked by its name
    // through apply_hazard, and a named pit trap opens a pit. The one list for
    // both sides of a fight always has it: a fight brings its map with it, and
    // the list would change with that. Off a map it refuses itself.
    ...(leanTools || !(steady || getActiveBoard(campaign.id)) ? [] : [shiftGroundTool]),
    ...petTools,
    ...socialTools,
    // What has happened to an NPC's body (src/lib/dm/npc-state-tools.ts).
    // A fight's trimmed set has no room for it, like complete_beat: it still
    // runs when called by name, and through more_tools.
    ...(leanTools && inEncounter ? [] : npcStateTools),
    // In a fight, deeds alone (issue 503): most executions happen there.
    ...relationshipTools(campaign, inEncounter),
    ...(inEncounter ? [] : worldTools),
    // Lifting a load, lifestyles, downtime, diseases, madness and poisons
    // (src/lib/dm/explore-tools.ts). Downtime refuses itself in a fight, so
    // a fight is not offered it: its ~1,100 tokens bought nothing there, and
    // a fight's trimmed set on a 48K window is the one with no room to spare
    // (scripts/test-prompt-window.mjs).
    ...(inEncounter ? exploreTools.filter((tool) => tool.function.name !== "downtime") : exploreTools),
    // Handouts and the quest log are read at the table's pace, not mid-round.
    ...(inEncounter ? [] : binderTools),
    ...(inEncounter ? [] : factionToolsFor(campaign.id, steady)),
    ...(inEncounter ? [] : shopTools),
    ...(inEncounter || !campaign.gameSettings.worldSimulation ? [] : settlementTools),
    // The party's shared pack and common purse. Out of combat only, like
    // the rest of the world tools: nobody rummages in the group kit while
    // initiative is running.
    ...(inEncounter ? [] : partyTools),
    // Effects are offered in and out of combat: a blessing lands mid-fight
    // as often as a curse lands in a throne room.
    ...effectTools,
    // Structured non-combat scenes and mounts are both out-of-combat
    // business: a chase clock and an initiative order are two answers to
    // the same question, and nobody saddles up mid-round.
    ...(inEncounter ? [] : sceneTools),
    // Sound is offered in and out of a fight: a sting lands mid-round as
    // often as a bed changes between them. Silent for a table that has
    // the library switched off, which is why it is gated here rather
    // than left to the handler to refuse.
    ...(campaign.gameSettings.ambienceEnabled ? ambienceTools : []),
    // Mounting and dismounting cost half a turn's movement in a fight
    // (mount-tools.ts), so a rider who is up can get down mid-round; a table
    // with nobody mounted carries neither tool into a fight (issue #424).
    ...(inEncounter && !Object.keys(getMounts(campaign.id)).length ? [] : mountTools),
    // Shields, weapons and things put down or picked up, in and out of a
    // fight (src/lib/dm/gear-tool.ts, issue #424).
    handleItemTool,
    ...encounterTools(inEncounter),
    // Out of a fight a reaction answers only a fall (src/lib/dm/reaction-tools.ts).
    ...(inEncounter || !partyCanSlowAFall(sheets) ? [] : actionTools.filter((tool) => tool.function.name === "use_reaction")),
    // The table's prepared fights, by name, when it has any (#154).
    ...(inEncounter ? [] : preparedEncounterTools(campaign)),
    castBuffTool,
    ...(inEncounter ? [] : restTools),
    ...companionTools(campaign, inEncounter),
    ...(leanTools ? mutationTools.filter((tool) => keptWhenTrimmed(tool.function.name, inEncounter)) : mutationTools),
    // The same picture tool at every table: a pop scare is made by the
    // server from a picture and a startling sting (src/lib/dm/scare.ts), so
    // a table that plays them pays nothing more for it (issue 1343).
    ...(imageEnabled && !(leanTools && inEncounter) ? [generateImageTool] : []),
    ] as ToolDefLike[];
  // A table with no pet is offered no pet's fields (tool-profiles.ts
  // COMPACT_PET_FIELDS), on every profile: request_roll's petName (issue
  // 1219) left a 48K window under the trimmed set's spare room. A call that
  // names one anyway is still read.
  return tableHasPets(sheets) ? tools : tools.map(withoutPetFields);
}

// A pet bound to someone at the table, or a bond a feature owes and nobody
// made yet (pet-build.ts owedBondLines), which opens the tools that make it.
function tableHasPets(sheets: readonly CharacterSheet[]): boolean {
  return sheets.some((sheet) => (sheet.pets?.length ?? 0) > 0 || owedBondLines(sheet).length > 0);
}

// What the tool definitions cost on a call, by the same chars/4 proxy as
// every other block (the local tokenizer measures the JSON at ~4.3 chars a
// token, so the proxy errs slightly high). A fight can start mid-turn and
// swap the set offered, so the larger of the two sets is charged: the prompt
// is packed once, before the first call, and has to leave room for either.
// An agent program is handed the whole catalogue once, in and out of a fight
// alike (dmTurnToolCatalogue), so that is what it is charged.
// Counted by the narrator's own server where it has been asked
// (src/lib/dm/tool-cost.ts measureTurnTools, as the turn opens): the room the
// prompt's blocks get is what the window really has left.
export function dmTurnToolTokens(campaign: Campaign): number {
  const tuning = dmTurnTuning(campaign);
  return toolSetTokens(campaign, tuning.toolProfile, countedOrEstimated(campaign), tuning.steadyTools);
}

const estimatedToolCost = (tools: readonly unknown[]) => estimateTokens(JSON.stringify(tools));

function storyToolEndpoint(campaign: Campaign) {
  const { customBaseUrl, customApiKey, customModel } = campaign.settings;
  return { baseUrl: customBaseUrl, apiKey: customApiKey, model: knownCustomModel(customBaseUrl, customModel) };
}

function countedOrEstimated(campaign: Campaign): (tools: readonly unknown[]) => number {
  if (campaign.settings.textProvider !== "custom") {
    return estimatedToolCost;
  }
  const endpoint = storyToolEndpoint(campaign);
  return (tools) => measuredToolTokens(endpoint, tools) ?? estimatedToolCost(tools);
}

// Asks the narrator's server what this turn's tool sets cost, before the
// prompt is packed against them. Each set is asked once and kept, so only
// the first turn after a start waits on it, and a server that cannot count
// leaves the estimate in place.
export async function measureTurnTools(campaign: Campaign): Promise<void> {
  if (campaign.settings.textProvider !== "custom") {
    return;
  }
  const endpoint = storyToolEndpoint(campaign);
  const tuning = dmTurnTuning(campaign);
  await Promise.all(turnToolSets(campaign, tuning.toolProfile, tuning.steadyTools).map((tools) => measureToolTokens(endpoint, tools)));
}

// What the turn changes for the table's model: the trimmed or the compact
// tool set on a window the full set would crowd, no thinking request for a
// model that does not reason (src/lib/dm/model-tuning-logic.ts). Judged
// against the full and the trimmed sets, by the estimate: which profile a
// window gets is the same on every server and from the first turn, whatever
// a server later counts.
export function dmTurnTuning(campaign: Campaign): ModelTuning {
  return modelTuningFor(
    campaign,
    toolSetTokens(campaign, "full", estimatedToolCost),
    toolSetTokens(campaign, "lean", estimatedToolCost),
    toolSetTokens(campaign, "full", estimatedToolCost, true),
  );
}

// The tool lists a turn on this profile may send, of which the larger is
// charged. An agent program's catalogue is not among them: it is handed over
// once and never rendered by a chat template.
function turnToolSets(campaign: Campaign, profile: ToolProfile, steady = false): unknown[][] {
  const imageEnabled = campaign.settings.imageGenerationEnabled && campaign.settings.autoImages;
  if (steady && profile === "full") {
    return [steadyTurnTools(campaign, imageEnabled)];
  }
  if (profile === "compact") {
    // The compact set the table's state offers now.
    const sheets = listSheets(campaign.id);
    const inEncounter = Boolean(getActiveEncounter(campaign.id));
    return [compactTurnTools(campaign, inEncounter, imageEnabled, profileSignals(campaign, sheets, inEncounter), []).tools];
  }
  const leanTools = profile === "lean";
  return [dmTurnTools(campaign, false, imageEnabled, leanTools), dmTurnTools(campaign, true, imageEnabled, leanTools)];
}

function toolSetTokens(campaign: Campaign, profile: ToolProfile, cost: (tools: readonly unknown[]) => number, steady = false): number {
  const imageEnabled = campaign.settings.imageGenerationEnabled && campaign.settings.autoImages;
  // A program on the compact profile (HarnessAdapter.reducedTools) is
  // served each call's compact set, so it is charged like any compact call.
  if (campaign.settings.textProvider === "harness" && profile !== "compact") {
    return estimateTokens(JSON.stringify(toMcpTools(dmTurnToolCatalogue(campaign, imageEnabled, profile === "lean"))));
  }
  const sets = turnToolSets(campaign, profile, steady).map(cost);
  if (profile === "compact") {
    // And room for the largest group a more_tools call could open. A fight
    // that starts mid-turn grows the set; the call after it is fitted again
    // (src/lib/dm/turn-fit.ts), so the transcript gives way then rather than
    // on every quiet turn.
    return sets[0] + largestGroupTokens(campaign, imageEnabled);
  }
  return Math.max(...sets);
}

// ---- the compact profile (src/lib/dm/tool-profiles.ts) ----

// What the table holds now, for the groups a compact call opens unasked.
export function profileSignals(campaign: Campaign, sheets: readonly CharacterSheet[], inEncounter: boolean): ProfileSignals {
  const encounter = inEncounter ? getActiveEncounter(campaign.id) : null;
  return {
    inEncounter,
    shopOpen: !inEncounter && Boolean(shopsBlock(campaign)),
    mounts: Object.keys(getMounts(campaign.id)).length > 0,
    trackedNpcs: !inEncounter && listNpcs(campaign.id).some((npc) => !npc.archived && !npc.companionSheetId),
    // A bond a feature owes and nobody made yet opens the tools that make it
    // (pet-build.ts owedBondLines).
    pets: tableHasPets(sheets),
    scene: !inEncounter && Boolean(getSceneTracker(campaign.id)),
    quests: !inEncounter && listQuests(campaign.id).length > 0,
    legendary: encounter
      ? listEnemies(encounter.id).some((enemy) => enemy.stats.traits.some((trait) => /\b(legendary|lair) actions?\b/i.test(trait)))
      : false,
    caster: sheets.some(casts),
    // An NPC is ready to make a romantic move (issue 501): its tool is
    // offered while the window is open; and while a step asked in a fight
    // waits for its answer (issue 640).
    advanceReady: !inEncounter && (advanceWindowOpen(campaign) || romanceAnswerOwed(campaign)),
    // A faction is being dealt with, by name in any language, or a closed
    // chapter asks for its standing to be settled (issue 870): left to the
    // English word "faction", the tools were never offered.
    factions: factionsInPlay(campaign.id),
    // The board keeps a creature, a marker or a door from the players: the
    // tool that shows it is offered, so the GM can (board-secrets.ts).
    boardSecrets: boardSecretsNow(campaign.id),
  };
}

// The tools a compact call offers: the core and the open groups, with their
// descriptions cut to the first sentence, and more_tools for the rest.
export function compactTurnTools(
  campaign: Campaign,
  inEncounter: boolean,
  imageEnabled: boolean,
  signals: ProfileSignals,
  opened: Iterable<ToolGroupId>,
): { tools: unknown[]; offered: Set<string>; closed: ToolGroupId[] } {
  // Before the table has any place, move_party goes without partOf, a bearing
  // or a split (firstMovePartyTool): the first scene of a 16K table has no
  // room to spare for them, and a compact call's tools follow the moment
  // anyway, so nothing is read again for the change.
  const placed = Boolean(getCurrentLocation(campaign.id));
  // Hiding and showing what is on the board, while one is up, in a group
  // that opens while it keeps something (board-secrets.ts). Only here: the
  // compact set has the room, and a larger window shows what is found
  // through the calls it already makes, its trimmed set having none to give.
  const boardTools = getActiveBoard(campaign.id) ? [hideOrRevealTool as ToolDefLike] : [];
  const full = [...turnToolDefinitions(campaign, inEncounter, imageEnabled, false), ...boardTools].map((tool) =>
    !placed && tool.function.name === "move_party" ? (firstMovePartyTool as unknown as ToolDefLike) : tool,
  );
  const names = full.map((tool) => tool.function.name);
  const offered = compactToolNames(names, signals, opened);
  const closed = closedGroups(names, offered);
  const selected = shareSceneChoices(full.filter((tool) => offered.has(tool.function.name)));
  return {
    tools: [...selected.map((tool) => compactTool(signals.pets ? tool : withoutPetFields(tool))), ...(closed.length ? [moreToolsTool(closed)] : [])],
    offered,
    closed,
  };
}

// The richest compact set this call's window holds: every open group; else
// only the group opened last (the players' words may have opened others);
// in a fight, else that set without what a round can spare; else the
// essentials beside that group and the tools this turn has already
// called (an Extra Attack's second pc_attack, a second roll), with every
// other group one more_tools call away. Asked of the window before the call
// (model.ts fitsStoryWindow), so a group opened on a small window is offered
// rather than refused for room. fits is false when not even the narrowest
// set leaves the reply its room.
// A fight begun in this turn, with a player's own character up and no enemy
// owed an action: the call that follows narrates the opening and stops, and
// nothing in it needs the fight's tools. It keeps the list the turn's calls
// were sent instead, because the tools ride in the prompt's first message
// and llama.cpp reuses a cache only up to where a message starts (Qwen's
// hybrid layers, gpt-oss's sliding window): a new list there made the
// server read the whole prompt again, 48K tokens and 93 seconds on
// 2026-10-23, about two minutes on a BC-250. Enemies due (who act first, or
// in the round the party lost) and an AI companion up need enemy_attack and
// pc_attack, so those get the fight's list. The next turn starts with the
// fight's rules and tools either way.
function keepsToolsThroughFightStart(encounter: Encounter, sheets: readonly CharacterSheet[]): boolean {
  if (enemiesDue(encounter).length) {
    return false;
  }
  if (!encounter.orderReady) {
    return true;
  }
  const up = encounter.order[encounter.turnIndex];
  return up?.kind === "pc" && !sheets.find((sheet) => sheet.id === up.characterId)?.isCompanion;
}

function compactToolsThatFit(
  campaign: Campaign,
  turn: DmTurn,
  inEncounter: boolean,
  imageEnabled: boolean,
  sheets: readonly CharacterSheet[],
): { tools: unknown[]; fits: boolean } {
  const signals = profileSignals(campaign, sheets, inEncounter);
  const intent = (turn.contextTrace?.profile?.intent ?? []) as ToolGroupId[];
  const opened = (turn.contextTrace?.profile?.opened ?? []) as ToolGroupId[];
  const last = opened.at(-1);
  const variants: unknown[][] = [compactTurnTools(campaign, inEncounter, imageEnabled, signals, [...intent, ...opened]).tools];
  // Out of a fight the groups the moment opened outrank the lookups.
  if (!inEncounter && (intent.length || opened.length)) {
    const spare = new Set(EXPLORE_SPARE_TOOLS);
    variants.push((variants[0] as ToolDefLike[]).filter((tool) => !spare.has(tool.function.name)));
  }
  if (intent.length || opened.length > 1) {
    variants.push(compactTurnTools(campaign, inEncounter, imageEnabled, signals, last ? [last] : []).tools);
  }
  if (inEncounter) {
    const spare = new Set(COMBAT_SPARE_TOOLS);
    variants.push((variants.at(-1) as ToolDefLike[]).filter((tool) => !spare.has(tool.function.name)));
  }
  // A retired name the turn called stands for the tool that took its place.
  const called = turn.conversation.flatMap((message) =>
    message.role === "assistant" && Array.isArray(message.tool_calls)
      ? message.tool_calls.map((call) => offeredAs((call as { function?: { name?: string } }).function?.name ?? ""))
      : [],
  );
  const wanted = new Set([
    ...ESSENTIAL_TOOLS,
    ...(inEncounter ? ESSENTIAL_COMBAT_TOOLS : []),
    ...(last ? TOOL_GROUPS[last].tools : []),
    ...called,
  ]);
  wanted.delete(MORE_TOOLS);
  const full = turnToolDefinitions(campaign, inEncounter, imageEnabled, false);
  const names = full.map((tool) => tool.function.name);
  const offered = new Set(names.filter((name) => wanted.has(name)));
  variants.push([...full.filter((tool) => offered.has(tool.function.name)).map(compactTool), moreToolsTool(closedGroups(names, offered))]);
  const options = turnCallOptions(campaign, turn, "turn");
  const fitting = variants.find((tools) => fitsStoryWindow(campaign.settings, turn.conversation, { ...options, tools }));
  return { tools: fitting ?? variants.at(-1)!, fits: Boolean(fitting) };
}

function largestGroupTokens(campaign: Campaign, imageEnabled: boolean): number {
  const all = toolDefinitions(campaign, imageEnabled, false);
  let largest = 0;
  for (const group of Object.values(TOOL_GROUPS)) {
    const tools = all.filter((tool, index) => group.tools.includes(tool.function.name) && all.findIndex((other) => other.function.name === tool.function.name) === index);
    largest = Math.max(largest, estimateTokens(JSON.stringify(tools.map(compactTool))));
  }
  return largest;
}

// A more_tools call: the group opened for the rest of the turn, with the
// rules that explain it, or one tool's full instructions.
function handleMoreTools(campaign: Campaign, turn: DmTurn, imageEnabled: boolean, rawArguments: string): ToolResult {
  const { group, tool } = readMoreToolsCall(rawArguments);
  if (!group && !tool) {
    return { error: `Name a group (${Object.keys(TOOL_GROUPS).join(", ")}) or a tool.`, retry: true };
  }
  const all = toolDefinitions(campaign, imageEnabled, false);
  const result: Record<string, unknown> = { ok: true };
  if (group) {
    const profile = (turn.contextTrace ??= { limitTokens: 0, promptTokens: 0, blocks: [] }).profile ?? { name: "compact" as const };
    profile.opened = [...new Set([...(profile.opened ?? []), group])];
    turn.contextTrace.profile = profile;
    result.opened = group;
    result.tools = TOOL_GROUPS[group].tools.filter((name) => all.some((entry) => entry.function.name === name));
    result.note = "These are offered from your next reply on: call the one the moment needs now.";
    // The rules that explain the group ride with it: its lines of the core
    // rules, and the table's own companion or relationship rules.
    const companions = companionMode(campaign);
    const guidance = [
      groupGuidance(group, tracksAmmunition(campaign)),
      group === "companions" && companions !== "off" ? companionRules(campaign, companions) : "",
      group === "relationships" && campaign.gameSettings.relationships !== "off"
        ? `${relationshipRules(campaign.gameSettings.romance !== "off", souredLeaving(campaign))}\n\n${tableConscienceRules(campaign, listSheets(campaign.id))}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    if (guidance) {
      result.rules = guidance;
    }
  }
  if (tool) {
    // A retired name reads the instructions of the tool that took its place.
    const found = all.find((entry) => entry.function.name === offeredAs(tool));
    result.help = found ? toolHelp(found) : `There is no action called "${tool}".`;
  }
  return result;
}

// Every tool a turn could offer at any point, in or out of a fight. An agent
// program reads its tool list once, when it starts (src/lib/harness/bridge.ts),
// so a turn that starts a fight must already have the combat tools on it; the
// bridge refuses any call the loop is not offering at that moment.
export function dmTurnToolCatalogue(campaign: Campaign, imageEnabled: boolean, leanTools: boolean): unknown[] {
  return shareSceneChoices(toolDefinitions(campaign, imageEnabled, leanTools));
}

// Individual tool help, group sizing and argument validation need complete
// schemas even when the narrator sees the scene choices on another tool.
function toolDefinitions(campaign: Campaign, imageEnabled: boolean, leanTools: boolean): ToolDefLike[] {
  return [
    ...turnToolDefinitions(campaign, false, imageEnabled, leanTools),
    ...turnToolDefinitions(campaign, true, imageEnabled, leanTools),
  ];
}

// Each tool's published fields, by name, for the argument door: what a
// field's kind is does not change from table to table, so it is read from
// the first catalogue that offers the tool and kept.
const toolFieldsByName = new Map<string, { properties: Record<string, DoorField>; required: readonly string[] }>();
function toolFields(campaign: Campaign, name: string): { properties: Record<string, DoorField>; required: readonly string[] } {
  if (!toolFieldsByName.has(name)) {
    const offered = [...toolDefinitions(campaign, true, false), readCardTool, runPreparedEncounterTool, completeBeatTool, recallStoryTool, shiftGroundTool] as ToolDefLike[];
    for (const tool of offered) {
      const { properties, required } = (tool.function.parameters as { properties?: Record<string, DoorField>; required?: readonly string[] } | undefined) ?? {};
      if (properties && !toolFieldsByName.has(tool.function.name)) {
        toolFieldsByName.set(tool.function.name, { properties, required: required ?? [] });
      }
    }
  }
  return toolFieldsByName.get(name) ?? { properties: {}, required: [] };
}

// The arguments of one GM tool call as every gate and handler reads them:
// null and "" read as absent, a list of one where a list is asked, a
// character's name read as their id, a list of ids refused at the first one
// that names nobody (src/lib/dm/arg-coerce.ts doorArgs says why). The
// model's calls (resolveModelCall below) and the console's and agent
// programs' (invoke-dispatch.ts dispatchCall) pass it, once each.
export function modelCallArguments(
  campaign: Campaign,
  name: string,
  rawArguments: string,
  sheets: readonly CharacterSheet[],
): { rawArguments: string } | { refusal: ToolResult } {
  // Whose own turn it is, for a call that left its required characterId out:
  // nobody's of the party while the enemies before them still act
  // (held-turn.ts ownTurnOf).
  const fight = getActiveEncounter(campaign.id);
  const actor = fight ? sheets.find((sheet) => ownTurnOf(fight, sheet.id)) : undefined;
  return doorArgs(rawArguments, {
    ...toolFields(campaign, name),
    sheets,
    alsoNames: (key, ref, args) => sideAllyInList(campaign.id, name, key, ref, args),
    whoseTurn: actor ? `It is ${actor.name}'s turn.` : "",
    unlisted: name === "cast_buff" ? NPC_CAST : "",
  });
}

// One casting of a healing spell over a list of creatures, as the one call it
// is: the list whole, each entry read as modelCallArguments reads a call (a
// creature's name as their id). Null for any other list, which its caller
// splits into a call for each entry (action-parts-logic.ts listedCalls).
//
// Split, the entries shared what the first one paid in memory, and a roll
// that held one entry ran it again alone, where it paid for the casting a
// second time: so a caster on physical dice had a list's dice thrown for
// them (issue 902). Whole, the call is gated, counted and held once, as a
// pc_attack with several attacks is, and its handler resolves the entries
// (mutations.ts healList), each creature's roll asked in turn.
export function oneCastingCall(
  campaign: Campaign,
  name: string,
  rawArguments: string,
  each: readonly Record<string, unknown>[],
  sheets: readonly CharacterSheet[],
): { rawArguments: string } | { refusal: ToolResult } | null {
  if (!oneCasting(name, each) || !healListRolledByServer(each)) {
    return null;
  }
  const { key } = PART_LISTS[name];
  const shared = Object.fromEntries(Object.entries(JSON.parse(rawArguments) as Record<string, unknown>).filter(([field]) => field !== key));
  const entries: Record<string, unknown>[] = [];
  for (const one of each) {
    const door = modelCallArguments(campaign, name, JSON.stringify(one), sheets);
    if ("refusal" in door) {
      return door;
    }
    // What the entry says beside the list's own fields.
    const read = JSON.parse(door.rawArguments) as Record<string, unknown>;
    entries.push(Object.fromEntries(Object.entries(read).filter(([field, value]) => JSON.stringify(shared[field]) !== JSON.stringify(value))));
  }
  return { rawArguments: JSON.stringify({ ...shared, [key]: entries }) };
}

// Whether a set of tools takes a call by this name: one it offers, or a
// retired name whose merged tool it offers (issue #471), which a stored turn
// or an agent program may still send.
function offersTool(tools: unknown[], name: string): boolean {
  return acceptsCall((wanted) => tools.some((tool) => (tool as { function?: { name?: string } })?.function?.name === wanted), name);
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
  publishEphemeral(campaignId, "dm_draft_reset", { text: turn.narrationParts.join("\n\n").trim() });
}

async function runAdvance(context: TurnContext, turn: DmTurn) {
  const { campaign, sheets, sheetsById } = context;
  const campaignId = campaign.id;
  // Where the story stood when this run began, for the stall clock.
  const markBefore = storyMarkFor(campaignId);
  let failed = "";
  let spotlightSet = false;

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
  // worth of story, chapter-close.ts weighs it so), and whether the DM
  // claimed a beat the checklist refused (chapter-close.ts checks the
  // checklist against play right away instead of on its cadence).
  let beatGated = false;
  let beatClaimed = false;
  // Whisper cap is per advance() run, not persisted: a resumed turn simply
  // gets a fresh allowance, which the bounded call loop keeps small.
  let whisperCount = 0;
  // One suggested note per advance() run keeps the DM from papering the
  // lead's approval queue in a single reply.
  let noteCount = 0;
  // One shot at fixing a fight announced in prose without start_encounter; a
  // model that ignores the correction keeps its text rather than looping.
  let encounterNudged = false;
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
  // And for words a player said aloud that the telling passes over while it
  // answers another's line (left-out-logic.ts).
  let leftOutNudged = false;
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
    const read = itemsReadable(campaign, sheets, saidThisTurn) ? readItemMoves(campaign, { label: `turn ${turn.id}`, text, sheets, words: saidThisTurn }) : Promise.resolve([]);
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
  // One shot at a reply that was only the model's plan, not narration (the
  // reader's aside claims: src/lib/dm/claims-logic.ts).
  let planNudged = false;
  // One shot at a reply that wrote a roll as text and called nothing
  // (writtenRollCorrection).
  let rollTextNudged = false;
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
  const holdBack = () => {
    const narration = turn.narrationParts.pop();
    if (narration) {
      withheld = { narration, read: partReads.get(narration) ?? null };
    }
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

  while (turn.callIndex < MAX_MODEL_CALLS) {
    settleDraft();
    // A stopped turn makes no further call: it unwinds into its halted
    // notice (advance) with whatever it already applied kept.
    assertJobLive();
    // The list the turn's calls were sent holds for the turn. It rides in
    // the prompt's first message, and a narrator that keeps the prompt's
    // start reads the whole prompt again when it changes (33K to 42K tokens,
    // 80 to 125 seconds each on a BC-250, 2026-11-14): so only a fight
    // starting or ending in the turn builds it anew, and a fight's start
    // not even then when keepsToolsThroughFightStart covers it.
    const encounterNow = getActiveEncounter(campaignId);
    const inEncounter = Boolean(encounterNow);
    const sentBefore = sentTools;
    const keptTools: unknown[] | null =
      !compact &&
      sentBefore &&
      (sentBefore.noFight === !inEncounter || (sentBefore.noFight && encounterNow && keepsToolsThroughFightStart(encounterNow, sheets)))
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
      toolsSentByTurn.set(turn.id, tools);
    }
    const resolvesCard = direct.length > 0 && turn.callIndex === 0;
    const callTask = resolvesCard ? "card" : toolsClosed ? "turn_without_tools" : "turn";
    if (toolsClosed) {
      console.warn(`[dm-turn] call ${turn.callIndex}: no compact tool set leaves the reply room in this window; this call narrates without tools.`);
    }
    // The call that narrates with no tools is told first what the turn was
    // refused and never made good, so it does not tell it as done
    // (refused-calls-logic.ts undoneLine): once, and only on such a turn.
    if (finalCall && !resolvesCard) {
      const undone = undoneLine(turnCalls(turn.conversation, []), [...sheets, ...(encounterNow ? listEnemies(encounterNow.id).map((enemy) => ({ id: enemy.id, name: enemy.displayName })) : [])]);
      if (undone && !turn.conversation.some((message) => message.role === "user" && message.content === undone)) {
        turn.conversation.push({ role: "user", content: undone });
      }
    }
    // Fresh reasoning-artifact filter per model call; each call is its own
    // stream. Withheld trailing text is flushed after the call completes.
    const filter = createStreamingArtifactFilter();
    const closers = createOrphanCloserFilter();
    const batcher = createDeltaBatcher((text) => {
      shown += text;
      narrationShown(campaignId, turn.id);
      publishEphemeral(campaignId, "dm_delta", { text });
    });
    // The narrator may be reading this turn's first message ahead
    // (src/lib/dm/turn-warmup.ts): the same one is waited for, another is
    // stopped. Either way it is the one the narrator holds after this call.
    const firstMessage = turn.conversation[0];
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
    let slot: number | undefined;
    let opening: { key: string; fight?: string } | undefined;
    if (!resolvesCard && firstMessage?.role === "system" && typeof firstMessage.content === "string") {
      const head = turnHeadKey(campaign.settings, firstMessage.content, tools);
      await settleTurnWarmup(campaignId, head);
      if (rulesFollowTools && !toolsClosed) {
        // A card the engine resolved stood in for the first reply: the call
        // after it is the turn's first to the narrator.
        const opens = turn.callIndex === (direct.length > 0 ? 1 : 0);
        slot = await readyTurnHead(campaign.settings, campaignId, head, opens);
        const second = turn.conversation[1]?.content;
        opening = opens ? { key: head, ...(typeof second === "string" && second.startsWith(THIS_FIGHT_HEADING) ? { fight: second } : {}) } : undefined;
      }
      noteTurnHead(campaignId, head);
    }
    // The card's own tool call stands in for the first reply: the engine
    // resolves it below exactly as a call the model made, and the next call
    // narrates from the result (directCard).
    // After long tool exchanges the last instruction and tool outputs are
    // often English. Repeat the table language on each actual narrator call,
    // without saving duplicate instructions in the campaign conversation.
    const proseLanguage = languageDirective(campaign.gameSettings.tableLanguage);
    const narratorMessages = proseLanguage
      ? [...turn.conversation, { role: "user" as const, content: proseLanguage }]
      : turn.conversation;
    const reply: DmCallResult = resolvesCard ? cardReply(direct) : await requestDmMessage(campaign.settings, narratorMessages, {
      tools,
      harness: {
        campaignId,
        catalogue: dmTurnToolCatalogue(campaign, imageEnabled, leanTools),
        turn: true,
        // The reminder above is this call's alone; the program is kept
        // under the turn's own conversation (issue 1308).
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
      thinking: !finalCall && tuning.thinking && !(turn.callIndex === 0 && !inEncounter && companionQuestionTurn(context, turn)),
      // A small model's thought is cut and the call asked again without it
      // when it runs long, on a server that sets no budget of its own.
      ...(tuning.briefRules ? { reasoningBudgetChars: SMALL_MODEL_REASONING_CHARS } : {}),
      onDelta: (text) => {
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
    noteTurnCall(turn, callTask, tools, reply);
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
    if (lastReplyEmpty && !finalCall && !emptyRetried) {
      emptyRetried = true;
      continue;
    }
    turn.callIndex += 1;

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
    // not moved on from, and a call is left to pass it in.
    const clockOpen =
      replyRead &&
      !inEncounter &&
      !clockNudged &&
      turn.callIndex < MAX_MODEL_CALLS - 1 &&
      !passedTime(turn.conversation, structuredCalls) &&
      turnClockMinutes(campaignId, turn.id) < 60 &&
      !sheets.some((sheet) => justRested(campaignId, sheet.id));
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
    const askedUnrolled = (sent: readonly string[]) =>
      checksAskedUnrolled(
        sheets
          .filter((sheet) => !aiPlaysSheet(campaign, sheet))
          .map((sheet) => ({
            characterId: sheet.id,
            name: sheet.name,
            lines: linesOf(context, turn, sheet.id).filter((line) => !line.intent?.card).map((line) => line.content),
          })),
        [...turnCalls(turn.conversation, []), ...sent.map((name) => ({ name, result: null }))],
        turn.rollIds.length,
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
        ? askedCheckRolls(askedUnrolled([...structuredCalls, ...proseRolls.calls].map((sent) => sent.name)))
            .filter((roll) => !sheetsById.get(roll.characterId)?.pets?.length)
            .map((roll, at) => ({ id: `asked-roll-${at}`, name: "request_roll", rawArguments: JSON.stringify({ kind: "skill_check", ...roll }) }))
        : [];
    if (askedRolls.length) {
      askedCheckNudged = true;
    }
    const salvagedCalls = [...xmlSalvage.calls, ...writtenSalvage.calls, ...jsonSalvage.calls, ...salvage.calls, ...proseRolls.calls, ...askedRolls];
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
    const toolCalls = [...extractToolCalls(message?.tool_calls), ...salvagedCalls];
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
    const narration = withoutOrphanClosers(
      withoutAsides(prose, read ? claims : finalCall && prose ? await readAsides(campaign, sheets, turn, prose) : [], campaign.gameSettings.tableLanguage),
    );
    // Nothing of the story left: the reply was only the model's plan. Beside
    // tool calls nothing of it is kept, and the turn owes the narration of
    // what those calls did (needsFollowUp below); with none, it is sent back
    // once (planNudged). On the final call it is simply not kept.
    const planOnly = Boolean(prose) && !narration;
    const planBesideCalls = planOnly && toolCalls.length > 0 && !finalCall;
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

    const accepted = new Set<(typeof toolCalls)[number]>();
    // The calls the engine ran and turned down, which tick no waypoint.
    const refused = new Set<(typeof toolCalls)[number]>();
    // A call sent after the roll that decides it waits for the result, as a
    // thing or coin does (audit 2026-12-06 E3, roll-order-logic.ts): a failed
    // Stealth roll left the party in the vault it was sneaking into, the
    // quest done and the XP awarded. Held here, ahead of the bookkeeping
    // below, which ran such a call before the roll whatever their order; a
    // held call ticks no waypoint. Read under the names the engine reads.
    const heldAfterRoll = new Map<object, ToolError>();
    for (const [at, error] of callsAfterRoll(
      toolCalls.map((toolCall) => {
        const merged = mergedCallText(toolCall.name, toolCall.rawArguments);
        return { name: merged.name, args: argsObject(merged.rawArguments) };
      }),
      (name) => Boolean(getNpcByName(campaignId, name)),
    )) {
      heldAfterRoll.set(toolCalls[at], error);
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
    for (const locationCall of locationCalls) {
      if (heldAfterRoll.has(locationCall)) {
        continue;
      }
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
      } else {
        refused.add(locationCall);
      }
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
    for (const eventCall of eventCalls) {
      if (heldAfterRoll.has(eventCall)) {
        continue;
      }
      eventResults.set(
        eventCall.id ?? "record_event",
        handleRecordEvent(campaign, eventCall.rawArguments, sheets, sheetsById),
      );
    }
    // set_npc is bookkeeping like record_event: it runs here, before the
    // follow-up decision, so a roster entry sent beside narration is never
    // dropped for want of a follow-up call.
    const setNpcResults = new Map<string, Record<string, unknown>>();
    for (const npcCall of setNpcCalls) {
      if (heldAfterRoll.has(npcCall)) {
        continue;
      }
      const result = handleSetNpc(campaign, npcCall.rawArguments);
      setNpcResults.set(npcCall.id ?? "set_npc", result);
      if (!("error" in result)) {
        accepted.add(npcCall);
      } else {
        refused.add(npcCall);
      }
    }
    const npcStateResults = new Map<string, Record<string, unknown>>();
    for (const stateCall of npcStateCalls) {
      if (heldAfterRoll.has(stateCall)) {
        continue;
      }
      const result = handleNpcState(campaign, stateCall.rawArguments);
      npcStateResults.set(stateCall.id ?? "npc_state", result);
      if (!("error" in result)) {
        accepted.add(stateCall);
      } else {
        refused.add(stateCall);
      }
    }
    // Waypoints tick before the beat is judged, so an arrival and the beat
    // it lands in the same reply resolve in order (issue #31). The location
    // calls above already ran; the rest of the tools tick again below, and a
    // step only a call refused there named is opened again (settleEarlyTicks).
    const beatBefore = markActiveBeat(campaignId);
    await tickWaypointsFromCalls(campaignId, toolCalls, { enemyNames: foesBefore, accepted, refused });
    const beatResults = new Map<string, Record<string, unknown>>();
    for (const beatCall of beatCalls) {
      if (heldAfterRoll.has(beatCall)) {
        continue;
      }
      const outcome = handleCompleteBeat(campaignId, beatCall.rawArguments, beatCompleted);
      beatCompleted = beatCompleted || outcome.completed;
      beatGated = beatGated || (outcome.completed && outcome.gated);
      beatClaimed = beatClaimed || (!outcome.completed && outcome.gated);
      beatResults.set(beatCall.id ?? "complete_beat", outcome.result);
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
    if (inputCalls.length && !spotlightSet && !fightOwnsFloor(campaignId)) {
      const named = parseSpotlightSheets(inputCalls[0].rawArguments, sheets, sheetsById);
      if (named) {
        const floor = spotlightOn(named.sheets, named.prompt, campaign.gameSettings.multiCharacter === "all_active");
        setFloor(campaignId, floor);
        publishPersisted(campaignId, "floor_changed", { floor });
        spotlightSet = true;
      }
    }

    // What a bookkeeping call already returned above, before the follow-up
    // decision: these ran first because the beat check and the narration
    // link depend on them. Null for a call that resolves below.
    const ranAbove = (
      toolCall: { id?: string; name: string },
      inFight: boolean,
      narrateNow: boolean,
    ): ToolResult | null => {
      // A call held for the roll before it did not run, here or below.
      const waits = heldAfterRoll.get(toolCall);
      if (waits) {
        return waits;
      }
      switch (toolCall.name) {
        case "request_player_input":
          return playerInputResult(spotlightSet, inFight, narrateNow);
        case "generate_image":
          return { ok: true, note: "The picture is queued with this turn." };
        case "move_party":
        case "update_location":
          return locationResults.get(toolCall.id ?? toolCall.name) ?? { ok: true };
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

    // Location-only calls with narration already in hand are pure
    // bookkeeping (applied above); the turn can end without another call.
    const needsFollowUp =
      rollCalls.length > 0 ||
      checkCalls.length > 0 ||
      hazardCalls.length > 0 ||
      petCalls.length > 0 ||
      socialRollCalls.length > 0 ||
      // Every relationship call reports an outcome (how the deed landed, a
      // yes, a refusal) the model must narrate from rather than guess at.
      relationshipCalls.length > 0 ||
      worldCalls.length > 0 ||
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
      !finalCall && !attemptNudged && !inEncounter && read && keptProse() ? uncheckedAttempt(claims, rollsMade(turn.conversation, sheets)) : null;
    // A check a player asked for by name that nothing this turn rolled
    // (issue 1219). A turn that rolled any die or called a check's tool
    // answered it, with the dice or the engine's refusal; a character the AI
    // plays asks nothing of it. Sent back only while a call is left to roll
    // it in.
    const checksUnrolled = (sent: readonly string[]) => (!finalCall && toolsLeft && !askedCheckNudged && keptProse() ? askedUnrolled(sent) : []);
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
          holdBack();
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
      if (
        !finalCall &&
        !repeatNudged &&
        !toolCalls.length &&
        narration &&
        turn.narrationParts[turn.narrationParts.length - 1] === narration &&
        repeatsEarlierNarration(narration, earlierNarrations())
      ) {
        repeatNudged = true;
        turn.narrationParts.pop();
        turn.conversation.push({ role: "assistant", content: visibleText || "", ...carried });
        turn.conversation.push({ role: "user", content: REPEATED_NARRATION_PROMPT });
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
        holdBack();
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
        holdBack();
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
      // A fight the prose ended is not over either: the board keeps the
      // initiative, the turn and the foes (issue 1316). Held back the same
      // way, once a turn, and the model is sent to end_encounter or to tell
      // the moment again with the fight still on. The encounter is looked up
      // again: the server ends a fight itself (the whole party dead), and
      // one it ended needs no call.
      if (!finalCall && toolsLeft && !endNudged && inEncounter && keptProse() && fightEnded(claims) && getActiveEncounter(campaignId)) {
        endNudged = true;
        holdBack();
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
        holdBack();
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
        holdBack();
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
        holdBack();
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
        holdBack();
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
        holdBack();
        turn.conversation.push({
          role: "assistant",
          ...carried,
          content: visibleText || "",
          tool_calls: echoedToolCalls,
        });
        answerRanAbove(fightOwnsFloor(campaignId), false);
        turn.conversation.push({ role: "user", content: unmovedArrivalPrompt(arrival, here, placeAcrossRealms(campaignId, arrival.place)) });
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
        holdBack();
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
      // Words a player said aloud that the telling passes over while it
      // answers another: three wrote a line each, one was rolled for and
      // told, and the two who had spoken were never answered
      // (left-out-logic.ts). The telling stands, and the storyteller is
      // asked once to add the reply those words are owed.
      const passedOver =
        // The reply it asks for needs no tool, so the turn's last call will do.
        !finalCall && turn.callIndex < MAX_MODEL_CALLS && !leftOutNudged && !inEncounter && !getActiveEncounter(campaignId) && keptProse()
          ? leftOut(turn.narrationParts.join("\n"), turnLines(context, turn), stopWordsFor(campaign.gameSettings.tableLanguage))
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
        turn.conversation.push({ role: "user", content: leftOutPrompt(passedOver) });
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
        holdBack();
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
      // A check a player asked for by name ("Can I make a Stealth check?",
      // "my wolf's Perception") that nothing this turn rolled has not been
      // made: the reply told what the wolf noticed and moved the party on,
      // with no dice (issue 1219). Held back, and the model is sent once to
      // roll it and narrate from the result.
      const checksOwed = checksUnrolled(toolCalls.map((toolCall) => toolCall.name));
      if (checksOwed.length) {
        askedCheckNudged = true;
        holdBack();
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
              }).owed,
            )
          : [];
      if (itemsOwed.length) {
        itemNudged = true;
        // Held back as every correction's reply is: the model is asked to
        // tell it again, so when nothing follows it is still the turn's story.
        holdBack();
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
          holdBack();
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
          holdBack();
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
    const withdraw = (): boolean => {
      if (!narration || turn.narrationParts[turn.narrationParts.length - 1] !== narration) {
        return false;
      }
      holdBack();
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
    const handOffsHeld = new Map([...coinBesidePurchases(replyCalls), ...handOffsBesideRolls(replyCalls)]);
    // The first call of this reply that waits on a player's own dice out of
    // a fight (audit 2026-12-06 E4): XP and a quest written as done stood on
    // screen while the die was still in the player's hand. What a roll's
    // result can turn down (roll-order-logic.ts) waits behind it, as behind
    // a check sent before it; a fight's open cards keep their own handling.
    let waitsOnDice: string | null = null;
    let ranCalls = toolCalls.length;
    for (const [at, toolCall] of toolCalls.entries()) {
      // Someone watching for Portent may answer this roll before it is made:
      // this call and those after it wait, in order (src/lib/dm/foresight.ts).
      // The calls already resolved above and those no table offers are answered
      // now, since nothing on resume can.
      const later = toolCalls.slice(at);
      const heldBack = later.filter((call) => offersTool(catalogue, call.name) && ranAbove(call, inputInFight, false) === null);
      if (heldBack[0] === toolCall && parkForWatch(context.campaign, turn, heldBack)) {
        for (const call of later) {
          if (!heldBack.includes(call)) {
            const answer = ranAbove(call, inputInFight, false) ?? { error: `The engine has no action called "${call.name}".`, retry: true };
            turn.conversation.push({ role: "tool", ...(call.id ? { tool_call_id: call.id } : {}), content: JSON.stringify(answer) });
          }
        }
        parkedAny = true;
        ranCalls = at;
        break;
      }
      const holder = turnHolder(campaignId);
      const cardKey = directCardKey(toolCall.id);
      // What a look-up, an ask or a piece of bookkeeping already answered
      // above; null for a call the engine carries out here.
      const above = ranAbove(toolCall, inputInFight, false);
      const outcome: ToolResult =
        (cardKey ? castStopped.get(cardKey) : null) ??
        handOffsHeld.get(at) ??
        above ??
        (waitsOnDice && waitsForRoll(offeredAs(toolCall.name)) ? heldForRoll(offeredAs(toolCall.name), waitsOnDice) : null) ??
        (offersTool(catalogue, toolCall.name)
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
        const held = behind.filter((call) => offersTool(catalogue, call.name) && ranAbove(call, inputInFight, false) === null);
        holdBehindStop(outcome[WATCH_HELD] as string, held);
        for (const call of behind) {
          if (!held.includes(call)) {
            const answer = ranAbove(call, inputInFight, false) ?? { error: `The engine has no action called "${call.name}".`, retry: true };
            turn.conversation.push({ role: "tool", ...(call.id ? { tool_call_id: call.id } : {}), content: JSON.stringify(answer) });
          }
        }
        parkedAny = true;
        ranCalls = at;
        break;
      }
      if (outcome[PARKED]) {
        parkedAny = true;
        if (!getActiveEncounter(campaignId)) {
          waitsOnDice ??= offeredAs(toolCall.name);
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
      const unseen = ((above === null && "error" in outcome) || TOLD_FROM_RESULT.has(offeredAs(toolCall.name))) && withdraw();
      const told =
        narration && (UNSEEN_CHECKS.has(toolCall.name) || rollingBeatCall(toolCall)) && !("error" in outcome)
          ? { ...outcome, table: UNSEEN_CHECK_NOTE }
          : unseen
            ? { ...outcome, table: UNSEEN_REPLY_NOTE }
            : outcome;
      turn.conversation.push({
        role: "tool",
        ...(toolCall.id ? { tool_call_id: toolCall.id } : {}),
        content: JSON.stringify(happened.length ? { ...told, fightEvents: firedEventsNote(happened) } : told),
      });
    }

    // The NPC, item, objective and combat tools ran after the beat check:
    // their waypoints tick now, for the next reply's checklist, and before
    // a park so a resumed turn does not lose them.
    const ran = toolCalls.slice(0, ranCalls).map((call) => credited.get(call) ?? call);
    await tickWaypointsFromCalls(campaignId, ran, { enemyNames: foesBefore, accepted, refused });
    settleEarlyTicks(campaignId, beatBefore, ran, { enemyNames: foesBefore, accepted, refused });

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
    if (deedOwed || asksOwed.length) {
      if (deedOwed) {
        attemptNudged = true;
      } else {
        askedCheckNudged = true;
      }
      withdraw();
      turn.conversation.push({ role: "user", content: deedOwed ? uncheckedAttemptPrompt(deedOwed) : askedCheckPrompt(asksOwed) });
    } else if (arrivalOwed && here) {
      arrivalNudged = true;
      withdraw();
      turn.conversation.push({ role: "user", content: unmovedArrivalPrompt(arrivalOwed, here, placeAcrossRealms(campaignId, arrivalOwed.place)) });
    } else if (timeOwed) {
      clockNudged = true;
      withdraw();
      turn.conversation.push({ role: "user", content: untoldTimePrompt(timeOwed) });
    }

    saveDmTurn(turn);
    setDmStatus(campaignId, "narrating");
  }
  settleDraft();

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
    (finalCallLeaked || finalRepeated || !turn.playerWhisperIds.length)
  ) {
    if (!finalCallLeaked && !finalRepeated && !lastReplyEmpty) {
      // Named in the log: turns that ran pass_time or take_rest reached the
      // table as "The GM had no answer" with nothing to say why (fork PR 1019).
      console.warn(`[dm-turn] turn ${turn.id}: the loop ended after ${turn.callIndex} call(s) with words and no narration; asking once more for the narration.`);
    }
    failed = await narrateAfterToolLeak(context, turn, finalRepeated);
  }
  // Still nothing: the reply a correction held back is the turn's story.
  const kept = withheld as { narration: string; read: PartRead | null } | null;
  if (!failed && !turn.narrationParts.length && kept) {
    console.warn(`[dm-turn] turn ${turn.id}: nothing was told after the correction; the narration it held back stands.`);
    turn.narrationParts.push(kept.narration);
    if (kept.read) {
      partReads.set(kept.narration, kept.read);
    }
    saveDmTurn(turn);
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
      if (translated && !mostlyEnglishNarration(translated, tableLanguage)) {
        turn.narrationParts = [translated];
      } else {
        console.warn(`[dm-turn] turn ${turn.id}: the narration stayed in English after the language retry; it is shown as written.`);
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
          stopWordsFor(tableLanguage),
        );
    // Only where the prose itself makes the line theirs: the reader's
    // speaker alone gave a companion's answers to the player's character.
    // Each line is cut from its own span of the passage, and the passage is
    // read again for the next.
    const cutLines: SpokenLine[] = [];
    const voiced = turn.narrationParts
      .map((part) => {
        let text = part;
        for (const entry of unsaid) {
          const name = entry.speaker.name.trim();
          const found = pcLineCuts(text, entry.line, [name, name.split(/\s+/)[0], ...(entry.speaker.aliases ?? [])].filter(Boolean));
          if (found) {
            cutLines.push(entry);
            text = `${text.slice(0, found.from)}${withoutSentences(text.slice(found.from, found.to), found.pieces)}${text.slice(found.to)}`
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
    recordDeclaredDeeds(campaign, { turn, sheets, deeds: guarded.deeds });
    noteUnrecordedDeeds(campaign, turn.conversation, guarded.deeds);
    // A romantic move or a kindness the story showed and no call recorded:
    // the engine records a declared one, or the GM reads a note next turn
    // (issue 641, src/lib/dm/story-moves-settle.ts).
    settleStoryMoves(campaign, { turn, sheets, claims: [...guarded.deeds, ...(guarded.bonds ?? [])], record: true });
    // A fight the narration that stands ended, or a foe it ran off, with no
    // call left to make it so (issue 1316, src/lib/dm/fight-told.ts): the
    // server makes the call the story made.
    await settleFightTold(campaign, turn, guarded.fight ?? [], (call) => runItemCall(context, turn, call));
    // A fight it started that no call was left to start: a note for the GM's
    // next turn (play-test 2026-12-19, src/lib/dm/fight-told.ts).
    noteUnstartedFight(campaign, turn, guarded.fight ?? []);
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
    // the DM ruled on what they did, but nothing ended it: it ends now. An
    // announcement written by the narrator cannot take the player's turn.
    const waiting = turnOverFor(campaignId, turn);
    const walker = waiting ? sheets.find((sheet) => sheet.id === waiting) : undefined;
    if (waiting && walker && ruledFor(turn.conversation, walker)) {
      const spent = turnAllSpent(campaignId, waiting);
      if (spent || (await readTurnEndInWords(campaign, sheets, turn, waiting))) {
        console.warn(`[dm-turn] turn ${turn.id}: ${spent ? "the turn's action, bonus action and movement are spent" : "the player ended the turn in words"} and nothing ended it; it ends after the narration.`);
        resolveTurnFromPlayerWords(turn, waiting);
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
  finalize(context, turn, failed, spoken);
  if (!failed) {
    giveCardsBack(campaignId, unresolved, callsMade);
    setJobStage("closing_chapter");
    await maybeCloseChapter(campaignId, { beatCompleted, beatGated, beatClaimed });
    if (isStageEnabled(context.campaign.gameSettings.stages, "compaction")) {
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

// The rolls the prompt lists as recent (prompt.ts RECENT_ROLLS_HEADING), and
// so the ones a reply may tell again.
function recentRollsShown(campaignId: string): StoredRoll[] {
  return listRecentRolls(campaignId, 8).filter((roll) => roll.visibility !== "secret").slice(-5);
}

// Every roll the turn has recorded so far: those its own calls made, and
// those written straight to its stored row with no call holding the turn
// (src/lib/dm/roll-record.ts).
function turnRolls(turn: DmTurn): StoredRoll[] {
  const ids = new Set([...turn.rollIds, ...(getDmTurn(turn.id)?.rollIds ?? [])]);
  return [...ids].map((id) => getRoll(id)).filter((roll): roll is StoredRoll => roll !== null);
}

// Marks a call that parked for a player's physical dice: its tool result
// arrives when the turn resumes, so none is written now.
const PARKED = "__turnParked";

// The answers of calls that opened a fight and sent initiative cards: each
// is written now, and the turn then waits on the cards (resolveModelCall).
const CARDS_OUT = new WeakSet<object>();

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
async function answerModelCall(
  context: TurnContext,
  turn: DmTurn,
  toolCall: { id?: string; name: string; rawArguments: string; casting?: OneCasting },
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

async function resolveModelCall(
  context: TurnContext,
  turn: DmTurn,
  toolCall: { id?: string; name: string; rawArguments: string; casting?: OneCasting },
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
  const { name, rawArguments } = routed;
  // At a table in another language, the words of the character this call
  // names are read once before the gates below run (src/lib/dm/player-word.ts).
  await prepareWordFor(campaign, turn, rawArguments, name);
  // The model's damage, healing and binding conditions are the server's to
  // roll (src/lib/dm/ai-gate.ts). The encounter and mutation calls and
  // request_roll below run their handlers directly, so they are held to it
  // here, a capped call once it is past its cap (the gate may roll dice or a
  // save the table sees); the rest reach the gate in dispatchAdjudication,
  // and are not gated twice.
  const gate = () => gateAiCall(name, rawArguments, { campaign, turn, sheetsById });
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
    const result =
      name === "legendary_action" && playsWhole(gated.args)
        ? await dispatchAdjudication(name, gated.args, { campaign, turn, sheets, sheetsById, realDiceUserIds, toolCallId: toolCall.id ?? null })
        : runHeld(campaign, turn, { name, rawArguments: gated.args, toolCallId: toolCall.id ?? null }, () =>
            applyEncounterCall(campaign, turn, name, gated.args, sheets, sheetsById, {
              realDiceUserIds,
              toolCallId: toolCall.id ?? null,
            }).result,
          );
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
        if (last && !last.intent && !saidAloud(last.content) && !last.content.startsWith("(ooc)")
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
    return typeof result.total === "number"
      ? { ...result, note: ROLL_RESULT_NOTE }
      : result;
  }
  const result = await dispatchAdjudication(name, rawArguments, { campaign, turn, sheets, sheetsById, realDiceUserIds, toolCallId: toolCall.id ?? null });
  return isHeldPark(result) ? { [PARKED]: true, ...heldStop(result) } : result;
}

// A held call that stopped for a player watching for Portent (held-call.ts):
// the stop's card, so the loop holds the calls after it behind it.
const WATCH_HELD = "__watchHeld";
function heldStop(result: ToolResult): Record<string, string> {
  const stop = watchStopOf(result);
  return stop ? { [WATCH_HELD]: stop } : {};
}

// Every tool the turn has called so far, from its conversation.
function calledToolNames(conversation: DmTurn["conversation"]): string[] {
  return collectExchanges(conversation).map((exchange) => exchange.name).filter(Boolean);
}

function argsObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// The calls the turn has made, with their arguments and the engine's
// answers, and the calls of the reply being read, which have not run yet.
function turnCalls(conversation: DmTurn["conversation"], pending: readonly ParsedToolCall[]): TurnCall[] {
  return [
    ...collectExchanges(conversation)
      .filter((exchange) => exchange.name)
      .map((exchange) => ({ name: exchange.name, args: argsObject(exchange.arguments), result: exchange.result })),
    ...pending.map((call) => ({ name: call.name, args: argsObject(call.rawArguments), result: null })),
  ];
}

// The player lines this turn answers: every message since the DM last
// spoke, oldest first (issue 570: a card posted before a typed line, or two
// players' cards in a row, were left to the model, which only saw the last
// as a card). System lines are passed over, so the lines a halted turn left
// unanswered are still here for the retry.
function playerLinesSinceDm(campaignId: string): CampaignMessage[] {
  const campaign = getCampaignById(campaignId);
  // Read as the scene reads them: a card played by someone elsewhere in a
  // split party is not this turn's to resolve (party-split-logic.ts).
  const recent = campaign ? sceneHistory(campaign, listRecentMessages(campaignId, 40)) : listRecentMessages(campaignId, 40);
  let from = 0;
  for (let index = recent.length - 1; index >= 0; index -= 1) {
    if (recent[index].authorType === "dm") {
      from = index + 1;
      break;
    }
  }
  return recent.slice(from).filter((message) => message.authorType === "player");
}

// A card's spell mechanics when the content knows them: the resolution names
// the spell's tool and tells a slot spent from a spell cast; the area keeps a
// Fireball aimed at one creature with the model.
function cardMech(context: TurnContext, intent: MessageIntent): SpellMech | null {
  const spell = intent.card === "spell" || intent.card === "reaction" ? intent.spell : undefined;
  return spell ? (spellMechanicsFor({ spell, userIds: spellAuthorsFor(context.campaign) })?.mech ?? null) : null;
}

// A player message's card as the turn answers it, with how its spell
// resolves when the content knows it.
function playedCard(context: TurnContext, message: CampaignMessage & { intent: MessageIntent }): PlayedCard {
  const sheet = message.characterId ? context.sheetsById.get(message.characterId) : undefined;
  return {
    intent: message.intent,
    characterId: message.characterId ?? null,
    name: sheet?.name ?? "The player",
    resolution: cardMech(context, message.intent)?.resolution ?? null,
    messageId: message.id,
  };
}

// The cards behind the actions this turn answers: the player messages since
// the DM last spoke that came from the Hand as an attack or a cast.
// A card the GM already resolved as played from the console (issue 685,
// src/lib/dm/resolve-card.ts) is answered: an AI turn under cover neither
// plays it again nor chases it.
function cardsPlayed(context: TurnContext): PlayedCard[] {
  return playerLinesSinceDm(context.campaign.id).flatMap((message) =>
    message.intent && !message.cardResolvedAt && !message.cardReturned && intentNeedsTool(message.intent) ? [playedCard(context, { ...message, intent: message.intent })] : [],
  );
}

// The short form of a message id a direct card's call carries in its own id
// (cardReply), and the messages whose cards the engine played that way.
const cardCallKey = (messageId: string) => messageId.replace(/-/g, "").slice(0, 12);
const directCardKey = (id: string | undefined) => (id?.startsWith(DIRECT_CALL_ID_PREFIX) ? id.slice(DIRECT_CALL_ID_PREFIX.length).split("_")[0] : null);
function directlyPlayed(conversation: DmTurn["conversation"]): Set<string> {
  const keys = new Set<string>();
  for (const message of conversation) {
    for (const raw of Array.isArray(message.tool_calls) ? message.tool_calls : []) {
      const id = (raw as { id?: unknown }).id;
      if (typeof id === "string" && id.startsWith(DIRECT_CALL_ID_PREFIX)) {
        keys.add(id.slice(DIRECT_CALL_ID_PREFIX.length).split("_")[0]);
      }
    }
  }
  return keys;
}

// The cards the turn must carry out or give back (issue 570): every attack,
// spell and reaction card it answers, and any card the engine played
// straight from the Hand, whose call can come back for a retry. Only lines
// posted before the turn began: a card played while it narrates is the
// next turn's.
function cardsToSettle(context: TurnContext, turn: DmTurn): PlayedCard[] {
  const direct = directlyPlayed(turn.conversation);
  const began = Date.parse(turn.createdAt);
  return playerLinesSinceDm(context.campaign.id).flatMap((message) => {
    if (!message.intent || message.cardResolvedAt || message.cardReturned || Date.parse(message.createdAt) > began) {
      return [];
    }
    return intentNeedsTool(message.intent) || direct.has(cardCallKey(message.id)) ? [playedCard(context, { ...message, intent: message.intent })] : [];
  });
}

// What each character's player wrote in character this turn, before it
// began, under the character's name, and whether it was said aloud
// (left-out-logic.ts). Table talk is no move, and a card is the engine's to
// answer.
function turnLines(context: TurnContext, turn: DmTurn): TurnLine[] {
  const began = Date.parse(turn.createdAt);
  return playerLinesSinceDm(context.campaign.id).flatMap((message) => {
    const sheet = message.characterId ? context.sheetsById.get(message.characterId) : undefined;
    return sheet && !message.intent && !isOocAnswer(message.content) && Date.parse(message.createdAt) <= began
      ? [{ name: sheet.name, content: message.content, spoken: saidAloud(message.content) }]
      : [];
  });
}

// Whether this turn is only a question the players put to a companion who
// is in the scene (dialogue-turn-logic.ts). Never a turn that owes a tool
// call whatever the words say: a card played from the Hand beside the
// question (left out of the lines, it went to a model that was not
// thinking), a whisper waiting for its private answer, a roll the turn is
// held on. Nor a question to a companion who fell, is a summon or is
// elsewhere, as the direct-question path has it: they do not stand there to
// answer.
function companionQuestionTurn(context: TurnContext, turn: DmTurn): boolean {
  if (turn.playerWhisperIds.length || turn.rollIds.length) {
    return false;
  }
  const began = Date.parse(turn.createdAt);
  const lines = playerLinesSinceDm(context.campaign.id).filter((line) => Date.parse(line.createdAt) <= began);
  if (lines.some((line) => line.intent)) {
    return false;
  }
  const elsewhere = elsewhereBySheet(context.campaign.id, context.sheets);
  return companionQuestionOnly(
    lines.map((line) => line.content),
    context.sheets.filter((sheet) => sheet.isCompanion && !sheet.summon && !heroFell(sheet) && !elsewhere.has(sheet.id)).map((sheet) => sheet.name),
    context.campaign.gameSettings.tableLanguage,
  );
}

// The lines a character's player posted this turn, before it began.
function linesOf(context: TurnContext, turn: DmTurn, characterId: string): CampaignMessage[] {
  const began = Date.parse(turn.createdAt);
  return playerLinesSinceDm(context.campaign.id).filter((message) => message.characterId === characterId && Date.parse(message.createdAt) <= began);
}

// Whether a save spell fills an area, by its row or its printed shape: an
// area is the model's to lay, never the server's to guess.
function castFillsArea(campaign: Campaign, spell: string, mech: SpellMech | null): boolean {
  return Boolean(mech?.area) || ((mech?.resolution === "save" || mech?.resolution === "auto") && Boolean(spellAreaShape(spell, spellAuthorsFor(campaign))));
}

// Everyone a cast may be aimed at who the server keeps numbers for: the
// foes standing in the fight and the rest of the party, with the party's pets
// by name, whose hit points are on their owner's sheet.
function castListed(context: TurnContext, casterId: string): { creatures: CastCreature[]; pets: string[]; names: string[] } {
  const encounter = getActiveEncounter(context.campaign.id);
  const creatures: CastCreature[] = [
    ...(encounter ? listEnemies(encounter.id).filter((enemy) => enemy.status === "alive").map((enemy) => ({ id: enemy.id, name: enemy.displayName, kind: "enemy" as const })) : []),
    ...context.sheets.filter((entry) => entry.id !== casterId).map((entry) => ({ id: entry.id, name: entry.name, kind: "ally" as const })),
  ];
  const pets = context.sheets.flatMap((entry) => (entry.pets ?? []).map((pet) => pet.name));
  return { creatures, pets, names: [...creatures.map((creature) => creature.name), ...pets] };
}

function soleRitualRequest(context: TurnContext, turn: DmTurn): CampaignMessage | null {
  const began = Date.parse(turn.createdAt);
  const lines = playerLinesSinceDm(context.campaign.id).filter((line) => Date.parse(line.createdAt) <= began);
  if (lines.length !== 1) return null;
  const [line] = lines;
  return line.intent || !line.characterId ? null : line;
}

function ritualReadingHint(context: TurnContext, turn: DmTurn) {
  if (getActiveEncounter(context.campaign.id)) return undefined;
  const line = soleRitualRequest(context, turn);
  if (!line) return undefined;
  const authors = spellAuthorsFor(context.campaign);
  for (const original of context.sheets) {
    if (!original.isCompanion) continue;
    const sheet = getSheetById(original.id);
    const casting = sheet?.spellcasting;
    if (!sheet || !casting || sheet.summon) continue;
    const spells = new Set([...allSpellNames(casting), ...(casting.spellbook ?? [])]);
    for (const name of spells) {
      const ritual = namedSlotlessRitual(context, turn, sheet, name, authors, line);
      if (ritual) return { casterId: sheet.id, spell: ritual };
    }
  }
  return undefined;
}

function namedSlotlessRitual(context: TurnContext, turn: DmTurn, sheet: CharacterSheet, spell: string, authors: string[], line: CampaignMessage | null): string | null {
  const facts = spellFactsFor(spell, authors);
  if (
    !line?.characterId || !facts?.ritual || facts.homebrew || facts.range.kind !== "self" ||
    context.sheets.filter((entry) => textKey(entry.name) === textKey(sheet.name)).length !== 1 ||
    (facts.concentration && sheet.concentratingOn && textKey(sheet.concentratingOn) !== textKey(facts.name))
  ) return null;
  const commander = commanderOf(context.campaign, sheet);
  if (commander && context.sheetsById.get(line.characterId)?.userId !== commander) return null;
  const mech = spellMechanicsFor({ spell: facts.name, userIds: authors })?.mech;
  if (mech && mech.resolution !== "utility") return null;
  const names = [facts.name, ...facts.aliases, ...(["de", "fr", "es"] as const).map((locale) => contentName("spells", facts.name, locale))];
  if (!companionRitualRequest(line.content, sheet.name, names)) return null;
  const spellKeys = new Set(names.map(textKey));
  const tried = turnCalls(turn.conversation, []).some(({ args }) =>
    (args.characterId === sheet.id || args.casterId === sheet.id || args.casterCharacterId === sheet.id) &&
    typeof args.spell === "string" && spellKeys.has(textKey(args.spell)));
  return tried ? null : facts.name;
}

// The guard's caster for a spell the prose cast with nothing behind it
// (issue 570, narration-guard.ts castSlotless): when the caster's player
// asked for it in words this turn and those words fix the call, the server
// casts it now, through the same rails as a model's call, and the result
// joins the turn's conversation for the rewrite to narrate from. A spell
// that came on a card is the card's to settle (it went back if nothing
// carried it out), and an attack or a heal is never rolled for a player who
// rolls their own dice: it would wait on them as the turn closes.
function castSlotlessFor(context: TurnContext, turn: DmTurn): (cast: { casterId: string; caster: string; spell: string }) => Promise<SlotlessCast | null> {
  const done = new Set<string>();
  return async (cast) => {
    const key = `${cast.casterId}:${textKey(cast.spell)}`;
    const sheet = getSheetById(cast.casterId);
    const lines = linesOf(context, turn, cast.casterId);
    if (done.has(key) || !sheet) return null;
    const authors = spellAuthorsFor(context.campaign);
    const mech = spellMechanicsFor({ spell: cast.spell, userIds: authors })?.mech ?? null;
    const encounter = getActiveEncounter(context.campaign.id);
    // A companion has no player lines of their own. Recover only the
    // requested, already narrated, self-utility ritual; never choose a
    // target, drop a different concentration, or retry a refused tool.
    const ritual = sheet.isCompanion && !encounter && !sheet.summon && (!mech || mech.resolution === "utility")
      ? namedSlotlessRitual(context, turn, sheet, cast.spell, authors, soleRitualRequest(context, turn))
      : null;
    const { creatures, pets, names } = castListed(context, sheet.id);
    if (!ritual && (castCarded(cast.spell, lines) || !(await castAsked(context.campaign, cast, lines, names)))) {
      return null;
    }
    // Held in a ring they carry, the server cannot tell the ring from their
    // own slots, and casting it here would spend a slot they may have meant
    // to keep (src/lib/dm/spell-storing.ts).
    if (storerHolding(sheet.equipment, cast.spell)) {
      return null;
    }
    done.add(key);
    // Healing or a buff that names nobody the server keeps, out of a fight, is
    // often for someone of the story (issue 1568: a dog with the rot): who, the
    // words are read for once. In a fight the target stays the model's.
    const named = namedCreature(lines, creatures, context.campaign.gameSettings.tableLanguage);
    const aimless = !ritual && !named && !encounter && (mech?.resolution === "heal" || (mech?.resolution === "buff" && mech.buff?.target !== "self"));
    const reading = aimless ? await readCastAsked(context.campaign, cast, lines, names) : null;
    const target = named ?? (reading?.casts ? aimedAt(reading.on, sheet, creatures, pets, context.campaign.gameSettings.tableLanguage) : null);
    const call = ritual
      ? { name: "use_spell_slot", args: { characterId: sheet.id, spell: ritual, ritual: true } }
      : slotlessCastCall(mech, sheet.id, cast.spell, target, castFillsArea(context.campaign, cast.spell, mech));
    if (!call || (castRolled(call.name) && call.name !== "cast_at_enemy" && sheet.userId && context.realDiceUserIds.has(sheet.userId))) {
      return { owed: true };
    }
    const id = `slotless_${turn.conversation.length}`;
    const rawArguments = JSON.stringify(call.args);
    turn.conversation.push({ role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name: call.name, arguments: rawArguments } }] });
    const outcome = await answerModelCall(context, turn, { id, name: call.name, rawArguments });
    turn.conversation.push({ role: "tool", tool_call_id: id, content: JSON.stringify(outcome) });
    saveDmTurn(turn);
    if (typeof outcome.error === "string") {
      return "refused" in outcome && outcome.refused ? { refused: outcome.error } : { owed: true };
    }
    return { rolled: castRolled(call.name), ...(ritual ? { ritual: true } : {}) };
  };
}

// One hand-off the engine carries out itself (issue 1097, item-claims.ts
// settleItemClaims): through the same rails as a model's call, and beside
// them in the turn's conversation, so a turn read again finds it recorded
// and a turn taken back takes it back too.
async function runItemCall(context: TurnContext, turn: DmTurn, call: EngineItemCall | FightCall): Promise<Record<string, unknown>> {
  const id = `item_${turn.conversation.length}`;
  const rawArguments = JSON.stringify(call.args);
  turn.conversation.push({ role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name: call.name, arguments: rawArguments } }] });
  const outcome = await answerModelCall(context, turn, { id, name: call.name, rawArguments });
  turn.conversation.push({ role: "tool", tool_call_id: id, content: JSON.stringify(outcome) });
  saveDmTurn(turn);
  return outcome as Record<string, unknown>;
}

// The cards no call carried out go back to their players: each one's line
// says why, for every seat at once (issue 570).
function giveCardsBack(campaignId: string, cards: readonly PlayedCard[], calls: readonly TurnCall[]): void {
  for (const card of cards) {
    const updated = card.messageId ? markCardReturned(card.messageId, returnReason(card, calls)) : null;
    if (updated) {
      publishPersisted(campaignId, "message_updated", { message: updated });
    }
  }
}

// The cards the engine resolves before the narrator is asked: every player
// message since the DM last spoke that came from the Hand with every choice
// made (directCardCall), in the order they were played. The Hand posts a
// card with its own sentence and nothing
// more, so no free text rides with it that the model would have to weigh
// ("only if he draws first" is typed, and a typed line carries no card).
// A casting shared out among creatures is one call each (directCardCalls),
// numbered after the first so every call keeps its own id.
type DirectCard = { messageId: string; index: number; name: string; args: Record<string, unknown> };
function directCards(context: TurnContext): DirectCard[] {
  const authors = spellAuthorsFor(context.campaign);
  return playerLinesSinceDm(context.campaign.id).flatMap((message) => {
    if (!message.intent || !message.characterId || message.cardResolvedAt || message.cardReturned) {
      return [];
    }
    const calls = directCardCalls(message.intent, message.characterId, directContextFor(context.campaign.id, message.intent, authors, message.characterId));
    return (calls ?? []).map((call, index) => ({ messageId: message.id, index, ...call }));
  });
}

// The cards a stopped turn left behind that the fight has since moved past
// (issue 931): read as the player lines since the GM last spoke, a round-1
// off-hand card was rolled in round 2 after the lead skipped its turn. They go
// back to their players before the turn reads them, on the line the table
// sees and in the history the prompt is built from, so nothing plays them.
const STALE_CARD_REASON = "The fight moved on before the GM answered it, so it was not played and nothing was spent. Play it again if it still fits.";
function returnStaleCards(campaignId: string, history: CampaignMessage[]): void {
  const now = cardMoment(campaignId);
  for (const message of playerLinesSinceDm(campaignId)) {
    if (!message.intent || message.cardResolvedAt || message.cardReturned || cardStillDue(message.intent, now)) {
      continue;
    }
    const updated = markCardReturned(message.id, STALE_CARD_REASON);
    if (!updated) {
      continue;
    }
    publishPersisted(campaignId, "message_updated", { message: updated });
    const at = history.findIndex((entry) => entry.id === message.id);
    if (at >= 0) {
      history[at] = updated;
    }
  }
}

// The reply the turn loop reads for the direct cards, shaped as the model's
// own would be: their tool calls and no prose, so the engine runs them in
// order, echoes each with its result, and the next call narrates from the
// results.
function cardReply(cards: DirectCard[]): DmCallResult {
  return {
    message: {
      content: "",
      tool_calls: cards.map((card) => ({
        id: `${DIRECT_CALL_ID_PREFIX}${cardCallKey(card.messageId)}${card.index ? `_${card.index}` : ""}`,
        type: "function",
        function: { name: card.name, arguments: JSON.stringify(card.args) },
      })),
    },
    finishReason: "tool_calls",
  };
}

// The tool list each running turn's calls were last sent (runAdvance). A
// call of the turn that must only write prose (the tool-leak rescue, the
// guard's rewrite, the out-of-character answer) sends the same list with
// toolChoice "none" rather than none at all: the tools ride in the prompt's
// first message, and a local narrator (llama.cpp) that read the prompt
// without them reads it all again, and again on the next turn (measured on
// a BC-250, 2026-10-25: 38 s for the rescue and 97 s for the turn after it,
// with the list kept in both cases 0.5 s). The model is still told not to
// call anything, and a call it makes anyway is dropped as before.
const toolsSentByTurn = new Map<string, unknown[]>();
function proseOnlyTools(turnId: string): unknown[] {
  return toolsSentByTurn.get(turnId) ?? [];
}

// The out-of-character answer to table talk put to the DM: one call with
// the turn's whole prompt and no tools, written as table talk. It is not a
// turn (no dm_turns row, nothing to reroll or retry) and runs none of a
// turn's after-effects. Its place is taken before the call, so a move posted
// while the DM is answering lands after the answer and is still the newest
// line for the turn it wakes.
async function answerOutOfCharacter(
  campaign: Campaign,
  conversation: DmTurn["conversation"],
  trace: DmTurn["contextTrace"] | undefined,
  // The tools a turn's first call would carry, kept in the prompt so the
  // narrator's cache holds (proseOnlyTools); the answer may call none.
  tools: unknown[],
) {
  const campaignId = campaign.id;
  const seq = allocateSeq(campaignId);
  try {
    const { message, error } = await requestDmMessage(
      campaign.settings,
      [...conversation, { role: "user", content: OOC_ANSWER_INSTRUCTION }],
      {
        tools,
        toolChoice: "none",
        harness: { campaignId, turn: true },
        thinking: false,
        fit: turnCallFit({ contextTrace: trace ?? null }),
        minOutputTokens: turnMinOutputTokens(campaign),
        meta: { task: "ooc_answer" },
      },
    );
    const answer = error ? "" : stripToolText(extractStoryText(message?.content)).trim();
    if (answer) {
      // No speech: an aside is not read aloud as narration.
      const inserted = insertCampaignMessage({ campaignId, seq, authorType: "dm", content: oocAnswer(answer).slice(0, 4_000), speech: [] });
      publishWithSeq(campaignId, allocateSeq(campaignId), "message_added", { message: inserted });
      return;
    }
    // A question that got no answer says so, rather than leaving the player
    // waiting on one that never comes.
    const failure = error ? ((await error.json().catch(() => null)) as { error?: string } | null)?.error : "";
    const notice = insertCampaignMessage({
      campaignId,
      seq,
      authorType: "system",
      glyph: "cue-bell",
      content: `${OOC_UNANSWERED_PREFIX}${failure ? ` (${failure.slice(0, 300)})` : ""}. Ask again, or carry on.`,
    });
    publishWithSeq(campaignId, allocateSeq(campaignId), "message_added", { message: notice });
  } finally {
    setDmStatus(campaignId, "idle");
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
// What the table reads when the rescue too was an earlier passage: the turn
// stops with nothing posted and can be retried, rather than telling the
// table a scene it already played (issue 942).
const REPEATED_RESCUE_FAILURE = "The Game Master repeated an earlier passage instead of narrating this turn, so it was stopped. Retry the turn.";

// The GM's newest passages, oldest first, that a reply is held against
// (narration-tidy-logic.ts repeatsEarlierNarration).
function recentGmNarrations(campaignId: string): string[] {
  return listRecentMessages(campaignId, REPEAT_LOOKBACK * 4)
    .filter((message) => message.authorType === "dm")
    .slice(-REPEAT_LOOKBACK)
    .map((message) => message.content);
}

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

async function narrateAfterToolLeak(context: TurnContext, turn: DmTurn, repeated = false) {
  const { campaign, sheets } = context;
  const campaignId = campaign.id;
  const filter = createStreamingArtifactFilter();
  const closers = createOrphanCloserFilter();
  let shown = "";
  const shownFrom = turn.narrationParts.length;
  const batcher = createDeltaBatcher((text) => {
    shown += text;
    narrationShown(campaignId, turn.id);
    publishEphemeral(campaignId, "dm_delta", { text });
  });
  const ask = (tools: unknown[]) =>
    requestDmMessage(campaign.settings, [...turn.conversation, { role: "user", content: withLanguage(`${TOOLS_CLOSED_PROMPT}${repeated ? TOOLS_CLOSED_REPEAT_NOTE : ""}`, campaign.gameSettings.tableLanguage) }], {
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
  // calls one anyway with nothing said is asked once more with none.
  let tools = proseOnlyTools(turn.id);
  let rescue = await ask(tools);
  if (tools.length && !rescue.error && extractToolCalls(rescue.message?.tool_calls).length && !extractStoryText(rescue.message?.content).trim()) {
    noteTurnCall(turn, "tools_closed_rescue", tools, rescue);
    turn.callIndex += 1;
    tools = [];
    rescue = await ask(tools);
  }
  const { message, error } = rescue;
  batcher.push(closers.push(filter.flush()) + closers.flush());
  batcher.flush();
  noteTurnCall(turn, "tools_closed_rescue", tools, rescue);
  turn.callIndex += 1;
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
  const again = Boolean(read) && repeatsEarlierNarration(read, recentGmNarrations(campaignId));
  const narration = again ? "" : read;
  if (!narration) {
    // Why the rescue left the turn empty, for whoever runs the server.
    console.warn(`[dm-turn] turn ${turn.id}: tools-closed narration empty (${error ? `error ${failure?.code ?? "?"}` : !prose ? "no prose" : !read ? "all asides" : "a repeat"}).`);
  }
  if (narration) {
    turn.narrationParts.push(narration);
  }
  saveDmTurn(turn);
  resetDraftIfWithheld(campaignId, turn, shown, shownFrom);
  // A copy of an earlier passage is asked for once more, told so; a second
  // copy stops the turn for a retry.
  if (again && !repeated) {
    return narrateAfterToolLeak(context, turn, true);
  }
  if (again) {
    console.warn(`[dm-turn] the tools-closed narration repeated one of the last ${REPEAT_LOOKBACK} GM passages; the turn stops for a retry.`);
    return REPEATED_RESCUE_FAILURE;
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

// request_player_input: hands the floor to named players and waits for them.
// Exported for the adjudication façade, which is why the parsing lives in
// parseSpotlightSheets rather than inline in the turn loop: the AI sets this
// spotlight from a tool call and a person sets the same one from the console,
// and they must land on the identical floor state.
export function handleRequestPlayerInput(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  // Initiative owns the floor while a fight runs, exactly as the floor route
  // refuses there. Handing it to someone out of turn would break the order.
  if (fightOwnsFloor(campaign.id)) {
    return { error: "The initiative order has the floor while the fight runs.", retry: true };
  }
  const parsed = parseSpotlightSheets(rawArguments, sheets, sheetsById);
  if (!parsed) {
    return { error: "Name at least one living player character to give the floor to.", retry: true };
  }
  // Under "All active" each hero named answers for itself (issue 1185).
  const floor = spotlightOn(parsed.sheets, parsed.prompt, campaign.gameSettings.multiCharacter === "all_active");
  setFloor(campaign.id, floor);
  publishPersisted(campaign.id, "floor_changed", { floor });
  return { ok: true, waitingOn: floor.characterIds?.length ?? floor.userIds.length };
}

// record_event: a lasting milestone on the character's permanent record
// (feeds the profile "story so far" and future GAME STATE blocks).
// Exported for the adjudication façade (src/lib/dm/invoke.ts): a human DM
// records the same milestones through the same path the model uses.
export function handleRecordEvent(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  let args: { characterId?: unknown; kind?: unknown; summary?: unknown };
  try {
    args = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments("Invalid arguments.", error, rawArguments);
  }
  const ref = typeof args.characterId === "string" ? args.characterId : undefined;
  const sheet = resolveSheetRef(ref, sheets, sheetsById);
  if (!sheet) {
    return unknownSheetRef("characterId", ref, sheets);
  }
  // A kind off the list is "story", never an error: a milestone is always
  // worth recording under some kind. Its words are not read for one.
  const kind = CHARACTER_EVENT_KINDS.find((entry) => entry === args.kind) ?? "story";
  const summary = String(args.summary ?? "").trim().slice(0, 300);
  if (!summary) {
    return { error: "record_event needs a one-sentence summary.", retry: true };
  }
  if (hasRecentIdenticalEvent(sheet.id, summary)) {
    return { ok: true, note: "Already recorded." };
  }
  const event = insertCharacterEvent({
    libraryCharacterId: sheet.libraryCharacterId,
    campaignCharacterId: sheet.id,
    campaignId: campaign.id,
    seq: allocateSeq(campaign.id),
    kind,
    summary,
  });
  publishPersisted(campaign.id, "character_event", { event, characterName: sheet.name });
  return { ok: true };
}

// move_party / update_location: record the structured area state, keep the
// campaign scene in sync, and kick off a map render when vision allows.
// Exported for the adjudication façade (src/lib/dm/invoke.ts).
//
// picturesAvailable is the caller's answer to imagesAvailable(), asked before
// the call because this bookkeeping stays synchronous. A server whose setup
// said "no pictures" still has ComfyUI as its fallback backend, so without it
// every new area queued a map that could only fail, in front of the table.
export function handleLocationCall(
  campaign: Campaign,
  toolName: string,
  rawArguments: string,
  picturesAvailable: boolean,
  // A person at the console naming who goes (invoke-dispatch, not the AI):
  // their pick stands even on the table's first move.
  byPerson = false,
): ToolResult {
  let args: {
    name?: unknown;
    layoutDescription?: unknown;
    connections?: unknown;
    visionClear?: unknown;
    scene?: unknown;
    partOf?: unknown;
    direction?: unknown;
    distance?: unknown;
    characterIds?: unknown;
    aboard?: unknown;
  };
  try {
    args = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments("Invalid arguments.", error, rawArguments);
  }
  // Where the place sits in the region (issue 548): the bigger place it is
  // part of, and for a new place reached by travel, which way and how far it
  // lies from where the party set out. A direction or distance off the list
  // is no hint at all rather than a refusal: the arrival is the part that
  // matters.
  const partOf = typeof args.partOf === "string" ? args.partOf.trim().slice(0, 80) : "";
  const direction = normalizeDirection(args.direction);
  const distance = normalizeDistance(args.distance);
  // A kind of place off the sound list is no sound rather than a refusal,
  // for the same reason: a refused move_party left a table's narration in a
  // village the map never reached. The note names the list for next time.
  const beds = sceneIds();
  const sceneOffList = args.scene !== undefined && !beds.includes(String(args.scene));
  const scene = args.scene === undefined || sceneOffList ? undefined : String(args.scene);
  const sceneNote = sceneOffList
    ? ` The scene "${String(args.scene)}" is not one of the sounds, so the sound was left as it was; the sounds are: ${beds.join(", ")}.`
    : "";
  const layoutDescription =
    typeof args.layoutDescription === "string" ? args.layoutDescription : undefined;
  const connections = Array.isArray(args.connections)
    ? args.connections.map(String).slice(0, 12)
    : undefined;
  const visionClear = args.visionClear === true;

  let location;
  let previousLayout = "";
  let movedToNewLocation = false;
  // A return that left out the layout, as the location rule asks, to a place
  // that has one on record: the model is told how the place was left, since
  // away from it GAME STATE shows only the current place's layout and its
  // narration of the return would otherwise invent the room anew. (A place
  // known only as somebody's route has a row but no layout yet.)
  let returnedTo = false;
  // What the world simulation just wrote here, so the model narrates it
  // rather than asking generate_settlement for a place already peopled.
  let peopled: string | null = null;
  // What the party heard walking in (src/lib/world/news.ts), told once here.
  let heardNews: string[] = [];
  // The places this call made, and the one the party set out from, for
  // where a new place lands on the region map.
  const madeIds: string[] = [];
  let setOutFrom: string | null = null;
  // The sound of the place the party walked out of, so it does not follow
  // them to a place with no kind of its own (#929).
  let leftBed: string | null = null;
  let split = "";
  // The scene left one group of a split party for another (issue 951):
  // nobody walked from the last place to this one.
  let cutTo = false;
  // Things lying aboard what the party travels on, carried along.
  let carried = 0;
  if (toolName === "move_party") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (!name) {
      return { error: "move_party needs a location name.", retry: true };
    }
    const previous = getCurrentLocation(campaign.id);
    const onRecord = getLocationByName(campaign.id, name);
    // Who goes, read against who is where (src/lib/dm/party-split.ts), before
    // the place changes. A party that has not set out yet has not split: the
    // model's first move_party of a table names nobody left behind, whatever
    // it lists. (Until 2026-11-14 a table with no place was offered the tool
    // without the field; it is one tool now, see dmTurnTools.) A person who
    // picked "Who goes" meant it, so theirs splits the party wherever it
    // stands.
    const move = previous || byPerson ? planPartyMove(campaign, args.characterIds, name, previous?.name ?? "", byPerson) : null;
    cutTo = Boolean(move) && !move?.outcome.followed;
    // Another realm is reached by a crossing, never by a step (issue 1352):
    // a place across the sea or on another plane needs the arrival a
    // finished voyage or a travel spell grants (src/lib/dm/realm-travel.ts),
    // and the far end of a crossing still under way is not there yet. A
    // scene cutting to the rest of a split party crosses nothing, and a
    // person at the console is the table's own authority on where it goes.
    const here = previous?.realmId ?? HOME_REALM;
    const credit = getClock(campaign.id).arrival;
    // Where a move goes: a place on record lies in its own realm. A new place
    // lies in the party's realm, unless the call names another realm for it:
    // the realm's own name as the place, or a partOf that is a place or a
    // realm across the water. A live table on the 20B model landed with
    // move_party "Isle of Vey" (partOf "Isle of Vey") when the GM had made
    // the Isle a realm, and a new place of that name was made at home, so
    // the step crossed the sea for free.
    const namedRealm = onRecord ? null : getRealmByName(campaign.id, name);
    const parentRealm = onRecord || !partOf ? undefined : (getLocationByName(campaign.id, partOf)?.realmId ?? getRealmByName(campaign.id, partOf)?.id);
    const intoRealm = onRecord?.realmId ?? (namedRealm && namedRealm.id !== here ? namedRealm.id : parentRealm !== undefined && parentRealm !== here ? parentRealm : here);
    if (!byPerson && previous && !cutTo && intoRealm !== here && !arrivalAllows(campaign.id, intoRealm, onRecord?.name ?? name)) {
      return { error: crossingNeeded(campaign.id, onRecord?.name ?? name, intoRealm), refused: "rules" };
    }
    // A new place made in another realm lies there: one a crossing or a
    // spell let the party into by name, or where a spell that lands "in or
    // near" a place (Plane Shift with no circle) lets the GM say where.
    const landsIn = onRecord ? undefined : intoRealm !== here ? intoRealm : credit && !credit.place && credit.realm !== here ? credit.realm : undefined;
    location = upsertCurrentLocation({
      campaignId: campaign.id,
      name,
      layoutDescription,
      connections,
      // Some of the party going on: whoever travels with it stays put.
      followers: followersOf(move),
      ...(landsIn !== undefined ? { realmId: landsIn } : {}),
    });
    // The crossing is spent the moment the party stands in its realm; the
    // realm is the table's to know from now on.
    if (location.realmId !== here) {
      setArrival(campaign.id, null);
      if (discoverRealm(campaign.id, location.realmId)) {
        publishEphemeral(campaign.id, "realms_updated", { at: Date.now() });
      }
      // Another realm, another sky (issue 1352): a land under another
      // climate shows its own weather on arrival, not the sea's until dawn.
      if (climateOfRealm(campaign, here) !== climateOfRealm(campaign, location.realmId)) {
        refreshSky(campaign.id, { fresh: true });
      }
    }
    if (!onRecord) {
      madeIds.push(location.id);
    }
    // A group that came from elsewhere set out from where it was.
    const cameFrom = cutTo && move?.outcome.origin ? getLocationByName(campaign.id, move.outcome.origin) : null;
    setOutFrom = cutTo ? (cameFrom?.id ?? null) : (previous?.id ?? null);
    movedToNewLocation = !previous || previous.id !== location.id;
    // Aboard a raft, a boat or a cart, what lies on its deck comes along: the
    // model says so, or the last leg was ridden aboard (travel's aboard) and
    // no time has passed since. Not on a split: who took the boat is unsaid.
    if (movedToNewLocation && previous && !cutTo && !move?.outcome.stayed.length && (args.aboard === true || ridingAboard(getClock(campaign.id)))) {
      carried = carryDroppedItems(campaign.id, previous.name, location.name);
    }
    // Arriving where the march was going ends it, as a rest or pass_time
    // does (play-test 2026-12-19: stealth at the goblin camp was refused as
    // stealth on a normal-pace march, and two turns stalled). The next
    // travel sets a pace again. Not a cut to the others of a split party,
    // and not a move aboard a vessel still under way.
    if (movedToNewLocation && previous && !cutTo && args.aboard !== true && getClock(campaign.id).travelPace) {
      setTravelPace(campaign.id, null);
    }
    leftBed = movedToNewLocation ? previous?.ambience?.bed || null : null;
    returnedTo =
      movedToNewLocation &&
      onRecord?.id === location.id &&
      onRecord.layoutDescription.trim() !== "" &&
      !layoutDescription?.trim();
    // Somewhere unwritten, with the world simulation on, gets its people
    // before the model narrates it (docs/vtt-parity-implementation-plan.md
    // 12.1). Anywhere already peopled is left as it was, and so is a place
    // whose kind holds no settlement: a dungeon, a forest, the open sea
    // (src/lib/overworld/settlement.ts UNSETTLED_SCENES). The kind is the
    // one this call sends, else the one the place already has.
    const kind = scene ?? location.ambience?.bed;
    // Only a place the whole party walks into: where some of them slip off
    // to while the others stay (the mill's office, a warehouse down the
    // quay) is a spot in the scene, not a village, and nor is the scene
    // cutting between two groups an arrival. A live table's rogue went
    // through the office door, the server recorded the parting itself, and
    // "Office" was written up as a village of a hundred roofs with six
    // people and two shops; so was the stand-in place it left the others at
    // (2026-12-12).
    const wholeParty = !move || (!move.outcome.split && !move.outcome.wasSplit);
    if (movedToNewLocation && wholeParty && !isUnnamedPlace(location.name) && campaign.gameSettings.worldSimulation && !location.layoutDescription.trim() && !placeIsWritten(campaign, location)) {
      if (sceneHoldsSettlement(kind)) {
        const outcome = populateSettlement(campaign, location, {});
        if (!("error" in outcome)) {
          peopled = `The server peopled ${location.name}: ${outcome.npcs} people and ${outcome.shops} shops, now in GAME STATE; generate_settlement is not needed.`;
        }
        location = getCurrentLocation(campaign.id) ?? location;
      } else {
        // A coast or a riverbank is wild until someone says a village stands
        // on it: the one call that peoples it is named, with its terrain.
        const terrain = villageTerrainOf(kind);
        peopled = terrain ? `Nobody lives at ${location.name} by the server's record: it is ${kind} country. If a village or a town stands here, call generate_settlement (terrain "${terrain}") before you narrate its people.` : null;
      }
    }
    // The whole party walking in sees what has happened to the place, and
    // where people live, hears the news (src/lib/world/news.ts). By code: the
    // storyteller reads what they heard as party facts, not from this call.
    if (movedToNewLocation && wholeParty && !cutTo) {
      heardNews = hearNewsOnArrival(campaign, location, previous?.id ?? null);
    }
    // Keep the old area linked to the new one so routes stay consistent. A
    // cut is no route: the two groups may be a day's ride apart.
    if (previous && previous.id !== location.id && !cutTo) {
      const merged = withNewNames(location.connections, [previous.name]);
      if (merged.length !== location.connections.length) {
        location =
          updateCurrentLocationDetails(campaign.id, { connections: merged }) ?? location;
      }
    }
    setCampaignScene(campaign.id, location.name);
    // A new place's narration is what an improvised action may use there
    // (improvise.ts); this turn's narration, wherever it sits, is its first.
    if (movedToNewLocation) {
      markSceneStart(campaign.id, heldNarrationSeq(campaign.id));
    }
    // The scene line under the title reads the campaign's scene, which only
    // the opening ever told the table; it named the first place for the
    // whole campaign.
    publishPersisted(campaign.id, "campaign_updated", { scene: location.name });
    // Who is where now is kept, the table is told, and a companion holding a
    // plan to slip away may take the moment (issue 563).
    split = move ? settlePartyMove(campaign, { ...move, to: location.name }) : "";
    if (movedToNewLocation && previous && !cutTo) {
      noteWalk(campaign.id, previous.name);
    }
  } else {
    previousLayout = getCurrentLocation(campaign.id)?.layoutDescription ?? "";
    location = updateCurrentLocationDetails(campaign.id, { layoutDescription, connections });
    if (!location) {
      return { error: "No current location; call move_party first.", retry: true };
    }
  }

  // A part of a bigger place folds into it on the region map
  // (src/lib/dm/place-filing.ts). A bigger place named for the first time is
  // made here and announced like any place, and a partOf that cannot apply
  // is reported without undoing the move.
  const filed = filePlace(campaign.id, {
    locationId: location.id,
    isNew: madeIds.includes(location.id),
    partOf,
    setOutFrom,
    distance,
    hasBearing: Boolean(direction || distance),
  });
  location = filed.location ?? location;
  const filedNote = filed.note;
  if (filed.parentMade) {
    madeIds.push(filed.parentMade.id);
    publishPersisted(campaign.id, "location_updated", { location: filed.parentMade });
  }
  if (madeIds.length) {
    placeArrival(campaign.id, { locationId: location.id, fromId: setOutFrom, newIds: madeIds, direction, distance });
  }
  // After the place has its spot. A scene cut to the rest of a split party
  // walked nobody over a border, and a step below decks leaves the ship where
  // the GM put it.
  const arrived = movedToNewLocation && !cutTo && args.aboard !== true;
  const borderNote = arrived ? settleArrival(campaign.id, { fromId: setOutFrom, toId: location.id }) : "";

  // The kind of place is its sound: stored as the place's bed, so the
  // battle map and the stand-in picture read the same value.
  if (scene !== undefined) {
    const ambience = { bed: scene, music: location.ambience?.music ?? "" };
    setLocationLinks(location.id, { ambience });
    location = { ...location, ambience };
  }

  publishPersisted(campaign.id, "location_updated", { location });

  // The place is what the room should be hearing, so a DM who never touches
  // the sound controls still gets a cave that sounds like one; a held layer
  // and a table with scene following switched off are both left alone
  // inside the helper.
  followSceneAmbience(campaign, location.ambience?.bed || null, leftBed);

  // Render when the area has no map yet, or when an update materially
  // changed the recorded layout.
  const layoutRevised =
    toolName === "update_location" && location.layoutDescription !== previousLayout;
  const mapEnqueued =
    visionClear &&
    campaign.gameSettings.mapsEnabled &&
    picturesAvailable &&
    imageProducerReady(campaign.settings) &&
    (!location.mapImage || layoutRevised);
  if (mapEnqueued) {
    void enqueueLocationMap(campaign, location.id);
  }

  const recorded = location.layoutDescription.trim();
  return {
    ok: true,
    location: location.name,
    note:
      (returnedTo && recorded
        ? `Recorded. ${cutTo ? "The scene is" : "The party is back"} at ${location.name}, as it was left: ${recorded} Continue the scene.`
        : peopled
          ? `Recorded. ${peopled} Continue the scene.`
          : "Recorded. Continue the scene.") +
      filedNote +
      borderNote +
      (carried ? ` ${carried} thing(s) lying aboard came along and lie here now.` : "") +
      (split ? ` ${split}` : "") +
      (heardNews.length ? ` Word the party hears here, to tell in the scene: ${heardNews.join(" ")}` : "") +
      sceneNote,
    // Consumed by advance() as the chapter-break and inline-map signals,
    // then stripped before the result reaches the model.
    ...(movedToNewLocation
      ? {
          movedToNewLocation: true,
          _locationId: location.id,
          _mapAvailable: mapEnqueued || Boolean(location.mapImage),
        }
      : {}),
  };
}

function parseSpotlightSheets(
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): { sheets: CharacterSheet[]; prompt: string } | null {
  try {
    const parsed = JSON.parse(rawArguments || "{}") as {
      characterIds?: unknown;
      prompt?: unknown;
    };
    const ids = Array.isArray(parsed.characterIds) ? parsed.characterIds.map(String) : [];
    const named = ids
      .map((requested) => resolveSheetRef(requested, sheets, sheetsById))
      // A spotlight on an AI companion would hand the floor to a user
      // nobody controls and freeze the table; only humans get it. Nor
      // does a hero who fell (issue 655): the dead answer nothing, and
      // the floor would wait on a player whose hero cannot act.
      .filter((sheet): sheet is CharacterSheet => sheet !== null && !sheet.isCompanion && !heroFell(sheet));
    return named.length ? { sheets: named, prompt: String(parsed.prompt ?? "") } : null;
  } catch {
    return null;
  }
}

// What request_player_input reports back. Only a spotlight hands the floor
// over and shows its prompt; in a fight the initiative order keeps the
// floor, and a call naming no player's character hands it to nobody. In
// both of those the question reaches the table only if the narration asks it.
function playerInputResult(
  spotlightSet: boolean,
  inFight: boolean,
  narrateNow: boolean,
): { ok: boolean; note: string } {
  const stop = narrateNow ? " Narrate the moment and stop." : "";
  if (spotlightSet) {
    return { ok: true, note: narrateNow ? "The floor is theirs. Narrate the moment and stop." : "Floor updated." };
  }
  if (inFight) {
    return {
      ok: true,
      note: `The initiative order keeps the floor and nobody sees this prompt: put the question in your narration.${stop}`,
    };
  }
  return {
    ok: false,
    note: `No player's character was named (AI companions never take the floor), so nobody sees this prompt: put the question in your narration.${stop}`,
  };
}

// The last thing a player said and what their sheet can cast, so an empty
// turn can tell them what their message was missing (src/lib/dm/empty-turn.ts).
function emptyTurnPlayer(context: TurnContext): EmptyTurnPlayer | null {
  const last = [...listRecentMessages(context.campaign.id, 20)]
    .reverse()
    .find((message) => message.authorType !== "system");
  if (!last || last.authorType !== "player") {
    return null;
  }
  const sheet = last.characterId ? context.sheetsById.get(last.characterId) : undefined;
  const casting = sheet?.spellcasting ?? null;
  return {
    text: last.content,
    spells: casting
      ? [...allSpellNames(casting), ...(casting.pending ?? []), ...(casting.spellbook ?? [])]
      : [],
    levelOf: (spell) =>
      spellLevelOf(spell) ?? findSpellByName(spell, spellAuthorsFor(context.campaign))?.level ?? null,
    notReady: (spell) => notReadyReason(casting, spell)?.error ?? null,
  };
}

// The halted notice lives beside the queue's own halts
// (src/lib/dm/turn-halt.ts); restart recovery still reaches it here.
export { haltDmTurn };

function finalize(context: TurnContext, turn: DmTurn, failed: string, spoken: readonly SpokenLine[]) {
  const campaignId = context.campaign.id;
  // The place a player's reply, or a table note the turn's own tools
  // posted, made this narration take (src/lib/dm/narration-slot.ts). The
  // message sits in that slot; its event still takes a fresh seq, since
  // every client has already seen events past the slot and would drop an
  // older one. `slot.person` says whether a person posted while it ran.
  const slot = takeNarrationSlot(campaignId, turn.id);
  const claimed = slot.seq;

  if (failed) {
    haltDmTurn(campaignId, turn, failed, claimed);
    return;
  }

  // Mark a player whisper answered only when its sender actually received a
  // reply this turn (ensureWhisperReplies guarantees one, real or fallback),
  // or when it is unanswerable (its character is gone). A whisper with no
  // reply stays pending so the next turn retries instead of it vanishing.
  // Failed turns return above, so they stay pending too.
  if (turn.playerWhisperIds.length) {
    const answeredWhisperIds = listPendingPlayerWhispers(campaignId)
      .filter(
        (whisper) =>
          turn.playerWhisperIds.includes(whisper.id) &&
          (!whisper.characterId ||
            turn.answeredWhisperCharacterIds.includes(whisper.characterId)),
      )
      .map((whisper) => whisper.id);
    markPlayerWhispersAnswered(answeredWhisperIds, turn.id);
  }

  // A purely private exchange (whispers in, send_whisper out, no narration,
  // no rolls the table is sent) writes nothing to the shared chat; the
  // fallback line below would leak that a secret exchange happened at all.
  // A roll behind the screen is no reason to speak: the tool that answered
  // the whisper may have thrown one (romance_advance's consent die), and it
  // is on the turn like every other roll of a GM call (roll-record.ts).
  const tableRolls = turn.rollIds.some((id) => {
    const visibility = getRoll(id)?.visibility;
    return visibility === "public" || visibility === "blind";
  });
  if (turn.playerWhisperIds.length && !turn.narrationParts.join("").trim() && !tableRolls) {
    if (claimed !== null) {
      // Nothing takes the slot a player's message reserved; the draft
      // bubble stops pointing at it.
      publishEphemeral(campaignId, "dm_draft_seq", { seq: null });
    }
    setDmStatus(campaignId, "idle");
    turn.status = "done";
    saveDmTurn(turn);
    return;
  }

  // Persist the turn: narration segments joined, roll markers appended so
  // the UI renders dice cards inline between narration and interpretation.
  // What the table reads keeps the fight's bookkeeping out of the story and
  // says each sentence once (src/lib/dm/narration-tidy-logic.ts). Any
  // marker already in a part is the model's own (the rescue's and the
  // guard's rewrite included), never one of the real ones placed below.
  // A paragraph pasted from one of the GM's newest passages is not told
  // again (issues 1104 and 1109).
  // Nor is a player's own line of this beat, copied out as a paragraph.
  const narrationParts = withoutEarlierPassages(
    withoutPlayerEchoes(
      tableNarrationParts(
        turn.narrationParts,
        fightNames(campaignId, turn.createdAt),
        campaignLanguage(campaignId),
        listSheets(campaignId).map((sheet) => sheet.name),
      ),
      playerLinesSinceDm(campaignId).map((line) => line.content),
    ),
    recentGmNarrations(campaignId),
  );
  let content = narrationParts.join("\n\n").trim();
  if (!content) {
    // A refused player action says why instead of the bare fallback line.
    content = emptyTurnLine(turn.conversation, emptyTurnPlayer(context), tableRolls);
  }
  if (turn.rollIds.length && narrationParts.length > 1) {
    const lastPart = narrationParts[narrationParts.length - 1];
    const earlier = narrationParts.slice(0, -1).join("\n\n");
    content = `${earlier}\n\n${turn.rollIds.map((id) => `[roll:${id}]`).join("\n")}\n\n${lastPart}`;
  } else if (turn.rollIds.length) {
    content = `${turn.rollIds.map((id) => `[roll:${id}]`).join("\n")}\n\n${content}`;
  }

  // The players parted the party this turn and nothing recorded it (issue
  // 951): the server makes the move their words named, before the narration
  // is stored, so what those left behind said in this beat is still owed an
  // answer (party-split-logic.ts MoveInput heard). Either way the read is
  // spent with the turn it was read for.
  const owedMove = partingOwed(context.campaign);
  if (owedMove) {
    handleLocationCall(context.campaign, "move_party", JSON.stringify(owedMove), false, true);
  }
  clearParting(campaignId);

  const lastPlayerInput = playerLinesSinceDm(campaignId).findLast((line) => claimed === null || line.seq < claimed);
  const questRead = lastPlayerInput && !lastPlayerInput.intent && !saidAloud(lastPlayerInput.content) && !lastPlayerInput.content.startsWith("(ooc)")
    ? separateQuestLogTail(lastPlayerInput.content)
    : null;
  // Persist the arrival only once the map agrees. Check after both a normal
  // move_party and the established parting settlement; neither is replaced
  // by a guess about prose. A concurrent player's next move is not this turn.
  // A move this turn made is the map agreeing, whatever name the narrator
  // gave the place: "Hafen von Graufurt" typed and "Graufurts Hafen" moved
  // to lost a confirmed arrival to the name check.
  const movedThisTurn = Boolean(owedMove) || movedParty(turn.conversation, []);
  if (lastPlayerInput && !movedThisTurn) {
    const checkedArrival = withoutUnconfirmedArrival(
      content,
      lastPlayerInput.content,
      getCurrentLocation(campaignId)?.name ?? null,
      campaignLanguage(campaignId),
      tableT(context.campaign)("The change of location has not been confirmed on the map."),
    );
    if (checkedArrival !== content) {
      // The discarded continuation may have followed real roll cards. Keep
      // those cards, but do not leak speech read from discarded paragraphs.
      const missingCards = turn.rollIds.map((id) => `[roll:${id}]`).filter((card) => !checkedArrival.includes(card));
      content = [checkedArrival, ...missingCards].join("\n\n");
      spoken = spoken.filter(({ line }) => checkedArrival.includes(line));
    }
  }

  const ritualOutcomes = sharedRitualOutcomes(
    turnCalls(turn.conversation, []),
    new Set(context.sheets.map((sheet) => sheet.id)),
    {
      publicInput: playerLinesSinceDm(campaignId).length > 0,
      playerWhispers: turn.playerWhisperIds.length > 0,
      splitParty: elsewhereBySheet(campaignId, context.sheets).size > 0,
    },
  );
  const imageEnabled =
    context.campaign.settings.imageGenerationEnabled && context.campaign.settings.autoImages;
  // Made a pop scare by a startling sting in this turn, and this table
  // plays them, and has not just had one (src/lib/dm/scare.ts): otherwise
  // an ordinary picture, and the sting the scare took plays now.
  const scare = imageEnabled && turn.imageArgs?.prompt ? scareForRequest(context.campaign, turn.imageArgs) : undefined;
  if (!scare && turn.imageArgs?.scare && turn.imageArgs.sting) {
    playHeldSting(campaignId, turn.imageArgs.sting);
  }
  const pictureRequest: ImageRequest | undefined =
    imageEnabled && turn.imageArgs?.prompt
      ? {
          needed: true,
          prompt: turn.imageArgs.prompt,
          mode: context.campaign.settings.imageMode,
          backend: context.campaign.settings.imageBackend,
          aspect: context.campaign.settings.aspect,
          reason: turn.imageArgs.reason,
          characterIds: [],
          ...(scare ? { scare } : {}),
        }
      : undefined;
  // A model that made no scare of its own leaves the moment to be read once
  // it is told (scare-judge.ts): its picture is held off the passage until
  // then, so a scare shows no placeholder first.
  const judging = !scare && imageEnabled && turn.actor === "ai" && scareCouldLand(context.campaign);
  const seq = claimed ?? allocateSeq(campaignId);
  const message = insertCampaignMessage({
    campaignId,
    seq,
    authorType: "dm",
    content,
    imageRequest: judging ? undefined : pictureRequest,
    locationId: turn.locationId ?? undefined,
    // Links the narration back to the conversation it came from so the lead
    // can reroll its prose (src/lib/dm/renarrate.ts) without re-running the
    // turn's tools.
    dmTurnId: turn.id,
    speech: modelTextLines(context.campaign, content, spoken),
    ritualOutcomes,
  });
  publishWithSeq(campaignId, claimed === null ? seq : allocateSeq(campaignId), "message_added", { message });
  if (questRead) {
    const reportSeq = allocateSeq(campaignId);
    const report = insertCampaignMessage({ campaignId, seq: reportSeq, authorType: "system", glyph: "system-party",
      content: oocAnswer(questLogReadback(listQuests(campaignId), questRead.scope, tableT(context.campaign))) });
    publishWithSeq(campaignId, reportSeq, "message_added", { message: report });
  }
  setDmStatus(campaignId, "idle");
  // A quest held back for a name the story has now said goes on the log
  // (src/lib/dm/held-threads.ts).
  releaseHeldThreads(campaignId, content);
  // Whoever spoke to the party in it has met them (issue 580).
  if (meetSpeakers(context.campaign, message.speech ?? [])) {
    publishEphemeral(campaignId, "relationships_updated", {});
  }
  // A companion's conscience move the table is owed and this narration did
  // not say (issue 615): their own line, right after it in the transcript.
  // Not when a person posted while the turn ran (the narration took the slot
  // above their move, narration-slot.ts): a line of the GM's below their
  // move would make it look answered, and the follow-up turn would skip it.
  // The next narration, which answers it, says the line then.
  const voiced = voiceOwedConscience(context.campaign, message, { post: !slot.person });
  // The scene a romance's other side was due to start, read against this
  // narration, and the next one chosen (issue 643).
  readRomanceScene(context.campaign, message, { handedNow: false });

  // Combat bookkeeping: if the current PC's turn was adjudicated, hand the
  // initiative pointer to the next living PC now, after the narration
  // landed, so the server's next-turn note follows it in the transcript.
  // Runs before the hold below so a hold wraps the NEW turn's floor.
  advanceAfterTurn(context.campaign, turn);
  // A creature the backstop played waits on a watcher or a seat's dice
  // (backstop-calls.ts): the turn waits with it, and its close goes on once
  // the answer is in (backstop-resume.ts).
  const backstopHeld = backstopWaiting(turn.id);

  // Held responses: after a successful narration the table is locked for
  // discussion until the lead releases. A spotlight set this turn becomes
  // the floor that takes effect on release.
  if (context.campaign.gameSettings.holdSubmissions) {
    const current = getFloor(campaignId);
    if (current.mode !== "hold") {
      const held = { mode: "hold" as const, next: current };
      setFloor(campaignId, held);
      publishPersisted(campaignId, "floor_changed", { floor: held });
    }
  }

  // Wait for the table: the narration opens a new beat, so every seat is told
  // who the DM now waits on. Posts made while this turn wrote count already,
  // and if they are the whole table the next turn wakes at once.
  // Not while the backstop waits: the turn that would wake would find this
  // one still open (resumeBackstop wakes it).
  if (backstopHeld) {
    // Woken by resumeBackstop once the pass is done.
  } else if (settleTableWait(campaignId)) {
    wakeDm(campaignId);
  } else if (sceneOwesReply(context.campaign)) {
    // A move by someone elsewhere in a split party waited while this reply
    // was written (issue 951): the next turn cuts to them.
    wakeDm(campaignId);
  }

  if (judging) {
    void judgeTurnScare(context.campaign, message.id, content, pictureRequest ?? null, fightBegan(turnCalls(turn.conversation, [])));
  } else if (message.imageRequest && imageProducerReady(context.campaign.settings)) {
    void fulfillAutoImage(campaignId, message.id, message.imageRequest, context.campaign.settings);
  }
  if (context.campaign.gameSettings.ttsEnabled) {
    void enqueueNarrationAudio(
      campaignId,
      message.id,
      content,
      message.speech,
      context.campaign.gameSettings,
    );
    // Queued after the narration's own audio, so the table hears them in the
    // order it reads them.
    for (const said of voiced) {
      void enqueueNarrationAudio(campaignId, said.id, said.content, said.speech, context.campaign.gameSettings);
    }
  }

  turn.status = backstopHeld ? "awaiting_rolls" : "done";
  saveDmTurn(turn);
  if (backstopHeld) {
    setDmStatus(campaignId, "awaiting_rolls");
  }
  toolsSentByTurn.delete(turn.id);
  // A fight begun or ended, or a companion who joined, changes the next
  // turn's first message: the narrator reads it now, while the table reads.
  warmNextTurnFor(campaignId);
}

// The next turn's first call as the table stands now, sent ahead when the
// narrator does not hold it (src/lib/dm/turn-warmup.ts).
function warmNextTurnFor(campaignId: string) {
  const after = getCampaignById(campaignId);
  if (after && narratorKeepsPromptStart(after.settings)) {
    const tuning = dmTurnTuning(after);
    warmNextTurn(campaignId, {
      tools: dmTurnTools(after, Boolean(getActiveEncounter(campaignId)), after.settings.imageGenerationEnabled && after.settings.autoImages, tuning.leanTools, tuning.steadyTools),
      thinking: tuning.thinking,
      wordsDecide: tuning.toolProfile === "compact" || tuning.briefRules,
      steadyRules: tuning.steadyTools,
    });
  }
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
