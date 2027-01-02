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
const { companionNpcFor } = await import("../src/lib/db/companion-npcs.ts");
const { companionDeparture, saveDeparture } = await import("../src/lib/db/companion-departures.ts");
const { buildPet } = await import("../src/lib/dm/pet-build.ts");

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

const start = (world, enemies) => world.invoke("start_encounter", { enemies });

await test("nor is one of the party fielded as a foe by a first name alone", async () => {
  const { world, recruit } = await table({ npc: false });
  assert.ok((await recruit("Corwin Hale", "party")).ok);
  assert.ok((await recruit("Captain Osmund Vray")).ok);
  world.addHero({ name: "Durgan Ironvale", level: 3 });
  for (const [name, whole] of [["Corwin", "Corwin Hale"], ["durgan", "Durgan Ironvale"], ["Osmund", "Captain Osmund Vray"]]) {
    const opened = await start(world, [{ monster: "wolf" }, { monster: "guard", name }]);
    assert.ok((opened.error ?? "").startsWith(whole), `${name}: ${opened.error}`);
    assert.equal(world.encounter(), null);
  }
  const opened = await start(world, [{ monster: "wolf" }, { monster: "guard", name: "Captain" }, { monster: "guard", name: "Corwin Marsh" }, { monster: "guard", name: "Hale" }, { monster: "bandit", name: "Durgan", count: 2 }]);
  assert.ok(opened.ok, `a title, a whole name of their own, a family name and a group are nobody of the party: ${opened.error}`);
  const added = await world.invoke("add_enemies", { enemies: [{ monster: "guard", name: "Corwin" }] });
  assert.equal(added.ok, false, "nor as the fight goes on");
});

await test("someone the Cast knows by that first name alone is a person of their own", async () => {
  const { world, recruit, bodies } = await table({ npc: false });
  assert.ok((await recruit("Corwin Hale")).ok);
  upsertNpc({ campaignId: world.campaignId, name: "Corwin", attitude: "hostile" });
  const opened = await start(world, [{ monster: "guard", name: "Corwin" }]);
  assert.ok(opened.ok, opened.error);
  assert.deepEqual(bodies("Corwin").tokens.sort(), ["enemy", "pc"]);
});

await test("he is found under the other ways a roster can name him: as the monster, and as the row he fought on before", async () => {
  const { world, recruit, wolvesDie } = await table({ withParty: false });
  await world.beginFight([{ monster: "wolf" }, { monster: "guard", name: NAME }]);
  const row = world.enemies().find((enemy) => enemy.displayName === NAME);
  await wolvesDie();
  assert.ok((await recruit()).ok);
  for (const asked of [{ monster: NAME }, { monster: "guard", returning: row.id }]) {
    const opened = await start(world, [{ monster: "wolf" }, asked]);
    assert.equal(opened.ok, false, JSON.stringify(asked));
    assert.match(opened.error, /travels with the party/, JSON.stringify(asked));
    assert.equal(world.encounter(), null);
  }
});

await test("nor is the GM told to send a name the engine then refuses: a guest no stat block answers to", async () => {
  const { world, recruit } = await table({ npc: false });
  assert.ok((await recruit("Odalind Vay")).ok);
  const opened = await start(world, [{ monster: "Odalind Vay" }]);
  assert.match(opened.error ?? "", /travels with the party/);
});

