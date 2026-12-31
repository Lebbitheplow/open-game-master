// Choosing what goes in a PDF book, through the database: a workshop that
// holds two campaigns prints one of them, with what that story uses and
// nothing of the other's, and an entry only its owner may use stops only the
// book that would print it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-book-pick");
const { workshopBook, workshopBookContents, BOOK_PRIVATE_REFUSAL } = await import("../src/lib/db/workshop-book.ts");
const { missingOf, pickKey, pickOf, storiesOf, storyPick, untiedOf } = await import("../src/lib/book/book-pick-logic.ts");
const { importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { exportWorkshopBundle } = await import("../src/lib/db/workshop-bundle-export.ts");
const { markPrivateEntries, markPrivateSource } = await import("../src/lib/db/private-sources.ts");
const { createHomebrew, getHomebrew, updateHomebrew } = await import("../src/lib/db/homebrew.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { workshopBundleSchema, WORKSHOP_BUNDLE_KIND, WORKSHOP_BUNDLE_VERSION } = await import("../src/lib/workshop/bundle-schema.ts");

const world = await openWorld();
const owner = world.owner.id;
const manifest = { name: "One of Two", blurb: "Half a workshop.", inspiredBy: "Original work" };
const card = (kind, title, body, edges = [], links = {}) => ({ kind, title, body, edges, routes: [], links, x: 0, y: 0 });
const place = (name, layoutDescription, more = {}) => ({ name, layoutDescription, connections: [], map: null, ambience: null, partOf: null, ...more });
const person = (name, location) => ({ name, attitude: "friendly", trait: "Quiet.", location, role: "a witness", aliases: [], personality: "", goals: "", relations: "" });
const squares = ".".repeat(64);
const drawing = (name) => ({ name, notes: "", tags: [], width: 8, height: 8, terrain: squares, ambient: "bright", theme: "field", lights: [], seed: 1, backdrop: "" });

const landed = importWorkshopBundle(owner, workshopBundleSchema.parse({
  kind: WORKSHOP_BUNDLE_KIND,
  version: WORKSHOP_BUNDLE_VERSION,
  manifest: { ...manifest, version: "1.0.0", author: "", homepage: "", rightsHolder: "" },
  genre: "high_fantasy",
  theme: "",
  premise: "Two campaigns share this workshop.",
  targetParty: { size: 4, level: 2 },
  houseRulesText: "Flanking gives advantage.",
  variantRules: {},
  storyboard: [
    card("hook", "A dark lamp", "Wenna asks for help. She has heard of the Tide Table.", [1], { npc: 0 }),
    card("encounter", "The drowned stair", "They rise.", [], { encounter: 0, location: 0 }),
    card("hook", "The desert bell", "A bell rings under the sand.", [3], { npc: 1 }),
    card("encounter", "The buried gate", "It opens.", [], { encounter: 1, location: 2 }),
    card("event", "A loose thought", "Nothing leads here."),
    card("secret", "Who rang it", "The caliph did."),
  ],
  npcs: [person("Wenna", "Saltmere"), person("Asim", "Qadir")],
  locations: [
    place("The Sea Wall", "Black stone.", { partOf: "Saltmere", map: 0, connections: ["Saltmere", "Qadir", "The open sea"] }),
    place("Saltmere", "A grey town."),
    place("The Gate", "Red stone.", { partOf: "Qadir" }),
    place("Qadir", "A gold city."),
  ],
  maps: [drawing("Sea stair"), drawing("Desert gate")],
  encounters: [
    { name: "Drowned", enemies: ["goblin x2"], battlefield: "Steps.", notes: "One carries the Tide Blade.", map: { map: 0 } },
    { name: "Guardians", enemies: ["skeleton x2"], battlefield: "Sand.", notes: "", map: { map: 1 } },
  ],
  factions: [
    { name: "The Lamplighters", blurb: "Light.", goal: "Light", attitude: "friendly", members: ["Wenna"] },
    { name: "The Bellringers", blurb: "Bells.", goal: "Ring", attitude: "wary", members: ["Asim"] },
  ],
  lore: [
    { category: "history", title: "Tide", body: "A lore entry with an everyday name.", tags: [], visibility: "dm", pinned: false, image: "", style: "plain" },
  ],
  tables: [{ name: "Tide Table", entries: [{ min: 1, max: 6, text: "Wet" }], noReplacement: false }],
  shops: [{ name: "Wall Lamps", kind: "general", size: "village", location: 0, locationName: "", keeper: null, stock: [], preparedStock: null, markup: 1, buys: true, restockDays: 0 }],
  overworld: { seed: 3, width: 48, height: 36, terrain: "p".repeat(48 * 36), anchors: [{ location: 0, x: 2, y: 2 }, { location: 3, x: 6, y: 6 }] },
  clues: [{ revelation: 5, text: "A bell rope in the palace", target: null }],
  clocks: [
    { name: "The tide", segments: 4, attach: { kind: "faction", index: 0 }, fills: "Floods." },
    { name: "The sandstorm", segments: 4, attach: { kind: "quest", index: 2 }, fills: "Buries." },
  ],
  monsters: [],
}));
assert.ok(landed.workshopId, JSON.stringify(landed).slice(0, 300));
const id = landed.workshopId;
const blade = createHomebrew(owner, { kind: "item", name: "Tide Blade", data: { itemKind: "weapon", weapon: { damage: "1d8 slashing", kind: "melee", category: "martial", properties: [] }, rarity: "rare", desc: "Wet." } });
createHomebrew(owner, { kind: "item", name: "Sand Cloak", data: { itemKind: "gear", desc: "Dry." } });

const listing = workshopBookContents(id);
assert.ok("items" in listing, JSON.stringify(listing));
const items = listing.items;
const stories = storiesOf(items);
const names = (keys) => items.filter((item) => keys.has(pickKey(item.kind, item.id))).map((item) => `${item.kind}: ${item.name || item.id}`);

await test("the board's two stories are found and named by the card each opens on", () => {
  assert.deepEqual(stories.map((story) => [story.name, story.cards.length]), [["A dark lamp", 2], ["The desert bell", 2]]);
});

await test("a story takes what it uses, where it happens and what it names, and nothing of the other's", () => {
  assert.deepEqual(names(storyPick(items, stories[0])).sort(), [
    "card: A dark lamp", "card: The drowned stair", "clock: The tide", "encounter: Drowned", "faction: The Lamplighters", "map: Sea stair",
    "npc: Wenna", "place: Saltmere", "place: The Sea Wall", "region: home", "shop: Wall Lamps", "table: Tide Table",
  ]);
  const second = names(storyPick(items, stories[1]));
  assert.ok(second.includes("clock: The sandstorm") && second.includes("npc: Asim") && second.includes("place: Qadir"));
  assert.ok(!second.some((name) => /Wenna|Saltmere|Sea|Tide|tide/.test(name)), second.join(", "));
  assert.deepEqual(names(new Set(untiedOf(items, stories))).sort(), ["card: A loose thought", "card: Who rang it", "front: premise", "front: rules", "lore: Tide"], "what belongs to no story is named, so it is never lost in silence");
});

await test("the book of one story holds that story: its scenes, fight, creatures, homebrew, maps and clock", () => {
  const result = workshopBook(id, manifest, pickOf(items, storyPick(items, stories[0])));
  assert.ok("book" in result, JSON.stringify(result));
  const { book } = result;
  assert.deepEqual(book.hooks.map((hook) => hook.title), ["A dark lamp"]);
  assert.deepEqual(book.scenes.map((scene) => scene.title), ["The drowned stair"]);
  assert.equal(book.scenes[0].fight.name, "Drowned");
  assert.deepEqual(book.creatures.map((creature) => creature.name), ["Goblin"], "only the creatures its fights name");
  assert.deepEqual(book.entries.map((entry) => entry.name), ["Tide Blade"], "only the homebrew its text names");
  assert.deepEqual(book.cast.map((npc) => npc.name), ["Wenna"]);
  assert.deepEqual(book.factions.map((faction) => faction.name), ["The Lamplighters"]);
  assert.deepEqual(book.clocks.map((clock) => [clock.name, clock.about]), [["The tide", "The Lamplighters"]]);
  assert.deepEqual(book.clues, [], "a clue to a secret left out stays out with it");
  assert.deepEqual(book.maps.map((map) => map.name), ["Sea stair", ""]);
  assert.deepEqual(book.drawn[book.maps[1].image].places.map((at) => at.name), ["The Sea Wall"], "the region map marks only places in the book");
  assert.deepEqual(book.scenes[0].place.connections, ["Saltmere", "The open sea"], "a way out to a place of the other story leads nowhere in this book");
  assert.equal(book.premise, "");
  assert.equal(book.houseRules, "");
  assert.doesNotMatch(JSON.stringify(book), /desert|Asim|Qadir|Bellringers|Guardians|sandstorm|caliph/i);
});

await test("what a choice uses but leaves out is named, so a fight is not printed without its map by accident", () => {
  const picked = storyPick(items, stories[0]);
  assert.deepEqual(missingOf(items, picked), [], "a story brings all it uses");
  const map = items.find((item) => item.name === "Sea stair");
  picked.delete(pickKey("map", map.id));
  assert.deepEqual(names(new Set(missingOf(items, picked))), ["map: Sea stair"]);
});

await test("everything ticked is the whole workshop, as before there was a choice", () => {
  const all = new Set(items.map((item) => pickKey(item.kind, item.id)));
  assert.equal(pickOf(items, all), null);
  const whole = workshopBook(id, manifest).book;
  assert.equal(whole.scenes.length + whole.hooks.length, 6);
  assert.equal(whole.houseRules, "Flanking gives advantage.");
  // Every row by hand reads the same as no choice at all.
  const byHand = {};
  for (const item of items) (byHand[item.kind] ??= []).push(item.id);
  assert.deepEqual(workshopBook(id, manifest, byHand).book, whole);
  assert.deepEqual(exportWorkshopBundle(id, manifest, { only: byHand }).bundle.clues, exportWorkshopBundle(id, manifest).bundle.clues);
});

await test("an entry with no known licence says how to free it, and its licence frees it; one from a published book does not offer what would not help", () => {
  const book = () => workshopBook(id, manifest, pickOf(items, storyPick(items, stories[0])));
  const licence = (value) => updateHomebrew(owner, blade.id, { data: { ...getHomebrew(owner, blade.id).data, provenance: { origin: "imported", licence: value } } });
  getDatabase().prepare("UPDATE homebrew_entries SET data_json = json_set(data_json, '$.provenance', json(?)) WHERE id = ?").run('{"origin":"imported","licence":"unknown"}', blade.id);
  assert.match(book().error, /Tide Blade.*pick its licence/);
  licence("cc-by-4.0");
  assert.ok("book" in book(), "the licence freed it");
  markPrivateEntries([blade.id], "A Published Adventure");
  assert.match(book().error, /Tide Blade\. Leave out the parts that use it\.$/);
});

await test("an entry only its owner may use stops the story that uses it, by name, and not the other", () => {
  markPrivateEntries([blade.id], "A Published Adventure");
  const first = workshopBook(id, manifest, pickOf(items, storyPick(items, stories[0])));
  assert.equal(first.status, 403);
  assert.notEqual(first.error, BOOK_PRIVATE_REFUSAL);
  assert.match(first.error, /Tide Blade/);
  assert.ok("book" in workshopBook(id, manifest, pickOf(items, storyPick(items, stories[1]))));
});

await test("a workshop from a published book has no contents to choose from: it is refused before the author picks", () => {
  markPrivateSource(id, "A Published Adventure");
  assert.deepEqual(workshopBookContents(id), { error: BOOK_PRIVATE_REFUSAL, status: 403 });
});

await finish();
