// "Print card" and "Save as picture" (src/lib/book/card-logic.ts,
// card-pdf.ts): one creature, spell, item or feat on one page in the
// adventure book's type, a full page or a half page, and a lore or World
// entry as a handout the players may read. A block too long for its page
// still comes out as one page; a handout never carries a secret passage, a
// field the author keeps to themselves, or an entry for the GM's eyes only;
// a card of an SRD 5.1 copy carries the SRD's credit and a model's part is
// said under it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { PDFDocument } = await import("pdf-lib");
const fontkit = (await import("@pdf-lib/fontkit")).default;
const { checkMonsterDraft } = await import("../src/lib/bestiary/monster-draft.ts");
const { faceOf } = await import("../src/lib/book/book-pdf.ts");
const cards = await import("../src/lib/book/card-logic.ts");
const { buildCardPdf, layoutCard } = await import("../src/lib/book/card-pdf.ts");
const { SRD_ATTRIBUTION, AI_LINE } = await import("../src/lib/entry-export/export-entry-logic.ts");
const { rollParts, hasRolls } = await import("../src/lib/workshop/roll-text-logic.ts");

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const font = (name) => new Uint8Array(readFileSync(new URL(`../public/assets/fonts/book/${name}.ttf`, import.meta.url)));
const fonts = { serif: font("book-serif"), bold: font("book-serif-bold"), italic: font("book-serif-italic"), display: font("book-display"), displayBold: font("book-display-bold") };
const t = (key, vars = {}) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ""));

const scratch = await PDFDocument.create();
scratch.registerFontkit(fontkit);
const faces = {};
for (const [name, bytes] of Object.entries(fonts)) faces[name] = faceOf(await scratch.embedFont(bytes, { subset: true }));
const noImages = () => null;
const words = (laid) => laid.ops.filter((op) => op.k === "text").map((op) => op.text).join(" ");

function hound(traits = ["Keen Smell: The hound has advantage on Wisdom (Perception) checks that rely on smell."]) {
  const checked = checkMonsterDraft({
    name: "Ember Hound",
    ac: 14,
    maxHp: 26,
    dexMod: 2,
    speed: "40 ft.",
    attacks: [{ name: "Bite", toHit: 4, damage: "2d6+2", type: "fire", reach: 5 }],
    traits,
    resist: "fire",
    immune: "",
    vulnerable: "",
    conditionImmune: "",
    cr: 1,
    xp: 200,
    size: "Medium",
    type: "beast",
    alignment: "unaligned",
    abilities: { str: 14, dex: 15, con: 14, int: 3, wis: 12, cha: 6 },
    extraDamagePerRound: 0,
  });
  assert.ok(!("error" in checked), JSON.stringify(checked));
  return checked.draft;
}

await test("A creature's card is one page of the book's block, at a full page and a half page, letter and A4.", async () => {
  const card = cards.creatureCard("Ember Hound", hound().stats, { desc: "It hunts by the smell of smoke." });
  for (const [size, paper, width, height] of [["page", "letter", 612, 792], ["half", "letter", 396, 612], ["page", "a4", 595.28, 841.89], ["half", "a4", 419.53, 595.28]]) {
    const bytes = await buildCardPdf(card, { fonts, images: new Map(), t, locale: "en", size, paper });
    const doc = await PDFDocument.load(bytes);
    assert.equal(doc.getPageCount(), 1, `${size} ${paper}`);
    const got = doc.getPage(0).getSize();
    assert.ok(Math.abs(got.width - width) < 0.1 && Math.abs(got.height - height) < 0.1, `${size} ${paper}: ${got.width}x${got.height}`);
  }
  const text = words(layoutCard(card, faces, noImages, t, "en", "page", "letter"));
  for (const part of ["Ember Hound", "Armor Class", "Hit Points", "26 (4d8 + 8)", "Bite.", "Keen Smell.", "It hunts by the smell of smoke."]) assert.ok(text.includes(part), part);
});

await test("A block too long for its page is still one page: two columns on a full page, shrunk to fit on a half page.", async () => {
  const many = Array.from({ length: 14 }, (_, index) => `Long Trait ${index + 1}: ${"The hound does something remarkable at length when the moon is high and the ash falls thick. ".repeat(3)}`);
  const card = cards.creatureCard("Ember Hound", hound(many).stats);
  const half = layoutCard(card, faces, noImages, t, "en", "half", "letter");
  const name = half.ops.find((op) => op.k === "text" && op.text === "Ember Hound");
  assert.ok(name.size < 13, `the name was set at ${name.size}`);
  for (const op of half.ops.filter((entry) => entry.k === "text")) {
    assert.ok(op.y > 0 && op.y < half.height && op.x >= 0 && op.x < half.width, `${op.text} at ${op.x},${op.y}`);
  }
  for (const size of ["page", "half"]) {
    const doc = await PDFDocument.load(await buildCardPdf(card, { fonts, images: new Map(), t, locale: "en", size, paper: "letter" }));
    assert.equal(doc.getPageCount(), 1, size);
  }
  const page = layoutCard(card, faces, noImages, t, "en", "page", "letter");
  assert.ok(words(page).includes("Long Trait 14."));
});

