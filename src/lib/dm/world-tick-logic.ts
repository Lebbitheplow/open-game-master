import {
  advanceWorldArc,
  stanceCadence,
  type WorldArc,
} from "./world-arc-logic.ts";

// Pure per-turn world tick, kept free of alias imports so node test scripts
// (scripts/test-world-tick.mjs) can load it directly.
//
// Three probability engines roll silently after each DM turn on a d1000
// with chances that RAMP the longer nothing has happened, so quiet
// stretches build toward something without ever being on a fixed timer:
// - surprise: a small in-scene complication or reversal
// - encounter: something finds the party (suppressed during combat)
// - world arcs: each off-screen clock's next rung (see world-arc-logic.ts)
// A fired engine pushes a "spark": a DIRECTOR NOTE the NEXT player-driven
// turn weaves in, so background dice never trigger model calls themselves.
// One more spark is no dice at all: a story that has not moved for a set
// number of turns (no waypoint, beat, new place or fight) gets a "stall"
// note asking the DM to bring the [NOW] beat closer. The DM follows the
// players while they are busy, and pushes only when play stands still.
// A turn that ended a fight or settled a beat is a peak (issue #1330): its
// win lands before the next trouble, so the surprise and encounter dice skip
// it, drop what they had queued and start their clocks again.

export type SparkKind = "surprise" | "encounter" | "world" | "stall";

export type Spark = {
  kind: SparkKind;
  text: string;
  // The world arc that fired this spark, when kind = world.
  arcId?: string;
};

export type WorldTickState = {
  turnCount: number;
  sinceSurprise: number;
  sinceEncounter: number;
  // Turns since the story last moved (see storyMoved below).
  sinceMoved: number;
  // Turns each world arc has waited since it last advanced, by arc id.
  arcWaits: Record<string, number>;
  sparks: Spark[];
};

export type TickConfig = {
  surprise: { base: number; slope: number; cap: number };
  encounter: { grace: number; slope: number; cap: number };
  worldArcSlope: number;
  worldArcCap: number;
  // Turns without the story moving before the stall note; 0 never sends it.
  stallTurns: number;
  // What an encounter spark asks of the DM; the balanced wording when unset.
  encounterText?: string;
};

// Permille ramps: expected intervals of roughly ~20 turns (surprise),
// ~35 turns (encounter, after its grace), ~25 turns per world-arc rung at
// the default cadence. Overridable via DM_TICK_* env (read by the caller).
export const DEFAULT_TICK_CONFIG: TickConfig = {
  surprise: { base: 5, slope: 4, cap: 150 },
  encounter: { grace: 10, slope: 3, cap: 100 },
  worldArcSlope: 2,
  worldArcCap: 100,
  stallTurns: 6,
};

const MAX_SPARKS = 3;

export function emptyTickState(): WorldTickState {
  return { turnCount: 0, sinceSurprise: 0, sinceEncounter: 0, sinceMoved: 0, arcWaits: {}, sparks: [] };
}

export function parseTickState(raw: string): WorldTickState {
  if (!raw) {
    return emptyTickState();
  }
  try {
    const parsed = JSON.parse(raw) as Partial<WorldTickState>;
    const count = (value: unknown) => Math.max(0, Math.floor(Number(value)) || 0);
    const arcWaits: Record<string, number> = {};
    if (parsed.arcWaits && typeof parsed.arcWaits === "object") {
      for (const [key, value] of Object.entries(parsed.arcWaits)) {
        arcWaits[key] = count(value);
      }
    }
    return {
      turnCount: count(parsed.turnCount),
      sinceSurprise: count(parsed.sinceSurprise),
      sinceEncounter: count(parsed.sinceEncounter),
      sinceMoved: count(parsed.sinceMoved),
      arcWaits,
      sparks: (Array.isArray(parsed.sparks) ? parsed.sparks : [])
        .filter(
          (spark): spark is Spark =>
            Boolean(spark) &&
            (spark.kind === "surprise" || spark.kind === "encounter" || spark.kind === "world" || spark.kind === "stall") &&
            typeof spark.text === "string" &&
            Boolean(spark.text),
        )
        .slice(0, MAX_SPARKS),
    };
  } catch {
    return emptyTickState();
  }
}

export function surpriseChance(turnsSince: number, config: TickConfig): number {
  return Math.min(config.surprise.cap, config.surprise.base + config.surprise.slope * turnsSince);
}

export function encounterChance(turnsSince: number, config: TickConfig): number {
  if (turnsSince < config.encounter.grace) {
    return 0;
  }
  return Math.min(config.encounter.cap, config.encounter.slope * (turnsSince - config.encounter.grace));
}

