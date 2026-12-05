// Spells cast through a weapon (issue 1224): Booming Blade, Green-Flame Blade
// and the packs' kin are an attack with the caster's own weapon, its roll and
// its damage, plus the spell's dice on a hit. pc_attack rolled them as spell
// attacks with no weapon in them, and Booming Blade's Self range made it a
// ranged attack at disadvantage against the creature beside the caster. The
// Hand's card showed the same spell attack.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { fightDummies, freshTurn, layMap, wizard } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-weapon-spells");
const { weaponSpellReach, weaponSpellExtra, weaponSpellReachTiles } = await import("../src/lib/srd/weapon-spell.ts");
const { parseSpellMech, spellMechFor } = await import("../src/lib/srd/spell-mechanics.ts");
const { checkSpellMech } = await import("../src/lib/homebrew/spell-mech-schema.ts");
const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");

await test("the words of a spell cast through a weapon read as that weapon's attack", () => {
  const cases = [
    // Booming Blade as the rulebooks print it, and as ODM restates it.
    ["You brandish the weapon used in the spell's casting and make a melee attack with it against one creature within 5 feet of you.", "melee"],
    ["As part of the action used to cast this spell, you must make a melee attack with a weapon against one creature within the spell's range.", "melee"],
    ["Make a melee attack with the weapon you cast this through, against a creature within 5 feet.", "melee"],
    // Level Up's Air Wave, Deep Magic's Biting Arrow and Thunderous Charge.
    ["Your deft weapon swing sends a wave of cutting air to assault a creature within range. Make a melee weapon attack against the target.", "melee"],
    ["As part of the action used to cast this spell, you make a ranged weapon attack with a bow, a crossbow, or a thrown weapon.", "ranged"],
    ["With a thunderous battle cry, you move up to 10 feet in a straight line and make a melee weapon attack.", "melee"],
    // A spell attack is not a weapon attack.
    ["Make a melee spell attack against a creature within your reach.", null],
    // The attack is someone else's, or a later one's.
    ["The hawk and dagger fly into the air and make a melee attack against one creature you select within 60 feet.", null],
    ["If the target can hear you, it can use its reaction to make one melee weapon attack and then move up to half its speed.", null],
    ["The next time you make a ranged weapon attack while this spell is active, the ammunition becomes a bolt of lightning.", null],
    ["If you make a melee attack that scores a critical hit while the spell is in effect on you, all your illusory weapons also strike.", null],
    ["* By using your action to make a melee attack and expending 1 charge, you can attack with it.", null],
    ["You gain an additional action on your turn, which may only be used to make a melee attack with your unarmed strike.", null],
  ];
  for (const [desc, reach] of cases) {
    assert.equal(weaponSpellReach(desc), reach, desc);
  }
});

await test("the spell's dice on a hit grow with the caster, from nothing before 5th level", () => {
  const blade = spellMechFor(["Booming Blade"]);
  assert.equal(blade?.resolution, "attack");
  assert.equal(blade?.weapon?.reach, "melee");
  assert.equal(blade?.attack, undefined, "no spell attack");
  assert.equal(weaponSpellExtra(blade.weapon, 4), null);
  assert.deepEqual(weaponSpellExtra(blade.weapon, 5), { dice: "1d8", type: "thunder" });
  assert.deepEqual(weaponSpellExtra(blade.weapon, 11), { dice: "2d8", type: "thunder" });
  assert.deepEqual(weaponSpellExtra(blade.weapon, 17), { dice: "3d8", type: "thunder" });
  assert.deepEqual(weaponSpellExtra(spellMechFor(["Green-Flame Blade"]).weapon, 5), { dice: "1d8", type: "fire" });
  // A workshop copy keeps the block.
  assert.ok("mech" in checkSpellMech(blade), JSON.stringify(checkSpellMech(blade)));
  assert.deepEqual(checkSpellMech(blade).mech.weapon, blade.weapon);
  // Prose read: a weapon attack, before any save the hit asks for.
  assert.deepEqual(parseSpellMech({ desc: "As part of the action used to cast this spell, you make a ranged weapon attack with a bow or a crossbow against one creature within range." }), { resolution: "attack", weapon: { reach: "ranged" } });
});

await test("a melee swing reaches only as far as the spell lets it", () => {
  assert.equal(weaponSpellReachTiles(2, { kind: "self", areaFeet: 5 }), 1, "Booming Blade's 5 feet, whatever a glaive reaches");
  assert.equal(weaponSpellReachTiles(1, { kind: "feet", feet: 30 }), 6, "Air Wave's 30 feet");
  assert.equal(weaponSpellReachTiles(2, { kind: "self" }), 2, "a Self range with no radius leaves the weapon's own");
});

