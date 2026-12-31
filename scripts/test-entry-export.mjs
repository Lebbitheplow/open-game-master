// "Export for another tool" (src/lib/entry-export): a workshop's creatures,
// spells, items and feats written as 5etools homebrew JSON, Foundry VTT
// dnd5e documents, Improved Initiative stat blocks, Fantasy Statblocks YAML
// and Homebrewery Markdown, each read back (by this app's own paste and
// attack readers where they read the format, else by the plain reader below)
// to the numbers it left with. An entry brought in with no known licence is
// refused with the way to share it; an SRD 5.1 copy carries the CC-BY-4.0
// credit; a model's part is said in every format; several files come as a
// zip that unzips.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { checkMonsterDraft } = await import("../src/lib/bestiary/monster-draft.ts");
const { parseAttack } = await import("../src/lib/bestiary/attack-parse.ts");
const { readPaste } = await import("../src/lib/paste-import/paste-logic.ts");
const { readZipDirectory, zipEntryData } = await import("../src/lib/doc-import/zip-logic.ts");
const { importedProvenance, draftedProvenance, copiedProvenance } = await import("../src/lib/provenance/provenance-logic.ts");
const { EXPORT_FORMATS } = await import("../src/lib/entry-export/export-entry-logic.ts");
const exportLogic = await import("../src/lib/entry-export/export-entry-logic.ts");
const { runExport, downloadOf } = await import("../src/lib/entry-export/export-run-logic.ts");
const { foundryId } = await import("../src/lib/entry-export/foundry-common-logic.ts");
const { tagRolls } = await import("../src/lib/entry-export/fivetools-export-logic.ts");
const { toYaml } = await import("../src/lib/entry-export/yaml-write-logic.ts");
const { crc32 } = await import("../src/lib/entry-export/zip-write-logic.ts");
const { exportEntriesOf, entryStatus } = await import("../src/lib/entry-export/shelf-entries-logic.ts");
const { statBlockOf } = await import("../src/lib/book/book-statblock-logic.ts");
const { draftToData } = await import("../src/lib/bestiary/monster-draft.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

const checked = checkMonsterDraft({
  name: "Ember Hound",
  ac: 14,
  maxHp: 26,
  dexMod: 2,
  speed: "40 ft., climb 20 ft.",
  attacks: [{ name: "Bite", toHit: 4, damage: "2d6+2", type: "fire", reach: 5 }],
  traits: ["Keen Smell: The hound has advantage on Wisdom (Perception) checks that rely on smell."],
  resist: "fire",
  immune: "",
  vulnerable: "cold",
  conditionImmune: "",
  cr: 1,
  xp: 200,
  size: "Medium",
  type: "beast",
  alignment: "unaligned",
  abilities: { str: 14, dex: 15, con: 14, int: 3, wis: 12, cha: 6 },
  saveMods: { str: 2, dex: 4, con: 2, int: -4, wis: 1, cha: -2 },
  skills: { perception: 3 },
  senses: { darkvision: 60, passivePerception: 13 },
  languages: "",
  extraDamagePerRound: 0,
});
assert.ok(!("error" in checked), JSON.stringify(checked));
const hound = checked.draft;

const own = { id: "m1", kind: "monster", name: hound.name, data: { desc: "A hound of the ash wastes.", provenance: { origin: "made" } }, monster: hound };
const spell = {
  id: "s1",
  kind: "spell",
  name: "Cinder Burst",
  data: {
    desc: "A bead of fire bursts at a point you choose. Each creature in a 20-foot-radius sphere must make a Dexterity saving throw, taking 6d6 fire damage on a failed save, or half as much on a successful one.",
    higher_level: "The damage increases by 1d6 for each slot level above 3rd.",
    level: 3,
    school: "evocation",
    casting_time: "1 action",
    range: "120 feet",
    components: "V, S, M",
    material: "a pinch of soot",
    duration: "Instantaneous",
    classes: ["wizard", "sorcerer"],
    mech: { resolution: "save", save: "dex", halfOnSave: true, damageType: "fire", dice: { base: "6d6", perSlotLevel: "1d6", baseLevel: 3 }, area: true, areaFeet: 20, areaShape: "sphere" },
  },
};
const item = {
  id: "i1",
  kind: "item",
  name: "Ashen Blade",
  data: { desc: "Its edge smoulders.", itemKind: "weapon", rarity: "rare", requiresAttunement: true, cost: "500 gp", weight: 3, weapon: { name: "Ashen Blade", base: "Longsword", category: "martial", kind: "melee", damage: "1d8 slashing", properties: ["versatile"] }, weaponRiders: { bonus: 1 } },
};
const feat = {
  id: "f1",
  kind: "feat",
  name: "Kindled Heart",
  data: { desc: "You can call warmth back into a friend.", prerequisite: "Constitution 13", uses: { count: 2, recharge: "short", action: "bonus", effect: { kind: "heal", dice: "1d8" } } },
};
const context = { title: "Ash Wastes", author: "Test Author", now: new Date("2026-12-21T12:00:00Z") };

test("An entry brought in with no known licence is refused with the way to share it; one whose licence the author picked leaves.", () => {
  const pasted = { ...spell, name: "Pasted Spark", data: { ...spell.data, provenance: importedProvenance({ format: "pasted text" }) } };
  const verdict = exportLogic.clearanceOf(pasted);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /no known licence.*Credit and licence/);
  const licensed = { ...pasted, data: { ...pasted.data, provenance: { ...pasted.data.provenance, licence: "cc-by-4.0", authors: ["Rin Vale"], source: "Spark Codex" } } };
  const ok = exportLogic.clearanceOf(licensed);
  assert.equal(ok.ok, true);
  assert.match(ok.notice, /Rin Vale.*CC-BY-4\.0/);
  const result = runExport("5etools", [own, pasted], context);
  assert.deepEqual(result.included, ["Ember Hound"]);
  assert.equal(result.refused.length, 1);
  assert.equal(result.refused[0].name, "Pasted Spark");
});

