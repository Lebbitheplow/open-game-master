// Faults of SRD 5.1 play found while the rules were read line by line, each
// played through the table's own tools.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { caster } from "./lib/enforce-spell-kit.mjs";

const { test, finish } = suite("test-enforce-srd-play-faults");
const world = await openWorld();
const kit = await combatKit(world);
const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
const { spellTurnStart } = await import("../src/lib/dm/spell-aura.ts");
const { beginTurns, endTurns } = await import("../src/lib/dm/turn-end.ts");
const { spellSupportFor } = await import("../src/lib/srd/spell-support.ts");

const BODY = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
const hero = world.addHero({ name: "Mira", class: "fighter", level: 5, abilities: BODY, proficiencies: TRAINED, maxHp: 60, ac: 12, acOverride: true, equipment: [{ name: "Longsword", qty: 1 }] });
const friend = world.addHero({ name: "Bram", class: "fighter", level: 5, abilities: BODY, proficiencies: TRAINED, maxHp: 60, ac: 12, acOverride: true, equipment: [{ name: "Longsword", qty: 1 }] });
const mage = world.addHero({ name: "Sable", ...caster("wizard", "int", ["Power Word Kill", "Bestow Curse", "Weird", "Shield"], [], 17), maxHp: 60, ac: 12, acOverride: true });
const life = world.addHero({ name: "Thane", ...caster("cleric", "wis", ["Mass Healing Word", "Mass Cure Wounds", "Heal", "Mass Heal"], [], 17), subclass: "Life Domain", features: [{ name: "Disciple of Life" }, { name: "Blessed Healer" }], maxHp: 120, ac: 12, acOverride: true });
const heroes = [hero, friend, mage, life];
const slots = new Map(heroes.map((sheet) => [sheet.id, world.sheet(sheet.id).spellcasting]));

async function stage(count = 1) {
  await kit.endFight();
  for (const sheet of heroes) {
    world.patch(sheet.id, { currentHp: sheet.maxHp, tempHp: 0, conditions: [], conditionMeta: {}, deathSaves: null, concentratingOn: null, spellcasting: slots.get(sheet.id) });
  }
  await kit.fight(count, { heroFaces: { [hero.id]: 19, [friend.id]: 18, [mage.id]: 17, [life.id]: 16 } });
  const enemies = world.enemies();
  heroes.forEach((sheet, index) => kit.place(sheet.id, 3 + index, 4));
  enemies.forEach((enemy, index) => {
    kit.setEnemy(enemy.id, { maxHp: 200 });
    kit.place(enemy.id, 4 + index * 2, 6);
  });
  return enemies;
}

// One whole turn: what waits on its end begins, what its start does is done,
// and it ends (turn-start-effects.ts, condition-tick.ts, encounter-tools.ts).
function wholeTurn(id, dice, during = () => undefined) {
  beginTurns(world.campaign(), world.encounter().id, [id]);
  world.dice(...dice);
  spellTurnStart(world.campaign(), world.encounter(), [id]);
  world.clearDice();
  during();
  return endTurns(world.campaign(), world.encounter().id, [id]).lines;
}

// SRD 5.1, One with Shadows: invisible "until you move or take an action or a
// reaction".
await test("Dodge ends One with Shadows' invisibility and does not bring it back", async () => {
  await stage();
  world.patch(hero.id, { conditions: ["invisible"], conditionMeta: { invisible: { source: "One with Shadows" } } });
  kit.giveTurn(hero.id);
  const out = await world.invoke("take_action", { characterId: hero.id, action: "dodge" });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(world.sheet(hero.id).conditions, ["dodging"]);
  assert.equal(world.sheet(hero.id).conditionMeta.invisible, undefined);
});

await test("Shield, a reaction, ends that invisibility too and does not bring it back", async () => {
  const [enemy] = await stage();
  world.patch(mage.id, { conditions: ["invisible"], conditionMeta: { invisible: { source: "One with Shadows" } } });
  await world.hitBy(mage.id, { enemyId: enemy.id, raw: 5, type: "slashing", attack: "Scimitar" });
  const out = await world.invoke("use_reaction", { characterId: mage.id, feature: "Shield" });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(world.sheet(mage.id).conditions, ["shielded"]);
  assert.equal(world.sheet(mage.id).conditionMeta.invisible, undefined);
});

