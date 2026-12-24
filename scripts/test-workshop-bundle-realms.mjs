// A workshop of several lands travels whole in its bundle (issue 1352): every
// realm with its own region map and backdrop, the crossings between them,
// and its places, lore and factions filed in the realms they belong to. The
// home realm's map stays the bundle's single `overworld`, so a bundle from
// before realms imports exactly as it did, and a server from before realms
// still reads the home map of a new one.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-workshop-bundle-realms");
const world = await openWorld();
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { insertKnownLocation, listLocations } = await import("../src/lib/db/locations.ts");
const { insertLoreEntry } = await import("../src/lib/db/lore.ts");
const { insertFaction } = await import("../src/lib/db/factions.ts");
const { createCrossing, createRealm, listCrossings, listRealms, updateRealm } = await import("../src/lib/db/realms.ts");
const { getOverworld, paintOverworldKingdoms, setOverworldBackdrop, setOverworldKingdom, setOverworldNotes } = await import("../src/lib/db/overworld.ts");
const { exportWorkshopBundle, importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { readBundle, pickBundleKinds, bundleImageCount, bundleDependencies } = await import("../src/lib/workshop/bundle.ts");

const db = getDatabase();
const owner = world.owner.id;
const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const upload = (name) => {
  const dir = path.join(process.cwd(), "public", "uploads");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), TINY_PNG);
  return `/uploads/${name}`;
};

// ---- a workshop of two lands ----
const shop = createWorkshop(owner, { title: "Two shores" }).id;
updateRealm(shop, "", { name: "The Mainland", kind: "continent" });
const isle = createRealm(shop, { name: "The Ember Isles", kind: "island", climate: "tropical", danger: 150, flavor: "Black sand, warm rain.", discovered: false });
assert.ok(!("error" in isle), isle.error);
insertKnownLocation({ campaignId: shop, name: "Port Vael", realmId: "" });
const quay = insertKnownLocation({ campaignId: shop, name: "Cinder Quay", realmId: isle.id });
getOverworld(shop);
const isleMap = getOverworld(shop, isle.id);
assert.equal(isleMap.realmId, isle.id);
assert.ok(isleMap.anchors[quay.id], "the isle's map anchors its own place");
const backdrop = upload(`realm-isle-${Date.now()}.png`);
setOverworldBackdrop(shop, backdrop, isle.id);
setOverworldNotes(shop, "Reefs to the north.", isle.id);
// Kingdoms on both lands (issue 1590), the isle's holding water too.
for (const [name, realmId] of [["Vell", ""], ["The Ash Throne", isle.id]]) {
  setOverworldKingdom(shop, { name }, realmId);
  const painted = paintOverworldKingdoms(shop, { strokes: [{ x: 4, y: 4, kingdom: "A", radius: 2 }], sea: true }, realmId);
  assert.ok(!("error" in painted), painted.error);
}
const route = createCrossing(shop, { kind: "sea", fromRealm: "", toRealm: isle.id, fromPlace: "Port Vael", toPlace: "Cinder Quay", miles: 140, known: true });
assert.ok(!("error" in route), route.error);
const lore = insertLoreEntry({ campaignId: shop, category: "history", title: "The burning", body: "The isles burned once.", tags: [] });
db.prepare(`UPDATE lore_entries SET realm_id = ? WHERE id = ?`).run(isle.id, lore.id);
const faction = insertFaction(shop, { name: "The Ash Wardens", blurb: "Keepers of the vents." });
db.prepare(`UPDATE factions SET realm_ids_json = ? WHERE id = ?`).run(JSON.stringify([isle.id]), faction.id);

const out = exportWorkshopBundle(shop, { name: "Two shores", blurb: "A mainland and its isles.", inspiredBy: "Original work" });
assert.ok("bundle" in out, out.error);
const bundle = out.bundle;
const text = JSON.stringify(bundle);

