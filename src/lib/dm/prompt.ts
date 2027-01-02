import { cardAlone } from "@/lib/dm/typed-words-logic";
import { ritualBooksOf } from "@/lib/srd/ritual-book";
import { dragonAncestorType } from "@/lib/srd/dragon-ancestor";
import { subclassChoicePickDescription } from "@/lib/srd/subclass-choice-picks";
import { ADVANCE_RULE } from "@/lib/dm/advance-logic";
import { defenseWords, owedBondLines } from "@/lib/dm/pet-build";
import { STORYTELLER_SECRET } from "@/lib/dm/viewer";
import { attractionWords, openToMore } from "@/lib/attraction";
import { READIED, READIED_WORDS, RELEASE_TOOLS, readiedHeld } from "@/lib/dm/readied-kinds";
import type { Campaign } from "@/lib/db/campaigns";
import { sceneIds } from "@/lib/ambience/catalog";
import type { CampaignMessage } from "@/lib/db/messages";
import type { StoredRoll } from "@/lib/db/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { ADVENTURE_BEGINS_NOTE, adventureBeginsLine, haltedTurnPrefix, LEAD_NOTE_PREFIX, type CampaignMember } from "@/lib/campaign-types";
import { heldHandsOf } from "@/lib/dice/held-rolls";
import { computeSheetDerived, findClass, findSkill, formatModifier, lineageSize, sheetSize, spellAbilityFor, spellSaveDcFor, speedFor, SRD_SKILLS } from "@/lib/srd";
import { innateSpellsFor } from "@/lib/srd/racial-grants";
import { attackSummary } from "@/lib/srd/creature-attacks";
import { encumbranceFor } from "@/lib/srd/encumbrance";
import { authoredCarryFactor } from "@/lib/srd/carry-jump-effects";
import { wearingIsExplicit } from "@/lib/srd/armor";
import { isTack } from "@/lib/srd/tack";
import { classFeatureDescription, findCustomClass } from "@/lib/classes";
import { backgroundWords, classWords, raceWords } from "@/lib/sheet-words";
import { selectedCharacter } from "@/lib/player-characters";
// The genre catalogs' rules text, all of it: the model reads it beside a
// custom feature (src/lib/classes/feature-text.ts).
import "@/lib/classes/feature-text-all";
import { rechargeOf, resourceDef } from "@/lib/srd/class-resources";
import { foretoldStateLine } from "@/lib/dm/foretold-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { subclassFeatureDescription } from "@/lib/srd/features";
import { subclassExtrasForTable } from "@/lib/db/subclass-extras";
import { authoredFeatureTags } from "@/lib/srd/authored-effects";
import { rollKeyCue } from "@/lib/srd/roll-keys";
import { heldRollKeys } from "@/lib/dm/roll-feature-riders";
import { describeConditionDuration, describeExhaustion, effectiveMaxHp } from "@/lib/dm/condition-logic";
import { slowedSpeed } from "@/lib/dm/vitals-logic";
import { acWithEffects } from "@/lib/dm/ac-effects";
import { describeConditionEffects } from "@/lib/srd/condition-effects";
import { presetFor, packFor, type SettingRef } from "@/lib/worlds/preset";
import { nameRegisterHint } from "@/lib/genres";
import { renderWorldPrimer } from "@/lib/worlds/primer-logic";
import { packIds } from "@/lib/worlds/reskin-logic";
import { genreClassIds } from "@/lib/classes";
import { actHoardWaits } from "@/lib/dm/act-hoard";
import { ARC_TURNING_HEADING, renderArcPrompt, renderedOpenSubArcs } from "@/lib/dm/arc-logic";
import type { ArcTrace } from "@/lib/dm/arc-relevance";
import type { LoreTrace } from "@/lib/dm/world-lore-logic";
import { renderWorldArcsForPrompt } from "@/lib/dm/world-arc-logic";
import { CHANGED_HEADING, stateChanges, type KeptState, type StateSections } from "@/lib/dm/kept-state-logic";
import { factLine, renderFactsForPrompt, sceneFacts, type FactLike } from "@/lib/dm/fact-logic";
import { companionCapabilityCue } from "@/lib/dm/companion-question";
import { FIGHT_STATE_CUE, MOMENT_INSTRUCTION, RIGHT_NOW_HEADING, splitAtMoment, splitAtNow, splitAtRound, THIS_FIGHT_HEADING, THIS_MOMENT_HEADING, THIS_ROUND_HEADING, THIS_TURN_HEADING } from "@/lib/prompt-boundary";
import { phraseVarietyNote, repeatedPhrase } from "@/lib/dm/text-repair-logic";
import { habitNote } from "@/lib/dm/narration-habit-logic";
import { closingVarietyNote, repeatedClosing, repeatedSpeech, speechVarietyNote, withoutLineLabels } from "@/lib/dm/narration-tidy-logic";
import { isNarration, isOocAnswer, isPrologue, saidAloud } from "@/lib/dm/ooc-question";
import { companionMode } from "@/lib/dm/companion-tools";
import { companionRitualOptions } from "@/lib/dm/companion-rituals";
import { conscienceSetting, consciousCompanions, souredLeaving } from "@/lib/dm/conscience";
import type { SouredLeaving } from "@/lib/dm/relationship-logic";
import { conscienceRules } from "@/lib/dm/conscience-logic";
import { DEED_KINDS } from "@/lib/dm/companion-values-logic";
import { commanderOf } from "@/lib/dm/companion-command";
import { describeInstant, normalizeClock } from "@/lib/dm/calendar";
import { skyMomentOf, sunLight } from "@/lib/dm/sun-logic";
import { inTheDarkWords, skyWords, type DarkSight, type Light, type SkyOver } from "@/lib/dm/notice-logic";
import { describeWeather } from "@/lib/srd/weather";
import { describeParty, normalizeParty } from "@/lib/dm/party-logic";
import { heldDiceBlock } from "@/lib/dm/held-dice-logic";
import { partyStoryOf, partyStoryPromptLines } from "@/lib/dm/party-story";
import { formationPartyIds } from "@/lib/dm/roster";
import { liveSceneTracker } from "@/lib/dm/scene-goal";
import { trackerPromptBlock } from "@/lib/dm/scene-tracker-logic";
import { getAmbience } from "@/lib/db/ambience";
import { describeAmbience } from "@/lib/ambience/logic";
import { listEffects } from "@/lib/db/active-effects";
import { listQuests } from "@/lib/db/quests";
import { renderQuestsForPrompt, renderSettledQuestsForPrompt } from "@/lib/dm/quest-logic";
import { describeEffect } from "@/lib/dm/effects-logic";
import { getMounts } from "@/lib/db/mounts";
import { describeMount, independentMount } from "@/lib/srd/mounts";
import { formatCopper, formatPrice, purseCoins, purseCopper } from "@/lib/srd/currency";
import { coverPromptBlock } from "@/lib/dm/delegation";
import { ENGINE_BOUNDARY_CHECK, ENGINE_BOUNDARY_RULES } from "@/lib/dm/engine-boundary";
import { normalizeGm, normalizeSafety, renderGmBlock, renderSafetyBlock } from "@/lib/dm/safety-logic";
import { fightNarrationRule, renderNarrationStyle } from "@/lib/dm/narration-style-logic";
import { renderChapterLod } from "@/lib/dm/chapter-lod";
import { buildPinnedMemoriesBlock } from "@/lib/dm/pin-logic";
import { NPC_PROMPT_MAX, rankNpcsForPrompt } from "@/lib/dm/npc-rank-logic";
import {
  computeBudgets,
  cutCoveredHistory,
  estimateTokens,
  fitHistory,
  fitHistoryAhead,
  historyAllowanceTokens,
  historyGapNote,
  responseReserveTokens,
  usableTokens,
  type BlockKind,
  type ContextTrace,
} from "@/lib/dm/context-budget";
import type { ChatMessage } from "@/lib/model-client";
import { describeIntent, ENGINE_RESOLVED } from "@/lib/dm/intent-logic";
import { withoutServerLines } from "@/lib/dm/tool-text";
import { withoutWrittenCalls } from "@/lib/dm/written-calls";
import { describeEquipmentItem } from "@/lib/dm/equipment-line";
import { featPromptLine } from "@/lib/dm/feat-line";
import { entriesAt } from "@/lib/dm/item-text";
import { summonStateLine } from "@/lib/dm/summon-rules";
import { owedSummonLines } from "@/lib/dm/standing-summons";
import { owedFeatureLines } from "@/lib/dm/owed-feature-lines";
import { appPlacesFighters } from "@/lib/dm/fight-placement";
import { dmSystemText, encounterRulesText, tracksAmmunition, type RuleContext } from "@/lib/dm/prompt-rules";
import { healthState } from "@/lib/bestiary/health";
import { fightRosterLine } from "@/lib/dm/foe-carry-logic";
import { alliesDueLine, alliesRosterLine, allySidesEntry, awayNpcsArrive, behindDoorNote, type OutWhy } from "@/lib/dm/ally-turn-logic";
import { ALL_BROKEN_LINE } from "@/lib/dm/morale-logic";
import { rollerName } from "@/lib/roll-labels";
import { tableHazards } from "@/lib/srd/table-hazards";
import { tableWorkLine } from "@/lib/dm/recipe-craft";
import { waypointProperty } from "@/lib/dm/waypoint-logic";
import { languageDirective } from "@/lib/dm/table-language-logic";
import { OFFER_NOTE_PREFIX, renderOffersBlock, type OfferLine } from "@/lib/dm/proposal-logic";
import { ENEMY_TURNS_CUE } from "@/lib/dm/enemies-due";
import { CREATURE_TYPES } from "@/lib/bestiary/creature-type";
import { CHECK_KEY_PROPERTIES, NONE, SAVE_AGAINST } from "@/lib/dm/roll-about";
import { stopWordsFor } from "@/lib/language/language";
import { separateQuestLogTail, textKey } from "@/lib/language/text-logic";
import { spellStyleFor } from "@/lib/srd/spell-prep";
import { conversationNote, type Conversation } from "@/lib/dm/conversation-logic";
import { declaredAgain, declaredAgainNote } from "@/lib/dm/declared-again-logic";
import { ADVANTAGE_SOURCES } from "@/lib/dm/pc-attack-options";
import { PLACE_DIRECTIONS, PLACE_DISTANCES } from "@/lib/overworld/places";
import { heroTold, type HeroFacts } from "@/lib/dm/hero-facts-logic";
import { heroFell } from "@/lib/characters/fallen-logic";
import { personaLine } from "@/lib/backgrounds/persona-logic";
import { hitDiceLeft, hitDicePoolsLeft } from "@/lib/srd/hit-dice-left";

// The rolls the moment shows have landed and been told (issue 931): under a
// bare "Recent rolls" the model told last round's 6 damage on the hero again
// as the enemy's new blow.
export const RECENT_ROLLS_HEADING = "Recent rolls (already resolved and on the table; never narrate one again as new):";

export { DM_SYSTEM, dmSystemText, ENCOUNTER_RULES, encounterRulesText } from "@/lib/dm/prompt-rules";

// Full system prompt for a campaign: base rules plus genre flavor plus any
// custom world text. settingsRules are the optional rules that change only
// with the campaign's settings (real dice, companions, relationships): they
// join the rules above the turn heading, which the Claude Code harness caches
// (src/lib/prompt-boundary.ts).
export function buildDmSystem(
  campaign: Campaign,
  settingsRules: readonly string[],
  // A compact call's rules: only the lines its tools and party need
  // (src/lib/dm/prompt-rules.ts). Absent: every rule, as always.
  ruleContext: RuleContext | null = null,
  // The realm's own setting while the party is in one that has it (issue
  // 1352); the campaign's otherwise.
  setting: SettingRef = campaign.gameSettings,
): string {
  const preset = presetFor(setting);
  // The engine-boundary contract leads: one labelled statement of which facts
  // the runtime owns, which the numbered rules below it then apply tool by
  // tool (src/lib/dm/engine-boundary.ts).
  // The table's safety limits stand first of all (docs/vtt-parity-
  // implementation-plan.md 9.1): they outrank the engine boundary as well
  // as every rule under it.
  // The short rules say the boundary in their own three steps, so a small
  // model reads it once rather than twice.
  const parts = [
    renderSafetyBlock(normalizeSafety(campaign.gameSettings.safety)),
    ...(ruleContext?.brief
      ? []
      : [campaign.gameSettings.narrationGuard ? `${ENGINE_BOUNDARY_RULES}${ENGINE_BOUNDARY_CHECK}` : ENGINE_BOUNDARY_RULES]),
    dmSystemText(tracksAmmunition(campaign), ruleContext, appPlacesFighters(campaign)),
  ];
  const gmBlock = renderGmBlock(normalizeGm(campaign.gameSettings.gm));
  if (gmBlock) {
    parts.push(gmBlock);
  }
  const styleBlock = renderNarrationStyle(
    campaign.gameSettings.narrationLength,
    campaign.gameSettings.styleNotes,
    campaign.gameSettings.combatPace,
  );
  if (styleBlock) {
    parts.push(styleBlock);
  }
  if (preset.dmFlavor) {
    parts.push(preset.dmFlavor);
  }
  if (campaign.gameSettings.genre === "custom" && campaign.gameSettings.customGenreText) {
    parts.push(`Tone and world, set by the table: ${campaign.gameSettings.customGenreText}`);
  }
  const language = languageDirective(campaign.gameSettings.tableLanguage);
  if (language) {
    parts.push(language);
  }
  parts.push(...settingsRules);
  // Closes what changes only with the campaign's settings; the cover block's
  // countdown below changes every turn (src/lib/prompt-boundary.ts).
  parts.push(THIS_TURN_HEADING);
  // Assisted mode, DM stepped away: the model is standing in for a person for
  // a counted stretch, and is told so plainly rather than being left to run
  // someone else's campaign as if it were its own.
  const cover = coverPromptBlock(campaign.dmCover);
  if (cover) {
    parts.push(cover);
  }
  return parts.join("\n\n");
}

// Active-encounter snapshot for the GAME STATE block. Exact enemy HP is
// model-facing only; players see vague health states.
export type DmEncounterState = {
  round: number;
  orderReady: boolean;
  order: Array<{ name: string; current: boolean }>;
  awaitingInitiative: string[];
  // The characters this fight goes on without until they arrive (issue 740).
  away?: string[];
  // And the NPCs of the party's side it goes on without (issue 1787).
  awayNpcs?: string[];
  // In the order, and behind a door they come through on their own turn.
  behindDoor?: string[];
  // What the combatant whose turn it is still has to spend, or null before
  // they have spent anything (src/lib/dm/action-budget.ts).
  turnBudget: string | null;
  // The acting character's movement left this turn, as the board counts it,
  // or null when they have no token on a board.
  movementLeft: string | null;
  // The current combatant's name while their turn waits on their player
  // (src/lib/dm/player-word.ts characterAwaitingPlayer).
  awaitingPlayer: string | null;
  // Their player only spoke in character since the DM last spoke (issue
  // 1108); optional for a state built before it existed.
  awaitingSpoke?: boolean;
  // The current character's name while their player keeps them where they
  // stand (src/lib/dm/player-word.ts characterHeld); optional for a state
  // built before it existed.
  holding?: string | null;
  // What the hero now up said they do as the fight broke out, kept for this
  // turn (src/lib/dm/kept-deeds.ts).
  keptDeed?: string;
  // The enemies a pass made outside the model's turn left owed their turns
  // before the current character's (src/lib/dm/enemies-due.ts); absent when
  // none are. The pass's table note names them too
  // (src/lib/dm/encounter-tools.ts advancePointer); this adds their ids and
  // what to do.
  // `round`: the round the current character's turn is in, the next one
  // when the enemies due close this one.
  // `endsRound`: the enemies are the last of that round, and `before` opens
  // the next (`round`), rather than acting first in it.
  // `ally`: at the party's side of its own will (ally-turn-logic.ts).
  enemiesDue?: { before: string; enemies: Array<{ enemyId: string; name: string; ally?: true }>; round: number; endsRound?: number };
  // The hits a reaction may still answer, by character (turn.ts
  // openHitsForState); `ai` marks a companion nobody commands, whose
  // reactions are the AI's. Absent when none are open.
  openHits?: Array<{ characterId: string; name: string; ai: boolean; hits: Array<{ hitId: string; what: string }> }>;
  // A lair fight's printed options, numbered as lair_action takes them
  // (src/lib/dm/legendary-tools.ts); absent when the lair prints none.
  lairOptions?: string[];
  legendaryOffer?: string;
  enemies: Array<{
    enemyId: string;
    name: string;
    hp: string;
    ac: number;
    status: string;
    conditions: string[];
    attacks: Array<{ name: string; toHit: number; damage: string; type: string; bonusAction?: boolean }>;
    traits: string[];
    resist: string;
    immune: string;
    vulnerable: string;
    concentration: string | null;
    // Its movement left this turn when that is not its plain speed: Dashed,
    // already walked, Disengaged (src/lib/dm/enemy-speed.ts enemyMovementNote).
    moving?: string;
    // Who it rides or carries (issue 1055).
    pair?: string;
    // On an enemy the genre draws in disguise, until it is revealed: how to
    // say the mask is off (src/lib/dm/reveal-tools.ts disguiseNote).
    disguise?: string;
    // The phase its block is in, by the author's name (phase-logic.ts).
    phase?: string;
    // Its nerve broke (issue 1501, src/lib/dm/morale.ts): it runs or yields.
    broken?: true;
  }>;
  // Every enemy still standing has broken: the GM is told to end the fight.
  allBroken?: true;
  // Combatants fighting on the side their kind does not (issue 503): a
  // character turned against the party, a creature the party dominates.
  // `ally`: an enemy row with the party of its own will (an NPC who travels
  // with it), not one a Dominate spell holds.
  sides?: Array<{ id: string; name: string; kind: "sheet" | "enemy"; side: "party" | "foe"; ally?: true; out?: OutWhy }>;
  // A hero lying at 0 HP on a water square: what the rules make of it
  // (src/lib/dm/drowning-logic.ts). Absent when nobody is.
  downInWater?: string[];
  // Serialized tactical grid with every token's position; null when the
  // encounter has no battle map.
  map: string | null;
};

