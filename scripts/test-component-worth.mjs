// A spell component granted with no worth takes the SRD price printed for it,
// but only when the match is unambiguous: the item's noun is the component's,
// two of its words are (or its one word is), and every component it matches
// costs the same. A diamond, priced by several spells, stays unpriced.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { componentWords, inferredComponentWorth } = await import("../src/lib/srd/component-worth-logic.ts");

const COMPONENTS = [
  { spell: "Plane Shift", what: "a forked, metal rod worth at least 250 gp, attuned to a particular plane of existence", gp: 250 },
  { spell: "Identify", what: "a pearl worth at least 100 gp and an owl feather", gp: 100 },
  { spell: "Circle of Death", what: "the powder of a crushed black pearl worth at least 500 gp", gp: 500 },
  { spell: "Revivify", what: "diamonds worth 300 gp, which the spell consumes", gp: 300 },
  { spell: "Raise Dead", what: "a diamond worth at least 500 gp, which the spell consumes", gp: 500 },
  { spell: "Warding Bond", what: "platinum ring", gp: 50 },
];

let passed = 0;
const test = (name, fn) => {
  fn();
  passed += 1;
};

test("words are folded, plurals singular, and the words that say nothing of a thing are dropped", () => {
  assert.deepEqual(componentWords("Diamonds worth 300 gp"), ["diamond"]);
  assert.deepEqual(componentWords("Forked Brass Rod"), ["forked", "brass", "rod"]);
});

test("the live table's rod takes Plane Shift's price, and says whose", () => {
  assert.deepEqual(inferredComponentWorth("Forked Brass Rod", COMPONENTS), { gp: 250, spells: ["Plane Shift"] });
});

test("a noun that is not the component's, or one word of a longer name, prices nothing", () => {
  assert.equal(inferredComponentWorth("Iron Rod", COMPONENTS), null, "an iron rod is not a forked one");
  assert.equal(inferredComponentWorth("Rod of Rulership", COMPONENTS), null);
  assert.equal(inferredComponentWorth("Owl Feather Quill", COMPONENTS), null);
});

test("a thing several spells price differently keeps needing the GM's worth", () => {
  assert.equal(inferredComponentWorth("Diamond", COMPONENTS), null, "Revivify and Raise Dead price a diamond differently");
  assert.equal(inferredComponentWorth("Pearl", COMPONENTS), null, "a pearl is Identify's and a black pearl Circle of Death's");
  assert.deepEqual(inferredComponentWorth("Black Pearl", COMPONENTS), { gp: 500, spells: ["Circle of Death"] });
});

test("one word naming one component is enough", () => {
  assert.deepEqual(inferredComponentWorth("Platinum Ring", COMPONENTS), { gp: 50, spells: ["Warding Bond"] });
  assert.equal(inferredComponentWorth("", COMPONENTS), null);
});

console.log(`test-component-worth: ${passed} passed`);