await test("The bundle carries every realm, its map and picture, the crossing, and what is filed in each.", () => {
  assert.equal(bundle.version, 1, "the bundle format stays version 1");
  assert.ok(bundle.overworld, "the home map is still the bundle's overworld");
  const home = bundle.realms.find((realm) => realm.ref === "");
  assert.equal(home?.name, "The Mainland");
  assert.equal(home?.map, null, "the home realm's map is not carried twice");
  const isles = bundle.realms.find((realm) => realm.ref === isle.id);
  assert.equal(isles?.name, "The Ember Isles");
  assert.equal(isles?.kind, "island");
  assert.equal(isles?.climate, "tropical");
  assert.equal(isles?.discovered, false);
  assert.match(isles?.map?.backdrop ?? "", /^data:image\/png;base64,/, "the isle's backdrop travels as bytes");
  assert.equal(isles?.map?.notes, "Reefs to the north.");
  const quayIndex = bundle.locations.findIndex((place) => place.name === "Cinder Quay");
  assert.ok(isles?.map?.anchors.some((anchor) => anchor.location === quayIndex), "the isle's anchor names its place by index");
  assert.equal(bundle.locations[quayIndex].realm, isle.id);
  assert.equal(bundle.locations.find((place) => place.name === "Port Vael")?.realm, "");
  assert.equal(bundle.lore.find((entry) => entry.title === "The burning")?.realm, isle.id);
  assert.deepEqual(bundle.factions.find((entry) => entry.name === "The Ash Wardens")?.realms, [isle.id]);
  assert.equal(bundle.crossings.length, 1);
  assert.deepEqual(
    { kind: bundle.crossings[0].kind, from: bundle.crossings[0].from, to: bundle.crossings[0].to, miles: bundle.crossings[0].miles, known: bundle.crossings[0].known },
    { kind: "sea", from: "", to: isle.id, miles: 140, known: true },
  );
  assert.ok(!text.includes(backdrop), "the bundle names the source server's file");
  assert.ok(bundleImageCount(bundle) >= 1, "the picture warning counts the realm's backdrop");
  assert.ok(bundleDependencies(bundle).some((entry) => entry.from === "overworld" && entry.to === "locations" && entry.count >= 2), "the realm's anchors lean on the places");
});

await test("Opened on another server, the realms keep their ids and maps, and the crossing still joins them.", () => {
  fs.rmSync(path.join(process.cwd(), "public", backdrop));
  const read = readBundle(text);
  assert.ok(!("error" in read), read.error);
  const result = importWorkshopBundle(owner, read.bundle);
  assert.ok("workshopId" in result, result.error);
  const copy = result.workshopId;
  const realms = listRealms(copy);
  assert.equal(realms[0].name, "The Mainland", "the home realm keeps its name");
  const isles = realms.find((realm) => realm.id === isle.id);
  assert.ok(isles, "the isle kept the id its rows point at");
  assert.equal(isles.kind, "island");
  assert.equal(isles.danger, 150);
  assert.equal(isles.discovered, false, "an undiscovered realm stays the GM's");
  const places = listLocations(copy);
  assert.equal(places.find((place) => place.name === "Cinder Quay")?.realmId, isle.id, "the quay lies on the isle");
  assert.equal(places.find((place) => place.name === "Port Vael")?.realmId, "", "the port lies at home");
  const map = getOverworld(copy, isle.id);
  assert.equal(map.realmId, isle.id);
  assert.equal(map.notes, "Reefs to the north.");
  assert.ok(map.backdropPath && map.backdropPath !== backdrop, "the isle's picture was written here");
  assert.ok(fs.existsSync(path.join(process.cwd(), "public", map.backdropPath)));
  const quayHere = places.find((place) => place.name === "Cinder Quay");
  assert.deepEqual(map.anchors[quayHere.id], isleMap.anchors[quay.id], "the anchor stands where the author put it");
  assert.ok(!getOverworld(copy).anchors[quayHere.id], "the quay is no dot on the home map");
  const ways = listCrossings(copy);
  assert.equal(ways.length, 1);
  assert.deepEqual([ways[0].fromRealm, ways[0].toRealm, ways[0].miles, ways[0].known], ["", isle.id, 140, true]);
  assert.equal(db.prepare(`SELECT realm_id FROM lore_entries WHERE campaign_id = ? AND title = 'The burning'`).get(copy).realm_id, isle.id);
  assert.deepEqual(JSON.parse(db.prepare(`SELECT realm_ids_json FROM factions WHERE campaign_id = ?`).get(copy).realm_ids_json), [isle.id]);
});

