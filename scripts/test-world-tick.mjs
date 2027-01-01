// World tick engine: ramp math, statistical expected intervals with an
// injected RNG, encounter suppression, spark queue behavior, quiet
// timeskips, and state (de)serialization.
import assert from "node:assert/strict";
import {
  DEFAULT_TICK_CONFIG,
  drainSparks,
  takeSparks,
  emptyTickState,
  encounterChance,
  pacedTickConfig,
  parseTickState,
  storyMoved,
  storyPeaked,
  surpriseChance,
  tickWorld,
  tickWorldQuietly,
  disturbanceNote,
  disturbedAfter,
  timeskipDisturbance,
  TIMESKIP_ENCOUNTER_PERMILLE,
  worldArcChance,
} from "../src/lib/dm/world-tick-logic.ts";
import { normalizeWorldArcs, standsAtBrink } from "../src/lib/dm/world-arc-logic.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

// Deterministic LCG so statistical checks are reproducible.
function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const config = DEFAULT_TICK_CONFIG;

const arcFixture = () =>
  normalizeWorldArcs([
    {
      name: "The Summoning",
      driver: "cult",
      rungs: ["whisper", "omen", "beacon", "exodus", "dark"],
    },
  ]);

// The last rung is what happens if nobody stops it: the run of 2026-12-26
// read "the bell shatters, the Tidefather rises" as news while the party rowed
// out to stop it.
test("a thread the party opposes, or the story's own, holds one step from its end", () => {
  const always = () => 0;
  const [arc] = arcFixture();
  const brink = { ...arc, rung: arc.rungs.length - 2 };
  assert.equal(standsAtBrink({ ...brink, stance: "opposing" }, false), true);
  assert.equal(standsAtBrink(brink, true), true, "the antagonist's own thread, the story still open");
  assert.equal(standsAtBrink(brink, false), false, "a thread nobody is stopping runs out");
  assert.equal(standsAtBrink({ ...arc, rung: 1, stance: "opposing" }, true), false, "earlier rungs are the world moving");
  const held = tickWorld(emptyTickState(), [brink], { inEncounter: true, holds: (entry) => standsAtBrink(entry, true) }, always, config);
  assert.equal(held.worldArcs[0].rung, brink.rung);
  assert.deepEqual(held.reachedRungs, []);
  const loose = tickWorld(emptyTickState(), [brink], { inEncounter: true }, always, config);
  assert.equal(loose.worldArcs[0].status, "climax");
  // A long rest's ticks climb to the brink and stop there.
  const rested = tickWorldQuietly(emptyTickState(), [arc], 12, always, config, (entry) => standsAtBrink(entry, true));
  assert.equal(rested.worldArcs[0].rung, arc.rungs.length - 2);
  assert.equal(rested.worldArcs[0].status, "building");
});

test("ramps grow and cap", () => {
  assert.equal(surpriseChance(0, config), config.surprise.base);
  assert.ok(surpriseChance(10, config) > surpriseChance(1, config));
  assert.equal(surpriseChance(1000, config), config.surprise.cap);
  assert.equal(encounterChance(config.encounter.grace - 1, config), 0);
  assert.equal(encounterChance(1000, config), config.encounter.cap);
  const arc = arcFixture()[0];
  assert.equal(worldArcChance(arc, 0, config), arc.cadence);
  assert.equal(worldArcChance(arc, 1000, config), config.worldArcCap);
});

test("state round-trips and tolerates garbage", () => {
  assert.deepEqual(parseTickState(""), emptyTickState());
  assert.deepEqual(parseTickState("not json"), emptyTickState());
  const state = {
    turnCount: 7,
    sinceSurprise: 3,
    sinceEncounter: 5,
    sinceMoved: 2,
    arcWaits: { wa1: 4 },
    sparks: [{ kind: "surprise", text: "x" }, { kind: "stall", text: "z" }],
  };
  const parsed = parseTickState(JSON.stringify(state));
  assert.deepEqual(parsed, state);
  const bad = parseTickState(
    JSON.stringify({ turnCount: -3, sparks: [{ kind: "bogus", text: "y" }, { kind: "world" }] }),
  );
  assert.equal(bad.turnCount, 0);
  assert.deepEqual(bad.sparks, []);
});

