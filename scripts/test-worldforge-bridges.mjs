// WorldForge and the features built beside it say one thing each:
//   - Rename everywhere reaches the WorldForge document's own words, which
//     the storyteller's world block quotes;
//   - the region map's "Part of" and a place's "located in" link are set
//     beside each other on the place's entry and applied with one step;
//   - a clue hung on a WorldForge secret arrives with the secret when only
//     the World is brought into a campaign;
//   - a place's state reaches "View as a player" only once the party heard it;
//   - the WorldForge file export says what it has no place for;
//   - the World tab and the Codex ask each other to open on one entry.
import assert from "node:assert/strict";
import { call, seats } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-worldforge-bridges");

const world = await openWorld({ gameSettings: { dmMode: "human" } });
const seat = await seats(world);
const { getDatabase } = await import("../src/lib/db/core.ts");
const locations = await import("../src/lib/db/locations.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const factions = await import("../src/lib/db/factions.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getWorldDoc, saveWorldDoc, worldEntities } = await import("../src/lib/db/world-forge.ts");
const { readDoc, refOf } = await import("../src/lib/worldforge/model.ts");
const { docTexts, readDocText, writeDocText } = await import("../src/lib/worldforge/rename-texts.ts");
const renameLogic = await import("../src/lib/codex/rename-logic.ts");
const rename = await import("../src/lib/codex/rename.ts");
const { worldForPrompt } = await import("../src/lib/dm/world-prompt.ts");
const { listStoryClues, insertStoryClue } = await import("../src/lib/db/story-clues.ts");
const { insertStoryClock } = await import("../src/lib/db/story-clocks.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { savePlaceRecord } = await import("../src/lib/db/place-states.ts");
const { playerWorld } = await import("../src/lib/worldforge/player-view-logic.ts");
const { outsideWorldFile } = await import("../src/lib/db/world-export-outside.ts");

const playRoute = await world.route("campaigns/[campaignId]/world/entities/[ref]/play");
const playerViewRoute = await world.route("campaigns/[campaignId]/world/player-view");
const exportRoute = await world.route("campaigns/[campaignId]/world/export");
const renameRoute = await world.route("campaigns/[campaignId]/codex/rename");

const id = world.campaignId;
world.signIn(seat.dm);

// ---- Rename everywhere ----

const marla = npcs.upsertNpc({ campaignId: id, name: "Marla", trait: "a fence" });
const oswin = npcs.upsertNpc({ campaignId: id, name: "Oswin Grey" });
const vale = locations.insertKnownLocation({ campaignId: id, name: "The Vale" });
const brindle = locations.insertKnownLocation({ campaignId: id, name: "Brindlemark" });
const ford = locations.insertKnownLocation({ campaignId: id, name: "Stone Ford" });
const marlaRef = refOf("npc", marla.id);
const oswinRef = refOf("npc", oswin.id);
// 120 characters, the most a stub's name holds: one more would be cut off.
const longStub = `${"x".repeat(114)} Marla`;

function seedDoc() {
  const doc = getWorldDoc(id);
  const text = doc.types.find((type) => type.shelf === "npc");
  text.fields.push({ id: "f_patron", name: "Patron", kind: "text", options: [], authorOnly: false, role: "" });
  const entry = (extra) => ({ typeId: "", folderId: "", canon: "canon", article: "", hiddenTruth: "", notes: "", fields: {}, aliases: [], tags: [], image: "", wfId: "", bindings: [], ...extra });
  doc.entries[marlaRef] = entry({ article: "Marla always marlas her ledgers. MARLA shouts.", hiddenTruth: "Marla sold the codes.", notes: "Play Marla as tired." });
  doc.entries[oswinRef] = entry({ article: "Oswin Grey pays Marla for silence.", fields: { f_patron: "Marla of the docks" } });
  doc.events = [{ id: "ev1", title: "Marla's trial", body: "The court tried Marla.", era: "", when: { calendarId: "", yearNum: null, year: "" }, refs: [], canon: "canon" }];
  doc.secrets = [{ id: "sec1", title: "Marla is the informer", subject: marlaRef, notes: "Marla wrote the letter.", knownBy: [], partyKnows: false }];
  doc.stubs = [
    { id: "st1", name: "Marla's brother", note: "Named by Marla.", source: "manual", status: "open" },
    { id: "st2", name: longStub, note: "", source: "manual", status: "open" },
  ];
  doc.maps = [{ id: "m1", name: "Marla's map", image: "", parentPinId: "", regions: [{ id: "rg1", name: "Marla's ward", points: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], color: "#c9a84c", ref: "", notes: "" }] }];
  doc.pins = [{ id: "p1", mapId: "m1", x: 0.5, y: 0.5, name: "Marla's stall", ref: "", linkedMapId: "", notes: "" }];
  saveWorldDoc(id, doc);
  // What the store reads back is what every later test compares with.
  return getWorldDoc(id);
}
seedDoc();

