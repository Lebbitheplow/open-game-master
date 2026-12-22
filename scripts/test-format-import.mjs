// "Import from a file" (src/lib/format-import): files other tools write,
// read into workshop entries with no model. Original fixtures in each
// format (scripts/fixtures/format-import): a 5etools homebrew file with
// copies, a 2024 printing, every kind the workshop takes and a kind it does
// not; an Improved Initiative stat block and library export; a Fight Club
// 5e compendium with <attack> lines; Fantasy Statblocks YAML, a note with a
// statblock fence and a block that extends another. Then the server's
// review, the bundle the ticks make (read back through the bundle schema,
// provenance and the private mark on it), and a file of 600 creatures read
// in chunks.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
import { hasPack } from "./lib/enforce-world.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const { detectFormat } = await import("../src/lib/format-import/format-logic.ts");
const { renderTags, entriesText, rollRange, emptyRefs } = await import("../src/lib/format-import/fivetools-text-logic.ts");
const { resolveCopies } = await import("../src/lib/format-import/fivetools-copy-logic.ts");
const { readImportFile } = await import("../src/lib/format-import/read-file-logic.ts");
const { parseYamlDocuments } = await import("../src/lib/format-import/yaml-logic.ts");
const { parseXml, findAll } = await import("../src/lib/format-import/xml-logic.ts");
const { bundleFromReviews, reviewRequest, entryProvenance } = await import("../src/lib/format-import/review-logic.ts");
const { reviewEntry } = await import("../src/lib/format-import/review.ts");
const { parseMonster } = await import("../src/lib/bestiary/statblock.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");
const { textKey } = await import("../src/lib/language/text-logic.ts");
const { readProvenance, mergeProvenance, provenanceLine, isPrivateProvenance } = await import("../src/lib/provenance/provenance-logic.ts");

const fixture = (name) => fs.readFileSync(new URL(`./fixtures/format-import/${name}`, import.meta.url), "utf8");
const noPause = async () => {};
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}
const byName = (read, name) => {
  const entry = read.entries.find((candidate) => candidate.name === name);
  assert.ok(entry, `${name} was read`);
  return entry;
};

await test("Each format is told from its name and its first characters, and a workshop bundle is none of them.", () => {
  assert.equal(detectFormat("brew.json", fixture("fivetools-mire.json")), "5etools");
  assert.equal(detectFormat("imp.json", fixture("ii-single.json")), "improved-initiative");
  assert.equal(detectFormat("library.json", fixture("ii-library.json")), "improved-initiative");
  assert.equal(detectFormat("compendium.xml", fixture("fight-club.xml")), "fight-club");
  assert.equal(detectFormat("hounds.yaml", fixture("fantasy-statblocks.yaml")), "fantasy-statblocks");
  assert.equal(detectFormat("note.md", fixture("fantasy-statblocks-note.md")), "fantasy-statblocks");
  assert.equal(detectFormat("export.json", JSON.stringify({ kind: "odm.workshop", version: 1, manifest: {} })), null);
  assert.equal(detectFormat("notes.md", "# Session notes\n\nThe party met a sage."), null);
  assert.equal(detectFormat("bestiary.json", JSON.stringify([{ name: "Ash Warden", stats: [16, 10, 14, 6, 10, 5], ac: 16, hp: 39 }])), "fantasy-statblocks");
});

await test("5etools tags read as the words a book prints, and the names they point at are kept for the SRD 5.1 lookup.", () => {
  const refs = emptyRefs();
  assert.equal(
    renderTags("{@atk mw} {@hit 5} to hit, reach 5 ft., one target. {@h}12 ({@damage 2d8 + 3}) piercing damage.", refs),
    "Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 12 (2d8 + 3) piercing damage.",
  );
  assert.equal(renderTags("Fire Breath {@recharge 5}"), "Fire Breath (Recharge 5-6)");
  assert.equal(renderTags("{@recharge}"), "(Recharge 6)");
  assert.equal(renderTags("a {@dc 13} save"), "a DC 13 save");
  assert.equal(renderTags("{@creature goblin|mm|goblins} attack", refs), "goblins attack");
  assert.equal(renderTags("not {@quickref difficult terrain||3} for you"), "not difficult terrain for you");
  assert.equal(renderTags("by {@scaledamage 2d6|2-9|1d6} per level"), "by 1d6 per level");
  assert.equal(renderTags("{@note see {@spell fog cloud}}", refs), "see fog cloud");
  // The 2024 printing's attack words are read as SRD 5.1's.
  assert.equal(renderTags("{@atkr m} {@hit 7}, reach 5 ft. {@h}14 ({@damage 2d8 + 5}) slashing damage."), "Melee Weapon Attack: +7 to hit, reach 5 ft. Hit: 14 (2d8 + 5) slashing damage.");
  assert.deepEqual([...refs.spell], ["fog cloud"]);
  assert.deepEqual([...refs.creature], ["goblin"]);
});

await test("5etools entries become paragraphs: named sections lead with their name, lists are bulleted, tables are rows.", () => {
  const lines = entriesText([
    "Opening words.",
    { type: "entries", name: "Hold Breath", entries: ["It holds its breath."] },
    { type: "list", items: ["One", { type: "item", name: "Two:", entry: "second" }] },
    { type: "table", colLabels: ["d4", "Result"], rows: [["1-2", "Rain"], ["3-4", "Fog"]] },
    { type: "image", href: { path: "x.png" } },
  ]);
  assert.deepEqual(lines, ["Opening words.", "Hold Breath. It holds its breath.", "• One", "• Two. second", "d4 | Result", "1-2 | Rain", "3-4 | Fog"]);
  assert.deepEqual(rollRange("01-05"), { min: 1, max: 5 });
  assert.deepEqual(rollRange("00"), { min: 100, max: 100 });
  assert.equal(rollRange("Result"), null);
});