test("a tick increments counters and fires nothing when rolls are high", () => {
  const result = tickWorld(emptyTickState(), arcFixture(), { inEncounter: false }, () => 0.999);
  assert.equal(result.state.turnCount, 1);
  assert.equal(result.state.sinceSurprise, 1);
  assert.deepEqual(result.state.sparks, []);
  assert.deepEqual(result.reachedRungs, []);
});

test("a guaranteed roll fires surprise and the world arc, and resets counters", () => {
  const result = tickWorld(emptyTickState(), arcFixture(), { inEncounter: false }, () => 0);
  assert.equal(result.state.sinceSurprise, 0);
  const kinds = result.state.sparks.map((spark) => spark.kind).sort();
  // Encounter is inside its grace window on turn 1, so it cannot fire.
  assert.deepEqual(kinds, ["surprise", "world"]);
  assert.equal(result.reachedRungs.length, 1);
  assert.equal(result.reachedRungs[0].rung, "whisper");
  assert.equal(result.worldArcs[0].rung, 0);
});

test("combat suppresses the encounter engine and freezes its clock", () => {
  let state = { ...emptyTickState(), sinceEncounter: 50 };
  const result = tickWorld(state, [], { inEncounter: true }, () => 0);
  assert.equal(result.state.sinceEncounter, 50);
  assert.ok(!result.state.sparks.some((spark) => spark.kind === "encounter"));
});

// The stall clock: the DM follows the players while the story moves, and is
// asked to bring the [NOW] beat closer only when it has stood still.
const still = { inEncounter: false };
test("the stall clock counts turns the story stood still and sends one note when it runs out", () => {
  let state = emptyTickState();
  for (let turn = 1; turn < config.stallTurns; turn += 1) {
    state = tickWorld(state, [], still, () => 0.999).state;
    assert.equal(state.sinceMoved, turn);
    assert.ok(!state.sparks.some((spark) => spark.kind === "stall"), `no stall note after ${turn} quiet turns`);
  }
  state = tickWorld(state, [], still, () => 0.999).state;
  const stall = state.sparks.filter((spark) => spark.kind === "stall");
  assert.equal(stall.length, 1, "the note goes out on the turn the clock runs out");
  assert.ok(stall[0].text.includes("[NOW] beat"), "it asks for the [NOW] beat, not a fight");
  assert.equal(state.sinceMoved, 0, "and the clock starts again");
});

test("a turn that moved the story, a fight, or something finding the party restarts the stall clock", () => {
  const waiting = { ...emptyTickState(), sinceMoved: config.stallTurns - 1 };
  const moved = tickWorld(waiting, [], { inEncounter: false, moved: true }, () => 0.999).state;
  assert.equal(moved.sinceMoved, 0);
  assert.ok(!moved.sparks.some((spark) => spark.kind === "stall"));
  const fighting = tickWorld(waiting, [], { inEncounter: true }, () => 0.999).state;
  assert.equal(fighting.sinceMoved, 0);
  const found = tickWorld({ ...waiting, sinceEncounter: 1000 }, [], still, () => 0).state;
  assert.ok(found.sparks.some((spark) => spark.kind === "encounter"));
  assert.ok(!found.sparks.some((spark) => spark.kind === "stall"), "an encounter is the story moving, no stall note beside it");
});

test("a stall clock of 0 never sends the note", () => {
  const off = { ...config, stallTurns: 0 };
  let state = emptyTickState();
  for (let turn = 0; turn < 50; turn += 1) {
    state = tickWorld(state, [], still, () => 0.999, off).state;
  }
  assert.ok(!state.sparks.some((spark) => spark.kind === "stall"));
});

