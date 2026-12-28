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
// ---- Attunement ----
// "Attuning to an item requires a creature to spend a short rest focused on
// only that item while being in physical contact with it"; it "ends if ... the
// creature dies".

const attunedNames = (who = hero) => sheet(who).equipment.filter((item) => item.attuned).map((item) => item.name);
const gearAsk = (gear, who = hero) => {
  world.signIn({ id: sheet(who).userId });
  return call(usageRoute, "POST", { gear }, { campaignId: world.campaignId });
};
const shortRest = async () => {
  const rested = await world.invoke("take_rest", { kind: "short" });
  assert.equal(rested.ok, true, rested.error);
  return rested.result;
};

await test("One short rest attunes one item; the others wait for a rest of their own, and one that may not be attuned costs no rest.", async () => {
  await kit.endFight();
  const names = ["Ring of Protection", "Cloak of Protection", "Robe of Stars"];
  carry(names.map((name) => ({ name, qty: 1, equipped: true })));
  assert.equal((await gearAsk(Object.fromEntries(names.map((name) => [name, { attuned: true }])))).status, 200);
  const pack = sheet().equipment;
  assert.match(magicItemLine(pack[0], pack), /attuning at the next rest/);
  assert.match(magicItemLine(pack[1], pack), /waiting for a short rest of its own/);
  assert.deepEqual((await shortRest()).attuned, ["Kara: Ring of Protection"]);
  assert.deepEqual(attunedNames(), names.slice(0, 1));
  await shortRest();
  assert.deepEqual(attunedNames(), names.slice(0, 2));
  await shortRest();
  assert.deepEqual(attunedNames(), names);
  // A wizard's staff that waits on a fighter stops waiting and takes no rest.
  carry([{ name: "Staff of Power", qty: 1, equipped: true, attuning: true }, { name: "Ring of Protection", qty: 1, equipped: true, attuning: true }]);
  await shortRest();
  assert.deepEqual(attunedNames(), ["Ring of Protection"]);
});

const ABOARD = [{ name: "Ring of Protection", qty: 1, equipped: true, attuned: true }, { name: "Berserker Axe", qty: 1, equipped: true, attuned: true }];
const kill = async (who = hero) => {
  world.dice(20);
  const struck = await world.invoke("apply_damage", { characterId: who.id, amount: 400, damageType: "slashing", reason: "the fall of the tower" });
  world.clearDice();
  assert.equal(struck.ok, true, struck.error);
  assert.equal(sheet(who).deathSaves?.dead, true);
};

await test("Death ends every attunement: the dead hold none, a cursed axe can be taken from the body, and handed over it is nobody's.", async () => {
  await kit.endFight();
  carry(ABOARD);
  world.patch(ally.id, { equipment: [] });
  await kill();
  assert.deepEqual(attunedNames(), []);
  const { computeTrade } = await import("../src/lib/dm/trade-logic.ts");
  const looted = computeTrade(sheet(), sheet(ally), { give: [{ name: "Berserker Axe", qty: 1 }], want: [], giveCp: 0, wantCp: 0 });
  assert.equal(looted.error, undefined);
  assert.deepEqual(looted.to.equipment.map((item) => [item.name, Boolean(item.attuned)]), [["Berserker Axe", false]]);
  const back = computeTrade({ ...sheet(ally), ...looted.to }, { ...sheet(), ...looted.from }, { give: [{ name: "Berserker Axe", qty: 1 }], want: [], giveCp: 0, wantCp: 0 });
  assert.equal(back.error, undefined);
  world.patch(hero.id, { equipment: back.to.equipment });
  assert.ok(!rowOf("Berserker Axe").attuned && !rowOf("Berserker Axe").attunedBy, "the dead were attuned again");
});

