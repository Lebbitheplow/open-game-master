// Leaving a World Health finding (src/lib/worldforge/silence.ts), against
// the database and the world route. A workshop holds one finding of every
// kind. Each is left through the editor's own save (row operations on
// PATCH /world), by two editors at once; the answer lists them apart and
// counts none. A silence is forgotten, in the answer and in the stored
// document, once its finding is gone, and only where the whole world is in
// hand: a save of one entry and a reader that is not the editor leave the
// list as it is. Then the paths a world travels by: a copy into a table
// (the same step a sequel takes, runContentImport), a second copy whose
// event must take a new id, a copy that leaves the factions behind, a
// workshop bundle, and a WorldForge file out and in again.
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-world-health-silence");

const { mintSession } = await import("../src/lib/auth.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { createWorldEntity, deleteWorldEntity, getWorldDoc, patchWorldDoc, updateWorldEntity, worldCounts, worldView } = await import("../src/lib/db/world-forge.ts");
const { exportWorldForge, importWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { exportWorkshopBundle } = await import("../src/lib/db/workshop-bundle-export.ts");
const { importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");
const { worldHealth } = await import("../src/lib/worldforge/health.ts");
const { docOps } = await import("../src/lib/worldforge/ops.ts");
const { findingId } = await import("../src/lib/worldforge/silence.ts");

const world = await openWorld();
const author = world.owner;

async function call(method, campaignId, body) {
  globalThis.__odmTestToken = mintSession(author.id).token;
  const route = await import(pathToFileURL(path.join(import.meta.dirname, "../src/app/api/campaigns/[campaignId]/world/route.ts")).href);
  const response = await route[method](new Request("http://localhost/x", { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), { params: Promise.resolve({ campaignId }) });
  assert.equal(response.status, 200, `${method} /world answered ${response.status}`);
  return response.json();
}

const year = (yearNum) => ({ calendarId: "", yearNum, year: "" });
const KINDS = ["dies-before-born", "event-outside-life", "born-before-parent", "empty-place", "empty-faction", "unkept-secret", "blank-fields"];

// A workshop with one finding of every kind, and the ref of each entry.
function saltCoast(title) {
  const id = createWorkshop(author.id, { title }).id;
  const make = (typeId, name, more = {}) => {
    const made = createWorldEntity(id, { typeId, name, ...more });
    assert.ok(made.entity, made.error);
    return made.entity.ref;
  };
  const refs = {
    maren: make("t_character", "Maren", { fields: { f_born: year(120), f_died: year(90), f_species: "Human" } }),
    kit: make("t_character", "Kit", { fields: { f_born: year(80), f_died: year(140), f_species: "Human" } }),
    gull: make("t_location", "Gullhaven", { fields: { f_ruler: "The harbour council" } }),
    crew: make("t_faction", "The Tallow Crew", { fields: { f_seat: "The old chandlery" } }),
    relic: make("t_artifact", "The Brass Gull"),
  };
  patchWorldDoc(id, {
    links: [{ id: "l_parent", from: refs.maren, to: refs.kit, label: "parent of", veracity: "known", oneway: false, rank: "" }],
    events: [{ id: "ev_founding", title: "The founding", body: "", era: "", when: year(60), refs: [refs.kit], canon: "canon" }],
    secrets: [{ id: "sec_codes", title: "The warden sold the codes", subject: "", notes: "", knownBy: [], partyKnows: false }],
  });
  return { id, refs };
}

const healthOf = (view) => worldHealth(view.doc, view.entities);
const shown = (health) => [...health.contradictions, ...health.looseEnds].flatMap((group) => group.findings);
const silenceFor = (finding) => ({ id: finding.id, ...finding.key });
const kinds = (rows) => rows.map((row) => row.kind).sort();
const stored = (id) => getWorldDoc(id).silences;
// Leaves every finding the workshop shows, the way the editor saves.
async function leaveAll(id) {
  const seen = await call("GET", id);
  const ops = docOps(seen.doc, { silences: [...seen.doc.silences, ...shown(healthOf(seen)).map(silenceFor)] });
  return call("PATCH", id, { ops });
}
// What a world that received silences shows and leaves, by kind.
function landed(id) {
  const view = worldView(id);
  const health = healthOf(view);
  for (const silence of view.doc.silences) {
    assert.equal(findingId(silence), silence.id, "a silence's id is built from its parts");
    for (const ref of silence.refs) assert.ok(view.entities.some((entity) => entity.ref === ref), `${silence.id} names an entry of this world`);
  }
  return { left: kinds(health.left), shown: kinds(shown(health)), silences: view.doc.silences };
}

await test("every kind of finding is left through the editor's save, and none is counted", async () => {
  const { id } = saltCoast("Leave every kind");
  const before = await call("GET", id);
  assert.deepEqual(kinds(shown(healthOf(before))), [...KINDS].sort(), "the workshop starts with one finding of every kind");
  assert.deepEqual(before.doc.silences, []);
  const after = await leaveAll(id);
  assert.equal(after.conflicts, undefined);
  const health = healthOf(after);
  assert.deepEqual(kinds(health.left), [...KINDS].sort());
  assert.deepEqual(health.counts, { contradictions: 0, looseEnds: 0 });
  assert.deepEqual(kinds(stored(id)), [...KINDS].sort(), "the choice is in the world's document");
  // Bringing one back is one row removed.
  const dies = after.doc.silences.find((silence) => silence.kind === "dies-before-born");
  const back = await call("PATCH", id, { ops: docOps(after.doc, { silences: after.doc.silences.filter((silence) => silence !== dies) }) });
  assert.deepEqual(healthOf(back).counts, { contradictions: 1, looseEnds: 0 });
  assert.equal(stored(id).length, 6);
});

await test("two editors who each leave a finding from the same page both keep theirs", async () => {
  const { id } = saltCoast("Two editors");
  const seen = await call("GET", id);
  const [first, second] = shown(healthOf(seen)).map(silenceFor);
  await call("PATCH", id, { ops: docOps(seen.doc, { silences: [first] }) });
  const answer = await call("PATCH", id, { ops: docOps(seen.doc, { silences: [second] }) });
  assert.equal(answer.conflicts, undefined);
  assert.deepEqual(stored(id).map((silence) => silence.id).sort(), [first.id, second.id].sort());
  // What is not a silence is not kept as one, sent as rows or as a slice.
  await call("PATCH", id, { ops: { silences: { upsert: [{ row: { id: "x", kind: "tidy-world", refs: [], row: "" }, base: null }], remove: [] } } });
  assert.equal(stored(id).length, 2);
  await call("PATCH", id, { silences: [first, "place:location:nowhere", { kind: "empty-place", refs: ["nowhere"], row: "" }] });
  assert.deepEqual(stored(id).map((silence) => silence.id), [first.id]);
});

await test("a silence is forgotten once its finding is gone, and the finding shows again when it returns", async () => {
  const { id, refs } = saltCoast("Forgetting");
  await leaveAll(id);
  // Maren's dates put right in her entry. That save sees one entry, not
  // the world, so it forgets nothing; neither does a reader that is not
  // the editor.
  assert.ok(updateWorldEntity(id, refs.maren, { fields: { f_born: year(40), f_died: year(90), f_species: "Human" } }).entity);
  assert.equal(stored(id).length, 7, "a save of one entry leaves the list alone");
  worldView(id);
  worldCounts(id);
  assert.equal(stored(id).length, 7, "a read that is not the editor's leaves the list alone");
  // The editor's next answer has the whole world in hand: the two findings
  // about Maren are gone, and so are their silences, stored and sent.
  const answer = await call("GET", id);
  const gone = ["born-before-parent", "dies-before-born"];
  assert.deepEqual(kinds(answer.doc.silences), [...KINDS].sort().filter((kind) => !gone.includes(kind)));
  assert.deepEqual(kinds(stored(id)), kinds(answer.doc.silences));
  assert.deepEqual(healthOf(answer).counts, { contradictions: 0, looseEnds: 0 });
  // The same mistake made again is a finding again, not one left alone.
  assert.ok(updateWorldEntity(id, refs.maren, { fields: { f_born: year(120), f_died: year(90), f_species: "Human" } }).entity);
  const again = await call("GET", id);
  assert.deepEqual(kinds(shown(healthOf(again))), gone);
  assert.deepEqual(healthOf(again).counts, { contradictions: 2, looseEnds: 0 });
  assert.equal(stored(id).length, 5);
  // A lean answer forgets as the whole one does: the secret gets a keeper.
  const secrets = getWorldDoc(id).secrets.map((secret) => ({ ...secret, knownBy: [refs.kit] }));
  patchWorldDoc(id, { secrets });
  globalThis.__odmTestToken = mintSession(author.id).token;
  const route = await import(pathToFileURL(path.join(import.meta.dirname, "../src/app/api/campaigns/[campaignId]/world/route.ts")).href);
  const lean = await (await route.GET(new Request("http://localhost/x?lean=1"), { params: Promise.resolve({ campaignId: id }) })).json();
  assert.ok(!lean.doc.silences.some((silence) => silence.kind === "unkept-secret"));
  assert.equal(stored(id).length, 4);
  // An entry deleted takes its silence with it at once.
  assert.ok(deleteWorldEntity(id, refs.gull));
  assert.ok(!stored(id).some((silence) => silence.kind === "empty-place"));
});

await test("a finding that changes stays left alone and says what it is now, and the longest id is brought back", async () => {
  const { id, refs } = saltCoast("Changing");
  await leaveAll(id);
  assert.ok(updateWorldEntity(id, refs.maren, { fields: { f_born: year(130), f_died: year(90), f_species: "Human" } }).entity);
  const seen = await call("GET", id);
  assert.deepEqual(healthOf(seen).counts, { contradictions: 0, looseEnds: 0 }, "the same finding about the same entry is still left");
  assert.equal(healthOf(seen).left.find((finding) => finding.kind === "dies-before-born").years, 40, "and the fold reads the dates as they are");
  // Two refs make the longest id a silence has, longer than a row's own cap.
  const parent = seen.doc.silences.find((silence) => silence.kind === "born-before-parent");
  assert.ok(parent.id.length > 80, parent.id);
  const back = await call("PATCH", id, { ops: docOps(seen.doc, { silences: seen.doc.silences.filter((silence) => silence !== parent) }) });
  assert.deepEqual(healthOf(back).counts, { contradictions: 1, looseEnds: 0 });
});

await test("a copy into a table takes the silences along, on the copies' own refs", async () => {
  const { id, refs } = saltCoast("Copy out");
  await leaveAll(id);
  const table = await openWorld();
  const copied = runContentImport({ sourceId: id, campaignId: table.campaignId, selection: ["npcs", "locations", "factions", "lore", "world"], houseRulesMode: "replace" });
  assert.ok(!("error" in copied), copied.error);
  const there = landed(table.campaignId);
  assert.deepEqual(there.left, [...KINDS].sort());
  assert.deepEqual(there.shown, []);
  assert.ok(!there.silences.some((silence) => silence.refs.some((ref) => Object.values(refs).includes(ref))), "no silence still names the workshop's own entries");
  // Copied again, nothing is doubled.
  runContentImport({ sourceId: id, campaignId: table.campaignId, selection: ["npcs", "locations", "factions", "lore", "world"], houseRulesMode: "replace" });
  assert.equal(stored(table.campaignId).length, 7);
});

await test("a second world whose event must take a new id keeps its silence on that event", async () => {
  const one = saltCoast("First coast");
  const two = saltCoast("Second coast");
  await leaveAll(one.id);
  await leaveAll(two.id);
  const table = await openWorld();
  for (const source of [one, two]) {
    const copied = runContentImport({ sourceId: source.id, campaignId: table.campaignId, selection: ["npcs", "locations", "factions", "lore", "world"], houseRulesMode: "replace" });
    assert.ok(!("error" in copied), copied.error);
  }
  const doc = getWorldDoc(table.campaignId);
  assert.equal(doc.events.length, 2, "both worlds' events are here");
  const about = doc.silences.filter((silence) => silence.kind === "event-outside-life");
  assert.deepEqual(about.map((silence) => silence.row).sort(), doc.events.map((event) => event.id).sort(), "each event's silence names the id that event has here");
  for (const silence of about) assert.deepEqual(silence.refs, doc.events.find((event) => event.id === silence.row).refs);
  assert.equal(doc.silences.filter((silence) => silence.kind === "unkept-secret").length, doc.secrets.length);
  assert.deepEqual(healthOf(worldView(table.campaignId)).counts, { contradictions: 0, looseEnds: 0 });
});

await test("a copy that leaves the factions behind drops the silence about one", async () => {
  const { id } = saltCoast("No factions");
  await leaveAll(id);
  const table = await openWorld();
  const copied = runContentImport({ sourceId: id, campaignId: table.campaignId, selection: ["npcs", "locations", "lore", "world"], exclude: ["factions"], houseRulesMode: "replace" });
  assert.ok(!("error" in copied), copied.error);
  assert.deepEqual(landed(table.campaignId).left, [...KINDS].sort().filter((kind) => kind !== "empty-faction"));
});

await test("a workshop bundle carries the silences to the workshop it opens as", async () => {
  const { id } = saltCoast("Bundle out");
  await leaveAll(id);
  const out = exportWorkshopBundle(id, { name: "Salt coast", blurb: "One of each.", inspiredBy: "Original work" });
  assert.ok(!("error" in out), out.error);
  const parsed = readBundle(JSON.stringify(out.bundle));
  assert.ok(!("error" in parsed), parsed.error);
  const { workshopId } = importWorkshopBundle(author.id, parsed.bundle);
  const there = landed(workshopId);
  assert.deepEqual(there.left, [...KINDS].sort());
  assert.deepEqual(there.shown, []);
});

await test("a WorldForge file carries the silences out and in again", async () => {
  const { id } = saltCoast("File out");
  await leaveAll(id);
  const file = JSON.parse(JSON.stringify(exportWorldForge(id)));
  assert.equal(file.odmHealthSilences.length, 7);
  const fresh = createWorkshop(author.id, { title: "File in" }).id;
  const result = importWorldForge(fresh, { id: author.id }, file);
  assert.ok(!("error" in result), result.error);
  const there = landed(fresh);
  assert.deepEqual(there.left, [...KINDS].sort());
  assert.deepEqual(there.shown, []);
  // A world with nothing left writes no such key, and a file whose list is
  // not one brings nothing.
  const plain = saltCoast("Plain file");
  assert.equal("odmHealthSilences" in exportWorldForge(plain.id), false);
  const odd = createWorkshop(author.id, { title: "Odd file" }).id;
  assert.ok(!("error" in importWorldForge(odd, { id: author.id }, { ...file, odmHealthSilences: [{ kind: "empty-place", entityIds: ["nobody"] }, "junk", { kind: "tidy-world" }] })));
  assert.deepEqual(stored(odd), []);
});

finish();
