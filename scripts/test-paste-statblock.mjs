// "Paste a stat block" (src/lib/paste-import, src/lib/text-import): a
// corpus of original blocks in the layouts people paste from
// (scripts/fixtures/paste-statblocks: a PDF copy, Homebrewery's legacy
// quotes and newer frame, a forum post, a web page, the newer printing, a
// B/X line, a Pathfinder-style block, spells and items), read with no model
// into the fields the editors hold, the kind guessed and correctable, the
// lines it could not read named, and the creature set beside SRD 5.1. Also
// the PDF reader's own gain from the shared readers: a web copy's
// "[one-action]" no longer hides a Pathfinder strike.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { hasPack } from "./lib/enforce-world.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const { readPaste, guessKind } = await import("../src/lib/paste-import/paste-logic.ts");
const { textToBlocks, inlineText } = await import("../src/lib/text-import/text-blocks-logic.ts");
const { readPathfinder } = await import("../src/lib/pdf-import/foreign-statblock-logic.ts");
const { checkMonsterDraft } = await import("../src/lib/bestiary/monster-draft.ts");
const { isPrivateProvenance } = await import("../src/lib/provenance/provenance-logic.ts");
const { pastePreview } = await import("../src/lib/paste-import/paste.ts");

const fixture = (name) => fs.readFileSync(new URL(`./fixtures/paste-statblocks/${name}`, import.meta.url), "utf8");
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}
const scores = (monster) => [monster.strength, monster.dexterity, monster.constitution, monster.intelligence, monster.wisdom, monster.charisma];
const unread = (read) => read.lines.filter((line) => line.state === "unread").map((line) => line.n);

test("Text copied out of a PDF reads whole: the column's line breaks joined, its lost bold found again from the run-in names.", () => {
  const read = readPaste(fixture("creature-pdf-copy.txt"));
  assert.equal(read.kind, "monster");
  assert.equal(read.name, "Thornback Lurker");
  const monster = read.monster;
  assert.equal(monster.size, "Medium");
  assert.equal(monster.type, "monstrosity");
  assert.equal(monster.armor_class, 14);
  assert.equal(monster.hit_points, 33);
  assert.deepEqual(monster.speed, { walk: 30, climb: 20 });
  assert.deepEqual(scores(monster), [14, 15, 12, 4, 11, 6]);
  assert.equal(monster.cr, 1);
  assert.equal(monster.senses, "darkvision 60 ft., passive Perception 10");
  assert.deepEqual(monster.special_abilities.map((entry) => entry.name), ["Bramble Hide"]);
  assert.deepEqual(monster.actions.map((entry) => entry.name), ["Multiattack", "Bite", "Claws"]);
  // The attack broken across two lines, mid-dice, is one attack again.
  assert.match(monster.actions[2].desc, /Hit: 5 \(1d6 \+ 2\) slashing damage\.$/);
  assert.deepEqual(unread(read), []);
});

test("A Homebrewery block, quoted line by line, reads as the book prints it: its table of scores, its bold-italic traits, its ### Actions.", () => {
  const read = readPaste(fixture("creature-homebrewery-legacy.md"));
  assert.equal(read.name, "Mire Witch");
  const monster = read.monster;
  assert.equal(monster.type, "humanoid");
  assert.equal(monster.subtype, "elf");
  assert.equal(monster.alignment, "chaotic evil");
  assert.deepEqual(scores(monster), [10, 16, 10, 13, 14, 17]);
  assert.equal(monster.wisdom_save, 4);
  assert.equal(monster.charisma_save, 5);
  assert.deepEqual(monster.actions.map((entry) => entry.name), ["Thorn Lash", "Choking Spores (Recharge 5–6)"]);
  assert.deepEqual(unread(read), []);
});