await test("A 5etools copy is resolved inside the file, its changes applied in order; a copy of something the file lacks says what it was built on; a change it cannot apply is said.", () => {
  const [base, copy, outside, odd] = resolveCopies([
    { name: "Mudling", source: "X", hp: { average: 10 }, trait: [{ name: "Slick", entries: ["The mudling slides."] }, { name: "Sticky", entries: ["Glue."] }], save: { dex: "+2" }, dex: 14, cr: "1" },
    {
      name: "Mudling Elder",
      source: "X",
      _copy: {
        name: "Mudling",
        source: "X",
        _mod: {
          "*": { mode: "replaceTxt", replace: "mudling", with: "elder", flags: "i" },
          trait: [{ mode: "removeArr", names: "Sticky" }, { mode: "appendArr", items: { name: "Old", entries: ["Very old."] } }],
          save: { mode: "scalarAddProp", prop: "dex", scalar: 2 },
        },
      },
      hp: { average: 30 },
    },
    { name: "Swamp Goblin", source: "X", _copy: { name: "Goblin", source: "MM" } },
    { name: "Odd", source: "X", _copy: { name: "Mudling", source: "X", _mod: { trait: { mode: "fancyNewMode" } } } },
  ]);
  assert.equal(base.missing, null);
  assert.equal(copy.value.hp.average, 30);
  assert.deepEqual(copy.value.trait.map((trait) => trait.name), ["Slick", "Old"]);
  assert.equal(copy.value.trait[0].entries[0], "The elder slides.");
  assert.equal(copy.value.name, "Mudling Elder");
  assert.equal(copy.value.save.dex, "+4");
  assert.equal(outside.missing, "Goblin");
  assert.match(odd.unread[0], /fancyNewMode/);
});

const mire = await readImportFile("Ada Fenwick; Tales of the Mire.json", fixture("fivetools-mire.json"), noPause);

await test("A 5etools file credits its sources (authors, who converted it, version, address, release) and says what kinds it holds that the workshop does not take.", async () => {
  assert.equal(mire.format, "5etools");
  assert.equal(mire.title, "Tales of the Mire");
  assert.deepEqual(mire.credits[0], {
    key: "mirebrew",
    name: "Tales of the Mire",
    authors: ["Ada Fenwick"],
    convertedBy: ["Pip Marsh"],
    version: "1.2.0",
    url: "https://example.com/tales-of-the-mire",
    released: "2024-03-01",
  });
  // One of a kind is said as one, several as several.
  assert.ok(mire.notes.some((note) => /^It also holds 1 god, which/.test(note)), mire.notes.join(" | "));
  const several = await readImportFile("many.json", JSON.stringify({ ...JSON.parse(fixture("fivetools-mire.json")), deity: [{ name: "A" }, { name: "B" }], status: [{ name: "C" }], vehicle: [{ name: "D" }] }), noPause);
  assert.ok(several.notes.some((note) => /holds 2 gods,/.test(note)) && several.notes.some((note) => /holds 1 status,/.test(note)) && several.notes.some((note) => /holds 1 vehicle,/.test(note)), several.notes.join(" | "));
  const kinds = mire.entries.reduce((count, entry) => ({ ...count, [entry.kind]: (count[entry.kind] ?? 0) + 1 }), {});
  assert.deepEqual(kinds, { monster: 5, spell: 2, item: 4, feat: 2, background: 1, race: 2, class: 1, archetype: 2, table: 1, option_pool: 3 });
});

await test("A 5etools creature reads into the PDF reader's block, which the bestiary's own parser turns into attacks the dice can roll.", () => {
  const lurker = byName(mire, "Bog Lurker");
  const block = lurker.monster;
  assert.equal(block.size, "Large");
  assert.equal(block.armor_class, 14);
  assert.equal(block.armor_desc, "natural armor");
  assert.equal(block.hit_points, 52);
  assert.deepEqual(block.speed, { walk: 20, swim: 40 });
  assert.equal(block.constitution_save, 4);
  assert.deepEqual(block.skills, { stealth: 5, perception: 3 });
  assert.equal(block.damage_resistances, "cold; bludgeoning, piercing from nonmagical attacks");
  assert.equal(block.senses, "darkvision 60 ft., passive Perception 13");
  assert.equal(block.cr, 3);
  assert.match(block.special_abilities.find((ability) => ability.name === "Innate Spellcasting").desc, /At will: fog cloud\n1\/day each: mire hex, glimmerburst/);
  assert.equal(block.actions[2].name, "Mud Spray (Recharge 5-6)");
  assert.equal(block.desc, "Lurkers wait under the reeds for whatever wades too close.");
  assert.deepEqual(lurker.refs.spell, ["fog cloud", "mire hex", "glimmerburst"]);
  const stats = parseMonster(block, block.cr);
  const bite = stats.attacks.find((attack) => attack.name === "Bite");
  assert.equal(bite.toHit, 5);
  assert.match(bite.damage, /2d8\s*\+\s*3/);
});

await test("A copy inside the file carries its original's block with its own changes; a copy of a creature the file lacks is offered what it was built on.", () => {
  const elder = byName(mire, "Bog Lurker Elder").monster;
  assert.equal(elder.hit_points, 85);
  assert.equal(elder.cr, 5);
  assert.deepEqual(elder.special_abilities.map((ability) => ability.name), ["Mud Camouflage", "Innate Spellcasting"]);
  assert.ok(elder.actions.some((action) => action.name === "Tail Lash"));
  assert.match(elder.actions[0].desc, /the elder makes two Bite attacks/i);
  const goblin = byName(mire, "Mire Goblin");
  assert.equal(goblin.basedOn, "Goblin");
  assert.match(goblin.notes[0], /copy of Goblin/);
});

await test("Entries written for the 2024 rules are marked, by their edition, their sources or that printing's attack words, and read as SRD 5.1's.", () => {
  assert.equal(byName(mire, "Reed Stalker").edition, "2024");
  assert.equal(byName(mire, "Owlbear").edition, "2024");
  assert.equal(byName(mire, "Fireball").edition, "2024");
  assert.equal(byName(mire, "Bog Lurker").edition, "2014");
  assert.match(byName(mire, "Reed Stalker").monster.actions[0].desc, /^Melee Weapon Attack: \+5 to hit/);
  assert.match(byName(mire, "Owlbear").notes[0], /2024 rules: read as SRD 5\.1/);
});

