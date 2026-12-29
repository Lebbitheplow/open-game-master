// A light lit in a turn lights that turn's checks (play-test 2026-12-19).
// In a dark cave at night the GM lit Kara's torch with use_item ("lit",
// 60 minutes), then asked for her Perception by sight, and the check failed
// automatically: "darkness: sees nothing without a light or darkvision". The
// turn reads the party from the sheets it opened with, and the light a
// check by sight reads (forced-save.ts rollExtrasFor) came from that copy,
// where the torch was still in the pack.
import assert from "node:assert/strict";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-light-this-turn");
const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const model = await fakeModel();

async function darkCave() {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const kara = world.addHero({ name: "Kara", class: "fighter", level: 3, maxHp: 30, race: "human", equipment: [{ name: "Torch", qty: 2 }] });
  assert.equal((await world.invoke("move_party", { name: "The Cave", visionClear: false, layoutDescription: "A dark cave." })).ok, true);
  const day = Math.floor(getClock(world.campaignId).instant / 1440) + 1;
  setClockInstant(world.campaignId, day * 1440 + 23 * 60);
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  return { world, kara };
}

const look = (kara) => call("request_roll", { characterId: kara.id, kind: "skill_check", skill: "perception", by: "sight", dc: 10 });

await test("a torch lit in one reply lights the check by sight in the next", async () => {
  const { world, kara } = await darkCave();
  model.script([
    reply({ calls: [call("use_item", { characterId: kara.id, item: "Torch" })] }),
    reply({ calls: [look(kara)] }),
    reply({ text: "The torchlight finds old scratches on the wall." }),
  ]);
  await model.turn(world, "I light a torch and look around.", kara.id, kara.userId);
  const [lit] = model.results(model.requests[1]);
  assert.equal(lit.result.lit, true, JSON.stringify(lit.result));
  const roll = model.results(model.requests[2]).at(-1).result;
  assert.notEqual(roll.autoFailed, true, roll.note);
  assert.equal(typeof roll.total, "number");
});

await test("and in the same reply, after the use_item", async () => {
  const { world, kara } = await darkCave();
  model.script([
    reply({ calls: [call("use_item", { characterId: kara.id, item: "Torch" }), look(kara)] }),
    reply({ text: "The torchlight finds old scratches on the wall." }),
  ]);
  await model.turn(world, "I light a torch and look around.", kara.id, kara.userId);
  const roll = model.results(model.requests[1]).at(-1).result;
  assert.notEqual(roll.autoFailed, true, roll.note);
});

await test("with no light lit the same check still fails for darkness", async () => {
  const { world, kara } = await darkCave();
  model.script([reply({ calls: [look(kara)] }), reply({ text: "Kara peers into the black." })]);
  await model.turn(world, "I look around.", kara.id, kara.userId);
  const roll = model.results(model.requests[1]).at(-1).result;
  assert.equal(roll.autoFailed, true);
  assert.match(roll.note, /darkness/);
});

// The light was one reading of that copy. request_roll resolved the whole
// roll from it, so anything an earlier call of the turn did to the roller
// was missing: a level of exhaustion from the forced march just resolved
// rolled the check that followed with one d20, and the same check a turn
// later rolled two.
await test("a level of exhaustion gained earlier in the turn puts disadvantage on the turn's next check", async () => {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(world);
  const kara = world.addHero({ name: "Kara", class: "fighter", level: 3, maxHp: 30, race: "human" });
  assert.equal((await world.invoke("move_party", { name: "The Road", visionClear: false, layoutDescription: "An open road." })).ok, true);
  const day = Math.floor(getClock(world.campaignId).instant / 1440) + 1;
  setClockInstant(world.campaignId, day * 1440 + 6 * 60);
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  // The price is put to the players first (test-enforce-forced-march-asked).
  model.script([reply({ calls: [call("travel", { hours: 9, pace: "normal" })] }), reply({ text: "Eight hours, or push on into the ninth?" })]);
  await model.turn(world, "Kara marches the whole day and on.", kara.id, kara.userId);
  model.script([
    reply({ calls: [call("travel", { hours: 9, pace: "normal", forcedMarch: true })] }),
    reply({ calls: [call("request_roll", { characterId: kara.id, kind: "skill_check", skill: "survival", dc: 10 })] }),
    reply({ text: "Kara reads the ground for tracks." }),
  ]);
  // The ninth hour's save fails on a 1; the check then throws 15 and 5. A
  // leg of four hours or more rolls the sky from Math.random: 0.5 keeps it.
  const random = Math.random;
  Math.random = () => 0.5;
  world.dice(1, 15, 5);
  try {
    await model.turn(world, "She pushes on through the ninth hour, then looks for tracks.", kara.id, kara.userId);
  } finally {
    Math.random = random;
    world.clearDice();
  }
  assert.equal(world.sheet(kara.id).exhaustion, 1, "the forced march cost no exhaustion");
  const roll = model.results(model.requests[2]).at(-1).result;
  assert.equal(roll.dice?.[0]?.count, 2, JSON.stringify(roll));
  assert.match((roll.conditionEffects ?? []).join("; "), /exhaustion 1/);
});

model.close();
finish();