export type DmGameState = {
  // The party's records on a question put to one NPC or companion this turn
  // (src/lib/dm/fact-question.ts factQuestionCue); empty when none applies.
  factCue?: string;
  // The player messages whose cards the engine resolves before the model is
  // asked (src/lib/dm/turn-cards.ts directCards): their card lines say so.
  engineCardIds?: ReadonlySet<string>;
  campaign: Campaign;
  members: CampaignMember[];
  sheets: CharacterSheet[];
  encounter?: DmEncounterState | null;
  enemySuggestions?: Array<{ slug: string; name: string; cr: number }>;
  // Who is still about after the last fight, for the GM: the knocked out
  // and the fled, with the id that brings one back as they are (issue #667,
  // src/lib/dm/foe-return.ts foesAboutBlock). Empty when nobody is.
  foesAbout?: string;
  // What an exploring board keeps from the players (board-secrets.ts
  // sceneSecretsLine). Empty when it keeps nothing.
  boardSecrets?: string;
  recentRolls: StoredRoll[];
  storySummary: string;
  // The newest message the chapter summaries or the rolling summary cover;
  // the transcript leaves out what is older (cutCoveredHistory).
  summaryCoveredSeq?: number | null;
  // A chat model reads the game state's turn-to-turn part after the
  // transcript, as one user message, so a server that caches the prompt's
  // start (llama-server) reuses the history from one turn to the next. An
  // agent program's rendering (src/lib/harness/render.ts) moves that part
  // itself, so its prompt leaves it in the system message.
  momentAfterHistory?: boolean;
  // A chat model reads the rules as the system message, a fight's rules as
  // the message after them (issue 1401), and the game state from
  // THIS_TURN_HEADING on as a user message before the transcript. llama-server keeps a hybrid
  // model's cache (Qwen3.5 and 3.6) or a sliding-window one's (Gemma) only
  // where a message starts, and the state changes every turn: inside the
  // system message it made each turn read the whole prompt again, 40K
  // tokens and 140 seconds on a BC-250, where now the tools and rules are
  // reused. An agent program's rendering splits the prompt itself.
  stateAfterRules?: boolean;
  // With stateAfterRules, for a narrator whose server keeps the prompt it
  // read (a local llama-server): the state as two messages, both before the
  // transcript. The first holds what ordinary play leaves alone (the premise,
  // the world, the canon, who the heroes are and what they can do) and stays
  // byte for byte the same from turn to turn; the second opens on
  // THIS_MOMENT_HEADING and holds the rest. As one message, a new line of
  // chat or a step into the next room had the whole state read again with the
  // transcript, thousands of tokens a turn. What a move, a tool call of
  // ordinary play or a fight's every blow changes moves to the second message
  // (buildGameStateBlock `turning`).
  // After the transcript, right before the lines the turn answers, a short
  // third: in a fight the round (fightStateLast), out of one, for a narrator
  // that is read ahead, the date and what the newest lines bring up (nowLast).
  momentApart?: boolean;
  // The narrator's server has shown that it keeps a slot for the table's
  // turns (src/lib/dm/turn-warmup.ts narratorKeepsTableSlot), so the prompt
  // of the next turn is sent ahead when a turn ends
  // (src/lib/dm/turn-ahead.ts). Only then is the prompt told in the order
  // that makes that worth doing: everything a turn's end knows before the
  // transcript, what it cannot know after it (nowLast), and the transcript
  // cut where the prompt sent ahead cut it. Every other narrator, any other
  // custom address among them, reads the prompt as it always did.
  readAhead?: boolean;
  // The state this table's narrator last read whole, when it is read ahead
  // (kept-state.ts), and how many tokens of changes may be told beside it
  // before the state is written afresh. Unset or null, it is written afresh.
  keptState?: { state: KeptState; changesTokens: number } | null;
  // Written by buildDmMessages: the state this prompt stands on, for the next
  // to stand on. Unset where the prompt is not one that is read ahead.
  stateRead?: Omit<KeptState, "forTable">;
  // Written by buildGameStateBlock for such a prompt: the block in its parts.
  stateParts?: StateParts;
  // The blocks the table's last lines pick from, as they are whatever is
  // said (src/lib/dm/turn-state.ts): the pinned lore, the house rules that
  // always ride, what the world says of where the party stands, the languages
  // spoken here. Out of a fight these stand before the transcript, so that
  // part of the prompt follows the table alone, is known when a turn ends and
  // can be read ahead (src/lib/dm/turn-ahead.ts); what the lines pick beyond
  // them is said after the transcript (nowLast). Unset, the blocks stand as
  // given.
  standing?: {
    houseRulesBlock: string;
    loreBlock: string;
    worldBlock: string;
    languagesBlock: string;
  };
  // And what the table's lines picked of each beyond that: whole entries,
  // under the heading of their part of the block (block-parts-logic.ts).
  // Unset, nothing is said of a block after the transcript unless none of it
  // stands.
  picked?: {
    houseRulesBlock: string;
    loreBlock: string;
    worldBlock: string;
    languagesBlock: string;
  };
  currentLocation?: {
    name: string;
    layoutDescription: string;
    connections: string[];
    // The bigger place it is part of, "" for a place of its own (issue 548).
    partOf?: string;
    // On a table of several realms only (issue 1352): the realm the party
    // is in and the ways out of it (src/lib/realms/realm-scope-logic.ts).
    realmLine?: string;
    // Whose land this is and what the region map draws close by (issue 1590,
    // src/lib/db/overworld-here.ts); none while nobody has drawn on it.
    regionLines?: string[];
    // Where the places the party came from lie, and what is left of a journey
    // something stopped (ways.ts, stopped-journey.ts); none on most tables.
    wayLines?: string[];
    // Who rules here, by name (src/lib/world/ruler.ts): absent where nobody
    // has said, and for a ruler the party has not heard of.
    ruledBy?: string;
    // What has happened to this place and the places its routes lead to
    // (src/lib/world/place-changes.ts placeStateLinesFor); none on most tables.
    placeLines?: string[];
    // What stands over the party there, for the sky line: unsaid, the open sky.
    skyOver?: SkyOver | null;
    // The light there, and the heroes who see nothing in it.
    light?: Light | null;
    inTheDark?: DarkSight | null;
  } | null;
  // The setting the party plays in now, when a realm of several gives it one
  // of its own (src/lib/realms/realm-here.ts settingHere); else the
  // campaign's.
  setting?: SettingRef;
  visitedLocationNames?: string[];
  // Recent lasting milestones per campaign character id.
  recentEventsByCharacter?: Map<string, string[]>;
  // Afflictions, lifestyle and downtime per character id
  // (src/lib/dm/between-lines.ts).
  betweenBySheet?: Map<string, string[]>;
  // Closed story chapters, oldest first: index, title, one-line hook.
  // Sealed chapters, oldest first. Rendered at level of detail
  // (src/lib/dm/chapter-lod.ts): summary for the recent and the important,
  // synopsis for the rest. `importance` is the chapter's peak scene score.
  chapters?: Array<{
    id?: string;
    index: number;
    title: string;
    oneLiner?: string;
    summary?: string;
    importance?: number;
  }>;
  // Public party notes (lead-curated canon), pinned first.
  publicNotes?: Array<{ pinned: boolean; title: string; body: string }>;
  // Things dropped rather than lost, where they lie (src/lib/dm/gear-tool.ts
  // describeGround, issue #424).
  groundItems?: string[];
  // The DM's private prep notes (src/lib/db/notes.ts listDmPrepNotes).
  dmPrepNotes?: Array<{ title: string; body: string }>;
  // Server-tracked world facts (the divergence register), newest first.
  facts?: FactLike[];
  // Sparks from the world-simulation tick, consumed into this turn.
  directorNotes?: string[];
  // A player answering someone who just spoke to them
  // (src/lib/dm/conversation-logic.ts): that person answers first.
  conversation?: Conversation | null;
  // A party split up (src/lib/dm/party-split.ts): the lines that say who the
  // scene is with, and where each character who is not in it is, by id.
  splitBlock?: string;
  // The parting the players' newest words bring this turn (party-split.ts
  // splitBlocksFor), said with the split.
  partingBlock?: string;
  elsewhere?: Map<string, string>;
  // Tracked NPCs and how they currently feel about the party, plus a
  // bounded agency fragment (personality leans, bonds, goals, pressure).
  npcs?: Array<{
    name: string;
    attitude: string;
    trait: string;
    location: string;
    agency?: string;
    aliases?: string[];
    witnessNote?: string;
    statBlock?: string;
    // Hostile with no stat block: the server fits one when a fight names them.
    fitted?: boolean;
    // Their gender, and at a romance table who they are drawn to.
    identity?: string;
    // From the table's WorldForge: hidden truth, ties, secrets kept.
    world?: string;
    // Prisoner, bound, down, with the party (npc_state); "" for free and standing.
    state?: string;
    // Kept near the roster's head wherever the record puts them (a prisoner).
    inView?: boolean;
    // The party has met them, or stood where they are.
    met?: boolean;
    // Their place lies in another realm than the party's (issue 1352): ranked
    // after everyone of this realm.
    away?: boolean;
  }>;
  // Server-tracked standing between each character and each NPC/companion,
  // one bounded line each (src/lib/dm/relationship-logic.ts).
  relationships?: string[];
  // The storyteller's own secrets, one formatted line each: who is open to
  // advances, an NPC ready to make a move, an NPC's act and its motive
  // (src/lib/dm/scheme-tools.ts storytellerLinesForPrompt). Rendered as one
  // section, kept on storytellerBlock, and costed as its own context-trace
  // row tagged STORYTELLER_SECRET (src/lib/dm/viewer.ts), which the Context
  // tab leaves out for the lead. #503's stored intents (src/lib/dm/departure.ts
  // intentLinesForPrompt) and pacts (src/lib/dm/pacts.ts pactLinesForPrompt)
  // are here.
  storytellerLines?: string[];
  storytellerBlock?: string;
  // The notes made for this scene between turns, "" with none
  // (src/lib/dm/scene-notes-logic.ts).
  sceneNotes?: string;
  // A prompt whose answer goes to the whole table (an out-of-character
  // answer): built without the storyteller's secrets.
  withholdStorytellerSecrets?: boolean;
  // Private one-way notes the DM already sent via send_whisper, so it
  // remembers its own secrets across turns.
  recentWhispers?: Array<{ to: string; content: string }>;
  // Private messages players sent the DM that no turn has handled yet.
  pendingPlayerWhispers?: Array<{ from: string; content: string }>;
  // A plan the party staged together, resolved into this turn (issue 254).
  coordinationBlock?: string | null;
    // Offers to players still waiting, and those settled recently and how
  // (src/lib/dm/proposal-logic.ts, issue 239).
  offers?: OfferLine[];
  // Prebuilt retrieval blocks (src/lib/dm/context-retrieval.ts): variant
  // rules, retrieved house-rule chunks, and retrieved world lore. Built
  // before the prompt so this module stays synchronous.
  variantRulesBlock?: string;
  // The prepared fights the storyteller can start by name
  // (src/lib/dm/prepared-encounter-tool.ts).
  preparedFightsBlock?: string;
  houseRulesBlock?: string;
  loreBlock?: string;
  // The factions block (docs/vtt-parity-implementation-plan.md section 6).
  factionsBlock?: string;
  // The table's WorldForge, DM-only (src/lib/dm/world-prompt.ts).
  worldBlock?: string;
  shopsBlock?: string;
  // Written while the state block is built, so the trace can cost the sky
  // line and the quest log on their own (docs/vtt-parity-implementation-plan.md
  // section 15).
  skyLine?: string;
  questsBlock?: string;
  // The pinned memories as rendered, costed on their own in the trace: they
  // are never dropped, so a small window shows what they hold of it.
  pinsBlock?: string;
  // A one-turn steer the party lead armed (src/lib/dm/director-logic.ts).
  // Rides last in the payload, after the player's own message, because
  // recency is the whole point: it has to outweigh the scene it is bending.
  directorBlock?: string;
  // The window the message blocks are packed against: the model's context
  // window less the tool definitions and the reply reserve
  // (promptWindowTokens in src/lib/dm/context-budget.ts). Falls back to a
  // modest default when unset.
  contextLimitTokens?: number;
  // What the tool definitions cost on every call, already taken off
  // contextLimitTokens; recorded so the Context panel shows them beside the
  // blocks rather than as missing room.
  toolTokens?: number;
  // The model's whole window, for the limit the trace shows: the window less
  // the reply reserve, never a nominal figure larger than the window.
  windowTokens?: number;
  // Set for a compact call (src/lib/dm/tool-profiles.ts): the rules carry
  // only the lines its tools, party and moment need.
  ruleContext?: RuleContext | null;
  // The window has room for one tool list in and out of a fight
  // (model-tuning-logic.ts steadyTools), and so for the rules of what the
  // table may yet meet: they are said from the first scene, since a line
  // added to the first message later has it all read again.
  steadyRules?: boolean;
  // Excerpts the table pinned; injected unconditionally, no relevance filter.
  pins?: Array<{ text: string }>;
  // The newest lines, for which tracked NPCs the roster lists first when it
  // cannot list them all (src/lib/dm/npc-rank-logic.ts).
  npcMomentText?: string;
  // The whole text of the items and feats the players' newest lines name
  // (src/lib/dm/named-rules.ts), usually none: the sheet's lines sum them up.
  namedRulesBlock?: string;
  // Each lasting companion's values, conscience rung and any ultimatum
  // (issue 503, src/lib/dm/conscience.ts), in the moment: rungs move turn
  // to turn.
  conscienceBlock?: string;
  // The newest player line, for the arc render's scene cues (issue #301):
  // what the party just said it is doing names the event it is walking
  // toward before the location changes.
  recentPlayerLine?: string;
  // Written by buildGameStateBlock when the arc renders: what it showed and
  // held back, copied onto contextTrace by buildDmMessages.
  arcTrace?: ArcTrace;
  // The workshop languages that bear on this turn, usually none
  // (src/lib/dm/table-languages.ts).
  languagesBlock?: string;
  // What the world lore block kept and held back, and why (issue #305):
  // built with the block by buildTurnRetrieval, copied onto contextTrace.
  loreTrace?: LoreTrace;
  // The house rules shown and left out, copied onto contextTrace likewise.
  rulesTrace?: { shown: string[]; omitted: string[] };
  // Filled in by buildDmMessages: what each block cost and what was dropped.
  // Mutable on purpose, so the caller can persist it on the dm_turns row
  // without buildDmMessages changing its return type.
  contextTrace?: ContextTrace;
};

// Appended to the system prompt when companions are enabled for the
// campaign; the party-mode sentence adapts to the resolved mode.
export function companionRules(campaign: Campaign, mode: "full" | "guests"): string {
  const preset = presetFor(campaign.gameSettings);
  // A world pack names the callings that exist in it, and that list is
  // narrower and truer than the genre tags, so it wins when there is one.
  const packClasses = packIds(packFor(campaign.gameSettings), "classes");
  const classIds = packClasses.length
    ? packClasses
    : genreClassIds(campaign.gameSettings.genre);
  const setting = [
    `- Companions belong to THIS world (${preset.name}), not to generic fantasy.`,
    // By name, not id: a snake_case id reads to a model as a tool to call.
    classIds.length
      ? ` Only these classes exist here: ${classIds.map((id) => findClass(id)?.name ?? id).join(", ")}; add_companion refuses anything else.`
      : "",
    ` ${preset.raceHint}`,
    preset.nameHints ? ` Name them in the world's register: ${nameRegisterHint(preset.nameHints)}` : "",
  ].join("");
  const kinds =
    mode === "full"
      ? `Two kinds exist: kind 'party' travels with the party until dismissed (recruit one when a solo player wants company, asks for allies, or the story earns a lasting bond); kind 'guest' is a scene-scoped ally (a town soldier joining one battle, a guide for one stretch of road) and MUST be dismissed with dismiss_companion when their scene ends.`
      : `Only kind 'guest' is allowed at this table: scene-scoped allies (a town soldier joining one battle, a guide for one stretch of road). A guest MUST be dismissed with dismiss_companion when their scene or battle ends; never keep one around as a de-facto party member.`;
  return `AI companions: you may write allied characters with REAL sheets into the story. ${kinds}
${setting}
- A friendly NPC who joins one fight (a guard who takes your side) is a 'guest': add_companion them so the server tracks their HP, initiative, and attacks. When a fight ends, every guest is dismissed AUTOMATICALLY and a table note says so; narrate their goodbye, and add_companion them again if the story keeps them around.
- An ally who will fight or be targeted MUST go through add_companion BEFORE you narrate them joining; without it an ally has no sheet and cannot fight, be attacked, or be healed. A creature (a tamed manticore) joins with its own stat block instead: set_npc with race naming it, then npc_state withParty true. Background NPCs (shopkeepers, quest-givers) are NOT companions.
- A character's OWN bound creature (a familiar from Find Familiar, a Beast Master's companion, a Drakewarden's drake, a story pet) is a pet on their sheet, not a companion: a caster's Find Familiar is cast with cast_buff (the form in variant), and the others come with summon_pet (refused to characters who lack the feature). It stands on the map and follows its owner; when they send it to scout or to a place, call move_token with its name on their turn. It attacks with pet_attack on the owner's own turn (it costs what the bond says: a Beast Master's companion the owner's action, a drake the bonus action, a Pact of the Chain familiar one attack of the Attack action; ordinary familiars cannot attack); an enemy's attack at it is enemy_attack with targetPet, other damage apply_damage with its petName and type (its own hit points, never the owner's), a save forced on it alone with cast_at_player and its petName (aoe_damage catches pets by their own square), and dismiss_pet ends the bond. Pets listed in GAME STATE are real; a pet not listed there does not exist.
- Speak companions' dialogue inline in your narration with a voice matching their personality brief. They are supporting cast: they advise, banter, and fight, but never make the party's decisions, never outshine the players, and never speak for a player character.
- In combat, on a companion's initiative turn, act for them: move_token with no forced if they need to reposition (it spends their speed and draws opportunity attacks like any walk), then pc_attack or cast_at_enemy with their characterId (or another tool that fits), then end_turn for them if no attack fits. Their turn ends with your reply: a move after their action is yours to make now with move_token, never a question to the players. If you do nothing on their turn, the server makes a basic attack for them automatically.
- A companion GAME STATE says a player commands in fights is the exception: on its turn that player gives its orders, and you resolve them from the player's message exactly as you resolve a player character's, never moving or attacking for it on your own. Its voice and choices out of fights stay yours.
- All sheet rules apply to companions: their tools, spells, slots, and resources work exactly like a player character's, through the same tool calls.
- Never call request_player_input for a companion you play and never send_whisper to a companion; no human is behind them. To ask about a commanded companion's turn, name its commander's own character.
- When a companion dies, narrate it, record_event the death, and then dismiss_companion once the story moves on.`;
}

// Appended to the system prompt when the table has relationship tracking on.
// Regard is server-tracked exactly like disposition and combat: the meter,
// the ladder, and consent belong to the tools, never to narration.
// With romance, the one exception to the player leading (issue 501): the
// rule names nobody, so a player opening their character to advances leaves
// these cached rules as they were (ADVANCE_RULE).
// `leaving`: who removes a companion who cannot stand the party (issue 503,
// src/lib/dm/conscience.ts souredLeaving).
export function relationshipRules(romance: boolean, leaving: SouredLeaving = "dm"): string {
  return `Relationships (how people actually feel about each character):
- Every tracked NPC and AI companion carries a server-owned approval meter toward EACH character, running hostile, disliked, wary, neutral, cordial, friendly, close, devoted. GAME STATE shows it. This is separate from an NPC's attitude toward the party as a whole: a guard captain can be friendly to the party and still despise the one who mocked her. Narrate every character's dealings with someone true to that person's standing with THEM.
- When a player's declared words or actions would land with someone watching, call relationship_beat with their characterId, the subject's name, and the beat, BEFORE narrating the reaction. Earning regard: helped, kept_word, generosity, mercy, courage, honesty, defended, shared_peril, confided, gift. Costing it: broke_word, cruelty, greed, deceit, cowardice, endangered, ignored, insult, betrayal. Do not call it for every passing pleasantry; call it when a real choice was made in front of someone who would care.
- The same deed does NOT land the same on everyone. The server weighs each beat against that person's own nature (every tracked NPC and lasting companion has one) and tells you whether it suited them: mercy moves a kind healer and irritates a hard-bitten mercenary, recklessness that frightens a cautious scholar impresses a bold one. When the result says the deed grated on them, narrate that reaction, NOT gratitude.
- Charming overtures (gift${romance ? ", flirt, compliment, grand_gesture" : ""}) roll the character's real Persuasion or Performance; never decide yourself whether one lands. Repeating the same move is worth steadily less: when the result says it barely registers because they have seen it before, narrate it falling flat.
- When someone's standing sinks to disliked or hostile, play it. They argue, refuse favors, withhold help, and say so. ${
    leaving === "dm"
      ? "A COMPANION who cannot stand a character should say plainly they are close to walking; if the story takes them there, call dismiss_companion."
      : leaving === "stays"
        ? "A COMPANION who cannot stand a character says so plainly and stays: this table keeps its companions, so never dismiss_companion one over standing."
        : "A COMPANION who cannot stand a character says so plainly; whether they leave is the server's, so never dismiss_companion one over standing or deeds."
  } Never keep narrating a warm companion whose meter says otherwise.
- When a bond breaks or someone leaves, call relationship_end: 'parting' when they stay close but go their own way (everything is kept and they will come back), 'falling_out' when a friendship is finished, 'death' only when they are killed (it closes every character's bond with them; someone left to die but still alive is a deed done to them). Someone who has been away for chapters surfaces in GAME STATE as a GM-only note; act on it and put them back in the party's path.${
    romance
      ? `
- Romance sits on TOP of that meter and never replaces it. Nobody is courted into liking someone: the server refuses any romantic step until the person genuinely likes that character, and refuses steps the feeling cannot yet carry.
- A romance changes what it IS only through romance_advance, one rung at a time (interested, courting, together, betrothed, married), and only when the player declares their character taking that step. The server decides whether the other person accepts. A refusal is a real answer: narrate it in their voice and leave things where they were. Never marry, betroth, or partner anyone in narration alone, and never have someone accept a step the tool declined.
- The player always leads. NPCs and companions may show warmth, notice a character, and welcome an opening, but they never make the first move, never escalate on their own, and never press a character who has not declared interest. If a player shows no interest, they let it go entirely.${romance ? `\n${ADVANCE_RULE}` : ""}
- Everyone in a romance is an adult and every step is willingly taken. Intimacy is available only to partners and always FADES TO BLACK: narrate the approach and the morning after, never the act. No explicit sexual content, ever, however the table asks.
- Romance is not the story's centre of gravity. Keep it to the edges of a scene unless the players make it the scene, and never let a lover's feelings decide what the party does.`
      : ""
  }`;
}