export function worldArcChance(arc: WorldArc, turnsWaited: number, config: TickConfig): number {
  return Math.min(config.worldArcCap, stanceCadence(arc) + config.worldArcSlope * turnsWaited);
}

export type Rng = () => number; // uniform in [0, 1)

const SURPRISE_SPARK =
  "Work a small surprise into the next scene: a reversal, an odd discovery, an unexpected arrival, or a complication in whatever the party is doing. Keep it proportionate; not every surprise is a threat.";
const ENCOUNTER_SPARK =
  "Something finds the party: an encounter fitting the current location and hour arrives on its own (a patrol, a beast, a traveler, trouble). It need not be hostile; if violence breaks out, use start_encounter.";
const STALL_SPARK =
  "The story has stood still for a while. Unless the players are busy with something of their own, bring it a step closer to the [NOW] beat in this scene: a lead turns up, someone arrives with news, or a complication asks for a choice.";

// Where the story stands, as far as the stall clock cares: the [NOW] beat
// and how many of its waypoints are ticked, how many beats are settled, the
// place the party is in and the fight it is in. Any change between the start
// and the end of a turn is the story moving.
export type StoryMark = { beat: number; ticked: number; settled: number; place: string; fight: string };

// A peak: the turn ended the fight the party was in, or settled a beat.
export function storyPeaked(before: StoryMark, after: StoryMark): boolean {
  return Boolean(before.fight && !after.fight) || after.settled > before.settled;
}

export function storyMoved(before: StoryMark, after: StoryMark): boolean {
  return (
    before.beat !== after.beat ||
    before.ticked !== after.ticked ||
    before.settled !== after.settled ||
    before.place !== after.place ||
    before.fight !== after.fight
  );
}

// A table's combat pace (issue #432, the campaign's combatPace): the
// encounter dice relative to the server's own (so the DM_TICK_* knobs still
// set the middle), and what the spark asks for. Fewer fights waits twice as
// long before the first, climbs at half the rate to half the cap, and asks
// for something the party can get past; more fights does the reverse and
// asks for trouble that wants a fight. Balanced is the config as given.
// Averages at the defaults: about 60 turns, 33, and 21.
export type CombatPace = "rare" | "balanced" | "frequent";

const RARE_ENCOUNTER_SPARK =
  "Something finds the party: an encounter fitting the current location and hour arrives on its own (a traveler, a patrol, a wary beast). Make it something they can talk, sneak or bargain past; use start_encounter only if the players choose violence.";
const FREQUENT_ENCOUNTER_SPARK =
  "Trouble finds the party: an encounter fitting the current location and hour that wants a fight (an ambush, a patrol that will not be talked down, a hungry beast). Open it with start_encounter when the violence starts.";

export function pacedTickConfig(config: TickConfig, pace: CombatPace | undefined): TickConfig {
  if (!pace || pace === "balanced") {
    return config;
  }
  const { grace, slope, cap } = config.encounter;
  return pace === "rare"
    ? {
        ...config,
        encounter: { grace: grace * 2, slope: Math.max(1, Math.floor(slope / 2)), cap: Math.round(cap / 2) },
        encounterText: RARE_ENCOUNTER_SPARK,
      }
    : {
        ...config,
        encounter: { grace: Math.ceil(grace / 2), slope: slope * 2, cap: Math.min(1000, cap * 2) },
        encounterText: FREQUENT_ENCOUNTER_SPARK,
      };
}

// A d1000 chance scaled by a realm's danger (100 = the campaign's usual
// odds, 200 twice as often, 0 never), kept inside the die.
export function scaleByDanger(permille: number, danger: number): number {
  const share = Number.isFinite(danger) ? Math.max(0, danger) / 100 : 1;
  return Math.max(0, Math.min(1000, Math.round(permille * share)));
}

// A realm's danger (issue 1352; 100 = the campaign's usual odds, 200 twice
// as often, 0 never) on the per-turn encounter dice: the climb and the cap
// scale together, so a quiet demiplane finds the party less often and a
// plane of fire more, at any combat pace. The surprise and stall dice are
// the story's, not the land's, and stay as they are.
export function dangerTickConfig(config: TickConfig, danger: number): TickConfig {
  if (danger === 100) {
    return config;
  }
  const { slope, cap } = config.encounter;
  return { ...config, encounter: { ...config.encounter, slope: scaleByDanger(slope, danger), cap: scaleByDanger(cap, danger) } };
}

function pushSpark(sparks: Spark[], spark: Spark): Spark[] {
  // One pending spark per kind; newest wins, queue stays bounded.
  return [...sparks.filter((entry) => entry.kind !== spark.kind), spark].slice(-MAX_SPARKS);
}

