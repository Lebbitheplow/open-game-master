import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { ruleQuantities } from "./localization-rule-quantities.mjs";

// A specific exporter corruption, not permission to repair arbitrary prose.
// Every word comes from an exact raw field, including the false headings.
export function assertPrintedSourceRepair(row, repair) {
  const hash = value => createHash("sha256").update(value).digest("hex");
  assert.equal(row.section, "traits");
  let complete;
  if (row.reconstruction === "same-publication-missing-spell-list") {
    const expected = {
      "khalkos-a5e": ["https://a5e.tools/node/1699", "The khalkoss spellcasting ability is Intelligence (spell save DC 16). It can innately cast the following spells, requiring no components:", "1/day each: alter self, plane shift (self only), telekinesis, teleportation circle"],
      "revilock-a5e": ["https://a5e.tools/node/1667", "The revilocks spellcasting ability is Intelligence (spell save DC 12). It can innately cast the following spells, requiring no components:", "At will: mage armor, mage hand, minor illusion (sound only)\n\n3/day each: gust of wind, invisibility"],
    }[row.slug];
    assert.ok(expected);
    assert.equal(row.document, "menagerie");
    assert.equal(row.ability, "Psionic Spellcasting");
    assert.equal(row.rawFragments.length, 1);
    assert.deepEqual(row.fragments, [{ name: row.ability, desc: expected[1], engine: "text" }]);
    assert.equal(row.rawFragments[0].name, row.ability);
    assert.equal(row.rawFragments[0].desc.replace(/\s+/g, " ").trim(), expected[1]);
    assert.equal(row.sourceWitness.url, expected[0]);
    assert.equal(row.sourceWitness.role, "primary-A5ESRD-published-spell-list");
    assert.equal(row.sourceWitness.license, "CC-BY-4.0");
    assert.equal(row.sourceWitness.publication, row.sourceTitle);
    assert.equal(row.sourceWitness.publishedSpellList, expected[2]);
    complete = `${expected[1]}\n\n${expected[2]}`;
    assert.equal(row.sourceWitness.english, complete);
    assert.equal(hash(complete), row.sourceWitness.englishSha256);
  } else if (row.reconstruction === "same-publication-complete-rule-witness") {
    const witnesses = {
      "devil-rimepacted:Snow Burrower": ["tob3", "https://kpogl.wiki/monster:rimepacted", "Can burrow only through nonmagical snowith ice.", "The rimepacted can burrow only through nonmagical snow and ice."],
      "giant-husk:Amorphous": ["tob2", "https://kpogl.wikidot.com/monster:giant-husk", "As the husk.", "The husk can move through a space as narrow as 1 inch wide without squeezing."],
      "giant-husk:Damage Transfer": ["tob2", "https://kpogl.wikidot.com/monster:giant-husk", "As the husk, except the other half of the damage is split evenly between all creatures grappled by the husk.", "While it is grappling a creature, the husk takes only half the damage dealt to it, and the other half of the damage is split evenly between all creatures grappled by the husk."],
    };
    const expected = witnesses[`${row.slug}:${row.ability}`];
    assert.ok(expected, "A complete external rule requires its own explicit reviewed source case");
    assert.equal(row.document, expected[0]);
    assert.equal(row.rawFragments.length, 1);
    assert.equal(row.fragments.length, 1);
    assert.equal(row.fragments[0].name, row.ability);
    assert.equal(row.fragments[0].desc, expected[2]);
    assert.equal(row.rawFragments[0].name, row.ability);
    assert.equal(row.rawFragments[0].desc, expected[2]);
    assert.equal(row.sourceWitness.url, expected[1]);
    assert.equal(row.sourceWitness.publication, row.sourceTitle);
    assert.equal(row.sourceWitness.license, "OGL-1.0a");
    assert.equal(row.sourceWitness.role, "same-publication-independent-open-game-content-transcription-not-publisher-site");
    assert.equal(row.sourceWitness.english, expected[3]);
    assert.equal(hash(row.sourceWitness.english), row.sourceWitness.englishSha256);
    complete = row.sourceWitness.english;
  } else if (row.reconstruction === "medusa-split-gaze-paragraphs") {
    assert.equal(row.slug, "medusa-queen-a5e");
    assert.equal(row.document, "menagerie");
    assert.equal(row.registryKey, "pack:menagerie:medusa-queen-a5e");
    assert.equal(row.ability, "Petrifying Gaze");
    assert.equal(row.rawFragments.length, 2);
    const [first, second] = row.rawFragments;
    assert.equal(first.name, "Petrifying Gaze");
    assert.equal(second.name, "A creature subject to the medusas petrifying gaze makes a DC 14 Constitution saving throw");
    assert.deepEqual(row.fragments, row.rawFragments.map(fragment => ({
      name: fragment.name.trim().slice(0, 80),
      desc: fragment.desc.replace(/\s+/g, " ").trim(),
      engine: "text",
    })));
    assert.equal(row.sourceWitness.url, "https://www.a5e.tools/node/1726");
    assert.equal(row.sourceWitness.role, "primary-A5ESRD-complete-gaze-paragraphs");
    assert.equal(row.sourceWitness.license, "CC-BY-4.0");
    assert.equal(row.sourceWitness.publication, row.sourceTitle);
    assert.deepEqual(row.sourceWitness.identity, { armor_class: 14, hit_points: 153, strength: 12, dexterity: 18, constitution: 16, intelligence: 12, wisdom: 14, charisma: 14 });
    complete = `${first.desc}\n\n${second.name}. ${second.desc}`;
  } else if (row.reconstruction === "source-heading-cap-80") {
    assert.ok(["flesh-guardian-a5e", "dead-mans-fingers-a5e", "sluagh-swarm"].includes(row.slug));
    assert.equal(row.rawFragments.length, 1);
    assert.equal(row.fragments.length, 1);
    const raw = row.rawFragments[0], fragment = row.fragments[0];
    assert.ok(raw.name.length > 80);
    assert.equal(fragment.name, raw.name.trim().slice(0, 80));
    assert.equal(fragment.savedName, fragment.name === fragment.name.trimEnd() ? undefined : fragment.name.trimEnd());
    assert.equal(fragment.desc, raw.desc.replace(/\s+/g, " ").trim());
    complete = `${raw.name}. ${raw.desc}`;
  } else {
    assert.equal(row.reconstruction, "shadow-giant-split-plane-paragraphs");
    assert.equal(row.slug, "shadow-giant");
    assert.equal(row.document, "tob2");
    assert.equal(row.registryKey, "pack:tob2:shadow-giant");
    assert.equal(row.rawFragments.length, 3);
    assert.deepEqual(row.fragments, row.rawFragments.map(fragment => ({ name: fragment.name, desc: fragment.desc.replace(/\s+/g, " ").trim(), engine: "text" })));
    const [first, second, third] = row.rawFragments;
    assert.equal(first.name, "Umbral Glimmer");
    assert.equal(second.name, "Shadow from the Material Plane");
    assert.equal(third.name, "Plane");
    const paragraphs = second.desc.split("\n\n");
    assert.equal(paragraphs.length, 2);
    complete = `${first.desc} ${second.name}.\n\n${paragraphs[0]}\n\n${paragraphs[1]} ${third.name}. ${third.desc}`;
  }
  assert.equal(row.english, complete);
  assert.equal(hash(complete), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(complete));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
  assert.match(row.russianName, /[А-Яа-яЁё]/);
  if (row.sourceWitness) {
    assert.deepEqual(Object.keys(row.sourceWitness.identity).sort(), ["armor_class", "hit_points", "strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"].sort());
    for (const value of Object.values(row.sourceWitness.identity)) assert.equal(typeof value, "number");
  }
  assert.deepEqual(repair, { id: row.id, sourceName: row.name, sourceDocument: row.sourceTitle, section: row.section, fragments: row.fragments, translation: { name: row.russianName, desc: row.russian } });
}