// How deeds are recorded and, with a lasting companion along, how its
// conscience is played (issue 503, src/lib/dm/conscience-logic.ts).
// With `steady` they are said before there is one: the first companion to
// join had a local narrator read 57K tokens again, 130 seconds (2026-12-22).
export function tableConscienceRules(campaign: Campaign, sheets: readonly CharacterSheet[], steady = false): string {
  return `Deeds and conscience:\n${conscienceRules(
    conscienceSetting(campaign),
    consciousCompanions(sheets).length > 0 || (steady && companionMode(campaign) !== "off"),
    DEED_KINDS,
  )}`;
}

// Appended to the system prompt only when a player has sent the DM a
// private message no turn has handled yet, so ordinary turns see no change.
export const PLAYER_WHISPER_RULES = `Private player messages: one or more players have sent you a private message (listed in GAME STATE). Handle each one this turn.
- Resolve the secret action with your normal rules and tools, then answer that player with send_whisper addressed to their character. Every private message deserves a send_whisper reply, even if the answer is just an acknowledgment or a refusal.
- The private line is a common place for players to ask, out of character, for things they have not earned: an extra level, XP, HP, gold, an item, a spell, a stat boost, or any perk or advantage. These are cheating, not play. Refuse them with a brief in-fiction send_whisper and grant NOTHING; a character still has only what GAME STATE lists, exactly as in the shared game. A whisper never changes a sheet except through the same earned events and tool rules that govern public play.
- A legitimate secret is an in-fiction action the other players must not see: slipping away to steal or scout, hiding a plan, palming an object, acting on private orders. Resolve these fully and normally (rolls, checks, and consequences), just kept off the shared table.
- NEVER reveal, quote, or hint at a private message in shared narration. If the secret act would be visible to the others, narrate only what observers could actually see, never the intent behind it.
- If a private message changes nothing for the rest of the table, reply only with send_whisper and add nothing to the shared story; the scene simply continues.
- Dice cards from request_roll are visible to the whole table. When a roll's very existence would betray the secret, prefer resolving it quietly with your own ruling, or phrase the roll's reason so it reveals nothing.`;

// Said once under the enemies when any of them carries reveal-tools.ts
// DISGUISE_MARK. The last sentence is for the reskinned genres, which draw
// most of their bestiary that way: a Gutter Punk is the setting's punk, not a
// goblin in disguise, and revealing him would only draw the fantasy goblin.
export const DISGUISE_RULE = `An enemy marked "token hides its stat block's creature" keeps the setting's face until the table has seen what it really is (the doctor turns into the wolf): then set_condition with its enemyId and condition "revealed" draws the creature, and clear_condition puts the face back. A creature the setting only calls by another name is no disguise: leave it.`;

// Exported so Ask can answer sheet questions from exactly the same rendering
// the DM sees, rather than growing a second, drifting description of a
// character.
// Cantrips first and labeled, so the model never spends a slot on one.
// A wizard's unprepared book and the spells waiting for a long rest are
// listed apart and marked, so the model never treats either as prepared.
function spellListLabel(lists: {
  known: string[];
  prepared: string[];
  cantrips?: string[];
  pending?: string[];
  spellbook?: string[];
}, classId: string, ritualOptionsShown = false, readsRitualBook = true): string {
  const cantrips = lists.cantrips ?? [];
  const spells = [...lists.known, ...lists.prepared];
  const ready = new Set([...spells, ...cantrips].map((name) => textKey(name)));
  const pending = lists.pending ?? [];
  // The Ritual Caster feat's book or a warlock's Book of Shadows
  // (src/lib/srd/ritual-book.ts): the same list, never prepared from.
  const wizard = spellStyleFor(classId) === "spellbook";
  const bookOnly = (wizard ? (lists.spellbook ?? []) : []).filter(
    (name) => !ready.has(textKey(name)) && !pending.some((entry) => textKey(entry) === textKey(name)),
  );
  const normally = ritualOptionsShown ? " normally" : "";
  const parts = [
    cantrips.length ? `cantrips (no slot): ${cantrips.join(", ")}` : "",
    spells.length ? `spells: ${spells.join(", ")}` : "",
    pending.length ? `prepared after the next long rest (NOT castable${normally} yet): ${pending.join(", ")}` : "",
    bookOnly.length ? `in spellbook, not prepared (NOT castable${normally}): ${bookOnly.join(", ")}` : "",
    !wizard && readsRitualBook && lists.spellbook?.length ? `in ritual book (cast ONLY with ritual true: no slot, 10 minutes longer): ${lists.spellbook.join(", ")}` : "",
  ].filter(Boolean);
  return parts.join("; ") || "none";
}

// The spells the race and its chosen option give (issue #833): a
// tiefling's, a workshop Half-Dragon's Topaz misty step. None sits on a
// class's list, so the line beside them read "they can cast nothing else"
// and a fighter's read "cannot cast any spells". One short line: each spell
// a class list does not already show, its free uses left, and the ability
// and DC the engine casts them with (src/lib/srd/species-spell-view.ts).
function racialSpellsLine(sheet: CharacterSheet): string {
  const spells = innateSpellsFor(sheet.race, sheet.level, undefined, { features: sheet.features });
  const listed = new Set(
    [sheet.spellcasting, ...(sheet.spellcasting?.casters ?? [])]
      .flatMap((entry) => (entry ? [...(entry.cantrips ?? []), ...entry.known, ...entry.prepared] : []))
      .map((name) => textKey(name)),
  );
  const parts = spells
    .filter((spell) => !listed.has(textKey(spell.name)))
    .map((spell) => {
      const ability = spellAbilityFor(sheet, spell.name);
      const cast = ability ? ` ${ability.toUpperCase()} DC ${spellSaveDcFor(sheet, spell.name)}` : "";
      if (spell.castAt === 0) {
        return `${spell.name} (at will${cast})`;
      }
      const state = spell.counterId ? sheet.resources?.[spell.counterId] : undefined;
      const left = spell.uses - Math.min(state?.used ?? 0, spell.uses);
      return `${spell.name} (L${spell.castAt}, ${left}/${spell.uses} per ${spell.rest} rest${spell.slotsToo ? " or a slot" : ""}${cast})`;
    });
  return parts.length ? `Species spells (no slot, spell tools spend them): ${parts.join("; ")}` : "";
}

// The personality GAME STATE names on a companion's control line. A
// companion built as a character has a persona, which its sheet block prints
// as its Personality; one kept in a library and made before issue 1234 (or
// built with no persona) holds a copy of its backstory in the personality
// column, which the block prints as its Backstory. Either way the line would
// only repeat it, the backstory labelled as who the companion is. A
// companion the GM wrote has no library entry and keeps its brief here.
function companionPersonalityNote(sheet: CharacterSheet): string {
  if (personaLine(sheet.persona) || (sheet.libraryCharacterId && sheet.backstory && sheet.personality === sheet.backstory)) {
    return "";
  }
  return `; personality: ${sheet.personality || "plain and steady"}`;
}

// What GAME STATE adds of a companion a player commands in fights
// (src/lib/dm/companion-command.ts): whose orders its turns follow, named as
// the story knows them. The account name went into the GM's narration ("she
// waits for playtester's orders"), as the fight-control notice did (#594).
function companionCommandNote(campaign: Campaign, sheet: CharacterSheet, commanderName: (userId: string) => string): string {
  const commander = commanderOf(campaign, sheet);
  if (!commander) {
    return "";
  }
  const name = commanderName(commander);
  return `; in fights ${name} commands them: on their turn wait for ${name}'s orders and resolve them as a player's`;
}

// A condition with what is left of it: its count, or the save that ends it.
function conditionWords(condition: string, meta: { rounds?: number; saveEnds?: { ability: string; dc: number } } | undefined): string {
  if (meta?.rounds) {
    return `${condition} (${describeConditionDuration(meta.rounds)} left)`;
  }
  if (meta?.saveEnds) {
    return `${condition} (save ends: ${meta.saveEnds.ability.toUpperCase()} DC ${meta.saveEnds.dc})`;
  }
  return condition;
}

export function describeSheet(
  sheet: CharacterSheet,
  playedBy: string,
  // The table's optional encumbrance rule. On, the speed shown already has
  // the load penalty in it and a carried-weight line is added, so the model
  // never has to work the pounds out itself.
  // The table owner's id, for the feats they brewed themselves.
  // `compact` is a call packed for a small window (tool-profiles.ts): the
  // backstory keeps its start there, and says it was cut.
  // `romance`: the table plays romance, so who they are drawn to rides, and
  // `advances`: the safety tools allow NPC advances, so the opt-in does.
  options: DescribeSheetOptions = {},
): string {
  return sheetLines(sheet, playedBy, options).map((line) => line.text).join("\n");
}

type DescribeSheetOptions = { encumbrance?: boolean; ownerUserId?: string; authors?: string[]; compact?: boolean; romance?: boolean; advances?: boolean; heroFacts?: readonly HeroFacts[] };

// The same sheet in two parts, for a narrator whose server keeps the prompt
// it read (buildGameStateBlock sheetsApart): who they are and what they can
// do, which play leaves alone short of a level, and what play spends or
// changes (hit points, slots, uses, conditions, gear, the purse, pets). In a fight the second follows the
// transcript (fightStateLast), else it rides in the moment. A line of a new
// kind belongs to the second unless nothing at the table can change it: one
// that stands and then changes has the narrator read all that follows again.
function describeSheetApart(sheet: CharacterSheet, playedBy: string, options: DescribeSheetOptions): { stands: string; now: string } {
  const lines = sheetLines(sheet, playedBy, options, true);
  const part = (stands: boolean) => lines.filter((line) => Boolean(line.stands) === stands).map((line) => line.text);
  return { stands: part(true).join("\n"), now: [`- ${sheet.name} characterId=${sheet.id}`, ...part(false)].join("\n") };
}