export type TickResult = {
  state: WorldTickState;
  // World arcs after any rung advances (unchanged references otherwise).
  worldArcs: WorldArc[];
  // Rung texts reached this tick, for the fact record.
  reachedRungs: Array<{ arc: WorldArc; rung: string }>;
};

// One post-turn tick. Pure: dice come from the injected rng. `moved` is
// whether the turn just played moved the story (storyMoved), `peaked`
// whether it ended a fight or settled a beat (storyPeaked).
export function tickWorld(
  state: WorldTickState,
  worldArcs: WorldArc[],
  // `holds`: whether a world arc stands at the brink (world-arc-logic.ts
  // standsAtBrink) and does not roll for its last rung.
  options: { inEncounter: boolean; moved?: boolean; peaked?: boolean; holds?: (arc: WorldArc) => boolean },
  rng: Rng,
  config: TickConfig = DEFAULT_TICK_CONFIG,
): TickResult {
  const roll = () => Math.floor(rng() * 1000);
  const peaked = options.peaked === true;
  // A peak keeps only the off-screen world's news: a surprise, an encounter
  // or a stall note queued before it would land on the win itself.
  let sparks = peaked ? state.sparks.filter((spark) => spark.kind === "world") : state.sparks;
  const next: WorldTickState = {
    turnCount: state.turnCount + 1,
    sinceSurprise: peaked ? 0 : state.sinceSurprise + 1,
    sinceEncounter: peaked ? 0 : state.sinceEncounter + 1,
    // A fight is the story moving; so is anything the turn changed.
    sinceMoved: options.moved || options.inEncounter || peaked ? 0 : state.sinceMoved + 1,
    arcWaits: { ...state.arcWaits },
    sparks,
  };

  // No dice for trouble on the turn of a win.
  if (!peaked && roll() < surpriseChance(next.sinceSurprise, config)) {
    sparks = pushSpark(sparks, { kind: "surprise", text: SURPRISE_SPARK });
    next.sinceSurprise = 0;
  }
  if (peaked) {
    // Its clock already starts again from the win (above).
  } else if (options.inEncounter) {
    // Combat pauses the encounter clock entirely.
    next.sinceEncounter = state.sinceEncounter;
  } else if (roll() < encounterChance(next.sinceEncounter, config)) {
    sparks = pushSpark(sparks, { kind: "encounter", text: config.encounterText ?? ENCOUNTER_SPARK });
    next.sinceEncounter = 0;
    // Something finding the party moves the story too.
    next.sinceMoved = 0;
  }
  if (config.stallTurns > 0 && next.sinceMoved >= config.stallTurns) {
    sparks = pushSpark(sparks, { kind: "stall", text: STALL_SPARK });
    next.sinceMoved = 0;
  }

  const reachedRungs: Array<{ arc: WorldArc; rung: string }> = [];
  const advanced = worldArcs.map((arc) => {
    if (arc.status === "resolved") {
      delete next.arcWaits[arc.id];
      return arc;
    }
    const waited = (next.arcWaits[arc.id] ?? 0) + 1;
    if (options.holds?.(arc)) {
      next.arcWaits[arc.id] = waited;
      return arc;
    }
    if (roll() < worldArcChance(arc, waited, config)) {
      const result = advanceWorldArc(arc);
      next.arcWaits[arc.id] = 0;
      if (result.reachedRung) {
        reachedRungs.push({ arc: result.arc, rung: result.reachedRung });
        sparks = pushSpark(sparks, {
          kind: "world",
          arcId: arc.id,
          text: `Off-screen development in "${result.arc.name}": ${result.reachedRung} Let word of it reach the party naturally this scene or soon: rumor, news, refugees, aftermath.`,
        });
      }
      return result.arc;
    }
    next.arcWaits[arc.id] = waited;
    return arc;
  });

  next.sparks = sparks;
  return { state: next, worldArcs: advanced, reachedRungs };
}

// Timeskips (a long rest, a journey) are several quiet ticks at once, with
// no surprise/encounter sparks piling up: only the world moves.
export function tickWorldQuietly(
  state: WorldTickState,
  worldArcs: WorldArc[],
  ticks: number,
  rng: Rng,
  config: TickConfig = DEFAULT_TICK_CONFIG,
  holds?: (arc: WorldArc) => boolean,
): TickResult {
  let current: TickResult = { state, worldArcs, reachedRungs: [] };
  const all: Array<{ arc: WorldArc; rung: string }> = [];
  for (let index = 0; index < Math.max(1, Math.min(ticks, 12)); index += 1) {
    const before = current.state.sparks;
    current = tickWorld(current.state, current.worldArcs, { inEncounter: true, holds }, rng, config);
    // inEncounter suppresses the encounter engine; drop any surprise spark
    // the quiet tick generated and keep only world sparks.
    current.state.sparks = [
      ...before.filter((spark) => spark.kind !== "world"),
      ...current.state.sparks.filter((spark) => spark.kind === "world"),
    ].slice(-MAX_SPARKS);
    all.push(...current.reachedRungs);
  }
  return { ...current, reachedRungs: all };
}

