// A question missed is not worth a fresh die each time it is asked (epic run
// 2027-01-01, #5): the same hero asking the same thing, in the same place
// with nothing changed, gets the roll they made. A new approach, help or time
// spent is a new try, as an ordinary table plays it, and a deed can always be
// tried again.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-question-asked-again");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { getCheckMemory, setCheckMemory } = await import("../src/lib/db/check-memory.ts");
const { asksQuestion, normalizeCheckMemory, standingMiss, taskStems } = await import("../src/lib/dm/check-memory-logic.ts");
const { advanceClock } = await import("../src/lib/db/clock.ts");
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");

const vesper = world.addHero({ name: "Vesper Ilmarin", class: "rogue", level: 3, abilities: { int: 12, wis: 12 } });
const fen = world.addHero({ name: "Fen Oakapple", class: "ranger", level: 3, abilities: { int: 12, wis: 14 } });
const model = await fakeModel();
model.pointAt(world);

const rolls = () => listRecentRolls(world.campaignId, 100).length;
let told = 0;
// One turn with one check; the answer, and how many rolls went on record.
async function ask(sheet, args, face = 2, before = []) {
  const had = rolls();
  model.script([reply({ calls: [...before, call("request_roll", { kind: "skill_check", characterId: sheet.id, difficulty: "moderate", ...args })] }), reply({ text: `The lamp gutters and steadies, moment ${(told += 1)}.` })]);
  model.claims([]);
  world.dice([face].flat());
  await model.turn(world, "I go over it once more.", sheet.id, sheet.userId);
  world.clearDice();
  const answer = model.results(model.requests[1]).at(-1)?.result ?? {};
  return { ...answer, rolled: rolls() - had };
}
const LEDGER = "Vesper reads the harbour ledger for sums that were cooked";
const fresh = () => setCheckMemory(world.campaignId, []);

await test("The same search by the same hero a turn later is answered with the first roll, and no die is thrown.", async () => {
  fresh();
  const first = await ask(vesper, { skill: "investigation", reason: LEDGER }, 2);
  assert.deepEqual([first.success, first.rolled, first.stands], [false, 1, undefined]);
  const again = await ask(vesper, { skill: "investigation", reason: "Vesper reads the harbour ledger again for sums that were cooked" }, 20);
  assert.deepEqual([again.ok, again.success, again.total, again.dc, again.rolled], [true, false, first.total, 15, 0]);
  assert.match(again.stands, /^This is the roll they made before \(\d+ against DC 15\).*Nothing was rolled again\..*pass_time/);
  assert.match(again.means, /second miss at the same question/);
  // The third asking gets them through at a price, as a third miss does.
  const third = await ask(vesper, { skill: "investigation", reason: LEDGER }, 20);
  assert.equal(third.rolled, 0);
  assert.match(third.means, /miss 3 at the same question/);
});

await test("Another approach, another hero, another skill, and another question are rolled.", async () => {
  fresh();
  await ask(vesper, { skill: "investigation", reason: LEDGER });
  for (const [who, args] of [
    [vesper, { skill: "investigation", reason: "Vesper holds the ledger's pages to the lamp to find scraped ink under the sums" }],
    [fen, { skill: "investigation", reason: LEDGER.replace("Vesper", "Fen") }],
    [vesper, { skill: "history", reason: LEDGER }],
    [vesper, { skill: "investigation", reason: "Vesper goes through the strongbox receipts for names, dates and seals" }],
  ]) {
    assert.equal((await ask(who, args)).rolled, 1, JSON.stringify(args));
  }
});

// Pairs the run's own storyteller sent, one hero and one skill: each asks
// something new, and every one has to be rolled.
await test("The run's own searches, close as their words are, are each a question of their own.", () => {
  const SENT = [
    "Vesper goes through the desk drawers and papers in the inner office, hunting for seals, sailing lists, Brand's name, or anything about the grain boat.",
    "Vesper opens the oilskin-wrapped chart roll once afloat, keeping it dry, reading for the east quay, any course marked, and whose hand or seal is on it.",
    "Vesper reads the clerk's ledger newest pages first: who pays him, who gives orders, anything on the chart, the eastern lanes, or the Second Chance; opens the sealed letter too.",
    "Vesper goes through the strongbox receipts for names, dates, and anything signed for her ship",
    "Vesper reads the sealed letters, freight log and gauge tally behind the heavy door for names, seals, Gullsay or the grain boat",
  ];
  const asked = { scene: "a", instant: 0, eased: false };
  const memos = SENT.map((reason) => ({ check: "skill:investigation", reason, stems: taskStems(reason, "english", ["Vesper Ilmarin"]), dc: 15, success: false, total: 5, characterId: "v", turnId: "t1", at: "", asked }));
  const stands = (index, memory) => standingMiss(memory, { check: "skill:investigation", characterId: "v", turnId: "t2", stems: memos[index].stems, asked, dc: 15, spent: 0 });
  memos.forEach((memo, index) => {
    assert.equal(stands(index, memos.filter((other) => other !== memo)), null, memo.reason);
    assert.equal(stands(index, [memo])?.reason, memo.reason);
  });
});

