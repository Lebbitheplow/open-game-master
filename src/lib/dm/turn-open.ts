// A turn's beginning: the prompt built from the table as it stands, and the
// turn's row made.
import { lightFromPosts } from "@/lib/dm/posted-light";
import { directQuestion } from "@/lib/dm/direct-npc-question";
import { fightingParty } from "@/lib/dm/party-budget";
import { listMembers, type Campaign } from "@/lib/db/campaigns";

import {
  createDmTurn,
  getDmTurn,
  getLatestDmTurnId,
  saveDmTurn,
  type DmTurn,
} from "@/lib/db/dm-turns";
import { haltDmTurn, haltUnbuiltTurn } from "@/lib/dm/turn-halt";
import { assertJobLive, bindJobTurn, DmJobStopped, jobAbandoned, setJobStage } from "@/lib/dm/job-control";
import { describeStage, unbuiltReason, type DmJobStage } from "@/lib/dm/job-stage-logic";

import { autoGroups, TOOL_GROUPS, type ToolGroupId } from "@/lib/dm/tool-profiles";
import { ruleContextFor } from "@/lib/dm/rule-context";
import type { RuleContext } from "@/lib/dm/prompt-rules";
import { listRecentMessages, toldMessages, type CampaignMessage } from "@/lib/db/messages";
import { narrationShown, takeNarrationSeq } from "@/lib/dm/narration-slot";
import { getSheetById } from "@/lib/db/sheets";
import { adoptTurnAudit } from "@/lib/db/sheet-audit";
import { heldRollUserIds } from "@/lib/dice/held-rolls";
import { publishPersisted } from "@/lib/events";

import { requestTokens, sharedPrefixTokens } from "@/lib/dm/request-fit";
import { answerOutOfCharacter } from "@/lib/dm/ooc-turn";
import { setDmStatus } from "@/lib/dm/status";

import { romanceSceneNotes } from "@/lib/dm/romance-scenes";
import type { Speaker } from "@/lib/dm/speech";
import { settleCompanionLeaving } from "@/lib/dm/departure-turn";
import { elsewhereBySheet, sceneHistory } from "@/lib/dm/party-split";
import { returnDirectorNotes } from "@/lib/dm/companion-revenge";
import { buildDmMessages, type DmGameState } from "@/lib/dm/prompt";
import { listPendingPlayerWhispers } from "@/lib/db/dm-whispers";
import { listActiveFacts } from "@/lib/db/facts";
import { factQuestionCue, matchFactQuestion } from "@/lib/dm/fact-question";
import { consumePendingSparks } from "@/lib/dm/world-tick";
import { conversationInFlight } from "@/lib/dm/conversation-logic";
import { heldStepNotes } from "@/lib/dm/romance-held";
import { buildDirectorBlock } from "@/lib/dm/director-logic";
import { takeDirectorArm } from "@/lib/db/director-arms";
import { isStageEnabled } from "@/lib/dm/stages";
import { renderVariantRules } from "@/lib/dm/rules-logic";
import { storyContextTokens, storyEndpointUnreachable, storyWindowAssumed } from "@/lib/model-client";
import { restoreMentionedNpcs } from "@/lib/dm/npc-archive";
import { settleRegionalMarks } from "@/lib/dm/regional-marks";
import { buildTurnRetrieval, probeStoryWindow } from "@/lib/dm/context-retrieval";
import { type ContextTrace } from "@/lib/dm/context-budget";
import { ensureInitiativeProgress } from "@/lib/dm/encounter-tools";
import { askForInitiative } from "@/lib/dm/initiative-ask";
import { listNpcs } from "@/lib/db/npcs";
import { fireFightEvents } from "@/lib/dm/fight-events";
import { getActiveEncounter } from "@/lib/db/encounters";
import { heroFell } from "@/lib/characters/fallen-logic";
import { buildEncounterState } from "@/lib/dm/turn-encounter-state";
import { compactTurnTools, dmTurnTools, dmTurnToolTokens, dmTurnTuning, measureTurnTools, profileSignals } from "@/lib/dm/turn-tools";
import { returnStaleCards } from "@/lib/dm/turn-cards";
import { loadContext, type TurnContext } from "@/lib/dm/turn-context";
import { noteTurnOpens, rememberTurnPrompt } from "@/lib/dm/turn-ahead";
import { stateToKeep, turnPromptState, type TurnSaid } from "@/lib/dm/turn-state";
import { keepState } from "@/lib/dm/kept-state";
import { CHANGES_IN_TURN_TOKENS } from "@/lib/dm/kept-state-logic";
import { askNarratorSlots, narratorKeepsTableSlot } from "@/lib/dm/turn-warmup";

// What a turn started over by Retry carries from the prompt it replaces
// (src/lib/dm/retry-turn.ts): the director's one-turn steer, which that
// prompt already took, so it is neither lost nor taken twice.
export type CarriedTurn = { directorBlock?: string };

// The halt for a narrator that is not up yet (issue #925): the turn waits
// for it rather than packing its prompt against a window nobody reported.
export const NARRATOR_NOT_ANSWERING =
  "the narrator's server is not answering yet (it may still be loading). Press Retry once it is up.";

// How far a turn got before its first model call: the stage it was on, and
// its row once it has one.
export type OpeningTurn = { stage: DmJobStage; turn: DmTurn | null };

