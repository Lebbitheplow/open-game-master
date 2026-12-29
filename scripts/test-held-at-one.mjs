// A feature that keeps a hero on their feet at 1 hit point is told: in the
// result of the attack that would have dropped them, and to the table
// (pc-damage.ts, enemy-attack.ts).
//
// Arc run F105: Grusha's Relentless Endurance was spent on a 17 point hit
// (13 hit points left, held at 1) and neither the tool result nor any
// message said so; "used: 1" on the sheet was all. Death Ward, Undying
// Sentinel and Relentless Rage went through the same gap in the attack's
// result.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-held-at-one");
const world = await openWorld();
const kit = await combatKit(world);
const { listAllMessages } = await import("../src/lib/db/messages.ts");

const grusha = world.addHero({
  name: "Grusha", class: "barbarian", level: 2, race: "half_orc", maxHp: 30, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 8, wis: 10, cha: 10 },
  equipment: [{ name: "Greataxe", qty: 1 }],
});
const SLAM = { name: "Slam", toHit: 9, damage: "17", type: "bludgeoning" };
const systemLines = () => listAllMessages(world.campaignId).filter((message) => message.authorType === "system").map((message) => message.content);

async function stage(patch) {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [grusha.id]: 3 }, enemyFace: 19 });
  const [foe] = world.enemies();
  kit.setEnemy(foe.id, { stats: { ...DUMMY, attacks: [SLAM] } });
  kit.place(grusha.id, 5, 5);
  kit.place(foe.id, 5, 6);
  world.patch(grusha.id, { ac: 5, acOverride: true, currentHp: 13, ...patch });
  return foe;
}

async function slam(foe) {
  world.dice(15);
  const out = await world.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: grusha.id });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  return out.result;
}

await test("Relentless Endurance: the swing's result says it, the table reads it, and the use is spent", async () => {
  const foe = await stage({ resources: { ...world.sheet(grusha.id).resources, relentless_endurance: { max: 1, used: 0 } }, conditions: [] });
  const before = systemLines().length;
  const result = await slam(foe);
  const sheet = world.sheet(grusha.id);
  assert.equal(sheet.currentHp, 1);
  assert.equal(sheet.resources.relentless_endurance.used, 1);
  assert.match(result.swings[0].heldUp ?? "", /Relentless Endurance holds them at 1 HP\. The feature is now spent until a long rest\./, JSON.stringify(result).slice(0, 500));
  const said = systemLines().slice(before);
  assert.ok(
    said.includes("Grusha should have fallen: Relentless Endurance holds them at 1 hit point. It is spent until a long rest."),
    said.join(" | "),
  );
});

await test("with the use gone the next such blow drops her, and nothing claims a hold", async () => {
  const foe = await stage({ resources: { ...world.sheet(grusha.id).resources, relentless_endurance: { max: 1, used: 1 } }, conditions: [] });
  const before = systemLines().length;
  const result = await slam(foe);
  assert.equal(world.sheet(grusha.id).currentHp, 0);
  assert.equal(result.swings[0].heldUp, undefined);
  assert.equal(result.dropped, true);
  assert.ok(!systemLines().slice(before).some((line) => /holds them at/.test(line)));
});

await test("Death Ward is told the same way", async () => {
  const foe = await stage({
    resources: { ...world.sheet(grusha.id).resources, relentless_endurance: { max: 1, used: 1 } },
    conditions: ["death ward"],
  });
  const before = systemLines().length;
  const result = await slam(foe);
  assert.equal(world.sheet(grusha.id).currentHp, 1);
  assert.match(result.swings[0].heldUp ?? "", /Death Ward holds Grusha at 1 HP/);
  assert.ok(systemLines().slice(before).includes("Death Ward holds Grusha at 1 hit point, and the spell ends."));
});

await kit.endFight();
finish();
