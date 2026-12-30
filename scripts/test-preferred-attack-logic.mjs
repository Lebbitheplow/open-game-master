// Preferred weapons, the rule (issue 1500, step 3): which of its attacks a
// creature reaches for when none is named, read from the names its prepared
// fight's notes give. scripts/test-enforce-preferred-attack.mjs holds the
// same rule in a real fight.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { attacksNamed, preferredAttack } = await import("../src/lib/dm/preferred-attack-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const scimitar = { name: "Scimitar", melee: true };
const shortbow = { name: "Shortbow", melee: false };
const javelin = { name: "Javelin", melee: true };
const spear = { name: "Spear", melee: true };
const goblin = [scimitar, shortbow];
const names = (list) => list.map((attack) => attack.name);
// Every attack lands and nobody stands beside it, unless a test says so.
const board = (more = {}) => ({ lands: () => true, rangedOnly: (attack) => !attack.melee, beside: false, ...more });

test("the attacks a note names, in the order it names them", () => {
  assert.deepEqual(names(attacksNamed("Shortbow first, then the scimitar.", goblin)), ["Shortbow", "Scimitar"]);
  assert.deepEqual(names(attacksNamed("The scimitar; the shortbow only at the last.", goblin)), ["Scimitar", "Shortbow"]);
  assert.deepEqual(names(attacksNamed("Javelins until they close, then the spear.", [spear, javelin])), ["Javelin", "Spear"]);
});

test("a name is read whole, in the singular or the plural, whatever its case or accents", () => {
  assert.deepEqual(names(attacksNamed("They loose their SHORTBOWS from the treeline.", goblin)), ["Shortbow"]);
  assert.deepEqual(names(attacksNamed("Ils tirent à l'épée courte.", [{ name: "Épée courte" }, { name: "Arc" }])), ["Épée courte"]);
  // Never the attack whose name holds the word, nor a word that holds the name.
  assert.deepEqual(attacksNamed("Crossbows from the wall.", [{ name: "Mace" }, { name: "Heavy Crossbow" }]), []);
  assert.deepEqual(attacksNamed("The bowmen hold the bridge.", [{ name: "Club" }, { name: "Bow" }]), []);
});

test("a tag a block prints in brackets is no part of the name an author writes", () => {
  const breath = { name: "Fire Breath (Recharge 5-6)" };
  assert.deepEqual(attacksNamed("It opens with its fire breath.", [{ name: "Bite" }, breath]), [breath]);
});

test("a magic weapon's bonus is no part of the name an author writes", () => {
  const placed = { name: "Longsword +1" };
  const printed = { name: "+1 Shortbow" };
  assert.deepEqual(names(attacksNamed("Shortbows from the wall, then the longsword.", [placed, printed])), ["+1 Shortbow", "Longsword +1"]);
  assert.equal(preferredAttack("Longsword to the end.", [printed, placed], { lands: () => true, rangedOnly: () => false, beside: false }), placed);
});

test("two names found at one place keep the longer, and the block's order settles a tie", () => {
  const thrown = { name: "Dagger Throw" };
  const dagger = { name: "Dagger" };
  assert.deepEqual(names(attacksNamed("A dagger throw to open.", [dagger, thrown])), ["Dagger Throw", "Dagger"]);
  const [first, second] = [{ name: "Bite (Bat Form)" }, { name: "Bite (Vampire Form)" }];
  assert.deepEqual(attacksNamed("It will bite.", [first, second]), [first, second]);
});

test("a note that names none of its attacks, an empty note and a block of one attack prefer nothing", () => {
  assert.equal(preferredAttack("They want the toll, not a fight.", goblin, board()), null);
  assert.equal(preferredAttack("", goblin, board()), null);
  assert.equal(preferredAttack("   ", goblin, board()), null);
  assert.equal(preferredAttack("The club.", [{ name: "Club", melee: true }], board()), null);
});

test("it reaches for the first attack the note names", () => {
  assert.equal(preferredAttack("Shortbows from the treeline; never close with armoured foes.", goblin, board()), shortbow);
  assert.equal(preferredAttack("Scimitars out, they rush the nearest.", [shortbow, scimitar], board()), scimitar);
});

test("an attack that cannot land this turn is passed over for the next the note names", () => {
  const lands = (attack) => attack !== scimitar;
  assert.equal(preferredAttack("The scimitar, or the shortbow from afar.", goblin, board({ lands })), shortbow);
  // None named that lands: the server's pick is what it always was.
  assert.equal(preferredAttack("The scimitar.", goblin, board({ lands })), null);
});

test("a bow is put down while the target stands beside it, and taken up again when it does not", () => {
  const note = "Shortbows until they close, then the scimitar.";
  assert.equal(preferredAttack(note, goblin, board()), shortbow);
  assert.equal(preferredAttack(note, goblin, board({ beside: true })), scimitar);
  // A note that names only the bow leaves the pick to the server there.
  assert.equal(preferredAttack("Shortbows.", goblin, board({ beside: true })), null);
});

test("a javelin is a blow in the hand: it is not put down when they close", () => {
  assert.equal(preferredAttack("Javelins, then the spear.", [spear, javelin], board({ beside: true })), javelin);
});

console.log(`preferred-attack-logic: ${passed} tests passed`);
