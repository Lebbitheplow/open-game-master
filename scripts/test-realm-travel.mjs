// Several realms in one campaign (issue 1352): each land keeps its own region
// map, and crossing between them follows the SRD and cannot be skipped. A
// place in another realm is refused to a plain move_party; a voyage charts
// its miles once, charges passage, runs its days and lands the party only
// when the miles are gone; nothing sails to another plane.
import assert from "node:assert/strict";
import { register } from "node:module";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const { test, finish } = suite("test-realm-travel");

const logic = await import("../src/lib/realms/realm-logic.ts");
const realms = await import("../src/lib/db/realms.ts");
const { getCurrentLocation, getLocationByName, insertKnownLocation, setLocationParent } = await import("../src/lib/db/locations.ts");
const { getOverworld, overworldView } = await import("../src/lib/db/overworld.ts");
const { getClock } = await import("../src/lib/db/clock.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const turns = await import("../src/lib/db/dm-turns.ts");

// A table at a harbour town with two heroes of means, the world simulation
// off so no roll on the road cuts a voyage short.
async function table() {
  const world = await openWorld({ gameSettings: { worldSimulation: false } });
  const heroes = [world.addHero({ name: "Ada" }), world.addHero({ name: "Brann" })];
  for (const hero of heroes) {
    world.patch(hero.id, { gold: 100, copper: 0 });
  }
  const asAi = (name, args) => {
    const turn = turns.createDmTurn(world.campaignId, [], "ai");
    return invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args });
  };
  const moved = await asAi("move_party", { name: "Gullhaven", visionClear: false });
  assert.equal(moved.ok, true, moved.error);
  return { world, heroes, asAi, here: () => getCurrentLocation(world.campaignId) };
}

await test("the realm rules: ships and roads join lands of one world, a circle stays on its plane, a portal goes anywhere, and routes have floors", () => {
  const tree = [
    { id: "", kind: "realm", parentId: "" },
    { id: "isle", kind: "island", parentId: "" },
    { id: "fire", kind: "plane", parentId: "" },
    { id: "other", kind: "world", parentId: "" },
    { id: "other-coast", kind: "continent", parentId: "other" },
  ];
  assert.equal(logic.planeOf(tree, "isle"), "material");
  assert.equal(logic.planeOf(tree, "fire"), "fire");
  assert.equal(logic.worldOf(tree, "isle"), "", "a land under no world shares the home world");
  assert.equal(logic.worldOf(tree, "other-coast"), "other");
  assert.equal(logic.crossingRefusal(tree, "sea", "", "isle"), null);
  assert.match(logic.crossingRefusal(tree, "sea", "", "fire"), /another plane/);
  assert.match(logic.crossingRefusal(tree, "road", "", "other-coast"), /two worlds/);
  assert.equal(logic.crossingRefusal(tree, "portal", "", "fire"), null);
  assert.match(logic.crossingRefusal(tree, "circle", "", "fire"), /same plane/);
  assert.equal(logic.crossingRefusal(tree, "circle", "", "other-coast"), null, "another world is still the Material Plane");
  assert.equal(logic.crossingFloorMiles("sea", "continent"), 300);
  assert.equal(logic.crossingFloorMiles("sea", "island"), 20);
  assert.equal(logic.crossingFloorMiles("portal", "plane"), 0);
  // SRD 5.1: a sailing ship makes 2 mph and sails through the night.
  assert.deepEqual(logic.voyageDay("sailing ship", 8), { hours: 24, miles: 48 });
  assert.deepEqual(logic.voyageDay("rowboat", 8), { hours: 8, miles: 12 });
  assert.equal(logic.voyageDays(100, "sailing ship", 8), 3);
  // Ship's passage, per mile: 1 sp.
  assert.equal(logic.passageCopper("sea", 100), 1000);
  assert.equal(logic.passageCopper("road", 100), 0);
});

