// Breaking objects and crossing water, as the engine holds them.
//
// SRD 5.1 (Gamemastering, Objects): an object has an AC by its material and
// hit points by its size; an attack has to hit that AC, and damage adds up
// until the hit points are gone; objects are immune to poison and psychic
// damage. Climbing, Swimming, and Crawling: each foot of swimming costs an
// extra foot unless the creature has a swimming speed.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-objects-terrain");
const world = await openWorld();
const { reachableTiles } = await import("../src/lib/battlemap/movement.ts");

const smash = (args) => world.invoke("damage_object", { material: "wood", size: "medium", ...args });

await test("A named object keeps the damage it has taken: two 10-point blows break an 18 hit point door without the second call carrying the first.", async () => {
  let blow = await smash({ name: "the oak door", damage: "10" });
  assert.equal(blow.ok, true, blow.error);
  assert.equal(blow.result.broken, false);
  blow = await smash({ name: "the oak door", damage: "10" });
  assert.equal(blow.result.broken, true);
});

await test("A character's blow at an object rolls their attack against its AC: a miss does nothing, a hit rolls their weapon's damage.", async () => {
  const brute = world.addHero({
    class: "fighter", level: 1, abilities: { str: 16 },
    proficiencies: { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: ["simple", "martial"] },
    equipment: [{ name: "Greataxe", qty: 1 }],
  });
  // One blow, as the GM says it when something presses (blows: 1).
  world.dice(2);
  let blow = await smash({ name: "the chest", size: "small", characterId: brute.id, weapon: "Greataxe", blows: 1 });
  assert.equal(world.clearDice(), 0);
  assert.equal(blow.result.hit, false);
  // SRD 5.1 Objects, the Object Hit Points table: a Small resilient object
  // (chest, lute) has 10 hit points (3d6), so the blow that breaks it does 10.
  world.dice(15, 7);
  blow = await smash({ name: "the chest", size: "small", characterId: brute.id, weapon: "Greataxe", blows: 1 });
  assert.equal(world.clearDice(), 0);
  assert.equal(blow.result.damage, 7 + 3);
  assert.equal(blow.result.broken, true);
});

await test("an object takes no poison or psychic damage", async () => {
  const blow = await smash({ name: "the idol", damage: "30", damageType: "poison" });
  assert.equal(blow.result.damage, 0);
  assert.equal(blow.result.broken, false);
});

await test("An object's numbers are decided once: an iron gate described on the first blow is still iron, large and thresholded when the next blow names none of it.", async () => {
  let blow = await world.invoke("damage_object", { name: "the portcullis", material: "iron", size: "large", threshold: 10, damage: "12" });
  assert.equal(blow.ok, true, blow.error);
  assert.equal(blow.result.ac, 19);
  assert.equal(blow.result.hp, 27);
  assert.equal(blow.result.damageTaken, 12);
  // The second call says nothing of what it is: a medium wooden thing with
  // no threshold is what a bare call would have read it as.
  blow = await world.invoke("damage_object", { name: "the portcullis", damage: "8" });
  assert.equal(blow.result.ac, 19, "still iron");
  assert.equal(blow.result.hp, 27, "still large");
  assert.equal(blow.result.damage, 0, "8 is under its threshold of 10");
  assert.equal(blow.result.damageTaken, 12);
  blow = await world.invoke("damage_object", { name: "the portcullis", material: "wood", damage: "15" });
  assert.equal(blow.result.ac, 19, "a later call cannot make it another thing");
  assert.equal(blow.result.broken, true, "12 and 15 take its 27");
});

