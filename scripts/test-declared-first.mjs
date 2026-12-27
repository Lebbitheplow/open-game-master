// "Rage, then the greataxe": a rage the player declared is entered before
// the swing, whatever order the GM's calls come in (declared-first.ts).
//
// Arc run F46, turn 455c33: the player wrote "Rage (bonus action), then the
// greataxe". The model called pc_attack first and use_resource Rage after,
// so the hit lost the rage's +2 (13 where 15 was due).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-declared-first");
const world = await openWorld();
const kit = await combatKit(world);

const grusha = world.addHero({
  name: "Grusha", class: "barbarian", level: 2, maxHp: 30, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 },
  equipment: [{ name: "Greataxe", qty: 1 }],
});
const raging = () => world.sheet(grusha.id).conditions.includes("raging");
const rageUses = () => world.sheet(grusha.id).resources.rage.used;

async function stage(line) {
  await kit.endFight();
  world.patch(grusha.id, { resources: { ...world.sheet(grusha.id).resources, rage: { max: 2, used: 0 } } });
  await kit.fight(1, { heroFaces: { [grusha.id]: 19 }, enemyFace: 1 });
  const [foe] = world.enemies();
  kit.place(grusha.id, 5, 5);
  kit.place(foe.id, 5, 6);
  world.say("dm", "The drowned sailor comes up out of the black water.");
  if (line) {
    world.say("player", line, grusha);
  }
  return foe;
}

await test("the run's line: the swing is a raging one though pc_attack came first", async () => {
  const foe = await stage("Rage (bonus action), then the greataxe");
  assert.equal(raging(), false);
  // d20 15, the greataxe's d12 a 6: 6 + STR 3 + rage 2 = 11.
  const swing = await kit.swing(grusha.id, foe.id, [15, 6], { weapon: "Greataxe" });
  assert.equal(swing.ok, true, swing.error);
  assert.equal(raging(), true);
  assert.equal(rageUses(), 1);
  assert.equal(world.encounter().turnBudget.bonusUsed, true);
  assert.equal(swing.damage.total, 6 + 3 + 2, swing.damage.expression);
  assert.match(swing.result.enteredFirst, /Grusha's player declared Rage before this attack, so the server entered it first/);
});

await test("no word of Rage, no rage; and a player who turns it down is not put in one", async () => {
  let foe = await stage("I swing the greataxe at it.");
  let swing = await kit.swing(grusha.id, foe.id, [15, 6], { weapon: "Greataxe" });
  assert.equal(swing.ok, true, swing.error);
  assert.equal(raging(), false);
  assert.equal(swing.damage.total, 6 + 3);
  assert.equal(swing.result.enteredFirst, undefined);

  foe = await stage("No Rage this time, I'm saving it. Just the greataxe.");
  swing = await kit.swing(grusha.id, foe.id, [15, 6], { weapon: "Greataxe" });
  assert.equal(swing.ok, true, swing.error);
  assert.equal(raging(), false, "a rage the player turned down was entered");
  assert.equal(rageUses(), 0);
});

await test("already raging, or the bonus action spent: nothing more is entered", async () => {
  const foe = await stage("Rage, then the greataxe!");
  world.patch(grusha.id, { conditions: ["raging"] });
  const swing = await kit.swing(grusha.id, foe.id, [15, 6], { weapon: "Greataxe" });
  assert.equal(swing.ok, true, swing.error);
  assert.equal(rageUses(), 0);
  assert.equal(swing.result.enteredFirst, undefined);
  await kit.endFight();
});

finish();
