// Faults of SRD 5.1 play in the sorcerer's and the wizard's features and in
// single spells, each played through the table's own tools.
import assert from "node:assert/strict";
import { call as callRoute } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { caster } from "./lib/enforce-spell-kit.mjs";

const { test, finish } = suite("test-enforce-srd-spell-faults");
const world = await openWorld({ gameSettings: { dicePolicy: "real_allowed" } });
const kit = await combatKit(world);
const { optionFeatureName } = await import("../src/lib/srd/options.ts");
const { breakConcentration } = await import("../src/lib/dm/concentration.ts");
const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
const { getClock } = await import("../src/lib/db/clock.ts");
const { setEnemyConcentration } = await import("../src/lib/db/encounters.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { getPendingRoll, listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { getRoll } = await import("../src/lib/db/rolls.ts");
const afterRollRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]/after-roll");
const pendingRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
const { summonDoorRows } = await import("../src/lib/battlemap/hand-summon.ts");
const { bundledSpellFacts } = await import("../src/lib/srd/spell-facts.ts");
const { areaCells, areaForHost, nextPick } = await import("../src/lib/battlemap/hand-area.ts");
const { characterDrag } = await import("../src/lib/dm/drag-move.ts");
const { listTokens } = await import("../src/lib/db/battle-maps.ts");
const { COMBAT_ADJUDICATIONS } = await import("../src/lib/dm/catalog-combat.ts");
const { spellMechFor } = await import("../src/lib/srd/spell-mechanics.ts");
const { deriveHand } = await import("../src/lib/battlemap/hand.ts");

const BODY = { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 };
const METAMAGIC = ["Careful Spell", "Distant Spell", "Empowered Spell", "Extended Spell", "Heightened Spell", "Transmuted Spell", "Twinned Spell"];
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
  const { spellcasting, resources, maxHp, features } = fresh.get(who.id);
  world.patch(who.id, { currentHp: maxHp, maxHp, tempHp: 0, conditions: [], conditionMeta: {}, deathSaves: null, spellcasting, resources, features, exhaustion: 0 });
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

// A player who rolls their own dice at the table: `enter` types the faces of
// one waiting roll and answers what it asked for.
async function onRealDice(who, run) {
  const { userId } = sheetOf(who);
  setMemberRealDice(world.campaignId, userId, true);
  world.signIn({ id: userId });
  try {
    await run({
      waiting: (kind) => listOpenPendingRolls(world.campaignId).filter((entry) => entry.kind === kind),
      enter: async (pending, ...dice) => {
        const out = await callRoute(pendingRoute, "POST", { dice }, { campaignId: world.campaignId, pendingRollId: pending.id });
        assert.equal(out.status, 200, JSON.stringify(out.json));
        return getPendingRoll(pending.id);
      },
    });
  } finally {
    setMemberRealDice(world.campaignId, userId, false);
  }
}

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
  // Two characters named, one of them on the other side: it is the foe's, and
  // not the goblin's who stands in the fire too, unnamed and hardier.
  moveToSide(world.campaign(), hero.id, "foe");
  await pay("Heightened Spell");
  const caught = ok(await sameTurn("aoe_damage", { casterCharacterId: sorcerer.id, spell: "Fireball", level: 3, characterIds: [friend.id, hero.id] }, 3, 3, 3, 3, 3, 3, 3, 3, 19, 19, 2, 19));
  assert.deepEqual(caught.results.map((entry) => [entry.target, entry.success, Boolean(entry.heightened)]), [[first.displayName, true, false], [hero.name, false, true], [friend.name, true, false]], JSON.stringify(caught.results));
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

// "you can add your Charisma modifier to one damage roll of that spell"
// (Elemental Affinity), "you can add your Intelligence modifier to one damage
// roll of any wizard evocation spell you cast" (Empowered Evocation).
await test("Elemental Affinity and Empowered Evocation ride one damage roll of a casting: one ray of Scorching Ray, one call of Magic Missile", async () => {
  const [foe] = await stage();
  const charisma = Math.floor((sheetOf(sorcerer).abilities.cha - 10) / 2);
  const intellect = Math.floor((sheetOf(wizard).abilities.int - 10) / 2);
  world.patch(sorcerer.id, { features: [...sheetOf(sorcerer).features, { name: "Dragon Ancestor: Red", source: "choice" }, { name: "Elemental Affinity", source: "subclass" }] });
  world.patch(wizard.id, { features: [...sheetOf(wizard).features, { name: "Empowered Evocation", source: "subclass" }] });
  const hpOf = () => kit.enemy(foe.id).currentHp;
  const taken = async (run) => {
    const before = hpOf();
    const out = await run();
    return [before - hpOf(), JSON.stringify(out.result)];
  };
  const ray = { characterId: sorcerer.id, attacks: [{ targetEnemyId: foe.id, spell: "Scorching Ray", level: 2 }] };
  // The first ray misses, so the second is the damage roll that takes it. One
  // entry is the whole casting: its three rays are rolled one after another.
  const casting = await taken(() => call(sorcerer, "pc_attack", ray, 2, 15, 3, 3, 15, 3, 3));
  assert.equal(casting[0], 12 + charisma, casting[1]);
  assert.doesNotMatch(casting[1].slice(casting[1].lastIndexOf("rolled")), /Elemental Affinity: \+/, "the third ray goes without it");
  // Three rays of a new casting in one call.
  const volley = await taken(() => call(sorcerer, "pc_attack", { characterId: sorcerer.id, attacks: [0, 1, 2].map(() => ray.attacks[0]) }, 15, 3, 3, 15, 3, 3, 15, 3, 3));
  assert.equal(volley[0], 18 + charisma, volley[1]);
  // Three darts, a call each: three d4 + 1, and the Intelligence once.
  const dart = { characterId: wizard.id, targetEnemyId: foe.id, spell: "Magic Missile", level: 1, darts: 1 };
  const darts = [await taken(() => call(wizard, "cast_at_enemy", dart, 2)), await taken(() => sameTurn("cast_at_enemy", dart, 4)), await taken(() => sameTurn("cast_at_enemy", dart, 3))];
  assert.deepEqual(darts.map(([dealt]) => dealt), [3 + intellect, 5, 4], JSON.stringify(darts));
  assert.equal((await taken(() => call(wizard, "cast_at_enemy", dart, 2)))[0], 3 + intellect, "a new casting has its own");
  // The card counts it once: a ray's own dice, and the bonus said beside them.
  assert.equal(cardOf(sorcerer, "Scorching Ray").damage, "2d6");
  assert.match(cardOf(sorcerer, "Scorching Ray").description, new RegExp(`first ray that hits deals \\+${charisma} damage`));
});

await test("On real dice a casting's second ray to hit goes without the bonus the first took", async () => {
  const [foe] = await stage();
  world.patch(sorcerer.id, { features: [...sheetOf(sorcerer).features, { name: "Dragon Ancestor: Red", source: "choice" }, { name: "Elemental Affinity", source: "subclass" }] });
  const charisma = Math.floor((sheetOf(sorcerer).abilities.cha - 10) / 2);
  await onRealDice(sorcerer, async ({ waiting, enter }) => {
    const ray = { targetEnemyId: foe.id, spell: "Scorching Ray", level: 2 };
    await call(sorcerer, "pc_attack", { characterId: sorcerer.id, attacks: [ray] });
    // Each ray's d20 waits for the one before it to be told.
    for (const d20 of [2, 15, 15]) {
      await enter(waiting("attack")[0], d20);
      for (const damage of waiting("damage")) await enter(damage, 3, 3);
    }
  });
  assert.equal(200 - kit.enemy(foe.id).currentHp, 12 + charisma);
});

