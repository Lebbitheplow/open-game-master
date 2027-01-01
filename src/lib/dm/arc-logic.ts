import { stripReasoningArtifacts } from "../story-prompt.ts";
import {
  applyWorldArcUpdates,
  normalizeWorldArcs,
  type WorldArc,
  type WorldArcUpdate,
} from "./world-arc-logic.ts";
import { RENDER_EVENT_CHARS, selectPendingEvents, type ArcTrace, type SceneCues } from "./arc-relevance.ts";
import { containsPhrase, textKey } from "../language/text-logic.ts";
import { keptMark } from "./arc-secrets-logic.ts";
import {
  normalizeMainQuest,
  normalizeVillain,
  partNow,
  partsAhead,
  renderMainQuest,
  villainAfter,
  beatenFace,
  villainAmong,
  villainFace,
  villainFell,
  villainLine,
  villainStep,
  type MainQuest,
  type Villain,
} from "./main-quest-logic.ts";
import { normalizeHeroFacts, type HeroFacts } from "./hero-facts-logic.ts";
import { parseJsonLeniently } from "./lenient-json.ts";
import { ARTICLE, TITLE_WORDS } from "./person-name-logic.ts";
import { normalizeCreatureType, type CreatureType } from "../bestiary/creature-type.ts";

// Pure story-arc logic, kept free of alias imports so node test scripts
// (scripts/test-arc.mjs) can load it directly. The arc is the DM's secret
// spine, in three tiers: a campaign-spanning saga (act sketches with planned
// bosses and allies, detailed lazily as the party reaches each act), the
// current act's main beats, and quest-scale sub-arcs. Refreshes apply small
// clamped deltas, never full rewrites, so a confused model can stall the arc
// but can never thrash it.
//
// Beat TEXT is immutable once settled. Play reaches the spine through
// annotations (a beat's `detail`), skipped beats, fired/dropped events, and
// new cast. The one exception is a clamped rewrite of a not-yet-played beat
// in the current act, for when the table killed or permanently altered the
// thing the beat depends on; future acts adapt through their sketches
// instead, because their beats do not exist yet.
//
// The plan follows the table, never the reverse. Small deltas are for a
// story that bent the plan; a story that overtook it gets the rest plotted
// again (applyReplot), and one that ended its central conflict early is
// concluded on the spot so the sequel can be plotted (concludeSaga). Which
// of the three a chapter was is worked out from a few plain facts about
// the play (courseFromCheck). Both
// leave every played beat as the record it is and settle the unplayed ones
// as skipped; neither can happen more than once every few chapters
// (courseMayChange), which is what keeps a confused model from thrashing.

export type BeatStatus = "pending" | "active" | "done" | "skipped";

export type ArcBeat = {
  text: string;
  status: BeatStatus;
  // 1-based act this beat belongs to; v1 arcs migrate to act 1.
  act: number;
  // Accreted from play: what the table actually did around this beat.
  detail?: string;
  // The steps the party must take before this beat can land (issue #31):
  // written with the beat, ticked by the server from the DM's own tool
  // calls (waypoint-tick.ts) or by the judge, and shown to the DM as a
  // checklist under [NOW]. A beat without them is gated by nothing and
  // completes the old way.
  waypoints?: Waypoint[];
  // On the saga's last beat: the line of the story by which everything in it
  // had been told. The beat closes once the players have posted after it
  // (waypoint-logic.ts lastBeat), so a story never ends over their heads.
  readyAt?: number;
  // The storyboard card this beat was compiled from (issue #301), so the
  // card's full text stays reachable (read_card) after the line was cut to
  // BEAT_CAP. Absent on beats a model wrote.
  cardId?: string;
};

// What kind of thing a waypoint waits for, which decides which tool call
// can tick it: a place reached (move_party, update_location), a person
// spoken with (set_npc, npc_reaction, social_check), a thing obtained
// (grant_item, buy_item), a quest objective (tick_objective), a foe beaten
// (end_encounter), or anything else, which only the judge can settle.
export const WAYPOINT_KINDS = ["place", "npc", "item", "objective", "fight", "narrative"] as const;
export type WaypointKind = (typeof WAYPOINT_KINDS)[number];
// `fight`: on a fight step, the fight (an encounter's id) that ticked it, so
// that one fight is never counted for the fight of a later beat as well.
export type Waypoint = { kind: WaypointKind; text: string; done: boolean; fight?: string };

export type SubArc = {
  // Server-allocated ("sa1", "sa2", ...); the refresh delta targets these.
  id: string;
  // name and goal are player-safe and feed the quest log.
  name: string;
  goal: string;
  // DM-only: how this thread ties back to the main arc.
  hook: string;
  // DM-only: 2-4 expected beats.
  beats: string[];
  status: "pending" | "active" | "resolved" | "abandoned";
  resolution?: string;
  // A thread kept off the party's quest log until the story says one of
  // these words (holdSpoilerThreads below): the villain's name, a later
  // act's boss or place. Pending while it is held.
  heldFor?: string[];
};

export type ArcEventKind =
  | "npc_encounter"
  | "ally"
  | "twist"
  | "betrayal"
  | "deadline"
  | "discovery"
  | "setpiece";

// A planned special moment. Triggers are SOFT: the DM fires one when the
// fiction naturally reaches it, and holds, adapts, or drops it otherwise.
export type ArcEvent = {
  // Server-allocated ("ev1", "ev2", ...).
  id: string;
  kind: ArcEventKind;
  name: string;
  // DM-only: what actually happens.
  detail: string;
  // DM-only: the condition that invites it, in fiction terms.
  trigger: string;
  // Soft placement only; never enforced.
  actHint: number | null;
  // Optional link into the cast.
  castId?: string;
  // The storyboard card the moment came from (issue #301); see ArcBeat.
  cardId?: string;
  status: "pending" | "fired" | "dropped";
};

// A recurring NPC the arc plans around. Distinct from the npcs table, which
// holds server-authoritative attitude once they actually appear in play.
export const CAST_STANCES = ["ally", "neutral", "enemy"] as const;
export type CastStance = (typeof CAST_STANCES)[number];

export type ArcNpc = {
  // Server-allocated ("np1", "np2", ...).
  id: string;
  name: string;
  role: string;
  // DM-only: what they want.
  agenda: string;
  // How they stand to the party when they first meet. Missing on a plan
  // written before plans said it (plannedAttitude reads the rest then).
  stance?: CastStance;
  // Accreted from play.
  notes?: string;
  status: "active" | "gone";
};

// The lead's campaign-length setting scales how far the saga plans ahead.
// Kept string-compatible with the schema enum in game-settings.ts without
// importing it, so this module stays alias-free for the test scripts.
export type CampaignLength = "short" | "standard" | "epic";

export type LengthProfile = {
  minActs: number;
  maxActs: number;
  // Prompt-ready phrasings, so every generation prompt scales consistently.
  actsText: string;
  subArcsText: string;
  // How much an act holds: its beats, and how many of them can come to a
  // fight at a table that takes fights. An act of a full campaign was three
  // short scenes and over in nine replies.
  minBeats: number;
  maxBeats: number;
  minFights: number;
};

export function lengthProfile(length: CampaignLength): LengthProfile {
  switch (length) {
    case "short":
      return { minActs: 3, maxActs: 3, actsText: "exactly 3", subArcsText: "2 to 3", minBeats: 3, maxBeats: 5, minFights: 1 };
    // An epic campaign is a main quest of several such sagas
    // (main-quest-logic.ts partProfile); this is one saga of it, for a
    // campaign whose quest could not be plotted.
    case "epic":
      return { minActs: 6, maxActs: 8, actsText: "6 to 8", subArcsText: "4 to 5", minBeats: 5, maxBeats: 7, minFights: 2 };
    default:
      return { minActs: 5, maxActs: 6, actsText: "5 or 6", subArcsText: "3 to 4", minBeats: 4, maxBeats: 6, minFights: 2 };
  }
}

// A boss as a plan names it. `kind` is what sort of creature it is, one of
// the engine's creature types (bestiary/creature-type.ts), picked by the
// planner: with it the plan's foe is made as that kind of creature when the
// fight comes (planned-foes-logic.ts). Absent on plans written before it.
export type PlannedBoss = { name: string; detail: string; kind?: CreatureType };

// One act of the saga plan. Only the current and past acts have real beats;
// a future act lives as this sketch until the party reaches it, when the
// act-detail pass turns it into beats using what actually happened. That is
// the saga's improv margin: distant plans stay one revisable line.
export type ActSketch = {
  // Aligns with ArcBeat.act once the act is detailed.
  act: number;
  // One line: what this act accomplishes. DM-only: it names the plan.
  milestone: string;
  // A short, spoiler-free name for the act, fit for the players' title card
  // ("The Drowned Road"). Optional: arcs written before acts were announced
  // have none, and their cards read "Act II" alone.
  title?: string;
  // Where the act is set. Asked for so that each act is somewhere of its
  // own: a saga planned without it was one dungeon cut into four stages.
  // Optional: sketches written before it have none.
  place?: string;
  // The major set-piece fight the act builds toward.
  boss: PlannedBoss | null;
  // 0-2 planned companion/ally encounters for the act.
  allies: string[];
  // 0-2 ways the act touches a party member's abilities, pets, or backstory.
  hooks: string[];
  // Where the act's treasure lies, written with its beats (hoard.ts has what
  // is in it). Without it the hoard of three acts running dropped out of the
  // line that closed the act, and nobody in the story ever found it (full
  // epic run, #38).
  treasure?: string;
  status: "sketch" | "detailed" | "done";
};

// The campaign-spanning tier above the acts. When a saga concludes, a sequel
// saga replaces it and the old one joins priorSagas, so a table can keep
// playing indefinitely.
export type Saga = {
  title: string;
  plannedActs: number;
  // One per act, including detailed/done acts (their milestone keeps the
  // finished-act render to one line).
  sketches: ActSketch[];
  finaleBoss: PlannedBoss | null;
  // 1 = the campaign's first saga, 2+ = sequels.
  sagaIndex: number;
  // Each saga already played, with who it was against and the fight it
  // built toward: a sequel's plan replaces the old one, and without these a
  // record of a continued campaign could name the villain of its last saga
  // only (src/lib/export/campaign-data-logic.ts `earlier`). Absent on
  // sagas concluded before they were kept.
  priorSagas: Array<{ title: string; resolution: string; antagonist?: string; finaleBoss?: PlannedBoss | null }>;
  // How the table ended this saga's central conflict before its planned
  // last act (concludeSaga), in one line. The sequel chain reads it and
  // then replaces the saga; absent while a saga is in play, and on one
  // played through to its finale.
  concluded?: string;
  // The chapter at whose close the plan last changed course (a re-plot or
  // an early conclusion); courseMayChange spaces the next one from it.
  turnedAt?: number;
  // The saga is played out and the story rests: nothing new is planned
  // until the party lead says the story goes on (restSaga). `since` is the
  // last line of play when the saga was found finished, which is where the
  // homecoming begins and what the lead's question is timed from.
  rest?: { since: number };
};

// Whether the plan AHEAD still fits the story: it holds; the table already
// did, solved or left behind what the acts ahead are about, with the
// central conflict still open; or the table ended that conflict outright,
// whatever act it is.
export type ArcCourse = "holds" | "overtaken" | "concluded";

// What the course check reports at a chapter close (arc.ts checkCourse):
// plain facts about the play, one question each. The verdict is worked out
// from them here (courseFromCheck), never asked for as a word: asked for
// the word at the end of the refresh's long reply, a small model said the
// plan held over a dead villain and a settled crisis.
export type CourseCheck = {
  antagonistDefeated: boolean;
  stakesSettled: boolean;
  // The acts still ahead: could each still be played as written?
  acts: Array<{ act: number; state: "ahead" | "done" | "moot"; quote?: string }>;
  // The line of the play each answer stands on. The server looks them up and
  // an answer without one changes nothing (provenCourse).
  antagonistQuote?: string;
  stakesQuote?: string;
  // One line on what the party did, for the planner that takes it from here.
  note: string;
};

export type StoryArc = {
  version: 3;
  premise: string;
  stakes: string;
  // Who this saga is against, in one line that opens on their name. In a
  // main quest that is the part's own enemy, and the villain is behind them.
  antagonist: string;
  // Who is behind it all, with their plan (main-quest-logic.ts). Absent on
  // arcs planned before a plan had to name one.
  villain?: Villain;
  // The long quest this saga is one part of. Absent on every campaign but an
  // epic one.
  mainQuest?: MainQuest;
  // Ordered main beats across `acts` acts; the last act escalates into the
  // finale. Grown an act at a time as the party reaches each saga sketch.
  beats: ArcBeat[];
  // Highest act number written so far.
  acts: number;
  finale: string;
  // null = a pre-v3 arc awaiting the one-time saga upgrade pass.
  saga: Saga | null;
  cast: ArcNpc[];
  events: ArcEvent[];
  subArcs: SubArc[];
  // Off-screen clocks advancing on background dice (world-arc-logic.ts).
  // Additive: [] on every arc that predates the world-simulation engine.
  worldArcs: WorldArc[];
  // What the table was told when each act ended (issue #31): the name on
  // the card and the spoiler-free recap, kept so the story tab, timeline
  // and exports can show the saga's shape. Additive: [] on older arcs.
  actRecaps: ActRecap[];
  // The heroes' long backstories as facts, for whoever plans and runs the
  // story (hero-facts-logic.ts). Absent where every one is short.
  heroFacts?: HeroFacts[];
  updatedAt: string;
};

export type ActRecap = {
  act: number;
  // Acts renumber from 1 in each sequel saga, so the pair is the key.
  sagaIndex: number;
  title: string;
  recap: string;
};

export type ArcDelta = {
  // 1-based main-beat numbers now completed.
  beatsDone: number[];
  // 1-based main-beat numbers play made moot; they advance like done beats
  // so a drifted campaign never stalls on a [NOW] nobody will reach.
  beatsSkipped: number[];
  // Table-specific colour appended to a beat. Never changes its text.
  beatAnnotations: Array<{ beat: number; detail: string }>;
  // 1-based "you are here" beat; null lets the server pick.
  activeBeat: number | null;
  subArcUpdates: Array<{ id: string; status: SubArc["status"]; resolution?: string }>;
  newSubArcs: Array<Pick<SubArc, "name" | "goal" | "hook" | "beats">>;
  eventsFired: string[];
  eventsDropped: string[];
  newEvents: Array<Omit<ArcEvent, "id" | "status">>;
  castUpdates: Array<{ id: string; notes?: string; status?: ArcNpc["status"] }>;
  newCast: Array<Omit<ArcNpc, "id" | "status">>;
  // In-place text replacement of a pending/active beat in the CURRENT act,
  // for when play invalidated what the beat depends on. Indices never shift.
  beatRewrites: Array<{ beat: number; text: string }>;
  // Revisions to future (still-sketch) acts; boss null clears a planned boss
  // the players already dealt with.
  sketchUpdates: Array<{
    act: number;
    milestone?: string;
    boss?: PlannedBoss | null;
    allies?: string[];
  }>;
  // Chapter-close stance judgments for the off-screen world arcs; ignoring
  // or fleeing may carry a permanent consequence.
  worldArcUpdates: WorldArcUpdate[];
  // Who of the people met goes on with the party, and who stayed behind and
  // where (company-at-close.ts). Not the plan's to keep.
  company?: Array<{ name: string; with: boolean; where: string }>;
};

// The rest of a saga plotted again from what is true now, after the table
// overtook the plan (arc.ts replotSaga): the acts still to come, as
// sketches. The act-detail pass then writes the first of them into beats,
// as it does for every act the party reaches.
export type ArcReplot = {
  sketches: Array<Pick<ActSketch, "milestone" | "title" | "place" | "boss" | "allies" | "hooks">>;
  stakes?: string;
  antagonist?: string;
  finale?: string;
  finaleBoss: PlannedBoss | null;
  // Ids of still-pending planned events the new plan keeps; the old plan's
  // other moments go with it.
  keepEvents: string[];
  newCast: Array<Omit<ArcNpc, "id" | "status">>;
};

// A saga as its planner plots it, before act 1 has beats (arc.ts
// sagaFromPlan). The plan and the opening act are two replies: asked for
// both at once, the default local model wrote "act 1's beats" as the whole
// saga in miniature, one beat per act with the villain's fall the last of
// them, which is a saga a table then finished in an evening.
export type SagaPlan = {
  // The reply as parsed, for parseSagaJson once the opening act joins it.
  record: Record<string, unknown>;
  title: string;
  premise: string;
  stakes: string;
  antagonist: string;
  villain?: Villain;
  finale: string;
  sketches: ActSketch[];
  finaleBoss: PlannedBoss | null;
};

// Act 1 as its own reply: the beats, and the saga's planned moments.
export type OpeningAct = { beats: Array<{ text: string; waypoints: Waypoint[] }>; events: unknown[]; treasure: string };

// A whole new act, appended when the party plays past the current finale.
export type ArcExtension = {
  beats: string[];
  // Index-aligned with beats; missing or empty means an ungated beat.
  beatWaypoints?: Waypoint[][];
  finale: string;
  antagonist?: string;
  newEvents: Array<Omit<ArcEvent, "id" | "status">>;
};

// The one-time v1 -> v2 upgrade payload: layers only, never beat text.
export type ArcEnrichment = {
  cast: Array<Omit<ArcNpc, "id" | "status">>;
  events: Array<Omit<ArcEvent, "id" | "status">>;
  // 1-based beat number -> act number.
  beatActs: Array<{ beat: number; act: number }>;
};

// The act-detail pass: the next sketch becomes a real act of beats, grown
// out of what the table actually did on the way here.
export type ActDetail = {
  beats: string[];
  // Index-aligned with beats; missing or empty means an ungated beat.
  beatWaypoints?: Waypoint[][];
  // Optionally revised sketch milestone, when play changed the act's shape.
  milestone?: string;
  // The act's player-safe name for its title card.
  title?: string;
  // Where the act's treasure lies (ActSketch).
  treasure?: string;
  finale: string;
  // The act's planned boss as a set-piece event the DM steers toward.
  bossEvent: Omit<ArcEvent, "id" | "status"> | null;
  newEvents: Array<Omit<ArcEvent, "id" | "status">>;
  newCast: Array<Omit<ArcNpc, "id" | "status">>;
  // The act's own side quest, when its planner wrote one.
  sideQuest?: Pick<SubArc, "name" | "goal" | "hook" | "beats">;
};

// The one-time v2 -> v3 upgrade payload: the saga wrapper plus sketches for
// the acts still ahead. Existing acts are synthesized from their own beats.
export type SagaUpgrade = {
  title: string;
  plannedActs: number;
  sketches: Array<Pick<ActSketch, "act" | "milestone" | "title" | "place" | "boss" | "allies" | "hooks">>;
  finaleBoss: PlannedBoss | null;
};

