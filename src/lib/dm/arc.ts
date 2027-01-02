import { GUESS_IS_NOT_EVENT } from "@/lib/dm/fact-logic";
import { doubleQuestProblems, growthProblems, movedPeopleProblems } from "@/lib/dm/act-ground-logic";
import { sameGoal } from "@/lib/dm/quest-goal-logic";
import { kinOfHeroes, withHeroFacts } from "@/lib/dm/hero-facts";
import { HOOK_RULE, hookProblems } from "@/lib/dm/hero-facts-check";
import { heroTold, type HeroFacts } from "@/lib/dm/hero-facts-logic";
import { kinLine, kinProblems } from "@/lib/dm/hero-kin-logic";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { campaignSeats, getCampaignById, latestSeq, setStoryArc } from "@/lib/db/campaigns";
import { getOpenChapter, listChapters, setChapterAct } from "@/lib/db/chapters";
import { slainFoeNames } from "@/lib/db/encounters";
import { awardActMilestone, partyLevelAfterAct } from "@/lib/dm/story-xp";
import { companyLine, settleCompany } from "@/lib/dm/company-at-close";
import { leaveActHoard } from "@/lib/dm/hoard";
import { listQuests, retireArcQuests } from "@/lib/db/quests";
import { hasHumanDm, narratorIsAi } from "@/lib/dm/viewer";
import { getLatestDmMessage, listMessagesInSeqRange, listRecentMessages } from "@/lib/db/messages";
import { listSheets } from "@/lib/db/sheets";
import { personaLine } from "@/lib/backgrounds/persona-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { backgroundWords, buildWords, callingWords, raceWords } from "@/lib/sheet-words";
import { presetFor, packWorldHints } from "@/lib/worlds/preset";
// The realm the party is in may carry its own world pack and look (issue 1352).
import { settingHere } from "@/lib/realms/realm-here";
import { nameRegisterHint } from "@/lib/genres";
import {
  type ActRecap,
  actRecapFor,
  activeBeatNumber,
  applyActDetail,
  applyArcDelta,
  applyArcUpgrade,
  applyReplot,
  partEnemyProblems,
  applySagaChain,
  arcRoom,
  plannedBossesAhead,
  completeBeat,
  concludeSaga,
  courseFromCheck,
  courseMayChange,
  questVillainFell,
  provenCourse,
  antagonistName,
  fallenBosses,
  parseCourseCheckJson,
  renderPlanForCourseCheck,
  renderPlanForReplot,
  parseReplotJson,
  parseOpeningActJson,
  parseSagaPlanJson,
  openingActProblems,
  renderSagaPlan,
  sagaPlanProblems,
  holdSpoilerThreads,
  lastSketchAct,
  sagaWithOpeningAct,
  applyArcEnrichment,
  applyArcExtension,
  arcExhausted,
  extractPreviousResolution,
  lengthProfile,
  needsEnrichment,
  needsSagaUpgrade,
  nextSketchAct,
  parseActDetailJson,
  parseArcDeltaJson,
  parseArcEnrichmentJson,
  parseArcExtensionJson,
  parseSagaJson,
  parseSagaUpgradeJson,
  renderArcForPrompt,
  sagaComplete,
  restSaga,
  storyRests,
  actTransition,
  parseActRecapJson,
  recordActRecap,
  romanNumeral,
  currentAct,
  sagaIndexOf,
  applyWaypointFill,
  needsWaypoints,
  parseWaypointFillJson,
  type ArcCourse,
  type ArcReplot,
  type CourseCheck,
  type LengthProfile,
  type ActSketch,
  type StoryArc,
  type Waypoint,
} from "@/lib/dm/arc-logic";
import { beatGated, lastBeat, lexicalMatch, markReady, openLeads, openWaypoints, tickWaypoints } from "@/lib/dm/waypoint-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import { settleRefreshClaims } from "@/lib/dm/beat-judge";
import { awaitingAnswer, passageLines, playersSpokeSince, playSince, toldBefore } from "@/lib/dm/story-evidence";
import { fallFact, greatestFight, recordBlock } from "@/lib/dm/recap-record-logic";
import { killsPutRight, stretchRecord, trueToRecord } from "@/lib/dm/recap-record";
import { actRecord, judgeWaypoints } from "@/lib/dm/waypoint-tick";
import { publishTitleCard } from "@/lib/dm/scene-state";
import { insertCampaignMessage } from "@/lib/db/messages";
import { publishEphemeral, publishPersisted, publishWithSeq } from "@/lib/events";
import { requestUtilityMessage } from "@/lib/dm/model";
import { trackUtilityCall } from "@/lib/dm/call-tracker";
import { isStageEnabled } from "@/lib/dm/stages";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { requestDmMessage, storyRouteKey } from "@/lib/dm/model";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { setDmStatus } from "@/lib/dm/status";
import { renderWorldArcsForPrompt } from "@/lib/dm/world-arc-logic";
import { sideBySide } from "@/lib/dm/side-by-side";
import { settleActEnd } from "@/lib/dm/story-settled";
import { ensureWorldArcs } from "@/lib/dm/world-arc";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { partyStoryOf, partyStoryPlannerBlock } from "@/lib/dm/party-story";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { pacingLine, tableTermsLines, TABLE_LIMITS_RULE } from "@/lib/dm/table-terms-logic";
import { PLAN_SCHEMAS, type PlanSchema } from "@/lib/dm/arc-schemas";
import { actPlanProblems, betterDraft, repairPlannedBeats, soundSteps, stepProblems, villainFactProblems, villainSignProblems, withActDanger, withoutKept, type PlanFacts } from "@/lib/dm/arc-plan-check";
import { keptPeople, type KeptPerson } from "@/lib/dm/plan-people-logic";
import { listNpcs } from "@/lib/db/npcs";
import { storySoFar, storySoFarBlock } from "@/lib/dm/arc-story";
import { CREATURE_TYPES } from "@/lib/bestiary/creature-type";
import { notePlanningDone, notePlanningFailed } from "@/lib/dm/arc-planning";
import { heroLine, sequelProblems, strangersProblems } from "@/lib/dm/arc-story-logic";
import type { SagaPlan } from "@/lib/dm/arc-logic";
import { listFactions } from "@/lib/db/factions";
import { getWorldDoc } from "@/lib/db/world-forge";
import { canonAdmits } from "@/lib/worldforge/canon";
import { refOf } from "@/lib/worldforge/model";
import {
  beatenProblems,
  nextPartBegun,
  partNow,
  partPlanProblems,
  partProfile,
  partsAhead,
  questAfterPart,
  renderMainQuest,
  renderVillain,
  settledPartRecord,
  villainFace,
  villainProblems,
  villainStep,
  withFace,
  type MainQuest,
  type Villain,
} from "@/lib/dm/main-quest-logic";
import { partBrief, plotMainQuest, reviseMainQuest, VILLAIN_RULE, VILLAIN_SHAPE } from "@/lib/dm/main-quest";
import { courseProof } from "@/lib/dm/course-proof";
import { mendCopiedLines } from "@/lib/dm/story-evidence-logic";
import { freshNamed, pitchStory } from "@/lib/dm/story-pitch";
import { isPrologue } from "@/lib/dm/ooc-question";
import { drawSeed, seedLines, wrinkleLine } from "@/lib/dm/story-seed-logic";

// Story-arc generation and upkeep. The arc is the DM's secret spine: a saga
// sized by the lead's campaign-length setting is generated once at campaign
// activation (for every campaign, whether or not AI story setup wrote the
// premise) and refreshed with a small clamped delta at each chapter close.
// The other passes hang off that same heartbeat: a v1 campaign gets its
// cast/event layers filled in once, a v2 campaign gets its saga tier once,
// a party that finished the current act gets the next sketch detailed into
// real beats, and a party that finished the whole saga gets a sequel saga
// instead of quietly losing its [NOW] marker. Each close also asks whether
// the plan ahead still fits: a table that overtook it gets the rest of the
// saga plotted again, and one that ended the central conflict early gets
// its sequel at that close, not after acts nobody will play. Every failure
// path is a silent no-op: the campaign falls back to dm_outline (or
// nothing) and generation retries at the next chapter close.

function worldContext(campaignId: string, heroFacts?: readonly HeroFacts[]): string {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return "";
  }
  const preset = presetFor(settingHere(campaign));
  const party = listSheets(campaignId)
    .map(
      (sheet) =>
        // With their pronouns: a plan called a hero "her" whose sheet says
        // he is a man, and the GM read the plan every turn.
        `- ${heroLine({ name: sheet.name, gender: sheet.gender ?? "" })}: level ${sheet.level} ${raceWords(sheet)} ${callingWords(sheet)}, background ${backgroundWords(sheet) || "unknown"}, ${sheet.spellcasting ? "casts spells" : "casts nothing at all"}${sheet.backstory ? `\n  backstory, exactly as it happened: ${heroTold(sheet.backstory, heroFacts)}` : ""}${sheet.hopes ? `\n  their player hopes the story holds: ${sheet.hopes}` : ""}`,
    )
    .join("\n");
  return [
    `Difficulty: ${campaign.difficulty}.`,
    party ? `Party:\n${party}` : "",
    kinLine(kinOfHeroes(campaignId)),
    campaign.theme ? `World/theme set by the table: ${campaign.theme}` : "",
    campaign.description ? `Premise: ${campaign.description}` : "",
    campaign.gameSettings.genre === "custom"
      ? campaign.gameSettings.customGenreText
      : `Genre: ${preset.name}. ${preset.dmFlavor} ${nameRegisterHint(preset.nameHints)}`,
    // The pack's factions and hooks give the saga real named powers to plan
    // against instead of inventing a pantheon the world does not have.
    packWorldHints(settingHere(campaign)),
    factionLine(campaignId),
    // The table's combat pace (issue #432) shapes how many beats are fights.
    pacingLine(campaign.gameSettings.combatPace),
  ]
    .filter(Boolean)
    .join("\n\n");
}

// The factions on record, so that a villain who is a group is one of them by
// name and never a second one beside it.
function factionLine(campaignId: string): string {
  const { entries } = getWorldDoc(campaignId);
  // One its author retired is history, never a villain to come; one the
  // party has not heard of may be, and is said to be so.
  const factions = listFactions(campaignId)
    .filter((faction) => faction.kind !== "deity" && canonAdmits(entries[refOf("faction", faction.id)]?.canon ?? "canon", "play"))
    .slice(0, 12);
  const said = factions.map((faction) => {
    const aside = [faction.hidden ? "the party has not heard of it" : "", faction.goal.slice(0, 120)].filter(Boolean).join("; ");
    return aside ? `${faction.name} (${aside})` : faction.name;
  });
  return said.length ? `Factions of this world, by their exact names: ${said.join("; ")}.` : "";
}

// The premise, world and pace the table set, for every pass after the first
// plan (issue 1321): those see the arc and the chapters, and the arc's own
// premise line is the planner's retelling of the table's.
function tableTermsContext(campaignId: string): string {
  const campaign = getCampaignById(campaignId);
  return campaign ? tableTermsLines(campaign) : "";
}

// What the server knows that a planner's beats are checked against
// (arc-plan-check.ts): whose heroes these are, who is dead or gone, and what
// the party already carries.
//
// `keeping`: the plan an act is being written for, and which act of it, so
// that whoever a later act or part ends on is brought on in none of its steps.
// The stored plan's next act where nothing is said; null for a whole plan
// whose opening act was checked already.
type Keeping = { plan: Parameters<typeof keptPeople>[0]; act: number };
function storedKeeping(arc: StoryArc | null | undefined): Keeping | null {
  return arc?.saga ? { plan: { sketches: arc.saga.sketches, finaleBoss: arc.saga.finaleBoss, villain: arc.villain, mainQuest: arc.mainQuest }, act: arcExhausted(arc) ? arc.acts + 1 : currentAct(arc) } : null;
}

function planFacts(campaignId: string, keeping?: Keeping | null): PlanFacts {
  const campaign = getCampaignById(campaignId);
  const kept = keeping === undefined ? storedKeeping(campaign?.storyArc) : keeping;
  const sheets = listSheets(campaignId);
  const people = listNpcs(campaignId);
  let slain: string[] = [];
  try {
    slain = slainFoeNames(campaignId, "");
  } catch {
    slain = [];
  }
  return {
    heroes: sheets.filter((sheet) => !sheet.isCompanion).map((sheet) => sheet.name),
    gone: [
      ...people.filter((npc) => npc.state.condition === "dead").flatMap((npc) => [npc.name, ...npc.aliases]),
      ...(campaign?.storyArc?.cast ?? []).filter((npc) => npc.status === "gone").map((npc) => npc.name),
      ...slain,
    ],
    held: sheets.flatMap((sheet) => sheet.equipment.map((item) => item.name)),
    company: people.filter((npc) => npc.state.withParty).flatMap((npc) => [npc.name, ...npc.aliases]),
    fights: campaign?.gameSettings.combatPace !== "rare",
    kept: kept ? keptPeople(kept.plan, kept.act, people.filter((npc) => npc.metAt).map((npc) => npc.name)) : [],
    language: campaign?.gameSettings.tableLanguage ?? "english",
  };
}

// Whether two quests are one, as this table's language says it.
function sameQuest(campaignId: string) {
  const language = getCampaignById(campaignId)?.gameSettings.tableLanguage ?? "english";
  return (a: { name: string; goal: string }, b: { name: string; goal: string }) => sameGoal(a, b, language);
}

// Whom a planner keeps for later, as the planner of an act is told it.
function keptLine(kept: readonly KeptPerson[] | undefined): string {
  return kept?.length ? `Kept for later: ${kept.map((one) => `${one.name} (${one.until})`).join(", ")}. None of them is met, spoken with or fought in the act you write, in any step, event or cast entry. The party may hear of them, or find what they did or left behind.` : "";
}

function recentChapterLines(campaignId: string): string {
  return listChapters(campaignId)
    .filter((chapter) => chapter.status === "closed")
    .slice(-6)
    .map(
      (chapter) =>
        `${chapter.index}. "${chapter.title}"${chapter.highlights[0] ? ` - ${chapter.highlights[0]}` : ""}`,
    )
    .join("\n");
}

// Party-composition planning lines: the table's shared party backstory when
// it wrote one, pets, and AI companions the saga should
// plan moments for. A beastmaster's wolf or a drakewarden's drake is a
// promise the story ought to keep, so saga-scale generation (initial,
// upgrade, and sequel passes) is told explicitly to plan around them. The
// per-chapter refresh skips this to stay cheap; classes, subclasses, and
// backstories already ride along in worldContext's party roster.
const PET_PLANNING: Record<string, string> = {
  familiar:
    "plan a moment where the familiar matters (a scouting reveal, a creature only it can approach, a threat to it)",
  beast_companion:
    "plan encounters with notable beasts and at least one moment that tests the bond with the companion",
  drake: "plan draconic creatures, lore, or foes that resonate with the drake bond",
  other: "plan a moment where this creature companion matters",
};

// Who a companion is, for the planner. One built as a character is who its
// persona says. One kept in a library with no persona, or made before issue
// 1234, holds a copy of its backstory in the personality column: the
// planner is told it is the backstory, since the opening of a life story
// labelled as personality read as who they are. A companion the GM wrote
// has only its brief.
function companionTold(sheet: CharacterSheet): string {
  const persona = personaLine(sheet.persona);
  if (persona) {
    return ` (personality: ${persona.slice(0, 120)})`;
  }
  if (!sheet.personality) {
    return "";
  }
  const copied = Boolean(sheet.libraryCharacterId) && sheet.personality === sheet.backstory;
  return ` (${copied ? "backstory" : "personality"}: ${sheet.personality.slice(0, 120)})`;
}