// "When you cast a wizard spell of 1st through 5th level that deals damage, you
// can deal maximum damage with that spell. The first time you do so, you suffer
// no adverse effect. If you use this feature again before you finish a long
// rest, you take 2d12 necrotic damage for each level of the spell".
const evoker = () => world.patch(wizard.id, { features: [...sheetOf(wizard).features, { name: "Overchannel", source: "subclass" }] });
const channeled = () => sheetOf(wizard).resources.overchannel?.used ?? 0;
await test("Overchannel is one use for a Magic Missile sent out dart by dart", async () => {
  const [foe] = await stage();
  evoker();
  const dart = { characterId: wizard.id, targetEnemyId: foe.id, spell: "Magic Missile", level: 1, darts: 1 };
  for (const [index, run] of [call.bind(null, wizard), sameTurn, sameTurn].entries()) {
    const out = ok(await run("cast_at_enemy", { ...dart, overchannel: index < 2 }));
    assert.equal(out.damage, 5, "every dart of the casting is at its maximum");
    assert.equal(channeled(), 1);
  }
  assert.equal(sheetOf(wizard).currentHp, 60, "the first use is free");
  ok(await call(wizard, "cast_at_enemy", { ...dart, overchannel: true }, 5, 6));
  assert.deepEqual([channeled(), sheetOf(wizard).currentHp], [2, 49], "a second casting pays 2d12 for a 1st level spell");
});

await test("Overchannel takes a spell with an attack roll: every ray at its maximum, a critical's dice too, and one price", async () => {
  const [foe] = await stage();
  evoker();
  const ray = { targetEnemyId: foe.id, spell: "Scorching Ray", level: 2 };
  const dealt = async (run) => {
    const before = kit.enemy(foe.id).currentHp;
    ok(await run());
    return before - kit.enemy(foe.id).currentHp;
  };
  // One entry is the casting: 12, a critical's 24 (it doubles the dice), and a miss.
  assert.equal(await dealt(() => call(wizard, "pc_attack", { characterId: wizard.id, attacks: [{ ...ray, overchannel: true }] }, 15, 20, 2)), 36);
  assert.deepEqual([channeled(), sheetOf(wizard).currentHp], [1, 60]);
  // On the player's own dice: the d20 is theirs, and there is nothing to roll after it.
  await onRealDice(wizard, async ({ waiting, enter }) => {
    kit.freshTurn();
    kit.giveTurn(wizard.id);
    world.dice(1, 1, 1, 1);
    await world.invoke("pc_attack", { characterId: wizard.id, attacks: [{ ...ray, overchannel: true }] });
    world.clearDice();
    assert.equal(sheetOf(wizard).currentHp, 56, "4d12 for a 2nd level spell's second use");
    const before = kit.enemy(foe.id).currentHp;
    // The casting's three rays, a d20 each: the later two at their maximum too, with no second price.
    for (const ray of [1, 2, 3]) {
      await enter(waiting("attack")[0], 15);
      assert.equal(waiting("damage").length, 0);
      assert.equal(before - kit.enemy(foe.id).currentHp, 12 * ray);
    }
    assert.equal(waiting("attack").length, 0);
    assert.equal(sheetOf(wizard).currentHp, 56);
  });
  // Not a cantrip, and not without the feature.
  const cantrip = await call(wizard, "pc_attack", { characterId: wizard.id, attacks: [{ targetEnemyId: foe.id, spell: "Fire Bolt", overchannel: true }] }, 15, 5, 5, 5, 5);
  assert.match(JSON.stringify(cantrip), /1st through 5th level/);
});

// Its missed attack rolls wait for the choice, so only the scenes about it have it.
const seeker = () => world.patch(sorcerer.id, { features: [...sheetOf(sorcerer).features, { name: optionFeatureName("metamagic", "Seeking Spell"), source: "class" }] });
// The options list's own words: "Spend 2 sorcery points to reroll a missed
// attack roll for a spell", and "Spend 1 sorcery point to change a spell's
// damage type among acid, cold, fire, lightning, poison and thunder."
await test("Seeking Spell is offered on a spell attack that missed, and rolls it again for 2 points", async () => {
  const [foe] = await stage();
  seeker();
  const early = await call(sorcerer, "use_resource", { characterId: sorcerer.id, resource: "sorcery_points", variant: "Seeking Spell" });
  assert.match(JSON.stringify(early), /once a spell attack has missed/);
  assert.equal(pointsUsed(), 0);
  const bolt = { characterId: sorcerer.id, attacks: [{ targetEnemyId: foe.id, spell: "Fire Bolt" }] };
  await call(sorcerer, "pc_attack", bolt, 15, 5, 5);
  assert.equal(listOpenPendingRolls(world.campaignId).length, 0, "a hit has nothing to reroll");
  await call(sorcerer, "pc_attack", bolt, 2);
  const [pending] = listOpenPendingRolls(world.campaignId);
  assert.deepEqual(pending?.thrown?.options.map((option) => option.id), ["seeking_spell"]);
  const before = kit.enemy(foe.id).currentHp;
  world.signIn({ id: sheetOf(sorcerer).userId });
  world.dice(15, 5, 5);
  const out = await callRoute(afterRollRoute, "POST", { use: "seeking_spell" }, { campaignId: world.campaignId, pendingRollId: pending.id });
  world.clearDice();
  assert.equal(out.status, 200, JSON.stringify(out.json));
  assert.deepEqual([before - kit.enemy(foe.id).currentHp, pointsUsed()], [10, 2]);
  // One point left buys nothing, and a sword is no spell.
  world.patch(sorcerer.id, { resources: { ...sheetOf(sorcerer).resources, sorcery_points: { max: 9, used: 8 } } });
  await call(sorcerer, "pc_attack", bolt, 2);
  assert.equal(listOpenPendingRolls(world.campaignId).length, 0);
});

await test("Seeking Spell paid by a companion rolls the spell's first miss again", async () => {
  const [foe] = await stage();
  seeker();
  const companion = (on) => getDatabase().prepare("UPDATE character_sheets SET is_companion = ? WHERE id = ?").run(on, sorcerer.id);
  companion(1);
  try {
    await pay("Seeking Spell");
    const out = ok(await sameTurn("pc_attack", { characterId: sorcerer.id, attacks: [{ targetEnemyId: foe.id, spell: "Fire Bolt" }] }, 2, 15, 5, 5));
    assert.match(JSON.stringify(out), /Seeking Spell: the miss/);
    assert.equal(200 - kit.enemy(foe.id).currentHp, 10);
    assert.ok(!sheetOf(sorcerer).conditions.some((entry) => entry.startsWith("metamagic")));
  } finally {
    companion(0);
  }
});

await test("Transmuted Spell changes what a spell deals: an area, and every ray of one casting", async () => {
  const [foe] = await stage();
  await pay("Transmuted Spell");
  assert.match(cardOf(sorcerer, "Fireball").description, /Transmuted Spell/);
  const blast = { casterCharacterId: sorcerer.id, spell: "Fireball", level: 3, enemyIds: [foe.id] };
  const unasked = await sameTurn("aoe_damage", blast);
  assert.match(JSON.stringify(unasked), /name its new type/);
  assert.match(JSON.stringify(await sameTurn("aoe_damage", { ...blast, type: "radiant" })), /name its new type/);
  const out = ok(await sameTurn("aoe_damage", { ...blast, type: "cold" }, 3, 3, 3, 3, 3, 3, 3, 3, 2));
  assert.match(JSON.stringify(out), /deals cold damage in place of fire/);
  assert.equal(kit.enemy(foe.id).currentHp, 176);
  await pay("Transmuted Spell");
  const ray = { targetEnemyId: foe.id, spell: "Scorching Ray", level: 2, damageType: "acid" };
  const { attacks: rays } = ok(await sameTurn("pc_attack", { characterId: sorcerer.id, attacks: [ray, { ...ray, damageType: undefined }] }, 15, 3, 3, 15, 3, 3, 15, 3, 3));
  assert.deepEqual(rays.map((entry) => entry.damageType), ["acid", "acid", "acid"], JSON.stringify(rays));
});

// ---- The Hand ----