test("A copy of an SRD 5.1 entry carries the SRD's CC-BY-4.0 credit word for word; the author's own work carries none.", () => {
  const copy = { ...spell, data: { ...spell.data, provenance: copiedProvenance({ source: "bundled" }) } };
  const verdict = exportLogic.clearanceOf(copy);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.notice, exportLogic.SRD_ATTRIBUTION);
  assert.equal(exportLogic.clearanceOf(own).notice, "");
  const homebrewery = runExport("homebrewery", [copy], context).files[0].text;
  assert.ok(homebrewery.includes("System Reference Document 5.1"));
  const five = JSON.parse(runExport("5etools", [copy], context).files[0].text);
  assert.ok(five.spell[0].entries.some((line) => line.includes("Creative Commons Attribution 4.0")));
});

test("A format that holds no such kind leaves it out and says so.", () => {
  const result = runExport("fantasy-statblocks", [own, spell], context);
  assert.deepEqual(result.included, ["Ember Hound"]);
  assert.equal(result.skipped[0].name, "Cinder Burst");
  assert.match(result.skipped[0].reason, /holds no spells/);
});

test("5etools: one file, its sources crediting the author and an entry's own credit, the classic edition, rolls in the site's tags; the attack reads back to its numbers.", () => {
  const credited = { ...item, name: "Glass Charm", data: { desc: "A charm.", itemKind: "gear", provenance: { origin: "imported", format: "pasted text", licence: "cc-by-4.0", authors: ["Mira Holt"], source: "Charms Compendium", url: "https://example.org/charms", version: "2.1" } } };
  const result = runExport("5etools", [own, spell, item, feat, credited], context);
  assert.equal(result.files.length, 1);
  assert.equal(result.files[0].name, "test_author; ash_wastes.json");
  const json = JSON.parse(result.files[0].text);
  assert.equal(json._meta.edition, "classic");
  assert.equal(json._meta.ai, undefined);
  const home = json._meta.sources.find((source) => source.full === "Ash Wastes");
  assert.deepEqual(home.authors, ["Test Author"]);
  const charms = json._meta.sources.find((source) => source.full === "Charms Compendium");
  assert.deepEqual(charms.authors, ["Mira Holt"]);
  assert.equal(charms.url, "https://example.org/charms");
  assert.equal(charms.version, "2.1");
  for (const source of json._meta.sources) {
    assert.match(source.json, /^[A-Za-z0-9]+$/);
    assert.ok(source.abbreviation && source.full && source.version);
  }
  assert.equal(json.item.find((entry) => entry.name === "Glass Charm").source, charms.json);
  const monster = json.monster[0];
  assert.equal(monster.ac[0], 14);
  assert.deepEqual(monster.hp, { average: 26, formula: "4d8 + 8" });
  assert.equal(monster.str, 14);
  assert.deepEqual(monster.save, { dex: "+4" });
  assert.deepEqual(monster.skill, { perception: "+3" });
  assert.deepEqual(monster.speed, { walk: 40, climb: 20 });
  assert.deepEqual(monster.resist, ["fire"]);
  assert.equal(monster.cr, "1");
  const bite = monster.action.find((entry) => entry.name === "Bite").entries[0];
  assert.match(bite, /\{@atk mw\} \{@hit 4\} to hit/);
  assert.match(bite, /\{@damage 2d6 ?\+ ?2\}/);
  // The site's tags stripped, the bestiary's own attack reader reads the words back.
  const plain = bite.replace(/\{@atk mw\}/, "Melee Weapon Attack:").replace(/\{@h\}/, "Hit: ").replace(/\{@\w+ ([^}]*)\}/g, (_, inner) => (/^-?\d+$/.test(inner) ? `${inner.startsWith("-") ? "" : "+"}${inner}` : inner));
  const attack = parseAttack({ name: "Bite", desc: plain });
  assert.equal(attack.toHit, 4);
  assert.equal(attack.damage.replace(/\s+/g, ""), "2d6+2");
  assert.equal(attack.type, "fire");
  const cinder = json.spell[0];
  assert.equal(cinder.level, 3);
  assert.equal(cinder.school, "V");
  assert.deepEqual(cinder.time, [{ number: 1, unit: "action" }]);
  assert.deepEqual(cinder.range, { type: "point", distance: { type: "feet", amount: 120 } });
  assert.deepEqual(cinder.duration, [{ type: "instant" }]);
  assert.deepEqual(cinder.components, { v: true, s: true, m: "a pinch of soot" });
  assert.equal(cinder.entriesHigherLevel[0].name, "At Higher Levels");
  assert.deepEqual(cinder.classes.fromClassList.map((klass) => klass.name), ["Wizard", "Sorcerer"]);
  const blade = json.item.find((entry) => entry.name === "Ashen Blade");
  assert.equal(blade.type, "M");
  assert.equal(blade.dmg1, "1d8");
  assert.equal(blade.dmgType, "S");
  assert.deepEqual(blade.property, ["V"]);
  assert.equal(blade.bonusWeapon, "+1");
  assert.equal(blade.value, 50_000);
  assert.equal(blade.reqAttune, true);
  assert.deepEqual(json.feat[0].prerequisite, [{ other: "Constitution 13" }]);
  assert.ok(result.lost.some((entry) => entry.name === "Kindled Heart" && entry.what.some((line) => /limited uses/.test(line))));
});