// Storage caps. A storyboard holds up to 120 cards (src/lib/workshop/
// board.ts MAX_BEATS), and every one of them can be a beat or a planned
// moment, so the arc keeps more than a board can send (issue #301): the
// prompt is bounded by the RENDER budgets below, never by throwing authored
// prep away. A model writes at most MAX_ACT_BEATS per act and MAX_NEW_EVENTS
// per refresh, so these caps only ever bind on imported boards.
const MAX_BEATS = 160;
const MAX_ACT_BEATS = 8;
const MAX_ACTS = 8;
const MAX_PRIOR_SAGAS = 3;
const MAX_BEAT_REWRITES = 2;
const MAX_SKETCH_UPDATES = 2;
const MAX_SKETCH_EXTRAS = 2;
const MAX_SUB_ARCS = 16;
const MAX_NEW_SUB_ARCS = 2;
const MAX_EVENTS = 160;
const MAX_NEW_EVENTS = 2;
// Chapters that must close between two changes of course.
const COURSE_CHANGE_SPACING = 2;
const MAX_CAST = 12;
const MAX_NEW_CAST = 2;
const MAX_ANNOTATIONS = 3;
const FIELD_CAP = 300;
const BEAT_CAP = 220;
const DETAIL_CAP = 200;
const ACT_TITLE_CAP = 60;
const QUOTE_CAP = 600;
const ACT_RECAP_CAP = 1_200;
const MAX_ACT_RECAPS = 40;
const SUB_ARC_STATUSES: SubArc["status"][] = ["pending", "active", "resolved", "abandoned"];
export const EVENT_KINDS: ArcEventKind[] = [
  "npc_encounter",
  "ally",
  "twist",
  "betrayal",
  "deadline",
  "discovery",
  "setpiece",
];

// Render budgets: the arc shares GAME STATE with sheets, the encounter, and
// the map, so every list is bounded.
const RENDER_OPEN_SUB_ARCS = 4;

// The open sub-arcs the arc render lists for the GM. Each is a quest on the
// party's log (db/quests.ts syncArcQuests), and the quest block in GAME STATE
// (prompt.ts) lists the arc's quests that are not here: an arc holds up to
// MAX_SUB_ARCS, and a fifth open thread was on the party's log while the GM
// saw it nowhere, so it could never be settled (issue 1318).
export function renderedOpenSubArcs(arc: StoryArc): SubArc[] {
  return arc.subArcs.filter((subArc) => subArc.status === "active" || subArc.status === "pending").slice(0, RENDER_OPEN_SUB_ARCS);
}
const RENDER_CAST = 6;
const RENDER_FUTURE_SKETCHES = 3;
// The window of main beats around [NOW] (issue #301): a board act can run to
// a hundred beats, and the ones far behind or far ahead are tokens spent on
// a road the party is not on. A model act has at most MAX_ACT_BEATS, so an
// ordinary arc renders whole.
const RENDER_BEATS_BEHIND = 3;
const RENDER_BEATS_AHEAD = 8;
const RENDER_FUTURE_ACT_BEATS = 3;

// The caps, for the import planner's preflight (src/lib/workshop/
// import-board.ts): a board that would not fit is named before the button.
export const ARC_LIMITS = { beats: MAX_BEATS, events: MAX_EVENTS } as const;

function str(value: unknown, cap = FIELD_CAP): string {
  return String(value ?? "").trim().slice(0, cap);
}

// A beat as the planner writes it: a bare sentence, or a sentence with the
// waypoints the party must reach first. Both shapes parse, so a model that
// ignores the waypoint field still yields a working act.
type BeatPlan = { text: string; waypoints: Waypoint[] };

export const MAX_WAYPOINTS_PER_BEAT = 4;
const WAYPOINT_CAP = 120;

export function normalizeWaypoints(raw: unknown): Waypoint[] {
  const out: Waypoint[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    const fields =
      typeof entry === "string"
        ? { text: entry }
        : typeof entry === "object" && entry !== null
          ? (entry as Record<string, unknown>)
          : null;
    const text = str(fields?.text, WAYPOINT_CAP);
    if (!text) {
      continue;
    }
    const kind = String(fields?.kind ?? "").trim().toLowerCase();
    out.push({
      kind: (WAYPOINT_KINDS as readonly string[]).includes(kind) ? (kind as WaypointKind) : "narrative",
      text,
      done: fields?.done === true,
      ...(fields?.done === true && typeof fields.fight === "string" && fields.fight ? { fight: fields.fight.slice(0, 64) } : {}),
    });
    if (out.length >= MAX_WAYPOINTS_PER_BEAT) {
      break;
    }
  }
  return out;
}

// A planner's fight steps come after its places and people: the DM reads the
// checklist in order, and a fight listed first got fought before anyone in
// the scene had spoken.
function fightsLast(waypoints: Waypoint[]): Waypoint[] {
  return [...waypoints.filter((waypoint) => waypoint.kind !== "fight"), ...waypoints.filter((waypoint) => waypoint.kind === "fight")];
}

// An act's boss is its climax, not its opening scene (a table met act 1's
// boss three messages into the campaign, over a question to the village
// elder), so a fight step naming the boss never stays on the act's opening
// beat. Where it goes is the beat that confronts the boss: one whose own
// sentence names it. It used to go to the act's last beat whatever that beat
// was, and an act that ended on its aftermath ("Saving Marin reveals...")
// had the fight moved off "the party confronts the Undertide" onto the beat
// after it (full campaign run, 2026-12-26). With no beat naming the boss the
// last beat is still the place. One step is kept, however many were written.
// `ensure`: the saga's last act must face its final boss, so the step is
// written when no beat of the act carries it.
// Runs on beats a planner just wrote, never on a lead's or a board's.
export function seatBossFight(beats: ArcBeat[], act: number, boss: string, options: { ensure?: boolean } = {}): void {
  if (!textKey(boss)) {
    return;
  }
  const isBoss = (waypoint: Waypoint) =>
    waypoint.kind === "fight" &&
    (containsPhrase(waypoint.text, boss) || containsPhrase(boss, waypoint.text));
  const actBeats = beats.filter((beat) => beat.act === act && beat.status !== "done" && beat.status !== "skipped");
  if (!actBeats.length) {
    return;
  }
  const fights = (beat: ArcBeat) => (beat.waypoints ?? []).some(isBoss);
  const names = (beat: ArcBeat) => containsPhrase(beat.text, boss);
  // Never the opening beat of an act that has another.
  const later = actBeats.length > 1 ? actBeats.slice(1) : actBeats;
  const seat =
    later.findLast((beat) => fights(beat) && names(beat)) ??
    later.findLast((beat) => names(beat)) ??
    actBeats[actBeats.length - 1];
  const written = actBeats.flatMap((beat) => (beat.waypoints ?? []).filter(isBoss));
  if (!written.length && !options.ensure) {
    return;
  }
  const step: Waypoint = (seat.waypoints ?? []).find(isBoss) ?? (written[0] ? { ...written[0], done: false } : { kind: "fight", text: str(boss, WAYPOINT_CAP), done: false });
  for (const beat of actBeats) {
    const kept = (beat.waypoints ?? []).filter((waypoint) => !isBoss(waypoint));
    if (beat === seat) {
      // A full beat gives up its last step for the fight the act turns on.
      beat.waypoints = [...kept.slice(0, MAX_WAYPOINTS_PER_BEAT - 1), step];
    } else if (kept.length) {
      beat.waypoints = kept;
    } else {
      delete beat.waypoints;
    }
  }
}

// A beat a model wrote as a string holding the beat's own JSON
// ('{ "text": "...", "waypoints": [...] }'), which otherwise became the
// beat's text, braces and all.
function unwrapBeat(entry: unknown): unknown {
  if (typeof entry !== "string" || !/^\s*\{[\s\S]*\}\s*$/.test(entry)) {
    return entry;
  }
  try {
    const parsed = JSON.parse(entry) as unknown;
    return typeof parsed === "object" && parsed !== null && "text" in parsed ? parsed : entry;
  } catch {
    return entry;
  }
}

// A beats entry that is a waypoint: a waypoint's kind, and no steps of its
// own. A model that left out the opening of two beats (`{"text": ...,
// "waypoints": [`) and went straight on with their steps wrote six of
// these into the beats list, and read as beats they made an act of "Ferryman
// Corl, who rows the party back" and "Maerin's final letter", with no beat
// that reached the villain (act 3 of a full campaign, 2026-12-26).
function looseWaypoint(entry: unknown): boolean {
  if (typeof entry !== "object" || entry === null) {
    return false;
  }
  const fields = entry as Record<string, unknown>;
  return (
    typeof fields.kind === "string" &&
    (WAYPOINT_KINDS as readonly string[]).includes(fields.kind.trim().toLowerCase()) &&
    !("waypoints" in fields)
  );
}

// Whether a list of beats as a planner wrote it holds such an entry: the
// text of the beats those steps belonged to is gone, so no repair gives the
// act back, and the reply is read as unreadable for its planner to be asked
// again (arc.ts askPlanner).
function reshapedBeats(value: unknown): boolean {
  return Array.isArray(value) && value.some((entry) => looseWaypoint(unwrapBeat(entry)));
}

//
// A step says one thing that has happened or has not. "Muriella says that
// Eelpie bought the plates \u2014 and that the tide-singers know what the island
// asked for" was ticked on its first half, and the second was never told.
function oneFact(step: Waypoint): Waypoint {
  const first = step.kind === "narrative" ? step.text.split(/;|\s[\u2013\u2014]\s/)[0].trim() : "";
  return first.split(/\s+/).length >= 4 ? { ...step, text: first } : step;
}

function beatPlans(value: unknown, max: number): BeatPlan[] {
  const out: BeatPlan[] = [];
  for (const raw of Array.isArray(value) ? value : []) {
    const entry = unwrapBeat(raw);
    const fields =
      typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : null;
    const text = typeof entry === "string" ? str(entry, BEAT_CAP) : str(fields?.text, BEAT_CAP);
    if (!text) {
      continue;
    }
    out.push({ text, waypoints: fightsLast(normalizeWaypoints(fields?.waypoints).map(oneFact)) });
    if (out.length >= max) {
      break;
    }
  }
  return out;
}

function strList(value: unknown, max: number, cap = FIELD_CAP): string[] {
  return Array.isArray(value)
    ? value.map((entry) => str(entry, cap)).filter(Boolean).slice(0, max)
    : [];
}

function posInt(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : null;
}

function nextId(prefix: string, existing: Array<{ id: string }>): string {
  const pattern = new RegExp(`^${prefix}(\\d+)$`);
  let highest = 0;
  for (const entry of existing) {
    const match = pattern.exec(entry.id);
    if (match) {
      highest = Math.max(highest, Number(match[1]));
    }
  }
  return `${prefix}${highest + 1}`;
}

function normalizeSubArc(raw: unknown, fallbackId: string): SubArc | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const name = str(record.name, 80);
  const goal = str(record.goal, 300);
  if (!name || !goal) {
    return null;
  }
  const status = SUB_ARC_STATUSES.includes(record.status as SubArc["status"])
    ? (record.status as SubArc["status"])
    : "pending";
  const subArc: SubArc = {
    id: str(record.id, 12) || fallbackId,
    name,
    goal,
    hook: str(record.hook, 300),
    beats: strList(record.beats, 4, BEAT_CAP),
    status,
  };
  const resolution = str(record.resolution, 200);
  if (resolution) {
    subArc.resolution = resolution;
  }
  const heldFor = strList(record.heldFor, 8, 80);
  if (heldFor.length && status === "pending") {
    subArc.heldFor = heldFor;
  }
  return subArc;
}

function normalizeEvent(raw: unknown, fallbackId: string): ArcEvent | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const name = nameOf(record.name);
  const detail = str(record.detail, 300);
  if (!name || !detail) {
    return null;
  }
  const kind = EVENT_KINDS.includes(record.kind as ArcEventKind)
    ? (record.kind as ArcEventKind)
    : "setpiece";
  const status =
    record.status === "fired" || record.status === "dropped"
      ? (record.status as ArcEvent["status"])
      : "pending";
  const event: ArcEvent = {
    id: str(record.id, 12) || fallbackId,
    kind,
    name,
    detail,
    trigger: str(record.trigger, 200),
    actHint: posInt(record.actHint),
    status,
  };
  const castId = str(record.castId, 12);
  if (castId) {
    event.castId = castId;
  }
  const cardId = str(record.cardId, 64);
  if (cardId) {
    event.cardId = cardId;
  }
  return event;
}

function normalizeNpc(raw: unknown, fallbackId: string): ArcNpc | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const name = nameOf(record.name);
  if (!name) {
    return null;
  }
  const npc: ArcNpc = {
    id: str(record.id, 12) || fallbackId,
    name,
    role: str(record.role, 200),
    agenda: str(record.agenda, 300),
    status: record.status === "gone" ? "gone" : "active",
  };
  const stance = CAST_STANCES.find((entry) => entry === record.stance);
  if (stance) {
    npc.stance = stance;
  }
  const notes = str(record.notes, DETAIL_CAP);
  if (notes) {
    npc.notes = notes;
  }
  return npc;
}

// How somebody of the plan's cast takes the party at their first meeting: as
// the plan says, else as the rest of it shows them (its boss or its
// antagonist is an enemy, an act's ally a friend), else indifferent. A
// first-meeting roll decided it, and the plan's antagonist rolled a 9 and
// greeted the party as a friend (arc run 2026-12-28, #20).
export function plannedAttitude(arc: Pick<StoryArc, "antagonist" | "saga">, npc: Pick<ArcNpc, "name" | "stance">): "hostile" | "indifferent" | "friendly" {
  if (npc.stance) {
    return { ally: "friendly" as const, neutral: "indifferent" as const, enemy: "hostile" as const }[npc.stance];
  }
  const named = (text: string | undefined) => Boolean(text) && (containsPhrase(text ?? "", npc.name) || containsPhrase(npc.name, text ?? ""));
  const sketches = arc.saga?.sketches ?? [];
  // The antagonist's line opens with who they are; whoever it goes on to
  // name ("..., who betrayed Mother Isk") is not them.
  const antagonist = (arc.antagonist ?? "").split(/[,;:.(]/u)[0];
  if (named(arc.saga?.finaleBoss?.name) || containsPhrase(antagonist, npc.name) || sketches.some((sketch) => named(sketch.boss?.name))) {
    return "hostile";
  }
  return sketches.some((sketch) => (sketch.allies ?? []).some(named)) ? "friendly" : "indifferent";
}

export function normalizeBoss(raw: unknown): PlannedBoss | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const name = nameOf(record.name);
  if (!name) {
    return null;
  }
  const kind = normalizeCreatureType(record.kind);
  return { name, detail: str(record.detail, FIELD_CAP), ...(kind ? { kind } : {}) };
}

// A planned boss as a chapter's revision leaves it. The refresh answers
// "unchanged" for what it keeps, and that word used to replace the planned
// description, with a kind it guessed beside it: the last act's glass warden
// was fielded as a humanoid (arc run of 2026-12-28).
export function revisedBoss(planned: PlannedBoss | null, revised: PlannedBoss | null): PlannedBoss | null {
  if (!planned || !revised || textKey(planned.name) !== textKey(revised.name)) {
    return revised && isKept(revised.detail) ? { ...revised, detail: "" } : revised;
  }
  return isKept(revised.detail) ? planned : { ...revised, ...(revised.kind ?? planned.kind ? { kind: revised.kind ?? planned.kind } : {}) };
}

const isKept = (detail: string) => !detail.trim() || textKey(detail) === "unchanged";

// A name as a planner wrote it. "unchanged" is its word for "as planned"
// (arc-schemas.ts AS_PLANNED) and nobody's name: an epic's plan kept it as a
// boss's, and the GM was told to build toward "unchanged" (2027-01-01). The
// same plans had ": The Plate-Thief".
function nameOf(value: unknown): string {
  const name = str(value, 80).replace(/^[\s:;,.\u2013\u2014-]+/, "");
  return isKept(name) ? "" : name;
}

// A line of the plan, or "" where the reply leaves it as it is.
function lineOf(value: unknown, cap: number): string {
  const line = str(value, cap);
  return isKept(line) ? "" : line;
}

const SKETCH_STATUSES: ActSketch["status"][] = ["sketch", "detailed", "done"];

function normalizeSketch(raw: unknown): ActSketch | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const milestone = str(record.milestone, BEAT_CAP);
  const act = posInt(record.act);
  if (!milestone || act === null || act > MAX_ACTS) {
    return null;
  }
  const title = str(record.title, ACT_TITLE_CAP);
  const place = str(record.place, 80);
  const treasure = str(record.treasure, DETAIL_CAP);
  return {
    act,
    milestone,
    ...(title ? { title } : {}),
    ...(place ? { place } : {}),
    ...(treasure ? { treasure } : {}),
    boss: normalizeBoss(record.boss),
    allies: strList(record.allies, MAX_SKETCH_EXTRAS, DETAIL_CAP),
    hooks: strList(record.hooks, MAX_SKETCH_EXTRAS, DETAIL_CAP),
    status: SKETCH_STATUSES.includes(record.status as ActSketch["status"])
      ? (record.status as ActSketch["status"])
      : "sketch",
  };
}

// The last act's boss and the saga's final boss are one: the planner is
// asked to write them in both places, and a plan that named the villain as
// the final boss and gave the last act no boss ("boss": null beside
// "finaleBoss": Vaelthorn, full campaign run of 2026-12-26) had a finale
// whose act knew nobody to face. Whichever of the two is written is read in
// both. Two different names are left for the planner to be asked about
// (sagaPlanProblems).
function agreeOnFinalBoss<Boss extends { name: string; detail: string }>(
  sketches: Array<{ boss: Boss | null }>,
  finaleBoss: Boss | null,
): Boss | null {
  const last = sketches[sketches.length - 1];
  if (!last) {
    return finaleBoss;
  }
  if (finaleBoss && !last.boss) {
    last.boss = { ...finaleBoss };
  }
  return finaleBoss ?? (last.boss ? { ...last.boss } : null);
}

// A corrupt saga degrades to null (v2-style behavior; the upgrade pass will
// rebuild it) rather than taking the whole arc down with it.
function normalizeSaga(raw: unknown): Saga | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const title = str(record.title, 80);
  const sketches: ActSketch[] = [];
  for (const entry of Array.isArray(record.sketches) ? record.sketches : []) {
    const sketch = normalizeSketch(entry);
    if (sketch && !sketches.some((existing) => existing.act === sketch.act)) {
      sketches.push(sketch);
    }
    if (sketches.length >= MAX_ACTS) {
      break;
    }
  }
  sketches.sort((a, b) => a.act - b.act);
  if (!title || !sketches.length) {
    return null;
  }
  const priorSagas: Saga["priorSagas"] = [];
  for (const entry of Array.isArray(record.priorSagas) ? record.priorSagas : []) {
    const prior = entry as Record<string, unknown> | null;
    const priorTitle = str(prior?.title, 80);
    if (priorTitle) {
      const antagonist = str(prior?.antagonist, FIELD_CAP);
      const finaleBoss = normalizeBoss(prior?.finaleBoss);
      priorSagas.push({ title: priorTitle, resolution: str(prior?.resolution, FIELD_CAP), ...(antagonist ? { antagonist } : {}), ...(finaleBoss ? { finaleBoss } : {}) });
    }
    if (priorSagas.length >= MAX_PRIOR_SAGAS) {
      break;
    }
  }
  const highestAct = sketches[sketches.length - 1].act;
  const concluded = str(record.concluded, FIELD_CAP);
  const turnedAt = posInt(record.turnedAt);
  // Only while the last act is still to be written: an act already in play
  // or played is a record, and a re-plot may have ended the saga elsewhere.
  const lastWaits = sketches[sketches.length - 1].status === "sketch";
  const finaleBoss = lastWaits ? agreeOnFinalBoss(sketches, normalizeBoss(record.finaleBoss)) : normalizeBoss(record.finaleBoss);
  const restSince = Number((record.rest as Record<string, unknown> | null | undefined)?.since);
  return {
    title,
    plannedActs: Math.min(Math.max(posInt(record.plannedActs) ?? highestAct, highestAct), MAX_ACTS),
    sketches,
    finaleBoss,
    sagaIndex: posInt(record.sagaIndex) ?? 1,
    priorSagas,
    ...(concluded ? { concluded } : {}),
    ...(turnedAt !== null ? { turnedAt } : {}),
    ...(Number.isInteger(restSince) && restSince >= 0 ? { rest: { since: restSince } } : {}),
  };
}