// "When you reach 20th level, you gain mastery over two powerful spells ...
// you can cast each of them once at 3rd level without expending a spell slot.
// When you do so, you can't do so again until you finish a short or long rest."
await test("The Hand shows a Signature Spell's free casting, and the cast spends it as the card says", async () => {
  const [foe] = await stage();
  const { features, spellcasting, resources } = sheetOf(wizard);
  world.patch(wizard.id, {
    features: [...features, { name: "Signature Spells: Fireball", source: "class" }, { name: "Signature Spells: Phantom Steed", source: "class" }],
    resources: { ...resources, signature_spell_1: { max: 1, used: 0 }, signature_spell_2: { max: 1, used: 0 } },
    spellcasting: { ...spellcasting, slots: Object.fromEntries(Object.entries(spellcasting.slots).map(([level, slot]) => [level, { ...slot, used: slot.max }])) },
  });
  const card = cardOf(wizard, "Fireball");
  assert.deepEqual([card.disabled, card.resource, card.intent.slotLevel, card.damage], [null, "Free 1/1", null, "8d6"]);
  ok(await call(wizard, "aoe_damage", { casterCharacterId: wizard.id, spell: "Fireball", enemyIds: [foe.id] }, 3, 3, 3, 3, 3, 3, 3, 3, 2));
  assert.equal(sheetOf(wizard).resources.signature_spell_1.used, 1);
  assert.match(cardOf(wizard, "Fireball").disabled, /slot/, "spent until a short rest");
  // The summoning door knows the other one, with no slot left.
  const catalogue = { "phantom steed": { forms: [{ name: "Phantom Steed", counts: { 3: 1 } }], long: true, ritual: true } };
  const [row] = summonDoorRows(sheetOf(wizard), ["Phantom Steed"], catalogue, true);
  assert.deepEqual([row.disabled, row.slotLevel], [null, null]);
});

await test("The Hand asks no costly material of a casting its feature makes without one", async () => {
  await stage();
  const { features, resources } = sheetOf(hero);
  world.patch(hero.id, { gold: 0, features: [...features, { name: "Fey Reinforcements", source: "subclass" }], resources: { ...resources, sub_fey_reinforcements: { max: 1, used: 0 } } });
  const priced = { ...bundledSpellFacts("Clairvoyance"), name: "Summon Fey", castingTime: "action", materialCostGp: 300, material: true };
  const spells = { "summon fey": { level: 3, school: "Conjuration", castingTime: "1 action", range: "90 feet", concentration: true, desc: "", higherLevel: "", facts: priced } };
  const free = deriveHand(sheetOf(hero), undefined, { spells }).find((entry) => entry.name === "Summon Fey");
  assert.equal(free?.disabled, null, JSON.stringify(free));
});

// ---- The wizard's book ----

// "You can copy a spell from your own spellbook into another book ... You need
// spend only 1 hour and 10 gp for each level of the copied spell. If you lose
// your spellbook, you can use the same procedure to transcribe the spells that
// you have prepared into a new spellbook."
await test("A wizard copies a spell of their own into a spare book, for 10 gp and an hour a level", async () => {
  await stage();
  await kit.endFight();
  const { spellcasting, equipment } = sheetOf(wizard);
  const mine = { ...spellcasting, spellbook: ["Fireball", "Magic Missile"], prepared: ["Fireball", "Magic Missile", "Scorching Ray"] };
  world.patch(wizard.id, { spellcasting: mine, gold: 100, equipment: [...equipment.filter((item) => !/spellbook/i.test(item.name)), { name: "Spellbook", qty: 1 }] });
  const copy = (spell) => world.invoke("learn_spell", { characterId: wizard.id, action: "add", spell, from: "own" });
  assert.match((await copy("Fireball")).error, /second Spellbook/);
  world.patch(wizard.id, { equipment: sheetOf(wizard).equipment.map((item) => (item.name === "Spellbook" ? { ...item, qty: 2 } : item)) });
  const before = getClock(world.campaignId).instant;
  const out = ok(await copy("Fireball"));
  assert.match(out.note, /30 gp and 3 hours/);
  const books = () => sheetOf(wizard).equipment.filter((item) => item.name === "Spellbook").map((item) => [item.qty, item.copiedSpells ?? []]);
  assert.deepEqual(books(), [[1, []], [1, ["Fireball"]]]);
  assert.equal(sheetOf(wizard).gold, 70);
  assert.equal(getClock(world.campaignId).instant - before, 180);
  ok(await copy("Magic Missile"));
  assert.deepEqual(books()[1], [1, ["Fireball", "Magic Missile"]]);
  assert.match(ok(await copy("Fireball")).note, /already holds/);
  assert.equal(sheetOf(wizard).gold, 60);
  // Gone from the wizard's own book: written there again out of the spare.
  ok(await world.invoke("learn_spell", { characterId: wizard.id, action: "remove", spell: "Magic Missile" }));
  assert.match(ok(await copy("Magic Missile")).note, /spellbook again, for 10 gp and 1 hour of/);
  assert.ok(sheetOf(wizard).spellcasting.spellbook.includes("Magic Missile"));
  assert.match((await copy("Fly")).error, /no book of/);
});

// ---- Spells ----

// The initiative comes round to a character, by the end of the turn before it.
async function turnBegins(who, ...dice) {
  const { order } = world.encounter();
  const before = order[order.findIndex((entry) => entry.characterId === who.id) - 1];
  assert.ok(before?.characterId, "a character acts before them");
  await call({ id: before.characterId }, "end_turn", { characterId: before.characterId }, ...dice);
}

// A creature that casts: what its block prints, with a list of its own.
const foeCasts = (foe, spells, extra = {}) => kit.setEnemy(foe.id, { stats: { spellcasting: { ability: "wis", dc: 15, attack: 7, casterLevel: 11, slots: {}, spells: spells.map(([name, level]) => ({ name, level, perDay: 9 })), ...extra } } });

// The points bought the spell that was cast, whatever became of it.
await test("A countered spell uses up the Metamagic paid for it: the next one takes none of it", async () => {
  const [foe, reader] = await stage(2);
  foeCasts(reader, [["Counterspell", 3]], { spells: [{ name: "Counterspell", level: 3 }], slots: { 3: 3 } });
  kit.setEnemy(reader.id, { stats: { spells: ["Counterspell"] } });
  await pay("Heightened Spell");
  const out = await sameTurn("aoe_damage", { casterCharacterId: sorcerer.id, spell: "Fireball", level: 3, enemyIds: [foe.id] }, ...Array(8).fill(3), 2, 2);
  assert.match(String(out.error), /Counterspell/, JSON.stringify(out));
  assert.deepEqual(sheetOf(sorcerer).conditions.filter((entry) => entry.startsWith("metamagic")), []);
});

await test("Metamagic paid for a spell Slow holds back is still on it when the next turn completes it", async () => {
  const [foe] = await stage();
  world.patch(sorcerer.id, { conditions: ["slowed"], conditionMeta: {} });
  await pay("Heightened Spell");
  const cast = { characterId: sorcerer.id, targetEnemyId: foe.id, spell: "Hold Person", level: 2 };
  assert.match(String((await sameTurn("cast_at_enemy", cast, 15)).error), /Slow holds/);
  const { round } = world.encounter();
  kit.endTurn(sorcerer.userId);
  while (world.encounter().order[world.encounter().turnIndex]?.characterId !== sorcerer.id) {
    kit.endTurn(sheetOf({ id: world.encounter().order[world.encounter().turnIndex].characterId }).userId);
  }
  assert.equal(world.encounter().round, round + 1, "the round has gone by");
  const done = ok(await sameTurn("cast_at_enemy", cast, 19, 2));
  assert.equal(done.saved, false, `the 2 of two d20s is kept: ${JSON.stringify(done)}`);
  assert.deepEqual(sheetOf(sorcerer).conditions, ["slowed"], "and used");
});

// "While cursed, the target must make a Wisdom saving throw at the start of
// each of its turns. If it fails, it wastes its action that turn doing nothing."
await test("Bestow Curse's lost turn is played on a character: a Wisdom save as each turn starts, the action gone on a failure", async () => {
  const [foe] = await stage();
  foeCasts(foe, [["Bestow Curse", 3]]);
  kit.place(foe.id, 4, 5);
  const curse = async (condition) => {
    restore(friend);
    kit.freshRound();
    kit.enemyTurn(foe.id);
    world.dice(2);
    const out = ok(await world.invoke("cast_at_player", { characterId: friend.id, casterEnemyId: foe.id, spell: "Bestow Curse", ...(condition ? { condition } : {}) }));
    world.clearDice();
    return out;
  };
  assert.equal((await curse("will")).conditionApplied, "cursed (will)");
  const swing = { characterId: friend.id, attacks: [{ targetEnemyId: foe.id, weapon: "Longsword" }] };
  await turnBegins(friend, 2);
  assert.ok(sheetOf(friend).conditions.includes("dazed"), JSON.stringify(sheetOf(friend).conditions));
  assert.match(JSON.stringify(await sameTurn("pc_attack", swing, 15, 4)), /dazed|Dazed/);
  await sameTurn("end_turn", { characterId: friend.id });
  assert.ok(!sheetOf(friend).conditions.includes("dazed"), "that turn alone");
  await turnBegins(friend, 19);
  assert.ok(!sheetOf(friend).conditions.includes("dazed"), "this save is made");
  ok(await sameTurn("pc_attack", swing, 15, 4));
  // The other curses a creature may name: its caster is harder to hit, and
  // hits for 1d8 necrotic more.
  assert.equal((await curse("cursed (attacks)")).conditionApplied, "cursed (attacks)");
  assert.match(JSON.stringify(ok(await call(friend, "pc_attack", swing, 15, 2, 4))), /cursed by .*disadvantage/);
  assert.equal((await curse()).conditionApplied, "cursed (str)", "its first when none is named");
  assert.equal((await curse("necrotic")).conditionApplied, "cursed (necrotic)");
  kit.freshRound();
  kit.enemyTurn(foe.id);
  assert.match(JSON.stringify(ok(await sameTurn("enemy_attack", { enemyId: foe.id, targetCharacterId: friend.id }, 18, 4, 5))), /necrotic/);
});