test("The roll tags cover a book's attack, save and damage words.", () => {
  assert.equal(
    tagRolls("Ranged Spell Attack: −1 to hit, range 60 ft. Hit: 9 (2d8) cold damage. DC 12 Constitution saving throw."),
    "{@atk rs} {@hit -1} to hit, range 60 ft. {@h}9 ({@damage 2d8}) cold damage. {@dc 12} Constitution saving throw.",
  );
});

test("A model's part is said in every format: 5etools' own _meta.ai flag, Foundry's flag and description, the other files' words.", () => {
  const drafted = { ...own, data: { ...own.data, provenance: draftedProvenance() } };
  const five = JSON.parse(runExport("5etools", [drafted], context).files[0].text);
  assert.equal(five._meta.ai, true);
  assert.ok(JSON.stringify(five.monster[0]).includes(exportLogic.AI_LINE));
  const foundry = JSON.parse(runExport("foundry", [drafted], context).files[0].text);
  assert.equal(foundry.flags["open-game-master"].aiContent, true);
  assert.ok(foundry.system.details.biography.value.includes(exportLogic.AI_LINE));
  assert.ok(runExport("improved-initiative", [drafted], context).files[0].text.includes(exportLogic.AI_LINE));
  const yaml = runExport("fantasy-statblocks", [drafted], context).files[0].text;
  assert.match(yaml, /^# .*\n# Contains AI-drafted content\./);
  assert.match(yaml, /\nai_content: true\n/);
  assert.ok(runExport("homebrewery", [drafted], context).files[0].text.includes(exportLogic.AI_LINE));
});

test("Foundry: a creature is an npc Actor whose numbers are the block's, its attack an embedded weapon with a flat to-hit and the block's damage formula.", () => {
  const result = runExport("foundry", [own], context);
  assert.equal(result.files[0].name, "fvtt-Actor-ember_hound.json");
  const actor = JSON.parse(result.files[0].text);
  assert.equal(actor.type, "npc");
  assert.equal(actor.system.attributes.ac.flat, 14);
  assert.equal(actor.system.attributes.ac.calc, "flat");
  assert.equal(actor.system.attributes.hp.max, 26);
  assert.equal(actor.system.attributes.hp.formula, "4d8+8");
  assert.equal(actor.system.attributes.movement.climb, 20);
  assert.equal(actor.system.attributes.senses.darkvision, 60);
  assert.equal(actor.system.details.cr, 1);
  assert.equal(actor.system.traits.size, "med");
  assert.deepEqual(actor.system.traits.dr.value, ["fire"]);
  assert.deepEqual(actor.system.traits.dv.value, ["cold"]);
  // Dex 15 (+2) with a proficiency of +2 gives +4, the block's own save.
  assert.equal(actor.system.abilities.dex.proficient, 1);
  assert.equal(actor.system.abilities.dex.bonuses.save, "");
  assert.equal(actor.system.abilities.str.proficient, 0);
  // Perception +3 is Wis +1 and +2 proficiency.
  assert.deepEqual(actor.system.skills.prc, { value: 1, ability: "wis", bonuses: { check: "", passive: "" } });
  const bite = actor.items.find((entry) => entry.name === "Bite");
  assert.equal(bite.type, "weapon");
  const [activity] = Object.values(bite.system.activities);
  assert.equal(activity.type, "attack");
  assert.equal(activity.attack.flat, true);
  assert.equal(activity.attack.bonus, "4");
  assert.deepEqual(activity.damage.parts[0].custom, { enabled: true, formula: "2d6+2" });
  assert.deepEqual(activity.damage.parts[0].types, ["fire"]);
  assert.equal(Object.keys(bite.system.activities)[0], activity._id);
  const smell = actor.items.find((entry) => entry.name === "Keen Smell");
  assert.equal(smell.type, "feat");
  assert.equal(smell.system.type.value, "monster");
  for (const entry of actor.items) assert.match(entry._id, /^[A-Za-z0-9]{16}$/);
});

test("Foundry: a spell's mechanics become a save activity with its slot scaling and area; a feat's uses become the item's uses, spent by its heal; what has no place is said in the GM's part and the flags.", () => {
  const result = runExport("foundry", [spell, feat, item], context);
  assert.equal(result.files.length, 3);
  const [spellDoc, featDoc, itemDoc] = result.files.map((file) => JSON.parse(file.text));
  assert.equal(spellDoc.type, "spell");
  assert.equal(spellDoc.system.level, 3);
  assert.equal(spellDoc.system.school, "evo");
  assert.deepEqual(spellDoc.system.properties, ["vocal", "somatic", "material"]);
  assert.deepEqual(spellDoc.system.range, { value: "120", units: "ft", special: "" });
  assert.equal(spellDoc.system.target.template.type, "sphere");
  assert.equal(spellDoc.system.target.template.size, "20");
  const save = Object.values(spellDoc.system.activities)[0];
  assert.equal(save.type, "save");
  assert.deepEqual(save.save.ability, ["dex"]);
  assert.equal(save.save.dc.calculation, "spellcasting");
  assert.equal(save.damage.onSave, "half");
  assert.equal(save.damage.parts[0].number, 6);
  assert.equal(save.damage.parts[0].denomination, 6);
  assert.deepEqual(save.damage.parts[0].scaling, { mode: "whole", number: 1, formula: "" });
  assert.equal(featDoc.system.uses.max, "2");
  assert.equal(featDoc.system.uses.recovery[0].period, "sr");
  const heal = Object.values(featDoc.system.activities)[0];
  assert.equal(heal.type, "heal");
  assert.equal(heal.activation.type, "bonus");
  assert.equal(heal.consumption.targets[0].type, "itemUses");
  assert.equal(heal.healing.denomination, 8);
  assert.equal(featDoc.system.requirements, "Constitution 13");
  assert.equal(itemDoc.type, "weapon");
  assert.equal(itemDoc.system.type.value, "martialM");
  assert.equal(itemDoc.system.magicalBonus, 1);
  assert.equal(itemDoc.system.rarity, "rare");
  assert.equal(itemDoc.system.attunement, "required");
  assert.deepEqual(itemDoc.system.price, { value: 500, denomination: "gp" });
  assert.ok(itemDoc.system.properties.includes("ver"));
  // A spell that leaves a condition says so where only the GM reads it.
  const holding = { ...spell, name: "Ash Bind", data: { ...spell.data, mech: { resolution: "save", save: "str", condition: { name: "restrained", rounds: 10 } } } };
  const bound = runExport("foundry", [holding], context);
  const doc = JSON.parse(bound.files[0].text);
  assert.match(doc.system.description.value, /<section class="secret">.*restrained/);
  assert.ok(doc.flags["open-game-master"].notExported.some((line) => /restrained/.test(line)));
  assert.ok(bound.lost[0].what.some((line) => /restrained/.test(line)));
});

test("Foundry ids are sixteen letters and digits, the same for the same entry every time.", () => {
  assert.match(foundryId("Ember Hound|attack|Bite"), /^[A-Za-z0-9]{16}$/);
  assert.equal(foundryId("a"), foundryId("a"));
  assert.notEqual(foundryId("a"), foundryId("b"));
});

test("Improved Initiative: a creature's stat block and a spell, each its own file, reading back to their numbers.", () => {
  const result = runExport("improved-initiative", [own, spell], context);
  assert.deepEqual(result.files.map((file) => file.name), ["ember_hound.json", "cinder_burst.json"]);
  const block = JSON.parse(result.files[0].text);
  assert.equal(block.Name, "Ember Hound");
  assert.equal(block.Type, "Medium beast, unaligned");
  assert.deepEqual(block.HP, { Value: 26, Notes: "(4d8 + 8)" });
  assert.equal(block.AC.Value, 14);
  assert.deepEqual(block.Abilities, { Str: 14, Dex: 15, Con: 14, Int: 3, Wis: 12, Cha: 6 });
  assert.deepEqual(block.Saves, [{ Name: "Dex", Modifier: 4 }]);
  assert.deepEqual(block.Skills, [{ Name: "Perception", Modifier: 3 }]);
  assert.equal(block.Challenge, "1");
  const attack = parseAttack({ name: block.Actions[0].Name, desc: block.Actions[0].Content });
  assert.equal(attack.toHit, 4);
  assert.equal(attack.type, "fire");
  const cinder = JSON.parse(result.files[1].text);
  assert.equal(cinder.Level, 3);
  assert.equal(cinder.School, "Evocation");
  assert.equal(cinder.Components, "V, S, M (a pinch of soot)");
});

// The YAML an export writes, read back: block maps, block lists, JSON-quoted
// strings, numbers and booleans, nothing more.
function readYaml(text) {
  const rows = text.split("\n").filter((line) => line.trim() && !line.trimStart().startsWith("#")).map((line) => ({ indent: line.length - line.trimStart().length, body: line.trim() }));
  let at = 0;
  const scalar = (raw) => (raw.startsWith('"') ? JSON.parse(raw) : raw === "true" ? true : raw === "false" ? false : raw === "[]" ? [] : raw === "{}" ? {} : Number(raw));
  const key = (raw) => (raw.startsWith('"') ? JSON.parse(raw) : raw);
  const pair = (body) => {
    const match = /^("(?:[^"\\]|\\.)*"|[^:]+):(?: (.*))?$/.exec(body);
    return [key(match[1]), match[2]];
  };
  function block(indent) {
    if (rows[at].body.startsWith("- ")) {
      const list = [];
      while (at < rows.length && rows[at].indent === indent && rows[at].body.startsWith("- ")) {
        const rest = rows[at].body.slice(2);
        if (/^("(?:[^"\\]|\\.)*"|[A-Za-z_][\w ]*):( |$)/.test(rest)) {
          rows[at] = { indent: indent + 2, body: rest };
          list.push(block(indent + 2));
        } else {
          list.push(scalar(rest));
          at += 1;
        }
      }
      return list;
    }
    const map = {};
    while (at < rows.length && rows[at].indent === indent && !rows[at].body.startsWith("- ")) {
      const [name, value] = pair(rows[at].body);
      at += 1;
      map[name] = value === undefined ? block(rows[at].body.startsWith("- ") ? indent : rows[at].indent) : scalar(value);
    }
    return map;
  }
  return block(0);
}