// SRD 5.1, Wish: "each time you cast a spell until you finish a long rest, you
// take 1d10 necrotic damage per level of that spell".
await test("Wish's stress is told as 1d10 necrotic a level of the spell cast", () => {
  assert.match(JSON.stringify(spellSupportFor("Wish")), /1d10 necrotic a level of each spell/);
});

// SRD 5.1, Confusion: "The creature doesn't move or take actions this turn."
await test("Confusion's lost turn is that turn alone: the next roll of 9 leaves the creature its turn", async () => {
  const [enemy] = await stage();
  const confused = { conditions: ["confused"], conditionMeta: { confused: { spell: "Confusion", source: mage.id, rounds: 10 } } };
  kit.setEnemy(enemy.id, confused);
  const held = () => kit.enemy(enemy.id).conditions.filter((entry) => entry === "halted" || entry === "wandering");
  wholeTurn(enemy.id, [4], () => assert.deepEqual(held(), ["halted"], "a 4 takes the turn"));
  assert.deepEqual(held(), [], "the turn is over, and the halt with it");
  wholeTurn(enemy.id, [9], () => assert.deepEqual(held(), [], "a 9 acts as it chooses"));
  world.patch(hero.id, confused);
  wholeTurn(hero.id, [1], () => assert.ok(world.sheet(hero.id).conditions.includes("wandering")));
  assert.ok(!world.sheet(hero.id).conditions.includes("wandering"), "a character's lost turn ends with it too");
});

// SRD 5.1, Bestow Curse: "it must make a Wisdom saving throw at the start of
// each of its turns. If it fails, it wastes its action that turn".
await test("Bestow Curse wastes the action of the turn whose save failed, and not the next one's", async () => {
  const [enemy] = await stage();
  kit.setEnemy(enemy.id, { conditions: ["cursed (will)"], conditionMeta: { "cursed (will)": { spell: "Bestow Curse", source: mage.id } } });
  const dazed = () => kit.enemy(enemy.id).conditions.includes("dazed");
  wholeTurn(enemy.id, [2], () => assert.ok(dazed(), "a failed save wastes the action"));
  assert.ok(!dazed(), "the turn is over");
  wholeTurn(enemy.id, [20], () => assert.ok(!dazed(), "a made save leaves the action"));
});

// SRD 5.1, Phantasmal Killer: "At the end of each of the target's turns before
// the spell ends, the target must succeed on a Wisdom saving throw or take 4d10
// psychic damage. On a successful save, the spell ends for that target."
await test("A creature's Phantasmal Killer on a character asks its save at the end of each turn, against the creature's own DC", async () => {
  const [enemy] = await stage();
  kit.setEnemy(enemy.id, { stats: { ...kit.enemy(enemy.id).stats, spellcasting: { dc: 15, attack: 7, ability: "int", casterLevel: 9, slots: { 4: 3 }, spells: [{ name: "Phantasmal Killer", level: 4 }] } } });
  kit.enemyTurn(enemy.id);
  world.dice(2);
  const out = await world.invoke("cast_at_player", { characterId: friend.id, spell: "Phantasmal Killer", casterEnemyId: enemy.id });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  const afraid = () => world.sheet(friend.id).conditions.includes("frightened");
  assert.ok(afraid(), JSON.stringify(out.result));
  const turn = (...dice) => {
    beginTurns(world.campaign(), world.encounter().id, [friend.id]);
    world.dice(...dice);
    const { lines } = endTurns(world.campaign(), world.encounter().id, [friend.id]);
    world.clearDice();
    return lines.join(" ");
  };
  // A 14 and Wisdom 0 miss the creature's 15; 4d10 of 5s.
  let said = turn(14, 5, 5, 5, 5);
  assert.equal(world.sheet(friend.id).currentHp, 60 - 20, said);
  assert.ok(afraid(), "a failed save keeps the dread");
  said = turn(15);
  assert.ok(!afraid(), said);
  assert.equal(world.sheet(friend.id).currentHp, 60 - 20, "a made save deals nothing");
  turn(1, 5, 5, 5, 5);
  assert.equal(world.sheet(friend.id).currentHp, 60 - 20, "the spell is over for them");
});

