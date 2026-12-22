// The workshop's fight simulator and what came with it on the Test fight
// sheet (src/lib/workshop/fight-sim.ts, fight-sim-logic.ts,
// fight-condition-logic.ts):
//
// - a prepared fight played out a few hundred times by the rules against
//   the party the sheet picked, with the stand-in party also played one
//   hero smaller and one larger;
// - the heroes it plays are the sheets a test table seats, class features
//   and all (db/sheets.ts seatedSheetParts): a level 5 Fighter swings twice
//   and has Second Wind, which the library sheet alone does not say;
// - how the party starts (fresh, after a short rest, worn down), for the
//   simulator and the test table alike;
// - one creature from the bestiary tested with no prepared fight written
//   for it, which leaves the workshop's own fights as they were.

import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { LEGAL_FIGHTER, PORTRAIT } from "./lib/enforce-creation.mjs";

const { test, finish } = suite("test-fight-sim");
const world = await openWorld({ status: "lobby" });
const campaigns = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { insertEncounterTemplate, listEncounterTemplates } = await import("../src/lib/db/encounter-templates.ts");
const { createCharacter } = await import("../src/lib/db/characters.ts");
const { listSheets, seatedSheetParts } = await import("../src/lib/db/sheets.ts");
const { getActiveEncounter, listEnemies } = await import("../src/lib/db/encounters.ts");
const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { buildStandIns } = await import("../src/lib/workshop/stand-ins.ts");
const { draftOffered } = await import("../src/lib/characters/pregen-drafts.ts");
const { freshPlaySheet } = await import("../src/lib/characters/hero-tips.ts");
const { mulberry32 } = await import("../src/lib/battlemap/generate.ts");
const { heroKit, foeKit } = await import("../src/lib/workshop/fight-sim-kit-logic.ts");
const { simulateFights, verdictOf } = await import("../src/lib/workshop/fight-sim-logic.ts");
const { startingState, withStartingState } = await import("../src/lib/workshop/fight-condition-logic.ts");
const { synthesizeStats } = await import("../src/lib/bestiary/synthesize.ts");
const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");
const { testFightBodySchema } = await import("../src/lib/workshop/test-fight-schema.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");

const route = {
  sim: await world.route("workshops/[workshopId]/fight-sim"),
  test: await world.route("workshops/[workshopId]/test-fight"),
  table: await world.route("campaigns/[campaignId]"),
  setup: await world.route("campaigns/[campaignId]/fight-setup"),
};

async function call(mod, method, body, params) {
  const request = new Request("http://test/", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await mod[method](request, { params: Promise.resolve(params) });
  return { status: response.status, json: await response.json().catch(() => ({})) };
}

const author = world.owner;
world.signIn(author);

const workshop = createWorkshop(author.id, { title: "The Ogre Bridge", targetParty: { size: 4, level: 3 } });
const at = { workshopId: workshop.id };
const fight = (name, enemies) =>
  insertEncounterTemplate({
    campaignId: workshop.id,
    name,
    enemies,
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "",
    extras: {},
    createdByUserId: author.id,
  });
const goblins = fight("Goblins at the ford", [{ monster: "goblin", count: 4 }]);
const ogres = fight("Two ogres on the bridge", [{ monster: "ogre", count: 2 }]);

// ---- the heroes are the sheets a table seats ----

await test("a stand-in plays with the class features a table seats it with: a level 5 Fighter swings twice and has Second Wind", () => {
  const built = buildStandIns({ size: 1, level: 5 }, draftOffered(undefined, []), author.id, mulberry32(7));
  assert.ok(built.ok, built.error);
  const [fighter] = built.heroes;
  const bare = heroKit(freshPlaySheet({ id: "a", name: fighter.name, level: 5, sheet: fighter.sheet }));
  // The library sheet alone carries no Extra Attack: the seat grants it.
  assert.equal(bare.attacksPerAction, 1);
  const parts = seatedSheetParts(workshop.id, author.id, 5, fighter.sheet);
  const seated = heroKit({ ...freshPlaySheet({ id: "a", name: fighter.name, level: 5, sheet: fighter.sheet }), ...parts });
  assert.equal(seated.attacksPerAction, 2);
  assert.ok(seated.secondWind && seated.secondWind.left === 1, JSON.stringify(seated.secondWind));
  assert.equal(seated.actionSurge, 1);
});

// ---- the moments a party starts at ----

const caster = {
  maxHp: 30,
  currentHp: 30,
  hitDice: { total: 5, spent: 0 },
  spellcasting: { slots: { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 }, 3: { max: 2, used: 0 } }, pact: null },
  resources: { second_wind: { max: 1, used: 0 }, rage: { max: 3, used: 0 } },
};