test("Fantasy Statblocks: a creature's 5e-layout YAML reads back to the same block, and a name with a colon stays a name.", () => {
  const result = runExport("fantasy-statblocks", [own], context);
  assert.equal(result.files[0].name, "ember_hound.yaml");
  const block = readYaml(result.files[0].text);
  assert.equal(block.name, "Ember Hound");
  assert.equal(block.ac, 14);
  assert.equal(block.hp, 26);
  assert.equal(block.hit_dice, "4d8 + 8");
  assert.deepEqual(block.stats, [14, 15, 14, 3, 12, 6]);
  assert.deepEqual(block.saves, [{ dexterity: 4 }]);
  assert.deepEqual(block.skillsaves, [{ perception: 3 }]);
  assert.equal(block.cr, "1");
  assert.equal(block.traits[0].name, "Keen Smell");
  const attack = parseAttack({ name: block.actions[0].name, desc: block.actions[0].desc });
  assert.equal(attack.toHit, 4);
  const odd = readYaml(toYaml({ name: "Spark: the Second", list: ["- not a list", "# not a comment"], nested: [{ a: 1, b: "x" }] }));
  assert.deepEqual(odd, { name: "Spark: the Second", list: ["- not a list", "# not a comment"], nested: [{ a: 1, b: "x" }] });
});