await test("each realm keeps its own region map: a place across the sea is no dot on the home map, and the home map is the one every campaign already had", async () => {
  const { world } = await table();
  const isle = realms.createRealm(world.campaignId, { name: "Isle of Vey", kind: "island" });
  const port = insertKnownLocation({ campaignId: world.campaignId, name: "Port Vey", realmId: isle.id });
  const home = getOverworld(world.campaignId);
  const away = getOverworld(world.campaignId, isle.id);
  assert.equal(home.realmId, "");
  assert.equal(away.realmId, isle.id);
  assert.ok(!home.anchors[port.id], "the island's port was drawn on the home map");
  assert.ok(away.anchors[port.id], "the island's port has no dot on its own map");
  assert.ok(home.anchors[getLocationByName(world.campaignId, "Gullhaven").id], "the harbour lost its dot");
  assert.equal(realms.hasRealms(world.campaignId), true);
  // A room cannot sit in a town across the sea.
  const refused = setLocationParent(world.campaignId, port.id, "Gullhaven");
  assert.match(refused.error, /another realm/);
});

await test("a player does not hear of a realm the table has not found; the GM sees all of them", async () => {
  const { world } = await table();
  realms.createRealm(world.campaignId, { name: "The Ashen Reach", kind: "continent" });
  const gm = overworldView(world.campaignId, true);
  const player = overworldView(world.campaignId, false);
  assert.ok(gm.realms.some((realm) => realm.name === "The Ashen Reach"));
  assert.equal(player.realms.some((realm) => realm.name === "The Ashen Reach"), false, "an undiscovered realm reached a player's map");
  assert.equal(player.map.notes, undefined);
});

await test("the AI cannot step into another realm: move_party there is refused and nothing moves; the GM at the console may move the party anywhere", async () => {
  const { world, asAi, here } = await table();
  const isle = realms.createRealm(world.campaignId, { name: "Isle of Vey", kind: "island" });
  insertKnownLocation({ campaignId: world.campaignId, name: "Port Vey", realmId: isle.id });
  const refused = await asAi("move_party", { name: "Port Vey", visionClear: false });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /lies in Isle of Vey/);
  assert.equal(here().name, "Gullhaven", "the refused move moved the party");
  const byHand = await world.invoke("move_party", { name: "Port Vey", visionClear: false });
  assert.equal(byHand.ok, true, byHand.error);
  assert.equal(here().realmId, isle.id);
});

await test("a voyage charts its route once, charges passage, runs its days and stops short when the days run out; the party is not there until the miles are gone", async () => {
  const { world, heroes, asAi, here } = await table();
  const before = getClock(world.campaignId).instant;
  const first = await asAi("travel", { to: "Port Vey", realm: "Isle of Vey", by: "sea", days: 1 });
  assert.equal(first.ok, true, first.error);
  const isle = realms.getRealmByName(world.campaignId, "Isle of Vey");
  assert.ok(isle, "the new realm was not made");
  const [route] = realms.listCrossings(world.campaignId);
  // A realm of no particular kind is at least 100 miles over the sea.
  assert.equal(route.miles, 100);
  assert.equal(here().name, "Gullhaven", "one day of a three-day voyage landed the party");
  assert.ok(getClock(world.campaignId).instant > before, "the voyage moved no clock");
  assert.equal(getClock(world.campaignId).journey.milesLeft, 52);
  // 1 sp a mile for 100 miles, from each traveller.
  for (const hero of heroes) {
    assert.equal(world.sheet(hero.id).gold, 90, `${hero.name} paid no passage`);
  }
  // Waiting out the sea is not crossing it.
  const waited = await asAi("pass_time", { amount: 3, unit: "days" });
  assert.equal(waited.ok, false);
  assert.match(waited.error, /crossing to Port Vey/);
  // Nor is naming the far shore.
  const skipped = await asAi("move_party", { name: "Port Vey", visionClear: false });
  assert.equal(skipped.ok, false);
  assert.equal(here().name, "Gullhaven");
  // The rest of the voyage, with no fare charged twice.
  const rest = await asAi("travel", { to: "Port Vey" });
  assert.equal(rest.ok, true, rest.error);
  assert.equal(here().name, "Port Vey", "the finished crossing did not land the party");
  assert.equal(here().realmId, isle.id);
  assert.equal(getClock(world.campaignId).journey, undefined);
  assert.equal(getClock(world.campaignId).arrival, undefined, "the arrival was not spent");
  assert.equal(realms.getRealm(world.campaignId, isle.id).discovered, true, "the table did not learn of the realm it reached");
  assert.equal(realms.listCrossings(world.campaignId)[0].known, true);
  for (const hero of heroes) {
    assert.equal(world.sheet(hero.id).gold, 90, `${hero.name} paid twice`);
  }
});