test("Homebrewery's newer {{monster}} frame, with its :: labels and its frame markers, reads the same.", () => {
  const read = readPaste(fixture("creature-homebrewery-v3.md"));
  assert.equal(read.name, "Cinder Hound");
  assert.equal(read.monster.armor_class, 14);
  assert.equal(read.monster.hit_points, 39);
  assert.equal(read.monster.damage_immunities, "fire");
  assert.deepEqual(scores(read.monster), [15, 14, 14, 5, 12, 6]);
  assert.deepEqual(read.monster.actions.map((entry) => entry.name), ["Searing Bite"]);
  assert.deepEqual(unread(read), []);
});

test("A forum post's labels run together on one line are split back apart, and its 'Name:' traits read as names.", () => {
  const read = readPaste(fixture("creature-forum-flat.txt"));
  const monster = read.monster;
  assert.equal(monster.armor_class, 12);
  assert.equal(monster.hit_points, 18);
  assert.deepEqual(monster.speed, { walk: 30, climb: 20 });
  assert.deepEqual(scores(monster), [7, 15, 12, 6, 12, 8]);
  assert.equal(monster.cr, 0.5);
  assert.deepEqual(monster.special_abilities.map((entry) => entry.name), ["Swarm Call"]);
  assert.deepEqual(monster.actions.map((entry) => entry.name), ["Gnaw"]);
});

test("A web page's 'Label:' lines and one score to a line read as one block.", () => {
  const read = readPaste(fixture("creature-web-page.txt"));
  assert.equal(read.monster.armor_class, 12);
  assert.deepEqual(read.monster.speed, { walk: 10, fly: 40 });
  assert.deepEqual(scores(read.monster), [11, 14, 12, 3, 12, 5]);
  assert.deepEqual(read.monster.special_abilities.map((entry) => entry.name), ["Dazzling Wings"]);
});

test("The newer printing's short labels read as SRD 5.1's lines, and the block says which printing it was.", () => {
  const read = readPaste(fixture("creature-newer-printing.txt"));
  assert.equal(read.system, "5e-2024");
  assert.equal(read.monster.armor_class, 16);
  assert.equal(read.monster.hit_points, 60);
  assert.equal(read.monster.cr, 4);
  assert.deepEqual(scores(read.monster), [18, 10, 14, 3, 10, 1]);
  assert.equal(read.monster.damage_immunities, "poison, psychic");
});

test("A B/X line and a Pathfinder-style block are converted the way the PDF import converts them.", () => {
  const bx = readPaste(fixture("creature-bx.txt"));
  assert.equal(bx.system, "bx");
  assert.equal(bx.monster.armor_class, 14);
  assert.equal(bx.monster.hit_points, 13);
  assert.ok(bx.monster.actions.some((entry) => entry.name === "Claw"));
  const pf = readPaste(fixture("creature-pathfinder.txt"));
  assert.equal(pf.system, "pathfinder");
  assert.equal(pf.monster.armor_class, 18);
  assert.deepEqual(pf.monster.actions.map((entry) => entry.name), ["Spear"]);
  assert.deepEqual(unread(pf), []);
});

test("The PDF reader's Pathfinder strike is found past a web copy's [one-action] word.", () => {
  const monster = readPathfinder("Reed Stalker", ["Creature 2", "AC 18; Fort +7, Ref +10, Will +6", "HP 30", "Melee [one-action] spear +10 (reach 10 feet), Damage 1d8+3 piercing"]);
  assert.deepEqual(monster.actions.map((entry) => entry.name), ["Spear"]);
  assert.match(monster.actions[0].desc, /\+10 to hit.*\(1d8\+3\) piercing/);
});

test("Lines inside a block that the reader took and did not understand are named for the author, and nothing else is.", () => {
  const read = readPaste(fixture("creature-garbled.txt"));
  assert.deepEqual(unread(read), [8, 9]);
  assert.equal(read.monster.hit_points, 36);
  // A label with no number in it is named too.
  const broken = readPaste("Pale Thing\nMedium undead, neutral evil\nArmor Class plenty\nHit Points 9 (2d8)\nSpeed 30 ft.\nChallenge 1/4 (50 XP)");
  assert.deepEqual(unread(broken), [3]);
});

