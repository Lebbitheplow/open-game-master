// A company's jobs in a real fight (issue 1500, part 2: "The jobs feed the
// engine's likely-intent reading: the ranged keep back, the caster stays
// behind the line"). A prepared fight filled from a usual company keeps each
// creature's job in its plan; as the fight opens every copy of that creature
// carries it, and where the server picks a creature's attack an archer or a
// caster makes the one that needs no walk into the line. The rule is
// src/lib/dm/intent.ts standoffAttack, and scripts/test-company-jobs-logic.mjs
// drives it alone.
//
// As ruled on the issue: no tool, no field and no prompt word for the model.
// An attack the storyteller names is made as named, and a fight nobody
// filled from a company plays as it always did.
import assert from "node:assert/strict";
import { clearDice, dice, diceLog, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-company-jobs");

const world = await openWorld({ gameSettings: { dmMode: "ai" }, campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listEnemies, setEncounterNote, setEncounterSides, setEnemyJob } = await import("../src/lib/db/encounters.ts");
const { getEncounterTemplate, insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { keepFit } = await import("../src/lib/dm/fit-encounter.ts");
const { jobFor } = await import("../src/lib/dm/encounter-template-logic.ts");
const { deployTemplate } = await import("../src/lib/dm/encounter-templates.ts");
const { autoActSkippedEnemies } = await import("../src/lib/dm/encounter-tools.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");

const kara = world.addHero({
  name: "Kara", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});

// The blade first, as a goblin's block prints them: what the server swings
// when nothing says otherwise.
const SCIMITAR = { name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 };
const SHORTBOW = { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };
const BOLT = { name: "Fire Bolt", toHit: 5, damage: "2d10", type: "fire", mode: "ranged", range: { normal: 120, long: 120 }, spellAttack: true };
const ARMED = { stats: { attacks: [SCIMITAR, SHORTBOW] } };

// Kara four squares from the enemy's post: a walk it can make, so its blade
// lands this turn and so does its bow.
const POST = [8, 4];
const OFF = [12, 4];
const BESIDE = [9, 4];
const AWAY = [2, 9];

// `count` enemies, the first at its post and due its turn. `jobs`: each
// one's job, by its place in the list.
async function stage(jobs = {}, count = 1, blocks = { 0: ARMED }) {
  await kit.endFight();
  await kit.fight(count, { heroFaces: { [kara.id]: 20 } });
  kit.openField();
  const fielded = world.enemies();
  fielded.forEach((enemy, index) => {
    if (blocks[index]) {
      kit.setEnemy(enemy.id, blocks[index]);
    }
    if (jobs[index]) {
      setEnemyJob(enemy.id, jobs[index]);
    }
    kit.place(enemy.id, ...(index === 0 ? POST : [AWAY[0] + index * 2, AWAY[1]]));
  });
  kit.place(kara.id, ...OFF);
  kit.enemyTurn(fielded[0].id);
  clearDice();
  diceLog();
  return fielded.map((enemy) => kit.enemy(enemy.id));
}

// enemy_attack as the storyteller calls it. The d20 is a 2, so nobody is
// hurt and the board stays as staged but for the walk.
async function swing(enemy, args = {}, target = kara.id) {
  dice(2, 2, 2, 2);
  const out = await world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: target, ...args });
  clearDice();
  return out;
}
const made = (out) => {
  assert.equal(out.ok, true, out.error);
  return out.result.attack;
};
const at = (enemy) => {
  const token = kit.token(enemy.id);
  return [token.x, token.y];
};

await test("a creature with no job, or one that holds the line, swings its block's first attack as before", async () => {
  const [plain] = await stage();
  assert.equal(plain.job, undefined);
  assert.equal(made(await swing(plain)), "Scimitar");
  assert.notDeepEqual(at(plain), POST, "it walked in to use the blade");
  for (const job of ["line", "skirmisher", "mounted", "leader"]) {
    const [goblin] = await stage({ 0: job });
    assert.equal(goblin.job, job);
    assert.equal(made(await swing(goblin)), "Scimitar", job);
  }
});

await test("an archer shoots from where it stands though it could close", async () => {
  const [archer] = await stage({ 0: "ranged" });
  const out = await swing(archer);
  assert.equal(made(out), "Shortbow");
  assert.deepEqual(at(archer), POST, "a bow needs no walk into the line");
});

await test("a caster makes its spell attack before its bow, from behind", async () => {
  const [caster] = await stage({ 0: "caster" }, 1, { 0: { stats: { attacks: [SCIMITAR, SHORTBOW, BOLT] } } });
  assert.equal(made(await swing(caster)), "Fire Bolt");
  assert.deepEqual(at(caster), POST);
});

await test("with the hero beside it, an archer fights with its blade", async () => {
  const [archer] = await stage({ 0: "ranged" });
  kit.place(kara.id, ...BESIDE);
  assert.equal(made(await swing(archer)), "Scimitar");
});

await test("an attack the storyteller names is made as named, whatever the job", async () => {
  const [archer] = await stage({ 0: "ranged" });
  assert.equal(made(await swing(archer, { attack: "Scimitar" })), "Scimitar");
});

await test("the fight's own notes come before a job", async () => {
  const [archer] = await stage({ 0: "ranged" });
  setEncounterNote(world.encounter().id, "Scimitars, all of them: they have no arrows left.");
  assert.equal(made(await swing(archer)), "Scimitar");
});

await test("an archer with no bow on its block plays as its block has it", async () => {
  const [archer] = await stage({ 0: "ranged" }, 1, { 0: { stats: { attacks: [SCIMITAR] } } });
  assert.equal(made(await swing(archer)), "Scimitar");
});

await test("the turn the server plays for a skipped enemy keeps back the same way", async () => {
  const [archer] = await stage({ 0: "ranged" });
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = listSheets(world.campaignId);
  dice(2, 2);
  autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [archer.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  clearDice();
  const line = listRecentMessages(world.campaignId, 50).filter((message) => message.content.startsWith("Skipped enemy turns")).at(-1)?.content ?? "";
  assert.match(line, /attacks Kara with Shortbow/);
  assert.deepEqual(at(archer), POST);
});

await test("the badge on the board names the attack the server would make", async () => {
  const [archer] = await stage({ 0: "ranged" });
  const view = buildPlayerMapView(world.campaignId, world.owner.id);
  const token = kit.token(archer.id);
  const intent = (view?.intents ?? []).find((entry) => entry.actorTokenId === token.id);
  assert.ok(intent, "the archer has a likely intent");
  assert.equal(intent.verb, "Shortbow");
  assert.equal(intent.verbKind, "ranged");
  assert.equal(made(await swing(archer)), "Shortbow", "and the blow agrees");
});

await test("at another creature too, on either side", async () => {
  const [foe, turned] = await stage({ 0: "ranged", 1: "ranged" }, 2, { 0: ARMED, 1: ARMED });
  kit.place(turned.id, ...OFF);
  kit.place(kara.id, ...AWAY);
  setEncounterSides(world.encounter().id, { ...world.encounter().sides, [turned.id]: "party" });
  assert.equal(made(await swing(foe, {}, turned.id)), "Shortbow");
  // An archer a spell turned still shoots: its job is its own.
  kit.enemyTurn(turned.id);
  assert.equal(made(await swing(turned, {}, foe.id)), "Shortbow");
});

await test("the swing a legendary action bought is the one that action names, never the job's", async () => {
  const [archer] = await stage({ 0: "ranged" });
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, legendary: { ...encounter.legendary, strikes: [archer.id] } });
  const out = await swing(archer);
  assert.match(String(out.error ?? out.result?.error), /makes one attack this turn: name it/);
});