await test("A 5etools spell and items read into the paste's own fields: level, school, timing, material and its cost, a weapon or armour of their own.", () => {
  const hex = byName(mire, "Mire Hex").spell;
  assert.equal(hex.level, 2);
  assert.equal(hex.school, "necromancy");
  assert.equal(hex.casting_time, "1 action");
  assert.equal(hex.range, "60 feet");
  assert.equal(hex.components, "V, S, M");
  assert.equal(hex.material, "a pinch of bog peat worth 25 gp");
  assert.equal(hex.materialCostGp, 25);
  assert.equal(hex.duration, "Concentration, up to 1 minute");
  assert.equal(hex.concentration, true);
  assert.deepEqual(hex.classes, ["wizard", "bogwarden"]);
  assert.equal(hex.higher_level, "The damage increases by 1d6 for each slot level above 2nd.");
  const boots = byName(mire, "Bogwalker Boots").item;
  assert.equal(boots.itemKind, "magic_item");
  assert.equal(boots.requiresAttunement, true);
  assert.match(boots.desc, /not difficult terrain for you/);
  const spike = byName(mire, "Thornspike").item;
  assert.deepEqual(spike.weapon, { category: "martial", kind: "melee", damage: "1d8 piercing", properties: ["versatile"] });
  assert.equal(spike.bonus, 1);
  // A new mundane weapon, from the file's "baseitem" list.
  const hook = byName(mire, "Marsh Hook").item;
  assert.equal(hook.itemKind, "weapon");
  assert.deepEqual(hook.weapon, { category: "simple", kind: "melee", damage: "1d6 slashing", properties: ["finesse", "light"] });
  assert.equal(hook.cost, "3 gp");
  const mail = byName(mire, "Reedmail").item;
  assert.equal(mail.itemKind, "armor");
  assert.deepEqual(mail.armor, { category: "medium", baseAc: 14, dexCap: 2 });
  assert.equal(mail.cost, "40 gp");
});

await test("A feat keeps its prerequisite in words, an optional feature of no list comes as a feat and says why, a background's grants are picks, a species and its subspecies with their speeds, a class with its features by level, its subclasses and a roll table.", () => {
  const strider = byName(mire, "Marsh Strider");
  assert.equal(strider.data.prerequisite, "level 4, Dexterity 13 or higher");
  assert.ok(strider.unread.some((line) => /ability score increase/.test(line)));
  const lore = byName(mire, "Swamp Lore");
  assert.equal(lore.kind, "feat");
  assert.match(lore.notes[0], /^An optional feature that names no list of options, brought in as a feat/);
  assert.equal(mire.entries.filter((entry) => entry.name === "Eyes of the Fen").length, 0, "an option of a list is no feat of its own");
  const guide = byName(mire, "Fen Guide").data;
  assert.equal(guide.feature, "Safe Paths");
  assert.deepEqual(guide.grants.skills, ["survival", "nature"]);
  assert.equal(guide.grants.languages, 1);
  assert.deepEqual(guide.grants.equipment, ["Herbalism Kit", "a walking pole", "Torch", "Torch"]);
  assert.equal(guide.grants.purse, 10);
  assert.equal(guide.desc, "You have led travellers through the worst of the marshes.");
  const folk = byName(mire, "Mirefolk");
  assert.deepEqual(folk.data.asi, [{ attributes: ["Dexterity"], value: 2 }, { attributes: ["Wisdom"], value: 1 }]);
  assert.equal(folk.data.vision, "Darkvision 60 ft.");
  assert.doesNotMatch(folk.data.traits, /^Age\./);
  // Swimming in feet, climbing at its walking speed: fields of the species.
  assert.deepEqual(folk.data.speed, { walk: 30, swim: 30, climb: "walk" });
  assert.ok(!folk.unread.some((line) => /speed/.test(line)));
  const deep = byName(mire, "Mirefolk (Deep)").data;
  assert.equal(deep.asi.length, 3);
  assert.match(deep.traits, /Pressure Hardened/);
  const warden = byName(mire, "Bogwarden").data;
  assert.equal(warden.hitDie, 10);
  assert.deepEqual(warden.saves, ["str", "con"]);
  assert.deepEqual(warden.armor, ["light", "medium", "shields"]);
  assert.equal(warden.casterType, "half");
  assert.equal(warden.spellListFrom, "custom");
  assert.deepEqual(warden.spellList, ["Mire Hex"]);
  assert.equal(warden.subclassLevel, 3);
  assert.deepEqual(Object.keys(warden.levels), ["1", "2", "3"]);
  const reeds = byName(mire, "Path of Reeds").data;
  assert.equal(reeds.classSlug, "homebrew:@class:Bogwarden");
  assert.deepEqual(reeds.levels["3"].map((row) => row.n), ["Path of Reeds", "Reed Step"]);
  const silt = byName(mire, "Circle of Silt").data;
  assert.equal(silt.classSlug, "druid");
  assert.deepEqual(silt.spells["3"], ["Fog Cloud", "Mire Hex"]);
  assert.deepEqual(byName(mire, "Mire Encounters").rows, [
    { min: 1, max: 1, text: "A Bog Lurker under the reeds" },
    { min: 2, max: 3, text: "Two fen guides arguing" },
    { min: 4, max: 6, text: "Nothing but the croak of frogs" },
  ]);
});