await test("the weapon a spell is cast through is its material: no pouch or focus is asked beside it", async () => {
  const { focusProblem } = await import("../src/lib/dm/cast-materials.ts");
  const { bundledSpellFacts } = await import("../src/lib/srd/spell-facts.ts");
  const facts = bundledSpellFacts("Booming Blade");
  assert.equal(facts?.castThrough, "melee");
  const caster = (equipment) => ({ name: "Wil", class: "wizard", classes: [], equipment, spellcasting: null });
  assert.equal(focusProblem(caster([{ name: "Longsword", qty: 1 }]), facts), null);
  assert.match(focusProblem(caster([{ name: "Light Crossbow", qty: 1 }]), facts)?.error ?? "", /component pouch/);
});

const FIELD = Array.from({ length: 5 }, () => ".".repeat(30));
const TRAINED = { saves: ["int", "wis"], skills: [], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: ["simple", "martial"] };
const bladeMage = (level, equipment) =>
  wizard(level, { abilities: { str: 16, int: 16, con: 14, dex: 14 }, proficiencies: TRAINED, equipment, spellcasting: { cantrips: ["Booming Blade", "Green-Flame Blade", "Fire Bolt"] } });

async function table(level, equipment, apart = 1) {
  const world = await openWorld();
  const hero = world.addHero(bladeMage(level, equipment));
  const [enemy] = await fightDummies(world, 1, { heroFaces: { [hero.id]: 20 } });
  await layMap(world, FIELD, { [hero.id]: { x: 1, y: 2 }, [enemy.id]: { x: 1 + apart, y: 2 } });
  await freshTurn(world);
  return { world, hero, enemy };
}

const notes = (out) => [...(out.result?.conditionEffects ?? []), ...(out.result?.notes ?? [])].join(" | ");

await test("Booming Blade beside its target is the longsword's melee swing, with the thunder on a hit", async () => {
  const { world, hero, enemy } = await table(5, [{ name: "Longsword", qty: 1 }]);
  world.dice(15, 5, 5);
  const out = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Booming Blade", weapon: "Longsword" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.weapon, "Longsword");
  // 15 + Strength 3 + proficiency 3: the sword's roll, not the spell's.
  assert.equal(out.result.rolled, 21);
  assert.deepEqual(out.result.damageByType, ["8 slashing", "5 thunder"]);
  assert.doesNotMatch(notes(out), /disadvantage on ranged attacks/);
  // The casting spends the action, and no swing of the Attack action is left.
  assert.equal(world.encounter().turnBudget.actionUsed, true);
  world.dice(15, 5);
  const again = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, weapon: "Longsword" });
  world.clearDice();
  assert.equal(again.ok, false, "a second swing rode the casting's action");
  world.close();
});

await test("named no weapon, it goes through their best melee weapon; below 5th level it adds nothing", async () => {
  const { world, hero, enemy } = await table(4, [{ name: "Light Crossbow", qty: 1 }, { name: "Longsword", qty: 1 }]);
  world.dice(15, 5);
  const out = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Booming Blade" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.weapon, "Longsword");
  assert.deepEqual(out.result.damageByType ?? [`${out.result.damage} slashing`], ["8 slashing"]);
  world.close();
});

await test("with no melee weapon, or with a bow named, nothing is cast or spent", async () => {
  const { world, hero, enemy } = await table(5, [{ name: "Light Crossbow", qty: 1 }]);
  const unnamed = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Booming Blade" });
  assert.equal(unnamed.ok, false);
  assert.match(unnamed.error, /melee weapon/);
  const bow = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Green-Flame Blade", weapon: "Light Crossbow" });
  assert.equal(bow.ok, false);
  assert.match(bow.error, /melee weapon/);
  assert.equal(world.encounter().turnBudget?.actionUsed ?? false, false);
  world.close();
});

await test("Fire Bolt is still a ranged spell attack", async () => {
  const { world, hero, enemy } = await table(5, [{ name: "Longsword", qty: 1 }], 4);
  world.dice(15, 5, 5);
  const out = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Fire Bolt" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  // 15 + Intelligence 3 + proficiency 3.
  assert.equal(out.result.rolled, 21);
  assert.equal(out.result.damageType, "fire");
  world.close();
});

await test("the Hand's card is the swing pc_attack makes: the sword's roll and dice, the thunder beside them, a melee reach", async () => {
  const world = await openWorld();
  const hero = world.addHero(bladeMage(5, [{ name: "Longsword", qty: 1 }]));
  const hand = deriveHand(world.sheet(hero.id), FRESH_TURN, {});
  const sword = hand.find((card) => card.id === "attack:longsword");
  const blade = hand.find((card) => card.name === "Booming Blade");
  assert.ok(sword && blade);
  assert.equal(blade.toHit, sword.toHit);
  assert.equal(blade.damage, `${sword.damage}+1d8`);
  assert.equal(blade.damageType, "slashing");
  assert.equal(blade.melee, true);
  assert.equal(blade.range, "5 ft");
  assert.match(blade.rules, /Cast through your Longsword/);
  // With no melee weapon the card says why it cannot be played.
  world.patch(hero.id, { equipment: [{ name: "Light Crossbow", qty: 1 }] });
  const bare = deriveHand(world.sheet(hero.id), FRESH_TURN, {}).find((card) => card.name === "Booming Blade");
  assert.match(bare.disabled ?? "", /melee weapon/);
  world.close();
});

finish();