// ---- from the prepared fight to each copy ----

let prepared = 0;
const prepare = (extras, enemies) =>
  insertEncounterTemplate({
    campaignId: world.campaignId,
    name: `Company fight ${(prepared += 1)}`,
    enemies,
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "",
    extras,
    createdByUserId: world.owner.id,
  });
const run = async (template) => {
  await kit.endFight();
  const sheets = listSheets(world.campaignId);
  const started = await dispatchAdjudication("run_prepared_encounter", JSON.stringify({ name: template.name }), {
    campaign: world.campaign(),
    turn: createDmTurn(world.campaignId, [], "ai"),
    sheets,
    sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])),
    realDiceUserIds: new Set(),
  });
  assert.equal(started.error, undefined, JSON.stringify(started));
  return listEnemies(world.encounter().id);
};
const jobsOf = (rows) => Object.fromEntries(rows.map((enemy) => [enemy.displayName, enemy.job ?? null]));

await test("the plan's jobs are stored with the fight and read back", () => {
  const template = prepare({ jobs: [{ monster: "goblin", job: "ranged" }] }, [{ monster: "goblin", count: 2 }]);
  assert.deepEqual(getEncounterTemplate(template.id).extras.jobs, [{ monster: "goblin", job: "ranged" }]);
  assert.ok(!("jobs" in getEncounterTemplate(prepare({}, [{ monster: "goblin", count: 1 }]).id).extras));
});

