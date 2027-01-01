// A journey something stops, and where places lie (full epic run 2027-01-01,
// #35 and #36). Ten hours of rowing stopped after two and were told as a quiet
// stretch; two calls more sailed the same voyage again; three hours out to sea
// were undone by one move in no time; and Threepenny lay south of Amberley
// Stair on one day and north of it on the next.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine, call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

process.env.TIMESKIP_ENCOUNTERS = "rolled";
const { test, finish } = suite("test-stopped-journey");
const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const { getCurrentLocation, getLocationByName } = await import("../src/lib/db/locations.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getOverworld } = await import("../src/lib/db/overworld.ts");
const { stoppedJourneyLine } = await import("../src/lib/dm/stopped-journey.ts");
const { wayLines } = await import("../src/lib/dm/ways.ts");
const { FOUND_THEM } = await import("../src/lib/dm/found-them-logic.ts");
const { goesBack, goingTo, headingIn, minutesFrom, pointOf, roundTrip, runsAgainst, withWay } = await import("../src/lib/dm/ways-logic.ts");

async function rolled(value, run) {
  const real = Math.random;
  Math.random = () => value;
  try {
    return await run();
  } finally {
    Math.random = real;
  }
}
const QUIET = 0.999;
const ROW = { aboard: "rowboat", pace: "normal" };

async function harbour(settings = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, worldSimulation: true, ...settings } });
  const fen = world.addHero({ name: "Fen", class: "ranger", level: 5, maxHp: 40, race: "human" });
  await world.invoke("move_party", { name: "Threepenny", scene: "harbour", visionClear: false, layoutDescription: "A terraced fishing town climbing the cliff." });
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  setClockInstant(world.campaignId, (Math.floor(getClock(world.campaignId).instant / 1440) + 1) * 1440 + 8 * 60);
  return { world, fen, ai: await aiEngine(world) };
}
const now = (world) => getClock(world.campaignId).instant;
const told = (world) => listRecentMessages(world.campaignId, 20).filter((entry) => entry.authorType === "system").at(-1)?.content ?? "";
const goTo = (ai, name, more = {}) => ai.invoke("move_party", { name, scene: "coast", visionClear: false, layoutDescription: `${name}, black rock at the water's edge.`, ...more });

await test("What stops a journey is named to the table, is played before the way goes on, and the rest of it is kept", async () => {
  const { world, ai } = await harbour();
  const began = now(world);
  const out = await rolled(0, () => ai.invoke("travel", { ...ROW, hours: 10, reason: "Auntie rows south toward Amberley Stair" }));
  assert.equal(out.ok, true, out.error);
  const result = out.result;
  assert.equal(now(world) - began, 60);
  assert.ok(FOUND_THEM.water.includes(result.foundThem), result.foundThem);
  assert.match(told(world), /Something finds them: /);
  assert.ok(told(world).includes(result.foundThem), "the table read what stopped it");
  assert.match(result.note, /about 9 hours of it are left/);
  assert.match(stoppedJourneyLine(world.campaignId), /about 9 hours still to go/);

  const again = await ai.invoke("travel", {});
  assert.equal(again.ok, false);
  assert.match(again.error, /has just stopped for this/);
  assert.equal(now(world) - began, 60, "the clock moved past it");

  ai.fresh();
  const on = await rolled(QUIET, () => ai.invoke("travel", {}));
  assert.equal(on.ok, true, on.error);
  assert.equal(on.result.aboard, "rowboat", "the rest of the way is gone as the first of it was");
  assert.equal(now(world) - began, 600, "ten hours in all");
  assert.equal(stoppedJourneyLine(world.campaignId), null);
  assert.equal((await ai.invoke("travel", {})).ok, false, "nothing is left to go on with");
});

await test("A part of the way gone counts off what is left, and a way elsewhere is another journey", async () => {
  const { world, ai } = await harbour();
  await rolled(0, () => ai.invoke("travel", { ...ROW, hours: 10, reason: "Auntie rows south toward Amberley Stair" }));
  ai.fresh();
  await rolled(QUIET, () => ai.invoke("travel", { ...ROW, hours: 2, reason: "on south, toward Amberley Stair" }));
  assert.match(stoppedJourneyLine(world.campaignId), /about 7 hours still to go/);
  assert.match(stoppedJourneyLine(world.campaignId), /Auntie rows south toward Amberley Stair/);
  ai.fresh();
  await rolled(QUIET, () => ai.invoke("travel", { ...ROW, hours: 2, reason: "they turn and row back to Threepenny" }));
  assert.equal(stoppedJourneyLine(world.campaignId), null);
});