await test("fresh spends nothing; after a short rest and worn down spend from the top, and only worn down loses short-rest uses", () => {
  assert.deepEqual(startingState(caster, "fresh"), { currentHp: 30, slotsUsed: {}, pactUsed: null, resourcesUsed: {}, hitDiceSpent: 0 });
  const rested = startingState(caster, "rested");
  assert.equal(rested.currentHp, 23);
  // A third of 9 slots, the 3rd-level ones first.
  assert.deepEqual(rested.slotsUsed, { 3: 2, 2: 1 });
  assert.deepEqual(rested.resourcesUsed, { rage: 2 });
  const worn = startingState(caster, "worn");
  assert.equal(worn.currentHp, 15);
  assert.deepEqual(worn.slotsUsed, { 3: 2, 2: 3, 1: 1 });
  assert.deepEqual(worn.resourcesUsed, { second_wind: 1, rage: 2 });
  const laid = withStartingState(caster, "worn");
  assert.equal(laid.currentHp, 15);
  assert.equal(laid.spellcasting.slots[2].used, 3);
  assert.equal(laid.hitDice.spent, 3);
  assert.equal(withStartingState(caster, "fresh"), caster, "fresh is the sheet itself");
});

// ---- the engine ----

const party = () => {
  const built = buildStandIns({ size: 4, level: 5 }, draftOffered(undefined, []), author.id, mulberry32(11));
  assert.ok(built.ok);
  return built.heroes.map((hero, index) =>
    heroKit({ ...freshPlaySheet({ id: `h${index}`, name: hero.name, level: 5, sheet: hero.sheet }), ...seatedSheetParts(workshop.id, author.id, 5, hero.sheet) }, { className: hero.className }),
  );
};
const heroes = party();

await test("the same seed plays the same fights; a lone weak foe is a walkover and a far stronger one wins", () => {
  const weak = [foeKit("f0", "Rat", synthesizeStats(0))];
  const once = simulateFights({ heroes, foes: weak, runs: 60, rng: mulberry32(3) });
  const again = simulateFights({ heroes, foes: weak, runs: 60, rng: mulberry32(3) });
  assert.deepEqual(once, again);
  assert.equal(once.won, 60);
  assert.equal(once.verdict, "trivial");
  const titan = [foeKit("f0", "Titan", synthesizeStats(15))];
  const crushed = simulateFights({ heroes, foes: titan, runs: 60, rng: mulberry32(3) });
  assert.ok(crushed.lost > 50, JSON.stringify(crushed));
  assert.equal(crushed.verdict, "beyond_deadly");
  assert.ok(crushed.someoneDowned === 60);
});

await test("the verdict bands read wins, drops and deaths in the XP budget's words", () => {
  const base = { runs: 100, won: 100, someoneDowned: 0, someoneDied: 0, hpLeft: 0.95 };
  assert.equal(verdictOf(base), "trivial");
  assert.equal(verdictOf({ ...base, hpLeft: 0.8 }), "easy");
  assert.equal(verdictOf({ ...base, someoneDowned: 20 }), "medium");
  assert.equal(verdictOf({ ...base, someoneDowned: 60 }), "hard");
  assert.equal(verdictOf({ ...base, someoneDied: 12 }), "deadly");
  assert.equal(verdictOf({ ...base, won: 40 }), "beyond_deadly");
});

// ---- the route ----