// Something finding the party while time passes over it: a night's rest, a
// journey, a long wait. The quiet ticks above keep the turn-paced engines
// out of a timeskip, so the hours themselves roll: one d1000 per four-hour
// stretch, at the table's combat pace. What it is (an assault, a noise, a
// visitor, a thief) fits the place and is the narrator's to choose; the
// roll only says that something comes.
export type TimeskipKind = "rest" | "journey" | "wait";
export const TIMESKIP_ENCOUNTER_PERMILLE: Record<CombatPace, number> = { rare: 40, balanced: 80, frequent: 150 };

const TIMESKIP_OPENING: Record<TimeskipKind, string> = {
  rest: "While the party rested, something found them",
  journey: "On the road, something found the party",
  wait: "While the party waited, something found them",
};

// Which of the stretches something finds the party in, counted from 0, or
// null for a quiet passage of time.
export function timeskipDisturbance(
  stretches: number,
  pace: CombatPace | undefined,
  rng: Rng,
  // The realm's danger, as dangerTickConfig reads it (issue 1352).
  danger = 100,
): number | null {
  const chance = scaleByDanger(TIMESKIP_ENCOUNTER_PERMILLE[pace ?? "balanced"], danger);
  const count = Math.max(0, Math.min(stretches, 12));
  for (let index = 0; index < count; index += 1) {
    if (Math.floor(rng() * 1000) < chance) {
      return index;
    }
  }
  return null;
}

// The minutes into the time asked for at which it happens: somewhere in its
// own stretch, on a step of the clock the table can say (`step`: 10 minutes,
// or a whole hour on the road), and never at the very start or the very end.
export function disturbedAfter(input: { index: number; stretches: number; minutes: number; step: number; rng: Rng }): number {
  const { index, minutes, step, rng } = input;
  const long = minutes / Math.max(1, Math.min(input.stretches, 12));
  const at = Math.round((long * (index + rng())) / step) * step;
  return Math.max(step, Math.min(Math.floor((minutes - 1) / step) * step, at));
}

// What the narrator is told of it. The clock has stopped at that minute
// (`after`, with `left` still to go): it used to run the whole rest first and
// then tell of something in the second of three stretches, so a night broken
// at midnight was played at dawn, healed and rested (arc run 2026-12-28, #33).
// `what`: what found them (found-them-logic.ts). `left` 0: the time ran to its end and it happens there.
export function disturbanceNote(kind: TimeskipKind, after: string, left: string | null, what: string): string {
  return [
    `${TIMESKIP_OPENING[kind]}${left ? ` after ${after}, and the clock stopped there` : ` as those ${after} ended`}: ${what}. The server rolled it and the table has read those words, so this stretch was not quiet. What it is at bottom and what it wants are yours: it need not mean harm.`,
    "Whoever kept watch sees it coming; those asleep wake to it, surprised if it is hostile and nobody watched.",
    "Play it out with the table, or where it cannot be, tell in a sentence how it passes them by; never leave it out. Give the characters on stage their turn, and open start_encounter only if violence breaks out.",
    // An interruption of under an hour does not undo a long rest (SRD 5.1,
    // Long Rest), so the rest goes on from where it was broken.
    ...(kind === "rest" && left ? [`Nobody has the rest's benefits yet: ${left} of it are left. If they settle again within the hour, take_rest long goes on for those and then gives them.`] : []),
    ...(kind === "wait" && left ? [`${left} of the wait are left: pass_time again if they go on waiting.`] : []),
  ].join(" ");
}

// Sparks are consumed the moment a turn's prompt carried them.
export function drainSparks(state: WorldTickState): WorldTickState {
  return { ...state, sparks: [] };
}

// What a turn's prompt takes from the queue. Word of the off-screen world
// needs someone to bring it: while the party stands where no word reaches (a
// flooded tunnel, the deep wood; src/lib/world/news-logic.ts wordReaches) a
// world spark waits in the queue instead of asking the GM to "let word of it
// reach the party" there. The other sparks are the scene's own and go at once.
export function takeSparks(state: WorldTickState, wordReaches: boolean): { sparks: Spark[]; state: WorldTickState } {
  const waiting = wordReaches ? [] : state.sparks.filter((spark) => spark.kind === "world");
  return { sparks: state.sparks.filter((spark) => !waiting.includes(spark)), state: { ...drainSparks(state), sparks: waiting } };
}