await test("Raised from the dead, a hero is attuned to nothing; a death that is undone never ended anything.", async () => {
  await kit.endFight();
  carry(ABOARD);
  await kill();
  const { listRecentAudit } = await import("../src/lib/db/sheet-audit.ts");
  const { revertAuditEntry } = await import("../src/lib/sheet-undo.ts");
  const death = listRecentAudit(world.campaignId).find((entry) => entry.characterId === hero.id && entry.kind === "death_state");
  assert.equal(revertAuditEntry(world.campaign(), death).ok, true);
  assert.deepEqual(attunedNames(), ABOARD.map((item) => item.name), "a death undone ended the attunement");
  carry(ABOARD);
  await kill();
  world.patch(ally.id, {
    class: "cleric", equipment: [{ name: "Diamond", qty: 1, worth: 300 }, { name: "Component pouch", qty: 1 }],
    spellcasting: { ability: "wis", slots: { 3: { max: 2, used: 0 } }, prepared: ["Revivify"], known: [], cantrips: [] },
  });
  const raised = await world.invoke("heal", { characterId: hero.id, casterId: ally.id, spell: "Revivify", level: 3 });
  assert.equal(raised.ok, true, raised.error);
  assert.equal(sheet().deathSaves, null);
  assert.ok(sheet().equipment.every((item) => !item.attuned && !item.attunedBy), JSON.stringify(sheet().equipment));
});

// ---- Demon Armor ----
// "Once you don this cursed armor, you can't doff it unless you are targeted
// by the remove curse spell or similar magic."

await test("Demon Armor: once worn it does not come off, by the sheet or the GM, attuned or not, until remove curse; put on again it holds again.", async () => {
  await kit.endFight();
  for (const attuned of [true, false]) {
    carry([{ name: "Demon Armor", qty: 1, equipped: false, attuned }]);
    assert.equal((await gearAsk({ "Demon Armor": { equipped: true } })).status, 200);
    const off = await gearAsk({ "Demon Armor": { equipped: false } });
    assert.equal(off.status, 409);
    assert.match(off.json.error, /cannot take it off until remove curse/);
    for (const action of ["unequip", "drop"]) {
      const out = await world.invoke("handle_item", { characterId: hero.id, action, item: "Demon Armor" });
      assert.equal(out.refused, "rules", `${action}: ${JSON.stringify(out)}`);
    }
    assert.equal(rowOf("Demon Armor").equipped, true);
    world.patch(ally.id, {
      class: "cleric", equipment: [{ name: "Component pouch", qty: 1 }],
      spellcasting: { ability: "wis", slots: { 3: { max: 4, used: 0 } }, prepared: ["Remove Curse"], known: [], cantrips: [] },
    });
    const cured = await world.invoke("cast_buff", { characterId: ally.id, targetCharacterIds: [hero.id], spell: "Remove Curse", level: 3 });
    assert.equal(cured.ok, true, cured.error);
    assert.match(JSON.stringify(cured), /can be taken off now/);
    assert.equal(rowOf("Demon Armor").equipped, true, "the spell undressed them");
    assert.equal((await gearAsk({ "Demon Armor": { equipped: false } })).status, 200);
    assert.equal(rowOf("Demon Armor").equipped, false);
    assert.equal((await gearAsk({ "Demon Armor": { equipped: true } })).status, 200);
    assert.equal((await gearAsk({ "Demon Armor": { equipped: false } })).status, 409, "put on again it came off");
  }
});

// ---- Arrow-Catching Shield ----
// "You gain a +2 bonus to AC against ranged attacks while you wield this
// shield. This bonus is in addition to the shield's normal bonus to AC."

await test("Arrow-Catching Shield: an arrow meets 2 more AC than a blade does, for one attuned to it.", async () => {
  const bow = { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", range: "80/320 ft." };
  const claw = { name: "Claw", toHit: 4, damage: "1d6+2", type: "slashing" };
  for (const [attack, attuned, hits] of [[bow, true, false], [claw, true, true], [bow, false, true]]) {
    const enemy = await stage([{ name: "Arrow-Catching Shield", qty: 1, equipped: true, attuned }], {}, { attacks: [attack] });
    if (attack === bow) kit.place(enemy.id, 10, 5);
    kit.enemyTurn(enemy.id);
    const ac = sheet().ac;
    assert.equal(ac, 10 + 2 + 2);
    world.dice(ac + 1 - 4, 3);
    const shot = await world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: hero.id });
    world.clearDice();
    assert.equal(shot.ok, true, shot.error);
    assert.equal(sheet().currentHp < 60, hits, `${attack.name}, ${attuned ? "attuned" : "not attuned"}: ${JSON.stringify(shot.result).slice(0, 400)}`);
  }
  assert.match(magicItemLine({ name: "Arrow-Catching Shield", qty: 1, equipped: true, attuned: true }), /\+2 AC against ranged attacks/);
});

