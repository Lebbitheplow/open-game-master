// A turn's beginning: the prompt built from the table as it stands, and the
// turn's row made.
import { skyOverParty } from "@/lib/dm/place-light";
import { directQuestion } from "@/lib/dm/direct-npc-question";
import { fightingParty } from "@/lib/dm/party-budget";
import { placeRealms, realmScope, settingHere } from "@/lib/realms/realm-here";
import { inRealm } from "@/lib/realms/realm-scope-logic";
import { awayFrom, realmLineFor } from "@/lib/realms/realm-prompt";
import { foesAboutBlock, lastFightBlock } from "@/lib/dm/foe-return";
import { hostilesNotInBlock } from "@/lib/dm/cast-foes-scene";
import { coordinationForPrompt } from "@/lib/dm/coordination";
import { clipKeepingEnds } from "@/lib/dm/ask-logic";
import {
  allocateSeq,
  getCampaignSummaryState,
  getFloor,
  listMembers,
  type Campaign,
} from "@/lib/db/campaigns";
import { spotlightWaiting as spotlightStillWaits } from "@/lib/dm/spotlight-logic";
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
import { turnCallFit, turnMinOutputTokens } from "@/lib/dm/turn-fit";
import { autoGroups, TOOL_GROUPS, type ToolGroupId } from "@/lib/dm/tool-profiles";
import { ruleContextFor } from "@/lib/dm/rule-context";
import type { RuleContext } from "@/lib/dm/prompt-rules";
import { peakImportanceByChapter } from "@/lib/db/scene-chunks";
import { insertCampaignMessage, listMessagesPage, listRecentMessages, toldMessages, type CampaignMessage } from "@/lib/db/messages";
import { narrationShown, takeNarrationSeq } from "@/lib/dm/narration-slot";
import { getSheetById } from "@/lib/db/sheets";
import { adoptTurnAudit } from "@/lib/db/sheet-audit";
import { heldRollUserIds } from "@/lib/dice/held-rolls";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { extractStoryText } from "@/lib/story-prompt";
import { requestDmMessage, storyRouteKey } from "@/lib/dm/model";
import { planningCalibration } from "@/lib/dm/token-calibration";
import { requestTokens, sharedPrefixTokens } from "@/lib/dm/request-fit";
import { OOC_ANSWER_INSTRUCTION, OOC_UNANSWERED_PREFIX, oocAnswer, oocQuestionPending } from "@/lib/dm/ooc-question";
import { setDmStatus } from "@/lib/dm/status";
import { stripToolText } from "@/lib/dm/tool-text";
import { romanceSceneNotes } from "@/lib/dm/romance-scenes";
import type { Speaker } from "@/lib/dm/speech";
import { fightNoteAnswered } from "@/lib/dm/fight-told";
import { arrivalNoteAnswered } from "@/lib/dm/arrival-told";
import { textKey } from "@/lib/language/text-logic";
import { conscienceSecretLines, souredLeaving } from "@/lib/dm/conscience";
import { companionMomentBlock, settleCompanionLeaving } from "@/lib/dm/departure-turn";
import { intentLinesForPrompt } from "@/lib/dm/departure";
import { elsewhereBySheet, sceneHistory, splitBlockFor } from "@/lib/dm/party-split";
import { agendaLinesForPrompt } from "@/lib/dm/companion-agenda";
import { pactLinesForPrompt } from "@/lib/dm/pacts";
import { returnDirectorNotes } from "@/lib/dm/companion-revenge";
import { buildDmMessages, type DmGameState } from "@/lib/dm/prompt";
import { listPendingPlayerWhispers, listRecentWhispersForPrompt } from "@/lib/db/dm-whispers";
import { listChapters } from "@/lib/db/chapters";
import { listDmPrepNotes, listPublicCampaignNotes } from "@/lib/db/notes";
import { listActiveFacts } from "@/lib/db/facts";
import { factQuestionCue, matchFactQuestion } from "@/lib/dm/fact-question";
import { consumePendingSparks } from "@/lib/dm/world-tick";
import { conversationInFlight } from "@/lib/dm/conversation-logic";
import { advanceDirectorNotes } from "@/lib/dm/advance-tick";
import { heldStepNotes } from "@/lib/dm/romance-held";
import { exclusiveLinesForPrompt } from "@/lib/dm/romance-exclusive";
import { storytellerLinesForPrompt } from "@/lib/dm/scheme-tools";
import { isStorytellerFact } from "@/lib/dm/fact-logic";
import { buildDirectorBlock } from "@/lib/dm/director-logic";
import { takeDirectorArm } from "@/lib/db/director-arms";
import { listPins } from "@/lib/db/pins";
import { isStageEnabled } from "@/lib/dm/stages";
import { renderVariantRules } from "@/lib/dm/rules-logic";
import { storyContextTokens, storyEndpointUnreachable, storyWindowAssumed } from "@/lib/model-client";
import { restoreMentionedNpcs } from "@/lib/dm/npc-archive";
import { settleRegionalMarks } from "@/lib/dm/regional-marks";
import { buildTurnRetrieval, probeStoryWindow } from "@/lib/dm/context-retrieval";
import { promptWindowTokens, type ContextTrace } from "@/lib/dm/context-budget";
import { offerLinesForPrompt } from "@/lib/dm/proposal-intercept";
import { eventsForPrompt } from "@/lib/db/character-events";
import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { placeTree } from "@/lib/overworld/places";
import { placeStateLinesFor } from "@/lib/world/place-changes";
import { narratorKeepsPromptStart, noteTurnReuse, takeTurnHead } from "@/lib/dm/turn-warmup";
import { regionLinesFor } from "@/lib/db/overworld-here";
import { ensureInitiativeProgress } from "@/lib/dm/encounter-tools";
import { askForInitiative } from "@/lib/dm/initiative-ask";
import { npcRosterForPrompt } from "@/lib/dm/social-tools";
import { listNpcs } from "@/lib/db/npcs";
import { worldForPrompt } from "@/lib/dm/world-prompt";
import { relationshipRosterForPrompt, romanceEnabled } from "@/lib/dm/relationship-tools";
import { describeGround } from "@/lib/dm/gear-tool";
import { sceneSecretsLine } from "@/lib/dm/board-secrets";
import { languagesBlockFor } from "@/lib/dm/table-languages";
import { betweenLinesBySheet } from "@/lib/dm/between-lines";
import { shopsBlock } from "@/lib/dm/shop-tools";
import { preparedFightsBlock } from "@/lib/dm/prepared-encounter-tool";
import { fireFightEvents } from "@/lib/dm/fight-events";
import { factionsBlockFor } from "@/lib/dm/faction-attention";
import { getActiveEncounter } from "@/lib/db/encounters";
import { suggestEnemies } from "@/lib/bestiary";
import { heroFell } from "@/lib/characters/fallen-logic";
import { buildEncounterState } from "@/lib/dm/turn-encounter-state";
import { compactTurnTools, dmTurnTools, dmTurnToolTokens, dmTurnTuning, measureTurnTools, profileSignals, turnToolsCounted } from "@/lib/dm/turn-tools";
import { directCards, returnStaleCards } from "@/lib/dm/turn-cards";
import { loadContext, recentRollsShown, type TurnContext } from "@/lib/dm/turn-context";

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
    : { variantRulesBlock: renderVariantRules(campaign.gameSettings.variantRules, campaign.gameSettings.levelUp), houseRulesBlock: "", loreBlock: "" };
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
      contextLimitTokens: promptWindowTokens(storyContextTokens(campaign.settings), toolTokens, planningCalibration(storyRouteKey(campaign.settings)), turnToolsCounted(campaign)),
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
      // As two messages where the server keeps what it read, so a turn that
      // only added a line reads the second alone (prompt.ts momentApart).
      momentApart: narratorKeepsPromptStart(campaign.settings),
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
            // Under ground or under a roof, for the sky line (place-light.ts).
            skyOver: skyOverParty(campaignId),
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
        .filter((fact) => (!oocOnly || (!isStorytellerFact(fact.knownBy) && !Array.isArray(fact.knownBy))) && inRealm(fact.realmId, scope) && !fightNoteAnswered(campaignId, fact.subject) && !arrivalNoteAnswered(campaignId, fact.subject) && !regionalAway.has(fact.id))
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
  promptState.languagesBlock = languagesBlockFor(campaign, {
    heroes: context.sheets.filter((sheet) => !sheet.isCompanion),
    text: [campaign.scene ?? "", promptState.npcMomentText ?? ""].join("\n"),
    npcs: promptState.npcs ?? [],
    place: currentLocation?.name ?? "",
    forTable: oocOnly,
  });
  // The GM reads its own passages as it told them, the words of a line in
  // another language among them.
  const conversation = buildDmMessages(promptState, toldMessages(history));
  if (oocOnly) {
    await answerOutOfCharacter(
      campaign,
      conversation,
      promptState.contextTrace,
      tuning.toolProfile === "compact"
        ? []
        : dmTurnTools(campaign, Boolean(encounterNow), campaign.settings.imageGenerationEnabled && campaign.settings.autoImages, tuning.leanTools, tuning.steadyTools),
      tuning.toolProfile !== "compact" && !tuning.briefRules,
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
  // Whether a turn's first message stays the same from turn to turn here, and
  // the answer is read on the table's own slot (turn-warmup.ts takeTurnHead).
  pinned: boolean,
) {
  const campaignId = campaign.id;
  const seq = allocateSeq(campaignId);
  try {
    const { slot } = tools.length ? await takeTurnHead(campaign.settings, campaignId, conversation, tools, { opens: true, pinned }) : {};
    const { message, error, usage } = await requestDmMessage(
      campaign.settings,
      [...conversation, { role: "user", content: OOC_ANSWER_INSTRUCTION }],
      {
        ...(slot !== undefined ? { slot } : {}),
        tools,
        toolChoice: "none",
        harness: { campaignId, turn: true },
        thinking: false,
        fit: turnCallFit({ contextTrace: trace ?? null }),
        minOutputTokens: turnMinOutputTokens(campaign),
        meta: { task: "ooc_answer" },
      },
    );
    if (slot !== undefined && !error) {
      // Not what it carried: a state without the storyteller's secrets is no
      // turn's, and no snapshot is written of it.
      noteTurnReuse(campaign.settings, campaignId, usage?.cachedInputTokens);
    }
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
