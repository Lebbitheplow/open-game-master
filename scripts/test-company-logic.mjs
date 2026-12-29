// A faction's usual company: the rules (issue 1500, part 2;
// src/lib/worldforge/company.ts and src/lib/workshop/company-logic.ts). What
// is kept of the list, the job a stat block gives a creature, and the roster
// a company fields against a party. Pure: no database.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { COMPANY_MAX, readCompany, companySlot, companyOf, movedCompany, keepsCompany } = await import("../src/lib/worldforge/company.ts");
const { readEntry } = await import("../src/lib/worldforge/model.ts");
const { jobFromStats, fillFromCompany, SIZE_COUNTS } = await import("../src/lib/workshop/company-logic.ts");
const { FIT_MAX } = await import("../src/lib/workshop/fit-fight-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

test("a row keeps its creature, a job only when one was given, and a size", () => {
  assert.deepEqual(readCompany([{ ref: "goblin", job: "ranged", size: "many" }, { ref: "homebrew:abc-1", size: "one" }]), [
    { ref: "goblin", job: "ranged", size: "many" },
    { ref: "homebrew:abc-1", size: "one" },
  ]);
  // A job that is not one is no job: the stat block decides. A size that is
  // not one is the middle one.
  assert.deepEqual(readCompany([{ ref: "goblin", job: "archer", size: "lots" }]), [{ ref: "goblin", size: "few" }]);
});

test("what is not a row is dropped, a creature is listed once, and the list stops at its cap", () => {
  for (const nothing of [undefined, null, "", 7, {}, "goblin"]) {
    assert.deepEqual(readCompany(nothing), [], String(nothing));
  }
  assert.deepEqual(readCompany([null, {}, { ref: "" }, { ref: "<script>" }, { ref: "Goblin King" }, { ref: "homebrew:@item:Sword" }, { ref: "goblin" }, { ref: "goblin", job: "leader" }]), [{ ref: "goblin", size: "few" }]);
  const many = Array.from({ length: 20 }, (_, at) => ({ ref: `creature-${at}` }));
  assert.equal(readCompany(many).length, COMPANY_MAX);
});

test("an entry with no company has no such key, so it reads and hashes as before", () => {
  assert.deepEqual(companySlot([]), {});
  assert.deepEqual(companySlot("nonsense"), {});
  assert.ok(!("company" in readEntry({})), "an empty entry gained a company");
  assert.ok(!("company" in readEntry({ company: [] })));
  assert.deepEqual(readEntry({ company: [{ ref: "goblin" }] }).company, [{ ref: "goblin", size: "few" }]);
  assert.deepEqual(companyOf(undefined), []);
  assert.deepEqual(companyOf(readEntry({})), []);
});

test("a company moves with its creatures, and a row whose creature did not come is left behind", () => {
  const entry = { company: [{ ref: "homebrew:a", job: "leader", size: "one" }, { ref: "goblin", size: "many" }, { ref: "homebrew:b", size: "few" }] };
  const moved = movedCompany(entry, (ref) => (ref === "homebrew:a" ? "homebrew:z" : ref === "homebrew:b" ? null : ref));
  assert.deepEqual(moved, [{ ref: "homebrew:z", job: "leader", size: "one" }, { ref: "goblin", size: "many" }]);
  assert.equal(movedCompany(entry, () => null), undefined);
  assert.equal(movedCompany({}, (ref) => ref), undefined);
});

test("a faction and a culture keep one; a god and every other entry do not", () => {
  assert.equal(keepsCompany("faction", {}), true);
  assert.equal(keepsCompany("faction", { deity: true }), false);
  assert.equal(keepsCompany("lore", { category: "culture" }), true);
  assert.equal(keepsCompany("lore", { category: "history" }), false);
  assert.equal(keepsCompany("npc", {}), false);
  assert.equal(keepsCompany("location", { category: "culture" }), false);
});

const melee = (name = "Longsword") => ({ name, toHit: 3, damage: "1d8+1", type: "slashing", mode: "melee", reach: 5 });
const bow = { name: "Longbow", toHit: 3, damage: "1d8+1", type: "piercing", mode: "ranged", range: { normal: 150, long: 600 } };
const javelin = { name: "Javelin", toHit: 3, damage: "1d6+1", type: "piercing", mode: "both", reach: 5, range: { normal: 30, long: 120 } };
const block = (over) => ({ ac: 13, speed: "30 ft.", attacks: [melee()], ...over });

test("a stat block gives a creature its job", () => {
  assert.equal(jobFromStats(block({ ac: 18, attacks: [melee(), bow] })), "line", "a heavily armoured soldier with a bow on its back");
  assert.equal(jobFromStats(block({ attacks: [melee("Scimitar"), bow] })), "ranged");
  assert.equal(jobFromStats(block({ attacks: [melee(), javelin] })), "line", "a thrown weapon made its bearer an archer");
  assert.equal(jobFromStats(block({ attacks: [melee(), { ...bow, bonusAction: true }] })), "line", "a bonus action's shot is not what it fights with");
  assert.equal(jobFromStats(block({ speed: "40 ft." })), "skirmisher");
  assert.equal(jobFromStats(block({ ac: 16, speed: "50 ft." })), "line", "armour that heavy holds a line however fast it is");
  assert.equal(jobFromStats(block({})), "line");
});

test("a creature that casts is a caster whatever else it carries", () => {
  assert.equal(jobFromStats(block({ ac: 18, attacks: [bow], spells: ["Fire Bolt"] })), "caster");
  assert.equal(jobFromStats(block({ spellcasting: { slots: [], spells: [{ name: "Shield", level: 1 }] } })), "caster");
  assert.equal(jobFromStats(block({ spells: [], spellcasting: { slots: [], spells: [] } })), "line", "an empty spell list made a caster");
});

test("a block written by hand, with no mode on its attacks, is read by the attack's name", () => {
  assert.equal(jobFromStats(block({ attacks: [{ name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing" }] })), "ranged");
});

// Four heroes of level 3: a medium fight is 600 to 899 adjusted XP (SRD 5.1).
const party = [3, 3, 3, 3];
const goblins = { monster: "goblin", cr: 0.25, job: "skirmisher", size: "many" };
const hobgoblins = { monster: "hobgoblin", cr: 0.5, job: "line", size: "few" };
const captain = { monster: "hobgoblin captain", cr: 3, job: "leader", size: "one" };

test("a company that fits as listed is fielded as listed", () => {
  const fill = fillFromCompany([goblins, hobgoblins], party, "medium");
  assert.deepEqual(fill.rows, [{ monster: "goblin", count: SIZE_COUNTS.many }, { monster: "hobgoblin", count: SIZE_COUNTS.few }]);
  assert.equal(fill.plan.fits, true);
  assert.deepEqual(fill.left, []);
  assert.equal(fill.leaderSlot, null);
});

test("the mix is kept as the fight is sized: more for a stronger party, never more than a fight holds", () => {
  const strong = fillFromCompany([goblins, hobgoblins], [5, 5, 5, 5, 5], "medium");
  const count = (fill) => fill.rows.reduce((sum, row) => sum + row.count, 0);
  assert.ok(count(strong) >= SIZE_COUNTS.many + SIZE_COUNTS.few, "a stronger party met fewer of them");
  assert.ok(count(strong) <= FIT_MAX);
  assert.ok(strong.rows[0].count >= strong.rows[1].count, "the many became fewer than the few");
});

test("rows are left at home from the end of the list when the whole company is too much", () => {
  const fill = fillFromCompany([goblins, hobgoblins, captain], party, "medium");
  assert.equal(fill.plan.fits, true);
  assert.deepEqual(fill.rows.map((row) => row.monster), ["goblin", "hobgoblin"]);
  assert.deepEqual(fill.left, ["hobgoblin captain"]);
  assert.equal(fill.leaderSlot, null, "a leader left at home leads the fight");
});

test("the one is one, and the leader is named by its place in the roster", () => {
  const led = fillFromCompany([captain, goblins], party, "medium");
  assert.deepEqual(led.rows, [{ monster: "hobgoblin captain", count: 1 }]);
  assert.equal(led.leaderSlot, 0);
  assert.deepEqual(led.left, ["goblin"]);
  // Too little for this party whatever the mix: all of it comes, said so,
  // and the leader stands after every goblin.
  const weak = fillFromCompany([goblins, captain], [8, 8, 8, 8, 8], "medium");
  assert.equal(weak.plan.fits, false);
  assert.deepEqual(weak.left, []);
  assert.equal(weak.rows[1].count, 1);
  assert.equal(weak.leaderSlot, weak.rows[0].count);
});

test("an empty company fills nothing", () => {
  assert.equal(fillFromCompany([], party, "medium"), null);
});

console.log(`${passed} passed`);