await test("A journey of days goes on for the days it has left", async () => {
  const { world, ai } = await harbour();
  await rolled(0, () => ai.invoke("travel", { days: 3, reason: "over the moor to Candlewick" }));
  ai.fresh();
  const on = await rolled(QUIET, () => ai.invoke("travel", {}));
  assert.equal(on.ok, true, on.error);
  assert.equal(on.result.days, 3, "two days and the rest of the first");
  assert.equal(stoppedJourneyLine(world.campaignId), null);
});

await test("The place a journey was bound for is not reached with hours of the way left, until the storyteller says so again", async () => {
  const { world, ai } = await harbour();
  await rolled(0, () => ai.invoke("travel", { ...ROW, hours: 10, reason: "Auntie rows south toward Amberley Stair" }));
  const soon = await goTo(ai, "Amberley Stair");
  assert.equal(soon.ok, false);
  assert.match(soon.error, /Amberley Stair is still about 9 hours off/);
  assert.equal(getCurrentLocation(world.campaignId).name, "Threepenny");
  assert.equal((await goTo(ai, "The fog bank")).ok, true, "where it was played is a place of its own");
  const towed = await goTo(ai, "Amberley Stair");
  assert.equal(towed.ok, true, towed.error);
  assert.equal(stoppedJourneyLine(world.campaignId), null);
});

await test("A journey to where they already stand takes no time; one out and back, or back again, does", async () => {
  const { world, ai } = await harbour();
  const began = now(world);
  const there = await ai.invoke("travel", { ...ROW, hours: 2, reason: "Auntie rows south on the ebb toward Threepenny" });
  assert.equal(there.ok, false);
  assert.match(there.error, /The party is at Threepenny already/);
  assert.equal(now(world), began);
  ai.fresh();
  const out = await rolled(QUIET, () => ai.invoke("travel", { ...ROW, hours: 2, reason: "out to the reef and back to Threepenny" }));
  assert.equal(out.ok, true, out.error);
});

await test("A travel sent beside the move that it is for is that way, and no second one", async () => {
  const { world, ai } = await harbour();
  assert.equal((await goTo(ai, "Amberley Stair")).ok, true);
  const way = await rolled(QUIET, () => ai.invoke("travel", { ...ROW, hours: 4, reason: "Auntie rows south toward Amberley Stair" }));
  assert.equal(way.ok, true, way.error);
  assert.doesNotMatch(way.result.note, /The map still has them/);
  assert.deepEqual(wayLines(world.campaignId, getCurrentLocation(world.campaignId).id), ["As the party has gone: Threepenny lies north, 4 hours away."]);
});

await test("The way there gives its bearing to the map and to the storyteller, and a way told the other way round is put right", async () => {
  const { world, ai } = await harbour();
  await rolled(QUIET, () => ai.invoke("travel", { ...ROW, hours: 4, reason: "Auntie rows south on the ebb, then southwest for the stair" }));
  ai.fresh();
  await goTo(ai, "Amberley Stair");
  const stair = getLocationByName(world.campaignId, "Amberley Stair");
  const town = getLocationByName(world.campaignId, "Threepenny");
  const map = getOverworld(world.campaignId, stair.realmId);
  assert.ok(map.anchors[stair.id].y > map.anchors[town.id].y, "south is down the map");
  assert.deepEqual(wayLines(world.campaignId, stair.id), ["As the party has gone: Threepenny lies north, 4 hours away."]);

  ai.fresh();
  const wrong = await ai.invoke("travel", { ...ROW, hours: 4, reason: "Auntie rows south toward Threepenny" });
  assert.equal(wrong.ok, false);
  assert.match(wrong.error, /Threepenny lies north of Amberley Stair/);

  const began = now(world);
  const rowed = await rolled(QUIET, () => ai.invoke("travel", { ...ROW, hours: 4, reason: "Auntie rows north toward Threepenny" }));
  assert.equal(rowed.ok, true, rowed.error);
  assert.equal(now(world) - began, 240);
  const back = await ai.invoke("move_party", { name: "Threepenny", visionClear: false });
  assert.equal(back.ok, true, "with its hours rowed the move stands");
  assert.doesNotMatch(back.result.note, /The way here takes/, "and takes them once");
  assert.deepEqual(wayLines(world.campaignId, town.id), ["As the party has gone: Amberley Stair lies south, 4 hours away."]);
});