// SRD 5.1, Weird: "At the end of each of the frightened creature's turns, it
// must succeed on a Wisdom saving throw or take 4d10 psychic damage."
await test("Weird asks the same of everyone it catches: a character and a creature of a creature's, and a character of a character's", async () => {
  const [enemy, other] = await stage(2);
  const dreads = (id) => {
    const creature = world.enemies().find((entry) => entry.id === id);
    return { hp: (creature ?? world.sheet(id)).currentHp, afraid: (creature ?? world.sheet(id)).conditions.includes("frightened") };
  };
  const endTurn = (id, ...dice) => {
    beginTurns(world.campaign(), world.encounter().id, [id]);
    world.dice(...dice);
    const { lines } = endTurns(world.campaign(), world.encounter().id, [id]);
    world.clearDice();
    return lines.join(" ");
  };
  const burns = (id) => {
    const before = dreads(id);
    assert.ok(before.afraid, "the first save failed");
    const said = endTurn(id, 1, 5, 5, 5, 5);
    assert.deepEqual(dreads(id), { hp: before.hp - 20, afraid: true }, said);
    endTurn(id, 20);
    assert.deepEqual(dreads(id), { hp: before.hp - 20, afraid: false }, "a made save ends it");
  };
  kit.setEnemy(enemy.id, { stats: { ...kit.enemy(enemy.id).stats, spellcasting: { dc: 17, attack: 9, ability: "int", casterLevel: 17, slots: { 9: 1 }, spells: [{ name: "Weird", level: 9 }] } } });
  kit.enemyTurn(enemy.id);
  world.dice(1, 1);
  let out = await world.invoke("aoe_damage", { casterEnemyId: enemy.id, spell: "Weird", level: 9, saveAbility: "wis", dc: 17, characterIds: [friend.id], enemyIds: [other.id] });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  burns(friend.id);
  burns(other.id);

  kit.freshTurn();
  kit.giveTurn(mage.id);
  world.dice(1);
  out = await world.invoke("aoe_damage", { casterCharacterId: mage.id, spell: "Weird", level: 9, saveAbility: "wis", characterIds: [hero.id] });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  burns(hero.id);
});

// SRD 5.1, Death Ward: "If the spell is still in effect when the target is
// subjected to an effect that would kill it instantaneously without dealing
// damage, that effect is instead negated against the target, and the spell ends."
await test("Death Ward turns Power Word Kill aside from a character on the other side, and ends", async () => {
  await stage();
  moveToSide(world.campaign(), friend.id, "foe");
  world.patch(friend.id, { conditions: ["death ward"], conditionMeta: { "death ward": { spell: "Death Ward", source: life.id, rounds: 4800 } } });
  const kill = async () => {
    world.patch(mage.id, { spellcasting: slots.get(mage.id) });
    kit.freshTurn();
    kit.giveTurn(mage.id);
    const out = await world.invoke("cast_at_enemy", { characterId: mage.id, targetEnemyId: friend.id, spell: "Power Word Kill" });
    assert.equal(out.ok, true, out.error);
    return JSON.stringify(out.result);
  };
  const said = await kill();
  assert.equal(world.sheet(friend.id).currentHp, 60, said);
  assert.ok(!world.sheet(friend.id).deathSaves?.dead);
  assert.deepEqual(world.sheet(friend.id).conditions, [], "the ward is spent");
  assert.match(said, /Death Ward turns the death aside/);
  assert.doesNotMatch(said, /slain/);
  assert.match(await kill(), /slain/);
  assert.equal(world.sheet(friend.id).deathSaves?.dead, true, "with no ward it kills");
});