await test("Help, time spent, another place, an easier difficulty or luck paid for is a new try.", async () => {
  const again = { skill: "investigation", reason: LEDGER };
  const missed = async () => {
    fresh();
    assert.equal((await ask(vesper, again)).success, false);
  };
  await missed();
  assert.equal((await ask(vesper, { ...again, advantage: "advantage", advantageSource: "other", advantageReason: "the clerk's own key to the figures lies beside it" })).rolled, 1);
  await missed();
  assert.equal((await ask(vesper, { ...again, difficulty: "easy" })).rolled, 1);
  await missed();
  assert.equal((await ask(vesper, again, 2, [call("pass_time", { amount: 20, unit: "minutes", reason: "another pass over the ledger" })])).rolled, 1);
  await missed();
  advanceClock(world.campaignId, 2, "hours");
  assert.equal((await ask(vesper, again)).rolled, 1);
  await missed();
  world.patch(vesper.id, { conditions: ["guidance"] });
  assert.equal((await ask(vesper, again)).rolled, 1);
  world.patch(vesper.id, { conditions: [] });
  await missed();
  upsertCurrentLocation({ campaignId: world.campaignId, name: "The Fish Quay", layoutDescription: "Wet planks and gulls.", connections: [] });
  assert.equal((await ask(vesper, again)).rolled, 1);
});

await test("Sent again in the same turn with what is new named in reason, it is rolled.", async () => {
  fresh();
  await ask(vesper, { skill: "investigation", reason: LEDGER });
  const had = rolls();
  const sent = (reason) => call("request_roll", { kind: "skill_check", characterId: vesper.id, skill: "investigation", difficulty: "moderate", reason });
  model.script([reply({ calls: [sent(LEDGER)] }), reply({ calls: [sent(`${LEDGER}, through her magnifying glass`)] }), reply({ text: "The ink swims under the glass." })]);
  model.claims([]);
  world.dice([20]);
  await model.turn(world, "I get out my magnifying glass and go over it.", vesper.id, vesper.userId);
  world.clearDice();
  const answers = model.results(model.requests[2]).map((entry) => entry.result);
  assert.match(answers.at(-2).stands, /Nothing was rolled again/);
  assert.equal(answers.at(-1).success, true);
  assert.equal(rolls() - had, 1);
});

await test("A lie missed with Insight is not read again by asking again, and the liar rolls no second time.", async () => {
  fresh();
  const read = { skill: "insight", againstMonster: "spy", difficulty: undefined, reason: "Vesper watches the ferryman's hands while he swears the barge never sailed" };
  const had = rolls();
  const first = await ask(vesper, read, [15, 2]);
  assert.equal(first.success, false, JSON.stringify(first));
  assert.ok(first.contest, "no contest was rolled");
  const after = rolls();
  assert.ok(after > had);
  const again = await ask(vesper, read, 20);
  assert.deepEqual([again.success, again.total, again.rolled], [false, first.total, 0]);
  // A contest's number is the liar's roll, and no later check's DC.
  const plain = await ask(vesper, { ...read, againstMonster: undefined, difficulty: "very_hard" }, 10);
  assert.equal(plain.dc, 25);
  assert.equal(plain.dcNote, undefined);
});

await test("A lock, a climb and a word can be tried again, and so can stopping a bleeding.", async () => {
  for (const check of [{ tool: "thieves' tools", ability: "dex" }, { skill: "athletics" }, { skill: "stealth" }, { skill: "persuasion" }, { skill: "medicine" }]) {
    assert.equal(asksQuestion(check), false, JSON.stringify(check));
  }
  for (const check of [{ skill: "investigation" }, { skill: "insight" }, { skill: "arcana" }, { ability: "int" }]) {
    assert.equal(asksQuestion(check), true, JSON.stringify(check));
  }
  fresh();
  const climb = { skill: "athletics", reason: "Vesper climbs the wet harbour wall by the iron rings" };
  await ask(vesper, climb);
  assert.equal((await ask(vesper, climb)).rolled, 1);
});

await test("A find is not taken back, a person at the console rolls freely, and what is remembered is read back.", async () => {
  fresh();
  assert.equal((await ask(vesper, { skill: "investigation", reason: LEDGER }, 20)).success, true);
  assert.equal((await ask(vesper, { skill: "investigation", reason: LEDGER }, 2)).rolled, 1);
  const had = rolls();
  world.dice([9]);
  await world.invoke("request_roll", { kind: "skill_check", skill: "investigation", characterId: vesper.id, dc: 15, reason: LEDGER });
  world.clearDice();
  assert.equal(rolls() - had, 1);
  const memory = getCheckMemory(world.campaignId);
  assert.equal(typeof memory[0].asked.instant, "number");
  assert.deepEqual(normalizeCheckMemory(JSON.parse(JSON.stringify(memory))), memory);
});

finish();