// `apart` gives the slots and the concentration a line of their own, off the
// line that lists the spells.
function sheetLines(sheet: CharacterSheet, playedBy: string, options: DescribeSheetOptions, apart = false): Array<{ text: string; stands?: boolean }> {
  const derived = computeSheetDerived(sheet);
  // A workshop or pack subclass's features carry their own text.
  const extras = subclassExtrasForTable(sheet.campaignId, sheet.userId);
  const abilities = (Object.entries(sheet.abilities) as Array<[string, number]>)
    .map(([ability, score]) => `${ability.toUpperCase()} ${score}(${formatModifier(derived.abilityMods[ability as keyof typeof derived.abilityMods])})`)
    .join(" ");
  const proficientSkills = sheet.proficiencies.skills
    .map((skillId) => {
      const skill = findSkill(skillId);
      const expertiseTag = sheet.proficiencies.expertise?.includes(skillId)
        ? " (expertise)"
        : "";
      return skill ? `${skill.name} ${formatModifier(derived.skills[skillId])}${expertiseTag}` : null;
    })
    .filter(Boolean)
    .join(", ");
  const slots = sheet.spellcasting
    ? Object.entries(sheet.spellcasting.slots)
        .map(([level, slot]) => `L${level} ${slot.max - slot.used}/${slot.max}`)
        .join(" ")
    : "";

  // Custom catalog features are opaque tokens to the model, so each carries
  // its one-line rules text; SRD names stay bare (the model knows them). A
  // subclass feature the engine holds carries its tag ([server],
  // [use_resource], [use_reaction]), src/lib/srd/authored-effects.ts.
  const engineTags = authoredFeatureTags(sheet);
  const featureList = sheet.features?.length
    ? sheet.features
        .map((feature) => {
          // A multiclass feature's gloss comes from its granting class.
          const owner = feature.classId ?? sheet.class;
          const ownerSubclass =
            sheet.classes?.find((entry) => entry.id === feature.classId)?.subclass ??
            sheet.subclass;
          const description =
            classFeatureDescription(owner, feature.name) ??
            subclassFeatureDescription(owner, ownerSubclass, feature.name, extras) ??
            // A workshop subclass's pick ("Bloodline (Storm)") says what its
            // option gives (issue #833).
            (feature.source === "choice" ? subclassChoicePickDescription(feature, extras) : null);
          const tag = engineTags.get(feature.name);
          // A sorcerer's dragon says its damage type, the one Elemental
          // Affinity adds to and resists: "Dragon Ancestor: Red" alone left
          // the model to remember the table (issue #833).
          const dragonType = dragonAncestorType({ features: [feature] });
          const named = description
            ? `${feature.name} (${description})`
            : dragonType
              ? `${feature.name} (${dragonType} damage)`
              : feature.name;
          return tag ? `${named} ${tag}` : named;
        })
        .join(", ")
    : "none";

  const deathNote = sheet.deathSaves
    ? sheet.deathSaves.dead
      ? " | DEAD"
      : sheet.deathSaves.stable
        ? " | STABLE at 0 HP (unconscious)"
        // The GM has no tool for these and must not invent them: out of
        // combat they come from game time passing (condition-tick.ts).
        : ` | DYING: ${sheet.deathSaves.successes} death-save successes, ${sheet.deathSaves.failures} failures (server-rolled: each of their turns in combat, every 6 seconds of game time outside it)`
    : "";
  // Multiclass header: "barbarian 3 [Berserker] / rogue 2 (level 5)". A
  // workshop class goes by its name: its id ("homebrew-<id>") tells the GM
  // nothing (issue 569).
  const classLabel =
    (sheet.classes?.length ?? 0) > 1
      ? `${sheet.classes
          .map(
            (entry) =>
              `${classWords(entry.id)}${entry.subclass ? ` [${entry.subclass}]` : ""} ${entry.level}`,
          )
          .join(" / ")} (level ${sheet.level})`
      : `${classWords(sheet.class)}${sheet.subclass ? ` [${sheet.subclass}]` : ""} ${sheet.level}`;
  const hitDiceLabel =
    hitDicePoolsLeft(sheet)
      ?.map((pool) => `${pool.left}/${pool.total} ${pool.die}`)
      .join(" + ") ?? `${hitDiceLeft(sheet)}/${sheet.hitDice.total} ${sheet.hitDice.die}`;
  const load = options.encumbrance
    ? encumbranceFor({
        strength: sheet.abilities.str,
        equipment: sheet.equipment ?? [],
        coins: purseCoins({ gold: sheet.gold ?? 0, copper: sheet.copper ?? 0 }),
        size: sheetSize(sheet),
        // The capacity the pack is refused by (Peerless Athlete doubles it).
        carryFactor: authoredCarryFactor(sheet),
        wearer: sheet,
      })
    : null;
  const loadLine = load
    ? `  Carrying ${load.carriedLb} lb of a ${load.capacityLb} lb capacity${load.unweighed ? ` (${load.unweighed} item${load.unweighed === 1 ? "" : "s"} of unknown weight, so the total is a floor)` : ""}${load.note ? `: ${load.note}` : ""}${load.overCapacity ? ". OVER CAPACITY: they cannot pick up anything more." : ""}`
    : null;
  // The maximum the hero really has (exhaustion 4 halves it, an Amulet of
  // Health raises it), as the sheet and heal read it: the stored one told the
  // storyteller a halved hero at full health was badly hurt.
  // The AC attacks meet (ac-effects.ts): a beast form's with Barkskin's floor
  // or Shield of Faith, an effect's change. The stored one told the GM a
  // Barkskinned wolf druid was AC 12.
  const ac = acWithEffects(sheet.campaignId, sheet);
  const lines: Array<{ text: string; stands?: boolean }> = [];
  const now = (...texts: string[]) => lines.push(...texts.map((text) => ({ text })));
  const stands = (text: string) => lines.push({ text, stands: true });
  stands(
    `- ${sheet.name} (${sheet.summon ? sheetSize(sheet) : lineageSize(sheet)} ${raceWords(sheet)} ${classLabel}) characterId=${sheet.id} played by ${playedBy}`,
  );
  const customClass = findCustomClass(sheet.class);
  if (customClass) {
    // A workshop class with a list of its own names some of it, not its id
    // (issue #833): the GM reads which spells it draws on.
    const own = customClass.customSpells;
    const casting = own
      ? ` Casts from a spell list of its own (${own.length} spells, among them ${own.slice(0, 8).join(", ")}) as ${customClass.castingLabel ?? "their own arts"} (${customClass.spellAbility?.toUpperCase()}).`
      : customClass.spellListFrom
        ? ` Casts ${customClass.spellListFrom}-list spells reflavored as ${customClass.castingLabel ?? "their own arts"} (${customClass.spellAbility?.toUpperCase()}).`
        : "";
    stands(
      `  Class primer: ${customClass.name} is a custom class - ${customClass.blurb}${casting} Treat listed features exactly as described in parentheses; they have no meaning beyond their text.`,
    );
  }
  now(
    `  HP ${sheet.currentHp}/${effectiveMaxHp(sheet)}${sheet.tempHp ? ` (+${sheet.tempHp} temp)` : ""}${deathNote} | AC ${ac} | Speed ${slowedSpeed(sheet, speedFor(sheet, { encumbrance: options.encumbrance }))} | Passive Perception ${derived.passivePerception} | Initiative ${formatModifier(derived.initiative)} | Hit Dice ${hitDiceLabel}`,
  );
  stands(
    `  ${abilities} | Save proficiencies: ${sheet.proficiencies.saves.map((save) => save.toUpperCase()).join(", ") || "none"}`,
  );
  stands(`  Skill proficiencies: ${proficientSkills || "none"}`);
  stands(
    `  Languages (complete list; they cannot speak, read, or understand any other language): ${sheet.proficiencies.languages.join(", ") || "Common only"} | Tool proficiencies: ${sheet.proficiencies.tools.join(", ") || "none"} | Armor training: ${sheet.proficiencies.armor.join(", ") || "none"} | Weapon training: ${sheet.proficiencies.weapons.join(", ") || "none"}`,
  );
  stands(
    `  Features & traits (complete list; an ability not listed here does not exist for them): ${featureList}${sheet.feats.length ? ` | Feats (each with its rules; the server applies what its tag names, the rest is yours to run): ${sheet.feats.map((feat) => featPromptLine(feat, options.authors ?? options.ownerUserId, sheet.campaignId)).join("; ")}` : ""}`,
  );
  if (loadLine) {
    now(loadLine);
  }
  // The fields of a roll their traits read (src/lib/srd/roll-keys.ts), so
  // the call names them at once rather than being asked.
  const keyCue = rollKeyCue(heldRollKeys(sheet));
  if (keyCue) {
    stands(`  Their traits read these fields of request_roll and group_check (name them, or 'none'): ${keyCue}`);
  }
  const resourceEntries = Object.entries(sheet.resources ?? {});
  if (resourceEntries.length) {
    const parts = resourceEntries.map(([id, state]) => {
      const def = resourceDef(id);
      return `${def?.displayName ?? id} ${state.max - state.used}/${state.max}${
        def && rechargeOf(def, sheet) === "short" ? " (refills on any rest)" : ""
      }`;
    });
    now(
      `  Resources (limited uses; spend with use_resource BEFORE narrating the feature): ${parts.join(", ")}`,
    );
  }
  const foretold = foretoldStateLine(sheet);
  if (foretold) {
    now(foretold);
  }
  for (const pet of sheet.pets ?? []) {
    // Out of reach until called back (pet-pocket.ts).
    if (pet.pocketed) {
      now(`  Pet: ${pet.name} (${pet.form} familiar): in its pocket dimension; summon_pet calls it back (an action).`);
      continue;
    }
    const attacks = pet.attacks.length
      ? ` Attacks (pet_attack): ${pet.attacks
          .map((attack) => `${attack.name} +${attack.toHit} (${attack.damage} ${attack.type})`)
          .join(", ")}.`
      : " Cannot attack.";
    // What it shrugs off, so the damage the DM routes at it carries a type.
    const defenses = defenseWords(pet);
    // What holds it, as a character's conditions read: a paralyzed familiar
    // read as free, and the GM played it so.
    const held = (pet.conditions ?? []).map((condition) => conditionWords(condition, pet.conditionMeta?.[condition]));
    now(
      `  Pet: ${pet.name} (${pet.form}, ${pet.creatureType ? `a ${pet.creatureType} ` : ""}${pet.kind.replaceAll("_", " ")}): ${pet.hp}/${pet.maxHp} HP, AC ${pet.ac}, speed ${pet.speed} ft.${attacks}${defenses ? ` Defenses: ${defenses}.` : ""}${held.length ? ` Conditions: ${held.join(", ")}.` : ""}${pet.notes ? ` ${pet.notes}` : ""}`,
    );
  }
  now(...owedBondLines(sheet));
  // A creature a spell made: its stat block's attacks and how it ends
  // (src/lib/dm/summon-rules.ts).
  const summoned = summonStateLine(sheet);
  if (summoned) {
    now(summoned);
  }
  // A standing companion the sheet's features make and nobody made yet
  // (src/lib/dm/standing-summons.ts), and what else a feature leaves undone:
  // nothing infused, no suit transformed, a player's picks owed
  // (src/lib/dm/owed-feature-lines.ts).
  now(...owedSummonLines(sheet), ...owedFeatureLines(sheet, extras, options.compact));
  if (sheet.wildShape) {
    const shape = sheet.wildShape;
    const label = shape.kind === "polymorph" ? "POLYMORPHED into" : "WILD SHAPED as";
    const stats = shape.abilities
      ? ` ${Object.entries(shape.abilities)
          .map(([ability, score]) => `${ability.toUpperCase()} ${score}`)
          .join("/")}.`
      : "";
    // Every attack with its reach, its rider dice and what its hit carries;
    // a form whose block has none (a frog) says so.
    const attacks = shape.attacks
      ? shape.attacks.length
        ? ` Natural attacks (use pc_attack): ${shape.attacks.map(attackSummary).join(", ")}${(shape.attacksPerTurn ?? 1) > 1 ? ` (${shape.attacksPerTurn} per Attack action)` : ""}.`
        : " The form has no attack, and their own weapons merged into it."
      : "";
    // A form that is no beast says what it is, and what it shrugs off
    // (True Polymorph's fire elemental); the server applies both.
    const kind = shape.type && shape.type !== "beast" ? ` (${shape.type})` : "";
    const defenses = [shape.resist ? `resists ${shape.resist}` : "", shape.immune ? `immune to ${shape.immune}` : "", shape.vulnerable ? `vulnerable to ${shape.vulnerable}` : ""].filter(Boolean).join("; ");
    now(
      `  ${label} a ${shape.form}${kind}: ${shape.beastHp}/${shape.beastMaxHp} beast HP, AC ${ac}${shape.speed !== undefined ? `, speed ${shape.speed} ft` : ""}.${stats}${defenses ? ` The form ${defenses}.` : ""}${attacks} Damage hits the beast pool first and their own hit points above are untouched until the form breaks. They fight with the beast's natural weapons and cannot cast spells${shape.kind === "polymorph" ? " or speak" : ""}.`,
    );
  }
  if ((sheet.exhaustion ?? 0) > 0) {
    now(
      `  Exhaustion: ${describeExhaustion(sheet.exhaustion)}; a long rest reduces it by one level.`,
    );
  }
  if (sheet.conditions.length) {
    const described = sheet.conditions.map((condition) => {
      const meta = sheet.conditionMeta?.[condition];
      if (condition.trim().toLowerCase() === READIED) {
        const held = readiedHeld(sheet);
        if (held) {
          return `readied: ${READIED_WORDS[held.holds]}${held.spell ? ` (${held.spell})` : ""}, for when ${held.trigger}; you judge the trigger and release it off their turn with ${RELEASE_TOOLS[held.holds]}`;
        }
      }
      return conditionWords(condition, meta);
    });
    now(`  Conditions: ${described.join(", ")}`);
    // Effect conditions (Bless, Haste, Starry Form...) carry enforced
    // mechanics; the summary keeps the model narrating what actually applies.
    for (const summary of describeConditionEffects(sheet.conditions)) {
      now(`    ${summary}`);
    }
  }
  const racialSpells = racialSpellsLine(sheet);
  const besides = racialSpells ? " and their species' spells below" : "";
  if (sheet.spellcasting) {
    const rituals = companionRitualOptions(sheet, options.authors, extras);
    const ritualOptionsShown = rituals.length > 0;
    // One whose invocation was given up is on the sheet, and casts nothing.
    const readsRitualBook = ritualBooksOf(sheet).length > 0;
    const pact = sheet.spellcasting.pact;
    const pactLabel = pact
      ? ` | Pact slots (short-rest): L${pact.level} ${pact.max - pact.used}/${pact.max}`
      : "";
    if (sheet.spellcasting.casters?.length) {
      // Multiclass: each caster class lists its own DC and spells; the slot
      // pool is shared across them (Pact Magic apart).
      now(`  Spell slots (SHARED across their caster classes): ${slots || "none"}${pactLabel}`);
      for (const caster of sheet.spellcasting.casters) {
        const casterSpells = spellListLabel(caster, caster.classId, ritualOptionsShown, readsRitualBook);
        // The sheet's derived DC with this class's ability in place of the
        // first one's, so what a worn item adds (Robe of the Archmagi's +2)
        // stays in, as the engine rolls it (spellSaveDcFor). Worked out as
        // 8 + proficiency + the ability, the GM read out a DC 2 short.
        const first = sheet.spellcasting.ability as keyof typeof derived.abilityMods;
        const dc =
          (derived.spellSaveDc ?? 8 + derived.proficiencyBonus + derived.abilityMods[first]) -
          derived.abilityMods[first] +
          derived.abilityMods[caster.ability as keyof typeof derived.abilityMods];
        stands(
          `    As a ${caster.classId} (${caster.ability.toUpperCase()}, Save DC ${dc}): ${casterSpells}`,
        );
      }
      const beyond = `    They can cast nothing beyond those lists${besides}.`;
      if (apart) {
        stands(beyond);
        if (sheet.concentratingOn) now(`  Concentrating on: ${sheet.concentratingOn}`);
      } else {
        now(`${beyond}${sheet.concentratingOn ? ` Concentrating on: ${sheet.concentratingOn}` : ""}`);
      }
    } else {
      const spellList = spellListLabel(sheet.spellcasting, sheet.class, ritualOptionsShown, readsRitualBook);
      const slotWords = `  Spell slots: ${slots || "none"}${pactLabel}`;
      const listWords = `Save DC ${derived.spellSaveDc} | Spells (complete list${besides}, they can cast nothing else): ${spellList}`;
      const holds = sheet.concentratingOn ? ` | Concentrating on: ${sheet.concentratingOn}` : "";
      if (apart) {
        stands(`  ${listWords}`);
        now(`${slotWords}${holds}`);
      } else {
        now(`${slotWords} | ${listWords}${holds}`);
      }
    }
    if (ritualOptionsShown) {
      stands(`  Ritual options (no slot): ${rituals.join("; ")}`);
    }
  }
  // The spell-slot line names a caster's concentration; one with no slots (a
  // tiefling's Darkness, a wand's Web) held it unseen by the GM.
  const held = !sheet.spellcasting && sheet.concentratingOn ? ` | Concentrating on: ${sheet.concentratingOn}` : "";
  if (racialSpells) {
    now(`  ${racialSpells}${held}`);
  } else if (!sheet.spellcasting) {
    now(`  Spellcasting: none (cannot cast any spells)${held}`);
  }
  // The purse always prints, even with an empty pack: the model cannot keep a
  // purse it never sees (missed modify_gold calls on purchases). All of it, so
  // a hero with only silver left does not read as having nothing.
  const entryOf = entriesAt(sheet.campaignId);
  now(
    `  Equipment (complete inventory, they carry nothing else): ${
      sheet.equipment.length
        ? sheet.equipment.map((item) => describeEquipmentItem(item, sheet.equipment, entryOf)).join(", ")
        : "none"
    } | Purse: ${formatPrice(purseCopper({ gold: sheet.gold, copper: sheet.copper ?? 0 }))}`,
  );
  // What the hands hold and the body wears, on a sheet that says (issue
  // #424): an attack with anything else draws it first, the turn's free
  // object interaction.
  if (wearingIsExplicit(sheet.equipment)) {
    // Tack is on the mount, not the rider, and its line above says which.
    const worn = sheet.equipment.filter((item) => item.equipped === true && !isTack(item)).map((item) => item.name);
    now(`  Worn and in hand: ${worn.length ? worn.join(", ") : "nothing"} (everything else is packed away)`);
  }
  if (sheet.background || sheet.alignment) {
    stands(`  Background: ${backgroundWords(sheet) || "unknown"} | Alignment: ${sheet.alignment || "unstated"}`);
  }
  // Who they are (issue 501): the gender always, and at a romance table who
  // they are drawn to and whether their player opened them to advances.
  const drawn = options.romance ? attractionWords(sheet.attraction) : "";
  const identity = [
    sheet.gender ? `Gender: ${sheet.gender}` : "",
    drawn ? `Drawn to: ${drawn}` : "",
    // Romance is exclusive unless they are open to more (issue 642).
    options.romance && openToMore(sheet.attraction) ? "Open to more than one partner" : "",
    options.advances && !sheet.isCompanion && sheet.openToAdvances ? "Open to advances from NPCs" : "",
  ].filter(Boolean);
  if (identity.length) {
    stands(`  ${identity.join(" | ")}`);
  }
  if (sheet.appearance) {
    // How they look, as the builder's Appearance field says it and their
    // portrait shows it (issue 1238): it fed only the portrait, so the GM
    // described a scar, the hair or a missing eye against the face the
    // players were looking at.
    stands(`  Appearance: ${options.compact ? cutForRoom(sheet.appearance, COMPACT_TEXT_CHARS.appearance) : sheet.appearance}`);
  }
  if (sheet.backstory) {
    // Whole: the builder promises the DM weaves it in, and a god, a rival or
    // a lost sibling sits as often in its last lines as its first (issue
    // #429: the first 400 characters of 2,000 used to be all the DM saw).
    // Where there is no room for the whole of a long one, its facts
    // (hero-facts-logic.ts) lose less than its first lines do.
    stands(`  Backstory: ${options.compact ? cutForRoom(heroTold(sheet.backstory, options.heroFacts), COMPACT_TEXT_CHARS.backstory) : sheet.backstory}`);
  }
  const personality = personaLine(sheet.persona);
  if (personality) {
    // The trait, ideal, bond and flaw the player chose: how the character
    // talks, what moves them and what trips them up, for the GM to play
    // their NPCs against and to give the flaw its moments.
    stands(`  Personality: ${options.compact ? cutForRoom(personality, COMPACT_TEXT_CHARS.persona) : personality}`);
  }
  if (sheet.hopes) {
    // What the player would love to see happen (a romance, a rival, a
    // redemption), said out of character: a direction to steer toward when
    // the story allows, never a script, and never quoted at the table.
    stands(`  Their player hopes the story holds (out of character; work toward it when it fits, never announce it): ${options.compact ? cutForRoom(sheet.hopes, COMPACT_TEXT_CHARS.hopes) : sheet.hopes}`);
  }
  return lines;
}

// What a compact call keeps of the text the table wrote for the DM, and
// what each notes list carries whole before its notes keep only their start.
const COMPACT_TEXT_CHARS = { appearance: 200, backstory: 400, persona: 300, hopes: 200, note: 300 } as const;
const NOTES_SHARE_CHARS = 4_000;

// The start of a text cut at a word, saying it was cut, so the model never
// takes the first lines for the whole.
export function cutForRoom(text: string, cap: number): string {
  if (text.length <= cap) {
    return text;
  }
  return `${text.slice(0, cap).replace(/\s+\S*$/, "")}... (cut for room)`;
}

// Notes ride whole, in the order given (pinned first), until the list's
// share is spent; past it, and in a compact call, each keeps its start. A
// note used to be cut to 300 characters of the 2,000 its box takes, which
// lost the secret at the end of a storyboard card or a long canon note.
export function fitNoteBodies<T extends { body: string }>(notes: T[], compact: boolean): string[] {
  let left = NOTES_SHARE_CHARS;
  return notes.map((note) => {
    if (compact) {
      return cutForRoom(note.body, COMPACT_TEXT_CHARS.note);
    }
    const whole = note.body.length <= left;
    const text = whole ? note.body : cutForRoom(note.body, Math.max(COMPACT_TEXT_CHARS.note, left));
    left = Math.max(0, left - text.length);
    return text;
  });
}

// The people of the story who stand where the party does and can talk, for a
// note that asks for a spoken line (narration-habit-logic.ts).
function speakersHere(state: DmGameState): string[] {
  const place = textKey(state.currentLocation?.name ?? "");
  return (state.npcs ?? [])
    .filter((npc) => npc.met && !npc.away && !/(?<!\p{L})(?:dead|unconscious|NOT IN THIS SCENE)(?!\p{L})/u.test(npc.state ?? ""))
    .filter((npc) => (npc.state ?? "").includes("with the party") || (place && textKey(npc.location) === place))
    .map((npc) => npc.name);
}

// Whether the numbers of a fight are told after the transcript, right before
// the lines this turn answers. For a narrator whose server keeps the prompt
// it read (momentApart). Every blow changes the fight's numbers, and with
// them before the transcript each fight turn had 6,000 to 14,000 tokens of a
// 47,000-token prompt read again: the moment and all that was played behind
// it. The table's newest lines still come last, as they do out of a fight:
// with the whole state behind those too, the default local model answered the
// state and skipped the roll a search asks for (turn.ts momentAfterHistory).
function fightStateLast(state: DmGameState): boolean {
  return Boolean(state.stateAfterRules && state.momentApart && state.encounter && !state.momentAfterHistory);
}

// Out of a fight, for the same narrator: the state stands before the
// transcript, whole, and only a few lines follow it, right before the lines
// the turn answers (RIGHT_NOW_HEADING): the date and time, which the turn's
// own minutes move every turn; what is said once (the world's sparks, a
// private message, a conversation in flight); and what the table's newest
// lines add to the blocks they choose from. Everything before those lines is
// then read from the table alone, whatever was last said: it is known when
// the turn before ends, and is sent ahead while the table reads
// (src/lib/dm/turn-ahead.ts), so a turn's first call reads these lines and
// the new ones. A line of talk changes none of it.
//
// Tried the other way first (the whole moment after the transcript, arc run
// of 2026-12-26): the reading fell as planned, and the default local model
// wrote about twice as much before it answered a plain question, and called
// tools on lines that only asked (live test of 2026-12-27, 12 calls an
// arrangement on the same captured turns: 735 tokens written with the state
// last, 322 with it first; 425, 249 and 332 for this shape on a second
// capture). Not for a call packed for a small window: its tools and rules
// follow the players' words, so its prompt is read from the start anyway, and
// the heading and cue would cost it a tool group.
// Only for a narrator that is read ahead (DmGameState readAhead): any other
// custom address is a service the app knows nothing of, and reads the prompt
// in the order it always had.
function nowLast(state: DmGameState): boolean {
  return Boolean(state.readAhead && state.stateAfterRules && state.momentApart && !state.encounter && !state.momentAfterHistory && !state.ruleContext);
}

// The share of the window kept for what follows the transcript out of a
// fight, on a narrator that is read ahead (buildDmMessages): the lines of
// right now, a director's steer, what a companion can cast, and the players'
// new lines. The transcript's cut is decided with this share whatever those
// really take, so the prompt sent ahead of a turn, which has none of them,
// and the turn's own begin the transcript on the same line. 60 to 400 tokens
// on an ordinary turn; a table with much lore, a busy WorldForge, a
// conversation and a private message at once reaches 1,500.
const AFTER_TRANSCRIPT_SHARE_TOKENS = 2_048;

// The game state in its parts: what stands before the transcript, and what is
// told after it, the round of a fight or the lines of right now.
type StateParts = {
  standing: StateSections;
  moment: StateSections;
  after: readonly string[];
  fight: boolean;
  // Whether an entry the lists no longer show has stopped being true.
  untrue: (entry: string, heading: string) => boolean;
};

function stateText({ standing, moment, after, fight }: Pick<StateParts, "standing" | "moment" | "after" | "fight">): string {
  return [
    ...standing,
    THIS_MOMENT_HEADING,
    ...moment,
    ...(fight ? [THIS_ROUND_HEADING, ...after, END_OF_STATE] : [END_OF_STATE, RIGHT_NOW_HEADING, ...after]),
  ].join("\n\n");
}

const END_OF_STATE = "=== END GAME STATE ===";

// The state as the narrator last read it, with what changed since told after
// the transcript: the prompt it holds then goes on being the start of this
// one. Null when nothing is kept, or too much changed for it.
function stateOnKept(parts: StateParts, kept: DmGameState["keptState"]): string | null {
  if (!kept || kept.state.fight !== parts.fight) {
    return null;
  }
  const { standing, moment } = kept.state;
  const changes = stateChanges([...standing, ...moment], [...parts.standing, ...parts.moment], parts.untrue);
  const told = changes.length ? [CHANGED_HEADING, ...changes].join("\n\n") : "";
  if (estimateTokens(told) > kept.changesTokens) {
    return null;
  }
  return stateText({ standing, moment, fight: parts.fight, after: told ? [told, ...parts.after] : parts.after });
}

// What a list of the state may leave out though it still holds (a fact past
// the sheet's room, someone far away), told from what holds no longer: a fact
// struck or rewritten, an NPC taken off the roll.
function untrueEntry(state: DmGameState): StateParts["untrue"] {
  const firstLine = (text: string) => text.split("\n", 1)[0];
  const facts = new Set((state.facts ?? []).flatMap((fact) => [firstLine(factLine(fact)), firstLine(`- ${fact.subject}: ${fact.fact}`)]));
  const people = (state.npcs ?? []).map((npc) => `- ${npc.name}: `);
  return (entry, heading) => {
    if (heading.startsWith("Tracked NPCs")) {
      return entry.startsWith("- ") && !people.some((name) => entry.startsWith(name));
    }
    return /^(?:Established facts|GM-only facts|On file about)/.test(heading) && !facts.has(entry);
  };
}

