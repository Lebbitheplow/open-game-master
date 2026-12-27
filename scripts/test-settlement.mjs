// The settlement generator (docs/vtt-parity-implementation-plan.md 12.1):
// seeded and pure, it writes the same place for the same seed, sizes its
// cast and market to the settlement, and never hands two people one name.
// Then the applier writes it into a campaign once and refuses a second time.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-settlement-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

register("./lib/register-alias.mjs", import.meta.url);

const { generateSettlement, seededRandom, seedFromText, placeName, personName, settlementSeat, SETTLEMENT_SIZES } = await import("../src/lib/overworld/settlement.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");
const { insertKnownLocation, getLocation, getLocationByName, upsertCurrentLocation, setLocationLinks, fileUnderPlace } = await import("../src/lib/db/locations.ts");
const { listNpcs } = await import("../src/lib/db/npcs.ts");
const { listShops, listShopsAt, shopAtHand } = await import("../src/lib/db/shops.ts");
const { upsertNpc } = await import("../src/lib/db/npcs.ts");
const { listRollTables } = await import("../src/lib/db/roll-tables.ts");
const { listLoreEntries } = await import("../src/lib/db/lore.ts");
const { populateSettlement, placeIsWritten } = await import("../src/lib/dm/settlement.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("the same seed writes the same place, another seed another", () => {
  const first = generateSettlement({ size: "village", terrain: "river", genre: "high_fantasy", seed: 7 });
  const again = generateSettlement({ size: "village", terrain: "river", genre: "high_fantasy", seed: 7 });
  assert.deepEqual(first, again);
  const other = generateSettlement({ size: "village", terrain: "river", genre: "high_fantasy", seed: 8 });
  assert.notEqual(first.name, other.name);
  assert.equal(seedFromText("Thornhollow"), seedFromText("Thornhollow"));
  const random = seededRandom(3);
  const draws = [random(), random(), random()];
  assert.ok(draws.every((value) => value >= 0 && value < 1));
});

test("the cast and the market grow with the settlement", () => {
  const thorp = generateSettlement({ size: "thorp", seed: 1 });
  const city = generateSettlement({ size: "city", seed: 1 });
  assert.equal(thorp.npcs.length, 3);
  assert.equal(city.npcs.length, 8);
  assert.equal(thorp.shops.length, 1);
  assert.equal(city.shops.length, 5);
  assert.equal(thorp.shops[0].size, "hamlet");
  assert.equal(city.shops[0].size, "city");
  assert.equal(thorp.rumours.length, 2);
  assert.ok(thorp.hook.title && thorp.hook.body);
  for (const size of SETTLEMENT_SIZES) {
    assert.ok(generateSettlement({ size, seed: 2 }).layoutDescription.length > 20);
  }
});

test("everyone has their own name and lives at the place", () => {
  for (let seed = 1; seed < 40; seed += 1) {
    const place = generateSettlement({ size: "city", seed });
    const names = place.npcs.map((npc) => npc.name);
    assert.equal(new Set(names).size, names.length, `seed ${seed} repeated a name`);
    assert.ok(place.npcs.every((npc) => npc.location === place.name));
    assert.equal(place.npcs[0].role, "innkeeper");
  }
});

test("names follow the genre's feel", () => {
  const random = seededRandom(5);
  assert.match(placeName(random, "dark_fantasy"), /^[A-Z]/);
  assert.match(personName(random, "mystery"), /^[A-Z][a-z]+ [A-Z][a-z]+$/);
  assert.equal(generateSettlement({ name: "Given Name", seed: 1 }).name, "Given Name");
  assert.equal(generateSettlement({ size: "nonsense", terrain: "moon", seed: 1 }).size, "village");
});

const dm = createUser("dm", "x");
const campaign = createCampaign(dm.id, { title: "T", description: "", theme: "", maxPlayers: 4, startingLevel: 3, difficulty: "normal" });
const place = insertKnownLocation({ campaignId: campaign.id, name: "Thornhollow", layoutDescription: "" });