await test("Arrow-Catching Shield: every ranged attack meets the 2, whoever makes it: a hero shooting its bearer, a missile thrown back or turned onto them, a trap's darts.", async () => {
  const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
  const { acWithEffects, enemyAcWithEffects } = await import("../src/lib/dm/ac-effects.ts");
  const { blowLandsOn } = await import("../src/lib/dm/redirect-target.ts");
  const { getFoe } = await import("../src/lib/dm/sheet-foe.ts");
  const shield = [inHand("Arrow-Catching Shield")];
  await stage([{ name: "Longbow", qty: 1, equipped: true }, { name: "Longsword", qty: 1, equipped: false }]);
  carry(shield, ally);
  moveToSide(world.campaign(), ally.id, "foe");
  kit.giveTurn(hero.id);
  const ac = sheet(ally).ac;
  const shot = await kit.swing(hero.id, ally.id, [ac - 1 - 2 - PB, 4], { weapon: "Longbow" });
  assert.equal(shot.ok, true, shot.error);
  assert.equal(shot.result.hit, false, JSON.stringify(shot.result).slice(0, 300));
  const bearer = getFoe(ally.id);
  assert.equal(enemyAcWithEffects(world.campaignId, bearer, true) - enemyAcWithEffects(world.campaignId, bearer), 2);
  const taker = { kind: "sheet", id: ally.id, name: "Orin", sheet: sheet(ally) };
  const turned = (ranged) => blowLandsOn(world.campaignId, taker, { total: ac + 1, crit: false }, null, ranged).lands;
  assert.deepEqual([turned(false), turned(true)], [true, false]);
  await kit.endFight();
  carry(shield);
  assert.equal(acWithEffects(world.campaignId, sheet(), null, true), sheet().ac + 2);
  world.dice(...Array(4).fill(sheet().ac + 1 - 8));
  const darts = await world.invoke("apply_hazard", { type: "trap", trap: "Poison Darts", characterIds: [hero.id], reason: "the plate gives" });
  world.clearDice();
  assert.equal(darts.ok, true, darts.error);
  assert.equal(sheet().currentHp, 60, JSON.stringify(darts.result).slice(0, 400));
});

// ---- a kind nobody named ----
// "There are six varieties of this belt, corresponding with and having rarity
// according to the six kinds of true giants."

const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { matchMagicItem } = await import("../src/lib/srd/magic-items.ts");
const { itemRow } = await import("../src/lib/srd/item-tags.ts");
const { unsaidKinds } = await import("../src/lib/srd/item-families.ts");
// The GM model's own call, through the turn loop's dispatch.
async function ai(name, args) {
  world.say("player", "I take it.", hero);
  const turn = createDmTurn(world.campaignId, []);
  const sheets = listSheets(world.campaignId);
  return dispatchAdjudication(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((entry) => [entry.id, entry])), realDiceUserIds: new Set() });
}

await test("A Belt of Giant Strength, a Ring of Resistance or an Ioun Stone granted by its family's name is asked which it is; named, it is granted and works.", async () => {
  await kit.endFight();
  carry([]);
  for (const name of ["Belt of Giant Strength", "Potion of Giant Strength", "Ring of Resistance", "Armor of Resistance", "Dragon Scale Mail", "Ioun Stone", "Figurine of Wondrous Power", "Wand of the War Mage"]) {
    const asked = await ai("grant_item", { characterId: hero.id, item: name, reason: "the giant's hoard" });
    assert.equal(asked.retry, true, `${name}: ${JSON.stringify(asked).slice(0, 300)}`);
    assert.equal(rowOf(name), undefined, name);
    for (const kind of unsaidKinds({ name })) {
      assert.ok(itemRow({ name: kind }) || matchMagicItem({ name: kind }), `${kind} is asked for and is in no table`);
      assert.equal(unsaidKinds({ name: kind }), null, kind);
    }
  }
  const asked = await ai("grant_item", { characterId: hero.id, item: "Belt of Giant Strength", reason: "the giant's hoard" });
  assert.match(asked.error, /Belt of Hill Giant Strength/);
  const granted = await ai("grant_item", { characterId: hero.id, item: "Belt of Hill Giant Strength", reason: "the giant's hoard" });
  assert.equal(granted.ok, true, granted.error);
  assert.ok(rowOf("Belt of Hill Giant Strength"));
  const own = await ai("grant_item", { characterId: hero.id, item: "Gorm's Girdle", srdName: "Belt of Fire Giant Strength", reason: "the giant's hoard" });
  assert.equal(own.ok, true, own.error);
  assert.match(magicItemLine({ name: "Belt of Giant Strength", qty: 1, equipped: true }), /gives nothing until its kind is said/);
  // A suit of the family is armor whatever its kind, and the GM is told so.
  for (const [name, says] of [["Dragon Scale Mail", /scale mail.*\+1 AC/], ["Armor of Resistance", /no resistance until/]]) {
    const line = magicItemLine({ name, qty: 1, equipped: true, attuned: true });
    assert.match(line, says);
    assert.match(line, /until its kind is said/);
    assert.doesNotMatch(line, /gives nothing/);
  }
});