export function buildGameStateBlock(state: DmGameState, playerText = ""): string {
  const { campaign, members, sheets, recentRolls, storySummary } = state;
  const usernamesById = new Map(members.map((member) => [member.userId, member.username]));
  // A commanding player's character at this table: the seat's, else their
  // first; the account only for a player with none (conscience.ts does the
  // same for the table's notice).
  const commanderName = (userId: string) =>
    selectedCharacter(sheets, userId, members.find((member) => member.userId === userId)?.activeCharacterId ?? "")?.name ??
    usernamesById.get(userId) ??
    "their player";
  // Who people are drawn to rides at a romance table (issue 501). Who is
  // open to advances is a storyteller secret, said in that section. Optional
  // all the way down: test doubles build partial campaigns.
  const romanceOn = campaign.gameSettings?.relationships !== "off" && campaign.gameSettings?.romance !== "off";

  const rollLines = recentRolls.slice(-5).map((roll) => {
    const sheet = sheets.find((entry) => entry.id === roll.characterId);
    const who = rollerName(roll, sheet?.name) ?? "someone";
    const outcome =
      roll.dc === null ? "" : roll.success ? ` vs DC ${roll.dc}: success` : ` vs DC ${roll.dc}: failure`;
    // A roll behind the screen is the DM's to know and the table's not to:
    // the number steers the narration and is never spoken.
    const secret = roll.visibility === "public" ? "" : " [secret roll: let it shape what happens, never say the number]";
    return `- ${who}: ${roll.kind.replaceAll("_", " ")}${roll.detail ? ` (${roll.detail.replaceAll("_", " ")})` : ""} rolled ${roll.total}${outcome}${roll.breakdown.crit === "nat20" ? " (natural 20)" : roll.breakdown.crit === "nat1" ? " (natural 1)" : ""}${secret}`;
  });

  // Two parts, each section in exactly one: what a turn rarely changes stands
  // first; what changes from one turn to the next (the fight, the dice, what
  // retrieval and the newest lines brought up) follows THIS_MOMENT_HEADING
  // (src/lib/prompt-boundary.ts). Sorted by how often each section changed
  // between the turns of recorded sessions.
  const sections = [
    "=== GAME STATE (authoritative; never contradict) ===",
    `Campaign: ${campaign.title} | Difficulty: ${campaign.difficulty}${campaign.theme ? ` | Setting: ${campaign.theme}` : ""}`,
  ];
  const moment: string[] = [];
  // Sections that stand with the rest in one message, and go with the moment
  // when that is a message of its own (DmGameState momentApart): the newest
  // lines choose what they say, or ordinary play changes them (a move, the
  // clock, the sound, a ticked step, how someone feels), and each change
  // would have the whole message before it read again. New sections that a
  // turn's tool calls can change belong here too.
  // In a fight those stand before the transcript still, and only what is in
  // `moment` follows it (fightStateLast): the place, the people and the plan
  // outlast a round. What a round or the newest lines can move is `passing`.
  const fightLast = fightStateLast(state);
  const outlasting: string[] = [];
  const turning = fightLast ? outlasting : state.momentApart ? moment : sections;
  const passing = fightLast ? moment : turning;
  // Out of a fight, what is told after the transcript (nowLast): what nobody
  // could know when the last turn ended. Everything else stands before it.
  const nowApart = nowLast(state);
  const now: string[] = [];
  const once = nowApart ? now : moment;
  // A block the table's lines pick from. What of it rides whatever is said
  // stands, and the lines after the transcript say what the lines picked
  // beyond that, in whole entries (DmGameState picked); with nothing
  // standing, the block itself is said there.
  const chosen = (block: string | undefined, stood: string | undefined, picked: string | undefined) => {
    if (!nowApart || stood === undefined) {
      if (block) {
        moment.push(block);
      }
      return;
    }
    if (stood) {
      moment.push(stood);
    }
    const added = stood ? (picked ?? "") : (block ?? "");
    if (added) {
      now.push(added);
    }
  };
  // Whose dice wait for their player, and how (held-dice-logic.ts): a
  // player's own choice, flipped at any moment from the Dice menu, so it
  // rides here and never in the cached rules (issue 1239). First in the
  // moment, as the part of it that changes least.
  const membersById = new Map(members.map((member) => [member.userId, member]));
  const heldDice = heldDiceBlock(
    sheets
      .filter((sheet) => !sheet.isCompanion)
      .map((sheet) => ({
        name: sheet.name,
        player: usernamesById.get(sheet.userId) ?? "unknown",
        hands: heldHandsOf(campaign.gameSettings.dicePolicy, membersById.get(sheet.userId)),
      })),
  );
  if (heldDice) {
    moment.push(heldDice);
  }
  if (campaign.description) {
    sections.push(`Premise: ${campaign.description}`);
  }
  // Why this party is together, when the table wrote it down: the setup hook
  // and the lobby's shared backstory. Nothing at all when both are blank.
  sections.push(...partyStoryPromptLines(partyStoryOf(campaign)));
  // The in-world date, time of day and season. Authoritative like everything
  // else in this block: the model narrates from it rather than inventing
  // "as evening fell" over a scene the clock says is mid-morning. Moved by
  // travel, rests and pass_time (src/lib/dm/calendar.ts).
  // Normalized rather than read straight off the campaign: this block is
  // built from fixtures in several tests as well as from a real row, and a
  // missing clock should cost the prompt a line, not throw.
  // The light is the one the engine rolls in, by the sun of the season
  // (sun-logic.ts): a winter evening is dark from five, and the twilight
  // hour is said as the dim light it is checked in.
  const clock = normalizeClock(campaign.clock);
  const sun = sunLight(skyMomentOf(clock));
  // Under ground or under a roof the line says so (notice-logic.ts skyWords).
  state.skyLine = `Date and time: ${describeInstant(clock.calendar, clock.instant)}. ${skyWords(state.currentLocation?.skyOver, sun, clock.weather ? describeWeather(clock.weather) : "", state.currentLocation?.light)}${inTheDarkWords(state.currentLocation?.inTheDark)}`;
  // The turn's own minutes move the clock every story turn (scene-time.ts):
  // before the transcript it had the state and the whole transcript read
  // again by every turn's first call, 4,100 to 5,600 tokens of a short scene.
  (nowApart ? now : passing).push(state.skyLine);
  // The selected world's own nouns, and the alias table that lets the DM
  // narrate "Curaga" while still calling use_spell_slot with "Cure Wounds".
  const worldPrimer = renderWorldPrimer(packFor(state.setting ?? campaign.gameSettings));
  if (worldPrimer) {
    sections.push(worldPrimer);
  }
  if (campaign.storyArc) {
    // The scene as cues for the planned-events pick (issue #301): the
    // place, the people here, the foes, the current scene line and what
    // the party last said. The arc text itself is in the "stable" part of
    // the block; the cues only reorder a bounded list.
    const location = state.currentLocation?.name ?? "";
    const cues = {
      stopWords: stopWordsFor(campaign.gameSettings.tableLanguage),
      location,
      scene: campaign.scene ?? "",
      npcs: (state.npcs ?? [])
        .filter((npc) => !location || !npc.location || textKey(npc.location) === textKey(location))
        .map((npc) => npc.name)
        .slice(0, 12),
      enemies: (state.encounter?.enemies ?? []).map((enemy) => enemy.name).slice(0, 12),
      recent: state.recentPlayerLine ?? "",
    };
    const play = { met: (state.npcs ?? []).filter((npc) => npc.met).map((npc) => npc.name), treasure: actHoardWaits(campaign) };
    const arc = renderArcPrompt(campaign.storyArc, cues, { turningApart: state.momentApart, play });
    state.arcTrace = arc.trace;
    sections.push(arc.text);
    if (fightLast) {
      // The newest lines pick among the planned events, so the plan stands as
      // it is without them, and the ones they add are said with the round.
      const plan = renderArcPrompt(campaign.storyArc, { ...cues, recent: "" }, { turningApart: true, play }).turning;
      outlasting.push(plan);
      const known = new Set(plan.split("\n"));
      const added = arc.turning.split("\n").filter((line) => line.startsWith("- [") && !known.has(line));
      if (added.length) {
        moment.push([ARC_TURNING_HEADING, "More planned events, which the table's newest lines may touch:", ...added].join("\n"));
      }
    } else if (nowApart) {
      // The same out of a fight, with the lines after the transcript: by
      // whole entry, since an event's text may run over lines.
      const plan = renderArcPrompt(campaign.storyArc, { ...cues, recent: "" }, { turningApart: true, play });
      moment.push(plan.turning);
      const added = arc.events.filter((event) => !plan.events.includes(event));
      if (added.length) {
        now.push([ARC_TURNING_HEADING, "More planned events, which the table's newest lines may touch:", ...added].join("\n"));
      }
    } else if (arc.turning) {
      moment.push(arc.turning);
    }
    if (campaign.gameSettings.worldSimulation) {
      const worldArcs = renderWorldArcsForPrompt(campaign.storyArc.worldArcs);
      if (worldArcs) {
        sections.push(worldArcs);
      }
    }
  } else if (campaign.dmOutline) {
    sections.push(
      `GM story outline (secret; guide the campaign along it, never reveal or quote it):\n${campaign.dmOutline}`,
    );
  }
  // The party as a whole: where they are, what they are doing, the common
  // purse and the shared pack (src/lib/dm/party-logic.ts). Empty on a
  // campaign that has never used them, so an untouched table's prompt does
  // not carry a paragraph of zeroes.
  // The travel formation is read against the party in play now (issue 230):
  // from the campaign row on every turn, so a change made since the last one,
  // or long ago and compacted out of the transcript, is the one the DM sees.
  const partyBlock = describeParty(
    normalizeParty(campaign.party),
    formatCopper,
    (characterId) => sheets.find((sheet) => sheet.id === characterId)?.name ?? "someone",
    formationPartyIds(campaign, sheets),
  );
  if (partyBlock) {
    turning.push(partyBlock);
  }
  // A structured non-combat scene, if one is running: the clock, the stakes
  // and what has been tried (src/lib/dm/scene-tracker-logic.ts). Empty when
  // there is no scene, so an ordinary turn's prompt is unchanged.
  const sceneBlock = trackerPromptBlock(liveSceneTracker(campaign.id));
  if (sceneBlock) {
    moment.push(sceneBlock);
  }
  // What the table is hearing, so set_ambience is called when the sound
  // should CHANGE rather than every turn. Omitted entirely when the sound
  // library is off, which keeps an ordinary table's prompt unchanged.
  if (campaign.gameSettings.ambienceEnabled) {
    const ambience = getAmbience(campaign.id);
    passing.push(
      `Sound now playing: ${describeAmbience(ambience)}${
        ambience.held.length ? " The table is holding this; leave it unless they ask." : ""
      }`,
    );
  }
  // Lasting effects riding on anyone, and who is mounted. Both are state the
  // model would otherwise narrate around: a blessed character rolling +2 and
  // a rider moving at 60 feet are facts it has to be able to see.
  // An out-of-character answer is read by everyone, so it is given no
  // blessing a god laid on one worshipper; a scene is, marked as theirs.
  const effectLines = listEffects(campaign.id).filter((effect) => !effect.ownerOnly || !state.withholdStorytellerSecrets).map((effect) => {
    const who =
      sheets.find((sheet) => sheet.id === effect.targetId)?.name ??
      state.encounter?.enemies.find((enemy) => enemy.enemyId === effect.targetId)?.name ??
      "someone";
    return `- ${who}: ${describeEffect(effect)}${effect.ownerOnly ? ` (${effect.source}; private to them)` : ""}`;
  });
  if (effectLines.length) {
    moment.push(`Active effects (the server applies these to the rolls they name):\n${effectLines.join("\n")}`);
  }
  const mounts = getMounts(campaign.id);
  const mountLines = Object.entries(mounts).map(([characterId, mount]) => {
    const who = sheets.find((sheet) => sheet.id === characterId)?.name ?? "someone";
    // An independent mount's turn is the GM's (issue 1036, ruling 3), and
    // nothing else tells the model the pair moves on it.
    return `- ${who} is riding ${describeMount(mount)}${independentMount(mount) ? `. You play ${mount.name}'s own turn as it wishes, not as ${who} wishes: move_token by its name carries ${who} with it, and ${who} does not move the pair on their own turn` : ""}`;
  });
  if (mountLines.length) {
    passing.push(`Mounted:\n${mountLines.join("\n")}`);
  }
  if (state.directorNotes?.length) {
    once.push(
      `DIRECTOR NOTES (the world moved; weave each into this turn's scene naturally, without announcing it as an event):\n${state.directorNotes
        .map((note) => `- ${note}`)
        .join("\n")}`,
    );
  }
  if (state.conversation) {
    once.push(conversationNote(state.conversation));
  }
  // The split as it stands, and the parting the newest words bring: one
  // paragraph, but for the lines after the transcript, which take the second.
  const split = nowApart ? (state.splitBlock ?? "") : [state.splitBlock, state.partingBlock].filter(Boolean).join(" ");
  if (split) {
    moment.push(split);
  }
  if (nowApart && state.partingBlock) {
    now.push(state.partingBlock);
  }
  if (campaign.scene) {
    passing.push(`Current scene: ${campaign.scene}`);
  }
  if (state.currentLocation) {
    const location = state.currentLocation;
    const lines = [`Current location: ${location.name}${location.partOf ? ` (part of ${location.partOf})` : ""}${location.ruledBy ? `, ruled by ${location.ruledBy}` : ""}`];
    if (location.realmLine) {
      lines.push(location.realmLine);
    }
    lines.push(...(location.regionLines ?? []), ...(location.wayLines ?? []));
    if (location.layoutDescription) {
      lines.push(`Layout: ${location.layoutDescription}`);
    }
    if (location.connections.length) {
      lines.push(`Exits/known routes: ${location.connections.join(", ")}`);
    }
    if (location.placeLines?.length) {
      lines.push(`What has happened to places here:\n${location.placeLines.map((line) => `- ${line}`).join("\n")}`);
    }
    const others = (state.visitedLocationNames ?? []).filter(
      (name) => textKey(name) !== textKey(location.name),
    );
    if (others.length) {
      lines.push(`Previously visited: ${others.join(", ")}`);
    }
    lines.push(
      "Stay spatially consistent with this layout; the party moves only through plausible routes (use move_party when they do).",
    );
    // Here rather than in the rules, which a 16K table cannot grow: it only
    // matters once there is a place to be part of (issue 548).
    if (!location.partOf) {
      lines.push("A room or street of a bigger place names that place in move_party's partOf.");
    }
    turning.push(lines.join("\n"));
  }
  if (state.boardSecrets) {
    turning.push(state.boardSecrets);
  }
  if (state.encounter) {
    const encounter = state.encounter;
    const lines: string[] = [];
    if (encounter.orderReady) {
      lines.push(
        `Active combat, round ${encounter.round}. Initiative order: ${encounter.order
          .map((entry) => (entry.current ? `${entry.name} (CURRENT TURN)` : entry.name))
          .join(" > ")}.`,
      );
      if (encounter.turnBudget) {
        lines.push(
          `Action economy this turn: the current combatant ${encounter.turnBudget}. The server enforces it; a tool that needs a spent action is refused.`,
        );
      }
      if (encounter.movementLeft) {
        lines.push(`Movement left this turn: ${encounter.movementLeft}, counted by the board.`);
      }
      if (encounter.lairOptions) {
        lines.push(`Lair options (lair_action by number): ${encounter.lairOptions.join(" ")}`);
      }
      if (encounter.legendaryOffer) {
        lines.push(encounter.legendaryOffer);
      }
      // Their turns come first: asking the current character's player now
      // would leave them to the backstop.
      if (encounter.enemiesDue) {
        const { before, enemies, round, endsRound } = encounter.enemiesDue;
        // An ally's turn has its own words (ally-turn-logic.ts): the foes'
        // cue says a turn left unplayed is a default attack.
        const dueAllies = enemies.filter((enemy) => enemy.ally);
        const due = enemies.filter((enemy) => !enemy.ally).map((enemy) => `${enemy.name} [enemyId=${enemy.enemyId}]`);
        const one = due.length === 1;
        if (due.length) {
          lines.push(
            endsRound
              ? `${due.join(" and ")} ${one ? "takes its turn" : "take their turns"} now, the last of round ${endsRound}; the turn passed ${one ? "it" : "them"} outside your turn. ${ENEMY_TURNS_CUE} Then round ${round} begins with ${before}: a new turn, its action, bonus action and movement unspent.`
              : `${due.join(" and ")} ${one ? "acts" : "act"} before ${before}; the turn passed ${one ? "it" : "them"} outside your turn. ${ENEMY_TURNS_CUE} ${before}'s turn comes after ${one ? "its" : "theirs"}: a new turn in round ${round}, its action, bonus action and movement unspent.`,
          );
        }
        if (dueAllies.length) {
          lines.push(alliesDueLine(dueAllies, before, due.length ? "" : endsRound ? ` Then round ${round} begins with ${before}: a new turn, its action, bonus action and movement unspent.` : ` ${before}'s turn comes after: a new turn in round ${round}, its action, bonus action and movement unspent.`));
        }
      } else if (encounter.awaitingPlayer) {
        const name = encounter.awaitingPlayer;
        lines.push(
          encounter.awaitingSpoke
            ? `Waiting on ${name}'s player: they only spoke in character, and talking costs no action. Let whoever they spoke to answer in the story, then ask what ${name} does; the server refuses any action or end_turn for ${name} until they say.`
            : `Waiting on ${name}'s player: they have not declared an action this turn. Set the scene and ask what ${name} does; the server refuses any action or end_turn for ${name} until they do.`,
        );
      }
      if (encounter.keptDeed) {
        lines.push(encounter.keptDeed);
      }
      if (encounter.holding) {
        const name = encounter.holding;
        lines.push(`${name}'s player said ${name} stays where they are: never walk ${name} this turn (no move_token, approach or toward); resolve only what they asked from where they stand.`);
      }
      if (encounter.openHits?.length) {
        const who = encounter.openHits.map(
          (entry) =>
            `${entry.name} [characterId=${entry.characterId}${entry.ai ? ", yours to react for" : ""}]: ${entry.hits.map((hit) => `hitId=${hit.hitId} ${hit.what}`).join("; ")}`,
        );
        lines.push(
          `Open hits a reaction may still answer (use_reaction; name the one answered in hit when a character has several): ${who.join(". ")}. A player's character, and a companion a player commands, reacts only when their player says so. A companion marked yours to react for is played by you: when a reaction on its sheet fits (Shield, Uncanny Dodge, Parry, Protection for an ally), you may take it with use_reaction and its characterId.`,
        );
      }
    } else {
      lines.push(
        `Combat is starting. Initiative still needed from: ${
          encounter.awaitingInitiative.join(", ") || "nobody"
        }. Call request_roll with kind=initiative for each character listed.`,
      );
    }
    const missing = [...(encounter.away ?? []), ...(encounter.awayNpcs ?? [])];
    if (missing.length) {
      lines.push(
        `Not at this fight: ${missing.join(", ")}, with no place in the order and no token. No blow, spell or shot crosses to them or from them.${encounter.away?.length ? " When the story brings one here, call request_roll kind=initiative for them." : ""}${encounter.awayNpcs?.length ? ` ${awayNpcsArrive(encounter.awayNpcs)}` : ""}`,
      );
    }
    if (encounter.behindDoor?.length) {
      lines.push(behindDoorNote(encounter.behindDoor));
    }
    lines.push(
      "Enemies (GM-SECRET numbers, never revealed to players; HP and AC are server-authoritative and change only through tool results: pc_attack and the spell tools for the party's blows, enemy_attack for theirs, apply_damage only for harm that is neither an attack nor a spell):",
    );
    let disguised = false;
    // The rows at the party's side of their own will, marked on their own
    // line: the list is headed "Enemies".
    const allyIds = new Set((encounter.sides ?? []).filter((entry) => entry.ally).map((entry) => entry.id));
    const allyTag = (enemyId: string) => (allyIds.has(enemyId) ? " ALLY of the party" : "");
    for (const enemy of encounter.enemies) {
      if (enemy.status !== "alive") {
        lines.push(`- ${enemy.name} [enemyId=${enemy.enemyId}]${allyTag(enemy.enemyId)} ${enemy.status.toUpperCase()}`);
        continue;
      }
      // A small model told the players a thug had "barely three hit points
      // left": on the short rules it reads how hurt each enemy looks and
      // what its attacks are called, never a number it could repeat.
      const [current, max] = enemy.hp.split("/").map(Number);
      const parts = state.ruleContext?.brief
        ? [
            `- ${enemy.name} [enemyId=${enemy.enemyId}]${allyTag(enemy.enemyId)} ${current <= 0 ? "down at 0, not dead" : healthState(current, max)}`,
            ...(enemy.attacks.length ? [`attacks: ${enemy.attacks.map((attack) => `${attack.name}${attack.bonusAction ? " (bonus action)" : ""}`).join(", ")}`] : []),
            ...enemy.traits,
          ]
        : [
            `- ${enemy.name} [enemyId=${enemy.enemyId}]${allyTag(enemy.enemyId)} HP ${enemy.hp} AC ${enemy.ac}`,
            ...enemy.attacks.map(
              // A bonus action's attack is made beside the action's, by name.
              (attack) => `${attack.name} +${attack.toHit} (${attack.damage} ${attack.type})${attack.bonusAction ? " [bonus action]" : ""}`,
            ),
            ...enemy.traits,
          ];
      if (enemy.resist) {
        parts.push(`resists: ${enemy.resist}`);
      }
      if (enemy.immune) {
        parts.push(`immune: ${enemy.immune}`);
      }
      if (enemy.vulnerable) {
        parts.push(`vulnerable: ${enemy.vulnerable}`);
      }
      if (enemy.conditions.length) {
        parts.push(`conditions: ${enemy.conditions.join(", ")}`);
      }
      if (enemy.concentration) {
        parts.push(`CONCENTRATING on ${enemy.concentration} (damage forces its CON save; a break ends the effect)`);
      }
      if (enemy.moving) {
        parts.push(`movement: ${enemy.moving}`);
      }
      if (enemy.pair) {
        parts.push(enemy.pair);
      }
      if (enemy.phase) {
        parts.push(`phase: ${enemy.phase}`);
      }
      // One word, and only for a creature that broke: what it means was said
      // in the result of the blow that broke it (morale-logic.ts moraleReport).
      if (enemy.broken) {
        parts.push("broken");
      }
      if (enemy.disguise) {
        parts.push(enemy.disguise);
        disguised = true;
      }
      lines.push(parts.join(" | "));
    }
    // How to lift the mark reveal-tools.ts disguiseNote puts on a line, said
    // once for the fight rather than on each marked enemy.
    if (disguised) {
      lines.push(DISGUISE_RULE);
    }
    // The count, and that the list is the whole fight (issue #1094).
    const roster = fightRosterLine(encounter.enemies.filter((enemy) => !allyIds.has(enemy.enemyId)));
    if (roster) {
      lines.push(roster);
    }
    const besideParty = alliesRosterLine(encounter.enemies.filter((enemy) => enemy.status === "alive" && allyIds.has(enemy.enemyId)).map((enemy) => enemy.name));
    if (besideParty) {
      lines.push(besideParty);
    }
    if (encounter.allBroken) {
      lines.push(ALL_BROKEN_LINE);
    }
    if (encounter.sides?.length) {
      lines.push(
        `Sides (the server's, from the fight's events; never decide them yourself): ${encounter.sides
          .map((entry) =>
            entry.kind === "sheet"
              ? `${entry.name} [characterId=${entry.id}] fights AGAINST the party: you play their turns from their own sheet (pc_attack, cast_at_enemy at the party, cast_at_player with casterEnemyId=${entry.id}), and the party strikes them with pc_attack or cast_at_enemy, targetEnemyId=${entry.id} (a buff spell such as Polymorph takes their save)`
              : entry.ally
                ? allySidesEntry({ enemyId: entry.id, name: entry.name, ...(entry.out ? { out: entry.out } : {}) })
                : `${entry.name} [enemyId=${entry.id}] fights FOR the party while it is dominated: its enemy_attack takes a foe's enemyId as targetCharacterId and a foe's takes ${entry.id}, the party's buffs reach it (cast_buff targetCharacterIds), and declare_intent's target is its standing order`,
          )
          .join("; ")}.`,
      );
    }
    if (encounter.map) {
      lines.push(encounter.map);
    }
    if (encounter.downInWater?.length) {
      lines.push(...encounter.downInWater);
    }
    if (state.foesAbout) {
      lines.push(state.foesAbout);
    }
    moment.push(lines.join("\n"));
  } else if (state.enemySuggestions?.length) {
    sections.push(
      `Enemy picks for this world (use these with start_encounter when violence breaks out; any 5e monster slug also works, and you may rename any monster to fit the setting):\n${state.enemySuggestions
        .map((entry) => {
          const cr =
            entry.cr === 0.125 ? "1/8" : entry.cr === 0.25 ? "1/4" : entry.cr === 0.5 ? "1/2" : entry.cr;
          return `${entry.slug} as "${entry.name}" (CR ${cr})`;
        })
        .join(", ")}${state.foesAbout && !state.momentApart ? `\n${state.foesAbout}` : ""}`,
    );
    if (state.foesAbout && state.momentApart) {
      moment.push(state.foesAbout);
    }
  } else if (state.foesAbout) {
    turning.push(state.foesAbout);
  }
  // The quest log with its ticks (docs/vtt-parity-implementation-plan.md
  // section 5.7). The arc's own sub-arcs are in the arc render; this adds
  // the DM's hand-written quests and the objectives ticked under both.
  const quests = listQuests(campaign.id);
  const inArcRender = new Set(campaign.storyArc ? renderedOpenSubArcs(campaign.storyArc).map((subArc) => subArc.id) : []);
  const questBlock = renderQuestsForPrompt(
    // An arc quest whose thread left the arc, or one past the arc render's
    // few open threads, is in no arc render, so it is listed like the GM's
    // own.
    quests.filter((quest) => quest.source === "dm" || !inArcRender.has(quest.sourceRef) || quest.objectives.some((objective) => objective.done) || Boolean(quest.reward?.copper)),
    undefined,
    state.sheets.filter((sheet) => !sheet.summon && !sheet.isCompanion).map((sheet) => sheet.id),
  );
  const settledQuests = renderSettledQuestsForPrompt(quests, playerText);
  state.questsBlock = [questBlock, settledQuests].filter(Boolean).join("\n\n");
  if (state.questsBlock) {
    // The log carries its ticks, and which finished quests are named follows
    // the player's newest words. The arc's open quests stand with the arc.
    if (questBlock) {
      turning.push(questBlock);
    }
    // Which finished quests are named follows the players' newest words: the
    // newest few stand, and the ones just named are said after the transcript.
    const stoodQuests = nowApart ? renderSettledQuestsForPrompt(quests, "") : settledQuests;
    if (stoodQuests) {
      passing.push(stoodQuests);
    }
    // A status line is one line by its make (quest-logic.ts collapses a
    // title's white space), so the two lists are told apart line by line.
    const [statusHeading, ...statusLines] = settledQuests.split("\n");
    const stoodLines = new Set(stoodQuests.split("\n"));
    const namedQuests = nowApart && settledQuests !== stoodQuests ? statusLines.filter((statusLine) => !stoodLines.has(statusLine)) : [];
    if (namedQuests.length) {
      now.push([statusHeading, ...namedQuests].join("\n"));
    }
  } else if (!quests.length && campaign.questLog.length && !campaign.storyArc) {
    // The one-line log on the campaign row, for a campaign from before the
    // quest log. Once there is a quest log it is the record: the row's copy
    // was never kept up to date, and read after every quest was done it told
    // the GM finished quests were open.
    state.questsBlock = `Quests:\n${campaign.questLog.map((quest) => `- ${quest}`).join("\n")}`;
    sections.push(state.questsBlock);
  }
  if (state.variantRulesBlock) {
    sections.push(state.variantRulesBlock);
  }
  chosen(state.houseRulesBlock, state.standing?.houseRulesBlock, state.picked?.houseRulesBlock);
  // In the moment: a drop or a pick-up changes it from one turn to the next.
  if (state.groundItems?.length) {
    moment.push(
      `On the ground (dropped, not lost; anyone within 5 ft takes it with handle_item pick_up, by name or [id]):\n${state.groundItems.map((line) => `- ${line}`).join("\n")}`,
    );
  }
  chosen(state.loreBlock, state.standing?.loreBlock, state.picked?.loreBlock);
  chosen(state.languagesBlock, state.standing?.languagesBlock, state.picked?.languagesBlock);
  const compact = Boolean(state.ruleContext);
  if (state.publicNotes?.length) {
    const notes = state.publicNotes.slice(0, 10);
    const bodies = fitNoteBodies(notes, compact);
    sections.push(
      `Party notes (written down by the table; treat as canon the party knows):\n${notes
        .map(
          (note, index) =>
            `- ${note.pinned ? "[pinned] " : ""}${note.title ? `${note.title}: ` : ""}${bodies[index]}`,
        )
        .join("\n")}`,
    );
  }
  if (state.dmPrepNotes?.length) {
    const bodies = fitNoteBodies(state.dmPrepNotes, compact);
    sections.push(
      `GM prep notes (secret; the table's own preparation for you: let them shape what happens, never read them out or hint that they exist):\n${state.dmPrepNotes
        .map((note, index) => `- ${note.title ? `${note.title}: ` : ""}${bodies[index]}`)
        .join("\n")}`,
    );
  }
  if (state.facts?.length) {
    // The engine's own notes on the last turn (what it refused, a gift no
    // tool recorded) last one exchange. Before the transcript each came and
    // went with a turn and had everything behind it read again both times, so
    // a narrator that is read ahead is told them after it.
    const lastTurns = state.readAhead && (fightLast || nowApart) ? state.facts.filter((fact) => fact.passing) : [];
    const rendered = renderFactsForPrompt(lastTurns.length ? state.facts.filter((fact) => !fact.passing) : state.facts);
    const passingNotes = renderFactsForPrompt(lastTurns).dmOnly;
    if (passingNotes) {
      once.push(`GM-only facts (players do not know these; never state them outright):\n${passingNotes}`);
    }
    if (rendered.party) {
      sections.push(
        `Established facts (server-tracked canon; never contradict these):\n${rendered.party}`,
      );
    }
    if (rendered.dmOnly) {
      sections.push(
        `GM-only facts (players do not know these; never state them outright):\n${rendered.dmOnly}`,
      );
    }
    // Who and what this moment names, when the sheet above left them out
    // (fact-logic.ts sceneFacts): with the moment, so the part of the prompt
    // a narrator keeps between turns is not reordered by who is speaking.
    const named = (text: string) => sceneFacts(state.facts ?? [], rendered.party, [state.currentLocation?.name ?? "", text].join("\n"));
    const about = named(state.npcMomentText ?? "");
    // The place stands; who and what the last lines name follows them.
    const stoodAbout = nowApart ? named("") : about;
    if (stoodAbout.length) {
      moment.push(`On file about who and what this moment names (canon; keep to it):\n${stoodAbout.join("\n")}`);
    }
    const aboutNew = about.filter((line) => !stoodAbout.includes(line));
    if (aboutNew.length) {
      now.push(`On file about who and what the table's last lines name (canon; keep to it):\n${aboutNew.join("\n")}`);
    }
  }
  if (state.namedRulesBlock) {
    (nowApart ? now : moment).push(state.namedRulesBlock);
  }
  if (state.npcs?.length) {
    // The ones here and the ones just named first (src/lib/dm/npc-rank-logic.ts).
    const ranked = rankNpcsForPrompt(state.npcs, {
      location: state.currentLocation?.name ?? "",
      text: [campaign.scene ?? "", state.npcMomentText ?? ""].join("\n"),
    });
    const left = ranked.length - NPC_PROMPT_MAX;
    let shown = ranked.slice(0, NPC_PROMPT_MAX);
    let named: typeof shown = [];
    const npcLine = (npc: (typeof shown)[number]) =>
      `- ${npc.name}: ${npc.attitude}${npc.state ? `, ${npc.state}` : ""}${npc.location ? `, at ${npc.location}` : ""}${npc.identity ? `, ${npc.identity}` : ""}${npc.trait ? ` (${npc.trait.slice(0, 120)})` : ""}${npc.aliases?.length ? ` [also called: ${npc.aliases.slice(0, 4).join(", ")}]` : ""}${npc.witnessNote ? ` | ${npc.witnessNote}` : ""}${npc.agency ? ` | ${npc.agency}` : ""}${npc.statBlock ? ` | fights as ${npc.statBlock.startsWith("homebrew:") ? "the GM's own stat block" : npc.statBlock.replace(/-/g, " ")} (start_encounter or add_enemies with monster set to their name)` : npc.fitted ? " | fights under their own name (start_encounter or add_enemies with monster set to it)" : ""}${npc.world ? ` | ${npc.world}` : ""}`;
    if (state.momentApart) {
      // The newest lines still choose who is listed, but not the order they
      // stand in: with everyone listed, naming the innkeeper would only move
      // her line, and a turn that changed nothing else would read the moment
      // and the transcript again for it (the same trouble the arc's planned
      // events had, arc-logic.ts).
      const picked = new Set(shown);
      const standing = rankNpcsForPrompt(state.npcs, { location: state.currentLocation?.name ?? "", text: "" });
      shown = fightLast || nowApart ? standing.slice(0, NPC_PROMPT_MAX) : standing.filter((npc) => picked.has(npc));
      // The ones only the newest lines bring up go with the round, or out of
      // a fight with the lines after the transcript.
      named = fightLast || nowApart ? [...picked].filter((npc) => !shown.includes(npc)) : [];
    }
    if (named.length) {
      (nowApart ? now : moment).push(`More tracked NPCs, just named:\n${named.map(npcLine).join("\n")}`);
    }
    // Someone met, or a change of heart, is ordinary play.
    turning.push(
      `Tracked NPCs (attitude is server-authoritative; it drives social_check DCs and persists across sessions, so narrate each NPC true to how they currently feel):\n${shown.map(npcLine).join("\n")}${left > 0 ? `\n(${left} more tracked NPC${left === 1 ? "" : "s"} elsewhere, not listed here; naming one brings their entry back, and recall_story finds what happened with them.)` : ""}`,
    );
  }
  if (state.shopsBlock) {
    moment.push(state.shopsBlock);
  }
  // The table's prepared fights, out of combat only (#154).
  if (state.preparedFightsBlock) {
    sections.push(state.preparedFightsBlock);
  }
  if (state.factionsBlock) {
    sections.push(state.factionsBlock);
  }
  chosen(state.worldBlock, state.standing?.worldBlock, state.picked?.worldBlock);
  if (state.relationships?.length) {
    turning.push(
      `Standing, per character (server-authoritative; it moves ONLY through relationship_beat, social_check, romance_advance, and relationship_end, and persists across sessions even while the person is away). Play each of these people true to how they feel about that specific character:\n${state.relationships
        .map((relationship) => `- ${relationship}`)
        .join("\n")}`,
    );
  }
  // In the moment, not the cached prefix: an NPC ready to make a move comes
  // and goes turn by turn, as the director's notes do.
  if (state.storytellerLines?.length && !state.withholdStorytellerSecrets) {
    state.storytellerBlock = `Storyteller secrets (yours alone: never said or hinted at the table, in narration, a note or an out-of-character answer, and no player sees them, the party lead included):\n${state.storytellerLines.join("\n")}`;
    moment.push(state.storytellerBlock);
  }
  // Told last where the prompt is read ahead: they land between turns, and
  // follow who the newest lines name.
  if (state.sceneNotes) {
    once.push(state.sceneNotes);
  }
  if (state.recentWhispers?.length) {
    turning.push(
      `Private whispers you already sent (secret; only the named players saw them; never reveal, quote, or hint at them in shared narration):\n${state.recentWhispers
        .map((whisper) => `- to ${whisper.to}: ${whisper.content}`)
        .join("\n")}`,
    );
  }
  if (state.pendingPlayerWhispers?.length) {
    once.push(
      `Private messages from players, sent only to you; nobody else at the table saw them. Handle each one this turn per the private-message rules:\n${state.pendingPlayerWhispers
        .map((whisper) => `- [${whisper.from}, privately] ${whisper.content}`)
        .join("\n")}`,
    );
  }
  // A plan the players settled since the GM last spoke, said until it is
  // narrated: no turn's end knows it, so it follows the transcript where the
  // prompt is sent ahead.
  if (state.coordinationBlock) {
    once.push(state.coordinationBlock);
  }
  // In the moment too: a companion's rung and ultimatum move turn by turn.
  if (state.conscienceBlock) {
    moment.push(state.conscienceBlock);
  }
  // In the moment, not the cached prefix: offers come and go turn by turn,
  // and a block that changes there would cost the whole prefix its cache.
  // Where the prompt is sent ahead they follow the transcript: a settled
  // offer is told with its age in real minutes and leaves the list by the
  // clock on the wall, so the block reads otherwise a minute later, and
  // before the transcript it parted every turn from what was sent ahead.
  const offersBlock = renderOffersBlock(state.offers ?? []);
  if (offersBlock) {
    once.push(offersBlock);
  }
  // Only when somebody at the table fields several characters: the usual
  // one-each table pays no window for it (issue 120). Each line names the
  // player, the characters they control and the one they have selected.
  // The selection changes whenever its player switches, so the section goes
  // in the turn-to-turn part.
  const severalOwned = members
    .map((member) => ({
      member,
      // A hero who has fallen is controlled by nobody: a player who brought
      // in a replacement does not run "several characters".
      owned: sheets.filter((sheet) => sheet.userId === member.userId && !sheet.isCompanion && !heroFell(sheet)),
    }))
    .filter((entry) => entry.owned.length > 1);
  if (severalOwned.length) {
    moment.push(
      `Players running several characters (player: the characters they control; the one they have selected). Every one of these is a player character and never an AI companion of yours, selected or not. The acting character is the one a player message names (its characterId), and in a fight the one whose turn it is; never speak or act for a player's other characters, and never turn one into a follower. A sheet's bound pet stays a pet.\n${severalOwned
        .map(({ member, owned }) => {
          const selected = owned.find((sheet) => sheet.id === member.activeCharacterId) ?? owned[0];
          return `- ${member.username}: controls ${owned.map((sheet) => `${sheet.name} [${sheet.id}]`).join(", ")}; selected ${selected.name} [${selected.id}].`;
        })
        .join("\n")}`,
    );
  }
  // Every blow, coin, slot and condition rewrites a sheet, in a fight and out
  // of one: a hero's death told in a recorded event had 49,000 tokens read
  // again (2026-12-24), the sheets standing before the transcript. Not for a
  // call packed for a small window: its tools and rules follow the players'
  // words, so its prompt is read from the start anyway, and the second name
  // and heading cost it a tool group.
  const partyNow: string[] = [];
  const sheetsApart = fightLast || Boolean(state.momentApart && !state.ruleContext);
  (state.encounter && !sheetsApart ? turning : sections).push(
    `${sheetsApart ? 'Party (their hit points, slots, uses, conditions, gear and purse change in play and are told as they stand under "Party, as they stand now"):' : "Party:"}\n${sheets
      .map((sheet) => {
        const described = [
          sheet,
          sheet.isCompanion
            ? `nobody: AI companion under your control (${sheet.companionKind === "guest" ? "scene-scoped guest ally" : "party member"}${companionPersonalityNote(sheet)})${companionCommandNote(state.campaign, sheet, commanderName)}`
            : usernamesById.get(sheet.userId) ?? "unknown",
          // Optional all the way down: test doubles build partial campaigns.
          {
            encumbrance: state.campaign.gameSettings?.variantRules?.encumbrance ?? false,
            ownerUserId: state.campaign.ownerUserId,
            authors: spellAuthorsFor(state.campaign),
            compact: Boolean(state.ruleContext),
            romance: romanceOn,
            heroFacts: state.campaign.storyArc?.heroFacts,
          },
        ] as const;
        const apart = sheetsApart ? describeSheetApart(...described) : null;
        const base = apart ? apart.now : describeSheet(...described);
        const events = state.recentEventsByCharacter?.get(sheet.id);
        const between = state.betweenBySheet?.get(sheet.id);
        // Said on the character's own line too: a long party block is read
        // line by line, and a small model acted for whoever it found there.
        const place = state.elsewhere?.get(sheet.id);
        const placed = place === undefined ? base : `${base}\n  NOT IN THIS SCENE: elsewhere${place ? `, at ${place}` : ""}.`;
        const withBetween = between?.length
          ? `${placed}\n  Afflictions, lifestyle and downtime (server-held): ${between.join(" | ")}`
          : placed;
        const whole = events?.length
          ? `${withBetween}\n  Recent developments: ${events.join(" | ")}`
          : withBetween;
        if (apart) {
          partyNow.push(whole);
          return apart.stands;
        }
        return whole;
      })
      .join("\n")}`,
  );
  if (partyNow.length) {
    moment.push(`Party, as they stand now:\n${partyNow.join("\n")}`);
  }
  if (rollLines.length) {
    moment.push(`${RECENT_ROLLS_HEADING}\n${rollLines.join("\n")}`);
  }
  if (state.pins?.length) {
    // Unconditional and unfiltered by design: the table asked for these to be
    // in front of the DM every turn. The cap that makes that safe is enforced
    // when a pin is created (src/lib/dm/pin-logic.ts), not here.
    state.pinsBlock = buildPinnedMemoriesBlock(state.pins);
    sections.push(state.pinsBlock);
  }
  if (state.chapters?.length) {
    // Level-of-detail rather than a flat list: recent and high-importance
    // chapters render as their full summary, older ones fall to a one-line
    // synopsis, and the oldest drop entirely under budget pressure. Before
    // this every chapter contributed one highlight line regardless of how
    // much it mattered, so the chapter the campaign turns on read exactly
    // like the one where they bought rope.
    const lod = renderChapterLod(
      state.chapters.map((chapter) => ({
        id: chapter.id ?? String(chapter.index),
        index: chapter.index,
        title: chapter.title,
        summary: chapter.summary ?? chapter.oneLiner ?? "",
        importance: chapter.importance,
      })),
      computeBudgets(state.contextLimitTokens).chapters,
    );
    if (lod.text) {
      sections.push(
        `Story so far, by chapter:\n${lod.text}\n(Use the recall_story tool to re-read any past chapter in full when players reference old events.)`,
      );
    }
    if (storySummary) {
      sections.push(`Current chapter so far:\n${storySummary}`);
    }
  } else if (storySummary) {
    sections.push(`Story so far:\n${storySummary}`);
  }
  // The table's own traps, poisons and diseases from the workshop, by the
  // names apply_hazard (trap) and afflict take (src/lib/srd/table-hazards.ts).
  const hazards = tableHazardLine(campaign.id);
  if (hazards) {
    sections.push(hazards);
  }
  // The table's own recipes and enhancements, which the downtime tool makes
  // by name (src/lib/dm/recipe-craft.ts): only between fights, and only
  // when the workshop has some.
  const work = state.encounter ? "" : tableWorkLine(campaign.id);
  if (work) {
    sections.push(work);
  }
  if (fightLast || nowApart) {
    const parts: StateParts = { standing: sections, ...(fightLast ? { moment: outlasting, after: moment } : { moment, after: now }), fight: fightLast, untrue: untrueEntry(state) };
    if (state.readAhead && !state.ruleContext) {
      state.stateParts = parts;
    }
    return stateText(parts);
  }
  return [...sections, THIS_MOMENT_HEADING, ...moment, END_OF_STATE].join("\n\n");
}

