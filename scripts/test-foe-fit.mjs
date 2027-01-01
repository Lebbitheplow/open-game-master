// A refused roster carries the call that passes, with the story's foe in it
// (src/lib/dm/foe-fit-logic.ts). Live openings of 2026-12-31: "hook horror"
// and "yeti" were unknown, four ghouls were 100 XP over the ceiling with no
// word that three fit, and an assassin came back as a bandit. Every call a
// refusal writes is sent here as written, and opens the fight the first time;
// the ceiling itself is as it was.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-foe-fit");
const world = await openWorld();
const { nearestCreatures, smallerRoster, weakerLike } = await import("../src/lib/dm/foe-fit-logic.ts");
const { encounterCeiling, evaluateEncounter } = await import("../src/lib/srd/encounter-math.ts");
const { SRD_CREATURES } = await import("../src/lib/srd/srd-creatures.ts");
const { listEnemies } = await import("../src/lib/db/encounters.ts");

// The party of the live openings: a ceiling of 1,500.
const LEVELS = [3, 3, 3];
for (const name of ["Avery", "Bram", "Cora"]) {
  world.addHero({ name, class: "fighter", level: 3, maxHp: 30 });
}
const CEILING = encounterCeiling("normal", evaluateEncounter(LEVELS, [1]).thresholds.deadly);