const text = (address, column) => readDocText(getWorldDoc(id), address, column);
const gm = { userId: seat.dm.id, storyteller: true, worldGroup: true };

await test("the document's texts are addressed one field at a time, and nothing else is writable", () => {
  const doc = getWorldDoc(id);
  const names = new Map([[marlaRef, "Marla"], [oswinRef, "Oswin Grey"]]);
  const texts = docTexts(doc, names);
  const at = (address, column) => texts.find((entry) => entry.id === address && entry.column === column);
  assert.equal(at(`entries/${marlaRef}`, "hiddenTruth").secret, true, "a hidden truth is the GM's alone");
  assert.equal(at(`entries/${marlaRef}`, "article").secret, false);
  assert.equal(at("secrets/sec1", "title").secret, true, "a secret is the GM's alone");
  assert.equal(at(`entries/${oswinRef}`, "fields.f_patron").value, "Marla of the docks", "a written field is read");
  assert.ok(at("maps/m1/regions/rg1", "name"), "a region of a map is read");
  assert.ok(at("pins/p1", "name"));
  assert.equal(writeDocText(doc, "secrets/sec1", "id", "x"), false, "an id is not a text");
  assert.equal(writeDocText(doc, "types/t1", "name", "x"), false, "a type is not a text");
  assert.equal(writeDocText(doc, "secrets/none", "title", "x"), false, "a row that is gone is not written");
  assert.equal(writeDocText(doc, `entries/${marlaRef}`, "wfId", "x"), false);
});

await test("the preview lists WorldForge as its own group, whole names only", () => {
  const preview = rename.previewRename(id, "person", marla.id, "Mirela", gm);
  assert.ok(!("error" in preview), preview.error);
  const group = preview.groups.find((entry) => entry.group === "world");
  assert.ok(group, "WorldForge's texts are a group of their own");
  // article 2 (Marla, MARLA; never "marlas"), hidden truth 1, notes 1,
  // Oswin's article 1 and field 1, event 2, secret 2, stub 2, map 1,
  // region 1, pin 1. The long stub would outgrow its field and is left.
  assert.equal(group.count, 15);
  assert.ok(group.samples.length > 0);
  assert.ok(group.samples.every((sample) => !/marlas/.test(sample.after) || /mirela/i.test(sample.after)));
});

await test("a seat that may not read the storyteller's secrets is never quoted one", () => {
  const lead = rename.previewRename(id, "person", marla.id, "Mirela", { userId: seat.dm.id, storyteller: false, worldGroup: true });
  const group = lead.groups.find((entry) => entry.group === "world");
  assert.equal(group.count, 15, "the secrets are still changed for everyone");
  assert.ok(group.quiet >= 1, "and the secret is counted as not quoted");
  const quoted = group.samples.map((sample) => `${sample.before} ${sample.after}`).join(" ");
  assert.doesNotMatch(quoted, /sold the codes|informer|wrote the letter|as tired/, "no hidden truth, note or secret in the sample lines");
});

await test("an app built before the group gets no group it has no words for", async () => {
  const old = await call(renameRoute, "POST", { kind: "person", id: marla.id, to: "Mirela" }, { campaignId: id });
  assert.equal(old.status, 200, JSON.stringify(old.json));
  assert.ok(!old.json.preview.groups.some((entry) => entry.group === "world"), "counted with the entries instead");
  const now = await call(renameRoute, "POST", { kind: "person", id: marla.id, to: "Mirela", worldGroup: true }, { campaignId: id });
  assert.equal(old.json.preview.total, now.json.preview.total, "the same changes either way");
  assert.ok(now.json.preview.groups.some((entry) => entry.group === "world"));
});

