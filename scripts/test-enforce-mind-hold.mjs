// A charm on somebody of the story, kept by the server from the cast to its end
// (src/lib/dm/mind-hold.ts). Epic run 2027-01-01, #13: a clerk failed his save
// against Charm Person, was written down as the party's friend with set_npc, told
// two secrets with no check, and was still a friend days after the hour; another
// "came out of it" within minutes. And B22: a man who SAVED was said to know he
// had been charmed.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { caster } from "./lib/enforce-spell-kit.mjs";

const { test, finish } = suite("test-enforce-mind-hold");
const { createNpcFromDraft, getNpcByName } = await import("../src/lib/db/npcs.ts");
const { normalizeNpcDraft } = await import("../src/lib/npcs/forge.ts");
const { npcRosterForPrompt } = await import("../src/lib/dm/social-tools.ts");

const SPELLS = ["Charm Person", "Suggestion", "Dominate Person", "Calm Emotions", "Hold Person", "Dispel Magic", "Geas", "Awaken", "Animal Friendship", "Greater Restoration", "Remove Curse", "Detect Thoughts"];
const kit = { equipment: [{ name: "Component pouch", qty: 1 }, { name: "Agate", qty: 1, worth: 1000 }, { name: "Diamond dust", qty: 1, worth: 400 }] };
const FEN = { name: "Fen Oakapple", ...caster("wizard", "int", SPELLS, ["Light"], 13), ...kit };
const VESPER = { name: "Vesper Ilmarin", ...caster("wizard", "int", SPELLS, ["Light"], 13), ...kit };
const PEEN = { name: "Aldous Peen", role: "clerk" };

async function scene(...people) {
  const world = await openWorld();
  world.clearDice();
  await world.invoke("move_party", { name: "Candlewick", description: "A river town.", kind: "town" });
  const fen = world.addHero(FEN);
  const vesper = world.addHero(VESPER);
  people.forEach((person) => createNpcFromDraft(world.campaignId, normalizeNpcDraft({ attitude: "indifferent", location: "Candlewick", ...person }).draft));
  return { world, fen: fen.id, vesper: vesper.id };
}
const npc = (world, name = "Aldous Peen") => getNpcByName(world.campaignId, name);
const line = (world, name = "Aldous Peen") => npcRosterForPrompt(world.campaignId).find((each) => each.name === name).state;
const charm = (world, id, onNpc = "Aldous Peen", more = {}) => {
  world.dice(2);
  return world.invoke("use_spell_slot", { characterId: id, spell: "Charm Person", onNpc, ...more });
};
const sway = (world, id, approach = "persuade", name = "Aldous Peen") => world.invoke("social_check", { characterId: id, npc: name, approach });

await test("A charm is kept: the answer says who holds him and how long, the roster says it each turn, and his own attitude stands untouched.", async () => {
  const { world, fen } = await scene(PEEN);
  const out = await charm(world, fen);
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.keeps[0], /Aldous Peen takes Fen Oakapple for a friendly acquaintance for 60 minutes.*do not write it down with set_npc.*social_check/);
  assert.match(out.result.casterLearns, /knows the caster charmed it/);
  assert.equal(npc(world).attitude, "indifferent");
  assert.match(line(world), /charmed by Fen Oakapple \(Charm Person, 60 minutes left\)/);
});

await test("A man who saved knows nothing and is held by nothing.", async () => {
  const { world, fen } = await scene(PEEN);
  world.dice(20);
  const out = await world.invoke("use_spell_slot", { characterId: fen, spell: "Charm Person", onNpc: "Aldous Peen" });
  assert.match(out.result.saves[0], /SAVED/);
  assert.equal(out.result.casterLearns, undefined);
  assert.equal(out.result.keeps, undefined);
  assert.equal(line(world), "");
});

await test("What a caster learns whatever the roll is still said: Detect Thoughts on one who saved.", async () => {
  const { storySaveRow } = await import("../src/lib/dm/story-saves-logic.ts");
  assert.ok(["Zone of Truth", "Detect Thoughts", "Scrying"].every((spell) => storySaveRow(spell).learns && !storySaveRow(spell).learnsOnFailure));
});