await test("A spell's card prints its line and labelled lines; an item's its damage and price; a feat's its prerequisite and uses.", () => {
  const spell = cards.entryCard("spell", "Cinder Burst", { desc: "A bead of fire bursts.", higher_level: "1d6 more per slot.", level: 3, school: "evocation", casting_time: "1 action", range: "120 feet", components: "V, S, M", material: "soot", duration: "Instantaneous" });
  assert.equal(spell.line, "3rd-level evocation");
  assert.deepEqual(spell.lines.map((line) => line.text), ["1 action", "120 feet", "V, S, M (soot)", "Instantaneous"]);
  const text = words(layoutCard(spell, faces, noImages, t, "en", "half", "letter"));
  for (const part of ["Cinder Burst", "3rd-level evocation", "Casting Time:", "At Higher Levels."]) assert.ok(text.includes(part), part);
  const item = cards.entryCard("item", "Ashen Blade", { desc: "It smoulders.", itemKind: "weapon", rarity: "rare", requiresAttunement: true, cost: "500 gp", weapon: { base: "Longsword", category: "martial", kind: "melee", damage: "1d8 slashing", properties: ["versatile"] }, weaponRiders: { bonus: 1 } });
  assert.equal(item.line, "Weapon (longsword), rare (requires attunement)");
  assert.deepEqual(item.lines.map((line) => `${line.label} ${line.text}`), ["Damage: 1d8 + 1 slashing", "Properties: versatile", "Bonus: +1 to attack and damage rolls", "Cost: 500 gp"]);
  const feat = cards.entryCard("feat", "Kindled Heart", { desc: "Warmth.", prerequisite: "Constitution 13", uses: { count: 2, recharge: "short" } });
  assert.equal(feat.line, "Prerequisite: Constitution 13");
  assert.match(feat.body, /Twice, regained on a short or long rest\./);
});

await test("A card of an SRD 5.1 copy carries the SRD's credit, and a model's part is said under any card.", () => {
  const copy = cards.creatureCard("Ember Hound", hound().stats, { provenance: { origin: "copied", from: "SRD 5.1", licence: "cc-by-4.0" } });
  assert.deepEqual(copy.credit, [SRD_ATTRIBUTION]);
  const drafted = cards.entryCard("spell", "Cinder Burst", { desc: "Fire.", level: 1, provenance: { origin: "drafted", ai: true } });
  assert.deepEqual(drafted.credit, [AI_LINE]);
  assert.ok(words(layoutCard(drafted, faces, noImages, t, "en", "page", "letter")).includes("drafted by an AI model."));
  assert.deepEqual(cards.creatureCard("Ember Hound", hound().stats, {}).credit, []);
});

await test("A lore handout keeps the players' words only: a secret passage is cut, and an entry for the GM alone is refused.", () => {
  const body = "The well is older than the village.\n\n:::secret\nThe miller drowned his brother here.\n:::\n\nIts water tastes of iron.";
  const verdict = cards.loreHandout({ title: "The Old Well", category: "history", body, visibility: "party", style: "parchment" });
  assert.ok("card" in verdict);
  const text = words(layoutCard(verdict.card, faces, noImages, t, "en", "page", "letter"));
  assert.ok(text.includes("The Old Well") && text.includes("tastes of iron."));
  assert.ok(!text.includes("drowned"), "the secret passage was printed");
  assert.equal(verdict.card.eyebrow, "history");
  const hidden = cards.loreHandout({ title: "The Truth", category: "history", body: "x", visibility: "dm" });
  assert.match(hidden.refused, /GM's eyes only/);
});

await test("A World entry's handout has its name, type, article and the fields everyone may read; never a field kept for the author or a GM-only entry.", () => {
  const verdict = cards.worldHandout({
    name: "Marrowford",
    typeName: "Village",
    tagline: "Where the river bends twice.",
    article: "A village of millers.\n\n:::secret\nThe wheel hides a door.\n:::",
    arrival: "Smoke rises from the mill.",
    fields: [
      { name: "Population", text: "300", authorOnly: false },
      { name: "True ruler", text: "The cult", authorOnly: true },
    ],
  });
  assert.ok("card" in verdict);
  const text = words(layoutCard(verdict.card, faces, noImages, t, "en", "half", "a4"));
  for (const part of ["Marrowford", "VILLAGE", "Population:", "300", "millers.", "Smoke rises"]) assert.ok(text.includes(part), part);
  for (const secret of ["The cult", "True ruler", "door"]) assert.ok(!text.includes(secret), `${secret} was printed`);
  assert.match(cards.worldHandout({ name: "x", typeName: "Lore", tagline: "", article: "", arrival: "", fields: [], visibility: "dm" }).refused, /GM's eyes only/);
});

await test("A card's file is named for its entry.", () => {
  assert.equal(cards.cardFileName(cards.entryCard("spell", "Cinder Burst!", { desc: "" }), "pdf"), "cinder_burst.pdf");
  const handout = cards.loreHandout({ title: "The Old Well", category: "history", body: "", visibility: "party" });
  assert.equal(cards.cardFileName(handout.card, "png"), "the_old_well_handout.png");
});

await test("A printed line's to-hit and damage roll in place: the words split around each roll, read by the dice engine's own grammar.", () => {
  const parts = rollParts("Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) fire damage plus 3d6 cold.");
  const rolls = parts.filter((part) => "roll" in part).map((part) => [part.text, part.roll.expression, part.roll.kind]);
  assert.deepEqual(rolls, [["+4 to hit", "1d20+4", "attack"], ["9 (2d6 + 2)", "2d6+2", "damage"], ["3d6", "3d6", "damage"]]);
  assert.equal(parts.map((part) => part.text).join(""), "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) fire damage plus 3d6 cold.");
  assert.deepEqual(rollParts("Ranged Spell Attack: −1 to hit.").find((part) => "roll" in part).roll.expression, "1d20-1");
  // A die the engine does not roll is left as words.
  assert.equal(hasRolls("It has 3d1000 eyes."), false);
  assert.equal(hasRolls("The hound has advantage on Wisdom (Perception) checks."), false);
});

console.log(`test-print-card: ${passed} passed`);