// "While the target is cursed, your attacks and spells deal an extra 1d8
// necrotic damage to the target."
await test("Bestow Curse's necrotic die rides a creature's spells at the character it cursed: a save, an area and Magic Missile", async () => {
  const [foe, other] = await stage(2);
  for (const caster of [foe, other]) foeCasts(caster, [["Sacred Flame", 0], ["Fireball", 3], ["Magic Missile", 1], ["Harm", 6]]);
  const cast = async (from, tool, args, ...dice) => {
    restore(friend);
    world.patch(friend.id, { maxHp: 200, currentHp: 200, conditions: ["cursed (necrotic)"], conditionMeta: { "cursed (necrotic)": { spell: "Bestow Curse", source: foe.id } } });
    kit.freshRound();
    kit.enemyTurn(from.id);
    world.dice(...dice);
    const out = ok(await world.invoke(tool, { casterEnemyId: from.id, ...args }));
    world.clearDice();
    return { out, lost: 200 - sheetOf(friend).currentHp };
  };
  const flame = { characterId: friend.id, spell: "Sacred Flame" };
  // A failed save, three d8 of fire, then the curse's d8.
  assert.equal((await cast(foe, "cast_at_player", flame, 2, 1, 1, 1, 7)).lost, 10);
  assert.equal((await cast(foe, "cast_at_player", flame, 20, 1, 1, 1, 7)).lost, 0, "a save that takes nothing takes none of it");
  assert.equal((await cast(other, "cast_at_player", flame, 2, 1, 1, 1, 7)).lost, 3, "another creature's spell has no curse");
  assert.equal((await cast(foe, "cast_at_player", { characterId: friend.id, spell: "Magic Missile" }, 1, 1, 1, 7)).lost, 13);
  assert.equal((await cast(foe, "cast_at_player", { characterId: friend.id, spell: "Harm" }, 2, ...Array(14).fill(1), 7)).lost, 21);
  const area = { characterIds: [friend.id, hero.id], spell: "Fireball" };
  const { out, lost } = await cast(foe, "aoe_damage", area, ...Array(8).fill(1), 2, 7, 2);
  assert.equal(lost, 15, JSON.stringify(out.results));
  assert.equal(out.results.find((row) => row.target === hero.name).damage, 8, "whoever stands beside them is not cursed");
});

// "If the creature attempts to cast a spell with a casting time of 1 action,
// roll a d20. On an 11 or higher, the spell doesn't take effect until the
// creature's next turn, and the creature must use its action on that turn to
// complete the spell. If it can't, the spell is wasted."
await test("Slow's d20 is rolled for a creature that casts, and the spell it holds back is completed on its next turn", async () => {
  const [foe] = await stage();
  kit.place(foe.id, 4, 5);
  const spells = [["Hold Person", 2], ["Fireball", 3], ["Guiding Bolt", 1], ["Sleep", 1]];
  foeCasts(foe, spells);
  const dazedBySlow = () => kit.setEnemy(foe.id, { conditions: ["slowed"], conditionMeta: {} });
  const casts = {
    cast_at_player: { characterId: friend.id, casterEnemyId: foe.id, spell: "Hold Person" },
    aoe_damage: { casterEnemyId: foe.id, characterIds: [friend.id], spell: "Fireball" },
    enemy_attack: { enemyId: foe.id, targetCharacterId: friend.id, spell: "Guiding Bolt" },
  };
  const act = async (name, args, ...dice) => {
    kit.freshRound();
    kit.enemyTurn(foe.id);
    world.dice(...dice);
    const out = ok(await world.invoke(name, args));
    world.clearDice();
    return out;
  };
  const uses = (spell) => world.encounter().legendary.abilities?.[foe.id]?.spells?.[spell.toLowerCase()] ?? world.encounter().legendary.abilities?.[foe.id];
  for (const [name, args] of Object.entries(casts)) {
    restore(friend);
    dazedBySlow();
    const hp = sheetOf(friend).currentHp;
    const out = await act(name, args, 11);
    assert.match(out.heldBySlow ?? JSON.stringify(out), /came up 11/, name);
    assert.equal(sheetOf(friend).currentHp, hp, name);
    assert.ok(kit.enemy(foe.id).conditions.includes("slowed casting"), name);
  }
  assert.match((await act("aoe_damage", { casterEnemyId: foe.id, characterIds: [friend.id], spell: "Sleep" }, 20)).heldBySlow, /came up 20/);
  // A 10: it takes effect at once.
  restore(friend);
  dazedBySlow();
  await act("cast_at_player", casts.cast_at_player, 10, 2);
  assert.ok(sheetOf(friend).conditions.includes("paralyzed"));
  // Held, and completed on the next turn with no die and no second use.
  restore(friend);
  dazedBySlow();
  setEnemyConcentration(foe.id, null);
  await act("cast_at_player", casts.cast_at_player, 15);
  const spent = JSON.stringify(uses("Hold Person"));
  assert.equal(kit.enemy(foe.id).concentration ?? null, null, "nothing holds yet");
  for (const { characterId } of world.encounter().order.filter((entry) => entry.characterId)) {
    await call({ id: characterId }, "end_turn", { characterId });
  }
  assert.ok(!sheetOf(friend).conditions.includes("paralyzed"));
  const done = await act("cast_at_player", casts.cast_at_player, 2);
  assert.equal(done.heldBySlow, undefined);
  assert.ok(sheetOf(friend).conditions.includes("paralyzed"), JSON.stringify(done));
  assert.ok(!kit.enemy(foe.id).conditions.includes("slowed casting"));
  assert.equal(JSON.stringify(uses("Hold Person")), spent);
});

// A caster who has these spells ready for one test (restore takes them back).
const prepare = (who, ...spells) => {
  const { spellcasting } = sheetOf(who);
  world.patch(who.id, { spellcasting: { ...spellcasting, prepared: [...spellcasting.prepared, ...spells] } });
};

await test("A spell Slow held back is countered as it is completed for its action, and no second slot", async () => {
  const [foe] = await stage();
  kit.place(foe.id, 4, 5);
  foeCasts(foe, [["Fireball", 3]], { spells: [{ name: "Fireball", level: 3 }], slots: { 3: 1 } });
  kit.setEnemy(foe.id, { conditions: ["slowed"], conditionMeta: {} });
  const act = async (...dice) => {
    kit.freshRound();
    kit.enemyTurn(foe.id);
    world.dice(...dice);
    const out = await world.invoke("aoe_damage", { casterEnemyId: foe.id, characterIds: [friend.id], spell: "Fireball" });
    world.clearDice();
    return out;
  };
  assert.match(ok(await act(11)).heldBySlow, /came up 11/);
  const spent = JSON.stringify(world.encounter().legendary.abilities[foe.id]);
  for (const { characterId } of world.encounter().order.filter((entry) => entry.characterId)) {
    await call({ id: characterId }, "end_turn", { characterId });
  }
  kit.freshRound();
  kit.enemyTurn(foe.id);
  prepare(wizard, "Counterspell");
  const out = ok(await world.invoke("use_reaction", { characterId: wizard.id, feature: "Counterspell", targetEnemyId: foe.id, spell: "Fireball" }));
  assert.equal(out.countered, true, JSON.stringify(out));
  assert.equal(JSON.stringify(world.encounter().legendary.abilities[foe.id]), spent, "the slot was spent as it was cast");
  assert.ok(!kit.enemy(foe.id).conditions.includes("slowed casting"), "and the casting is over");
});