// The party as the planner reads it. Exported for its suite
// (scripts/test-companion-library.mjs).
export function partyCompositionContext(campaignId: string): string {
  const lines: string[] = [];
  for (const sheet of listSheets(campaignId)) {
    if (sheet.isCompanion) {
      lines.push(
        `- ${sheet.name} is an AI ${sheet.companionKind === "guest" ? "guest ally" : "party companion"}${companionTold(sheet)}: give them a personal stake somewhere in the saga.`,
      );
      continue;
    }
    const build = buildWords(sheet);
    for (const pet of sheet.pets ?? []) {
      lines.push(
        `- ${sheet.name} is a ${build} with a ${pet.kind.replace("_", " ")} ("${pet.name}", ${pet.form}): ${PET_PLANNING[pet.kind] ?? PET_PLANNING.other}.`,
      );
    }
  }
  // The table's own account of why the party is together rides with the
  // composition notes, so every saga-scale pass (initial, upgrade, act
  // detail, sequel) keeps it and the per-chapter refresh stays as cheap.
  const campaign = getCampaignById(campaignId);
  return [
    campaign ? partyStoryPlannerBlock(partyStoryOf(campaign)) : "",
    lines.length
      ? `Party composition notes; the plan must keep these promises (tie at least one boss, ally, or event to each line):\n${lines.join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

// Capability roster for the passes that write real beats. They see the arc
// and the chapters but never the sheets, and a planner told not to gate the
// story behind magic nobody has needs to know who is actually holding what.
// Deliberately coarse: spell lists change at every level, and the question a
// beat turns on is only whether ANYONE at this table can do the thing.
// Saga generation skips it because worldContext already carries the roster.
function partyCapabilityContext(campaignId: string): string {
  const lines = listSheets(campaignId).map(
    (sheet) =>
      `- ${heroLine({ name: sheet.name, gender: sheet.gender ?? "" })}: level ${sheet.level} ${buildWords(sheet)}${sheet.isCompanion ? " (AI companion)" : ""}, ${sheet.spellcasting ? "casts spells" : "casts nothing at all"}.`,
  );
  if (!lines.length) {
    return "";
  }
  return `Who is actually at this table; every beat you write must be reachable by these people:\n${lines.join("\n")}`;
}

// The planning-side half of the DM's "never gate the story behind a
// capability nobody has" rule. A beat whose only road runs through a
// dispelled ward is unplayable at a party with no caster, and the DM cannot
// rescue it at the table without abandoning the beat, so it must never be
// written in the first place. Nor may a beat's key lie past its own obstacle,
// or a beat gate a way the premise opens (issue 1320, the DM's rule's twin).
const SOLVABLE_RULE = `Every beat, sub-arc step, and event must be reachable by THIS party, so read the roster before you write one. Never make the only way forward a spell, proficiency, or item nobody has: nothing only a caster could undo at a table without one, nothing written in a tongue none of them reads. A key never lies past the obstacle it opens: no door that opens only for words written on the far side of it. Where the premise says how the way opens (a keeper who admits whoever asks), keep it so. Nobody and no notice sends the party to a place the plan has shut, unless getting in is the point of it. Build the obstacle around what these characters can actually do, or write in the ally, item, or second route that gets them through.`;

// The sub-arcs are the party's quest log (db/quests.ts syncArcQuests), and a
// premise that opened on a stated job ("find the time on the notice, have
// Tom confirm it, report to Eske") was planned around three threads of the
// planner's own, so the log never held the job the table wrote (issue
// 1318). Said only before the first scene: once play is under way the job
// may be done, and a plan written then would put it back on the log.
const OPENING_JOB_RULE = `The adventure has not begun yet. When the premise says where the party starts or names a job they are given there, the story opens exactly there on exactly that job: the FIRST of the subArcs is that job, its name and goal in the premise's own terms (the people, places and steps it names) and its beats the steps it lists, and act 1's first beat is the party taking it on. The other subArcs are threads beside it, never in its place.`;

const EVENT_SHAPE =
  '{"kind": "npc_encounter"|"ally"|"twist"|"betrayal"|"deadline"|"discovery"|"setpiece", "name": string, "detail": string, "trigger": string, "actHint": int|null}';

// Shared by every prompt that can propose events. Both rules exist because
// the model broke them in verification: it wrote "Beat 5 occurs" as a
// trigger, and it wrote a "twist" that merely restated the antagonist line
// the DM already has in front of it.
const EVENT_RULES = `Two rules for every event you write. trigger is something that HAPPENS IN THE STORY and that the GM can recognise at the table (where the party goes, what they take, tell or refuse, whom they cross); it may never be a beat, act, chapter, or turn number, and never the word "beat" followed by a number. A twist or betrayal must reveal something that is NOT already stated in the premise, the stakes, the antagonist line, or any beat; if the GM already knows it, it reveals nothing and is not a twist.`;

const BOSS_SHAPE = '{"name": string, "detail": string, "kind": string}';
// A boss's kind is one of the engine's creature types: the server makes the
// plan's foe as that kind of creature when the fight comes
// (planned-foes-logic.ts), so the saga's villain has a block of its own.
const BOSS_KIND_RULE = `A boss's kind is what sort of creature it is, exactly one of: ${CREATURE_TYPES.join(", ")}.`;

// Chapter pacing credits one beat per stretch of play (chapter-close.ts),
// so beats that are really one scene ("reach the village", then "speak to
// its elder") burn an act in a single evening. Every prompt that writes
// main beats carries this rule.
const BEAT_RULE = `Each beat is a turning point that takes a stretch of play to reach: a different place, confrontation, or discovery from the beat before it, never the next small step of the same scene (do not follow "reach the village" with "speak to its elder"; fold those into one beat). Leave room between beats for the travel, investigation, and trouble the GM improvises.`;

// A beat with its checklist (issue #31). The steps are what the chapter
// engine gates the beat on: the server ticks them from the DM's tool calls
// or its own check of play, and complete_beat is refused until all are
// done, so a beat can no longer land in the reply that reaches its place.
const BEAT_PLAN_SHAPE = `{"text": string, "waypoints": [{"kind": "place"|"npc"|"item"|"objective"|"fight"|"narrative", "text": string}]}`;
const WAYPOINT_RULE = `Each beat carries 2 to 4 waypoints: concrete steps the party must take before the beat can land, each one short line with a kind. place is a named location reached, npc a named person spoken with, item a named thing obtained, objective a quest objective completed, fight a named foe defeated, narrative anything else. Name places, people, items and foes exactly as the arc and cast name them, and make the steps different places or people from the beat before, so a beat takes a stretch of play to reach. A fight step is for a foe with the will and the means to hurt the party. They may still be talked down or slipped past, and the step counts either way. An act has at least one, unless the table's premise or pacing rules fights out. List a fight after the beat's places and people, and save the act's boss for its last beat, never its first. When someone in a beat knows what the party needs, hearing it from them is a narrative step. A step is one thing that either happened or did not, with no second fact and no comment behind it. No beat and no step is written as what one hero does, says or feels: say what the party reaches, finds or faces, and a person step names someone of the world, never a hero.`;

// The full saga JSON shape, shared by initial generation and sequel
// chaining (the chain adds one extra field in front).
// One act as a planner sketches it. `place` is asked for so that every act
// is somewhere of its own.
const ACT_SKETCH_FIELDS = `"title": string, "place": string, "milestone": string, "boss": ${BOSS_SHAPE}|null, "allies": string[], "hooks": string[]`;
const ACT_SKETCH_RULES = `place is where the act is set, a named place or region that no other act is set in; milestone is one sentence saying what the act accomplishes; boss names the major set-piece fight the act builds toward, with one sentence of detail, or is null when the act builds to something other than a fight (a deal, a truth told, a rescue, a contest won). ${BOSS_KIND_RULE} allies is 0 to 2 planned companion or temporary-ally encounters for the act; hooks is 0 to 2 ways the act touches a specific party member's abilities, pets, or backstory. ${HOOK_RULE}: it ties somebody or something of the act to what they did, and a hero's kin is nobody else's.`;

// The act's treasure is found somewhere (ActSketch.treasure); what is in it is
// the server's (hoard.ts).
const TREASURE_RULE = `treasure: where the act's treasure lies, in one short phrase: what holds it, and the place of one of the act's later beats where it stands, never the first beat's. Do not say what is in it: the server decides that.`;

// The saga's plan: its acts as sketches, and no beats. Act 1's beats are a
// second reply (OPENING_ACT_SYSTEM below), written from this plan. Asked
// for both in one reply, with the acts in one list and "act 1 beats" in
// another beside it, the default local model wrote one beat per ACT: the
// whole saga inside act 1, the villain's fall its last beat, which is the
// saga a table then finished in an evening. Two replies are also half the
// JSON each, and a small model drops less of it.
// How a cast member stands to the party at their first meeting (arc-logic.ts
// plannedAttitude): the plan says it, so no reaction roll makes the
// antagonist a friend.
const STANCE_SHAPE = `"stance": "ally"|"neutral"|"enemy"`;
const STANCE_RULE = `stance is how they stand to the party when they first meet: ally, neutral or enemy.`;

// `against`: who the plan is against. A story's own villain is written out,
// with their plan; one part of a main quest has the quest's villain already
// and names the part's enemy in a line.
const sagaShape = (against: string) => `{"title": string, "premise": string, "stakes": string, ${against}, "actPlan": [{${ACT_SKETCH_FIELDS}}], "finale": string, "finaleBoss": ${BOSS_SHAPE}|null, "cast": [{"name": string, "role": string, "agenda": string, ${STANCE_SHAPE}}], "subArcs": [{"name": string, "goal": string, "hook": string, "beats": string[]}]}`;
const SAGA_SHAPE = sagaShape(`"villain": ${VILLAIN_SHAPE}|null`);
const PART_PLAN_SHAPE = sagaShape(`"antagonist": string`);

// Acts are announced to the players on title cards (issue #31), so every
// act carries a name that is safe to show them, separate from the
// milestone that states the plan.
const ACT_TITLE_RULE = `title is a short, evocative, spoiler-free name for the act, two to five words, fit to show the players on a title card; never a plan, a reveal, or a villain's name.`;

// One table's four acts were four stages of a single errand, with its
// villain waiting at the end of the first: the party finished the whole
// "campaign" in act 1. Every prompt that sketches acts carries this rule,
// and sagaPlanProblems (arc-logic.ts) checks the marks it can see.
const ACT_SHAPE_RULE = `Each act is an adventure of its own, with its own place, its own problem and its own climax (its boss, when it has one), and it ends on a turn that makes the next act a new situation. The acts are never the next stages of one errand (not "find the lair", "enter the lair", "reach its heart", "kill its master": that whole errand is ONE act). The antagonist and the final boss stay beyond the party's reach until the last act: every earlier boss is someone or something else (a lieutenant, a rival, a creature, a traitor), no two acts share a boss, and winning an early act costs the antagonist something without ending the danger.`;

const PART_ENEMY_RULE = `antagonist: who this part is against, their name first and then what they want: the enemy the part ends on.`;

// `length`: what the campaign's own length asks of an act (arc-logic.ts
// lengthProfile), said wherever an act's beats are written.
const actSizeRule = (length: LengthProfile) =>
  `${length.minBeats} to ${length.maxBeats} ordered beats`;

// An act that was all destination was over in nine replies: reaching the place
// was one line, and the search, the road and the people on it were nowhere in
// the plan for the GM to play.
const ACT_BODY_RULE = `An act is several scenes long before its climax: getting there is part of it (the road and what waits on it), and so is finding out (someone who has to be won over, a place that has to be searched, a trail that turns out false), and one of its beats makes something worse or takes something from the party. No beat is there only to fill time: each changes what the party knows, has, or stands to lose.`;

const fightsRule = (length: LengthProfile) =>
  length.minFights > 1 ? ` At least ${length.minFights} beats of the act have a fight step, against different foes, unless the table's premise or pacing asks for fewer fights. They are not all alike: one the party should win at little cost, and one hard enough to hurt them. A danger the party talked its way past in an act before is still in the world, and may show itself again another way.` : "";

function sagaFieldRules(profile: LengthProfile, against = VILLAIN_RULE): string {
  return `title: a name for the whole saga.
${against}
actPlan: ${profile.actsText} acts, ordered, escalating to the finale. Each entry is a SKETCH of one act: ${ACT_TITLE_RULE} ${ACT_SKETCH_RULES} The acts stay sketches on purpose; each is written into beats when the party reaches it, so keep them broad enough to survive whatever the table does first. ${ACT_SHAPE_RULE}
finaleBoss: the last act's boss is the saga's final boss; repeat them here, or null when the last act has no boss.
cast: 2 to 4 recurring NPCs the campaign returns to, each with a concrete name, a role that gives their trade and one particular thing they do, carry or say, and something they personally want as their agenda. The villain may be one of them. ${STANCE_RULE}
subArcs: ${profile.subArcsText} opening quest- or dungeon-scale threads; name and goal are player-safe and may appear in a quest log, hook is a GM-only secret tying the quest to the main story, beats are 2 to 4 expected steps.`;
}

// Act 1, written from the saga's plan (see SAGA_SHAPE). The saga's planned
// moments come with it, since they hang on act 1's people and places.
const openingActSystem = (length: LengthProfile) => `You are writing the opening act of the secret story saga an AI Game Master will steer a long D&D 5e campaign by. The saga is already plotted and you are given its plan. Write act 1 ONLY.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"beats": [${BEAT_PLAN_SHAPE}], "treasure": string, "events": [${EVENT_SHAPE}]}

beats: ${actSizeRule(length)} for act 1, one short sentence each as text, ALL of them inside act 1: they happen in and around act 1's place, build to act 1's own milestone, and the last one is act 1's climax: the fight with act 1's own boss, or, when act 1 has no boss, the turning point that settles its milestone. They are NOT a summary of the saga: nothing of the later acts appears in them (not their places, not their bosses), and no beat confronts the antagonist, fights the final boss, or settles the stakes. One of them carries a sign of who is behind the story, by name: a servant, a mark, a victim, a rumor. ${BEAT_RULE} ${ACT_BODY_RULE} ${WAYPOINT_RULE}${fightsRule(length)} Never number them yourself.
${TREASURE_RULE}
events: 4 to 6 planned special moments, most of them placed in the first two acts (actHint); later acts get their events when they are detailed. Use the kinds: a recurring NPC turning up (npc_encounter), a temporary ally or companion joining the party (ally), a revelation that reframes what came before (twist), someone the party trusted turning on them (betrayal), a clock that forces a choice (deadline), a find that opens a new road (discovery), or a memorable staged scene (setpiece). actHint is a soft placement only.

${EVENT_RULES}

${SOLVABLE_RULE}

${TABLE_LIMITS_RULE}

Name people and places exactly as the plan names them, carry any twists a premise or outline you are given already names into events, and keep every promise in the party composition notes when they are given. Every string under 200 characters. Players never see any of this.`;

// No example names in here, nor in any rule above: a planner copies them. The
// ones that stood here and in ACT_TITLE_RULE were in 15, 15 and 8 of 88
// captured plans, at tables that had asked for none of them.
const SAGA_STYLE_RULES = `Name concrete people, factions, and places instead of roles, and stay consistent with any premise or outline you are given. What is particular in it (a trade, a habit, an object, a reason, a place's one strange thing) goes into the plan as it is, and is never flattened into a type. Hook at least one boss or cast member to each party member's own background, abilities, or backstory, and keep every promise in the party composition notes when they are given. Every string under 200 characters. Players never see any of this.`;

function sagaGenerateSystem(profile: LengthProfile): string {
  return `You plot the secret story saga an AI Game Master will steer a long D&D 5e campaign by. It is a loose guideline of people and events to keep the story moving, not a script: the table will wander, and the GM must be able to improvise around it.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: ${SAGA_SHAPE}

${sagaFieldRules(profile)}

${SOLVABLE_RULE}

${TABLE_LIMITS_RULE}

${SAGA_STYLE_RULES}`;
}

// A planned or refreshed arc brings its sub-arcs' quests with it; the quest
// log and the table's glance refetch when they changed (issue 581).
// `base`: the arc the job read before it awaited the model, so the table's
// edits made meanwhile survive (db/campaigns.ts setStoryArc).
function storeArc(campaignId: string, arc: StoryArc, base: StoryArc | null = null): boolean {
  // A plan with a beat to play: whatever failed before is over.
  if (!arcExhausted(arc)) {
    notePlanningDone(campaignId);
  }
  const changed = setStoryArc(campaignId, arc, base);
  if (changed) {
    publishEphemeral(campaignId, "quests_updated", { at: Date.now() });
  }
  return changed;
}

// A saga from its plan's reply: the plan is checked for shape and plotted
// once more when something is wrong with it (arc-logic.ts
// sagaPlanProblems), then act 1 is written from it as a reply of its own
// and checked the same way (openingActProblems). A second try is kept only
// when it is better, so a model that cannot fix a thing costs one call and
// never the saga. A reply that could not be read at all, the plan's or act
// 1's, is asked for once more, since a plan without beats is no arc.
// `planRaw` is the plan reply as the model wrote it; the returned raw is
// the plan that was kept. `opening` says what act 1 opens on, for a sequel.
// `schema`: the plan reply's shape, a saga's or a sequel's.
type PlanAsk = {
  opening?: string;
  schema?: PlanSchema;
  // What else is wrong with a plan, read against the story so far: a
  // regenerated plan that knows nobody the table has met, a sequel that
  // undoes its saga's ending (arc-story-logic.ts).
  against?: (plan: SagaPlan) => string[];
  // The plan is one part of this quest (main-quest-logic.ts), whose villain
  // is not the part's to name.
  quest?: { quest: MainQuest; villain: Villain };
};

async function sagaFromPlan(
  campaignId: string,
  planSystem: string,
  context: string,
  profile: LengthProfile,
  planRaw: string,
  { opening = "", schema = PLAN_SCHEMAS.saga, against = () => [], quest: part }: PlanAsk = {},
): Promise<{ arc: StoryArc; raw: string } | null> {
  const parse = (reply: string) => parseSagaPlanJson(reply, profile, part ? (record) => settledPartRecord(record, part.quest, part.villain) : undefined);
  // A part carries the quest it belongs to, and the villain behind it.
  const placed = (arc: StoryArc): StoryArc => (part ? { ...arc, villain: part.villain, mainQuest: part.quest } : arc);
  let raw = planRaw;
  let plan = parse(raw);
  if (!plan) {
    // A model that ignored the plan's shape and answered with a whole arc,
    // beats and all (nested acts, a flat list of beats), still yields a
    // working arc, as it always has.
    const whole = parseSagaJson(raw, profile);
    if (whole) {
      return { arc: placed(whole), raw };
    }
    // A plan that cannot be read at all (cut short, or prose) is asked for
    // once more before the campaign goes without a spine until its first
    // chapter closes.
    if (process.env.DM_DEBUG) {
      console.log("[dm-debug] saga plan: unreadable reply, asking once more:", raw.slice(0, 200));
    }
    const again = await arcModelCall(campaignId, planSystem, `${context}\n\n${UNREADABLE_NOTE}`, "saga plan retry", schema);
    if (again === null) {
      return null;
    }
    plan = parse(again);
    if (!plan) {
      const wholeAgain = parseSagaJson(again, profile);
      return wholeAgain ? { arc: placed(wholeAgain), raw: again } : null;
    }
    raw = again;
  }
  const problemsOf = (written: SagaPlan) => [
    ...sagaPlanProblems(written, profile.minActs),
    ...(part ? partPlanProblems(written, part.quest, part.villain) : villainProblems(written.villain, written)),
    ...villainFactProblems([written.villain?.name, written.villain?.face, antagonistName(written.antagonist), written.finaleBoss?.name, ...written.sketches.map((sketch) => sketch.boss?.name)], planFacts(campaignId)),
    ...heroProblems(campaignId, written.sketches, JSON.stringify(written.record)),
    ...against(written),
  ];
  const planProblems = problemsOf(plan);
  if (planProblems.length) {
    if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] saga plan: plotting again (${planProblems.join(" | ")})`);
    }
    const again = await arcModelCall(campaignId, planSystem, `${context}\n\n${problemFeedback(planProblems, "plan")}`, "saga replan", schema);
    const second = again === null ? null : parse(again);
    if (again !== null && second && betterDraft(problemsOf(second), planProblems)) {
      plan = second;
      raw = again;
    }
  }
  const kept = plan;
  if (kept.villain) {
    kept.villain = withFace(kept.villain, kept.finaleBoss);
    kept.record = { ...kept.record, villain: kept.villain };
  }
  const villain = part?.villain ?? kept.villain;
  const facts = planFacts(campaignId, { plan: { sketches: kept.sketches, finaleBoss: kept.finaleBoss, villain, mainQuest: part?.quest }, act: 1 });
  // A part's own enemy is in every act of it: only a sign of the villain
  // behind the whole quest shows the table who that is.
  const behind = villain ? [villain.name, villain.face] : [antagonistName(kept.antagonist)];
  const act = await askPlanner(campaignId, {
    system: openingActSystem(profile),
    user: [context, `The saga's plan:\n${renderSagaPlan(kept)}`, keptLine(facts.kept), opening].filter(Boolean).join("\n\n"),
    label: "opening act",
    what: "act",
    schema: PLAN_SCHEMAS.openingAct,
    parse: parseOpeningActJson,
    problems: (written) => [
      ...openingActProblems(kept, written.beats),
      ...actPlanProblems(written.beats, facts, { ...profile, events: written.events, act: 1 }),
      ...villainSignProblems(behind, written, facts.language),
    ],
  });
  if (!act) {
    return null;
  }
  // What the second ask did not put right is put right here: a step nothing
  // can tick is no step of the plan.
  const arc = sagaWithOpeningAct(kept, act.plan, profile);
  return arc ? { arc: withActDanger(withoutKept(repairPlannedBeats(placed(arc), facts), facts, 1), facts, 1, profile.minFights), raw } : null;
}