let renameId = "";
await test("the rename changes the document field by field, and the storyteller reads the new name", () => {
  assert.match(worldForPrompt(id, { text: "Marla Oswin Grey" }).block + JSON.stringify([...worldForPrompt(id, { text: "Marla Oswin Grey" }).npcNotes]), /Marla/);
  const done = rename.applyRename({ campaignId: id, kind: "person", id: marla.id, to: "Mirela", skip: [], userId: seat.dm.id, storyteller: true, worldGroup: true });
  assert.ok(!("error" in done), done.error);
  renameId = done.rename.id;
  assert.equal(text(`entries/${marlaRef}`, "article"), "Mirela always marlas her ledgers. MIRELA shouts.");
  assert.equal(text(`entries/${marlaRef}`, "hiddenTruth"), "Mirela sold the codes.");
  assert.equal(text(`entries/${marlaRef}`, "notes"), "Play Mirela as tired.");
  assert.equal(text(`entries/${oswinRef}`, "article"), "Oswin Grey pays Mirela for silence.");
  assert.equal(text(`entries/${oswinRef}`, "fields.f_patron"), "Mirela of the docks");
  assert.equal(text("events/ev1", "title"), "Mirela's trial");
  assert.equal(text("secrets/sec1", "title"), "Mirela is the informer");
  assert.equal(text("secrets/sec1", "notes"), "Mirela wrote the letter.");
  assert.equal(text("stubs/st1", "name"), "Mirela's brother");
  assert.equal(text("stubs/st2", "name"), longStub, "a name that would outgrow its field stays as written");
  assert.equal(text("maps/m1", "name"), "Mirela's map");
  assert.equal(text("maps/m1/regions/rg1", "name"), "Mirela's ward");
  assert.equal(text("pins/p1", "name"), "Mirela's stall");
  const doc = getWorldDoc(id);
  assert.deepEqual(readDoc(JSON.parse(JSON.stringify(doc))).secrets, doc.secrets, "the document still reads whole");
  assert.equal(doc.secrets[0].subject, marlaRef, "nothing but the texts moved");
  const told = worldForPrompt(id, { text: "Mirela Oswin Grey" });
  const all = told.block + JSON.stringify([...told.npcNotes]);
  assert.doesNotMatch(all.replace(longStub, ""), /\bMarla\b/, "the storyteller's world block no longer says the old name");
  assert.match(all, /Mirela/);
});

await test("undo puts the document back, and keeps a text edited since", () => {
  const doc = getWorldDoc(id);
  doc.entries[marlaRef].notes = "Play Mirela as tired, and wary.";
  saveWorldDoc(id, doc);
  const undone = rename.undoRename(id, renameId);
  assert.ok(!("error" in undone), undone.error);
  assert.equal(undone.kept, 1, "the edited notes keep their edit");
  assert.equal(text(`entries/${marlaRef}`, "article"), "Marla always marlas her ledgers. MARLA shouts.");
  assert.equal(text(`entries/${marlaRef}`, "notes"), "Play Mirela as tired, and wary.");
  assert.equal(text("secrets/sec1", "title"), "Marla is the informer");
  assert.equal(text("pins/p1", "name"), "Marla's stall");
});

await test("a group left out stays as written", () => {
  const done = rename.applyRename({ campaignId: id, kind: "person", id: marla.id, to: "Mirela", skip: ["world"], userId: seat.dm.id, storyteller: true, worldGroup: true });
  assert.ok(!("error" in done), done.error);
  assert.equal(text("events/ev1", "title"), "Marla's trial");
  rename.undoRename(id, done.rename.id);
});

await test("a cell that would outgrow its field is skipped by the plan", () => {
  const plan = renameLogic.planRename([{ group: "world", table: "world_forge", id: "stubs/a", column: "name", value: "Al", label: "", max: 3 }], "Al", "Alaric");
  assert.equal(plan.total, 0);
});

// ---- Part of and "located in" ----

const brindleRef = refOf("location", brindle.id);
const entityOf = (ref) => worldEntities(id).find((entry) => entry.ref === ref);
const parentOf = (ref) => entityOf(ref).inPlay.find((adapter) => adapter.field === "parent");
function link(row) {
  const doc = getWorldDoc(id);
  doc.links.push({ veracity: "known", oneway: false, rank: "", ...row });
  saveWorldDoc(id, doc);
}

