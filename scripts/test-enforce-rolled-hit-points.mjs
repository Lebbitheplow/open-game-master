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
await test("each copy rolls its own hit dice, before the group's one initiative die", async () => {
  clearDice();
  // Two hit dice for each of three goblins, then initiative for the group:
  // the hit points and the weapon a copy draws come first, since the weapon
  // is part of the name its initiative is recorded under.
  dice(1, 1, 6, 6, 3, 2, 10);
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
  dice(4, 4, 10);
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

// Rolled hit points meet phases (src/lib/bestiary/phase-logic.ts): a phase
// starts at a share of the hit points this creature rolled, the pool a phase
// brings is the number its author wrote, and a Cast NPC with phases keeps
// the block's own.
await test("a phase starts at a share of the creature's own rolled hit points, and its fresh pool is the authored number", async () => {
  const campaigns = await import("../src/lib/db/campaigns.ts");
  const route = await world.route("campaigns/[campaignId]/dm/bestiary");
  campaigns.setDmMode(world.campaignId, "human", world.owner.id);
  world.signIn(world.owner);
  const made = await route.POST(
    new Request("http://test/x", {
      method: "POST",
      body: JSON.stringify({
        from: "draft",
        desc: "",
        draft: {
          name: "Ember Wyrm", ac: 15, maxHp: 100, dexMod: 0, saveMods: {}, speed: "40", cr: 2, size: "Large", type: "dragon",
          attacks: [{ name: "Claw", toHit: 5, damage: "1d6+3", type: "slashing" }], attacksPerTurn: 1, traits: [],
          resist: "", immune: "", vulnerable: "", conditionImmune: "",
          phases: [{ name: "Molten Fury", at: 50, ac: 18 }, { name: "Last Ember", at: 0, freshHp: 30 }],
        },
      }),
    }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  assert.equal(made.status, 201, await made.clone().text());
  const slug = `homebrew:${(await made.json()).monster.id}`;
  campaigns.setDmMode(world.campaignId, "ai", world.owner.id);

  await world.invoke("end_encounter", { summary: "The fight is over." });
  // A Large creature of 100 hit points with no dice printed rolls 18d10
  // (hit-points-logic.ts hitDiceOf); eighteen 3s are 54, scaled to its block.
  clearDice();
  dice(...new Array(18).fill(3), 10);
  const started = await world.invoke("start_encounter", { enemies: [{ monster: slug }] });
  assert.equal(started.ok, true, started.error);
  const wyrm = () => enemies().find((enemy) => enemy.displayName.startsWith("Ember Wyrm"));
  assert.equal(wyrm().maxHp, 55);
  const hit = async (amount) => {
    const out = await world.invoke("damage_enemy", { enemyId: wyrm().id, amount, type: "slashing", source: "hazard" });
    assert.equal(out.ok, true, out.error);
    return out.result;
  };
  // 28 of 55 is over half of its own hit points, though far under half of
  // the block's 100: no phase yet.
  assert.equal((await hit(27)).phase, undefined);
  assert.equal(wyrm().stats.phaseIndex, undefined);
  assert.match((await hit(1)).phase, /Molten Fury/);
  assert.equal(wyrm().ac, 18);
  // The blow that drops it brings the pool its author wrote, and no die.
  clearDice();
  diceLog();
  assert.match((await hit(40)).phase, /Last Ember/);
  assert.equal(wyrm().currentHp, 30);
  assert.equal(wyrm().maxHp, 30);
  assert.deepEqual(diceLog().filter((die) => die.sides === 10), []);
  {
    const ended = await world.invoke("end_encounter", { summary: "The fight is over." });
    assert.equal(ended.ok, true, ended.error);
  }

  // The same block as one of the Cast: the block's own 100, half of it 50.
  npcs.upsertNpc({ campaignId: world.campaignId, name: "Vharr the Ember" });
  clearDice();
  diceLog();
  const cast = await world.invoke("start_encounter", { enemies: [{ monster: slug, name: "Vharr the Ember" }] });
  assert.equal(cast.ok, true, cast.error);
  const vharr = () => named("Vharr the Ember");
  assert.equal(vharr().maxHp, 100);
  assert.deepEqual(diceLog().filter((die) => die.sides === 10), []);
  const first = await world.invoke("damage_enemy", { enemyId: vharr().id, amount: 49, type: "slashing", source: "hazard" });
  assert.equal(first.result.phase, undefined);
  const second = await world.invoke("damage_enemy", { enemyId: vharr().id, amount: 1, type: "slashing", source: "hazard" });
  assert.match(second.result.phase, /Molten Fury/);
});

world.close();
finish();