await test("a prepared fight is played out for the stand-in party and for one fewer and one more hero", async () => {
  const out = await call(route.sim, "POST", { templateId: ogres.id, party: { kind: "stand-ins" }, condition: "fresh" }, at);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.deepEqual(out.json.rows.map((row) => [row.size, row.picked]), [[3, false], [4, true], [5, false]]);
  assert.deepEqual(out.json.foes, [{ name: "Ogre", count: 2 }]);
  const four = out.json.rows[1].summary;
  assert.equal(four.runs, 200);
  assert.equal(four.won + four.lost + four.stalemates, 200);
  assert.equal(four.heroes.length, 4);
  // A smaller party fares no better than a larger one.
  assert.ok(out.json.rows[0].summary.someoneDowned >= out.json.rows[2].summary.someoneDowned, JSON.stringify(out.json.rows.map((row) => row.summary.someoneDowned)));
  // Asked again, the same numbers: the dice are seeded by the question.
  const again = await call(route.sim, "POST", { templateId: ogres.id, party: { kind: "stand-ins" }, condition: "fresh" }, at);
  assert.deepEqual(again.json, out.json);
});

await test("a worn-down party fares worse in the same fight than a fresh one", async () => {
  const fresh = await call(route.sim, "POST", { templateId: ogres.id, party: { kind: "stand-ins" }, condition: "fresh" }, at);
  const worn = await call(route.sim, "POST", { templateId: ogres.id, party: { kind: "stand-ins" }, condition: "worn" }, at);
  assert.equal(worn.status, 200);
  const [a, b] = [fresh.json.rows[1].summary, worn.json.rows[1].summary];
  assert.ok(b.someoneDowned > a.someoneDowned, `${b.someoneDowned} vs ${a.someoneDowned}`);
  assert.ok(b.won <= a.won);
});

const thessaly = createCharacter(author.id, 3, { ...LEGAL_FIGHTER, name: "Thessaly", portrait: PORTRAIT }, "pc");

await test("characters picked are played as one party, with no other sizes", async () => {
  const out = await call(route.sim, "POST", { templateId: goblins.id, party: { kind: "characters", characterIds: [thessaly.id] }, condition: "fresh" }, at);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.equal(out.json.party, "characters");
  assert.equal(out.json.rows.length, 1);
  assert.deepEqual(out.json.rows[0].summary.heroes.map((hero) => hero.name), ["Thessaly"]);
});

const brute = createHomebrewMonster(author.id, draftFromCr("Bridge Troll", 4), "");

await test("one creature from the bestiary is played out with no prepared fight, as many of it as asked", async () => {
  const one = await call(route.sim, "POST", { creature: { monster: brute.slug, count: 1 }, party: { kind: "stand-ins" } }, at);
  assert.equal(one.status, 200, JSON.stringify(one.json));
  assert.deepEqual(one.json.foes, [{ name: "Bridge Troll", count: 1 }]);
  assert.equal(one.json.rows[1].refused, false);
  const three = await call(route.sim, "POST", { creature: { monster: brute.slug, count: 3 }, party: { kind: "stand-ins" } }, at);
  assert.deepEqual(three.json.foes, [{ name: "Bridge Troll", count: 3 }]);
  // Three CR 4 brutes are past what the workshop's difficulty lets a table
  // start for four level 3 heroes: said before the author presses Start.
  assert.equal(three.json.rows[1].refused, true);
  assert.ok(three.json.rows[1].summary.won < one.json.rows[1].summary.won || three.json.rows[1].summary.someoneDowned > one.json.rows[1].summary.someoneDowned);
});