await test("a place's located in link is offered as its Part of, and changes nothing until chosen", () => {
  assert.equal(parentOf(brindleRef), undefined, "nothing to review while no link speaks to it");
  link({ id: "l_in", from: brindleRef, to: refOf("location", vale.id), label: "located in" });
  const adapter = parentOf(brindleRef);
  assert.equal(adapter.current, null);
  assert.deepEqual(adapter.candidates.map((entry) => [entry.name, entry.state]), [["The Vale", "fills"]]);
  assert.equal(locations.getLocation(brindle.id).parentName ?? "", "", "the region map is not written by the link alone");
});

await test("choosing it files the place on the region map, by the map's own rules", async () => {
  const set = await call(playRoute, "POST", { field: "parent", link: "l_in" }, { campaignId: id, ref: brindleRef });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.equal(locations.getLocation(brindle.id).parentName, "The Vale");
  assert.equal(parentOf(brindleRef).candidates[0].state, "same");
  assert.equal(entityOf(brindleRef).table.partOf, "The Vale", "Part of reads on the entry");
  assert.equal(entityOf(refOf("location", vale.id)).table.parts, "Brindlemark", "and the bigger place lists its parts");
  // The Vale inside Brindlemark would be a loop: refused as the map refuses it.
  link({ id: "l_loop", from: refOf("location", vale.id), to: brindleRef, label: "located in" });
  const loop = await call(playRoute, "POST", { field: "parent", link: "l_loop" }, { campaignId: id, ref: refOf("location", vale.id) });
  assert.equal(loop.status, 400);
  assert.match(loop.json.error, /already part of/);
});

await test("Part of set on the region map shows on the entry, and a link that differs says which one play goes by", () => {
  const filed = locations.setLocationParent(id, brindle.id, "Stone Ford");
  assert.ok(!("error" in filed), filed.error);
  const adapter = parentOf(brindleRef);
  assert.equal(adapter.current.name, "Stone Ford", "play's answer is the region map's");
  assert.equal(adapter.candidates[0].state, "differs");
  assert.equal(entityOf(brindleRef).table.partOf, "Stone Ford");
  assert.equal(getWorldDoc(id).links.find((entry) => entry.id === "l_in").to, refOf("location", vale.id), "the link is kept as written");
});

await test("a false belief is never offered into play, and a Cast member's home is still its own answer", async () => {
  link({ id: "l_false", from: refOf("location", ford.id), to: refOf("location", vale.id), label: "located in", veracity: "believed" });
  assert.equal(parentOf(refOf("location", ford.id)).candidates[0].state, "false");
  const refused = await call(playRoute, "POST", { field: "parent", link: "l_false" }, { campaignId: id, ref: refOf("location", ford.id) });
  assert.equal(refused.status, 400);
  link({ id: "l_home", from: oswinRef, to: brindleRef, label: "located in" });
  assert.deepEqual(entityOf(oswinRef).inPlay.map((adapter) => adapter.field), ["home"]);
  const asParent = await call(playRoute, "POST", { field: "parent", link: "l_home" }, { campaignId: id, ref: oswinRef });
  assert.equal(asParent.status, 404, "a person is not part of a place");
});

// ---- A secret's clues travel with the secret ----

