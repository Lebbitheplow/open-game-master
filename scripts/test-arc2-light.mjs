// The light of a place and the lights carried through it (full arc run
// 2026-12-28).
//
// - #30: a garrison's yard was roofed by the keep's sound, a ridge top climbed
//   out of a cave read as the cave, a stair beneath a floor in ruins as the
//   open sky, and a chamber lined with burning jars as pitch dark.
// - #52: a lookout kept on an eight hours' march begun in daylight failed for
//   the dark it ended in.
// - #87: every hero lit a torch of their own on a wait, more went on the next
//   day's road, and nobody was told.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { offBoardLight, placeKindOf } = await import("../src/lib/dm/notice-logic.ts");
const { lightOffers, rollerLight } = await import("../src/lib/dm/place-light.ts");
const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");

const { test, finish } = suite("test-arc2-light");
const NIGHT = { hour: 23, sun: { sunrise: 7, sunset: 18 } };
const NOON = { hour: 12, sun: { sunrise: 7, sunset: 18 } };
const kind = (scene, name, description = "") => placeKindOf({ scene, name, description }, "english");
const light = (scene, name, description = "", sky = NOON) => offBoardLight({ sky, place: { scene, name, description }, language: "english" });

await test("the open air by a place's own name, whatever its sound", () => {
  assert.equal(kind("keep", "The Third Lamp's Garrison Yard", "A walled garrison yard around the dark Third Lamp tower: soldiers' fires in the quarters."), "outdoors");
  assert.equal(kind(null, "The Ridge Top", "The party climbs out onto low terraces of fused glass under a morning sky. The vault below lies back through the root-stair."), "outdoors");
  assert.equal(kind("cave", "The Ridge Top"), "outdoors");
  assert.equal(kind("castle_hall", "The Battlements of the Old Keep"), "outdoors");
  assert.equal(kind("tavern", "The yard behind the Gull"), "outdoors");
  // What only sounds like it is not.
  assert.equal(kind("keep", "The Eastern Quarters", "Sarnivax and Isk remain in the yard below."), "indoors");
  assert.equal(kind("keep", "The Yardmaster's Office"), "indoors");
  assert.equal(kind("tavern", "The Summit Inn"), "indoors");
  assert.equal(kind("cave", "The Fungus Terrace"), "underground");
  assert.equal(kind("cave", "The Seam's End Beneath the Ridge"), "underground");
  assert.equal(kind("dungeon", "The Cell Under the Courtyard"), "underground");
});

await test("rooms with ground over them are under ground, and what stands over such a room is not", () => {
  assert.equal(kind("ruins", "The Rooted Descent", "Beneath the waystation's floor, the seed's making has opened a stair of fused glass roots."), "underground");
  assert.equal(kind("arcane", "The Convergence", "A buried amphitheater of fused glass beneath the ridge: seven lines of lamp-light descend from seven arches."), "underground");
  assert.equal(kind("ruins", "The Passage Under the Fourth Lamp"), "underground");
  assert.equal(kind("ruins", "The Halfway Cistern", "A buried reservoir in a bowl of the Waste: a broken ring of dressed stone half-swallowed by sand marks its mouth."), "outdoors");
  assert.equal(kind("ruins", "The Waystation at the First Bend", "The road bends around a low shoulder of glass, and half-buried in it sits a waystation."), "outdoors");
  assert.equal(kind("camp", "Camp under the cliff", "Beneath the cliff, a ring of wagons."), "outdoors");
  assert.equal(kind("town", "Bridge Street", "Beneath the street runs a sewer."), "outdoors");
  assert.equal(kind("temple", "The Hall Below the Bell", "Pilgrims sleep on the benches."), "indoors");
  // A table in another language has only the sound to go by.
  assert.equal(placeKindOf({ scene: "keep", name: "Der Hof" }, "german"), "indoors");
});

await test("a room under ground whose lamps burn is dim, not dark; a dead lamp lights nothing", () => {
  assert.equal(light("dungeon", "The Chamber Beneath the Second Lamp", "A drum chamber under the tower's plinth, its walls lined with racks of glass jars lit from within by thin blue flames, each labelled in a careful hand."), "dim");
  assert.equal(light("arcane", "The Convergence", "A buried amphitheater of fused glass beneath the ridge: seven lines of lamp-light descend from seven arches."), "dim");
  assert.equal(light("crypt", "The Bone Hall", "Torches burn in iron rings along the wall."), "dim");
  for (const dark of [
    "A flagstoned passage, vaulted and cold, its walls partly fused glass that catches lamplight and gives it back wrong.",
    "The lamp-niche is a socket in the wall, its lantern long out.",
    "No torch burns here.",
    "Unlit braziers stand in the corners.",
    "A cold hearth and a row of candles that once burned.",
  ]) {
    assert.equal(light("dungeon", "The Passage", dark), "dark", dark);
  }
  assert.equal(light("forest", "The old road", "Fires burn far off.", NIGHT), "dark", "the open country keeps its night");
});