// The turn up to its first model call: the prompt, built against the moment,
// and the row that carries it. Null when the turn was an out-of-character
// answer, which is finished here, or parked on initiative cards before the
// model speaks (resumeDmTurn picks it up).
export async function openTurn(
  campaign: Campaign,
  history: CampaignMessage[],
  pendingWhispers: ReturnType<typeof listPendingPlayerWhispers>,
  opening: OpeningTurn,
  carried: CarriedTurn = {},
  // The turn is only an out-of-character answer (ooc-question.ts
  // oocQuestionKind): decided by the caller, before the table's window for
  // its next answers is moved.
  oocOnly = false,
): Promise<{ context: TurnContext; turn: DmTurn } | null> {
  const campaignId = campaign.id;
  // The window decides the tool profile and every budget below, so the
  // endpoint is asked for it first: the first turn after a restart (or with
  // retrieval switched off) planned against the assumed default otherwise.
  // Asked before anything of the turn is spent (a companion's leaving, the
  // initiative stragglers), since a narrator that is not up stops it here.
  await probeStoryWindow(campaign.settings);
  // And whether its server keeps a slot for the table, which decides the
  // order the prompt is told in (turn-warmup.ts narratorKeepsTableSlot):
  // asked here, so the first prompt of a process is built knowing it.
  await askNarratorSlots(campaign.settings);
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
    : { variantRulesBlock: renderVariantRules(campaign.gameSettings.variantRules, campaign.gameSettings.levelUp), houseRulesBlock: "", loreBlock: "" };
  // And, for a narrator that is read ahead, what rides whatever is said (the
  // pinned lore, the house rules that are always on): it stands before the
  // transcript, where the prompt sent ahead of this turn put it, and what
  // the lines picked follows the transcript (prompt.ts nowLast). No search:
  // it waits on no embedder.
  const standingRetrieval =
    isStageEnabled(stages, "retrieval") && narratorKeepsTableSlot(campaign.settings) ? await buildTurnRetrieval(campaign, [], toolTokens, { standing: true }) : retrieval;
  opening.stage = "setting_scene";
  setJobStage("setting_scene");
  history = sceneHistory(campaign, listRecentMessages(campaignId, 400));
  // A companion's leaving (issue 503): decided and acted on before the
  // context is read, so the prompt sees the party as it now stands.
  const leavingNotes = oocOnly ? [] : settleCompanionLeaving(campaign);
  // And the torch a player's post lights burns from here on, so the state and
  // the turn's own checks are written by its light (posted-light.ts).
  if (!oocOnly) {
    lightFromPosts(campaign, history);
  }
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
  // A Cast creature's regional effects, settled on the clock and the party's
  // place (regional-marks.ts): the facts of a region the party is not in
  // stay out of this prompt.
  const regionalAway = settleRegionalMarks(campaign);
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
  // The state as the table stands (src/lib/dm/turn-state.ts), with what only
  // this turn has.
  const said: TurnSaid = {
    oocOnly,
    changesTokens: CHANGES_IN_TURN_TOKENS,
    toolTokens,
    retrieval,
    standingRetrieval,
    encounter: encounterNow,
    ruleContext,
    steadyRules: tuning.steadyTools,
    regionalAway,
    factCue,
    conversation: talk,
    directorBlock,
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
    pendingPlayerWhispers: pendingWhispers.map((whisper) => ({
      from: whisper.characterName,
      content: whisper.content,
    })),
    leavingNotes,
  };
  const promptState: DmGameState = turnPromptState(campaign, history, context, said);
  // The GM reads its own passages as it told them, the words of a line in
  // another language among them.
  const conversation = buildDmMessages(promptState, toldMessages(history));
  // Whether it opens on what was sent ahead of it (src/lib/dm/turn-ahead.ts).
  noteTurnOpens(campaignId, conversation);
  // An answer out of character leaves the state the turns stand on alone.
  if (!oocOnly) {
    keepState(campaignId, stateToKeep(campaign, history, context, said, promptState));
  }
  if (oocOnly) {
    await answerOutOfCharacter(
      campaign,
      context,
      conversation,
      promptState.contextTrace,
      tuning.toolProfile === "compact"
        ? []
        : dmTurnTools(campaign, Boolean(encounterNow), campaign.settings.imageGenerationEnabled && campaign.settings.autoImages, tuning.leanTools, tuning.steadyTools),
      { pinned: tuning.toolProfile !== "compact" && !tuning.briefRules, thinking: tuning.thinking, bind: (turnId) => bindTurn(campaignId, turnId) },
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
  // The next turn's prompt is sent ahead once this one ends, for a table
  // whose turn was built this way (src/lib/dm/turn-ahead.ts).
  rememberTurnPrompt(campaignId, promptState);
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
export function bindTurn(campaignId: string, turnId: string) {
  for (const entry of adoptTurnAudit(turnId, bindJobTurn(turnId))) {
    publishPersisted(campaignId, "sheet_audit", { entry, characterName: getSheetById(entry.characterId)?.name });
  }
}

// A turn that failed or was stopped before its first model call. A stop
// (the lead's button, a rewind, the watchdog) says why in its own words; an
// error is logged whole and the table reads which step it broke on. A turn
// the queue already gave up on has had its notice written there.
export function haltOpeningTurn(campaignId: string, opening: OpeningTurn, error: unknown) {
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