await test("A move back over hours takes them by itself, and one of more than a day's walk is asked for its travel", async () => {
  const { world, fen, ai } = await harbour({ worldSimulation: false });
  await ai.invoke("travel", { ...ROW, hours: 3, reason: "Auntie runs northwest up the debris trail" });
  await goTo(ai, "Open water off the trail", { scene: "river" });
  const model = await fakeModel();
  await model.pointAt(world);
  const began = now(world);
  model.script([reply({ calls: [call("move_party", { name: "Threepenny", visionClear: false })] }), reply({ text: "The harbour wall comes up out of the rain as the light goes." })]);
  await model.turn(world, "We turn Auntie round and go back to Threepenny.", fen.id, fen.userId);
  assert.match(model.results(model.requests[1]).at(-1).result.note, /The way here takes about 3 hours/);
  assert.equal(getCurrentLocation(world.campaignId).name, "Threepenny");
  assert.ok(now(world) - began >= 180 && now(world) - began <= 200, `the way back took ${now(world) - began} minutes`);
  model.close();

  const far = await harbour({ worldSimulation: false });
  await far.ai.invoke("travel", { days: 2, reason: "east over the moor" });
  await goTo(far.ai, "Candlewick");
  far.ai.fresh();
  const home = await far.ai.invoke("move_party", { name: "Threepenny", visionClear: false });
  assert.equal(home.ok, false);
  assert.match(home.error, /Threepenny is about .* from here.*Call travel first/);
  assert.equal((await far.ai.invoke("move_party", { name: "Threepenny", visionClear: false })).ok, true, "said again, it stands");
});

await test("A short step, a person at the console and another language's note are asked nothing", async () => {
  const { world, ai } = await harbour();
  await rolled(QUIET, () => ai.invoke("travel", { hours: 1, reason: "a walk north along the cliff" }));
  await goTo(ai, "The Kelp Cove");
  ai.fresh();
  assert.equal((await ai.invoke("move_party", { name: "Threepenny", visionClear: false })).ok, true);
  await rolled(QUIET, () => ai.invoke("travel", { ...ROW, hours: 4, reason: "Auntie rows south toward the stair" }));
  await goTo(ai, "Amberley Stair");
  const person = await world.invoke("move_party", { name: "Threepenny", visionClear: false });
  assert.equal(person.ok, true, person.error);
  assert.match((person.result ?? person).note, /Threepenny was about 4 hours from where they were.*move the clock for the way/);

  const german = await harbour({ tableLanguage: "german" });
  const hin = await rolled(QUIET, () => german.ai.invoke("travel", { ...ROW, hours: 2, reason: "nach Threepenny" }));
  assert.equal(hin.ok, true, hin.error);
});

await test("The words of a journey's note: a heading, a bound place, a way round", () => {
  const point = (reason) => pointOf(headingIn(reason), 1);
  assert.equal(point("Auntie runs northwest up the debris trail from the broken slate"), "northwest");
  assert.equal(point("The party rows Auntie south, following the wake toward Threepenny"), "south");
  assert.equal(point("Auntie rows south-southeast from the lower quay"), "southeast");
  for (const none of ["toward the east quay", "wind from the east", "to the isle north of the bar", "along the south bank", "Eastward Ho the ship leaves"]) {
    assert.equal(headingIn(none), null, none);
  }
  const names = ["Threepenny", "Amberley Stair", "The Eastern Quay"];
  assert.equal(goingTo("Auntie rows south from Threepenny's lower quay on the ebb toward Amberley Stair, wind astern", names), "Amberley Stair");
  assert.equal(goingTo("back to the Eastern Quay", names), "The Eastern Quay");
  assert.equal(goingTo("to Threepenny's lower quay", names), null, "a place of its own");
  assert.equal(goingTo("from Threepenny, out on the ebb", names), null);
  assert.equal(roundTrip("out to the reef and back to Threepenny"), true);
  assert.equal(goesBack("they turn back for the harbour"), true);
  assert.equal(pointOf({ x: 5, y: 5 }, 240), null, "a course that went round has no bearing");
  assert.equal(runsAgainst(headingIn("rows south"), "north"), true);
  assert.equal(runsAgainst(headingIn("rows east"), "north"), false, "a bend is no contradiction");
});

await test("A pair of places keeps its first bearing, whichever way it is gone", () => {
  const first = withWay([], { from: "a", to: "b", direction: "south", minutes: 240 });
  const back = withWay(first, { from: "b", to: "a", direction: "south", minutes: 200 });
  assert.deepEqual(back, [{ from: "a", to: "b", direction: "south", minutes: 200 }]);
  const learned = withWay([{ from: "a", to: "b", minutes: 240 }], { from: "b", to: "a", direction: "west", minutes: 0 });
  assert.deepEqual(learned, [{ from: "a", to: "b", direction: "east", minutes: 240 }]);
  assert.equal(minutesFrom([...back, { from: "b", to: "c", minutes: 60 }], "c").get("a"), 260);
});

finish();
