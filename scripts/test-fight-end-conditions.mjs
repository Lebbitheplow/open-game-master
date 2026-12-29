// What still holds a hero when the fight ends
// (src/lib/dm/fight-end-conditions-logic.ts). A shadow's Strength drain lasts
// until a rest; when the shadow died the narration told "the cold pressure on
// Grusha's arm lifts with it" (2026-12-26).
import assert from "node:assert/strict";
import { stillOnLine } from "../src/lib/dm/fight-end-conditions-logic.ts";

let passed = 0;
const check = (name, fn) => {
  fn();
  passed += 1;
};

check("what is still on each hero is listed, with the word that none of it ended with the fight", () => {
  assert.equal(
    stillOnLine([
      { name: "Grusha", conditions: ["raging", "strength drain (-1)"] },
      { name: "Tobin", conditions: [] },
      { name: "Ilvane", conditions: ["mage armor"] },
    ]),
    "Still in effect as the fight ends: Grusha: raging, strength drain (-1); Ilvane: mage armor. None of it ended because the fight did: tell nothing here as lifted, healed or worn off.",
  );
});

check("a party with nothing on it, or only what the answer says elsewhere, adds no line", () => {
  assert.equal(stillOnLine([{ name: "Tobin", conditions: [] }]), null);
  assert.equal(stillOnLine([{ name: "Grusha", conditions: ["unconscious", "prone"] }]), null);
  assert.equal(stillOnLine([{ name: "Grusha", conditions: ["unconscious", "poisoned"] }]), "Still in effect as the fight ends: Grusha: poisoned. None of it ended because the fight did: tell nothing here as lifted, healed or worn off.");
});

console.log(`fight end conditions: ${passed} tests passed`);