// "A greater restoration spell cast on you ends this effect."
await test("Greater Restoration ends Contact Other Plane's insanity, named or not", async () => {
  await stage();
  await kit.endFight();
  for (const variant of [undefined, "insanity", "Contact Other Plane"]) {
    restore(priest);
    prepare(priest, "Greater Restoration");
    world.patch(priest.id, { gold: 500, equipment: [{ name: "Diamond dust", qty: 1, worth: 100 }] });
    world.patch(hero.id, { conditions: ["insane (contact other plane)"], conditionMeta: { "insane (contact other plane)": { spell: "Contact Other Plane", source: hero.id } } });
    const out = ok(await world.invoke("cast_buff", { characterId: priest.id, spell: "Greater Restoration", targetCharacterIds: [hero.id], ...(variant ? { variant } : {}) }));
    assert.deepEqual(out.ended, ["insane (contact other plane)"]);
    assert.deepEqual(sheetOf(hero).conditions, []);
  }
});

// "You and up to ten willing creatures you can see within range".
await test("Wind Walk takes its caster and up to ten more, and the spells that print ten take ten", async () => {
  const wide = await openWorld();
  const druid = wide.addHero({ name: "Fen", ...caster("druid", "wis", ["Wind Walk", "Water Walk"], [], 11) });
  // A campaign seats six.
  const others = Array.from({ length: 5 }, (_, index) => wide.addHero({ name: `Walker ${index + 1}`, class: "fighter", level: 5, abilities: BODY, proficiencies: TRAINED }));
  const cast = (spell, count) => wide.invoke("cast_buff", { characterId: druid.id, spell, targetCharacterIds: others.slice(0, count).map((who) => who.id) });
  const misty = () => [druid, ...others].filter((who) => wide.sheet(who.id).conditions.includes("wind walk")).length;
  ok(await cast("Wind Walk", 5));
  assert.equal(misty(), 6, "the caster is one of them");
  wide.patch(druid.id, { conditions: [], conditionMeta: {} });
  // Past the count, with creatures on the party's side among those named.
  await wide.beginFight([{ monster: "goblin", count: 6 }]);
  const guides = wide.enemies();
  for (const guide of guides) moveToSide(wide.campaign(), guide.id, "party");
  const crowd = (spell, count) => wide.invoke("cast_buff", { characterId: druid.id, spell, targetCharacterIds: [...others.slice(0, 5), ...guides].slice(0, count).map((who) => who.id) });
  assert.equal(spellMechFor(["Wind Walk"]).targets.count, 11);
  assert.match((await crowd("Water Walk", 11)).error, /at most 10 creatures; 11 were named/);
  assert.doesNotMatch(String((await crowd("Water Walk", 10)).error), /at most/);
});

// "For the duration, the target can't be surprised ... This spell immediately
// ends if you cast it again before its duration ends."
await test("Foresight is on one creature at a time, and its target cannot be surprised", async () => {
  await stage();
  await kit.endFight();
  prepare(wizard, "Foresight");
  const cast = async (who) => {
    world.patch(wizard.id, { spellcasting: { ...sheetOf(wizard).spellcasting, slots: fresh.get(wizard.id).spellcasting.slots } });
    ok(await world.invoke("cast_buff", { characterId: wizard.id, spell: "Foresight", targetCharacterIds: [who.id] }));
  };
  await cast(hero);
  await cast(friend);
  assert.deepEqual([hero, friend].map((who) => sheetOf(who).conditions.includes("foresight")), [false, true]);
  ok(await world.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 1 }], surprised: "party" }));
  const caught = world.encounter().surprisedIds;
  assert.ok(caught.includes(hero.id));
  assert.ok(!caught.includes(friend.id));
});