await test("a clue on a WorldForge secret arrives when only the World is brought in", () => {
  const secretOf = (title) => [{ id: "sec_codes", title, subject: "", notes: "", knownBy: [], partyKnows: false }];
  function workshopWith(title, clue) {
    const workshop = createWorkshop(seat.dm.id, { title: `${title} workshop` });
    const source = getWorldDoc(workshop.id);
    source.secrets = secretOf(title);
    saveWorldDoc(workshop.id, source);
    const made = insertStoryClue(workshop.id, { revelationId: "sec_codes", text: clue, target: null });
    assert.ok(!("error" in made), made.error);
    return workshop;
  }
  const harbour = workshopWith("The warden sold the codes", "The ledger has a page torn out");
  const onCard = insertStoryClue(harbour.id, { revelationId: "card_not_brought", text: "A clue on a board card", target: null });
  assert.ok(!("error" in onCard), onCard.error);
  const before = listStoryClues(id).length;
  const outcome = runContentImport({ sourceId: harbour.id, campaignId: id, selection: ["world"], houseRulesMode: "append" });
  assert.ok(!("error" in outcome), outcome.error);
  const arrived = getWorldDoc(id).secrets.find((secret) => secret.title === "The warden sold the codes");
  assert.ok(arrived, "the secret came with the World");
  const clues = listStoryClues(id).slice(before);
  assert.deepEqual(clues.map((clue) => clue.text), ["The ledger has a page torn out"], "its clue came with it, and a board card's clue did not");
  assert.equal(clues[0].revelationId, arrived.id, "pointing at the secret as this campaign holds it");
  assert.equal(clues[0].deliveredAt ?? null, null, "prep arrives ungiven");
  // A second import brings no second copy.
  runContentImport({ sourceId: harbour.id, campaignId: id, selection: ["world"], houseRulesMode: "append" });
  assert.equal(listStoryClues(id).length, before + 1);
  // Another workshop's secret under the same id is given a new one here; its
  // clue follows it there instead of landing on the first workshop's secret.
  const tower = workshopWith("The bell rings for the drowned", "Wet rope in the belfry");
  const second = runContentImport({ sourceId: tower.id, campaignId: id, selection: ["world"], houseRulesMode: "append" });
  assert.ok(!("error" in second), second.error);
  const bell = getWorldDoc(id).secrets.find((secret) => secret.title === "The bell rings for the drowned");
  assert.ok(bell && bell.id !== arrived.id, "the second secret has its own id here");
  assert.equal(listStoryClues(id).find((clue) => clue.text === "Wet rope in the belfry")?.revelationId, bell.id);
});

// ---- A place's state, each view seeing what it may ----

const state = (kind, heard) => ({ kind, factionId: "", factionName: "The Ash Company", why: "They came at night.", by: "gm", when: "", at: new Date().toISOString(), heard });

await test("View as a player shows a place's state only once the party has heard it", async () => {
  savePlaceRecord(id, brindle.id, state("razed", false), []);
  const unheard = await call(playerViewRoute, "GET", undefined, { campaignId: id });
  assert.equal(unheard.status, 200, JSON.stringify(unheard.json));
  assert.equal(unheard.json.places.find((place) => place.id === brindle.id).state, undefined, "a state the party has not heard is not in the players' view");
  savePlaceRecord(id, brindle.id, state("razed", false), [{ ...state("held", true) }]);
  const older = await call(playerViewRoute, "GET", undefined, { campaignId: id });
  assert.deepEqual(older.json.places.find((place) => place.id === brindle.id).state, { kind: "held", factionName: "The Ash Company" }, "they keep the last state they heard of");
  savePlaceRecord(id, brindle.id, state("razed", true), []);
  const heard = await call(playerViewRoute, "GET", undefined, { campaignId: id });
  assert.deepEqual(heard.json.places.find((place) => place.id === brindle.id).state, { kind: "razed", factionName: "The Ash Company" });
  assert.ok(!("why" in heard.json.places.find((place) => place.id === brindle.id).state), "only the state's name and faction, as the map's key says them");
});

await test("the pure view carries a state through and leaves a peaceful place bare", () => {
  const view = playerWorld({ lore: [], places: [{ id: "a", name: "A", visited: true, isCurrent: false, state: null }, { id: "b", name: "B", visited: false, isCurrent: false, state: { kind: "plagued", factionName: "", why: "x" } }], factions: [], npcs: [], secrets: [], atlas: { maps: [] }, maps: 0 });
  assert.deepEqual(view.places.map((place) => place.state), [undefined, { kind: "plagued", factionName: "" }]);
});

// ---- The WorldForge file says what it has no place for ----