await test("a companion seated as an ally counts on the party's side of the budget, as start_encounter counts it at the table", async () => {
  const { evaluateEncounter, encounterCeiling } = await import("../src/lib/srd/encounter-math.ts");
  const sidekick = createCharacter(author.id, 5, { ...LEGAL_FIGHTER, name: "Mara", portrait: PORTRAIT }, "companion");
  const alone = await call(route.sim, "POST", { creature: { monster: brute.slug, count: 2 }, party: { kind: "stand-ins" } }, at);
  const allied = await call(route.sim, "POST", { creature: { monster: brute.slug, count: 2 }, party: { kind: "stand-ins", allyIds: [sidekick.id] } }, at);
  assert.equal(allied.status, 200, JSON.stringify(allied.json));
  const crs = [4, 4];
  const withAlly = evaluateEncounter([3, 3, 3, 3, 5], crs);
  assert.equal(allied.json.rows[1].budget, withAlly.verdict);
  assert.equal(allied.json.rows[1].refused, withAlly.adjustedXp > encounterCeiling(workshop.difficulty, withAlly.thresholds.deadly));
  // The ally fights in the played-out fights too, beside every party size.
  assert.ok(allied.json.rows.every((row) => row.summary.heroes.some((line) => line.name === "Mara" && line.ally)));
  // Before, the budget left the ally out: two brutes read past the ceiling
  // with Mara there, and the test table then started the fight.
  assert.equal(alone.json.rows[1].refused, true);
  assert.equal(allied.json.rows[1].refused, false);
});

await test("the played-out fight says why it is dangerous, naming the creature and the party member", async () => {
  const out = await call(route.sim, "POST", { creature: { monster: brute.slug, count: 3 }, party: { kind: "stand-ins" } }, at);
  const warnings = out.json.warnings;
  assert.ok(Array.isArray(warnings) && warnings.length, JSON.stringify(out.json));
  for (const warning of warnings) {
    assert.ok(warning.text.length > 20, warning.text);
    assert.ok(warning.about.length, `${warning.cause} names nobody`);
  }
  const creature = warnings.flatMap((warning) => warning.about).find((about) => about.kind === "creature");
  assert.equal(creature.ref, brute.slug);
  // A book creature links to its rulebook page.
  const ogre = await call(route.sim, "POST", { templateId: ogres.id, party: { kind: "stand-ins" }, condition: "fresh" }, at);
  const page = ogre.json.warnings.flatMap((warning) => warning.about).find((about) => about.kind === "creature");
  if (page) assert.match(page.href ?? "", /^\/rulebook\?page=/);
});

await test("what the simulator refuses: no fight or two, a fight of another workshop, a creature nobody knows, a stranger", async () => {
  assert.equal((await call(route.sim, "POST", { party: { kind: "stand-ins" } }, at)).status, 400);
  assert.equal((await call(route.sim, "POST", { templateId: goblins.id, creature: { monster: "goblin", count: 1 } }, at)).status, 400);
  const elsewhere = createWorkshop(author.id, { title: "Elsewhere", targetParty: { size: 4, level: 3 } });
  const theirs = insertEncounterTemplate({ campaignId: elsewhere.id, name: "x", enemies: [{ monster: "goblin", count: 1 }], battlefield: "", map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null }, notes: "", extras: {}, createdByUserId: author.id });
  assert.equal((await call(route.sim, "POST", { templateId: theirs.id }, at)).status, 404);
  const unknown = await call(route.sim, "POST", { creature: { monster: "no such beast anywhere", count: 1 } }, at);
  assert.equal(unknown.status, 422);
  assert.match(unknown.json.error, /could be found/);
  const stranger = world.addUser("stranger");
  world.signIn(stranger);
  assert.equal((await call(route.sim, "POST", { templateId: goblins.id }, at)).status, 404);
  world.signIn(author);
});

// ---- the test table ----

await test("a worn-down test table seats the party with what that moment spent, and says so", async () => {
  const out = await call(route.test, "POST", { templateId: goblins.id, party: { kind: "stand-ins" }, condition: "worn", runner: "person" }, at);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  const seated = listSheets(out.json.campaignId);
  assert.equal(seated.length, 4);
  for (const sheet of seated) {
    assert.equal(sheet.currentHp, Math.ceil(sheet.maxHp / 2), sheet.name);
  }
  const casters = seated.filter((sheet) => sheet.spellcasting && Object.keys(sheet.spellcasting.slots).length);
  assert.ok(casters.length >= 2);
  assert.ok(casters.every((sheet) => Object.values(sheet.spellcasting.slots).some((slot) => slot.used > 0)));
  const said = getDatabase().prepare(`SELECT content FROM campaign_messages WHERE campaign_id = ? AND content LIKE 'Test fight:%'`).get(out.json.campaignId);
  assert.match(said.content, /They start worn down/);
});

