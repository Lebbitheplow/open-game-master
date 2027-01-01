// The tools a DM turn offers the model, what they cost its window, and the
// arguments of a call read against the tool it names.
import { owedBondLines } from "@/lib/dm/pet-build";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { modelTuningFor } from "@/lib/dm/model-tuning";
import { turnCallOptions } from "@/lib/dm/turn-fit";
import {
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
  withoutPlacementFields,
} from "@/lib/dm/tool-profiles";
import { casts } from "@/lib/dm/rule-context";
import { appPlacesFighters } from "@/lib/dm/fight-placement";
import { companionMode } from "@/lib/dm/companion-tools";
import { groupGuidance, tracksAmmunition } from "@/lib/dm/prompt-rules";
import { getMounts } from "@/lib/db/mounts";
import { getSceneTracker } from "@/lib/db/scene-tracker";
import { listQuests } from "@/lib/db/quests";
import type { ModelTuning } from "@/lib/dm/model-tuning-logic";
import { oneCasting, PART_LISTS } from "@/lib/dm/action-parts-logic";
import { doorArgs, type DoorField } from "@/lib/dm/arg-coerce";
import { mendedArguments } from "@/lib/dm/known-ids";
import { sideAllyInList } from "@/lib/dm/cast-buff-allies";
import { namesEveryone } from "@/lib/dm/party-split-logic";
import { petInArea } from "@/lib/dm/pet-on-board";
import { listSheets } from "@/lib/db/sheets";
import { ownTurnOf } from "@/lib/dm/held-turn";
import { generateImageTool } from "@/lib/image-tool";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { fitsStoryWindow } from "@/lib/dm/model";
import { toMcpTools } from "@/lib/harness/render";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { healListRolledByServer } from "@/lib/dm/ai-gate";
import { enemiesDue } from "@/lib/dm/enemies-due";
import { NPC_CAST } from "@/lib/dm/cast-redirect";
import { souredLeaving } from "@/lib/dm/conscience";
import {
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
} from "@/lib/dm/prompt";
import { advanceWindowOpen } from "@/lib/dm/advance-tick";
import { romanceAnswerOwed } from "@/lib/dm/romance-held";
import { isStageEnabled } from "@/lib/dm/stages";
import { knownCustomModel } from "@/lib/model-client";
import { measureToolTokens, measuredToolTokens } from "@/lib/dm/tool-cost";
import { searchLoreTool } from "@/lib/dm/lore-search";
import { readCardTool } from "@/lib/dm/prep-card-tool";
import { countPrepCards } from "@/lib/db/prep-cards";
import { storyMarkTool, storyPrepHeld } from "@/lib/dm/story-tool";
import { writeCampaignNoteTool } from "@/lib/dm/note-tools";
import { estimateTokens } from "@/lib/dm/context-budget";
import { getCurrentLocation } from "@/lib/db/locations";
import { mutationTools } from "@/lib/dm/mutations";
import { castBuffTool } from "@/lib/dm/cast-tools";
import { encounterTools } from "@/lib/dm/encounter-tools";
import { restTools } from "@/lib/dm/rest-tools";
import { checkTools } from "@/lib/dm/check-tools";
import { hazardTools, partyCanSlowAFall } from "@/lib/dm/hazard-tools";
import { acceptsCall, offeredAs } from "@/lib/dm/tool-merge-logic";
import { petTools } from "@/lib/dm/pet-tools";
import { socialTools } from "@/lib/dm/social-tools";
import { npcStateTools } from "@/lib/dm/npc-state-tools";
import { listNpcs } from "@/lib/db/npcs";
import { relationshipTools } from "@/lib/dm/relationship-tools";
import { partyTools } from "@/lib/dm/party-tools";
import { sceneTools } from "@/lib/dm/scene-tools";
import { ambienceTools } from "@/lib/dm/ambience-tools";
import { mountTools } from "@/lib/dm/mount-tools";
import { handleItemTool } from "@/lib/dm/gear-tool";
import { boardSecretsNow, hideOrRevealTool } from "@/lib/dm/board-secrets";
import { shiftGroundTool } from "@/lib/dm/shift-ground";
import { effectTools } from "@/lib/dm/effect-tools";
import { worldTools } from "@/lib/dm/world-tools";
import { exploreTools } from "@/lib/dm/explore-tools";
import { binderTools } from "@/lib/dm/binder-tools";
import { factionToolsFor } from "@/lib/dm/faction-tools";
import { actionTools } from "@/lib/dm/action-tools";
import { shopTools, shopsBlock } from "@/lib/dm/shop-tools";
import { preparedEncounterTools, runPreparedEncounterTool } from "@/lib/dm/prepared-encounter-tool";
import { settlementTools } from "@/lib/dm/settlement-tools";
import { factionsInPlay } from "@/lib/dm/faction-attention";
import { companionTools } from "@/lib/dm/companion-tools";
import { getActiveBoard, getActiveEncounter, listEnemies, type Encounter } from "@/lib/db/encounters";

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
  const appPlaces = appPlacesFighters(campaign);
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
    // A table still in its lobby has no arc yet, and has one by its first
    // turn (arc.ts generateStoryArc): the list is read ahead while the heroes
    // are chosen (turn-warmup.ts), and without this tool in it the opening
    // turn read all 61,000 tokens again, two minutes of the five before the
    // first scene (2026-12-28).
    ...((campaign.storyArc || campaign.status === "lobby") && !(leanTools && inEncounter) ? [completeBeatTool] : []),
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
    ].map((tool) => (appPlaces ? withoutPlacementFields(tool as ToolDefLike) : tool)) as ToolDefLike[];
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