await test("A broken object stays broken: the next blow finds nothing left to break and rolls nothing.", async () => {
  const brute = world.addHero({
    class: "fighter", level: 1, abilities: { str: 16 },
    proficiencies: { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: ["simple", "martial"] },
    equipment: [{ name: "Greataxe", qty: 1 }],
  });
  // A Small resilient crate has the SRD table's 10 hit points.
  let blow = await smash({ name: "the crate", size: "small", damage: "10" });
  assert.equal(blow.result.broken, true);
  blow = await smash({ name: "the crate", size: "small", damage: "10" });
  assert.equal(blow.ok, true, blow.error);
  assert.equal(blow.result.damage, 0);
  assert.equal(blow.result.broken, true);
  assert.match(blow.result.note, /already broken/);
  world.dice(15, 6);
  blow = await smash({ name: "the crate", characterId: brute.id, weapon: "Greataxe" });
  assert.equal(world.clearDice(), 2, "no attack is rolled at a broken object");
  assert.match(blow.result.note, /already broken/);
});

await test("An object is the one of that name where the party is: the crate of the next place is whole, and wood.", async () => {
  const moved = await world.invoke("move_party", { name: "The Old Docks" });
  assert.equal(moved.ok, true, moved.error);
  const blow = await smash({ name: "the crate", size: "small", damage: "3" });
  assert.equal(blow.ok, true, blow.error);
  assert.equal(blow.result.damage, 3);
  assert.equal(blow.result.broken, false);
  assert.doesNotMatch(blow.result.note ?? "", /already broken/);
});

await test("A creature with a swimming speed crosses water at its normal cost; one without pays double.", () => {
  const terrain = "~".repeat(8);
  const walk = reachableTiles(terrain, 8, 1, new Set(), { x: 0, y: 0 }, 6, 1, false);
  const swim = reachableTiles(terrain, 8, 1, new Set(), { x: 0, y: 0 }, 6, 1, false, true);
  assert.equal(walk.size, 3);
  assert.equal(swim.size, 6);
});

// A swing at an object is a melee weapon attack like any other: a raging
// barbarian adds Rage's damage (SRD 5.1, Rage), and exhaustion 3 puts the
// attack roll at disadvantage (SRD 5.1, Exhaustion). It was a plain d20 and
// the weapon's own damage, whatever the swinger was.
await test("A raging barbarian's blow at an object adds Rage's damage, and an exhausted one rolls it at disadvantage.", async () => {
  const brute = world.addHero({
    class: "barbarian", level: 3, abilities: { str: 16 },
    proficiencies: { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: ["simple", "martial"] },
    equipment: [{ name: "Greataxe", qty: 1 }],
  });
  world.patch(brute.id, { conditions: ["raging"], conditionMeta: { raging: { rounds: 10 } } });
  world.dice(15, 5);
  let blow = await smash({ name: "the barrel", size: "large", characterId: brute.id, weapon: "Greataxe", blows: 1 });
  assert.equal(world.clearDice(), 0);
  assert.equal(blow.result.damage, 5 + 3 + 2, JSON.stringify(blow.result));
  world.patch(brute.id, { conditions: [], conditionMeta: {}, exhaustion: 3 });
  world.dice(15, 2);
  blow = await smash({ name: "the barrel", size: "large", characterId: brute.id, weapon: "Greataxe", blows: 1 });
  assert.equal(world.clearDice(), 0, "one d20, not two");
  assert.equal(blow.result.hit, false, JSON.stringify(blow.result));
});

