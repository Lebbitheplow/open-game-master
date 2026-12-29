// Every SRD 5.1 spell that prints an area has one the server can lay
// (arc run 2026-12-28, #2: Call Lightning had none, so a bolt aimed at two
// soldiers struck the four heroes named with them). Read from the rulebook
// the app ships, so it holds on a server with no content pack.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { suite } from "./lib/enforce-harness.mjs";

register("./lib/register-alias.mjs", import.meta.url);
const { areaShapeFromText, areaAtSlot, SRD_AREAS } = await import("../src/lib/battlemap/area-shape.ts");
const { zoneRowFor } = await import("../src/lib/battlemap/zones-spells.ts");

const { test, finish } = suite("test-srd-spell-areas");
const book = JSON.parse(fs.readFileSync(new URL("../src/lib/rulebook/srd-5.1.json", import.meta.url), "utf8"));
const spells = book.pages.filter((page) => page.kind === "spell").map((page) => {
  const range = /\*\*Range:\*\*\s*([^\n]*)/.exec(page.md)?.[1] ?? "";
  // The words of the spell, without its heading lines.
  const body = page.md.split("\n\n").filter((part) => !/^\*[^*]|^\*\*(?:Casting Time|Range|Components|Duration)/.test(part)).join(" ");
  return { name: page.title.toLowerCase(), range, body };
});

// A spell that fills an area without harming or holding whoever stands in it
// as it is cast, and why the server lays none for it.
const NOTHING_TO_LAY = {
  "create or destroy water": "rain or fog, no creature is affected",
  "purify food and drink": "food and drink",
  "glyph of warding": "its area comes when the glyph is set off",
  symbol: "its area comes when the glyph is set off",
  "magic circle": "a ward drawn over a minute; nobody saves as it is cast",
  fabricate: "raw materials",
  "hallucinatory terrain": "how the ground looks",
  "conjure elemental": "the matter the elemental forms from",
  "mass cure wounds": "heals the creatures its caster names",
  "antipathy/sympathy": "bound to a thing or a place; its save comes when a creature comes near",
  "prismatic wall": "its save comes when a creature comes near it on a turn",
  "control water": "water, not creatures",
  "holy aura": "blesses the creatures its caster names",
  light: "a light",
  "produce flame": "a light, and a flame thrown at one creature",
  "branding smite": "a light on the creature struck",
  "flame blade": "a light, and a blade that strikes one creature",
  "fire shield": "a light around its caster",
  "major image": "an image",
  "animate objects": "how far the objects hear their caster",
  teleport: "the size of an object",
  disintegrate: "one creature, or the size of an object",
};

const PRINTS_AREA = /\d+-foot[- ](?:radius|cube|cone|line|square|long|tall)|radius of \d+ feet|(?:creatures?|square) (?:that are )?within \d+ feet of (?:a|that|the) point/i;

await test("Every spell of the rulebook that prints an area where creatures save or are harmed has a shape or a lasting area to lay.", () => {
  assert.equal(spells.length, 319);
  const missing = spells.filter((spell) => PRINTS_AREA.test(`${spell.range} ${spell.body}`) && /saving throw|damage|hit points/i.test(spell.body))
    .filter((spell) => !SRD_AREAS[spell.name] && !zoneRowFor(spell.name) && !NOTHING_TO_LAY[spell.name])
    .map((spell) => spell.name);
  assert.equal(missing.join(", "), "");
});

await test("The shapes kept for a server with no content pack are the ones the rulebook prints.", () => {
  // Destructive Wave is kept for tables that write it; SRD 5.1 has no such spell.
  const wrong = Object.entries(SRD_AREAS).filter(([name]) => name !== "destructive wave").flatMap(([name, row]) => {
    const spell = spells.find((entry) => entry.name === name);
    if (!spell) return [`${name}: not in the rulebook`];
    const read = areaShapeFromText(spell.body, spell.range);
    // Sleep's "creatures within 20 feet of a point" and the storm's "radius of
    // 360 feet" are the two wordings of their kind.
    if (!read) return ["sleep", "storm of vengeance"].includes(name) ? [] : [`${name}: the text is not read`];
    const plain = { ...row };
    delete plain.perSlot;
    return JSON.stringify(read, Object.keys(read).sort()) === JSON.stringify(plain, Object.keys(plain).sort()) ? [] : [`${name}: reads ${JSON.stringify(read)}, kept ${JSON.stringify(row)}`];
  });
  assert.deepEqual(wrong, []);
});

await test("A lasting area lies at the size its text prints: Sleet Storm's is 40 feet across its radius, not 20.", () => {
  const wrong = spells.flatMap((spell) => {
    const row = zoneRowFor(spell.name);
    const read = areaShapeFromText(spell.body, spell.range);
    return row && read && row.shape !== "wall" && row.feet !== read.feet ? [`${spell.name}: ${row.feet} on the board, ${read.feet} printed`] : [];
  });
  assert.deepEqual(wrong, []);
  assert.equal(zoneRowFor("sleet storm").feet, 40);
});

await test("An object's size is no area, and a choice belongs to the sentence that prints the area.", () => {
  assert.equal(areaShapeFromText("If the target is a Large or larger object, this spell disintegrates a 10-foot-cube portion of it.", "60 feet"), null);
  assert.equal(areaShapeFromText("If you target an object, it must be able to fit entirely inside a 10-foot cube.", "10 feet"), null);
  const calm = spells.find((spell) => spell.name === "calm emotions");
  assert.equal(areaShapeFromText(calm.body, calm.range).choose, undefined, "everyone in Calm Emotions saves, the caster's friends too");
  assert.equal(areaAtSlot(SRD_AREAS.confusion, 6).feet, 20, "Confusion: 5 feet more for each slot level above 4th");
});

finish();