// Whether that cost is the narrator's own count, not the estimate.
export function turnToolsCounted(campaign: Campaign): boolean {
  if (campaign.settings.textProvider !== "custom") {
    return false;
  }
  const endpoint = storyToolEndpoint(campaign);
  const tuning = dmTurnTuning(campaign);
  return turnToolSets(campaign, tuning.toolProfile, tuning.steadyTools).every((tools) => measuredToolTokens(endpoint, tools) !== null);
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
export function keepsToolsThroughFightStart(encounter: Encounter, sheets: readonly CharacterSheet[]): boolean {
  if (enemiesDue(encounter).length) {
    return false;
  }
  if (!encounter.orderReady) {
    return true;
  }
  const up = encounter.order[encounter.turnIndex];
  return up?.kind === "pc" && !sheets.find((sheet) => sheet.id === up.characterId)?.isCompanion;
}

// A fight that ends inside the turn, by end_encounter or any other path (the
// last foe down, fled or yielded), leaves no active fight while the calls so
// far were sent the fight's list. Swapping to the out-of-fight list there
// throws away the whole cached prompt (the tools ride in its first message,
// ~57K tokens and ~75 s on a 64K local Qwen), and the turn is about to end:
// the model narrates the ending, at most with a grant_item, an XP award or a
// record_event, which both lists offer. The list changes once instead, at the
// next turn's start, where the warm-up (turn-warmup.ts) sends it ahead.
// Not when the players' own words already ask for what follows the fight
// ("I finish it off, then we make camp"): a rest, a journey, a trade or the
// loot are only in the other list, and a model held to the tools it is sent
// cannot call one by name, so it would tell a rest nobody took. That turn is
// sent the other list, as before.
export function keepsToolsThroughFightEnd(sentNoFight: boolean, inEncounter: boolean, playerWords: readonly string[]): boolean {
  return !sentNoFight && !inEncounter && !playerWords.some(asksPastFight);
}

// Words for resting, camping, travelling, trading and looting in every table
// language, by their stems. Read at any table: a false hit costs one reading
// of the prompt, a miss leaves the deed to the next turn.
const PAST_FIGHT_STEMS = [
  "rest(?:s|ing)?(?!\\p{L}|\\s+of)|sleep|camp|travel|journey|loot|buy|sell",
  "rast|raste|schlaf|lager|reise|reist|plünder|kauf|verkauf",
  "repos|dorm|voyag|pill|achet|achèt|vend",
  "descans|acamp|viaj|saque|compr",
  "ripos|accamp|viagg|sacchegg",
  "rusten|uitrust|slaap|slapen|kamp|reizen|plunder|koop|kopen",
  "hvil|sover?(?!\\p{L})|lejr|leir|rejse|plyndr|køb|kjøp",
  "vila|läger|resa|plundr|köp",
  "lepo|lepä|levä|nuku|leiri|matkus|ryöst|osta",
  "pihen|alsz|alud|tábor|utaz|fosztogat|vásárol|elad",
  "istirahat|tidur|kemah|perjalanan|jarah|beli|jual",
  "scíth|codladh|campa|taisteal|creach|ceannai",
  "отдых|отдох|спать|лагер|привал|путеш|добыч|обыск|куп|прода",
  "dinlen|uyu|yolcul|yağma|satın",
].join("|");
const PAST_FIGHT = new RegExp(`(?<!\\p{L})(?:${PAST_FIGHT_STEMS})`, "iu");

export function asksPastFight(words: string): boolean {
  return PAST_FIGHT.test(words);
}

export function compactToolsThatFit(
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
export function handleMoreTools(campaign: Campaign, turn: DmTurn, imageEnabled: boolean, rawArguments: string): ToolResult {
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
  return doorArgs(mendedArguments(campaign.id, rawArguments, sheets), {
    ...toolFields(campaign, name),
    sheets,
    alsoNames: (key, ref, args) => sideAllyInList(campaign.id, name, key, ref, args) || petInArea(name, key, ref, sheets) || namesEveryone(name, key, ref),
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
export function offersTool(tools: unknown[], name: string): boolean {
  return acceptsCall((wanted) => tools.some((tool) => (tool as { function?: { name?: string } })?.function?.name === wanted), name);
}
