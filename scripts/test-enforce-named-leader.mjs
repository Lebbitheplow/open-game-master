// A prepared fight names its leader (issue 1501, ruling 3: "the creature
// with the highest challenge rating in the group, unless a prepared fight
// names one"). The author picks one creature of the roster; as the fight
// opens the engine marks that enemy, and morale, the rally, the wits and the
// party's reading of the side all take it for the leader, whatever the
// challenge ratings say.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-named-leader");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { insertEncounterTemplate, getEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { endEncounter, listEnemies } = await import("../src/lib/db/encounters.ts");
const { deployTemplate } = await import("../src/lib/dm/encounter-templates.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { leaderOf } = await import("../src/lib/dm/morale-logic.ts");
const { rallyLeader } = await import("../src/lib/dm/rally-logic.ts");
const { leaderOfFoes } = await import("../src/lib/dm/wits.ts");
const { normalizeTemplateExtras, EMPTY_TEMPLATE_EXTRAS } = await import("../src/lib/dm/encounter-template-logic.ts");
const { remapExtras } = await import("../src/lib/workshop/fit-fight-logic.ts");

const world = await openWorld({ gameSettings: { dmMode: "ai" } });
// Four heroes of level 5: the roster below is a fair fight for them, so the
// engine fields all of it.
for (const [name, heroClass] of [["Sword", "fighter"], ["Shield", "cleric"], ["Bow", "ranger"], ["Staff", "wizard"]]) {
  world.addHero({ class: heroClass, level: 5, name });
}

// A captain (challenge 2) and three goblins (1/4): by the ratings the
// captain leads. Slots: captain 0, goblins 1 to 3.
const ROSTER = [{ monster: "bandit-captain", count: 1 }, { monster: "goblin", count: 3 }];
let made = 0;
const prepare = (extras, enemies = ROSTER) =>
  insertEncounterTemplate({
    campaignId: world.campaignId,
    name: `Fight ${(made += 1)}`,
    enemies,
    battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "",
    extras,
    createdByUserId: world.owner.id,
  });
const close = () => {
  const encounter = world.encounter();
  if (encounter) {
    endEncounter(encounter.id, "test");
  }
};
// By the storyteller's own tool, as its turn loop calls it.
const run = (template) => {
  const sheets = listSheets(world.campaignId);
  return dispatchAdjudication("run_prepared_encounter", JSON.stringify({ name: template.name }), {
    campaign: world.campaign(),
    turn: createDmTurn(world.campaignId, [], "ai"),
    sheets,
    sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])),
    realDiceUserIds: new Set(),
  });
};
const side = () => listEnemies(world.encounter().id);
const asSide = (rows) => rows.map((enemy) => ({ id: enemy.id, cr: enemy.cr, leads: enemy.leads === true, standing: true, broken: false }));
const gmMarks = () => activePublicEncounter(world.campaignId, { enemyNumbers: true }).enemies.filter((enemy) => enemy.leader).map((enemy) => enemy.id);

await test("the rule: a named creature leads whatever the ratings say, and a creature alone leads nobody", () => {
  const brutes = [{ id: "ogre", cr: 2 }, { id: "shaman", cr: 0.5, leads: true }, { id: "goblin", cr: 0.25 }];
  assert.equal(leaderOf(brutes), "shaman");
  assert.equal(leaderOf(brutes.map((creature) => ({ ...creature, leads: false }))), "ogre", "with nobody named, the strongest");
  assert.equal(leaderOf([{ id: "a", cr: 1, leads: true }, { id: "b", cr: 1 }]), "a", "a side of equals has the one its author named");
  assert.equal(leaderOf([{ id: "alone", cr: 1, leads: true }]), null);
});

