// A creature's traits are its own on either side of the fight (arc run
// 2026-12-28): conjured dire wolves and a druid in wolf shape bit beside an
// ally with one d20, while a foe's wolf had Pack Tactics. Every trait the
// engine reads off a foe's block is read off the party's: a form worn, a
// creature a spell made a sheet of, a pet.
//
// SRD 5.1: Pack Tactics ("advantage on an attack roll against a creature if
// at least one of the wolf's allies is within 5 feet of the creature and the
// ally isn't incapacitated"); Undead Fortitude; Regeneration; Flyby; Nimble
// Escape; Keen Hearing and Smell; Magic Resistance; Magic Weapons.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { board, handOnDue, holdTurn, nextTurn } from "./lib/enforce-zones.mjs";

const { test, finish } = suite("test-enforce-party-traits");
const { wildShapeRecord, findShapeForm } = await import("../src/lib/srd/beast-forms.ts");
const { summonRecord } = await import("../src/lib/dm/summon-rules.ts");
const { setSheetSummon } = await import("../src/lib/db/sheets.ts");
const { partyTrait, partyKeen } = await import("../src/lib/dm/party-traits-logic.ts");
const { bonusRouteFor } = await import("../src/lib/dm/bonus-routes.ts");
const { heldSaveTraits } = await import("../src/lib/srd/trait-rules.ts");
const { passiveScore } = await import("../src/lib/dm/check-tools.ts");

const HERO = (extra = {}) => ({ class: "fighter", level: 6, maxHp: 50, ...extra });
const worn = (name, kind = "wildshape") => wildShapeRecord(findShapeForm(name), { kind, abilities: findShapeForm(name).abilities });
const made = (name, spell = "Conjure Animals") => summonRecord(findShapeForm(name), { spell, casterId: "", casterName: "", concentration: false, castId: "cast" });

// Two heroes and a foe between them: the first swings, the second stands
// beside the foe or far off.
async function stage(ally = { x: 6, y: 4 }) {
  const staged = await board([HERO(), HERO()], { 0: { x: 4, y: 4 }, 1: ally, e0: { x: 5, y: 4 } });
  holdTurn(staged.world, staged.sheets[0].id);
  return staged;
}
// Both d20s of one attack are queued; a die left over was never thrown.
async function swing(world, hero, enemy) {
  world.dice(2, 3);
  const out = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, weapon: "Bite" });
  const left = world.clearDice();
  assert.equal(out.ok, true, out.error);
  return { left, text: JSON.stringify(out.result) };
}

await test("A druid in wolf shape bites with Pack Tactics beside an ally, and without one alone.", async () => {
  for (const [ally, dice] of [[{ x: 6, y: 4 }, 0], [{ x: 20, y: 8 }, 1]]) {
    const { world, sheets: [hero], enemies: [foe] } = await stage(ally);
    world.patch(hero.id, { wildShape: worn("Wolf") });
    const { left, text } = await swing(world, hero, foe);
    assert.equal(left, dice, text);
    assert.equal(/Pack Tactics/.test(text), dice === 0, text);
    world.close();
  }
});

await test("A conjured dire wolf on its own sheet has it too.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await stage();
  setSheetSummon(hero.id, made("Dire Wolf"));
  const { left, text } = await swing(world, hero, foe);
  assert.equal(left, 0, text);
  assert.match(text, /Pack Tactics/);
  world.close();
});

await test("A story pet wolf has its owner beside the foe for its pack.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await stage({ x: 20, y: 8 });
  assert.equal((await world.invoke("summon_pet", { characterId: hero.id, kind: "other", form: "wolf", name: "Patch" })).ok, true);
  holdTurn(world, hero.id);
  world.dice(2, 3);
  const out = await world.invoke("pet_attack", { characterId: hero.id, targetEnemyId: foe.id });
  assert.equal(world.clearDice(), 0, JSON.stringify(out));
  assert.match(out.result.situation, /Pack Tactics/);
  world.close();
});

await test("A zombie the party raised saves with Undead Fortitude: up at 1 hit point on a success, gone on a failure, and radiant damage asks nothing.", async () => {
  for (const [face, type, stands] of [[20, "slashing", true], [1, "slashing", false], [20, "radiant", false]]) {
    const { world, sheets: [zombie] } = await stage();
    setSheetSummon(zombie.id, made("Zombie", "Animate Dead"));
    world.patch(zombie.id, { currentHp: 5 });
    world.dice(face);
    const out = await world.invoke("apply_damage", { characterId: zombie.id, amount: 8, type });
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    assert.equal(world.sheet(zombie.id)?.currentHp === 1, stands, JSON.stringify(out.result));
    world.close();
  }
});

await test("A troll's form heals 10 as its turn starts, and not after fire.", async () => {
  for (const [type, healed] of [["slashing", true], ["fire", false]]) {
    const { world, sheets: [hero] } = await stage();
    world.patch(hero.id, { wildShape: worn("Troll", "polymorph") });
    holdTurn(world, world.sheets()[1].id);
    assert.equal((await world.invoke("apply_damage", { characterId: hero.id, amount: 30, type })).ok, true);
    const before = world.sheet(hero.id).wildShape.beastHp;
    for (let moves = 0; moves < 4 && world.encounter().order[world.encounter().turnIndex]?.characterId !== hero.id; moves += 1) nextTurn(world);
    handOnDue(world);
    assert.equal(world.sheet(hero.id).wildShape.beastHp, before + (healed ? 10 : 0));
    world.close();
  }
});

await test("The traits read off the block: a goblin's Nimble Escape, an owl's Flyby, a unicorn's Magic Resistance and Magic Weapons, a wolf's nose.", async () => {
  const { world, sheets: [hero] } = await stage();
  const as = (name) => ({ ...world.sheet(hero.id), wildShape: worn(name, "polymorph") });
  assert.equal(bonusRouteFor(as("Goblin"), "hide")?.feature, "Nimble Escape");
  assert.equal(bonusRouteFor(world.sheet(hero.id), "hide"), null);
  assert.equal(bonusRouteFor(as("Orc"), "dash")?.feature, "Aggressive");
  assert.equal(partyTrait(as("Owl"), "flyby"), true);
  assert.equal(partyTrait(as("Unicorn"), "magicWeapons"), true);
  assert.ok(heldSaveTraits(as("Unicorn")).some((trait) => trait.magical && /Magic Resistance/.test(trait.note)));
  assert.equal(partyKeen(as("Wolf"), "sight"), null);
  assert.match(partyKeen(as("Wolf"), "hearing"), /hearing, smell/);
  const own = passiveScore(world.campaign(), world.sheet(hero.id), "perception");
  assert.ok(passiveScore(world.campaign(), as("Wolf"), "perception") >= own + 5);
  world.close();
});

finish();
