// How a creature fights, in its author's words: the rules (issue 1500;
// src/lib/dm/tactics-logic.ts). What is kept of the text, and the one line
// the storyteller reads of the creatures in a fight. Pure: no database.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { MONSTER_TACTICS_MAX, creatureTactics, tacticsLine } = await import("../src/lib/dm/tactics-logic.ts");
const { TEMPLATE_NOTES_MAX } = await import("../src/lib/dm/encounter-template-logic.ts");
const { checkMonsterDraft, draftFromCr, draftFromData, draftToData } = await import("../src/lib/bestiary/monster-draft.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const one = (displayName, tactics) => ({ displayName, stats: tactics === undefined ? {} : { tactics } });
const HEAD = "How these creatures fight, from the table's prep (secret: play them by it, and never read it out): ";

test("the text is kept as one line, held to the cap", () => {
  assert.equal(creatureTactics("  Shoots from cover.\n\nRuns when cornered.  "), "Shoots from cover. Runs when cornered.");
  assert.equal(creatureTactics("x".repeat(MONSTER_TACTICS_MAX + 50)).length, MONSTER_TACTICS_MAX);
  for (const nothing of ["", "   ", null, undefined, 7, {}]) {
    assert.equal(creatureTactics(nothing), "", String(nothing));
  }
});

test("creatures that say nothing make no line", () => {
  assert.equal(tacticsLine([]), "");
  assert.equal(tacticsLine([one("Goblin 1"), one("Goblin 2", "  ")]), "");
});

test("each kind is said once, under its name without a copy's number", () => {
  const line = tacticsLine([one("Ash Hound 1", "Goes for the smallest."), one("Ash Hound 2", "Goes for the smallest."), one("Goblin")]);
  assert.equal(line, `${HEAD}Ash Hound: Goes for the smallest.`);
});

test("several kinds are said in the order they stand in the fight", () => {
  const line = tacticsLine([one("Keeper", "Stays by the altar."), one("Ash Hound 1", "Goes for the smallest."), one("Keeper 2", "Stays by the altar.")]);
  assert.equal(line, `${HEAD}Keeper: Stays by the altar. | Ash Hound: Goes for the smallest.`);
});

test("it says whose words these are and that the table must not hear them", () => {
  const line = tacticsLine([one("Keeper", "Stays by the altar.")]);
  assert.match(line, /the table's prep/);
  assert.match(line, /secret/);
  assert.match(line, /never read it out/);
});

test("three kinds at the cap, with names of twenty letters, fit whole, and the line never passes a fight's notes", () => {
  const full = (letter) => `${letter.repeat(MONSTER_TACTICS_MAX - 1)}.`;
  const three = tacticsLine(["a", "b", "c"].map((letter) => one(`Kind ${letter.repeat(15)}`, full(letter))));
  assert.ok(!three.endsWith("..."), "nothing was cut");
  const many = tacticsLine(["A", "B", "C", "D", "E", "F", "G", "H"].map((name) => one(name, full(name.toLowerCase()))));
  assert.ok(many.length <= HEAD.length + TEMPLATE_NOTES_MAX + 3, `${many.length} characters`);
  assert.ok(many.endsWith("..."), "and it shows it was cut");
});

test("a monster's block keeps what its author wrote, and drops an empty one", () => {
  const base = draftFromCr("Ash Hound", 1);
  const kept = checkMonsterDraft({ name: base.name, ...base.stats, tactics: "  Goes for\nthe smallest.  " });
  assert.equal(kept.draft.stats.tactics, "Goes for the smallest.");
  const long = checkMonsterDraft({ name: base.name, ...base.stats, tactics: "y".repeat(900) });
  assert.equal(long.draft.stats.tactics.length, MONSTER_TACTICS_MAX);
  for (const nothing of ["", "   ", 12, null]) {
    const none = checkMonsterDraft({ name: base.name, ...base.stats, tactics: nothing });
    assert.ok(!("tactics" in none.draft.stats), String(nothing));
  }
  assert.ok(!("tactics" in checkMonsterDraft({ name: base.name, ...base.stats }).draft.stats), "a monster from before the field has none");
});

test("it is stored with the block and read back with it", () => {
  const base = draftFromCr("Ash Hound", 1);
  const draft = { ...base, stats: { ...base.stats, tactics: "Goes for the smallest." } };
  const back = draftFromData(draft.name, JSON.parse(JSON.stringify(draftToData(draft, "A hound of cinders."))));
  assert.equal(back.stats.tactics, "Goes for the smallest.");
});

console.log(`tactics-logic: ${passed} tests passed`);
