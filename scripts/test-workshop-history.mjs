// Version history beyond homebrew, the workshop's safety copies, the world
// as a player sees it, and the lore a turn carries by its keys, on a real
// database. src/lib/db/record-versions.ts, src/lib/db/workshop-snapshots.ts,
// src/lib/worldforge/player-view-logic.ts, src/lib/overworld/place-visibility.ts
// and src/lib/dm/lore-turn.ts say why each exists.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-workshop-history");
const world = await openWorld();
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { insertLoreEntry, updateLoreEntry, deleteLoreEntry, listLoreEntries, listLoreWithEmbeddings, getLoreEntry } = await import("../src/lib/db/lore.ts");
const { listRecordVersions } = await import("../src/lib/db/record-versions.ts");
const { VERSIONS_KEPT } = await import("../src/lib/db/homebrew-versions.ts");
const { insertEncounterTemplate, updateEncounterTemplate, deleteEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { insertBeat, updateBeat } = await import("../src/lib/db/workshop-beats.ts");
const { createWorldEntity, updateWorldEntity, getWorldDoc, saveWorldDoc, setLoreAliases, loreAliasesOf } = await import("../src/lib/db/world-forge.ts");
const { takeWorkshopSnapshot, listWorkshopSnapshots, restoreWorkshopSnapshot, SNAPSHOTS_KEPT } = await import("../src/lib/db/workshop-snapshots.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { insertKnownLocation, listLocations, setLocationHidden, upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { overworldView, getOverworld } = await import("../src/lib/db/overworld.ts");
const { playerLore, playerWorld } = await import("../src/lib/worldforge/player-view-logic.ts");
const { ordinaryPlayerAtlas } = await import("../src/lib/db/party-atlas.ts");
const { worldForPrompt } = await import("../src/lib/dm/world-prompt.ts");
const { loreForTurn, buildKeyText } = await import("../src/lib/dm/lore-turn.ts");

const db = getDatabase();
const owner = world.owner.id;
const EMPTY_MAP = { mapId: null, width: 12, height: 10, terrain: "plain" };

await test("A lore entry keeps the version each save replaced, newest first, and a save that changes nothing keeps none.", () => {
  const shop = createWorkshop(owner, { title: "Versions" }).id;
  const entry = insertLoreEntry({ campaignId: shop, category: "history", title: "The Flood", body: "First telling.", tags: [] });
  updateLoreEntry(entry.id, { body: "Second telling." });
  updateLoreEntry(entry.id, { body: "Second telling." });
  updateLoreEntry(entry.id, { pinned: true });
  updateLoreEntry(entry.id, { title: "The Great Flood", priority: "keep" });
  const versions = listRecordVersions("lore", shop, entry.id);
  assert.deepEqual(versions.map((version) => version.data.body), ["Second telling.", "First telling."], "a pin or a repeated save makes no version");
  assert.equal(versions[0].name, "The Flood");
  assert.equal(versions[1].data.title, "The Flood");
  assert.equal(getLoreEntry(entry.id).priority, "keep");
});

await test(`A record keeps its newest ${VERSIONS_KEPT} versions, and deleting it takes them with it.`, () => {
  const shop = createWorkshop(owner, { title: "Many saves" }).id;
  const entry = insertLoreEntry({ campaignId: shop, category: "history", title: "Ledger", body: "v0", tags: [] });
  for (let index = 1; index <= VERSIONS_KEPT + 5; index += 1) updateLoreEntry(entry.id, { body: `v${index}` });
  const versions = listRecordVersions("lore", shop, entry.id);
  assert.equal(versions.length, VERSIONS_KEPT);
  assert.equal(versions[0].data.body, `v${VERSIONS_KEPT + 4}`);
  deleteLoreEntry(entry.id);
  assert.equal(listRecordVersions("lore", shop, entry.id).length, 0);
});

await test("A prepared fight and a Storyboard card keep their earlier saves; dragging a card keeps none.", () => {
  const shop = createWorkshop(owner, { title: "Fights" }).id;
  const fight = insertEncounterTemplate({ campaignId: shop, name: "Bridge ambush", enemies: [{ monster: "bandit", count: 3 }], battlefield: "", map: EMPTY_MAP, notes: "", createdByUserId: owner });
  updateEncounterTemplate(fight.id, { name: "Bridge ambush", enemies: [{ monster: "bandit", count: 5 }], battlefield: "", map: EMPTY_MAP, notes: "Harder.", extras: fight.extras });
  const fightVersions = listRecordVersions("encounter", shop, fight.id);
  assert.equal(fightVersions.length, 1);
  assert.equal(fightVersions[0].data.enemies[0].count, 3);
  deleteEncounterTemplate(fight.id);
  assert.equal(listRecordVersions("encounter", shop, fight.id).length, 0);

  const card = insertBeat(shop, { kind: "setting", title: "The Mill", body: "Dusty.", links: {}, edges: [], x: 10, y: 10 });
  updateBeat(shop, card.id, { ...card, x: 200, y: 140 });
  assert.equal(listRecordVersions("card", shop, card.id).length, 0, "a move is not an edit");
  updateBeat(shop, card.id, { ...card, body: "Burned down." });
  const cardVersions = listRecordVersions("card", shop, card.id);
  assert.deepEqual(cardVersions.map((version) => version.data.body), ["Dusty."]);
});

await test("A WorldForge entry keeps the editor's own fields from before each save.", () => {
  const shop = createWorkshop(owner, { title: "World" }).id;
  const made = createWorldEntity(shop, { typeId: "t_character", name: "Marla Venn" });
  assert.ok("entity" in made, made.error);
  const ref = made.entity.ref;
  updateWorldEntity(shop, ref, { hiddenTruth: "She sold the map." });
  updateWorldEntity(shop, ref, { hiddenTruth: "She sold the map twice." });
  const versions = listRecordVersions("world", shop, ref);
  assert.deepEqual(versions.map((version) => version.data.hiddenTruth), ["She sold the map.", ""]);
  assert.equal(versions[0].data.name, "Marla Venn");
});

await test("Bringing prep into a workshop takes a safety copy first, and restoring it puts every row back.", () => {
  const source = createWorkshop(owner, { title: "Source" }).id;
  insertLoreEntry({ campaignId: source, category: "history", title: "Imported tale", body: "From elsewhere.", tags: [] });
  insertKnownLocation({ campaignId: source, name: "Faraway", realmId: "" });
  const target = createWorkshop(owner, { title: "Target" }).id;
  const mine = insertLoreEntry({ campaignId: target, category: "history", title: "My own tale", body: "Mine.", tags: [] });
  const before = takeWorkshopSnapshot(target, "bring-in", "Before bringing in prep from Source");
  const result = runContentImport({ sourceId: source, campaignId: target, selection: ["lore", "locations"], houseRulesMode: "replace" });
  assert.ok(!("error" in result), result.error);
  updateLoreEntry(mine.id, { body: "Changed after the import." });
  assert.equal(listLoreEntries(target).length, 2);
  assert.equal(listLocations(target).length, 1);

  const done = restoreWorkshopSnapshot(target, before.id);
  assert.ok(done, "restored");
  assert.deepEqual(listLoreEntries(target).map((entry) => [entry.title, entry.body]), [["My own tale", "Mine."]]);
  assert.equal(listLocations(target).length, 0);
  // The restore took a copy of its own first, so it can be gone back on.
  const listed = listWorkshopSnapshots(target);
  assert.equal(listed[0].reason, "restore");
  assert.equal(listed[0].counts.lore_entries, 2);
  restoreWorkshopSnapshot(target, listed[0].id);
  assert.equal(listLoreEntries(target).length, 2, "the restore was itself undone");
});

await test(`A workshop keeps its newest ${SNAPSHOTS_KEPT} safety copies; a table takes none.`, () => {
  const shop = createWorkshop(owner, { title: "Prune" }).id;
  for (let index = 0; index < SNAPSHOTS_KEPT + 3; index += 1) takeWorkshopSnapshot(shop, "world-file", `copy ${index}`);
  const listed = listWorkshopSnapshots(shop);
  assert.equal(listed.length, SNAPSHOTS_KEPT);
  assert.equal(listed[0].label, `copy ${SNAPSHOTS_KEPT + 2}`);
  const table = createCampaign(owner, { title: "A table", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" }).id;
  assert.equal(takeWorkshopSnapshot(table, "bring-in", "x"), null);
});

await test("A place hidden from the players stays off their map, their atlas labels and their routes until the party gets there.", () => {
  const table = createCampaign(owner, { title: "Hidden lair", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" }).id;
  getOverworld(table);
  insertKnownLocation({ campaignId: table, name: "Millbrook", realmId: "" });
  const lair = insertKnownLocation({ campaignId: table, name: "The Bone Lair", layoutDescription: "A cave heaped with bones.", realmId: "" });
  db.prepare(`UPDATE locations SET connections_json = ? WHERE campaign_id = ? AND name = 'Millbrook'`).run(JSON.stringify(["The Bone Lair"]), table);
  setLocationHidden(table, lair.id, true);
  const players = overworldView(table, false);
  assert.deepEqual(players.locations.map((place) => place.name), ["Millbrook"]);
  assert.deepEqual(players.locations[0].connections, [], "the route to the lair is not drawn either");
  const gm = overworldView(table, true);
  assert.equal(gm.locations.find((place) => place.name === "The Bone Lair")?.hidden, true, "the GM sees it, marked");
  // The storyteller knows it, and knows the party has not found it.
  const doc = getWorldDoc(table);
  saveWorldDoc(table, doc);
  const prompt = worldForPrompt(table, { text: "Is there anything about The Bone Lair?" });
  assert.match(prompt.block, /The Bone Lair \(the party has not found this place yet\)/);
  // The party walks in: it shows from now on, with no step from the GM.
  upsertCurrentLocation({ campaignId: table, name: "The Bone Lair", layoutDescription: "Bones everywhere.", connections: [] });
  assert.ok(overworldView(table, false).locations.some((place) => place.name === "The Bone Lair"));
});

await test("View as a player shows the table's lore without secrets, and only the secrets the party has learned.", () => {
  const shop = createWorkshop(owner, { title: "Player view" }).id;
  insertLoreEntry({ campaignId: shop, category: "history", title: "Common tale", body: "Everyone knows.\n:::secret\nThe mayor did it.\n:::\nThe end.", tags: [] });
  insertLoreEntry({ campaignId: shop, category: "history", title: "GM only", body: "Hidden.", tags: [], visibility: "dm" });
  insertLoreEntry({ campaignId: shop, category: "history", title: "For one player", body: "Just you.", tags: [], audience: ["someone"] });
  const lore = playerLore(listLoreEntries(shop));
  assert.deepEqual(lore.entries.map((entry) => entry.title), ["Common tale"]);
  assert.doesNotMatch(lore.entries[0].body, /mayor/);
  assert.equal(lore.forSome, 1);
  assert.equal(lore.heldBack, 1);
  assert.equal("priority" in lore.entries[0], false, "the author's priority is their working, not the world");
  const view = playerWorld({
    lore: listLoreEntries(shop),
    places: [],
    factions: [],
    npcs: [{ id: "a", name: "Met", metAt: "x", heardAt: "" }, { id: "b", name: "Unknown", metAt: "", heardAt: "" }],
    secrets: [
      { id: "s1", title: "The well is poisoned", subject: "", notes: "GM words", knownBy: [], partyKnows: true },
      { id: "s2", title: "The baron is a vampire", subject: "", notes: "", knownBy: [], partyKnows: false },
    ],
    atlas: ordinaryPlayerAtlas(shop),
    maps: 0,
  });
  assert.deepEqual(view.secrets.map((secret) => secret.title), ["The well is poisoned"]);
  assert.equal(view.openSecrets, 1);
  assert.deepEqual(view.people.map((person) => person.name), ["Met"]);
  assert.equal(JSON.stringify(view).includes("vampire"), false);
  assert.equal(JSON.stringify(view).includes("GM words"), false);
});

await test("A turn carries the lore its keys name: an alias the GM kept in WorldForge, and the lore linked to a person the players named.", () => {
  const shop = createWorkshop(owner, { title: "Keys" }).id;
  const guild = insertLoreEntry({ campaignId: shop, category: "factions", title: "The Ashen Guild", body: "Smugglers who wear ash masks.", tags: [] });
  const founder = insertLoreEntry({ campaignId: shop, category: "history", title: "Founding of Harrowgate", body: "A long story about stone walls.", tags: [] });
  insertLoreEntry({ campaignId: shop, category: "other", title: "Weather lore", body: "Rain in spring.", tags: [] });
  setLoreAliases(shop, guild.id, ["the Masks"]);
  assert.deepEqual(loreAliasesOf(shop).get(guild.id), ["the Masks"]);
  const marla = createWorldEntity(shop, { typeId: "t_character", name: "Marla Venn" });
  assert.ok("entity" in marla, marla.error);
  const doc = getWorldDoc(shop);
  doc.links.push({ id: "l1", from: marla.entity.ref, to: `lore:${founder.id}`, label: "descended from", veracity: "known", oneway: false, rank: "" });
  saveWorldDoc(shop, doc);
  const campaign = { scene: "" };
  const history = [{ authorType: "player", content: "We ask Marla Venn what the Masks want." }];
  const moment = { scene: "", ask: history[0].content, query: history[0].content };
  const { trace } = loreForTurn({
    campaignId: shop,
    lore: listLoreWithEmbeddings(shop).map(({ entry }) => ({ entry, embedding: null })),
    moment,
    keys: buildKeyText(campaign, history),
    queryVector: null,
    askVector: null,
    budget: 4_000,
    language: "english",
  });
  const included = Object.fromEntries(trace.picks.filter((pick) => pick.included).map((pick) => [pick.title, pick.reason]));
  assert.match(included["The Ashen Guild"] ?? "", /named: "the Masks"/);
  assert.match(included["Founding of Harrowgate"] ?? "", /linked from Marla Venn/);
  assert.equal(included["Weather lore"], undefined);
});

await test("A clock's earlier version holds the place it changed: a save that only changes the place keeps one, and the version gives the place back.", async () => {
  const { insertStoryClock, getStoryClock } = await import("../src/lib/db/story-clocks.ts");
  const shop = createWorkshop(owner, { title: "Clock versions" }).id;
  const siege = { place: "Millbrook", state: "besieged", faction: "" };
  const clock = insertStoryClock(shop, { name: "The siege", segments: 4, attachKind: "threat", attachId: "", fills: "The town falls.", pace: "day", placeEffect: siege });
  const route = await world.route("campaigns/[campaignId]/dm/clocks/[clockId]");
  world.signIn(world.owner);
  const save = async (body) => {
    const response = await route.PATCH(new Request("http://test/", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ campaignId: shop, clockId: clock.id }) });
    assert.equal(response.status, 200, await response.clone().text());
  };
  // Only the place changes: razed in place of besieged.
  await save({ placeEffect: { place: "Millbrook", state: "razed", faction: "" } });
  assert.equal(getStoryClock(shop, clock.id).placeEffect.state, "razed");
  let versions = listRecordVersions("clock", shop, clock.id);
  assert.equal(versions.length, 1, "a save that changed only the place kept no version");
  assert.deepEqual(versions[0].data.placeEffect, siege);
  // The place change taken off: the version before says what it was.
  await save({ placeEffect: null });
  versions = listRecordVersions("clock", shop, clock.id);
  assert.equal(versions.length, 2);
  assert.equal(versions[0].data.placeEffect.state, "razed");
  // A save that changes nothing still keeps none.
  await save({ name: "The siege" });
  assert.equal(listRecordVersions("clock", shop, clock.id).length, 2);
});

finish();
