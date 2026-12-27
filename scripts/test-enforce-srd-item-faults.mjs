// Magic items whose own text the engines did not play (SRD 5.1, Magic Items).
//
// Each check names the item and quotes the words it holds the engine to. The
// rows come from the generated table (src/lib/classes/magic-items.json), so
// the suite reads the same with and without a content pack.
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-srd-item-faults");
const world = await openWorld({ campaign: { maxPlayers: 6 }, gameSettings: { dicePolicy: "real_allowed", dmMode: "human" } });
const kit = await combatKit(world);
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { acBreakdownFor } = await import("../src/lib/srd/index.ts");
const { magicItemLine } = await import("../src/lib/dm/item-summary.ts");
const pendingRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
const usageRoute = await world.route("campaigns/[campaignId]/sheet/usage");

const LEVEL = 5;
const PB = 3;
// Strength 16, Dexterity 14: +6 to hit and +3 damage with a plain weapon.
const hero = world.addHero({
  name: "Kara", class: "fighter", level: LEVEL, maxHp: 60, acOverride: false, proficiencies: TRAINED,
  abilities: { str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 10 },
});
const ally = world.addHero({
  name: "Orin", class: "fighter", level: LEVEL, maxHp: 60, acOverride: false, proficiencies: TRAINED,
  abilities: { str: 14, dex: 10, con: 12, int: 10, wis: 10, cha: 10 },
});
const sheet = (who = hero) => world.sheet(who.id);
const carry = (equipment, who = hero) => world.patch(who.id, { equipment, currentHp: 60, conditions: [], conditionMeta: {}, deathSaves: null });
const rowOf = (name, who = hero) => sheet(who).equipment.find((item) => item.name === name);
const inHand = (name, more = {}) => ({ name, qty: 1, equipped: true, attuned: true, ...more });

// Two creatures (AC 13, no save bonus on Wisdom), the first beside the hero,
// so a fight does not end with the one a check destroys.
async function stage(equipment, patch = {}, stats = {}) {
  await kit.endFight();
  carry(equipment);
  await kit.fight(2, { heroFaces: { [hero.id]: 19, [ally.id]: 5 } });
  const [first] = world.enemies();
  kit.setEnemy(first.id, { stats: { ...DUMMY, ...stats }, maxHp: 200, currentHp: 200, ...patch });
  kit.place(hero.id, 5, 5);
  kit.place(ally.id, 2, 2);
  kit.place(first.id, 5, 6);
  kit.giveTurn(hero.id);
  return kit.enemy(first.id);
}
const foe = (enemy) => kit.enemy(enemy.id);
const swing = (enemy, faces, weapon) => kit.swing(hero.id, enemy.id, faces, { weapon });

async function withRealDice(run) {
  const userId = sheet().userId;
  setMemberRealDice(world.campaignId, userId, true);
  try {
    world.signIn({ id: userId });
    const enter = async (faces) => {
      const [waiting] = listOpenPendingRolls(world.campaignId);
      assert.ok(waiting, "no roll waits on the player");
      const answer = await call(pendingRoute, "POST", { dice: faces }, { campaignId: world.campaignId, pendingRollId: waiting.id });
      assert.equal(answer.status, 200, JSON.stringify(answer.json));
    };
    return await run(enter);
  } finally {
    setMemberRealDice(world.campaignId, userId, false);
  }
}

// ---- Robe of the Archmagi ----
// "If you aren't wearing armor, your base Armor Class is 15 + your Dexterity
// modifier."

const mage = (over = {}) => ({
  class: "wizard", level: LEVEL, features: [], feats: [], conditions: [], speed: 30, race: "human",
  abilities: { str: 10, dex: 14, con: 16, int: 16, wis: 10, cha: 10 },
  proficiencies: { ...TRAINED, armor: ["light", "medium", "heavy", "shields"] },
  equipment: [{ name: "Robe of the Archmagi", qty: 1, equipped: true, attuned: true }],
  spellcasting: { ability: "int" },
  ...over,
});

await test("Robe of the Archmagi: with no armor on, the armor class is 15 and Dexterity.", () => {
  const worn = acBreakdownFor(mage());
  assert.equal(worn.ac, 15 + 2);
  assert.match(worn.parts.join(" "), /Robe of the Archmagi/);
  const shield = [...mage().equipment, { name: "Shield", qty: 1, equipped: true }];
  assert.equal(acBreakdownFor(mage({ equipment: shield })).ac, 15 + 2 + 2);
});

await test("Robe of the Archmagi: a base and not a bonus, so it adds to no other: not to Mage Armor, not to Unarmored Defense, not to armor.", () => {
  assert.equal(acBreakdownFor(mage({ conditions: ["mage armor"] })).ac, 17);
  const barbarian = { class: "barbarian", features: [{ name: "Unarmored Defense" }] };
  assert.equal(acBreakdownFor(mage({ ...barbarian, attuned: true, classes: [{ id: "barbarian", level: 4 }, { id: "wizard", level: 1 }] })).ac, 17);
  const tough = mage({ classes: [{ id: "barbarian", level: 4 }, { id: "wizard", level: 1 }], features: [{ name: "Unarmored Defense" }] });
  assert.equal(acBreakdownFor({ ...tough, abilities: { ...tough.abilities, con: 22 } }).ac, 10 + 2 + 6, "the better base counts");
  const plate = [...mage().equipment, { name: "Plate", qty: 1, equipped: true }];
  assert.equal(acBreakdownFor(mage({ equipment: plate })).ac, 18);
});

