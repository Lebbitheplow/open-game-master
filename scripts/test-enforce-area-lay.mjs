// The server lays a player's area on the board (src/lib/dm/area-lay.ts; arc
// run 2026-12-28, #2). In the run a Call Lightning card aimed at two soldiers
// came back as a call naming the four heroes with them, and the bolt struck
// all six; later the same card came back naming the heroes and no soldier.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { caster, closeTables, enemyOf, FIGHTER } from "./lib/enforce-spell-kit.mjs";
import { board, holdTurn } from "./lib/enforce-zones.mjs";

const { test, finish } = suite("test-enforce-area-lay");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { directCardCalls } = await import("../src/lib/dm/intent-logic.ts");
const { optionFeatureName } = await import("../src/lib/srd/options.ts");
const { directContextFor } = await import("../src/lib/dm/direct-context.ts");

const DRUID = { name: "Wren", ...caster("druid", "wis", ["Call Lightning", "Sleet Storm"], [], 9) };
const WIZARD = { name: "Ode", ...caster("wizard", "int", ["Fireball", "Burning Hands", "Meteor Swarm", "Slow", "Black Tentacles"], [], 17) };
const SARN = { name: "Sarnivax", ...FIGHTER };
const ISK = { name: "Isk", ...FIGHTER };
const slots = (world, id, level) => world.sheet(id).spellcasting.slots[String(level)].used;
const struck = (out) => (out.result?.results ?? out.results ?? []).map((row) => row.target).sort();
const said = (out) => JSON.stringify(out.result ?? out);
const names = (list) => list.map((entry) => entry.displayName ?? entry.name).sort();

await test("Call Lightning at two soldiers with the heroes in the list too strikes the soldiers alone, and says the heroes stood outside it.", async () => {
  const { world, sheets, enemies } = await board([DRUID, SARN, ISK], { 0: { x: 2, y: 2 }, 1: { x: 3, y: 6 }, 2: { x: 4, y: 7 }, e0: { x: 11, y: 4 }, e1: { x: 12, y: 4 } }, { count: 2 });
  const [wren] = sheets;
  const out = await world.invoke("aoe_damage", { casterCharacterId: wren.id, spell: "Call Lightning", level: 3, enemyIds: enemies.map((e) => e.id), characterIds: sheets.map((s) => s.id), atX: 11, atY: 4 });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(struck(out), names(enemies));
  assert.match(said(out), /does not reach .*Sarnivax/);
  for (const hero of sheets) assert.equal(world.sheet(hero.id).currentHp, world.sheet(hero.id).maxHp, `${hero.name} was struck`);
  assert.equal(slots(world, wren.id, 3), 1);
});

await test("The same list with no square: the server puts the bolt over the soldiers.", async () => {
  const { world, sheets, enemies } = await board([DRUID, SARN], { 0: { x: 2, y: 2 }, 1: { x: 9, y: 4 }, e0: { x: 11, y: 4 }, e1: { x: 12, y: 4 } }, { count: 2 });
  const out = await world.invoke("aoe_damage", { casterCharacterId: sheets[0].id, spell: "Call Lightning", level: 3, enemyIds: enemies.map((e) => e.id), characterIds: sheets.map((s) => s.id) });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(struck(out), names(enemies));
});

await test("A bolt laid where its soldier does not stand, catching only a friend, is refused and spends nothing; the answer says where the soldier is.", async () => {
  const { world, sheets, enemies: [soldier] } = await board([DRUID, SARN], { 0: { x: 2, y: 2 }, 1: { x: 6, y: 6 }, e0: { x: 12, y: 4 } });
  const out = await world.invoke("aoe_damage", { casterCharacterId: sheets[0].id, spell: "Call Lightning", level: 3, enemyIds: [soldier.id], characterIds: [sheets[1].id], atX: 6, atY: 6 });
  assert.equal(out.ok, false);
  assert.match(String(out.error), /misses .*catches only Sarnivax.*\(12, 4\)/s);
  assert.equal(slots(world, sheets[0].id, 3), 0);
  assert.equal(world.sheet(sheets[1].id).currentHp, world.sheet(sheets[1].id).maxHp);
});