// Validates/coerces a parsed object into a StoryArc; null on garbage. Also
// guards reads of the stored JSON, so a corrupt row degrades to arc-less,
// and upgrades v1/v2 rows in place (beats gain act 1, layers default empty,
// the saga stays null until its one-time upgrade pass).
export function normalizeStoryArc(raw: unknown): StoryArc | null {
  const record = raw as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const premise = str(record.premise, 600);
  const rawBeats = Array.isArray(record.beats) ? record.beats.slice(0, MAX_BEATS) : [];
  const beats: ArcBeat[] = [];
  for (const entry of rawBeats) {
    // Accepts both plain strings (fresh model output) and {text, status}
    // objects (stored form).
    const isObject = typeof entry === "object" && entry !== null;
    const fields = isObject ? (entry as Record<string, unknown>) : null;
    const text = typeof entry === "string" ? str(entry, BEAT_CAP) : str(fields?.text, BEAT_CAP);
    if (!text) {
      continue;
    }
    const status = fields?.status;
    const beat: ArcBeat = {
      text,
      status:
        status === "done" || status === "active" || status === "skipped"
          ? (status as BeatStatus)
          : "pending",
      act: Math.min(posInt(fields?.act) ?? 1, MAX_ACTS),
    };
    const detail = str(fields?.detail, DETAIL_CAP);
    if (detail) {
      beat.detail = detail;
    }
    const waypoints = normalizeWaypoints(fields?.waypoints);
    if (waypoints.length) {
      beat.waypoints = waypoints;
    }
    if (typeof fields?.readyAt === "number" && fields.readyAt >= 0 && beat.status !== "done") {
      beat.readyAt = Math.floor(fields.readyAt);
    }
    const cardId = str(fields?.cardId, 64);
    if (cardId) {
      beat.cardId = cardId;
    }
    beats.push(beat);
  }
  if (!premise || beats.length < 2) {
    return null;
  }
  if (!beats.some((beat) => beat.status === "active")) {
    const first = beats.find((beat) => beat.status === "pending");
    if (first) {
      first.status = "active";
    }
  }

  const cast: ArcNpc[] = [];
  for (const entry of Array.isArray(record.cast) ? record.cast : []) {
    const npc = normalizeNpc(entry, nextId("np", cast));
    if (npc && !cast.some((existing) => existing.id === npc.id)) {
      cast.push(npc);
    }
    if (cast.length >= MAX_CAST) {
      break;
    }
  }

  const events: ArcEvent[] = [];
  for (const entry of Array.isArray(record.events) ? record.events : []) {
    const event = normalizeEvent(entry, nextId("ev", events));
    if (event && !events.some((existing) => existing.id === event.id)) {
      events.push(event);
    }
    if (events.length >= MAX_EVENTS) {
      break;
    }
  }

  const subArcs: SubArc[] = [];
  for (const entry of Array.isArray(record.subArcs) ? record.subArcs : []) {
    const subArc = normalizeSubArc(entry, nextId("sa", subArcs));
    if (subArc && !subArcs.some((existing) => existing.id === subArc.id)) {
      subArcs.push(subArc);
    }
    if (subArcs.length >= MAX_SUB_ARCS) {
      break;
    }
  }

  const acts = beats.reduce((highest, beat) => Math.max(highest, beat.act), 1);
  const saga = normalizeSaga(record.saga);
  if (saga && saga.plannedActs < acts) {
    saga.plannedActs = acts;
  }
  const actRecaps: ActRecap[] = [];
  for (const entry of Array.isArray(record.actRecaps) ? record.actRecaps : []) {
    const fields = entry as Record<string, unknown> | null;
    const act = posInt(fields?.act);
    if (act === null) {
      continue;
    }
    actRecaps.push({
      act,
      sagaIndex: posInt(fields?.sagaIndex) ?? 1,
      title: str(fields?.title, ACT_TITLE_CAP),
      recap: str(fields?.recap, ACT_RECAP_CAP),
    });
    if (actRecaps.length >= MAX_ACT_RECAPS) {
      break;
    }
  }
  // An act that was told to the table as over is over: arcs written before
  // the recap said so ended with their last act still "detailed".
  for (const sketch of saga?.sketches ?? []) {
    if (sketch.status === "detailed" && actRecaps.some((entry) => entry.act === sketch.act && entry.sagaIndex === saga!.sagaIndex)) {
      sketch.status = "done";
    }
  }
  const mainQuest = saga ? normalizeMainQuest(record.mainQuest) : null;
  const written = normalizeVillain(record.villain);
  const heroFacts = normalizeHeroFacts(record.heroFacts);
  const antagonist = str(record.antagonist, 400) || (written ? villainLine(written) : "");
  // A villain is who the antagonist line names, or who the whole quest is
  // against. One the line has moved on from is history.
  const villain = written && (mainQuest || containsPhrase(antagonist, written.name)) ? written : null;
  return {
    version: 3,
    premise,
    stakes: str(record.stakes, 400),
    antagonist,
    ...(villain ? { villain } : {}),
    ...(mainQuest ? { mainQuest } : {}),
    beats,
    acts,
    finale: str(record.finale, 400),
    saga,
    cast,
    events,
    subArcs,
    worldArcs: normalizeWorldArcs(record.worldArcs),
    actRecaps,
    ...(heroFacts.length ? { heroFacts } : {}),
    updatedAt: str(record.updatedAt, 40) || new Date().toISOString(),
  };
}

// ---- Acts as the table sees them (issue #31, "declare act endings") ----

export function sagaIndexOf(arc: StoryArc): number {
  return arc.saga?.sagaIndex ?? 1;
}

// The act the story is in: the [NOW] beat's act, or the last written act
// when every beat is settled and the next act is still to be planned.
export function currentAct(arc: StoryArc): number {
  const active = arc.beats.find((beat) => beat.status === "active");
  return active ? active.act : arc.acts;
}

export function actFinished(arc: StoryArc, act: number): boolean {
  const beats = arc.beats.filter((beat) => beat.act === act);
  return (
    beats.length > 0 && beats.every((beat) => beat.status === "done" || beat.status === "skipped")
  );
}

export function actRecapFor(
  arc: StoryArc,
  act: number,
  sagaIndex = sagaIndexOf(arc),
): ActRecap | null {
  return (
    arc.actRecaps.find((entry) => entry.act === act && entry.sagaIndex === sagaIndex) ?? null
  );
}

// The player-safe name of an act: what its close recorded, else the name
// the planner gave its sketch. Never the milestone, which states the plan.
export function actTitle(arc: StoryArc, act: number): string {
  return (
    actRecapFor(arc, act)?.title ||
    arc.saga?.sketches.find((sketch) => sketch.act === act)?.title ||
    ""
  );
}

