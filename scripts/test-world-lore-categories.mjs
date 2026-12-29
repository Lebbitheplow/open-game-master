// Issue 1267: every lore entry written in the creator's World Lore (or the
// Lore panel, or by the DM) read as Other in the World wiki, whatever its
// category, because an entry with no WorldForge type read as the plainest
// lore type. A lore entry now files under its row's category: the world's
// plain type for it, which a world kept before gets once. A wiki edit no
// longer pins an entry to Other, a type moved to another category takes
// its entries' rows along, the WorldForge file names the same type, and an
// entry's page lists a link added from the other end with its own links
// when the link's words have a mirror.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-world-lore-categories");
const { typeFor, defaultTypes, loreDeityType, readDoc, LORE_CATEGORIES, LINK_LABELS, LINK_MIRRORS } = await import("../src/lib/worldforge/model.ts");
const { entryLinks } = await import("../src/lib/worldforge/web.ts");
const { worldView, updateWorldEntity, patchWorldDoc, getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
const { exportWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { insertLoreEntry, updateLoreEntry, getLoreEntry } = await import("../src/lib/db/lore.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");

const world = await openWorld();
const author = world.addUser("lore-author");

// The world as an author of the issue's table sees it.
const shown = (shop, id) => {
  const { doc, entities } = worldView(shop);
  const entity = entities.find((entry) => entry.ref === `lore:${id}`);
  return typeFor(doc, entity.shelf, entity.entry.typeId);
};
const lore = (shop, category, title) => insertLoreEntry({ campaignId: shop, category, title, body: `About ${title}.`, tags: [], visibility: "party" }).id;

// The types a world kept before this change started with.
const OLD_IDS = ["t_character", "t_location", "t_faction", "t_artifact", "t_deity", "t_culture", "t_other"];
const oldTypes = () => OLD_IDS.map((id) => (id === "t_deity" ? loreDeityType() : defaultTypes().find((type) => type.id === id)));

await test("A lore entry from the World Lore reads in the wiki under its own category, not Other.", () => {
  const shop = createWorkshop(author.id, { title: "Categories" }).id;
  const expected = { geography: "Geography", factions: "Factions", history: "History", magic: "Magic", culture: "Culture", religion: "Religion", other: "Other" };
  for (const category of LORE_CATEGORIES) {
    const type = shown(shop, lore(shop, category, `A ${category} entry`));
    assert.equal(type.name, expected[category], `a ${category} entry read as ${type.name}`);
    assert.equal(type.loreCategory, category);
    assert.equal(type.fields.length, 0, "an untyped entry was given a type with fields (WF-08)");
  }
});

await test("A world kept before the category types gets them once, before Other; one removed afterwards stays removed.", () => {
  const upgraded = readDoc({ version: 1, types: oldTypes() });
  const names = upgraded.types.map((type) => type.name);
  for (const name of ["Geography", "Factions", "History", "Magic", "Religion"]) assert.ok(names.includes(name), `${name} was not added`);
  assert.equal(names.at(-1), "Other", "the new types went after Other");
  assert.equal(upgraded.version, 3);
  assert.deepEqual(upgraded.types.map((type) => type.id), readDoc(JSON.parse(JSON.stringify(upgraded))).types.map((type) => type.id), "a saved world changed on its next read");
  const trimmed = readDoc({ version: 2, types: upgraded.types.filter((type) => type.id !== "t_history") });
  assert.ok(!trimmed.types.some((type) => type.id === "t_history"), "a type the author removed came back");
  // An author who already has a plain type for a category, or a type of
  // the same name, gets no second one.
  const own = readDoc({ version: 1, types: [...oldTypes(), { id: "t_mine", name: "Region", color: "#336699", shelf: "lore", loreCategory: "geography", fields: [] }, { id: "t_tales", name: "history", color: "#336699", shelf: "lore", loreCategory: "other", fields: [] }] });
  assert.ok(!own.types.some((type) => type.id === "t_geography"), "Geography was added beside the author's own plain geography type");
  assert.ok(!own.types.some((type) => type.id === "t_history"), "a second History was added");
  assert.equal(typeFor(own, "lore", "", "geography").name, "Region");
});

await test("A world with no plain type for a category reads its entries as Other, never as Deity or Artifact (WF-08).", () => {
  const types = oldTypes();
  assert.equal(typeFor({ types }, "lore", "", "religion").name, "Other");
  assert.equal(typeFor({ types }, "lore", "", "magic").name, "Other");
  assert.equal(typeFor({ types }, "lore", "", "culture").name, "Culture");
  assert.equal(typeFor({ types }, "lore", "", "history").name, "Other");
  assert.equal(typeFor({ types }, "lore", "").name, "Other", "an entry read with no category changed");
  assert.equal(typeFor({ types }, "lore", "t_deity", "religion").name, "Deity", "a typed entry lost its type");
});

await test("Editing an untyped lore entry in the wiki leaves it filed by category, and an entry pinned to Other by an older save is read by its category.", () => {
  const shop = createWorkshop(author.id, { title: "Edits" }).id;
  const id = lore(shop, "geography", "The Salt Flats");
  const edited = updateWorldEntity(shop, `lore:${id}`, { text: "White to the horizon." });
  assert.ok(!("error" in edited), JSON.stringify(edited));
  assert.equal(getWorldDoc(shop).entries[`lore:${id}`].typeId, "", "the wiki save pinned a type");
  updateLoreEntry(id, { category: "history" });
  assert.equal(shown(shop, id).name, "History", "the entry did not follow its new category");
  const pinned = lore(shop, "magic", "The Weave");
  const doc = getWorldDoc(shop);
  doc.entries[`lore:${pinned}`] = { ...doc.entries[`lore:${id}`], typeId: "t_other" };
  saveWorldDoc(shop, doc);
  assert.equal(shown(shop, pinned).name, "Magic");
});

await test("Choosing a type in the wiki still files the entry and its row under that type's category.", () => {
  const shop = createWorkshop(author.id, { title: "Typed" }).id;
  const id = lore(shop, "history", "Sol Invictus");
  const typed = updateWorldEntity(shop, `lore:${id}`, { typeId: "t_artifact" });
  assert.ok(!("error" in typed), JSON.stringify(typed));
  assert.equal(shown(shop, id).name, "Artifact");
  assert.equal(getLoreEntry(id).category, "magic");
});

await test("A lore type moved to another category takes the entries filed under it along, rows and all.", () => {
  const shop = createWorkshop(author.id, { title: "Moved" }).id;
  const plain = lore(shop, "geography", "The Long Coast");
  const typed = lore(shop, "magic", "The Ember Crown");
  updateWorldEntity(shop, `lore:${typed}`, { typeId: "t_artifact" });
  const elsewhere = lore(shop, "history", "The Sundering");
  const types = getWorldDoc(shop).types.map((type) =>
    type.id === "t_geography" ? { ...type, loreCategory: "culture" } : type.id === "t_artifact" ? { ...type, loreCategory: "other" } : type,
  );
  patchWorldDoc(shop, { types });
  assert.equal(getLoreEntry(plain).category, "culture", "an untyped entry filed under the moved type kept the old category");
  assert.equal(getLoreEntry(typed).category, "other", "a typed entry kept the old category");
  assert.equal(getLoreEntry(elsewhere).category, "history", "an entry of another type moved");
  assert.equal(shown(shop, typed).name, "Artifact");
});

await test("The WorldForge file names an untyped lore entry's type by its category, never Artifact.", () => {
  const shop = createWorkshop(author.id, { title: "Export" }).id;
  lore(shop, "religion", "The Quiet Choir");
  lore(shop, "other", "Salt Tithe");
  const file = exportWorldForge(shop);
  const typeOf = (name) => {
    const entity = file.entities.find((entry) => entry.name === name);
    return file.types.find((type) => type.id === entity.type || type.name === entity.type)?.name ?? entity.type;
  };
  assert.equal(typeOf("The Quiet Choir"), "Religion");
  assert.equal(typeOf("Salt Tithe"), "Other");
});

await test("An entry's page lists a mirrored link from the other end with its own, once, and keeps the rest as sentences.", () => {
  const link = (id, from, label, to, extra = {}) => ({ id, from, to, label, veracity: "known", oneway: false, rank: "", ...extra });
  const links = [
    link("l1", "npc:ashley", "child of", "npc:uther"),
    link("l2", "npc:irene", "parent of", "npc:ashley"),
    link("l3", "npc:uther", "parent of", "npc:ashley"),
    link("l4", "npc:mira", "mentor of", "npc:ashley"),
    link("l5", "npc:vex", "rival of", "npc:ashley", { oneway: true }),
  ];
  const has = () => true;
  const ashley = entryLinks("npc:ashley", links, has);
  assert.deepEqual(ashley.rows.map((row) => [row.label, row.links.map((item) => [item.other, item.theirs])]), [["child of", [["npc:uther", false], ["npc:irene", true]]]]);
  assert.deepEqual(ashley.told.map((entry) => entry.id), ["l4"], "a link with no mirror word was turned round, or a one-way link was listed");
  const irene = entryLinks("npc:irene", links, has);
  assert.deepEqual(irene.rows.map((row) => [row.label, row.links.map((item) => item.other)]), [["parent of", ["npc:ashley"]]]);
  const uther = entryLinks("npc:uther", links, has);
  assert.deepEqual(uther.rows.map((row) => [row.label, row.links.map((item) => [item.other, item.theirs])]), [["parent of", [["npc:ashley", false]]]], "a link written from both ends showed twice");
  assert.deepEqual(entryLinks("npc:ashley", links, (ref) => ref !== "npc:irene").rows[0].links.map((item) => item.other), ["npc:uther"], "a link to a deleted entry was listed");
});

await test("Who leads a faction or rules a realm reads from the faction's or the realm's own page too.", () => {
  const link = (id, from, label, to, extra = {}) => ({ id, from, to, label, veracity: "known", oneway: false, rank: "", ...extra });
  const links = [
    link("l1", "npc:mira", "leads", "faction:saltcoats"),
    link("l2", "npc:mira", "member of", "faction:saltcoats", { rank: "Captain" }),
    link("l3", "location:brinehold", "ruled by", "npc:oda"),
    link("l4", "npc:oda", "rules", "location:brinehold"),
    link("l5", "npc:vex", "rules", "location:brinehold", { veracity: "believed" }),
  ];
  const rows = (ref) => entryLinks(ref, links, () => true).rows.map((row) => [row.label, row.links.map((item) => [item.other, item.theirs])]);
  const faction = entryLinks("faction:saltcoats", links, () => true);
  assert.deepEqual(faction.rows.map((row) => [row.label, row.links.map((item) => item.other)]), [["led by", ["npc:mira"]]]);
  assert.deepEqual(faction.told.map((entry) => entry.id), ["l2"], "membership has no mirror word and stays a sentence");
  assert.deepEqual(rows("npc:mira"), [["leads", [["faction:saltcoats", false]]], ["member of", [["faction:saltcoats", false]]]]);
  // Written from both ends it shows once on each; a rival claim stands beside it.
  assert.deepEqual(rows("location:brinehold"), [["ruled by", [["npc:oda", false], ["npc:vex", true]]]]);
  assert.deepEqual(rows("npc:oda"), [["rules", [["location:brinehold", false]]]]);
  for (const [word, mirror] of [["leads", "led by"], ["rules", "ruled by"]]) {
    assert.equal(LINK_MIRRORS[word], mirror);
    assert.equal(LINK_MIRRORS[mirror], word);
    assert.ok(LINK_LABELS.includes(word) && LINK_LABELS.includes(mirror), `${word} and ${mirror} are offered`);
  }
});

await finish();
