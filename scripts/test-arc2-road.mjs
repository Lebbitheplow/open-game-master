// On the road (full arc run 2026-12-28): the camp at the end of two days'
// march was filed at the camp they had left (#31), and a spell cast to pass
// unseen on a journey the server refused was spent all the same (#91).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-arc2-road");
const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const { getCurrentLocation } = await import("../src/lib/db/locations.ts");

const model = await fakeModel();

const OLD_CAMP = "A ring of salt boulders around a dead fire, thirty feet across.";
const NEW_CAMP = "A shelf of black glass above the shore, a lean-to of driftwood at its back.";

async function twoCamps(miles) {
  const world = await openWorld();
  const wren = world.addHero({ name: "Wren", class: "druid", level: 5, maxHp: 40, race: "human" });
  const isk = world.addHero({ name: "Isk", class: "rogue", level: 5, maxHp: 40, race: "human" });
  await world.invoke("move_party", { name: "Salt Ring Camp", layoutDescription: OLD_CAMP, visionClear: false });
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  setClockInstant(world.campaignId, (Math.floor(getClock(world.campaignId).instant / 1440) + 1) * 1440 + 9 * 60);
  const legs = [];
  for (const hours of miles) {
    const leg = await world.invoke("travel", { hours, pace: "normal" });
    assert.equal(leg.ok, true, leg.error);
    legs.push(leg.result);
    await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  }
  return { world, wren, isk, legs, ai: await aiEngine(world) };
}

await test("the new camp named as the old one is asked about once, and the walk's result says the map is behind", async () => {
  const { world, legs, ai } = await twoCamps([8]);
  assert.match(legs[0].note, /The map still has them at Salt Ring Camp, 24 miles back/);
  const call = { name: "Salt Ring Camp", layoutDescription: NEW_CAMP, visionClear: false };
  const asked = await ai.invoke("move_party", call);
  assert.equal(asked.ok, false);
  assert.equal(asked.retry, true);
  assert.match(asked.error, /walked 24 miles since Salt Ring Camp/);
  assert.equal(getCurrentLocation(world.campaignId).layoutDescription, OLD_CAMP, "the old camp keeps its layout");
  const moved = await ai.invoke("move_party", { ...call, name: "Glass Shelf Camp" });
  assert.equal(moved.ok, true, moved.error);
  assert.equal(getCurrentLocation(world.campaignId).name, "Glass Shelf Camp");
});

await test("a party that did turn back is let in by the same call sent again", async () => {
  const { world, ai } = await twoCamps([4, 4]);
  const call = { name: "Salt Ring Camp", layoutDescription: OLD_CAMP, visionClear: false };
  const asked = await ai.invoke("move_party", call);
  assert.match(asked.error ?? "", /walked 24 miles/);
  const back = await ai.invoke("move_party", call);
  assert.equal(back.ok, true, back.error);
  assert.equal(getCurrentLocation(world.campaignId).name, "Salt Ring Camp");
});

await test("a new layout written over the place they left is asked about too", async () => {
  const { world, ai } = await twoCamps([6]);
  const same = await ai.invoke("update_location", { layoutDescription: OLD_CAMP, visionClear: true });
  assert.equal(same.ok, true, "the layout it has already is nobody's new camp");
  const redrawn = await ai.invoke("update_location", { layoutDescription: NEW_CAMP, visionClear: false });
  assert.equal(redrawn.ok, false);
  assert.match(redrawn.error, /move_party/);
  assert.equal(getCurrentLocation(world.campaignId).layoutDescription, OLD_CAMP);
});

await test("an hour's walk, a place with another name and a person at the console are not asked", async () => {
  const near = await twoCamps([1]);
  assert.doesNotMatch(near.legs[0].note, /The map still has them/);
  assert.equal((await near.ai.invoke("move_party", { name: "Salt Ring Camp", layoutDescription: OLD_CAMP, visionClear: false })).ok, true);
  const named = await twoCamps([8]);
  assert.equal((await named.ai.invoke("move_party", { name: "The Glass Shore", layoutDescription: NEW_CAMP, visionClear: false })).ok, true);
  assert.equal(getClock(named.world.campaignId).setOut ?? null, null, "the next walk counts from here");
  const person = await twoCamps([8]);
  assert.equal((await person.world.invoke("move_party", { name: "Salt Ring Camp", layoutDescription: OLD_CAMP, visionClear: false })).ok, true);
});

