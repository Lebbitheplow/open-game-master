// A "too deadly" refusal names the challenge that would pass
// (src/lib/srd/encounter-math.ts highestCrThatFits, fitWords).
//
// Arc run F181, F182: the saga's villain was sent as "Tidefather" at
// challenge 11 ("adjusted XP 7200 vs an allowed ceiling of 2000") and the
// turn ended with no fight; the next turn tried 9, was refused again, and
// only a third guess (4) got through, 400 seconds in all. The refusal gave
// an XP sum and five sample creatures, never the number to send.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-too-deadly-words");
const { evaluateEncounter, encounterCeiling, fitWords, highestCrThatFits, xpForCr } = await import("../src/lib/srd/encounter-math.ts");

// The run's party at its finale: four heroes of level 3, difficulty normal.
const PARTY = [3, 3, 3, 3];
const CEILING = encounterCeiling("normal", evaluateEncounter(PARTY, [1]).thresholds.deadly);

await test("the run's ceiling was 2000, and the highest single foe under it is challenge 5", () => {
  assert.equal(CEILING, 2000);
  assert.equal(highestCrThatFits(PARTY, CEILING), 5);
  assert.ok(xpForCr(5) <= CEILING && evaluateEncounter(PARTY, [6]).adjustedXp > CEILING);
  // The three guesses of the run: 11 and 9 refused, 4 let through.
  assert.ok(evaluateEncounter(PARTY, [11]).adjustedXp > CEILING);
  assert.ok(evaluateEncounter(PARTY, [9]).adjustedXp > CEILING);
  assert.ok(evaluateEncounter(PARTY, [4]).adjustedXp <= CEILING);
});

await test("a group is weighed with its multiplier, and beside those already in the fight", () => {
  const pair = highestCrThatFits(PARTY, CEILING, { count: 2 });
  assert.ok(evaluateEncounter(PARTY, [pair, pair]).adjustedXp <= CEILING);
  assert.ok(pair < 5);
  const next = highestCrThatFits(PARTY, CEILING, { beside: [4] });
  assert.ok(evaluateEncounter(PARTY, [4, next]).adjustedXp <= CEILING);
  assert.equal(highestCrThatFits(PARTY, CEILING, { beside: [5, 5] }), null);
});

await test("the words say one foe's challenge and a group's", () => {
  assert.equal(fitWords(PARTY, CEILING), ` What fits: one foe of challenge 5 at most, or 2 of challenge ${highestCrThatFits(PARTY, CEILING, { count: 2 })} each.`);
  assert.match(fitWords(PARTY, CEILING, { asked: 4 }), /or 4 of challenge (1\/8|1\/4|1\/2|\d+) each\./);
  assert.match(fitWords(PARTY, CEILING, { beside: [4] }), /^ What fits: one more foe of challenge /);
  assert.equal(fitWords(PARTY, CEILING, { beside: [5, 5] }), " Nothing more fits beside those already in the fight.");
});

const world = await openWorld();
const kit = await combatKit(world);
for (const name of ["Grusha", "Tobin", "Ilvane", "Pip"]) {
  world.addHero({ name, class: "fighter", level: 3, maxHp: 28, proficiencies: TRAINED });
}

await test("start_encounter's refusal names it, and the foe sent at that challenge is let in", async () => {
  const refused = await world.invoke("start_encounter", { enemies: [{ monster: "Tidefather", name: "The Tidefather", cr: 11 }] });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /Too deadly for this party: adjusted XP 7200 vs an allowed ceiling of 2000 \(difficulty normal\)\. Use fewer or weaker enemies\. What fits: one foe of challenge 5 at most, or 2 of challenge \S+ each\./);
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "Tidefather", name: "The Tidefather", cr: 5 }] });
  assert.equal(started.ok, true, started.error);
});

await test("add_enemies says what still fits beside those in the fight", async () => {
  const more = await world.invoke("add_enemies", { enemies: [{ monster: "Thrall", cr: 5 }] });
  assert.equal(more.ok, false);
  assert.match(more.error, /Too deadly: with these reinforcements/);
  assert.match(more.error, /What fits: one more foe of challenge |Nothing more fits beside those already in the fight\./);
  await kit.endFight();
});

finish();