// SRD 5.1, Heal: "This spell also ends blindness, deafness, and any diseases
// affecting the target."
await test("Heal on a blinded pet ends the pet's blindness and leaves its owner's alone", async () => {
  await stage();
  const wolf = { kind: "beast_companion", name: "Ash", form: "Wolf", hp: 5, maxHp: 100, ac: 13, conditions: ["blinded", "poisoned"], conditionMeta: { blinded: { source: "a trap", rounds: 50 } } };
  world.patch(hero.id, { conditions: ["blinded"], conditionMeta: { blinded: { source: "a flash", rounds: 50 } }, pets: [wolf] });
  kit.place(life.id, 4, 5);
  kit.giveTurn(life.id);
  const out = await world.invoke("heal", { characterId: hero.id, petName: "Ash", spell: "Heal", casterId: life.id });
  assert.equal(out.ok, true, out.error);
  const pet = world.sheet(hero.id).pets.find((entry) => entry.name === "Ash");
  assert.deepEqual(pet.conditions, ["poisoned"], JSON.stringify(out.result));
  assert.equal(pet.conditionMeta?.blinded, undefined);
  assert.equal(pet.hp, 5 + 70 + 8, "70, and Disciple of Life's 2 + 6");
  assert.deepEqual(world.sheet(hero.id).conditions, ["blinded"], "the owner was not healed");
  assert.ok(world.sheet(hero.id).conditionMeta.blinded);
  world.patch(hero.id, { pets: [] });
});

// The Life domain (SRD 5.1). Blessed Healer: "When you cast a spell of 1st
// level or higher that restores hit points to a creature other than you, you
// regain hit points equal to 2 + the spell's level."
await test("Blessed Healer heals the cleric once for a casting, in a list and call by call, in a fight and out of one", async () => {
  const wounded = () => {
    for (const sheet of [hero, friend, mage]) world.patch(sheet.id, { currentHp: 10 });
    world.patch(life.id, { currentHp: 20, spellcasting: slots.get(life.id) });
  };
  const list = { spell: "Mass Healing Word", casterId: life.id, targets: [hero, friend, mage].map((sheet) => ({ characterId: sheet.id })) };
  await stage();
  wounded();
  kit.giveTurn(life.id);
  let out = await world.invoke("heal", list);
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(life.id).currentHp, 20 + 5, `in a fight: ${JSON.stringify(out.result).slice(0, 400)}`);

  // The cleric first, then others, each its own call.
  kit.freshTurn();
  wounded();
  kit.giveTurn(life.id);
  world.dice(1);
  out = await world.invoke("heal", { characterId: life.id, spell: "Mass Healing Word", casterId: life.id });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  const alone = world.sheet(life.id).currentHp;
  for (const [sheet, gain] of [[hero, 5], [friend, 5]]) {
    out = await world.invoke("heal", { characterId: sheet.id, spell: "Mass Healing Word", casterId: life.id });
    assert.equal(out.ok, true, out.error);
    assert.equal(world.sheet(life.id).currentHp, alone + gain);
  }

  await kit.endFight();
  wounded();
  out = await world.invoke("heal", list);
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(life.id).currentHp, 20 + 5, `out of a fight: ${JSON.stringify(out.result).slice(0, 400)}`);
});

// Disciple of Life: "Whenever you use a spell of 1st level or higher to restore
// hit points to a creature, the creature regains additional hit points equal to
// 2 + the spell's level."
await test("Heal and Mass Heal have Disciple of Life and Blessed Healer, as a spell of dice has", async () => {
  await stage();
  const wide = hero;
  world.patch(wide.id, { maxHp: 200, currentHp: 10 });
  world.patch(life.id, { currentHp: 20 });
  kit.place(life.id, 4, 5);
  kit.giveTurn(life.id);
  let out = await world.invoke("heal", { characterId: wide.id, spell: "Heal", casterId: life.id });
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(wide.id).currentHp, 10 + 70 + 8, JSON.stringify(out.result));
  assert.equal(world.sheet(life.id).currentHp, 20 + 8);
  kit.freshTurn();
  world.patch(wide.id, { currentHp: 10 });
  world.patch(life.id, { currentHp: 20, spellcasting: slots.get(life.id) });
  kit.giveTurn(life.id);
  out = await world.invoke("heal", { characterId: wide.id, spell: "Mass Heal", casterId: life.id, amount: 50 });
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(wide.id).currentHp, 10 + 50 + 11, JSON.stringify(out.result));
  assert.equal(world.sheet(life.id).currentHp, 20 + 11);
  world.patch(wide.id, { maxHp: 60, currentHp: 60 });
});

await finish();