await test("the plan keeps the one slot its author picked, and drops what the roster cannot hold", () => {
  assert.equal(EMPTY_TEMPLATE_EXTRAS.leader, null);
  assert.deepEqual(normalizeTemplateExtras({ leader: { slot: 2 } }, 4).leader, { slot: 2 });
  assert.equal(normalizeTemplateExtras({ leader: { slot: 4 } }, 4).leader, null, "a slot past the roster's end");
  assert.equal(normalizeTemplateExtras({ leader: { slot: 0 } }, 1).leader, null, "one creature leads nobody");
  for (const junk of [null, undefined, {}, { slot: null }, { slot: "1" }, 3, "goblin", [1]]) {
    assert.equal(normalizeTemplateExtras({ leader: junk }, 4).leader, null, JSON.stringify(junk));
  }
  assert.equal(normalizeTemplateExtras({}, 4).leader, null, "an older plan names nobody");
});

await test("a fight refitted to a party renumbers the leader's slot, and loses it with the creature", () => {
  const extras = { leader: { slot: 2 }, hidden: [], placements: [] };
  assert.deepEqual(remapExtras(extras, (slot) => slot + 3).leader, { slot: 5 });
  const cut = remapExtras(extras, () => -1);
  assert.equal(normalizeTemplateExtras(cut, 4).leader, null, "the creature was cut from the roster");
});

await test("it is stored with the fight and read back", () => {
  const template = prepare({ leader: { slot: 2 } });
  assert.deepEqual(getEncounterTemplate(template.id).extras.leader, { slot: 2 });
});

await test("run by the storyteller: the named goblin leads, not the captain", async () => {
  const result = await run(prepare({ leader: { slot: 2 } }));
  assert.equal(result.error, undefined, JSON.stringify(result));
  const rows = side();
  const named = rows.filter((enemy) => enemy.leads);
  assert.equal(named.length, 1, "one creature is marked");
  assert.match(named[0].slug, /goblin/);
  assert.equal(named[0].displayName, "Goblin 2", "the slot its author picked");
  assert.equal(leaderOf(asSide(rows)), named[0].id, "morale's leader");
  assert.equal(rallyLeader(asSide(rows)), named[0].id, "the one that may rally");
  assert.equal(leaderOfFoes(world.encounter(), rows)?.id, named[0].id, "the one that lifts the side's wits");
  assert.deepEqual(gmMarks(), [named[0].id], "and the one the GM's screen marks");
  close();
});

await test("deployed by a GM: the same", async () => {
  const outcome = await deployTemplate(world.campaign(), world.owner.id, prepare({ leader: { slot: 3 } }));
  assert.ok(!("error" in outcome), JSON.stringify(outcome));
  const rows = side();
  const named = rows.filter((enemy) => enemy.leads);
  assert.deepEqual(named.map((enemy) => enemy.displayName), ["Goblin 3"]);
  assert.deepEqual(gmMarks(), [named[0].id]);
  close();
});

await test("a leader its plan also renames is still the one marked", async () => {
  await run(prepare({ leader: { slot: 1 }, overrides: [{ slot: 1, name: "Snik" }] }));
  assert.deepEqual(side().filter((enemy) => enemy.leads).map((enemy) => enemy.displayName), ["Snik"]);
  close();
});

await test("a plan that names nobody leaves the strongest leading, and marks no row", async () => {
  await run(prepare({}));
  const rows = side();
  assert.deepEqual(rows.filter((enemy) => enemy.leads), []);
  assert.match(rows.find((enemy) => enemy.id === leaderOf(asSide(rows)))?.slug ?? "", /captain/);
  close();
});

await test("a side of equals gets the leader its author named", async () => {
  await run(prepare({ leader: { slot: 0 } }, [{ monster: "goblin", count: 4 }]));
  const rows = side();
  assert.equal(leaderOf(asSide(rows.map((enemy) => ({ ...enemy, leads: undefined })))), null, "by the ratings nobody leads four goblins");
  assert.equal(rows.find((enemy) => enemy.id === leaderOf(asSide(rows)))?.displayName, "Goblin 1");
  close();
});

await test("a fight nobody prepared marks nobody", async () => {
  await world.beginFight([{ monster: "goblin", count: 2 }, { monster: "bandit-captain", count: 1 }]);
  assert.deepEqual(side().filter((enemy) => enemy.leads), []);
  close();
});

world.close();
await finish();
