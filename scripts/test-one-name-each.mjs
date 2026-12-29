// One person, or one place, on record once (arc run 2026-12-28, #79): the run
// ended with "Ibbeth" beside "Captain Ibbeth", "The Rod-Bearer" beside the
// "Cael Ordry" he had said he was, and "the third lamp" beside the "Tower of
// the Third Lamp".
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-one-name-each");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { getNpcById, getNpcByName, listNpcs, upsertNpc } = await import("../src/lib/db/npcs.ts");
const { insertFact, listActiveFacts } = await import("../src/lib/db/facts.ts");
const { getCurrentLocation, getLocationByName, insertKnownLocation, listLocations } = await import("../src/lib/db/locations.ts");
const { samePlaceName } = await import("../src/lib/overworld/place-name-logic.ts");
const { speakerRoster } = await import("../src/lib/dm/claims.ts");
const { registerSpeakingNpc } = await import("../src/lib/dm/social-tools.ts");

async function table() {
  const world = await openWorld();
  world.addHero({ name: "Sarnivax" });
  let seq = 200;
  const tell = (content, speech = []) => insertCampaignMessage({ campaignId: world.campaignId, seq: (seq += 1), authorType: "dm", content, speech });
  const person = (name, trait = "") => upsertNpc({ campaignId: world.campaignId, name, trait });
  return { world, tell, person, ai: await aiEngine(world) };
}

await test("The captain spoken of by her bare name is the captain on record, and gets no second row.", async () => {
  const { world, tell, person } = await table();
  tell("The captain signs the order in her own hand. The sergeant folds it.");
  const ibbeth = person("Captain Ibbeth", "Former garrison commander of the Third Lamp; signs everything in her own hand");
  assert.equal(registerSpeakingNpc(world.campaign(), "Ibbeth").id, ibbeth.id);
  assert.equal(listNpcs(world.campaignId).length, 1);
  assert.deepEqual(getNpcById(ibbeth.id).aliases, ["Ibbeth"]);
  assert.equal(getNpcById(ibbeth.id).name, "Captain Ibbeth");
  // A second bearer of the name, and it is nobody's again.
  person("Ibbeth Marrow", "her cousin, a glazier");
  person("Sergeant Thessaly");
  person("Thessaly Voss");
  assert.equal(getNpcByName(world.campaignId, "Thessaly"), null);
});

await test("Somebody who has given their name goes by it, with what they were called before kept.", async () => {
  const { world, tell, person, ai } = await table();
  const bearer = person("The Rod-Bearer", "Drovers' leathers over soldiers' shoulders; carries a surveyor's rod");
  insertFact({ campaignId: world.campaignId, category: "npc", subject: "The Rod-Bearer", fact: "The Rod-Bearer counts things before he speaks.", source: "manual" });
  tell('The rod-bearer lowers the rod. "My name is Cael. Cael Ordry," he says. "I counted you twice."', [
    { line: "My name is Cael. Cael Ordry,", speaker: { kind: "npc", id: bearer.id, name: bearer.name } },
  ]);
  const set = await ai.invoke("set_npc", { name: "Cael Ordry", trait: "Former garrison surveyor", gender: "Male" });
  assert.equal(set.ok, true, set.error);
  assert.deepEqual(listNpcs(world.campaignId).map((npc) => [npc.id, npc.name, npc.aliases]), [[bearer.id, "Cael Ordry", ["The Rod-Bearer"]]]);
  assert.equal(getNpcByName(world.campaignId, "the rod-bearer")?.id, bearer.id);
  assert.equal(listActiveFacts(world.campaignId).find((fact) => /counts things/.test(fact.fact)).subject, "cael ordry", "what is known of him goes along");
  // Somebody he only speaks of is somebody else.
  tell('"I am looking for Tamsin Roe," he says.', [{ line: "I am looking for Tamsin Roe,", speaker: { kind: "npc", id: bearer.id, name: "Cael Ordry" } }]);
  await ai.invoke("set_npc", { name: "Tamsin Roe", trait: "a glazier", gender: "Female" });
  assert.equal(listNpcs(world.campaignId).length, 2);
});

await test("The reader is offered each person once, however the plan names them.", async () => {
  const { world, person } = await table();
  person("Sergeant Thessaly", "The one soldier the conversion never reached");
  const cast = [
    { id: "np1", name: "Sergeant Thessaly of the Third Lamp", role: "holdout" },
    { id: "np2", name: "Hessa Thorn", role: "surveyor" },
    { id: "np3", name: "Hessa Thorn of the Cartography Guild", role: "the guild's eyes" },
    { id: "np4", name: "The Curator", role: "keeper of the lamps" },
    { id: "np5", name: "Mother Ansel", role: "The Curator, revealed as the monastery's lost abbess" },
    { id: "np6", name: "Mother Quill", role: "teacher" },
    { id: "np7", name: "Mother Quill's Student", role: "novice" },
  ].map((entry) => ({ agenda: "", status: "active", ...entry }));
  const roster = [...speakerRoster(world.campaignId, [], new Map(), [], { cast }).values()];
  assert.deepEqual(roster.map((one) => one.name), ["Sergeant Thessaly", "Hessa Thorn", "The Curator", "Mother Quill", "Mother Quill's Student"]);
  assert.deepEqual(roster[2].aliases, ["Mother Ansel"]);
});

await test("One place under its bare name and its whole one is one place; a part of it is a place of its own.", async () => {
  for (const [a, b] of [
    ["the third lamp", "Tower of the Third Lamp"],
    ["La tour du Sel", "le sel"],
    ["City of Veydra", "Veydra"],
  ]) {
    assert.ok(samePlaceName(a, b), `${a} / ${b}`);
  }
  for (const [a, b] of [
    ["The Foot of the Second Lamp", "The Second Lamp"],
    ["The Chamber Beneath the Second Lamp", "The Tower of the Second Lamp"],
    ["The Third Lamp's Garrison Yard", "the third lamp"],
    ["Port of Veydra", "Veydra"],
    ["Tower of the Third Lamp", "Tower of the Fourth Lamp"],
    ["The Tower", "The City"],
    ["The Dusk Road", "Dusk-Road"],
    ["Tower of Veydra", "City of Veydra"],
    ["The Tower of Oakhollow", "Oakhollow"],
    ["Isle of Skarra", "Skarra"],
  ]) {
    assert.ok(!samePlaceName(a, b), `${a} / ${b}`);
  }
  const { world, ai } = await table();
  const tower = insertKnownLocation({ campaignId: world.campaignId, name: "Tower of the Third Lamp" });
  const yard = await ai.invoke("move_party", { name: "The Third Lamp's Garrison Yard", scene: "keep", partOf: "the third lamp", visionClear: false });
  assert.equal(yard.ok, true, yard.error);
  assert.equal(getLocationByName(world.campaignId, "The Third Lamp's Garrison Yard").parentName, "Tower of the Third Lamp");
  assert.equal(getLocationByName(world.campaignId, "the third lamp").id, tower.id);
  assert.equal(listLocations(world.campaignId).filter((place) => /third lamp/i.test(place.name)).length, 2);
  // A town's own tower is a place in it: walked to, it is where the party is.
  await ai.invoke("move_party", { name: "Oakhollow", scene: "town", visionClear: false });
  await ai.invoke("move_party", { name: "The Tower of Oakhollow", scene: "keep", partOf: "Oakhollow", visionClear: false });
  const now = getCurrentLocation(world.campaignId);
  assert.deepEqual([now.name, now.parentName], ["The Tower of Oakhollow", "Oakhollow"]);
});

finish();