await test("His secrets take a check: Fen's is made with advantage against a friend's DC, Vesper's against his own, and neither warms him for good.", async () => {
  const { world, fen, vesper } = await scene({ ...PEEN, attitude: "hostile" });
  await charm(world, fen);
  world.dice(18, 3);
  const asked = await sway(world, fen);
  assert.equal(asked.ok, true, asked.error);
  assert.equal(asked.result.startingAttitude, "friendly");
  assert.match(asked.result.features.join(" "), /charmed by Fen Oakapple \(Charm Person\): advantage/);
  assert.equal(asked.result.success, true);
  assert.equal(asked.result.attitudeShifted, null);
  assert.match(asked.result.note, /his own attitude|own attitude toward the party is still hostile/);
  assert.equal(npc(world).attitude, "hostile");
  world.clearDice();
  world.dice(10);
  const other = await sway(world, vesper);
  assert.equal(other.result.startingAttitude, "hostile");
  assert.ok(other.result.dc > asked.result.dc);
});

await test("set_npc cannot write the charm down as friendship; a colder word is the story's and stands.", async () => {
  const { world, fen } = await scene(PEEN);
  await charm(world, fen);
  const warm = await world.invoke("set_npc", { name: "Aldous Peen", attitude: "friendly" });
  assert.equal(warm.ok, true, warm.error);
  assert.match(warm.result.note, /warmer attitude was not written down: Aldous Peen is charmed by Fen Oakapple/);
  assert.equal(npc(world).attitude, "indifferent");
  await world.invoke("set_npc", { name: "Aldous Peen", attitude: "hostile" });
  assert.equal(npc(world).attitude, "hostile");
});

await test("The hour ends it, and not a minute before: he knows who charmed him and is a step colder.", async () => {
  const { world, fen } = await scene(PEEN);
  await charm(world, fen);
  const early = await world.invoke("pass_time", { amount: 50, unit: "minutes" });
  assert.equal(early.ok, true, early.error);
  assert.equal(early.result.spellsEnded, undefined);
  assert.match(line(world), /10 minutes left/);
  const late = await world.invoke("pass_time", { amount: 15, unit: "minutes" });
  assert.match(late.result.spellsEnded[0], /Charm Person by Fen Oakapple no longer holds Aldous Peen\. Aldous Peen knows Fen Oakapple charmed them, and is hostile/);
  assert.equal(npc(world).attitude, "hostile");
  assert.equal(line(world), "knows Fen Oakapple used Charm Person on them");
});

await test("It runs out on the road as well, and the journey's answer says so.", async () => {
  const { world, fen } = await scene(PEEN);
  await charm(world, fen);
  const road = await world.invoke("travel", { hours: 2 });
  assert.equal(road.ok, true, road.error);
  assert.match(road.result.spellsEnded[0], /no longer holds Aldous Peen/);
  assert.equal(line(world), "knows Fen Oakapple used Charm Person on them");
});

await test("Harm ends it at once.", async () => {
  const { world, fen } = await scene(PEEN);
  await charm(world, fen);
  const out = await world.invoke("npc_state", { name: "Aldous Peen", condition: "wounded" });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.spellsEnded[0], /no longer holds Aldous Peen/);
  assert.equal(npc(world).attitude, "hostile");
});

await test("Being tied up is no harm, and the charm holds.", async () => {
  const { world, fen } = await scene(PEEN);
  await charm(world, fen);
  await world.invoke("npc_state", { name: "Aldous Peen", custody: "captive", heldBy: "Fen Oakapple", restraint: "bound" });
  assert.match(line(world), /prisoner of Fen Oakapple, bound, charmed by Fen Oakapple/);
});

await test("A spell held by concentration ends with it: Suggestion goes when Fen holds another.", async () => {
  const { world, fen } = await scene(PEEN, { name: "Bren" });
  world.dice(2);
  const out = await world.invoke("use_spell_slot", { characterId: fen, spell: "Suggestion", onNpc: "Aldous Peen", reason: "walk home and sleep" });
  assert.match(out.result.keeps[0], /keeps to the course it was given for 8 hours/);
  assert.match(line(world), /bound by Fen Oakapple \(Suggestion, 8 hours left\) to one course: walk home and sleep/);
  world.dice(2);
  await world.invoke("use_spell_slot", { characterId: fen, spell: "Hold Person", onNpc: "Bren" });
  assert.equal(line(world), "");
  assert.equal(npc(world).attitude, "indifferent", "Suggestion's text says nothing of knowing");
});

await test("Somebody under Dominate Person does as the caster orders: no check is rolled for the one who holds him.", async () => {
  const { world, fen, vesper } = await scene(PEEN);
  world.dice(2);
  await world.invoke("use_spell_slot", { characterId: fen, spell: "Dominate Person", onNpc: "Aldous Peen" });
  const own = await sway(world, fen);
  assert.equal(own.ok, false);
  assert.match(own.error, /does as ordered/);
  world.dice(10);
  assert.equal((await sway(world, vesper)).ok, true);
});