// Runs on the campaign's DM queue at activation (after runStorySetup, so a
// freshly invented premise/outline is already in place) and from the lead's
// regenerate action.
export async function generateStoryArc(
  campaignId: string,
  opts?: { force?: boolean },
) {
  try {
    const campaign = getCampaignById(campaignId);
    if (!campaign || (campaign.storyArc && !opts?.force)) {
      return;
    }
    // A person is telling this story, so the secret spine is theirs to write.
    // The arc table stays (the DM authors and edits it from the arc panel);
    // what goes is the planner running by itself. `force` is the DM standing
    // at the panel asking for a plan, which is a different thing entirely.
    if (!narratorIsAi(campaign.gameSettings.dmMode) && !opts?.force) {
      return;
    }
    setDmStatus(campaignId, "plotting_arc");
    const length = lengthProfile(campaign.gameSettings.campaignLength);
    // A plan asked for once play has begun (the lead's regenerate, or a
    // campaign whose first plan failed) is written from what was told, not
    // from the premise alone: the regenerated plan of a full campaign gave
    // the ferryman of the opening scene a new name and a daughter for his
    // niece, and gated its first beat on them (2026-12-26).
    const played = Boolean(getLatestDmMessage(campaignId));
    const story = played ? storySoFar(campaignId) : null;
    // The long backstories as facts, written once: a plan made again for the
    // same heroes reads the ones it has.
    const heroFacts = await withHeroFacts(askPlanner, campaignId, campaign.storyArc?.heroFacts);
    const world = [worldContext(campaignId, heroFacts), partyCompositionContext(campaignId)].filter(Boolean).join("\n\n");
    // A campaign nobody has written an outline for gets its story chosen
    // first (setup.ts does the same before it writes one).
    const pitch = played || campaign.dmOutline ? null : await pitchStory(campaignId, world);
    const prologue = played ? "" : (listRecentMessages(campaignId, 20).find(isPrologue)?.content ?? "");
    const given = [
      world,
      prologue ? `What the players were read before the first scene. It is true and they know it, so nothing in the plan contradicts it:\n${prologue}` : "",
      pitch ? `The story this campaign tells, already settled; plan this one, with its people, its reasons and its turn:\n${pitch}` : "",
      campaign.dmOutline
        ? `The GM's existing secret outline; keep the arc consistent with it${story ? ", and where it differs from the story so far, the story so far is what happened" : ""}:\n${campaign.dmOutline}`
        : "",
      campaign.description && !played ? OPENING_JOB_RULE : "",
      story ? storySoFarBlock(campaignId, story) : "",
      story ? "The adventure is already under way: act 1 goes on from where the story stands now, with the people already met." : "",
    ]
      .filter(Boolean)
      .join("\n\n");

    const strangers = (planText: string) => (story ? strangersProblems(planText, story.people) : []);
    // An epic campaign is one main quest of several sagas: its outline first,
    // then its first part. Without an outline it is one long saga.
    const outline =
      campaign.gameSettings.campaignLength === "epic"
        ? await plotMainQuest(askPlanner, campaignId, { context: given, level: partyLevel(campaignId), against: (written) => [...questFactProblems(campaignId, written), ...strangers(JSON.stringify(written))] })
        : null;
    const part = outline ? partNow(outline.quest) : null;
    const profile = part ? partProfile(length, part.acts) : length;
    const system = part ? partSystem(profile) : sagaGenerateSystem(profile);
    const schema = part ? PLAN_SCHEMAS.part : PLAN_SCHEMAS.saga;
    const context = outline ? [given, `The quest's premise: ${outline.premise}`, partBrief(outline.quest, outline.villain)].join("\n\n") : given;

    const { message, error } = await requestDmMessage(
      campaign.settings,
      [
        { role: "system", content: withLanguage(system, campaign.gameSettings.tableLanguage) },
        { role: "user", content: context },
      ],
      { meta: { task: "arc_generate" }, timeoutMs: arcTextTimeoutMs(), ...(planSchemaFor(campaign.settings) ? { jsonSchema: schema } : {}) },
    );
    if (error) {
      const payload = (await error
        .clone()
        .json()
        .catch(() => null)) as { error?: string } | null;
      console.warn(`[arc] campaign ${campaignId}: the story arc was not planned; the model call failed (${error.status}): ${payload?.error ?? "no detail"}`);
      // The lead is told, not only the log (a campaign began with no arc
      // and nobody at the table knew). A stopped job is the lead's own doing.
      if (error.status !== 499) {
        notePlanningFailed(campaignId, "saga", "unreachable");
      }
      return;
    }
    const raw = typeof message?.content === "string" ? freshNamed(campaignId, message.content, context) : "";
    const plotted = await sagaFromPlan(campaignId, system, context, profile, raw, {
      schema,
      against: (plan) => strangers(JSON.stringify(plan.record)),
      ...(outline ? { quest: outline } : {}),
    });
    if (!plotted) {
      console.warn(`[arc] campaign ${campaignId}: the story arc was not planned; the model's reply was not a readable plan`);
      notePlanningFailed(campaignId, "saga", failedBecause(campaignId));
      if (process.env.DM_DEBUG) {
        console.log("[dm-debug] arc generation: unparseable reply:", raw.slice(0, 500));
      }
      return;
    }
    // Threads that name what the plan is keeping stay off the party's log
    // until the story says it (arc-logic.ts holdSpoilerThreads). A reply in
    // the older whole-arc shape never went through the opening act's checks,
    // so its steps are read here.
    const arc = { ...repairPlannedBeats(holdSpoilerThreads(plotted.arc, [campaign.title, campaign.description, campaign.theme].join("\n")), planFacts(campaignId, null)), ...(heroFacts?.length ? { heroFacts: [...heroFacts] } : {}) };
    // A regenerated arc numbers its threads from the start again.
    const retired = retireArcQuests(campaignId);
    if (!storeArc(campaignId, arc) && retired) {
      publishEphemeral(campaignId, "quests_updated", { at: Date.now() });
    }
    // The off-screen clocks orbit the fresh arc; a failure here simply
    // retries at the next chapter close (ensureWorldArcs is self-healing).
    const withWorld = await ensureWorldArcs(campaignId, arc);
    if (withWorld !== arc) {
      storeArc(campaignId, withWorld, arc);
    }
  } catch (error) {
    // Always logged: a plan that silently never arrived is what an operator
    // reading the server log needs to see (issue #383).
    console.error(`[arc] campaign ${campaignId}: the story arc could not be planned`, error);
  } finally {
    setDmStatus(campaignId, "idle");
  }
}