await test("Robe of the Archmagi: nothing for one who is not attuned, or has it packed.", () => {
  assert.equal(acBreakdownFor(mage({ equipment: [{ name: "Robe of the Archmagi", qty: 1, equipped: true }] })).ac, 12);
  assert.equal(acBreakdownFor(mage({ equipment: [{ name: "Robe of the Archmagi", qty: 1, equipped: false, attuned: true }] })).ac, 12);
});

// ---- Mace of Disruption, Mace of Smiting ----
// "If the target has 25 hit points or fewer after taking this damage, it must
// succeed on a DC 15 Wisdom saving throw or be destroyed. On a successful
// save, the creature becomes frightened of you until the end of your next
// turn."

const DISRUPTION = [inHand("Mace of Disruption")];

await test("Mace of Disruption: an undead left at 25 hit points or fewer is destroyed on a failed DC 15 Wisdom save.", async () => {
  const enemy = await stage(DISRUPTION, { currentHp: 30 }, { type: "undead" });
  // To hit, 1d6 and 2d6 radiant (9 damage: 21 left), then its save: a 14.
  const out = await swing(enemy, [15, 3, 1, 2, 14], "Mace of Disruption");
  assert.equal(out.ok, true, out.error);
  assert.equal(foe(enemy).status, "dead");
  assert.equal(out.result.dead, true);
  assert.match(JSON.stringify(out.result), /is destroyed \(WIS save 14 vs DC 15\)/);
});

await test("Mace of Disruption: on a success it is frightened until the end of the wielder's next turn, and stands.", async () => {
  const enemy = await stage(DISRUPTION, { currentHp: 30 }, { type: "fiend (devil)" });
  const out = await swing(enemy, [15, 3, 1, 2, 15], "Mace of Disruption");
  assert.equal(out.ok, true, out.error);
  assert.equal(foe(enemy).status, "alive");
  assert.equal(foe(enemy).currentHp, 21);
  assert.ok(foe(enemy).conditions.includes("frightened"));
  assert.equal(foe(enemy).conditionMeta.frightened.untilTurnEndOf, hero.id);
  assert.equal(foe(enemy).conditionMeta.frightened.source, hero.id);
});

await test("Mace of Disruption: no save above 25 hit points, nor from a creature that is neither fiend nor undead; one immune to fright stands unafraid.", async () => {
  let enemy = await stage(DISRUPTION, { currentHp: 35 }, { type: "undead" });
  let out = await swing(enemy, [15, 3, 1, 2, 2], "Mace of Disruption");
  assert.equal(foe(enemy).currentHp, 26);
  assert.equal(out.unused, 1, "a save was rolled");
  enemy = await stage(DISRUPTION, { currentHp: 20 }, { type: "humanoid" });
  out = await swing(enemy, [15, 3, 2], "Mace of Disruption");
  assert.equal(foe(enemy).currentHp, 14);
  assert.equal(out.unused, 1, "a humanoid was asked for a save");
  enemy = await stage(DISRUPTION, { currentHp: 30 }, { type: "undead", conditionImmune: "frightened" });
  await swing(enemy, [15, 3, 1, 2, 18], "Mace of Disruption");
  assert.equal(foe(enemy).status, "alive");
  assert.ok(!foe(enemy).conditions.includes("frightened"));
});

await test("Mace of Disruption: destroyed is no damage a zombie's Undead Fortitude can answer.", async () => {
  const enemy = await stage(DISRUPTION, { currentHp: 22 }, { type: "undead", traits: ["Undead Fortitude: If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the zombie drops to 1 hit point instead."] });
  await swing(enemy, [15, 3, 1, 2, 2, 20], "Mace of Disruption");
  assert.equal(foe(enemy).status, "dead");
});

await test("Mace of Disruption: the same on real dice and on an opportunity attack.", async () => {
  let enemy = await stage(DISRUPTION, { currentHp: 30 }, { type: "undead" });
  await withRealDice(async (enter) => {
    const asked = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, weapon: "Mace of Disruption" });
    assert.equal(asked.ok, true, asked.error);
    await enter([15]);
    world.dice(4);
    await enter([3, 1, 2]);
    world.clearDice();
  });
  assert.equal(foe(enemy).status, "dead", "the player's own dice");
  enemy = await stage(DISRUPTION, { currentHp: 30 }, { type: "undead" });
  kit.enemyTurn(enemy.id);
  world.dice(15, 3, 1, 2, 4);
  const fled = await world.invoke("enemy_flees", { enemyId: enemy.id, reason: "its nerve breaks" });
  world.clearDice();
  assert.equal(fled.ok, true, fled.error);
  assert.equal(foe(enemy).status, "dead", JSON.stringify(fled.result));
});

