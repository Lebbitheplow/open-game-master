// Every other search box reads what is typed the way the books' pickers do
// (src/lib/language/text-logic.ts nameSearch). The pickers were fixed first;
// thirteen more boxes still looked for the typed phrase whole inside the
// name, by textKey, which keeps an apostrophe as a gap: on the sheet "hunters
// mark" found no Hunter's Mark, in a workshop list "barons keep" found no
// Baron's Keep, and nowhere did "armor mage" find Mage Armor. Two of them cut
// their finds to a handful in list order, so the entry typed could be the
// one left out (the PDF import's SRD search, the lore editor's [[ list).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const { filterGroups } = await import("../src/app/characters/builder/lineage.ts");
const catalogue = await import("../src/app/campaigns/[campaignId]/mapCatalogue.ts");
const { nameSearch, searchNamed } = await import("../src/lib/language/text-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

test("the builder's card search finds a card by its words however they are typed", () => {
  const groups = [
    { label: "Peoples", options: [{ id: "half-elf", name: "Half-Elf", tagline: "Two worlds" }, { id: "dragonborn", name: "Dragonborn", chips: ["Breath weapon"] }] },
    { label: "Callings", options: [{ id: "ranger", name: "Ranger", keywords: ["Hunter's Mark"] }] },
  ];
  const ids = (query) => filterGroups(groups, query).flatMap((group) => group.options.map((option) => option.id));
  assert.deepEqual(ids("halfelf"), ["half-elf"]);
  assert.deepEqual(ids("elf half"), ["half-elf"]);
  assert.deepEqual(ids("hunters mark"), ["ranger"], "an apostrophe left out");
  assert.deepEqual(ids("dragonborns"), ["dragonborn"], "a plural's ending");
  assert.deepEqual(ids("weapon breath"), ["dragonborn"], "a card's chips, in any order");
  // What it found before, it still finds; and nothing typed is every card.
  assert.deepEqual(ids("elf"), ["half-elf"]);
  assert.deepEqual(ids("two worlds"), ["half-elf"]);
  assert.deepEqual(ids("zzz"), []);
  assert.equal(filterGroups(groups, "  ").length, 2);
});

test("the map editor's stamp and material search reads a label the same way", () => {
  const objects = [
    { id: "altar", label: "Mason's Altar", sets: ["temple"] },
    { id: "cp-crate", label: "Cargo Crate", sets: ["cyberpunk"] },
  ];
  const found = (query) => catalogue.groupStamps(objects, [], query).flatMap((group) => group.objects.map((object) => object.id));
  assert.deepEqual(found("masons altar"), ["altar"]);
  assert.deepEqual(found("crate cargo"), ["cp-crate"]);
  assert.deepEqual(found("crates"), ["cp-crate"]);
  // By id and by set, as before.
  assert.deepEqual(found("cp-"), ["cp-crate"]);
  assert.deepEqual(found("temple"), ["altar"]);
  assert.deepEqual(found("zzz"), []);
  assert.equal(found("").length, 2);
});

test("a list cut to a handful shows the entry typed first", () => {
  // The PDF import's "search the whole SRD" shows twelve, the lore editor's
  // [[ list eight: in list order, a Rat sat behind every longer name.
  const srd = ["Aboleth Pirate", "Crater Wyrm", "Giant Rat", "Pirate Captain", "Rat", "Swarm of Rats", "Wererat"].map((name) => ({ name }));
  assert.equal(searchNamed(srd, "rat", (option) => [option.name])[0].name, "Rat");
  assert.match(read("src/app/workshop/pdf-import/PdfMatches.tsx"), /return searchNamed\(srd, query, \(option\) => \[option\.name\]\)\.slice\(0, 12\);/);
  assert.match(read("src/app/workshop/lore/LoreEditorForm.tsx"), /return searchNamed\(linkable, complete\.query, \(option\) => \[option\.value\]\)\.slice\(0, 8\);/);
});

test("the sheet's spell search reads the name the tile shows as well as the one it is stored under", () => {
  // A French or Spanish reader sees the official name in their language and
  // searched the English one the tile is stored under.
  const book = read("src/components/sheet/SpellBook.tsx");
  assert.match(book, /const found = nameSearch\(filter\);\s+const passes = \(tile: SpellTile\) =>\s+found\(shownName\(tile\), tile\.name\) !== null &&/);
  const found = nameSearch("hunters mark");
  assert.equal(found("Hunter’s Mark"), 0);
  assert.equal(nameSearch("marque chasseur")("Marque du chasseur", "Hunter's Mark") !== null, true);
});

// Each box, by the line that reads its typed text.
const BOXES = [
  ["src/app/campaigns/[campaignId]/LevelUpDialog.tsx", /const found = nameSearch\(classQuery\);\s+const matching = newClassOptions\.filter\(\(\{ option \}\) => found\(option\.name\) !== null\);/, "the level-up's class search"],
  ["src/app/campaigns/[campaignId]/MonsterRosterPicker.tsx", /const found = nameSearch\(term\);\s+const mine = payload\.monsters\s+\.filter\(\(monster\) => found\(monster\.draft\.name\) !== null\)/, "the roster's own monsters"],
  ["src/components/ui/ListControls.tsx", /const found = nameSearch\(query\);\s+const filtered = items\.filter\(\(item\) => found\(item\.name\) !== null &&/, "the workshop lists"],
  ["src/app/workshop/tables/TableRows.tsx", /tables\.filter\(\(table\) => found\(table\.name\) !== null\)/, "the tables list"],
  ["src/app/workshop/cast/CastList.tsx", /return nameSearch\(query\)\(npc\.name, \.\.\.npc\.aliases\) !== null;/, "the cast list, by a name or an alias"],
  ["src/app/workshop/world/world-ui.tsx", /found\(entity\.name, \.\.\.entity\.aliases\) !== null/, "WorldForge's pickers"],
  ["src/app/reference/page.tsx", /terms\.filter\(\(term\) => found\(term\.term, term\.fr \?\? "", term\.short\) !== null\)/, "the reference's glossary"],
  ["src/app/workshop/lore/LoreRows.tsx", /return nameSearch\(query\)\(entry\.title, entry\.body, \.\.\.entry\.tags\) !== null;/, "the lore list"],
  ["src/app/workshop/homebrew/HomebrewPanel.tsx", /ofKind\.filter\(\(entry\) => found\(entry\.name, String\(entry\.data\.desc \?\? ""\), describeHomebrew\(entry\.kind, entry\.data\)\) !== null\)/, "the homebrew shelf"],
];

test("the other boxes read their typed text through nameSearch", () => {
  for (const [file, line, what] of BOXES) {
    assert.match(read(file), line, what);
  }
  // What each of them is asked for, and was not finding.
  assert.notEqual(nameSearch("barons keep")("Baron's Keep"), null);
  assert.notEqual(nameSearch("armor mage")("Mage Armor"), null);
  assert.notEqual(nameSearch("goblins")("Goblin Chief"), null);
  assert.notEqual(nameSearch("samurai street")("Street Samurai"), null);
});

test("no search box in the screens looks for the typed phrase whole", () => {
  // The server log's search reads log lines, not names, and the name menu
  // ranks by its own rule (name-menu-logic.ts score).
  const LEFT = new Set(["src/app/admin/AdminServerLogPanel.tsx"]);
  const whole = /(?:textKey|searchKey)\([^\n]*\)\.includes\(\s*(?:needle|query|wanted|words|textKey\((?:term|query|filter)\))\s*\)/;
  const found = [];
  for (const dir of ["src/app", "src/components"]) {
    for (const name of fs.readdirSync(path.join(root, dir), { recursive: true })) {
      const file = path.join(dir, String(name)).replaceAll(path.sep, "/");
      if (!/\.tsx?$/.test(file) || file.startsWith("src/app/api/") || LEFT.has(file)) continue;
      read(file)
        .split("\n")
        .forEach((text, at) => {
          if (whole.test(text)) found.push(`${file}:${at + 1}`);
        });
    }
  }
  assert.deepEqual(found, []);
});

console.log(`\n${passed} search box tests passed`);
