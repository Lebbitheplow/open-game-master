// A place moved to another realm (issue 1536). A workshop had no way to do
// it: the only picker sat in the play table's area list. The move takes the
// place's parts along, leaves the bigger place it was part of, gives it a dot
// on the map it lands on and takes its dot off the map it left, and stops
// the ways between realms naming it; an Undo puts all of that back. At a
// table the party goes with the place it stands in, and the realm becomes
// one the players know. Only whoever steers the story may move a place or
// read what a move would take: a player gets 403 from both routes, and a
// place hidden from the players is never announced to them.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-place-realm-move");
const { planPlaceMove, placeMoveRefusal, shortNameList } = await import("../src/lib/realms/place-move-logic.ts");
const { movePlaceToRealm } = await import("../src/lib/db/place-realm.ts");
const { createCrossing, createRealm, getCrossing, getRealm, partyRealm } = await import("../src/lib/db/realms.ts");
const { getLocation, insertKnownLocation, setLocationHidden, setLocationParent, upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { getOverworld, setOverworldAnchor } = await import("../src/lib/db/overworld.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { worldEntities } = await import("../src/lib/db/world-forge.ts");
const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");

// ---- the rules, with no database ----

const places = [
  { id: "town", name: "Hollowmere", parentName: "", realmId: "" },
  { id: "hall", name: "Hollowmere Hall", parentName: "Hollowmere", realmId: "" },
  { id: "vault", name: "The Hall Vault", parentName: "Hollowmere Hall", realmId: "", isCurrent: true },
  { id: "mill", name: "Millbrook", parentName: "", realmId: "" },
  { id: "port", name: "Cinder Harbour", parentName: "", realmId: "r_ash" },
];
const crossings = [
  { id: "c_ship", fromRealm: "", toRealm: "r_ash", fromPlace: "Hollowmere", toPlace: "Cinder Harbour" },
  { id: "c_gate", fromRealm: "r_ash", toRealm: "", fromPlace: "Cinder Harbour", toPlace: "hollowmere  hall" },
  { id: "c_road", fromRealm: "", toRealm: "r_ash", fromPlace: "Millbrook", toPlace: "" },
];

await test("A place takes every part below it, nearest first, and leaves the place it was part of.", () => {
  const town = planPlaceMove(places, crossings, "town");
  assert.deepEqual(town.ids, ["town", "hall", "vault"]);
  assert.deepEqual(town.parts, ["Hollowmere Hall", "The Hall Vault"]);
  assert.equal(town.partOf, "");
  const hall = planPlaceMove(places, crossings, "hall");
  assert.deepEqual(hall.ids, ["hall", "vault"]);
  assert.equal(hall.partOf, "Hollowmere", "a part moved alone leaves its place");
  assert.equal(planPlaceMove(places, crossings, "nowhere"), null);
});

await test("The ways that name a moving place at the end it leaves are found by whole name, folded; the far end and other places are not.", () => {
  const town = planPlaceMove(places, crossings, "town");
  assert.deepEqual(town.ways, [
    { id: "c_ship", end: "from", place: "Hollowmere" },
    { id: "c_gate", end: "to", place: "hollowmere  hall" },
  ]);
  assert.deepEqual(planPlaceMove(places, crossings, "port").ways, [
    { id: "c_ship", end: "to", place: "Cinder Harbour" },
    { id: "c_gate", end: "from", place: "Cinder Harbour" },
  ]);
  assert.deepEqual(planPlaceMove(places, crossings, "vault").ways, []);
});

await test("The plan names the place the party stands in, wherever below the moved place it is.", () => {
  assert.deepEqual(planPlaceMove(places, crossings, "town").standing, { id: "vault", name: "The Hall Vault" });
  assert.deepEqual(planPlaceMove(places, crossings, "vault").standing, { id: "vault", name: "The Hall Vault" });
  assert.equal(planPlaceMove(places, crossings, "mill").standing, null);
});

await test("A place or a realm the campaign does not have is refused in plain words.", () => {
  assert.match(placeMoveRefusal(null, { realmKnown: true }), /place is not in this campaign/);
  assert.match(placeMoveRefusal(planPlaceMove(places, crossings, "mill"), { realmKnown: false }), /realm is not in this campaign/);
  assert.equal(placeMoveRefusal(planPlaceMove(places, crossings, "mill"), { realmKnown: true }), null);
});

await test("A long list of parts is cut to a line: the first few, then how many more.", () => {
  assert.deepEqual(shortNameList(["a", "b"]), { shown: ["a", "b"], more: 0 });
  assert.deepEqual(shortNameList(["a", "b", "c", "d"]), { shown: ["a", "b", "c", "d"], more: 0 });
  assert.deepEqual(shortNameList(["a", "b", "c", "d", "e", "f"]), { shown: ["a", "b", "c"], more: 3 });
});

// ---- a workshop: two realms, a town with a hall and a vault ----

const world = await openWorld();
const { owner } = world;
const workshop = createWorkshop(owner.id, { title: "Two lands" });
const shop = workshop.id;
const ash = createRealm(shop, { name: "The Ashlands", kind: "continent" });
const town = insertKnownLocation({ campaignId: shop, name: "Hollowmere", realmId: "" });
const hall = insertKnownLocation({ campaignId: shop, name: "Hollowmere Hall", realmId: "" });
const vault = insertKnownLocation({ campaignId: shop, name: "The Hall Vault", realmId: "" });
const mill = insertKnownLocation({ campaignId: shop, name: "Millbrook", realmId: "" });
const port = insertKnownLocation({ campaignId: shop, name: "Cinder Harbour", realmId: ash.id });
setLocationParent(shop, hall.id, "Hollowmere");
setLocationParent(shop, vault.id, "Hollowmere Hall");
const ship = createCrossing(shop, { kind: "sea", fromRealm: "", toRealm: ash.id, fromPlace: "Hollowmere", toPlace: "Cinder Harbour", miles: 300 });
getOverworld(shop, "");
getOverworld(shop, ash.id);
setOverworldAnchor(shop, town.id, { x: 7, y: 9 }, "");
const realmOf = (id) => getLocation(id).realmId;

let townMove = null;
await test("A town moves with its hall and its vault, which stay filed as they were.", () => {
  townMove = movePlaceToRealm(shop, town.id, ash.id);
  assert.equal(townMove.moved, 3);
  assert.deepEqual(townMove.ids, [town.id, hall.id, vault.id]);
  assert.deepEqual([town.id, hall.id, vault.id].map(realmOf), [ash.id, ash.id, ash.id]);
  assert.equal(getLocation(hall.id).parentName, "Hollowmere");
  assert.equal(getLocation(vault.id).parentName, "Hollowmere Hall");
  assert.equal(realmOf(mill.id), "", "a place beside it stays");
  assert.equal(townMove.carriedParty, false, "a workshop has no party");
});

await test("It lands on the new realm's map like a newly added place and leaves the old map; its parts share its dot.", () => {
  const there = getOverworld(shop, ash.id);
  assert.ok(there.anchors[town.id], "no dot on the map it moved to");
  assert.equal(there.anchors[hall.id], undefined, "a part got a dot of its own");
  const home = getOverworld(shop, "");
  assert.equal(home.anchors[town.id], undefined, "its dot stayed on the map it left");
  assert.deepEqual(townMove.anchor, { x: 7, y: 9 }, "where it stood is remembered for the Undo");
});

await test("The ship that sailed from it keeps its two realms and stops naming it.", () => {
  const now = getCrossing(shop, ship.id);
  assert.equal(now.fromRealm, "");
  assert.equal(now.toRealm, ash.id);
  assert.equal(now.fromPlace, "");
  assert.equal(now.toPlace, "Cinder Harbour");
  assert.deepEqual(townMove.ways, [{ id: ship.id, end: "from", place: "Hollowmere" }]);
});

await test("Its WorldForge entry says which realm it lies in; a faction's says nothing.", () => {
  const entities = worldEntities(shop);
  assert.equal(entities.find((entity) => entity.id === town.id).realmId, ash.id);
  assert.equal(entities.find((entity) => entity.id === mill.id).realmId, "");
  assert.equal(SERVER_FEATURES.placeRealmMove, true);
});

await test("Undo puts it back where it stood: its realm, its dot, and the ship's name for it.", () => {
  const back = movePlaceToRealm(shop, town.id, townMove.from, { putBack: { anchor: townMove.anchor, ways: townMove.ways } });
  assert.equal(back.moved, 3);
  assert.deepEqual([town.id, hall.id, vault.id].map(realmOf), ["", "", ""]);
  assert.deepEqual(getOverworld(shop, "").anchors[town.id], { x: 7, y: 9 });
  assert.equal(getCrossing(shop, ship.id).fromPlace, "Hollowmere");
  assert.equal(getOverworld(shop, ash.id).anchors[town.id], undefined);
});

await test("A part moved alone leaves its place, takes its own parts, and Undo files it back.", () => {
  const moved = movePlaceToRealm(shop, hall.id, ash.id);
  assert.equal(moved.moved, 2);
  assert.equal(moved.partOf, "Hollowmere");
  assert.equal(getLocation(hall.id).parentName, "", "a hall cannot stay part of a town across the sea");
  assert.equal(getLocation(vault.id).parentName, "Hollowmere Hall");
  assert.deepEqual([town.id, hall.id, vault.id].map(realmOf), ["", ash.id, ash.id]);
  assert.ok(getOverworld(shop, ash.id).anchors[hall.id], "now a place of its own, it has a dot");
  const back = movePlaceToRealm(shop, hall.id, moved.from, { putBack: { partOf: moved.partOf } });
  assert.equal(back.moved, 2);
  assert.equal(getLocation(hall.id).parentName, "Hollowmere");
  assert.deepEqual([hall.id, vault.id].map(realmOf), ["", ""]);
});

await test("Moving a place to the realm it is already in changes nothing, and an Undo cannot name a way that was taken since.", () => {
  const same = movePlaceToRealm(shop, mill.id, "");
  assert.equal(same.moved, 0);
  assert.equal(realmOf(mill.id), "");
  // The ship was given another port while the town was away: Undo leaves it.
  const moved = movePlaceToRealm(shop, town.id, ash.id);
  getDatabase().prepare(`UPDATE crossings SET from_place = 'Millbrook' WHERE id = ?`).run(ship.id);
  movePlaceToRealm(shop, town.id, "", { putBack: { ways: moved.ways } });
  assert.equal(getCrossing(shop, ship.id).fromPlace, "Millbrook");
  getDatabase().prepare(`UPDATE crossings SET from_place = 'Hollowmere' WHERE id = ?`).run(ship.id);
});

await test("A place or a realm of another campaign is refused.", () => {
  assert.match(movePlaceToRealm(shop, "no-such-place", ash.id).error, /place is not in this campaign/);
  assert.match(movePlaceToRealm(shop, mill.id, "r_nowhere").error, /realm is not in this campaign/);
  assert.match(movePlaceToRealm(world.campaignId, mill.id, "").error, /place is not in this campaign/);
  assert.equal(realmOf(port.id), ash.id);
});

// ---- a play table: the party goes with its place, and only the GM moves ----

const table = world.campaignId;
const player = world.addUser("player");
world.addHero();
world.addHero({ user: player });
const deep = createRealm(table, { name: "The Glass Deep", kind: "plane" });
upsertCurrentLocation({ campaignId: table, name: "Saltmarsh Quay", layoutDescription: "Tarred piers.", realmId: "" });
const quay = getLocation(getDatabase().prepare(`SELECT id FROM locations WHERE campaign_id = ? AND name = 'Saltmarsh Quay'`).get(table).id);
const grotto = insertKnownLocation({ campaignId: table, name: "The Smugglers' Grotto", realmId: "" });
setLocationHidden(table, grotto.id, true);

const routes = {
  realm: await world.route("campaigns/[campaignId]/realms/[realmId]"),
  review: await world.route("campaigns/[campaignId]/realms/place-move"),
};
const patch = (realmId, body) =>
  routes.realm.PATCH(
    new Request(`http://local/api/campaigns/${table}/realms/${realmId || "home"}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ campaignId: table, realmId: realmId || "home" }) },
  );
const review = (placeId) =>
  routes.review.GET(new Request(`http://local/api/campaigns/${table}/realms/place-move?place=${encodeURIComponent(placeId)}`), { params: Promise.resolve({ campaignId: table }) });
const announced = (locationId) =>
  getDatabase()
    .prepare(`SELECT COUNT(*) AS n FROM campaign_events WHERE campaign_id = ? AND type = 'location_updated' AND payload_json LIKE ?`)
    .get(table, `%${locationId}%`).n;

await test("A player may neither move a place nor read what a move would take.", async () => {
  world.signIn(player);
  const moved = await patch(deep.id, { movePlace: quay.id });
  assert.equal(moved.status, 403);
  assert.equal(realmOf(quay.id), "", "a player's request moved the place");
  assert.equal((await review(quay.id)).status, 403);
  world.signIn(owner);
});

await test("The review tells the GM the party stands there, and a place the table does not have is 404.", async () => {
  world.signIn(owner);
  const answer = await review(quay.id);
  assert.equal(answer.status, 200);
  const body = await answer.json();
  assert.deepEqual(body.standing, { id: quay.id, name: "Saltmarsh Quay" });
  assert.deepEqual(body.parts, []);
  assert.equal(body.ways, 0);
  assert.equal((await review(mill.id)).status, 404, "a place of another campaign was reviewed");
  assert.equal((await review("nope")).status, 404);
});

await test("The GM moves the party's place: the party is in that realm, which the players now know, and the answer carries the Undo.", async () => {
  world.signIn(owner);
  assert.equal(getRealm(table, deep.id).discovered, false);
  const answer = await patch(deep.id, { movePlace: quay.id });
  assert.equal(answer.status, 200);
  const body = await answer.json();
  assert.equal(body.moved.moved, 1);
  assert.equal(body.moved.from, "");
  assert.equal(body.moved.carriedParty, true);
  assert.equal(partyRealm(table), deep.id);
  assert.equal(getRealm(table, deep.id).discovered, true, "the party stands in a realm the players cannot see");
  const back = await patch("", { movePlace: quay.id, putBack: { ...(body.moved.anchor ? { anchor: body.moved.anchor } : {}) } });
  assert.equal(back.status, 200);
  assert.equal(partyRealm(table), "");
});

await test("A place hidden from the players moves without a word on the table's stream; a shown one is announced.", async () => {
  world.signIn(owner);
  const before = { grotto: announced(grotto.id), quay: announced(quay.id) };
  assert.equal((await patch(deep.id, { movePlace: grotto.id })).status, 200);
  assert.equal(realmOf(grotto.id), deep.id);
  assert.equal(announced(grotto.id), before.grotto, "a hidden place was announced to every seat");
  assert.equal((await patch(deep.id, { movePlace: quay.id })).status, 200);
  assert.equal(announced(quay.id), before.quay + 1);
  await patch("", { movePlace: quay.id });
});

await test("A malformed Undo is a bad request and moves nothing.", async () => {
  world.signIn(owner);
  const answer = await patch(deep.id, { movePlace: quay.id, putBack: { ways: [{ id: "x", end: "sideways", place: "y" }] } });
  assert.equal(answer.status, 400);
  assert.equal(realmOf(quay.id), "");
});

world.close();
finish();
