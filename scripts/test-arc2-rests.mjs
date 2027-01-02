// Rests that end when the players said they should, and are not taken when
// nobody gains from them (full arc run 2026-12-28, #8).
//
// - "We camp until first light", said at 16:39, was a rest that ended at
//   00:39; said at 11:21 it ended at 19:21 the same day and helped nobody.
// - Too soon after the last long rest, the night was slept twice.
// - Once a long rest ran on the words of the round before, for a player who
//   had written of something else.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { asksForRest, planRest, restsUntilDaybreak, restUntilOf, untilItCounts, waitsUntilItCounts } = await import("../src/lib/dm/rest-until-logic.ts");
const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { describeDuration } = await import("../src/lib/dm/calendar.ts");

const { test, finish } = suite("test-arc2-rests");

await test("an end is read as people say it", () => {
  assert.deepEqual(restUntilOf("06:00", 6), { minute: 360, daybreak: false });
  assert.deepEqual(restUntilOf("until 6am", 6)?.daybreak ?? null, null, "a sentence is not a clock time");
  for (const said of ["first light", "until first light", "dawn", "the next morning", "sunrise", "bis zum Morgengrauen", "jusqu'à l'aube", "hasta el amanecer"]) {
    assert.deepEqual(restUntilOf(said, 5), { minute: 300, daybreak: true }, said);
  }
  for (const junk of ["", "when the moon is up", "soon", "after the guard changes"]) {
    assert.equal(restUntilOf(junk, 6), null, junk);
  }
});

await test("the players' own words for the morning are read, and what denies them is not", () => {
  for (const yes of ["We make camp here and sleep until first light.", "Bar the door. We rest till morning.", "We camp for the night.", "I set the watch and we sleep through the night."]) {
    assert.equal(restsUntilDaybreak(yes, "english"), true, yes);
  }
  for (const no of ["We can't wait until dawn.", "We rest an hour on the flagstones.", "I watch the gate for the night's patrol.", "Morning is hours off yet. I climb."]) {
    assert.equal(restsUntilDaybreak(no, "english"), false, no);
  }
  assert.equal(restsUntilDaybreak("Wir schlafen bis zum Morgengrauen.", "german"), true);
  assert.equal(restsUntilDaybreak("Wir warten nicht bis zum Morgengrauen.", "german"), false);
});

await test("whether the newest posts ask for a rest at all", () => {
  for (const yes of ["We need sleep.", "Ode turns in.", "Can we make camp?", "A long rest, then."]) {
    assert.equal(asksForRest(yes, "english"), true, yes);
  }
  for (const no of ["", "Isk leans over the well and looks down.", "We don't rest. We go on.", "No sleep tonight, we follow the light."]) {
    assert.equal(asksForRest(no, "english"), false, no);
  }
  assert.equal(asksForRest("Riposiamo qui.", "italian"), null, "a language not read here is nobody's no");
});

await test("words that wait for the hour a long rest counts again", () => {
  for (const [yes, language] of [
    ["We wait until we can long rest.", "english"],
    ["Let's just wait here till we're able to take a long rest again.", "english"],
    ["We stay until a long rest is possible.", "english"],
    ["Wait until then, then rest.", "english"],
    ["Wir warten, bis wir wieder eine lange Rast machen können.", "german"],
    ["On attend jusqu'à ce qu'on puisse prendre un repos long.", "french"],
    ["Esperamos hasta que podamos hacer un descanso largo.", "spanish"],
  ]) {
    assert.equal(waitsUntilItCounts(yes, language), true, yes);
  }
  for (const no of ["We can rest here.", "We wait until dawn.", "We don't wait until we can rest, we go on.", "I keep watch until the others can see me."]) {
    assert.equal(waitsUntilItCounts(no, "english"), false, no);
  }
  for (const field of ["it counts", "until it counts", "when a long rest counts", "until we can long rest"]) {
    assert.equal(untilItCounts(field), true, field);
  }
  assert.equal(untilItCounts("when the moon is up"), false);
});

