// One workshop per land (issue 1352). A campaign could already draw from
// several workshops, but each one's region map replaced the last. Now the
// first map a campaign gets is its home, and a second workshop's map lands
// beside it as a new realm named after that workshop, with the workshop's
// places, lore and factions filed in it and its other lands, their maps and
// the crossings between them brought along. Importing the same workshop
// again redraws its own land and makes no second one.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-realm-imports");
const world = await openWorld();
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { insertKnownLocation, listLocations } = await import("../src/lib/db/locations.ts");
const { insertLoreEntry } = await import("../src/lib/db/lore.ts");
const { insertFaction } = await import("../src/lib/db/factions.ts");
const { createCrossing, createRealm, listCrossings, listRealms } = await import("../src/lib/db/realms.ts");
const { getOverworld, paintOverworldKingdoms, setOverworldKingdom } = await import("../src/lib/db/overworld.ts");
const { planContentImport, runContentImport } = await import("../src/lib/db/content-import.ts");
const { drawsFrom } = await import("../src/lib/db/campaign-workshops.ts");

const db = getDatabase();
const owner = world.owner.id;
const ALL = ["locations", "lore", "factions", "overworld"];

// Workshop A: the home continent.
const shopA = createWorkshop(owner, { title: "The Green March" }).id;
insertKnownLocation({ campaignId: shopA, name: "Harrowgate", realmId: "" });
const mapA = getOverworld(shopA);

// Workshop B: a second land with a plane of its own beyond a portal.
const shopB = createWorkshop(owner, { title: "The Salt Coast" }).id;
const saltreach = insertKnownLocation({ campaignId: shopB, name: "Saltreach", realmId: "" });
const deep = createRealm(shopB, { name: "The Glass Deep", kind: "plane", discovered: false });
insertKnownLocation({ campaignId: shopB, name: "The Mirror Gate", realmId: deep.id });
const mapB = getOverworld(shopB);
getOverworld(shopB, deep.id);
// A kingdom on each land of B (issue 1590); A has none.
for (const [name, realmId] of [["The Salt Crown", ""], ["The Mirror Court", deep.id]]) {
  setOverworldKingdom(shopB, { name }, realmId);
  paintOverworldKingdoms(shopB, { strokes: [{ x: 5, y: 5, kingdom: "A", radius: 2 }], sea: true }, realmId);
}
createCrossing(shopB, { kind: "portal", fromRealm: "", toRealm: deep.id, fromPlace: "Saltreach", toPlace: "The Mirror Gate", requirement: "a shard of the glass" });
insertLoreEntry({ campaignId: shopB, category: "history", title: "The tide war", body: "Everyone on the coast remembers it.", tags: [] });
const deepLore = insertLoreEntry({ campaignId: shopB, category: "magic", title: "Reflections", body: "In the Deep, a reflection walks on its own.", tags: [] });
db.prepare(`UPDATE lore_entries SET realm_id = ? WHERE id = ?`).run(deep.id, deepLore.id);
const wardens = insertFaction(shopB, { name: "Mirror Wardens", blurb: "They keep the gate." });
db.prepare(`UPDATE factions SET realm_ids_json = ? WHERE id = ?`).run(JSON.stringify([deep.id]), wardens.id);

const table = createCampaign(owner, { title: "Across the water", description: "", theme: "", maxPlayers: 4, startingLevel: 3, difficulty: "normal" }).id;
const run = (sourceId) => runContentImport({ sourceId, campaignId: table, selection: ALL, houseRulesMode: "replace" });

await test("The first workshop's map becomes the campaign's own home map.", () => {
  const plan = planContentImport(shopA, table, ALL);
  assert.ok(!plan.notes.some((note) => /new realm/.test(note.message)), "a first map is no new realm");
  const result = run(shopA);
  assert.ok(!("error" in result), result.error);
  assert.equal(getOverworld(table).terrain, mapA.terrain);
  assert.equal(listRealms(table).length, 1, "no realm beside home");
  assert.equal(listLocations(table).find((place) => place.name === "Harrowgate")?.realmId, "");
});

