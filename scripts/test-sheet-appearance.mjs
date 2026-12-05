// Issue 1238: the builder's Appearance fed only the portrait. It was dropped
// when a character took a seat, so the GM described heroes against the face
// the players were looking at. The look now comes to the table with them,
// the GM reads it beside the backstory, the sheet shows it, a companion's
// portrait is painted from it again, and a sheet seated before the column
// takes it from its library entry.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-sheet-appearance");

// Room for every seat the cases below take.
const world = await openWorld({ campaign: { maxPlayers: 20 } });

const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { describeSheet } = await import("../src/lib/dm/prompt.ts");
const characters = await import("../src/lib/db/characters.ts");
const { getDatabase, closeDatabaseForRestore } = await import("../src/lib/db/core.ts");
const { getSheetById } = await import("../src/lib/db/sheets.ts");
const { companionLook } = await import("../src/lib/portrait.ts");

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const LOOK = "A burn scar down the left cheek, cropped grey hair, one milky eye.";

await test("a hero's look comes to the table with them, and the GM reads it beside the backstory", () => {
  const hero = world.addHero({ name: "Vell", appearance: LOOK, backstory: "Raised on a hive world." });
  const sheet = world.sheet(hero.id);
  assert.equal(sheet.appearance, LOOK);
  const block = describeSheet(sheet, "owner", false, {});
  assert.match(block, new RegExp(`\\n  Appearance: ${LOOK.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\n  Backstory: Raised on a hive world\\.`), block);
});

await test("a hero with no look says nothing about it, and a compact call keeps the look's start", () => {
  const plain = world.sheet(world.addHero({ name: "Brann" }).id);
  assert.equal(plain.appearance, "");
  assert.doesNotMatch(describeSheet(plain, "owner", false, {}), /Appearance:/);
  const long = `${"Tall and gaunt, with ink-stained fingers and a long coat. ".repeat(8)}`.trim();
  const wordy = world.sheet(world.addHero({ name: "Oswin", appearance: long }).id);
  const line = describeSheet(wordy, "owner", false, { compact: true }).split("\n").find((row) => row.startsWith("  Appearance: "));
  assert.ok(line && line.length < long.length, line);
  assert.equal(describeSheet(wordy, "owner", false, {}).includes(`Appearance: ${long}`), true, "a full call carries it whole");
});

await test("a library character seated at a table keeps the look it was built with", () => {
  const player = world.addUser("appearance-player");
  const made = characters.createCharacter(player.id, 1, createSheetSchema.parse({ ...world.sheet(world.addHero({ name: "Tamsin" }).id), name: "Ilse", appearance: LOOK }));
  const copy = characters.instantiateIntoCampaign(made.id, world.campaignId, player.id, 1);
  assert.ok(copy && !("error" in copy), JSON.stringify(copy));
  const seated = world.sheets().find((sheet) => sheet.libraryCharacterId === made.id);
  assert.equal(seated.appearance, LOOK);
});

await test("a companion's portrait is painted from the look its sheet keeps, and from a told one first", () => {
  const sheet = { ...world.sheet(world.addHero({ name: "Corin", appearance: LOOK }).id), isCompanion: true };
  assert.equal(companionLook(sheet, { personality: "Gruff." }).appearance, LOOK);
  assert.equal(companionLook(sheet, { personality: "Gruff.", appearance: "silver braids" }).appearance, "silver braids");
  assert.equal(companionLook({ ...sheet, appearance: "" }, { personality: "Gruff." }).appearance, "Gruff.");
});

await test("a sheet seated before the column takes the look from its library entry", () => {
  const player = world.addUser("appearance-older");
  const made = characters.createCharacter(player.id, 1, createSheetSchema.parse({ ...world.sheet(world.addHero({ name: "Hale" }).id), name: "Maren", appearance: `  ${LOOK}  ` }));
  const copy = characters.instantiateIntoCampaign(made.id, world.campaignId, player.id, 1);
  assert.ok(copy && !("error" in copy), JSON.stringify(copy));
  const loose = world.addHero({ name: "Nobody's" });
  // A library entry whose blob is unreadable must not stop the pass.
  const another = world.addUser("appearance-broken");
  const broken = characters.createCharacter(another.id, 1, createSheetSchema.parse({ ...world.sheet(loose.id), name: "Broken" }));
  const seatedBroken = characters.instantiateIntoCampaign(broken.id, world.campaignId, another.id, 1);
  assert.ok(seatedBroken && !("error" in seatedBroken), JSON.stringify(seatedBroken));
  getDatabase().prepare(`UPDATE library_characters SET sheet_json = '{not json' WHERE id = ?`).run(broken.id);
  // An older database: no column. Through exec, which keeps the turn
  // journal's triggers in step with the columns; the next open runs the pass.
  getDatabase().exec(`ALTER TABLE character_sheets DROP COLUMN appearance`);
  closeDatabaseForRestore();
  assert.equal(getSheetById(copy.id).appearance, LOOK);
  assert.equal(getSheetById(loose.id).appearance, "", "a sheet with no library entry reads blank");
  const unreadable = world.sheets().find((sheet) => sheet.libraryCharacterId === broken.id);
  assert.equal(unreadable.appearance, "", "an unreadable entry gives nothing and stops nothing");
});

await test("the table's sheet and the library page show the look, as the party and a human GM read it", () => {
  assert.match(read("src/app/campaigns/[campaignId]/CharacterSheetDialog.tsx"), /\{sheet\.appearance \? \(\n\s+<SheetBlock className="mt-4" title=\{t\("Appearance"\)\}>/);
  assert.match(read("src/app/characters/[characterId]/SheetSections.tsx"), /\{sheet\.appearance \? \(\n\s+<SheetPanel title=\{t\("Appearance"\)\}>/);
});

finish();