function tableHazardLine(campaignId: string): string {
  const own = tableHazards(campaignId);
  if (!own.length) {
    return "";
  }
  const named = (kind: string, how: string) => {
    const rows = own.filter((entry) => entry.hazardKind === kind);
    return rows.length
      ? `${how}: ${rows.map((entry) => `${entry.name} (${("trap" in entry ? entry.trap.summary : "poison" in entry ? entry.poison.summary : entry.disease.summary).slice(0, 140)})`).join("; ")}`
      : "";
  };
  return [
    "This table's own hazards (the server runs them by name; never invent their numbers):",
    named("trap", "- Traps, apply_hazard type trap with trap set to the name"),
    named("poison", "- Poisons, afflict kind poison"),
    named("disease", "- Diseases, afflict kind disease"),
  ].filter(Boolean).join("\n");
}

// The request_roll tool. characterId must match a party characterId from
// GAME STATE; the server computes the modifier from the sheet, so the model
// never supplies raw numbers except the DC.
//
// One tool, one meaning (issue 915): the roll is the roll of the character it
// names, the one who would pick up the dice at a table. "Aria, roll your
// damage" is Aria's roll; a trap's dice are never handed to the character
// they land on. Harm done to a character is rolled by the tool that deals it
// (apply_hazard, cast_at_player, apply_damage with dice), which names what
// rolled. The roll cannot tell the two intents apart once it is stored, so
// the words here have to. "A character's own dice" rides in the tool's first
// sentence, the one a compact call keeps (src/lib/dm/tool-profiles.ts).
// characterId says whose roll it is not in a second sentence, which a
// compact call drops: a 16K window had no room for it, and with it in the
// first the players' words no longer opened a group on the first call
// (scripts/test-tool-profiles.mjs). The trimmed tool set has a token budget
// too (scripts/test-prompt-window.mjs), so those words are paid for by a
// sentence targetEnemyId used to end on ("A party character's damage goes
// through pc_attack or the spell tools"), which the server says itself when
// a model tries it (src/lib/dm/invoke-roll.ts).
export const requestRollTool = {
  type: "function",
  function: {
    name: "request_roll",
    description:
      "Roll a character's own dice for an uncertain outcome; the server takes the modifier from the sheet.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        characterId: {
          type: "string",
          description: "Exact characterId from GAME STATE. Who rolls, never who a trap or hazard harms.",
        },
        kind: {
          type: "string",
          enum: [
            "skill_check",
            "saving_throw",
            "ability_check",
            "attack",
            "damage",
            "initiative",
            "custom",
          ],
        },
        skill: {
          type: "string",
          enum: SRD_SKILLS.map((skill) => skill.id),
          description: "skill_check only: which skill.",
        },
        ability: {
          type: "string",
          enum: ["str", "dex", "con", "int", "wis", "cha"],
          description: "saving_throw and ability_check only: which ability.",
        },
        difficulty: {
          type: "string",
          enum: ["very_easy", "easy", "moderate", "hard", "very_hard", "nearly_impossible"],
          description:
            "How hard the task is; the server makes it the DC (5 to 30). Prefer it to dc. Omit for damage or initiative.",
        },
        dc: {
          type: "integer",
          description:
            "An exact DC, only when a specific number is called for.",
        },
        harder: {
          type: "string",
          description: "What made a repeated task harder.",
        },
        expression: {
          type: "string",
          description:
            "damage and custom only: the dice ('2d6+3'). Never an enemy's roll (enemy_attack) or a party attack (pc_attack).",
        },
        damageType: {
          type: "string",
          description:
            "damage only: the damage type (fire, slashing), for resistances.",
        },
        advantage: {
          type: "string",
          enum: ["none", "advantage", "disadvantage"],
          description:
            "Only an ally's help ('help') or what the server cannot see ('other'), named in advantageReason. It already applies conditions, exhaustion, untrained armor, spells, items and the sheet's traits; Inspiration is useInspiration.",
        },
        advantageSource: {
          type: "string",
          enum: [...ADVANTAGE_SOURCES],
          description:
            "Only 'help' and 'other' count.",
        },
        advantageReason: {
          type: "string",
          description:
            "The circumstance or who helps; required.",
        },
        targetEnemyId: {
          type: "string",
          description:
            "damage only, by an NPC with no sheet in combat: the enemy struck, exact enemyId from GAME STATE. The server applies the total; no apply_damage after.",
        },
        reason: {
          type: "string",
          description: "Short private note on what this roll resolves.",
        },
        ...CHECK_KEY_PROPERTIES,
        against: {
          type: "string",
          enum: [...SAVE_AGAINST, NONE],
          description:
            "saving_throw only: what it resists (a condition, damage type, disease, dismount) or 'none'. Traits keyed to it apply (Brave, Fey Ancestry).",
        },
        magical: {
          type: "boolean",
          description: "saving_throw only: a spell or other magic (Gnome Cunning, Spell Resistance).",
        },
        casterType: {
          type: "string",
          enum: [...CREATURE_TYPES],
          description: "saving_throw against a spell: its caster's creature type (Holy Nimbus).",
        },
        tool: {
          type: "string",
          description:
            "ability_check with a tool only: its name as the sheet lists it (\"thieves' tools\"). Locks and traps take them. The server adds the proficiency bonus; never add it.",
        },
        useInspiration: {
          type: "boolean",
          description:
            "The player spends the character's Inspiration for advantage (refused with none held).",
        },
        luck: {
          type: "boolean",
          description:
            "Lucky: spend a luck point for an extra d20, the best kept; the server spends it.",
        },
        againstEnemyId: {
          type: "string",
          description:
            "A contest in a fight: the opposing enemy, exact enemyId from GAME STATE. The server rolls its check (Insight vs Deception, Perception vs Stealth); a tie changes nothing. Send no dc or difficulty.",
        },
        againstMonster: {
          type: "string",
          description:
            "Out of a fight: the opposing NPC or creature by name (a guard, a goblin). Rolled as for againstEnemyId.",
        },
        contestSkill: {
          type: "string",
          description:
            "The creature's contest skill ('athletics'), when not the usual pairing.",
        },
        petName: {
          type: "string",
          description: "A pet's own check; characterId is its owner.",
        },
      },
      required: ["kind"],
    },
  },
} as const;

