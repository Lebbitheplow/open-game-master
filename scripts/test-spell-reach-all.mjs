// A spell cast on several creatures answers for all of them at once
// (cast-reach.ts spellReachProblemAll).
//
// Arc run F160: Tobin's Bless on Grusha, Ilvane and Pip, two of them out of
// its 30 feet. The refusal named Grusha's 35 ft and nobody else; the GM
// walked Tobin 15 feet, which put Grusha in and left the other two out, and
// stopped, the action unspent and no question asked of the player.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { cleric } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-spell-reach-all");
const world = await openWorld();
const kit = await combatKit(world);

const tobin = world.addHero(cleric(5, { name: "Tobin", spellcasting: { prepared: ["Bless", "Shield of Faith"] } }));
const hero = (name) => world.addHero({ name, class: "fighter", level: 3, maxHp: 28, proficiencies: TRAINED });
const grusha = hero("Grusha");
const ilvane = hero("Ilvane");
const pip = hero("Pip");
const slotsUsed = () => world.sheet(tobin.id).spellcasting.slots[1].used;

async function stage() {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [tobin.id]: 19, [grusha.id]: 3, [ilvane.id]: 3, [pip.id]: 3 }, enemyFace: 1 });
  kit.openField();
  kit.scatter();
  // Tobin at the left; Pip beside him, Grusha 35 ft off, Ilvane 40 ft.
  kit.place(tobin.id, 2, 5);
  kit.place(pip.id, 3, 5);
  kit.place(grusha.id, 9, 5);
  kit.place(ilvane.id, 10, 6);
  kit.place(world.enemies()[0].id, 15, 12);
}
const bless = (ids) => world.invoke("cast_buff", { characterId: tobin.id, spell: "Bless", targetCharacterIds: ids });

await test("three named, two out of reach: everyone is told once, with the square that reaches them all", async () => {
  await stage();
  const before = slotsUsed();
  const out = await bless([grusha.id, ilvane.id, pip.id]);
  assert.equal(out.ok, false);
  assert.equal(slotsUsed(), before, "a slot was spent on a refused cast");
  assert.match(out.error, /^Bless reaches 30 ft from Tobin\. In reach: Pip \(5 ft\)\. Out of reach: Grusha \(35 ft\), Ilvane \(40 ft\)\./);
  const square = /From \((\d+),(\d+)\), (\d+) ft from where Tobin stands, all of them would be within it\./.exec(out.error);
  assert.ok(square, out.error);
  assert.match(out.error, /Ask the player whether Tobin moves first or casts it on those in reach, and name only the creatures it is cast on\. Nothing was spent\.$/);
  // The square is real: standing there, the same cast goes through.
  kit.place(tobin.id, Number(square[1]), Number(square[2]));
  const cast = await bless([grusha.id, ilvane.id, pip.id]);
  assert.equal(cast.ok, true, cast.error);
  assert.deepEqual([...cast.result.targets].sort(), ["Grusha", "Ilvane", "Pip"]);
});

await test("one creature named keeps the plain single answer", async () => {
  await stage();
  const out = await bless([ilvane.id]);
  assert.equal(out.ok, false);
  assert.match(out.error, /^Ilvane is 40 ft from Tobin, beyond Bless's reach of 30 ft\./);
  assert.doesNotMatch(out.error, /In reach:/);
});

await test("everyone in reach: no refusal at all", async () => {
  await stage();
  kit.place(grusha.id, 4, 5);
  kit.place(ilvane.id, 4, 6);
  const out = await bless([grusha.id, ilvane.id, pip.id]);
  assert.equal(out.ok, true, out.error);
  await kit.endFight();
});

finish();