await test("An Improved Initiative stat block, and the library its export writes as strings, read into the same block; its source is the credit.", async () => {
  const single = await readImportFile("imp.json", fixture("ii-single.json"), noPause);
  const imp = single.entries[0].monster;
  assert.equal(single.title, "Ember Hollow");
  assert.equal(single.entries[0].credit, "ember hollow");
  assert.deepEqual([imp.size, imp.type, imp.subtype, imp.alignment], ["Tiny", "fiend", "devil", "lawful evil"]);
  assert.equal(imp.hit_dice, "4d4 + 4");
  assert.deepEqual(imp.speed, { walk: 20, fly: 40 });
  assert.equal(imp.dexterity_save, 5);
  assert.equal(imp.skills.sleight_of_hand, 5);
  assert.match(imp.actions[1].desc, /\(1\/Day\)$/);
  const library = await readImportFile("library.json", fixture("ii-library.json"), noPause);
  assert.deepEqual(library.entries.map((entry) => [entry.kind, entry.name]), [["monster", "Lantern Moth"], ["spell", "Moth Glow"]]);
  const glow = library.entries[1].spell;
  assert.equal(glow.material, "a moth's wing");
  assert.equal(glow.higher_level, "The radius grows by 5 feet for each slot level above 1st.");
  assert.doesNotMatch(glow.desc, /Higher Levels/);
});

await test("A Fight Club 5e compendium's creatures, spells and items read, an action's <attack> line said as an attack when its words give none.", async () => {
  const read = await readImportFile("compendium.xml", fixture("fight-club.xml"), noPause);
  assert.deepEqual(read.entries.slice(0, 4).map((entry) => entry.name), ["Silt Crab", "Mudscale Shaman", "Silt Cloud", "Crab-Claw Mace"]);
  const crab = read.entries[0].monster;
  assert.equal(crab.type, "beast");
  assert.equal(crab.cr, 0.5);
  assert.equal(crab.constitution_save, 3);
  assert.match(crab.actions[0].desc, /takes slashing damage & is grappled\. Melee Weapon Attack: \+4 to hit, reach 5 ft\., one target\. Hit: 6 \(1d8\+2\) slashing damage\./);
  const claw = parseMonster(crab, crab.cr).attacks.find((attack) => attack.name === "Claw");
  assert.equal(claw.toHit, 4);
  assert.match(read.entries[1].monster.special_abilities[0].desc, /shillelagh, fog cloud, hold person/);
  assert.equal(read.entries[2].spell.school, "conjuration");
  assert.equal(read.entries[2].spell.higher_level, "The radius increases by 5 feet for each slot level above 1st.");
  assert.equal(read.entries[3].item.bonus, 1);
  assert.deepEqual(read.entries[3].item.weapon, { category: "simple", kind: "melee", damage: "1d6 bludgeoning", properties: ["light"] });
  assert.ok(!read.notes.some((note) => /does not read/.test(note)), "a compendium's character options are read, not named as left out");
});

const club = await readImportFile("compendium.xml", fixture("fight-club.xml"), noPause);

