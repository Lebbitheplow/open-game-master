// A forced march only when the players chose it (play-test 2026-12-19). At
// 17:00, after a day's 8 hours on the road, the player wrote "marschiert
// zurück" and Qwen3.6-35B sent another 8-hour travel: seven Constitution
// saves, six failed, exhaustion 6, and the hero died with no one asked. An
// AI GM's leg past 8 hours of marching today is refused before anything
// moves, and goes through when it comes again in a later turn: the players
// have spoken in between.
import assert from "node:assert/strict";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-forced-march-asked");
const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const model = await fakeModel();

// A hero who marched from 09:00 to 17:00 today.
async function afterADaysMarch() {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const kara = world.addHero({ name: "Kara", class: "fighter", level: 3, maxHp: 30, race: "human" });
  const day = Math.floor(getClock(world.campaignId).instant / 1440) + 1;
  setClockInstant(world.campaignId, day * 1440 + 9 * 60);
  const morning = await world.invoke("travel", { hours: 8, pace: "normal", characterIds: [kara.id] });
  assert.equal(morning.ok, true, morning.error);
  assert.equal(morning.result.forcedMarch, false);
  return { world, kara };
}

await test("the AI's leg past 8 hours of marching today is refused and nothing moves", async () => {
  const { world, kara } = await afterADaysMarch();
  const clock = getClock(world.campaignId).instant;
  model.script([
    reply({ calls: [call("travel", { hours: 8, pace: "normal", reason: "back to the outpost" })] }),
    reply({ text: "Kara sieht zum Himmel. Die Sonne sinkt." }),
  ]);
  await model.turn(world, "Kara marschiert zurück zum Grenzposten.", kara.id, kara.userId);
  const [refused] = model.results(model.requests[1]);
  assert.equal(typeof refused.result.error, "string", JSON.stringify(refused.result));
  assert.match(refused.result.error, /forced march/);
  assert.match(refused.result.error, /marched 8 hours today/);
  assert.equal(refused.result.retry, true);
  assert.equal(getClock(world.campaignId).instant, clock, "the clock did not move");
  assert.equal(world.sheet(kara.id).exhaustion ?? 0, 0, "no exhaustion");
  // The day's 8 hours are marched: the choice is to camp or to push on, with
  // no shorter leg between them.
  assert.match(refused.result.error, /ask whether they camp first \(take_rest\) or push on;/);
  // No field the schema does not offer is asked for: a model on llama-server
  // cannot send one.
  assert.doesNotMatch(refused.result.error, /forcedMarch/);
});

// The players' word is the turn that follows. The march was first let
// through by a field the model sent back, which the default local model
// could not send: the push the table chose was refused every time.
await test("the same leg sent again in the reply is refused again, and marches once the players have answered", async () => {
  const { world, kara } = await afterADaysMarch();
  const clock = getClock(world.campaignId).instant;
  model.script([
    reply({ calls: [call("travel", { hours: 2, pace: "normal", reason: "back to the outpost" })] }),
    reply({ calls: [call("travel", { hours: 2, pace: "normal", reason: "a forced march back to the outpost" })] }),
    reply({ text: "Der Weg ist noch weit. Lagern oder weitermarschieren?" }),
  ]);
  await model.turn(world, "Kara marschiert zurück zum Grenzposten.", kara.id, kara.userId);
  const [again] = model.results(model.requests[2]);
  assert.match(String(again.result.error ?? ""), /forced march/, "the players have not been asked yet");
  assert.equal(getClock(world.campaignId).instant, clock, "the clock did not move");
  model.script([
    reply({ calls: [call("travel", { hours: 2, pace: "normal", reason: "back to the outpost" })] }),
    reply({ text: "Kara presst weiter durch die Dämmerung." }),
  ]);
  world.dice(20);
  await model.turn(world, "Wir marschieren weiter, koste es, was es wolle.", kara.id, kara.userId);
  world.clearDice();
  const [pushed] = model.results(model.requests[1]);
  assert.equal(pushed.result.ok, true, JSON.stringify(pushed.result));
  assert.equal(pushed.result.forcedMarch, true);
  assert.equal(getClock(world.campaignId).instant, clock + 120, "the two hours passed");
});

