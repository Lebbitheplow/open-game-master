// An enemy's blow on a hero says how bad it was in words
// (src/lib/dm/blow-weight-logic.ts, enemy-attack.ts). The answer used to carry
// only figures the narrator is told never to restate: 17 of a hero's 20 hit
// points went in one enemy turn and the table read "the first swing lands,
// driving her back" (2026-12-26).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-blow-weight");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const bryn = world.addHero({ name: "Bryn", class: "fighter", level: 3, abilities: { con: 14 }, proficiencies: TRAINED });

await test("A hit on a hero carries its weight in words beside the figures, and asks to be told; a miss carries none.", async () => {
  await world.beginFight([{ monster: "orc" }, { monster: "orc" }], { heroFaces: { [bryn.id]: 18 } });
  const [first, second] = world.enemies();
  kit.openField([]);
  kit.place(bryn.id, 5, 5);
  kit.place(first.id, 5, 6);
  kit.place(second.id, 4, 5);
  kit.enemyTurn(first.id);
  world.dice(1);
  const missed = await world.invoke("enemy_attack", { enemyId: first.id, targetCharacterId: bryn.id });
  assert.equal(missed.ok, true, JSON.stringify(missed));
  assert.equal(missed.result.hit, false);
  assert.equal(missed.result.weight, undefined);
  kit.enemyTurn(second.id);
  world.dice(19);
  const landed = await world.invoke("enemy_attack", { enemyId: second.id, targetCharacterId: bryn.id });
  assert.equal(landed.ok, true, JSON.stringify(landed));
  assert.equal(landed.result.hit, true);
  assert.match(String(landed.result.targetHp), /^\d+\/\d+$/);
  assert.match(String(landed.result.weight), /^(?:a light wound|a hard blow: a good part of what Bryn had left|a grave wound: most of what Bryn had left is gone)(?:; Bryn is (?:bloodied|nearly down))?\. Tell this hit, as bad as that\.$/);
});

world.close();
await finish();