await test("A Fight Club 5e class reads its saves, skills, training, features by level with an ASI at its scoreImprovement levels, a counter as the feature's uses, and how it casts from its slot table with the file's spells as its list.", () => {
  const warden = byName(club, "Tidewarden");
  assert.equal(warden.kind, "class");
  const data = warden.data;
  assert.equal(data.hitDie, 10);
  assert.deepEqual(data.saves, ["str", "wis"]);
  assert.deepEqual(data.skillChoices, { count: 2, from: ["athletics", "nature", "perception", "survival"] });
  assert.deepEqual(data.armor, ["light", "medium", "shields"]);
  assert.deepEqual(data.weapons, ["simple", "martial"]);
  assert.equal(data.casterType, "half");
  assert.equal(data.spellAbility, "wis");
  assert.equal(data.spellListFrom, "custom");
  assert.deepEqual(data.spellList, ["Silt Cloud"]);
  assert.deepEqual(Object.keys(data.levels), ["1", "2", "3", "4", "5"]);
  assert.equal(data.levels["4"][0].n, "Ability Score Improvement");
  assert.deepEqual(data.levels["1"][0].uses, { count: 2, recharge: "long", action: "bonus", effect: { kind: "none" } });
  assert.ok(warden.unread.some((line) => /Tidal Surge's uses grow/.test(line)));
  assert.equal(data.desc, "Wardens keep the river mouths against what the tide brings in.");
  // A pick's options are a pool the class teaches, one pick at its level.
  assert.equal(data.levels["2"][0].d, "You adopt a style of fighting suited to the shore.");
  assert.deepEqual(data.pools, [{ pool: "homebrew:@option_pool:Fighting Style", gains: { 2: 1 } }]);
  assert.ok(warden.notes.some((note) => /option pool Fighting Style, one pick at level 2/.test(note)));
  const style = club.entries.find((entry) => entry.kind === "option_pool");
  assert.equal(style.name, "Fighting Style");
  assert.deepEqual(style.data, { desc: "", noun: "Fighting Style", options: [{ name: "Shoremaster", d: "You have a +1 bonus to attack rolls while standing in water." }, { name: "Undertow", d: "When you hit a creature, you can pull it 5 feet toward you." }] });
  // Its subclass features never land on the class.
  assert.ok(!Object.values(data.levels).flat().some((row) => /Reef|Storm|Coral/.test(row.n)));
});

await test("A Fight Club 5e class's subclasses become subclasses of their own: the opener and the features that name it, lead with it or follow it at its level, linked to the class in the file or to the SRD 5.1 class.", () => {
  const reef = byName(club, "Oath of the Reef");
  assert.equal(reef.kind, "archetype");
  assert.equal(reef.data.classSlug, "homebrew:@class:Tidewarden");
  assert.deepEqual(reef.data.levels["3"].map((row) => row.n), ["Oath of the Reef", "Coral Skin"]);
  assert.deepEqual(reef.data.levels["5"].map((row) => row.n), ["Living Reef"]);
  assert.deepEqual(byName(club, "Oath of the Storm").data.levels["3"].map((row) => row.n), ["Oath of the Storm", "Storm Step"]);
  const breaker = byName(club, "Shieldbreaker");
  assert.equal(breaker.data.classSlug, "fighter");
  assert.deepEqual(breaker.data.levels["7"], [{ n: "Splinter Guard", d: "When a creature you hit is holding a shield, its AC drops by 1 until the start of your next turn." }]);
  assert.equal(club.entries.filter((entry) => entry.name === "Living Reef").length, 0, "a subclass's feature is no subclass of its own");
});

await test("A Fight Club 5e class casts as a full caster, a pact caster or not at all by its slot table, and a third caster says its spells were left out.", async () => {
  const compendium = (slots, reset = "") =>
    `<compendium><class><name>Tester</name><hd>8</hd><proficiency>Intelligence, Wisdom, Arcana</proficiency><spellAbility>Intelligence</spellAbility>${reset ? `<slotsReset>${reset}</slotsReset>` : ""}${slots.map(([level, line]) => `<autolevel level="${level}"><slots>${line}</slots></autolevel>`).join("")}</class></compendium>`;
  const casts = async (slots, reset) => (await readImportFile("c.xml", compendium(slots, reset), noPause)).entries[0];
  assert.equal((await casts([[1, "3,2"], [2, "3,3"], [3, "3,4,2"]])).data.casterType, "full");
  assert.equal((await casts([[1, "2,1"], [2, "2,2"], [3, "2,0,2"]])).data.casterType, "pact");
  assert.equal((await casts([[1, "2,1"]], "S")).data.casterType, "pact");
  const third = await casts([[3, "2,2"], [4, "2,3"]]);
  assert.equal(third.data.casterType, "none");
  assert.ok(third.unread.some((line) => /third caster/.test(line)));
  const none = await casts([]);
  assert.equal(none.data.casterType, "none");
  assert.ok(none.unread.length === 0 || !none.unread.some((line) => /caster/.test(line)));
});

await test("A Fight Club 5e species reads its size, speed, scores, skills, darkvision and languages from its traits, says movement it cannot keep, and names a subspecies as the builder does; a background's grants come from its named paragraphs; a feat keeps its prerequisite and says its modifiers.", () => {
  const mud = byName(club, "Mudscale");
  assert.equal(mud.kind, "race");
  assert.deepEqual(mud.data.asi, [{ attributes: ["Constitution"], value: 2 }, { attributes: ["Wisdom"], value: 1 }]);
  assert.deepEqual(mud.data.speed, { walk: 30, swim: 30 });
  assert.deepEqual(mud.data.languages, ["Common", "Draconic"]);
  assert.equal(mud.data.bonusLanguages, 1);
  assert.equal(mud.data.vision, "Darkvision 60 ft.");
  assert.deepEqual(mud.data.skills, ["survival"]);
  assert.equal(mud.data.desc, "Mudscales are broad, slow-spoken folk of the river deltas.");
  assert.doesNotMatch(mud.data.traits, /^Age\./m);
  assert.ok(!mud.unread.some((line) => /speed/.test(line)));
  assert.ok(mud.unread.some((line) => /hp \+1/.test(line)));
  const hill = byName(club, "Dwarf (Hill)");
  assert.equal(hill.data.speed.walk, 25);
  assert.equal(hill.data.parentRace, "dwarf");
  const diver = byName(club, "Silt Diver").data;
  assert.equal(diver.feature, "Silt Sense");
  assert.deepEqual(diver.grants, { skills: ["athletics", "survival"], tools: ["Navigator's tools"], languages: 1, knownLanguages: [], equipment: ["A diving knife", "a weighted belt", "a set of common clothes"], purse: 10 });
  assert.equal(diver.suggested_characteristics, "Divers are patient and keep their own counsel.");
  const reed = byName(club, "Reedrunner");
  assert.equal(reed.data.prerequisite, "Dexterity 13 or higher");
  assert.ok(reed.unread.some((line) => /ability score increase/.test(line)));
  const sense = byName(club, "Bog Sense");
  assert.equal(sense.edition, "2024");
  assert.match(sense.notes[0], /2024 rules/);
});

await test("The review holds a compendium's options to the Homebrew normalizer and sets them beside SRD 5.1: the SRD's own class, subclass, species, background and a feat the engines run start unticked, and a feat kept runs as the published one.", () => {
  const reviews = new Map(club.entries.map((entry) => [entry.name, reviewEntry(reviewRequest(entry, new Set()), { userId: "nobody" })]));
  for (const name of ["Fighting Style", "Tidewarden", "Oath of the Reef", "Oath of the Storm", "Shieldbreaker", "Mudscale", "Silt Diver", "Reedrunner", "Bog Sense"]) {
    const review = reviews.get(name);
    assert.equal(review.ok, true, `${name}: ${review.problem}`);
    assert.equal(review.ticked, true, `${name} starts ticked`);
  }
  for (const name of ["Fighter", "Champion", "Dwarf (Hill)", "Acolyte", "Grappler"]) {
    const review = reviews.get(name);
    assert.equal(review.ok, true, `${name}: ${review.problem}`);
    assert.equal(review.ticked, false, `${name}, the SRD's own, starts unticked`);
    assert.ok(review.published, `${name} names the SRD 5.1 entry`);
  }
  const grappler = reviews.get("Grappler");
  assert.equal(grappler.name, "Grappler Variant");
  assert.equal(grappler.homebrew.data.runsAs, "Grappler");
  assert.equal(reviews.get("Tidewarden").homebrew.data.levels["1"][0].uses.count, 2);
  assert.equal(reviews.get("Oath of the Reef").summary, "subclass of Tidewarden");
  // They make a bundle the bundle schema reads.
  const reviewsById = new Map(club.entries.map((entry) => [entry.id, reviews.get(entry.name)]));
  const ticked = new Set(club.entries.filter((entry) => reviews.get(entry.name).ok && reviews.get(entry.name).ticked).map((entry) => entry.id));
  const built = bundleFromReviews({ fileName: "compendium.xml", format: "fight-club", title: "Compendium", credits: [] }, club.entries, reviewsById, ticked, "unknown", "2026-12-21");
  const read = readBundle(JSON.stringify(built.bundle));
  assert.ok(!("error" in read), read.error);
  assert.deepEqual(read.bundle.homebrew.filter((entry) => ["class", "archetype", "race", "background", "feat", "option_pool"].includes(entry.kind)).map((entry) => entry.name).sort(), ["Bog Sense", "Fighting Style", "Mudscale", "Oath of the Reef", "Oath of the Storm", "Reedrunner", "Shieldbreaker", "Silt Diver", "Tidewarden"]);
  const pool = read.bundle.homebrew.find((entry) => entry.kind === "option_pool");
  assert.equal(readProvenance(pool.data.provenance).format, "Fight Club 5e XML");
  assert.equal(read.bundle.homebrew.find((entry) => entry.name === "Tidewarden").data.pools[0].pool, "homebrew:@option_pool:Fighting Style");
  assert.equal(readProvenance(read.bundle.homebrew.find((entry) => entry.name === "Tidewarden").data.provenance).format, "Fight Club 5e XML");
});

await test("A 5etools creature's lair group comes into its lore as labelled sections, where the bestiary reads the lair's options.", () => {
  const elder = byName(mire, "Bog Lurker Elder");
  assert.match(elder.monster.desc, /## Lair Actions\nOn initiative count 20 \(losing initiative ties\), the elder takes a lair action to cause one of the following effects:\n- The mud within 30 feet/);
  assert.match(elder.monster.desc, /## Regional Effects\nThe marsh within 1 mile of the elder's lair is changed by its presence:\n- Fog lies over the water from dusk until noon\.\n- Frogs and herons/);
  assert.ok(!elder.unread.some((line) => /lair/i.test(line)));
  assert.ok(!mire.notes.some((note) => /lair/i.test(note)));
  const block = parseMonster(elder.monster, elder.monster.cr);
  assert.equal(block.lairOptions.length, 2);
  assert.match(block.lairOptions[1], /^Reeds burst up around one creature .* DC 13 Strength saving throw or be restrained/);
});

await test("Fantasy Statblocks YAML reads its six scores, one-key saves and skills and folded action text; a block that extends another in the file takes its fields; a note's statblock fence is found.", async () => {
  const read = await readImportFile("hounds.yaml", fixture("fantasy-statblocks.yaml"), noPause);
  const [hound, alpha] = read.entries.map((entry) => entry.monster);
  assert.deepEqual([hound.strength, hound.dexterity, hound.charisma], [15, 14, 5]);
  assert.equal(hound.dexterity_save, 4);
  assert.deepEqual(hound.skills, { perception: 3, stealth: 4 });
  assert.equal(hound.actions[0].desc, "Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage. If the target is a creature, it must succeed on a DC 12 Strength saving throw or be knocked prone.");
  assert.equal(alpha.hit_points, 45);
  assert.equal(alpha.armor_class, 13);
  assert.equal(alpha.actions[0].name, "Bite");
  assert.match(read.entries[1].notes[0], /extends Thorn Hound from this file/);
  const note = await readImportFile("note.md", fixture("fantasy-statblocks-note.md"), noPause);
  assert.equal(note.entries[0].name, "Ash Warden");
  assert.equal(note.entries[0].monster.condition_immunities, "charmed, poisoned");
});

await test("The YAML reader takes what stat blocks use: block and folded text, flow lists and maps, quoted keys and values, comments, several documents; a stray line is refused by its number.", () => {
  const [doc] = parseYamlDocuments(
    ['name: "A: quoted"', "list: [1, 'two', {a: 3}]", "text: |", "  line one", "  line two", "# a comment", "plain: runs on", "  over two lines: still text", "items:", "- a", "- b: 2", "  c: 3"].join("\n"),
  );
  assert.deepEqual(doc, { name: "A: quoted", list: [1, "two", { a: 3 }], text: "line one\nline two", plain: "runs on over two lines: still text", items: ["a", { b: 2, c: 3 }] });
  assert.equal(parseYamlDocuments("a: 1\n---\nb: 2\n").length, 2);
  assert.throws(() => parseYamlDocuments("a: 1\n  - stray\nb"), /Line 3/);
});

await test("The XML reader decodes entities and CDATA, keeps self-closing elements, and never follows a DOCTYPE.", () => {
  const root = parseXml('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY boom "BOOM">]><c><m a="1"><n>A &amp; B &#65;</n><t><![CDATA[<raw>]]></t><e/></m></c>');
  const [m] = findAll(root, "m");
  assert.equal(m.attrs.a, "1");
  assert.equal(m.children[0].text, "A & B A");
  assert.equal(m.children[1].text, "<raw>");
  assert.equal(m.children[2].name, "e");
});

await test("Provenance keeps who converted a source and when it was released, as facts of the source a save cannot change, and says them in its line.", () => {
  const read = readProvenance({ origin: "converted", format: "5etools JSON", convertedBy: ["Pip"], released: "2024-03-01", licence: "unknown" });
  assert.deepEqual(read.convertedBy, ["Pip"]);
  const merged = mergeProvenance(read, { origin: "made", licence: "cc-by-4.0", authors: ["Ada"] });
  assert.deepEqual([merged.origin, merged.convertedBy, merged.released, merged.licence], ["converted", ["Pip"], "2024-03-01", "cc-by-4.0"]);
  assert.match(provenanceLine(read), /Converted from 5etools JSON · 2024-03-01, converted by Pip · licence Unknown/);
});

const file = { fileName: "Ada Fenwick; Tales of the Mire.json", format: mire.format, title: mire.title, credits: mire.credits };
const mireReviews = new Map(mire.entries.map((entry) => [entry.id, reviewEntry(reviewRequest(entry, new Set(["mire hex", "fireball"].map(textKey))), { userId: "nobody" })]));

await test("The review checks each entry as the paste does: creatures by the bestiary's check, entries by the Homebrew normalizer, tables by the roll-table reader; a class with no saves is refused with why.", () => {
  for (const name of ["Bog Lurker", "Bog Lurker Elder", "Reed Stalker", "Mire Hex", "Bogwalker Boots", "Thornspike", "Marsh Hook", "Reedmail", "Marsh Strider", "Fen Guide", "Mirefolk", "Bogwarden", "Path of Reeds", "Mire Encounters"]) {
    const review = mireReviews.get(byName(mire, name).id);
    assert.equal(review.ok, true, `${name}: ${review.problem}`);
  }
  assert.ok(mireReviews.get(byName(mire, "Bog Lurker").id).monster.stats.attacks.some((attack) => attack.name === "Bite"));
  assert.equal(mireReviews.get(byName(mire, "Mire Encounters").id).summary, "d6, 3 rows");
  const thornspike = mireReviews.get(byName(mire, "Thornspike").id).homebrew.data;
  assert.equal(thornspike.weapon.damage, "1d8 piercing");
  const broken = reviewEntry({ id: "class:9", kind: "class", name: "Nowarden", credit: "", edition: "2014", data: { hitDie: 8, saves: ["str"], levels: {} } }, { userId: "nobody" });
  assert.equal(broken.ok, false);
  assert.match(broken.problem, /two saving throws/);
});

await test("A copy with no numbers of its own never lands as an empty creature: it plays as the SRD 5.1 creature it copies, or waits for a pick; a 2024 printing of a published name is left unticked, with or without the content pack.", () => {
  const goblin = mireReviews.get(byName(mire, "Mire Goblin").id);
  if (hasPack) {
    assert.equal(goblin.ok, true);
    assert.equal(goblin.match.current, "Goblin");
  } else {
    assert.equal(goblin.ok, false);
    assert.equal(goblin.ticked, false);
    assert.match(goblin.problem, /no numbers of its own, and Goblin, which it copies/);
  }
  const fireball = mireReviews.get(byName(mire, "Fireball").id);
  assert.equal(fireball.ticked, false);
  assert.equal(fireball.name, "Fireball Variant");
  // The 2024 note is said once, by the reader.
  const stalker = byName(mire, "Reed Stalker");
  const said = [...stalker.notes, ...mireReviews.get(stalker.id).notes].filter((note) => /2024 rules/.test(note));
  assert.equal(said.length, 1);
});

await test("The review is sent no notes and looks up only the spells the file does not bring itself.", () => {
  const request = reviewRequest(byName(mire, "Bog Lurker"), new Set([textKey("mire hex")]));
  assert.equal("notes" in request || "unread" in request, false);
  assert.deepEqual(request.refs.spell, ["fog cloud", "glimmerburst"]);
});

await test("The ticks become a workshop bundle the bundle schema reads: converted provenance with the source's credit on every creature and entry, roll tables as the workshop's own, and the private mark while the licence is unknown.", () => {
  const ticked = new Set([...mireReviews.values()].filter((review) => review.ok && review.ticked).map((review) => review.id));
  ticked.delete(byName(mire, "Mire Encounters").id);
  ticked.add(byName(mire, "Mire Encounters").id);
  const built = bundleFromReviews(file, mire.entries, mireReviews, ticked, "unknown", "2026-12-21T10:00:00Z");
  const read = readBundle(JSON.stringify(built.bundle));
  assert.ok(!("error" in read), read.error);
  const { bundle } = read;
  assert.equal(bundle.manifest.name, "Tales of the Mire");
  assert.equal(bundle.manifest.author, "Ada Fenwick");
  assert.match(bundle.manifest.blurb, /^Converted from 5etools JSON: \d+ creatures?, \d+ entries for the shelf, 1 roll table\.$/);
  assert.match(bundle.privateSource, /^Brought in with no known licence: /);
  assert.equal(bundle.tables[0].name, "Mire Encounters");
  const lurker = bundle.monsters.find((monster) => monster.name === "Bog Lurker");
  assert.deepEqual(lurker.provenance, {
    origin: "converted",
    format: "5etools JSON",
    file: "Ada Fenwick; Tales of the Mire.json",
    at: "2026-12-21T10:00:00Z",
    licence: "unknown",
    source: "Tales of the Mire",
    authors: ["Ada Fenwick"],
    url: "https://example.com/tales-of-the-mire",
    version: "1.2.0",
    convertedBy: ["Pip Marsh"],
    released: "2024-03-01",
  });
  assert.equal(isPrivateProvenance(readProvenance(lurker.provenance)), true);
  const hex = bundle.homebrew.find((entry) => entry.name === "Mire Hex");
  assert.equal(readProvenance(hex.data.provenance).format, "5etools JSON");
  // Unticked entries stay behind.
  const fewer = bundleFromReviews(file, mire.entries, mireReviews, new Set([byName(mire, "Mire Hex").id]), "cc-by-4.0", "2026-12-21");
  assert.deepEqual(fewer.counts, { monsters: 0, homebrew: 1, tables: 0 });
  assert.equal(fewer.bundle.privateSource, "");
  assert.equal(entryProvenance(file, byName(mire, "Mire Hex"), "cc-by-4.0", "2026-12-21").licence, "cc-by-4.0");
});

await test("5etools optional features become an option pool for each list they name, its options' level and spell prerequisites kept and any other told in their words; a class's or subclass's progression of a list, as a map or as twenty totals, teaches its pool the new picks at each level.", () => {
  const secrets = byName(mire, "Fen Secrets");
  assert.equal(secrets.kind, "option_pool");
  assert.equal(secrets.data.noun, "Eldritch Invocation");
  assert.deepEqual(secrets.data.options.map((option) => option.name), ["Eyes of the Fen", "Mudwalk", "Reed Whistle - Fen"]);
  assert.deepEqual(secrets.data.options[0].req, { level: 5 });
  assert.deepEqual(secrets.data.options[1].req, { spell: "Mire Hex" });
  assert.deepEqual(secrets.data.options[2].req, { level: 2 });
  assert.match(secrets.data.options[2].d, /^Prerequisite: Pact of the Chain\. You can call a heron/);
  assert.ok(secrets.unread.some((line) => /Reed Whistle - Fen: its prerequisite \(Pact of the Chain\)/.test(line)));
  assert.match(secrets.notes[0], /^Taught by Bogwarden \(levels 2, 5, 9\)/);
  assert.deepEqual(byName(mire, "Bogwarden").data.pools, [{ pool: "homebrew:@option_pool:Fen Secrets", gains: { 2: 1, 5: 1, 9: 1 } }]);
  assert.deepEqual(byName(mire, "Path of Reeds").data.pools, [{ pool: "homebrew:@option_pool:Reed Tricks", gains: { 3: 2, 7: 1, 15: 1 } }]);
  assert.equal(byName(mire, "Reed Tricks").data.noun, "Maneuver");
  // A list no class in the file teaches still comes, and says so.
  const styles = byName(mire, "Fighting Styles");
  assert.match(styles.notes[0], /No class or subclass in this file teaches it/);
  // The review holds each pool to the save's own check.
  for (const name of ["Fen Secrets", "Reed Tricks", "Fighting Styles"]) {
    const review = mireReviews.get(byName(mire, name).id);
    assert.equal(review.ok, true, `${name}: ${review.problem}`);
    assert.equal(review.ticked, true);
  }
  assert.equal(mireReviews.get(byName(mire, "Fen Secrets").id).summary, "3 options of Eldritch Invocation");
  assert.equal(mireReviews.get(byName(mire, "Bogwarden").id).homebrew.data.pools[0].pool, "homebrew:@option_pool:Fen Secrets");
});

await test("The reader holds a pool to the save's own limits, and a pool past them is cut and says what was left out.", async () => {
  const { POOL_LIMITS } = await import("../src/lib/homebrew/option-pool-data.ts");
  const { IMPORT_POOL_LIMITS } = await import("../src/lib/format-import/fivetools-pools-logic.ts");
  for (const [key, value] of Object.entries(IMPORT_POOL_LIMITS)) assert.equal(value, POOL_LIMITS[key], key);
  const many = Array.from({ length: 45 }, (_, index) => ({ name: `Trick ${index + 1}: of (the) marsh`, source: "X", featureType: ["MV:B"], entries: ["A trick."] }));
  const read = await readImportFile("many.json", JSON.stringify({ optionalfeature: many }), noPause);
  const pool = read.entries[0];
  assert.equal(pool.data.options.length, POOL_LIMITS.options);
  assert.equal(pool.data.options[0].name, "Trick 1 of - the marsh");
  assert.ok(pool.unread.some((line) => /holds 45 options; a pool holds 40/.test(line)));
  assert.equal(reviewEntry(reviewRequest(pool, new Set()), { userId: "nobody" }).ok, true);
});

if (hasPack) {
  await test("Set beside SRD 5.1: a 2024 printing of an SRD creature or spell is left unticked and matched to the SRD's, a copy of an SRD creature with no numbers plays as it, and spells nobody has are named.", () => {
    const owlbear = mireReviews.get(byName(mire, "Owlbear").id);
    assert.equal(owlbear.ticked, false);
    assert.equal(owlbear.match.current, "Owlbear");
    const fireball = mireReviews.get(byName(mire, "Fireball").id);
    assert.equal(fireball.ticked, false);
    assert.equal(fireball.published, "Fireball");
    assert.equal(fireball.name, "Fireball Variant");
    const goblin = mireReviews.get(byName(mire, "Mire Goblin").id);
    assert.equal(goblin.ok, true);
    assert.equal(goblin.match.how, "based");
    assert.equal(goblin.match.current, "Goblin");
    const lurker = mireReviews.get(byName(mire, "Bog Lurker").id);
    assert.ok(lurker.notes.some((note) => /glimmerburst/.test(note) && !/fog cloud/.test(note)));
    const kept = reviewEntry(reviewRequest(byName(mire, "Owlbear"), new Set()), { userId: "nobody", srd: null });
    assert.equal(kept.match.current, null);
    assert.equal(kept.monster.stats.maxHp, 59);
  });
}

await test("A file of 600 creatures is read a chunk at a time, pausing for the page between chunks, and its ticks make one bundle.", async () => {
  const monster = (n) => ({
    name: `Marsh Thing ${n}`,
    source: "Big",
    size: ["M"],
    type: "beast",
    alignment: ["U"],
    ac: [12],
    hp: { average: 10 + (n % 30), formula: "3d8" },
    speed: { walk: 30 },
    str: 12, dex: 12, con: 12, int: 3, wis: 10, cha: 5,
    cr: "1/2",
    trait: [{ name: "Muddy", entries: ["It is muddy. ".repeat(100)] }],
    action: [{ name: "Slam", entries: ["{@atk mw} {@hit 4} to hit, reach 5 ft., one target. {@h}6 ({@damage 1d8 + 2}) bludgeoning damage."] }],
  });
  const big = JSON.stringify({ _meta: { sources: [{ json: "Big", full: "Big Bestiary", version: "1" }] }, monster: Array.from({ length: 600 }, (_, n) => monster(n)) });
  assert.ok(big.length > 1_000_000, `the fixture is ${big.length} characters`);
  let pauses = 0;
  const started = performance.now();
  const read = await readImportFile("big.json", big, async () => {
    pauses += 1;
  });
  const took = performance.now() - started;
  assert.equal(read.entries.length, 600);
  assert.ok(pauses >= 600 / 25, `paused ${pauses} times`);
  assert.ok(took < 10_000, `read in ${Math.round(took)} ms`);
  const reviews = new Map(read.entries.map((entry) => [entry.id, reviewEntry(reviewRequest(entry, new Set()), { userId: "nobody" })]));
  const built = bundleFromReviews({ fileName: "big.json", format: "5etools", title: read.title, credits: read.credits }, read.entries, reviews, new Set(reviews.keys()), "own", "2026-12-21");
  assert.equal(built.counts.monsters, 600);
  const back = readBundle(JSON.stringify(built.bundle));
  assert.ok(!("error" in back), back.error);
  assert.equal(back.bundle.monsters.length, 600);
  assert.equal(back.bundle.privateSource, "");
});

console.log(`format-import: ${passed} passed${hasPack ? "" : " (content pack absent: the SRD 5.1 match cases were skipped)"}`);
