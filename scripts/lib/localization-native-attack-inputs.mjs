import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parseAttack } from "../../src/lib/bestiary/attack-parse.ts";
import { enemyAttackFacts } from "../../src/lib/dm/enemy-attack-facts.ts";
import { normalizedPublishedAbility } from "../../src/lib/i18n/published-ability-normalization.ts";
import { parseAbilityText } from "../../src/lib/dm/monster-abilities.ts";
import { enemyAbilityFacts, enemyAbilityResource } from "../../src/lib/dm/enemy-ability-facts.ts";

export function assertNativeAbilityInputs(review, catalog, repairs) {
  assert.equal(review.publicPackSha256, "f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c");
  const expected = new Map(), compact = value => value.replace(/\s+/g, " ").trim();
  for (const row of review.entries) {
    const owner = catalog[row.registryKey];assert.ok(owner);
    assert.equal(owner.sourceName, row.sourceName);assert.equal(owner.sourceDocument, row.sourceDocument);
    assert.equal(owner.abilities[row.definition]?.name, row.russianName);
    const boundary = row.definition.indexOf("\0");assert.ok(boundary > 0);
    assert.deepEqual(Object.keys(row.input).sort(), ["desc", "name"]);
    if (row.repairId) {
      const repair = repairs.find(value => value.id === row.repairId);assert.ok(repair);
      assert.equal(repair.sourceName, owner.sourceName);assert.equal(repair.sourceDocument, owner.sourceDocument);
      assert.deepEqual(repair.translation, owner.abilities[row.definition]);
      assert.ok(repair.fragments.some(fragment => row.input.name.startsWith(fragment.name) && compact(row.input.desc) === compact(fragment.desc)));
    } else {
      assert.equal(row.input.name, row.definition.slice(0, boundary));
      assert.equal(compact(row.input.desc), compact(row.definition.slice(boundary + 1)));
    }
    const ability = parseAbilityText(row.input.name, row.input.desc);assert.ok(ability);
    assert.deepEqual({ ...enemyAbilityFacts(ability), resource: enemyAbilityResource(ability) }, row.facts);
    const inputs = expected.get(row.registryKey) ?? {};
    assert.ok(!Object.hasOwn(inputs, row.definition));inputs[row.definition] = row.input;expected.set(row.registryKey, inputs);
  }
  for (const [key, owner] of Object.entries(catalog)) assert.deepEqual(owner.abilityInputs, expected.get(key), key + ": only reviewed original ability parser inputs");
  assert.equal(review.count, review.entries.length);
  return review.count;
}

export function assertNativeAttackInputs(review, catalog) {
  assert.equal(review.publicPackSha256, "f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c");
  const expected = new Map();
  for (const row of review.entries) {
    const owner = catalog[row.registryKey];assert.ok(owner);
    assert.equal(owner.sourceName, row.sourceName);assert.equal(owner.sourceDocument, row.sourceDocument);
    assert.equal(owner.abilities[row.definition]?.name, row.russianName);
    const boundary = row.definition.indexOf("\0");assert.ok(boundary > 0);
    assert.equal(row.rawSource.name, row.definition.slice(0, boundary));
    assert.equal(row.rawSource.desc, row.definition.slice(boundary + 1));
    assert.equal(createHash("sha256").update(JSON.stringify(row.rawSource)).digest("hex"), row.sourceSha256);
    const fields = Object.fromEntries(["attack_bonus", "damage_dice", "damage_bonus"].filter(key => Object.hasOwn(row.rawSource, key)).map(key => [key, row.rawSource[key]]));
    assert.deepEqual(row.fields, fields);
    for (const [field, value] of Object.entries(fields)) {
      assert.equal(typeof value, field === "damage_dice" ? "string" : "number");
      if (typeof value === "number") assert.ok(Number.isFinite(value));
    }
    const definitions = [{ name: row.rawSource.name, desc: row.rawSource.desc }, normalizedPublishedAbility(owner, row.definition)].filter(Boolean);
    assert.ok(definitions.some(definition => {
      const attack = parseAttack({ ...definition, ...fields });
      return attack && JSON.stringify(enemyAttackFacts(attack)) === JSON.stringify(row.facts);
    }), row.slug + ": all canonical facts reproduced by the original structured input");
    const inputs = expected.get(row.registryKey) ?? {};
    assert.ok(!Object.hasOwn(inputs, row.definition));inputs[row.definition] = fields;expected.set(row.registryKey, inputs);
  }
  for (const [key, owner] of Object.entries(catalog)) assert.deepEqual(owner.attackInputs, expected.get(key), key + ": only reviewed structured source inputs");
  assert.equal(review.count, review.entries.length);
  return review.count;
}