export function recordActRecap(arc: StoryArc, entry: ActRecap): StoryArc {
  const next = cloneArc(arc);
  next.actRecaps = [
    ...next.actRecaps.filter(
      (existing) => !(existing.act === entry.act && existing.sagaIndex === entry.sagaIndex),
    ),
    {
      act: entry.act,
      sagaIndex: entry.sagaIndex,
      title: str(entry.title, ACT_TITLE_CAP),
      recap: str(entry.recap, ACT_RECAP_CAP),
    },
  ].slice(-MAX_ACT_RECAPS);
  const sketch = next.saga?.sketches.find((candidate) => candidate.act === entry.act);
  if (sketch && entry.sagaIndex === sagaIndexOf(next)) {
    if (!sketch.title && entry.title) {
      sketch.title = str(entry.title, ACT_TITLE_CAP);
    }
    sketch.status = "done";
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

export type ActTransition = {
  // An act the story just finished and has not yet told the table about.
  ended: {
    act: number;
    sagaIndex: number;
    title: string;
    // The whole saga concluded with it; resolution is the chain's one line.
    sagaEnded: boolean;
    sagaTitle: string;
    resolution: string;
    // The saga that ended was one part of the main quest, with more to come.
    part?: PartOfQuest;
  } | null;
  // An act the story just entered.
  began: { act: number; sagaIndex: number; title: string; sagaTitle: string; part?: PartOfQuest } | null;
};

export type PartOfQuest = { part: number; of: number; quest: string };

function partOfQuest(arc: StoryArc): { part?: PartOfQuest } {
  const now = arc.mainQuest ? partNow(arc.mainQuest) : null;
  return arc.mainQuest && now ? { part: { part: now.part, of: arc.mainQuest.parts.length, quest: arc.mainQuest.title } } : {};
}

// What changed between the arc a refresh started from and the arc it
// produced, in the terms the table hears: "End of Act II", "Act III". Pure,
// so the announcement path can be tested without a model. An act that
// finished in an earlier pass and was announced then (its recap is on
// file) never ends twice; an act begins when [NOW] moves into a higher act
// or a sequel saga replaces the finished one.
export function actTransition(before: StoryArc, after: StoryArc): ActTransition {
  const beforeSaga = sagaIndexOf(before);
  const afterSaga = sagaIndexOf(after);
  const act = currentAct(before);
  let ended: ActTransition["ended"] = null;
  if (afterSaga > beforeSaga) {
    if (!actRecapFor(before, act, beforeSaga)) {
      ended = {
        act,
        sagaIndex: beforeSaga,
        title: actTitle(before, act),
        sagaEnded: true,
        sagaTitle: before.saga?.title ?? "",
        resolution: after.saga?.priorSagas[after.saga.priorSagas.length - 1]?.resolution ?? "",
        ...(partsAhead(before).length ? partOfQuest(before) : {}),
      };
    }
  } else if (actFinished(after, act) && !actRecapFor(after, act, afterSaga)) {
    // The saga's last act: the table hears the saga close with it, though
    // no sequel follows (a finished saga rests). A part of the main quest is
    // told as ended once the next one stands, or at once when it could not
    // be plotted yet.
    const sagaEnded = sagaComplete(after);
    ended = {
      act,
      sagaIndex: afterSaga,
      title: actTitle(after, act),
      sagaEnded,
      sagaTitle: after.saga?.title ?? "",
      resolution: sagaEnded ? (after.saga?.concluded ?? "") : "",
      ...(sagaEnded && partsAhead(after).length ? partOfQuest(after) : {}),
    };
  }
  let began: ActTransition["began"] = null;
  if (afterSaga > beforeSaga) {
    began = { act: 1, sagaIndex: afterSaga, title: actTitle(after, 1), sagaTitle: after.saga?.title ?? "", ...partOfQuest(after) };
  } else if (currentAct(after) > act && !arcExhausted(after)) {
    const next = currentAct(after);
    began = { act: next, sagaIndex: afterSaga, title: actTitle(after, next), sagaTitle: after.saga?.title ?? "" };
  }
  return { ended, began };
}

// The act-recap reply: strict JSON when the model manages it, and plain
// prose taken as the recap when it does not, so the card and the log never
// wait on a parse.
export function parseActRecapJson(raw: string): { title: string; recap: string } {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (record && typeof record === "object") {
    return { title: str(record.title, ACT_TITLE_CAP), recap: str(record.recap, ACT_RECAP_CAP) };
  }
  const prose = raw.replace(/```[a-z]*/gi, "").trim();
  return { title: "", recap: prose.includes("{") || prose.length < 20 ? "" : str(prose, ACT_RECAP_CAP) };
}

// The one-time waypoint pass for arcs written before beats had steps
// (arc.ts fillWaypoints): {"beats": [{"beat": int, "waypoints": [...]}]}.
export function parseWaypointFillJson(raw: string): Array<{ beat: number; waypoints: Waypoint[] }> {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  const entries = Array.isArray(record?.beats) ? record!.beats : [];
  const out: Array<{ beat: number; waypoints: Waypoint[] }> = [];
  for (const entry of entries) {
    const fields = entry as Record<string, unknown> | null;
    const beat = posInt(fields?.beat);
    const waypoints = fightsLast(normalizeWaypoints(fields?.waypoints));
    if (beat !== null && waypoints.length) {
      out.push({ beat, waypoints });
    }
  }
  return out;
}

// Which arcs need that pass: the act in play has unsettled beats and none
// of them carries a checklist yet.
export function needsWaypoints(arc: StoryArc): boolean {
  const act = currentAct(arc);
  const open = arc.beats.filter(
    (beat) => beat.act === act && (beat.status === "active" || beat.status === "pending"),
  );
  return open.length > 0 && open.every((beat) => !beat.waypoints?.length);
}

// Applies the fill to unsettled beats of the act in play only; settled
// beats are a record, and other acts get their steps when they are detailed.
export function applyWaypointFill(
  arc: StoryArc,
  fills: Array<{ beat: number; waypoints: Waypoint[] }>,
): StoryArc {
  const act = currentAct(arc);
  const next = cloneArc(arc);
  let changed = false;
  for (const fill of fills) {
    const beat = next.beats[fill.beat - 1];
    if (!beat || beat.act !== act || beat.status === "done" || beat.status === "skipped" || beat.waypoints?.length) {
      continue;
    }
    beat.waypoints = fill.waypoints.map((waypoint) => ({ ...waypoint, done: false }));
    changed = true;
  }
  if (!changed) {
    return arc;
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

// "Act IV" on a card, in a heading, in the log.
export function romanNumeral(value: number): string {
  if (!Number.isFinite(value) || value < 1) {
    return String(value);
  }
  const table: Array<[number, string]> = [
    [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
    [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
  ];
  let rest = Math.floor(value);
  let out = "";
  for (const [amount, glyph] of table) {
    while (rest >= amount) {
      out += glyph;
      rest -= amount;
    }
  }
  return out;
}

export type PublicAct = {
  act: number;
  sagaIndex: number;
  title: string;
  recap: string;
  status: "done" | "current" | "ahead";
};

// The saga's shape with nothing secret in it: act numbers, the names the
// players were shown, and the recaps of the acts that ended. Milestones,
// bosses and hooks never leave the DM seat.
export function publicActs(arc: StoryArc): PublicAct[] {
  const out: PublicAct[] = [];
  const sagaIndex = sagaIndexOf(arc);
  for (const recap of arc.actRecaps) {
    if (recap.sagaIndex < sagaIndex) {
      out.push({ ...recap, status: "done" });
    }
  }
  const now = currentAct(arc);
  const planned = Math.max(arc.acts, arc.saga?.plannedActs ?? 0);
  for (let act = 1; act <= planned; act += 1) {
    const recap = actRecapFor(arc, act, sagaIndex);
    out.push({
      act,
      sagaIndex,
      title: actTitle(arc, act),
      recap: recap?.recap ?? "",
      // A finished act stays "current" until its close announces it: the
      // table is still playing its breather, and the timeline draws only
      // announced ends.
      status: recap ? "done" : act < now ? "done" : act === now ? "current" : "ahead",
    });
  }
  return out;
}

// True for an arc that predates the v2 layers, so arcUpkeepSteps knows to
// run the one-time enrichment pass. Version alone is not enough: a stored v1
// row normalizes to version 2 on read.
export function needsEnrichment(arc: StoryArc): boolean {
  return !arc.cast.length && !arc.events.length;
}

// True for an arc that predates the saga tier (v2 or earlier), so
// arcUpkeepSteps knows to run the one-time upgrade pass that wraps the
// existing acts into a saga and sketches the acts still ahead.
export function needsSagaUpgrade(arc: StoryArc): boolean {
  return !arc.saga;
}

export function extractJsonObject(raw: string): unknown | null {
  const cleaned = stripReasoningArtifacts(raw || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) {
    return null;
  }
  const body = cleaned.slice(start, end + 1);
  try {
    return JSON.parse(body);
  } catch {
    // One small slip in a planner's reply (a brace too many, a stray quote)
    // no longer costs the whole plan (lenient-json.ts).
    return parseJsonLeniently(body) ?? null;
  }
}

// Generation returns acts as a nested array; flatten it into the indexed
// beat list the delta machinery addresses. Falls back to a flat `beats`
// array (a model that ignored the act shape) tagged as a single act.
function beatsFromActs(record: Record<string, unknown>): unknown[] | null {
  const acts = Array.isArray(record.acts) ? record.acts : null;
  if (!acts) {
    return reshapedBeats(record.beats) ? null : Array.isArray(record.beats) ? record.beats : [];
  }
  const flattened: unknown[] = [];
  let reshaped = false;
  acts.slice(0, MAX_ACTS).forEach((entry, index) => {
    const actNumber = index + 1;
    const actBeats = Array.isArray(entry)
      ? entry
      : Array.isArray((entry as Record<string, unknown>)?.beats)
        ? ((entry as Record<string, unknown>).beats as unknown[])
        : [];
    reshaped ||= reshapedBeats(actBeats);
    for (const beat of actBeats.slice(0, MAX_ACT_BEATS)) {
      flattened.push(
        typeof beat === "string"
          ? { text: beat, act: actNumber }
          : { ...(beat as Record<string, unknown>), act: actNumber },
      );
    }
  });
  return reshaped ? null : flattened;
}

// Parses a freshly generated arc. Fresh sub-arcs open as active (they are
// the campaign's opening threads), and the first main beat becomes [NOW].
export function parseArcJson(raw: string): StoryArc | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const written = beatsFromActs(record);
  const arc = written ? normalizeStoryArc({ ...record, beats: written }) : null;
  if (!arc) {
    return null;
  }
  for (const subArc of arc.subArcs) {
    if (subArc.status === "pending") {
      subArc.status = "active";
    }
  }
  arc.updatedAt = new Date().toISOString();
  return arc;
}

// Parses a freshly generated saga (initial generation and sequel chaining).
// The saga layer degrades independently of the core arc: when actPlan is
// garbage but the premise and act-1 beats parse, the arc is returned with
// saga null and the upgrade pass rebuilds the sketch tier at a later chapter
// close. Never reject a parse for saga-layer problems alone.
export function parseSagaJson(raw: string, profile: LengthProfile): StoryArc | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  if (reshapedBeats(record.act1Beats)) {
    return null;
  }
  const act1Beats = beatPlans(record.act1Beats, MAX_ACT_BEATS);
  // A model that ignored the saga shape and answered with the old nested
  // acts (or flat beats) still yields a working arc.
  const beats: unknown[] | null =
    act1Beats.length >= 2
      ? act1Beats.map((plan) => ({ text: plan.text, act: 1, waypoints: plan.waypoints }))
      : beatsFromActs(record);
  if (!beats) {
    return null;
  }
  const plan = Array.isArray(record.actPlan)
    ? record.actPlan.slice(0, Math.min(profile.maxActs, MAX_ACTS))
    : [];
  const sketches = plan.map((entry, index) => ({
    ...(typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {}),
    act: index + 1,
    status: index === 0 ? "detailed" : "sketch",
    ...(index === 0 && record.act1Treasure ? { treasure: record.act1Treasure } : {}),
  }));
  const saga =
    sketches.length >= 2
      ? {
          title: record.title,
          plannedActs: sketches.length,
          sketches,
          finaleBoss: record.finaleBoss,
          sagaIndex: 1,
          priorSagas: [],
        }
      : null;
  const arc = normalizeStoryArc({ ...record, beats, saga });
  if (!arc) {
    return null;
  }
  if (arc.saga) {
    // The nested-acts fallback can write more than one act of beats; keep
    // the sketch statuses consistent with what actually got detailed.
    for (const sketch of arc.saga.sketches) {
      if (sketch.act <= arc.acts && sketch.status === "sketch") {
        sketch.status = "detailed";
      }
    }
    const boss = arc.saga.sketches.find((sketch) => sketch.act === 1)?.boss?.name;
    if (boss) {
      seatBossFight(arc.beats, 1, boss);
    }
  }
  for (const subArc of arc.subArcs) {
    if (subArc.status === "pending") {
      subArc.status = "active";
    }
  }
  arc.updatedAt = new Date().toISOString();
  return arc;
}

// The sequel-chain reply also carries a one-line resolution of the saga it
// concludes, extracted separately so a missing line never fails the parse.
export function extractPreviousResolution(raw: string): string {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  return record && typeof record === "object" ? str(record.previousResolution, FIELD_CAP) : "";
}

export function parseArcDeltaJson(raw: string): ArcDelta | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const beatNumbers = (value: unknown): number[] =>
    Array.isArray(value)
      ? value.map(posInt).filter((entry): entry is number => entry !== null)
      : [];

  const beatAnnotations: ArcDelta["beatAnnotations"] = [];
  for (const entry of Array.isArray(record.beatAnnotations) ? record.beatAnnotations : []) {
    const annotation = entry as Record<string, unknown> | null;
    const beat = posInt(annotation?.beat);
    const detail = str(annotation?.detail, DETAIL_CAP);
    if (beat !== null && detail) {
      beatAnnotations.push({ beat, detail });
    }
    if (beatAnnotations.length >= MAX_ANNOTATIONS) {
      break;
    }
  }

  const subArcUpdates: ArcDelta["subArcUpdates"] = [];
  for (const entry of Array.isArray(record.subArcUpdates) ? record.subArcUpdates : []) {
    const update = entry as Record<string, unknown> | null;
    const id = str(update?.id, 12);
    if (!id || !SUB_ARC_STATUSES.includes(update?.status as SubArc["status"])) {
      continue;
    }
    const item: ArcDelta["subArcUpdates"][number] = {
      id,
      status: update?.status as SubArc["status"],
    };
    const resolution = str(update?.resolution, 200);
    if (resolution) {
      item.resolution = resolution;
    }
    subArcUpdates.push(item);
  }

  const newSubArcs: ArcDelta["newSubArcs"] = [];
  for (const entry of Array.isArray(record.newSubArcs) ? record.newSubArcs : []) {
    const subArc = normalizeSubArc(entry, "new");
    if (subArc) {
      newSubArcs.push({ name: subArc.name, goal: subArc.goal, hook: subArc.hook, beats: subArc.beats });
    }
    if (newSubArcs.length >= MAX_NEW_SUB_ARCS) {
      break;
    }
  }

  const castUpdates: ArcDelta["castUpdates"] = [];
  for (const entry of Array.isArray(record.castUpdates) ? record.castUpdates : []) {
    const update = entry as Record<string, unknown> | null;
    const id = str(update?.id, 12);
    if (!id) {
      continue;
    }
    const item: ArcDelta["castUpdates"][number] = { id };
    const notes = str(update?.notes, DETAIL_CAP);
    if (notes) {
      item.notes = notes;
    }
    if (update?.status === "gone" || update?.status === "active") {
      item.status = update.status;
    }
    castUpdates.push(item);
  }

  const beatRewrites: ArcDelta["beatRewrites"] = [];
  for (const entry of Array.isArray(record.beatRewrites) ? record.beatRewrites : []) {
    const rewrite = entry as Record<string, unknown> | null;
    const beat = posInt(rewrite?.beat);
    const text = str(rewrite?.text, BEAT_CAP);
    if (beat !== null && text) {
      beatRewrites.push({ beat, text });
    }
    if (beatRewrites.length >= MAX_BEAT_REWRITES) {
      break;
    }
  }

  const sketchUpdates: ArcDelta["sketchUpdates"] = [];
  for (const entry of Array.isArray(record.sketchUpdates) ? record.sketchUpdates : []) {
    const update = entry as Record<string, unknown> | null;
    const act = posInt(update?.act);
    if (act === null) {
      continue;
    }
    const item: ArcDelta["sketchUpdates"][number] = { act };
    const milestone = str(update?.milestone, BEAT_CAP);
    if (milestone) {
      item.milestone = milestone;
    }
    // boss null is meaningful (the planned boss is gone), so distinguish an
    // explicit null from a missing or garbage field.
    if (update && "boss" in update) {
      if (update.boss === null) {
        item.boss = null;
      } else {
        const boss = normalizeBoss(update.boss);
        if (boss) {
          item.boss = boss;
        }
      }
    }
    if (Array.isArray(update?.allies)) {
      item.allies = strList(update.allies, MAX_SKETCH_EXTRAS, DETAIL_CAP);
    }
    if (item.milestone || item.boss !== undefined || item.allies) {
      sketchUpdates.push(item);
    }
    if (sketchUpdates.length >= MAX_SKETCH_UPDATES) {
      break;
    }
  }

  const worldArcUpdates: ArcDelta["worldArcUpdates"] = [];
  for (const entry of Array.isArray(record.worldArcUpdates) ? record.worldArcUpdates : []) {
    const update = entry as Record<string, unknown> | null;
    const id = str(update?.id, 12);
    if (!id) {
      continue;
    }
    const item: ArcDelta["worldArcUpdates"][number] = { id };
    if (
      update?.stance === "unaware" ||
      update?.stance === "ignoring" ||
      update?.stance === "opposing" ||
      update?.stance === "aiding" ||
      update?.stance === "fleeing"
    ) {
      item.stance = update.stance;
    }
    const consequence = str(update?.consequence, DETAIL_CAP);
    if (consequence) {
      item.consequence = consequence;
    }
    if (item.stance || item.consequence) {
      worldArcUpdates.push(item);
    }
  }

  const company = (Array.isArray(record.company) ? record.company : []).flatMap((entry) => {
    const person = entry as Record<string, unknown> | null;
    const name = str(person?.name, 80);
    return name && typeof person?.with === "boolean" ? [{ name, with: person.with, where: str(person.where, 80) }] : [];
  });

  return {
    company: company.slice(0, MAX_CAST),
    beatsDone: beatNumbers(record.beatsDone),
    beatsSkipped: beatNumbers(record.beatsSkipped),
    beatAnnotations,
    activeBeat: posInt(record.activeBeat),
    subArcUpdates,
    newSubArcs,
    eventsFired: strList(record.eventsFired, MAX_EVENTS, 12),
    eventsDropped: strList(record.eventsDropped, MAX_EVENTS, 12),
    newEvents: parsePlannedEvents(record.newEvents, MAX_NEW_EVENTS),
    castUpdates,
    newCast: parsePlannedCast(record.newCast, MAX_NEW_CAST),
    beatRewrites,
    sketchUpdates,
    worldArcUpdates,
  };
}

// The plan as the course check is asked about it: who and what the saga is
// against, and the acts not yet reached, numbered as the reply names them.
export function renderPlanForCourseCheck(arc: StoryArc): string {
  const saga = arc.saga;
  const ahead = saga ? saga.sketches.filter((sketch) => sketch.status === "sketch" && sketch.act > arc.acts) : [];
  const finalBoss = saga?.finaleBoss ? ` (final boss: ${saga.finaleBoss.name})` : "";
  return [
    `Antagonist: ${arc.antagonist || "(none named)"}`,
    `Stakes: ${arc.stakes || "(none stated)"}`,
    arc.finale || finalBoss ? `Planned finale: ${arc.finale}${finalBoss}` : "",
    ahead.length
      ? `Acts still ahead:\n${ahead
          .map(
            (sketch) =>
              `Act ${sketch.act}: ${sketch.milestone}${sketch.place ? ` | at: ${sketch.place}` : ""}${sketch.boss ? ` | boss: ${sketch.boss.name}` : ""}`,
          )
          .join("\n")}`
      : "No acts are ahead: the party is in the saga's last act.",
  ]
    .filter(Boolean)
    .join("\n");
}

// The saga as the re-plot reads it (arc.ts replotSaga). Not the GM's own
// render: shown the old acts ahead as a plan, the default local model
// planned them again, the gate captain the party had just beaten among
// them. Here what was played, what was planned and never played, and what
// the course check said of each act ahead are told apart, so the old plan
// reads as what to move on from.
export function renderPlanForReplot(arc: StoryArc, states: CourseCheck["acts"] = []): string {
  const saga = arc.saga;
  const played = arc.beats.filter((beat) => beat.status === "done");
  const left = arc.beats.filter((beat) => beat.status === "pending" || beat.status === "active");
  const ahead = saga ? saga.sketches.filter((sketch) => sketch.status === "sketch" && sketch.act > arc.acts) : [];
  const fate = (act: number) => {
    const state = states.find((entry) => entry.act === act)?.state;
    return state === "done"
      ? "ALREADY DONE by the party: finished, never to be planned again"
      : state === "moot"
        ? "no longer possible as written"
        : "not reached, and may not happen as written";
  };
  const cast = arc.cast.filter((npc) => npc.status === "active");
  const quests = arc.subArcs.filter((subArc) => subArc.status === "active" || subArc.status === "pending");
  const waiting = arc.events.filter((event) => event.status === "pending");
  return [
    saga ? `Saga: "${saga.title}"` : "",
    `Premise: ${arc.premise}`,
    arc.stakes ? `Stakes as first planned: ${arc.stakes}` : "",
    arc.antagonist ? `Antagonist as first planned: ${arc.antagonist}` : "",
    arc.villain?.successor && !partsAhead(arc).length ? `Who carries the plan on if the antagonist is beaten: ${arc.villain.successor}` : "",
    arc.mainQuest ? renderMainQuest(arc.mainQuest, arc.villain) : "",
    played.length
      ? `Beats the party played:\n${played.map((beat) => `- ${beat.text}${beat.detail ? ` (${beat.detail})` : ""}`).join("\n")}`
      : "",
    left.length
      ? `Beats planned for the act in play that the party never played, having gone another way:\n${left.map((beat) => `- ${beat.text}`).join("\n")}`
      : "",
    ahead.length
      ? `The acts the OLD plan had ahead, which the table has overtaken:\n${ahead
          .map(
            (sketch) =>
              `- Act ${sketch.act}: ${sketch.milestone}${sketch.place ? ` | at: ${sketch.place}` : ""}${sketch.boss ? ` | boss: ${sketch.boss.name}` : ""} [${fate(sketch.act)}]`,
          )
          .join("\n")}`
      : "",
    cast.length ? `Recurring cast still in play: ${cast.map((npc) => `${npc.name}${npc.role ? ` (${npc.role})` : ""}`).join("; ")}` : "",
    quests.length ? `Open quests: ${quests.map((subArc) => subArc.name).join("; ")}` : "",
    waiting.length
      ? `Planned events still waiting, by id:\n${waiting.map((event) => `- [${event.id}] ${event.name}: ${event.detail}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

// The course check's reply. Anything but the exact words reads as nothing
// having changed: turning a saga is never what a garbled answer does.
export function parseCourseCheckJson(raw: string): CourseCheck | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const word = (value: unknown) => String(value ?? "").trim().toLowerCase();
  const acts: CourseCheck["acts"] = [];
  for (const entry of Array.isArray(record.acts) ? record.acts : []) {
    const fields = entry as Record<string, unknown> | null;
    const act = posInt(fields?.act);
    if (act === null || acts.some((known) => known.act === act)) {
      continue;
    }
    const state = word(fields?.state);
    const quote = str(fields?.quote, QUOTE_CAP);
    acts.push({ act, state: state === "done" || state === "moot" ? state : "ahead", ...(quote ? { quote } : {}) });
    if (acts.length >= MAX_ACTS) {
      break;
    }
  }
  const antagonistQuote = str(record.antagonistQuote, QUOTE_CAP);
  const stakesQuote = str(record.stakesQuote, QUOTE_CAP);
  return {
    antagonistDefeated: word(record.antagonist) === "defeated",
    stakesSettled: word(record.stakes) === "settled",
    acts,
    note: str(record.note, FIELD_CAP),
    ...(antagonistQuote ? { antagonistQuote } : {}),
    ...(stakesQuote ? { stakesQuote } : {}),
  };
}

// The check with every answer the play does not bear out put back to "nothing
// changed". `proof` looks each one up (arc.ts checkCourse): these answers end
// acts and stories, and a small model gave them for a villain who had only
// been wounded.
export function provenCourse(
  check: CourseCheck,
  proof: { antagonist: (quote: string) => boolean; stakes: (quote: string) => boolean; act: (act: number, quote: string) => boolean },
): CourseCheck {
  return {
    ...check,
    antagonistDefeated: check.antagonistDefeated && proof.antagonist(check.antagonistQuote ?? ""),
    stakesSettled: check.stakesSettled && proof.stakes(check.stakesQuote ?? ""),
    acts: check.acts.map((entry) => (entry.state !== "ahead" && !proof.act(entry.act, entry.quote ?? "") ? { ...entry, state: "ahead" as const } : entry)),
  };
}

// The verdict those facts add up to. The saga is concluded only when its
// antagonist is beaten AND its stakes are settled. One of the two alone
// leaves a plan that cannot run as written (a finale with no villain, a
// villain with nothing left to threaten), and so does a plan most of whose
// remaining acts the table has already done or made pointless: both are
// overtaken. A single spent act out of several is left to the refresh's
// own sketch revisions.
export function courseFromCheck(arc: StoryArc, check: CourseCheck): ArcCourse {
  const antagonistDefeated = check.antagonistDefeated && Boolean(arc.antagonist);
  const ahead = arc.saga ? arc.saga.sketches.filter((sketch) => sketch.status === "sketch" && sketch.act > arc.acts) : [];
  if (antagonistDefeated && check.stakesSettled) {
    // The plan names who takes it up when the villain falls early. With two
    // acts or more still to come they do, and the story runs to the length
    // its lead chose; once, since a successor has none of their own. A part of
    // a main quest has the villain behind it to send somebody else.
    return ahead.length >= 2 && (arc.villain?.successor || partsAhead(arc).length) ? "overtaken" : "concluded";
  }
  const spent = ahead.filter((sketch) =>
    check.acts.some((entry) => entry.act === sketch.act && entry.state !== "ahead"),
  ).length;
  return antagonistDefeated || check.stakesSettled || spent * 2 > ahead.length ? "overtaken" : "holds";
}

// The re-plot reply (arc.ts REPLOT_SYSTEM). `maxActs` is how many acts the
// saga still has room for. Null when it plans no act at all.
export function parseReplotJson(raw: string, maxActs: number): ArcReplot | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const sketches = planSketches(record.actPlan, Math.max(1, Math.min(maxActs, MAX_ACTS))).map((sketch) => ({
    milestone: sketch.milestone,
    ...(sketch.title ? { title: sketch.title } : {}),
    ...(sketch.place ? { place: sketch.place } : {}),
    boss: sketch.boss,
    allies: sketch.allies,
    hooks: sketch.hooks,
  }));
  if (!sketches.length) {
    return null;
  }
  const replot: ArcReplot = {
    sketches,
    finaleBoss: normalizeBoss(record.finaleBoss),
    keepEvents: strList(record.keepEvents, MAX_EVENTS, 12),
    newCast: parsePlannedCast(record.newCast, MAX_NEW_CAST),
  };
  const stakes = lineOf(record.stakes, 400);
  if (stakes) {
    replot.stakes = stakes;
  }
  const antagonist = lineOf(record.antagonist, 400);
  if (antagonist) {
    replot.antagonist = antagonist;
  }
  const finale = lineOf(record.finale, 400);
  if (finale) {
    replot.finale = finale;
  }
  return replot;
}

// A plan's acts, numbered in the order written.
function planSketches(value: unknown, max: number): ActSketch[] {
  const sketches: ActSketch[] = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const sketch = normalizeSketch({
      ...(typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {}),
      act: sketches.length + 1,
      status: "sketch",
    });
    if (sketch) {
      sketches.push(sketch);
    }
    if (sketches.length >= max) {
      break;
    }
  }
  return sketches;
}

// The saga plan reply (arc.ts SAGA_SHAPE): null without a premise or with
// fewer than two acts, since the opening act is written from act 1's
// sketch and a one-act saga is no saga.
//
// `settle` puts right what the server already knows of the plan before it is
// read (main-quest-logic.ts settledPartRecord).
export function parseSagaPlanJson(raw: string, profile: LengthProfile, settle?: (record: Record<string, unknown>) => Record<string, unknown>): SagaPlan | null {
  const written = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!written || typeof written !== "object") {
    return null;
  }
  const record = settle ? settle(written) : written;
  const premise = str(record.premise, 600);
  const sketches = planSketches(record.actPlan, Math.min(profile.maxActs, MAX_ACTS));
  if (!premise || sketches.length < 2) {
    return null;
  }
  // A plan that writes its villain out has its antagonist line made from
  // that; one in the older shape has the line, and is read for its name.
  const villain = normalizeVillain(record.villain);
  const antagonist = villain ? villainLine(villain) : str(record.antagonist, 400);
  return {
    record: villain ? { ...record, antagonist } : record,
    title: str(record.title, 80),
    premise,
    stakes: str(record.stakes, 400),
    antagonist,
    ...(villain ? { villain } : {}),
    finale: str(record.finale, 400),
    sketches,
    finaleBoss: agreeOnFinalBoss(sketches, normalizeBoss(record.finaleBoss)),
  };
}

// The plan as the opening-act pass reads it: act 1 in full, the rest as
// the acts that are NOT its to write.
export function renderSagaPlan(plan: SagaPlan): string {
  const line = (sketch: ActSketch) =>
    `${sketch.title ? `"${sketch.title}": ` : ""}${sketch.milestone}${sketch.place ? ` | place: ${sketch.place}` : ""}${sketch.boss ? ` | boss: ${sketch.boss.name}${sketch.boss.detail ? ` (${sketch.boss.detail})` : ""}` : ""}`;
  const [first, ...later] = plan.sketches;
  return [
    plan.title ? `Saga: "${plan.title}"` : "",
    `Premise: ${plan.premise}`,
    plan.stakes ? `Stakes: ${plan.stakes}` : "",
    plan.antagonist ? `Antagonist: ${plan.antagonist}` : "",
    plan.villain?.steps.length ? `Their plan, in order: ${plan.villain.steps.map((step, index) => `${index + 1}. ${step}`).join("; ")}. The first is under way during act 1.` : "",
    `Act 1 (the act to write): ${line(first)}${first.allies.length ? ` | planned allies: ${first.allies.join("; ")}` : ""}${first.hooks.length ? ` | party hooks: ${first.hooks.join("; ")}` : ""}`,
    "Later acts (already planned; nothing of them belongs in act 1):",
    ...later.map((sketch) => `Act ${sketch.act}: ${line(sketch)}`),
    plan.finale || plan.finaleBoss
      ? `Finale: ${plan.finale}${plan.finaleBoss ? ` | final boss: ${plan.finaleBoss.name}` : ""}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}

// The opening-act reply (arc.ts OPENING_ACT_SYSTEM): {"beats", "events"}.
// Null with fewer than two beats, which is no act.
export function parseOpeningActJson(raw: string): OpeningAct | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  if (reshapedBeats(record.beats ?? record.act1Beats)) {
    return null;
  }
  const beats = beatPlans(record.beats ?? record.act1Beats, MAX_ACT_BEATS);
  if (beats.length < 2) {
    return null;
  }
  return { beats, events: Array.isArray(record.events) ? record.events : [], treasure: str(record.treasure, DETAIL_CAP) };
}

// The saga a plan and its opening act make together, through the one
// parser every saga goes through. Null when the two do not make an arc.
export function sagaWithOpeningAct(plan: SagaPlan, opening: OpeningAct, profile: LengthProfile): StoryArc | null {
  return parseSagaJson(JSON.stringify({ ...plan.record, act1Beats: opening.beats, events: opening.events, act1Treasure: opening.treasure }), profile);
}

// Planned (not yet allocated) forms: the id and status are the server's to
// assign, so they are dropped from anything a model proposes.
function eventPlan(event: ArcEvent): Omit<ArcEvent, "id" | "status"> {
  const plan: Omit<ArcEvent, "id" | "status"> = {
    kind: event.kind,
    name: event.name,
    detail: event.detail,
    trigger: event.trigger,
    actHint: event.actHint,
  };
  if (event.castId) {
    plan.castId = event.castId;
  }
  return plan;
}

function npcPlan(npc: ArcNpc): Omit<ArcNpc, "id" | "status"> {
  const plan: Omit<ArcNpc, "id" | "status"> = {
    name: npc.name,
    role: npc.role,
    agenda: npc.agenda,
    ...(npc.stance ? { stance: npc.stance } : {}),
  };
  if (npc.notes) {
    plan.notes = npc.notes;
  }
  return plan;
}

function parsePlannedEvents(value: unknown, max: number): Array<Omit<ArcEvent, "id" | "status">> {
  const events: Array<Omit<ArcEvent, "id" | "status">> = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const event = normalizeEvent(entry, "new");
    if (event) {
      events.push(eventPlan(event));
    }
    if (events.length >= max) {
      break;
    }
  }
  return events;
}

function parsePlannedCast(value: unknown, max: number): Array<Omit<ArcNpc, "id" | "status">> {
  const cast: Array<Omit<ArcNpc, "id" | "status">> = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const npc = normalizeNpc(entry, "new");
    if (npc) {
      cast.push(npcPlan(npc));
    }
    if (cast.length >= max) {
      break;
    }
  }
  return cast;
}

export function parseArcExtensionJson(raw: string): ArcExtension | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  if (reshapedBeats(record.beats)) {
    return null;
  }
  const plans = beatPlans(record.beats, MAX_ACT_BEATS);
  const beats = plans.map((plan) => plan.text);
  if (beats.length < 2) {
    return null;
  }
  const extension: ArcExtension = {
    beats,
    beatWaypoints: plans.map((plan) => plan.waypoints),
    finale: lineOf(record.finale, 400),
    newEvents: parsePlannedEvents(record.newEvents, MAX_NEW_EVENTS),
  };
  const antagonist = lineOf(record.antagonist, 400);
  if (antagonist) {
    extension.antagonist = antagonist;
  }
  return extension;
}

export function parseArcEnrichmentJson(raw: string): ArcEnrichment | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const cast = parsePlannedCast(record.cast, MAX_CAST);
  const events = parsePlannedEvents(record.events, MAX_EVENTS);
  const beatActs: ArcEnrichment["beatActs"] = [];
  for (const entry of Array.isArray(record.beatActs) ? record.beatActs : []) {
    const mapping = entry as Record<string, unknown> | null;
    const beat = posInt(mapping?.beat);
    const act = posInt(mapping?.act);
    if (beat !== null && act !== null) {
      beatActs.push({ beat, act: Math.min(act, MAX_ACTS) });
    }
    if (beatActs.length >= MAX_BEATS) {
      break;
    }
  }
  if (!cast.length && !events.length && !beatActs.length) {
    return null;
  }
  return { cast, events, beatActs };
}

