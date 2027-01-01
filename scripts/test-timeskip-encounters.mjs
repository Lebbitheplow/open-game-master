// Something finding the party while time passes over it (world-tick-logic.ts
// timeskipDisturbance): a long rest, a long wait and a journey each roll
// their four-hour stretches before the clock moves, the clock stops where it
// happens, the narrator gets the note in the same tool result, and a journey
// of days stops at the night or the leg it happened. A rest broken off gives
// nobody anything until it has gone on to its end: a night broken at midnight
// used to be played at dawn, healed and rested (full arc run 2026-12-28, #33).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

process.env.TIMESKIP_ENCOUNTERS = "rolled";
const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { test, finish } = suite("test-timeskip-encounters");
const world = await openWorld({ gameSettings: { ttsEnabled: false, worldSimulation: true } });
const quiet = await openWorld({ gameSettings: { ttsEnabled: false, worldSimulation: false } });
const hero = world.addHero({ class: "fighter", level: 3, maxHp: 30 });
const now = () => getClock(world.campaignId).instant;
const told = () => listRecentMessages(world.campaignId, 20).filter((entry) => entry.authorType === "system").at(-1)?.content ?? "";
quiet.addHero({ class: "fighter", level: 3, maxHp: 30 });

// The hours roll Math.random; pinned for one call so the result is known.
async function rolled(value, run) {
  const real = Math.random;
  Math.random = () => value;
  try {
    const out = await run();
    return out?.result ?? out;
  } finally {
    Math.random = real;
  }
}

await test("a long rest whose night rolls an encounter says so in its result; a quiet night says nothing", async () => {
  world.patch(hero.id, { currentHp: 5 });
  const began = now();
  const found = await rolled(0, () => world.invoke("take_rest", { kind: "long" }));
  assert.equal(found.ok, true, JSON.stringify(found).slice(0, 300));
  assert.match(String(found.disturbed), /While the party rested/);
  assert.equal(found.interrupted, true);
  // It broke after an hour: the clock stands there, and nobody is healed.
  assert.equal(now() - began, 60, "the clock ran past the interruption");
  assert.equal(found.restedFor, "1 hour");
  assert.equal(found.left, "7 hours");
  assert.deepEqual(found.rested, []);
  assert.equal(world.sheet(hero.id).currentHp, 5, "a broken rest healed");
  assert.match(told(), /The party's rest is broken after 1 hour, with 7 hours of it left\. Something finds them: \S.*\. It is now/);
  assert.ok(told().includes(found.foundThem) && found.disturbed.includes(found.foundThem), "the table and the storyteller read the same thing");
});

await test("a broken rest goes on within the hour for what it had left, and then gives a long rest's benefits", async () => {
  const broken = now();
  await world.invoke("pass_time", { amount: 20, unit: "minutes" });
  // It is not broken a second time, whatever the dice say.
  const on = await rolled(0, () => world.invoke("take_rest", { kind: "long" }));
  assert.equal(on.ok, true, JSON.stringify(on).slice(0, 300));
  assert.equal(on.disturbed, undefined);
  assert.equal(now() - broken, 20 + 7 * 60, "the rest began over");
  assert.match(on.note, /The rest that was broken off went on for the 7 hours it had left/);
  assert.equal(world.sheet(hero.id).currentHp, 30, "the rest that was finished healed nobody");
  assert.equal(getClock(world.campaignId).brokenRest, undefined);
});

await test("a clock set back before the break leaves nothing of that rest to go on with", async () => {
  await rolled(0.999, () => world.invoke("pass_time", { amount: 1, unit: "days" }));
  await rolled(0.999, () => world.invoke("pass_time", { amount: 1, unit: "days" }));
  assert.equal((await rolled(0, () => world.invoke("take_rest", { kind: "long" }))).interrupted, true);
  // The GM's own hand on the clock: the day before.
  setClockInstant(world.campaignId, now() - 24 * 60);
  const began = now();
  await rolled(0.999, () => world.invoke("take_rest", { kind: "long" }));
  assert.equal(now() - began, 8 * 60, "seven hours were a whole night");
});

await test("a rest broken off and left for longer than an hour begins over", async () => {
  await rolled(0.999, () => world.invoke("pass_time", { amount: 1, unit: "days" }));
  await rolled(0.999, () => world.invoke("pass_time", { amount: 1, unit: "days" }));
  await rolled(0, () => world.invoke("take_rest", { kind: "long" }));
  await world.invoke("pass_time", { amount: 2, unit: "hours" });
  const began = now();
  const calm = await rolled(0.999, () => world.invoke("take_rest", { kind: "long" }));
  assert.equal(calm.ok, true);
  assert.equal(calm.disturbed, undefined);
  assert.equal(now() - began, 8 * 60);
});

await test("a short rest rolls nothing: an hour is not a stretch", async () => {
  const short = await rolled(0, () => world.invoke("take_rest", { kind: "short" }));
  assert.equal(short.disturbed, undefined);
});

await test("a long wait rolls its stretches; a short one does not", async () => {
  const began = now();
  const long = await rolled(0, () => world.invoke("pass_time", { amount: 8, unit: "hours" }));
  assert.match(String(long.disturbed), /While the party waited, something found them after 1 hour, and the clock stopped there/);
  assert.match(String(long.disturbed), /7 hours of the wait are left/);
  assert.equal(now() - began, 60, "the wait ran past what found them");
  const brief = await rolled(0, () => world.invoke("pass_time", { amount: 2, unit: "hours" }));
  assert.equal(brief.disturbed, undefined);
});

await test("a journey of days stops where something found the party", async () => {
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  const trip = await rolled(0, () => world.invoke("travel", { days: 3 }));
  assert.equal(trip.ok, true, JSON.stringify(trip).slice(0, 300));
  assert.match(String(trip.disturbed), /On the road/);
  assert.equal(trip.days, 0, "the first day was not walked whole");
  assert.match(trip.note, /journey stopped after 0 of 3 whole days/);
  assert.equal(trip.legs.length, 1);
  assert.equal(trip.legs[0].hours, 1, "the leg ended where something found them");
  assert.equal(trip.legs[0].miles, 3);
  assert.equal(trip.legs[0].hoursAsked, 8);
  // What found them stands in the journey's own line, and what is left of the
  // road stays on the clock.
  assert.match(told(), /^The party travels for 1 hour\..* Something finds them: /);
  assert.match(trip.note, /about 2 days 23 hours|about 23 hours/);
  // Setting out again the same day walks what is left of its 8 hours.
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  const calm = await rolled(0.999, () => world.invoke("travel", { days: 2 }));
  assert.equal(calm.days, 2);
  assert.equal(calm.disturbed, undefined);
  assert.deepEqual(calm.legs.map((leg) => leg.hours), [7, 8]);
  assert.ok(calm.legs.every((leg) => leg.forcedMarch === false));
  assert.match(calm.note, /The first day was 7 hours: they had walked the rest of its 8 already/);
});

await test("without the living world, time passes quietly as before", async () => {
  const night = await rolled(0, () => quiet.invoke("take_rest", { kind: "long" }));
  assert.equal(night.ok, true);
  assert.equal(night.disturbed, undefined);
});

finish();