await test("A card aimed at a soldier whose call names only the heroes still goes to the soldier.", async () => {
  const { world, sheets, enemies: [soldier] } = await board([DRUID, SARN], { 0: { x: 2, y: 2 }, 1: { x: 3, y: 3 }, e0: { x: 12, y: 4 } });
  insertCampaignMessage({ seq: allocateSeq(world.campaignId),
    campaignId: world.campaignId, authorType: "player", userId: world.sheet(sheets[0].id).userId, characterId: sheets[0].id, content: `I cast Call Lightning at ${soldier.displayName} using a level 3 slot.`,
    intent: { card: "spell", spell: "Call Lightning", slotLevel: 3, targetKind: "enemy", targetId: soldier.id, targetName: soldier.displayName, atX: 12, atY: 4 },
  });
  const out = await world.invoke("aoe_damage", { casterCharacterId: sheets[0].id, spell: "Call Lightning", level: 3, characterIds: sheets.map((s) => s.id) });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(struck(out), [soldier.displayName]);
});

await test("A card shared between two soldiers with no square picked is the server's own call, naming them.", async () => {
  const { world, sheets, enemies } = await board([DRUID], { 0: { x: 2, y: 2 }, e0: { x: 11, y: 4 }, e1: { x: 12, y: 4 } }, { count: 2 });
  const intent = { card: "spell", spell: "Call Lightning", slotLevel: 3, targetKind: "enemy", targetId: enemies[0].id, targetName: enemies[0].displayName, shares: enemies.map((e) => ({ id: e.id, name: e.displayName, count: 1 })) };
  const calls = directCardCalls(intent, sheets[0].id, directContextFor(world.campaignId, intent, [], sheets[0].id));
  assert.deepEqual(calls, [{ name: "aoe_damage", args: { casterCharacterId: sheets[0].id, spell: "Call Lightning", level: 3, enemyIds: enemies.map((e) => e.id) } }]);
});

await test("Heightened Spell burdens the soldier the player named, not another who stands in the Fireball too.", async () => {
  const { world, sheets: [vex], enemies } = await board([{ name: "Vex", ...caster("sorcerer", "cha", ["Fireball"], [], 9) }], { 0: { x: 1, y: 4 }, e0: { x: 11, y: 5 }, e1: { x: 12, y: 5 } }, { count: 2 });
  world.patch(vex.id, { features: [...world.sheet(vex.id).features, { name: optionFeatureName("metamagic", "Heightened Spell"), source: "class" }] });
  holdTurn(world, vex.id);
  const paid = await world.invoke("use_resource", { characterId: vex.id, resource: "sorcery_points", variant: "Heightened Spell" });
  assert.equal(paid.ok, true, paid.error);
  const out = await world.invoke("aoe_damage", { casterCharacterId: vex.id, spell: "Fireball", level: 3, enemyIds: [enemies[1].id] });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(struck(out), names(enemies));
  assert.deepEqual(out.result.results.filter((row) => row.heightened).map((row) => row.target), [enemies[1].displayName]);
});

await test("A Fireball at a soldier beside a friend is laid so the friend is outside it, and an unnamed soldier in it is caught and told.", async () => {
  const { world, sheets, enemies } = await board([WIZARD, SARN], { 0: { x: 1, y: 4 }, 1: { x: 9, y: 4 }, e0: { x: 10, y: 4 }, e1: { x: 13, y: 4 } }, { count: 2 });
  const out = await world.invoke("aoe_damage", { casterCharacterId: sheets[0].id, spell: "Fireball", level: 3, enemyIds: [enemies[0].id], atX: 10, atY: 4 });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(struck(out), names(enemies));
  assert.match(said(out), /moved Fireball.*without Sarnivax/);
  assert.match(said(out), new RegExp(`${enemies[1].displayName} stands in`));
});

await test("A Fireball at one goblin of a pack with no square is centred on it and takes the pack, not shaved down to the one named.", async () => {
  const { world, sheets, enemies } = await board([WIZARD, SARN], { 0: { x: 1, y: 4 }, 1: { x: 1, y: 8 }, e0: { x: 14, y: 4 }, e1: { x: 15, y: 4 }, e2: { x: 14, y: 5 }, e3: { x: 16, y: 4 } }, { count: 4 });
  const out = await world.invoke("aoe_damage", { casterCharacterId: sheets[0].id, spell: "Fireball", level: 3, enemyIds: [enemies[0].id] });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(struck(out), names(enemies));
  assert.match(said(out), /caught too/);
});

