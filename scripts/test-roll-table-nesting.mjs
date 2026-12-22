// Roll tables that roll on other tables a number of times given by dice,
// with or without repeats, and the save check that refuses a loop or a
// chain too deep to finish (src/lib/dm/roll-table-nest-logic.ts).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { formatRollTable, normalizeRollEntries, parseRollTable, parseRowText, refText, timesProblem } = await import("../src/lib/dm/roll-table-logic.ts");
const { describeNested, MAX_ROLLS_PER_PRESS, nestProblem, rollNested } = await import("../src/lib/dm/roll-table-nest-logic.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

// A die that hands out the faces given, then 1s.
const faces = (...values) => () => values.shift() ?? 1;

test("a row's count is read in plain words after the table's name", () => {
  assert.deepEqual(parseRowText("@table: Treasure (1d4 times)"), { text: "Treasure", ref: { kind: "table", name: "Treasure", times: "1d4" } });
  assert.deepEqual(parseRowText("@table: Gems (2 times, no repeats)"), { text: "Gems", ref: { kind: "table", name: "Gems", times: "2", unique: true } });
  assert.deepEqual(parseRowText("@table: Gems (2d4 + 1 times)").ref.times, "2d4+1");
  // Only a table row takes a count; a monster's name keeps its brackets.
  assert.equal(parseRowText("@monster: wolf (3 times)").ref.name, "wolf (3 times)");
  // A plain table name with brackets of its own is still a name.
  assert.equal(parseRowText("@table: Gems (rough)").ref.name, "Gems (rough)");
});

test("counts survive the editor's round trip and an import", () => {
  const entries = parseRollTable("1-3. @table: Treasure (1d4 times)\n4. @table: Gems (2 times, no repeats)\n5. Dust");
  assert.deepEqual(parseRollTable(formatRollTable(entries)), entries);
  assert.equal(refText(entries[1].ref), "@table: Gems (2 times, no repeats)");
  assert.deepEqual(normalizeRollEntries(JSON.parse(JSON.stringify(entries))), entries);
});

test("a count the dice cannot roll is named, a fair one is not", () => {
  assert.equal(timesProblem("3"), null);
  assert.equal(timesProblem("1d4"), null);
  assert.equal(timesProblem("2d4+1"), null);
  assert.match(timesProblem("1d0"), /not a count/);
  assert.match(timesProblem("lots"), /not a count/);
  assert.match(timesProblem("21"), /1 to 20/);
  assert.match(timesProblem("4d6"), /more than 20/);
  assert.match(timesProblem("1d4-4"), /less than 1/);
});

const tables = () => [
  { name: "Hoard", entries: parseRollTable("1. @table: Coins (1d4 times)\n2. @table: Gems (3 times, no repeats)") },
  { name: "Coins", entries: parseRollTable("1. Copper\n2. Silver\n3. Gold\n4. Platinum") },
  { name: "Gems", entries: parseRollTable("1. Garnet\n2. Jade\n3. Opal\n4. Pearl") },
];

test("a row rolls its table the number of times its dice say", () => {
  const world = tables();
  const hoard = world[0];
  const outcome = rollNested({ table: "Hoard", die: 2, total: 1, entry: hoard.entries[0] }, world, { die: faces(1, 2, 2), times: () => 3 });
  assert.deepEqual(outcome.finals.map((entry) => entry.text), ["Copper", "Silver", "Silver"]);
  const lines = describeNested(outcome.steps);
  assert.ok(lines.some((line) => line.includes("Coins, 1d4: 3 times")), lines.join("\n"));
  assert.ok(lines.at(-1).startsWith("  Coins (d4: 2)"), "nested rolls are indented under their row");
});

test("no repeats deals different rows, even when the die says the same", () => {
  const world = tables();
  const hoard = world[0];
  // The die always says 1: without repeats each pick is from what is left.
  const outcome = rollNested({ table: "Hoard", die: 2, total: 2, entry: hoard.entries[1] }, world, { die: () => 1, times: () => 3 });
  assert.deepEqual(outcome.finals.map((entry) => entry.text), ["Garnet", "Jade", "Opal"]);
});

test("a table that draws without replacement remembers what a nested roll dealt", () => {
  const world = tables();
  world[2].noReplacement = true;
  world[2].drawn = [1, 2, 3];
  const outcome = rollNested({ table: "Hoard", die: 2, total: 2, entry: world[0].entries[1] }, world, { die: () => 1, times: () => 3 });
  assert.deepEqual(outcome.finals.map((entry) => entry.text), ["Pearl"]);
  assert.deepEqual(outcome.drawn, { Gems: [4] });
  assert.ok(describeNested(outcome.steps).some((line) => line.includes("nothing left to deal")));
});

test("a loop that got past the save check stops at its second visit", () => {
  const world = [
    { name: "A", entries: parseRollTable("1. @table: B") },
    { name: "B", entries: parseRollTable("1. @table: A") },
  ];
  const outcome = rollNested({ table: "A", die: 1, total: 1, entry: world[0].entries[0] }, world, { die: () => 1, times: () => 1 });
  assert.ok(describeNested(outcome.steps).at(-1).includes("already rolled in this chain"));
  assert.deepEqual(outcome.finals, []);
});

test("one press throws at most so many dice", () => {
  const world = [
    { name: "Top", entries: parseRollTable("1. @table: Mid (20 times)") },
    { name: "Mid", entries: parseRollTable("1. @table: Leaf (20 times)") },
    { name: "Leaf", entries: parseRollTable("1. Pebble") },
  ];
  const outcome = rollNested({ table: "Top", die: 1, total: 1, entry: world[0].entries[0] }, world, { die: () => 1, times: (expression) => Number(expression) });
  const rolled = outcome.steps.filter((step) => step.die > 0).length;
  assert.ok(rolled <= MAX_ROLLS_PER_PRESS, `rolled ${rolled}`);
  assert.ok(describeNested(outcome.steps).some((line) => line.includes(`Stopped at ${MAX_ROLLS_PER_PRESS} rolls`)));
});

test("saving a loop is refused with the tables named", () => {
  const others = [
    { name: "Gems", entries: parseRollTable("1. @table: Relics") },
    { name: "Relics", entries: parseRollTable("1. @table: Treasure (2 times)") },
  ];
  const problem = nestProblem("Treasure", parseRollTable("1. @table: Gems\n2. Coins"), others);
  assert.equal(problem, "Treasure, which rolls on Gems, which rolls on Relics, which rolls on Treasure again. A table cannot roll back onto itself: take one of those rows out.");
  assert.match(nestProblem("Gems", parseRollTable("1. @table: Gems (2 times)"), []), /rolls on Gems itself/);
  // Without the loop it saves.
  assert.equal(nestProblem("Treasure", parseRollTable("1. @table: Gems\n2. Coins"), [{ name: "Gems", entries: parseRollTable("1. Garnet") }]), null);
});

test("saving a chain deeper than the table can roll is refused", () => {
  const chain = ["B", "C", "D", "E", "F"].map((name, index, all) => ({ name, entries: parseRollTable(index < all.length - 1 ? `1. @table: ${all[index + 1]}` : "1. End") }));
  assert.match(nestProblem("A", parseRollTable("1. @table: B"), chain), /goes 5 tables deep/);
  assert.equal(nestProblem("A", parseRollTable("1. @table: C"), chain), null);
});

test("saving a count the dice cannot roll names the row", () => {
  assert.match(nestProblem("Hoard", parseRollTable("1. @table: Coins (30 times)"), tables()), /Coins \(30 times\)/);
});

console.log(`test-roll-table-nesting: ${passed} passed`);