test("the story moves with a ticked waypoint, a settled beat, a new place or a fight", () => {
  const mark = { beat: 0, ticked: 1, settled: 0, place: "oakhaven", fight: "" };
  assert.equal(storyMoved(mark, { ...mark }), false, "talk that changed nothing is not movement");
  assert.equal(storyMoved(mark, { ...mark, ticked: 2 }), true);
  assert.equal(storyMoved(mark, { ...mark, beat: 1, settled: 1 }), true);
  assert.equal(storyMoved(mark, { ...mark, place: "the road" }), true);
  assert.equal(storyMoved(mark, { ...mark, fight: "stag" }), true);
});

// Issue #1330: a won fight or a settled beat lands as a win. Trouble the
// dice queued before it waits, and the dice roll none on top of it.
test("a fight that ended or a beat that settled is a peak; other movement is not", () => {
  const mark = { beat: 0, ticked: 1, settled: 0, place: "oakhaven", fight: "" };
  assert.equal(storyPeaked({ ...mark, fight: "stag" }, mark), true, "the fight ended");
  assert.equal(storyPeaked(mark, { ...mark, beat: 1, settled: 1 }), true, "a beat settled");
  assert.equal(storyPeaked(mark, { ...mark, fight: "stag" }), false, "a fight starting is no win");
  assert.equal(storyPeaked(mark, { ...mark, place: "the road", ticked: 2 }), false, "a new place or a waypoint is no win");
  assert.equal(storyPeaked({ ...mark, fight: "stag" }, { ...mark, fight: "stag" }), false, "a fight going on is no win");
});

test("a peak drops the queued surprise, encounter and stall notes and keeps the world's news", () => {
  const queued = {
    ...emptyTickState(),
    sinceSurprise: 30,
    sinceEncounter: 80,
    sinceMoved: 3,
    sparks: [
      { kind: "surprise", text: "a reversal" },
      { kind: "encounter", text: "something finds the party" },
      { kind: "world", arcId: "a1", text: "word from the north" },
    ],
  };
  const after = tickWorld(queued, [], { inEncounter: false, moved: true, peaked: true }, () => 0).state;
  assert.deepEqual(after.sparks.map((spark) => spark.kind), ["world"], "the dice at 0 roll nothing on a peak");
  assert.equal(after.sinceSurprise, 0);
  assert.equal(after.sinceEncounter, 0, "the encounter clock starts again from the win");
  assert.equal(after.sinceMoved, 0);
  // The next turn rolls again, from the start of its ramp.
  const next = tickWorld(after, [], { inEncounter: false }, () => 0.999).state;
  assert.equal(next.sinceSurprise, 1);
  assert.equal(next.sinceEncounter, 1);
  assert.equal(encounterChance(next.sinceEncounter, config), 0, "inside the encounter grace again");
});

test("without a peak the dice roll as before", () => {
  const queued = { ...emptyTickState(), sinceEncounter: 80, sparks: [{ kind: "surprise", text: "a reversal" }] };
  const after = tickWorld(queued, [], { inEncounter: false, moved: true }, () => 0).state;
  assert.ok(after.sparks.some((spark) => spark.kind === "surprise"));
  assert.ok(after.sparks.some((spark) => spark.kind === "encounter"));
});

test("sparks replace per kind and the queue stays bounded", () => {
  let state = emptyTickState();
  for (let index = 0; index < 5; index += 1) {
    state = tickWorld(state, arcFixture(), { inEncounter: false }, () => 0).state;
  }
  assert.ok(state.sparks.length <= 3);
  assert.equal(state.sparks.filter((spark) => spark.kind === "surprise").length, 1);
  assert.deepEqual(drainSparks(state).sparks, []);
  // Word of the off-screen world waits where nobody could bring it; the
  // scene's own sparks do not.
  const queued = { ...state, sparks: [{ kind: "world", text: "w" }, { kind: "surprise", text: "s" }] };
  const held = takeSparks(queued, false);
  assert.deepEqual(held.sparks.map((spark) => spark.kind), ["surprise"]);
  assert.deepEqual(held.state.sparks.map((spark) => spark.kind), ["world"]);
  const told = takeSparks(queued, true);
  assert.deepEqual(told.sparks.map((spark) => spark.kind), ["world", "surprise"]);
  assert.deepEqual(told.state.sparks, []);
});