await test("the plan: wait first, sleep in a little to make it count, never a second day", () => {
  const morning = { minute: 360, daybreak: true };
  // 16:39 to 06:00: the wait in camp, then eight hours.
  assert.deepEqual(planRest({ start: 16 * 60 + 39, length: 480, until: morning, helps: true }), { minutes: 801, waited: 321 });
  // The last long rest ended at 07:10 that morning: they sleep in to 07:10.
  assert.deepEqual(planRest({ start: 16 * 60 + 39, length: 480, until: morning, helps: true, countsFrom: 1440 + 430 }), { minutes: 871, waited: 391, over: "sleptIn" });
  // An hour named on the clock is kept, count or not.
  assert.deepEqual(planRest({ start: 16 * 60 + 39, length: 480, until: { minute: 360, daybreak: false }, helps: true, countsFrom: 1440 + 430 }), { minutes: 801, waited: 321 });
  // 01:00: the rest needs its hours when it helps, and ends at the light when it does not.
  assert.deepEqual(planRest({ start: 1440 + 60, length: 480, until: morning, helps: true }), { minutes: 480, waited: 0, over: "needs" });
  assert.deepEqual(planRest({ start: 1440 + 60, length: 480, until: morning, helps: false }), { minutes: 300, waited: 0, cut: true });
});

await test("a time that is not whole hours is told in hours and minutes", () => {
  assert.equal(describeDuration(861), "14 hours 21 minutes");
  assert.equal(describeDuration(90), "90 minutes");
  assert.equal(describeDuration(480), "8 hours");
  assert.equal(describeDuration(1441), "1 day 1 minute");
});

const world = await openWorld();
const model = await fakeModel();
model.pointAt(world);
const isk = world.addHero({ name: "Isk", class: "fighter", level: 3, maxHp: 30 });
const now = () => getClock(world.campaignId).instant;
const setHour = (days, hour, minute = 0) => setClockInstant(world.campaignId, (Math.floor(now() / 1440) + days) * 1440 + hour * 60 + minute);
const clockAt = () => `${String(Math.floor((now() % 1440) / 60)).padStart(2, "0")}:${String(now() % 60).padStart(2, "0")}`;
const systemLines = () => listRecentMessages(world.campaignId, 40).filter((entry) => entry.authorType === "system").map((entry) => entry.content);
const restOf = (request) => model.results(request).filter((entry) => entry.result.kind === "long" || entry.result.error).at(-1)?.result;
const { sunFor } = await import("../src/lib/dm/sun-logic.ts");
const { breakDown } = await import("../src/lib/dm/calendar.ts");
const sunrise = () => sunFor(getClock(world.campaignId).calendar, breakDown(getClock(world.campaignId).calendar, now()).month).sunrise;

await test("'until first light' at 16:39 waits in camp, sleeps, and wakes at first light", async () => {
  setHour(3, 16, 39);
  world.patch(isk.id, { currentHp: 4 });
  model.script([reply({ calls: [call("take_rest", { kind: "long", reason: "Camp under the overhang" })] }), reply({ text: "The stars turn. Grey light finds the overhang." })]);
  await model.turn(world, "We camp under the overhang until first light.", isk.id, isk.userId);
  const rest = restOf(model.requests[1]);
  assert.equal(rest?.ok, true, JSON.stringify(rest));
  assert.deepEqual(rest.rested, ["Isk"].map((name) => rest.rested.find((entry) => JSON.stringify(entry).includes(name))), "Isk rested");
  assert.equal(world.sheet(isk.id).currentHp, 30);
  assert.equal(Math.floor((now() % 1440) / 60), Math.floor(sunrise()), `the rest ended at ${clockAt()}`);
  assert.match(rest.note, /They spent \d+ hours?(?: \d+ minutes?)? in camp first, then rested 8 hours\./);
  assert.match(systemLines().find((line) => /takes a long rest/.test(line)) ?? "", /The party takes a long rest \(8 hours\) after \d+ hours?(?: \d+ minutes?)? in camp\. It is now/);
});

await test("a clock time in the field is kept, and one that is none is asked for again with nothing passed", async () => {
  setHour(3, 20);
  const until = await world.invoke("take_rest", { kind: "long", until: "05:30" });
  assert.equal(until.ok, true, until.error);
  assert.equal(clockAt(), "05:30");
  const before = now();
  const junk = await world.invoke("take_rest", { kind: "long", until: "when the moon is up" });
  assert.equal(junk.ok, false);
  assert.match(junk.error, /a clock time such as "06:00", "first light", or "it counts"/);
  assert.equal(now(), before);
});