// ---- a user with no spellcasting ability, or several ----
// "If you have more than one spellcasting ability, you choose which one to use
// with the item. If you don't have a spellcasting ability ... your spellcasting
// ability modifier is +0 for the item, and your proficiency bonus does apply."

const { deriveHand } = await import("../src/lib/battlemap/hand.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { turnFromEncounter } = await import("../src/lib/battlemap/hand-table.ts");
const { userSpellNumbers } = await import("../src/lib/srd/item-user-numbers.ts");
const cards = (options = {}) => deriveHand(sheet(), turnFromEncounter(activePublicEncounter(world.campaignId), sheet(), { myTurn: true }), options);
const use = (item, more = {}) => world.invoke("use_item", { characterId: hero.id, item, ...more });
const PLAIN = { class: "fighter", classes: undefined, features: [], spellcasting: null, wildShape: null };

await test("A fighter's Ring of Shooting Stars saves against 8 + proficiency, on the board and on the card.", async () => {
  const enemy = await stage([inHand("Ring of Shooting Stars")]);
  world.patch(hero.id, { spellcasting: null });
  assert.equal(cards().find((card) => card.name === "Ring of Shooting Stars: Faerie Fire")?.save?.dc, 8 + PB);
  const used = await use("Ring of Shooting Stars", { spell: "Faerie Fire" });
  assert.equal(used.ok, true, used.error);
  assert.equal(used.result.saveDc, 8 + PB);
  world.dice(8 + PB - 1);
  const lit = await world.invoke("aoe_damage", { casterId: hero.id, spell: "Faerie Fire", enemyIds: [enemy.id] });
  world.clearDice();
  assert.equal(lit.ok, true, lit.error);
  assert.match(JSON.stringify(lit), new RegExp(`"(dc|saveDc)":${8 + PB}\\b`));
});

await test("A thief's Staff of Fire throws its Fireball at 8 + proficiency, and attacks with the proficiency bonus alone.", async () => {
  const enemy = await stage([]);
  world.patch(hero.id, { spellcasting: null, features: [{ name: "Use Magic Device", source: "class", level: 13 }] });
  carry([inHand("Staff of Fire")]);
  const used = await use("Staff of Fire", { spell: "Fireball" });
  assert.equal(used.ok, true, used.error);
  world.dice(...Array(8).fill(2), 8 + PB - 1);
  const burnt = await world.invoke("aoe_damage", { casterId: hero.id, spell: "Fireball", enemyIds: [enemy.id] });
  assert.equal(world.clearDice(), 0);
  assert.equal(burnt.ok, true, burnt.error);
  assert.equal(foe(enemy).currentHp, 200 - 16, "one under the DC saved");
  assert.deepEqual(userSpellNumbers(sheet()), { saveDc: 8 + PB, attackBonus: PB, abilityMod: 0 });
  world.patch(hero.id, { features: [] });
});

await test("One who casts with several abilities uses the best of them with an item; one who has a single one keeps its own numbers.", async () => {
  const own = { slots: {}, known: [], prepared: [], cantrips: [], spellbook: [] };
  const both = {
    ...sheet(), class: "cleric", classes: [{ id: "cleric", level: 3, subclass: "" }, { id: "wizard", level: 2, subclass: "" }],
    abilities: { str: 10, dex: 10, con: 10, int: 18, wis: 12, cha: 10 }, equipment: [], features: [],
    spellcasting: { ...own, ability: "wis", casters: [{ classId: "cleric", ability: "wis" }, { classId: "wizard", ability: "int" }] },
  };
  assert.deepEqual(userSpellNumbers(both), { saveDc: 8 + PB + 4, attackBonus: PB + 4, abilityMod: 4 });
  assert.equal(userSpellNumbers({ ...both, spellcasting: { ...own, ability: "wis" } }), null);
  await stage([]);
  const before = sheet();
  world.patch(hero.id, { class: both.class, classes: both.classes, abilities: both.abilities, spellcasting: both.spellcasting });
  carry([inHand("Ring of Shooting Stars")]);
  assert.equal(cards().find((card) => card.name === "Ring of Shooting Stars: Faerie Fire")?.save?.dc, 8 + PB + 4);
  const used = await use("Ring of Shooting Stars", { spell: "Faerie Fire" });
  assert.equal(used.ok, true, used.error);
  assert.equal(used.result.saveDc, 8 + PB + 4);
  world.patch(hero.id, { class: before.class, classes: before.classes, abilities: before.abilities, spellcasting: before.spellcasting });
});

// ---- command words ----
// "A magic item that requires a command word can't be activated in an area
// where sound is prevented, as in the area of the silence spell."

const { silenceAround } = await import("../src/lib/dm/zone-rules.ts");
const { board, zonesOf } = await import("./lib/enforce-zones.mjs");
const GEM = [{ name: "Gem of Brightness", qty: 1, charges: 50 }];

await test("A command word is not spoken by the silenced or by a beast's mouth, nothing is spent, and an item without one still works.", async () => {
  await kit.endFight();
  for (const mute of [{ conditions: ["silenced"] }, { wildShape: { form: "Wolf", hp: 11, maxHp: 11, ac: 13 } }]) {
    carry(GEM);
    world.patch(hero.id, mute);
    const out = await use("Gem of Brightness", { charges: 1 });
    assert.equal(out.refused, "rules", JSON.stringify(out));
    assert.match(out.error, /command word/);
    assert.equal(rowOf("Gem of Brightness").charges, 50);
    world.patch(hero.id, PLAIN);
  }
  carry([...GEM, { name: "Wand of Magic Missiles", qty: 1, charges: 7 }]);
  assert.equal((await use("Gem of Brightness", { charges: 1 })).ok, true, "nothing keeps them from speaking");
  world.patch(hero.id, { conditions: ["silenced"] });
  const wand = await use("Wand of Magic Missiles", { charges: 1 });
  assert.equal(wand.ok, true, `the wand's text asks for no word: ${wand.error}`);
});

await test("Inside a Silence spell no command word sounds; outside it, it does.", async () => {
  const cleric = {
    name: "Mira", class: "cleric", level: 5, abilities: { wis: 18 }, equipment: [{ name: "Component pouch", qty: 1 }],
    spellcasting: { ability: "wis", slots: { 2: { max: 3, used: 0 } }, prepared: ["Silence"], known: [], cantrips: [] },
  };
  const { world: table, sheets: [caster, fighter] } = await board([cleric, { class: "fighter", level: 5, equipment: GEM }], { 0: { x: 2, y: 8 }, 1: { x: 11, y: 4 }, e0: { x: 22, y: 1 } });
  const flash = () => table.invoke("use_item", { characterId: fighter.id, item: "Gem of Brightness", charges: 1 });
  const cast = await table.invoke("use_spell_slot", { characterId: caster.id, spell: "Silence", level: 2, atX: 12, atY: 4 });
  assert.equal(cast.ok, true, cast.error);
  assert.ok(zonesOf(table).length, "no zone was laid");
  assert.notEqual(silenceAround(table.campaignId, fighter.id), null);
  const hushed = await flash();
  assert.equal(hushed.refused, "rules", JSON.stringify(hushed));
  assert.match(hushed.error, /stands inside .*Silence/);
});

// A workshop copy as the catalog makes one, on the line that carries it.
const { gearFromHomebrewData } = await import("../src/lib/homebrew/item-data.ts");
const copyOf = (name, data, more = {}) => ({ name, slug: "homebrew:copy", qty: 1, ...more, gear: gearFromHomebrewData(name, { desc: "A copy.", itemKind: "magic_item", ...data }) });

await test("A workshop copy of an item with a command word is as silent as the item it works as.", async () => {
  const { commandWordProblem } = await import("../src/lib/dm/command-word.ts");
  const bowl = copyOf("Tide Basin", { runsAs: "Bowl of Commanding Water Elementals" });
  assert.equal(bowl.gear.runsAs, "Bowl of Commanding Water Elementals");
  assert.match(commandWordProblem(sheet(), bowl, "Mira"), /command word/);
  assert.equal(commandWordProblem(sheet(), copyOf("Tide Basin", {}), "Mira"), null);
});

// ---- Flame Tongue ----
// "You can use a bonus action to speak this magic sword's command word,
// causing flames to erupt from the blade ... The flames last until you use a
// bonus action to speak the command word again or until you drop or sheathe
// the sword."

const TONGUE = [inHand("Flame Tongue"), { name: "Dagger", qty: 1, equipped: false }];
const kindleCard = (options) => cards(options).find((card) => card.id.startsWith("gear:kindle:"));

await test("Flame Tongue: a plain longsword until its command word is spoken as a bonus action, then 2d6 fire on every hit until it is spoken again.", async () => {
  const enemy = await stage(TONGUE);
  let out = await swing(enemy, [12, 5, 6, 6], "Flame Tongue");
  assert.equal(out.unused, 2, "it burned unlit");
  assert.equal(foe(enemy).currentHp, 200 - (5 + 3));
  assert.match(magicItemLine(rowOf("Flame Tongue"), sheet().equipment), /not lit/);
  const lit = await use("Flame Tongue");
  assert.equal(lit.ok, true, lit.error);
  assert.match(magicItemLine(rowOf("Flame Tongue"), sheet().equipment), /ablaze/);
  const again = await use("Flame Tongue");
  assert.equal(again.ok, false, "two bonus actions in a turn");
  kit.giveTurn(hero.id);
  out = await swing(enemy, [12, 5, 3, 4], "Flame Tongue");
  assert.equal(out.unused, 0);
  assert.equal(foe(enemy).currentHp, 200 - 8 - (5 + 3 + 3 + 4));
  assert.equal((await use("Flame Tongue")).result.ablaze, false);
  assert.equal(rowOf("Flame Tongue").ablaze, undefined);
});

await test("Flame Tongue: on the player's own dice and on an opportunity attack it burns only when lit.", async () => {
  for (const ablaze of [undefined, true]) {
    const fire = ablaze ? 7 : 0;
    let enemy = await stage([inHand("Flame Tongue", { ablaze })]);
    await withRealDice(async (enter) => {
      const asked = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, weapon: "Flame Tongue" });
      assert.equal(asked.ok, true, asked.error);
      await enter([12]);
      await enter(ablaze ? [5, 3, 4] : [5]);
    });
    assert.equal(foe(enemy).currentHp, 200 - 8 - fire, "the player's own dice");
    enemy = await stage([inHand("Flame Tongue", { ablaze })]);
    kit.enemyTurn(enemy.id);
    world.dice(15, 5, 3, 4);
    const fled = await world.invoke("enemy_flees", { enemyId: enemy.id, reason: "its nerve breaks" });
    world.clearDice();
    assert.equal(fled.ok, true, fled.error);
    assert.equal(foe(enemy).currentHp, 200 - 8 - fire, "the opportunity attack");
  }
});