await test("the way back costs what the way out did: the route's miles are fixed, whatever the story says the second time", async () => {
  const { world, asAi, here } = await table();
  const out = await asAi("travel", { to: "Port Vey", realm: "Isle of Vey", by: "sea", miles: 150 });
  assert.equal(out.ok, true, out.error);
  assert.equal(here().name, "Port Vey");
  const back = await asAi("travel", { to: "Gullhaven", by: "sea", miles: 20 });
  assert.equal(back.ok, true, back.error);
  assert.equal(realms.listCrossings(world.campaignId).length, 1, "the return charted a second route");
  assert.equal(realms.listCrossings(world.campaignId)[0].miles, 150);
  assert.equal(here().name, "Gullhaven");
});

await test("no ship sails to another plane, and a crossing nobody can pay for is refused before anything moves", async () => {
  const { world, heroes, asAi, here } = await table();
  realms.createRealm(world.campaignId, { name: "Plane of Fire", kind: "plane" });
  const sailed = await asAi("travel", { to: "The Brass Gate", realm: "Plane of Fire", by: "sea" });
  assert.equal(sailed.ok, false);
  assert.match(sailed.error, /another plane/);
  world.patch(heroes[1].id, { gold: 1, copper: 0 });
  const broke = await asAi("travel", { to: "Port Vey", realm: "Isle of Vey", by: "sea" });
  assert.equal(broke.ok, false);
  assert.match(broke.error, /Brann cannot pay/);
  assert.equal(world.sheet(heroes[0].id).gold, 100, "a refused passage charged Ada");
  assert.equal(getClock(world.campaignId).journey, undefined);
  assert.equal(here().name, "Gullhaven");
});

await test("a portal the GM charted is a step: it asks what it asks, and takes no days", async () => {
  const { world, heroes, asAi, here } = await table();
  const glade = realms.createRealm(world.campaignId, { name: "The Feywild", kind: "plane" });
  realms.createCrossing(world.campaignId, { kind: "portal", fromRealm: "", toRealm: glade.id, fromPlace: "Gullhaven", toPlace: "The Thorn Arch", requirement: "silver key" });
  const before = getClock(world.campaignId).instant;
  const locked = await asAi("travel", { to: "The Thorn Arch", by: "portal" });
  assert.equal(locked.ok, false);
  assert.match(locked.error, /silver key/);
  world.patch(heroes[0].id, { equipment: [...world.sheet(heroes[0].id).equipment, { name: "Silver key", qty: 1 }] });
  const stepped = await asAi("travel", { to: "The Thorn Arch", by: "portal" });
  assert.equal(stepped.ok, true, stepped.error);
  assert.equal(here().name, "The Thorn Arch");
  assert.equal(here().realmId, glade.id);
  assert.equal(getClock(world.campaignId).instant, before, "a portal took time");
});

await test("a portal that asks for a key opens to a key and never to a word that holds one, and of two portals to one realm the party steps through the one it named", async () => {
  const { world, heroes, asAi, here } = await table();
  const glade = realms.createRealm(world.campaignId, { name: "The Feywild", kind: "plane" });
  realms.createCrossing(world.campaignId, { kind: "portal", fromRealm: "", toRealm: glade.id, fromPlace: "Gullhaven", toPlace: "The Thorn Arch", requirement: "key" });
  realms.createCrossing(world.campaignId, { kind: "portal", fromRealm: "", toRealm: glade.id, fromPlace: "Gullhaven", toPlace: "The Moon Pool" });
  world.patch(heroes[0].id, { equipment: [...world.sheet(heroes[0].id).equipment, { name: "Monkey wrench", qty: 1 }] });
  const locked = await asAi("travel", { to: "The Thorn Arch", by: "portal" });
  assert.equal(locked.ok, false, "a monkey wrench opened a portal that asks for a key");
  assert.match(locked.error, /asks for key/);
  assert.equal(here().name, "Gullhaven");
  // The Moon Pool asks nothing: the step lands there, not at the first
  // portal charted to the same realm.
  const pool = await asAi("travel", { to: "The Moon Pool", by: "portal" });
  assert.equal(pool.ok, true, pool.error);
  assert.equal(here().name, "The Moon Pool", "the party stepped through another portal than the one it named");
  assert.equal(here().realmId, glade.id);
});