await test("the export check counts what a WorldForge file cannot hold", async () => {
  const bare = createWorkshop(seat.dm.id, { title: "Bare workshop" });
  assert.deepEqual(outsideWorldFile(bare.id), { ranks: 0, values: 0, clocks: 0, clues: 0, loreKeys: 0 }, "a plain world is told nothing");
  const workshop = createWorkshop(seat.dm.id, { title: "Temple workshop" });
  factions.insertFaction(workshop.id, { name: "The Dawn Mother", blurb: "", kind: "deity", values: { honours: ["mercy"], abhors: [] }, ranks: [{ id: "r1", name: "Acolyte", at: 1 }, { id: "r2", name: "Dawnbringer", at: 2 }] });
  const clock = insertStoryClock(workshop.id, { name: "The flood rises", segments: 4, attachKind: "threat", attachId: "", fills: "", pace: "manual", placeEffect: null });
  assert.ok(!("error" in clock), clock.error);
  insertStoryClue(workshop.id, { revelationId: "any", text: "A wet footprint", target: null });
  getDatabase()
    .prepare(`INSERT INTO lore_entries (id, campaign_id, category, title, body, tags_json, pinned, visibility, priority, created_at, updated_at) VALUES (?, ?, 'other', 'The flood', 'It comes.', '[]', 0, 'party', 1, ?, ?)`)
    .run(`lore-${workshop.id}`, workshop.id, new Date().toISOString(), new Date().toISOString());
  const check = await call(exportRoute, "GET", undefined, { campaignId: workshop.id }, "http://test/?check=1");
  assert.equal(check.status, 200, JSON.stringify(check.json));
  assert.deepEqual(check.json.outside, { ranks: 2, values: 1, clocks: 1, clues: 1, loreKeys: 1 }, JSON.stringify(check.json.outside));
  assert.ok(Array.isArray(check.json.scenes), "the storyboard's own losses are still listed");
});

// ---- The World tab and the Codex open each other ----

await test("each asks the other to open on one entry, once", async () => {
  const store = new Map();
  globalThis.sessionStorage = { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => void store.set(key, String(value)), removeItem: (key) => void store.delete(key) };
  const place = await import("../src/app/workshop/world/table-place.ts");
  place.keepWorldEntry("c1", "npc:abc");
  assert.deepEqual(JSON.parse(store.get(place.worldPlaceKey("c1"))), { view: "wiki", entry: "npc:abc" }, "the World tab opens on the entry's page");
  assert.equal(place.codexAsked("c1"), false);
  place.askCodexEntry("c1", { kind: "place", id: "loc1" });
  assert.equal(place.codexAsked("c1"), true);
  assert.deepEqual(place.takeCodexAsk("c1"), { kind: "place", id: "loc1" });
  assert.equal(place.takeCodexAsk("c1"), null, "a later visit to the Codex opens on its list");
  store.set("odm:codex-open:c1", JSON.stringify({ kind: "faction", id: "x" }));
  assert.equal(place.takeCodexAsk("c1"), null, "only a person or a place is a Codex entry");
  delete globalThis.sessionStorage;
  assert.equal(place.takeCodexAsk("c1"), null, "a browser with no storage opens the Codex on its list");
});

// ---- The Timeline asks the Story tab for a chapter ----

await test("the Timeline asks for one chapter, and the Story tab takes it once", async () => {
  const store = new Map();
  globalThis.sessionStorage = { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => void store.set(key, String(value)), removeItem: (key) => void store.delete(key) };
  const heard = [];
  globalThis.window = { dispatchEvent: (event) => void heard.push(event.type) };
  const place = await import("../src/app/workshop/world/table-place.ts");
  assert.equal(place.storyChapterAsked("c1"), false);
  assert.equal(place.takeStoryChapterAsk("c1"), null, "nothing asked, nothing opened");
  place.askStoryChapter("c1", "ch3");
  assert.deepEqual(heard, ["ogm:story-chapter-asked"], "a Story tab on screen is told at once");
  assert.equal(place.storyChapterAsked("c1"), true);
  assert.equal(place.storyChapterAsked("c2"), false, "the ask is one campaign's");
  assert.equal(place.codexAsked("c1"), false, "and is not an ask of the Codex");
  place.askStoryChapter("c1", "ch1");
  assert.equal(place.takeStoryChapterAsk("c1"), "ch1", "the last chapter asked for is the one opened");
  assert.equal(place.takeStoryChapterAsk("c1"), null, "a later visit to the Story tab opens nothing");
  assert.equal(place.storyChapterAsked("c1"), false);
  store.set("odm:story-chapter-open:c1", "");
  assert.equal(place.takeStoryChapterAsk("c1"), null, "an empty ask names no chapter");
  assert.equal(place.storyChapterAsked("c1"), false, "and is cleared");
  delete globalThis.sessionStorage;
  place.askStoryChapter("c1", "ch2");
  assert.equal(heard.length, 3, "a browser with no storage still turns to the Story tab");
  assert.equal(place.takeStoryChapterAsk("c1"), null, "which opens as it always did");
  delete globalThis.window;
  place.askStoryChapter("c1", "ch2");
});

await finish();
