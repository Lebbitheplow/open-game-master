// A spell that asks a save, cast on somebody of the story with no sheet and no
// fight on: the server rolls it with their own numbers (src/lib/dm/story-saves.ts),
// and the caster is told what the rule says they learn. Arc run 2026-12-28, #9:
// Suggestion on a guard was refused by cast_at_enemy, then paid for through
// use_spell_slot with nobody rolling, and a Zone of Truth never said whom it
// held. And #95: Divine Sense was told and its use never spent.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { caster } from "./lib/enforce-spell-kit.mjs";
import { board } from "./lib/enforce-zones.mjs";

const { test, finish } = suite("test-enforce-story-saves");
const { createNpcFromDraft } = await import("../src/lib/db/npcs.ts");
const { normalizeNpcDraft } = await import("../src/lib/npcs/forge.ts");
const { cardCounter, directCardCall } = await import("../src/lib/dm/intent-logic.ts");
const { storyRollLine, storySaveRow, STORY_SAVE_SPELLS } = await import("../src/lib/dm/story-saves-logic.ts");
const { spellMechanicsFor } = await import("../src/lib/content/index.ts");

const SPELLS = ["Suggestion", "Charm Person", "Mass Suggestion", "Dominate Person", "Zone of Truth", "Detect Thoughts", "Scrying", "Dream", "Telekinesis", "Glyph of Warding", "Hold Person"];
const WIZARD = { name: "Ode", ...caster("wizard", "int", SPELLS, ["Light", "Sacred Flame"], 13), equipment: [{ name: "Component pouch", qty: 1 }, { name: "Silver mirror", qty: 1, worth: 1000 }, { name: "Diamond dust", qty: 1, worth: 400 }] };

const cast = (world, person) => createNpcFromDraft(world.campaignId, normalizeNpcDraft({ attitude: "indifferent", location: "Highmoor", ...person }).draft);

const narrate = (world, content) => world.say("dm", content);

async function scene(...people) {
  const world = await openWorld();
  world.clearDice();
  await world.invoke("move_party", { name: "Highmoor", description: "A walled town.", kind: "town" });
  const hero = world.addHero(WIZARD);
  people.forEach((person) => cast(world, person));
  return { world, id: hero.id };
}
const REED = { name: "Brother Reed", role: "guard" };
const slots = (world, id, level) => world.sheet(id).spellcasting.slots[String(level)].used;
const said = (out) => JSON.stringify(out.result ?? out);

await test("Suggestion on Brother Reed rolls his Wisdom save: failed, he follows it and the spell is held.", async () => {
  const { world, id } = await scene(REED);
  world.dice(2);
  const out = await world.invoke("use_spell_slot", { characterId: id, spell: "Suggestion", onNpc: "Brother Reed" });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.saves[0], /^Brother Reed FAILED \(WIS \d+ against DC \d+\): Brother Reed follows the course suggested/);
  assert.equal(slots(world, id, 2), 1);
  assert.equal(world.sheet(id).concentratingOn, "Suggestion");
});

await test("He saves: the spell holds nobody, the slot is gone and the caster is not left concentrating.", async () => {
  const { world, id } = await scene(REED);
  world.dice(20);
  const out = await world.invoke("use_spell_slot", { characterId: id, spell: "Suggestion", onNpc: "Brother Reed" });
  assert.match(out.result.saves[0], /Brother Reed SAVED/);
  assert.equal(slots(world, id, 2), 1);
  assert.equal(world.sheet(id).concentratingOn ?? null, null);
  assert.match(said(out), /no longer concentrating/);
});

await test("cast_at_enemy at a person with no fight on is carried to the same save, not refused.", async () => {
  const { world, id } = await scene(REED);
  world.dice(2);
  const out = await world.invoke("cast_at_enemy", { characterId: id, spell: "Suggestion", targetEnemyId: "Brother Reed" });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.saves[0], /Brother Reed FAILED/);
  assert.equal(slots(world, id, 2), 1);
  const nobody = await world.invoke("cast_at_enemy", { characterId: id, spell: "Suggestion", targetEnemyId: "Nobody Known" });
  assert.equal(nobody.ok, false);
  assert.match(nobody.error, /use_spell_slot with onNpc/);
  assert.equal(slots(world, id, 2), 1);
});

await test("Someone nobody tracks saves as an ordinary person, and the answer says so; their own block's numbers are used when they have one.", async () => {
  const { world, id } = await scene({ name: "Oda", statBlock: "priest" });
  world.dice(10);
  const stranger = await world.invoke("use_spell_slot", { characterId: id, spell: "Charm Person", onNpc: "the ferryman" });
  assert.match(stranger.result.saves[0], /the ferryman .*WIS 10 against DC \d+, rolled as a commoner/);
  assert.match(stranger.result.casterLearns, /knows the caster charmed it/);
  world.dice(10);
  const priest = await world.invoke("use_spell_slot", { characterId: id, spell: "Charm Person", onNpc: "Oda" });
  assert.match(priest.result.saves[0], /Oda .*WIS 13 against/);
});