export function parseActDetailJson(raw: string): ActDetail | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  if (reshapedBeats(record.beats)) {
    return null;
  }
  const plans = beatPlans(record.beats, MAX_ACT_BEATS);
  const beats = plans.map((plan) => plan.text);
  if (beats.length < 2) {
    return null;
  }
  const bossEvents =
    record.bossEvent === null || record.bossEvent === undefined
      ? []
      : parsePlannedEvents([record.bossEvent], 1);
  const detail: ActDetail = {
    beats,
    beatWaypoints: plans.map((plan) => plan.waypoints),
    finale: lineOf(record.finale, 400),
    bossEvent: bossEvents[0] ?? null,
    newEvents: parsePlannedEvents(record.newEvents, MAX_NEW_EVENTS),
    newCast: parsePlannedCast(record.newCast, MAX_NEW_CAST),
  };
  const milestone = lineOf(record.milestone, BEAT_CAP);
  if (milestone) {
    detail.milestone = milestone;
  }
  const title = lineOf(record.title, ACT_TITLE_CAP);
  if (title) {
    detail.title = title;
  }
  const treasure = lineOf(record.treasure, DETAIL_CAP);
  if (treasure) {
    detail.treasure = treasure;
  }
  const side = normalizeSubArc(record.sideQuest, "new");
  if (side) {
    detail.sideQuest = { name: side.name, goal: side.goal, hook: side.hook, beats: side.beats };
  }
  return detail;
}

export function parseSagaUpgradeJson(raw: string): SagaUpgrade | null {
  const record = extractJsonObject(raw) as Record<string, unknown> | null;
  if (!record || typeof record !== "object") {
    return null;
  }
  const title = str(record.title, 80);
  const sketches: SagaUpgrade["sketches"] = [];
  for (const entry of Array.isArray(record.sketches) ? record.sketches : []) {
    // A sketch without an act number still counts; applyArcUpgrade renumbers
    // the future acts contiguously anyway.
    const sketch = normalizeSketch({
      act: sketches.length + 1,
      ...(typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {}),
    });
    if (sketch) {
      sketches.push({
        act: sketch.act,
        milestone: sketch.milestone,
        ...(sketch.title ? { title: sketch.title } : {}),
        ...(sketch.place ? { place: sketch.place } : {}),
        boss: sketch.boss,
        allies: sketch.allies,
        hooks: sketch.hooks,
      });
    }
    if (sketches.length >= MAX_ACTS) {
      break;
    }
  }
  if (!title || !sketches.length) {
    return null;
  }
  return {
    title,
    plannedActs: posInt(record.plannedActs) ?? 0,
    sketches,
    finaleBoss: normalizeBoss(record.finaleBoss),
  };
}

// Exported so the lead's beat editor (arc-edit-logic.ts) seats [NOW] by
// exactly the same rule the model's delta does, rather than a second copy of
// it that could drift.
export function reseatActiveBeat(beats: ArcBeat[], requestedIndex: number | null) {
  for (const beat of beats) {
    if (beat.status === "active") {
      beat.status = "pending";
    }
  }
  const settled = (beat: ArcBeat) => beat.status === "done" || beat.status === "skipped";
  const requested = requestedIndex === null ? null : beats[requestedIndex - 1];
  const active =
    requested && !settled(requested) ? requested : beats.find((beat) => beat.status === "pending");
  if (active) {
    active.status = "active";
  }
}

function cloneSaga(saga: Saga | null): Saga | null {
  if (!saga) {
    return null;
  }
  return {
    ...saga,
    sketches: saga.sketches.map((sketch) => ({
      ...sketch,
      boss: sketch.boss ? { ...sketch.boss } : null,
      allies: [...sketch.allies],
      hooks: [...sketch.hooks],
    })),
    finaleBoss: saga.finaleBoss ? { ...saga.finaleBoss } : null,
    priorSagas: saga.priorSagas.map((entry) => ({ ...entry })),
    ...(saga.rest ? { rest: { ...saga.rest } } : {}),
  };
}

// Every mutator works on a deep-enough copy: callers keep their arc, and a
// failed pass can always fall back to the original.
function cloneArc(arc: StoryArc): StoryArc {
  return {
    ...arc,
    beats: arc.beats.map((beat) => ({
      ...beat,
      ...(beat.waypoints ? { waypoints: beat.waypoints.map((waypoint) => ({ ...waypoint })) } : {}),
    })),
    cast: arc.cast.map((npc) => ({ ...npc })),
    events: arc.events.map((event) => ({ ...event })),
    subArcs: arc.subArcs.map((subArc) => ({ ...subArc })),
    saga: cloneSaga(arc.saga),
    worldArcs: arc.worldArcs.map((worldArc) => ({
      ...worldArc,
      rungs: [...worldArc.rungs],
      consequences: [...worldArc.consequences],
      places: worldArc.places.map((effect) => ({ ...effect })),
    })),
    actRecaps: arc.actRecaps.map((recap) => ({ ...recap })),
    ...(arc.villain ? { villain: { ...arc.villain, steps: [...arc.villain.steps] } } : {}),
    ...(arc.mainQuest ? { mainQuest: { ...arc.mainQuest, parts: arc.mainQuest.parts.map((part) => ({ ...part })) } } : {}),
  };
}

// Clamped merge of a refresh delta. Beat completion is monotonic (a settled
// beat never reopens) and settled beat text is never touched: play reaches
// the spine through annotations, skips, and the event/cast layers, plus the
// clamped current-act rewrites and future-sketch revisions below. Invalid
// indices and unknown ids are ignored, and additions are capped per refresh.
export function applyArcDelta(arc: StoryArc, delta: ArcDelta, same: SameThread = sameTitle): StoryArc {
  const next = cloneArc(arc);

  for (const beatNumber of delta.beatsDone) {
    const beat = next.beats[beatNumber - 1];
    if (beat) {
      beat.status = "done";
      // A done beat has done its steps: the lead's panel read "[ ]" under a
      // beat the refresh had closed.
      for (const waypoint of beat.waypoints ?? []) {
        waypoint.done = true;
      }
    }
  }
  for (const beatNumber of delta.beatsSkipped) {
    const beat = next.beats[beatNumber - 1];
    if (beat && beat.status !== "done") {
      beat.status = "skipped";
    }
  }
  for (const annotation of delta.beatAnnotations.slice(0, MAX_ANNOTATIONS)) {
    const beat = next.beats[annotation.beat - 1];
    if (beat) {
      beat.detail = annotation.detail;
    }
  }

  reseatActiveBeat(next.beats, delta.activeBeat);

  // Beat rewrites: the escape hatch for a table that killed or permanently
  // altered what a pending beat depends on. Only unplayed beats of the
  // current act; indices never shift, so later deltas stay valid.
  const activeAfter = next.beats.find((beat) => beat.status === "active");
  const rewriteAct = activeAfter ? activeAfter.act : next.acts;
  for (const rewrite of (delta.beatRewrites ?? []).slice(0, MAX_BEAT_REWRITES)) {
    const beat = next.beats[rewrite.beat - 1];
    if (beat && (beat.status === "pending" || beat.status === "active") && beat.act === rewriteAct) {
      beat.text = rewrite.text;
    }
  }

  // Sketch revisions only touch acts that have not been detailed yet.
  if (next.saga) {
    for (const update of (delta.sketchUpdates ?? []).slice(0, MAX_SKETCH_UPDATES)) {
      const sketch = next.saga.sketches.find((entry) => entry.act === update.act);
      if (!sketch || sketch.status !== "sketch" || sketch.act <= next.acts) {
        continue;
      }
      if (update.milestone) {
        sketch.milestone = update.milestone;
      }
      if (update.boss !== undefined) {
        sketch.boss = revisedBoss(sketch.boss, update.boss);
      }
      if (update.allies) {
        sketch.allies = update.allies;
      }
    }
  }

  for (const update of delta.subArcUpdates) {
    const subArc = next.subArcs.find((entry) => entry.id === update.id);
    if (!subArc) {
      continue;
    }
    subArc.status = update.status;
    if (update.resolution) {
      subArc.resolution = update.resolution;
    }
  }

  for (const raw of delta.newSubArcs.slice(0, MAX_NEW_SUB_ARCS)) {
    if (roomForThread(next, raw, same) && !appendSubArc(next, raw)) {
      break;
    }
  }

  for (const id of delta.eventsFired) {
    const event = next.events.find((entry) => entry.id === id);
    if (event) {
      event.status = "fired";
    }
  }
  for (const id of delta.eventsDropped) {
    const event = next.events.find((entry) => entry.id === id);
    if (event && event.status === "pending") {
      event.status = "dropped";
    }
  }

  for (const update of delta.castUpdates) {
    const npc = next.cast.find((entry) => entry.id === update.id);
    if (!npc) {
      continue;
    }
    if (update.notes) {
      npc.notes = update.notes;
    }
    if (update.status) {
      npc.status = update.status;
    }
  }

  appendCast(next, delta.newCast.slice(0, MAX_NEW_CAST), { makeRoom: true });

  appendEvents(next, delta.newEvents.slice(0, MAX_NEW_EVENTS));

  next.worldArcs = applyWorldArcUpdates(next.worldArcs, delta.worldArcUpdates ?? []);

  next.updatedAt = new Date().toISOString();
  return next;
}

// Whether two threads ask the same thing of the party. The server says so by
// what the two are about (quest-goal-logic.ts sameGoal), in the table's
// language; without it, by their names.
type SameThread = (a: Pick<SubArc, "name" | "goal">, b: Pick<SubArc, "name" | "goal">) => boolean;
const sameTitle: SameThread = (a, b) => textKey(a.name) === textKey(b.name);

const isOpen = (subArc: SubArc) => subArc.status === "active" || subArc.status === "pending";

// Whether the party can take this thread up too: their log has room for one,
// which is as many as the GM is shown and a table follows, and none of those
// on it is this one under another name. Eleven were open in three acts, two of
// them one locked door (arc run 2027-01-01). One the plan holds back is on no
// log.
function roomForThread(arc: StoryArc, raw: Pick<SubArc, "name" | "goal">, same: SameThread): boolean {
  const open = arc.subArcs.filter((subArc) => isOpen(subArc) && !threadHeld(subArc));
  return open.length < RENDER_OPEN_SUB_ARCS && !arc.subArcs.some((subArc) => isOpen(subArc) && (sameTitle(subArc, raw) || same(subArc, raw)));
}

// A new thread under a fresh id. A full list sheds its oldest settled thread
// for it. With none to shed the new one is not taken, and the answer is false:
// dropping an open thread took its quest off the party's log unfinished.
function appendSubArc(arc: StoryArc, raw: Pick<SubArc, "name" | "goal" | "hook" | "beats">): boolean {
  if (arc.subArcs.length >= MAX_SUB_ARCS) {
    const settled = arc.subArcs.findIndex((subArc) => subArc.status === "resolved" || subArc.status === "abandoned");
    if (settled < 0) {
      return false;
    }
    arc.subArcs.splice(settled, 1);
  }
  arc.subArcs.push({ id: nextId("sa", arc.subArcs), name: raw.name, goal: raw.goal, hook: raw.hook, beats: raw.beats, status: "active" });
  return true;
}

// Whoever the plan cannot do without: its antagonist and final boss, and the
// villain behind them.
function planTurnsOn(arc: StoryArc, npc: Pick<ArcNpc, "name">): boolean {
  const names = [antagonistName(arc.antagonist), arc.saga?.finaleBoss?.name ?? "", ...(arc.villain ? [arc.villain.name, villainFace(arc.villain)] : [])];
  return names.some((name) => sameName(name, npc.name));
}

// Cast counterpart to appendEvents: same duplicate-name guard, same cap.
// `makeRoom`: at the cap, somebody who is gone gives up their place, then
// whoever joined longest ago of those the plan does not turn on. Without it
// the thirteenth person of a long campaign, and everybody after them, was
// never taken into the cast at all.
function appendCast(arc: StoryArc, raws: Array<Omit<ArcNpc, "id" | "status">>, options: { makeRoom?: boolean } = {}) {
  for (const raw of raws) {
    const key = textKey(raw.name);
    if (arc.cast.some((npc) => textKey(npc.name) === key)) {
      continue;
    }
    if (arc.cast.length >= MAX_CAST) {
      const gone = arc.cast.findIndex((npc) => npc.status === "gone");
      const at = gone >= 0 ? gone : arc.cast.findIndex((npc) => !planTurnsOn(arc, npc));
      if (!options.makeRoom || at < 0) {
        continue;
      }
      arc.cast.splice(at, 1);
    }
    arc.cast.push({ ...raw, id: nextId("np", arc.cast), status: "active" });
  }
}

// Appends planned events, skipping ones the arc already has. A refresh or
// an act extension routinely re-proposes a thread that is still open (the
// model is shown the arc and echoes it back), and without this the event
// list silts up with duplicates that then crowd the prompt render.
//
// At the cap, the oldest settled (fired or dropped) event makes room; a
// pending plan is never evicted (issue #301). When every stored event is
// still pending, the newcomer is the one that waits, and the import planner
// names it before the button rather than this function losing it quietly.
// Returns how many were added.
function appendEvents(arc: StoryArc, raws: Array<Omit<ArcEvent, "id" | "status">>): number {
  let added = 0;
  for (const raw of raws) {
    const key = textKey(raw.name);
    if (arc.events.some((event) => textKey(event.name) === key)) {
      continue;
    }
    if (arc.events.length >= MAX_EVENTS) {
      const settled = arc.events.findIndex((event) => event.status !== "pending");
      if (settled < 0) {
        continue;
      }
      arc.events.splice(settled, 1);
    }
    arc.events.push({ ...raw, id: nextId("ev", arc.events), status: "pending" });
    added += 1;
  }
  return added;
}

// Planned moments the engine itself raises mid-campaign (a progress clock
// that filled, src/lib/dm/story-progress.ts), joining the arc the table is
// playing with the arc's own caps and its one-of-each-name rule.
export function addPlannedEvents(arc: StoryArc, events: Array<Omit<ArcEvent, "id" | "status">>): { arc: StoryArc; added: number } {
  const next = cloneArc(arc);
  const added = appendEvents(next, events.map((event) => ({ ...event, name: str(event.name, 80), detail: str(event.detail, 300), trigger: str(event.trigger, 200) })));
  if (added) {
    next.updatedAt = new Date().toISOString();
  }
  return { arc: added ? next : arc, added };
}

// Appends a whole new act when the party has played past the current one.
// Existing beats and their statuses are never touched.
export function applyArcExtension(arc: StoryArc, extension: ArcExtension): StoryArc {
  if (arc.acts >= MAX_ACTS || arc.beats.length >= MAX_BEATS) {
    return arc;
  }
  const next = cloneArc(arc);
  const act = next.acts + 1;
  extension.beats.slice(0, MAX_ACT_BEATS).forEach((text, index) => {
    if (next.beats.length >= MAX_BEATS) {
      return;
    }
    const waypoints = extension.beatWaypoints?.[index] ?? [];
    next.beats.push({ text, status: "pending", act, ...(waypoints.length ? { waypoints } : {}) });
  });
  next.acts = act;
  if (extension.finale) {
    next.finale = extension.finale;
  }
  if (extension.antagonist) {
    turnAgainst(next, extension.antagonist);
  }
  appendEvents(next, extension.newEvents.slice(0, MAX_NEW_EVENTS));
  reseatActiveBeat(next.beats, null);
  next.updatedAt = new Date().toISOString();
  return next;
}

// A plan's new antagonist line, and the villain it makes: the same one, their
// successor stepping up, or somebody new. In a main quest the line is the
// part's own enemy, and the villain behind them stays until the last one.
function turnAgainst(arc: StoryArc, antagonist: string) {
  arc.antagonist = antagonist;
  if (arc.villain && !partsAhead(arc).length) {
    const villain = villainAfter(antagonist, arc.villain);
    if (villain) {
      arc.villain = villain;
    } else {
      delete arc.villain;
    }
  }
}