const world = await openWorld();
const model = await fakeModel();
await model.pointAt(world);
const torches = (qty) => [{ name: "Torch", qty }];
const wren = world.addHero({ name: "Wren", class: "rogue", level: 5, maxHp: 40, race: "human", equipment: torches(5) });
const isk = world.addHero({ name: "Isk", class: "fighter", level: 5, maxHp: 40, race: "human", equipment: torches(5) });
const ode = world.addHero({ name: "Ode", class: "barbarian", level: 5, maxHp: 40, race: "half-orc", equipment: torches(5) });
const left = (hero) => (world.sheet(hero.id).equipment.find((item) => item.name === "Torch")?.qty ?? 0);
const lines = () => listRecentMessages(world.campaignId, 60).filter((entry) => entry.authorType === "system").map((entry) => entry.content);
const setHour = (hour) => setClockInstant(world.campaignId, (Math.floor(getClock(world.campaignId).instant / 1440) + 1) * 1440 + hour * 60);
const calm = () => world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });

await test("a wait in the dark burns one light for the group, and the table is told", async () => {
  await world.invoke("move_party", { name: "The Sealed Vault", scene: "crypt", visionClear: false, layoutDescription: "A low vault of black stone." });
  setHour(9);
  const waited = await world.invoke("pass_time", { amount: 3, unit: "hours" });
  assert.equal(waited.ok, true, waited.error);
  assert.deepEqual([left(wren), left(isk), left(ode)], [2, 5, 5]);
  assert.ok(lines().includes("Lit in the dark: Torch (Wren). Burned out: Torch x3 (Wren)."), JSON.stringify(lines()));
});

await test("when that pack is empty the next bearer's light takes over; a hero with darkvision lights none", async () => {
  await world.invoke("pass_time", { amount: 4, unit: "hours" });
  assert.deepEqual([left(wren), left(isk), left(ode)], [0, 3, 5], JSON.stringify(lines().slice(-3)));
  world.patch(wren.id, { equipment: [] });
  world.patch(isk.id, { equipment: [] });
  await world.invoke("pass_time", { amount: 2, unit: "hours" });
  assert.equal(left(ode), 5);
});

await test("the road out of that vault lights nothing, and neither do days waited out", async () => {
  world.patch(wren.id, { equipment: torches(5) });
  world.patch(isk.id, { equipment: torches(5) });
  setHour(8);
  await calm();
  const road = await world.invoke("travel", { hours: 8, pace: "normal" });
  assert.equal(road.ok, true, road.error);
  assert.deepEqual([left(wren), left(isk)], [5, 5]);
  await world.invoke("pass_time", { amount: 2, unit: "days" });
  assert.deepEqual([left(wren), left(isk)], [5, 5]);
});

// Cap 0225: Isk held a lit torch and Vigil stood outside its light with no
// darkvision. That one was right, and stays.
await test("a torch a player lit burns its hour and is told as burned out", async () => {
  setHour(9);
  const lit = await world.invoke("use_item", { characterId: ode.id, item: "Torch" });
  assert.equal(lit.ok, true, lit.error);
  const before = [left(wren), left(isk), left(ode)];
  await world.invoke("pass_time", { amount: 1, unit: "hours" });
  assert.deepEqual([left(wren), left(isk), left(ode)], [before[0], before[1], before[2] - 1]);
  assert.ok(lines().at(-1).startsWith("Burned out: Torch (Ode).") || lines().includes("Burned out: Torch (Ode)."), JSON.stringify(lines().slice(-3)));
});

await test("what is offered against the dark names the others' lamps, and a hero's torch waits on their player", () => {
  const offers = lightOffers(world.campaignId, world.sheet(wren.id));
  assert.match(offers, /when that hero's player has said so/);
  assert.match(offers, /Lamps or a fire that others here keep light it too: seenIn "dim"/);
  for (const hero of [wren, isk, ode]) {
    world.patch(hero.id, { equipment: [] });
  }
  assert.equal(lightOffers(world.campaignId, world.sheet(wren.id)), ' Lamps or a fire that others here keep light it too: seenIn "dim".');
});

await test("the lookout on a day's march is kept in the light most of it had, and the next turn is played in the dark it ended in", async () => {
  await world.invoke("move_party", { name: "The Glass Flats", scene: "desert", visionClear: false, layoutDescription: "Open flats of fused sand." });
  await world.invoke("take_rest", { kind: "long" });
  setHour(13);
  await calm();
  model.script([
    reply({ calls: [call("travel", { hours: 8, pace: "normal", reason: "east across the flats" })] }),
    reply({ calls: [call("request_roll", { kind: "skill_check", characterId: wren.id, skill: "perception", dc: 5, by: "sight", visibility: "dm_only", reason: "Watching the flats as they walk" })] }),
    reply({ text: "Eight hours of glass, and the dark comes up out of the east." }),
  ]);
  await model.turn(world, "We walk east for the day. Wren scouts ahead and keeps watch.", wren.id, wren.userId);
  const results = model.requests.flatMap((request) => model.results(request)).map((entry) => entry.result);
  const walked = results.find((entry) => entry.pace || entry.milesCovered || entry.miles);
  assert.ok(walked && !walked.error, JSON.stringify(results).slice(0, 600));
  assert.ok(!results.some((entry) => entry.autoFailed), `failed for the dark: ${JSON.stringify(results).slice(0, 900)}`);
  assert.equal(rollerLight(world.campaignId, world.sheet(wren.id)), "dark", "the table plays on in the dark they walked into");
});

model.close();
world.close();
finish();