test("Spells read their level, school, labels, material, concentration, ritual and upcasting, from a book, a card and the newer printing.", () => {
  const book = readPaste(fixture("spell-book.txt"));
  assert.equal(book.kind, "spell");
  assert.equal(book.name, "Ember Lance");
  assert.deepEqual({ level: book.spell.level, school: book.spell.school, range: book.spell.range, components: book.spell.components, material: book.spell.material }, { level: 2, school: "evocation", range: "90 feet", components: "V, S, M", material: "a scorched iron nail" });
  assert.match(book.spell.desc, /^A lance of embers .* 3d8 fire damage\.$/);
  assert.match(book.spell.higher_level, /^When you cast this spell using a spell slot of 3rd level or higher/);
  const card = readPaste(fixture("spell-homebrewery.md"));
  assert.deepEqual({ ritual: card.spell.ritual, concentration: card.spell.concentration, duration: card.spell.duration, classes: card.spell.classes }, { ritual: true, concentration: true, duration: "Up to 1 hour", classes: ["bard", "wizard"] });
  const newer = readPaste(fixture("spell-newer.txt"));
  assert.deepEqual({ level: newer.spell.level, school: newer.spell.school, classes: newer.spell.classes }, { level: 3, school: "evocation", classes: ["sorcerer", "wizard"] });
});

test("Magic items read their type, rarity, attunement and the bonuses the editor holds, by a type line or by labels.", () => {
  const lantern = readPaste(fixture("item-book.txt"));
  assert.equal(lantern.kind, "item");
  assert.deepEqual({ kind: lantern.item.itemKind, rarity: lantern.item.rarity, attune: lantern.item.requiresAttunement, saves: lantern.item.saveBonus, resist: lantern.item.resistances }, { kind: "magic_item", rarity: "uncommon", attune: true, saves: 1, resist: ["cold"] });
  const spear = readPaste(fixture("item-weapon.md"));
  assert.deepEqual({ kind: spear.item.itemKind, base: spear.item.base, bonus: spear.item.bonus, by: spear.item.attunedBy }, { kind: "weapon", base: "spear", bonus: 2, by: "a druid or ranger" });
  const ring = readPaste(fixture("item-labels.txt"));
  assert.deepEqual({ kind: ring.item.itemKind, type: ring.item.type, rarity: ring.item.rarity, cost: ring.item.cost, ac: ring.item.acBonus }, { kind: "magic_item", type: "Ring", rarity: "uncommon", cost: "400 gp", ac: 1 });
  assert.equal(ring.item.desc, "While wearing this ring you leave no footprints on soft ground, and you have a +1 bonus to AC.");
});

test("The kind is guessed from the text, and the author's correction is read as asked.", () => {
  for (const [name, kind] of [
    ["creature-pdf-copy.txt", "monster"],
    ["creature-bx.txt", "monster"],
    ["creature-pathfinder.txt", "monster"],
    ["spell-book.txt", "spell"],
    ["spell-homebrewery.md", "spell"],
    ["item-book.txt", "item"],
    ["item-weapon.md", "item"],
    ["item-labels.txt", "item"],
  ]) {
    assert.equal(guessKind(fixture(name)), kind, `${name} was guessed as ${guessKind(fixture(name))}`);
  }
  const corrected = readPaste(fixture("item-book.txt"), "spell");
  assert.equal(corrected.kind, "spell");
  assert.equal(corrected.guessed, "item");
});

test("The text reader keeps Markdown's bold, drops its emphasis, links and frames, and knows a setext heading.", () => {
  assert.equal(inlineText("***Pack Tactics.*** The [[Wolves|wolf]] has _advantage_ [here](https://example.org)."), "**Pack Tactics.** The wolf has advantage here.");
  const read = textToBlocks("Chapter One\n===========\n\nThe road runs north.\n\n___\n\n{{monster,frame\n}}");
  assert.equal(read.blocks[0].kind, "heading");
  assert.equal(read.blocks[0].level, 1);
  assert.equal(read.blocks.length, 2);
  assert.ok(read.decoration.size >= 3);
});