await test("too soon after the last long rest, a morning asked for sleeps in until the night counts", async () => {
  setHour(3, 23, 30);
  assert.equal((await world.invoke("take_rest", { kind: "long" })).ok, true); // ends 07:30
  assert.equal(clockAt(), "07:30");
  setHour(0, 21);
  world.patch(isk.id, { currentHp: 4 });
  const night = await world.invoke("take_rest", { kind: "long", until: "first light" });
  assert.equal(night.ok, true, night.error);
  assert.equal(clockAt(), "07:30", "they slept in until a day after the last one ended");
  assert.equal(world.sheet(isk.id).currentHp, 30, "the night did not count");
  assert.match(night.result.note, /They slept in past first light, so that the night counts/);
});

await test("a long rest nobody gains from and no post asks for is refused, and no time passes", async () => {
  // The night just slept ended at 07:30; it is mid-morning.
  setHour(0, 9);
  const before = now();
  model.script([reply({ calls: [call("take_rest", { kind: "long", reason: "A second night" })] }), reply({ text: "The well gives back only an echo." })]);
  await model.turn(world, "Isk leans over the well and looks down.", isk.id, isk.userId);
  const refused = restOf(model.requests[1]);
  assert.match(String(refused?.error ?? ""), /Nobody would gain from a long rest now: a character has one in 24 hours, and one begun at 23:30 or later will count/);
  assert.equal(refused.refused, "rules");
  assert.ok(now() - before < 60, `the clock moved ${now() - before} minutes`);
});

await test("asked for by the players it is taken: waited out in camp when that is an evening away", async () => {
  setHour(0, 18);
  world.patch(isk.id, { currentHp: 4 });
  model.script([reply({ calls: [call("take_rest", { kind: "long" })] }), reply({ text: "They sleep." })]);
  await model.turn(world, "Enough for today. We sleep here.", isk.id, isk.userId);
  const rest = restOf(model.requests[1]);
  assert.equal(rest?.ok, true, JSON.stringify(rest));
  assert.equal(clockAt(), "07:30");
  assert.equal(world.sheet(isk.id).currentHp, 30);
  assert.match(rest.note, /Begun sooner it would not have counted/);
});

await test("'wait until we can long rest' is one call, however far off that hour is", async () => {
  // Last night ended at 07:30, and it is 09:00: a long rest begun at 23:30
  // will count.
  for (const [line, args] of [
    ["We wait here until we can long rest, then sleep.", { kind: "long" }],
    ["All right, we wait for that and sleep.", { kind: "long", until: "it counts" }],
  ]) {
    setHour(0, 9);
    world.patch(isk.id, { currentHp: 4 });
    const before = now();
    model.script([reply({ calls: [call("take_rest", args)] }), reply({ text: "The day goes by, and then the night." })]);
    await model.turn(world, line, isk.id, isk.userId);
    const rest = restOf(model.requests[1]);
    assert.equal(rest?.ok, true, JSON.stringify(rest));
    assert.equal(clockAt(), "07:30", line);
    assert.ok(now() - before < 1440, "a day at the most");
    assert.equal(world.sheet(isk.id).currentHp, 30, "the rest counted");
    assert.match(rest.note, /They spent 14 hours 30 minutes in camp first, then rested 8 hours\./);
  }
});

await test("a person running the table rests the party when they say so", async () => {
  setHour(0, 9);
  const before = now();
  const rest = await world.invoke("take_rest", { kind: "long" });
  assert.equal(rest.ok, true, rest.error);
  assert.equal(now() - before, 480);
});

// #32: an hour's breather spent the druid's one recovery of the day on a
// 1st-level slot, and asked a party at full health for hit dice.
const { asksForRecovery } = await import("../src/lib/dm/hit-dice-words-logic.ts");
const { subscribe } = await import("../src/lib/events.ts");

