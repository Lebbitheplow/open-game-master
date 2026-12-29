// A company's jobs in a fight: the rules (issue 1500, part 2: "the ranged
// keep back, the caster stays behind the line"). What a prepared fight's
// plan keeps of the jobs, what a fill hands it, and the attack a creature
// that keeps back makes (src/lib/dm/intent.ts standoffAttack), for the
// server's pick and for the badge on the board. Pure: no database.
// scripts/test-enforce-company-jobs.mjs plays it in a real fight.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { normalizeTemplateExtras, EMPTY_TEMPLATE_EXTRAS, jobFor } = await import("../src/lib/dm/encounter-template-logic.ts");
const { remapExtras, remapSlots } = await import("../src/lib/workshop/fit-fight-logic.ts");
const { fillFromCompany } = await import("../src/lib/workshop/company-logic.ts");
const { keepsBack, standoffAttack, likelyIntent } = await import("../src/lib/dm/intent.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const SCIMITAR = { name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 };
const SHORTBOW = { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };
const JAVELIN = { name: "Javelin", toHit: 4, damage: "1d6+2", type: "piercing", mode: "both", reach: 5, range: { normal: 30, long: 120 } };
const BOLT = { name: "Fire Bolt", toHit: 5, damage: "2d10", type: "fire", mode: "ranged", range: { normal: 120, long: 120 }, spellAttack: true };
const FAR = { beside: false };

test("a plan keeps a job a creature, and one nobody filled from a company has no such key", () => {
  assert.ok(!("jobs" in EMPTY_TEMPLATE_EXTRAS));
  assert.ok(!("jobs" in normalizeTemplateExtras({}, 4)), "an older plan reads as it always did");
  assert.ok(!("jobs" in normalizeTemplateExtras({ jobs: [] }, 4)));
  const kept = normalizeTemplateExtras({ jobs: [{ monster: "Goblin Archer", job: "ranged" }, { monster: "hobgoblin", job: "line" }] }, 4);
  assert.deepEqual(kept.jobs, [{ monster: "Goblin Archer", job: "ranged" }, { monster: "hobgoblin", job: "line" }]);
  assert.equal(jobFor(kept, "goblin archer"), "ranged", "by the roster line, however it is typed");
  assert.equal(jobFor(kept, "ogre"), null);
  assert.equal(jobFor(EMPTY_TEMPLATE_EXTRAS, "goblin"), null);
});

test("what is not a job is dropped, a creature keeps its first, and the list stops at a roster's rows", () => {
  for (const junk of [null, undefined, "ranged", 3, {}, [null, {}, { monster: "" }, { monster: "goblin" }, { monster: "goblin", job: "archer" }, { job: "ranged" }]]) {
    assert.ok(!("jobs" in normalizeTemplateExtras({ jobs: junk }, 4)), JSON.stringify(junk));
  }
  assert.deepEqual(normalizeTemplateExtras({ jobs: [{ monster: "goblin", job: "ranged" }, { monster: "Goblin", job: "caster" }] }, 4).jobs, [{ monster: "goblin", job: "ranged" }]);
  const many = Array.from({ length: 20 }, (_, at) => ({ monster: `creature ${at}`, job: "line" }));
  assert.equal(normalizeTemplateExtras({ jobs: many }, 8).jobs.length, 8);
});

test("a fight refitted to a party keeps every job: more of a line, fewer, or a line cut", () => {
  const extras = { leader: { slot: 2 }, jobs: [{ monster: "goblin", job: "ranged" }, { monster: "shaman", job: "caster" }] };
  // goblin x2, shaman x1 becomes goblin x4, shaman x1: the two new goblins
  // are archers like the first two, with nothing to renumber.
  const grown = normalizeTemplateExtras(remapExtras(extras, remapSlots([2, 1], [4, 1])), 5);
  assert.deepEqual(grown.jobs, extras.jobs);
  assert.deepEqual(grown.leader, { slot: 4 }, "while what is written by slot moves");
  const cut = normalizeTemplateExtras(remapExtras(extras, remapSlots([2, 1], [1, 0])), 1);
  assert.deepEqual(cut.jobs, extras.jobs, "a job for a creature the roster lost matches nothing and harms nothing");
});

test("a fill hands the plan the job of each creature it fields, and of none it left at home", () => {
  const units = [
    { monster: "Hobgoblin", cr: 0.5, job: "line", size: "few" },
    { monster: "Goblin Archer", cr: 0.25, job: "ranged", size: "few" },
    { monster: "Hobgoblin Warlord", cr: 6, job: "leader", size: "one" },
  ];
  const whole = fillFromCompany(units, [5, 5, 5, 5], "medium");
  assert.deepEqual(whole.jobs.map((entry) => entry.job), units.slice(0, whole.rows.length).map((unit) => unit.job));
  assert.deepEqual(whole.jobs.map((entry) => entry.monster), whole.rows.map((row) => row.monster), "one job a roster line, in the roster's order");
  const small = fillFromCompany(units, [1], "medium");
  assert.ok(small.left.every((monster) => !small.jobs.some((entry) => entry.monster === monster)));
});

test("two jobs keep back; the others play as before", () => {
  assert.equal(keepsBack("ranged"), true);
  assert.equal(keepsBack("caster"), true);
  for (const job of ["line", "skirmisher", "mounted", "leader", undefined, null]) {
    assert.equal(keepsBack(job), false, String(job));
    assert.equal(standoffAttack(job, [SCIMITAR, SHORTBOW], [], FAR), null, String(job));
  }
});

test("an archer makes the attack made only from afar, whatever its block lists first", () => {
  assert.equal(standoffAttack("ranged", [SCIMITAR, SHORTBOW], [], FAR), SHORTBOW);
  assert.equal(standoffAttack("ranged", [SHORTBOW, SCIMITAR], [], FAR), SHORTBOW);
  // A javelin is a blow in the hand that can be thrown: nobody's way of
  // keeping back.
  assert.equal(standoffAttack("ranged", [SCIMITAR, JAVELIN], [], FAR), null);
  assert.equal(standoffAttack("ranged", [SCIMITAR], [], FAR), null, "a block with no bow gives its archer nothing to keep back with");
  assert.equal(standoffAttack("ranged", [SCIMITAR, { ...SHORTBOW, bonusAction: true }], [], FAR), null, "a bonus action's shot is not its action");
});

test("a caster reaches for a spell attack before a bow, and for the bow with no spell attack", () => {
  assert.equal(standoffAttack("caster", [SCIMITAR, SHORTBOW, BOLT], [], FAR), BOLT);
  assert.equal(standoffAttack("ranged", [SCIMITAR, SHORTBOW, BOLT], [], FAR), SHORTBOW, "an archer takes the first its block lists");
  assert.equal(standoffAttack("caster", [SCIMITAR, SHORTBOW], [], FAR), SHORTBOW);
  assert.equal(standoffAttack("caster", [SCIMITAR], [], FAR), null);
});

test("with the mark beside it, it is kept back no longer: the pick is the block's own", () => {
  assert.equal(standoffAttack("ranged", [SCIMITAR, SHORTBOW], [], { beside: true }), null);
  assert.equal(standoffAttack("caster", [SCIMITAR, BOLT], [], { beside: true }), null);
});

test("an attack that cannot land this turn is passed over", () => {
  assert.equal(standoffAttack("caster", [SCIMITAR, SHORTBOW, BOLT], [], { beside: false, lands: (attack) => attack !== BOLT }), SHORTBOW);
  assert.equal(standoffAttack("ranged", [SCIMITAR, SHORTBOW], [], { beside: false, lands: () => false }), null);
});

// The badge: a goblin three squares from a hero, a walk it can make.
const goblin = (job) => ({ stats: { attacks: [SCIMITAR, SHORTBOW], speed: "30 ft." }, conditions: [], ...(job ? { job } : {}) });
const badge = (job, heroAt = { x: 4, y: 1 }) => likelyIntent(goblin(job), { id: "g", x: 1, y: 1 }, [{ id: "h", ...heroAt }]);

test("the badge of a creature with no job, or a job that does not keep back, is what it was", () => {
  for (const job of [undefined, "line", "skirmisher", "leader", "mounted"]) {
    const intent = badge(job);
    assert.equal(intent.verb, "Scimitar", String(job));
    assert.equal(intent.verbKind, "melee");
  }
});

test("the badge of an archer that could close names its bow, and its blade with the hero beside it", () => {
  const intent = badge("ranged");
  assert.equal(intent.verb, "Shortbow");
  assert.equal(intent.verbKind, "ranged");
  assert.equal(intent.targetTokenId, "h", "whom it goes for is not the job's to say");
  assert.equal(badge("ranged", { x: 2, y: 1 }).verb, "Scimitar");
  assert.equal(badge("caster").verb, "Shortbow", "a caster with no spell attack keeps back with what it has");
});

console.log(`\n${passed} passed`);
