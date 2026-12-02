// A picker's row says which book it is from (src/components/ui/BookLine.tsx).
// A GM reported that the dropdowns for things in the books "have
// duplicates": the SRD's Giant Bat beside Black Flag's "Bat, Giant", a Dust
// Goblin from each Tome of Beasts, with nothing on the row to say they are
// two books' entries. The words of the line, and the book carried by the
// rows the GM's bestiary search answers with, which had none.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { hasPack, openWorld } from "./lib/enforce-world.mjs";

const { bookTitle } = await import("../src/app/characters/builder/pickerRows.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

await test("a row's book is its document's title, the bundled book's name, or nothing", () => {
  assert.equal(bookTitle({ source: "open5e", document: "Black Flag SRD" }), "Black Flag SRD");
  assert.equal(bookTitle({ source: "srd", document: "SRD 5.1 rulebook" }), "SRD 5.1 rulebook", "a bundled row that names its book keeps the name");
  assert.equal(bookTitle({ source: "srd" }), "SRD 5.1");
  assert.equal(bookTitle({ source: "bundled" }), "SRD 5.1");
  assert.equal(bookTitle({ source: "open5e" }), "", "a row that names no book prints no line");
  assert.equal(bookTitle({ source: "homebrew", document: "Homebrew" }), "", "a table's own entry is said in the reader's language, by the picker");
});

await test("every shared picker prints the line", () => {
  const read = (file) => fs.readFileSync(path.join(import.meta.dirname, "..", file), "utf8");
  for (const file of [
    "src/components/ui/ContentPick.tsx",
    "src/app/characters/builder/ContentPicker.tsx",
    "src/app/characters/builder/MultiContentPicker.tsx",
    "src/app/workshop/homebrew/CatalogStart.tsx",
    "src/app/workshop/bestiary/MonsterBuildControls.tsx",
  ]) {
    assert.match(read(file), /<BookLine entry=\{entry\}/, `${file} names the book on its rows`);
  }
});

await test("the GM's bestiary search says which book each creature is from", async () => {
  if (!hasPack) {
    console.log("   (no content pack here: the search has no published creatures to name a book for)");
    return;
  }
  const world = await openWorld();
  // A workshop is the table its author runs: the bestiary's own door.
  const { createWorkshop } = await import("../src/lib/db/workshops.ts");
  const workshopId = createWorkshop(world.owner.id, { title: "Books" }).id;
  const route = await world.route("campaigns/[campaignId]/dm/bestiary");
  world.signIn(world.owner);
  const response = await route.GET(new Request(`http://odm.test/api/campaigns/${workshopId}/dm/bestiary?q=goblin`), { params: Promise.resolve({ campaignId: workshopId }) });
  assert.equal(response.status, 200);
  const { found } = await response.json();
  assert.ok(found.length > 1);
  assert.deepEqual(found.filter((row) => !row.document), [], "every published creature names its book");
  const goblins = found.filter((row) => row.name === "Goblin").map((row) => row.document);
  assert.equal(new Set(goblins).size, goblins.length, "two creatures of one name are from two books");
  world.close();
});

console.log(`\n${passed} picker book tests passed`);
