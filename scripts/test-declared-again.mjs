// A player who declares the same thing again because the last reply described
// it and stopped short (src/lib/dm/declared-again-logic.ts): a corridor walked
// three times and never reached the end of (player report, 2026-12-22).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { declaredAgain, declaredAgainNote, sameDeclaration } = await import("../src/lib/dm/declared-again-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const names = new Map([["pc-kara", "Kara"], ["pc-bram", "Bram"]]);
const gm = (content) => ({ authorType: "dm", content });
const says = (content, characterId = "pc-kara", extra = {}) => ({ authorType: "player", content, characterId, ...extra });
const read = (...history) => declaredAgain(history, (id) => names.get(id)).map((entry) => entry.name);

test("the reported corridor: nothing the first time, the note on the second and the third", () => {
  const log = [gm("There is a corridor before you."), says("i walk down the corridor")];
  assert.deepEqual(read(...log), []);
  log.push(gm("The corridor is long, its flagstones worn smooth. What do you do?"), says("i walk down the corridor"));
  assert.deepEqual(read(...log), ["Kara"]);
  log.push(gm("Faded murals line the walls as it runs on."), says("I WALK ALL THE WAY DOWN THE CORRIDOR"));
  assert.deepEqual(read(...log), ["Kara"]);
});

test("the same thing in a few more words or another ending is the same; another place is not", () => {
  assert.equal(sameDeclaration("I walk down the corridor.", "I keep walking down the corridor"), true);
  assert.equal(sameDeclaration("Ich gehe den Gang entlang", "ICH GEHE DEN GANG BIS ZUM ENDE ENTLANG"), true);
  assert.equal(sameDeclaration("我沿着走廊往前走", "我沿着走廊往前走。"), true);
  assert.equal(sameDeclaration("I walk down the corridor", "I walk down the stairs"), false);
  assert.equal(sameDeclaration("I open the door", "I open the door, step through with my shield up and look for the priest"), false);
  assert.equal(sameDeclaration("I wait", "I wait"), false);
  assert.equal(sameDeclaration("Yes", "Yes"), false);
});

test("another player's turn in between does not hide it, and each player is read against their own line", () => {
  assert.deepEqual(read(gm("A."), says("I walk down the corridor"), gm("B."), says("I light a torch", "pc-bram"), gm("C."), says("I walk down the corridor")), ["Kara"]);
  assert.deepEqual(read(gm("A."), says("I walk down the corridor"), gm("B."), says("I walk down the corridor", "pc-bram")), []);
});

test("a new attempt after the dice, words said aloud, a question, a card and table talk are no sign of it", () => {
  const twice = (line, between = "Nothing yet.", extra = {}) => read(gm("A."), says(line, "pc-kara", extra), gm(between), says(line, "pc-kara", extra));
  assert.deepEqual(twice("I pick the lock on the chest"), ["Kara"]);
  assert.deepEqual(twice("I pick the lock on the chest", "[roll:0b7a52a2-6c0f-4a53-9d0e-6a8e3a7a1c11]\n\nThe pick slips."), []);
  assert.deepEqual(twice('"Let us through the gate"'), []);
  assert.deepEqual(twice("Can I see the end of the corridor?"), []);
  assert.deepEqual(twice("(ooc) back in five minutes"), []);
  assert.deepEqual(twice("Kara uses her Second Wind", "Nothing yet.", { intent: { kind: "feature" } }), []);
});

test("a line posted again before the Game Master answered is not a second declaration", () => {
  assert.deepEqual(read(gm("A."), says("I walk down the corridor"), says("I walk down the corridor")), []);
});

test("the note names who, quotes the line and asks for the end of it", () => {
  const note = declaredAgainNote([{ name: "Kara", line: "I walk down the corridor" }]);
  assert.match(note, /^\[Declared again\] Kara \("I walk down the corridor"\)/);
  assert.match(note, /to its end in this reply/);
  assert.equal(note.includes("\n"), false, "one line, so an echo of it is cut whole");
});

console.log(`test-declared-again: ${passed} tests passed.`);