// complete_beat: the DM reports that the story actually reached the [NOW]
// beat. Marks it done, advances the marker, and tells the caller so the
// turn can close the chapter. One beat per turn: the cap stops a confused
// model from burning the whole arc in a single reply, and out-of-order
// numbers are refused with the real active beat so it can correct itself.
export function handleCompleteBeat(
  campaignId: string,
  rawArguments: string,
  alreadyCompleted: boolean,
  options: { believed?: boolean } = {},
): { result: ToolResult; completed: boolean; gated: boolean } {
  const campaign = getCampaignById(campaignId);
  if (!campaign?.storyArc) {
    return { result: { error: "This campaign has no story arc yet.", retry: true }, completed: false, gated: false };
  }
  if (alreadyCompleted) {
    return {
      result: { error: "A beat was already completed this turn; let the story breathe.", retry: true },
      completed: false,
      gated: false,
    };
  }
  let args: { beat?: unknown };
  try {
    args = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return { result: badArguments("Invalid arguments: complete_beat needs a beat.", error, rawArguments), completed: false, gated: false };
  }
  const arc = campaign.storyArc;
  const active = activeBeatNumber(arc);
  // A missing or unparseable number means the current beat, which is what
  // the model means the overwhelming majority of the time.
  const requested = Number(args.beat);
  const beatNumber = Number.isInteger(requested) && requested >= 1 ? requested : active;
  if (beatNumber === null) {
    return {
      result: { error: "Every beat of the arc is already finished.", retry: true },
      completed: false,
      gated: false,
    };
  }
  // The checklist is the gate (issue #31): a beat whose steps are still
  // open is not done, so a chapter cannot close on the party's arrival. The
  // answer names what the act's record does not show and never says to go
  // back for it: told "steer the party through them first" about a journal
  // found two chapters earlier, a GM invented a second journal on the same
  // desk (arc run of 2026-12-26). claimBeat below checks the record first.
  const target = arc.beats[beatNumber - 1];
  if (target && beatGated(target)) {
    return {
      result: {
        error: `Beat ${beatNumber} is not done yet. The record of this act does not show: ${openWaypoints(target)
          .map((waypoint) => waypoint.text)
          .join("; ")}. A step ticks when it happens, from the call that does it (move_party, set_npc, grant_item, tick_objective, end_encounter) or from the server's reading of play, and the beat then completes by itself. If the party stands at a place a step names, record it: move_party with that place's name, or with waypoint set to the step's number. Something planned, offered or seen from afar has not happened. Play on from where the story stands: never send the party back to replay a scene they have already played.`,
        retry: true,
        openWaypoints: openWaypoints(target).map((waypoint) => waypoint.text),
      },
      completed: false,
      gated: true,
    };
  }
  // The saga's last beat is the players' to end: it closes once they have
  // posted after everything in it was told and nothing is still being asked
  // of them (waypoint-tick.ts closeBeatsTickedOut). A person's own word ends
  // it at once.
  if (target && !options.believed && lastBeat(arc) === beatNumber) {
    if (target.readyAt === undefined || !playersSpokeSince(campaignId, target.readyAt) || awaitingAnswer(campaign)) {
      setStoryArc(campaignId, markReady(arc, beatNumber, latestSeq(campaignId)), arc);
      return {
        result: {
          ok: true,
          note: `Noted. Beat ${beatNumber} is the saga's last, so it closes by itself once the players have answered this scene. Leave them the last word in this reply: ask, or stop where they can act, and do not say the story is over.`,
        },
        completed: false,
        gated: false,
      };
    }
  }
  const advanced = completeBeat(arc, beatNumber);
  if (!advanced) {
    return {
      result: {
        error: `Beat ${beatNumber} is not an open beat.`,
        retry: true,
        ...(active === null ? {} : { activeBeat: active }),
      },
      completed: false,
      gated: false,
    };
  }
  setStoryArc(campaignId, advanced.arc);
  const nextActive = activeBeatNumber(advanced.arc);
  return {
    result: {
      ok: true,
      completedBeat: beatNumber,
      ...(nextActive === null
        ? {
            note: nextSketchAct(advanced.arc)
              ? "That act is complete; the next act will be planned at the chapter break. Play a breather or transition scene until then."
              : partsAhead(advanced.arc).length
                ? "This part of the main quest is won; the next part will be planned at the chapter break. Play its aftermath until then: what was won, who thanks them, time to rest. The villain is still at large."
                : "That was the saga's last beat. Play the homecoming and open no new hook: nothing new is planned unless the party lead asks for it.",
          }
        : { nextBeat: advanced.arc.beats[nextActive - 1].text }),
    },
    completed: true,
    gated: Boolean(target?.waypoints?.length),
  };
}

// The claims the record has already answered: a beat, the steps it had open
// and the last line of play at the time. The same claim made again before
// anything new was said gets the same answer without a second call.
declare global {
  var __odmBeatClaims: Map<string, string> | undefined;
}
const judgedClaims = (globalThis.__odmBeatClaims ??= new Map<string, string>());

// complete_beat as the turn and the console reach it. A claim on a beat whose
// steps are still open says "this already happened", and it is believed when
// the record bears it out: the judge reads the whole act (waypoint-tick.ts)
// before the answer is given, so the GM is told "done" or told what the
// record does not show, in the same reply. Before this the claim was refused
// first and checked at the end of the turn, against the last eight messages:
// a letter found, read aloud and put on a sheet four hours earlier stayed
// "still open" (arc run of 2026-12-26). `believed`: a person in the GM's seat
// is the record, and their word ticks the steps.
export async function claimBeat(
  campaignId: string,
  rawArguments: string,
  alreadyCompleted: boolean,
  options: { believed?: boolean } = {},
): Promise<{ result: ToolResult; completed: boolean; gated: boolean }> {
  const first = handleCompleteBeat(campaignId, rawArguments, alreadyCompleted, options);
  if (first.completed || !first.gated) {
    return first;
  }
  const arc = getCampaignById(campaignId)?.storyArc;
  const open = (first.result.openWaypoints as string[] | undefined) ?? [];
  if (!arc || !open.length) {
    return first;
  }
  if (options.believed) {
    const target = arc.beats.findIndex((beat) => beatGated(beat) && openWaypoints(beat).every((waypoint) => open.includes(waypoint.text)));
    if (target >= 0) {
      storeArc(campaignId, tickWaypoints(arc, target + 1, (arc.beats[target].waypoints ?? []).map((_, index) => index)), arc);
      return handleCompleteBeat(campaignId, rawArguments, alreadyCompleted, options);
    }
    return first;
  }
  const key = `${open.join("|")}@${latestSeq(campaignId)}`;
  if (judgedClaims.get(campaignId) === key) {
    return first;
  }
  await judgeWaypoints(campaignId, { answering: true });
  const second = handleCompleteBeat(campaignId, rawArguments, alreadyCompleted);
  if (!second.completed) {
    judgedClaims.set(campaignId, `${((second.result.openWaypoints as string[] | undefined) ?? []).join("|")}@${latestSeq(campaignId)}`);
  }
  return second;
}

const WAYPOINT_FILL_SYSTEM = `You are adding waypoints to the beats of an AI GM's secret story arc for a D&D 5e campaign already in progress. Keep it brief and answer quickly.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"beats": [{"beat": int, "waypoints": [{"kind": "place"|"npc"|"item"|"objective"|"fight"|"narrative", "text": string}]}]}

beat is the 1-based number of a beat listed as [NOW] or [ahead] in the current act. ${WAYPOINT_RULE} ${TABLE_LIMITS_RULE} Write nothing for beats marked [done] or [skipped] or for other acts. Every string under 120 characters. Players never see this.`;

// Arcs written before beats carried steps get them once, for the act in
// play, the way v1 arcs got their cast and event layers. Returns the arc
// unchanged on any failure; the next chapter close tries again.
async function fillWaypoints(campaignId: string, arc: StoryArc): Promise<StoryArc> {
  const facts = planFacts(campaignId);
  const filled = await askPlanner(campaignId, {
    system: WAYPOINT_FILL_SYSTEM,
    user: [`Current arc:\n${renderArcForPrompt(arc)}`, storySoFarBlock(campaignId), tableTermsContext(campaignId), partyCapabilityContext(campaignId)]
      .filter(Boolean)
      .join("\n\n"),
    label: "waypoint fill",
    what: "list of waypoints",
    schema: PLAN_SCHEMAS.waypointFill,
    parse: (raw) => {
      const fills = parseWaypointFillJson(raw);
      return fills.length ? fills : null;
    },
    problems: (fills) => stepProblems(fills, facts),
  });
  if (!filled) {
    return arc;
  }
  // A beat the lead reworded gets its steps here, and one of them was a talk
  // with a hero and a foe already dead: steps that cannot be met are left
  // out, and a beat left with none is asked about again at the next close.
  const sound = filled.plan.map((fill) => ({ ...fill, waypoints: soundSteps(fill.waypoints, facts) })).filter((fill) => fill.waypoints.length);
  return applyWaypointFill(arc, sound);
}

const REFRESH_SYSTEM = `You maintain the AI GM's secret story arc between chapters of a D&D 5e campaign. Keep it brief and answer quickly. Compare the arc with what actually happened in the chapter that just closed and reply with ONLY a strict JSON object, no code fences, shaped exactly: {"beatsDone": int[], "beatsSkipped": int[], "beatAnnotations": [{"beat": int, "detail": string}], "beatRewrites": [{"beat": int, "text": string}], "activeBeat": int|null, "subArcUpdates": [{"id": string, "status": "active"|"resolved"|"abandoned", "resolution": string}], "newSubArcs": [{"name": string, "goal": string, "hook": string, "beats": string[]}], "eventsFired": string[], "eventsDropped": string[], "newEvents": [${EVENT_SHAPE}], "castUpdates": [{"id": string, "notes": string, "status": "active"|"gone"|"unchanged"}], "newCast": [{"name": string, "role": string, "agenda": string, ${STANCE_SHAPE}, "notes": string}], "sketchUpdates": [{"act": int, "milestone": string, "boss": ${BOSS_SHAPE}|null|"unchanged", "allies": string[]|null}], "company": [{"name": string, "with": boolean, "where": string}], "worldArcUpdates": [{"id": string, "stance": "unaware"|"ignoring"|"opposing"|"aiding"|"fleeing", "consequence": string}]}

Be conservative. Empty arrays are a correct answer when little changed. ${GUESS_IS_NOT_EVENT}
- beatsDone: mark a main beat done only if the chapter, or an earlier chapter of this act, clearly accomplished it; a beat ahead of [NOW] counts when the party already did what it is about, and not when it was planned, offered or seen from afar. Never renumber existing beats.
- beatsSkipped: use only when the party's own choices made a beat genuinely moot and it will never happen. This is how a story that went its own way keeps moving instead of stalling on a beat nobody will reach.
- beatAnnotations: at most 3. Attach what the table specifically did to the beat it touched, so later scenes can call back to it by name (whom they let go, and what that person owes them). This is the normal way play changes the main beats; the beat's own text stays exactly as written. An annotation says what the table DID, never what it has not done yet: the GM reads it every turn, and \"has not yet found the letter\" sends a table back to a scene it played two chapters ago.
- beatRewrites: at most 2, and ONLY when the players killed, exposed, or permanently altered the very thing a not-yet-played beat depends on, so the beat as written can no longer happen at all; rewrite it to the nearest beat that CAN happen. Prefer beatsSkipped plus a new sub-arc when the story merely went around a beat. Never rewrite a done or skipped beat, or a beat from a past act.
- eventsFired: ids of planned events the chapter, or an earlier chapter of this act, actually delivered: an event that has happened is fired whenever it happened, and is never left planned for the GM to stage again. eventsDropped: ids the story has moved past or made impossible. Dropping an event that no longer fits is correct and expected, not a failure.
- newEvents: at most 2, only for genuinely new special moments the players' own choices have set up.
- castUpdates: notes record how an NPC now stands with the party; status "gone" when they die or leave for good, "unchanged" when only the notes change. newCast: at most 2, for people the players made important; ${STANCE_RULE}
- newSubArcs: at most 2, only for genuinely new threads: a new turn in a thread already listed is no new one.
- sketchUpdates: at most 2, only for FUTURE acts (listed as "ahead, sketch only") whose plan this chapter invalidated, for example when the party already slew a planned boss. Set boss to null if the planned boss is gone, name the replacement, or write "unchanged" to keep the boss as planned; allies null keeps the allies as planned, and an empty milestone keeps the milestone.
- company: whoever of the people met goes on with the party as the chapter ends (a crew, a guide, someone they took along), with true; and whoever the record has travelling with them but who stayed behind or left, with false, and where they are. Nobody else.
- worldArcUpdates: for each listed off-screen world arc (ids "wa1"...), judge the party's stance from the chapter: "unaware" (they have not learned of it), "ignoring" (they know and chose to look away), "opposing", "aiding", or "fleeing". When they knowingly ignored or fled a direct threat, also record a one-sentence permanent consequence of that choice. Omit arcs whose stance is unchanged.

${EVENT_RULES}

The plan follows the table, never the other way round. Never add a sub-arc, an event or a rewrite whose purpose is to pull the party back to a beat the story has already answered or left behind: mark that beat done if the party did what it is about another way, skip it if they made it moot, and revise the sketch of any act ahead that what happened has overtaken.

${TABLE_LIMITS_RULE}`;

const actDetailSystem = (length: LengthProfile) => `The party of a D&D 5e campaign has finished the current act of the AI GM's secret story arc, and the next act exists only as a sketch. Write that act's real beats now, growing out of what the table actually did.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"beats": [${BEAT_PLAN_SHAPE}], "treasure": string, "title": string, "milestone": string, "finale": string, "bossEvent": ${EVENT_SHAPE}|null, "newEvents": [${EVENT_SHAPE}], "newCast": [{"name": string, "role": string, "agenda": string, ${STANCE_SHAPE}}], "sideQuest": {"name": string, "goal": string, "hook": string, "beats": string[]}|null}

beats: ${actSizeRule(length)} for the new act, one short sentence each as text, escalating from where play actually stands, ALL of them inside this act: they build to its own climax (its boss, when it has one), and unless it is the saga's last act none fights the boss of an act still ahead, the antagonist, or the final boss. ${BEAT_RULE} ${ACT_BODY_RULE} ${WAYPOINT_RULE}${fightsRule(length)} Never restate, renumber, or rewrite existing beats.
${TREASURE_RULE}
milestone: the sketch's milestone, revised only if play has changed what this act must accomplish; otherwise repeat it. ${ACT_TITLE_RULE}
bossEvent: the act's planned boss as a set-piece event with a trigger the GM can recognise in the fiction. If play already killed or dissolved the planned boss, name who or what fills that role now; null when the sketch planned no boss, or when this act genuinely no longer has one.
finale: what this act escalates toward.
newEvents: at most 2 additional planned moments for the act; include one ally event if the sketch planned allies. newCast: at most 2.
sideQuest: a smaller adventure of this act that the party can take up or leave, best when it grows out of someone they have met or something they left unfinished; null when the open quests already give them enough, and never the goal of a quest still open under a new name. name and goal are safe to show the players in a quest log and spoil nothing of what is ahead; hook is a GM-only secret saying what it has to do with the main story, or with the villain; beats are 2 to 4 expected steps.

${EVENT_RULES}

${SOLVABLE_RULE}

${TABLE_LIMITS_RULE}

If play has invalidated parts of the sketch (a dead boss, a betrayed ally, a problem already solved), adapt the act to what is true now rather than forcing the sketch, and never write a beat that replays or returns to something the chapters show the party has already finished. Reuse the campaign's existing cast and open threads instead of inventing a fresh world, and honor the party composition notes when they are given. Do NOT re-propose an event the arc already lists. Every string under 200 characters. Players never see this.`;

const UPGRADE_SYSTEM = `An ongoing D&D 5e campaign has a story arc but no saga plan above it. Wrap the existing arc into a longer saga: treat the acts already written as the saga's opening acts and sketch ONLY the acts still ahead. Keep it brief and answer quickly.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"title": string, "plannedActs": int, "sketches": [{${ACT_SKETCH_FIELDS}}], "finaleBoss": ${BOSS_SHAPE}|null}

title: a name for the whole saga, existing acts included. sketches: one entry per FUTURE act, in order, escalating toward a new larger finale beyond the arc's current one; each has its own ${ACT_TITLE_RULE} ${ACT_SKETCH_RULES} finaleBoss: the last act's boss, or null when it has none. plannedActs: the total number of acts including the ones already written.

${ACT_SHAPE_RULE}

${SOLVABLE_RULE}

${TABLE_LIMITS_RULE}

You may NOT change, reword, reorder, or renumber the existing beats or acts: those already happened or are in play. Grow the future out of the arc's own antagonist, threats, and unfinished threads, and honor the party composition notes when they are given. Every string under 200 characters. Players never see this.`;

