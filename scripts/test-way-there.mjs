// What a journey passes (src/lib/dm/way-there.ts) and when an old fact was
// noted (src/lib/dm/fact-age.ts). Arc run 2026-12-28, #68: walking home from
// the Convergence, the telling passed the Second Lamp, then the Third, then
// the Fourth, and put Sergeant Thessaly at the Third when the record had her
// at the Fourth; and a silence of "six days ago" stayed six days old for a
// month.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-way-there");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { setNpcState, upsertNpc } = await import("../src/lib/db/npcs.ts");
const { insertFact, getFactById } = await import("../src/lib/db/facts.ts");
const { notedOn } = await import("../src/lib/dm/fact-age.ts");

world.addHero({ name: "Sarnivax", class: "fighter", level: 5 });
// The road east, as the party walked it.
const road = ["Veydra", "Tower of the Second Lamp", "Tower of the Third Lamp", "Tower of the Fourth Lamp", "The Convergence"];
road.forEach((name, index) => upsertCurrentLocation({ campaignId: world.campaignId, name, layoutDescription: "", connections: index ? [road[index - 1]] : [], parentName: "" }));
upsertNpc({ campaignId: world.campaignId, name: "Sergeant Thessaly", location: "Tower of the Fourth Lamp" });
upsertNpc({ campaignId: world.campaignId, name: "Brother Reed", location: "the survey camp at the Tower of the Third Lamp" });
upsertNpc({ campaignId: world.campaignId, name: "Aldric Voss", location: "Veydra" });
const dead = upsertNpc({ campaignId: world.campaignId, name: "Sennar Vok", location: "Tower of the Third Lamp" });
setNpcState(dead.id, { ...dead.state, condition: "dead" });

await test("A journey home names the places between in their order, and who is at each.", async () => {
  const { result } = await world.invoke("travel", { days: 1, pace: "slow", reason: "The journey home to Veydra, stopping at each lamp to see what is growing." });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.onTheWay, ["Tower of the Fourth Lamp (Sergeant Thessaly there)", "Tower of the Third Lamp (Brother Reed there)", "Tower of the Second Lamp"]);
  assert.match(result.note, /in the order they are passed/);
});

await test("A leg that names no place, or the next one, says nothing more than it did.", async () => {
  for (const reason of ["Two more hours before dark.", "East to the Tower of the Fourth Lamp."]) {
    const { result } = await world.invoke("travel", { hours: 1, reason });
    assert.equal(result.onTheWay, undefined, reason);
    assert.doesNotMatch(String(result.note), /onTheWay/);
  }
});

await test("A fact that counts from its telling carries the day it was noted, once that day is over.", async () => {
  const { id } = insertFact({ campaignId: world.campaignId, category: "location", subject: "third lamp", fact: "The Third Lamp went silent six days ago.", knownBy: "party", source: "chapter" });
  const plain = insertFact({ campaignId: world.campaignId, category: "location", subject: "second lamp", fact: "The Second Lamp is dark.", knownBy: "party", source: "chapter" });
  assert.deepEqual(notedOn(world.campaign(), getFactById(id)), {}, "told today: it counts from today");
  await new Promise((resolve) => setTimeout(resolve, 5));
  await world.invoke("pass_time", { amount: 9, unit: "days" });
  const told = notedOn(world.campaign(), getFactById(id));
  assert.match(told.notedOn ?? "", /year/, JSON.stringify(told));
  await world.invoke("pass_time", { amount: 9, unit: "days" });
  assert.deepEqual(notedOn(world.campaign(), getFactById(id)), told, "the date stays the same from turn to turn");
  assert.deepEqual(notedOn(world.campaign(), getFactById(plain.id)), {});
});

world.close();
finish();