// "Creatures of your choice in that radius when you cast this spell ... until
// the spell ends": those chosen carry it, wherever they and the caster go.
await test("Holy Aura is on the creatures chosen within 30 feet as it is cast, as its text has it", async () => {
  await stage();
  const ready = () => {
    restore(priest);
    prepare(priest, "Holy Aura");
    world.patch(priest.id, { equipment: [{ name: "Reliquary", qty: 1, worth: 1000 }] });
  };
  ready();
  kit.place(friend.id, 15, 4);
  const cast = () => call(priest, "cast_buff", { characterId: priest.id, spell: "Holy Aura", targetCharacterIds: [priest.id, hero.id, friend.id] });
  assert.match((await cast()).error, /Bram is 40 ft from Thane, beyond Holy Aura's reach of 30 ft/);
  kit.place(friend.id, 9, 4);
  ok(await cast());
  kit.place(friend.id, 19, 4);
  assert.ok(sheetOf(friend).conditions.includes("holy aura"));
});

// "Teleportation and planar travel fail to work in the sphere, whether the
// sphere is the destination or the departure point for such magical travel."
await test("Antimagic Field stops a teleport into it and out of it, and nothing is spent", async () => {
  await stage();
  prepare(wizard, "Antimagic Field");
  prepare(sorcerer, "Misty Step");
  kit.place(wizard.id, 10, 4);
  kit.place(sorcerer.id, 6, 4);
  ok(await call(wizard, "use_spell_slot", { characterId: wizard.id, spell: "Antimagic Field" }));
  const jump = (who, x, y) => call(who, "teleport_token", { token: who.id, x, y, spell: "Misty Step", casterCharacterId: who.id });
  const slots = JSON.stringify(sheetOf(sorcerer).spellcasting.slots);
  assert.match((await jump(sorcerer, 9, 5)).error, /inside Orrin's Antimagic Field/);
  assert.equal(JSON.stringify(sheetOf(sorcerer).spellcasting.slots), slots);
  ok(await jump(sorcerer, 6, 7));
  kit.place(sorcerer.id, 9, 4);
  assert.match((await jump(sorcerer, 6, 4)).error, /Antimagic Field/);
  ok(await jump(hero, 7, 7));
});

// "The area of the storm consists of up to ten 10-foot cubes, which you can
// arrange as you wish. Each cube must have at least one face adjacent to the
// face of another cube."
await test("Fire Storm is up to ten cubes laid side by side, named by its creatures or laid on the board", async () => {
  const foes = await stage(3);
  const spots = [[1, 6], [11, 6], [18, 6]];
  foes.forEach((foe, index) => kit.place(foe.id, ...spots[index]));
  const hurt = () => foes.map((foe) => 200 - kit.enemy(foe.id).currentHp);
  const storm = (args, ...dice) => {
    world.patch(priest.id, { spellcasting: { ...sheetOf(priest).spellcasting, slots: fresh.get(priest.id).spellcasting.slots } });
    return call(priest, "aoe_damage", { casterCharacterId: priest.id, spell: "Fire Storm", ...args }, ...dice);
  };
  const seven = Array(7).fill(1);
  // Nine cubes in a row reach from the first to the last.
  ok(await storm({ enemyIds: foes.map((foe) => foe.id) }, ...seven, 1, 1, 1));
  assert.deepEqual(hurt(), [7, 7, 7]);
  kit.place(foes[1].id, 18, 12);
  assert.match((await storm({ enemyIds: foes.map((foe) => foe.id) })).error, /10 cubes of 10 feet, each touching the next, cannot reach/);
  assert.deepEqual(hurt(), [7, 7, 7]);
  // Laid from one square to another, it catches whoever stands on it.
  kit.place(foes[1].id, 11, 6);
  ok(await storm({ atX: 1, atY: 6, towardX: 12, towardY: 6 }, ...seven, 1, 1));
  assert.deepEqual(hurt(), [14, 14, 7]);
  // The card draws those squares.
  const card = cardOf(priest, "Fire Storm");
  assert.equal(card.area.pick, "wall");
  const cells = areaCells(card.area, { at: { x: 4, y: 6 }, toward: { x: 15, y: 6 } }, { width: 30, height: 20, terrain: ".".repeat(600) }, null).cells;
  assert.equal(cells.length, 24);
  assert.equal(areaCells(card.area, { at: { x: 4, y: 6 }, toward: { x: 29, y: 19 } }, { width: 30, height: 20, terrain: ".".repeat(600) }, null).cells.length, 40);
});

// "you can use your action to target another creature but can't target a
// creature again if it has succeeded on a saving throw against this casting of
// eyebite."
await test("Eyebite is not turned again on a creature that saved against this casting, a hero's or a creature's", async () => {
  const [first, second] = await stage(2);
  prepare(wizard, "Eyebite");
  const gaze = (foe, die, extra = {}) => call(wizard, "cast_at_enemy", { characterId: wizard.id, enemyId: foe.id, spell: "Eyebite", condition: "sickened", ...extra }, die);
  assert.equal(ok(await gaze(first, 20)).saved, true);
  kit.freshRound();
  const action = () => JSON.stringify(sheetOf(wizard).spellcasting.slots);
  const slots = action();
  const refused = await gaze(first, 2);
  assert.match(String(refused.error), /succeeded on a save against this casting of Eyebite/);
  assert.equal(ok(await gaze(second, 2)).saved, false, "the refusal left the action for another creature");
  assert.equal(action(), slots, "and no slot is spent on a held spell");
  // The Sickened creature's own later save is a save against the casting too.
  ok(await call(priest, "end_turn", { characterId: priest.id }));
  world.dice(20);
  kit.endTurn(sheetOf(hero).userId);
  world.clearDice();
  assert.ok(!kit.enemy(second.id).conditions.includes("sickened"), JSON.stringify(kit.enemy(second.id).conditions));
  kit.freshRound();
  assert.match(String((await gaze(second, 2)).error), /succeeded on a save/);
  // A new casting may take either again.
  breakConcentration(world.campaign(), null, wizard.id, "let go");
  assert.ok(!kit.enemy(first.id).conditions.some((name) => /eyebite/i.test(name)), JSON.stringify(kit.enemy(first.id).conditions));
  kit.freshRound();
  assert.equal(ok(await gaze(first, 2, { level: 7 })).saved, false);

  // A creature that casts it turns it on another each round of one use.
  const [hag] = await stage();
  foeCasts(hag, [["Eyebite", 6]]);
  const glare = async (hero, die) => {
    kit.freshRound();
    kit.enemyTurn(hag.id);
    world.dice(die);
    const out = await world.invoke("cast_at_player", { characterId: hero.id, casterEnemyId: hag.id, spell: "Eyebite", condition: "sickened" });
    world.clearDice();
    return out;
  };
  restore(friend);
  assert.equal(ok(await glare(friend, 20)).saved, true);
  assert.match(String((await glare(friend, 2)).error), /succeeded on a save against this casting of Eyebite/);
  assert.equal(ok(await glare(priest, 2)).saved, false);
  assert.ok(sheetOf(friend).conditions.some((name) => /eyebite/i.test(name)), "the same casting, still held");
});

// Harm: "The damage can't reduce the target's hit points below 1. If the
// target fails the saving throw, its hit point maximum is reduced for 1 hour
// by an amount equal to the necrotic damage it took." Power Word Stun: "If the
// target has 150 hit points or fewer, it is stunned. Otherwise, the spell has
// no effect." Power Word Kill: "If the creature you choose has 100 hit points
// or fewer, it dies. Otherwise, the spell has no effect."
await test("A creature's Harm lowers a character's maximum and leaves 1 hit point, and its words of power read their hit points", async () => {
  const [foe] = await stage();
  foeCasts(foe, [["Harm", 6], ["Power Word Stun", 8], ["Power Word Kill", 9]]);
  const wolf = { name: "Ash", kind: "beast_companion", form: "Wolf", hp: 40, maxHp: 40, ac: 13, speed: 40 };
  const cast = async (spell, extra, ...dice) => {
    kit.freshRound();
    kit.enemyTurn(foe.id);
    world.dice(...dice);
    const out = ok(await world.invoke("cast_at_player", { characterId: friend.id, casterEnemyId: foe.id, spell, ...extra }));
    world.clearDice();
    return out;
  };
  const dice = (face) => Array(14).fill(face);
  restore(friend);
  const hurt = await cast("Harm", {}, 2, ...dice(2));
  assert.match(String(hurt.effects), /maximum drops by 28 to 32 for an hour/);
  assert.deepEqual([sheetOf(friend).currentHp, sheetOf(friend).maxHp], [32, 32]);
  // What removes a disease gives the maximum back.
  prepare(priest, "Lesser Restoration");
  kit.place(priest.id, 4, 3);
  ok(await call(priest, "cast_buff", { characterId: priest.id, spell: "Lesser Restoration", targetCharacterIds: [friend.id] }));
  assert.deepEqual([sheetOf(friend).currentHp, sheetOf(friend).maxHp], [32, 60]);
  await cast("Harm", {}, 2, ...dice(6));
  assert.equal(sheetOf(friend).currentHp, 1, "never below 1");
  world.patch(friend.id, { conditions: [], conditionMeta: {} });
  restore(friend);
  await cast("Harm", {}, 20, ...dice(2));
  assert.deepEqual([sheetOf(friend).currentHp, sheetOf(friend).maxHp], [46, 60], "a save halves it and keeps the maximum");

  const stunned = () => sheetOf(friend).conditions.includes("stunned");
  world.patch(friend.id, { maxHp: 200, currentHp: 151 });
  assert.match((await cast("Power Word Stun", {}, 2)).note, /more than 150 hit points/);
  assert.equal(stunned(), false);
  world.patch(friend.id, { currentHp: 150 });
  const word = await cast("Power Word Stun", {}, 20);
  assert.deepEqual([word.conditionApplied, word.save, stunned()], ["stunned", undefined, true], "no first save");

  world.patch(friend.id, { currentHp: 101, conditions: [], conditionMeta: {} });
  assert.match((await cast("Power Word Kill")).note, /more than 100 hit points/);
  assert.equal(sheetOf(friend).currentHp, 101);
  world.patch(friend.id, { currentHp: 100, conditions: ["death ward"], conditionMeta: {} });
  assert.equal((await cast("Power Word Kill")).deathWard, true);
  assert.deepEqual([sheetOf(friend).currentHp, sheetOf(friend).conditions], [100, []]);
  assert.equal((await cast("Power Word Kill")).dead, true);
  assert.equal(sheetOf(friend).deathSaves.dead, true);

  // At a companion, the same.
  restore(friend);
  world.patch(friend.id, { pets: [wolf] });
  const pet = () => sheetOf(friend).pets[0];
  assert.match(String((await cast("Harm", { petName: "Ash" }, 2, ...dice(6))).effects), /maximum drops by 39 to 1/);
  assert.equal(pet().hp, 1);
  world.patch(friend.id, { pets: [wolf] });
  assert.equal((await cast("Power Word Stun", { petName: "Ash" }, 20)).conditionApplied, "stunned");
  assert.equal((await cast("Power Word Kill", { petName: "Ash" })).dead, true);
  assert.equal(pet()?.hp ?? 0, 0);
  world.patch(friend.id, { pets: [] });
});

// "Until the spell ends, when you make a Charisma check, you can replace the
// number you roll with a 15."
await test("Glibness counts a low d20 as 15 on every Charisma check, on both dice paths, and on nothing else", async () => {
  await stage();
  await kit.endFight();
  prepare(wizard, "Glibness");
  ok(await world.invoke("cast_buff", { characterId: wizard.id, spell: "Glibness" }));
  assert.ok(sheetOf(wizard).conditions.includes("glibness"));
  assert.equal(sheetOf(wizard).conditionMeta.glibness.rounds, 600);
  const check = async (args, die) => {
    world.dice(die);
    const out = ok(await world.invoke("request_roll", { characterId: wizard.id, reason: "a test", ...args }));
    world.clearDice();
    return out;
  };
  const lie = { kind: "skill_check", skill: "deception" };
  const bare = async (args) => {
    const { conditions, conditionMeta } = sheetOf(wizard);
    world.patch(wizard.id, { conditions: [], conditionMeta: {} });
    const { total } = await check(args, 10);
    world.patch(wizard.id, { conditions, conditionMeta });
    return total - 10;
  };
  for (const args of [lie, { kind: "ability_check", ability: "cha" }, { kind: "skill_check", skill: "athletics", ability: "cha" }]) {
    const plain = await bare(args);
    assert.equal((await check(args, 2)).total, 15 + plain, JSON.stringify(args));
    assert.equal((await check(args, 18)).total, 18 + plain, "a better roll stands");
  }
  for (const args of [{ kind: "skill_check", skill: "insight" }, { kind: "ability_check", ability: "wis" }, { kind: "saving_throw", ability: "cha" }]) {
    const plain = await bare(args);
    assert.equal((await check(args, 2)).total, 2 + plain, JSON.stringify(args));
  }
  const plain = await bare(lie);
  await onRealDice(wizard, async ({ enter }) => {
    await world.invoke("request_roll", { characterId: wizard.id, reason: "a test", ...lie });
    const [asked] = listOpenPendingRolls(world.campaignId);
    const settled = await enter(asked, 3);
    assert.equal(getRoll(settled.rollId).total, 15 + plain);
  });
});

// "If it is casting a spell of 4th level or higher, make an ability check using
// your spellcasting ability. The DC equals 10 + the spell's level. On a
// success, the creature's spell fails and has no effect."
await test("A creature's Counterspell that fails is told to the Game Master, whichever door the spell went through", async () => {
  const [foe, reader] = await stage(2);
  const doors = [
    ["cast_at_enemy", { characterId: wizard.id, enemyId: foe.id, spell: "Hold Person", level: 4 }, [10, 1], (out) => out.counterspell],
    ["aoe_damage", { casterCharacterId: wizard.id, enemyIds: [foe.id], spell: "Fireball", level: 4 }, [10, ...Array(9).fill(1), 1], (out) => out.counterspell],
    ["pc_attack", { characterId: wizard.id, attacks: [{ targetEnemyId: foe.id, spell: "Scorching Ray", level: 4 }] }, [10, 15, 1, 1], (out) => JSON.stringify(out)],
  ];
  for (const [tool, args, dice, said] of doors) {
    restore(wizard);
    prepare(wizard, "Hold Person");
    breakConcentration(world.campaign(), null, wizard.id, "let go");
    kit.freshRound();
    kit.setEnemy(reader.id, { stats: { spells: ["Counterspell"], spellcasting: { ability: "int", dc: 15, casterLevel: 9, slots: { 3: 3 }, spells: [{ name: "Counterspell", level: 3 }] } } });
    const live = world.encounter();
    kit.saveEncounter({ ...live, reactionsUsed: [], legendary: { ...live.legendary, abilities: {} } });
    const out = ok(await call(wizard, tool, args, ...dice));
    assert.match(String(said(out)), /casts Counterspell \(its reaction, a level-3 slot\) \(INT check \d+ against DC 14\) and fails/, tool);
  }
});

// Contagion leaves the poison and the saves a character's own casting of it
// leaves (its row in spell-mech-overrides.ts). Ray of Frost: "its speed is
// reduced by 10 feet until the start of your next turn." Chill Touch: "it
// can't regain hit points until the start of your next turn." Vampiric Touch:
// "you regain hit points equal to half the amount of necrotic damage dealt."
await test("A creature's attack spell leaves on a character or a pet what its words say", async () => {
  const [foe] = await stage();
  foeCasts(foe, [["Contagion", 5], ["Ray of Frost", 0], ["Chill Touch", 0], ["Shocking Grasp", 0], ["Guiding Bolt", 1], ["Vampiric Touch", 3], ["Acid Arrow", 2], ["Ray of Enfeeblement", 2]]);
  const TOUCH = ["Contagion", "Shocking Grasp", "Vampiric Touch"];
  const cast = async (spell, extra, ...dice) => {
    kit.place(foe.id, 4, TOUCH.includes(spell) ? 5 : 7);
    kit.freshRound();
    kit.enemyTurn(foe.id);
    world.dice(...dice);
    const out = ok(await world.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: friend.id, spell, ...extra }));
    world.clearDice();
    return out;
  };
  const held = (name) => {
    const { conditions, conditionMeta } = sheetOf(friend);
    return conditions.includes(name) ? conditionMeta[name] : null;
  };
  const clean = () => {
    kit.setEnemy(foe.id, { conditions: [], conditionMeta: {} });
    restore(friend);
  };

  const plague = await cast("Contagion", {}, 15);
  // And the count of its saves beside it, where the engine keeps one.
  assert.ok(plague.swings[0].riderCondition.includes("poisoned"));
  assert.deepEqual([held("poisoned").spell, held("poisoned").source], ["Contagion", foe.id]);
  clean();
  assert.equal((await cast("Contagion", {}, 2)).hit, false);
  assert.equal(held("poisoned"), null, "a miss lays nothing");

  await cast("Ray of Frost", {}, 15, 3, 3, 3, 3);
  assert.equal(held("ray of frost").untilTurnOf, foe.id);
  clean();
  await cast("Chill Touch", {}, 15, 3, 3, 3, 3);
  const cold = sheetOf(friend).currentHp;
  prepare(priest, "Cure Wounds");
  kit.place(priest.id, 4, 3);
  await call(priest, "heal", { characterId: friend.id, casterCharacterId: priest.id, spell: "Cure Wounds" }, 5);
  assert.equal(sheetOf(friend).currentHp, cold, "no hit points regained");
  clean();
  await cast("Shocking Grasp", {}, 15, 3, 3, 3, 3);
  assert.equal(held("shocked").untilTurnOf, friend.id);
  clean();
  await cast("Guiding Bolt", {}, 15, 3, 3, 3, 3);
  assert.equal(held("guiding bolt").untilTurnEndOf, foe.id);

  // The creature drinks half of what it dealt.
  clean();
  kit.setEnemy(foe.id, { currentHp: 100 });
  const drunk = await cast("Vampiric Touch", {}, 15, 6, 6, 6);
  assert.equal(kit.enemy(foe.id).currentHp, 100 + Math.floor(drunk.totalDamage / 2));
  kit.setEnemy(foe.id, { currentHp: 200 });

  // Acid Arrow: 4d4, half on a miss, and 2d4 more as the target's next turn ends.
  clean();
  const splash = await cast("Acid Arrow", {}, 2, 4, 4, 4, 4);
  assert.deepEqual([splash.hit, sheetOf(friend).currentHp, held("acid arrow")], [false, 52, null]);
  clean();
  await cast("Acid Arrow", {}, 15, 4, 4, 4, 4);
  assert.equal(sheetOf(friend).currentHp, 44);
  await turnBegins(friend);
  world.dice(3, 3);
  await kit.endTurn(sheetOf(friend).userId);
  world.clearDice();
  assert.deepEqual([sheetOf(friend).currentHp, held("acid arrow")], [38, null]);

  // Ray of Enfeeblement: half damage from a Strength weapon, on both dice paths.
  clean();
  await cast("Ray of Enfeeblement", {}, 15);
  assert.deepEqual(held("enfeebled").saveEnds, { ability: "con", dc: 15 });
  kit.place(foe.id, 4, 5);
  const before = () => kit.enemy(foe.id).currentHp;
  const strike = async (weapon) => {
    const was = before();
    ok(await call(friend, "pc_attack", { characterId: friend.id, attacks: [{ targetEnemyId: foe.id, weapon }] }, 18, 7));
    return was - before();
  };
  const weak = await strike("Longsword");
  world.patch(friend.id, { conditions: [], conditionMeta: {} });
  assert.equal(weak, Math.floor((await strike("Longsword")) / 2));

  // At a companion.
  clean();
  world.patch(friend.id, { pets: [{ name: "Ash", kind: "beast_companion", form: "Wolf", hp: 40, maxHp: 40, ac: 13, speed: 40 }] });
  const bitten = await cast("Ray of Frost", { targetPet: "Ash" }, 15, 3, 3, 3, 3);
  assert.deepEqual(bitten.swings[0].riderCondition, ["ray of frost"]);
  assert.deepEqual(sheetOf(friend).pets[0].conditions, ["ray of frost"]);
  world.patch(friend.id, { pets: [] });
});