await test("The second workshop's map is planned beside it as a new realm, in plain words.", () => {
  const plan = planContentImport(shopB, table, ALL);
  assert.deepEqual(plan.warnings.filter((warning) => warning.kind === "overworld"), [], "nothing is lost, so nothing is warned");
  const notes = plan.notes.filter((note) => note.kind === "overworld").map((note) => note.message);
  assert.ok(notes.some((note) => /already has a region map, and it stays/.test(note) && /new realm, The Salt Coast/.test(note)), notes.join(" | "));
  assert.ok(notes.some((note) => /1 more land comes with it/.test(note)), notes.join(" | "));
});

let coast;
await test("Imported, it lands beside the first: the home map is untouched and the coast is a realm of its own.", () => {
  const result = run(shopB);
  assert.ok(!("error" in result), result.error);
  assert.equal(getOverworld(table).terrain, mapA.terrain, "the first land's map was replaced");
  const realms = listRealms(table);
  coast = realms.find((realm) => realm.name === "The Salt Coast");
  assert.ok(coast, "the coast is a realm named after its workshop");
  assert.equal(coast.discovered, false, "the party has not heard of it yet");
  const coastMap = getOverworld(table, coast.id);
  assert.equal(coastMap.realmId, coast.id);
  assert.equal(coastMap.terrain, mapB.terrain, "the coast keeps its own map");
  const places = listLocations(table);
  const reach = places.find((place) => place.name === "Saltreach");
  assert.equal(reach?.realmId, coast.id, "the coast's port lies on the coast");
  assert.deepEqual(coastMap.anchors[reach.id], mapB.anchors[saltreach.id], "the port stands where the author put it");
  assert.equal(places.find((place) => place.name === "Harrowgate")?.realmId, "", "the first land's town stays home");
  const deepHere = realms.find((realm) => realm.name === "The Glass Deep");
  assert.equal(deepHere?.id, deep.id, "the plane keeps its id");
  assert.equal(deepHere?.kind, "plane");
  assert.equal(places.find((place) => place.name === "The Mirror Gate")?.realmId, deep.id);
  assert.ok(getOverworld(table, deep.id).terrain, "the plane's map came too");
  assert.deepEqual(coastMap.kingdoms, getOverworld(shopB).kingdoms, "the coast keeps its kingdoms");
  assert.equal(getOverworld(table, deep.id).kingdoms.list[0]?.name, "The Mirror Court");
  assert.equal(getOverworld(table).kingdoms.grid, "", "the first land gained no kingdom");
  const ways = listCrossings(table);
  assert.equal(ways.length, 1);
  assert.deepEqual([ways[0].kind, ways[0].fromRealm, ways[0].toRealm, ways[0].requirement], ["portal", coast.id, deep.id, "a shard of the glass"]);
  const lore = db.prepare(`SELECT title, realm_id FROM lore_entries WHERE campaign_id = ?`).all(table);
  assert.equal(lore.find((entry) => entry.title === "The tide war")?.realm_id, "", "world-wide lore stays world-wide");
  assert.equal(lore.find((entry) => entry.title === "Reflections")?.realm_id, deep.id);
  assert.deepEqual(JSON.parse(db.prepare(`SELECT realm_ids_json FROM factions WHERE campaign_id = ? AND name = 'Mirror Wardens'`).get(table).realm_ids_json), [deep.id]);
  assert.ok(drawsFrom(table, shopA) && drawsFrom(table, shopB), "the table draws on both workshops");
});

await test("Importing the same workshop again redraws its own land and makes no second one.", () => {
  const plan = planContentImport(shopB, table, ALL);
  assert.ok(plan.notes.some((note) => /came in from here before/.test(note.message) && /redraws The Salt Coast/.test(note.message)));
  run(shopB);
  assert.equal(listRealms(table).filter((realm) => realm.name.startsWith("The Salt Coast")).length, 1);
  assert.equal(listRealms(table).length, 3, "home, the coast and the plane");
  assert.equal(listCrossings(table).length, 1, "the crossing is kept, not doubled");
  const planA = planContentImport(shopA, table, ALL);
  assert.ok(planA.notes.some((note) => /came in from here before/.test(note.message)), "the home workshop is known as the home's source");
  run(shopA);
  assert.equal(listRealms(table).length, 3, "the home workshop made no realm of its own home");
  assert.equal(getOverworld(table).terrain, mapA.terrain);
});

finish();
