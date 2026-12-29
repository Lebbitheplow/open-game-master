// Effects that end when they should (arc run 2026-12-26, items #15 and #83).
//
// - Guidance ends when its die is rolled, the caster's concentration with it
//   (SRD 5.1, Guidance: "The spell then ends"). In the run a cleric was still
//   "concentrating on Guidance" two scenes after the die was spent.
// - A rage ends with the fight, by its own rule: no foe is left to strike. In
//   the run a barbarian raged through a search, a rite and a talk.
// - A spell cast again is not said to have "run its course": the ritual's own
//   ten minutes ran out the caster's earlier casting of the same spell.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { cleric, fightDummies, packAnswers, wizard } from "./lib/enforce-spells.mjs";

const { listRecentMessages } = await import("../src/lib/db/messages.ts");

const { test, finish } = suite("test-arc-time-effects");
await packAnswers();
const worlds = [];

async function party(...heroes) {
  const world = await openWorld();
  worlds.push(world);
  return { world, sheets: heroes.map((hero) => world.addHero({ maxHp: 100, ...hero })) };
}

const systemLines = (world) => listRecentMessages(world.campaignId, 40).filter((entry) => entry.authorType === "system").map((entry) => entry.content);
const holds = (world, id, name) => world.sheet(id).conditions.some((entry) => entry.toLowerCase() === name);

await test("Guidance ends when its die is rolled: the target's d4 and the caster's concentration both go", async () => {
  const { world, sheets: [priest, friend] } = await party(cleric(3), { name: "Pip", class: "rogue" });
  const cast = await world.invoke("cast_buff", { characterId: priest.id, spell: "Guidance", targetCharacterIds: [friend.id] });
  assert.equal(cast.ok, true, cast.error);
  assert.equal(world.sheet(priest.id).concentratingOn, "Guidance");
  assert.ok(holds(world, friend.id, "guidance"), "the target holds the die");
  const rolled = await world.invoke("request_roll", { characterId: friend.id, kind: "skill_check", skill: "investigation", reason: "feeling for a wire" });
  assert.equal(rolled.ok, true, rolled.error);
  assert.equal(holds(world, friend.id, "guidance"), false, "the die is spent");
  assert.equal(world.sheet(priest.id).concentratingOn ?? null, null, "the caster is still concentrating on a spell that has ended");
});

await test("a roll that spends no spell's die leaves a caster's concentration alone", async () => {
  const { world, sheets: [priest, friend] } = await party(cleric(3), { name: "Pip", class: "rogue" });
  const cast = await world.invoke("cast_buff", { characterId: priest.id, spell: "Bless", targetCharacterIds: [priest.id, friend.id] });
  assert.equal(cast.ok, true, cast.error);
  const rolled = await world.invoke("request_roll", { characterId: friend.id, kind: "skill_check", skill: "investigation", reason: "feeling for a wire" });
  assert.equal(rolled.ok, true, rolled.error);
  assert.equal(world.sheet(priest.id).concentratingOn, "Bless");
});

await test("a rage ends with the fight, and the table is told", async () => {
  const { world, sheets: [grusha] } = await party({ name: "Grusha", class: "barbarian", level: 3 });
  await fightDummies(world, 1);
  const raged = await world.invoke("use_resource", { characterId: grusha.id, resource: "Rage" });
  assert.equal(raged.ok, true, raged.error);
  assert.ok(holds(world, grusha.id, "raging"));
  const ended = await world.invoke("end_encounter", { outcome: "victory" });
  assert.equal(ended.ok, true, ended.error);
  assert.equal(holds(world, grusha.id, "raging"), false, "the barbarian is still raging after the fight");
  assert.ok(systemLines(world).some((line) => /Grusha's rage ends: the fight is over\./.test(line)), "the table is not told the rage ended");
});

await test("Persistent Rage keeps its minute past the fight's end", async () => {
  const { world, sheets: [elder] } = await party({ name: "Orsk", class: "barbarian", level: 15 });
  await fightDummies(world, 1);
  const raged = await world.invoke("use_resource", { characterId: elder.id, resource: "Rage" });
  assert.equal(raged.ok, true, raged.error);
  await world.invoke("end_encounter", { outcome: "victory" });
  assert.ok(holds(world, elder.id, "raging"), "Persistent Rage ends only when they fall or choose to end it");
});

await test("a spell cast again as a ritual is not said to have run its course", async () => {
  if (!world0HasPack()) {
    return;
  }
  const { world, sheets: [ilvane] } = await party(wizard(3, { name: "Ilvane" }));
  const sheet = world.sheet(ilvane.id);
  world.patch(ilvane.id, { spellcasting: { ...sheet.spellcasting, known: [...new Set([...(sheet.spellcasting.known ?? []), "Detect Magic"])], prepared: [...new Set([...(sheet.spellcasting.prepared ?? []), "Detect Magic"])], spellbook: [...new Set([...(sheet.spellcasting.spellbook ?? []), "Detect Magic"])] } });
  const first = await world.invoke("use_spell_slot", { characterId: ilvane.id, spell: "Detect Magic", ritual: true });
  assert.equal(first.ok, true, first.error);
  assert.equal(world.sheet(ilvane.id).concentratingOn, "Detect Magic");
  const again = await world.invoke("use_spell_slot", { characterId: ilvane.id, spell: "Detect Magic", ritual: true });
  assert.equal(again.ok, true, again.error);
  assert.equal(world.sheet(ilvane.id).concentratingOn, "Detect Magic", "the new casting holds");
  assert.match(String(again.result.droppedConcentration ?? ""), /earlier casting of Detect Magic ended when it was cast again/);
  assert.ok(!systemLines(world).some((line) => /Detect Magic has run its course/.test(line)), "the table reads that the spell just cast has run its course");
});

function world0HasPack() {
  return Boolean(worlds[0]?.hasPack);
}

for (const world of worlds) {
  world.close();
}
finish();
