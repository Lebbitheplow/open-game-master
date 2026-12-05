// A place's kind of scene (one of the ambience beds) is what the game reads
// about it: move_party and update_location store it on the place, the bed
// follows it, and the battle map drawn there takes its terrain and light
// from it. Nothing reads the place's name or description, so a place named
// in any language plays the same.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-scene-kind");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { getCurrentLocation } = await import("../src/lib/db/locations.ts");
const { getAmbience } = await import("../src/lib/db/ambience.ts");
const { getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");

world.addHero({ name: "Kara" });

await test("move_party stores the scene on the place and the bed follows it.", async () => {
  const moved = await world.invoke("move_party", { name: "La Cripta di Vael", layoutDescription: "Una cripta allagata.", scene: "crypt" });
  assert.ok(moved.ok, moved.error);
  assert.equal(getCurrentLocation(world.campaignId)?.ambience?.bed, "crypt");
  assert.equal(getAmbience(world.campaignId).bed, "crypt");
});

await test("A scene that is not a bed is refused with the list of beds.", async () => {
  const refused = await world.invoke("move_party", { name: "Il Bosco", scene: "bosco" });
  const error = refused.ok ? String(refused.result?.error ?? "") : refused.error;
  assert.match(error, /one of: .*forest/);
});

// The model's own call, past the console's select: a refused arrival once
// left a table's narration in a village the map never reached. The kind of
// place is only its sound, so a wrong one costs the sound, never the move.
await test("The model's move_party with a scene off the list still moves the party, keeps the sound, and names the beds.", async () => {
  const { handleLocationCall } = await import("../src/lib/dm/turn.ts");
  const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
  const moved = handleLocationCall(
    getCampaignById(world.campaignId),
    "move_party",
    JSON.stringify({ name: "Il Villaggio", layoutDescription: "Case di legno intorno a un pozzo.", scene: "village" }),
    false,
  );
  assert.equal(moved.error, undefined, String(moved.error));
  assert.equal(getCurrentLocation(world.campaignId)?.name, "Il Villaggio");
  // The crypt's drip does not follow the party into the village (#929); with
  // no kind for the village there is no bed to play instead.
  assert.notEqual(getAmbience(world.campaignId).bed, "crypt");
  assert.match(String(moved.note), /the sounds are: .*town/);
  // Back to the crypt, which keeps its own kind, for the checks below.
  const back = await world.invoke("move_party", { name: "La Cripta di Vael" });
  assert.ok(back.ok, back.error);
  assert.equal(getCurrentLocation(world.campaignId)?.ambience?.bed, "crypt");
});

await test("The sky and the clock are not kinds of place: they stay sounds, the weather's own.", async () => {
  const { cueIds, sceneIds } = await import("../src/lib/ambience/catalog.ts");
  for (const bed of ["rain", "storm", "wind", "night"]) {
    assert.ok(cueIds("bed").includes(bed), `${bed} is still a bed`);
    assert.ok(!sceneIds().includes(bed), `${bed} is not a scene`);
  }
  const refused = await world.invoke("update_location", { name: "La Cripta di Vael", layoutDescription: "Piove dentro.", visionClear: true, scene: "rain" });
  const error = refused.ok ? String(refused.result?.error ?? "") : refused.error;
  const offered = error.split("one of:")[1] ?? "";
  assert.match(offered, /crypt/, error);
  assert.doesNotMatch(offered, /\brain\b/, "the refusal lists only kinds of place");
  assert.equal(getCurrentLocation(world.campaignId)?.ambience?.bed, "crypt");
});

await test("update_location without a scene keeps the place's own.", async () => {
  const updated = await world.invoke("update_location", { name: "La Cripta di Vael", layoutDescription: "Acqua alle ginocchia." });
  assert.ok(updated.ok, updated.error);
  assert.equal(getCurrentLocation(world.campaignId)?.ambience?.bed, "crypt");
});

await test("A fight in the crypt is drawn underground, in the dark.", async () => {
  const encounter = await world.beginFight([{ monster: "goblin", count: 1 }]);
  const map = getBattleMapForEncounter(encounter.id);
  assert.equal(map?.theme, "cave");
  assert.equal(map?.ambient, "dark");
});

await test("A fight on other ground than the place's is drawn as that ground.", async () => {
  const refused = await world.invoke("start_encounter", { enemies: "goblin", scene: "bosco" });
  const error = refused.ok ? String(refused.result?.error ?? "") : refused.error;
  assert.match(error, /forest/, error);
  const ended = await world.invoke("end_encounter", { outcome: "truce" });
  assert.ok(ended.ok, ended.error);
  const encounter = await world.beginFight([{ monster: "goblin", count: 1 }], { scene: "forest" });
  const map = getBattleMapForEncounter(encounter.id);
  assert.equal(map?.theme, "forest");
  assert.equal(map?.ambient, "bright");
  assert.equal(getCurrentLocation(world.campaignId)?.ambience?.bed, "crypt", "the place keeps its own kind");
  // #929: the room hears the ground the fight is on, with the fight's music.
  assert.equal(getAmbience(world.campaignId).bed, "forest");
  assert.equal(getAmbience(world.campaignId).music, "battle");
  const over = await world.invoke("end_encounter", { outcome: "victory" });
  assert.ok(over.ok, over.error);
  assert.equal(getAmbience(world.campaignId).music, null, "the fight's music comes off");
});

await test("A held bed stays through a fight, and music the GM picks mid-fight outlasts it.", async () => {
  const set = await world.invoke("set_ambience", { bed: "tavern", hold: true });
  assert.ok(set.ok, set.error);
  await world.beginFight([{ monster: "goblin", count: 1 }], { scene: "forest" });
  assert.equal(getAmbience(world.campaignId).bed, "tavern", "a held bed is the table's decision");
  assert.equal(getAmbience(world.campaignId).music, "battle");
  const dread = await world.invoke("set_ambience", { music: "dread" });
  assert.ok(dread.ok, dread.error);
  const over = await world.invoke("end_encounter", { outcome: "victory" });
  assert.ok(over.ok, over.error);
  assert.equal(getAmbience(world.campaignId).music, "dread", "only the fight's own music comes off");
  const unset = await world.invoke("set_ambience", { bed: "crypt", music: "none" });
  assert.ok(unset.ok, unset.error);
});

await test("Leaving a place for one with no kind leaves its sound behind (#929).", async () => {
  const inn = await world.invoke("move_party", { name: "The Oak Tavern", scene: "tavern" });
  assert.ok(inn.ok, inn.error);
  assert.equal(getAmbience(world.campaignId).bed, "tavern");
  const road = await world.invoke("move_party", { name: "The North Road" });
  assert.ok(road.ok, road.error);
  assert.notEqual(getAmbience(world.campaignId).bed, "tavern", "the tavern does not follow the party up the road");
});

// #1192: the story said the rain had stopped and the rain played on. The
// weather put the rain bed on and nothing ever took it off: a sky with no
// sound of its own left the bed where it was until the party moved. Nothing
// here reads the story's words, so a German table hears the same.
await test("The rain stops when the sky clears, and the place's own sound comes back (#1192).", async () => {
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  const wood = await world.invoke("move_party", { name: "Der Dunkelwald", scene: "forest" });
  assert.ok(wood.ok, wood.error);
  assert.equal(getAmbience(world.campaignId).bed, "forest");
  await world.invoke("set_weather", { sky: "rain", reason: "Es beginnt zu regnen." });
  assert.equal(getAmbience(world.campaignId).bed, "rain", "the rain is heard in the wood");
  await world.invoke("set_weather", { sky: "overcast", reason: "Der Regen hat aufgehört." });
  assert.equal(getAmbience(world.campaignId).bed, "forest", "the rain stops with the sky");
  await world.invoke("set_weather", { sky: "storm" });
  assert.equal(getAmbience(world.campaignId).bed, "storm");
  await world.invoke("set_weather", { sky: "snow" });
  assert.equal(getAmbience(world.campaignId).bed, "wind", "the storm's gale blows on through the snow");
  await world.invoke("set_weather", { sky: "snow", wind: "calm" });
  assert.equal(getAmbience(world.campaignId).bed, "forest", "snow falls quietly: the storm does not play on");
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
});

await test("Rough weather follows the party outdoors and stays out of doors (#1192).", async () => {
  await world.invoke("set_weather", { sky: "rain" });
  const plain = await world.invoke("move_party", { name: "Die Ebene", scene: "plains" });
  assert.ok(plain.ok, plain.error);
  assert.equal(getAmbience(world.campaignId).bed, "rain", "rain on the road plays the rain, not the birdsong");
  const inn = await world.invoke("move_party", { name: "Zum Eber", scene: "tavern" });
  assert.ok(inn.ok, inn.error);
  assert.equal(getAmbience(world.campaignId).bed, "tavern", "indoors the tavern plays");
  const street = await world.invoke("move_party", { name: "Die Gasse" });
  assert.ok(street.ok, street.error);
  assert.equal(getAmbience(world.campaignId).bed, "rain", "back out into the rain");
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  assert.notEqual(getAmbience(world.campaignId).bed, "rain", "a place with no kind lets the rain go too");
  await world.invoke("set_weather", { sky: "rain" });
  await world.beginFight([{ monster: "goblin", count: 1 }], { scene: "forest" });
  assert.equal(getAmbience(world.campaignId).bed, "rain", "a fight on the road in the rain is fought in the rain");
  const over = await world.invoke("end_encounter", { outcome: "victory" });
  assert.ok(over.ok, over.error);
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  assert.notEqual(getAmbience(world.campaignId).bed, "rain", "and the rain stops after the fight too");
});

await test("Rain left playing under a clear sky is let go at the next place, and a held rain stays (#1192).", async () => {
  const { setAmbience } = await import("../src/lib/db/ambience.ts");
  setAmbience(world.campaignId, { bed: "rain", music: null, held: [], updatedAt: "" });
  const road = await world.invoke("move_party", { name: "Der Hohlweg" });
  assert.ok(road.ok, road.error);
  assert.notEqual(getAmbience(world.campaignId).bed, "rain", "a stuck rain from before the fix stops at the next move");
  const held = await world.invoke("set_ambience", { bed: "rain", hold: true });
  assert.ok(held.ok, held.error);
  await world.invoke("set_weather", { sky: "overcast" });
  assert.equal(getAmbience(world.campaignId).bed, "rain", "rain the table held is the table's decision");
  const unset = await world.invoke("set_ambience", { bed: "none" });
  assert.ok(unset.ok, unset.error);
});

world.close();
finish();
