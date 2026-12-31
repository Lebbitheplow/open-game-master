// A workshop read out as an adventure book through the database, as the
// Share panel's PDF asks for it: the creatures its fights name come with
// their whole blocks, its own pictures come along, and a workshop from a
// published book is refused like a world pack is.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-workshop-book");
const { workshopBook, BOOK_PRIVATE_REFUSAL } = await import("../src/lib/db/workshop-book.ts");
const { importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { markPrivateSource } = await import("../src/lib/db/private-sources.ts");
const { workshopBundleSchema, WORKSHOP_BUNDLE_KIND, WORKSHOP_BUNDLE_VERSION } = await import("../src/lib/workshop/bundle-schema.ts");

const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");

const world = await openWorld();
const owner = world.owner.id;
const manifest = { name: "Goblin Market", blurb: "Something is selling teeth.", inspiredBy: "Original work", author: "A. Writer" };

function importShop() {
  const bundle = workshopBundleSchema.parse({
    kind: WORKSHOP_BUNDLE_KIND,
    version: WORKSHOP_BUNDLE_VERSION,
    manifest: { ...manifest, version: "1.0.0", homepage: "", rightsHolder: "" },
    genre: "high_fantasy",
    theme: "",
    premise: "The market only opens at the new moon.",
    targetParty: { size: 4, level: 2 },
    houseRulesText: "",
    variantRules: {},
    lore: [],
    locations: [],
    npcs: [{ name: "Old Nan", attitude: "friendly", trait: "Sells string.", location: "", role: "a stallholder", aliases: [], personality: "", goals: "", relations: "" }],
    encounters: [{ name: "Teeth for sale", enemies: ["goblin x4"], battlefield: "Stalls and awnings.", notes: "", map: {} }],
    tables: [],
    maps: [],
    storyboard: [
      { kind: "hook", title: "A tooth in the bread", body: "Someone found a tooth.", edges: [1], routes: [], links: {}, x: 0, y: 0 },
      { kind: "encounter", title: "The stall", body: "The goblins do not like questions.", edges: [], routes: [], links: { encounter: 0, npc: 0 }, x: 0, y: 0 },
    ],
    monsters: [],
  });
  const result = importWorkshopBundle(owner, bundle);
  assert.ok(result.workshopId, JSON.stringify(result).slice(0, 300));
  return result.workshopId;
}

await test("A workshop reads out as a book: the hook, the numbered scene, its fight with the goblins' whole block", () => {
  const id = importShop();
  const result = workshopBook(id, manifest);
  assert.ok("book" in result, JSON.stringify(result));
  const { book } = result;
  assert.equal(book.title, "Goblin Market");
  assert.equal(book.author, "A. Writer");
  assert.deepEqual(book.hooks.map((hook) => hook.title), ["A tooth in the bread"]);
  assert.deepEqual(book.scenes.map((scene) => [scene.number, scene.title, scene.who]), [[1, "The stall", "Old Nan"]]);
  const fight = book.scenes[0].fight;
  assert.deepEqual(fight?.roster, [{ name: "Goblin", count: 4 }]);
  assert.ok(fight.xp > 0 && fight.difficulty, "the goblins resolved, so the fight has its experience and difficulty");
  const goblin = book.creatures.find((block) => block.name === "Goblin");
  assert.ok(goblin, "Appendix A carries the goblin");
  assert.ok(goblin.abilities.length === 6 || goblin.ac, "with its numbers");
  assert.ok(goblin.sections.some((section) => section.title === "Actions"), "and its actions");
});

await test("A workshop from a published book is refused a book, as it is refused a world pack", () => {
  const id = importShop();
  markPrivateSource(id, "A Published Adventure");
  const result = workshopBook(id, manifest);
  assert.deepEqual(result, { error: BOOK_PRIVATE_REFUSAL, status: 403 });
});

await test("A quick book is the whole workshop under its own title, and declares nothing for its author", () => {
  const id = importShop();
  const result = workshopBook(id, undefined, null, true);
  assert.ok("book" in result, JSON.stringify(result));
  const { book, theme } = result;
  const whole = workshopBook(id, manifest).book;
  assert.deepEqual(book.scenes, whole.scenes);
  assert.deepEqual(book.creatures, whole.creatures);
  assert.ok(book.title && book.title !== "Workshop", "the workshop's own title");
  assert.deepEqual([book.inspiredBy, book.version, book.uncredited, whole.uncredited], ["", "", true, undefined]);
  assert.ok(theme, "with the theme it wears");
  markPrivateSource(id, "A Published Adventure");
  assert.deepEqual(workshopBook(id, undefined, null, true), { error: BOOK_PRIVATE_REFUSAL, status: 403 }, "what is the author's alone stays so");
});

await test("A book without its name, blurb and inspiration is refused with the bundle's own words", () => {
  const id = importShop();
  const result = workshopBook(id, { name: "", blurb: "", inspiredBy: "" });
  assert.equal(result.status, 400);
  assert.match(result.error, /name, a one-line blurb/);
});

await test("The host says it offers the book, so the Share panel shows the button only where the route exists", () => {
  assert.equal(SERVER_FEATURES.adventureBook, true);
});

await finish();