await test("a ship of the party's own is the SRD vessel its line stands for: no fare is charged aboard her", async () => {
  const { world, heroes, asAi } = await table();
  world.patch(heroes[0].id, { equipment: [...world.sheet(heroes[0].id).equipment, { name: "Barque", srdName: "Rowboat", qty: 1 }] });
  const out = await asAi("travel", { to: "Port Vey", realm: "Isle of Vey", by: "sea", aboard: "rowboat", days: 1 });
  assert.equal(out.ok, true, out.error);
  for (const hero of heroes) {
    assert.equal(world.sheet(hero.id).gold, 100, `${hero.name} paid passage aboard the party's own boat`);
  }
});

// The call a live table's 20B model made (2026-12-13): `to` the land itself,
// no `realm`, aboard a ship it did not own. Before, the three days passed as
// a walk at home: no route, no fare, no landing.
await test("setting sail for a land the call names only in `to` is a crossing to a realm of that name, fare and all; walking to an unknown place stays a journey here", async () => {
  const { world, heroes, asAi, here } = await table();
  const sailed = await asAi("travel", { to: "Isle of Vey", aboard: "longship", days: 3, reason: "Cross the Grey Sea" });
  assert.equal(sailed.ok, true, sailed.error);
  const isle = realms.getRealmByName(world.campaignId, "Isle of Vey");
  assert.ok(isle, "no realm was made for the land the call named");
  assert.equal(here().realmId, isle.id, "the party did not land in the new realm");
  assert.equal(here().name, "Isle of Vey");
  const [route] = realms.listCrossings(world.campaignId);
  assert.ok(route.miles >= 100, `a route of ${route.miles} miles is under the floor`);
  for (const hero of heroes) {
    assert.ok(world.sheet(hero.id).gold < 100, `${hero.name} sailed a hired ship for nothing`);
  }
  const walked = await asAi("travel", { to: "The Old Mill", hours: 2 });
  assert.equal(walked.ok, true, walked.error);
  assert.equal(realms.getRealmByName(world.campaignId, "The Old Mill"), null, "a walk made a realm");
  assert.equal(realms.listCrossings(world.campaignId).length, 1);
});

// The live table's second slip (2026-12-13): the GM had made the Isle a
// realm with Port Vey on it, and the 20B model landed with move_party
// "Isle of Vey" partOf "Isle of Vey", a new place, made at home for free.
await test("a new place named after another realm, or filed under a place or realm across the water, is a step into that realm and refused without a crossing; travel to the realm's name lands at its port", async () => {
  const { world, asAi, here } = await table();
  const isle = realms.createRealm(world.campaignId, { name: "Isle of Vey", kind: "island", discovered: true });
  insertKnownLocation({ campaignId: world.campaignId, name: "Port Vey", realmId: isle.id });
  realms.createCrossing(world.campaignId, { kind: "sea", fromRealm: "", toRealm: isle.id, fromPlace: "Gullhaven", toPlace: "Port Vey", miles: 40, known: true });
  for (const call of [{ name: "Isle of Vey", partOf: "Isle of Vey" }, { name: "The Lighthouse Steps", partOf: "Port Vey" }, { name: "Vey Harbour", partOf: "Isle of Vey" }]) {
    const stepped = await asAi("move_party", { ...call, visionClear: false });
    assert.equal(stepped.ok, false, `${call.name} crossed the sea for free`);
    assert.equal(here().name, "Gullhaven");
  }
  assert.equal(getLocationByName(world.campaignId, "Isle of Vey"), null, "a refused step still made a place at home");
  const sailed = await asAi("travel", { to: "Isle of Vey" });
  assert.equal(sailed.ok, true, sailed.error);
  assert.equal(here().name, "Port Vey");
  assert.equal(here().realmId, isle.id);
  // Ashore, a new place of the isle is an ordinary step there.
  const walked = await asAi("move_party", { name: "The Lighthouse Steps", partOf: "Port Vey", visionClear: false });
  assert.equal(walked.ok, true, walked.error);
  assert.equal(here().realmId, isle.id);
});

await test("a leg of no hours is refused as a mistake rather than answered as time on the road", async () => {
  const { asAi } = await table();
  const nothing = await asAi("travel", { hours: 0 });
  assert.equal(nothing.ok, false);
});

await finish();
