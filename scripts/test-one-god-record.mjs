// A god is one record: a faction of kind "deity", with its lore, its ranks
// and its favour in one place, whichever tool it was made in. The world's
// Deity type is one of the faction shelf's; a lore entry from before it stays
// the lore it is until its author presses "Make this a god characters can
// worship" (src/lib/db/lore-god.ts), and one the party could not read becomes
// a god the party has not heard of. The suite opens old worlds, bundles and
// WorldForge files, takes gods through every round trip, and reads the
// server as a player after a secret god has been made one.
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { read, routes } from "./lib/table-reader.mjs";

const { test, finish } = suite("test-one-god-record");

const { mintSession } = await import("../src/lib/auth.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getFaction, insertFaction, listFactions } = await import("../src/lib/db/factions.ts");
const { getLoreEntry, insertLoreEntry } = await import("../src/lib/db/lore.ts");
const { getParty, setParty } = await import("../src/lib/db/party.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createWorldEntity, getWorldDoc, saveWorldDoc, updateWorldEntity, worldView } = await import("../src/lib/db/world-forge.ts");
const { applyWorldImport, exportWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { exportWorkshopBundle } = await import("../src/lib/db/workshop-bundle-export.ts");
const { importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");
const { readWorldForge } = await import("../src/lib/worldforge/format.ts");
const { GOD_TYPE_ID, LORE_DEITY_ID, defaultTypes, isLoreDeity, loreDeityType, readDoc, readEntry } = await import("../src/lib/worldforge/model.ts");
const { godFromLore, godMove } = await import("../src/lib/db/lore-god.ts");

const world = await openWorld();
const author = world.owner;

// A world as it was kept before gods had a type: version 2, with Deity on
// the lore shelf.
const oldTypes = () => defaultTypes().filter((type) => !type.god).concat(loreDeityType());
const oldWorld = (title) => {
  const { id } = createWorkshop(author.id, { title });
  putDoc(id, { version: 2, types: oldTypes() });
  return id;
};
const putDoc = (id, doc) =>
  getDatabase()
    .prepare(`INSERT INTO world_forge (campaign_id, doc_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(campaign_id) DO UPDATE SET doc_json = excluded.doc_json`)
    .run(id, JSON.stringify(doc), new Date().toISOString());
const kept = (id) => JSON.parse(getDatabase().prepare(`SELECT doc_json FROM world_forge WHERE campaign_id = ?`).get(id).doc_json);
const lore = (campaignId, title, body, more = {}) => insertLoreEntry({ campaignId, category: "religion", title, body, tags: [], visibility: "party", ...more });
// A lore entry typed Deity, with what its author wrote beside it.
function loreGod(campaignId, title, body, more = {}, entry = {}) {
  const row = lore(campaignId, title, body, more);
  const doc = getWorldDoc(campaignId);
  if (!doc.types.some((type) => type.id === LORE_DEITY_ID)) doc.types.push(loreDeityType());
  doc.entries[`lore:${row.id}`] = readEntry({ typeId: LORE_DEITY_ID, ...entry });
  saveWorldDoc(campaignId, doc);
  return `lore:${row.id}`;
}
const entity = (campaignId, name) => worldView(campaignId).entities.find((entry) => entry.name === name);
const typeOf = (campaignId, name) => {
  const { doc } = worldView(campaignId);
  return doc.types.find((type) => type.id === entity(campaignId, name).entry.typeId);
};

async function call(file, method, userId, params, body) {
  globalThis.__odmTestToken = mintSession(userId).token;
  const route = await import(pathToFileURL(path.join(import.meta.dirname, "../src/app/api/campaigns/[campaignId]", file, "route.ts")).href);
  const response = await route[method](new Request("http://localhost/x", { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve(params) });
  return { status: response.status, body: await response.json() };
}

// ---- One type, one record ----

await test("an entry of the Deity type is a god in Factions, and a god made in Factions reads as that type", () => {
  const shop = createWorkshop(author.id, { title: "One record" }).id;
  const types = worldView(shop).doc.types.filter((type) => type.name === "Deity");
  assert.deepEqual(types.map((type) => [type.id, type.shelf, type.god]), [[GOD_TYPE_ID, "faction", true]], "a new world has one Deity");
  const made = createWorldEntity(shop, { typeId: GOD_TYPE_ID, name: "The Tidemother", tagline: "She keeps the drowned.", article: "Her priests wade in at dusk.", fields: { f_domains: "Tempest, Grave", f_alignment: "neutral good" } });
  assert.ok(made.entity, made.error);
  const row = getFaction(made.entity.id);
  assert.deepEqual([row.kind, row.blurb, row.hidden], ["deity", "She keeps the drowned.", false]);
  insertFaction(shop, { name: "The Morning Lord", kind: "deity" });
  insertFaction(shop, { name: "The Reed Court" });
  assert.equal(typeOf(shop, "The Morning Lord").id, GOD_TYPE_ID);
  assert.equal(typeOf(shop, "The Reed Court").id, "t_faction");
  const quiet = createWorldEntity(shop, { typeId: GOD_TYPE_ID, name: "The Sleeper", hidden: true });
  assert.equal(getFaction(quiet.entity.id).hidden, true, "said as it is made");
});

await test("changing the type in the wiki makes a faction a god and back, and never while someone worships it", () => {
  const at = world.campaignId;
  const made = createWorldEntity(at, { typeId: "t_faction", name: "The Pale Choir" });
  const { ref, id } = made.entity;
  assert.equal(updateWorldEntity(at, ref, { typeId: GOD_TYPE_ID }).entity.entry.typeId, GOD_TYPE_ID);
  assert.equal(getFaction(id).kind, "deity");
  updateWorldEntity(at, ref, { article: "They sing below the ice." });
  assert.equal(getFaction(id).kind, "deity", "another edit leaves it");
  const hero = world.addHero({ name: "Wren", user: world.addUser("wren") });
  setParty(at, { ...getParty(at), patrons: { [hero.id]: id } });
  const refused = updateWorldEntity(at, ref, { typeId: "t_faction" });
  assert.equal(refused.status, 409);
  assert.match(refused.error, /worships The Pale Choir/);
  assert.equal(getFaction(id).kind, "deity");
  setParty(at, { ...getParty(at), patrons: {} });
  assert.ok(updateWorldEntity(at, ref, { typeId: "t_faction" }).entity);
  assert.equal(getFaction(id).kind, "faction");
});

// ---- Worlds from before ----

await test("opening or saving an old world turns no lore into a god", () => {
  const shop = oldWorld("Old world");
  const row = lore(shop, "Orcaval", "The god nobody admits to.", { visibility: "dm" });
  putDoc(shop, { version: 2, types: oldTypes(), entries: { [`lore:${row.id}`]: readEntry({ typeId: LORE_DEITY_ID, fields: { f_domains: "Trickery" } }) } });
  const before = JSON.stringify(kept(shop));
  const { doc } = worldView(shop);
  assert.equal(JSON.stringify(kept(shop)), before, "reading wrote to it");
  assert.equal(typeOf(shop, "Orcaval").id, LORE_DEITY_ID);
  assert.deepEqual(doc.types.filter((type) => type.god).map((type) => [type.id, type.name]), [[GOD_TYPE_ID, "God"]], "the two types can be told apart");
  updateWorldEntity(shop, `lore:${row.id}`, { notes: "Tell nobody." });
  assert.equal(kept(shop).version, 3);
  assert.deepEqual([listFactions(shop).length, getLoreEntry(row.id).visibility, entity(shop, "Orcaval").entry.fields.f_domains], [0, "dm", "Trickery"]);
});

await test("an old world that never used its lore Deity has the one type; an author's own changes to it stay", () => {
  const unused = readDoc({ version: 2, types: oldTypes() });
  assert.deepEqual(unused.types.filter((type) => type.name === "Deity").map((type) => type.id), [GOD_TYPE_ID]);
  assert.equal(readDoc(JSON.parse(JSON.stringify(unused))).types.length, unused.types.length, "asked once");
  const mine = readDoc({ version: 2, types: oldTypes().map((type) => (type.id === LORE_DEITY_ID ? { ...type, color: "#112233" } : type)) });
  assert.deepEqual(mine.types.filter((type) => type.id === LORE_DEITY_ID || type.god).map((type) => type.name).sort(), ["Deity", "God"]);
  const removed = readDoc({ version: 3, types: defaultTypes().filter((type) => !type.god) });
  assert.ok(!removed.types.some((type) => type.god), "a type the author removed came back");
});

await test("which lore types may be about a god", () => {
  const like = (more) => isLoreDeity({ id: "t_x", name: "x", shelf: "lore", ...more });
  assert.deepEqual([like({ id: LORE_DEITY_ID, name: "Divinità" }), like({ name: "Gods" }), like({ name: "Religion" }), like({ name: "Deity", shelf: "faction" })], [true, true, false, false]);
});

// ---- Make this a god characters can worship ----

await test("the action carries everything over and leaves one record", () => {
  const shop = createWorkshop(author.id, { title: "Carry" }).id;
  const folderDoc = getWorldDoc(shop);
  folderDoc.folders.push({ id: "fo1", name: "Pantheon", parentId: "" });
  saveWorldDoc(shop, folderDoc);
  const ref = loreGod(shop, "Asterelle", "She counts the stars.\n\n:::secret\nShe lost one.\n:::", { tags: ["sky"], imagePath: "/uploads/aster.webp" }, {
    folderId: "fo1", aliases: ["The Counter"], hiddenTruth: "The lost star is a prison.", notes: "Bring her in act two.", fields: { f_domains: "Knowledge", f_alignment: "neutral good" },
  });
  const temple = createWorldEntity(shop, { typeId: "t_location", name: "Star Temple" }).entity;
  const doc = getWorldDoc(shop);
  doc.links.push({ id: "l1", from: temple.ref, to: ref, label: "sacred to", veracity: "known", oneway: false, rank: "" });
  doc.events.push({ ...readDoc({ version: 3, events: [{ id: "e1", title: "The star falls", refs: [ref] }] }).events[0] });
  doc.secrets.push(...readDoc({ version: 3, secrets: [{ id: "s1", title: "The prison", subject: ref, knownBy: [ref] }] }).secrets);
  saveWorldDoc(shop, doc);
  assert.equal(getWorldDoc(shop).events.length, 1);

  const move = godMove(shop, ref);
  assert.deepEqual([move.name, move.secrecy, move.joins, move.links, move.events, move.secrets], ["Asterelle", "", null, 1, 1, 1]);
  assert.equal(listFactions(shop).length, 0, "looking changes nothing");

  const made = godFromLore(shop, ref);
  assert.ok(made.entity, made.error);
  const god = getFaction(made.entity.id);
  assert.deepEqual([god.kind, god.name, god.hidden, god.portraitPath, god.tags], ["deity", "Asterelle", false, "/uploads/aster.webp", ["sky"]]);
  assert.match(god.blurb, /She counts the stars/);
  assert.doesNotMatch(god.blurb, /lost one|secret/, "a secret passage is not in the line the table reads");
  const { entry } = made.entity;
  assert.match(entry.article, /She lost one/, "the GM's article keeps the whole text");
  assert.deepEqual([entry.typeId, entry.folderId, entry.aliases, entry.hiddenTruth, entry.notes], [GOD_TYPE_ID, "fo1", ["The Counter"], "The lost star is a prison.", "Bring her in act two."]);
  assert.deepEqual([entry.fields.f_domains, entry.fields.f_alignment], ["Knowledge", "neutral good"]);
  const after = getWorldDoc(shop);
  assert.deepEqual([after.links[0].to, after.events[0].refs, after.secrets[0].subject, after.secrets[0].knownBy], [made.entity.ref, [made.entity.ref], made.entity.ref, [made.entity.ref]]);
  assert.equal(getLoreEntry(ref.slice(5)), null, "the lore entry is gone");
  assert.equal(after.entries[ref], undefined);
  assert.equal(godMove(shop, ref).status, 404);
});

const SECRETS = [
  ["kept to the GM", { visibility: "dm" }, {}, "gm"],
  ["not canon yet", {}, { canon: "draft" }, "draft"],
];
for (const [how, row, entry, secrecy] of SECRETS) {
  await test(`a lore god ${how} becomes one the party has not heard of, and no player is sent a word of it`, async () => {
    const table = await openWorld();
    table.addHero({ name: "Lead" });
    const bo = table.addHero({ name: "Bo", user: table.addUser("Bo") });
    const ref = loreGod(table.campaignId, "Zorqualia", "Zorq sleeps under the ford.", row, { aliases: ["Zorqette"], hiddenTruth: "Zorq is the miller.", ...entry });
    assert.equal(godMove(table.campaignId, ref).secrecy, secrecy);
    const answer = await call("world/entities/[ref]/god", "POST", table.owner.id, { campaignId: table.campaignId, ref: encodeURIComponent(ref) }, {});
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const god = listFactions(table.campaignId).find((faction) => faction.name === "Zorqualia");
    assert.deepEqual([god.kind, god.hidden, god.blurb], ["deity", true, ""], "its text is not made the line the table reads");
    let answered = 0;
    for (const route of routes) {
      const out = await read(table, bo.userId, route);
      assert.doesNotMatch(out.text, /zorq/i, `GET ${route}`);
      if (out.status === 200) answered += 1;
    }
    assert.ok(answered > 30);
    const events = getDatabase().prepare(`SELECT payload_json FROM campaign_events WHERE campaign_id = ?`).all(table.campaignId);
    assert.doesNotMatch(JSON.stringify(events), /zorq/i, "nor in the event log");
  });
}

await test("one written for named players is secret from the rest", async () => {
  const table = await openWorld();
  const bo = table.addHero({ name: "Bo", user: table.addUser("Bo") });
  const ref = loreGod(table.campaignId, "Zorqualia", "Zorq sleeps.");
  getDatabase().prepare(`UPDATE lore_entries SET audience_json = ? WHERE id = ?`).run(JSON.stringify([bo.userId]), ref.slice(5));
  if (getLoreEntry(ref.slice(5)).audience) assert.equal(godMove(table.campaignId, ref).secrecy, "some");
  assert.ok(godFromLore(table.campaignId, ref).entity);
  assert.equal(listFactions(table.campaignId)[0].hidden, true);
});

await test("a god of that name in Factions is joined, never doubled and never overwritten", () => {
  const shop = createWorkshop(author.id, { title: "Join" }).id;
  const own = insertFaction(shop, { name: "Asterelle", kind: "deity", blurb: "Lady of stars.", ranks: [{ id: "r", at: 1, name: "Stargazer" }] });
  updateWorldEntity(shop, `faction:${own.id}`, { article: "Her own article.", fields: { f_domains: "Light" } });
  const ref = loreGod(shop, "Asterelle", "What the lore says.", { visibility: "dm", imagePath: "/uploads/secret.webp", tags: ["traitor"] }, { aliases: ["The Counter"], fields: { f_domains: "Knowledge", f_alignment: "neutral good" } });
  assert.deepEqual(godMove(shop, ref).joins, { id: own.id, name: "Asterelle", hidden: false });
  assert.deepEqual([godMove(shop, ref).picture, godMove(shop, ref).tags], [true, true], "what stays behind is said first");
  const refused = godFromLore(shop, ref);
  assert.equal(refused.status, 409);
  assert.match(refused.error, /already has a god called Asterelle/);
  assert.equal(godFromLore(shop, ref, "someone-else").status, 409);
  assert.ok(getLoreEntry(ref.slice(5)), "a refusal leaves the lore");
  const joined = godFromLore(shop, ref, own.id).entity;
  const god = getFaction(own.id);
  assert.equal(listFactions(shop).length, 1);
  assert.deepEqual([god.blurb, god.hidden, god.ranks.length], ["Lady of stars.", false, 1]);
  assert.deepEqual([god.portraitPath, god.tags], ["", []], "a secret entry's picture and tags are not put before the table");
  assert.equal(joined.entry.article, "Her own article.\n\nWhat the lore says.");
  assert.deepEqual([joined.entry.fields.f_domains, joined.entry.fields.f_alignment, joined.entry.aliases], ["Light", "neutral good", ["The Counter"]]);
});

await test("what one god cannot hold is refused before anything moves, never cut", () => {
  const shop = createWorkshop(author.id, { title: "Full" }).id;
  const own = insertFaction(shop, { name: "Asterelle", kind: "deity", tags: ["a", "b", "c", "d", "e", "f"], portraitPath: "/uploads/own.webp" });
  const names = (from, count) => Array.from({ length: count }, (_, index) => `${from} ${index}`);
  updateWorldEntity(shop, `faction:${own.id}`, { aliases: names("Star", 8) });
  const refusals = [
    [{ tags: ["g", "h", "i"] }, {}, /more than 8 tags/],
    [{}, { aliases: names("Lantern", 5) }, /more than 12 other names/],
  ];
  for (const [row, entry, why] of refusals) {
    const ref = loreGod(shop, "Asterelle", "What the lore says.", row, entry);
    const refused = godFromLore(shop, ref, own.id);
    assert.equal(refused.status, 409);
    assert.match(refused.error, why);
    assert.ok(getLoreEntry(ref.slice(5)), "the lore stands");
    assert.deepEqual(getFaction(own.id).tags, ["a", "b", "c", "d", "e", "f"]);
  }
  const doc = getWorldDoc(shop);
  const god = doc.types.find((type) => type.god);
  while (god.fields.length < 30) god.fields.push({ id: `x${god.fields.length}`, name: `Extra ${god.fields.length}`, kind: "text", options: [], authorOnly: false, role: "" });
  doc.types.find((type) => type.id === LORE_DEITY_ID).fields.push({ id: "f_symbol", name: "Symbol", kind: "text", options: [], authorOnly: false, role: "" });
  saveWorldDoc(shop, doc);
  const ref = loreGod(shop, "Umber", "Dusk.", { imagePath: "/uploads/umber.webp" }, { fields: { f_symbol: "A lamp" } });
  assert.deepEqual([godMove(shop, ref).picture, godMove(shop, ref).tags], [false, false], "a new god keeps both");
  assert.match(godFromLore(shop, ref).error, /no room for another field/);
  assert.ok(getLoreEntry(ref.slice(5)));
  assert.equal(listFactions(shop).length, 1);
  const pictured = loreGod(shop, "Asterelle", "Again.", { imagePath: "/uploads/lore.webp" });
  assert.equal(godMove(shop, pictured).picture, true, "the god has a picture of its own");
});

await test("only an entry about a god, only by whoever writes the world, and only when nothing would be lost", async () => {
  const at = world.campaignId;
  const plain = lore(at, "The Quiet Choir", "They sing.");
  assert.equal(godMove(at, `lore:${plain.id}`).status, 400);
  const ref = loreGod(at, "A name that runs on well past what a god can be called in Factions, for eighty letters and more", "Long.");
  assert.match(godMove(at, ref).error, /80 characters/);
  const short = loreGod(at, "Umber", "Dusk.");
  const outsider = world.addUser("outsider");
  const params = { campaignId: at, ref: encodeURIComponent(short) };
  assert.ok((await call("world/entities/[ref]/god", "GET", outsider.id, params)).status >= 400);
  assert.ok((await call("world/entities/[ref]/god", "POST", outsider.id, params, {})).status >= 400);
  assert.ok(getLoreEntry(short.slice(5)));
  assert.equal((await call("world/entities/[ref]/god", "GET", author.id, params)).body.move.name, "Umber");
  assert.equal((await call("world/entities/[ref]/god", "POST", author.id, params, { join: 7 })).status, 400);
});

// ---- Round trips ----

function pantheon(title) {
  const shop = createWorkshop(author.id, { title }).id;
  createWorldEntity(shop, { typeId: GOD_TYPE_ID, name: "The Tidemother", tagline: "She keeps the drowned.", fields: { f_domains: "Grave" } });
  createWorldEntity(shop, { typeId: GOD_TYPE_ID, name: "The Sleeper", hidden: true });
  createWorldEntity(shop, { typeId: "t_faction", name: "The Reed Court" });
  createWorldEntity(shop, { typeId: "t_faction", name: "The Ash Hand", hidden: true });
  loreGod(shop, "Old Umber", "Only a tale.", {}, { fields: { f_domains: "Death" } });
  return shop;
}
const rows = (campaignId) => Object.fromEntries(listFactions(campaignId).map((faction) => [faction.name, [faction.kind, faction.hidden]]));
const PANTHEON = { "The Tidemother": ["deity", false], "The Sleeper": ["deity", true], "The Reed Court": ["faction", false], "The Ash Hand": ["faction", true] };

await test("a WorldForge file brings a god back a god, an unheard one unheard, and a lore Deity as lore", () => {
  const file = JSON.parse(JSON.stringify(exportWorldForge(pantheon("File out"))));
  const back = createWorkshop(author.id, { title: "File back" }).id;
  const parsed = readWorldForge(file);
  assert.ok(!("error" in parsed), parsed.error);
  assert.ok(!("error" in applyWorldImport(back, { id: author.id }, parsed)));
  assert.deepEqual(rows(back), PANTHEON);
  assert.equal(entity(back, "The Tidemother").entry.fields.f_domains, "Grave");
  assert.equal(entity(back, "Old Umber").shelf, "lore");
  assert.ok(isLoreDeity(typeOf(back, "Old Umber")));
  // The same file again changes nothing.
  applyWorldImport(back, { id: author.id }, readWorldForge(file));
  assert.deepEqual(rows(back), PANTHEON);
});

await test("a file from before, or from WorldForge itself, still opens with its Deity as lore, and unmakes no god here", () => {
  const shop = pantheon("Older file");
  const file = JSON.parse(JSON.stringify(exportWorldForge(shop)));
  // As the version before wrote it: no word of gods or of who has heard.
  file.types = file.types.filter((type) => !type.god).map((type) => ({ ...type }));
  for (const row of file.entities) {
    if (row.odmGod) row.type = "Faction";
    delete row.odmGod;
    delete row.odmType;
    if (row.name !== "Old Umber") delete row.odmVisibility;
  }
  const outcome = applyWorldImport(shop, { id: author.id }, readWorldForge(file));
  assert.ok(!("error" in outcome), outcome.error);
  assert.deepEqual(rows(shop), PANTHEON, "an older file demoted a god or showed a hidden one");
  const plain = readWorldForge({ ...file, types: [], entities: [{ id: "x1", name: "Umbra", type: "Deity", summary: "A dark one." }] });
  const fresh = createWorkshop(author.id, { title: "From elsewhere" }).id;
  applyWorldImport(fresh, { id: author.id }, plain);
  assert.equal(entity(fresh, "Umbra").shelf, "lore");
  assert.ok(isLoreDeity(typeOf(fresh, "Umbra")), "and it can be made a god");
});

await test("a file imported again after its lore was made a god leaves the god alone", () => {
  const file = JSON.parse(JSON.stringify(exportWorldForge(pantheon("Again out"))));
  const back = createWorkshop(author.id, { title: "Again back" }).id;
  applyWorldImport(back, { id: author.id }, readWorldForge(file));
  assert.ok(godFromLore(back, entity(back, "Old Umber").ref).entity);
  updateWorldEntity(back, entity(back, "Old Umber").ref, { article: "Mine now." });
  const outcome = applyWorldImport(back, { id: author.id }, readWorldForge(file));
  const umbers = worldView(back).entities.filter((entry) => entry.name === "Old Umber");
  assert.deepEqual(umbers.map((entry) => [entry.shelf, entry.entry.article]), [["faction", "Mine now."]], JSON.stringify(outcome));
});

await test("a workshop bundle and a copy into a campaign keep gods, and who has heard of them", async () => {
  const shop = pantheon("Bundle out");
  const out = exportWorkshopBundle(shop, { name: "Pantheon", blurb: "Two gods.", inspiredBy: "Original work" });
  assert.ok(!("error" in out), out.error);
  const parsed = readBundle(JSON.stringify(out.bundle));
  assert.ok(!("error" in parsed), parsed.error);
  const { workshopId } = importWorkshopBundle(author.id, parsed.bundle);
  assert.deepEqual(rows(workshopId), PANTHEON);
  assert.equal(typeOf(workshopId, "The Tidemother").god, true);
  assert.equal(entity(workshopId, "Old Umber").shelf, "lore");
  const table = await openWorld();
  const copied = runContentImport({ sourceId: shop, campaignId: table.campaignId, selection: ["npcs", "locations", "factions", "lore", "world"], houseRulesMode: "replace" });
  assert.ok(!("error" in copied), copied.error);
  assert.deepEqual(rows(table.campaignId), PANTHEON);
  assert.equal(typeOf(table.campaignId, "The Sleeper").god, true);
});

finish();