test("statistical expected intervals land in sane ranges", () => {
  const rng = makeRng(42);
  const runs = 3000;
  let surpriseTotal = 0;
  for (let run = 0; run < runs; run += 1) {
    let state = emptyTickState();
    let turns = 0;
    for (;;) {
      turns += 1;
      const result = tickWorld(state, [], { inEncounter: false }, rng);
      state = result.state;
      if (state.sinceSurprise === 0) {
        break;
      }
      if (turns > 500) {
        break;
      }
      state.sparks = [];
    }
    surpriseTotal += turns;
  }
  const surpriseMean = surpriseTotal / runs;
  assert.ok(
    surpriseMean > 8 && surpriseMean < 35,
    `surprise mean interval ${surpriseMean.toFixed(1)} out of range`,
  );
});

test("world arcs advance on a believable timescale", () => {
  const rng = makeRng(7);
  const runs = 1500;
  let total = 0;
  for (let run = 0; run < runs; run += 1) {
    let state = emptyTickState();
    let arcs = arcFixture();
    let turns = 0;
    while (arcs[0].rung < 0 && turns < 500) {
      turns += 1;
      const result = tickWorld(state, arcs, { inEncounter: false }, rng);
      state = { ...result.state, sparks: [] };
      arcs = result.worldArcs;
    }
    total += turns;
  }
  const mean = total / runs;
  assert.ok(mean > 10 && mean < 60, `world arc mean interval ${mean.toFixed(1)} out of range`);
});

test("quiet timeskips advance the world but queue no surprise/encounter sparks", () => {
  const result = tickWorldQuietly(emptyTickState(), arcFixture(), 5, () => 0);
  assert.equal(result.state.turnCount, 5);
  assert.ok(result.reachedRungs.length >= 1);
  assert.ok(result.state.sparks.every((spark) => spark.kind === "world"));
});

test("tick count is clamped on timeskips", () => {
  const result = tickWorldQuietly(emptyTickState(), [], 99, () => 0.999);
  assert.equal(result.state.turnCount, 12);
});

// Issue #432: a table's combat pace moves the encounter dice and what the
// spark asks for. The mean turns to the first encounter spark, with the
// surprise and world engines left out of the count.
function meanEncounterInterval(config, seed) {
  const rng = makeRng(seed);
  const runs = 3000;
  let total = 0;
  for (let run = 0; run < runs; run += 1) {
    let state = emptyTickState();
    let turns = 0;
    for (;;) {
      turns += 1;
      const result = tickWorld(state, [], { inEncounter: false }, rng, config);
      state = { ...result.state, sparks: [] };
      if (state.sinceEncounter === 0 || turns > 1000) {
        break;
      }
    }
    total += turns;
  }
  return total / runs;
}

test("combat pace: balanced is the config as given; fewer fights waits longer and more fights comes sooner", () => {
  assert.equal(pacedTickConfig(DEFAULT_TICK_CONFIG, "balanced"), DEFAULT_TICK_CONFIG);
  assert.equal(pacedTickConfig(DEFAULT_TICK_CONFIG, undefined), DEFAULT_TICK_CONFIG);
  const rare = meanEncounterInterval(pacedTickConfig(DEFAULT_TICK_CONFIG, "rare"), 11);
  const balanced = meanEncounterInterval(DEFAULT_TICK_CONFIG, 11);
  const frequent = meanEncounterInterval(pacedTickConfig(DEFAULT_TICK_CONFIG, "frequent"), 11);
  assert.ok(balanced > 25 && balanced < 45, `balanced ${balanced.toFixed(1)}`);
  assert.ok(rare > balanced * 1.4, `rare ${rare.toFixed(1)} vs balanced ${balanced.toFixed(1)}`);
  assert.ok(frequent < balanced * 0.75, `frequent ${frequent.toFixed(1)} vs balanced ${balanced.toFixed(1)}`);
});

