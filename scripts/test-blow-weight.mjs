// How bad a blow on a hero was, in words (src/lib/dm/blow-weight-logic.ts).
// The cases are a campaign's own (2026-12-26): 17 of a hero's 20 hit points
// gone in one enemy turn, told as "the first swing lands, driving her back",
// and a hit for 2 that was never told.
import assert from "node:assert/strict";
import { blowWeight, blowWeightOf } from "../src/lib/dm/blow-weight-logic.ts";

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
};

check("most of what the hero had left, and nearly down, is said as that", () => {
  assert.equal(blowWeight("Grusha", 17, 3, 20), "a grave wound: most of what Grusha had left is gone; Grusha is nearly down. Tell this hit, as bad as that.");
  assert.equal(blowWeightOf("Grusha", 17, "3/20"), blowWeight("Grusha", 17, 3, 20));
});

check("a hard blow and a light one are told apart, and each is to be told", () => {
  assert.equal(blowWeight("Tobin", 8, 12, 24), "a hard blow: a good part of what Tobin had left; Tobin is bloodied. Tell this hit, as bad as that.");
  assert.equal(blowWeight("Grusha", 2, 6, 8), "a light wound. Tell this hit, as bad as that.");
  assert.equal(blowWeight("Pip", 3, 4, 17), "a hard blow: a good part of what Pip had left; Pip is nearly down. Tell this hit, as bad as that.");
});

check("a blow that took nothing, or dropped the hero, has no weight of its own", () => {
  assert.equal(blowWeight("Grusha", 0, 20, 20), null);
  assert.equal(blowWeight("Grusha", 20, 0, 20), null);
  assert.equal(blowWeightOf("Grusha", 5, undefined), null);
  assert.equal(blowWeightOf("Grusha", 5, "bloodied"), null);
});

console.log(`blow weight: ${passed} tests passed`);
