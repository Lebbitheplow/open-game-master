// A healing feature used on someone with no sheet (issue 1681). A paladin laid
// hands on a wounded traveller: use_resource named nobody, was aimed at the
// paladin, refused because they were unhurt, and the story healed the traveller
// with the pool still full. No argument could say who it was for.
//
// The tools as the AI reaches them.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-feature-on-stranger");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const paladin = world.addHero({ name: "Aldis", class: "paladin", level: 3, maxHp: 28, abilities: { cha: 16 }, proficiencies: TRAINED });
const bard = world.addHero({ name: "Wren", class: "bard", level: 3, maxHp: 20, abilities: { cha: 16 }, proficiencies: TRAINED });
world.patch(paladin.id, { resources: { ...world.sheet(paladin.id).resources, lay_on_hands: { max: 15, used: 0 } }, pets: [{ name: "Bristle", kind: "companion", form: "Wolf", hp: 3, maxHp: 11 }] });
world.patch(bard.id, { resources: { ...world.sheet(bard.id).resources, bardic_inspiration: { max: 3, used: 0 } } });
const pool = () => world.sheet(paladin.id).resources.lay_on_hands.used;
const { listRecentAudit } = await import("../src/lib/db/sheet-audit.ts");

const ai = await aiEngine(world);
const invoke = async (args) => {
  ai.fresh();
  const outcome = await ai.invoke("use_resource", { characterId: paladin.id, resource: "Lay on Hands", ...args });
  return outcome.result ?? outcome;
};

await test("Aimed at nobody by an unhurt paladin, Lay on Hands spends nothing and says how to use it on someone with no sheet.", async () => {
  const refused = await invoke({ amount: 5 });
  assert.match(refused.error, /at full hit points.*targetCharacterId set to their name/);
  assert.equal(pool(), 0);
  assert.match((await invoke({ amount: 5, targetCharacterId: "Edric" })).error, /targetCharacterId set to their name/, "a name neither a sheet nor the story has");
  assert.equal(pool(), 0);
});

await test("onNpc spends the points on them, keeps the healer's own hit points, and gives the GM no figure to tell.", async () => {
  world.patch(paladin.id, { currentHp: 20 });
  const healed = await invoke({ amount: 10, onNpc: "Edric" });
  assert.equal(healed.ok, true, JSON.stringify(healed));
  assert.equal(pool(), 10);
  assert.equal(healed.left, "5/15");
  assert.equal(healed.target, "Edric");
  assert.match(healed.onTarget, /no hit points or conditions of theirs.*with no figure/);
  assert.equal(world.sheet(paladin.id).currentHp, 20, "the paladin is not healed in their place");
  const [entry] = listRecentAudit(world.campaignId, 1);
  assert.equal(entry.kind, "use_resource");
  assert.equal(entry.delta.target, "Edric");
});

await test("A pool too low for it refuses and spends nothing.", async () => {
  assert.equal((await invoke({ amount: 10, onNpc: "Edric" })).refused, "rules");
  assert.equal(pool(), 10);
});

await test("A cure on someone with no sheet costs five points each.", async () => {
  const cured = await invoke({ variant: "cure disease", onNpc: "Edric" });
  assert.equal(cured.ok, true, JSON.stringify(cured));
  assert.equal(pool(), 15);
});

await test("onNpc is no way around a sheet the server keeps, and does nothing for a feature that helps nobody else.", async () => {
  world.patch(paladin.id, { resources: { ...world.sheet(paladin.id).resources, lay_on_hands: { max: 15, used: 0 } } });
  assert.match((await invoke({ amount: 5, onNpc: "wren" })).error, new RegExp(`targetCharacterId ${bard.id}`));
  assert.equal((await invoke({ amount: 5, onNpc: "Bristle" })).refused, "rules", "a pet has hit points on record");
  assert.match((await invoke({ resource: "Divine Sense", onNpc: "Edric" })).error, /without onNpc/);
  assert.equal(pool(), 0);
});

await test("Bardic Inspiration on someone with no sheet spends the use and lands on nobody's sheet.", async () => {
  const given = await invoke({ characterId: bard.id, resource: "Bardic Inspiration", onNpc: "Edric" });
  assert.equal(given.ok, true, JSON.stringify(given));
  assert.equal(world.sheet(bard.id).resources.bardic_inspiration.used, 1);
  assert.deepEqual([...world.sheet(bard.id).conditions, ...world.sheet(paladin.id).conditions], []);
});

await test("heal sent for someone with no sheet names the feature's own call, and throws no dice first.", async () => {
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  world.patch(paladin.id, { currentHp: 20, resources: { ...world.sheet(paladin.id).resources, lay_on_hands: { max: 15, used: 0 } } });
  const thrown = listRecentRolls(world.campaignId, 100).length;
  const heal = async (args) => {
    ai.fresh();
    const outcome = await ai.invoke("heal", { characterId: "Edric", ...args });
    return outcome.result ?? outcome;
  };
  // What a live model sent, one after the other.
  for (const args of [{ amount: 10, reason: "Lay on Hands" }, { dice: "10", reason: "Lay on Hands" }, { dice: "2d6", reason: "Lay on Hands" }]) {
    const refused = await heal(args);
    assert.equal(refused.retry, true, JSON.stringify(refused));
    assert.match(refused.error, new RegExp(`use_resource with characterId "${paladin.id}", resource "lay_on_hands", targetCharacterId "Edric"`));
  }
  world.say("dm", "Osric the miller holds his bleeding arm.");
  assert.match((await heal({ characterId: "Osric", dice: "2d6", reason: "a clean bandage" })).error, /Unknown characterId "Osric".*targetCharacterId set to their name/);
  world.patch(bard.id, { equipment: [{ name: "Potion of Healing", qty: 1 }] });
  assert.match((await heal({ dice: "2d4+2", reason: "Potion of Healing" })).error, new RegExp(`remove_item with characterId "${bard.id}" and item "Potion of Healing"`));
  assert.match((await heal({ characterId: "Wren", dice: "2d6", reason: "Lay on Hands" })).error, new RegExp(`targetCharacterId "${bard.id}"`), "a hero sent by name still has a sheet");
  assert.equal(listRecentRolls(world.campaignId, 100).length, thrown, "no dice shown for a healing that was refused");
  assert.equal(pool(), 0);
});

// A server that holds a call to its tool's fields cannot send a field the
// compact tool leaves off (tool-profiles.ts COMPACT_OMITS), so the name goes
// where a character's does.
await test("The stranger's name in targetCharacterId does it, once the story has them; a misspelt hero is still refused.", async () => {
  assert.match((await invoke({ amount: 10, targetCharacterId: "Edric" })).error, /Unknown targetCharacterId "Edric"/);
  world.say("dm", "A wounded traveller, Edric, lies propped against a milestone, one hand pressed to his side.");
  const healed = await invoke({ amount: 10, resource: "lay_on_hands", targetCharacterId: "Edric" });
  assert.equal(healed.ok, true, JSON.stringify(healed));
  assert.equal(healed.target, "Edric");
  assert.equal(pool(), 10);
  assert.equal(world.sheet(paladin.id).currentHp, 20, "the paladin is not healed in their place");
  assert.match((await invoke({ amount: 5, targetCharacterId: "Wrenn" })).error, /Unknown targetCharacterId "Wrenn"/);
  assert.match((await invoke({ resource: "Divine Sense", targetCharacterId: "Edric" })).error, /Unknown targetCharacterId/, "a feature that helps nobody else has no such target");
  assert.equal(pool(), 10);
});

await finish();
