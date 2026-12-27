// Time passes by itself (arc run 2026-12-26, item #27).
//
// The run's clock stood at 19:00 through a ritual, a row across the lake and
// back, a cellar search and a walk through town, and at 09:40 through a whole
// act: only rests and rituals moved it. Now a move between places takes its
// travel time and a story turn out of a fight takes a few minutes, unless the
// storyteller set the time in that turn.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { cleric, fightDummies, packAnswers } from "./lib/enforce-spells.mjs";

const logic = await import("../src/lib/dm/scene-time-logic.ts");
const { getClock, inShortRestWindow } = await import("../src/lib/db/clock.ts");
const { subscribe } = await import("../src/lib/events.ts");

const { test, finish } = suite("test-arc-clock");
await packAnswers();

await test("a move takes the time the places ask for", () => {
  const room = (name, partOf, kind) => ({ name, partOf, kind });
  const move = (from, to, distance = null) => logic.moveMinutes({ distance, from, to });
  // Rooms of one dungeon, then a room of a place and the place itself.
  assert.equal(move(room("The Cut Passage", "The Undercroft", "underground"), room("The Side Passage", "The Undercroft", "underground")), 2);
  assert.equal(move(room("The Undercroft", "Harrowmere ferry house", "underground"), room("Harrowmere ferry house", "Harrowmere", "indoors")), 2);
  // Places of one town.
  assert.equal(move(room("Harrowmere wharf", "Harrowmere", "outdoors"), room("Harrowmere market row", "Harrowmere", "outdoors")), 10);
  assert.equal(move(room("The Last Physic", "Harrowmere market row", "outdoors"), room("Harrowmere market row", "Harrowmere", "outdoors")), 10);
  // Nothing ties them together.
  assert.equal(move(room("Harrowmere waterfront", "Harrowmere", "outdoors"), room("The Drowned Chapel", "The lake", "outdoors")), 15);
  assert.equal(move(room("The camp", "", null), room("The old mill", "", null)), 15);
  // The call says how far.
  const far = (distance) => move(room("Harrowmere", "", "outdoors"), room("Dried Cove", "", "outdoors"), distance);
  assert.deepEqual(["nearby", "a few hours", "half a day", "a day"].map(far), [10, 180, 240, 480]);
  assert.equal(far("several days"), 0, "a journey of days is the travel tool's");
});

await test("a scene takes a few minutes: talk, an attempt, a search", () => {
  const scene = (calls, skills = [], usedTools = false) => logic.sceneMinutes({ calls, skills, usedTools });
  assert.equal(scene([]), 2);
  assert.equal(scene(["record_event", "set_npc"]), 2);
  assert.equal(scene(["social_check"]), 5);
  assert.equal(scene(["request_roll"], ["perception"]), 5);
  assert.equal(scene(["request_roll"], ["investigation"]), 10);
  assert.equal(scene(["request_roll"], [""], true), 10, "a lock picked with tools");
  for (const tool of ["take_rest", "pass_time", "travel", "downtime"]) {
    assert.equal(scene([tool, "request_roll"], ["investigation"]), null, `${tool} set the time`);
  }
});

const world = await openWorld();
const model = await fakeModel();
await model.pointAt(world);
const player = world.addUser("grusha");
const grusha = world.addHero({ user: player, name: "Grusha", class: "barbarian", race: "half-orc", level: 3, maxHp: 32 });
const pip = world.addHero({ name: "Pip", class: "rogue", level: 3 });
const tobin = world.addHero(cleric(3, { name: "Tobin" }));
const leave = subscribe(world.campaignId, () => {}, player.id);
const now = () => getClock(world.campaignId).instant;
const holds = (id, name) => world.sheet(id).conditions.some((entry) => entry.toLowerCase() === name);
const say = (text, hero = grusha) => model.turn(world, text, hero.id, hero.userId);
// The minutes one scripted turn passed.
async function passed(script, text, hero = grusha) {
  const before = now();
  model.script(script);
  await say(text, hero);
  return now() - before;
}

const placed = await world.invoke("move_party", { name: "Harrowmere wharf", scene: "harbour", partOf: "Harrowmere", visionClear: true, layoutDescription: "A narrow tongue of tarred planks juts into the black lake." });
assert.equal(placed.ok, true, placed.error);

await test("a turn of talk passes two minutes, and one that tried something passes five or ten", async () => {
  assert.equal(await passed([reply({ text: "Corl answers without looking away from the water." })], "Grusha asks Corl about the bell."), 2);
  const look = call("request_roll", { kind: "skill_check", characterId: pip.id, skill: "perception", by: "sight", seenIn: "bright", difficulty: "moderate", reason: "who else is watching" });
  assert.equal(await passed([reply({ calls: [look] }), reply({ text: "Pip counts two watchers at the windows." })], "Pip watches who else is watching. (Perception)", pip), 5);
  const search = call("request_roll", { kind: "skill_check", characterId: pip.id, skill: "investigation", by: "sight", seenIn: "bright", difficulty: "moderate", reason: "the net-mender's bench" });
  assert.equal(await passed([reply({ calls: [search] }), reply({ text: "Pip turns the bench over, slowly." })], "Pip searches the bench. (Investigation)", pip), 10);
});