await test("a creature tested alone: its own table, the workshop's fights untouched, and no set-up to save", async () => {
  const before = listEncounterTemplates(workshop.id).length;
  const out = await call(route.test, "POST", { creature: { monster: brute.slug, count: 1 }, party: { kind: "stand-ins" }, runner: "person" }, at);
  assert.equal(out.status, 200, JSON.stringify(out.json));
  const table = campaigns.getCampaignById(out.json.campaignId);
  assert.equal(table.kind, "playtest");
  assert.equal(table.title, "Test: Bridge Troll");
  const encounter = getActiveEncounter(table.id);
  assert.ok(encounter, "the fight is running");
  assert.equal(listEnemies(encounter.id).length, 1);
  assert.equal(listEncounterTemplates(workshop.id).length, before, "the workshop gained no prepared fight");
  const snapshot = await call(route.table, "GET", undefined, { campaignId: table.id });
  assert.deepEqual(snapshot.json.testFight, { workshopId: workshop.id, title: "The Ogre Bridge", creature: true });
  const saved = await call(route.setup, "POST", undefined, { campaignId: table.id });
  assert.ok(saved.status >= 400, JSON.stringify(saved));
  assert.match(saved.json.error, /one creature from the bestiary/);
  const unknown = await call(route.test, "POST", { creature: { monster: "no such beast anywhere", count: 1 } }, at);
  assert.equal(unknown.status, 404);
});

await test("the sheet's controls are offered only by a host that has them", () => {
  assert.equal(SERVER_FEATURES.fightSimulator, true);
  assert.equal(testFightBodySchema.safeParse({ templateId: "x", condition: "tired" }).success, false);
  assert.equal(testFightBodySchema.safeParse({ creature: { monster: "goblin", count: 13 } }).success, false);
});

await test("a boss made in Adjust swings its legendary actions in the simulator, as many as the table gives it", () => {
  const stats = synthesizeStats(6);
  const swing = stats.attacks[0];
  const bare = swing.name.replace(/\s*\([^)]*\)/g, "").trim();
  // The lines adjust-logic.ts writes for the boss role.
  const boss = { ...stats, traits: [...stats.traits, "Legendary actions: The creature can take 2 legendary actions a round.", `Legendary action: ${bare} Attack. The creature makes one ${bare.toLowerCase()} attack.`] };
  const kit = foeKit("f0", "Boss", boss);
  assert.equal(kit.legendary?.name, swing.name);
  assert.equal(kit.legendaryUses, 2);
  const plain = foeKit("f1", "Plain", stats);
  assert.equal(plain.legendary, null);
  assert.equal(plain.legendaryUses, 0);
});

await test("a creature with phases is played through them: a second form with a fresh pool fights on with the phase's block", () => {
  const rat = synthesizeStats(0);
  const titan = synthesizeStats(15);
  const plain = simulateFights({ heroes, foes: [foeKit("f0", "Rat", rat)], runs: 60, rng: mulberry32(5) });
  assert.equal(plain.won, 60);
  const second = { name: "Second Form", at: 0, freshHp: titan.maxHp, ac: titan.ac, attacks: titan.attacks, attacksPerTurn: titan.attacksPerTurn };
  const risen = simulateFights({ heroes, foes: [foeKit("f0", "Rat", { ...rat, phases: [second] })], runs: 60, rng: mulberry32(5) });
  assert.ok(risen.lost > 50, `the form it rises in is the titan's: ${JSON.stringify(risen)}`);
  // A phase at half its hit points changes the block and gives no new pool.
  const hard = { name: "Stone Skin", at: 50, ac: 30, immune: "bludgeoning, piercing, slashing, fire, cold, lightning, thunder, acid, poison, necrotic, radiant, force, psychic" };
  const walled = simulateFights({ heroes, foes: [foeKit("f0", "Rat", { ...rat, maxHp: 40, phases: [hard] })], runs: 20, rng: mulberry32(5) });
  // Only a blow that takes it from over half to nothing at once wins.
  assert.ok(walled.stalemates >= 15, `past the line nothing hurts it: ${JSON.stringify(walled)}`);
});

finish();
