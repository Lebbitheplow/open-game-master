// Sleep, Color Spray and the words of power on people of the story with no fight
// on (src/lib/dm/story-hit-points.ts): the server rolls the dice and spends them
// on the hit points of the block each would stand in a fight with, the fewest
// first. Epic run 2027-01-01, #21: "I slip up to the gap and cast Sleep on the
// clerk and whoever's close to him" was answered "has no sheet, so the server
// keeps no hit points", the slot went, and the teller decided who slept.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { caster } from "./lib/enforce-spell-kit.mjs";

const { test, finish } = suite("test-enforce-story-hit-points");
const { createNpcFromDraft, getNpcByName } = await import("../src/lib/db/npcs.ts");
const { normalizeNpcDraft } = await import("../src/lib/npcs/forge.ts");
const { npcRosterForPrompt } = await import("../src/lib/dm/social-tools.ts");

const SPELLS = ["Sleep", "Color Spray", "Power Word Stun", "Power Word Kill", "Irresistible Dance", "Divine Word", "Charm Person", "Hold Person"];
const HEDDA = { name: "Hedda Karrow", ...caster("wizard", "int", SPELLS, ["Light"], 17), equipment: [{ name: "Component pouch", qty: 1 }] };

async function scene(...people) {
  const world = await openWorld();
  world.clearDice();
  await world.invoke("move_party", { name: "Candlewick", description: "A river town.", kind: "town" });
  const hero = world.addHero(HEDDA);
  people.forEach((person) => createNpcFromDraft(world.campaignId, normalizeNpcDraft({ attitude: "indifferent", location: "Candlewick", ...person }).draft));
  return { world, id: hero.id };
}
const PEEN = { name: "Aldous Peen", role: "clerk" };
const cast = (world, id, spell, onNpc, more = {}) => world.invoke("use_spell_slot", { characterId: id, spell, ...(onNpc ? { onNpc } : {}), ...more });
const slots = (world, id, level) => world.sheet(id).spellcasting.slots[String(level)].used;
const line = (world, name) => npcRosterForPrompt(world.campaignId).find((each) => each.name === name).state;

await test("Sleep on the clerk and whoever is close: one roll of 5d8, the fewest hit points first, and whoever the rest cannot cover stays awake.", async () => {
  const { world, id } = await scene(PEEN, { name: "Bren", statBlock: "guard" }, { name: "Muriella", statBlock: "veteran" });
  world.dice(4, 4, 4, 4, 4);
  const out = await cast(world, id, "Sleep", "Muriella, Bren, Aldous Peen");
  assert.equal(out.ok, true, out.error);
  const [pool, first, second, third] = out.result.noSave;
  assert.match(pool, /5d8: 20 hit points of creatures, the fewest first/);
  assert.match(first, /^Aldous Peen FALLS ASLEEP \(4 hit points; 16 left\)/);
  assert.match(second, /^Bren FALLS ASLEEP \(11 hit points; 5 left\)/);
  assert.match(third, /^Muriella is UNAFFECTED \(58 hit points, more than the 5 left\)/);
  assert.equal(slots(world, id, 1), 1);
  assert.match(line(world, "Aldous Peen"), /asleep by Hedda Karrow \(Sleep, 1 minute left\)/);
  assert.equal(line(world, "Muriella"), "");
  assert.doesNotMatch(JSON.stringify(out.result), /keeps no hit points/);
});

await test("A higher slot rolls two more dice a level.", async () => {
  const { world, id } = await scene(PEEN);
  world.dice(1, 1, 1, 1, 1, 1, 1);
  const out = await cast(world, id, "Sleep", "Aldous Peen", { level: 2 });
  assert.match(out.result.noSave[0], /7d8: 7 hit points/);
});

await test("The minute ends it, a shake or a blow ends it sooner, and nobody talks a sleeper round.", async () => {
  const { world, id } = await scene(PEEN);
  world.dice(4, 4, 4, 4, 4);
  await cast(world, id, "Sleep", "Aldous Peen");
  const talk = await world.invoke("social_check", { characterId: id, npc: "Aldous Peen", approach: "persuade" });
  assert.equal(talk.ok, false);
  assert.match(talk.error, /asleep by Hedda Karrow/);
  const passed = await world.invoke("pass_time", { amount: 5, unit: "minutes" });
  assert.match(passed.result.spellsEnded[0], /Aldous Peen wakes/);
  assert.equal(line(world, "Aldous Peen"), "");
  world.clearDice();
  world.dice(4, 4, 4, 4, 4);
  await cast(world, id, "Sleep", "Aldous Peen");
  const shaken = await world.invoke("npc_state", { name: "Aldous Peen", condition: "up" });
  assert.match(shaken.result.spellsEnded[0], /wakes/);
});

