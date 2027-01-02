// What the server takes for a field a trait reads and the call left out
// (src/lib/dm/roll-fields-logic.ts): the ground from the place, the creature
// from who the check is aimed at, the rest from the call's reason, else none.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-roll-fields");
const { hiddenThingIn, magicIn, takeFields, takenNote, terrainOfPlace } = await import("../src/lib/dm/roll-fields-logic.ts");

const at = (name, scene = null, kind = "outdoors") => ({ name, scene, kind });
const terrain = (around, parts = [], language = "english") => terrainOfPlace(around, parts, language)?.terrain ?? null;

await test("The ground is the scene's, in every table language", () => {
  for (const [scene, land] of [["harbour", "coast"], ["coast", "coast"], ["ship", "coast"], ["deep_forest", "forest"], ["jungle", "forest"], ["swamp", "swamp"], ["desert", "desert"], ["mountain", "mountain"], ["tundra", "arctic"], ["plains", "grassland"]]) {
    assert.equal(terrain([at("Luogo", scene)], [], "italian"), land, scene);
  }
  assert.equal(terrain([at("The Ford", "river")]), null, "a river is none of the eight");
});

await test("A place that says nothing of its own is read from what it is part of, and a town with a quay is on the coast", () => {
  assert.equal(terrain([at("The Clearing", "camp"), at("The Long Wood", "forest", null)]), "forest");
  assert.equal(terrain([at("Chandler's Row", "town"), at("Threepenny", "city", null)], [at("The Fish Quay", "harbour", null)]), "coast");
  assert.equal(terrain([at("Chandler's Row", "town"), at("Threepenny", "city", null)], [at("The Old Shrine", "forest", null)]), null, "a wood in one corner does not make the town a forest");
});

await test("An English name says it where no scene does, and only at an English table", () => {
  assert.equal(terrain([at("The Mooring Basin")]), "coast");
  assert.equal(terrain([at("Saltgrass Marsh")]), "swamp");
  assert.equal(terrain([at("The Mooring Basin")], [], "french"), null);
  assert.equal(terrain([at("Fen Oakapple's camp")]), null, "a hero called Fen is no swamp");
});

await test("Inside a building or under the ground the terrain is none, unless the place is a terrain itself", () => {
  assert.equal(terrain([at("The Gull and Anchor", "tavern", "indoors"), at("Threepenny Harbour", "harbour", null)]), null);
  assert.equal(terrain([at("The Crypt", "crypt", "underground"), at("The Long Wood", "forest", null)]), null);
  assert.equal(terrain([at("The Sea Cave", "seaside_cave", "underground")]), "coast");
  assert.equal(terrain([at("The Underdark Road", "cave", "underground")]), "underdark");
  assert.equal(terrain([]), null, "no place on record");
});

const sources = { reason: "", skill: "survival", ground: null, creature: [], lost: [], lightDecides: false };
const take = (gaps, more = {}) => takeFields(gaps, { ...sources, ...more });

await test("A creature is the one aimed at, by the value the trait reads; else one the reason names; else none", () => {
  const gap = [{ field: "creature", values: ["undead", "human"] }];
  assert.equal(take(gap, { creature: ["hill_dwarf", "humanoid"] }).fields.creature, "hill_dwarf");
  assert.equal(take(gap, { creature: ["human", "humanoid"] }).fields.creature, "human");
  assert.equal(take(gap, { reason: "follow the humans who ran" }).fields.creature, "human");
  assert.equal(take(gap, { reason: "follow the tracks" }).fields.creature, "none");
});

await test("What a check is about is what its reason says, and Insight is about a lie", () => {
  const gap = [{ field: "about", values: ["tracking"] }];
  assert.equal(take(gap, { reason: "Fen tracks the lookout inland" }).fields.about, "tracking");
  assert.equal(take(gap, { reason: "Fen reads the tide" }).fields.about, "none");
  assert.equal(take([{ field: "about", values: ["lies"] }], { skill: "insight", reason: "read her face" }).fields.about, "lies");
  const gloves = [{ field: "about", values: ["locks"] }];
  assert.equal(take(gloves, { skill: null, tool: "Thieves' Tools", reason: "the cell door" }).fields.about, "locks");
  assert.equal(take(gloves, { skill: null, tool: "Thieves' Tools", reason: "disarm the trap on the chest" }).fields.about, "none");
});

await test("A save's magic is read from its words, and a charm is always magic", () => {
  const gap = [{ field: "magical", values: [] }];
  assert.equal(take(gap, { reason: "the hag's spell" }).fields.magical, true);
  assert.equal(take(gap, { reason: "the fall of the beam" }).fields.magical, false);
  assert.equal(magicIn("", "charmed"), true);
  assert.equal(magicIn("the beam", "frightened"), false);
});

await test("A blinded hero perceives by ear and a deafened one by eye; any other check asks for no sense", () => {
  const gap = [{ field: "by", values: ["sight"] }];
  assert.equal(take(gap, { skill: "perception", lost: ["sight"] }).fields.by, "hearing");
  assert.equal(take([{ field: "by", values: ["hearing"] }], { skill: "perception", lost: ["hearing"] }).fields.by, "sight");
  assert.equal(take(gap, { skill: "athletics", lost: ["sight"] }).fields.by, "none");
  assert.equal(take(gap, { skill: "perception", lost: ["sight", "hearing"] }).fields.by, "none");
});

await test("A keen ear counts when the reason is about hearing, and the light still answers for the rest", () => {
  const gap = [{ field: "by", values: ["hearing"] }];
  assert.equal(take(gap, { skill: "perception", reason: "listen at the door" }).fields.by, "hearing");
  assert.equal(take(gap, { skill: "perception", reason: "who stands on the quay" }).fields.by, "none");
  assert.equal(take(gap, { skill: "perception", lightDecides: true }), null, "left to the light");
});

await test("The answer says what was taken and from where, once each", () => {
  const out = take([{ field: "terrain", values: ["coast"] }, { field: "creature", values: ["orc"] }], { ground: { terrain: "coast", place: "The Fish Quay" } });
  assert.deepEqual(out.fields, { terrain: "coast", creature: "none" });
  assert.equal(takenNote([...out.taken, "creature none"]), "terrain coast (The Fish Quay), creature none. The call left these out; name them when the story differs.");
});

await test("A hidden thing is a trap or a secret door by its words, else none", () => {
  assert.equal(hiddenThingIn("a tripwire across the stair"), "traps_and_secret_doors");
  assert.equal(hiddenThingIn("the hidden door behind the press"), "traps_and_secret_doors");
  assert.equal(hiddenThingIn("the man watching from the eaves"), "none");
});

finish();