// The evening of a day's march, a druid with Pass without Trace ready.
async function duskOnTheRoad() {
  const { world, wren, isk } = await twoCamps([8]);
  model.pointAt(world);
  world.patch(wren.id, {
    exhaustion: 0,
    equipment: [{ name: "Component pouch", qty: 1 }],
    spellcasting: { ability: "wis", cantrips: [], slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 } }, known: ["Pass without Trace", "Longstrider"], prepared: ["Pass without Trace", "Longstrider"] },
  });
  return { world, wren, isk };
}
const unseen = (wren, isk, more = {}) => call("cast_buff", { ...more, characterId: wren.id, spell: "Pass without Trace", targetCharacterIds: [wren.id, isk.id] });
const march = call("travel", { hours: 6, pace: "slow", reason: "on through the dark" });
const used = (world, wren) => world.sheet(wren.id).spellcasting.slots["2"].used;

await test("a spell cast for a march the players have not chosen is given back with the refusal", async () => {
  const { world, wren, isk } = await duskOnTheRoad();
  model.script([reply({ calls: [unseen(wren, isk), march] }), reply({ text: "Night comes down. Do you camp, or push on?" })]);
  await model.turn(world, "Wren lays Pass without Trace over the group and we slip on through the dark.", wren.id, wren.userId);
  const [cast, refused] = model.results(model.requests[1]).map((row) => row.result);
  assert.equal(cast.ok, true, JSON.stringify(cast));
  assert.match(refused.error, /forced march/);
  assert.match(refused.error, /Pass without Trace \(Wren\), cast this turn for the road, was taken back/);
  assert.equal(used(world, wren), 0, "the slot is whole");
  assert.equal(world.sheet(wren.id).concentratingOn ?? null, null);
  assert.deepEqual([...world.sheet(wren.id).conditions, ...world.sheet(isk.id).conditions], []);
});

await test("cast after the refusal it is held once, and sent again for something here and now it is cast", async () => {
  const { world, wren, isk } = await duskOnTheRoad();
  model.script([reply({ calls: [march] }), reply({ calls: [unseen(wren, isk)] }), reply({ calls: [unseen(wren, isk, { reason: "hiding from the riders on the ridge now" })] }), reply({ text: "The dark folds over you. Do you camp, or push on?" })]);
  await model.turn(world, "We slip on through the dark, Pass without Trace over all of us.", wren.id, wren.userId);
  const [, held] = model.results(model.requests[2]).map((row) => row.result);
  assert.equal(held.retry, true, JSON.stringify(held));
  assert.match(held.error, /The march has not begun/);
  assert.match(held.error, /Nothing was cast/);
  assert.equal(used(world, wren), 1, "the second send is the storyteller's word that it was for here and now");
});

await test("a march the server runs keeps the spell cast for it", async () => {
  const { world, wren, isk } = await duskOnTheRoad();
  setClockInstant(world.campaignId, (Math.floor(getClock(world.campaignId).instant / 1440) + 1) * 1440 + 9 * 60);
  model.script([reply({ calls: [unseen(wren, isk), call("travel", { hours: 1, pace: "slow" })] }), reply({ text: "An hour of soft ground, and nobody sees you pass." })]);
  await model.turn(world, "Wren casts Pass without Trace and we set out.", wren.id, wren.userId);
  const [cast, walked] = model.results(model.requests[1]).map((row) => row.result);
  assert.equal(cast.ok, true, JSON.stringify(cast));
  assert.equal(typeof walked.error, "undefined", JSON.stringify(walked));
  assert.equal(used(world, wren), 1);
});

finish();