// Shield's +5 counts "including against the triggering attack": a hit it turns
// into a miss leaves nothing behind.
await test("Shield answers a creature's spell attack and takes back what its hit left", async () => {
  const [foe] = await stage();
  foeCasts(foe, [["Shocking Grasp", 0], ["Vampiric Touch", 3]]);
  prepare(sorcerer, "Shield");
  kit.place(sorcerer.id, 4, 4);
  kit.place(foe.id, 4, 5);
  kit.setEnemy(foe.id, { currentHp: 100 });
  for (const spell of ["Shocking Grasp", "Vampiric Touch"]) {
    kit.freshRound();
    kit.saveEncounter({ ...world.encounter(), reactionsUsed: [] });
    kit.enemyTurn(foe.id);
    world.dice(6, 6, 6, 6, 6);
    assert.equal(ok(await world.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: sorcerer.id, spell })).hit, true);
    world.clearDice();
    ok(await world.invoke("use_reaction", { characterId: sorcerer.id, feature: "Shield" }));
    assert.deepEqual([sheetOf(sorcerer).conditions.includes("shocked"), sheetOf(sorcerer).currentHp, kit.enemy(foe.id).currentHp], [false, 60, 100], spell);
    world.patch(sorcerer.id, { conditions: [], conditionMeta: {} });
  }
});