test("With no model and no content pack, a paste still opens as a draft the Bestiary's own check passes, marked as pasted text with no known licence.", () => {
  const preview = pastePreview({ text: fixture("creature-pdf-copy.txt"), at: "2026-12-20T10:00:00.000Z" });
  assert.equal(preview.kind, "monster");
  assert.ok(preview.monster, preview.notes.join(" "));
  const checked = checkMonsterDraft({ name: preview.monster.draft.name, ...preview.monster.draft.stats });
  assert.ok(!("error" in checked), checked.error);
  assert.equal(preview.monster.draft.stats.attacks.length, 2);
  assert.deepEqual(preview.provenance, { origin: "imported", format: "pasted text", licence: "unknown", at: "2026-12-20T10:00:00.000Z" });
  assert.ok(isPrivateProvenance(preview.provenance));
  const spell = pastePreview({ text: fixture("spell-book.txt") });
  assert.equal(spell.entry.kind, "spell");
  assert.equal(spell.entry.data.level, 2);
  const item = pastePreview({ text: fixture("item-weapon.md") });
  assert.equal(item.entry.data.itemKind, "weapon");
  assert.deepEqual(item.entry.data.weaponRiders, { bonus: 2 });
  assert.equal(item.entry.data.weapon?.base, "Spear");
});

test("An empty paste or one with no block in it says what it needs instead of failing.", () => {
  const empty = pastePreview({ text: "" });
  assert.equal(empty.monster, undefined);
  const prose = pastePreview({ text: "Just a note about goblins being sneaky.", kind: "monster" });
  assert.match(prose.notes.join(" "), /No stat block was found/);
});

if (hasPack) {
  test("A creature is set beside SRD 5.1: the closest creatures offered, the pasted numbers kept until one is picked, the picked one's numbers under the pasted name.", () => {
    const preview = pastePreview({ text: fixture("creature-garbled.txt") });
    assert.ok(preview.match.options.length > 0, "no SRD 5.1 creature was offered");
    assert.equal(preview.match.current, null);
    const pick = preview.match.options[0].name;
    const chosen = pastePreview({ text: fixture("creature-garbled.txt"), srd: pick });
    assert.equal(chosen.match.current, pick);
    assert.equal(chosen.monster.draft.name, "Hollow Scarecrow");
    assert.notDeepEqual(chosen.monster.draft.stats, preview.monster.draft.stats);
    // A name the SRD does not have is refused as a pick.
    const refused = pastePreview({ text: fixture("creature-garbled.txt"), srd: "Not A Creature" });
    assert.equal(refused.match.current, null);
  });

  test("A pasted creature with an SRD 5.1 creature's name is offered that creature first, by name.", () => {
    const preview = pastePreview({ text: "Goblin\nSmall humanoid (goblinoid), neutral evil\nArmor Class 15 (leather armor, shield)\nHit Points 7 (2d6)\nSpeed 30 ft.\nChallenge 1/4 (50 XP)" });
    assert.equal(preview.match.suggested, "Goblin");
    assert.equal(preview.match.how, "name");
  });

  test("A pasted spell the SRD 5.1 has runs as the SRD's, under a name of its own so it does not take the published one.", () => {
    const preview = pastePreview({ text: "Fireball\n3rd-level evocation\nCasting Time: 1 action\nRange: 150 feet\nComponents: V, S, M (a tiny ball)\nDuration: Instantaneous\nA bright streak flashes from your finger." });
    assert.equal(preview.published, "Fireball");
    assert.equal(preview.entry.name, "Fireball Variant");
    assert.equal(preview.entry.data.runsAs, "Fireball");
  });
}

console.log(`paste-statblock: ${passed} passed${hasPack ? "" : " (content pack absent: the SRD 5.1 match cases were skipped)"}`);
