// A shot's answer says where the shooter stands (src/lib/dm/shot-distance.ts).
// A halfling shot a foe from 45 feet and the narration had him put his hand
// on it; three replies later he was "fifty feet back" (2026-12-26). An attack
// moves nobody, and the answer now says so with the distance; a swing at
// arm's length says nothing of it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-shot-distance");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const { shotDistanceWords } = await import("../src/lib/dm/shot-distance.ts");
const pip = world.addHero({ name: "Pip", class: "rogue", level: 3, abilities: { dex: 16 }, proficiencies: TRAINED, equipment: [{ name: "Shortbow", qty: 1 }, { name: "Shortsword", qty: 1 }, { name: "Arrows", qty: 20 }] });

const notesOf = (swing) => (Array.isArray(swing.result.conditionEffects) ? swing.result.conditionEffects.map(String) : []);

await test("A shot from across the board names the distance and that nobody moved; a blow at arm's length does not.", async () => {
  await world.beginFight([{ monster: "orc" }], { heroFaces: { [pip.id]: 18 } });
  const [orc] = world.enemies();
  kit.openField([]);
  kit.place(pip.id, 2, 2);
  kit.place(orc.id, 11, 2);
  const shot = await kit.swing(pip.id, orc.id, [15], { weapon: "Shortbow" });
  assert.equal(shot.ok, true, shot.error);
  assert.ok(notesOf(shot).includes(`Pip stands 45 ft from ${orc.displayName} and this attack moves nobody: tell it from there`), JSON.stringify(shot.result));
  await world.invoke("end_encounter", { outcome: "truce" });
  await world.beginFight([{ monster: "orc" }], { heroFaces: { [pip.id]: 18 } });
  const [near] = world.enemies();
  kit.openField([]);
  kit.place(pip.id, 5, 5);
  kit.place(near.id, 5, 6);
  const stab = await kit.swing(pip.id, near.id, [15], { weapon: "Shortsword" });
  assert.equal(stab.ok, true, stab.error);
  assert.ok(!notesOf(stab).some((note) => /stands \d+ ft from/.test(note)), JSON.stringify(stab.result));
});

await test("Close work is told as close work.", () => {
  assert.equal(shotDistanceWords("Pip", "the thrall", 10), null);
  assert.equal(shotDistanceWords("Pip", "the thrall", 15), "Pip stands 15 ft from the thrall and this attack moves nobody: tell it from there");
});

world.close();
await finish();