// The arc run of 2026-12-26 (F171): Grusha, a crowbar, a small brass anchor
// on a flat stone, no foe near and no hurry. One attack roll (11 against AC
// 19) and the table was told "the metal was not made to break".
await test("Out of a fight, with nothing pressing, a character's blows at an object go on until it breaks: a few are rolled, the rest is time, and the clock moves by it.", async () => {
  const { getClock } = await import("../src/lib/db/clock.ts");
  const grusha = world.addHero({
    name: "Grusha", class: "barbarian", level: 3, abilities: { str: 16 },
    proficiencies: { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: ["simple", "martial"] },
    equipment: [{ name: "Greataxe", qty: 1 }, { name: "Crowbar", qty: 1 }],
  });
  const anchor = { name: "the brass tide-anchor", material: "iron", size: "small", characterId: grusha.id, weapon: "Crowbar", improvised: true, reason: "Grusha smashes the anchor" };
  const before = getClock(world.campaignId).instant;
  // Five misses in a row (a 2 on each d20) against AC 19: it still gives way.
  world.dice(2, 2, 2, 2, 2);
  const blow = await smash(anchor);
  assert.equal(world.clearDice(), 0, "five blows were rolled");
  assert.equal(blow.ok, true, blow.error);
  assert.equal(blow.result.blows.length, 5);
  assert.equal(blow.result.broken, true, JSON.stringify(blow.result).slice(0, 400));
  assert.match(blow.result.note, /keep at it, and it breaks after about \d+ minutes? of work/);
  assert.ok(getClock(world.campaignId).instant > before, "the clock moved by the work");
  assert.ok(blow.result.passed && blow.result.now, "and the answer says how long and what time it is");
  // Broken is broken: nothing more is rolled.
  world.dice(15, 6);
  const again = await smash(anchor);
  assert.equal(world.clearDice(), 2);
  assert.match(again.result.note, /already broken/);
  // A blow that breaks it as rolled moves no clock.
  const at = getClock(world.campaignId).instant;
  world.dice(19, 6);
  const quick = await smash({ name: "a rotten shutter", material: "wood", size: "tiny", fragile: true, characterId: grusha.id, weapon: "Greataxe" });
  world.clearDice();
  assert.equal(quick.result.broken, true);
  assert.match(quick.result.note, /It breaks on blow 1/);
  assert.equal(getClock(world.campaignId).instant, at);
});

await test("It fails outright only when the weapon cannot harm the object at all, and work that would take all day is told as that, with no time passed.", async () => {
  const { getClock } = await import("../src/lib/db/clock.ts");
  const pip = world.addHero({
    name: "Pip", class: "rogue", level: 1, abilities: { str: 8, dex: 16 },
    proficiencies: { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: ["simple", "martial"] },
    equipment: [{ name: "Dagger", qty: 1 }],
  });
  const at = getClock(world.campaignId).instant;
  // A castle gate's threshold is above the hardest blow a dagger deals.
  world.dice(19, 4);
  const gate = await smash({ name: "the castle gate", material: "iron", size: "large", threshold: 20, characterId: pip.id, weapon: "Dagger" });
  world.clearDice();
  assert.equal(gate.ok, true, gate.error);
  assert.equal(gate.result.broken, false);
  assert.match(gate.result.note, /No amount of this can break it: its damage threshold is 20/);
  assert.equal(gate.result.blows.length, 1, "one blow shows it, not five");
  // A vault door with a thousand hit points: possible, and far too long.
  world.dice(2, 2, 2, 2, 2);
  const vault = await smash({ name: "the vault door", material: "adamantine", hp: 1000, characterId: pip.id, weapon: "Dagger" });
  world.clearDice();
  assert.equal(vault.result.broken, false);
  assert.match(vault.result.note, /it is about .* of work\. Nothing more was struck and no time passed/);
  assert.equal(getClock(world.campaignId).instant, at, "neither moved the clock");
});

await test("In a fight a blow stays a blow: one call, one attack, and several are refused.", async () => {
  const { combatKit } = await import("./lib/enforce-combat.mjs");
  const kit = await combatKit(world);
  const [first] = world.sheets();
  await kit.fight(1);
  kit.giveTurn(first.id);
  world.dice(2);
  const blow = await smash({ name: "the barricade", material: "wood", size: "large", characterId: first.id, weapon: "Greataxe" });
  world.clearDice();
  assert.equal(blow.ok, true, blow.error);
  assert.equal(blow.result.hit, false);
  assert.equal(blow.result.blows, undefined, "one blow, as before");
  const many = await smash({ name: "the barricade", characterId: first.id, weapon: "Greataxe", blows: 5 });
  assert.match(many.error ?? "", /In a fight each blow is one of the character's attacks/);
  await kit.endFight();
});

world.close();
finish();
