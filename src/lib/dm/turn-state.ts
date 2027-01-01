// The game state a turn's prompt is built from, read from the table as it
// stands. One function for the turn that opens (src/lib/dm/turn-open.ts) and
// for the prompt sent ahead of it when the turn before ends
// (src/lib/dm/turn-ahead.ts), so the two agree to the letter on everything a
// turn's end already knows.
//
// What only the opening turn has (`TurnSaid`): what was picked against the
// table's last lines, what is said once (a director's steer, the world's
// sparks, a private message, a companion's leaving) and the rules a small
// window is packed with. The prompt sent ahead passes none of it: the part
// of a prompt it sends is read from the table alone, whatever was last said.
import { heroesInTheDark, lightOverParty, skyOverParty } from "@/lib/dm/place-light";
import { placeRealms, realmScope, settingHere } from "@/lib/realms/realm-here";
import { inRealm } from "@/lib/realms/realm-scope-logic";
import { awayFrom, realmLineFor } from "@/lib/realms/realm-prompt";
import { foesAboutBlock, lastFightBlock } from "@/lib/dm/foe-return";
import { hostilesNotInBlock } from "@/lib/dm/cast-foes-scene";
import { coordinationForPrompt } from "@/lib/dm/coordination";
import { clipKeepingEnds } from "@/lib/dm/ask-logic";
import { getCampaignById, getCampaignSummaryState, listMembers, type Campaign } from "@/lib/db/campaigns";
import type { RuleContext } from "@/lib/dm/prompt-rules";
import { peakImportanceByChapter } from "@/lib/db/scene-chunks";
import { listMessagesPage, listRecentMessages, toldMessages, type CampaignMessage } from "@/lib/db/messages";
import { storyRouteKey } from "@/lib/dm/model";
import { planningCalibration } from "@/lib/dm/token-calibration";
import { notedOn } from "@/lib/dm/fact-age";
import { fightNoteAnswered } from "@/lib/dm/fight-told";
import { arrivalNoteAnswered } from "@/lib/dm/arrival-told";
import { textKey } from "@/lib/language/text-logic";
import { conscienceSecretLines, souredLeaving } from "@/lib/dm/conscience";
import { companionMomentBlock } from "@/lib/dm/departure-turn";
import { intentLinesForPrompt } from "@/lib/dm/departure";
import { elsewhereBySheet, sceneHistory, splitBlocksFor } from "@/lib/dm/party-split";
import { agendaLinesForPrompt } from "@/lib/dm/companion-agenda";
import { pactLinesForPrompt } from "@/lib/dm/pacts";
import { buildDmMessages, buildGameStateBlock, type DmEncounterState, type DmGameState } from "@/lib/dm/prompt";
import { keptStateOf, noteStateBuiltAhead } from "@/lib/dm/kept-state";
import { CHANGES_AHEAD_TOKENS, type KeptState, type StateSections } from "@/lib/dm/kept-state-logic";
import { listRecentWhispersForPrompt } from "@/lib/db/dm-whispers";
import { listChapters } from "@/lib/db/chapters";
import { listDmPrepNotes, listPublicCampaignNotes } from "@/lib/db/notes";
import { listActiveFacts } from "@/lib/db/facts";
import type { Conversation } from "@/lib/dm/conversation-logic";
import { advanceDirectorNotes } from "@/lib/dm/advance-tick";
import { exclusiveLinesForPrompt } from "@/lib/dm/romance-exclusive";
import { storytellerLinesForPrompt } from "@/lib/dm/scheme-tools";
import { isStorytellerFact } from "@/lib/dm/fact-logic";
import { listPins } from "@/lib/db/pins";
import { storyContextTokens } from "@/lib/model-client";
import { buildTurnRetrieval, type TurnRetrieval } from "@/lib/dm/context-retrieval";
import { promptWindowTokens } from "@/lib/dm/context-budget";
import { offerLinesForPrompt } from "@/lib/dm/proposal-intercept";
import { eventsForPrompt } from "@/lib/db/character-events";
import { getCurrentLocation, listLocations } from "@/lib/db/locations";
import { placeTree } from "@/lib/overworld/places";
import { placeStateLinesFor } from "@/lib/world/place-changes";
import { narratorKeepsPromptStart, narratorKeepsTableSlot } from "@/lib/dm/turn-warmup";
import { regionLinesFor } from "@/lib/db/overworld-here";
import { wayLines } from "@/lib/dm/ways";
import { stoppedJourneyLine } from "@/lib/dm/stopped-journey";
import { namedRulesBlock } from "@/lib/dm/named-rules";
import { rulerNameHere } from "@/lib/world/ruler";
import { npcRosterForPrompt } from "@/lib/dm/social-tools";
import { worldForPrompt } from "@/lib/dm/world-prompt";
import { relationshipRosterForPrompt, romanceEnabled } from "@/lib/dm/relationship-tools";
import { describeGround } from "@/lib/dm/gear-tool";
import { sceneSecretsLine } from "@/lib/dm/board-secrets";
import { languagesPartsFor } from "@/lib/dm/table-languages";
import { blockText, pickedBeyond } from "@/lib/dm/block-parts-logic";
import { betweenLinesBySheet } from "@/lib/dm/between-lines";
import { shopsBlock } from "@/lib/dm/shop-tools";
import { preparedFightsBlock } from "@/lib/dm/prepared-encounter-tool";
import { factionsBlockFor } from "@/lib/dm/faction-attention";
import { suggestEnemies } from "@/lib/bestiary";
import { dmTurnToolTokens, dmTurnTuning, measureTurnTools, turnToolsCounted } from "@/lib/dm/turn-tools";
import { directCards } from "@/lib/dm/turn-cards";
import { sceneNotesFor } from "@/lib/dm/scene-notes";
import { loadContext, recentRollsShown, type TurnContext } from "@/lib/dm/turn-context";
import { buildEncounterState } from "@/lib/dm/turn-encounter-state";
import { isStageEnabled } from "@/lib/dm/stages";
import { renderVariantRules } from "@/lib/dm/rules-logic";
import { regionalFactsAway } from "@/lib/dm/regional-marks";
import { turnCanBeSentAhead } from "@/lib/dm/turn-ahead";
import { RIGHT_NOW_HEADING, THIS_ROUND_HEADING } from "@/lib/prompt-boundary";
import type { ChatMessage } from "@/lib/model-client";