// Gives the floor to specific characters: other players are blocked from
// acting until one of the named players responds (or the owner releases it).
// When to call it is said here as well as in the core rules: the model reads
// a tool's own words where it chooses the tool, and with the trigger only in
// the core rules a live table's spotlights fell to a third. It rides in the
// first sentence, the one a compact call keeps (src/lib/dm/tool-profiles.ts).
export const requestPlayerInputTool = {
  type: "function",
  function: {
    name: "request_player_input",
    description:
      "Give the floor to specific characters and pause for their response whenever your reply ends with an NPC speaking to them or a decision that is theirs, not the whole party's. Narrate first, then call it. Never answer for them instead.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        characterIds: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          description: "Exact characterIds from GAME STATE whose turn it is to respond.",
        },
        prompt: {
          type: "string",
          description: "Short statement of what you need from them.",
        },
      },
      required: ["characterIds"],
    },
  },
} as const;

// Location tools: the DM keeps a structured record of where the party is
// and how areas connect, feeding GAME STATE and the map renderer.

// A place's kind from a fixed list, so its sound, battle map, picture and
// light never depend on reading its name in some language.
const sceneProperty = {
  type: "string",
  enum: sceneIds(),
  description: "Place kind on arrival for sound, map, picture and light.",
} as const;

// What both location tools write about a place, worded once.
const layoutProperties = {
  layoutDescription: {
    type: "string",
    description:
      "Map rooms, exits and landmarks from above in 2-5 sentences.",
  },
  connections: {
    type: "array",
    items: { type: "string" },
    description: "Reachable place names.",
  },
  visionClear: {
    type: "boolean",
    description:
      "Can the party see enough to map it?",
  },
} as const;

export const movePartyTool = {
  type: "function",
  function: {
    name: "move_party",
    description:
      "Move the party on every arrival, including the opening scene.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        ...waypointProperty,
        name: { type: "string", description: "Short place name." },
        ...layoutProperties,
        scene: sceneProperty,
        partOf: {
          type: "string",
          description:
            "The bigger place this area is part of, by name (a dungeon for its room, a town for its square). The same name each time; omit for a place of its own.",
        },
        direction: {
          type: "string",
          enum: PLACE_DIRECTIONS,
          description: "Which way a new place lies from where the party set out, for the region map.",
        },
        distance: { type: "string", enum: PLACE_DISTANCES, description: "How far it lies from there." },
        characterIds: {
          type: "array",
          items: { type: "string" },
          description: "When only some go and the rest stay or wait: exact characterIds (GAME STATE) of who goes.",
        },
        aboard: {
          type: "boolean",
          description: "On a boat or cart: its deck comes too.",
        },
      },
      required: ["name", "visionClear"],
    },
  },
} as const;

// move_party without partOf, direction, distance (issue 548), characterIds
// and aboard, where there is no room to spare for them: the compact set
// before the table has any place (a direction reads from where the party set
// out, partOf files the next room of where they are, and a party that has
// not set out has not split; scripts/test-tool-profiles.mjs holds a 16K
// table's first scene to its size), and a fight's trimmed set (turn.ts
// dmTurnTools).
const firstMoveProperties = Object.fromEntries(
  Object.entries(movePartyTool.function.parameters.properties).filter(
    ([key]) => !["partOf", "direction", "distance", "characterIds", "aboard"].includes(key),
  ),
);
export const firstMovePartyTool = {
  ...movePartyTool,
  function: {
    ...movePartyTool.function,
    parameters: { ...movePartyTool.function.parameters, properties: firstMoveProperties },
  },
} as const;

// Lasting per-character milestones, saved to the character's profile.
export const recordEventTool = {
  type: "function",
  function: {
    name: "record_event",
    description:
      "Record a lasting milestone for a character: a feat achieved, bond formed, treasure gained, death, level up, or a major story beat (kind 'story'). Use sparingly, only for things worth remembering months later.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        characterId: { type: "string", description: "Exact characterId from GAME STATE." },
        kind: {
          type: "string",
          enum: ["achievement", "item", "relationship", "death", "level_up", "story"],
        },
        summary: { type: "string", description: "One sentence, past tense." },
      },
      required: ["characterId", "kind", "summary"],
    },
  },
} as const;

// Story pacing: the DM reports when play actually reached the [NOW] beat.
// This is what ends a chapter, so exploration and downtime never spend one.
export const completeBeatTool = {
  type: "function",
  function: {
    name: "complete_beat",
    description:
      "Report that the party just accomplished the [NOW] beat of the story arc; resting leaves it open. With waypoints still open, the server checks the act's record: a step that already happened counts. Once per reply.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        beat: {
          type: "integer",
          description:
            "The beat's number from GAME STATE. Omit for the current [NOW] beat, which is almost always the right one.",
        },
      },
      required: [],
    },
  },
} as const;

// One-way private notes to a subset of players. The DM sends; players read
// but can never reply, so there is no side conversation to track.
export const sendWhisperTool = {
  type: "function",
  function: {
    name: "send_whisper",
    description:
      "Send a private note that only the named characters' players can read.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        characterIds: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          description: "Exact characterIds from GAME STATE whose players may read the note.",
        },
        message: {
          type: "string",
          description: "The private note, addressed to those characters in second person. Up to 2,000 characters.",
        },
      },
      required: ["characterIds", "message"],
    },
  },
} as const;

export const recallStoryTool = {
  type: "function",
  function: {
    name: "recall_story",
    description:
      "Look up past chapters: a chapter number returns that chapter's summary, a query the verbatim scenes that match it, nearest first, and the chapters they come from.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        chapter: { type: "integer", description: "Chapter number from the story index." },
        query: { type: "string", description: "Search text when the chapter is unknown." },
      },
    },
  },
} as const;

export const updateLocationTool = {
  type: "function",
  function: {
    name: "update_location",
    description:
      "Update the current map as the party learns more.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        ...waypointProperty,
        ...layoutProperties,
        scene: sceneProperty,
      },
      required: ["layoutDescription", "visionClear"],
    },
  },
} as const;

// Builds the full message list for one DM turn: system + game state, then
// recent campaign history with player lines attributed by character name.
//
// History used to be trimmed against a flat 100k CHARACTER budget while every
// other block rode unbounded. It is now trimmed against the history share of
// a token budget derived from the campaign's context limit
// (src/lib/dm/context-budget.ts), and the result is recorded on
// state.contextTrace so the Context panel can show what the DM was actually
// sent and what got cut.
// What a turn's rules are made of: the DM's rules with this table's settings
// rules, and the fight's own while one runs.
type TurnRuleState = Pick<DmGameState, "campaign" | "sheets" | "relationships" | "ruleContext" | "encounter" | "setting" | "steadyRules">;

function turnRuleParts(state: TurnRuleState): { dmSystem: string; fightRules: string } {
  // The settings-only rules: what the table's owner set, which a player
  // cannot flip mid-session. Whose dice wait for their player is a player's
  // own choice and rides in the game state (buildGameStateBlock heldDice).
  const settingsRules: string[] = [];
  // A compact call carries the companion and relationship rules only when
  // they bear on the table now (a companion at the table, bonds on record,
  // the group opened); more_tools hands them over with their tools otherwise
  // (src/lib/dm/turn-tools.ts handleMoreTools).
  const compactRules = state.ruleContext ?? null;
  const mode = companionMode(state.campaign);
  if (mode !== "off" && (!compactRules || compactRules.groups.has("companions") || state.sheets.some((sheet) => sheet.isCompanion))) {
    settingsRules.push(companionRules(state.campaign, mode));
  }
  if (
    state.campaign.gameSettings.relationships !== "off" &&
    (!compactRules || compactRules.groups.has("relationships") || (state.relationships?.length ?? 0) > 0)
  ) {
    settingsRules.push(
      relationshipRules(state.campaign.gameSettings.romance !== "off", souredLeaving(state.campaign)),
      tableConscienceRules(state.campaign, state.sheets, state.steadyRules === true),
    );
  }
  const dmSystem = buildDmSystem(state.campaign, settingsRules, state.ruleContext ?? null, state.setting);
  const fightRules = state.encounter ? fightRulesText(state.campaign, state.ruleContext ?? null) : "";
  return { dmSystem, fightRules };
}

// A fight's own rules, for every turn while it lasts. A chat model reads them
// as a message of their own after the rules (stateAfterRules), and a turn
// whose fight began after its prompt was built reads them once at the end of
// its conversation (src/lib/dm/turn.ts).
export function fightRulesText(campaign: Campaign, ruleContext: RuleContext | null = null): string {
  return `${THIS_FIGHT_HEADING}\n${encounterRulesText(tracksAmmunition(campaign), ruleContext)}\n${fightNarrationRule(campaign.gameSettings?.narrationLength)}`;
}

// A turn's first message when its state rides after the rules
// (stateAfterRules), built the way buildDmMessages builds it: a server that
// caches the prompt's start keeps everything up to the next message from one
// turn to the next, and src/lib/dm/turn-warmup.ts sends it ahead when it
// changes. The same in and out of a fight: the fight's rules are the next
// message. Null when the rules have no turn heading to split at.
export function turnRulesMessage(state: Omit<TurnRuleState, "encounter">): string | null {
  const { dmSystem } = turnRuleParts({ ...state, encounter: null });
  const turnAt = dmSystem.indexOf(THIS_TURN_HEADING);
  return turnAt >= 0 ? dmSystem.slice(0, turnAt).trimEnd() : null;
}