// One part of an epic campaign's main quest, planned as a saga of its own.
// `sequel`: a part follows one the table has just played.
function partSystem(profile: LengthProfile): string {
  return `You plan one part of the secret main quest an AI Game Master will steer a very long D&D 5e campaign by. The whole quest is outlined already and you are given it; you plan the part you are told to, as a story of its own that the table can win. It is a loose guideline of people and events to keep the story moving, not a script: the table will wander, and the GM must be able to improvise around it.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"previousResolution": string, ${PART_PLAN_SHAPE.slice(1)}

previousResolution: one line recording how the part before this one actually ended for the party; "" when this is the first.
${sagaFieldRules(profile, PART_ENEMY_RULE)}

${SOLVABLE_RULE}

${TABLE_LIMITS_RULE}

title is the part's own title as the outline gives it, premise is where this part begins and stakes is what is lost if the party fails in it. When a part has been played before this one, act 1 opens in its aftermath, with the people the party cares about, and nothing already done or anybody already beaten is planned again. ${SAGA_STYLE_RULES}`;
}

function sagaChainSystem(profile: LengthProfile): string {
  return `The party of a D&D 5e campaign has played the AI GM's secret story saga to its conclusion, and the table is still playing. Plot the SEQUEL saga: a new large story that grows out of the concluded one's consequences.

Reply with ONLY a strict JSON object, no code fences, shaped exactly (the fields after previousResolution form a complete new saga): {"previousResolution": string, ${SAGA_SHAPE.slice(1)}

previousResolution: one line recording how the concluded saga actually ended for the party.
${sagaFieldRules(profile)}

${SOLVABLE_RULE}

${TABLE_LIMITS_RULE}

Sequel rules: give the sequel a title of its own, never the concluded saga's, and grow the new premise and stakes out of the concluded saga's consequences (a power vacuum, a surviving lieutenant, a debt come due, something the party's own victory unleashed). An antagonist the party killed, bound, drove off or won over stays so and is never the villain again, and nobody who ended the saga at the party's side turns on it. Reuse surviving cast members the party cares about in cast, and let act 1 open in the aftermath of the finale the party just played. ${SAGA_STYLE_RULES}`;
}

// Asked at every chapter close the plan may turn at. Each answer is a fact
// about the play, with a default that changes nothing; arc-logic.ts
// courseFromCheck adds them up.
const COURSE_SYSTEM = `You are checking the secret story plan of a D&D 5e campaign against what the table has actually played. You are given the plan (its antagonist, its stakes, and the acts still ahead) and the play. Judge only by what the play shows happened; something that is not shown to have happened has not happened.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"antagonist": "at large"|"defeated", "antagonistQuote": string, "stakes": "open"|"settled", "stakesQuote": string, "acts": [{"act": int, "state": "ahead"|"done"|"moot", "quote": string}], "note": string}

antagonist: "defeated" only if the antagonist named in the plan is dead, beaten for good, or won over. Wounded, escaped, exposed, delayed, or only their servants beaten is "at large".
stakes: "settled" only if the thing the stakes threaten can no longer happen, or has already happened for good. Otherwise "open".
acts: one entry for each act listed as still ahead, by its number. "done" if the party has ALREADY accomplished what that act is about or already beaten its boss; "moot" if what happened makes that act impossible or pointless as written; "ahead" if it could still be played as written.
antagonistQuote, stakesQuote, quote: for every answer that is "defeated", "settled", "done" or "moot", the sentence of the GM's own telling that shows it, copied word for word from the play you are given; otherwise "". An answer whose sentence is not in the play is not counted, so give none you cannot quote.
note: one sentence saying what the party did, when any answer is "defeated", "settled", "done" or "moot"; otherwise "".`;

const REPLOT_SYSTEM = `The table of a D&D 5e campaign has overtaken the AI GM's secret story saga: the party already did, solved, destroyed or left behind what the acts ahead were about. Plot the REST of the saga again from what is true now. Keep it brief and answer quickly.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"stakes": string, "antagonist": string, "actPlan": [{${ACT_SKETCH_FIELDS}}], "finale": string, "finaleBoss": ${BOSS_SHAPE}|null, "keepEvents": string[], "newCast": [{"name": string, "role": string, "agenda": string, ${STANCE_SHAPE}}]}

actPlan: the acts still to come, in order; the first is the act the table plays next, opening where the last chapter ended. An old act marked ALREADY DONE is behind the party for good: its place, its boss and its problem are not planned again, in any act. Each entry is a SKETCH of one act: ${ACT_TITLE_RULE} ${ACT_SKETCH_RULES} ${ACT_SHAPE_RULE}
stakes, antagonist: what is at risk and who opposes the party NOW. Repeat the existing lines only if they are still true; an antagonist who is dead, beaten or won over is replaced by whoever or whatever the story has put in that place (a survivor with a grudge, a rival who gains from the fall, something the party's own actions set loose).
finale: what the saga now escalates toward. finaleBoss: the last act's boss, or null when it has none.
keepEvents: the ids of planned events listed in the arc that still fit the new plan; every other planned event is let go with the old plan. newCast: at most 2.

${SOLVABLE_RULE}

${TABLE_LIMITS_RULE}

Never plan what the party has already done: no act or boss may replay, undo or return to anything the arc or the chapters show as finished, and nobody dead comes back as the villain. Grow the new plan out of the consequences of what the table did, reuse the campaign's surviving cast and open quests instead of inventing a fresh world, and honor the party composition notes when they are given. Every string under 200 characters. Players never see this.`;

const EXTEND_SYSTEM = `The party has played through every beat of an AI GM's secret story arc for a D&D 5e campaign, and the campaign is still running. Write the next act.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"beats": [${BEAT_PLAN_SHAPE}], "finale": string, "antagonist": string, "newEvents": [${EVENT_SHAPE}]}

beats: 3 to 4 ordered beats for the new act, one short sentence each as text, growing out of what the party actually did rather than repeating the old plot. ${BEAT_RULE} ${WAYPOINT_RULE} finale: what this act escalates toward. antagonist: keep the existing one if they survived and still matter, otherwise name who steps into the role now (an escalation of the old threat, a survivor with a grudge, or something the party's own victory unleashed). newEvents: at most 2 planned special moments for the new act.

${EVENT_RULES}

${SOLVABLE_RULE}

${TABLE_LIMITS_RULE}

Reuse the campaign's existing cast and unfinished threads instead of inventing a fresh world. Do NOT re-propose an event the arc already lists; newEvents is only for moments that do not exist yet. Every string under 200 characters. Players never see this.`;

const ENRICH_SYSTEM = `You are adding two planning layers to an AI GM's existing secret story arc for a D&D 5e campaign already in progress. Keep it brief and answer quickly.

Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"cast": [{"name": string, "role": string, "agenda": string, ${STANCE_SHAPE}}], "events": [${EVENT_SHAPE}], "beatActs": [{"beat": int, "act": int}]}

cast: 2 to 4 recurring NPCs already implied by the arc, each with a concrete name and something they personally want; ${STANCE_RULE} events: 3 to 5 planned special moments still ahead of the party, using the kinds npc_encounter, ally, twist, betrayal, deadline, discovery, setpiece. beatActs: group the arc's existing beats into 2 or 3 acts by their 1-based number, in order.

${EVENT_RULES}

You may NOT change, reword, reorder, or renumber the existing beats, and you may not contradict beats already marked done: those already happened. Every string under 200 characters. Players never see this.`;

// The storytellers whose call failed, or came back with no text, when it
// was sent a reply schema: they are asked without one from then on. The
// model client already drops the field for a server that names it in a
// refusal (sampling-logic.ts DROPPABLE_PARAMS); this is for one that fails
// some other way with it, so that it costs the table one call and no more.
const schemaFailed = new Set<string>();

// The campaigns whose last planner call got no answer at all, so that a plan
// that came to nothing can say why (arc-planning.ts): the storyteller was
// not reached, or it answered and the answer was no plan.
const unanswered = new Set<string>();
const failedBecause = (campaignId: string) => (unanswered.has(campaignId) ? "unreachable" : "unreadable");

// Whether this storyteller is still sent reply schemas.
export function planSchemaFor(settings: Parameters<typeof storyRouteKey>[0]): boolean {
  return !schemaFailed.has(storyRouteKey(settings));
}

// One planner call. `schema` is the reply's shape (arc-schemas.ts), sent
// where the storyteller's backend takes one.
async function arcModelCall(
  campaignId: string,
  system: string,
  user: string,
  label: string,
  schema?: PlanSchema,
): Promise<string | null> {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return null;
  }
  const route = storyRouteKey(campaign.settings);
  const send = (jsonSchema: PlanSchema | undefined) =>
    requestDmMessage(
      campaign.settings,
      [
        { role: "system", content: withLanguage(system, campaign.gameSettings.tableLanguage) },
        { role: "user", content: user },
      ],
      { meta: { task: "arc_plan" }, timeoutMs: arcTextTimeoutMs(), ...(jsonSchema ? { jsonSchema } : {}) },
    );
  const shaped = schema && planSchemaFor(campaign.settings) ? schema : undefined;
  let { message, error } = await send(shaped);
  const empty = () => !error && !(typeof message?.content === "string" && message.content.trim());
  // A stopped job (499) is nobody's failure to work around.
  if (shaped && ((error && error.status !== 499) || empty())) {
    if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] ${label}: no reply with a schema, asking without one`);
    }
    schemaFailed.add(route);
    ({ message, error } = await send(undefined));
  }
  if (error) {
    if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] ${label}: model call failed`);
    }
    unanswered.add(campaignId);
    return null;
  }
  unanswered.delete(campaignId);
  return typeof message?.content === "string" ? freshNamed(campaignId, message.content, user) : "";
}

// An act as its parser hands it over (texts beside their steps), as the
// checks read it.
function plannedBeats(written: { beats: string[]; beatWaypoints?: Waypoint[][] }) {
  return written.beats.map((text, index) => ({ text, waypoints: written.beatWaypoints?.[index] ?? [] }));
}

// What a planner is told when its reply could not be read at all.
const UNREADABLE_NOTE =
  "Your last reply could not be read: it was not one well-formed JSON object of the shape asked for. Write it again, whole. Every beat is an object with its own text and its own waypoints list, and every bracket that opens is closed.";

const problemFeedback = (problems: string[], what: string) =>
  `Your last ${what} had these problems. Write it again, whole, without them:\n${problems.map((line) => `- ${line}`).join("\n")}`;

