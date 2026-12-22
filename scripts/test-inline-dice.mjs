// Dice written into lore and table text: [[1d6]] is found, rolled by the
// engine and replaced by its number, and anything the engine cannot roll is
// left as written (src/lib/dm/inline-dice-logic.ts).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { hasInlineDice, inlineDice, inlineExpression, inlinePieces, rollInlineDice, textPrint, withInlineTotals } = await import("../src/lib/dm/inline-dice-logic.ts");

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

test("the forms an author writes are read as the engine's expressions", () => {
  assert.equal(inlineExpression("1d6"), "1d6");
  assert.equal(inlineExpression("d20"), "1d20");
  assert.equal(inlineExpression("2d8 + 3"), "2d8+3");
  assert.equal(inlineExpression("3D6-1"), "3d6-1");
  assert.equal(inlineExpression("the Duke"), null);
  assert.equal(inlineExpression("1d1"), null);
  assert.equal(inlineExpression("50d6"), null);
  assert.equal(inlineExpression("1d1000"), null);
});

test("tokens are found in order, a wiki link is not a roll", () => {
  const text = "[[1d6]] goblins and [[the Duke]] with [[2d8+3]] gold";
  const dice = inlineDice(text);
  assert.deepEqual(dice.map((die) => [die.index, die.expression]), [[0, "1d6"], [1, "2d8+3"]]);
  assert.ok(hasInlineDice(text));
  assert.ok(!hasInlineDice("No dice here [[at all]]"));
  const pieces = inlinePieces(text);
  assert.deepEqual(pieces.map((piece) => piece.kind), ["dice", "text", "dice", "text"]);
  assert.equal(pieces[1].text, " goblins and [[the Duke]] with ");
});

test("totals take the tokens' places; the model never sees an expression", () => {
  const text = "[[1d6]] goblins carry [[2d8+3]] gold.";
  const totals = rollInlineDice(text, () => 4);
  assert.deepEqual(totals, { 0: 4, 1: 11 });
  const shown = withInlineTotals(text, totals);
  assert.equal(shown, "4 goblins carry 11 gold.");
  assert.ok(!shown.includes("[["));
});

test("a fingerprint changes with the words", () => {
  assert.equal(textPrint("a [[1d6]]"), textPrint("a [[1d6]]"));
  assert.notEqual(textPrint("a [[1d6]]"), textPrint("a [[1d8]]"));
});

console.log(`test-inline-dice: ${passed} passed`);