await test("the storyteller's own time stands alone: nothing is added to pass_time or a rest", async () => {
  const wait = call("pass_time", { until: "23:00", reason: "waiting for the bell" });
  const before = now();
  model.script([reply({ calls: [wait] }), reply({ text: "The lane empties. At eleven the note comes up through the planks." })]);
  await say("We wait until 11 at night.");
  assert.equal(now() % 1440, 23 * 60, `the clock reads ${now() % 1440} minutes into the day, moved ${now() - before}`);
  assert.equal(await passed([reply({ calls: [call("take_rest", { kind: "short", reason: "an hour on the wharf" })] }), reply({ text: "An hour on the cold planks." })], "We rest an hour."), 60);
  // The few minutes of the next scene do not shut the choosing of hit dice.
  assert.equal(inShortRestWindow(world.campaignId, grusha.id), true);
  assert.equal(await passed([reply({ text: "Tobin hums the old tune while the others think." })], "Tobin hums.", tobin), 2);
  assert.equal(inShortRestWindow(world.campaignId, grusha.id), true, "a scene's own minutes closed the rest's hit dice");
  // Time the story names does.
  await world.invoke("pass_time", { amount: 10, unit: "minutes" });
  assert.equal(inShortRestWindow(world.campaignId, grusha.id), false);
  // And so does walking on: the rest is behind them.
  await world.invoke("take_rest", { kind: "short" });
  assert.equal(inShortRestWindow(world.campaignId, grusha.id), true);
  const away = call("move_party", { name: "Harrowmere ferry house", scene: "town", partOf: "Harrowmere", visionClear: true, layoutDescription: "A low square building of grey stone at the wharf's end." });
  await passed([reply({ calls: [away] }), reply({ text: "The ferry house door stands open." })], "We go up to the ferry house.");
  assert.equal(inShortRestWindow(world.campaignId, grusha.id), false, "the hit dice of a rest the party walked away from stayed open");
  const back = call("move_party", { name: "Harrowmere wharf", visionClear: true });
  await passed([reply({ calls: [back] }), reply({ text: "Back on the planks." })], "We go back down to the wharf.");
});

await test("a move takes its travel time on top of the scene, and none beside travel", async () => {
  const toRow = call("move_party", { name: "Harrowmere market row", scene: "market", partOf: "Harrowmere", visionClear: true, layoutDescription: "A shingle harbour street lined with nets." });
  assert.equal(await passed([reply({ calls: [toRow] }), reply({ text: "The lane opens onto the market row." })], "We walk up to the market."), 12, "ten minutes across town and two for the scene");
  const cove = call("move_party", { name: "Dried Cove", scene: "coast", direction: "north", distance: "a few hours", visionClear: true, layoutDescription: "A shingle cove, its boats long gone." });
  assert.equal(await passed([reply({ calls: [cove] }), reply({ text: "By the time the cove opens below you the sun has moved." })], "We walk up the coast to Dried Cove."), 182);
  const march = call("travel", { hours: 3, reason: "back down the coast" });
  const back = call("move_party", { name: "Harrowmere market row", visionClear: true });
  assert.equal(await passed([reply({ calls: [march, back] }), reply({ text: "Three hours back along the shingle." })], "We walk back to town."), 180, "the walk was counted beside the journey that made it");
});

await test("the GM at the console keeps the clock in their own hands: their move passes nothing by itself", async () => {
  const before = now();
  const moved = await world.invoke("move_party", { name: "Harrowmere wharf", visionClear: true });
  assert.equal(moved.ok, true, moved.error);
  assert.equal(now() - before, 0);
});

await test("a buff cast as the round ends is there for the next round, and gone after it", async () => {
  if (!world.hasPack) {
    return;
  }
  const cast = call("cast_buff", { characterId: tobin.id, spell: "Guidance", targetCharacterIds: [pip.id] });
  assert.equal(await passed([reply({ calls: [cast] }), reply({ text: "Tobin says the old words over Pip as he passes." })], "Tobin lays Guidance on Pip as he passes. \"Eyes open, little one.\"", tobin), 2);
  assert.ok(holds(pip.id, "guidance"), "Guidance was over before anyone could use it");
  assert.equal(world.sheet(tobin.id).concentratingOn, "Guidance");
  // Unused through the next scene, its minute is long over.
  assert.equal(await passed([reply({ text: "Corl says nothing for a long while." })], "Grusha waits for Corl to speak."), 2);
  assert.equal(holds(pip.id, "guidance"), false, "Guidance outlived the scene after it");
  assert.equal(world.sheet(tobin.id).concentratingOn ?? null, null);
});

await test("what waits on \"no time has passed since\" does not take a scene's own minutes for it", async () => {
  const { justRested } = await import("../src/lib/db/clock.ts");
  const { toldInstant } = await import("../src/lib/dm/calendar.ts");
  const rested = await world.invoke("take_rest", { kind: "short" });
  assert.equal(rested.ok, true, rested.error);
  const told = now();
  assert.equal(justRested(world.campaignId, grusha.id), true);
  // A turn of talk after the rest: the clock moves, told time does not.
  assert.equal(await passed([reply({ text: "They sit a while longer, saying little." })], "Grusha stretches her arm."), 2);
  assert.equal(toldInstant(getClock(world.campaignId)), told);
  assert.equal(justRested(world.campaignId, grusha.id), true, "a choice made as the rest ends came too late a turn on");
  // Time the story names ends it, and the clock's own minutes are absorbed.
  await world.invoke("pass_time", { amount: 10, unit: "minutes" });
  assert.equal(justRested(world.campaignId, grusha.id), false);
  assert.equal(toldInstant(getClock(world.campaignId)), now());
});

await test("in a fight nothing passes by itself", async () => {
  await fightDummies(world, 1);
  assert.equal(await passed([reply({ text: "The dummy creaks on its post. What does Grusha do?" })], "Grusha sizes it up."), 0);
  await world.invoke("end_encounter", { outcome: "victory" });
});

leave();
await model.close?.();
world.close();
finish();