// One planner's reply, read and checked. A reply that cannot be read is
// asked for once more, told so; one that reads but has problems (`problems`,
// in words its planner can act on) is asked for once more with them named,
// and the second is kept only when it is the better one (arc-plan-check.ts
// betterDraft), so a model that cannot fix
// a thing costs one call and never the plan. Null when nothing readable came
// back. Every pass that writes beats or acts asks through here: act 3 of a
// full campaign was made of a damaged reply because the pass that wrote it
// had no second ask (2026-12-26).
async function askPlanner<Plan>(
  campaignId: string,
  ask: {
    system: string;
    user: string;
    label: string;
    // "act", "plan": what the feedback calls the reply.
    what: string;
    schema?: PlanSchema;
    parse: (raw: string) => Plan | null;
    problems?: (plan: Plan) => string[];
  },
): Promise<{ plan: Plan; raw: string; problems: string[] } | null> {
  const call = async (extra: string) => {
    const raw = await arcModelCall(campaignId, ask.system, extra ? `${ask.user}\n\n${extra}` : ask.user, ask.label, ask.schema);
    const plan = raw === null ? null : ask.parse(raw);
    return raw !== null && plan ? { plan, raw } : null;
  };
  let read = await call("");
  if (!read) {
    if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] ${ask.label}: unreadable reply, asking once more`);
    }
    read = await call(UNREADABLE_NOTE);
    if (!read) {
      return null;
    }
  }
  let problems = ask.problems?.(read.plan) ?? [];
  if (problems.length) {
    if (process.env.DM_DEBUG) {
      console.log(`[dm-debug] ${ask.label}: asking again (${problems.join(" | ")})`);
    }
    const second = await call(problemFeedback(problems, ask.what));
    const secondProblems = second ? (ask.problems?.(second.plan) ?? []) : problems;
    if (second && betterDraft(secondProblems, problems)) {
      read = second;
      problems = secondProblems;
    }
  }
  return { ...read, problems };
}

// One-time v1 -> v2 upgrade for a campaign already in progress: fills in the
// cast and event layers and tags beats with acts, leaving every beat's text
// and status untouched. Returns the enriched arc, or the original on any
// failure (it retries at the next chapter close).
async function enrichStoryArc(campaignId: string, arc: StoryArc): Promise<StoryArc> {
  const raw = await arcModelCall(
    campaignId,
    ENRICH_SYSTEM,
    `Current arc:\n${renderArcForPrompt(arc)}`,
    "arc enrichment",
  );
  if (raw === null) {
    return arc;
  }
  const enrichment = parseArcEnrichmentJson(raw);
  if (!enrichment) {
    if (process.env.DM_DEBUG) {
      console.log("[dm-debug] arc enrichment: unparseable reply:", raw.slice(0, 500));
    }
    return arc;
  }
  return applyArcEnrichment(arc, enrichment);
}

// The party outlasted the plot: append a whole new act rather than leaving
// the arc with no [NOW] beat to steer by.
async function extendStoryArc(campaignId: string, arc: StoryArc): Promise<StoryArc> {
  const facts = planFacts(campaignId);
  const extension = await askPlanner(campaignId, {
    system: EXTEND_SYSTEM,
    user: [
      `Completed arc:\n${renderArcForPrompt(arc)}`,
      storySoFarBlock(campaignId),
      tableTermsContext(campaignId),
      partyCapabilityContext(campaignId),
    ]
      .filter(Boolean)
      .join("\n\n"),
    label: "arc extension",
    what: "act",
    schema: PLAN_SCHEMAS.extension,
    parse: parseArcExtensionJson,
    problems: (written) => actPlanProblems(plannedBeats(written), facts, { minBeats: 3 }),
  });
  if (!extension) {
    notePlanningFailed(campaignId, "act", failedBecause(campaignId));
    return arc;
  }
  const next = applyArcExtension(arc, extension.plan);
  return next === arc ? arc : withActDanger(repairPlannedBeats(next, facts, next.acts), facts, next.acts);
}

// One-time v2 -> v3 upgrade for a campaign already in progress: wraps the
// existing acts into a saga sized by the campaign-length setting and
// sketches the acts still ahead. Returns the original arc on any failure
// (it retries at the next chapter close, steering by the v2 render until
// then).
async function upgradeToSaga(campaignId: string, arc: StoryArc): Promise<StoryArc> {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return arc;
  }
  const profile = lengthProfile(campaign.gameSettings.campaignLength);
  const minFuture = Math.max(1, profile.minActs - arc.acts);
  const maxFuture = Math.max(minFuture, profile.maxActs - arc.acts);
  const upgrade = await askPlanner(campaignId, {
    system: UPGRADE_SYSTEM,
    user: [
      `Current arc:\n${renderArcForPrompt(arc)}`,
      storySoFarBlock(campaignId),
      tableTermsContext(campaignId),
      partyCapabilityContext(campaignId),
      partyCompositionContext(campaignId),
      `Sketch ${minFuture === maxFuture ? String(minFuture) : `${minFuture} to ${maxFuture}`} future act${maxFuture === 1 ? "" : "s"}.`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    label: "saga upgrade",
    what: "plan",
    schema: PLAN_SCHEMAS.upgrade,
    parse: parseSagaUpgradeJson,
  });
  return upgrade ? applyArcUpgrade(arc, upgrade.plan) : arc;
}

// The party finished the current act: turn the next saga sketch into real
// beats, using everything that actually happened on the way here. On any
// failure the arc renders its "act complete, next act being planned"
// steering line and this pass retries at the next chapter close.
async function detailNextAct(campaignId: string, arc: StoryArc): Promise<StoryArc> {
  const sketch = nextSketchAct(arc);
  const campaign = getCampaignById(campaignId);
  if (!sketch || !campaign) {
    return arc;
  }
  const length = lengthProfile(campaign.gameSettings.campaignLength);
  const sketchLines = [
    `Milestone: ${sketch.milestone}`,
    sketch.place ? `Place: ${sketch.place}` : "",
    sketch.boss ? `Planned boss: ${sketch.boss.name}. ${sketch.boss.detail}` : "",
    sketch.allies.length ? `Planned allies: ${sketch.allies.join("; ")}` : "",
    sketch.hooks.length ? `Party hooks: ${sketch.hooks.join("; ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const facts = planFacts(campaignId);
  // A plan the table overtook left its steps for a reason; they are no leads.
  const overtaken = arc.saga?.turnedAt !== undefined && arc.saga.turnedAt === Math.max(0, ...listChapters(campaignId).filter((chapter) => chapter.status === "closed").map((chapter) => chapter.index));
  const leads = overtaken ? [] : openLeads(arc, arc.acts);
  // The saga's last act has to reach its villain (arc-logic.ts
  // applyActDetail writes the fight when the planner will not).
  const finalBoss = lastSketchAct(arc, sketch) ? (arc.saga?.finaleBoss?.name ?? sketch.boss?.name ?? "") : "";
  // Whom the act is read against, and which quest asks what another asks.
  const met = storySoFar(campaignId).people;
  const same = sameQuest(campaignId);
  const detail = await askPlanner(campaignId, {
    system: actDetailSystem(length),
    user: [
      `Current arc:\n${renderArcForPrompt(arc)}`,
      villainLines(arc),
      keptLine(facts.kept),
      `The next act's sketch:\n${sketchLines}`,
      leads.length ? `Left open when the last act ended, for this act's first beat to take up: ${leads.join("; ")}` : "",
      storySoFarBlock(campaignId),
      tableTermsContext(campaignId),
      partyCapabilityContext(campaignId),
      partyCompositionContext(campaignId),
      wrinkleLine(Math.random),
    ]
      .filter(Boolean)
      .join("\n\n"),
    label: "act detail",
    what: "act",
    schema: PLAN_SCHEMAS.actDetail,
    parse: parseActDetailJson,
    problems: (written) => [
      ...actPlanProblems(plannedBeats(written), facts, { ...length, finalBoss, events: written.newEvents, act: arc.acts + 1 }),
      ...growthProblems(plannedBeats(written), met),
      ...movedPeopleProblems(plannedBeats(written), met, sketch.place ?? ""),
      ...doubleQuestProblems(written.sideQuest, arc.subArcs, same),
      ...heroProblems(campaignId, [], JSON.stringify(written)),
      ...(finalBoss || !arc.villain || arc.villain.fallen ? [] : villainSignProblems([arc.villain.name, arc.villain.face], { beats: plannedBeats(written), events: [written.bossEvent, ...written.newEvents] }, facts.language)),
    ],
  });
  if (!detail) {
    notePlanningFailed(campaignId, "act", failedBecause(campaignId));
    return arc;
  }
  const had = new Set(arc.subArcs.map((subArc) => subArc.id));
  const next = applyActDetail(arc, detail.plan, same);
  if (next === arc) {
    return arc;
  }
  carryLeads(next, leads, campaign.gameSettings.tableLanguage);
  // The act's side quest goes on the party's log, unless it names what a later
  // act is keeping: what the table was told already is no secret.
  const told = [campaign.title, campaign.description, campaign.theme, ...listChapters(campaignId).map((chapter) => chapter.summary)].join("\n");
  const held = holdSpoilerThreads(next, told, new Set(next.subArcs.filter((subArc) => !had.has(subArc.id)).map((subArc) => subArc.id)));
  return withActDanger(withoutKept(repairPlannedBeats(held, facts, next.acts), facts, next.acts), facts, next.acts, length.minFights);
}

// What the last act left undone goes on, whether or not the planner wrote of
// it: on the new act's first beat, where the GM reads what the table did. A
// party was sent to sea with the ledger it had hunted for still in the hold
// (full campaign of 2027-01-01).
function carryLeads(arc: StoryArc, leads: readonly string[], language: TableLanguage) {
  const act = arc.beats.filter((beat) => beat.act === arc.acts);
  const written = act.flatMap((beat) => [beat.text, ...(beat.waypoints ?? []).map((step) => step.text)]);
  const untold = leads.filter((lead) => !written.some((text) => lexicalMatch(text, lead, language)));
  if (act[0] && untold.length) {
    act[0].detail = `Still open from the act before: ${untold.join("; ")}`.slice(0, 200);
  }
}

// Who is behind the story and what they are doing while the act is played,
// for the planners that write one.
function villainLines(arc: StoryArc): string {
  if (!arc.villain) {
    return "";
  }
  const step = villainStep(arc, arcExhausted(arc) ? arc.acts + 1 : undefined);
  return [
    arc.mainQuest ? renderMainQuest(arc.mainQuest, arc.villain) : renderVillain(arc.villain),
    step ? `Under way during the act you write: ${step}. The party meets what comes of it, whether or not they know whose doing it is: in one beat they see or feel what it does in this act's place, and somebody there speaks of whoever is behind it, by name.` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

// The highest hero's level: what a main quest is sized by.
function partyLevel(campaignId: string): number {
  return Math.max(1, ...listSheets(campaignId).filter((sheet) => !sheet.isCompanion).map((sheet) => sheet.level));
}

// What a plan makes of the heroes: their past told otherwise than it is, or
// their kin made somebody else's.
function heroProblems(campaignId: string, sketches: ReadonlyArray<Pick<ActSketch, "act" | "hooks">>, planText: string): string[] {
  const campaign = getCampaignById(campaignId);
  const language = campaign?.gameSettings.tableLanguage ?? "english";
  const heroes = listSheets(campaignId).map((sheet) => ({ name: sheet.name, told: heroTold(sheet.backstory ?? "", campaign?.storyArc?.heroFacts) }));
  return [...hookProblems(sketches.flatMap((sketch) => sketch.hooks.map((text) => ({ act: sketch.act, text }))), heroes, language), ...kinProblems(planText, kinOfHeroes(campaignId), language)];
}

// Whom a quest's outline is against, read against who the heroes are and who
// is dead.
function questFactProblems(campaignId: string, { quest, villain }: { quest: MainQuest; villain: Villain }): string[] {
  return [
    ...villainFactProblems([villain.name, villain.face, quest.finaleBoss?.name, ...quest.parts.map((part) => part.boss?.name)], planFacts(campaignId)),
    ...heroProblems(campaignId, [], JSON.stringify({ quest, villain })),
  ];
}

// Who is dead, or stands with the party now: nobody a plan can go on against.
function outOfTheStory(campaignId: string): string[] {
  const facts = planFacts(campaignId);
  return [...facts.gone, ...(facts.company ?? [])];
}

// The party played the whole saga to its end: plot the sequel. The old saga
// joins priorSagas and its unresolved threads and surviving cast carry over
// (applySagaChain). On failure the concluded arc stays as-is, its aftermath
// steering line holds the table, and the chain retries at the next close.
async function chainSaga(campaignId: string, arc: StoryArc): Promise<StoryArc> {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return arc;
  }
  const length = lengthProfile(campaign.gameSettings.campaignLength);
  const story = storySoFar(campaignId);
  const next = partsAhead(arc).length > 0;
  const given = [
    `The concluded ${next ? "part" : "saga"}:\n${renderArcForPrompt(arc)}`,
    // The sequel of a saga the table ended early grows out of what the
    // table did, never out of the acts it made unnecessary.
    arc.saga?.concluded
      ? `The party ended this ${next ? "part" : "saga"} before its planned finale: ${arc.saga.concluded} Beats marked [skipped] and the acts that were still ahead never happened; build ${next ? "what follows" : "the sequel"} only on what did.`
      : "",
    // How the saga ended is the sequel's ground. Without it the sequel of a
    // full campaign made its villain of the friend the party had just won
    // over and let loose what the finale had bound (2026-12-26).
    storySoFarBlock(campaignId, story),
    tableTermsContext(campaignId),
    factionLine(campaignId),
    partyCapabilityContext(campaignId),
    partyCompositionContext(campaignId),
    // A new story after the last one ended is drawn for as the first was; the
    // next part of a quest is outlined already.
    next ? "" : seedLines(drawSeed(Math.random)),
  ]
    .filter(Boolean)
    .join("\n\n");
  // Whose the plan is: the next part of the main quest in play, written again
  // from what the table did; a new quest, for an epic campaign whose story
  // goes on after its last; or a sequel saga.
  const quest = await questForChain(campaignId, arc, given, story);
  const part = quest ? partNow(quest.quest) : null;
  const profile = part ? partProfile(length, part.acts) : length;
  const system = part ? partSystem(profile) : sagaChainSystem(profile);
  const schema = part ? PLAN_SCHEMAS.part : PLAN_SCHEMAS.sequel;
  const user = quest ? `${given}\n\n${partBrief(quest.quest, quest.villain)}` : given;
  const raw = await arcModelCall(campaignId, system, user, "saga chain", schema);
  if (raw === null) {
    notePlanningFailed(campaignId, next ? "act" : "sequel", "unreachable");
    return arc;
  }
  const sequel = await sagaFromPlan(campaignId, system, user, profile, raw, {
    opening: `${next ? "The part before this one is over" : "This is a sequel saga"}: act 1 opens in the aftermath of what the party just played.`,
    schema,
    against: (plan) => sequelProblems(plan, arc, story, next ? "part" : "sequel"),
    ...(quest ? { quest } : {}),
  });
  if (!sequel) {
    if (process.env.DM_DEBUG) {
      console.log("[dm-debug] saga chain: unparseable reply:", raw.slice(0, 500));
    }
    notePlanningFailed(campaignId, next ? "act" : "sequel", failedBecause(campaignId));
    return arc;
  }
  // Its quests go on the party's log at once, so one that names what the new
  // plan is keeping is held off it, as a first plan's is.
  const told = [campaign.title, campaign.description, campaign.theme, ...listChapters(campaignId).map((chapter) => chapter.summary)].join("\n");
  // A sequel written in the older whole-arc shape never went through the
  // opening act's checks: its steps are read here, as a first plan's are.
  return applySagaChain(arc, repairPlannedBeats(holdSpoilerThreads(sequel.arc, told), planFacts(campaignId, null)), extractPreviousResolution(sequel.raw), sameQuest(campaignId));
}

// The main quest the next saga belongs to, or null for a sequel of one saga.
async function questForChain(campaignId: string, arc: StoryArc, context: string, story: ReturnType<typeof storySoFar>): Promise<{ quest: MainQuest; villain: Villain } | null> {
  if (arc.mainQuest && arc.villain && partsAhead(arc).length) {
    const gone = outOfTheStory(campaignId);
    const revision = await reviseMainQuest(askPlanner, campaignId, arc, { context, gone });
    const after = questAfterPart(arc.mainQuest, arc.villain, revision, gone, partyLevelAfterAct(campaignId, arc.acts, arc.saga?.sagaIndex ?? 1));
    return { villain: after.villain, quest: nextPartBegun(after.quest) };
  }
  if (getCampaignById(campaignId)?.gameSettings.campaignLength !== "epic") {
    return null;
  }
  return plotMainQuest(askPlanner, campaignId, {
    context: `${context}\n\nThe party has won that story and the table plays on. Plan a NEW main quest that grows out of what the last one left behind.`,
    level: partyLevel(campaignId),
    against: (written) => [...questFactProblems(campaignId, written), ...sequelProblems({ antagonist: written.villain.name, finaleBoss: written.quest.finaleBoss, sketches: [] }, arc, story)],
  });
}

// The table overtook the plan (courseFromCheck "overtaken"): plot the rest
// of the saga again from what is true now, as sketches. The arc comes back
// with its act ended and the new sketches waiting, and planNextAct writes
// the first of them into beats in the same close. On any failure the arc
// is returned as it was, and the next chapter close is asked again.
async function replotSaga(
  campaignId: string,
  arc: StoryArc,
  verdict: CourseVerdict,
  chapter: ClosedChapter,
): Promise<StoryArc> {
  if (!arc.saga) {
    return arc;
  }
  // The saga keeps the length it was planned at; a party that overtook the
  // plan in its last act gets one more.
  const acts = Math.max(1, arc.saga.plannedActs - arc.acts);
  const user = [
      `The saga so far:\n${renderPlanForReplot(arc, verdict.acts)}`,
      arc.mainQuest && partsAhead(arc).length ? `This saga is one part of the main quest. Plan the rest of THIS part only: ${arc.villain ? villainFace(arc.villain) : "the villain"} is neither met nor fought in it, and its last act ends on somebody who serves them.` : "",
      storySoFarBlock(campaignId),
      // What happened is the plan's raw material: without the chapter itself
      // the new plan was written from the old one.
      `The chapter that just closed, "${chapter.title}":\n${chapter.summary || chapter.highlights.join(" ")}`,
      verdict.note ? `What overtook the plan: ${verdict.note}` : "",
      tableTermsContext(campaignId),
      partyCapabilityContext(campaignId),
      partyCompositionContext(campaignId),
      `Plan exactly ${acts} act${acts === 1 ? ", the saga's last" : "s"}, the first opening where that chapter ended.`,
    ]
      .filter(Boolean)
      .join("\n\n");
  // The new acts are held to the shape a fresh saga's are, with one more
  // plot when it is wrong and the better of the two kept (askPlanner).
  const replot = await askPlanner(campaignId, {
    system: REPLOT_SYSTEM,
    user,
    label: "saga replot",
    what: "plan",
    schema: PLAN_SCHEMAS.replot,
    parse: (raw) => parseReplotJson(raw, acts),
    problems: (plan: ArcReplot) => {
      const sketches = plan.sketches.map((sketch, index) => ({ ...sketch, act: arc.acts + 1 + index, status: "sketch" as const }));
      const antagonist = plan.antagonist ?? arc.antagonist;
      return [
        ...sagaPlanProblems({ antagonist, finaleBoss: plan.finaleBoss, sketches }, acts),
        ...(partsAhead(arc).length ? partEnemyProblems(antagonist, sketches, plan.finaleBoss) : []),
        ...heroProblems(campaignId, sketches, JSON.stringify(plan)),
        ...(verdict.beaten ? beatenProblems(arc, antagonist, plan.finaleBoss) : []),
      ];
    },
  });
  return replot ? applyReplot(arc, replot.plan, chapter.index, verdict.beaten, outOfTheStory(campaignId)) : arc;
}

// The closing chapter's last lines, as the judges read play: its climax is
// usually there, and a summary can lose the one line that matters (one
// dropped the villain's death and kept the bells that rang for it).
function chapterTail(campaignId: string, chapter: ClosedChapter): string {
  if (chapter.seqStart === undefined) {
    return "";
  }
  return listMessagesInSeqRange(campaignId, chapter.seqStart, chapter.seqEnd ?? latestSeq(campaignId))
    .filter((message) => message.authorType !== "system")
    .slice(-8)
    .map((message) => `${message.authorType === "dm" ? "GM" : "Player"}: ${message.content}`)
    .join("\n\n")
    .slice(-6_000);
}

// What the course check found: the verdict, the line saying what the party
// did, and what it said of each act ahead, for the planner that follows.
// `beaten`: the play bears out that the antagonist is.
type CourseVerdict = { course: ArcCourse; note: string; acts: CourseCheck["acts"]; beaten: boolean };

// One small call at a chapter close: is the antagonist beaten, are the
// stakes settled, could each act ahead still be played? Null on any failure
// or unreadable reply, which leaves the plan as it is.
async function checkCourse(
  campaignId: string,
  arc: StoryArc,
  chapter: ClosedChapter,
  fallenLine: string,
): Promise<CourseVerdict | null> {
  const played = recentChapterLines(campaignId);
  const tail = chapterTail(campaignId, chapter);
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return null;
  }
  // The act's play: what an answer may be quoted from, and the lines of it
  // that speak of what is asked.
  const from = actRecord(campaignId, arc).from;
  const play = playSince(campaignId, Math.min(from, chapter.seqStart ?? from));
  const ahead = (arc.saga?.sketches ?? []).filter((sketch) => sketch.status === "sketch" && sketch.act > arc.acts);
  const asked = [arc.antagonist, arc.stakes, ...ahead.map((sketch) => `${sketch.milestone} ${sketch.boss?.name ?? ""}`)].filter(Boolean);
  const passages = passageLines(asked, play, campaign, { passageChars: 360, totalChars: 4_000, perStep: 3 }).map((line) => line.replace(/^\(for step [\d, ]+\) /, ""));
  const raw = await arcModelCall(
    campaignId,
    COURSE_SYSTEM,
    [
      `The plan:\n${renderPlanForCourseCheck(arc)}`,
      played ? `Chapters played so far, oldest first:\n${played}` : "",
      `The chapter that just closed, "${chapter.title}":\n${chapter.summary || chapter.highlights.join(" ")}`,
      passages.length ? `Lines of this act's play that speak of them, word for word:\n${passages.join("\n")}` : "",
      tail ? `How that chapter ended, word for word:\n${tail}` : "",
      fallenLine,
    ]
      .filter(Boolean)
      .join("\n\n"),
    "arc course",
    PLAN_SCHEMAS.courseCheck,
  );
  const claimed = raw === null ? null : parseCourseCheckJson(mendCopiedLines(raw));
  if (!claimed) {
    return null;
  }
  const check = provenCourse(claimed, courseProof(campaign, arc, play));
  const course = courseFromCheck(arc, check);
  if (process.env.DM_DEBUG) {
    console.log(`[dm-debug] arc course: ${course} (claimed ${JSON.stringify(claimed)})`);
  }
  return { course, note: check.note, acts: check.acts, beaten: check.antagonistDefeated };
}

// Asks whether the plan ahead still fits (checkCourse) and acts on the
// answer. A concluded saga is settled here and its sequel plotted by
// planNextAct in the same close; an overtaken one has its remaining acts
// plotted again, and planNextAct writes the next of them into beats. An arc with no saga tier, or one with no room for another
// act, has nothing to re-plot: its unplayed beats are settled and the pass
// that writes what comes next (an extension, or a sequel) takes it from
// there. Not asked at all where the plan may not turn (courseMayChange) or
// has already been ended.
async function changeCourse(
  campaignId: string,
  arc: StoryArc,
  chapter: ClosedChapter,
  fallenLine: string,
): Promise<StoryArc> {
  // A saga played to its end has no plan ahead to check: the check used to
  // be asked at every close of a story that was already over.
  if (arc.saga?.concluded || sagaComplete(arc) || !courseMayChange(arc, chapter.index)) {
    return arc;
  }
  const verdict = await checkCourse(campaignId, arc, chapter, fallenLine);
  if (!verdict || verdict.course === "holds") {
    return arc;
  }
  // A saga is not settled while the choice that settles it is still the
  // players' to make; the next close asks again.
  const campaign = getCampaignById(campaignId);
  if (verdict.course === "concluded" && campaign && awaitingAnswer(campaign)) {
    return arc;
  }
  if (verdict.course === "concluded" || !arc.saga || !arcRoom(arc).actRoom) {
    return concludeSaga(arc, verdict.note, chapter.index);
  }
  return replotSaga(campaignId, arc, verdict, chapter);
}

// Bosses the plan is still saving for acts the party has not reached (the
// saga's final boss among them) that share a name with a foe killed in a
// fight since `since`. Read from the fights themselves, so it costs no
// model call and survives a restart. chapter-close.ts closes the chapter
// on it, and the refresh is told, because a plan whose villain is already
// dead is the plan a GM kept steering a table back into.
export function fallenPlannedBosses(
  campaignId: string,
  arc: StoryArc,
  since: string,
): ReturnType<typeof fallenBosses> {
  if (!plannedBossesAhead(arc).length) {
    return [];
  }
  try {
    return fallenBosses(arc, slainFoeNames(campaignId, since));
  } catch {
    return [];
  }
}

// The arc's threads the party reads on its quest log. The quest check
// finishes those (quest-check.ts); one still hidden is the refresh's.
function threadsOnLog(campaignId: string): Set<string> {
  return new Set(listQuests(campaignId).filter((quest) => quest.source === "arc" && quest.status !== "hidden" && quest.sourceRef).map((quest) => quest.sourceRef!));
}

// What the act in play has already held, before the chapter that just
// closed: its earlier chapters, each in a few lines. The refresh read one
// chapter and judged a whole act by it: with the journal found in chapter 4
// it wrote, at the close of chapter 5, that the journal was "not confirmed
// as recovered" and the letter "not yet found", and the GM was shown that
// every turn after (arc run of 2026-12-26).
const ACT_SO_FAR_CHAPTER = 500;
const ACT_SO_FAR_CHARS = 2_400;
function actSoFar(campaignId: string, arc: StoryArc, closingIndex: number): string {
  const act = currentAct(arc);
  const saga = sagaIndexOf(arc);
  const earlier = listChapters(campaignId).filter(
    (chapter) => chapter.status === "closed" && chapter.index < closingIndex && chapter.act === act && (chapter.saga ?? 1) === saga,
  );
  const lines: string[] = [];
  let spent = 0;
  // The nearest chapters first when room runs short, then told in order.
  for (const chapter of [...earlier].reverse()) {
    const line = `Chapter ${chapter.index}, "${chapter.title}": ${(chapter.summary || chapter.highlights.join(" ")).slice(0, ACT_SO_FAR_CHAPTER)}`;
    if (spent + line.length > ACT_SO_FAR_CHARS) {
      break;
    }
    lines.unshift(line);
    spent += line.length;
  }
  return lines.length ? `Earlier chapters of this act, already played (what they hold is done, whatever the chapter that just closed says):\n${lines.join("\n")}` : "";
}

// The chapter a refresh reads. The seq range is there on a chapter row and
// lets the course check read how the chapter ended; without it the summary
// stands alone.
export type ClosedChapter = {
  index: number;
  title: string;
  summary: string;
  highlights: string[];
  seqStart?: number;
  seqEnd?: number | null;
};

// The arc's work at a chapter close, as the steps it is done in. Self-healing:
// a campaign that never got an arc (earlier failure, pre-feature campaign)
// generates one here instead, a pre-v2 arc gains its cast and event layers,
// a pre-v3 arc gains its saga tier, a finished act gets the next sketch
// detailed, and a finished saga rests. The course check (changeCourse) is
// one small call more at each close, and a close that turns the plan spends
// one planning call on it, at most once every few chapters.
//
// Each step is a job of its own on the storyteller's queue
// (src/lib/dm/chapter-upkeep.ts): it reads the arc as stored when it starts
// and stores what it made before it ends, so a player's turn that runs
// between two steps is never overwritten, and never waits for more than the
// step in flight. Before this the whole of it ran inside the turn that
// closed the chapter, and the table waited one to two and a half minutes
// for work none of its next turn needed (arc run of 2026-12-26).
export function arcUpkeepSteps(
  campaignId: string,
  closedChapter: ClosedChapter,
  // chapter-close.ts already showed the "End of Act" card when the arc was
  // visibly exhausted at the close; the recap is still written here.
  // `since` is when the closed chapter opened, for the fights it held.
  // `beside`: work of the caller's that goes beside the arc's, handed in only
  // where the model server can take two calls at once (side-by-side.ts). Then
  // the act's recap is written beside the refresh as well.
  options: { endAnnounced?: boolean; since?: string; beside?: () => Promise<void> } = {},
): Array<() => Promise<void>> {
  // What the steps hand each other: the arc as it stood before any of them
  // (what the table was last told of acts), the foes that fell, whether the
  // refresh was read, whether there is an arc of the engine's to keep, and the
  // act whose end the table has been told of ahead of the next one's plan.
  const shared: { before: StoryArc | null; fallenLine: string; refreshed: boolean; skip: boolean; told: ActRecap | null } = {
    told: null,
    before: null,
    fallenLine: "",
    refreshed: false,
    skip: false,
  };
  const step = (label: string, body: (arc: StoryArc) => Promise<StoryArc>) => async () => {
    if (shared.skip) {
      return;
    }
    try {
      const arc = getCampaignById(campaignId)?.storyArc;
      if (!arc) {
        return;
      }
      setDmStatus(campaignId, "plotting_arc");
      const next = await body(arc);
      if (next !== arc) {
        storeArc(campaignId, next, arc);
      }
    } catch (error) {
      console.error(`[arc] campaign ${campaignId}: the story arc could not be refreshed (${label})`, error);
    } finally {
      setDmStatus(campaignId, "idle");
    }
  };
  const refresh = async () => {
    try {
      const campaign = getCampaignById(campaignId);
      // Human-DM chapters close too (a beat or a typed narration gets them
      // there), and this is the cascade that would otherwise quietly plan,
      // enrich and rewrite an arc the DM never asked for. Their notes are not
      // the model's to edit.
      // That holds for an assisted table too: a person sits in the seat, and an
      // arc is theirs to ask for (the Story panel's generate), never one the
      // first chapter close plans behind their back.
      if (!campaign || !narratorIsAi(campaign.gameSettings.dmMode) || hasHumanDm(campaignSeats(campaign))) {
        shared.skip = true;
        return;
      }
      if (!campaign.storyArc) {
        shared.skip = true;
        await generateStoryArc(campaignId);
        return;
      }
      setDmStatus(campaignId, "plotting_arc");
      shared.before = campaign.storyArc;

      let arc = campaign.storyArc;
      if (needsEnrichment(arc)) {
        arc = await enrichStoryArc(campaignId, arc);
      }
      if (needsSagaUpgrade(arc)) {
        arc = await upgradeToSaga(campaignId, arc);
      }
      if (needsWaypoints(arc)) {
        arc = await fillWaypoints(campaignId, arc);
      }
      // A hero who joined with a long backstory, or one that was edited.
      const heroFacts = await withHeroFacts(askPlanner, campaignId, arc.heroFacts);
      if (heroFacts && heroFacts !== arc.heroFacts) {
        arc = { ...arc, heroFacts: [...heroFacts] };
      }

      const chapterLines = [
        `Chapter ${closedChapter.index} just closed: "${closedChapter.title}"`,
        closedChapter.summary ? `Summary: ${closedChapter.summary}` : "",
        closedChapter.highlights.length
          ? `Highlights:\n${closedChapter.highlights.map((line) => `- ${line}`).join("\n")}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");

      const worldArcLines = renderWorldArcsForPrompt(arc.worldArcs);
      const fallen = options.since ? fallenPlannedBosses(campaignId, arc, options.since) : [];
      shared.fallenLine = fallen.length
        ? `Foes killed in a fight this chapter that share a name with a boss the plan is still saving: ${fallen
            .map((boss) => `${boss.name} (${boss.villain ? "the villain of the whole main quest" : boss.act === null ? "the saga's final boss" : `act ${boss.act}'s boss`})`)
            .join("; ")}. If that is who died, the plan ahead cannot use them as written.`
        : "";
      const raw = await arcModelCall(
        campaignId,
        REFRESH_SYSTEM,
        [`Current arc:\n${renderArcForPrompt(arc)}`, worldArcLines, actSoFar(campaignId, arc, closedChapter.index), chapterLines, companyLine(campaignId), shared.fallenLine, tableTermsContext(campaignId)]
          .filter(Boolean)
          .join("\n\n"),
        "arc refresh",
        PLAN_SCHEMAS.refresh,
      );
      const delta = raw === null ? null : parseArcDeltaJson(raw);
      if (raw !== null && !delta && process.env.DM_DEBUG) {
        console.log("[dm-debug] arc refresh: unparseable reply:", raw.slice(0, 500));
      }
      shared.refreshed = Boolean(delta);
      if (arc !== campaign.storyArc) {
        storeArc(campaignId, arc, campaign.storyArc);
      }
      if (delta) {
        // What it says is finished is checked against the play first, and
        // the rest goes onto the arc as those checks left it.
        const checked = await settleRefreshClaims(campaignId, getCampaignById(campaignId)?.storyArc ?? arc, delta, threadsOnLog(campaignId));
        const stored = getCampaignById(campaignId)?.storyArc ?? arc;
        storeArc(campaignId, applyArcDelta(stored, checked, sameQuest(campaignId)), stored);
        settleCompany(campaignId, delta.company, chapterLines);
      }
      // A villain killed parts before their time: their successor has the plan
      // from here.
      const now = fallen.some((boss) => boss.villain) ? getCampaignById(campaignId)?.storyArc : null;
      if (now) {
        storeArc(campaignId, questVillainFell(now, fallen.map((boss) => boss.name), outOfTheStory(campaignId)), now);
      }
    } catch (error) {
      console.error(`[arc] campaign ${campaignId}: the story arc could not be refreshed`, error);
    } finally {
      setDmStatus(campaignId, "idle");
    }
  };
  // An act that is over is told as soon as it is: its recap, its milestone and
  // what it left to find. They waited behind the refresh, the course check and
  // the whole plan of the next act, three minutes after the "End of Act" card
  // (full epic run 2027-01-01, #46). The end of a saga stays with the last
  // step: how it ended is what the refresh and the course check find out.
  const ending = async () => {
    const campaign = getCampaignById(campaignId);
    const arc = campaign?.storyArc;
    if (shared.skip || shared.told || !campaign || !arc || !narratorIsAi(campaign.gameSettings.dmMode) || hasHumanDm(campaignSeats(campaign)) || sagaComplete(arc)) {
      return;
    }
    const { ended } = actTransition(arc, arc);
    if (!ended) {
      return;
    }
    try {
      const recap = await announceActEnd(campaignId, ended, Boolean(options.endAnnounced));
      shared.told = recap;
      // Put on the arc as it stands now: the refresh may have written it
      // while the recap was.
      const stored = getCampaignById(campaignId)?.storyArc;
      if (stored) {
        // What the act was about is settled off stage as well
        // (story-settled.ts), before the next one is planned.
        storeArc(campaignId, settleActEnd(campaignId, arc, recordActRecap(stored, recap), false), stored);
      }
    } catch (error) {
      console.error(`[arc] campaign ${campaignId}: the end of an act could not be told`, error);
    }
  };
  // Whether the plan ahead still fits never waits on the delta.
  const course = step("course", (arc) => changeCourse(campaignId, arc, closedChapter, shared.fallenLine));
  const { beside } = options;
  return [
    ...(beside && options.endAnnounced ? [() => sideBySide(refresh, ending)] : options.endAnnounced ? [ending, refresh] : [refresh, ending]),
    beside ? () => sideBySide(course, beside) : course,
    // Planning the next act never waits on the refresh delta either: an
    // unparseable delta on a finished act used to leave the arc exhausted,
    // and every chapter after that closed at the floor as a retry.
    step("next act", (arc) => planNextAct(campaignId, arc)),
    step("acts", async (arc) => {
      const told = await announceActs(campaignId, shared.before ?? arc, arc, Boolean(options.endAnnounced), shared.told);
      // Replenish the off-screen clocks only when none are live (so at most
      // once per act in practice); no-op while any world arc still ticks.
      return shared.refreshed ? ensureWorldArcs(campaignId, told) : told;
    }),
  ];
}

// An exhausted arc gets its next stretch of plot: the next sketched act when
// one is waiting, the next part of a main quest, or a whole-act extension for a saga-less arc whose upgrade
// has not landed. A saga played out gets none: it rests (arc-logic.ts
// restSaga) until the party lead says the story goes on, and its sequel is
// plotted then (continueStory below). Returns the arc unchanged when it
// still has open beats or planning fails.
async function planNextAct(campaignId: string, arc: StoryArc): Promise<StoryArc> {
  if (!arcExhausted(arc)) {
    return arc;
  }
  if (partsAhead(arc).length && sagaComplete(arc)) {
    // One part of the main quest is over and the villain is not: the next is
    // planned at once, with nobody asked whether the story should end here.
    return chainSaga(campaignId, arc);
  }
  if (sagaComplete(arc)) {
    return restSaga(arc, latestSeq(campaignId));
  }
  if (nextSketchAct(arc)) {
    return detailNextAct(campaignId, arc);
  }
  if (needsSagaUpgrade(arc)) {
    return extendStoryArc(campaignId, arc);
  }
  return arc;
}

// The party lead said the story goes on (src/lib/dm/story-ending.ts): the
// sequel saga is plotted from the finished one and announced. Runs on the
// campaign's DM queue. True when a new saga stands; false when the story was
// not at rest or the plan could not be written, in which case it rests on
// and the lead can ask again.
export async function continueStory(campaignId: string): Promise<boolean> {
  try {
    const campaign = getCampaignById(campaignId);
    if (!campaign?.storyArc || !storyRests(campaign.storyArc)) {
      return false;
    }
    setDmStatus(campaignId, "plotting_arc");
    let next = await chainSaga(campaignId, campaign.storyArc);
    if (next === campaign.storyArc || arcExhausted(next)) {
      console.warn(`[arc] campaign ${campaignId}: the next saga was not planned; the story rests on`);
      return false;
    }
    next = await announceActs(campaignId, campaign.storyArc, next, true);
    storeArc(campaignId, next, campaign.storyArc);
    // The lead's arc card reads the new saga as it lands.
    publishEphemeral(campaignId, "arc_updated", {});
    // The chapter in play belongs to the new saga's first act from here on.
    const open = getOpenChapter(campaignId);
    const stamped = open ? setChapterAct(open.id, currentAct(next), sagaIndexOf(next)) : null;
    if (stamped) {
      publishPersisted(campaignId, "chapter_updated", { chapter: stamped });
    }
    const withWorld = await ensureWorldArcs(campaignId, next);
    if (withWorld !== next) {
      storeArc(campaignId, withWorld, next);
    }
    return true;
  } catch (error) {
    console.error(`[arc] campaign ${campaignId}: the next saga could not be planned`, error);
    return false;
  } finally {
    setDmStatus(campaignId, "idle");
  }
}

// Mid-chapter retry of the planning that failed at the last chapter close
// (chapter-close.ts). A chapter that opens on an exhausted arc plans in
// place rather than closing again to reach the arc's upkeep, so a flaky arc
// model no longer produces a run of stub chapters. Returns true when the
// arc has a [NOW] beat again.
export async function planExhaustedArc(campaignId: string): Promise<boolean> {
  try {
    const campaign = getCampaignById(campaignId);
    if (
      !campaign?.storyArc ||
      !narratorIsAi(campaign.gameSettings.dmMode) ||
      !arcExhausted(campaign.storyArc)
    ) {
      return false;
    }
    setDmStatus(campaignId, "plotting_arc");
    let next = await planNextAct(campaignId, campaign.storyArc);
    if (next === campaign.storyArc || arcExhausted(next)) {
      return false;
    }
    next = await announceActs(campaignId, campaign.storyArc, next, true);
    storeArc(campaignId, next, campaign.storyArc);
    return true;
  } catch (error) {
    console.error(`[arc] campaign ${campaignId}: the next stretch of the arc could not be planned`, error);
    return false;
  } finally {
    setDmStatus(campaignId, "idle");
  }
}

// ---- Acts, as the table hears them (issue #31) ----

// The players never saw acts change: only "Chapter N" cards, while the
// act structure lived in the DM's secret arc. When a refresh or a
// mid-chapter plan finishes an act, the table gets an "End of Act" card and
// a spoiler-free recap in the log; when the next act has beats, an "Act N"
// card names it. Returns the arc with the recap recorded so the story tab,
// timeline and exports can show the saga's shape. `endAnnounced` means
// chapter-close.ts already put the end card up (the arc was exhausted at
// the close, so it knew before any model call).
async function announceActs(
  campaignId: string,
  before: StoryArc,
  after: StoryArc,
  endAnnounced: boolean,
  // The act whose end the table has read already, this same close.
  told: ActRecap | null = null,
): Promise<StoryArc> {
  const untold = (arc: StoryArc): StoryArc => (told ? { ...arc, actRecaps: arc.actRecaps.filter((recap) => recap.act !== told.act || recap.sagaIndex !== told.sagaIndex) } : arc);
  // The recap told is on the arc, whatever was written over it meanwhile.
  let next = told && !actRecapFor(after, told.act, told.sagaIndex) ? recordActRecap(after, told) : after;
  const transition = actTransition(untold(before), next);
  // The course check may find the saga over once the act's end was told: what
  // is left to say is how it ended, with the next part's plan standing or with
  // nothing planned after it.
  const sagaOver = told ? (sagaIndexOf(next) > told.sagaIndex ? transition.ended : sagaComplete(next) ? actTransition(untold(next), untold(next)).ended : null) : null;
  if (told) {
    next = sagaOver ? sagaEndsWith(campaignId, before, next, sagaOver, told) : next;
  } else if (transition.ended) {
    const ended = transition.ended;
    next = recordActRecap(next, await announceActEnd(campaignId, ended, endAnnounced));
    // What the act was about is settled off stage as well (story-settled.ts).
    next = settleActEnd(campaignId, before, next, ended.sagaEnded && !ended.part);
  }
  if (transition.began) {
    const began = transition.began;
    publishTitleCard(campaignId, {
      title: `Act ${romanNumeral(began.act)}`,
      ...(began.title ? { subtitle: began.title } : {}),
      tone: "act",
    });
    noteAtTable(
      campaignId,
      `Act ${romanNumeral(began.act)}${began.title ? `, "${began.title}",` : ""} begins${
        began.act !== 1 || !began.sagaTitle ? "" : began.part ? `: part ${began.part.part} of ${began.part.of} of "${began.part.quest}", "${began.sagaTitle}"` : `: the saga of "${began.sagaTitle}"`
      }.`,
    );
  }
  return next;
}

type ActEnd = NonNullable<ReturnType<typeof actTransition>["ended"]>;

// The line that closes an act at the table. What follows it is how it went, or
// how its saga ended.
function actEndLine(ended: ActEnd, title: string, rest: string): string {
  const numeral = romanNumeral(ended.act);
  const named = title ? `, "${title}",` : "";
  return ended.part
    ? `Act ${numeral}${named} comes to a close, and with it part ${ended.part.part} of ${ended.part.of} of "${ended.part.quest}": "${ended.sagaTitle}". ${rest}`
    : ended.sagaEnded && ended.sagaTitle
      ? `Act ${numeral}${named} comes to a close, and with it the saga of "${ended.sagaTitle}". ${rest}`
      : `Act ${numeral}${named} comes to a close. ${rest}`;
}

// An act's end as the table reads it: the card, the recap, the milestone and
// what the act left to find. Returns the recap to put on the arc.
async function announceActEnd(campaignId: string, ended: ActEnd, endAnnounced: boolean): Promise<ActRecap> {
  const written = await writeActRecap(campaignId, ended);
  if (!endAnnounced) {
    publishActEndCard(campaignId, ended.act, written.title);
  }
  noteAtTable(campaignId, actEndLine(ended, written.title, written.recap));
  // An act's end is a milestone: each hero is brought to the level the
  // story's pace calls for by now (src/lib/dm/story-xp.ts). A short story
  // paid a third of a level an act, and met its finale at the level it
  // began.
  const milestone = awardActMilestone(campaignId, ended.act, ended.sagaIndex);
  if (milestone) {
    noteAtTable(campaignId, milestone);
  }
  // And what the act left to find, where its boss did not already leave it
  // (src/lib/dm/hoard.ts).
  leaveActHoard(campaignId, "", ended.act, ended.sagaIndex);
  return { act: ended.act, sagaIndex: ended.sagaIndex, title: written.title, recap: written.recap };
}

// The saga that turned out to end with an act the table already read the end
// of.
function sagaEndsWith(campaignId: string, before: StoryArc, after: StoryArc, ended: ActEnd, told: ActRecap): StoryArc {
  noteAtTable(campaignId, actEndLine(ended, told.title, ended.resolution).trim());
  return settleActEnd(campaignId, before, after, ended.sagaEnded && !ended.part);
}

// The "End of Act" card. Exported for chapter-close.ts, which shows it
// before the refresh when the arc is already exhausted at the close.
export function publishActEndCard(campaignId: string, act: number, title: string) {
  publishTitleCard(campaignId, {
    title: `End of Act ${romanNumeral(act)}`,
    ...(title ? { subtitle: title } : {}),
    tone: "act",
  });
}

const ACT_RECAP_SYSTEM = `You are closing an act of an ongoing D&D 5e campaign for the PLAYERS. Return STRICT JSON only, no code fences, shaped: {"title": string, "recap": string}. title: an evocative, spoiler-free name for the act that just ended, two to five words, no surrounding quotes. recap: two to four sentences in the past tense, addressed to the party as "you", covering only what the party witnessed and did, as the chapters tell it: who was where, and who found, freed, fought or killed whom, exactly as it is there. Tell the act's biggest fight when it had one. Never hidden plans, secret motives, or what lies ahead.`;

// One small call per act. Any failure falls back to the chapters' own
// highlights so the card and the log never wait on the model.
async function writeActRecap(
  campaignId: string,
  ended: { act: number; sagaIndex: number; title: string; resolution: string },
): Promise<{ title: string; recap: string }> {
  const campaign = getCampaignById(campaignId);
  const closed = listChapters(campaignId).filter((chapter) => chapter.status === "closed");
  const own = closed.filter(
    (chapter) => chapter.act === ended.act && (chapter.saga ?? 1) === ended.sagaIndex,
  );
  // Chapters sealed before acts were stamped carry no act: the last few
  // closed chapters stand in for them.
  const pool = own.length ? own : closed.slice(-6);
  const fallback = {
    title: ended.title || "",
    recap:
      ended.resolution ||
      pool
        .map((chapter) => chapter.highlights[0])
        .filter(Boolean)
        .slice(-4)
        .join(" ") ||
      "The act came to a close.",
  };
  if (
    !campaign ||
    !pool.length ||
    !isStageEnabled(campaign.gameSettings.stages, "chapterSummary")
  ) {
    return fallback;
  }
  const source = pool
    .map(
      (chapter) =>
        `Chapter ${chapter.index}: ${chapter.title || "Untitled"}\n${
          chapter.summary || chapter.highlights.join(" ")
        }`,
    )
    .join("\n\n")
    .slice(-12_000);
  // The act's stretch of play, and what the server recorded of it.
  const from = pool[0].seqStart;
  const to = pool.at(-1)!.seqEnd ?? latestSeq(campaignId);
  const told = playSince(campaignId, from, to);
  const ends = listMessagesInSeqRange(campaignId, from, to).filter((message) => message.authorType !== "system");
  const record = stretchRecord(campaignId, { seq: from, at: ends[0]?.createdAt ?? pool[0].createdAt }, { seq: to, at: ends.at(-1)?.createdAt ?? "" });
  const fights = greatestFight(record.fights);
  // The act tells its greatest fight, and may speak of any.
  const falls = record.fights.flatMap((fight) => fight.falls);
  const others = falls.filter((fall) => fall.by && !fights.some((fight) => fight.falls.includes(fall))).slice(0, 12);
  const facts = [recordBlock({ ...record, fights }), others.length ? `In its other fights: ${others.map(fallFact).join("; ")}.` : ""].filter(Boolean).join("\n");
  const known = [facts, `Its chapters:\n${source}`].filter(Boolean).join("\n\n");
  // The refresh that ended the act wrote this before anyone held it to the record.
  fallback.recap = killsPutRight(campaign, fallback.recap, falls);
  const resolution = killsPutRight(campaign, ended.resolution, falls);
  try {
    const { message, error } = await trackUtilityCall(campaignId, "act", () =>
      requestUtilityMessage(
        campaign.settings,
        [
          { role: "system", content: withLanguage(ACT_RECAP_SYSTEM, campaign.gameSettings.tableLanguage) },
          {
            role: "user",
            content: `Act ${romanNumeral(ended.act)}${ended.title ? ` ("${ended.title}")` : ""} has just ended.${
              resolution ? ` How it ended: ${resolution}` : ""
            }\n\n${known}`,
          },
        ],
        { meta: { task: "act_recap" }, timeoutMs: arcTextTimeoutMs() },
      ),
    );
    if (error) {
      return fallback;
    }
    const parsed = parseActRecapJson(
      stripReasoningArtifacts(typeof message?.content === "string" ? message.content : ""),
    );
    if (parsed.recap) {
      const lines = passageLines(parsed.recap.match(/[^.!?。]+[.!?。]+/g)?.slice(0, 6) ?? [parsed.recap], told, campaign, { passageChars: 500, totalChars: 4_000, perStep: 2 });
      parsed.recap = await trueToRecord(campaign, parsed.recap, {
        owed: fights,
        fights: record.fights,
        own: `${source}\n${resolution}`,
        sources: [known, ended.title, ended.resolution, ...told.map((line) => line.content), ...toldBefore(campaign), ...listSheets(campaignId).map((sheet) => sheet.name)].join("\n"),
        passages: `${facts}\n\n${source.slice(-5_000)}${lines.length ? `\n\nPassages of the play:\n${lines.join("\n")}` : ""}`,
        proofread: true,
      });
    }
    // The act keeps the name its card opened with: a table was welcomed to
    // "The Halfway Cistern" and told "The Singer in the Jars" had ended.
    return { title: fallback.title || parsed.title, recap: parsed.recap || fallback.recap };
  } catch {
    return fallback;
  }
}

function noteAtTable(campaignId: string, content: string) {
  const seq = tableNoteSeq(campaignId);
  const message = insertCampaignMessage({ campaignId, seq, authorType: "system", glyph: "cue-bell", content });
  publishWithSeq(campaignId, seq, "message_added", { message });
}