// Every {"monster": ...} a refusal writes, as it writes it.
const written = (error) => [...error.matchAll(/\{"monster":"(?!<)[^}]*\}/g)].map((match) => JSON.parse(match[0]));
const start = (enemies) => world.invoke("start_encounter", { enemies, summary: "test" });
async function foesOf(enemies) {
  const opened = await start(enemies);
  assert.equal(opened.ok, true, `${JSON.stringify(enemies)} was refused: ${opened.error}`);
  const names = listEnemies(world.encounter().id).map((enemy) => enemy.displayName);
  await world.invoke("end_encounter", { outcome: "victory" });
  return names;
}

await test("Four ghouls are over the ceiling: three pass, or four on a weaker block under the name", async () => {
  assert.equal(CEILING, 1500);
  const refused = await start([{ monster: "ghoul", count: 4 }]);
  assert.match(refused.error, /Too deadly for this party: adjusted XP 1600 vs an allowed ceiling of 1500/);
  assert.match(refused.error, /3 of these 4 fit/);
  assert.doesNotMatch(refused.error, /Good picks/, "the picks are an invitation to change the foe");
  const [fewer, weaker] = written(refused.error);
  assert.deepEqual(fewer, { monster: "ghoul", name: "Ghoul", count: 3 });
  assert.equal((await foesOf([fewer])).length, 3);
  assert.deepEqual([weaker.name, weaker.count, weaker.monster], ["Ghoul", 4, "skeleton"]);
  assert.deepEqual(await foesOf([weaker]), ["Ghoul 1", "Ghoul 2", "Ghoul 3", "Ghoul 4"]);
});

await test("A lone foe past the party keeps its name on a weaker block of its kind", async () => {
  const refused = await start([{ monster: "assassin" }]);
  const [weaker] = written(refused.error);
  assert.equal(weaker.name, "Assassin");
  assert.equal(SRD_CREATURES.find((creature) => creature.slug === weaker.monster).type.split(" ")[0], "humanoid");
  assert.notEqual(weaker.monster, "werewolf", "a shapechanger is no assassin");
  assert.deepEqual(await foesOf([weaker]), ["Assassin"]);
});

await test("A kind with nobody weaker in the book is made up at the challenge that fits", () => {
  const refusal = smallerRoster([1, 1, 1], 375, [{ slug: "ogre", name: "Ogre", cr: 2, type: "giant" }]);
  assert.deepEqual(written(refusal), [{ monster: "Lesser Ogre", name: "Ogre", cr: 1 }]);
});

await test("Beside others it is the strongest that changes, and the others go as they were", async () => {
  const guards = { monster: "bandit", count: 2 };
  const refused = await start([{ monster: "assassin", name: "The Grey Lady" }, guards]);
  assert.match(refused.error, /Send the others beside it as they were/);
  const [weaker] = written(refused.error);
  assert.equal(weaker.name, "The Grey Lady");
  assert.equal((await foesOf([weaker, guards])).length, 3);
});

await test("A creature made up with a challenge too high is told the challenge that passes", async () => {
  const refused = await start([{ monster: "hook horror", cr: 5, count: 2 }]);
  const [lower] = written(refused.error);
  assert.deepEqual([lower.monster, lower.count], ["hook horror", 2]);
  assert.ok(lower.cr < 5);
  assert.equal((await foesOf([lower])).length, 2);
});

await test("A name no book here has can fight under it, on its own rating or a real block", async () => {
  for (const [monster, count] of [["cave fisher", 2], ["yeti", 2], ["carrion_stalker", 1]]) {
    const refused = await start([{ monster, ...(count > 1 ? { count } : {}) }]);
    assert.match(refused.error, new RegExp(`^Unknown monster "${monster}"\\.`));
    const [made] = written(refused.error);
    assert.equal(made.monster, monster);
    assert.equal(made.count ?? 1, count);
    assert.equal((await foesOf([made])).length, count);
  }
  const refused = await start([{ monster: "deep crawler" }]);
  assert.match(refused.error, /\{"monster":"<nearest real creature>","name":"Deep Crawler"\} gives it a real creature's block/);
  assert.match(refused.error, /Good blocks for this world: /);
});

await test("A name near a real creature is offered that creature's block, under the story's name", async () => {
  const refused = await start([{ monster: "crypt ghouls", count: 2 }]);
  const [real] = written(refused.error);
  assert.deepEqual(real, { monster: "ghoul", name: "Crypt Ghouls", count: 2 });
  assert.equal((await foesOf([real])).length, 2);
  const near = (name) => nearestCreatures(name, SRD_CREATURES);
  assert.equal(near("gobln")[0], "goblin");
  assert.equal(near("goblin shaman")[0], "goblin");
  assert.equal(near("cave troll")[0], "troll");
  assert.equal(near("frost-wolf")[0], "wolf");
  assert.deepEqual(near("hook horror"), []);
  assert.deepEqual(near("yeti"), []);
});

await test("A roster of several is sent back whole, with the unknown one put right", async () => {
  const refused = await start([{ monster: "ogre" }, { monster: "deep crawler" }]);
  assert.match(refused.error, /send the whole list again with this one put right, not left out/);
});

await test("Reinforcements too many are told how many pass beside those who stand", async () => {
  assert.equal((await start([{ monster: "ghoul", count: 2 }])).ok, true);
  const refused = await world.invoke("add_enemies", { enemies: [{ monster: "ghoul", count: 3 }] });
  assert.match(refused.error, /Too deadly: with these reinforcements/);
  const [fewer] = written(refused.error);
  const added = await world.invoke("add_enemies", { enemies: [fewer] });
  assert.equal(added.ok, true, added.error);
  const unknown = await world.invoke("add_enemies", { enemies: [{ monster: "grue" }] });
  assert.match(unknown.error, /^Unknown monster "grue"\. It can still fight under that name/);
  await world.invoke("end_encounter", { outcome: "victory" });
});

await test("No call is written that would be refused again, at any size of party, and the ceiling is the one there was", () => {
  for (const levels of [[1], [1, 1], [3, 3, 3], [5, 5, 5, 5], [12, 12]]) {
    const ceiling = encounterCeiling("normal", evaluateEncounter(levels, [0]).thresholds.deadly);
    for (const creature of SRD_CREATURES) {
      for (const count of [1, 2, 5]) {
        const roster = Array.from({ length: count }, () => ({ slug: creature.slug, name: creature.name, cr: creature.cr, type: creature.type }));
        if (evaluateEncounter(levels, roster.map((foe) => foe.cr)).adjustedXp <= ceiling) continue;
        for (const entry of written(smallerRoster(levels, ceiling, roster))) {
          const cr = entry.cr ?? SRD_CREATURES.find((other) => other.slug === entry.monster).cr;
          assert.ok(evaluateEncounter(levels, new Array(entry.count ?? 1).fill(cr)).adjustedXp <= ceiling, `${creature.name} x${count} for ${levels}: ${JSON.stringify(entry)}`);
        }
      }
    }
  }
  assert.equal(weakerLike({ slug: "ghoul", cr: 1 }, 0.5).slug, "skeleton");
});

await test("People of the Cast, sheets and mounts are left to the refusals that speak of them", () => {
  assert.equal(smallerRoster(LEVELS, CEILING, [{ slug: "custom", name: "Sister Anne", cr: 9, fixed: true }]), "");
  assert.equal(smallerRoster(LEVELS, CEILING, [{ slug: "knight", name: "Knight", cr: 9, paired: true }]), "");
});

world.close();
finish();