test("populating a place writes its people, shops, rumours and hook, once", () => {
  assert.equal(placeIsWritten(campaign, place), false);
  const outcome = populateSettlement(campaign, place, { size: "village", terrain: "forest" });
  assert.equal(outcome.ok, true, outcome.error);
  assert.equal(outcome.npcs, 6);
  assert.equal(outcome.shops, 2);
  assert.equal(listNpcs(campaign.id).filter((npc) => npc.location === "Thornhollow").length, 6);
  assert.equal(listShops(campaign.id).length, 2);
  assert.ok(listShops(campaign.id).every((shop) => shop.locationId === place.id));
  assert.ok(listRollTables(campaign.id).some((table) => table.name === "Rumours in Thornhollow"));
  const hook = listLoreEntries(campaign.id).find((entry) => entry.tags.includes("hook"));
  assert.ok(hook, "no hook lore entry");
  assert.equal(hook.visibility, "dm");
  assert.ok(getLocation(place.id).layoutDescription.length > 20);
  assert.equal(placeIsWritten(campaign, place), true);
  assert.match(populateSettlement(campaign, place, {}).error, /already has people/);
});

// ---- the run of 2026-12-26: a town built on a widow's house ----

test("a settlement is the bigger place the spot is part of; one building alone is none", () => {
  const places = [
    { id: "town", kind: null, parentId: null },
    { id: "house", kind: "town", parentId: "town" },
    { id: "ferry", kind: "town", parentId: "town" },
    { id: "undercroft", kind: "dungeon", parentId: "ferry" },
    { id: "inn", kind: "tavern", parentId: null },
    { id: "ford", kind: null, parentId: null },
    { id: "market", kind: "market", parentId: null },
  ];
  assert.deepEqual(settlementSeat("house", places), { seatId: "town" });
  assert.deepEqual(settlementSeat("undercroft", places), { seatId: "town" }, "through every place it is part of");
  assert.deepEqual(settlementSeat("town", places), { seatId: "town" });
  assert.deepEqual(settlementSeat("inn", places), { building: "tavern" });
  assert.deepEqual(settlementSeat("ford", places), { seatId: "ford" }, "a place of its own with no kind may be a village");
  assert.deepEqual(settlementSeat("market", places), { seatId: "market" });
});

test("nobody new takes a name the table has, a filled role is not drawn twice, and townsfolk are not a mob", () => {
  for (let seed = 1; seed < 60; seed += 1) {
    const town = generateSettlement({ size: "city", seed, taken: ["Tobin Brackenhelm", "Marla Ashcombe", "Widow Kell", "Ilvane Merrow"], filled: [{ role: "smith", name: "Edda the smith" }] });
    const names = [...town.npcs.map((npc) => npc.name), ...town.shops.map((shop) => shop.keeper)];
    for (const name of names.filter((entry) => entry !== "Edda the smith")) {
      assert.doesNotMatch(name, /\b(Tobin|Marla|Ashcombe|Kell|Merrow)\b/, `seed ${seed}: ${name}`);
    }
    assert.ok(!town.npcs.some((npc) => npc.role === "smith"), `seed ${seed} drew a second smith`);
    assert.equal(town.shops.find((shop) => shop.kind === "smith").keeper, "Edda the smith");
    const hostile = town.npcs.filter((npc) => npc.attitude === "hostile");
    assert.ok(hostile.length <= 1, `seed ${seed}: ${hostile.length} hostile`);
    assert.ok(hostile.every((npc) => !["innkeeper", "smith", "merchant"].includes(npc.role)), `seed ${seed}: a keeper is hostile`);
  }
});

const harrowmere = createCampaign(dm.id, { title: "The Bell Beneath Harrowmere", description: "", theme: "", maxPlayers: 4, startingLevel: 3, difficulty: "normal" });
const wharf = upsertCurrentLocation({ campaignId: harrowmere.id, name: "Harrowmere wharf", layoutDescription: "Tarred planks." });
fileUnderPlace(harrowmere.id, wharf.id, "Harrowmere");
setLocationLinks(wharf.id, { ambience: { bed: "harbour", music: "" } });
upsertNpc({ campaignId: harrowmere.id, name: "Widow Kell", location: "The blue-door house, the lane's end in Harrowmere" });
const house = upsertCurrentLocation({ campaignId: harrowmere.id, name: "The blue-door house", layoutDescription: "A peeling blue door with a carved net above the lintel." });
fileUnderPlace(harrowmere.id, house.id, "Harrowmere");
setLocationLinks(house.id, { ambience: { bed: "town", music: "" } });

