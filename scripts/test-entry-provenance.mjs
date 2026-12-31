// Where a homebrew or bestiary entry came from (src/lib/provenance): read
// back through its schema whatever carried it, kept by every save (its
// origin stays, a model's part is never unsaid), carried by duplicates,
// versions and workshop bundles both ways, and an entry brought in with no
// known licence makes a bundle that carries it its owner's own. Old bundles
// with no provenance still open, and their entries stay shareable.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-entry-provenance");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "odm-provenance-"));
process.chdir(scratch);

const world = await openWorld();
const logic = await import("../src/lib/provenance/provenance-logic.ts");
const { bundleProvenance } = await import("../src/lib/provenance/bundle-provenance-logic.ts");
const { createHomebrew, updateHomebrew, getHomebrew } = await import("../src/lib/db/homebrew.ts");
const { updateHomebrewCarried } = await import("../src/lib/db/homebrew-rename.ts");
const { listVersions } = await import("../src/lib/db/homebrew-versions.ts");
const { normalizeHomebrewData } = await import("../src/lib/homebrew/gear.ts");
const { createHomebrewMonster, updateHomebrewMonster, getHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { exportWorkshopBundle, importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { privateSourceOf } = await import("../src/lib/db/private-sources.ts");
const { workshopPrivateSource } = await import("../src/lib/db/workshop-bundle-export.ts");
const { listHomebrew } = await import("../src/lib/db/homebrew.ts");
const { textKey } = await import("../src/lib/language/text-logic.ts");
const { insertLoreEntry } = await import("../src/lib/db/lore.ts");

const pasted = () => logic.importedProvenance({ format: logic.IMPORT_FORMATS.paste, at: "2026-12-20T09:00:00.000Z" });

await test("A provenance is read through its schema: an unknown origin is none, an unknown licence and a script address are dropped, the names trimmed.", () => {
  assert.equal(logic.readProvenance({ origin: "stolen" }), null);
  assert.equal(logic.readProvenance("made"), null);
  const read = logic.readProvenance({ origin: "imported", licence: "mine-all-mine", url: "javascript:alert(1)", authors: ["  Ada ", "", "Ada", "Brn"], ai: "yes", source: "  The   Forum  " });
  assert.deepEqual(read, { origin: "imported", authors: ["Ada", "Brn"], source: "The Forum" });
  assert.equal(logic.readProvenance({ origin: "made", url: "https://example.org/brew" }).url, "https://example.org/brew");
});

await test("A save keeps where the entry came from: its origin and file stay, its credit is the save's, and a model's part is never unsaid.", () => {
  const stored = { ...pasted(), ai: true };
  const merged = logic.mergeProvenance(stored, { origin: "made", licence: "own", authors: ["Me"], ai: false });
  assert.equal(merged.origin, "imported");
  assert.equal(merged.format, "pasted text");
  assert.equal(merged.licence, "own");
  assert.deepEqual(merged.authors, ["Me"]);
  assert.equal(merged.ai, true);
  // A save that sends none (an older app) keeps the stored one whole.
  assert.deepEqual(logic.mergeProvenance(stored, undefined), stored);
  // An entry from before takes what the save sends.
  assert.deepEqual(logic.mergeProvenance(undefined, { origin: "made" }), { origin: "made" });
});

await test("Brought in with no known licence is private; the author's own work, an open licence, made here or copied from SRD 5.1 is not, nor an import that never said.", () => {
  assert.ok(logic.isPrivateProvenance(pasted()));
  assert.ok(logic.isPrivateProvenance(logic.convertedProvenance({ format: "5etools JSON" })));
  assert.ok(!logic.isPrivateProvenance({ ...pasted(), licence: "own" }));
  assert.ok(!logic.isPrivateProvenance({ ...pasted(), licence: "cc-by-4.0" }));
  assert.ok(!logic.isPrivateProvenance({ origin: "imported", format: "workshop bundle" }));
  assert.ok(!logic.isPrivateProvenance(logic.madeHere()));
  assert.ok(!logic.isPrivateProvenance(logic.draftedProvenance()));
});

await test("A new entry is made here unless it says otherwise; a catalog copy is copied from SRD 5.1 or its pack document.", () => {
  assert.deepEqual(logic.provenanceForCreate({ desc: "" }), { origin: "made" });
  assert.deepEqual(logic.provenanceForCreate({ copiedFrom: { name: "Dagger", source: "bundled" } }), { origin: "copied", from: "SRD 5.1", licence: "cc-by-4.0" });
  assert.deepEqual(logic.provenanceForCreate({ copiedFrom: { name: "Bog Imp", source: "published", document: "Tome of Beasts" } }), { origin: "copied", from: "Tome of Beasts" });
  assert.deepEqual(logic.provenanceForCreate({ provenance: pasted() }), pasted());
  assert.equal(logic.licenceFromText("Open Gaming License"), "ogl-1.0a");
  assert.equal(logic.licenceFromText("Creative Commons Attribution 4.0 International License"), "cc-by-4.0");
  assert.equal(logic.licenceFromText("ORC License"), "orc");
  assert.equal(logic.licenceFromText("All rights reserved"), null);
});

await test("The line an entry shows names where it came from, its credit and licence, and a model's part.", () => {
  assert.equal(logic.provenanceLine({ ...pasted(), ai: true, authors: ["Ada"], licence: "own" }), "Imported from pasted text · Ada · licence The author's own work · a model wrote part of it");
  assert.equal(logic.provenanceLine(logic.draftedProvenance()), "Drafted by a model");
  assert.equal(logic.provenanceLine({ origin: "imported", format: "Word document", file: "notes.docx", licence: "unknown" }), "Imported from notes.docx (Word document) · licence Unknown");
});

await test("Every kind's normalizer keeps the provenance its data carries and drops one that is not.", () => {
  for (const [kind, data] of [
    ["item", { desc: "A lantern.", itemKind: "gear" }],
    ["spell", { desc: "A spark.", level: 0, school: "evocation" }],
    ["feat", { desc: "Quick." }],
  ]) {
    const kept = normalizeHomebrewData(kind, { ...data, provenance: { ...pasted(), extra: 1 } }, "Thing");
    assert.deepEqual(kept.data.provenance, pasted(), `${kind} lost its provenance`);
    const dropped = normalizeHomebrewData(kind, { ...data, provenance: { origin: "nowhere" } }, "Thing");
    assert.equal(dropped.data.provenance, undefined);
  }
});

const owner = world.owner;
let pastedItem;
await test("The shelf keeps a pasted entry's provenance through saves that send none, saves that try to change its origin, and makes no version for it alone.", () => {
  pastedItem = createHomebrew(owner.id, { kind: "item", name: "Lantern of the Patient Watch", data: { desc: "A lantern.", itemKind: "gear", provenance: pasted() } });
  assert.deepEqual(getHomebrew(owner.id, pastedItem.id).data.provenance, pasted());
  updateHomebrew(owner.id, pastedItem.id, { data: { desc: "A brass lantern.", itemKind: "gear" } });
  assert.deepEqual(getHomebrew(owner.id, pastedItem.id).data.provenance, pasted());
  updateHomebrew(owner.id, pastedItem.id, { data: { desc: "A brass lantern.", itemKind: "gear", provenance: { origin: "made", ai: true } } });
  const after = getHomebrew(owner.id, pastedItem.id).data.provenance;
  assert.equal(after.origin, "imported");
  assert.equal(after.ai, true);
  const versions = listVersions(pastedItem.id).length;
  updateHomebrewCarried(owner.id, pastedItem.id, { data: { ...getHomebrew(owner.id, pastedItem.id).data, provenance: { origin: "made", ai: false, licence: "unknown" } } });
  assert.equal(listVersions(pastedItem.id).length, versions, "a provenance-only save kept a version");
  assert.equal(getHomebrew(owner.id, pastedItem.id).data.provenance.ai, true);
});

await test("A duplicate carries the chain: what it was copied from and where the original came from.", () => {
  const original = getHomebrew(owner.id, pastedItem.id);
  const copy = createHomebrew(owner.id, { kind: "item", name: "Lantern Variant", data: { ...original.data, copiedFrom: { name: original.name, source: "homebrew", slug: `homebrew:${original.id}` } } }, { provenance: logic.provenanceForCreate(original.data) });
  assert.equal(copy.data.provenance.origin, "imported");
  assert.equal(copy.data.provenance.ai, true);
  assert.equal(copy.data.copiedFrom.name, original.name);
});

let drafted;
await test("A bestiary monster keeps its provenance through an edit that sends none, and says a model drafted it.", () => {
  drafted = createHomebrewMonster(owner.id, draftFromCr("Bog Lurker", 2), "", {}, logic.draftedProvenance());
  assert.deepEqual(getHomebrewMonster(owner.id, drafted.id).provenance, { origin: "drafted", ai: true });
  updateHomebrewMonster(owner.id, drafted.id, { ...drafted.draft, name: "Bog Lurker" }, "Lurks.");
  assert.deepEqual(getHomebrewMonster(owner.id, drafted.id).provenance, { origin: "drafted", ai: true });
});

let exported;
await test("A bundle carries each entry's provenance, says which a model wrote part of, and is marked its owner's own while it carries one with no known licence.", () => {
  const workshop = createWorkshop(owner.id, { title: "Patient Watch" });
  const result = exportWorkshopBundle(workshop.id, { name: "Patient Watch", blurb: "x", inspiredBy: "x", shelf: "all" });
  assert.ok(result.bundle, result.error);
  exported = result;
  const lantern = result.bundle.homebrew.find((entry) => entry.name === "Lantern of the Patient Watch");
  assert.equal(lantern.data.provenance.format, "pasted text");
  const monster = result.bundle.monsters.find((entry) => entry.name === "Bog Lurker");
  assert.deepEqual(monster.provenance, { origin: "drafted", ai: true });
  assert.ok(result.shelf.private.includes("Lantern of the Patient Watch"));
  assert.ok(result.shelf.drafted.includes("Bog Lurker"));
  assert.match(result.bundle.privateSource, /no known licence: .*Lantern of the Patient Watch/);
  // The world pack and plugin checks read the same mark, for a workshop
  // that uses the entry (they read only what it uses).
  assert.equal(workshopPrivateSource(workshop.id), "");
  insertLoreEntry({ campaignId: workshop.id, category: "other", title: "The watch", body: "The keeper carries the Lantern of the Patient Watch.", tags: [] });
  assert.match(workshopPrivateSource(workshop.id), /no known licence/);
  const rows = bundleProvenance(result.bundle);
  assert.ok(rows.some((row) => row.name === "Bog Lurker" && row.provenance.origin === "drafted"));
});

await test("Opening the bundle elsewhere keeps every entry's provenance and marks the new workshop for its owner's own use.", () => {
  const read = readBundle(JSON.stringify(exported.bundle));
  assert.ok(!("error" in read), read.error);
  const other = world.addUser("reader");
  const landed = importWorkshopBundle(other.id, read.bundle, { isAdmin: true });
  assert.ok(!("error" in landed), landed.error);
  const shelf = listHomebrew(other.id);
  const lantern = shelf.find((entry) => textKey(entry.name) === textKey("Lantern of the Patient Watch"));
  assert.equal(lantern.data.provenance.origin, "imported");
  const lurker = shelf.find((entry) => entry.kind === "monster" && entry.name === "Bog Lurker");
  assert.deepEqual(lurker.data.provenance, { origin: "drafted", ai: true });
  assert.ok(privateSourceOf(landed.workshopId));
});

await test("Once the author gives it a licence, the same bundle is free to share.", () => {
  const entry = getHomebrew(owner.id, pastedItem.id);
  updateHomebrew(owner.id, pastedItem.id, { data: { ...entry.data, provenance: { ...entry.data.provenance, licence: "own" } } });
  for (const item of listHomebrew(owner.id).filter((row) => row.data.provenance?.licence === "unknown")) {
    updateHomebrew(owner.id, item.id, { data: { ...item.data, provenance: { ...item.data.provenance, licence: "cc-by-4.0" } } });
  }
  const workshop = createWorkshop(owner.id, { title: "Free to share" });
  const result = exportWorkshopBundle(workshop.id, { name: "Free", blurb: "x", inspiredBy: "x", shelf: "all" });
  assert.equal(result.bundle.privateSource, "");
  assert.deepEqual(result.shelf.private, []);
});

await test("A bundle from before provenance opens as it always did, its entries without a provenance and free to share.", () => {
  const old = {
    kind: "odm.workshop",
    version: 1,
    manifest: { name: "Old Vault", blurb: "x", version: "1.0.0", author: "", homepage: "", inspiredBy: "Original", rightsHolder: "" },
    genre: "high_fantasy",
    theme: "",
    premise: "",
    targetParty: { size: 4, level: 1 },
    houseRulesText: "",
    variantRules: {},
    monsters: [{ name: "Old Gnawer", desc: "", stats: draftFromCr("Old Gnawer", 1).stats, extraDamagePerRound: 0 }],
    homebrew: [{ kind: "item", name: "Old Key", data: { desc: "A key.", itemKind: "gear" } }],
  };
  const read = readBundle(JSON.stringify(old));
  assert.ok(!("error" in read), read.error);
  const other = world.addUser("old-reader");
  const landed = importWorkshopBundle(other.id, read.bundle, { isAdmin: true });
  assert.ok(!("error" in landed), landed.error);
  const shelf = listHomebrew(other.id);
  assert.equal(shelf.find((entry) => entry.name === "Old Key").data.provenance, undefined);
  assert.equal(shelf.find((entry) => entry.name === "Old Gnawer").data.provenance, undefined);
  assert.equal(privateSourceOf(landed.workshopId), "");
});

await test("An entry marked as a published book's says so, one marked by an older version too, so no export or collection hands it on as its owner's own work.", async () => {
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { markPrivateEntries } = await import("../src/lib/db/private-sources.ts");
  const { exportEntriesOf, entryStatus } = await import("../src/lib/entry-export/shelf-entries-logic.ts");
  const { collectionBook } = await import("../src/lib/book/book-collection-logic.ts");
  const owner = world.owner.id;
  const entry = (name, data = {}) => createHomebrew(owner, { kind: "item", name, data: { desc: `${name}.`, ...data } }).id;
  const landed = entry("Sunken Bell");
  const older = entry("Drowned Lantern");
  const copied = entry("Plain Rope", { copiedFrom: { name: "Rope", source: "bundled" } });
  const licensed = entry("Open Hook", { provenance: { origin: "imported", licence: "cc-by-4.0" } });
  const db = getDatabase();
  // An older version kept neither where an entry came from nor the pass that says it.
  for (const id of [landed, older]) db.prepare("UPDATE homebrew_entries SET data_json = json_remove(data_json, '$.provenance') WHERE id = ?").run(id);
  db.prepare("INSERT INTO private_homebrew (entry_id, source, created_at) VALUES (?, ?, ?)").run(older, "The Sunken Mill (mill.pdf)", "2026-11-10T00:00:00.000Z");
  db.prepare("DELETE FROM app_settings WHERE key = 'private_entries_told'").run();
  const { ensureSchema } = await import("../src/lib/db/schema/index.ts");
  ensureSchema(db);
  markPrivateEntries([landed, copied, licensed], "The Sunken Mill (mill.pdf)");
  const shelf = exportEntriesOf(listHomebrew(owner)).filter((row) => [landed, older, copied, licensed].includes(row.id));
  assert.deepEqual(shelf.map((row) => [row.name, entryStatus(row, "pdf").state]), [["Drowned Lantern", "refused"], ["Open Hook", "ready"], ["Plain Rope", "ready"], ["Sunken Bell", "refused"]]);
  assert.deepEqual(collectionBook(shelf, { title: "Mine", author: "Me" }).entries.map((row) => row.name).sort(), ["Open Hook", "Plain Rope"]);
  assert.equal(getHomebrew(owner, landed).data.provenance.source, "The Sunken Mill (mill.pdf)");
});

finish();