test("combat pace: the spark asks for a fight at a frequent table and for a way past at a rare one", () => {
  const sparkOf = (config) =>
    tickWorld({ ...emptyTickState(), sinceEncounter: 200 }, [], { inEncounter: false }, () => 0, config).state.sparks.find(
      (spark) => spark.kind === "encounter",
    ).text;
  assert.match(sparkOf(DEFAULT_TICK_CONFIG), /It need not be hostile/);
  assert.match(sparkOf(pacedTickConfig(DEFAULT_TICK_CONFIG, "frequent")), /wants a fight/);
  assert.match(sparkOf(pacedTickConfig(DEFAULT_TICK_CONFIG, "rare")), /talk, sneak or bargain past/);
  // The server's own knobs still set the middle: a paced config scales them.
  const tuned = { ...DEFAULT_TICK_CONFIG, encounter: { grace: 30, slope: 4, cap: 200 } };
  assert.deepEqual(pacedTickConfig(tuned, "frequent").encounter, { grace: 15, slope: 8, cap: 400 });
  assert.deepEqual(pacedTickConfig(tuned, "rare").encounter, { grace: 60, slope: 2, cap: 100 });
});

test("a rest, a journey or a wait rolls each four-hour stretch for something finding the party, at the table's pace", () => {
  const always = () => 0;
  const never = () => 0.999;
  assert.equal(timeskipDisturbance(3, "balanced", never), null, "a quiet night stays quiet");
  assert.equal(timeskipDisturbance(0, "balanced", always), null, "no stretch, no roll");
  assert.equal(timeskipDisturbance(3, "balanced", always), 0, "the first stretch");
  let rolls = 0;
  assert.equal(timeskipDisturbance(3, "balanced", () => ((rolls += 1) === 2 ? 0 : 0.999)), 1, "the second stretch");
  // Where in the hours it falls: inside its own stretch, on a step the table
  // can say, never at the start or the very end.
  assert.equal(disturbedAfter({ index: 1, stretches: 3, minutes: 480, step: 60, rng: () => 0.5 }), 240);
  assert.equal(disturbedAfter({ index: 0, stretches: 3, minutes: 480, step: 60, rng: always }), 60);
  assert.equal(disturbedAfter({ index: 2, stretches: 3, minutes: 480, step: 60, rng: never }), 420);
  assert.equal(disturbedAfter({ index: 0, stretches: 1, minutes: 60, step: 10, rng: () => 0.5 }), 30, "an hour's rest is broken in its hour");
  const night = disturbanceNote("rest", "2 hours", "6 hours", "a thief at their packs");
  assert.match(night, /While the party rested, something found them after 2 hours, and the clock stopped there: a thief at their packs\./);
  assert.match(night, /tell in a sentence how it passes them by; never leave it out/);
  assert.match(night, /kept watch/);
  assert.match(night, /start_encounter only if violence/);
  assert.match(night, /Nobody has the rest's benefits yet: 6 hours of it are left/);
  const road = disturbanceNote("journey", "8 hours", null, "riders coming up fast from behind");
  assert.match(road, /On the road, something found the party as those 8 hours ended/);
  assert.doesNotMatch(road, /benefits/, "only a rest talks of the rest");
  // The roll is d1000 under the pace's permille, per stretch.
  const just = (value) => () => value / 1000;
  assert.equal(timeskipDisturbance(1, "balanced", just(TIMESKIP_ENCOUNTER_PERMILLE.balanced - 1)), 0);
  assert.equal(timeskipDisturbance(1, "balanced", just(TIMESKIP_ENCOUNTER_PERMILLE.balanced)), null);
  assert.equal(timeskipDisturbance(1, "frequent", just(100)), 0, "frequent fights: likelier");
  assert.equal(timeskipDisturbance(1, "rare", just(50)), null, "rare fights: less likely");
  // Seeded over many nights: about 1 - (1 - 0.08)^3, roughly 22%.
  let seed = 7;
  const rng = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let hit = 0;
  for (let index = 0; index < 4000; index += 1) {
    hit += timeskipDisturbance(3, "balanced", rng) === null ? 0 : 1;
  }
  assert.ok(hit / 4000 > 0.17 && hit / 4000 < 0.27, `about a fifth of nights: ${hit / 4000}`);
});

console.log(`${passed} world tick tests passed`);