// How much more an arc can take: beats under the arc's cap, and whether one
// more act fits. A storyboard joining an arc as its next act is planned
// against this (src/lib/workshop/import.ts).
export function arcRoom(arc: StoryArc): { room: number; actRoom: boolean; eventRoom: number } {
  return {
    room: Math.max(0, MAX_BEATS - arc.beats.length),
    actRoom: arc.acts < MAX_ACTS,
    // Settled events make way for new ones; pending ones never do.
    eventRoom: Math.max(0, MAX_EVENTS - arc.events.filter((event) => event.status === "pending").length),
  };
}

// A chapter prepared on a storyboard, joining an arc the table is already
// playing as its next act (#157). The counterpart to applyArcExtension for
// beats a person wrote rather than a model: no per-act beat cap (the board
// is the author's act, however long), but the arc's own caps hold.
//
// Nothing already in the arc is touched: played and skipped beats, their
// detail, the acts recapped so far. A beat whose text the arc already has is
// not added twice, which is what makes importing the same chapter again
// harmless. When the saga had sketched the act this becomes, the sketch is
// marked detailed so the engine does not later write its own act into the
// same place.
export function appendBoardAct(
  arc: StoryArc,
  beats: Array<{ text: string; waypoints?: Waypoint[]; cardId?: string }>,
  events: Array<Omit<ArcEvent, "id" | "status">>,
  title = "",
): { arc: StoryArc; added: number; eventsAdded: number } {
  const known = new Set(arc.beats.map((beat) => textKey(beat.text)));
  const fresh = beats
    .map((beat) => ({ ...beat, text: str(beat.text, BEAT_CAP) }))
    .filter((beat) => beat.text && !known.has(textKey(beat.text)));
  const { room, actRoom } = arcRoom(arc);
  if (!fresh.length || !actRoom || !room) {
    return { arc, added: 0, eventsAdded: 0 };
  }
  const next = cloneArc(arc);
  const act = next.acts + 1;
  for (const beat of fresh.slice(0, room)) {
    const waypoints = normalizeWaypoints(beat.waypoints ?? []);
    const cardId = str(beat.cardId, 64);
    next.beats.push({
      text: beat.text,
      status: "pending",
      act,
      ...(waypoints.length ? { waypoints } : {}),
      ...(cardId ? { cardId } : {}),
    });
  }
  next.acts = act;
  if (next.saga) {
    for (const entry of next.saga.sketches) {
      if (entry.act < act && entry.status === "detailed") {
        entry.status = "done";
      }
    }
    const sketch = next.saga.sketches.find((entry) => entry.act === act && entry.status === "sketch");
    if (sketch) {
      sketch.status = "detailed";
      if (title) {
        sketch.title = str(title, ACT_TITLE_CAP);
      }
    }
    if (next.saga.plannedActs < act) {
      next.saga.plannedActs = act;
    }
  }
  const eventsAdded = appendEvents(next, events.map((event) => ({ ...event, actHint: event.actHint ?? act })));
  // The beat the table is on stays the beat the table is on; only an arc
  // that had run out of beats moves on to the new act's first.
  const playing = arc.beats.findIndex((beat) => beat.status === "active");
  reseatActiveBeat(next.beats, playing >= 0 ? playing + 1 : null);
  next.updatedAt = new Date().toISOString();
  return { arc: next, added: Math.min(fresh.length, room), eventsAdded };
}

// Where an act's treasure lies: as its planner wrote it, or, on a plan written
// before it was asked for, with the act's boss or at the last place its beats
// lead to.
function treasureSpot(arc: StoryArc, act: number): string {
  const sketch = arc.saga?.sketches.find((entry) => entry.act === act);
  const places = arc.beats.filter((beat) => beat.act === act).flatMap((beat) => (beat.waypoints ?? []).filter((waypoint) => waypoint.kind === "place"));
  const spot = sketch?.treasure || (sketch?.boss ? `with what ${sketch.boss.name} keeps` : (places.at(-1)?.text ?? ""));
  return spot.replace(/[.\s]+$/, "");
}

// The first act still waiting as a sketch beyond the acts already written,
// tolerant of numbering gaps a model may have left.
export function nextSketchAct(arc: StoryArc): ActSketch | null {
  if (!arc.saga) {
    return null;
  }
  return (
    arc.saga.sketches.find((sketch) => sketch.status === "sketch" && sketch.act > arc.acts) ?? null
  );
}

// Whether a sketch is the saga's last act still to be written: none waits
// behind it.
export function lastSketchAct(arc: StoryArc, sketch: ActSketch): boolean {
  return Boolean(arc.saga) && !arc.saga!.sketches.some((entry) => entry.status === "sketch" && entry.act > sketch.act);
}

// The saga is finished: every written beat is settled and no act sketch
// remains to detail. The story then rests (restSaga) until the party lead
// says whether it ends here or goes on.
export function sagaComplete(arc: StoryArc): boolean {
  return Boolean(arc.saga) && arcExhausted(arc) && nextSketchAct(arc) === null;
}

// The whole story is told: its saga is finished, and no part of the main
// quest is still ahead. A finished part is not an ending, and nobody is asked
// whether the story stops there.
export function storyComplete(arc: StoryArc): boolean {
  return sagaComplete(arc) && !partsAhead(arc).length;
}

// ---- the story can end ----
//
// A table bound its saga's villain at the altar, and the line after "comes
// to a close, and with it the saga" was "Act I begins: the saga of ...":
// the sequel was plotted and announced inside the close that ended the
// finale, while the heroes still stood in the nave, with nobody asked and no
// homecoming (arc run of 2026-12-26). A finished saga now rests. Nothing is
// planned or announced; the GM is told to play the homecoming and to open no
// new hook (renderArcPrompt); and the party lead is asked once whether the
// story ends here or goes on (src/lib/dm/story-ending.ts). With no answer it
// stays at rest.