test("Homebrewery: the creature block, spell and item snippets read back through this app's own paste reader.", () => {
  const text = runExport("homebrewery", [own, spell, item, feat], context).files[0].text;
  assert.ok(text.startsWith("{{monster,frame\n## Ember Hound"));
  const [creatureText, rest] = [text.slice(0, text.indexOf("}}") + 2), text.slice(text.indexOf("}}") + 2)];
  const monster = readPaste(creatureText, "monster").monster;
  assert.equal(monster.name, "Ember Hound");
  assert.equal(monster.armor_class, 14);
  assert.equal(monster.hit_points, 26);
  assert.equal(monster.strength, 14);
  const bite = monster.actions.find((entry) => entry.name === "Bite");
  const attack = parseAttack(bite);
  assert.equal(attack.toHit, 4);
  assert.equal(attack.type, "fire");
  const spellText = rest.slice(rest.indexOf("#### Cinder Burst"), rest.indexOf("#### Ashen Blade"));
  const read = readPaste(spellText, "spell");
  assert.equal(read.name, "Cinder Burst");
  assert.equal(read.spell.level, 3);
  assert.equal(read.spell.school, "evocation");
  assert.equal(read.spell.casting_time, "1 action");
  assert.match(read.spell.range, /120 feet/);
  const itemText = rest.slice(rest.indexOf("#### Ashen Blade"), rest.indexOf("#### Kindled Heart"));
  const readItem = readPaste(itemText, "item");
  assert.equal(readItem.name, "Ashen Blade");
  assert.equal(readItem.item.rarity, "rare");
  assert.equal(readItem.item.requiresAttunement, true);
});

