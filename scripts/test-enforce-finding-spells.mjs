// Detect Magic's answer names the school of what it finds (arc run
// 2026-12-26, #87).
//
// The cast answer said only that the spell was cast. Asked "what school is
// it?" the GM named none twice, and once cast the ritual a second time in
// place of the player's new action. The story's own magic is on no record,
// so the answer now says what the spell gives, lists the magic the server
// does know of with its school, and asks for the school of the rest by
// name; the sibling spells of finding say what each gives the same way.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-finding-spells");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { SCHOOLS, auraLine, findingOf } = await import("../src/lib/dm/finding-spells-logic.ts");
const { findingAnswer } = await import("../src/lib/dm/finding-spells.ts");
const { spellSchoolFor } = await import("../src/lib/content/index.ts");

const ilvane = world.addHero({
  name: "Ilvane Merrow",
  class: "wizard",
  level: 3,
  abilities: { int: 16 },
  // Identify's pearl (SRD 5.1: a pearl worth at least 100 gp, not consumed).
  equipment: [{ name: "Pearl", qty: 1, worth: 100 }],
  spellcasting: {
    ability: "int",
    slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } },
    prepared: ["Detect Magic", "Identify", "Mage Armor"],
    known: [],
    cantrips: ["Light"],
    spellbook: ["Detect Magic", "Identify", "Mage Armor"],
  },
});

await test("Each spell of finding says what its caster learns; Detect Magic names every school; any other spell says nothing more.", () => {
  const detect = findingOf("Detect Magic");
  for (const school of SCHOOLS) {
    assert.ok(detect.learns.includes(school), school);
  }
  assert.match(detect.learns, /learns its school\. Name the school of everything you tell as magical, in the narration/);
  assert.match(findingOf("identify").learns, /whether it needs attunement and how many charges it has/);
  assert.match(findingOf("Detect Evil and Good").learns, /aberration, celestial, elemental, fey, fiend or undead/);
  assert.match(findingOf("Detect Poison and Disease").learns, /which kind of poison, creature or disease/);
  assert.equal(findingOf("Mage Armor"), null);
  assert.equal(auraLine({ what: "mage armor", on: "on Ilvane", school: "abjuration" }), "mage armor (on Ilvane): abjuration");
  assert.match(auraLine({ what: "Wand of Secrets", on: "Pip carries it", school: null }), /no school on record, name one if it has any$/);
});

await test("F12: Detect Magic cast as a ritual answers with the schools to name, and with the magic the server knows of beside the caster.", async () => {
  await world.invoke("cast_buff", { characterId: ilvane.id, spell: "Mage Armor", targetCharacterIds: [ilvane.id] });
  const cast = await world.invoke("use_spell_slot", { characterId: ilvane.id, spell: "Detect Magic", ritual: true, reason: "Ilvane reads what glows down here" });
  assert.equal(cast.ok, true, JSON.stringify(cast));
  assert.match(cast.result.learns, /abjuration, conjuration, divination, enchantment, evocation, illusion, necromancy, transmutation/);
  assert.ok(cast.result.auras?.some((line) => /^mage armor \(on Ilvane Merrow\): abjuration$/i.test(line)), JSON.stringify(cast.result.auras));
});

await test("The same answer comes through cast_buff, the door a local narrator sends a utility spell to, and through a slot cast.", async () => {
  const buffed = await world.invoke("cast_buff", { characterId: ilvane.id, spell: "Detect Magic", ritual: true, reason: "again, by the door" });
  assert.equal(buffed.ok, true, JSON.stringify(buffed));
  assert.match(buffed.result.learns, /Name the school of everything you tell as magical/);
  const identified = await world.invoke("use_spell_slot", { characterId: ilvane.id, spell: "Identify", ritual: true, reason: "the brass tag" });
  assert.equal(identified.ok, true, JSON.stringify(identified));
  assert.match(identified.result.learns, /^The caster learns what one object touched does/);
  assert.equal(identified.result.auras, undefined);
});

await test("A spell that finds nothing adds nothing to its answer.", () => {
  assert.deepEqual(findingAnswer(world.campaign(), "Mage Armor", (spell) => spellSchoolFor(spell, [])), {});
});

await finish();