// Marks a finished saga as resting from `since` on. The arc is returned as
// it was when the saga is not finished or already rests.
export function restSaga(arc: StoryArc, since: number): StoryArc {
  if (!arc.saga || !storyComplete(arc) || arc.saga.rest) {
    return arc;
  }
  const next = cloneArc(arc);
  next.saga!.rest = { since: Math.max(0, Math.floor(since)) };
  for (const sketch of next.saga!.sketches) {
    sketch.status = "done";
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

// Whether the story is at rest: its saga played out and marked so.
export function storyRests(arc: StoryArc | null | undefined): boolean {
  return Boolean(arc?.saga?.rest) && storyComplete(arc as StoryArc);
}

// Turns the next act sketch into real beats when the party reaches it: the
// lazy-detail counterpart of applyArcExtension. Existing beats and their
// statuses are never touched, the sketch flips to detailed, and the act's
// planned boss lands as a set-piece event the DM can steer toward.
export function applyActDetail(arc: StoryArc, detail: ActDetail, same: SameThread = sameTitle): StoryArc {
  const sketch = nextSketchAct(arc);
  if (!sketch || arc.acts >= MAX_ACTS || arc.beats.length >= MAX_BEATS) {
    return arc;
  }
  const next = cloneArc(arc);
  const act = next.acts + 1;
  detail.beats.slice(0, MAX_ACT_BEATS).forEach((text, index) => {
    if (next.beats.length >= MAX_BEATS) {
      return;
    }
    const waypoints = detail.beatWaypoints?.[index] ?? [];
    next.beats.push({ text, status: "pending", act, ...(waypoints.length ? { waypoints } : {}) });
  });
  // The saga's last act ends on its final boss, whatever set piece the
  // planner made of the act: act 3 of a full campaign was written around a
  // thrall, and no beat of it faced the villain (2026-12-26).
  const finalBoss = lastSketchAct(arc, sketch) ? (arc.saga?.finaleBoss?.name ?? sketch.boss?.name ?? "") : "";
  const boss = detail.bossEvent?.name || sketch.boss?.name;
  if (boss && !(finalBoss && sameName(boss, finalBoss))) {
    seatBossFight(next.beats, act, boss);
  }
  if (finalBoss) {
    seatBossFight(next.beats, act, finalBoss, { ensure: true });
  }
  next.acts = act;
  if (next.saga) {
    for (const entry of next.saga.sketches) {
      if (entry.act < act && entry.status === "detailed") {
        entry.status = "done";
      }
    }
    const target = next.saga.sketches.find((entry) => entry.act === sketch.act);
    if (target) {
      // Heal numbering gaps so the sketch aligns with the act it became.
      target.act = act;
      target.status = "detailed";
      if (detail.milestone) {
        target.milestone = detail.milestone;
      }
      if (detail.title) {
        target.title = detail.title;
      }
      if (detail.treasure) {
        target.treasure = detail.treasure;
      }
      // The last act's boss stays the saga's final boss: a set piece on the
      // way to it does not take its place.
      if (detail.bossEvent && !(finalBoss && !sameName(detail.bossEvent.name, finalBoss))) {
        const kind = target.boss && sameName(target.boss.name, detail.bossEvent.name) ? target.boss.kind : undefined;
        target.boss = { name: detail.bossEvent.name, detail: detail.bossEvent.detail, ...(kind ? { kind } : {}) };
      }
    }
    next.saga.sketches.sort((a, b) => a.act - b.act);
    if (next.saga.plannedActs < act) {
      next.saga.plannedActs = act;
    }
  }
  if (detail.finale) {
    next.finale = detail.finale;
  }
  if (detail.bossEvent) {
    appendEvents(next, [{ ...detail.bossEvent, actHint: act }]);
  }
  appendEvents(next, detail.newEvents.slice(0, MAX_NEW_EVENTS));
  appendCast(next, detail.newCast.slice(0, MAX_NEW_CAST), { makeRoom: true });
  // The act's side quest, while the party's log has room for one.
  if (detail.sideQuest && roomForThread(next, detail.sideQuest, same) && !next.subArcs.some((subArc) => sameTitle(subArc, detail.sideQuest!))) {
    appendSubArc(next, detail.sideQuest);
  }
  reseatActiveBeat(next.beats, null);
  next.updatedAt = new Date().toISOString();
  return next;
}

// One-time v2 -> v3 upgrade for a campaign already in progress: wraps the
// acts already written into a saga (their sketches are synthesized from
// their own first beats, so nothing is invented about the past) and appends
// the future acts the upgrade planned. Beat text and statuses are never
// touched.
export function applyArcUpgrade(arc: StoryArc, upgrade: SagaUpgrade): StoryArc {
  if (arc.saga) {
    return arc;
  }
  const futures: ActSketch[] = upgrade.sketches
    .slice(0, Math.max(0, MAX_ACTS - arc.acts))
    .map((sketch, index) => ({
      act: arc.acts + 1 + index,
      milestone: sketch.milestone,
      ...(sketch.title ? { title: sketch.title } : {}),
      ...(sketch.place ? { place: sketch.place } : {}),
      boss: sketch.boss,
      allies: sketch.allies,
      hooks: sketch.hooks,
      status: "sketch" as const,
    }));
  if (!futures.length) {
    return arc;
  }
  const next = cloneArc(arc);
  const synthesized: ActSketch[] = [];
  for (let act = 1; act <= next.acts; act += 1) {
    const actBeats = next.beats.filter((beat) => beat.act === act);
    if (!actBeats.length) {
      continue;
    }
    const settled = actBeats.every(
      (beat) => beat.status === "done" || beat.status === "skipped",
    );
    synthesized.push({
      act,
      milestone: actBeats[0].text,
      boss: null,
      allies: [],
      hooks: [],
      status: settled ? "done" : "detailed",
    });
  }
  next.saga = {
    title: upgrade.title,
    plannedActs: next.acts + futures.length,
    sketches: [...synthesized, ...futures],
    finaleBoss: upgrade.finaleBoss,
    sagaIndex: 1,
    priorSagas: [],
  };
  next.updatedAt = new Date().toISOString();
  return next;
}

// Replaces a concluded saga with its sequel. The new arc arrives fully
// generated (parseSagaJson); the chain carries forward what the table still
// cares about: the concluded saga joins priorSagas, unresolved quest threads
// ride along under fresh ids, and surviving recurring cast the generation
// did not already reuse fill the remaining cast slots with their notes.
export function applySagaChain(oldArc: StoryArc, newArc: StoryArc, resolution: string, same: SameThread = sameTitle): StoryArc {
  const next = cloneArc(newArc);
  const priorEntry = {
    title: oldArc.saga?.title || str(oldArc.premise, 80),
    // A saga the table ended early never reached its planned finale, so
    // that line is no account of how it went; how the table ended it is.
    resolution:
      str(resolution, FIELD_CAP) ||
      str(oldArc.saga?.concluded, FIELD_CAP) ||
      str(oldArc.finale, FIELD_CAP) ||
      "The saga concluded.",
    // Who it was against and its final fight, as its plan had them when it
    // ended: the sequel's plan is about to take their place.
    ...(str(oldArc.antagonist, FIELD_CAP) ? { antagonist: str(oldArc.antagonist, FIELD_CAP) } : {}),
    ...(oldArc.saga?.finaleBoss ? { finaleBoss: { ...oldArc.saga.finaleBoss } } : {}),
  };
  if (next.saga) {
    next.saga.sagaIndex = (oldArc.saga?.sagaIndex ?? 1) + 1;
    next.saga.priorSagas = [...(oldArc.saga?.priorSagas ?? []), priorEntry].slice(-MAX_PRIOR_SAGAS);
    // An early ending is a change of course, and the sequel it starts
    // inherits the spacing from it (courseMayChange).
    if (oldArc.saga?.concluded && oldArc.saga.turnedAt !== undefined) {
      next.saga.turnedAt = oldArc.saga.turnedAt;
    }
  }
  // What the party has open stays open, under the ids its quests answer to: a
  // thread dropped here takes its quest off their log unfinished (db/quests.ts
  // syncArcQuests). The new saga always brings the first of its own, at the
  // head of them, and the rest as the log has room; four old ones beside four
  // new ones left a table eight to follow.
  const fresh = next.subArcs;
  next.subArcs = [];
  for (const subArc of [...oldArc.subArcs.filter((subArc) => isOpen(subArc) && !threadHeld(subArc)), ...oldArc.subArcs.filter(threadHeld)]) {
    if (next.subArcs.length < MAX_SUB_ARCS - 1 && !next.subArcs.some((entry) => sameTitle(entry, subArc))) {
      next.subArcs.push({ ...subArc });
    }
  }
  let brought = 0;
  for (const subArc of fresh) {
    const double = next.subArcs.some((entry) => sameTitle(entry, subArc) || same(entry, subArc));
    if (double || (brought > 0 && !threadHeld(subArc) && !roomForThread(next, subArc, same)) || next.subArcs.length >= MAX_SUB_ARCS) {
      continue;
    }
    const joined = { ...subArc, id: nextId("sa", next.subArcs) };
    next.subArcs = brought ? [...next.subArcs, joined] : [joined, ...next.subArcs];
    brought += 1;
  }
  if (oldArc.heroFacts) {
    next.heroFacts = oldArc.heroFacts;
  }
  // What the table was told of the acts behind it stays on the timeline.
  next.actRecaps = [...oldArc.actRecaps.filter((recap) => !actRecapFor(next, recap.act, recap.sagaIndex)), ...next.actRecaps].slice(-MAX_ACT_RECAPS);
  // The off-screen threads run on from one part of a quest to the next: they
  // are the villain's, and the villain is still at it.
  if (next.mainQuest && partsAhead(oldArc).length && !next.worldArcs.length) {
    next.worldArcs = oldArc.worldArcs.map((worldArc) => ({ ...worldArc }));
  }
  appendCast(
    next,
    oldArc.cast.filter((npc) => npc.status === "active").map(npcPlan),
  );
  next.updatedAt = new Date().toISOString();
  return next;
}

// ---- The plan follows the table ----
//
// A table reported a four-act saga whose acts were four stages of one
// errand: it solved the lot in act 1, villain included, and the GM spent
// act 2 steering it to objectives that no longer made sense, because a
// refresh could only annotate, skip one beat at a time and rewrite two, and
// was told to pull play back to the plan. A sequel was only ever plotted
// once every planned act had been played. The functions below are the
// other two answers a refresh can now give.

function unplayed(beat: ArcBeat): boolean {
  return beat.status === "pending" || beat.status === "active";
}

// Settles the plan the table left: its unplayed beats are skipped (a record
// that they were planned and never happened; indices never shift), and its
// pending moments are dropped unless the new plan asked to keep them. A
// moment a person wrote on a storyboard is theirs and stays.
function leavePlanBehind(arc: StoryArc, keepEvents: ReadonlySet<string> = new Set()) {
  for (const beat of arc.beats) {
    if (unplayed(beat)) {
      beat.status = "skipped";
    }
  }
  for (const event of arc.events) {
    if (event.status === "pending" && !event.cardId && !keepEvents.has(event.id)) {
      event.status = "dropped";
    }
  }
}

// Whether a refresh may turn the plan at this chapter's close. Never while
// a beat a person wrote on a storyboard is still unplayed: their prep is
// theirs to skip, from the beat editor. And at most once every
// COURSE_CHANGE_SPACING chapters, so a model that calls every chapter a
// turning point cannot re-plot the saga, or end it, each time.
export function courseMayChange(arc: StoryArc, chapterIndex: number): boolean {
  if (arc.beats.some((beat) => beat.cardId && unplayed(beat))) {
    return false;
  }
  const turnedAt = arc.saga?.turnedAt;
  return turnedAt === undefined || chapterIndex - turnedAt >= COURSE_CHANGE_SPACING;
}

// The table ended the saga's central conflict before its planned last act.
// What was still planned is settled as never played and the acts ahead are
// let go, which makes the saga complete (sagaComplete), so the same close
// plots its sequel from what actually happened. Until that lands the render
// holds the table in the aftermath. An arc with no saga tier only has its
// beats settled, and the extension pass writes what comes next.
export function concludeSaga(arc: StoryArc, how: string, chapterIndex: number | null = null): StoryArc {
  const next = cloneArc(arc);
  leavePlanBehind(next);
  if (next.saga) {
    const played = next.saga.sketches.filter((sketch) => sketch.status !== "sketch");
    // A saga with no sketch at all reads back as no saga (normalizeSaga).
    next.saga.sketches = (played.length ? played : next.saga.sketches.slice(0, 1)).map((sketch) => ({
      ...sketch,
      status: "done" as const,
    }));
    next.saga.plannedActs = Math.max(next.acts, next.saga.sketches[next.saga.sketches.length - 1].act);
    next.saga.concluded =
      str(how, FIELD_CAP) || "The party settled the saga's central conflict before its planned finale.";
    if (chapterIndex !== null) {
      next.saga.turnedAt = chapterIndex;
    }
  }
  reseatActiveBeat(next.beats, null);
  next.updatedAt = new Date().toISOString();
  return next;
}

// The table overtook the plan with the central conflict still open: the
// rest of the saga is plotted again. The act in play ends where the table
// left it and the acts ahead are replaced by the new sketches; the arc is
// then exhausted with a sketch waiting, which is exactly the state the
// act-detail pass turns into beats (arc.ts planNextAct), so a re-plot
// lands its first act the way every act lands. Returns the arc unchanged
// when there is no saga to re-plot or no room for another act.
//
// `beaten`: the play has proved the antagonist beaten. A reply that keeps them
// all the same, or says nothing of who the story is against now, would go on
// against somebody dead: the one the plan names to follow takes it up here.
//
// Who a part of a main quest is against: one named somebody who stands until
// its last act. A re-plot named "The Eelpie buyer's agent aboard the Grey
// Passage", whom the party met and beat one act later, and the course check
// then took the part's enemy for defeated. Where the line names nobody, or the
// boss of an earlier act, it is whoever the part ends on.
export function enemyOfPart(antagonist: string, sketches: ReadonlyArray<{ boss: PlannedBoss | null }>, finaleBoss: PlannedBoss | null): string {
  const last = finaleBoss ?? sketches.at(-1)?.boss ?? null;
  const name = antagonistName(antagonist);
  const early = sketches.slice(0, -1).some((sketch) => sketch.boss && name && sameName(name, sketch.boss.name));
  return last && (!name || early) ? `${last.name}${last.detail ? `, ${last.detail}` : ""}` : antagonist;
}

export function partEnemyProblems(antagonist: string, sketches: ReadonlyArray<{ boss: PlannedBoss | null }>, finaleBoss: PlannedBoss | null): string[] {
  const last = finaleBoss ?? sketches.at(-1)?.boss ?? null;
  return [
    ...(last ? [] : ["This part ends on nobody: the last act's boss, and finaleBoss, are one named enemy who serves the villain."]),
    ...(enemyOfPart(antagonist, sketches, last) === antagonist ? [] : ["antagonist is one named person, by name first, who still stands when the last act begins: not the boss of an act before it, and not a role."]),
  ];
}

export function applyReplot(arc: StoryArc, replot: ArcReplot, chapterIndex: number | null = null, beaten = false, gone: readonly string[] = []): StoryArc {
  if (!arc.saga || arc.acts >= MAX_ACTS || arc.beats.length >= MAX_BEATS || !replot.sketches.length) {
    return arc;
  }
  const next = cloneArc(arc);
  const saga = next.saga!;
  leavePlanBehind(next, new Set(replot.keepEvents));
  const act = next.acts + 1;
  const fresh: ActSketch[] = replot.sketches.slice(0, MAX_ACTS - next.acts).map((sketch, index) => ({
    act: act + index,
    milestone: sketch.milestone,
    ...(sketch.title ? { title: sketch.title } : {}),
    ...(sketch.place ? { place: sketch.place } : {}),
    boss: sketch.boss ? { ...sketch.boss } : null,
    allies: [...sketch.allies],
    hooks: [...sketch.hooks],
    status: "sketch" as const,
  }));
  saga.sketches = [
    ...saga.sketches
      .filter((sketch) => sketch.status !== "sketch" && sketch.act < act)
      .map((sketch) => ({ ...sketch, status: "done" as const })),
    ...fresh,
  ];
  saga.plannedActs = fresh[fresh.length - 1].act;
  // The old final boss belonged to the old plan; the new last act names
  // its own when the reply named none.
  saga.finaleBoss = replot.finaleBoss ?? fresh[fresh.length - 1].boss ?? null;
  delete saga.concluded;
  if (chapterIndex !== null) {
    saga.turnedAt = chapterIndex;
  }
  if (replot.stakes) {
    next.stakes = replot.stakes;
  }
  const against = replot.antagonist ?? arc.antagonist;
  const enemy = partsAhead(arc).length ? enemyOfPart(against, fresh, saga.finaleBoss) : against;
  if (replot.antagonist || enemy !== arc.antagonist) {
    turnAgainst(next, enemy);
  }
  if (beaten) {
    succeedBeaten(next, arc, gone);
  }
  if (next.mainQuest) {
    // Whom the part ends on now, for whoever plans what follows it.
    next.mainQuest.parts = next.mainQuest.parts.map((part) => (part.status === "now" ? { ...part, boss: saga.finaleBoss } : part));
  }
  // No finale line is better than the old plan's: the render then names
  // the new final boss alone.
  next.finale = replot.finale ?? "";
  appendCast(next, replot.newCast.slice(0, MAX_NEW_CAST), { makeRoom: true });
  reseatActiveBeat(next.beats, null);
  next.updatedAt = new Date().toISOString();
  return next;
}

// The villain's successor put in their place, wherever the new plan still has
// the one the table beat. A part's own enemy has nobody named to follow them,
// and the villain behind the part is still at large.
function succeedBeaten(arc: StoryArc, before: StoryArc, gone: readonly string[]) {
  const beaten = beatenFace(before);
  if (!arc.villain || arc.villain.fallen || partsAhead(arc).length || !beaten || !sameName(villainFace(arc.villain), beaten)) {
    return;
  }
  const heir = villainFell(arc.villain, gone);
  arc.villain = heir;
  if (heir.fallen) {
    return;
  }
  arc.antagonist = villainLine(heir);
  const saga = arc.saga!;
  const last = saga.plannedActs;
  const stands: PlannedBoss = { name: villainFace(heir), detail: heir.goal };
  saga.sketches = saga.sketches.map((sketch) =>
    sketch.status === "sketch" && sketch.boss && foeIsBoss(sketch.boss.name, beaten) ? { ...sketch, boss: sketch.act === last ? stands : null } : sketch,
  );
  if (saga.finaleBoss && foeIsBoss(saga.finaleBoss.name, beaten)) {
    saga.finaleBoss = stands;
  }
}

export function sameName(a: string, b: string): boolean {
  return Boolean(textKey(a)) && (textKey(a) === textKey(b) || containsPhrase(a, b) || containsPhrase(b, a));
}

// The bosses the plan is still saving: one per act not yet reached, and the
// saga's final boss while an act still stands before the last. `act` is
// null for the final boss.
export function plannedBossesAhead(arc: StoryArc): Array<{ name: string; act: number | null; villain?: true }> {
  const saga = arc.saga;
  if (!saga || saga.concluded) {
    return [];
  }
  const ahead = saga.sketches.filter((sketch) => sketch.status === "sketch" && sketch.act > arc.acts);
  const out: Array<{ name: string; act: number | null; villain?: true }> = [];
  // The villain of a main quest is saved for its last part.
  if (arc.villain && !arc.villain.fallen && partsAhead(arc).length) {
    out.push({ name: villainFace(arc.villain), act: null, villain: true });
  }
  for (const sketch of ahead) {
    if (sketch.boss && !out.some((entry) => sameName(entry.name, sketch.boss!.name))) {
      out.push({ name: sketch.boss.name, act: sketch.act });
    }
  }
  if (ahead.length && saga.finaleBoss) {
    const known = out.find((entry) => sameName(entry.name, saga.finaleBoss!.name));
    if (known) {
      known.act = null;
    } else {
      out.push({ name: saga.finaleBoss.name, act: null });
    }
  }
  return out;
}

// Which of those bosses a list of slain foes names. A foe counts when it is
// called what the boss is called, or by a longer name that holds the boss's
// whole name; a shorter one must be at least two words of it, so a "Guard"
// cut down at the gate is never read as the "Captain of the Guard" the
// last act is waiting for.
export function fallenBosses(arc: StoryArc, slain: string[]): Array<{ name: string; act: number | null; villain?: true }> {
  return plannedBossesAhead(arc).filter((boss) => slain.some((foe) => foeIsBoss(foe, boss.name)));
}

// A main quest whose villain was killed before its last part: their successor
// has the plan from here, and the parts ahead are written for them when the
// table gets there (arc.ts questForChain).
export function questVillainFell(arc: StoryArc, slain: readonly string[], gone: readonly string[] = []): StoryArc {
  if (!arc.villain || arc.villain.fallen || !partsAhead(arc).length || !villainAmong(arc.villain, slain)) {
    return arc;
  }
  return { ...arc, villain: villainFell(arc.villain, gone), updatedAt: new Date().toISOString() };
}

export function foeIsBoss(foe: string, boss: string): boolean {
  return textKey(foe) === textKey(boss) || containsPhrase(foe, boss) || (foe.trim().split(/\s+/).length >= 2 && containsPhrase(boss, foe));
}

// The antagonist line is a sentence ("Vicar Osseth, who wants the god
// reborn"); who it names is what stands before its first punctuation, in
// any language. An opening too long to be a name ("A drowned priestess who
// seeks to silence all worship") names nobody here, and the final boss,
// usually the same person, is still checked.
export function antagonistName(antagonist: string): string {
  const opening = antagonist.split(/[,;:(\u2013\u2014]|\s-\s/)[0].trim();
  return opening.split(/\s+/).length <= 4 ? opening : "";
}

type PlanShape = Pick<SagaPlan, "antagonist" | "sketches" | "finaleBoss"> & { villain?: Villain };

// ---- threads the quest log does not show yet ----
//
// The planner's threads are the party's quest log from the first minute
// (db/quests.ts syncArcQuests), and it is asked for opening threads whose
// names and goals are safe to show. A small model wrote the whole saga's
// quests instead: a table read "The River Spirit: Stop Malin and the summoned
// river spirit before the flood" and "The Hidden Tower: Descend into the
// underground tower" in its log before the opening narration, the villain's
// name and the last act's place with them (live table of 2026-12-12). A
// thread past the first whose name or goal says what the plan is still
// keeping (the antagonist, the final boss, a later act's boss or place) is
// held: pending, with the words it is held for, and on no log. The first
// narration that says one of those words opens it (releaseThreadsNamedIn),
// and so does the arc's own refresh when it marks the thread active.

// The words one name is known by: the name whole, and each capitalised word
// of it a line might use alone ("Malin" for "Malin Thorne").
export function nameTerms(name: string): string[] {
  const whole = name.trim().replace(ARTICLE, "");
  const key = textKey(whole);
  if (key.length < 4) {
    return [];
  }
  const words = whole
    .split(/\s+/)
    .filter((word) => /^\p{Lu}/u.test(word))
    .map((word) => textKey(word))
    .filter((word) => word.length >= 4 && !TITLE_WORDS.has(word));
  return [...new Set([key, ...words])];
}

// What the plan is still keeping from the party, as the words a quest line
// would give it away by. `publicText` is what the table has already read
// (its own title, premise and setting): a word in it is no secret.
export function spoilerTerms(plan: PlanShape, publicText: string, act = 1): string[] {
  const later = plan.sketches.filter((sketch) => sketch.act > act);
  const people = [antagonistName(plan.antagonist), plan.villain?.name ?? "", plan.villain?.face ?? "", plan.finaleBoss?.name ?? "", ...later.map((sketch) => sketch.boss?.name ?? "")];
  const places = later.map((sketch) => textKey((sketch.place ?? "").trim().replace(ARTICLE, ""))).filter((place) => place.length >= 4);
  return [...new Set([...people.flatMap(nameTerms), ...places])].filter((term) => !containsPhrase(publicText, term));
}

const significant = (text: string) => textKey(text.trim().replace(ARTICLE, "")).split(" ").filter((word) => word.length >= 4);

// The words a thread is held for, or none: the terms its name or goal say,
// and its own name when that is a later act's place cut short ("The Hidden
// Tower" for "Hidden Tower Beneath the Mill").
function heldTermsOf(subArc: Pick<SubArc, "name" | "goal">, plan: PlanShape, terms: readonly string[], publicText: string, act: number): string[] {
  const said = `${subArc.name}\n${subArc.goal}`;
  const found = terms.filter((term) => containsPhrase(said, term));
  const nameWords = significant(subArc.name);
  const short = nameWords.join(" ");
  if (nameWords.length >= 2 && !containsPhrase(publicText, short)) {
    for (const sketch of plan.sketches) {
      const placeWords = new Set(significant(sketch.place ?? ""));
      if (sketch.act > act && nameWords.every((word) => placeWords.has(word))) {
        found.push(short);
      }
    }
  }
  return [...new Set(found)];
}

// The arc with those threads held. The first thread is the job the story
// opens on and is never held; nor is one already settled. `joined`: the arc
// has just taken on an act, and only the side quest that came with it is
// looked at, against the acts after that one.
export function holdSpoilerThreads(arc: StoryArc, publicText: string, joined?: ReadonlySet<string>): StoryArc {
  if (!arc.saga) {
    return arc;
  }
  const plan: PlanShape = { antagonist: arc.antagonist, sketches: arc.saga.sketches, finaleBoss: arc.saga.finaleBoss, ...(arc.villain ? { villain: arc.villain } : {}) };
  const act = joined ? arc.acts : 1;
  const terms = spoilerTerms(plan, publicText, act);
  let changed = false;
  const subArcs = arc.subArcs.map((subArc, index) => {
    if (joined ? !joined.has(subArc.id) : index === 0) {
      return subArc;
    }
    if (subArc.status !== "active" && subArc.status !== "pending") {
      return subArc;
    }
    const heldFor = heldTermsOf(subArc, plan, terms, publicText, act);
    if (!heldFor.length) {
      return subArc;
    }
    changed = true;
    return { ...subArc, status: "pending" as const, heldFor };
  });
  return changed ? { ...arc, subArcs } : arc;
}

// Whether a thread is held off the quest log.
export function threadHeld(subArc: Pick<SubArc, "status" | "heldFor">): boolean {
  return subArc.status === "pending" && Boolean(subArc.heldFor?.length);
}

// The arc with every held thread opened that `told` names, or null when it
// names none: the story has said the word, so the quest it spoils is no
// secret any more.
export function releaseThreadsNamedIn(arc: StoryArc, told: string): StoryArc | null {
  let changed = false;
  const subArcs = arc.subArcs.map((subArc) => {
    if (!threadHeld(subArc) || !(subArc.heldFor ?? []).some((term) => containsPhrase(told, term))) {
      return subArc;
    }
    changed = true;
    const { heldFor: _heldFor, ...open } = subArc;
    return { ...open, status: "active" as const };
  });
  return changed ? { ...arc, subArcs, updatedAt: new Date().toISOString() } : null;
}

// What is wrong with the shape of a freshly plotted saga's acts, in words
// its planner can act on (arc.ts asks for one more plot when there is
// any). These are the marks of the saga that was one errand cut in four:
// the villain standing as an early act's boss, one boss or one place
// serving two acts, and a last act that does not end on the final boss.
//
// `minActs`: how many the campaign's length asks for. A plan that came back
// with three acts for a story of five was played as one of three.
export function sagaPlanProblems(plan: PlanShape, minActs = 0): string[] {
  const sketches = plan.sketches;
  const problems: string[] = sketches.length < minActs ? [`The plan has ${sketches.length} act${sketches.length === 1 ? "" : "s"}. Write at least ${minActs}, each an adventure of its own.`] : [];
  if (sketches.length < 2) {
    return problems;
  }
  const last = sketches[sketches.length - 1];
  const finalBoss = plan.finaleBoss?.name || last.boss?.name || "";
  const villain = antagonistName(plan.antagonist);
  for (const sketch of sketches.slice(0, -1)) {
    if (!sketch.boss) {
      continue;
    }
    if (finalBoss && sameName(sketch.boss.name, finalBoss)) {
      problems.push(
        `Act ${sketch.act}'s boss is the final boss (${finalBoss}). The final boss is fought in the last act only; give act ${sketch.act} a different boss and keep ${finalBoss} for the last act.`,
      );
    } else if (villain && sameName(sketch.boss.name, villain)) {
      problems.push(
        `Act ${sketch.act}'s boss (${sketch.boss.name}) is the antagonist. The antagonist stays out of reach until the last act; give act ${sketch.act} a different boss.`,
      );
    }
  }
  if (last.boss && plan.finaleBoss && !sameName(last.boss.name, plan.finaleBoss.name)) {
    problems.push(
      `The last act's boss (${last.boss.name}) is not the final boss (${plan.finaleBoss.name}). The last act ends on the final boss: name the same one in both.`,
    );
  }
  sketches.forEach((sketch, index) => {
    const before = sketches.slice(0, index);
    const twin = sketch.boss ? before.find((other) => other.boss && sameName(other.boss.name, sketch.boss!.name)) : undefined;
    if (twin && sketch !== last) {
      problems.push(
        `Acts ${twin.act} and ${sketch.act} share a boss (${sketch.boss!.name}). Each act is its own adventure with its own boss.`,
      );
    }
    const neighbour = sketch.place ? before.find((other) => other.place && sameName(other.place, sketch.place!)) : undefined;
    if (neighbour) {
      problems.push(
        `Acts ${neighbour.act} and ${sketch.act} are set in the same place (${sketch.place}). Each act is set somewhere of its own.`,
      );
    }
  });
  return problems;
}

// What is wrong with an opening act written for that plan: its beats
// belong to act 1. Whoever a later act is saving may be named, seen or
// revealed in them (that is foreshadowing), but is not fought there. Read
// from the fight steps, whose kind is the engine's word in every table
// language, never from the beat's own prose.
export function openingActProblems(plan: PlanShape, beats: Array<{ waypoints?: Waypoint[] }>): string[] {
  const sketches = plan.sketches;
  if (sketches.length < 2) {
    return [];
  }
  const last = sketches[sketches.length - 1];
  const finalBoss = plan.finaleBoss?.name || last.boss?.name || "";
  const villain = antagonistName(plan.antagonist);
  const saved = [
    ...sketches.slice(1).flatMap((sketch) => (sketch.boss ? [{ name: sketch.boss.name, whose: `act ${sketch.act}'s boss` }] : [])),
    ...(finalBoss ? [{ name: finalBoss, whose: "the final boss" }] : []),
    ...(villain ? [{ name: villain, whose: "the antagonist" }] : []),
  ];
  const reached = new Map<string, string>();
  for (const beat of beats) {
    for (const boss of saved) {
      const fought = (beat.waypoints ?? []).some((waypoint) => waypoint.kind === "fight" && sameName(waypoint.text, boss.name));
      if (fought && ![...reached.keys()].some((name) => sameName(name, boss.name))) {
        reached.set(boss.name, boss.whose);
      }
    }
  }
  return reached.size
    ? [
        `Act 1's beats reach past act 1: they already fight ${[...reached].map(([name, whose]) => `${name} (${whose})`).join(", ")}. Every act 1 beat happens inside act 1 and the last one is act 1's own boss; the later acts' bosses, the antagonist and the final boss are not fought in them.`,
      ]
    : [];
}

// Both, for a saga already assembled.
export function sagaShapeProblems(arc: StoryArc): string[] {
  if (!arc.saga) {
    return [];
  }
  const plan = { antagonist: arc.antagonist, sketches: arc.saga.sketches, finaleBoss: arc.saga.finaleBoss };
  return [...sagaPlanProblems(plan), ...openingActProblems(plan, arc.beats.filter((beat) => beat.act === 1))];
}

// One-time v1 -> v2 upgrade: adds the cast and event layers and tags beats
// with acts. Beat text and statuses are never touched, so a mid-campaign arc
// keeps all its progress.
export function applyArcEnrichment(arc: StoryArc, enrichment: ArcEnrichment): StoryArc {
  const next = cloneArc(arc);
  for (const mapping of enrichment.beatActs) {
    const beat = next.beats[mapping.beat - 1];
    if (beat) {
      beat.act = mapping.act;
    }
  }
  next.acts = next.beats.reduce((highest, beat) => Math.max(highest, beat.act), 1);
  appendCast(next, enrichment.cast);
  appendEvents(next, enrichment.events);
  next.updatedAt = new Date().toISOString();
  return next;
}

// 1-based number of the [NOW] beat, or null when the arc is exhausted.
export function activeBeatNumber(arc: StoryArc): number | null {
  const index = arc.beats.findIndex((beat) => beat.status === "active");
  return index < 0 ? null : index + 1;
}

// Marks one beat done and advances [NOW]. This is the chapter heartbeat:
// the DM calls complete_beat when the story actually moves, which is what
// closes a chapter, so a party that spends twenty messages searching one
// room completes no beat and stays in the same chapter. Returns null when
// the number is not a real unsettled beat so the tool can say why.
export function completeBeat(
  arc: StoryArc,
  beatNumber: number,
): { arc: StoryArc; beat: ArcBeat } | null {
  const beat = arc.beats[beatNumber - 1];
  if (!beat || beat.status === "done" || beat.status === "skipped") {
    return null;
  }
  const next = cloneArc(arc);
  next.beats[beatNumber - 1].status = "done";
  reseatActiveBeat(next.beats, null);
  next.updatedAt = new Date().toISOString();
  return { arc: next, beat: next.beats[beatNumber - 1] };
}

export function arcExhausted(arc: StoryArc): boolean {
  return arc.beats.every((beat) => beat.status === "done" || beat.status === "skipped");
}

const BEAT_MARKERS: Record<BeatStatus, string> = {
  done: "[done]",
  active: "[NOW]",
  pending: "[ahead]",
  skipped: "[skipped]",
};

const EVENT_LABELS: Record<ArcEventKind, string> = {
  npc_encounter: "NPC encounter",
  ally: "ally",
  twist: "twist",
  betrayal: "betrayal",
  deadline: "deadline",
  discovery: "discovery",
  setpiece: "set piece",
};

const behindIt = (arc: StoryArc) => (arc.villain ? `${villainFace(arc.villain)}, who is behind it, is still at large. ` : "");

// What the GM is told while a finished saga rests. Told that "a sequel saga
// will be planned at the chapter break", a narrator asked for a last quiet
// scene ended it on "footsteps in the shallows": a hook for the story it
// had been promised.
const STORY_AT_REST =
  "The story rests here: nothing new is planned unless the party lead asks for it. Open no new hook: no new threat, no stranger with a job, no ominous last line. If the players start something of their own, follow it at their pace.";

export const ARC_TURNING_HEADING = "GM story arc, where it stands now (secret; steer toward the [NOW] beat, never reveal or quote any of it):";

// Which of the cast a turn is shown, in the plan's own order. The first six
// ever written stood here for good: by a campaign's third act they were the
// people of its first, and nobody the act in play was about was among them.
// So: whoever the plan turns on, whoever this act is written around, then
// whoever joined last.
function shownCast(arc: StoryArc, act: number): ArcNpc[] {
  const active = arc.cast.filter((npc) => npc.status === "active");
  if (active.length <= RENDER_CAST) {
    return active;
  }
  const written = [
    ...arc.beats.filter((beat) => beat.act === act).flatMap((beat) => [beat.text, ...(beat.waypoints ?? []).map((step) => step.text)]),
    ...arc.events.filter((event) => event.status === "pending" && event.actHint === act).map((event) => `${event.name}\n${event.detail}`),
  ].join("\n");
  const weight = (npc: ArcNpc) => (planTurnsOn(arc, npc) ? 2 : nameTerms(npc.name).some((term) => containsPhrase(written, term)) ? 1 : 0);
  const chosen = new Set(
    active
      .map((npc, index) => ({ npc, index, weight: weight(npc) }))
      .sort((a, b) => b.weight - a.weight || b.index - a.index)
      .slice(0, RENDER_CAST)
      .map((entry) => entry.npc),
  );
  return active.filter((npc) => chosen.has(npc));
}

// Bounded GAME STATE render. The header carries the steering instruction:
// aim scenes at the [NOW] beat, improvise the path, never dump the plot.
export function renderArcForPrompt(arc: StoryArc, cues?: SceneCues): string {
  return renderArcPrompt(arc, cues).text;
}

// The render with its own account of what it chose (issue #301): which
// planned events were shown or held back and why, and how many beats the
// window around [NOW] carried. `cues` is the scene as the prompt knows it;
// without them events order by act hint alone, as the refresh passes do.
//
// `turningApart`: the beats with their marks and waypoints, and the planned
// events, come back as `turning` for the part of the prompt that is read
// afresh every turn (prompt.ts momentApart). A ticked waypoint, a beat done
// or an event fired is ordinary play, and in the arc's own text each one had
// the premise, the canon and the sheets read again. What is left in `text`
// (premise, saga, coming acts, finale, cast, quests) changes when the plan is
// rewritten. `turning` opens on a line that says it is the GM's secret, which
// the arc's heading said for it.
//
// `play`: the render is for a turn at the table, not for a planner. Only the
// next act is shown of the ones ahead, and the finale once no act waits
// before it: what a GM never read it cannot let slip two acts early, or walk
// a scene toward. Whoever the plan keeps for a later act is marked with it
// (arc-secrets-logic.ts); `met` are the people the table has met.
//
// `treasure`: the act's hoard has not been found yet (act-hoard.ts), so the GM
// is told where it lies and what to call when the party comes to it.
export function renderArcPrompt(
  arc: StoryArc,
  cues?: SceneCues,
  options: { turningApart?: boolean; play?: { met: readonly string[]; treasure?: boolean } } = {},
): { text: string; turning: string; trace: ArcTrace; events: string[] } {
  const trace: ArcTrace = { events: [], beats: { shown: 0, total: arc.beats.length }, chars: 0, budgetChars: 0 };
  // The planned events shown, one whole entry each (its text may run over
  // lines): prompt.ts tells apart the ones the newest line added.
  const events: string[] = [];
  const lines = [
    // What the plan holds as not yet known is said to be so where it stands
    // (the cast's aims and the quests' hooks below): listed in the same voice
    // as what the table knows, a narration told the party a quest's hook and
    // a companion's hidden purpose as plain fact (full campaign run,
    // 2026-12-26).
    "GM story arc (secret; steer scenes toward the [NOW] beat while improvising freely on the way there; never reveal, quote, or rush it). A line marked SECRET is something the party does not know yet: no narration states it or takes it as known, until play reveals it (a check won, a clue found, someone telling). The plan follows the table, never the reverse: once play has settled, killed or left behind what a beat, event or act ahead is about, never steer back to it or stage it again; play on from what is true now, and the plan is rewritten at the chapter break. The final boss and the bosses of later acts are out of reach until their acts (the party finds their agents, traces and traps); one the party ends early all the same stays ended. When your narration actually accomplishes the [NOW] beat, call complete_beat in that same reply. A beat listed with waypoints completes by itself once every one is ticked; they are a checklist, not a schedule: a step counts whenever it happens, on a beat ahead too, and is never played twice. The server ticks them from your move_party, update_location, set_npc, npc_reaction, social_check, grant_item, purchase, tick_objective and end_encounter calls when the party reaches a place, meets a person, gains a thing, finishes an objective or wins a fight; pass a [NOW] step's number as `waypoint` on that call, whatever you call the place, person or thing:",
    `Premise: ${arc.premise}`,
  ];
  const turning = options.turningApart ? [ARC_TURNING_HEADING] : lines;
  const saga = arc.saga;
  // A saga the table ended early has no stakes left to raise and no
  // antagonist left to play: naming them every turn is how a GM kept
  // steering at a villain the party had already beaten.
  const endedEarly = saga?.concluded ?? "";
  // What the mark means is said the first time it stands.
  let meaning = ": until then heard of, never met";
  const kept = (person: string) => {
    const mark = options.play ? keptMark(arc, person, options.play.met) : null;
    if (!mark) {
      return "";
    }
    if (mark.met) {
      return ` (MAY BE MET; who they really are stays hidden until ${mark.until.toUpperCase()})`;
    }
    const said = ` (KEEP FOR ${mark.until.toUpperCase()}${meaning})`;
    meaning = "";
    return said;
  };
  if (endedEarly) {
    lines.push(`The party ended this saga's central conflict ahead of the plan: ${endedEarly}`);
  } else {
    if (arc.stakes) {
      lines.push(`Stakes: ${arc.stakes}`);
    }
    // What the villain is about while the party is busy: the same line for a
    // whole act or more, so the prompt stays as it was read.
    const step = villainStep(arc);
    const underWay = step ? ` | SECRET, their plan now: ${step}` : "";
    const behind = arc.villain && !sameName(antagonistName(arc.antagonist), arc.villain.name) ? arc.villain : null;
    if (arc.antagonist) {
      lines.push(`Antagonist${kept(arc.antagonist)}: ${arc.antagonist}${behind ? "" : underWay}`);
    }
    if (behind) {
      lines.push(`The villain behind it all${kept(villainFace(behind))}: ${villainLine(behind)}${underWay}`);
    }
  }

  const activeIndex = arc.beats.findIndex((beat) => beat.status === "active");
  const currentAct = activeIndex >= 0 ? arc.beats[activeIndex].act : arc.acts;
  const partInPlay = arc.mainQuest ? partNow(arc.mainQuest) : null;
  if (saga) {
    lines.push(
      partInPlay
        ? `Main quest: "${arc.mainQuest!.title}", part ${partInPlay.part} of ${arc.mainQuest!.parts.length}: "${saga.title}", act ${currentAct} of ${saga.plannedActs} planned.`
        : `Saga${saga.sagaIndex > 1 ? ` ${saga.sagaIndex} (sequel)` : ""}: "${saga.title}", act ${currentAct} of ${saga.plannedActs} planned.`,
    );
    for (const prior of saga.priorSagas.slice(-2)) {
      lines.push(`Previously concluded: "${prior.title}" (${prior.resolution})`);
    }
  }
  turning.push("Main beats:");
  let renderedAct = 0;
  // The window: a few beats behind [NOW], more ahead, and a count for the
  // rest of the act; an act already written but not yet reached shows its
  // first few lines. With no [NOW] (the act is played out) the window sits
  // on the last beat.
  const anchor = activeIndex >= 0 ? activeIndex : arc.beats.length - 1;
  const visible = (index: number, beat: ArcBeat) =>
    beat.act === currentAct
      ? index >= anchor - RENDER_BEATS_BEHIND && index <= anchor + RENDER_BEATS_AHEAD
      : arc.beats.filter((entry) => entry.act === beat.act).indexOf(beat) < RENDER_FUTURE_ACT_BEATS;
  const hiddenBefore = new Map<number, number>();
  const hiddenAfter = new Map<number, number>();
  arc.beats.forEach((beat, index) => {
    if (beat.act >= currentAct && !visible(index, beat)) {
      const bucket = beat.act === currentAct && index < anchor ? hiddenBefore : hiddenAfter;
      bucket.set(beat.act, (bucket.get(beat.act) ?? 0) + 1);
    }
  });
  let lastShownAct = 0;
  arc.beats.slice(0, MAX_BEATS).forEach((beat, index) => {
    // Acts the party has finished collapse to one line; only the current and
    // coming acts are worth their tokens every turn. A saga sketch milestone
    // is the cheaper one-liner when it exists.
    if (beat.act < currentAct) {
      if (beat.act !== renderedAct) {
        renderedAct = beat.act;
        const milestone = saga?.sketches.find((entry) => entry.act === beat.act)?.milestone;
        if (milestone) {
          turning.push(`Act ${beat.act} (finished): ${milestone}`);
        } else {
          const actBeats = arc.beats.filter((entry) => entry.act === beat.act);
          turning.push(
            `Act ${beat.act} (finished): ${actBeats
              .map((entry) => `${entry.text}${entry.status === "skipped" ? " [skipped]" : ""}`)
              .join("; ")}`,
          );
        }
      }
      return;
    }
    if (beat.act !== renderedAct) {
      renderedAct = beat.act;
      turning.push(`Act ${beat.act}:`);
      const before = hiddenBefore.get(beat.act) ?? 0;
      if (before) {
        turning.push(`   (${before} earlier beat${before === 1 ? "" : "s"} of this act already played)`);
      }
    }
    if (!visible(index, beat)) {
      const after = hiddenAfter.get(beat.act) ?? 0;
      if (after && lastShownAct !== beat.act) {
        lastShownAct = beat.act;
        turning.push(`   (...and ${after} more beat${after === 1 ? "" : "s"} in this act, in order)`);
      }
      return;
    }
    trace.beats.shown += 1;
    const detail = beat.detail ? ` | table: ${beat.detail}` : "";
    turning.push(`${index + 1}. ${BEAT_MARKERS[beat.status]} ${beat.text}${detail}`);
    // Only the beat in play shows its checklist: the others' steps are
    // tokens spent on a road the party is not on yet. A beat ahead shows its
    // own once play has ticked something on it, so the GM reads what is
    // already credited and does not stage it again.
    const credited = beat.status === "pending" && beat.act === currentAct && Boolean(beat.waypoints?.some((waypoint) => waypoint.done));
    if ((beat.status === "active" || credited) && beat.waypoints?.length) {
      turning.push(
        `   waypoints: ${beat.waypoints
          .map((waypoint, index) => `${index + 1}. [${waypoint.done ? "x" : " "}] ${waypoint.text} (${waypoint.kind})`)
          .join(" | ")}`,
      );
    }
    if (beat.status === "active" && beat.cardId) {
      turning.push(`   (the card this beat was written from, in full: read_card ${index + 1})`);
    }
  });

  const spot = options.play?.treasure && activeIndex >= 0 ? treasureSpot(arc, currentAct) : "";
  if (spot) {
    turning.push(`This act's treasure, not found yet: ${spot}. When the party comes to it, call roll_treasure and tell them finding it.`);
  }

  // Future acts render as their sketches: the next one in full (its planned
  // allies and party hooks are what the DM should be seeding now), the rest
  // as a milestone and boss line each.
  let actsWait = false;
  if (saga) {
    const ahead = saga.sketches.filter(
      (sketch) => sketch.status === "sketch" && sketch.act > arc.acts,
    );
    const shown = options.play ? 1 : RENDER_FUTURE_SKETCHES;
    actsWait = ahead.length > 0;
    ahead.slice(0, shown).forEach((sketch, index) => {
      const boss = `${sketch.place ? ` | at: ${sketch.place}` : ""}${sketch.boss ? ` | planned boss: ${sketch.boss.name}` : ""}`;
      const extras =
        index === 0
          ? `${sketch.allies.length ? ` | planned allies: ${sketch.allies.join("; ")}` : ""}${sketch.hooks.length ? ` | party hooks: ${sketch.hooks.join("; ")}` : ""}`
          : "";
      lines.push(`Act ${sketch.act} (ahead, sketch only): ${sketch.milestone}${boss}${extras}`);
    });
    if (ahead.length > shown) {
      const extra = ahead.length - shown;
      lines.push(`(...and ${extra} more sketched act${extra === 1 ? "" : "s"} before the finale)`);
    }
  }

  if (endedEarly || (options.play && actsWait)) {
    // The planned finale never came and never will, or its time is not yet.
  } else if (arc.finale) {
    lines.push(
      `Finale: ${arc.finale}${saga?.finaleBoss ? ` | final boss: ${saga.finaleBoss.name}` : ""}`,
    );
  } else if (saga?.finaleBoss) {
    lines.push(`Finale: the final boss is ${saga.finaleBoss.name}. ${saga.finaleBoss.detail}`);
  }

  // A gap between acts (or sagas) must not read as "the story is over": the
  // next tier is planned at the chapter break, so hold the table in the
  // aftermath instead of improvising a new main plot that the plan will then
  // contradict.
  if (arcExhausted(arc)) {
    if (nextSketchAct(arc)) {
      turning.push(
        "The current act is complete; the next act will be planned at the chapter break. Play a breather or transition scene that follows from what just happened, and do not open a new major storyline yourself.",
      );
    } else if (partsAhead(arc).length) {
      // The end of a part is a victory with the villain still out there, not
      // the end of the story.
      turning.push(
        `This part of the main quest is won; the next part will be planned at the chapter break. Play the aftermath: what the party won, who thanks them, time to rest, train and spend. ${behindIt(arc)}Do not open the next storyline yourself.`,
      );
    } else if (endedEarly) {
      turning.push(`This saga is over, sooner than planned. Play the aftermath of what the party actually did and let them savor it. The [skipped] beats never happened: never steer toward them. ${STORY_AT_REST}`);
    } else if (saga) {
      turning.push(`The saga has reached its end. Play the homecoming and let the party savor the outcome: the way back, the people they saved, what it cost. ${STORY_AT_REST}`);
    }
  }

  const cast = shownCast(arc, currentAct);
  if (cast.length) {
    lines.push(
      "Recurring cast (the arc's own people; when one actually appears in a scene, register them with set_npc so their attitude persists):",
    );
    for (const npc of cast) {
      lines.push(
        `- ${npc.name}${kept(npc.name)}${npc.role ? `, ${npc.role}` : ""}${npc.agenda ? ` | SECRET aim: ${npc.agenda}` : ""}${npc.notes ? ` | so far: ${npc.notes}` : ""}`,
      );
    }
  }

  const pending = arc.events.filter((event) => event.status === "pending");
  if (pending.length) {
    turning.push(
      "Planned events (opportunities, NOT a schedule; fire one only when the fiction naturally reaches its trigger, and if the table went elsewhere, hold it, adapt it, or let it go, never bend a scene to force one):",
    );
    // The scene's own events first, the rest by act hint, inside a
    // character budget (arc-relevance.ts); what was held back is named by
    // id so the DM can still open it.
    const castName = (event: ArcEvent) => arc.cast.find((npc) => npc.id === event.castId)?.name;
    const eventLine = (event: ArcEvent) => {
      const extra =
        event.kind === "ally"
          ? " (an ally who fights goes through add_companion: kind party if they stay, kind guest for one scene)"
          : "";
      return `- [${event.id}] ${EVENT_LABELS[event.kind]}: ${event.name}${event.trigger ? ` | when: ${event.trigger}` : ""} | ${event.detail}${extra}`;
    };
    const selection = selectPendingEvents(
      pending.map((event) => ({ ...event, castName: castName(event) })),
      currentAct,
      cues,
      (event) => eventLine(event).length,
    );
    // Shown in the arc's own order, whichever of them the scene matched:
    // which events are shown follows the scene, but listed scene-first the
    // same four events changed places from one turn to the next, and a
    // narrator that keeps the prompt it has read (llama.cpp) read the rest of
    // GAME STATE and the whole transcript again each time they did (live
    // table of 2026-12-12: 8,000 tokens, over twenty seconds a turn).
    const arcOrder = new Map(pending.map((event, index) => [event.id, index]));
    for (const event of [...selection.included].sort((a, b) => (arcOrder.get(a.id) ?? 0) - (arcOrder.get(b.id) ?? 0))) {
      turning.push(eventLine(event));
      events.push(eventLine(event));
    }
    trace.events = selection.picks;
    trace.chars = selection.chars;
    trace.budgetChars = RENDER_EVENT_CHARS;
    const held = selection.picks.filter((pick) => !pick.included);
    const carded = selection.included.some((event) => event.cardId);
    if (held.length || carded) {
      turning.push(
        `   (${held.length ? `${held.length} more planned and held back for room: ${held.map((pick) => pick.id).join(", ")}. ` : ""}An event's full card, when it came from the storyboard: read_card with its id.)`,
      );
    }
  }

  const open = renderedOpenSubArcs(arc);
  if (open.length) {
    lines.push("Active quests (quest-scale arcs; weave them toward the main beats):");
    for (const subArc of open) {
      const beats = subArc.beats.length ? ` | expected: ${subArc.beats.join(" -> ")}` : "";
      lines.push(`- [${subArc.id}] ${subArc.name} | goal: ${subArc.goal}${subArc.hook ? ` | SECRET: ${subArc.hook}` : ""}${beats}`);
    }
  }
  const settled = arc.subArcs.filter(
    (subArc) => subArc.status === "resolved" || subArc.status === "abandoned",
  );
  if (settled.length) {
    lines.push(
      `Settled: ${settled
        .slice(-3)
        .map((subArc) => `${subArc.name} (${subArc.resolution || subArc.status})`)
        .join("; ")}`,
    );
  }
  return { text: lines.join("\n"), turning: options.turningApart ? turning.join("\n") : "", trace, events };
}

