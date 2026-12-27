// Faults of SRD 5.1 play in the sorcerer's and the wizard's features and in
// single spells, each played through the table's own tools.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { caster } from "./lib/enforce-spell-kit.mjs";

const { test, finish } = suite("test-enforce-srd-spell-faults");
const world = await openWorld();
const kit = await combatKit(world);
const { optionFeatureName } = await import("../src/lib/srd/options.ts");
const { breakConcentration } = await import("../src/lib/dm/concentration.ts");
const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
const { deriveHand } = await import("../src/lib/battlemap/hand.ts");

const BODY = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
const METAMAGIC = ["Careful Spell", "Distant Spell", "Empowered Spell", "Extended Spell", "Heightened Spell", "Twinned Spell"];
const metamagic = METAMAGIC.map((name) => ({ name: optionFeatureName("metamagic", name), source: "class" }));
const fighter = (name) => world.addHero({ name, class: "fighter", level: 5, abilities: BODY, proficiencies: TRAINED, maxHp: 60, ac: 12, acOverride: true, equipment: [{ name: "Longsword", qty: 1 }] });
const hero = fighter("Mira");
const friend = fighter("Bram");
const sorcerer = world.addHero({ name: "Sable", ...caster("sorcerer", "cha", ["Fireball", "Web", "Hold Person", "Fly", "Haste", "Slow", "Shocking Grasp", "Scorching Ray", "Magic Missile", "Animate Objects", "Sleep"], ["Shocking Grasp", "Fire Bolt"], 9), maxHp: 60, ac: 12, acOverride: true });
const wizard = world.addHero({ name: "Orrin", ...caster("wizard", "int", ["Fireball", "Scorching Ray", "Magic Missile"], ["Fire Bolt"], 17), maxHp: 60, ac: 12, acOverride: true });
const priest = world.addHero({ name: "Thane", ...caster("cleric", "wis", ["Bestow Curse", "Fire Storm"], [], 17), maxHp: 60, ac: 12, acOverride: true });
world.patch(sorcerer.id, { features: [...world.sheet(sorcerer.id).features, ...metamagic] });
const heroes = [hero, friend, sorcerer, wizard, priest];
const fresh = new Map(heroes.map((sheet) => [sheet.id, world.sheet(sheet.id)]));

const sheetOf = (who) => world.sheet(who.id);
const restore = (who) => {
  const { spellcasting, resources, maxHp } = fresh.get(who.id);
  world.patch(who.id, { currentHp: maxHp, maxHp, tempHp: 0, conditions: [], conditionMeta: {}, deathSaves: null, spellcasting, resources, exhaustion: 0 });
};

// Everyone whole, in a fight on an open board: the party along y 4, the
// creatures along y 6.
async function stage(count = 1) {
  for (const who of heroes) breakConcentration(world.campaign(), null, who.id, "the scene is over");
  await kit.endFight();
  for (const who of heroes) restore(who);
  await kit.fight(count, { heroFaces: Object.fromEntries(heroes.map((who, index) => [who.id, 19 - index])) });
  heroes.forEach((who, index) => kit.place(who.id, 3 + index, 4));
  const foes = world.enemies();
  foes.forEach((foe, index) => {
    kit.setEnemy(foe.id, { maxHp: 200 });
    kit.place(foe.id, 4 + index, 6);
  });
  return foes;
}

// One tool call on its caster's own turn, with its dice fed.
async function call(who, tool, args, ...dice) {
  kit.freshTurn();
  kit.giveTurn(who.id);
  return sameTurn(tool, args, ...dice);
}
async function sameTurn(tool, args, ...dice) {
  world.dice(...dice);
  const out = await world.invoke(tool, args);
  world.clearDice();
  return out;
}
const ok = (out) => {
  assert.equal(out.ok, true, out.error);
  return out.result;
};
const pay = async (option, amount) => ok(await call(sorcerer, "use_resource", { characterId: sorcerer.id, resource: "sorcery_points", variant: option, ...(amount ? { amount } : {}) }));
const pointsUsed = () => sheetOf(sorcerer).resources.sorcery_points.used;
const cardOf = (who, spell) => deriveHand(sheetOf(who)).find((entry) => entry.name === spell);

// ---- Metamagic ----

// "When you cast a spell that forces a creature to make a saving throw to
// resist its effects, you can spend 3 sorcery points to give one target of the
// spell disadvantage on its first saving throw made against the spell."
await test("Heightened Spell on an area: one creature it catches saves at disadvantage, once", async () => {
  const [first, second] = await stage(2);
  await pay("Heightened Spell");
  assert.match(cardOf(sorcerer, "Fireball").description, /Heightened Spell/);
  const blast = { casterCharacterId: sorcerer.id, spell: "Fireball", level: 3, enemyIds: [first.id, second.id] };
  // Eight d6, then the first creature's two d20s (the 2 is kept), then a 19.
  const out = ok(await sameTurn("aoe_damage", blast, 3, 3, 3, 3, 3, 3, 3, 3, 19, 2, 19));
  const [one, two] = out.results;
  assert.equal(one.success, false, JSON.stringify(out.results));
  assert.match(String(one.heightened), /Heightened Spell/);
  assert.equal(two.success, true, "the second creature saves as it would");
  assert.equal(two.heightened, undefined);
  assert.ok(!sheetOf(sorcerer).conditions.some((entry) => entry.startsWith("metamagic")), "the points bought one spell");
  // Two characters caught, one of them on the other side: it is the foe's.
  moveToSide(world.campaign(), hero.id, "foe");
  await pay("Heightened Spell");
  const caught = ok(await sameTurn("aoe_damage", { casterCharacterId: sorcerer.id, spell: "Fireball", level: 3, characterIds: [friend.id, hero.id] }, 3, 3, 3, 3, 3, 3, 3, 3, 19, 19, 2));
  assert.deepEqual(caught.results.map((entry) => [entry.success, Boolean(entry.heightened)]), [[true, false], [false, true]], JSON.stringify(caught.results));
});