// Imprisonment: "if it succeeds, it is immune to this spell if you cast it
// again"; Chaining "restrained ... and it can't move or be moved by any
// means"; Slumber "falls asleep and can't be awoken"; "A dispel magic spell
// can end the spell only if it is cast as a 9th-level spell."
await test("Imprisonment's five prisons are five states, a creature that saved is immune, and only a 9th-level Dispel Magic ends one", async () => {
  const [foe, other] = await stage(2);
  prepare(wizard, "Imprisonment", "Dispel Magic", "Thunderwave");
  world.patch(wizard.id, { gold: 0, equipment: [...sheetOf(wizard).equipment, { name: "Likeness component", qty: 1, worth: 50000 }] });
  // The casting's minute is over: its spell is resolved on this turn.
  const cast = (target, condition, die) => {
    const sheet = sheetOf(wizard);
    const slots = structuredClone(sheet.spellcasting);
    slots.slots[9].used = 0;
    world.patch(wizard.id, { spellcasting: slots, conditions: ["casting complete"], conditionMeta: { "casting complete": { spell: "Imprisonment", source: wizard.id, slotLevel: 9, untilTurnEndOf: wizard.id, turnBegun: true } } });
    return call(wizard, "cast_at_enemy", { characterId: wizard.id, targetEnemyId: target.id, spell: "Imprisonment", level: 9, ...(condition ? { condition } : {}) }, die);
  };
  // "a special component ... worth at least 500gp per Hit Die of the target"
  const likeness = (worth) => world.patch(wizard.id, { equipment: [...sheetOf(wizard).equipment.filter((item) => item.name !== "Likeness component"), { name: "Likeness component", qty: 1, worth }] });
  // The Hand, before anyone is aimed at, asks for one worth a single Hit Die.
  const facts = { ...bundledSpellFacts("Imprisonment"), castingTime: "action" };
  const spells = { imprisonment: { level: 9, school: "Abjuration", castingTime: "1 action", range: "30 feet", concentration: false, desc: "", higherLevel: "", facts } };
  const card = () => deriveHand(sheetOf(wizard), undefined, { spells }).find((entry) => entry.name === "Imprisonment").disabled;
  likeness(499);
  assert.match(String(card()), /worth 500 gp/);
  likeness(500);
  assert.equal(card(), null);
  kit.setEnemy(foe.id, { stats: { hitDice: "20d8+60" } });
  likeness(9999);
  assert.match((await cast(foe, "burial", 2)).error, /worth 10000 gp/, "twenty Hit Dice");
  likeness(10000);
  assert.match((await cast(foe, null, 2)).error, /burial.*chaining.*hedged prison.*minimus containment.*slumber/);
  const strikes = async () => {
    kit.freshRound();
    kit.enemyTurn(foe.id);
    world.dice(15, 15, 3, 3, 3, 3);
    const out = await world.invoke("enemy_attack", { enemyId: foe.id, targetCharacterId: friend.id });
    world.clearDice();
    return out;
  };
  const struck = (target = foe) => call(friend, "pc_attack", { characterId: friend.id, attacks: [{ targetEnemyId: target.id, weapon: "Longsword" }] }, 2, 2);
  const free = () => kit.setEnemy(foe.id, { conditions: [], conditionMeta: {} });
  kit.place(foe.id, 4, 5);

  for (const prison of ["burial", "hedged prison", "minimus containment"]) {
    ok(await cast(foe, prison, 2));
    assert.deepEqual(kit.enemy(foe.id).conditions, [`imprisoned (${prison})`]);
    assert.equal((await strikes()).ok, false, `${prison}: it acts`);
    assert.equal((await struck()).ok, false, `${prison}: nothing reaches it`);
    free();
  }

  ok(await cast(foe, "chaining", 2));
  assert.deepEqual(kit.enemy(foe.id).conditions, ["imprisoned (chaining)", "restrained"]);
  ok(await struck());
  ok(await strikes());
  kit.place(wizard.id, 3, 5);
  ok(await call(wizard, "cast_at_enemy", { characterId: wizard.id, targetEnemyId: foe.id, spell: "Thunderwave", level: 1 }, 2, 2, 2));
  const { x, y } = kit.token(foe.id);
  assert.deepEqual([x, y], [4, 5], "nothing moves it");

  // By a grapple's drag, by a carry on another's turn, or by a teleport.
  kit.setEnemy(foe.id, { conditions: ["imprisoned (chaining)", "restrained", "grappled"], conditionMeta: { ...kit.enemy(foe.id).conditionMeta, grappled: { source: friend.id } } });
  kit.place(friend.id, 5, 5);
  assert.match(String(characterDrag(sheetOf(friend), [kit.enemy(foe.id)], listTokens(kit.map().id)).error), /cannot be dragged: the chains of Imprisonment/);
  assert.match(String((await sameTurn("move_token", { token: foe.id, x: 4, y: 7, forced: true })).error), /cannot be moved: the chains of Imprisonment/);
  assert.deepEqual([kit.token(foe.id).x, kit.token(foe.id).y], [4, 5]);
  kit.setEnemy(foe.id, { conditions: ["imprisoned (chaining)", "restrained"] });

  const dispel = (level, ...dice) => call(wizard, "cast_at_enemy", { characterId: wizard.id, targetEnemyId: foe.id, spell: "Dispel Magic", level }, ...dice);
  assert.match(JSON.stringify(await dispel(8, 20)), /only a Dispel Magic cast from a slot of level 9/);
  assert.ok(kit.enemy(foe.id).conditions.includes("restrained"));
  free();

  ok(await cast(foe, "slumber", 2));
  assert.deepEqual(kit.enemy(foe.id).conditions, ["imprisoned (slumber)", "unconscious", "prone"]);
  ok(await struck());
  assert.ok(kit.enemy(foe.id).conditions.includes("unconscious"), "a blow does not wake it");
  const slots = structuredClone(sheetOf(wizard).spellcasting);
  slots.slots[9].used = 0;
  world.patch(wizard.id, { spellcasting: slots });
  ok(await dispel(9));
  assert.deepEqual(kit.enemy(foe.id).conditions, ["prone"], "awake, and still on the ground");

  // The one that saves is left alone by this caster for good.
  ok(await cast(other, "burial", 20));
  assert.match((await cast(other, "burial", 2)).error, /immune to it if they cast it again/);

  // From a creature, on a character.
  foeCasts(foe, [["Imprisonment", 9]]);
  kit.freshRound();
  kit.enemyTurn(foe.id);
  world.dice(2);
  ok(await world.invoke("cast_at_player", { characterId: friend.id, casterEnemyId: foe.id, spell: "Imprisonment", condition: "chaining" }));
  world.clearDice();
  assert.deepEqual(sheetOf(friend).conditions, ["imprisoned (chaining)", "restrained"]);
});

// An older host strips pc_attack's overchannel unread, and catches one cube of
// Fire Storm's ten on the point it is sent.
await test("On an older host the console hides an attack spell's Overchannel, and Fire Storm's card lays the one cube that host catches", async () => {
  const field = COMBAT_ADJUDICATIONS.find((entry) => entry.name === "pc_attack").fields.find((entry) => entry.name === "overchannel");
  assert.equal(field.host.feature, "attackOverchannel");
  await stage();
  const { area } = cardOf(priest, "Fire Storm");
  assert.equal(areaForHost(area, true), area);
  const single = areaForHost(area, false);
  assert.deepEqual([area.pick, single.pick, single.summary], ["wall", "point", "10-foot cube"]);
  assert.deepEqual(nextPick(single, { at: { x: 3, y: 3 } }, { x: 9, y: 3 }), { at: { x: 9, y: 3 } }, "a second tap moves it");
  assert.equal(areaCells(single, { at: { x: 5, y: 5 } }, kit.map(), { x: 1, y: 1 }).cells.length, 4);
});

await finish();
