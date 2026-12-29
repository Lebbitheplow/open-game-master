// 5e social-interaction math: attitude-driven check DCs, one-step attitude
// shifts on a decisive result, and the first-meeting reaction table.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const {
  ATTITUDE_ORDER,
  socialCheckDc,
  shiftAttitude,
  resolveSocialCheck,
  reactionAttitude,
  approachSkill,
} = await import("../src/lib/dm/social.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("check DC falls as attitude warms", () => {
  assert.equal(socialCheckDc("hostile"), 20);
  assert.equal(socialCheckDc("indifferent"), 15);
  assert.equal(socialCheckDc("friendly"), 10);
});

test("attitude shifts one step and clamps at the ends", () => {
  assert.equal(shiftAttitude("hostile", "up"), "indifferent");
  assert.equal(shiftAttitude("indifferent", "up"), "friendly");
  assert.equal(shiftAttitude("friendly", "up"), "friendly"); // clamps
  assert.equal(shiftAttitude("hostile", "down"), "hostile"); // clamps
  assert.deepEqual([...ATTITUDE_ORDER], ["hostile", "indifferent", "friendly"]);
});

test("beating the DC by 5 warms; missing by 5 sours a friend; the middle holds", () => {
  // Indifferent DC 15.
  const strong = resolveSocialCheck(20, "indifferent");
  assert.equal(strong.success, true);
  assert.equal(strong.shifted, true);
  assert.equal(strong.direction, "up");
  assert.equal(strong.attitude, "friendly");

  const cooled = resolveSocialCheck(3, "friendly");
  assert.deepEqual([cooled.success, cooled.direction, cooled.attitude], [false, "down", "indifferent"]);

  const middling = resolveSocialCheck(16, "indifferent");
  assert.equal(middling.success, true);
  assert.equal(middling.shifted, false);
  assert.equal(middling.attitude, "indifferent");
  assert.equal(middling.warmed, true, "a plain win is felt by the one who made it");
});

// Arc run 2026-12-28, #19: one failed Persuasion made an indifferent ally
// hostile, and somebody hostile talked round at 21 and 23 stayed hostile.
test("no refusal makes an enemy, and a won check lifts somebody hostile", () => {
  for (const approach of ["persuasion", "deception", "intimidation"]) {
    for (const total of [1, 5, 10, 14]) {
      const refused = resolveSocialCheck(total, "indifferent", approach);
      assert.deepEqual([refused.success, refused.attitude, refused.shifted], [false, "indifferent", false], `${approach} ${total}`);
      assert.equal(refused.soured, total <= 10, `${approach} ${total}`);
    }
  }
  for (const total of [20, 21, 23, 30]) {
    const won = resolveSocialCheck(total, "hostile");
    assert.deepEqual([won.success, won.attitude, won.direction], [true, "indifferent", "up"], String(total));
  }
  assert.equal(resolveSocialCheck(19, "hostile").attitude, "hostile");
  assert.equal(resolveSocialCheck(25, "hostile", "intimidation").attitude, "hostile", "a threat warms nobody");
});

// Arc run 2026-12-26, F25: a hero put both fists on an alderman's table,
// rolled 20 against DC 15, and the alderman became "friendly".
test("a threat that works makes them comply and never warms them; a decisive one is resented, and a decisive miss costs the one who made it", () => {
  const cowed = resolveSocialCheck(20, "indifferent", "intimidation");
  assert.equal(cowed.success, true);
  assert.equal(cowed.complies, true);
  assert.equal(cowed.resented, true);
  assert.equal(cowed.shifted, false);
  assert.equal(cowed.direction, null);
  assert.equal(cowed.attitude, "indifferent");

  const barely = resolveSocialCheck(15, "indifferent", "intimidation");
  assert.deepEqual([barely.complies, barely.resented, barely.attitude], [true, false, "indifferent"]);

  const called = resolveSocialCheck(9, "indifferent", "intimidation");
  assert.deepEqual([called.success, called.complies, called.soured, called.attitude], [false, false, true, "indifferent"]);

  // Words still warm, and only a threat complies.
  for (const approach of ["persuasion", "deception"]) {
    const won = resolveSocialCheck(20, "indifferent", approach);
    assert.deepEqual([won.direction, won.attitude, won.complies, won.resented], ["up", "friendly", false, false], approach);
  }
});

test("a decisive result at an end does not report a phantom shift", () => {
  const alreadyFriendly = resolveSocialCheck(30, "friendly");
  assert.equal(alreadyFriendly.shifted, false);
  assert.equal(alreadyFriendly.attitude, "friendly");
});

test("reaction roll bands map 2d6 to a starting attitude", () => {
  assert.equal(reactionAttitude(2), "hostile");
  assert.equal(reactionAttitude(5), "hostile");
  assert.equal(reactionAttitude(6), "indifferent");
  assert.equal(reactionAttitude(8), "indifferent");
  assert.equal(reactionAttitude(9), "friendly");
  assert.equal(reactionAttitude(12), "friendly");
});

test("approach maps to the right social skill", () => {
  assert.equal(approachSkill("persuade"), "persuasion");
  assert.equal(approachSkill("deceive"), "deception");
  assert.equal(approachSkill("intimidate"), "intimidation");
  assert.equal(approachSkill("threaten"), "intimidation");
  assert.equal(approachSkill("dance"), null);
});

console.log(`test-social: ${passed} suites passed.`);