await test("a player's words for the once-a-day recovery, and for keeping it", () => {
  for (const yes of ["Ilvane studies her spellbook to recover a slot.", "I use Arcane Recovery.", "We rest an hour. Arcane Recovery while we do, please.", "She wants to get two spell slots back."]) {
    assert.equal(asksForRecovery(yes, "Arcane Recovery"), true, yes);
  }
  for (const no of ["We take an hour on the wall.", "I'll save Arcane Recovery for tonight.", "I don't use my Arcane Recovery yet.", "Can I use Arcane Recovery now?", "I get my breath back."]) {
    assert.equal(asksForRecovery(no, "Arcane Recovery"), false, no);
  }
});

const player = world.addUser("ibbeth");
const ibbeth = world.addHero({
  user: player, name: "Ibbeth", class: "wizard", level: 5, maxHp: 27, race: "human",
  spellcasting: { ability: "int", cantrips: [], known: [], prepared: [], slots: { 1: { max: 4, used: 1 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } } },
  resources: { arcane_recovery: { max: 1, used: 0 } },
});
const spendFirst = (used, more = {}) => world.patch(ibbeth.id, { resources: { arcane_recovery: { max: 1, used: 0 } }, spellcasting: { ...world.sheet(ibbeth.id).spellcasting, slots: { 1: { max: 4, used } } }, ...more });
const slotsUsed = () => world.sheet(ibbeth.id).spellcasting.slots["1"].used;
const recoveryUsed = () => world.sheet(ibbeth.id).resources.arcane_recovery.used;
const leave = subscribe(world.campaignId, () => {}, player.id);

await test("a short rest offers the once-a-day recovery to the player at the table, and their yes spends it inside that rest", async () => {
  await world.invoke("pass_time", { amount: 1, unit: "days" });
  // The day in camp gave everything back: a slot gone since.
  spendFirst(1);
  const rest = await world.invoke("take_rest", { kind: "short" });
  assert.equal(rest.ok, true, rest.error);
  assert.equal(slotsUsed(), 1, "nothing was spent for them");
  assert.equal(recoveryUsed(), 0);
  assert.match(String(rest.result.recoveryOffered), /Ibbeth \(Arcane Recovery\): would give back level 1/);
  assert.match(rest.result.recoveryOfferedNote, /use_resource/);
  assert.equal(rest.result.choosing, undefined, "a hero at full hit points is asked for no hit dice");
  const before = now();
  const used = await world.invoke("use_resource", { characterId: ibbeth.id, resource: "Arcane Recovery" });
  assert.equal(used.ok, true, used.error);
  assert.match(used.result.regained, /regains spell slots: level 1/);
  assert.equal(slotsUsed(), 0);
  assert.equal(recoveryUsed(), 1);
  assert.equal(now(), before, "no second hour");
});

await test("a hurt hero is still asked, and past the rest the recovery waits for the next one", async () => {
  spendFirst(2, { currentHp: 9 });
  const rest = await world.invoke("take_rest", { kind: "short" });
  assert.deepEqual(rest.result.choosing, ["Ibbeth"]);
  await world.invoke("pass_time", { amount: 2, unit: "hours" });
  const late = await world.invoke("use_resource", { characterId: ibbeth.id, resource: "Arcane Recovery" });
  assert.equal(late.ok, false);
  assert.match(late.error, /part of a short rest/);
  assert.equal(recoveryUsed(), 0);
});

await test("asked for in the post that calls the rest, the rest spends it; with nobody at the table it spends it too", async () => {
  model.script([reply({ calls: [call("take_rest", { kind: "short" })] }), reply({ text: "An hour over the book." })]);
  await model.turn(world, "We take an hour. Ibbeth studies the book to recover a slot.", ibbeth.id, player.id);
  const rest = model.results(model.requests[1])[0]?.result;
  assert.match(String(rest?.slotsRecovered), /Ibbeth \(Arcane Recovery\)/, JSON.stringify(rest));
  assert.equal(recoveryUsed(), 1);
  leave();
  spendFirst(2);
  const alone = await world.invoke("take_rest", { kind: "short" });
  assert.match(String(alone.result.slotsRecovered), /Ibbeth \(Arcane Recovery\)/, JSON.stringify(alone.result));
});

model.close();
world.close();
finish();