await test("a hero of the party is no creature of the fight either, nor is a hero's beast", async () => {
  const { world } = await table({ npc: false });
  const [tamsin] = world.sheets();
  world.patch(tamsin.id, { pets: [buildPet(world.sheet(tamsin.id), { kind: "other", form: "Mastiff", name: "Brann" })] });
  assert.match((await start(world, [{ monster: "guard", name: "Osric" }])).error ?? "", /Osric is a player's character/);
  assert.match((await start(world, [{ monster: "mastiff", name: "Brann" }])).error ?? "", /Brann goes with Tamsin/);
});

await test("a beast the Cast has a record of stands beside its owner once", async () => {
  const { world, bodies } = await table({ npc: false });
  upsertNpc({ campaignId: world.campaignId, name: "Brann", attitude: "friendly" });
  handleNpcState(world.campaign(), JSON.stringify({ name: "Brann", withParty: true }));
  const [tamsin] = world.sheets();
  world.patch(tamsin.id, { pets: [buildPet(world.sheet(tamsin.id), { kind: "other", form: "Mastiff", name: "Brann" })] });
  await world.beginFight([{ monster: "wolf" }]);
  assert.deepEqual(bodies("Brann").tokens, ["npc"], "the token its owner's sheet puts down");
  assert.deepEqual(bodies("Brann").rows, []);
});

await test("a companion who turned on the party is fielded by name as their own sheet, and by no other creature's block", async () => {
  const turned = async () => {
    const at = await table({ npc: false });
    assert.ok((await at.recruit("Vesh", "party")).ok);
    const vesh = at.world.sheets().find((sheet) => sheet.name === "Vesh");
    const npc = companionNpcFor(vesh);
    saveDeparture(npc.id, { ...companionDeparture(npc.id), turned: { response: "confront", at: 0 } });
    return { ...at, vesh };
  };
  const reskinned = await start((await turned()).world, [{ monster: "guard", name: "Vesh" }]);
  assert.match(reskinned.error ?? "", /send monster "Vesh"/);
  const { world, bodies, vesh } = await turned();
  const opened = await start(world, [{ monster: "Vesh", name: "Vesh" }]);
  assert.ok(opened.ok, opened.error);
  assert.deepEqual(bodies("Vesh").tokens, ["pc"]);
  assert.deepEqual(bodies("Vesh").rows, []);
  assert.equal(sideOf(world.encounter(), "pc", vesh.id), "foe");
});

await test("a companion who fell may rise as something else", async () => {
  const { world, recruit } = await table({ npc: false });
  assert.ok((await recruit("Dace", "party")).ok);
  const dace = world.sheets().find((sheet) => sheet.name === "Dace");
  patchSheet(dace.id, { currentHp: 0, deathSaves: { ...dace.deathSaves, dead: true } });
  const opened = await start(world, [{ monster: "zombie", name: "Dace" }]);
  assert.ok(opened.ok, opened.error);
});

await test("a guest called only Guard keeps no guard out of a fight, nor do guards on the board keep the party's Guard off it", async () => {
  const guest = await table({ npc: false });
  assert.ok((await guest.recruit("Guard")).ok);
  const opened = await start(guest.world, [{ monster: "guard" }]);
  assert.ok(opened.ok, opened.error);
  const friend = await table({ npc: false });
  upsertNpc({ campaignId: friend.world.campaignId, name: "Guard", attitude: "friendly" });
  handleNpcState(friend.world.campaign(), JSON.stringify({ name: "Guard", withParty: true }));
  await friend.world.beginFight([{ monster: "guard", count: 2 }]);
  const fight = friend.world.encounter();
  const beside = friend.world.enemies().filter((row) => sideOf(fight, "enemy", row.id) === "party");
  assert.equal(beside.length, 1, "the friend stands with the party");
});

await test("the same person is given no second sheet: not as a guest twice, and not as a member while a guest", async () => {
  const { world, recruit } = await table();
  rememberNpcAlias(getNpcByName(world.campaignId, NAME).id, "Hale of the Watch");
  assert.ok((await recruit()).ok);
  assert.match((await recruit()).error ?? "", /at this table already/);
  assert.match((await recruit("Hale of the Watch")).error ?? "", /at this table already/);
  assert.match((await recruit(NAME, "party")).error ?? "", /dismiss_companion/);
  const guest = world.sheets().find((sheet) => sheet.name === NAME);
  assert.ok((await world.invoke("dismiss_companion", { characterId: guest.id })).ok);
  assert.ok((await recruit(NAME, "party")).ok, "and a member once the guest is sent off");
  assert.match((await recruit(NAME, "party")).error ?? "", /at this table already/);
  assert.equal(world.sheets().filter((sheet) => sheet.name === NAME).length, 1);
});

await test("a guest beaten senseless is senseless in his record, and one brought round is on his feet in it", async () => {
  const { world, recruit, wolvesDie } = await table();
  const fought = async (name, after) => {
    assert.ok((await recruit(name)).ok);
    await world.beginFight([{ monster: "wolf" }]);
    patchSheet(world.sheets().find((sheet) => sheet.name === name).id, { currentHp: after });
    await wolvesDie();
    return getNpcByName(world.campaignId, NAME).state.condition;
  };
  assert.equal(await fought(NAME, 0), "unconscious");
  assert.equal(await fought(NAME, 5), "up");
  rememberNpcAlias(getNpcByName(world.campaignId, NAME).id, "Hale of the Watch");
  assert.equal(await fought("Hale of the Watch", 0), "unconscious", "under an alias too");
});

finish();
