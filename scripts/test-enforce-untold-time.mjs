// A rest or hours the narration tells are the clock's only when something
// passed the time: the gap issue 1315 named beside the map's. A narrator that
// sleeps the party through the night in prose alone gives back no hit points,
// hit dice or slots, and leaves the sky, the hour and every timed effect where
// they were.
//   - a reply that tells a rest, or an hour and more passing, with nothing
//     moving the clock is held back and sent once to take_rest or pass_time
//     (or to tell the moment again without it), in any language, by the
//     claims reader;
//   - sent once only, never asked of a reply that passes time, nor of the
//     waking from a rest the clock has not moved on from;
//   - far more time told than the clock passed this turn is sent back once,
//     naming both (time-short-logic.ts);
//   - a reroll's take and a continuation, told with no tools, lose the rest
//     or the hours they tell over a turn that moved no clock.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-untold-time");
const { getClock } = await import("../src/lib/db/clock.ts");
const { untoldTimePrompt } = await import("../src/lib/dm/engine-boundary.ts");
const { timeShortPrompt, toldPastClock } = await import("../src/lib/dm/time-short-logic.ts");
const { runRenarrate } = await import("../src/lib/dm/renarrate.ts");
const { runContinueScene } = await import("../src/lib/dm/continue-scene.ts");

const world = await openWorld({ gameSettings: { tableLanguage: "english", ttsEnabled: false, narrationGuard: true, dmMode: "ai" } });
const mira = world.addHero({ name: "Mira", class: "ranger", level: 3 });
const model = await fakeModel();
model.pointAt(world);

const CAMP = "We make camp by the brook and sleep until dawn.";
const SEARCH = "I keep searching the archive until I find the ledger.";
const correction = (index) => model.requests[index]?.messages.map((message) => String(message.content ?? "")).findLast((content) => content.startsWith("[System]")) ?? "";
const asked = () => model.readerRequests.map((request) => String(request.messages?.at(-1)?.content ?? "")).filter((content) => content.startsWith("Ask:"));
const askedClock = () => asked().filter((content) => /^Ask: [^\n]*\brested\b/.test(content));
const now = () => getClock(world.campaignId).instant;
// A minute on, outside any turn: the last rest is behind the party.
const later = async () => assert.ok((await world.invoke("pass_time", { amount: 1, unit: "minutes" })).ok);
const rested = (quote, rest = "long") => ({ kind: "rested", rest, quote });
const elapsed = (quote, hours) => ({ kind: "elapsed", hours, quote });

await test("A night slept with no take_rest is held back and sent once to take_rest: the rest runs, the wounds close, the clock moves, and the table reads the telling after it.", async () => {
  const sheet = world.sheet(mira.id);
  world.patch(mira.id, { currentHp: 3 });
  const before = now();
  const quote = "sleep soundly until dawn";
  const told = `You spread your bedrolls by the brook and ${quote}, waking rested.`;
  const after = "Dawn finds you by the brook, the fire down to embers and your wounds closed.";
  model.script([reply({ text: told }), reply({ calls: [call("take_rest", { kind: "long" })] }), reply({ text: after })]);
  model.claims([{ for: "bedrolls", claims: [rested(quote)] }]);
  const dm = await model.turn(world, CAMP, mira.id, mira.userId);
  assert.ok(askedClock().length >= 1, `the reply was not read for a rest: ${asked().join("\n---\n")}`);
  assert.equal(correction(1), untoldTimePrompt(rested(quote)), `the model was not sent back to take_rest: ${correction(1)}`);
  assert.equal(model.served(), 3);
  assert.equal(world.sheet(mira.id).currentHp, sheet.maxHp, "the rest gave back no hit points");
  assert.ok(now() - before >= 8 * 60, `the clock did not move through the night: ${now() - before} minutes`);
  assert.ok(dm?.content.includes(after), `the telling after the rest did not reach the table: ${dm?.content}`);
  assert.ok(!dm?.content.includes(quote), `the rest told with no clock reached the table: ${dm?.content}`);
});

await test("Waking from that rest, with the clock not moved on since, is not read as another.", async () => {
  model.script([reply({ text: "You wake by the cold fire as the brook murmurs on." })]);
  model.claims([{ for: "cold fire", claims: [rested("You wake by the cold fire")] }]);
  await model.turn(world, "We get up and pack.", mira.id, mira.userId);
  assert.equal(askedClock().length, 0, `the waking was read for a rest: ${askedClock().join("\n---\n")}`);
  assert.equal(model.served(), 1);
});

