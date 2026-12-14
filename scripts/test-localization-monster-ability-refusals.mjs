import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { monsterAbilityRefusalDisplay: display } = await import("../src/lib/i18n/monster-ability-refusal-display-logic.ts");
const { abilityRefusal, abilityKey, limitKey } = await import("../src/lib/dm/monster-abilities.ts");
const now = { turn: "2:synthetic-enemy", round: 2 };
const creature = "Captain_Willow · Искра Лесная";
const labels = { name: "Дыхание", parent: "Вихрь", group: "Виды дыхания" };
const base = { name: "Breath", save: "dex", dc: 13, damage: "2d6", damageType: "fire" };
const cases = [
  [{ ...base, partOf: "Whirlwind" }, {}, /второй спасбросок.*Вихрь.*тот же ход/],
  [{ ...base, recharge: 6 }, { spent: [abilityKey(base.name)] }, /d6.*6.*восстанавливается/],
  [{ ...base, recharge: 4, group: "Breath Weapons" }, { spent: [abilityKey("Breath Weapons")] }, /Виды дыхания.*d6.*4 или выше/],
  [{ ...base, perDay: 3 }, { uses: { [abilityKey(base.name)]: 3 } }, /\(3\).*Сегодня/],
  [{ ...base, perDay: 2, perRest: true }, { uses: { [abilityKey(base.name)]: 2 } }, /\(2\).*после отдыха/],
  [{ ...base, rechargeSpecial: true }, { uses: { [abilityKey(base.name)]: 1 } }, /условие|Условие/],
  [{ ...base, oncePer: "turn" }, { stamps: { [abilityKey(base.name)]: now.turn } }, /один раз за ход/],
  [{ ...base, oncePer: "round" }, { stamps: { [abilityKey(base.name)]: "round 2" } }, /один раз за раунд/],
];
let protectedCases = 0;
for (const [ability, ledger, expected] of cases) {
  const frozen = JSON.stringify({ ability, ledger });
  const reason = abilityRefusal(creature, ability, ledger, now)?.error;
  assert.ok(reason);assert.match(display(reason, creature, ability, labels, "ru"), expected);
  assert.ok(display(reason, creature, ability, labels, "ru").includes(creature));
  const prose = display(reason, creature, ability, labels, "ru").replaceAll(creature, "").replaceAll("d6", "");
  assert.doesNotMatch(prose, /[A-Za-z]{2,}/);
  for (const locale of ["en", "fr", "es", "de", "zh"]) {
    assert.equal(display(reason, creature, ability, labels, locale), undefined);protectedCases++;
  }
  for (const edited of [reason + " My authored text", "Моя собственная заметка", reason.toUpperCase()]) {
    assert.equal(display(edited, creature, ability, labels, "ru"), undefined);protectedCases++;
  }
  assert.equal(display(reason, "Another actor", ability, labels, "ru"), undefined);protectedCases++;
  assert.equal(display(null, creature, ability, labels, "ru"), undefined);protectedCases++;
  assert.equal(JSON.stringify({ ability, ledger }), frozen);
}
const secondary = cases[0][0];
assert.equal(abilityRefusal(creature, secondary, { stamps: { [abilityKey(secondary.partOf)]: now.turn } }, now), null);
assert.ok(abilityRefusal(creature, secondary, { stamps: { [abilityKey(secondary.partOf)]: "old-turn" } }, now));
assert.equal(limitKey(cases[2][0]), abilityKey("Breath Weapons"));
console.log(JSON.stringify({ systemRefusalStates: cases.length, protectedCases, canonicalLedgerUnchanged: true, authoredReasonsLiteral: true, foreignLocalesUnchanged: true }));
