// Ammunition spent and gathered, and a party ally's thrown weapon
// (ammo-tally.ts, ally-thrown.ts).
//
// Arc run F107, F210: Pip shot seven arrows over the campaign and carried
// "Arrows x20" on every sheet update. That table had not switched the
// Ammunition rule on, so nothing was spent: counting is the table's choice
// and a new table starts without it. With the rule on, a shot spends a piece,
// half comes back after the fight, and the table is told.
// F114: Vesh, an ally on a guard's stat block, threw her spear 35 feet and
// kept stabbing with it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-ammo-and-thrown");
const { DEFAULT_DRAFT } = await import("../src/app/create-campaign/draft.ts");
const { listAllMessages } = await import("../src/lib/db/messages.ts");
const { thrownAway } = await import("../src/lib/dm/ally-thrown.ts");
const { setEncounterSides } = await import("../src/lib/db/encounters.ts");

await test("counting ammunition is the table's choice: a new table starts without it", () => {
  assert.equal(DEFAULT_DRAFT.variantRules.ammunition, false);
});

const world = await openWorld({ gameSettings: { variantRules: { ammunition: true } } });
const kit = await combatKit(world);
const pip = world.addHero({
  name: "Pip", class: "rogue", level: 3, maxHp: 24, proficiencies: TRAINED,
  abilities: { str: 8, dex: 16, con: 12, int: 12, wis: 12, cha: 12 },
  equipment: [{ name: "Shortbow", qty: 1 }, { name: "Arrows", qty: 20 }],
});
const arrows = () => world.sheet(pip.id).equipment.find((item) => /arrows/i.test(item.name))?.qty ?? 0;
const systemLines = () => listAllMessages(world.campaignId).filter((message) => message.authorType === "system").map((message) => message.content);

await test("seven shots leave thirteen arrows, and three come back after the fight, which the table is told", async () => {
  await kit.fight(1, { heroFaces: { [pip.id]: 19 }, enemyFace: 1 });
  const [foe] = world.enemies();
  kit.setEnemy(foe.id, { maxHp: 400, stats: { ...DUMMY } });
  kit.place(pip.id, 5, 5);
  kit.place(foe.id, 5, 10);
  for (let shot = 0; shot < 7; shot += 1) {
    kit.giveTurn(pip.id);
    const out = await kit.swing(pip.id, foe.id, [2, 1], { weapon: "Shortbow" });
    assert.equal(out.ok, true, out.error);
  }
  assert.equal(arrows(), 13);
  const before = systemLines().length;
  const ended = await world.invoke("end_encounter", { outcome: "victory" });
  assert.equal(ended.ok, true, ended.error);
  assert.equal(arrows(), 16, "half of the seven loosed, rounded down, come back");
  assert.ok(systemLines().slice(before).includes("Gathered from the field after the fight: Pip recovers 3 of the Arrows they loosed."), systemLines().slice(before).join(" | "));
});

await test("a party ally's thrown spear leaves her hand: no second use from afar, picked up when she stands by it, back after the fight", async () => {
  await kit.fight(2, { heroFaces: { [pip.id]: 3 }, enemyFace: 19 });
  const [vesh, foe] = world.enemies();
  const SPEAR = { name: "Spear", toHit: 3, damage: "1d6+1", type: "piercing", mode: "both", reach: 5, range: { normal: 20, long: 60 } };
  kit.setEnemy(vesh.id, { maxHp: 11, stats: { ...DUMMY, attacks: [SPEAR] } });
  kit.setEnemy(foe.id, { maxHp: 400, stats: { ...DUMMY } });
  // On the party's side, as one who travels with it is fielded (party-npcs-fight.ts).
  setEncounterSides(world.encounter().id, { ...world.encounter().sides, [vesh.id]: "party" });
  kit.place(vesh.id, 5, 5);
  kit.place(foe.id, 5, 9);
  kit.place(pip.id, 15, 12);
  const throwIt = async () => {
    kit.freshRound();
    world.dice(15, 3);
    const out = await world.invoke("enemy_attack", { enemyId: vesh.id, targetCharacterId: foe.id });
    world.clearDice();
    return out;
  };
  const first = await throwIt();
  assert.equal(first.ok, true, first.error);
  assert.ok(thrownAway(world.encounter(), vesh.id, "Spear"), JSON.stringify(first.result).slice(0, 500));
  assert.ok((first.result.conditionEffects ?? []).some((line) => /Spear leaves their hand: it lies by /.test(line)), JSON.stringify(first.result).slice(0, 500));
  // From where she stands, 20 feet off, the spear is not hers to use.
  const second = await throwIt();
  assert.equal(second.ok, true, second.error);
  assert.match(JSON.stringify(second.result.swings), /threw their Spear and it lies 20 ft away/);
  // Beside the creature it was thrown at, she has it again.
  kit.place(vesh.id, 5, 8);
  const third = await throwIt();
  assert.equal(third.ok, true, third.error);
  assert.ok((third.result.conditionEffects ?? []).some((line) => /picks their Spear back up/.test(line)), JSON.stringify(third.result).slice(0, 500));
  assert.equal(thrownAway(world.encounter(), vesh.id, "Spear"), null, "a stab in reach is no throw");
  // Thrown once more and left there, it comes back when the fight ends.
  kit.place(vesh.id, 5, 5);
  await throwIt();
  const before = systemLines().length;
  const ended = await world.invoke("end_encounter", { outcome: "victory" });
  assert.equal(ended.ok, true, ended.error);
  assert.ok(systemLines().slice(before).some((line) => /takes back the Spear they threw/.test(line)), systemLines().slice(before).join(" | "));
});

await test("a foe's javelins are its block's to have: nothing is tracked for the other side", async () => {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [pip.id]: 3 }, enemyFace: 19 });
  const [orc] = world.enemies();
  kit.setEnemy(orc.id, { stats: { ...DUMMY, attacks: [{ name: "Javelin", toHit: 5, damage: "1d6+3", type: "piercing", mode: "both", reach: 5, range: { normal: 30, long: 120 } }] } });
  kit.place(orc.id, 5, 5);
  kit.place(pip.id, 5, 10);
  for (let cast = 0; cast < 2; cast += 1) {
    kit.freshRound();
    world.dice(2);
    const out = await world.invoke("enemy_attack", { enemyId: orc.id, targetCharacterId: pip.id });
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    assert.doesNotMatch(JSON.stringify(out.result), /threw their Javelin/);
  }
  assert.equal(thrownAway(world.encounter(), orc.id, "Javelin"), null);
  await kit.endFight();
});

finish();