await test("A bundle written before realms imports as it always did: one map, every place at home.", () => {
  const old = JSON.parse(text);
  delete old.realms;
  delete old.crossings;
  for (const place of old.locations) delete place.realm;
  for (const entry of old.lore) delete entry.realm;
  for (const entry of old.factions) delete entry.realms;
  const read = readBundle(JSON.stringify(old));
  assert.ok(!("error" in read), read.error);
  const result = importWorkshopBundle(owner, read.bundle);
  assert.ok("workshopId" in result, result.error);
  assert.equal(listRealms(result.workshopId).length, 1, "no realm was made");
  assert.ok(listLocations(result.workshopId).every((place) => place.realmId === ""));
  const home = getOverworld(result.workshopId);
  assert.equal(home.width, bundle.overworld.width);
  assert.equal(home.terrain, bundle.overworld.terrain, "the old bundle's map is the home map");
});

await test("Each land's kingdoms arrive with their names and their land, and a bundle without any has none.", () => {
  const result = importWorkshopBundle(owner, readBundle(text).bundle);
  for (const realmId of ["", isle.id]) {
    const sent = getOverworld(shop, realmId).kingdoms;
    assert.ok(sent.grid.includes("A"), "the author's map holds the land");
    assert.deepEqual(getOverworld(result.workshopId, realmId).kingdoms, sent);
  }
  const old = JSON.parse(text);
  delete old.overworld.kingdoms;
  const read = readBundle(JSON.stringify(old));
  assert.ok(!("error" in read), read.error);
  assert.deepEqual(getOverworld(importWorkshopBundle(owner, read.bundle).workshopId).kingdoms, { list: [], grid: "" });
});

// Issue 1502. The importer held terrain to the six letters the region map
// had, and quietly dropped a map holding anything else, so a workshop's snow
// and desert would have arrived as a missing map.
await test("A region painted with snow and desert arrives with its snow and desert.", () => {
  const wintry = JSON.parse(text);
  const isles = wintry.realms.find((realm) => realm.ref === isle.id);
  isles.map.terrain = isles.map.terrain.replace(/p/g, "i").replace(/f/g, "d");
  wintry.overworld.terrain = wintry.overworld.terrain.replace(/h/g, "i");
  assert.match(isles.map.terrain, /i/);
  const read = readBundle(JSON.stringify(wintry));
  assert.ok(!("error" in read), read.error);
  const result = importWorkshopBundle(owner, read.bundle);
  assert.ok("workshopId" in result, result.error);
  assert.equal(getOverworld(result.workshopId, isle.id).terrain, isles.map.terrain, "the isle's map kept its snow and desert");
  assert.equal(getOverworld(result.workshopId).terrain, wintry.overworld.terrain, "the home map kept its snow");
});

await test("Leaving the region maps out keeps the realms the places lie in, without their maps.", () => {
  const picked = pickBundleKinds(bundle, ["locations", "lore"]);
  assert.equal(picked.overworld, null);
  assert.ok(picked.realms.some((realm) => realm.ref === isle.id), "the isle is still named");
  assert.ok(picked.realms.every((realm) => realm.map === null), "no realm map rides along");
  const result = importWorkshopBundle(owner, picked);
  assert.equal(listLocations(result.workshopId).find((place) => place.name === "Cinder Quay")?.realmId, isle.id);
});

await test("A crossing the SRD has no way for, or to a realm the bundle never names, is dropped and counted.", () => {
  const bad = JSON.parse(text);
  bad.realms.push({ ref: "r_plane001", name: "The Elemental Chaos", kind: "plane", map: null });
  bad.crossings.push({ ref: "x_ship", kind: "sea", from: "", to: "r_plane001", miles: 500 });
  bad.crossings.push({ ref: "x_ghost", kind: "portal", from: "", to: "r_nowhere" });
  const read = readBundle(JSON.stringify(bad));
  assert.ok(!("error" in read), read.error);
  const result = importWorkshopBundle(owner, read.bundle);
  assert.equal(listCrossings(result.workshopId).length, 1, "only the sea route to the isle landed");
  assert.ok(result.droppedLinks >= 2, "the two dropped crossings are counted");
});

finish();
