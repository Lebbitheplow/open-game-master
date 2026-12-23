// Morale, the rules (issue 1501, step 1; src/lib/dm/morale-logic.ts): what
// tests a side's nerve, who rolls, how hard the save is, and who never
// breaks. Pure: no database, no dice.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const morale = await import("../src/lib/dm/morale-logic.ts");
const { likelyIntent } = await import("../src/lib/dm/intent.ts");
const { intentSentence } = await import("../src/lib/battlemap/intent.ts");
const { translate } = await import("../src/lib/messages-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// A goblin unless told otherwise: standing, whole, its nerve its own.
const one = (id, patch = {}) => ({ id, name: id, cr: 0.25, currentHp: 7, maxHp: 7, standing: true, broken: false, kind: "humanoid", intelligence: 10, ...patch });
const down = (id, patch = {}) => one(id, { standing: false, currentHp: 0, ...patch });
const fell = (id, hpBefore = 7) => ({ id, hpBefore, stoodBefore: true });

test("the leader is the one creature above every other's challenge rating, fallen or not", () => {
  assert.equal(morale.leaderOf([one("boss", { cr: 1 }), one("a"), one("b")]), "boss");
  assert.equal(morale.leaderOf([down("boss", { cr: 1 }), one("a"), one("b")]), "boss", "a fallen leader is still the one that led");
  assert.equal(morale.leaderOf([one("a"), one("b"), one("c")]), null, "a side of equals looks to nobody");
  assert.equal(morale.leaderOf([one("x", { cr: 2 }), one("y", { cr: 2 }), one("a")]), null, "two at the top lead nobody");
  assert.equal(morale.leaderOf([one("alone", { cr: 5 })]), null, "a creature alone leads nobody");
});

test("the leader falling tests every survivor against the harder save", () => {
  const test = morale.moraleTest([down("boss", { cr: 1 }), one("a"), one("b"), one("c")], [fell("boss")]);
  assert.deepEqual(test, { cause: "leader", dc: morale.MORALE_DC_LEADER_FELL, rollers: ["a", "b", "c"] });
  assert.ok(morale.MORALE_DC_LEADER_FELL > morale.MORALE_DC, "harder when the leader has just fallen");
});

test("the fall that takes the fallen to half the side tests the rest, once", () => {
  const four = (fallen) => ["a", "b", "c", "d"].map((id) => (fallen.includes(id) ? down(id) : one(id)));
  assert.equal(morale.moraleTest(four(["a"]), [fell("a")]), null, "one of four is not half");
  assert.deepEqual(morale.moraleTest(four(["a", "b"]), [fell("b")]), { cause: "half", dc: morale.MORALE_DC, rollers: ["c", "d"] });
  assert.equal(morale.moraleTest(four(["a", "b", "c"]), [fell("c")]), null, "the third fall crosses nothing: they were tested at the second");
  // Three: the second fall is the one that makes half.
  const three = (fallen) => ["a", "b", "c"].map((id) => (fallen.includes(id) ? down(id) : one(id)));
  assert.equal(morale.moraleTest(three(["a"]), [fell("a")]), null);
  assert.equal(morale.moraleTest(three(["a", "b"]), [fell("b")])?.cause, "half");
  // The one who fled counts among the fallen: the side is as thin for it.
  assert.equal(morale.moraleTest([down("a"), down("b"), one("c"), one("d")], [fell("b")])?.cause, "half");
});

test("an area's falls are one moment: they test the side once, and nobody the same blast put down", () => {
  const four = (fallen) => ["a", "b", "c", "d"].map((id) => (fallen.includes(id) ? down(id) : one(id)));
  const caught = ["a", "b", "c", "d"].map((id) => fell(id));
  assert.deepEqual(morale.moraleTest(four(["a", "b", "c"]), caught), { cause: "half", dc: morale.MORALE_DC, rollers: ["d"] });
  assert.equal(morale.moraleTest(four(["a"]), caught), null, "one of four is not half, however many it hurt");
  assert.equal(morale.moraleTest([down("boss", { cr: 1 }), down("a"), one("b"), one("c")], [fell("a"), fell("boss")])?.cause, "leader");
});

test("a blow that drops nobody tests a side of several not at all", () => {
  assert.equal(morale.moraleTest([one("a", { currentHp: 1 }), one("b")], [{ id: "a", hpBefore: 7, stoodBefore: true }]), null);
});

test("the last one standing is tested as it crosses a quarter of its own hit points, and only then", () => {
  const ogre = (hp) => [one("ogre", { cr: 2, maxHp: 60, currentHp: hp })];
  assert.equal(morale.moraleTest(ogre(16), [{ id: "ogre", hpBefore: 40, stoodBefore: true }]), null, "16 of 60 is over a quarter");
  assert.deepEqual(morale.moraleTest(ogre(15), [{ id: "ogre", hpBefore: 40, stoodBefore: true }]), { cause: "lone", dc: morale.MORALE_DC, rollers: ["ogre"] });
  assert.equal(morale.moraleTest(ogre(5), [{ id: "ogre", hpBefore: 15, stoodBefore: true }]), null, "already under the line: it was tested when it crossed");
  // The last of a group is alone too: its own line, off its own maximum.
  const last = [down("a"), down("b"), one("c", { maxHp: 12, currentHp: 3 })];
  assert.equal(morale.moraleTest(last, [{ id: "c", hpBefore: 9, stoodBefore: true }])?.cause, "lone");
  // Not while a friend still stands.
  assert.equal(morale.moraleTest([one("a"), one("c", { maxHp: 12, currentHp: 3 })], [{ id: "c", hpBefore: 9, stoodBefore: true }]), null);
});

test("nobody rolls twice, asleep, or against their kind", () => {
  const side = [down("boss", { cr: 1 }), one("ran", { broken: true }), one("sleeper", { asleep: true }), one("held")];
  assert.deepEqual(morale.moraleTest(side, [fell("boss")])?.rollers, ["held"]);
  // With nobody left who could break, nothing is tested.
  assert.equal(morale.moraleTest([down("boss", { cr: 1 }), one("ran", { broken: true }), one("bones", { kind: "undead", intelligence: 6 })], [fell("boss")]), null);
  // The fight's last creature falling tests nobody.
  assert.equal(morale.moraleTest([down("a"), down("b")], [fell("b")]), null);
});

test("who never breaks comes from the creature's kind", () => {
  assert.equal(morale.neverBreaks({ kind: "construct", intelligence: 1 }), true);
  assert.equal(morale.neverBreaks({ kind: "construct", intelligence: 14 }), true, "a thinking construct is a construct");
  assert.equal(morale.neverBreaks({ kind: "undead", intelligence: 3 }), true, "a zombie");
  assert.equal(morale.neverBreaks({ kind: "undead", intelligence: 6 }), true, "a skeleton");
  assert.equal(morale.neverBreaks({ kind: "undead", intelligence: 7 }), false, "a ghoul has wits enough to run");
  assert.equal(morale.neverBreaks({ kind: "undead", intelligence: null }), false, "an undead whose block keeps no scores is not assumed mindless");
  assert.equal(morale.neverBreaks({ kind: "fiend", intelligence: 12, fearless: true }), true, "what cannot be frightened does not break");
  assert.equal(morale.neverBreaks({ kind: "humanoid", intelligence: 10 }), false);
  assert.equal(morale.neverBreaks({ kind: "beast", intelligence: 2 }), false, "an animal runs");
});

test("a side is broken once every one still standing has broken", () => {
  assert.equal(morale.sideBroken([down("a"), one("b", { broken: true }), one("c", { broken: true })]), true);
  assert.equal(morale.sideBroken([down("a"), one("b", { broken: true }), one("c")]), false);
  assert.equal(morale.sideBroken([down("a"), down("b")]), false, "nobody standing is a fight already over, not a rout");
});

test("the report names who broke with their save, who held, and what a broken creature does", () => {
  const said = morale.moraleReport({ cause: "leader", dc: 15 }, [{ name: "Goblin 1", total: 2, broke: true }, { name: "Goblin 2", total: 19, broke: false }, { name: "Goblin 3", total: null, broke: true }], false);
  assert.match(said, /^Morale, DC 15: their leader is down\./);
  assert.match(said, /Goblin 1 \(WIS save 2\) and Goblin 3 \(WIS save failed\) break: broken, they make no attack and run/);
  assert.match(said, /Goblin 2 \(WIS save 19\) holds and fights on\./);
  assert.ok(!said.includes(morale.ALL_BROKEN_LINE));
  const rout = morale.moraleReport({ cause: "lone", dc: 10 }, [{ name: "Ogre", total: 4, broke: true }], true);
  assert.match(rout, /Ogre \(WIS save 4\) breaks: broken, it makes no attack and runs/);
  assert.ok(rout.endsWith(morale.ALL_BROKEN_LINE));
  assert.match(morale.ALL_BROKEN_LINE, /end_encounter/);
});

// The board's likely intent (src/lib/dm/intent.ts): a broken creature's is
// to get away, with no mark, and the board says so in the reader's language.
test("a broken creature's likely intent is to flee, said in the reader's language", () => {
  const goblin = { stats: { attacks: [{ name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing" }], speed: "30 ft." }, conditions: [] };
  const heroes = [{ id: "pc-token", x: 3, y: 3 }];
  const fights = likelyIntent(goblin, { id: "goblin-token", x: 2, y: 3 }, heroes);
  assert.equal(fights.verb, "Scimitar");
  const flees = likelyIntent({ ...goblin, broken: true }, { id: "goblin-token", x: 2, y: 3 }, heroes);
  assert.deepEqual(flees, { actorTokenId: "goblin-token", verb: "Flee", verbKind: "move", targetTokenId: null, source: "likely" });
  assert.equal(intentSentence(flees, "Goblin 2"), "Goblin 2 will likely Flee");
  const fr = (key, vars) => translate("fr", key, vars);
  assert.equal(intentSentence(flees, "Goblin 2", null, fr), translate("fr", "{name} will likely {move}", { name: "Goblin 2", move: translate("fr", "Flee") }));
  assert.notEqual(translate("fr", "Flee"), "Flee");
  // A move the GM declared keeps the GM's own words.
  assert.equal(intentSentence({ ...flees, source: "declared", verb: "Fall back to the gate" }, "Goblin 2", null, fr), translate("fr", "{name} plans to {move}", { name: "Goblin 2", move: "Fall back to the gate" }));
});

console.log(`test-morale-logic: ${passed} passed`);