await test("One casting takes as many as it holds: two names on a first-level Charm Person cost nothing, a second-level slot takes both.", async () => {
  const { world, id } = await scene(REED, { name: "Oda" });
  const over = await world.invoke("use_spell_slot", { characterId: id, spell: "Charm Person", onNpc: "Brother Reed, Oda" });
  assert.equal(over.ok, false);
  assert.match(over.error, /takes 1 creature from this casting and 2 were named/);
  assert.equal(slots(world, id, 1), 0);
  world.dice(2, 20);
  const both = await world.invoke("use_spell_slot", { characterId: id, spell: "Charm Person", level: 2, onNpc: "Brother Reed, Oda" });
  assert.equal(both.ok, true, both.error);
  assert.match(both.result.saves[0], /Brother Reed FAILED/);
  assert.match(both.result.saves[1], /Oda SAVED/);
});

await test("The dead make no save: Suggestion on a slain guard is refused, and nothing is spent.", async () => {
  const { world, id } = await scene(REED);
  assert.equal((await world.invoke("npc_state", { name: "Brother Reed", condition: "dead" })).ok, true);
  const out = await world.invoke("use_spell_slot", { characterId: id, spell: "Suggestion", onNpc: "Brother Reed" });
  assert.equal(out.ok, false);
  assert.match(out.error, /Brother Reed is dead/);
  assert.equal(slots(world, id, 2), 0);
});

await test("Hold Person does not take a creature that is no humanoid, and nothing is spent.", async () => {
  const { world, id } = await scene({ name: "Ash", statBlock: "wolf" });
  const out = await world.invoke("use_spell_slot", { characterId: id, spell: "Hold Person", onNpc: "Ash" });
  assert.equal(out.ok, false);
  assert.match(out.error, /humanoid creatures only, and Ash is not one \(beast\)/);
  assert.equal(slots(world, id, 2), 0);
});

await test("Zone of Truth with nobody named rolls for the people of the place, and the caster knows who failed; whoever comes in later saves for no slot.", async () => {
  const { world, id } = await scene(REED, { name: "Oda" }, { name: "Old Marta" }, { name: "Far Tam", location: "The Salt Coast" });
  narrate(world, "Brother Reed folds his arms. Oda looks at the floor.");
  world.dice(2, 20);
  const out = await world.invoke("use_spell_slot", { characterId: id, spell: "Zone of Truth" });
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.saves.length, 2, said(out));
  assert.doesNotMatch(said(out), /Far Tam|Old Marta/);
  assert.match(out.result.casterLearns, /KNOWS which of them failed/);
  assert.equal(slots(world, id, 2), 1);
  world.dice(3);
  const later = await world.invoke("use_spell_slot", { characterId: id, spell: "Zone of Truth", onNpc: "Far Tam" });
  assert.match(later.result.saves[0], /Far Tam FAILED/);
  assert.equal(slots(world, id, 2), 1, "the zone still stands");
  // Ten minutes on, it does not.
  await world.invoke("pass_time", { amount: 30, unit: "minutes" });
  await world.invoke("use_spell_slot", { characterId: id, spell: "Zone of Truth", onNpc: "Far Tam" });
  assert.equal(slots(world, id, 2), 2);
});

await test("Detect Thoughts asks nothing as it is cast; the probe is a save for no slot, and a success ends the spell.", async () => {
  const { world, id } = await scene(REED);
  const cast = await world.invoke("use_spell_slot", { characterId: id, spell: "Detect Thoughts", onNpc: "Brother Reed" });
  assert.equal(cast.result.saves, undefined, said(cast));
  assert.match(cast.result.onTarget, /To probe deeper/);
  world.dice(20);
  const probe = await world.invoke("use_spell_slot", { characterId: id, spell: "Detect Thoughts", onNpc: "Brother Reed" });
  assert.match(probe.result.saves[0], /SAVED/);
  assert.match(probe.result.casterLearns, /knows its mind is being probed/);
  assert.equal(slots(world, id, 2), 1);
  assert.equal(world.sheet(id).concentratingOn ?? null, null);
});

await test("Telekinesis is a contest, again and again for one slot, and losing one does not end it.", async () => {
  const { world, id } = await scene(REED);
  world.dice(20, 2);
  const first = await world.invoke("use_spell_slot", { characterId: id, spell: "Telekinesis", onNpc: "Brother Reed" });
  assert.equal(first.ok, true, first.error);
  assert.match(first.result.saves[0], /SAVED \(\d+ against \d+\)/);
  world.dice(1, 20);
  const again = await world.invoke("use_spell_slot", { characterId: id, spell: "Telekinesis", onNpc: "Brother Reed" });
  assert.match(again.result.saves[0], /FAILED/);
  assert.equal(slots(world, id, 5), 1);
  assert.equal(world.sheet(id).concentratingOn, "Telekinesis");
});

await test("A Dream's monstrous messenger deals its dice only on a failure.", async () => {
  const { world, id } = await scene(REED);
  world.dice(4, 4, 4, 2);
  const out = await world.invoke("use_spell_slot", { characterId: id, spell: "Dream", onNpc: "Brother Reed" });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.saves[0], /FAILED .*\(12 psychic damage\)/);
});