await test("Hours told passing with no clock are sent once to pass_time, and the clock follows.", async () => {
  await later();
  const before = now();
  const quote = "Three hours later";
  const told = `You work through shelf after shelf. ${quote}, the ledger turns up under a loose board.`;
  const after = "The ledger's last page names the buyer.";
  model.script([reply({ text: told }), reply({ calls: [call("pass_time", { amount: 3, unit: "hours" })] }), reply({ text: after })]);
  model.claims([{ for: "shelf after shelf", claims: [elapsed(quote, 3)] }]);
  const dm = await model.turn(world, SEARCH, mira.id, mira.userId);
  assert.equal(correction(1), untoldTimePrompt(elapsed(quote, 3)));
  assert.match(correction(1), /pass_time \(amount 3, unit hours\)/);
  assert.equal(model.served(), 3);
  assert.equal(now() - before, 180, "the clock did not follow the hours");
  assert.ok(dm?.content.includes(after), `the telling after the time passed did not reach the table: ${dm?.content}`);
});

await test("Not rested after all: told again without the rest, the clock stays where it was.", async () => {
  await later();
  const before = now();
  const quote = "rest an hour in the shade";
  const retold = "Before you can settle, a horn sounds from the ridge.";
  model.script([reply({ text: `You ${quote} of the willow.` }), reply({ text: retold })]);
  model.claims([{ for: "willow", claims: [rested(quote, "short")] }]);
  const dm = await model.turn(world, "We rest a while.", mira.id, mira.userId);
  assert.match(correction(1), /call take_rest with kind short/);
  assert.equal(model.served(), 2);
  // The scene's own few minutes pass (src/lib/dm/scene-time.ts); the hour's
  // rest that was told and taken back does not.
  assert.ok(now() - before < 60, "the clock moved with no tool");
  assert.ok(dm?.content.includes(retold), `the retelling did not stand: ${dm?.content}`);
});

await test("Sent back once only: a retelling that still lets the hours pass stands, and the server passes them on the clock.", async () => {
  await later();
  const before = now();
  const retold = "By nightfall the shelves are bare.";
  model.script([reply({ text: "The afternoon wears on as you search." }), reply({ text: retold })]);
  model.claims([
    { for: "afternoon wears on", claims: [elapsed("The afternoon wears on as you search", 4)] },
    { for: "By nightfall", claims: [elapsed("By nightfall", 6)] },
  ]);
  const dm = await model.turn(world, SEARCH, mira.id, mira.userId);
  assert.equal(model.served(), 2, "the model was sent back twice");
  assert.equal(askedClock().length, 2, "the retelling was not read for the time it still tells");
  assert.ok(now() - before >= 6 * 60, `the story told six hours and the clock moved ${now() - before} minutes`);
  assert.ok(dm?.content.includes(retold), `the second telling did not stand: ${dm?.content}`);
});

await test("A reply that passes the time is never read for it: its hours are the clock's.", async () => {
  await later();
  model.script([reply({ text: "Two hours of digging later, the shelf is bare.", calls: [call("pass_time", { amount: 2, unit: "hours" })] }), reply({ text: "Dust hangs in the lamplight." })]);
  model.claims([]);
  await model.turn(world, SEARCH, mira.id, mira.userId);
  assert.equal(askedClock().length, 0, `a reply that passed time was read for it: ${askedClock().join("\n---\n")}`);
});

// Three days on the salt road were told over a turn whose tools had passed
// nine hours, and nothing compared the two (full arc run 2026-12-28, #29).
const askedHours = () => asked().filter((content) => /^Ask: [^\n]*\belapsed\b/.test(content) && !/^Ask: [^\n]*\brested\b/.test(content));

await test("Far more time told than the clock passed is sent back once, with both amounts, and the days are walked.", async () => {
  await later();
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  const before = now();
  const quote = "Three days the road runs east";
  model.script([
    reply({ calls: [call("pass_time", { amount: 9, unit: "hours" })] }),
    reply({ text: `${quote}, and on the third evening the cistern stands black against the salt.` }),
    reply({ calls: [call("travel", { days: 3 })] }),
    reply({ text: "On the third evening the cistern stands black against the salt." }),
  ]);
  model.claims([{ for: quote, claims: [elapsed(quote, 72)] }]);
  const dm = await model.turn(world, "We walk east to the cistern, three days.", mira.id, mira.userId);
  assert.ok(askedHours().length >= 1, `the telling was not read for its hours: ${asked().join("\n---\n")}`);
  const sent = model.requests[2].messages.map((message) => String(message.content ?? "")).findLast((content) => content.startsWith("[System]")) ?? "";
  assert.equal(sent, timeShortPrompt({ quote, hours: 72, passed: 540 }));
  assert.match(sent, /about 3 days pass \("Three days the road runs east"\), but the clock moved 9 hours this turn/);
  assert.match(sent, /make up the rest of it, about 2 days 15 hours: travel with days/);
  assert.ok(now() - before > 48 * 60, `the days were not walked: ${now() - before} minutes`);
  assert.ok(dm?.content.includes("On the third evening"), dm?.content);
  assert.equal((dm?.content.match(/third evening/g) ?? []).length, 1, `told twice: ${dm?.content}`);
});