// What a turn brings to its own prompt and no turn's end can know.
export type TurnSaid = {
  // The turn is only an out-of-character answer: read by the whole table, so
  // its prompt carries none of the storyteller's own secrets.
  oocOnly: boolean;
  toolTokens: number;
  // How much may have changed before the state is written afresh rather than
  // told as changes (kept-state-logic.ts).
  changesTokens: number;
  // The house rules and lore picked against the table's last lines, and the
  // ones that ride whatever is said (context-retrieval.ts `standing`).
  retrieval: TurnRetrieval;
  standingRetrieval: TurnRetrieval;
  encounter: DmEncounterState | null;
  ruleContext: RuleContext | null;
  steadyRules: boolean;
  // The regional facts of a region the party is not in (regional-marks.ts
  // settleRegionalMarks), settled before this is called.
  regionalAway: ReadonlySet<string>;
  factCue: string;
  conversation: Conversation | null;
  directorBlock: string;
  directorNotes: string[];
  pendingPlayerWhispers: Array<{ from: string; content: string }>;
  // What the server just had a companion do on leaving (departure-turn.ts).
  leavingNotes: readonly string[];
};

export function turnPromptState(campaign: Campaign, history: CampaignMessage[], context: TurnContext, said: TurnSaid): DmGameState {
  const campaignId = campaign.id;
  const { oocOnly, toolTokens, retrieval } = said;
  const { summary, coveredCount } = getCampaignSummaryState(campaignId);
  const currentLocation = getCurrentLocation(campaignId);
  const knownPlaces = listLocations(campaignId);
  // The bigger place the party's area is part of, said or read from its
  // name, so the model files the next room of the same vault under the
  // same name (issue 548).
  const knownTree = placeTree(knownPlaces);
  const currentParentId = currentLocation ? knownTree.parentOf.get(currentLocation.id) : null;
  const currentPartOf = currentParentId ? (knownPlaces.find((place) => place.id === currentParentId)?.name ?? "") : "";
  // Who rules here, in a word on the location's own line (the factions
  // design, step 2): nothing where nobody has said.
  const ruledBy = currentLocation ? rulerNameHere(campaignId) : "";
  // The party's realm on a table of several, null on a table of one (issue
  // 1352): memory of other realms stays out of the prompt, and the realm's
  // own setting and ways onward come in. Null changes nothing below.
  const scope = realmScope(campaignId);
  const realmOfPlaceKey = scope === null ? null : placeRealms(campaignId);
  // The table's WorldForge: what it says of who and what the newest messages
  // and the scene put in play, then hidden truths, ties and secrets.
  const worldOf = (lines: readonly CampaignMessage[]) =>
    worldForPrompt(campaignId, {
      ...(realmOfPlaceKey && scope !== null ? { realm: { party: scope, ofPlace: (name: string) => realmOfPlaceKey.get(textKey(name)) } } : {}),
      // The newest message whole (to a bound) and the end of each older one:
      // what a passage ends on is what is in play now, and the first 600
      // characters of each left out a figure the narration introduced last
      // (the same cut issue 250 found in Ask).
      text: [
        campaign.scene,
        ...lines.slice(-6).map((entry, index, recent) =>
          clipKeepingEnds(entry.content, index === recent.length - 1 ? 2_400 : 600, 150, () => "..."),
        ),
      ]
        .filter(Boolean)
        .join("\n"),
    });
  const world = worldOf(history);
  const chapterImportance = peakImportanceByChapter(campaignId);
  const npcMomentText = history.slice(-6).map((entry) => clipKeepingEnds(entry.content, 600, 150, () => " ")).join("\n");
  const npcs = npcRosterForPrompt(campaignId, { romance: romanceEnabled(campaign) }).map((npc) => ({
    ...npc,
    world: world.npcNotes.get(npc.name),
    ...(realmOfPlaceKey && scope !== null && awayFrom(scope, realmOfPlaceKey, npc.location) ? { away: true } : {}),
  }));
  const languagesFor = (text: string) => {
    const parts = languagesPartsFor(campaign, {
      heroes: context.sheets.filter((sheet) => !sheet.isCompanion),
      text: [campaign.scene ?? "", text].join("\n"),
      npcs,
      place: currentLocation?.name ?? "",
      forTable: oocOnly,
    });
    return { text: parts ? blockText(parts) : "", parts };
  };
  const languages = languagesFor(npcMomentText);
  // A server that keeps a slot for the table (turn-warmup.ts
  // narratorKeepsTableSlot) is read ahead, and for it the blocks the table's
  // lines pick from stand as they are whatever is said (the scene label and
  // who is here, no line of the transcript), with what the lines picked
  // beyond that told after the transcript (prompt.ts nowLast). Every other
  // narrator reads each block whole, where it always stood.
  const readAhead = narratorKeepsTableSlot(campaign.settings);
  const standingWorld = readAhead ? worldOf([]) : null;
  const standingLanguages = readAhead ? languagesFor("") : null;
  const split = splitBlocksFor(campaign, context.sheets, currentLocation?.name ?? "", history);
  // What the narrator last read of this state (kept-state.ts). An answer the
  // whole table reads stands on it only when it holds nothing such an answer
  // is built without.
  const kept = readAhead && !said.ruleContext ? keptStateOf(campaignId) : null;
  return {
    campaign,
    keptState: kept && (!oocOnly || kept.forTable) ? { state: kept, changesTokens: said.changesTokens } : null,
    factCue: said.factCue,
    ruleContext: said.ruleContext,
    steadyRules: said.steadyRules,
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
    languagesBlock: languages.text,
    readAhead,
    ...(standingWorld && standingLanguages
      ? {
          standing: {
            houseRulesBlock: said.standingRetrieval.houseRulesBlock,
            loreBlock: said.standingRetrieval.loreBlock,
            worldBlock: standingWorld.block,
            languagesBlock: standingLanguages.text,
          },
          // Whole entries, each under the heading of its part of the block
          // (block-parts-logic.ts).
          picked: {
            houseRulesBlock: pickedBeyond({ text: retrieval.houseRulesBlock, parts: retrieval.rulesParts }, { text: said.standingRetrieval.houseRulesBlock, parts: said.standingRetrieval.rulesParts }),
            loreBlock: pickedBeyond({ text: retrieval.loreBlock, parts: retrieval.loreParts }, { text: said.standingRetrieval.loreBlock, parts: said.standingRetrieval.loreParts }),
            worldBlock: pickedBeyond({ text: world.block, parts: world.parts }, { text: standingWorld.block, parts: standingWorld.parts }),
            languagesBlock: pickedBeyond(languages, standingLanguages),
          },
        }
      : {}),
    shopsBlock: shopsBlock(campaign),
    preparedFightsBlock: preparedFightsBlock(campaign),
    members: listMembers(campaignId),
    sheets: context.sheets,
    encounter: said.encounter,
    enemySuggestions: suggestEnemies(
      campaign.gameSettings,
      context.sheets.map((sheet) => sheet.level),
      10,
    ),
    // Who the last fight left about, so the next fight brings them back as
    // they were rather than fresh (issue #667).
    // And who fell in it, so the aftermath counts no one twice (issue #1094).
    // And who is hostile and here but in no fight of it (issue 1567).
    foesAbout: [lastFightBlock(campaign, Boolean(said.encounter)), foesAboutBlock(campaign, Boolean(said.encounter)), hostilesNotInBlock(campaign)].filter(Boolean).join("\n"),
    boardSecrets: said.encounter ? "" : sceneSecretsLine(campaignId),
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
          wayLines: [...wayLines(campaignId, currentLocation.id), ...[stoppedJourneyLine(campaignId)].filter((line): line is string => line !== null)],
          ...(ruledBy ? { ruledBy } : {}),
          // What has happened here and where the routes lead (the living
          // world): only places that have a state, so most tables send none.
          placeLines: placeStateLinesFor(campaignId),
          // Under ground or under a roof, for the sky line (place-light.ts).
          skyOver: skyOverParty(campaignId),
          light: lightOverParty(campaignId),
          inTheDark: heroesInTheDark(campaignId),
        }
      : null,
    ...(scope !== null ? { setting: settingHere(campaign) } : {}),
    recentPlayerLine: [...history].reverse().find((message) => message.authorType === "player")?.content.slice(0, 400) ?? "",
    npcMomentText,
    sceneNotes: said.encounter || oocOnly ? "" : sceneNotesFor(campaignId, history, [campaign.scene, npcMomentText].filter(Boolean).join("\n")),
    namedRulesBlock: namedRulesBlock(campaign, context.sheets, history, { compact: Boolean(said.ruleContext) }),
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
      .filter((fact) => (!oocOnly || (!isStorytellerFact(fact.knownBy) && !Array.isArray(fact.knownBy))) && inRealm(fact.realmId, scope) && !fightNoteAnswered(campaignId, fact.subject) && !arrivalNoteAnswered(campaignId, fact.subject) && !said.regionalAway.has(fact.id))
      .map((fact) => ({
        category: fact.category,
        subject: fact.subject,
        fact: fact.fact,
        pinned: fact.pinned,
        knownBy: fact.knownBy,
        ...(fact.source === "simulation" ? { offScreen: true } : {}),
        ...notedOn(campaign, fact),
        // The notes a turn leaves for the next (refused-calls.ts, left-out.ts,
        // item-claims.ts and their kind) are filed this one way.
        passing: fact.category === "party" && fact.knownBy === "dm" && fact.source === "manual" && !fact.pinned,
      })),
    directorNotes: said.directorNotes,
    conversation: said.conversation,
    // A party split up (issue 951): who the scene is with, and who is not
    // in it.
    // Who is where is no secret, and a question is often about it ("we are
    // all in the Bell Chamber, please put us back together").
    splitBlock: split.standing,
    partingBlock: split.parting,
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
    directorBlock: said.directorBlock,
    npcs,
    relationships:
      campaign.gameSettings.relationships === "off"
        ? []
        : [
            ...relationshipRosterForPrompt(campaignId, { storyteller: !oocOnly, leaving: souredLeaving(campaign) }),
            // Who is spoken for, and exclusive (issue 642): only while anyone is.
            ...(romanceEnabled(campaign) ? exclusiveLinesForPrompt(campaignId) : []),
          ],
    recentWhispers: oocOnly ? [] : listRecentWhispersForPrompt(campaignId, 10),
    pendingPlayerWhispers: said.pendingPlayerWhispers,
    // What waits on a player's answer and what was settled lately
    // (issue 239), so an accepted offer is never asked about again.
    offers: offerLinesForPrompt(campaignId, context.sheetsById),
    coordinationBlock: coordinationForPrompt(campaignId),
    // Each lasting companion's values and conscience, who has left and
    // what the server just had them do (issue 503).
    conscienceBlock: companionMomentBlock(campaign, context.sheets, said.leavingNotes),
    // The cards the engine will resolve before the first model call, so
    // their lines in the transcript ask for no call.
    engineCardIds: new Set(directCards(context).map((card) => card.messageId)),
  };
}

