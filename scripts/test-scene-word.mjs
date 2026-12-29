// A scene word the catalogue does not hold never refuses a fight
// (src/lib/dm/scene-word-logic.ts).
//
// Arc run F42: start_encounter with scene "underdark" was refused, "Unknown
// scene", and the whole fight had to be sent again as "dungeon". The scene
// only picks the ground and the sound.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-scene-word");
const { sceneFromWord } = await import("../src/lib/dm/scene-word-logic.ts");
const { sceneIds } = await import("../src/lib/ambience/catalog.ts");
const KNOWN = sceneIds();

await test("a scene of the catalogue is itself, however it is spaced or cased", () => {
  assert.deepEqual(sceneFromWord("dungeon", KNOWN), { scene: "dungeon", note: null });
  assert.deepEqual(sceneFromWord("Deep Forest", KNOWN), { scene: "deep_forest", note: null });
  assert.deepEqual(sceneFromWord(undefined, KNOWN), { scene: undefined, note: null });
});

await test("a near word is the scene it means, and every near word maps onto a real scene", () => {
  assert.deepEqual(sceneFromWord("underdark", KNOWN), { scene: "cave", note: 'Scene "underdark" was read as "cave".' });
  for (const word of ["cavern", "catacombs", "undercroft", "chapel", "woods", "docks", "castle", "village"]) {
    const read = sceneFromWord(word, KNOWN);
    assert.ok(read.scene && KNOWN.includes(read.scene), `${word} -> ${read.scene}`);
  }
});

await test("any other word is left out with a note, never refused", () => {
  const read = sceneFromWord("the drowned bell chamber", KNOWN);
  assert.equal(read.scene, undefined);
  assert.match(read.note, /^"the drowned bell chamber" is no scene the board knows, so the fight opened on the place's own ground\. Scenes: dungeon, cave, /);
});

const world = await openWorld();
const kit = await combatKit(world);
// The AI GM's door, as its turn calls it: a person at the console picks the
// ground from a list, which the console's own form holds them to.
const { applyEncounterCall } = await import("../src/lib/dm/encounter-tools.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const asModel = (args) => {
  const sheets = world.sheets();
  return applyEncounterCall(world.campaign(), createDmTurn(world.campaignId, []), "start_encounter", JSON.stringify(args), sheets, new Map(sheets.map((sheet) => [sheet.id, sheet]))).result;
};
world.addHero({ name: "Pip", class: "rogue", level: 3, maxHp: 24, proficiencies: TRAINED });

await test("the run's call opens the fight underground", async () => {
  const { getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
  const started = asModel({ enemies: [{ monster: "goblin" }], scene: "underdark" });
  assert.equal(started.ok, true, started.error);
  assert.equal(started.scene, 'Scene "underdark" was read as "cave".');
  assert.equal(getBattleMapForEncounter(world.encounter().id).outdoors, false);
  await kit.endFight();
  const odd = asModel({ enemies: [{ monster: "goblin" }], scene: "somewhere strange" });
  assert.equal(odd.ok, true, odd.error);
  assert.match(odd.scene, /is no scene the board knows/);
  await kit.endFight();
});

finish();