export function buildDmMessages(
  state: DmGameState,
  history: CampaignMessage[],
): ChatMessage[] {
  // A companion who came back holds a new sheet: the lines from before they
  // left name the ids it held then (formerSheetIds), and read "Unknown" here.
  const sheetsById = new Map(state.sheets.flatMap((sheet) => [...(sheet.formerSheetIds ?? []).map((id) => [id, sheet] as const), [sheet.id, sheet] as const]));
  // A model reads the server's "[roll:<id>]" markers in its own past
  // narration as something to write: Qwen3.5 9B wrote "[roll:pc_attack]" in
  // place of the attack, and Qwen3.6-35B on the full rules answered "Roll for
  // a perception check" with a marker of its own and no request_roll (1 of 12
  // asks, scripts/smoke-local.mjs --scenario rollask). The marker holds only
  // an id, nothing the model can use, so no transcript carries it.
  // A passage stored before issue 900's fix may hold the card line the model
  // copied then: read back as the model's own words, it would be copied again.
  // So would a call it wrote out as argument lines before issue 1025's fix.
  const partyNames = state.sheets.map((sheet) => sheet.name);
  const dmText = (text: string) => {
    // Nor a passage that opens on a player's line label ("[Avery] ..."),
    // stored before the turn's tidy cut it (narration-tidy-logic.ts).
    const said = withoutLineLabels(withoutWrittenCalls(withoutServerLines(text)), partyNames);
    return said.replace(/\[roll:[0-9a-f-]{36}\]\s*/g, "");
  };

  // A halted turn's notice ("The GM ran into a problem: ...") is for the
  // table, not the story: a turn started over by Retry read it as a table
  // note and could narrate the server's trouble into the scene.
  const begun = history.some((message) => message.authorType === "system" && message.content === ADVENTURE_BEGINS_NOTE);
  // The prologue goes inside the note it was read after (adventureBeginsLine).
  const prologue = begun ? history.find(isPrologue) : undefined;
  const told = history.filter(
    (message) => message !== prologue && !(message.authorType === "system" && (haltedTurnPrefix(message.content) || isOocAnswer(message.content))),
  );
  // Whether the party's log already holds an open quest, for the opening
  // cue (campaign-types.ts openingSceneCue). Read only where the cue is.
  const logHoldsQuest =
    begun &&
    listQuests(state.campaign.id).some((quest) => quest.status === "active" && quest.visibility === "party");
  const rendered = told.map((message) => {
    const name = message.characterId
      ? sheetsById.get(message.characterId)?.name ?? "Unknown"
      : "Unknown";
    const inWorldAttempt = message.authorType === "player" && !cardAlone(message.intent) && !saidAloud(message.content) && !message.content.startsWith("(ooc)")
      ? separateQuestLogTail(message.content)?.action ?? message.content
      : message.content;
    const content =
      message.authorType === "dm"
        ? dmText(message.content)
        : message.authorType === "system"
          ? message.content.startsWith(LEAD_NOTE_PREFIX)
            ? `[Authoritative direction from the party lead; weave it into the story now] ${message.content.slice(LEAD_NOTE_PREFIX.length)}`
            : message.content.startsWith(OFFER_NOTE_PREFIX)
              ? `[An offer was settled by the player's own answer; authoritative, and never to be offered or asked again] ${message.content.slice(OFFER_NOTE_PREFIX.length)}`
              : message.content === ADVENTURE_BEGINS_NOTE
                ? adventureBeginsLine(prologue ? dmText(prologue.content) : "", logHoldsQuest)
                : `[Table note] ${message.content}`
          : saidAloud(message.content) || message.content.startsWith("(ooc)")
            ? `[${name}] ${message.content}`
            : `[${name} | attempt] ${inWorldAttempt}`;
    // A card from the Hand rides under the words as a structured line, so
    // the model reads which tool resolves it and with which ids rather than
    // parsing the sentence (src/lib/dm/intent-logic.ts).
    const card =
      message.authorType === "player" && message.intent
        ? `\n${describeIntent(message.intent, message.characterId, { resolved: (state.engineCardIds?.has(message.id) ?? false) || Boolean(message.cardResolvedAt), returned: Boolean(message.cardReturned) })}`
        : // A limited feature the player typed, which the engine spent
          // (typed-feature-logic.ts): said on this line alone, this turn alone.
          message.authorType === "player" && state.engineCardIds?.has(message.id)
          ? `\n[Their feature. ${ENGINE_RESOLVED}`
          : "";
    return { message, id: message.id, seq: message.seq, text: `${content}${card}`, gm: message.authorType === "dm" };
  });
  const uncovered = cutCoveredHistory(rendered, state.summaryCoveredSeq ?? null);

  const { dmSystem, fightRules } = turnRuleParts(state);
  const whisperRules = state.pendingPlayerWhispers?.length ? PLAYER_WHISPER_RULES : "";
  const playerText = history.findLast((message) => message.authorType === "player")?.content;
  const freshState = buildGameStateBlock(state, playerText);

  // The transcript takes its share of the window plus what the rules, the
  // game state and the director's note left of theirs, up to a ceiling
  // (context-budget.ts historyAllowanceTokens), and never more than those
  // blocks leave of the window: they are not dropped, so when they run past
  // their shares (a table whose heroes carry many feats, say) the history
  // gives way. The newest line is always kept, cut to fit when it alone is
  // over. Whatever this estimate misses, the whole request is fitted again
  // before every call (src/lib/dm/request-fit.ts).
  // What a named companion can cast, and what the party has on record about
  // a question put to one NPC (src/lib/dm/fact-question.ts): both said after
  // the transcript, beside the question they answer.
  const capability = state.encounter ? "" : [companionCapabilityCue(state.campaign, state.sheets, history), state.factCue ?? ""].filter(Boolean).join("\n\n");
  const roundLast = fightStateLast(state);
  const nowApart = nowLast(state);
  const onceTokens = estimateTokens(state.directorBlock ?? "") + estimateTokens(capability);
  const partsWith = (gameStateBlock: string) => [dmSystem, fightRules, whisperRules, gameStateBlock].filter(Boolean);
  // With the fight told last the transcript is kept from turn to turn, as
  // long as it begins on the same line: a transcript at its allowance lost
  // its oldest line every turn and was read again whole for it.
  const fittedBeside = (gameStateBlock: string): ReturnType<typeof fitHistory> => {
    const fixedTokens = estimateTokens(partsWith(gameStateBlock).join("\n\n")) + onceTokens;
    if (!(state.readAhead && (roundLast || nowApart))) {
      const historyAllowance = historyAllowanceTokens(state.contextLimitTokens, fixedTokens);
      return fitHistory(uncovered.kept, historyAllowance, roundLast ? { roomTokens: usableTokens(state.contextLimitTokens) - fixedTokens } : undefined);
    }
    // A narrator that is read ahead: the cut must fall where the prompt sent
    // ahead of this turn put it, and that prompt had neither the players'
    // new lines nor what only this turn says. So the cut is taken on the
    // lines up to the GM's last reply, and out of a fight what follows the
    // transcript counts as a fixed share of the window whatever it really
    // takes (in a fight the round, which a turn's end already knows but for
    // what the newest lines add). Only when what follows would not fit does
    // the turn drop a step more than the prompt sent ahead did.
    const said = nowApart ? splitAtNow(gameStateBlock) : null;
    const usable = usableTokens(state.contextLimitTokens);
    const before = said ? estimateTokens([dmSystem, fightRules, said.standing].filter(Boolean).join("\n\n")) : 0;
    const cutFixed = said ? before + AFTER_TRANSCRIPT_SHARE_TOKENS : fixedTokens;
    const fitFixed = said ? before + estimateTokens([whisperRules, said.now].filter(Boolean).join("\n\n")) + onceTokens : fixedTokens;
    return fitHistoryAhead(uncovered.kept, historyAllowanceTokens(state.contextLimitTokens, cutFixed), {
      cutTokens: usable - cutFixed,
      fitTokens: usable - fitFixed,
      settled: uncovered.kept.findLastIndex((entry) => entry.gm) + 1,
    });
  };
  const beginsAt = (cut: ReturnType<typeof fitHistory>) => `${cut.kept[0]?.id ?? ""} ${historyGapNote(cut.dropped, state.summaryCoveredSeq != null)}`;
  // The state as the narrator last read it, with what changed since told after
  // the transcript, as long as that is short and the transcript still begins
  // where it did (stateOnKept). Else the state is written afresh.
  const onKept = state.stateParts ? stateOnKept(state.stateParts, state.keptState) : null;
  const keptFit = onKept === null ? null : fittedBeside(onKept);
  const keeps = keptFit !== null && beginsAt(keptFit) === state.keptState?.state.transcriptFrom;
  const gameStateBlock = keeps && onKept !== null ? onKept : freshState;
  const fitted = keeps && keptFit ? keptFit : fittedBeside(freshState);
  const systemParts = partsWith(gameStateBlock);
  if (state.stateParts) {
    const { standing, moment: standingMoment, fight } = state.stateParts;
    state.stateRead = keeps ? state.keptState!.state : { standing, moment: standingMoment, fight, transcriptFrom: beginsAt(fitted) };
  }
  const keptText = new Map(fitted.kept.map((entry) => [entry.id, entry.text]));
  // Lines no summary covers that were left out: said at the head of the
  // transcript, ahead of the lines the per-call fit may drop, so the gap
  // reads as a gap and not as the summary's last scene running on.
  const gapNote = historyGapNote(fitted.dropped, state.summaryCoveredSeq != null);
  const historyMessages: ChatMessage[] = uncovered.kept
    .filter((entry) => keptText.has(entry.id))
    .map((entry) => ({
      role: entry.message.authorType === "dm" ? ("assistant" as const) : ("user" as const),
      content: keptText.get(entry.id) ?? entry.text,
    }));

  // Record what this prompt cost, block by block. Nothing here is dropped:
  // the rules and game-state blocks are load-bearing and the engine boundary
  // must never be evicted, so the trace exists to make the sizes visible
  // rather than to gate them. History is the one kind actually trimmed, and
  // its cut is reported above.
  // The tool definitions are part of every call's prompt, so they count in
  // both figures: the limit is the packing window with them added back, the
  // prompt is the messages with them added on.
  const toolTokens = state.toolTokens ?? 0;
  const safetyTokens = estimateTokens(renderSafetyBlock(normalizeSafety(state.campaign.gameSettings.safety)));
  // The storyteller's secrets: carved out of the game-state row into one
  // row of their own, tagged so the Context tab leaves it out, tokens and
  // all, for the lead (context-budget.ts traceForViewer).
  const secretStateTokens = state.storytellerBlock ? estimateTokens(state.storytellerBlock) : 0;
  state.contextTrace = {
    ...(state.arcTrace ? { arc: state.arcTrace } : {}),
    ...(state.loreTrace ? { lore: state.loreTrace } : {}),
    ...(state.rulesTrace && (state.rulesTrace.shown.length || state.rulesTrace.omitted.length) ? { houseRules: state.rulesTrace } : {}),
    // Where the transcript sits in the messages, so every later call of the
    // turn can be fitted again (src/lib/dm/request-fit.ts): the oldest lines
    // go first, and the turn's own calls and results from promptMessages on
    // are never dropped.
    shape: { historyStart: 1, historyEnd: 1 + historyMessages.length, promptMessages: 0 },
    limitTokens: state.windowTokens
      ? Math.max(0, state.windowTokens - responseReserveTokens(state.windowTokens))
      : usableTokens(state.contextLimitTokens) + toolTokens,
    promptTokens:
      estimateTokens(systemParts.join("\n\n")) +
      fitted.tokens +
      estimateTokens(gapNote) +
      estimateTokens(capability) +
      estimateTokens(state.directorBlock ?? "") +
      toolTokens,
    blocks: [
      // The table's lines stand at the head of the first system part; they
      // are costed on their own so the inspector shows what the limit costs.
      // Costed on its own and taken out of the first rules row, which holds
      // it, so the rows add up to the prompt instead of counting it twice.
      {
        id: "safety",
        kind: "safety" as BlockKind,
        tokens: safetyTokens,
        included: true,
        reason: "always included; ordered first so it is cached",
        position: 0,
      },
      ...systemParts.map((text, index) => {
        const last = index === systemParts.length - 1;
        const carved = last
          ? [state.skyLine, state.factionsBlock, state.questsBlock, state.shopsBlock, state.pinsBlock].reduce((sum, part) => sum + (part ? estimateTokens(part) : 0), 0) + secretStateTokens
          : index === 0
            ? safetyTokens
            : 0;
        return {
          id: last ? "game-state" : `rules-${index}`,
          kind: (last ? "state" : "rules") as BlockKind,
          tokens: Math.max(0, estimateTokens(text) - carved),
          included: true,
          reason: "always included",
          position: index + 1,
        };
      }),
      // The sections carved out of the state block, each with its own cost
      // and floor (src/lib/dm/context-budget.ts SECTION_FLOORS).
      ...(
        [
          ["sky", state.skyLine],
          ["factions", state.factionsBlock],
          ["quests", state.questsBlock],
          ["shop", state.shopsBlock],
        ] as Array<[BlockKind, string | undefined]>
      )
        .filter((entry): entry is [BlockKind, string] => Boolean(entry[1]))
        .map(([kind, text], index) => ({
          id: kind,
          kind,
          tokens: estimateTokens(text),
          included: true,
          reason: kind === "shop" ? "only while a shop is open here" : "inside the game state, under its own floor",
          position: systemParts.length + 1 + index,
        })),
      ...(secretStateTokens
        ? [
            {
              id: "storyteller",
              kind: "state" as BlockKind,
              tokens: secretStateTokens,
              included: true,
              reason: "the storyteller's secrets (who is open to advances, an NPC's act, a companion's plan to leave): shown only to whoever runs the story, never to a player or the party lead",
              position: systemParts.length + 6,
              secret: STORYTELLER_SECRET,
            },
          ]
        : []),
      // What the table pinned rides whole on every turn, at most PIN_TOKEN_CAP
      // (src/lib/dm/pin-logic.ts): shown on its own so a small window says
      // what it costs there.
      ...(state.pinsBlock
        ? [
            {
              id: "pins",
              kind: "state" as BlockKind,
              tokens: estimateTokens(state.pinsBlock),
              included: true,
              reason: "pinned memories: always kept, never dropped for room; unpin one to free it",
              position: systemParts.length + 5,
            },
          ]
        : []),
      {
        id: "history",
        kind: "history" as BlockKind,
        tokens: fitted.tokens + estimateTokens(gapNote),
        included: true,
        reason:
          uncovered.cut || fitted.dropped || fitted.clipped
            ? [
                `kept ${fitted.kept.length} of ${rendered.length} messages`,
                ...(uncovered.cut ? [`${uncovered.cut} covered by the summaries left out`] : []),
                ...(fitted.dropped ? [`${fitted.dropped} older dropped over the history budget`] : []),
                ...(fitted.clipped ? ["the newest cut to fit, both ends kept"] : []),
              ].join("; ")
            : `all ${fitted.kept.length} messages fit`,
        position: systemParts.length + 1,
      },
      ...(state.directorBlock
        ? [
            {
              id: "director",
              kind: "rules" as BlockKind,
              tokens: estimateTokens(state.directorBlock),
              included: true,
              reason: "one-turn steer armed by the lead",
              position: systemParts.length + 2,
            },
          ]
        : []),
      ...(toolTokens
        ? [
            {
              id: "tools",
              kind: "tools" as BlockKind,
              tokens: toolTokens,
              included: true,
              reason:
                "reserved for the larger of the turn's tool sets (a fight can start mid-turn); what each call actually sent is under Calls",
              position: systemParts.length + 3,
            },
          ]
        : []),
    ],
  };

  // The fight's rules hold for every turn of the fight, so they ride ahead of
  // the turn's state; but as a message of their own after the rules, not in
  // the system message (issue 1401). The tools and the rules are the start of
  // every request, and a narrator that keeps the prompt it read (a hosted
  // prompt cache, llama-server's prompt reuse) read all of it again when a
  // fight began or ended. Now the rules stay, and only what follows them is
  // read again, which the turn's state, the next message, changes every turn
  // anyway.
  const turnAt = state.stateAfterRules ? dmSystem.indexOf(THIS_TURN_HEADING) : -1;
  let rules = systemParts.join("\n\n");
  let fight = "";
  let table = "";
  if (turnAt >= 0) {
    rules = dmSystem.slice(0, turnAt).trimEnd();
    fight = fightRules;
    table = [dmSystem.slice(turnAt), whisperRules, gameStateBlock].filter(Boolean).join("\n\n");
  }
  let moment = "";
  // The fight as it stands this round, or out of one the few lines of right
  // now, told after the transcript (fightStateLast, nowLast).
  let round = "";
  const apart = Boolean(table && state.momentApart);
  if (apart) {
    // The cover's countdown and the private-message rules come and go with
    // the turn too, so they follow the moment instead of leading the state.
    // The moment's heading stays first: engine-boundary.ts unrolledFigure
    // knows the message by it.
    const split = splitAtMoment(gameStateBlock);
    table = [THIS_TURN_HEADING, split.standing].join("\n\n");
    const turnOnly = [dmSystem.slice(turnAt + THIS_TURN_HEADING.length).trim(), whisperRules];
    if (roundLast) {
      const inFight = splitAtRound(split.moment);
      moment = inFight.standing;
      round = [inFight.round, ...turnOnly].filter(Boolean).join("\n\n");
    } else if (nowApart) {
      const after = splitAtNow(split.moment);
      moment = after.standing;
      round = [after.now, ...turnOnly].filter(Boolean).join("\n\n");
    } else {
      moment = [split.moment, ...turnOnly].filter(Boolean).join("\n\n");
    }
  } else if (state.momentAfterHistory) {
    const split = splitAtMoment(table || rules);
    if (table) table = split.standing;
    else rules = split.standing;
    moment = split.moment;
  }
  // The replies that end on the same line every time, said to the model
  // with the moment, after the transcript (src/lib/dm/narration-tidy-logic.ts).
  const sameClosing = repeatedClosing(history.filter((message) => message.authorType === "dm").map((message) => message.content));
  // And a line someone keeps saying aloud, with the same note's place: an
  // out-of-character answer is no passage of the story.
  const saidAgain = repeatedSpeech(history.filter(isNarration).map((message) => message.content));
  // And a phrase the last three replies all told.
  const refrain = repeatedPhrase(history.filter(isNarration).map((message) => message.content), stopWordsFor(state.campaign.gameSettings?.tableLanguage ?? "english"));
  // And a player who had to declare the same thing again. Not in a fight,
  // where the same attack each round is the game.
  const again = state.encounter ? [] : declaredAgain(history, (id) => sheetsById.get(id)?.name);
  // And a habit that comes back in other words, when none of those had
  // anything to say. Not in a fight, whose rounds are told alike and whose
  // prompt has the rules to follow.
  const habit = state.encounter || sameClosing || saidAgain || refrain ? "" : habitNote(history.filter(isNarration).map((message) => message.content), state.campaign.gameSettings?.tableLanguage ?? "english", speakersHere(state), stopWordsFor(state.campaign.gameSettings?.tableLanguage ?? "english"));
  const variety = [
    sameClosing ? closingVarietyNote(sameClosing) : "",
    saidAgain ? speechVarietyNote(saidAgain) : "",
    refrain ? phraseVarietyNote(refrain) : "",
    habit,
    again.length ? declaredAgainNote(again) : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  // The moment's message, before the transcript or, asked for, after it.
  const momentBefore = apart && !state.momentAfterHistory ? moment : "";
  const momentAfter = momentBefore ? "" : moment;
  const historyStart = 1 + (fight ? 1 : 0) + (table ? 1 : 0) + (momentBefore ? 1 : 0) + (gapNote ? 1 : 0);
  // The lines the turn answers are the ones since the GM last spoke; the round
  // stands right before them, so they are still the last thing the model
  // reads. The next turn's prompt is the same up to here: the lines, the
  // GM's reply and the new round follow.
  const answersAt = historyMessages.findLastIndex((message) => message.role === "assistant") + 1;
  const answersNothing = answersAt === historyMessages.length;
  // A fight's round says the variety notes; out of one they keep their place
  // after the newest lines.
  const roundMessage: ChatMessage[] = round
    ? [{ role: "user", content: [round, roundLast ? variety : "", answersNothing ? MOMENT_INSTRUCTION : FIGHT_STATE_CUE].filter(Boolean).join("\n\n") }]
    : [];
  const messages: ChatMessage[] = [
    { role: "system", content: rules },
    ...(fight ? [{ role: "user" as const, content: fight }] : []),
    ...(table ? [{ role: "user" as const, content: table }] : []),
    ...(momentBefore ? [{ role: "user" as const, content: momentBefore }] : []),
    ...(gapNote ? [{ role: "user" as const, content: gapNote }] : []),
    ...(round ? [...historyMessages.slice(0, answersAt), ...roundMessage, ...historyMessages.slice(answersAt)] : historyMessages),
    // The state, then the instruction to take the turn, so the newest player
    // line is still what the model resolves (src/lib/prompt-boundary.ts).
    ...(momentAfter
      ? [{ role: "user" as const, content: [momentAfter, variety, capability, MOMENT_INSTRUCTION].filter(Boolean).join("\n\n") }]
      : // A fight's round has said the variety notes; what a companion can
        // cast and the records a question asks after still come last.
        (roundLast ? capability : variety || capability)
        ? [{ role: "user" as const, content: [roundLast ? "" : variety, capability].filter(Boolean).join("\n\n") }]
        : []),
    // Last, after the newest player line, so the model reads it closest to
    // the point of generation. Omitted entirely when nothing is armed.
    ...(state.directorBlock
      ? [{ role: "user" as const, content: state.directorBlock }]
      : []),
  ];
  // The per-call fit may drop transcript lines, never the round: the range it
  // drops from ends before it.
  state.contextTrace.shape = {
    historyStart,
    historyEnd: historyStart + (round ? answersAt : historyMessages.length),
    ...(round ? { answersEnd: historyStart + historyMessages.length + 1 } : {}),
    promptMessages: messages.length,
  };
  state.contextTrace.historyEvicted = fitted.dropped;
  return messages;
}