await test("A telling near enough the clock's own hours stands, and so does the second telling of a wide one.", async () => {
  await later();
  for (const [hours, words] of [[12, "By the next morning the ink is dry"], [4, "The afternoon goes in dust"]]) {
    model.script([reply({ calls: [call("pass_time", { amount: 5, unit: "hours" })] }), reply({ text: `${words}.` })]);
    model.claims([{ for: words, claims: [elapsed(words, hours)] }]);
    const dm = await model.turn(world, SEARCH, mira.id, mira.userId);
    assert.equal(model.served(), 2, `${hours} hours told over 5 was sent back`);
    assert.ok(dm?.content.includes(words), dm?.content);
  }
  const wide = "A week goes by in the stacks";
  model.script([reply({ calls: [call("pass_time", { amount: 5, unit: "hours" })] }), reply({ text: `${wide}.` }), reply({ text: `${wide}, and the ledger is found.` })]);
  model.claims([{ for: wide, claims: [elapsed(wide, 168)] }]);
  await model.turn(world, SEARCH, mira.id, mira.userId);
  assert.equal(model.served(), 3, "sent back more than once");
});

test("What counts as far more: days over less than two thirds of them, hours over less than a quarter and three hours short", () => {
  const short = (hours, passed) => toldPastClock([elapsed("then", hours)], passed) !== null;
  for (const [hours, passed] of [[72, 540], [48, 480], [168, 1440], [36, 480], [12, 60], [8, 60]]) {
    assert.equal(short(hours, passed), true, `${hours} h told over ${passed} min`);
  }
  for (const [hours, passed] of [[72, 2880], [48, 1920], [12, 300], [8, 480], [3, 60], [1, 60], [24, 540]]) {
    assert.equal(short(hours, passed), false, `${hours} h told over ${passed} min`);
  }
  assert.equal(toldPastClock([], 60), null);
  assert.equal(toldPastClock([rested("sleep")], 60), null, "a rest is take_rest's");
});

await test("A reroll's take has no tools: a rest it tells over a turn that moved no clock is cut.", async () => {
  await later();
  model.script([reply({ text: "Mira studies the map by the fire." })]);
  model.claims([]);
  const dm = await model.turn(world, "I study the map.", mira.id, mira.userId);
  const before = now();
  model.script([reply({ text: "Mira traces the river on the map. You sleep through the night undisturbed." })]);
  model.claims([{ for: "traces the river", claims: [rested("You sleep through the night undisturbed")] }]);
  const rerolled = await runRenarrate({ campaignId: world.campaignId, messageId: dm.id, guidance: "" });
  assert.ok("message" in rerolled, `the reroll failed: ${JSON.stringify(rerolled)}`);
  assert.match(asked().at(-1) ?? "", /^Ask: aside, rested, elapsed/);
  assert.match(rerolled.message.content, /traces the river/);
  assert.doesNotMatch(rerolled.message.content, /sleep through the night/, `the reroll's rest stood: ${rerolled.message.content}`);
  assert.equal(now(), before);
});

await test("A continuation has no tools either: the hours it tells over a turn that moved no clock are cut.", async () => {
  await later();
  model.script([reply({ text: "The fire crackles low." })]);
  model.claims([]);
  const dm = await model.turn(world, "I keep watch.", mira.id, mira.userId);
  model.script([reply({ text: "The night passes quietly. A heron lifts from the reeds." })]);
  model.claims([{ for: "heron", claims: [elapsed("The night passes quietly", 8)] }]);
  const continued = await runContinueScene({ campaignId: world.campaignId, messageId: dm.id });
  assert.ok("message" in continued, `the continuation failed: ${JSON.stringify(continued)}`);
  assert.match(continued.message.content, /heron lifts/);
  assert.doesNotMatch(continued.message.content, /night passes quietly/, `the continuation's hours stood: ${continued.message.content}`);
});

await test("A reroll of a turn that rested keeps its rest.", async () => {
  await later();
  model.script([reply({ calls: [call("take_rest", { kind: "short" })] }), reply({ text: "You rest an hour under the willow." })]);
  model.claims([]);
  const dm = await model.turn(world, "We rest an hour.", mira.id, mira.userId);
  model.script([reply({ text: "You rest an hour under the willow, the brook loud beside you." })]);
  model.claims([{ for: "brook loud", claims: [rested("You rest an hour under the willow", "short")] }]);
  const rerolled = await runRenarrate({ campaignId: world.campaignId, messageId: dm.id, guidance: "" });
  assert.ok("message" in rerolled, `the reroll failed: ${JSON.stringify(rerolled)}`);
  assert.match(rerolled.message.content, /rest an hour under the willow/);
});

model.close();
world.close();
finish();