await test("A stranger under the arch has a commoner's hit points, and is not put on the record for a minute's sleep.", async () => {
  const { world, id } = await scene();
  world.dice(2, 2, 2, 2, 2);
  const out = await cast(world, id, "Sleep", "the watchman under the east arch");
  assert.match(out.result.noSave[1], /the watchman under the east arch FALLS ASLEEP \(4 hit points as a commoner; 6 left\)/);
  assert.equal(getNpcByName(world.campaignId, "the watchman under the east arch"), null);
});

await test("Nobody named with people standing near: whom it caught is asked, and no slot is spent.", async () => {
  const { world, id } = await scene(PEEN);
  world.say("dm", "Aldous Peen leans at his shutter, counting coins.");
  const out = await cast(world, id, "Sleep");
  assert.equal(out.ok, false);
  assert.match(out.error, /send it again with onNpc naming everyone in its area.*Near the party: Aldous Peen/);
  assert.equal(slots(world, id, 1), 0);
});

await test("Undead and those who cannot be charmed are passed over, and cost the dice nothing.", async () => {
  const { world, id } = await scene({ name: "The Grey Lodger", statBlock: "zombie" }, PEEN);
  world.dice(1, 1, 1, 1, 1);
  const out = await cast(world, id, "Sleep", "The Grey Lodger, Aldous Peen");
  assert.ok(out.result.noSave.some((each) => /The Grey Lodger is undead: Sleep passes them over/.test(each)), JSON.stringify(out.result.noSave));
  assert.ok(out.result.noSave.some((each) => /Aldous Peen FALLS ASLEEP \(4 hit points; 1 left\)/.test(each)));
});

await test("aoe_damage and cast_at_enemy with no fight on lead to the same dice.", async () => {
  const { world, id } = await scene(PEEN);
  const area = await world.invoke("aoe_damage", { casterCharacterId: id, spell: "Sleep", targetEnemyIds: ["Aldous Peen"] });
  assert.equal(area.ok, false);
  assert.match(area.error, /send use_spell_slot with Sleep and onNpc/);
  world.dice(4, 4, 4, 4, 4);
  const one = await world.invoke("cast_at_enemy", { characterId: id, spell: "Sleep", targetEnemyId: "Aldous Peen" });
  assert.equal(one.ok, true, one.error);
  assert.match(one.result.noSave[1], /FALLS ASLEEP/);
});

await test("Color Spray blinds from the same kind of pool.", async () => {
  const { world, id } = await scene(PEEN);
  world.dice(3, 3, 3, 3, 3, 3);
  const out = await cast(world, id, "Color Spray", "Aldous Peen");
  assert.match(out.result.noSave.join(" "), /6d10: 18 hit points.*Aldous Peen IS BLINDED/);
});

await test("The words of power read hit points and roll no opening save; Irresistible Dance asks nothing as it begins.", async () => {
  const { world, id } = await scene(PEEN, { name: "Bren", statBlock: "guard" }, { name: "Old Wyrm", statBlock: "adult-red-dragon" });
  const stun = await cast(world, id, "Power Word Stun", "Aldous Peen");
  assert.match(stun.result.noSave[0], /Aldous Peen is STUNNED \(4 hit points\), with no save as it begins; a CON save against DC \d+ at the end of each of their turns ends it/);
  assert.equal(stun.result.saves, undefined);
  const dance = await cast(world, id, "Irresistible Dance", "Bren");
  assert.equal(dance.ok, true, dance.error);
  assert.match(dance.result.noSave[0], /Bren is DANCING, with no save as it begins; a WIS save against DC \d+ as an action ends it/);
  const kill = await cast(world, id, "Power Word Kill", "Bren");
  assert.match(kill.result.noSave[0], /Bren DIES, at 11 hit points \(their record says so\)/);
  assert.equal(getNpcByName(world.campaignId, "Bren").state.condition, "dead");
});

await test("A spell of saves is rolled as it was, and one nobody can be taken by rolls nothing.", async () => {
  const { world, id } = await scene(PEEN, { name: "The Brass Porter", statBlock: "shield-guardian" });
  world.dice(2);
  const held = await cast(world, id, "Hold Person", "Aldous Peen");
  assert.match(held.result.saves[0], /Aldous Peen FAILED \(WIS \d+ against DC \d+\)/);
});

finish();
