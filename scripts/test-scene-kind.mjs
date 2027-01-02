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
  const { handleLocationCall } = await import("../src/lib/dm/turn-location.ts");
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
  for (const bed of ["rain", "storm", "wind", "snowstorm", "night"]) {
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
  assert.equal(getAmbience(world.campaignId).bed, "snowstorm", "the storm's gale now drives the snow");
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

// Audit 2026-12-06, E9. With the world simulation on, a new place sent with
// no layout got its people before the model narrated it, whatever the place
// was: a goblin warren sent as a dungeon was given six townsfolk and two
// shops, who then led the roster as "here". The place's kind now decides.
await test("A new place of a wild or underground kind is not peopled as a town; a village is, and so is a place with no kind, as before.", async () => {
  const { listNpcs } = await import("../src/lib/db/npcs.ts");
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const people = (place) => listNpcs(world.campaignId).filter((npc) => npc.location === place).length;
  const shops = (place) => getDatabase().prepare("SELECT COUNT(*) AS n FROM shops WHERE campaign_id = ? AND location_name = ?").get(world.campaignId, place).n;
  assert.equal(world.campaign().gameSettings.worldSimulation, true, "the world simulation is not on by default");

  const warren = await world.invoke("move_party", { name: "Goblin Warren", scene: "dungeon" });
  assert.ok(warren.ok, warren.error);
  assert.equal(getCurrentLocation(world.campaignId)?.ambience?.bed, "dungeon");
  assert.deepEqual([people("Goblin Warren"), shops("Goblin Warren")], [0, 0], "a dungeon was peopled as a settlement");
  assert.doesNotMatch(JSON.stringify(warren.result), /peopled/);

  const road = await world.invoke("move_party", { name: "The Old Forest Road", scene: "forest" });
  assert.ok(road.ok, road.error);
  assert.deepEqual([people("The Old Forest Road"), shops("The Old Forest Road")], [0, 0], "a forest was peopled as a settlement");

  assert.match(road.result.note, /Nobody lives at The Old Forest Road.*generate_settlement \(terrain "forest"\)/, road.result.note);

  // A coast is wild until someone says a village stands on it (the ruling of
  // 2026-12-07 on audit finding E9): nobody is placed, and the result names
  // the one call that peoples it, which then does.
  const cove = await world.invoke("move_party", { name: "Saltmarsh Cove", scene: "coast" });
  assert.ok(cove.ok, cove.error);
  assert.deepEqual([people("Saltmarsh Cove"), shops("Saltmarsh Cove")], [0, 0], "a coast was peopled as a settlement");
  assert.match(cove.result.note, /Nobody lives at Saltmarsh Cove.*If a village or a town stands here, call generate_settlement \(terrain "coast"\)/, cove.result.note);
  const harbour = await world.invoke("generate_settlement", { size: "village", terrain: "coast" });
  assert.ok(harbour.ok, harbour.error);
  assert.ok(people("Saltmarsh Cove") > 0 && shops("Saltmarsh Cove") > 0, "the settlement tool did not people the cove");
  // Underground nobody keeps a shop: nothing is said of the tool there.
  assert.doesNotMatch(warren.result.note, /generate_settlement/);

  const village = await world.invoke("move_party", { name: "Millbrook", scene: "town" });
  assert.ok(village.ok, village.error);
  assert.ok(people("Millbrook") > 0 && shops("Millbrook") > 0, "a village was left empty");
  assert.match(JSON.stringify(village.result), /peopled Millbrook/);

  const bare = await world.invoke("move_party", { name: "Harrow's Rest" });
  assert.ok(bare.ok, bare.error);
  assert.ok(people("Harrow's Rest") > 0, "a place with no kind is no longer peopled");

  // A kind off the list is no kind: the place is peopled as one without.
  const { handleLocationCall } = await import("../src/lib/dm/turn-location.ts");
  const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
  const odd = handleLocationCall(getCampaignById(world.campaignId), "move_party", JSON.stringify({ name: "Stonebridge", scene: "village" }), false);
  assert.equal(odd.error, undefined, String(odd.error));
  assert.ok(people("Stonebridge") > 0, "a place whose kind was off the list is no longer peopled");
});

// Live table of 2026-12-12: a rogue went through the mill's office door while
// the others read a ledger, the server recorded the parting from the players'
// words, and "Office" was written up as "a village of a hundred roofs" with
// six people and two shops. The stand-in place the others were left at (the
// table had no place on its map yet) was given a village of its own when the
// party came back together there.
await test("Where some of the party go while the others stay is a spot in the scene, never peopled as a settlement, and nor is the stand-in for a place with no name.", async () => {
  const { listNpcs } = await import("../src/lib/db/npcs.ts");
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { handleLocationCall } = await import("../src/lib/dm/turn-location.ts");
  const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
  const table = await openWorld({ gameSettings: { worldSimulation: true } });
  const kara = table.addHero({ name: "Kara", class: "fighter", level: 1 });
  const vex = table.addHero({ user: table.addUser("ben"), name: "Vex", class: "rogue", level: 1 });
  const people = (place) => listNpcs(table.campaignId).filter((npc) => npc.location === place).length;
  const shops = (place) => getDatabase().prepare("SELECT COUNT(*) AS n FROM shops WHERE campaign_id = ? AND location_name = ?").get(table.campaignId, place).n;
  const move = (args, byPerson = false) => handleLocationCall(getCampaignById(table.campaignId), "move_party", JSON.stringify(args), false, byPerson);

  // The server's own move for a parting the players' words named, at a table
  // with no place on its map yet: the one who goes is at the spot, the rest
  // at the stand-in.
  const parted = move({ name: "Office", characterIds: [vex.id] }, true);
  assert.equal(parted.error, undefined, String(parted.error));
  assert.deepEqual([people("Office"), shops("Office")], [0, 0], "the spot one of them slipped off to was peopled as a settlement");
  assert.doesNotMatch(JSON.stringify(parted), /peopled/);
  // The scene cuts back to the others, and then everyone is together again
  // at the stand-in: nothing is written up there either.
  const back = move({ name: "The Starting Point", characterIds: [vex.id] });
  assert.equal(back.error, undefined, String(back.error));
  assert.match(String(back.note), /back together/);
  assert.deepEqual([people("The Starting Point"), shops("The Starting Point")], [0, 0], "the stand-in place was peopled as a settlement");

  // The whole party walking into a village is still an arrival there.
  const village = move({ name: "Harrow Ford", scene: "town" });
  assert.equal(village.error, undefined, String(village.error));
  assert.ok(people("Harrow Ford") > 0 && shops("Harrow Ford") > 0, "a village the whole party reached was left empty");
  // And a scout going ahead to the next one finds the road, not a census:
  // it is peopled when the party arrives.
  const ahead = move({ name: "Thornwick", characterIds: [vex.id] });
  assert.equal(ahead.error, undefined, String(ahead.error));
  assert.equal(people("Thornwick"), 0);
  assert.ok(kara.id);
  table.close();
});

// The run of 2026-12-26: generate_settlement, called in a widow's house for
// the town's shops, made a town of the house, with a keeper named for a hero.
await test("generate_settlement builds the town the party is in, its people take no hero's name, and one building alone is refused.", async () => {
  const table = await openWorld({ gameSettings: { ttsEnabled: false, worldSimulation: false } });
  const { listNpcs } = await import("../src/lib/db/npcs.ts");
  const { listShops } = await import("../src/lib/db/shops.ts");
  const { getLocationByName } = await import("../src/lib/db/locations.ts");
  const { populateSettlement } = await import("../src/lib/dm/settlement.ts");
  // Both parts of this hero's name are names the generator draws.
  table.addHero({ name: "Tobin Marrow" });
  const moved = await table.invoke("move_party", { name: "The blue-door house", scene: "town", partOf: "Harrowmere", layoutDescription: "A peeling blue door at the lane's end." });
  assert.ok(moved.ok, moved.error);
  const made = await table.invoke("generate_settlement", { size: "town", terrain: "coast" });
  assert.ok(made.ok, made.error);
  assert.equal(made.result.place, "Harrowmere");
  assert.match(String(made.result.builtOn), /^Harrowmere, which The blue-door house is part of/);
  const town = getLocationByName(table.campaignId, "Harrowmere");
  assert.ok(listShops(table.campaignId).length > 0 && listShops(table.campaignId).every((shop) => shop.locationId === town.id));
  assert.ok(listNpcs(table.campaignId).every((npc) => npc.location === "Harrowmere"));
  assert.doesNotMatch(JSON.stringify(made.result), /blue-door house's/);
  // Forty more towns' worth of names, and not one Tobin or Marrow among them.
  for (let seed = 1; seed <= 40; seed += 1) {
    const again = populateSettlement(table.campaign(), town, { size: "thorp", seed, force: true });
    assert.equal(again.ok, true, again.error);
  }
  const clash = [...listNpcs(table.campaignId).map((npc) => npc.name), ...listShops(table.campaignId).map((shop) => shop.name)].filter((name) => /\b(Tobin|Marrow)\b/.test(name));
  assert.deepEqual(clash, []);
  // A tavern on the road with no town named: one building.
  const inn = await table.invoke("move_party", { name: "The Rusty Anchor", scene: "tavern", direction: "north", distance: "a day", layoutDescription: "A low taproom." });
  assert.ok(inn.ok, inn.error);
  const refused = await table.invoke("generate_settlement", {});
  const error = refused.ok ? String(refused.result?.error ?? "") : refused.error;
  assert.match(error, /The Rusty Anchor is one building \(tavern\)/);
  table.close();
});

// A tavern sent as part of its town was peopled as a village of a hundred
// roofs, because the place was peopled before it was filed.
await test("The world simulation peoples the town a new street is part of, never the street, and never one building alone.", async () => {
  const table = await openWorld({ gameSettings: { ttsEnabled: false, worldSimulation: true } });
  const { listNpcs } = await import("../src/lib/db/npcs.ts");
  const { listShops } = await import("../src/lib/db/shops.ts");
  const { getLocationByName } = await import("../src/lib/db/locations.ts");
  table.addHero({ name: "Kara" });
  const start = await table.invoke("move_party", { name: "The Old Road", scene: "plains", layoutDescription: "A cart road." });
  assert.ok(start.ok, start.error);
  const moved = await table.invoke("move_party", { name: "Millbrook Market", scene: "market", partOf: "Millbrook" });
  assert.ok(moved.ok, moved.error);
  assert.match(JSON.stringify(moved.result), /The server peopled Millbrook:/);
  const town = getLocationByName(table.campaignId, "Millbrook");
  assert.ok(listNpcs(table.campaignId).length > 0 && listNpcs(table.campaignId).every((npc) => npc.location === "Millbrook"));
  assert.ok(listShops(table.campaignId).every((shop) => shop.locationId === town.id));
  const people = listNpcs(table.campaignId).length;
  const inn = await table.invoke("move_party", { name: "The Lone Lantern", scene: "tavern", direction: "east", distance: "a day" });
  assert.ok(inn.ok, inn.error);
  assert.equal(listNpcs(table.campaignId).length, people, "one building alone was peopled as a village");
  assert.doesNotMatch(JSON.stringify(inn.result), /peopled/);
  table.close();
});

await test("Every kind that rules a settlement out is one of the game's kinds of place, and the kinds a settlement may have are the rest.", async () => {
  const { sceneIds } = await import("../src/lib/ambience/catalog.ts");
  const { UNSETTLED_SCENES, sceneHoldsSettlement } = await import("../src/lib/overworld/settlement.ts");
  const kinds = sceneIds();
  assert.deepEqual(UNSETTLED_SCENES.filter((id) => !kinds.includes(id)), [], "a kind listed as wild or underground is no longer a kind of place");
  assert.deepEqual(
    kinds.filter((id) => sceneHoldsSettlement(id)).sort(),
    [
      "alchemy_lab", "arcane", "arena", "castle_hall", "city", "crowd", "forge", "harbour", "keep", "kitchen",
      "library", "market", "neon_city", "prison", "stable", "tavern", "tavern_quiet", "temple", "town", "workshop",
    ],
    "a new kind of place has to be put on one side: wild or underground (UNSETTLED_SCENES), or somewhere a settlement may stand",
  );
  for (const none of [null, undefined, ""]) {
    assert.equal(sceneHoldsSettlement(none), true, "a place with no kind keeps what it had");
  }
  // Of the kinds a settlement may have, each is somewhere people come and
  // go, or one building, or both (a tavern): a new kind is put on a side.
  const { GATHERING_SCENES, BUILDING_SCENES } = await import("../src/lib/overworld/settlement.ts");
  assert.deepEqual(kinds.filter((id) => sceneHoldsSettlement(id) && !GATHERING_SCENES.includes(id) && !BUILDING_SCENES.includes(id)), []);
  assert.deepEqual([...GATHERING_SCENES, ...BUILDING_SCENES].filter((id) => !sceneHoldsSettlement(id)), []);
  // The wild kinds a village may stand in are wild ones, each with a terrain
  // the settlement tool takes.
  const { villageTerrainOf, SETTLEMENT_TERRAINS } = await import("../src/lib/overworld/settlement.ts");
  for (const id of kinds) {
    const terrain = villageTerrainOf(id);
    if (terrain) {
      assert.ok(UNSETTLED_SCENES.includes(id), `${id} is peopled already and needs no pointer`);
      assert.ok(SETTLEMENT_TERRAINS.includes(terrain), `${terrain} is no terrain of the settlement tool`);
    }
  }
});

world.close();
finish();