await test("Heightened Spell on an area that catches nobody yet waits for the first creature that saves against it", async () => {
  const [foe] = await stage();
  await pay("Heightened Spell");
  ok(await sameTurn("aoe_damage", { casterCharacterId: sorcerer.id, spell: "Web", level: 2, atX: 14, atY: 4 }));
  kit.place(foe.id, 9, 4);
  kit.enemyTurn(foe.id);
  world.dice(19, 2);
  ok(await world.invoke("move_token", { token: foe.id, x: 12, y: 4 }));
  world.clearDice();
  assert.ok(kit.enemy(foe.id).conditions.includes("restrained"), "the 2 of its two d20s is kept");
});

// "When you cast a spell that has a duration of 1 minute or longer, you can
// spend 1 sorcery point to double its duration, to a maximum duration of 24
// hours."
await test("Extended Spell doubles the concentration, the area on the board, what an area lays and a summoned creature's time", async () => {
  const [foe] = await stage();
  const cast = (tool, args, ...dice) => async (extended) => {
    restore(sorcerer);
    world.patch(sorcerer.id, { concentratingOn: null });
    kit.setEnemy(foe.id, { conditions: [], conditionMeta: {} });
    if (extended) await pay("Extended Spell");
    else kit.freshTurn();
    kit.giveTurn(sorcerer.id);
    ok(await sameTurn(tool, args, ...dice));
    return { held: sheetOf(sorcerer).concentrationRounds, zone: kit.map().spellZones[0], foe: kit.enemy(foe.id).conditionMeta, objects: world.sheets().filter((sheet) => sheet.summon) };
  };
  const web = cast("aoe_damage", { casterCharacterId: sorcerer.id, spell: "Web", level: 2, atX: 14, atY: 4 });
  const round = world.encounter().round;
  let now = await web(false);
  assert.deepEqual([now.held, now.zone.untilRound - round + 1], [600, 600], "the staging: an hour");
  now = await web(true);
  assert.deepEqual([now.held, now.zone.untilRound - round + 1], [1200, 1200]);
  const slow = cast("aoe_damage", { casterCharacterId: sorcerer.id, spell: "Slow", level: 3, enemyIds: [foe.id] }, 2);
  assert.equal((await slow(false)).foe.slowed?.rounds, 10, "the staging: a minute");
  now = await slow(true);
  assert.deepEqual([now.held, now.foe.slowed?.rounds], [20, 20]);
  const sleep = cast("cast_at_enemy", { characterId: sorcerer.id, targetEnemyId: foe.id, spell: "Sleep", level: 1 }, 8, 8, 8, 8, 8);
  kit.setEnemy(foe.id, { maxHp: 20 });
  assert.equal((await sleep(true)).foe.unconscious?.rounds, 20);
  now = await cast("cast_buff", { characterId: sorcerer.id, spell: "Animate Objects", variant: "Animated Object (Tiny)", count: 1 })(true);
  assert.equal(now.objects.length, 1);
  assert.equal(Object.values(now.objects[0].conditionMeta)[0].rounds, 20, JSON.stringify(now.objects[0].conditionMeta));
  assert.equal(now.held, 20);
});

// "When you cast a spell that has a range of touch, you can spend 1 sorcery
// point to make the range of the spell 30 feet."
await test("Distant Spell carries a touch attack spell to 30 feet and no farther, still a melee spell attack", async () => {
  const [foe, beside] = await stage(2);
  kit.place(sorcerer.id, 10, 4);
  kit.place(beside.id, 10, 5);
  kit.place(foe.id, 16, 4);
  const grasp = (...dice) => sameTurn("pc_attack", { characterId: sorcerer.id, targetEnemyId: foe.id, spell: "Shocking Grasp" }, ...dice);
  kit.giveTurn(sorcerer.id);
  assert.notEqual((await grasp(15, 4, 4)).ok, true, "the staging: 30 feet is beyond a touch");
  assert.equal(cardOf(sorcerer, "Shocking Grasp").melee, true);
  await pay("Distant Spell");
  const card = cardOf(sorcerer, "Shocking Grasp");
  assert.match(card.range, /^30\b/);
  assert.equal(card.melee, false, "the card aims at 30 feet");
  assert.doesNotMatch(card.description, /beside you/);
  const struck = ok(await grasp(15, 4, 4));
  assert.equal(200 - kit.enemy(foe.id).currentHp, 8, JSON.stringify(struck));
  // One d20: the creature beside the caster gives no disadvantage.
  await pay("Distant Spell");
  kit.place(foe.id, 17, 4);
  assert.notEqual((await grasp(15, 4, 4)).ok, true, "35 feet is too far");
});

await finish();