await test("Flame Tongue: put away, handed over or its bearer silenced, it does not burn and is not lit.", async () => {
  await kit.endFight();
  const burning = [inHand("Flame Tongue", { ablaze: true }), { name: "Dagger", qty: 1, equipped: false }];
  carry(burning);
  assert.equal(rowOf("Flame Tongue").ablaze, true);
  const away = await world.invoke("handle_item", { characterId: hero.id, action: "unequip", item: "Flame Tongue" });
  assert.equal(away.ok, true, away.error);
  assert.equal(rowOf("Flame Tongue").ablaze, undefined, "it burns in its sheath");
  assert.equal((await use("Flame Tongue")).refused, "rules", "lit in its sheath");
  carry(burning);
  world.patch(ally.id, { equipment: [] });
  const handed = await world.invoke("handle_item", { characterId: hero.id, action: "hand", item: "Flame Tongue", toCharacterId: ally.id });
  assert.equal(handed.ok, true, handed.error);
  assert.equal(rowOf("Flame Tongue", ally).ablaze, undefined);
  carry(TONGUE);
  world.patch(hero.id, { conditions: ["silenced"] });
  assert.equal((await use("Flame Tongue")).refused, "rules");
  carry([{ name: "Flame Tongue", qty: 1, equipped: true }]);
  assert.equal((await use("Flame Tongue")).refused, "rules", "lit by one not attuned");
});