test("Several files come as one zip that unzips to the same files; one file comes as itself.", () => {
  const result = runExport("foundry", [own, spell], context);
  const download = downloadOf(result, context);
  assert.equal(download.name, "ash_wastes-foundry.zip");
  assert.equal(download.mime, "application/zip");
  const entries = readZipDirectory(download.bytes);
  assert.deepEqual(entries.map((entry) => entry.name), result.files.map((file) => file.name));
  const decoder = new TextDecoder();
  entries.forEach((entry, index) => assert.equal(decoder.decode(zipEntryData(download.bytes, entry)), result.files[index].text));
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const single = downloadOf(runExport("homebrewery", [spell], context), context);
  assert.equal(single.name, "ash_wastes.md");
  assert.equal(single.mime, "text/markdown");
  assert.equal(downloadOf(runExport("homebrewery", [], context), context), null);
});

test("Two entries of the same name land as two files.", () => {
  const twin = { ...own, id: "m2" };
  const names = runExport("fantasy-statblocks", [own, twin], context).files.map((file) => file.name);
  assert.deepEqual(names, ["ember_hound.yaml", "ember_hound-2.yaml"]);
});

test("The shelf as the dialog lists it: creatures rebuilt from their stored block, then every kind of homebrew, each with what the format picked says of it.", () => {
  const rows = [
    { id: "b1", kind: "background", name: "Ash Walker", data: { desc: "x" } },
    { id: "s1", kind: "spell", name: "Cinder Burst", data: spell.data },
    { id: "m1", kind: "monster", name: "Ember Hound", data: draftToData(hound, "A hound.") },
    { id: "s2", kind: "spell", name: "Borrowed Spark", data: { desc: "x", provenance: importedProvenance({ format: "pasted text" }) } },
    { id: "f1", kind: "feat", name: "Kindled Heart", data: { desc: "x", provenance: draftedProvenance() } },
  ];
  const listed = exportEntriesOf(rows);
  assert.deepEqual(listed.map((entry) => entry.name), ["Ember Hound", "Borrowed Spark", "Cinder Burst", "Kindled Heart", "Ash Walker"]);
  // A background goes in no other tool's file; the PDF holds every kind.
  for (const format of EXPORT_FORMATS) assert.equal(entryStatus(listed[4], format).state, format === "pdf" ? "ready" : "elsewhere", format);
  assert.equal(entryStatus(listed[1], "pdf").state, "refused", "a PDF hands an entry on like any other file");
  const pdf = runExport("pdf", listed, context);
  assert.deepEqual([pdf.included, pdf.refused.map((entry) => entry.name), pdf.files], [["Ember Hound", "Cinder Burst", "Kindled Heart", "Ash Walker"], ["Borrowed Spark"], []], "the PDF itself is set in the browser from what is cleared");
  assert.equal(listed[0].monster.stats.ac, 14);
  assert.deepEqual(entryStatus(listed[0], "homebrewery"), { state: "ready", ai: false, srd: false });
  assert.equal(entryStatus(listed[1], "5etools").state, "refused");
  assert.equal(entryStatus(listed[2], "fantasy-statblocks").state, "elsewhere");
  assert.deepEqual(entryStatus(listed[3], "foundry"), { state: "ready", ai: true, srd: false });
});