// The answer is for the march as it stood: once the party camped or the
// clock moved, a later forced march is asked about again.
await test("a march asked about and not taken is asked about again another day", async () => {
  const { world, kara } = await afterADaysMarch();
  model.script([
    reply({ calls: [call("travel", { hours: 2, pace: "normal" })] }),
    reply({ text: "Lagern oder weitermarschieren?" }),
  ]);
  await model.turn(world, "Kara marschiert zurück zum Grenzposten.", kara.id, kara.userId);
  assert.match(String(model.results(model.requests[1])[0].result.error ?? ""), /forced march/);
  // An hour goes by at the roadside: the question was for the hour before.
  setClockInstant(world.campaignId, getClock(world.campaignId).instant + 60);
  model.script([
    reply({ calls: [call("travel", { hours: 2, pace: "normal" })] }),
    reply({ text: "Lagern oder weitermarschieren?" }),
  ]);
  await model.turn(world, "Kara geht weiter.", kara.id, kara.userId);
  assert.match(String(model.results(model.requests[1])[0].result.error ?? ""), /forced march/, "a new hour is a new question");
});

await test("with hours of the day left, the refusal offers the shorter leg", async () => {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const kara = world.addHero({ name: "Kara", class: "fighter", level: 3, maxHp: 30, race: "human" });
  const day = Math.floor(getClock(world.campaignId).instant / 1440) + 1;
  setClockInstant(world.campaignId, day * 1440 + 9 * 60);
  assert.equal((await world.invoke("travel", { hours: 5, pace: "normal", characterIds: [kara.id] })).ok, true);
  model.script([
    reply({ calls: [call("travel", { hours: 6, pace: "normal" })] }),
    reply({ text: "Kara sieht zum Himmel." }),
  ]);
  await model.turn(world, "Kara wandert weiter.", kara.id, kara.userId);
  const [refused] = model.results(model.requests[1]);
  assert.match(String(refused.result.error ?? ""), /marched 5 hours today, and 6 more would take 3 hours past 8/);
  assert.match(refused.result.error, /camp first \(take_rest\), stop after 3 hours, or push on;/);
});

await test("a journey of days that would start with a forced march is refused the same way", async () => {
  const { world, kara } = await afterADaysMarch();
  model.script([
    reply({ calls: [call("travel", { days: 2, pace: "normal" })] }),
    reply({ text: "Kara hält inne." }),
  ]);
  await model.turn(world, "Kara reist weiter.", kara.id, kara.userId);
  const [refused] = model.results(model.requests[1]);
  assert.match(String(refused.result.error ?? ""), /forced march/);
  assert.equal(world.sheet(kara.id).exhaustion ?? 0, 0);
});

// The refusal says nothing moved, and the water the leg named had: the
// ration was set before the leg was asked about.
await test("a refused leg leaves the water ration as it was", async () => {
  const { world, kara } = await afterADaysMarch();
  assert.equal(getClock(world.campaignId).waterRation, undefined);
  model.script([
    reply({ calls: [call("travel", { hours: 8, pace: "normal", water: "none" })] }),
    reply({ text: "Kara schüttelt den leeren Schlauch." }),
  ]);
  await model.turn(world, "Kara marschiert zurück zum Grenzposten.", kara.id, kara.userId);
  const [refused] = model.results(model.requests[1]);
  assert.match(String(refused.result.error ?? ""), /forced march/);
  assert.equal(getClock(world.campaignId).waterRation, undefined, "the refused leg set the water ration");
});

await test("a leg within the day's 8 hours, and a push a caller says the table chose, still march", async () => {
  const { world, kara } = await afterADaysMarch();
  model.script([
    reply({ calls: [call("travel", { hours: 2, pace: "normal", forcedMarch: true })] }),
    reply({ text: "Kara presst weiter durch die Dämmerung." }),
  ]);
  world.dice(20);
  await model.turn(world, "Kara will unbedingt heute noch ankommen und marschiert weiter.", kara.id, kara.userId);
  world.clearDice();
  const [pushed] = model.results(model.requests[1]);
  assert.equal(pushed.result.ok, true, JSON.stringify(pushed.result));
  assert.equal(pushed.result.forcedMarch, true);
  const fresh = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(fresh);
  const sera = fresh.addHero({ name: "Sera", class: "cleric", level: 3, maxHp: 24, race: "human" });
  model.script([reply({ calls: [call("travel", { hours: 6, pace: "normal" })] }), reply({ text: "Sera wandert." })]);
  await model.turn(fresh, "Sera wandert los.", sera.id, sera.userId);
  assert.equal(model.results(model.requests[1])[0].result.ok, true, "a first leg of the day is no forced march");
});

await test("a person running the table is not held", async () => {
  const { world, kara } = await afterADaysMarch();
  world.dice(20);
  const console = await world.invoke("travel", { hours: 2, pace: "normal", characterIds: [kara.id] });
  world.clearDice();
  assert.equal(console.ok, true, console.error);
  assert.equal(console.result.forcedMarch, true);
});

model.close();
await finish();