await test("Flame Tongue: the Hand deals its command word as a bonus action, shuts it in Silence, and playing it lights the blade.", async () => {
  const { composeSentence, intentBody } = await import("../src/lib/battlemap/hand-play.ts");
  const { intentRefusal } = await import("../src/lib/dm/intent-check.ts");
  const { directContextFor } = await import("../src/lib/dm/direct-context.ts");
  const { directCardCalls, parseMessageIntent } = await import("../src/lib/dm/intent-logic.ts");
  await stage(TONGUE);
  const card = kindleCard();
  assert.equal(card?.name, "Light Flame Tongue");
  assert.equal(card.cost, "bonus");
  assert.equal(card.disabled, null, card.disabled);
  assert.match(kindleCard({ board: { silence: { by: "Mira" } } }).disabled, /stands inside Mira's Silence/);
  const choice = { [card.choice?.label ?? "Item"]: "Flame Tongue" };
  assert.match(composeSentence(card, null, [], choice), /^I speak the command word of my /);
  const intent = parseMessageIntent(intentBody(card, null, [], choice));
  assert.equal(intentRefusal(world.campaign(), sheet(), intent), null);
  const calls = directCardCalls(intent, hero.id, directContextFor(world.campaignId, intent, [], hero.id));
  for (const step of calls ?? [{ name: "use_item", args: { characterId: hero.id, item: "Flame Tongue" } }]) {
    const done = await world.invoke(step.name, step.args);
    assert.equal(done.ok, true, done.error);
  }
  assert.equal(rowOf("Flame Tongue").ablaze, true);
  assert.equal(kindleCard().name, "Put out Flame Tongue");
  assert.ok(kindleCard().disabled, "a second bonus action");
});

await test("A workshop blade that burns and has charges: its charges are spent when asked for, and with nothing named it is lit.", async () => {
  await kit.endFight();
  const blade = copyOf("Cinderfang", {
    weapon: { category: "martial", kind: "melee", damage: "1d8 slashing", base: "Longsword" },
    weaponRiders: { kindles: true, extra: [{ dice: "2d6", type: "fire" }] },
    charges: { max: 3, regain: "all" },
  }, { equipped: true });
  const { chargedItemUse } = await import("../src/lib/dm/item-use.ts");
  const bearer = { ...sheet(), equipment: [blade] };
  const asked = (charges) => chargedItemUse(world.campaign(), "", bearer, "Cinderfang", charges, undefined, { dryRun: true });
  assert.match(asked(4)?.error ?? "", /charge/, "four of three charges were not refused");
  assert.equal(asked(undefined).ok, true);
  // A plain Flame Tongue has none to spend: whatever is named, it is lit.
  carry(TONGUE);
  assert.equal((await use("Flame Tongue", { charges: 1 })).result.ablaze, true);
});

await test("On a host from before the flames and the new effect, the app deals no card to light a blade, and the workshop offers no base AC.", async () => {
  const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");
  const { effectChoices } = await import("../src/app/workshop/homebrew/EffectListFields.tsx");
  const { EFFECT_KINDS } = await import("../src/lib/homebrew/gear.ts");
  const { ENHANCE_EFFECT_KINDS } = await import("../src/lib/homebrew/enhancement-data.ts");
  assert.equal(SERVER_FEATURES.kindledWeapons, true);
  assert.equal(SERVER_FEATURES.itemBaseAc, true);
  await stage(TONGUE);
  assert.ok(kindleCard({}));
  assert.equal(kindleCard({ kindles: false }), undefined);
  assert.ok(effectChoices(EFFECT_KINDS, "ac_bonus", true).includes("ac_base"));
  assert.ok(!effectChoices(EFFECT_KINDS, "ac_bonus", false).includes("ac_base"));
  assert.ok(effectChoices(EFFECT_KINDS, "ac_base", false).includes("ac_base"), "an item that has it already showed no kind");
  // An enhancement's list holds only what its reader keeps.
  assert.ok(!effectChoices([...ENHANCE_EFFECT_KINDS], "ac_bonus", true).includes("ac_base"));
});

finish();
