// A creature of the party fills the space its size gives it (arc run
// 2026-12-28): a rogue polymorphed into a Huge tyrannosaurus at (7,9) was
// measured from one square, 15 feet from a foe at (10,8) it stood against,
// and its bite was refused.
//
// SRD 5.1: Space ("Large 10 by 10 ft., Huge 15 by 15 ft."); Squeezing into a
// Smaller Space.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { board, holdTurn, tokenOf } from "./lib/enforce-zones.mjs";

const { test, finish } = suite("test-enforce-form-space");
const { wildShapeRecord, findShapeForm } = await import("../src/lib/srd/beast-forms.ts");
const { characterFootprint, tilesApart } = await import("../src/lib/dm/board-reach.ts");
const { sheetSize, lineageSize } = await import("../src/lib/srd/index.ts");
const { settleSqueezing } = await import("../src/lib/dm/token-state.ts");
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const { getBattleMapForEncounter, listTokens, setBattleMapTerrain } = await import("../src/lib/db/battle-maps.ts");

const DRUID = (level = 5) => ({ name: "Wren", class: "druid", subclass: "Circle of the Moon", level, maxHp: 40, resources: { wild_shape: { max: 2, used: 0 } } });
const worn = (name, kind = "wildshape") => wildShapeRecord(findShapeForm(name), { kind, abilities: findShapeForm(name).abilities });
const at = (world, id) => { const token = tokenOf(world, id); return [token.x, token.y]; };

await test("A tyrannosaurus stands on nine squares: the foe its flank touches is bitten, and the board draws it that size.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await board([{ class: "rogue", level: 7, maxHp: 40 }], { 0: { x: 7, y: 5 }, e0: { x: 10, y: 5 } });
  world.patch(hero.id, { wildShape: worn("Tyrannosaurus Rex", "polymorph") });
  assert.equal(characterFootprint(hero.id), 3);
  assert.equal(tilesApart(tokenOf(world, hero.id), tokenOf(world, foe.id)), 1);
  assert.equal(buildPlayerMapView(world.campaignId, world.sheet(hero.id).userId).tokenFootprint[tokenOf(world, hero.id).id], 3);
  holdTurn(world, hero.id);
  const bite = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: foe.id, weapon: "Bite" });
  assert.equal(bite.ok, true, bite.error);
  // Back in their own body they fill one square again.
  world.patch(hero.id, { wildShape: null });
  assert.equal(characterFootprint(hero.id), 1);
  world.close();
});

await test("A form worn before its size was kept is looked up by its name.", async () => {
  const { world, sheets: [hero] } = await board([DRUID()], { 0: { x: 5, y: 5 }, e0: { x: 15, y: 5 } });
  const { size: _size, traitNames: _names, ...old } = worn("Brown Bear");
  void _size; void _names;
  world.patch(hero.id, { wildShape: old });
  assert.equal(characterFootprint(hero.id), 2);
  world.close();
});

await test("Wild Shape into a bear takes its four squares: over the druid's own where they are clear, beside a friend and never on them.", async () => {
  const { world, sheets: [druid, friend] } = await board([DRUID(), { class: "fighter", level: 5 }], { 0: { x: 5, y: 5 }, 1: { x: 6, y: 5 }, e0: { x: 15, y: 5 } });
  holdTurn(world, druid.id);
  const out = await world.invoke("use_resource", { characterId: druid.id, resource: "Wild Shape", form: "Brown Bear" });
  assert.equal(out.ok, true, out.error);
  const [x, y] = at(world, druid.id);
  const mine = [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].map(String);
  assert.ok(mine.includes("5,5"), `the bear left the druid's square: ${x},${y}`);
  assert.ok(!mine.includes(String(at(world, friend.id))), "the bear stands on a friend");
  assert.equal(sheetSize(world.sheet(druid.id)), "Large");
  assert.equal(lineageSize(world.sheet(druid.id)), "Medium");
  world.close();
});

await test("Conjured dire wolves arrive on four squares each, none shared.", async () => {
  const { world, sheets: [druid] } = await board([{ ...DRUID(6), spellcasting: { ability: "wis", slots: { 3: { max: 3, used: 0 } }, known: [], prepared: ["Conjure Animals"], cantrips: [] } }], { 0: { x: 5, y: 5 }, e0: { x: 15, y: 5 } });
  holdTurn(world, druid.id);
  const out = await world.invoke("cast_buff", { characterId: druid.id, spell: "Conjure Animals", variant: "dire wolf" });
  assert.equal(out.ok, true, out.error);
  const taken = new Map();
  for (const made of out.result.summoned) {
    assert.equal(characterFootprint(made.characterId), 2);
    const [x, y] = at(world, made.characterId);
    for (const square of [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1], ].map(String)) {
      assert.ok(!taken.has(square), `${made.name} shares ${square} with ${taken.get(square)}`);
      taken.set(square, made.name);
    }
  }
  assert.ok(!taken.has(String(at(world, druid.id))));
  world.close();
});

await test("A bear in a passage one square wide squeezes through, and is out of it once back in open ground or in its own body.", async () => {
  const { world, sheets: [druid] } = await board([DRUID()], { 0: { x: 5, y: 5 }, e0: { x: 15, y: 5 } });
  world.patch(druid.id, { wildShape: worn("Brown Bear") });
  const map = getBattleMapForEncounter(world.encounter().id);
  const rows = map.terrain.match(new RegExp(`.{${map.width}}`, "g"));
  // A wall below the row the bear stands in: one square of height is left.
  setBattleMapTerrain(map.id, rows.map((row, y) => (y === 6 || y === 4 ? "#".repeat(map.width) : row)).join(""));
  settleSqueezing(world.campaignId);
  assert.ok(world.sheet(druid.id).conditions.includes("squeezing"));
  holdTurn(world, druid.id);
  const reachable = buildPlayerMapView(world.campaignId, world.sheet(druid.id).userId).reachable;
  assert.ok(reachable.includes(5 * map.width + 7), "a bear in a passage cannot move along it");
  world.patch(druid.id, { wildShape: null });
  settleSqueezing(world.campaignId);
  assert.ok(!world.sheet(druid.id).conditions.includes("squeezing"));
  assert.ok(listTokens(map.id).length);
  world.close();
});

finish();
