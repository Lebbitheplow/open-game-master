// Rally, the rules (issue 1501, step 3; src/lib/dm/rally-logic.ts): who may
// call a broken side back, who rolls when it does, what helps the roll, and
// what the call's result says; and where a person running the table finds
// it. Pure: no database, no dice.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const rally = await import("../src/lib/dm/rally-logic.ts");
const morale = await import("../src/lib/dm/morale-logic.ts");
const turns = await import("../src/lib/dm/enemy-turn-logic.ts");
const { ACTIONS } = await import("../src/lib/dm/action-price.ts");
const { SAVE_WORDS } = await import("../src/lib/roll-words.ts");
const { translate } = await import("../src/lib/messages-logic.ts");
const { adjudication } = await import("../src/lib/dm/invoke-catalog.ts");
const { fieldForHost } = await import("../src/lib/dm/catalog-types.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// A goblin unless told otherwise: standing, its nerve whole, never rallied,
// within hearing.
const one = (id, patch = {}) => ({ id, name: id, cr: 0.25, standing: true, broken: false, rallied: false, hears: true, ...patch });
const broke = (id, patch = {}) => one(id, { broken: true, ...patch });
const boss = (patch = {}) => one("boss", { cr: 1, ...patch });

test("rally is one more value in take_action's action list, and an enemy's to take", () => {
  assert.ok(ACTIONS.includes("rally"), "the one word of the ruling");
  assert.equal(ACTIONS.filter((action) => action === "rally").length, 1);
  assert.ok(turns.isEnemyTakeAction("rally"));
  assert.match(turns.spentOnSentence("Hobgoblin Captain", "rally"), /^Hobgoblin Captain spent its action rallying its side this turn: its action is spent, so it makes no attack with it\./);
});

test("the leader whose nerve held rallies every broken creature that can hear it", () => {
  const plan = rally.rallyPlan([boss(), broke("a"), one("b"), broke("c")], "boss", true);
  assert.deepEqual(plan, { ok: true, rollers: ["a", "c"], unheard: [] });
});

test("the AI is held to the leader: nobody else rallies, and a side with none is not rallied", () => {
  const side = [boss(), one("a"), broke("b")];
  assert.deepEqual(rally.rallyPlan(side, "a", true), { ok: false, why: "not_leader", leader: "boss" });
  // A side of equals looks to nobody (morale-logic.ts leaderOf).
  assert.deepEqual(rally.rallyPlan([one("a"), broke("b"), broke("c")], "a", true), { ok: false, why: "not_leader", leader: null });
  // The leader is down: the next highest does not take over, so nobody rallies.
  const headless = [boss({ standing: false }), one("a", { cr: 0.5 }), broke("b")];
  assert.equal(morale.leaderOf(headless), "boss");
  assert.deepEqual(rally.rallyPlan(headless, "a", true), { ok: false, why: "not_leader", leader: null });
  assert.equal(rally.rallyLeader(headless), null);
});

test("a leader that has itself broken rallies nobody", () => {
  const side = [boss({ broken: true }), broke("a"), one("b")];
  assert.deepEqual(rally.rallyPlan(side, "boss", true), { ok: false, why: "broken", leader: null });
  assert.equal(rally.rallyLeader(side), null, "nor is it named as the one who can");
  assert.equal(rally.rallyLeader([boss(), broke("a")]), "boss");
});

test("a person running the table keeps a free hand over who calls, and no more than that", () => {
  // An officer the engine does not know of, on a side of equals.
  assert.deepEqual(rally.rallyPlan([one("sergeant"), broke("a"), broke("b")], "sergeant", false), { ok: true, rollers: ["a", "b"], unheard: [] });
  // It never rolls for itself.
  assert.deepEqual(rally.rallyPlan([broke("a"), broke("b")], "a", false), { ok: true, rollers: ["b"], unheard: [] });
  // Nobody broken is nobody to rally, whoever asks.
  assert.deepEqual(rally.rallyPlan([one("a"), one("b")], "a", false), { ok: false, why: "nobody_broken", leader: null });
});

test("a creature is rallied once in a fight: one a rally has reached is not asked again", () => {
  const side = [boss(), broke("a", { rallied: true }), broke("b")];
  assert.deepEqual(rally.rallyPlan(side, "boss", true), { ok: true, rollers: ["b"], unheard: [] });
  assert.deepEqual(rally.rallyPlan([boss(), broke("a", { rallied: true }), broke("b", { rallied: true })], "boss", true), { ok: false, why: "rallied_already", leader: "boss" });
  // One that turned back and broke again keeps its mark.
  assert.deepEqual(rally.rallyPlan([boss(), broke("a", { rallied: true })], "boss", false), { ok: false, why: "rallied_already", leader: "boss" });
});

test("one that cannot hear the call is not reached, and keeps its one rally for a later call", () => {
  const side = [boss(), broke("deaf", { hears: false }), broke("b")];
  assert.deepEqual(rally.rallyPlan(side, "boss", true), { ok: true, rollers: ["b"], unheard: ["deaf"] });
  assert.deepEqual(rally.rallyPlan([boss(), broke("deaf", { hears: false })], "boss", true), { ok: false, why: "unheard", leader: "boss" });
});

test("one that has left the map is gone: only those still standing are rallied", () => {
  const side = [boss(), broke("fled", { standing: false }), broke("b")];
  assert.deepEqual(rally.rallyPlan(side, "boss", true), { ok: true, rollers: ["b"], unheard: [] });
  assert.deepEqual(rally.rallyPlan([boss(), broke("fled", { standing: false }), one("b")], "boss", true), { ok: false, why: "nobody_broken", leader: "boss" });
});

test("the roll is the morale save, helped by the leader's Charisma and never hindered by it", () => {
  assert.equal(rally.RALLY_DC, morale.MORALE_DC, "the plain number, not the one for a fallen leader");
  assert.equal(rally.rallyHelp(16), 3);
  assert.equal(rally.rallyHelp(13), 1);
  assert.equal(rally.rallyHelp(10), 0);
  assert.equal(rally.rallyHelp(7), 0, "a dull leader helps nobody, and harms nobody");
  assert.equal(rally.rallyHelp(undefined), 0, "a block with no scores adds nothing");
});

test("every refusal is the game saying no, says why, and says nothing was spent", () => {
  for (const bar of ["broken", "not_leader", "nobody_broken", "rallied_already", "unheard"]) {
    for (const leader of [null, "Hobgoblin Captain"]) {
      const refused = rally.rallyRefusal("Goblin 2", bar, leader);
      assert.equal(refused.refused, "rules", bar);
      assert.match(refused.error, /Goblin 2/, bar);
      assert.ok(refused.error.endsWith("Nothing was spent."), refused.error);
    }
  }
  assert.match(rally.rallyRefusal("Goblin 2", "not_leader", "Hobgoblin Captain").error, /only the leader rallies, and that is Hobgoblin Captain/);
  assert.match(rally.rallyRefusal("Goblin 2", "not_leader", null).error, /the side has none standing whose nerve held/);
  assert.match(rally.rallyRefusal("Goblin 2", "broken", null).error, /is broken itself/);
  assert.match(rally.rallyRefusal("Captain", "rallied_already", "Captain").error, /rallied once in this fight, and none is rallied twice/);
});

test("the report names who turned back with their save, who stayed broken, and that none is asked again", () => {
  const said = rally.rallyReport("Hobgoblin Captain", 1, [{ name: "Goblin 1", total: 14, back: true }, { name: "Goblin 2", total: 6, back: false }, { name: "Goblin 3", total: 10, back: true }], ["Goblin 4"]);
  assert.equal(
    said,
    "Rally, DC 10, +1 for Hobgoblin Captain's Charisma. Goblin 1 (WIS save 14) and Goblin 3 (WIS save 10) turn back and fight on. Goblin 2 (WIS save 6) stays broken. None of them is rallied again in this fight. Goblin 4 did not hear it.",
  );
  assert.equal(rally.rallyReport("Ogre", 0, [{ name: "Goblin 1", total: 12, back: true }]), "Rally, DC 10. Goblin 1 (WIS save 12) turns back and fights on. It is not rallied again in this fight.");
  assert.equal(rally.rallyReport("Ogre", 0, [{ name: "Goblin 1", total: null, back: false }]), "Rally, DC 10. Goblin 1 (WIS save failed) stays broken. It is not rallied again in this fight.");
});

test("the table's line for a rally the engine played says who called and how it went, with no numbers", () => {
  assert.equal(
    rally.rallyLine("Hobgoblin Captain", [{ name: "Goblin 1", total: null, back: true }, { name: "Goblin 2", total: null, back: false }, { name: "Goblin 3", total: null, back: true }]),
    "Hobgoblin Captain rallies its side. Goblin 1 and Goblin 3 turn back to fight. Goblin 2 keeps running.",
  );
  assert.equal(rally.rallyLine("Ogre", [{ name: "Goblin 1", total: null, back: false }]), "Ogre rallies its side. Goblin 1 keeps running.");
  // A leader the party has not found is not named to them (issue 1501, step 5).
  assert.equal(rally.rallyLine(null, [{ name: "Goblin 1", total: null, back: true }]), "A voice among the enemy calls its side back. Goblin 1 turns back to fight.");
});

test("the morale report names the leader who can rally, and only when someone broke and it held", () => {
  const rolled = [{ name: "Goblin 1", total: 2, broke: true }, { name: "Goblin 2", total: 19, broke: false }];
  const told = morale.moraleReport({ cause: "half", dc: 10 }, rolled, false, "Hobgoblin Captain");
  assert.ok(told.endsWith("Hobgoblin Captain can rally it with its action (take_action rally)."), told);
  assert.ok(!morale.moraleReport({ cause: "half", dc: 10 }, rolled, false).includes("rally"), "no leader, no word of it");
  assert.ok(!morale.moraleReport({ cause: "half", dc: 10 }, [{ name: "Goblin 2", total: 19, broke: false }], false, "Hobgoblin Captain").includes("rally"), "nobody broke, nobody to rally");
  const both = morale.moraleReport({ cause: "half", dc: 10 }, [...rolled, { name: "Goblin 3", total: 4, broke: true }], false, "Hobgoblin Captain");
  assert.ok(both.endsWith("Hobgoblin Captain can rally them with its action (take_action rally)."), both);
});

test("the rally's save has its own sentence, in every language the table reads", () => {
  assert.equal(SAVE_WORDS.rally, "finding its nerve again ({ability} save)");
  for (const locale of ["fr", "de", "es", "ru", "tr", "zh"]) {
    const said = translate(locale, SAVE_WORDS.rally, { ability: "WIS" });
    assert.notEqual(said, SAVE_WORDS.rally.replace("{ability}", "WIS"), locale);
    assert.ok(said.includes("WIS"), `${locale}: ${said}`);
    assert.notEqual(said, translate(locale, SAVE_WORDS.morale, { ability: "WIS" }), `${locale}: the rally reads apart from the save that broke it`);
  }
});

// What the engine can do, the person running the table can reach: the
// console's Action list has the rally, and a host from before it, which
// would refuse the value, is offered none (src/lib/capabilities.ts).
test("the console's take_action offers Rally on a host that has it, and an older host is offered none", () => {
  const action = adjudication("take_action").fields.find((field) => field.name === "action");
  const values = (offers) => fieldForHost(action, offers).options.map((option) => option.value);
  assert.ok(values(() => true).includes("rally"));
  assert.ok(!values(() => false).includes("rally"));
  assert.ok(values((flag) => flag !== "enemyRally").includes("wake"), "its flag is its own");
  assert.ok(!values((flag) => flag !== "enemyRally").includes("rally"));
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(read("src/lib/capabilities.ts"), /^\s*enemyRally: true,$/m);
  assert.match(read("src/lib/use-capabilities.ts"), /features\?: \{[^}]*enemyRally\?: boolean/);
});

console.log(`test-rally-logic: ${passed} passed`);