test("asked for the town's shops in a widow's house, the server builds the town, not the house", () => {
  const town = getLocationByName(harrowmere.id, "Harrowmere");
  assert.equal(placeIsWritten(harrowmere, getLocation(house.id)), false, "a widow in her house does not make the town written");
  const outcome = populateSettlement(harrowmere, getLocation(house.id), { size: "town", terrain: "coast" });
  assert.equal(outcome.ok, true, outcome.error);
  assert.equal(outcome.place.id, town.id);
  assert.equal(outcome.settlement.name, "Harrowmere");
  const made = listNpcs(harrowmere.id).filter((npc) => npc.name !== "Widow Kell");
  assert.equal(made.length, 7);
  assert.ok(made.every((npc) => npc.location === "Harrowmere"), "the people live in the town");
  assert.ok(made.every((npc) => !/\b(Kell|Widow)\b/.test(npc.name)), made.map((npc) => npc.name).join(", "));
  assert.equal(listShops(harrowmere.id).length, 4);
  assert.ok(listShops(harrowmere.id).every((shop) => shop.locationId === town.id), "the shops stand in the town");
  assert.ok(listRollTables(harrowmere.id).some((table) => table.name === "Rumours in Harrowmere"));
  const hook = listLoreEntries(harrowmere.id).find((entry) => entry.tags.includes("hook"));
  assert.ok(hook.tags.includes("Harrowmere"), "the hook is the town's");
  assert.doesNotMatch(`${hook.title} ${hook.body}`, /blue-door/);
  assert.equal(getLocation(house.id).layoutDescription, "A peeling blue door with a carved net above the lintel.", "the house keeps its own layout");
  assert.match(getLocation(town.id).layoutDescription, /Harrowmere is a town/);
  // Once, for the whole town: from the wharf too.
  assert.match(populateSettlement(harrowmere, getLocation(wharf.id), {}).error, /Harrowmere already has people/);
  assert.equal(placeIsWritten(harrowmere, getLocation(wharf.id)), true);
});

test("the town's shops are at hand from its house and its wharf, and not from the cellar under it", () => {
  assert.equal(listShopsAt(harrowmere.id, house.id, house.name).length, 4);
  assert.equal(listShopsAt(harrowmere.id, wharf.id, wharf.name).length, 4);
  const [shop] = listShops(harrowmere.id);
  assert.equal(shopAtHand(harrowmere.id, shop, { id: wharf.id, name: wharf.name }), true);
  const cellar = upsertCurrentLocation({ campaignId: harrowmere.id, name: "The Undercroft", layoutDescription: "Black brick, ankle-deep in lake water." });
  fileUnderPlace(harrowmere.id, cellar.id, "Harrowmere wharf");
  setLocationLinks(cellar.id, { ambience: { bed: "dungeon", music: "" } });
  assert.equal(listShopsAt(harrowmere.id, cellar.id, cellar.name).length, 0);
  assert.equal(shopAtHand(harrowmere.id, shop, { id: cellar.id, name: cellar.name }), false);
  // Another town's counter is not this one's.
  const elsewhere = insertKnownLocation({ campaignId: harrowmere.id, name: "Saltmarsh" });
  assert.equal(listShopsAt(harrowmere.id, elsewhere.id, elsewhere.name).length, 0);
});

test("one building that stands alone is refused, with the way to say which town it is in", () => {
  const inn = upsertCurrentLocation({ campaignId: harrowmere.id, name: "The Rusty Anchor" });
  setLocationLinks(inn.id, { ambience: { bed: "tavern", music: "" } });
  const refused = populateSettlement(harrowmere, getLocation(inn.id), {});
  assert.match(refused.error, /The Rusty Anchor is one building \(tavern\).*move_party with the same name and partOf/);
  assert.equal(refused.refused, "rules");
  assert.ok(!listNpcs(harrowmere.id).some((npc) => npc.location === "The Rusty Anchor"));
});

console.log(`settlement: ${passed} tests passed`);
removeTempDir(dir);
