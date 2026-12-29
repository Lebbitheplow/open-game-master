// One person stands on the board once. Live play had a man who travelled
// with the party twice in the same fight: the storyteller had given him a
// guest's sheet, and his record in the Cast still said he goes where the
// party goes, so the fight fielded the sheet and the record both. These are
// the ways one person can reach a fight by two doors.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-one-body-in-a-fight");
const { handleNpcState } = await import("../src/lib/dm/npc-state-tools.ts");
const { upsertNpc, getNpcByName, rememberNpcAlias } = await import("../src/lib/db/npcs.ts");
const encounters = await import("../src/lib/db/encounters.ts");
const { getBattleMapForEncounter, listTokens } = await import("../src/lib/db/battle-maps.ts");
const { patchSheet } = await import("../src/lib/db/sheets.ts");
const { sideOf } = await import("../src/lib/dm/combatant.ts");

const NAME = "Corwin Hale";

async function table({ npc = true, withParty = true } = {}) {
  const world = await openWorld({ gameSettings: { companions: "full", ttsEnabled: false } });
  for (const name of ["Tamsin", "Osric", "Wren"]) world.addHero({ name, level: 3 });
  if (npc) {
    upsertNpc({ campaignId: world.campaignId, name: NAME, attitude: "friendly" });
    if (withParty) {
      handleNpcState(world.campaign(), JSON.stringify({ name: NAME, withParty: true }));
    }
  }
  const recruit = (name = NAME, kind = "guest") =>
    world.invoke("add_companion", { name, class: "fighter", gender: "Male", personality: "Earnest watchman.", kind });
  // Everyone of that name in the fight: on the board, and in the order.
  const bodies = (name = NAME) => {
    const fight = encounters.getActiveEncounter(world.campaignId);
    const map = getBattleMapForEncounter(fight.id);
    return {
      tokens: listTokens(map.id).filter((token) => token.name.startsWith(name)).map((token) => token.kind),
      order: fight.order.filter((entry) => entry.name.startsWith(name)).map((entry) => entry.kind),
      rows: encounters.listEnemies(fight.id).filter((row) => row.displayName.startsWith(name)),
    };
  };
  const wolvesDie = async () => {
    for (const row of encounters.listEnemies(encounters.getActiveEncounter(world.campaignId).id)) {
      if (row.slug === "wolf") encounters.patchEnemyHp(row.id, 0, "dead");
    }
    assert.ok((await world.invoke("end_encounter", { outcome: "victory" })).ok);
  };
  return { world, recruit, bodies, wolvesDie };
}

await test("a guest with a sheet, whose record says he travels with the party, takes the field once", async () => {
  const { world, recruit, bodies } = await table();
  assert.ok((await recruit()).ok);
  await world.beginFight([{ monster: "wolf" }]);
  assert.deepEqual(bodies().tokens, ["pc"], "his sheet, and no second figure");
  assert.deepEqual(bodies().order, ["pc"]);
});

await test("one with a sheet under a name his record keeps as an alias is still one", async () => {
  const { world, recruit, bodies } = await table();
  rememberNpcAlias(getNpcByName(world.campaignId, NAME).id, "Hale of the Watch");
  assert.ok((await recruit("Hale of the Watch")).ok);
  await world.beginFight([{ monster: "wolf" }]);
  assert.deepEqual(bodies().tokens, []);
  assert.deepEqual(bodies("Hale").tokens, ["pc"]);
});

await test("someone already in the fight is given no sheet in the middle of it, and joins with one after", async () => {
  for (const kind of ["guest", "party"]) {
    const { world, recruit, bodies, wolvesDie } = await table();
    await world.beginFight([{ monster: "wolf" }]);
    assert.deepEqual(bodies().tokens, ["enemy"], "he travels with them, so he is there");
    const added = await recruit(NAME, kind);
    assert.match(added.error ?? "", /already in this fight/, kind);
    assert.deepEqual(bodies().tokens, ["enemy"], kind);
    assert.deepEqual(bodies().order, ["enemy"], kind);
    assert.ok((await recruit("Dace")).ok, "a stranger still joins mid-fight");
    await wolvesDie();
    assert.ok((await recruit(NAME, kind)).ok, "and he does once it is over");
  }
});

await test("a guest who fell in the fight is dead in his own record, and is not at the next one", async () => {
  const { world, recruit, bodies, wolvesDie } = await table();
  assert.ok((await recruit()).ok);
  await world.beginFight([{ monster: "wolf" }]);
  const sheet = world.sheets().find((entry) => entry.name === NAME);
  patchSheet(sheet.id, { currentHp: 0, deathSaves: { ...sheet.deathSaves, dead: true } });
  await wolvesDie();
  assert.equal(getNpcByName(world.campaignId, NAME).state.condition, "dead");
  await world.beginFight([{ monster: "wolf" }]);
  assert.deepEqual(bodies().tokens, []);
});

await test("naming a guest of the party among the arrivals makes no double of him", async () => {
  const { world, recruit, bodies } = await table({ withParty: false });
  assert.ok((await recruit()).ok);
  await world.beginFight([{ monster: "wolf" }]);
  const added = await world.invoke("add_enemies", { enemies: [{ monster: "guard", name: NAME }] });
  assert.equal(added.ok, false, "refused");
  assert.deepEqual(bodies().tokens, ["pc"]);
});

await test("nor does naming him as the fight opens", async () => {
  const { world, recruit } = await table({ withParty: false });
  assert.ok((await recruit()).ok);
  const opened = await world.invoke("start_encounter", { enemies: [{ monster: "wolf" }, { monster: "guard", name: NAME }] });
  assert.equal(opened.ok, false, "refused");
  assert.equal(world.encounter(), null, "and no fight was started");
});

await test("one who fought before he had a record, and travels along now, comes back as one", async () => {
  const { world, bodies, wolvesDie } = await table({ npc: false });
  await world.beginFight([{ monster: "wolf" }, { monster: "guard", name: NAME }]);
  await wolvesDie();
  upsertNpc({ campaignId: world.campaignId, name: NAME, attitude: "friendly" });
  handleNpcState(world.campaign(), JSON.stringify({ name: NAME, withParty: true }));
  await world.beginFight([{ monster: "wolf" }, { monster: "guard", name: NAME }]);
  assert.equal(bodies().tokens.length, 1, JSON.stringify(bodies().tokens));
});

await test("naming someone who already stands with the party among the arrivals adds nobody", async () => {
  const { world, bodies } = await table();
  await world.beginFight([{ monster: "wolf" }]);
  await world.invoke("add_enemies", { enemies: [{ monster: "guard", name: NAME }] });
  assert.equal(bodies().tokens.length, 1);
});

await test("two different people of one first name both take the field", async () => {
  const { world, recruit, bodies } = await table();
  assert.ok((await recruit("Corwin Marsh")).ok);
  const fight = await world.beginFight([{ monster: "wolf" }]);
  assert.deepEqual(bodies().tokens, ["enemy"]);
  assert.deepEqual(bodies("Corwin Marsh").tokens, ["pc"]);
  assert.equal(sideOf(encounters.getEncounter(fight.id), "enemy", bodies().rows[0].id), "party");
});

finish();