await test("Healing on a stranger asks no save and answers as it did.", async () => {
  const { world, id } = await scene(REED);
  world.patch(id, { spellcasting: { ...world.sheet(id).spellcasting, prepared: [...SPELLS, "Bless"], known: [...SPELLS, "Bless"] } });
  const out = await world.invoke("use_spell_slot", { characterId: id, spell: "Bless", onNpc: "Brother Reed" });
  assert.equal(out.result?.saves, undefined, said(out));
});

await test("Every spell with a line of its own is one the tables know, and has a save, a contest or the mechanics' save.", async () => {
  for (const spell of STORY_SAVE_SPELLS) {
    const row = storySaveRow(spell);
    const mech = spellMechanicsFor({ spell, userIds: [] })?.mech;
    assert.ok(row.save || row.contest || mech?.save, `${spell} asks nothing`);
  }
  assert.equal(storyRollLine({ name: "Oda", saved: true, total: 15, dc: 13 }, "wis", {}, "charmed"), "Oda SAVED (WIS 15 against DC 13): Oda is unaffected.");
});

// ---- Divine Sense ----

const PALADIN = { name: "Sarnivax", class: "paladin", level: 5, currentHp: 40, maxHp: 40, abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 16 }, features: [{ name: "Divine Sense", source: "class" }], resources: { divine_sense: { max: 4, used: 0 } } };

await test("A card that names Divine Sense and no counter spends its use, as the Hand's does.", async () => {
  const card = { card: "feature", feature: "Divine Sense" };
  assert.deepEqual(cardCounter(card), { resource: "divine_sense" });
  assert.deepEqual(directCardCall(card, "s1", { inFight: false }), { name: "use_resource", args: { characterId: "s1", resource: "divine_sense" } });
  assert.deepEqual(cardCounter({ card: "feature", feature: "Flurry of Blows" }), { resource: "ki", variant: "Flurry of Blows" });
  assert.equal(cardCounter({ card: "feature", feature: "Keen Hearing" }), null);
});

await test("Divine Sense tells kind and place of a fiend in reach, leaves out one too far, and names nobody to the player.", async () => {
  const near = await board([PALADIN], { 0: { x: 2, y: 4 }, e0: { x: 8, y: 4 }, e1: { x: 22, y: 4 } }, { count: 2, stats: { type: "fiend" } });
  const out = await near.world.invoke("use_resource", { characterId: near.sheets[0].id, resource: "divine_sense" });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.senses, /a fiend at \(8,4\), 30 feet away/);
  assert.doesNotMatch(out.result.senses, /\(22,4\)/);
  assert.match(out.result.senses, /yours alone/);
  assert.equal(near.world.sheet(near.sheets[0].id).resources.divine_sense.used, 1);
});

await test("Off the board it finds the fiend in a merchant's shape, and says plainly when there is none.", async () => {
  const world = await openWorld();
  await world.invoke("move_party", { name: "Highmoor", description: "A walled town.", kind: "town" });
  const hero = world.addHero(PALADIN);
  cast(world, { name: "Tam" });
  const none = await world.invoke("use_resource", { characterId: hero.id, resource: "divine_sense" });
  assert.match(none.result.senses, /say plainly that there is none/);
  cast(world, { name: "Oda", role: "merchant", statBlock: "imp" });
  const found = await world.invoke("use_resource", { characterId: hero.id, resource: "divine_sense" });
  assert.match(found.result.senses, /Also on record in this place: a fiend \[Oda\]; sensed only if within 60 feet/);
  narrate(world, "Oda pours the wine and smiles.");
  const beside = await world.invoke("use_resource", { characterId: hero.id, resource: "divine_sense" });
  assert.match(beside.result.senses, /Sarnivax senses a fiend \[Oda\]\./);
});

await test("Primeval Awareness says which kinds are about, however far across the board, and nothing of where or how many.", async () => {
  const ranger = { name: "Ibbeth", class: "ranger", level: 5, currentHp: 40, maxHp: 40, abilities: { str: 12, dex: 16, con: 14, int: 10, wis: 14, cha: 10 }, features: [{ name: "Primeval Awareness", source: "class" }], spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 } }, known: [], prepared: [], cantrips: [] } };
  const far = await board([ranger], { 0: { x: 2, y: 4 }, e0: { x: 8, y: 4 }, e1: { x: 22, y: 4 } }, { count: 2, stats: { type: "undead" } });
  const out = await far.world.invoke("use_resource", { characterId: far.sheets[0].id, resource: "Primeval Awareness" });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.senses, /On record near Ibbeth: undead\./);
  assert.doesNotMatch(out.result.senses, /\d/);
  const plain = await board([ranger], { 0: { x: 2, y: 4 }, e0: { x: 8, y: 4 } }, { count: 1, stats: { type: "humanoid" } });
  const none = await plain.world.invoke("use_resource", { characterId: plain.sheets[0].id, resource: "Primeval Awareness" });
  assert.match(none.result.senses, /say plainly that there is none/);
});

finish();
