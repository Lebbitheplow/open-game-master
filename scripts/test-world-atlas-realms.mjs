// The WorldForge Atlas and the map imports in a campaign of several realms
// (issue 1352). Each realm has its own Region map, and one Atlas map may
// stand over each: the steps of the Atlas-to-Region bridge work on the realm
// they are asked for (the home realm when none is, as every client before
// realms asks), a bound pin moves its place on its own realm's map only, and
// a document saved before realms reads its map over the Region as the home
// realm's. A pin may open a realm's Region map, and the party's Atlas offers
// that only for a realm the table knows of. Azgaar and Watabou imports land
// on the realm asked for and leave the home map as it was.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-world-atlas-realms");
const { createWorldEntity, getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
const { getOverworld, setOverworldAnchor } = await import("../src/lib/db/overworld.ts");
const { createRealm, setLocationRealm, updateRealm } = await import("../src/lib/db/realms.ts");
const { getLocation, getLocationByName } = await import("../src/lib/db/locations.ts");
const { readDoc, readSlice } = await import("../src/lib/worldforge/model.ts");
const { boundPins, regionMapOf } = await import("../src/lib/worldforge/atlas-frame.ts");
const { deleteImpact, removeFromDoc, restoreIntoDoc } = await import("../src/lib/worldforge/atlas-edit.ts");
const { partyAtlas } = await import("../src/lib/worldforge/party-atlas.ts");

const world = await openWorld();
const { campaignId, owner } = world;
const player = world.addUser("player");
world.addHero();
world.addHero({ user: player });

const route = (name) => world.route(name).catch(() => ({}));
const routes = {
  world: await route("campaigns/[campaignId]/world"),
  region: await route("campaigns/[campaignId]/world/region"),
  backdrop: await route("campaigns/[campaignId]/world/region/backdrop"),
  places: await route("campaigns/[campaignId]/world/region/places"),
  party: await route("campaigns/[campaignId]/world/atlas/party"),
  overworld: await route("campaigns/[campaignId]/overworld"),
  importMap: await route("campaigns/[campaignId]/overworld/import"),
  preview: await route("campaigns/[campaignId]/overworld/preview"),
};
const ctx = { params: Promise.resolve({ campaignId }) };
const send = (method, body, query = "") =>
  new Request(`http://local/api/campaigns/${campaignId}/x${query}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
async function call(handler, method, body, query) {
  const response = await handler(send(method, body, query), ctx);
  return { status: response.status, body: await response.json() };
}

// A real PNG of the given size, so the steps can measure its shape.
function png(width, height) {
  const chunk = (type, data) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([head, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const rows = zlib.deflateSync(Buffer.alloc((width * 3 + 1) * height));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", rows), chunk("IEND", Buffer.alloc(0))]);
}
const uploads = path.join(process.cwd(), "public", "uploads");
fs.mkdirSync(uploads, { recursive: true });
function upload(name, width, height) {
  fs.writeFileSync(path.join(uploads, `${name}.png`), png(width, height));
  return `/uploads/${name}.png`;
}

// Home holds Gullhaven; the Isle, a second realm the party knows of, holds
// Saltspire; the Ember Plane is the GM's secret. One Atlas map for each
// land, a world map above both, and pins.
const isle = createRealm(campaignId, { name: "The Isle", kind: "island", discovered: true });
const ember = createRealm(campaignId, { name: "The Ember Plane", kind: "plane" });
const harbour = createWorldEntity(campaignId, { typeId: "t_location", name: "Gullhaven" }).entity;
const spire = createWorldEntity(campaignId, { typeId: "t_location", name: "Saltspire" }).entity;
setLocationRealm(campaignId, spire.id, isle.id);
const homeArt = upload("realm-home-art", 800, 500);
const isleArt = upload("realm-isle-art", 800, 500);
{
  const doc = getWorldDoc(campaignId);
  doc.maps.push({ id: "m_home", name: "The coast", image: homeArt, parentPinId: "", regions: [] });
  doc.maps.push({ id: "m_isle", name: "The Isle", image: isleArt, parentPinId: "", regions: [] });
  doc.maps.push({ id: "m_world", name: "The world", image: "", parentPinId: "", regions: [], party: "shown" });
  doc.pins.push({ id: "p_gull", mapId: "m_home", x: 0.25, y: 0.5, name: "Gullhaven", ref: harbour.ref, linkedMapId: "", notes: "" });
  doc.pins.push({ id: "p_spire", mapId: "m_isle", x: 0.75, y: 0.5, name: "Saltspire", ref: spire.ref, linkedMapId: "", notes: "" });
  doc.pins.push({ id: "p_stray", mapId: "m_isle", x: 0.5, y: 0.5, name: "", ref: harbour.ref, linkedMapId: "", notes: "" });
  saveWorldDoc(campaignId, doc);
}
setOverworldAnchor(campaignId, harbour.id, { x: 2, y: 3 });
// The Isle's map is drawn on first read; its place is anchored there.
getOverworld(campaignId, isle.id);
setOverworldAnchor(campaignId, spire.id, { x: 4, y: 5 });
const homeAnchor = () => getOverworld(campaignId).anchors[harbour.id];
const isleAnchor = () => getOverworld(campaignId, isle.id).anchors[spire.id];
const mapOf = (id) => getWorldDoc(campaignId).maps.find((atlas) => atlas.id === id);
const pinOf = (id) => getWorldDoc(campaignId).pins.find((pin) => pin.id === id);

await test("A document saved before realms reads its map over the Region as the home realm's, and keeps one map over each realm's Region.", () => {
  const old = readDoc({ maps: [
    { id: "m_a", name: "A", image: "", parentPinId: "", regions: [], role: "region" },
    { id: "m_b", name: "B", image: "", parentPinId: "", regions: [], role: "region" },
    { id: "m_c", name: "C", image: "", parentPinId: "", regions: [], role: "region", regionRealm: "r_isle" },
    { id: "m_d", name: "D", image: "", parentPinId: "", regions: [], role: "region", regionRealm: "r_isle" },
  ] });
  assert.equal(regionMapOf(old).id, "m_a", "the old map over the Region is not the home realm's");
  assert.equal(regionMapOf(old, "r_isle").id, "m_c");
  assert.deepEqual(old.maps.map((atlas) => [atlas.id, atlas.role ?? null, atlas.regionRealm ?? null]), [
    ["m_a", "region", null],
    ["m_b", null, null],
    ["m_c", "region", "r_isle"],
    ["m_d", null, null],
  ]);
  // A realm is read only beside the role.
  assert.equal(readSlice("maps", [{ id: "m_e", name: "E", image: "", parentPinId: "", regions: [], regionRealm: "r_isle" }])[0].regionRealm, undefined);
});

await test("A realm the campaign does not have is refused by every Region step, and a player still gets 403.", async () => {
  world.signIn(owner);
  assert.equal((await call(routes.region.GET, "GET", undefined, "?realm=r_nowhere")).status, 400);
  assert.equal((await call(routes.backdrop.POST, "POST", { mapId: "m_isle", realmId: "r_nowhere" })).status, 400);
  assert.equal((await call(routes.places.POST, "POST", { realmId: "r_nowhere" })).status, 400);
  assert.equal((await call(routes.backdrop.DELETE, "DELETE", undefined, "?realm=r_nowhere")).status, 400);
  world.signIn(player);
  assert.equal((await call(routes.region.GET, "GET", undefined, `?realm=${isle.id}`)).status, 403);
  assert.equal((await call(routes.backdrop.POST, "POST", { mapId: "m_isle", realmId: isle.id, apply: true })).status, 403);
});

await test("Two Atlas maps each stand over their own realm's Region: each step writes its own realm's map and leaves the other's.", async () => {
  world.signIn(owner);
  const home = await call(routes.backdrop.POST, "POST", { mapId: "m_home", apply: true });
  assert.equal(home.body.applied, true);
  assert.equal(home.body.realmId, "");
  const isleTerrain = getOverworld(campaignId, isle.id).terrain;
  const over = await call(routes.backdrop.POST, "POST", { mapId: "m_isle", realmId: isle.id, apply: true });
  assert.equal(over.body.applied, true);
  assert.equal(over.body.before.mapId, null, "the home realm's map was read as the Isle's");
  assert.deepEqual(over.body.released, [], "standing over the Isle released the home realm's pins");
  assert.equal(getOverworld(campaignId).backdropPath, homeArt, "the Isle's step changed the home Region's picture");
  assert.equal(getOverworld(campaignId, isle.id).backdropPath, isleArt);
  assert.equal(getOverworld(campaignId, isle.id).terrain, isleTerrain);
  assert.equal(mapOf("m_home").role, "region");
  assert.equal(mapOf("m_home").regionRealm, undefined, "the home realm's map names a realm");
  assert.equal(mapOf("m_isle").role, "region", "the Isle's map took the home realm's role away");
  assert.equal(mapOf("m_isle").regionRealm, isle.id);
  const status = await call(routes.region.GET, "GET", undefined, `?realm=${isle.id}`);
  assert.equal(status.body.map.id, "m_isle");
  assert.equal(status.body.realmId, isle.id);
  assert.equal((await call(routes.region.GET, "GET")).body.map.id, "m_home", "the home realm's bridge without a realm named changed");
});

await test("Placing binds each realm's pins on its own map, and a pin naming a place of another realm is skipped with the reason.", async () => {
  world.signIn(owner);
  const before = homeAnchor();
  const placed = await call(routes.places.POST, "POST", { realmId: isle.id, apply: true });
  assert.equal(placed.body.applied, true);
  assert.deepEqual(placed.body.placements.map((entry) => entry.pinId), ["p_spire"]);
  assert.notDeepEqual(isleAnchor(), { x: 4, y: 5 }, "the Isle's place did not move");
  assert.deepEqual(homeAnchor(), before, "placing on the Isle moved a home place");
  assert.equal(pinOf("p_spire").regionLink, spire.ref);
  assert.equal(pinOf("p_stray").regionLink, undefined, "a pin naming a home place was bound on the Isle");
  const asked = await call(routes.places.POST, "POST", { realmId: isle.id, pinIds: ["p_stray"] });
  assert.deepEqual(asked.body.skipped, [{ pinId: "p_stray", reason: "It names a place in another realm." }]);
  const homePlaced = await call(routes.places.POST, "POST", { apply: true });
  assert.deepEqual(homePlaced.body.placements.map((entry) => entry.pinId), ["p_gull"]);
  assert.equal(pinOf("p_gull").regionLink, harbour.ref);
  const doc = getWorldDoc(campaignId);
  assert.deepEqual(boundPins(doc, isle.id).map((pin) => pin.id), ["p_spire"]);
  assert.deepEqual(boundPins(doc).map((pin) => pin.id).sort(), ["p_gull", "p_spire"]);
});

await test("Moving a bound pin moves its place on its own realm's map only, and dragging the place there moves the pin back.", async () => {
  world.signIn(owner);
  const home = homeAnchor();
  const pins = getWorldDoc(campaignId).pins.map((pin) => (pin.id === "p_spire" ? { ...pin, x: 0.3, y: 0.3 } : pin));
  const saved = await call(routes.world.PATCH, "PATCH", { pins });
  assert.deepEqual(saved.body.region.map((entry) => [entry.pinId, entry.locationId]), [["p_spire", spire.id]]);
  assert.deepEqual(isleAnchor(), saved.body.region[0].after, "the Isle's place did not follow its pin");
  assert.deepEqual(homeAnchor(), home, "a pin on the Isle moved a home place");
  assert.equal(getOverworld(campaignId).anchors[spire.id], undefined, "the Isle's place landed on the home map");
  // The party stands at home; the drag names the Isle's map.
  const dragged = await call(routes.overworld.PATCH, "PATCH", { realmId: isle.id, anchor: { locationId: spire.id, x: 20, y: 20 } });
  assert.equal(dragged.status, 200);
  assert.deepEqual(dragged.body.atlas.map((move) => move.pinId), ["p_spire"]);
  assert.deepEqual(isleAnchor(), { x: 20, y: 20 });
  const status = await call(routes.region.GET, "GET", undefined, `?realm=${isle.id}`);
  assert.deepEqual(status.body.pins.map((pin) => [pin.pinId, pin.inStep]), [["p_spire", true]]);
});

await test("An editor's save cannot move a map to another realm's Region, and a delete and its undo keep the realm.", async () => {
  world.signIn(owner);
  const maps = getWorldDoc(campaignId).maps.map((atlas) => (atlas.id === "m_isle" ? { ...atlas, regionRealm: ember.id } : atlas.id === "m_world" ? { ...atlas, role: "region", regionRealm: ember.id } : atlas));
  await call(routes.world.PATCH, "PATCH", { maps });
  assert.equal(mapOf("m_isle").regionRealm, isle.id);
  assert.equal(mapOf("m_world").role, undefined);
  const doc = getWorldDoc(campaignId);
  const impact = deleteImpact(doc, { kind: "map", mapId: "m_isle" });
  assert.equal(impact.overRegion, true);
  assert.equal(impact.regionRealm, isle.id);
  assert.equal(impact.bound, 1);
  assert.equal(deleteImpact(doc, { kind: "map", mapId: "m_home" }).regionRealm, "");
  const gone = removeFromDoc(doc, { kind: "map", mapId: "m_isle" });
  const back = restoreIntoDoc(gone.doc, gone.removed);
  const restored = back.doc.maps.find((atlas) => atlas.id === "m_isle");
  assert.deepEqual([restored.role, restored.regionRealm], ["region", isle.id], "the home realm's map kept the Isle's map from coming back over the Isle");
});

await test("Taking a map off one realm's Region leaves the other realm's map and bindings standing.", async () => {
  world.signIn(owner);
  const unlinked = await call(routes.backdrop.DELETE, "DELETE", undefined, `?realm=${isle.id}&clear=1`);
  assert.equal(unlinked.body.map.id, "m_isle");
  assert.deepEqual(unlinked.body.released, [{ pinId: "p_spire", pin: "Saltspire" }]);
  assert.equal(getOverworld(campaignId, isle.id).backdropPath, "");
  assert.equal(getOverworld(campaignId).backdropPath, homeArt);
  assert.equal(mapOf("m_home").role, "region");
  assert.equal(pinOf("p_gull").regionLink, harbour.ref, "the home realm's binding went with the Isle's map");
  assert.equal(mapOf("m_isle").role, undefined);
});

await test("A party Atlas pin opens a realm's Region map only for a realm the table knows of: a hidden realm is never named nor its id sent.", async () => {
  world.signIn(owner);
  {
    const doc = getWorldDoc(campaignId);
    doc.pins.push({ id: "p_to_isle", mapId: "m_world", x: 0.7, y: 0.4, name: "Over the sea", ref: "", linkedMapId: "", notes: "", opensRealm: isle.id });
    doc.pins.push({ id: "p_to_home", mapId: "m_world", x: 0.2, y: 0.4, name: "Home", ref: "", linkedMapId: "", notes: "", opensRealm: "home" });
    doc.pins.push({ id: "p_to_fire", mapId: "m_world", x: 0.5, y: 0.9, name: "A burning gate", ref: "", linkedMapId: "", notes: "", opensRealm: ember.id });
    // Through the editor's own save, as the Atlas card writes it.
    await call(routes.world.PATCH, "PATCH", { pins: doc.pins });
  }
  assert.equal(pinOf("p_to_fire").opensRealm, ember.id, "the editor's save dropped the realm a pin opens");
  world.signIn(player);
  const seen = await call(routes.party.GET, "GET");
  const text = JSON.stringify(seen.body);
  assert.equal(text.includes(ember.id), false, "the player's Atlas carried a hidden realm's id");
  assert.equal(text.includes("Ember"), false, "the player's Atlas named a hidden realm");
  const pins = Object.fromEntries(seen.body.maps.find((atlas) => atlas.id === "m_world").pins.map((pin) => [pin.id, pin]));
  assert.deepEqual(pins.p_to_isle.opensRealm, { id: isle.id, name: "The Isle" });
  assert.deepEqual(pins.p_to_home.opensRealm, { id: "", name: "" });
  assert.equal(pins.p_to_fire.opensRealm, undefined);
  assert.deepEqual(Object.keys(pins.p_to_fire).sort(), ["id", "label", "opens", "x", "y"]);
  // The GM's view of the party's Atlas is the party's.
  world.signIn(owner);
  assert.equal(JSON.stringify((await call(routes.party.GET, "GET")).body).includes(ember.id), false);
  // Once the table learns of the plane, its door shows.
  updateRealm(campaignId, ember.id, { discovered: true });
  world.signIn(player);
  const later = (await call(routes.party.GET, "GET")).body.maps.find((atlas) => atlas.id === "m_world").pins.find((pin) => pin.id === "p_to_fire");
  assert.deepEqual(later.opensRealm, { id: ember.id, name: "The Ember Plane" });
  // A realm that is gone opens nothing.
  const pure = partyAtlas(getWorldDoc(campaignId), () => "", new Set(), new Map([["", ""]]));
  assert.equal(pure.maps.find((atlas) => atlas.id === "m_world").pins.find((pin) => pin.id === "p_to_isle").opensRealm, undefined);
  updateRealm(campaignId, ember.id, { discovered: false });
});

// Ten by ten cells over a 100 by 100 pixel map, land on the left half, and
// two burgs, as Azgaar's own suite draws them.
function azgaarFiles() {
  const features = [];
  for (let row = 0; row < 10; row += 1) {
    for (let column = 0; column < 10; column += 1) {
      const x = column * 10;
      const y = row * 10;
      features.push({ type: "Feature", geometry: { type: "Polygon", coordinates: [[[x, y], [x + 10, y], [x + 10, y + 10], [x, y + 10], [x, y]]] }, properties: { id: x * 100 + y, height: column < 5 ? 40 : 8, biome: column < 5 ? 6 : 0 } });
    }
  }
  const burgs = { type: "FeatureCollection", features: [
    { type: "Feature", geometry: { type: "Point", coordinates: [15, 15] }, properties: { id: 1, name: "Harrowgate", capital: 1, type: "Generic", population: 12 } },
    { type: "Feature", geometry: { type: "Point", coordinates: [35, 85] }, properties: { id: 2, name: "Gullhaven", capital: 0, type: "Naval", population: 4 } },
  ] };
  return [JSON.stringify({ type: "FeatureCollection", features }), JSON.stringify(burgs)];
}

await test("An Azgaar import into another realm replaces only that realm's map, its burgs lie in that realm, and a name already at home stays home.", async () => {
  world.signIn(owner);
  const home = getOverworld(campaignId);
  assert.equal((await call(routes.importMap.POST, "POST", { files: azgaarFiles(), realmId: "r_nowhere" })).status, 400);
  const imported = await call(routes.importMap.POST, "POST", { files: azgaarFiles(), width: 40, height: 20, realmId: isle.id });
  assert.equal(imported.status, 200, JSON.stringify(imported.body));
  assert.equal(imported.body.realm.id, isle.id);
  assert.equal(imported.body.summary.places, 1, "a home place of the same name was counted on the Isle");
  const after = getOverworld(campaignId);
  assert.equal(after.terrain, home.terrain, "the import into the Isle changed the home map");
  assert.deepEqual([after.width, after.height], [home.width, home.height]);
  assert.deepEqual(after.anchors, home.anchors);
  const isleMap = getOverworld(campaignId, isle.id);
  assert.deepEqual([isleMap.width, isleMap.height], [40, 20]);
  assert.equal(isleMap.terrain[0], "f");
  const harrow = getLocationByName(campaignId, "Harrowgate");
  assert.equal(harrow.realmId, isle.id, "the burg was made in the party's realm");
  assert.deepEqual(isleMap.anchors[harrow.id], { x: 6, y: 3 });
  assert.equal(getLocation(harbour.id).realmId, "", "the home place moved to the Isle");
  assert.equal(isleMap.anchors[harbour.id], undefined);
});

await test("A Watabou city dropped on another realm's map lands there, and the home map keeps its roads.", async () => {
  world.signIn(owner);
  const city = fs.readFileSync(new URL("./fixtures/watabou-city.geojson", import.meta.url), "utf8");
  const homePaths = getOverworld(campaignId).paths;
  const islePaths = getOverworld(campaignId, isle.id).paths.length;
  const dropped = await call(routes.importMap.POST, "POST", { files: [city], realmId: isle.id });
  assert.equal(dropped.status, 200, JSON.stringify(dropped.body));
  assert.ok(getOverworld(campaignId, isle.id).paths.length > islePaths, "the city's roads did not reach the Isle");
  assert.deepEqual(getOverworld(campaignId).paths, homePaths, "the city's roads landed on the home map");
  const made = getOverworld(campaignId, isle.id);
  for (const id of Object.keys(made.anchors)) assert.equal(getLocation(id).realmId, isle.id);
});

await test("Without a realm the imports and the preview work on the party's realm, as every older client asks.", async () => {
  world.signIn(owner);
  const isleSize = getOverworld(campaignId, isle.id);
  const preview = await call(routes.preview.POST, "POST", { seed: 7, realmId: isle.id });
  assert.deepEqual([preview.body.width, preview.body.height], [isleSize.width, isleSize.height]);
  assert.equal((await call(routes.preview.POST, "POST", { seed: 7, realmId: "r_nowhere" })).status, 400);
  const homeSize = getOverworld(campaignId);
  const plain = await call(routes.preview.POST, "POST", { seed: 7 });
  assert.deepEqual([plain.body.width, plain.body.height], [homeSize.width, homeSize.height]);
  const before = getOverworld(campaignId, isle.id).terrain;
  const imported = await call(routes.importMap.POST, "POST", { files: azgaarFiles().slice(0, 1), width: 30, height: 20 });
  assert.equal(imported.status, 200);
  assert.equal(imported.body.realm.id, "", "an import with no realm left the party's realm");
  assert.equal(getOverworld(campaignId, isle.id).terrain, before, "an import with no realm changed another realm's map");
});

finish();