await test("run by the storyteller: every copy of a line carries its job, and a line with none carries none", async () => {
  const rows = await run(prepare({ jobs: [{ monster: "goblin", job: "ranged" }] }, [{ monster: "goblin", count: 3 }, { monster: "bandit", count: 1 }]));
  const jobs = jobsOf(rows);
  assert.equal(rows.length, 4, JSON.stringify(jobs));
  assert.deepEqual(rows.filter((enemy) => /goblin/i.test(enemy.slug)).map((enemy) => enemy.job), ["ranged", "ranged", "ranged"], JSON.stringify(jobs));
  assert.deepEqual(rows.filter((enemy) => !/goblin/i.test(enemy.slug)).map((enemy) => enemy.job ?? null), [null], JSON.stringify(jobs));
});

await test("deployed by a GM: the same, and a copy its plan renames keeps its job", async () => {
  await kit.endFight();
  const outcome = await deployTemplate(
    world.campaign(),
    world.owner.id,
    prepare({ jobs: [{ monster: "goblin", job: "caster" }], overrides: [{ slot: 1, name: "Snik" }] }, [{ monster: "goblin", count: 2 }]),
  );
  assert.ok(!("error" in outcome), JSON.stringify(outcome));
  assert.deepEqual(jobsOf(listEnemies(world.encounter().id)), { "Goblin 1": "caster", Snik: "caster" });
});

await test("a fight nobody filled from a company gives nobody a job", async () => {
  const rows = await run(prepare({}, [{ monster: "goblin", count: 2 }]));
  assert.deepEqual(rows.map((enemy) => enemy.job ?? null), [null, null]);
});

await test("a fight fitted to a party keeps its jobs, on the creatures made over for it too", () => {
  const plan = prepare({ jobs: [{ monster: "goblin", job: "ranged" }, { monster: "hobgoblin", job: "line" }] }, [{ monster: "goblin", count: 2 }, { monster: "hobgoblin", count: 1 }]);
  const kept = keepFit(world.campaign(), world.owner.id, plan, [9, 9, 9, 9], "hard", "Fitted");
  assert.ok(!("error" in kept), JSON.stringify(kept));
  assert.notEqual(kept.enemies[0].monster, "goblin", "a party of ninth level meets a tougher goblin");
  assert.deepEqual(kept.enemies.map((row) => jobFor(kept.extras, row.monster)), ["ranged", "line"], JSON.stringify(kept.extras.jobs));
});

await test("a prepared fight's archer, run by name, shoots from its post", async () => {
  const rows = await run(prepare({ jobs: [{ monster: "goblin", job: "ranged" }] }, [{ monster: "goblin", count: 1 }]));
  const [fielded] = rows;
  kit.setEnemy(fielded.id, { ac: DUMMY.ac, maxHp: DUMMY.maxHp, stats: { ...DUMMY, ...ARMED.stats } });
  kit.openField();
  kit.place(fielded.id, ...POST);
  kit.place(kara.id, ...OFF);
  kit.enemyTurn(fielded.id);
  assert.equal(kit.enemy(fielded.id).job, "ranged", "its job outlives a rewrite of its block");
  assert.equal(made(await swing(kit.enemy(fielded.id))), "Shortbow");
  assert.deepEqual(at(fielded), POST);
  // The next fight, which nobody prepared, has no jobs.
  const [plain] = await stage();
  assert.equal(plain.job, undefined);
  assert.equal(made(await swing(plain)), "Scimitar");
});

world.close();
finish();
