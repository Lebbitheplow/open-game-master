// Where a side's leader stands as a fight opens, the rules (issue 1501, step
// 5; src/lib/dm/leader-stand-logic.ts): in front or behind by its kind, and
// the trade of squares that puts it there. Pure: no database, no dice.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { leaderStands, standLeader, tilesToParty } = await import("../src/lib/dm/leader-stand-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// The party on the left edge, the side in a row running away from it.
const PARTY = [{ x: 1, y: 4 }, { x: 1, y: 6 }];
const ROW = [{ x: 10, y: 5 }, { x: 12, y: 5 }, { x: 14, y: 5 }, { x: 16, y: 5 }];
const ALL = [true, true, true, true];
const key = (spots) => spots.map((spot) => `${spot.x},${spot.y}`);

test("a beast leads from the front, everything else from behind", () => {
  assert.equal(leaderStands({ kind: "beast" }), "front");
  for (const kind of ["humanoid", "undead", "fiend", "dragon", "", null]) {
    assert.equal(leaderStands({ kind }), "behind", String(kind));
  }
});

test("behind: the leader takes the square farthest from the party, and its holder takes the leader's", () => {
  const placed = standLeader(ROW, 0, "behind", PARTY, ALL);
  assert.deepEqual(key(placed), ["16,5", "12,5", "14,5", "10,5"]);
});

test("in front: the leader takes the nearest square", () => {
  const placed = standLeader(ROW, 2, "front", PARTY, ALL);
  assert.deepEqual(key(placed), ["14,5", "12,5", "10,5", "16,5"]);
});

test("the side stands on the same squares whatever the trade", () => {
  for (const stand of ["front", "behind"]) {
    for (let leader = 0; leader < ROW.length; leader += 1) {
      assert.deepEqual(key(standLeader(ROW, leader, stand, PARTY, ALL)).sort(), key(ROW).sort());
    }
  }
});

test("a leader already where it leads from is not moved, and neither is anyone else", () => {
  assert.deepEqual(key(standLeader(ROW, 3, "behind", PARTY, ALL)), key(ROW));
  assert.deepEqual(key(standLeader(ROW, 0, "front", PARTY, ALL)), key(ROW));
});

test("a tie keeps the leader on its own square", () => {
  const level = [{ x: 10, y: 3 }, { x: 10, y: 5 }, { x: 10, y: 7 }];
  assert.deepEqual(key(standLeader(level, 1, "behind", [{ x: 1, y: 5 }], [true, true, true])), key(level));
});

test("it trades only with those it may: the farthest square of the ones allowed", () => {
  const placed = standLeader(ROW, 0, "behind", PARTY, [true, true, true, false]);
  assert.deepEqual(key(placed), ["14,5", "12,5", "10,5", "16,5"]);
  assert.deepEqual(key(standLeader(ROW, 0, "behind", PARTY, [true, false, false, false])), key(ROW));
});

test("distance is to the nearest hero, a diagonal counting as one", () => {
  // The second square is nearer the hero at the top than the first is to anyone.
  const spots = [{ x: 8, y: 9 }, { x: 9, y: 1 }];
  const party = [{ x: 1, y: 9 }, { x: 6, y: 1 }];
  assert.deepEqual(key(standLeader(spots, 1, "behind", party, [true, true])), ["9,1", "8,9"]);
});

test("a big body is measured from its nearest square, not its token's corner", () => {
  const left = [{ x: 1, y: 5 }];
  const right = [{ x: 24, y: 5 }];
  // A Large creature's token is kept at the corner 12,5: it fills 12-13 by 5-6.
  assert.equal(tilesToParty({ x: 12, y: 5 }, left, 2), 11);
  assert.equal(tilesToParty({ x: 12, y: 5 }, right, 2), 11, "a square nearer than its corner on the side its body lies");
  assert.equal(tilesToParty({ x: 12, y: 5 }, right), 12);
  assert.equal(tilesToParty({ x: 12, y: 5 }, [{ x: 13, y: 6 }], 2), 0, "a hero inside its space");
  assert.equal(tilesToParty({ x: 12, y: 2 }, [{ x: 12, y: 9 }], 3), 5, "a Huge body reaches two squares down");
});

test("on a seated board a Large leader level with its side by its body is not moved", () => {
  // The party on the right: the dire wolf's corner is a square farther than
  // the wolves', its body as near as they are.
  const spots = [{ x: 9, y: 2 }, { x: 10, y: 6 }, { x: 10, y: 8 }];
  const party = [{ x: 22, y: 6 }];
  assert.deepEqual(key(standLeader(spots, 0, "front", party, [true, true, true], [2, 1, 1])), key(spots));
  // Read by its corner alone it would trade with a wolf, and stand a square nearer than the story told.
  assert.deepEqual(key(standLeader(spots, 0, "front", party, [true, true, true])), ["10,6", "9,2", "10,8"]);
});

test("no party on the board, or a leader with no square: nothing moves", () => {
  assert.deepEqual(key(standLeader(ROW, 0, "behind", [], ALL)), key(ROW));
  assert.deepEqual(key(standLeader(ROW, -1, "behind", PARTY, ALL)), key(ROW));
  assert.deepEqual(key(standLeader(ROW, 9, "front", PARTY, ALL)), key(ROW));
});

test("the squares given are not changed in place", () => {
  const before = key(ROW);
  standLeader(ROW, 0, "behind", PARTY, ALL);
  assert.deepEqual(key(ROW), before);
});

console.log(`\ntest-leader-stand-logic: ${passed} passed`);
