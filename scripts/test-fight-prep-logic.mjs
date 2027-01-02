// The one text of prep a fight is played by: the rules (issue 1500, "which
// faction is in a fight"; src/lib/dm/fight-prep-logic.ts). The nearest
// source wins: the fight's notes, then its creatures, then the faction or
// culture it names. Pure: no database.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { fightPrep, prepWordsFor, readFightSource, sourceTacticsLine } = await import("../src/lib/dm/fight-prep-logic.ts");
const { COMPANY_TACTICS_MAX, companyTacticsSlot, readCompanyTactics } = await import("../src/lib/worldforge/company.ts");
const { MONSTER_TACTICS_MAX } = await import("../src/lib/dm/tactics-logic.ts");
const { fightSourceRef, normalizeTemplateExtras } = await import("../src/lib/dm/encounter-template-logic.ts");
const { readEntry } = await import("../src/lib/worldforge/model.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const one = (displayName, tactics) => ({ displayName, stats: tactics === undefined ? {} : { tactics } });
const CLAN = { name: "The Reed Clan", tactics: "Hold the ford and let the slingers work." };
const SOURCE_HEAD = "How The Reed Clan fights, from the table's prep (secret: play the enemies by it, and never read it out): ";

test("a faction's text is one line within its cap, and an entry with none keeps no such key", () => {
  assert.equal(readCompanyTactics("  Hold the ford,\n  then  fall back. "), "Hold the ford, then fall back.");
  assert.equal(readCompanyTactics("x".repeat(COMPANY_TACTICS_MAX + 40)).length, COMPANY_TACTICS_MAX);
  assert.equal(readCompanyTactics(7), "");
  assert.deepEqual(companyTacticsSlot("   "), {});
  assert.ok(!("tactics" in readEntry({})));
  assert.equal(readEntry({ tactics: " Hold. " }).tactics, "Hold.");
  assert.equal(COMPANY_TACTICS_MAX, MONSTER_TACTICS_MAX, "it takes a creature's place in the prompt, at a creature's length");
});

test("a prepared fight's plan keeps one pointer, and only to a shelf that keeps a company", () => {
  assert.equal(fightSourceRef("faction:abc-1"), "faction:abc-1");
  assert.equal(fightSourceRef("lore:abc_2"), "lore:abc_2");
  for (const bad of ["npc:abc", "location:abc", "faction:", "goblin", ["faction:abc"], `faction:${"a".repeat(81)}`, null]) {
    assert.equal(fightSourceRef(bad), "", JSON.stringify(bad));
  }
  assert.equal(normalizeTemplateExtras({ source: "faction:abc" }, 3).source, "faction:abc");
  assert.ok(!("source" in normalizeTemplateExtras({ source: "goblin" }, 3)));
  assert.ok(!("source" in normalizeTemplateExtras({}, 3)), "a plan that names nobody is stored as it always was");
});

test("whose fight it is needs a name and a text", () => {
  assert.deepEqual(readFightSource(CLAN), CLAN);
  assert.equal(readFightSource({ name: "The Reed Clan", tactics: " " }), null);
  assert.equal(readFightSource({ name: "", tactics: "Hold." }), null);
  assert.equal(readFightSource("The Reed Clan"), null);
  assert.equal(readFightSource({ name: "A\nB", tactics: "x".repeat(400) }).tactics.length, COMPANY_TACTICS_MAX);
  assert.equal(readFightSource({ name: "A\nB", tactics: "Hold." }).name, "A B");
});

test("the fight's own notes are the nearest: nothing else is read with them", () => {
  const prep = fightPrep("They want the bell.", [one("Ash Hound", "Goes for the smallest.")], CLAN);
  assert.equal(prep.from, "fight");
  assert.match(prep.line, /They want the bell\.$/);
  assert.ok(!prep.line.includes("smallest") && !prep.line.includes("ford"));
});

test("with no notes, what its creatures say is nearer than its faction", () => {
  const prep = fightPrep("", [one("Ash Hound 1", "Goes for the smallest."), one("Goblin")], CLAN);
  assert.equal(prep.from, "creatures");
  assert.match(prep.line, /Ash Hound: Goes for the smallest\.$/);
  assert.ok(!prep.line.includes("ford"));
});

test("with neither, the faction or culture it names says how they fight", () => {
  const prep = fightPrep("", [one("Goblin 1"), one("Goblin 2", " ")], CLAN);
  assert.deepEqual(prep, { from: "source", line: `${SOURCE_HEAD}${CLAN.tactics}` });
  assert.equal(sourceTacticsLine(CLAN), prep.line);
});

test("a fight that names nobody, with nothing said, has no line", () => {
  assert.deepEqual(fightPrep("", [one("Goblin")], null), { from: "none", line: "" });
  assert.deepEqual(fightPrep("", [], null), { from: "none", line: "" });
});

test("the line is never longer than its head, a name and the cap", () => {
  const long = readFightSource({ name: "N".repeat(200), tactics: "t".repeat(400) });
  assert.ok(sourceTacticsLine(long).length <= SOURCE_HEAD.length - "The Reed Clan".length + 80 + COMPANY_TACTICS_MAX);
});

test("the engine reads the words the storyteller was given, and prep for the enemies only for a foe", () => {
  const hound = one("Ash Hound", "Goes for the smallest.");
  const goblin = one("Goblin");
  // Notes: every foe by the notes, an ally by nothing.
  assert.equal(prepWordsFor("Bows first.", [hound, goblin], CLAN, hound, true), "Bows first.");
  assert.equal(prepWordsFor("Bows first.", [hound, goblin], CLAN, hound, false), "");
  // A creature says something: each by its own block, on either side; the
  // faction is not read for the one that says nothing.
  assert.equal(prepWordsFor("", [hound, goblin], CLAN, hound, false), "Goes for the smallest.");
  assert.equal(prepWordsFor("", [hound, goblin], CLAN, goblin, true), "");
  // Nobody standing says anything: the faction's text, for a foe.
  assert.equal(prepWordsFor("", [goblin], CLAN, goblin, true), CLAN.tactics);
  assert.equal(prepWordsFor("", [goblin], CLAN, goblin, false), "");
  assert.equal(prepWordsFor("", [goblin], null, goblin, true), "");
});

console.log(`fight-prep-logic: ${passed} tests passed`);
