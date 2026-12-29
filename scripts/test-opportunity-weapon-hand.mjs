// An opportunity attack swings what the character holds (opportunity-weapon.ts).
//
// Arc run F82: Tobin hung his warhammer on his belt (the sheet's toggle:
// equipped were Chain Mail and Shield only), Sacred Flame took the free hand,
// and when the foe walked off the reaction still rolled "Warhammer
// (opportunity attack) 1d20+3, 1d8+1". He had the free hand and the weapon
// both. SRD 5.1, Opportunity Attacks: "one melee attack"; a reaction has no
// object interaction to draw with, and an unarmed strike is a melee attack.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-opportunity-weapon-hand");
const world = await openWorld();
const kit = await combatKit(world);
const { opportunityWeaponFor } = await import("../src/lib/dm/opportunity-weapon.ts");

const tobin = world.addHero({
  name: "Tobin", class: "cleric", level: 3, maxHp: 30, proficiencies: TRAINED,
  abilities: { str: 14, dex: 10, con: 14, int: 10, wis: 16, cha: 10 },
  equipment: [
    { name: "Warhammer", qty: 1, equipped: false },
    { name: "Shield", qty: 1, equipped: true },
    { name: "Chain Mail", qty: 1, equipped: true },
  ],
});
const gear = (rows) => world.patch(tobin.id, { equipment: rows });
const pick = () => opportunityWeaponFor(world.sheet(tobin.id));

await test("a weapon put away is not swung: the reaction is an unarmed strike", () => {
  const resolved = pick();
  assert.equal(resolved.unarmed, true, resolved.displayName);
});

await test("the weapon in hand is the one swung", () => {
  gear([{ name: "Warhammer", qty: 1, equipped: true }, { name: "Shield", qty: 1, equipped: true }, { name: "Chain Mail", qty: 1, equipped: true }]);
  assert.equal(pick().displayName, "Warhammer");
  // The dagger held, the greatsword on the back: the dagger.
  gear([{ name: "Dagger", qty: 1, equipped: true }, { name: "Greatsword", qty: 1, equipped: false }, { name: "Chain Mail", qty: 1, equipped: true }]);
  assert.equal(pick().displayName, "Dagger");
  // A bow in hand and a sword sheathed: no melee weapon is out.
  gear([{ name: "Shortbow", qty: 1, equipped: true }, { name: "Longsword", qty: 1, equipped: false }]);
  assert.equal(pick().unarmed, true);
});

await test("a sheet that marks nothing as equipped holds what it carries", () => {
  gear([{ name: "Warhammer", qty: 1 }, { name: "Shield", qty: 1 }, { name: "Chain Mail", qty: 1 }]);
  assert.equal(pick().displayName, "Warhammer");
});

await test("the walk's swing is the unarmed strike, not the hammer on the belt", async () => {
  gear([{ name: "Warhammer", qty: 1, equipped: false }, { name: "Shield", qty: 1, equipped: true }, { name: "Chain Mail", qty: 1, equipped: true }]);
  await kit.fight(1, { heroFaces: { [tobin.id]: 3 }, enemyFace: 19 });
  const [foe] = world.enemies();
  kit.place(tobin.id, 5, 5);
  kit.place(foe.id, 5, 6);
  // The d20, then an 8 for any damage die: the hammer would deal 1d8+2 = 10,
  // an unarmed strike deals 1 + Strength 2 = 3 and rolls no die.
  world.dice(15, 8);
  const out = await world.invoke("move_token", { token: foe.id, x: 5, y: 11 });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  const [swing] = out.result.opportunityAttacks ?? [];
  assert.match(swing ?? "", /opportunity attack[^:]*: 3 damage/, JSON.stringify(out.result).slice(0, 600));
  await kit.endFight();
});

finish();