await test("A stranger charmed for an hour is put on the record under what he was called.", async () => {
  const { world, fen } = await scene();
  const out = await charm(world, fen, "The grey-coated man");
  assert.match(out.result.keeps[0], /tracked as "The grey-coated man" from here.*revealedName/);
  assert.match(line(world, "The grey-coated man"), /charmed by Fen Oakapple/);
  await world.invoke("npc_state", { name: "The grey-coated man", revealedName: "Bren" });
  assert.match(line(world, "Bren"), /charmed by Fen Oakapple/);
});

await test("Dispel Magic lifts it, and he knows all the same.", async () => {
  const { world, fen, vesper } = await scene(PEEN);
  await charm(world, fen);
  const out = await world.invoke("use_spell_slot", { characterId: vesper, spell: "Dispel Magic", onNpc: "Aldous Peen" });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.onTarget, /no longer holds Aldous Peen/);
  assert.equal(npc(world).state.minds, undefined);
});

await test("A charmed man pulled into a fight stands there charmed; what the fight ends is ended after it.", async () => {
  const { world, fen } = await scene({ ...PEEN, statBlock: "commoner" });
  await charm(world, fen);
  const out = await world.invoke("start_encounter", { enemies: [{ monster: "Aldous Peen" }, { monster: "wolf" }] });
  assert.equal(out.ok, true, out.error);
  const { getActiveEncounter, listEnemies } = await import("../src/lib/db/encounters.ts");
  const row = listEnemies(getActiveEncounter(world.campaignId).id).find((enemy) => enemy.npcId);
  assert.ok(row.conditions.includes("charmed"), JSON.stringify(row.conditions));
  world.clearDice();
  const hurt = await world.invoke("damage_enemy", { enemyId: row.id, amount: 1, type: "slashing" });
  assert.equal(hurt.ok, true, hurt.error);
  assert.equal((await world.invoke("end_encounter", { outcome: "truce" })).ok, true);
  assert.equal(npc(world).state.minds, undefined);
  assert.equal(npc(world).attitude, "hostile");
});

await test("A charm laid in the fight goes on after it, for the rest of its hour.", async () => {
  const { world, fen } = await scene({ ...PEEN, statBlock: "commoner" });
  assert.equal((await world.invoke("start_encounter", { enemies: [{ monster: "Aldous Peen" }, { monster: "wolf" }] })).ok, true);
  const { getActiveEncounter, listEnemies, patchEnemyConditions } = await import("../src/lib/db/encounters.ts");
  const row = listEnemies(getActiveEncounter(world.campaignId).id).find((enemy) => enemy.npcId);
  // As cast_at_enemy lays it there (spell-effects.ts).
  patchEnemyConditions(row.id, ["charmed"], { charmed: { spell: "Charm Person", source: fen, rounds: 590, endsOnDamage: true, slotLevel: 1 } });
  assert.equal((await world.invoke("end_encounter", { outcome: "truce" })).ok, true);
  assert.match(line(world), /charmed by Fen Oakapple \(Charm Person, 59 minutes left\)/);
  assert.equal(npc(world).attitude, "indifferent");
});

await test("An awakened tree asks no save and is its caster's friend for thirty days.", async () => {
  const { world, fen } = await scene({ name: "The Old Willow" });
  const out = await world.invoke("use_spell_slot", { characterId: fen, spell: "Awaken", onNpc: "The Old Willow" });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.onTarget, /takes Fen Oakapple for a friendly acquaintance for 30 days/);
});

await test("A grifter's Everybody's Friend works on a person of the story as well as on a foe: the save is rolled and the charm kept ten minutes.", async () => {
  const world = await openWorld();
  world.clearDice();
  await world.invoke("move_party", { name: "Candlewick", description: "A river town.", kind: "town" });
  createNpcFromDraft(world.campaignId, normalizeNpcDraft({ attitude: "indifferent", location: "Candlewick", ...PEEN }).draft);
  const jory = world.addHero({ name: "Jory Quill", class: "grifter", className: "grifter", level: 9, abilities: { str: 10, dex: 14, con: 12, int: 12, wis: 10, cha: 18 } });
  const { featureOnPeople } = await import("../src/lib/dm/story-saves.ts");
  const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
  world.dice(2);
  const lines = featureOnPeople(getCampaignById(world.campaignId), undefined, world.sheet(jory.id), ["Aldous Peen"], { name: "Everybody's Friend", save: "wis", dc: 16, magical: true, condition: "charmed", rounds: 100 });
  assert.match(lines.join(" "), /FAILED.*is charmed by Jory Quill for 10 minutes/);
  assert.match(line(world), /charmed by Jory Quill \(Everybody's Friend, 10 minutes left\)/);
});

finish();