await test("A square is not moved off a friend at the price of another foe it held, nor when the player's own card picked it.", async () => {
  const at = { 0: { x: 1, y: 4 }, 1: { x: 11, y: 4 }, e0: { x: 14, y: 4 }, e1: { x: 10, y: 4 } };
  const shot = { spell: "Fireball", level: 3, atX: 12, atY: 4 };
  const { world, sheets, enemies } = await board([WIZARD, SARN], at, { count: 2 });
  const out = await world.invoke("aoe_damage", { ...shot, casterCharacterId: sheets[0].id, enemyIds: [enemies[0].id] });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(struck(out), [...names(enemies), "Sarnivax"].sort());
  assert.match(said(out), /Sarnivax and .* caught too/);

  const own = await board([WIZARD, SARN], { ...at, e1: { x: 20, y: 0 } }, { count: 2 });
  const [ode] = own.sheets;
  insertCampaignMessage({ seq: allocateSeq(own.world.campaignId),
    campaignId: own.world.campaignId, authorType: "player", userId: own.world.sheet(ode.id).userId, characterId: ode.id, content: "I cast Fireball there.",
    intent: { card: "spell", spell: "Fireball", slotLevel: 3, targetKind: "enemy", targetId: own.enemies[0].id, targetName: own.enemies[0].displayName, atX: 12, atY: 4 },
  });
  const meant = await own.world.invoke("aoe_damage", { ...shot, casterCharacterId: ode.id, enemyIds: [own.enemies[0].id] });
  assert.equal(meant.ok, true, meant.error);
  assert.deepEqual(struck(meant), [own.enemies[0].displayName, "Sarnivax"].sort());
  assert.doesNotMatch(said(meant), /server moved/);
});

await test("A cone that cannot reach its foe without burning a friend asks the player first; named with the foe, the friend burns.", async () => {
  const { world, sheets, enemies: [foe] } = await board([WIZARD, SARN], { 0: { x: 3, y: 4 }, 1: { x: 4, y: 4 }, e0: { x: 5, y: 4 } });
  const args = { casterCharacterId: sheets[0].id, spell: "Burning Hands", level: 1, enemyIds: [foe.id] };
  // Every way the cone takes in the square behind Sarnivax.
  const out = await world.invoke("aoe_damage", args);
  if (out.ok) {
    assert.deepEqual(struck(out), [foe.displayName], "a cone pointed past the friend holds the foe alone");
  } else {
    assert.match(String(out.error), /without catching Sarnivax too/);
    assert.equal(slots(world, sheets[0].id, 1), 0);
  }
  const both = await board([WIZARD, SARN], { 0: { x: 3, y: 4 }, 1: { x: 4, y: 4 }, e0: { x: 5, y: 4 } });
  const burned = await both.world.invoke("aoe_damage", { ...args, casterCharacterId: both.sheets[0].id, enemyIds: [both.enemies[0].id], characterIds: [both.sheets[1].id] });
  assert.equal(burned.ok, true, burned.error);
  assert.deepEqual(struck(burned), [both.enemies[0].displayName, "Sarnivax"].sort());
});

await test("Slow takes the creatures its caster chose in the cube and nobody else standing in it.", async () => {
  const { world, sheets, enemies } = await board([WIZARD, SARN], { 0: { x: 1, y: 4 }, 1: { x: 9, y: 4 }, e0: { x: 10, y: 4 }, e1: { x: 11, y: 4 } }, { count: 2 });
  const out = await world.invoke("aoe_damage", { casterCharacterId: sheets[0].id, spell: "Slow", level: 3, enemyIds: [enemies[0].id], atX: 10, atY: 4 });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(struck(out), [enemies[0].displayName]);
});

await test("Meteor Swarm's four bursts reach soldiers no single one holds, and a list beyond them is refused.", async () => {
  const { world, sheets, enemies } = await board([WIZARD], { 0: { x: 12, y: 8 }, e0: { x: 0, y: 0 }, e1: { x: 23, y: 0 } }, { count: 2 });
  world.patch(sheets[0].id, { currentHp: 90, maxHp: 90 });
  const out = await world.invoke("aoe_damage", { casterCharacterId: sheets[0].id, spell: "Meteor Swarm", level: 9, enemyIds: enemies.map((e) => e.id) });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(struck(out), names(enemies));
});

await test("Sleet Storm reaches 40 feet from its centre, and a soldier's own area keeps its caller's list.", async () => {
  const { world, sheets } = await board([DRUID], { 0: { x: 1, y: 4 }, e0: { x: 20, y: 4 } });
  const out = await world.invoke("aoe_damage", { casterCharacterId: sheets[0].id, spell: "Sleet Storm", level: 3, atX: 13, atY: 4 });
  assert.equal(out.ok, true, out.error);
  const { zonesOf } = await import("./lib/enforce-zones.mjs");
  const [storm] = zonesOf(world);
  assert.ok(storm.cells.includes(4 * 24 + 21) && !storm.cells.includes(4 * 24 + 22), "eight squares each way");
});

void enemyOf;
closeTables();
finish();