test("A boss's phases and regional effects leave in every format, as traits in words, and are in the block a card prints.", () => {
  const boss = checkMonsterDraft({
    name: "Ember Wyrm",
    ac: 17,
    maxHp: 200,
    dexMod: 0,
    saveMods: {},
    speed: "40",
    cr: 10,
    attacks: [{ name: "Claw", toHit: 8, damage: "2d8+4", type: "slashing" }],
    phases: [
      { name: "Molten Fury", at: 50, ac: 19, attacks: [{ name: "Lava Spit", toHit: 8, damage: "3d10", type: "fire" }], legendaryActions: 5, resist: "cold", line: "Its scales crack and fire pours out." },
      { name: "Last Ember", at: 0, freshHp: 60, traits: ["Death Throes. When it dies it explodes."] },
    ],
    regional: { effects: ["Springs within a mile run hot."], fadeDays: "1d10" },
  });
  assert.ok(!("error" in boss), JSON.stringify(boss));
  const block = statBlockOf("Ember Wyrm", boss.draft.stats);
  const phases = block.sections.find((section) => section.title === "Phases");
  assert.deepEqual(phases.entries.map((entry) => entry.name), ["Molten Fury", "Last Ember"]);
  assert.match(phases.entries[0].text, /^Its scales crack and fire pours out\. When it has 50% of its hit points or fewer, its AC becomes 19; it takes 5 legendary actions a round; it resists cold; it attacks as written below, in place of its other attacks\. Lava Spit\. Melee Weapon Attack: \+8 to hit/);
  assert.match(phases.entries[1].text, /^When it drops to 0 hit points, it rises with 60 hit points\. Death Throes\. When it dies it explodes\.$/);
  const regional = block.sections.find((section) => section.title === "Regional Effects");
  assert.deepEqual(regional.entries.map((entry) => entry.text), ["Springs within a mile run hot."]);
  assert.equal(regional.intro, "When it dies, these effects fade over 1d10 days.");
  // A creature with neither prints neither.
  assert.ok(!statBlockOf("Ember Hound", hound.stats).sections.some((section) => section.title === "Phases" || section.title === "Regional Effects"));
  const entry = { id: "m9", kind: "monster", name: "Ember Wyrm", data: { desc: "A wyrm of embers.", provenance: { origin: "made" } }, monster: boss.draft };
  for (const format of ["5etools", "foundry", "improved-initiative", "fantasy-statblocks", "homebrewery"]) {
    const result = runExport(format, [entry], context);
    assert.deepEqual(result.included, ["Ember Wyrm"], format);
    const text = result.files.map((file) => file.text ?? "").join("\n");
    for (const words of ["Phase: Molten Fury", "Phase: Last Ember", "Lava Spit", "Regional Effects", "Springs within a mile run hot.", "fade over 1d10 days"]) {
      assert.ok(text.includes(words), `${format} left out "${words}"`);
    }
  }
});

console.log(`test-entry-export: ${passed} passed`);
