// Rolled hit points (issue 1500): each enemy entering a fight rolls its stat
// block's hit dice, so the copies of one creature are no longer clones
// (src/lib/dm/encounter-spawn.ts fieldedStats). SRD 5.1, Monsters, Hit
// Points: "A monster's hit points are presented both as a die expression
// and as an average number."
import assert from "node:assert/strict";
import { dice, clearDice, diceLog, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-rolled-hit-points");

// The suites' worlds field enemies at the block's number; this one is about
// the roll.
process.env.ENEMY_HIT_POINTS = "rolled";

const encounters = await import("../src/lib/db/encounters.ts");
const npcs = await import("../src/lib/db/npcs.ts");

const world = await openWorld({ campaign: { maxPlayers: 4, startingLevel: 3 }, gameSettings: { ttsEnabled: false } });
// Heroes enough that three goblins are a fair fight for them.
world.addHero({ name: "Kara", class: "fighter", level: 5 });
world.addHero({ name: "Brin", class: "fighter", level: 5 });
const enemies = () => encounters.listEnemies(encounters.getActiveEncounter(world.campaignId).id);
const named = (name) => enemies().find((enemy) => enemy.displayName === name);

// A goblin is 2d6 hit points, 7 on average, with the content pack and
// without it (the bundled table's goblin is Small with Constitution 10).
await test("each copy rolls its own hit dice, after the group's one initiative die", async () => {
  clearDice();
  // Initiative for the group, then two hit dice for each of three goblins.
  dice(10, 1, 1, 6, 6, 3, 2);
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 3 }] });
  assert.equal(started.ok, true, started.error);
  assert.deepEqual([1, 2, 3].map((n) => named(`Goblin ${n}`).maxHp), [2, 12, 5]);
  // It starts whole, and its own block says the same number.
  for (const goblin of enemies()) {
    assert.equal(goblin.currentHp, goblin.maxHp);
    assert.equal(goblin.stats.maxHp, goblin.maxHp);
  }
  // One initiative for the three of them, as before.
  assert.equal(new Set(enemies().map((goblin) => goblin.initiative)).size, 1);
});

await test("one who joins a fight under way rolls too", async () => {
  clearDice();
  dice(10, 4, 4);
  const added = await world.invoke("add_enemies", { enemies: [{ monster: "goblin" }] });
  assert.equal(added.ok, true, added.error);
  assert.equal(named("Goblin 4").maxHp, 8);
});

await test("a creature come back from an earlier fight keeps the hit points it rolled there", async () => {
  const before = named("Goblin 2");
  {
    const ended = await world.invoke("end_encounter", { summary: "The fight is over." });
    assert.equal(ended.ok, true, ended.error);
  }
  clearDice();
  diceLog();
  const again = await world.invoke("start_encounter", { enemies: [{ monster: "goblin", returning: before.id }] });
  assert.equal(again.ok, true, again.error);
  const back = enemies().find((enemy) => enemy.displayName.startsWith("Goblin"));
  assert.equal(back.maxHp, 12);
  // Its initiative and nothing else: no hit die is thrown for it.
  assert.deepEqual(diceLog().filter((die) => die.sides === 6), []);
  {
    const ended = await world.invoke("end_encounter", { summary: "The fight is over." });
    assert.equal(ended.ok, true, ended.error);
  }
});

await test("a Cast NPC is one person and keeps their block's hit points", async () => {
  npcs.upsertNpc({ campaignId: world.campaignId, name: "Grub the Sly" });
  clearDice();
  diceLog();
  const started = await world.invoke("start_encounter", { enemies: [{ monster: "goblin", name: "Grub the Sly" }] });
  assert.equal(started.ok, true, started.error);
  assert.equal(named("Grub the Sly").maxHp, 7);
  assert.deepEqual(diceLog().filter((die) => die.sides === 6), []);
  {
    const ended = await world.invoke("end_encounter", { summary: "The fight is over." });
    assert.equal(ended.ok, true, ended.error);
  }
});

await test("ENEMY_HIT_POINTS=average fields every copy at the block's number", async () => {
  process.env.ENEMY_HIT_POINTS = "average";
  try {
    const started = await world.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 3 }] });
    assert.equal(started.ok, true, started.error);
    assert.deepEqual(enemies().map((goblin) => goblin.maxHp), [7, 7, 7]);
  } finally {
    process.env.ENEMY_HIT_POINTS = "rolled";
  }
});

world.close();
finish();