// The state a prompt was built on, for the table's next prompts to stand on:
// the one it stood on itself, or the one it wrote afresh. Null for a prompt
// nothing is sent ahead of.
export function stateToKeep(campaign: Campaign, history: CampaignMessage[], context: TurnContext, said: TurnSaid, built: DmGameState): KeptState | null {
  const read = built.stateRead;
  if (!read) {
    return null;
  }
  if (built.keptState && read === built.keptState.state) {
    return built.keptState.state;
  }
  // The same table as an out-of-character answer is told it: where the two
  // read alike, nothing in this one is the storyteller's or one player's own.
  const told = turnPromptState(campaign, history, context, { ...said, oocOnly: true });
  buildGameStateBlock(told);
  const alike = (ours: StateSections, theirs: StateSections | undefined) => ours.length === theirs?.length && ours.every((section, index) => section === theirs[index]);
  return { ...read, forTable: alike(read.standing, told.stateParts?.standing) && alike(read.moment, told.stateParts?.moment) };
}

// The next turn's messages up to the lines told after the transcript, as the
// table stands now that a turn has ended (src/lib/dm/turn-ahead.ts). Null
// when they cannot be known: no turn has run since the app started, the
// table's rules follow the players' words (a small window), or its rules are
// no longer `rules`.
//
// It reads the table and changes nothing a person or a turn set: the upkeep
// a turn's opening does (regional marks settled on the clock and the place,
// an archived NPC the last lines name brought back, a companion's leaving,
// a fight's initiative, the world's sparks, a director's steer) is the
// turn's, done once, there. When that upkeep changes what stands (rare: the
// party walked into a Cast creature's region, the last narration named
// someone archived), the turn's prompt leaves this one and the turn reads
// the state itself.
export async function nextTurnPrefix(campaignId: string, rules: string): Promise<ChatMessage[] | null> {
  const asked = getCampaignById(campaignId);
  if (!asked || !turnCanBeSentAhead(campaignId)) {
    return null;
  }
  const tuning = dmTurnTuning(asked);
  if (tuning.toolProfile === "compact" || tuning.briefRules) {
    return null;
  }
  await measureTurnTools(asked);
  const toolTokens = dmTurnToolTokens(asked);
  // What rides whatever is said, as the turn has it before its transcript
  // (turn-open.ts).
  const retrieval = isStageEnabled(asked.gameSettings.stages, "retrieval")
    ? await buildTurnRetrieval(asked, [], toolTokens, { standing: true })
    : { variantRulesBlock: renderVariantRules(asked.gameSettings.variantRules, asked.gameSettings.levelUp), houseRulesBlock: "", loreBlock: "" };
  // Read after the last wait, as a turn reads it.
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return null;
  }
  const history = sceneHistory(campaign, listRecentMessages(campaignId, 400));
  const regionalAway = regionalFactsAway(campaign);
  const context = loadContext(campaign);
  const said: TurnSaid = {
    oocOnly: false,
    changesTokens: CHANGES_AHEAD_TOKENS,
    toolTokens,
    retrieval,
    standingRetrieval: retrieval,
    encounter: buildEncounterState(campaignId, context.sheets),
    ruleContext: null,
    steadyRules: tuning.steadyTools,
    regionalAway,
    factCue: "",
    conversation: null,
    directorBlock: "",
    directorNotes: [],
    pendingPlayerWhispers: [],
    leavingNotes: [],
  };
  const state = turnPromptState(campaign, history, context, said);
  const messages = buildDmMessages(state, toldMessages(history));
  const end = state.contextTrace?.shape?.historyEnd ?? -1;
  const after = messages[end]?.content;
  const follows = typeof after === "string" && (after.startsWith(RIGHT_NOW_HEADING) || after.startsWith(THIS_ROUND_HEADING));
  if (messages[0]?.content !== rules || !follows) {
    return null;
  }
  noteStateBuiltAhead(campaignId, stateToKeep(campaign, history, context, said, state));
  return messages.slice(0, end);
}
