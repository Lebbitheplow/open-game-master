// A roll table from a spreadsheet: columns found by what their cells hold,
// each row's problem named by its row in the sheet, and the editor's own
// text written (src/lib/dm/roll-table-csv-logic.ts).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { csvToTableText, readCsv } = await import("../src/lib/dm/roll-table-csv-logic.ts");
const { parseRollTable, tableGaps } = await import("../src/lib/dm/roll-table-logic.ts");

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

test("a csv with a header, ranges and quoted commas", () => {
  const read = readCsv('d8,Result\n1-3,"A goblin patrol, lost"\n4-6,Nothing\n7,"He said ""run"""\n8,Rain\n');
  assert.equal(read.header, true);
  assert.deepEqual(read.columns, { range: 0, weight: -1, result: 1 });
  assert.deepEqual(read.titles, ["d8", "Result"]);
  const { text, problems } = csvToTableText(read);
  assert.deepEqual(problems, []);
  const entries = parseRollTable(text);
  assert.deepEqual(entries.map((entry) => [entry.min, entry.max, entry.text]), [
    [1, 3, "A goblin patrol, lost"],
    [4, 6, "Nothing"],
    [7, 7, 'He said "run"'],
    [8, 8, "Rain"],
  ]);
  assert.deepEqual(tableGaps(entries), { uncovered: [], overlapping: [] });
});

test("cells pasted from a sheet arrive tab separated, a d100 ends on 00", () => {
  const read = readCsv("01–50\tA quiet night\n51-99\tWolves\n00\tA dragon overhead");
  assert.equal(read.header, false);
  const entries = parseRollTable(csvToTableText(read).text);
  assert.deepEqual(entries.map((entry) => [entry.min, entry.max]), [[1, 50], [51, 99], [100, 100]]);
});

test("a column of small numbers beside the result is a weight", () => {
  const read = readCsv("Result;Weight\nA goblin;3\n3 wolves;1\nAn owlbear;0");
  assert.deepEqual(read.columns, { range: -1, weight: 1, result: 0 });
  const { text, problems } = csvToTableText(read);
  // Written as the ranges the weights come to, so "3 wolves" stays a result.
  assert.equal(text, "1-3. A goblin\n4. 3 wolves");
  assert.deepEqual(problems, [{ row: 4, message: "Row 4 has a weight of 0, which never comes up, so it is left out.", skipped: true }]);
});

test("numbers that climb from 1 are faces of the die, not weights", () => {
  const read = readCsv("1,Copper\n2,Silver\n3,Gold");
  assert.deepEqual(read.columns, { range: 0, weight: -1, result: 1 });
});

test("a list with no numbers is numbered in order", () => {
  const read = readCsv("Result\nThe well went sour\n3 boats are missing");
  assert.equal(read.header, true);
  assert.equal(csvToTableText(read).text, "1. The well went sour\n2. 3 boats are missing");
  // A title the reader cannot tell from a row is a row, until the author
  // says the first row is titles.
  const plain = readCsv("Rumours\nThe well went sour");
  assert.equal(plain.header, false);
  assert.equal(csvToTableText({ ...plain, header: true }).text, "1. The well went sour");
});

test("every bad row is named by its row in the sheet and left out", () => {
  const read = readCsv("Roll,Result\n1-2,Fine\nseven,Bad roll\n3,\n4,Also fine");
  const { text, problems } = csvToTableText(read, read.columns);
  assert.equal(text, "1-2. Fine\n4. Also fine");
  assert.deepEqual(problems.map((problem) => problem.row), [3, 4]);
  assert.match(problems[0].message, /"seven" is not a roll/);
  assert.match(problems[1].message, /nothing in its result column/);
});

test("the author can point a column elsewhere", () => {
  const read = readCsv("Roll,Result,Notes\n1,Coins,a few words here and there\n2,Gems,more words in this column");
  // The notes are the wordiest, so they are the guess; the author picks Result.
  assert.equal(read.columns.result, 2);
  const { text } = csvToTableText(read, { ...read.columns, result: 1 });
  assert.equal(text, "1. Coins\n2. Gems");
});

test("a table keeps a hundred rows and says where it stopped", () => {
  const rows = Array.from({ length: 105 }, (_, index) => `Row number ${index + 1}`).join("\n");
  const { problems, rows: kept } = csvToTableText(readCsv(rows));
  assert.equal(kept, 100);
  assert.equal(problems.length, 5);
  assert.match(problems[0].message, /keeps 100 rows/);
});

console.log(`test-roll-table-csv: ${passed} passed`);