// "When you roll a 20 on an attack roll made with this weapon ... If a
// construct has 25 hit points or fewer after taking this damage, it is
// destroyed."
await test("Mace of Smiting: a natural 20 that leaves a construct at 25 hit points or fewer destroys it, with no save.", async () => {
  let enemy = await stage([inHand("Mace of Smiting")], { currentHp: 40 }, { type: "construct" });
  // The mace's 1d6 and the 4d6 a construct takes, doubled: ten ones and +6.
  await swing(enemy, [20, ...Array(10).fill(1)], "Mace of Smiting");
  assert.equal(foe(enemy).status, "dead");
  enemy = await stage([inHand("Mace of Smiting")], { currentHp: 30 }, { type: "construct" });
  await swing(enemy, [19, 1], "Mace of Smiting");
  assert.equal(foe(enemy).status, "alive", "a 19 destroys nothing");
  enemy = await stage([inHand("Mace of Smiting")], { currentHp: 30 }, { type: "undead" });
  await swing(enemy, [20, ...Array(6).fill(1)], "Mace of Smiting");
  assert.equal(foe(enemy).status, "alive", "an undead is no construct");
});

// ---- staffs and the rod that are weapons ----
// "This staff can be wielded as a magic quarterstaff that grants a +3 bonus
// to attack and damage rolls made with it."

await test("The staffs the text calls a magic quarterstaff swing as one, with the bonus it prints; the Rod of Lordly Might is a +3 mace.", async () => {
  const cases = [
    ["Staff of Striking", 3], ["Staff of Power", 2], ["Staff of the Magi", 2], ["Staff of the Woodlands", 2],
    ["Staff of Thunder and Lightning", 2], ["Staff of Charming", 0], ["Staff of Withering", 0], ["Rod of Lordly Might", 3],
  ];
  const enemy = await stage([]);
  // A thief's Use Magic Device lets anyone attune to a wizard's staff.
  world.patch(hero.id, { features: [{ name: "Use Magic Device", source: "class", level: 13 }] });
  for (const [name, bonus] of cases) {
    carry([inHand(name)]);
    kit.giveTurn(hero.id);
    const before = foe(enemy).currentHp;
    const out = await swing(enemy, [12, 4], name);
    assert.equal(out.ok, true, `${name}: ${out.error}`);
    assert.equal(out.result.rolled, 12 + 3 + PB + bonus, name);
    assert.equal(before - foe(enemy).currentHp, 4 + 3 + bonus, name);
    assert.doesNotMatch(JSON.stringify(out.result), /improvised/i, name);
  }
  world.patch(hero.id, { features: [] });
});

await test("A staff whose text says nothing of a quarterstaff is no weapon, and an unattuned one is a quarterstaff with no bonus.", async () => {
  const { gearDefNamed } = await import("../src/lib/srd/magic-gear.ts");
  for (const name of ["Staff of Fire", "Staff of Frost", "Staff of Healing", "Staff of the Python", "Staff of Swarming Insects"]) {
    assert.equal(gearDefNamed(name)?.base, undefined, name);
  }
  const enemy = await stage([{ name: "Staff of Striking", qty: 1, equipped: true }]);
  const out = await swing(enemy, [12, 4], "Staff of Striking");
  assert.equal(out.result.rolled, 12 + 3 + PB);
});

await test("A charge spent on a hit takes no action: Staff of Striking, Staff of Withering.", async () => {
  await stage([inHand("Staff of Striking")]);
  const used = await world.invoke("use_item", { characterId: hero.id, item: "Staff of Striking", charges: 2 });
  assert.equal(used.ok, true, used.error);
  assert.equal(rowOf("Staff of Striking").charges, 8);
  const [enemy] = world.enemies();
  const out = await swing(enemy, [12, 4], "Staff of Striking");
  assert.equal(out.ok, true, `the action was gone: ${out.error}`);
});

// ---- the bonus in brackets ----

await test("A bonus written in brackets counts as one written in front: Longsword (+1), Chain Mail (+1), Shield (+2).", async () => {
  const enemy = await stage([{ name: "Longsword (+1)", qty: 1, equipped: true }]);
  const out = await swing(enemy, [12, 5], "Longsword (+1)");
  assert.equal(out.result.rolled, 12 + 3 + PB + 1);
  assert.equal(foe(enemy).currentHp, 200 - (5 + 3 + 1));
  carry([{ name: "Chain Mail (+1)", qty: 1, equipped: true }, { name: "Shield (+2)", qty: 1, equipped: true }]);
  assert.equal(sheet().ac, 16 + 1 + 2 + 2);
  const { rowName } = await import("../src/lib/srd/item-row.ts");
  assert.equal(rowName({ name: "Rations (+1 day)" }), "Rations (+1 day)");
  assert.equal(rowName({ name: "Weapon, +1, +2, or +3" }), "Weapon, +1, +2, or +3");
});
//@@MORE@@

finish();
