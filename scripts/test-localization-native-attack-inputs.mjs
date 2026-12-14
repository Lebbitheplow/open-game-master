import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { register } from "node:module";
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-native-attack-inputs-"));
process.env.ODM_ENV_FILE = path.join(directory, "absent.env");
process.env.SQLITE_DB_PATH = path.join(directory, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
globalThis.fetch = async () => { throw new Error("This display profile must not call network services"); };
let close = () => {};
process.once("exit", () => { close();fs.rmSync(directory, { recursive: true, force: true }); });
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { assertNativeAttackInputs } = await import("./lib/localization-native-attack-inputs.mjs");
const read = file => JSON.parse(fs.readFileSync(new URL(file, import.meta.url)));
const review = read("../docs/localization/upgrades/v0.45.0/native-attack-inputs-review.json");
const catalog = read("../src/lib/i18n/printed-abilities-ru.json");
assert.equal(assertNativeAttackInputs(review, catalog), 34);
let reviewNegatives = 0;
for (const mutate of [
  x => x.entries[0].fields.damage_dice = "999d99",
  x => x.entries[0].sourceSha256 = "changed",
  x => x.entries[0].sourceName = "My authored NPC",
  x => x.entries[0].russianName = "Другая атака",
  x => x.entries[0].facts.toHit++,
  x => x.entries[0].rawSource.desc += " An authored sentence.",
  x => x.entries.pop(),
]) {
  const edited = structuredClone(review);mutate(edited);
  assert.throws(() => assertNativeAttackInputs(edited, catalog));reviewNegatives++;
}
const { monsterHandDisplay } = await import("../src/lib/i18n/monster-hand-display-logic.ts");
const { deriveMonsterHand, monsterCalls } = await import("../src/lib/battlemap/monster-hand.ts");
const { enemyActionsView } = await import("../src/lib/dm/enemy-actions-view.ts");
const { enemyActionRules } = await import("../src/lib/bestiary/action-rules.ts");
const { parseMonster } = await import("../src/lib/bestiary/statblock.ts");
const { getEntryDetail } = await import("../src/lib/content/index.ts");
const { publicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
close = (await import("../src/lib/db/core.ts")).closeDatabaseForRestore;
const t = (key, vars) => translate("ru", key, vars);t.locale = "ru";
const hash = value => createHash("sha256").update(value).digest("hex");
const encounter = { id: "synthetic-encounter", campaignId: "synthetic-campaign", orderReady: true, order: [{ kind: "pc", characterId: "synthetic-pc", userId: "synthetic-user", name: "Captain_Willow", initiative: 15 }, { kind: "enemy", enemyId: "synthetic-enemy", name: "Authored foe", initiative: 12 }], turnIndex: 0, round: 2, surprisedIds: [], kind: "fight", status: "active", sides: {}, reactionsUsed: [], turnBudget: null, legendary: { pools: {}, lair: false, lairUsedRound: 0 } };
const stored = (stats, slug, cr) => ({ id: "synthetic-enemy", encounterId: encounter.id, campaignId: encounter.campaignId, slug, displayName: "Captain_Willow · Искра Лесная", maxHp: 200, currentHp: 200, ac: 20, initiative: 12, status: "alive", cr, xp: 0, conditions: [], conditionMeta: {}, concentration: null, stats, createdAt: "", updatedAt: "" });
const publicEnemy = enemy => ({ id: enemy.id, name: enemy.displayName, slug: enemy.slug, status: enemy.status, conditions: [], actions: enemyActionsView(encounter, enemy), actionRules: enemyActionRules(enemy.stats) });
const mechanical = card => Object.fromEntries(Object.entries(card).filter(([field]) => !["name", "rules", "conditionLabel"].includes(field)));
const browserCases = [];
let sourceCards = 0, generatedCards = 0, protectedCases = 0, permissionCases = 0;
const verifyCard = (enemy, card, expected) => {
  const shown = monsterHandDisplay([card], enemy, "ru").cards[0];assert.equal(shown.name, expected);
  assert.deepEqual(mechanical(shown), mechanical(card));assert.strictEqual(shown.intent, card.intent);
  assert.deepEqual(monsterCalls(shown, ["synthetic-target"]), monsterCalls(card, ["synthetic-target"]));
  for (const locale of ["en", "fr", "es", "de", "zh"]) assert.strictEqual(monsterHandDisplay([card], enemy, locale).cards[0], card);
  for (const field of ["name", "dice", "damage", "toHit", "range", "damageType"]) {
    const edited = { ...card, [field]: typeof card[field] === "number" ? 999 : "My own value" };
    assert.strictEqual(monsterHandDisplay([edited], enemy, "ru").cards[0], edited);protectedCases++;
  }
  const authored = { ...card, rules: "My own rules", description: "Мой сюжет" };
  const kept = monsterHandDisplay([authored], enemy, "ru").cards[0];assert.equal(kept.rules, authored.rules);assert.equal(kept.description, authored.description);protectedCases++;
  browserCases.push({ slug: enemy.slug, enemy, canonical: card, expected: shown, expectedManual: monsterHandDisplay(deriveMonsterHand(t, enemy), enemy, "ru").manual });
};
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));const initial = hash(fs.readFileSync(fixture));assert.equal(initial, review.publicPackSha256);
  for (const row of review.entries) {
    const entry = getEntryDetail("monsters", row.slug), stats = parseMonster(entry.data, 1);
    assert.deepEqual(entry.data.actions.find(action => action.name === row.rawSource.name), row.rawSource);
    const enemy = publicEnemy(stored(stats, row.slug, stats.cr));
    const cards = deriveMonsterHand(t, enemy), card = cards.find(card => card.intent.action === "attack" && card.name === row.rawSource.name);
    const snapshot = JSON.stringify({ entry, stats, enemy, cards });
    verifyCard(enemy, card, row.russianName);sourceCards++;
    for (const field of ["toHit", "damage", "type", "range", "melee"]) {
      const edited = structuredClone(enemy), attack = edited.actions.attacks.find(attack => attack.name === row.rawSource.name);
      attack[field] = field === "melee" ? !attack[field] : field === "toHit" ? 999 : "authored";
      const changed = deriveMonsterHand(t, edited).find(candidate => candidate.id === card.id && candidate.name === row.rawSource.name);
      assert.equal(monsterHandDisplay([changed], edited, "ru").cards[0].name, row.rawSource.name);protectedCases++;
    }
    assert.equal(JSON.stringify({ entry, stats, enemy, cards }), snapshot);
  }
  assert.equal(hash(fs.readFileSync(fixture)), initial);
}
for (const cr of [0, 0.125, 1, 7, 30]) {
  const stats = parseMonster({ name: "My authored foe", actions: [] }, cr), enemy = stored(stats, "homebrew:my-authored-foe", cr);
  assert.equal(stats.attacks.length, 0);assert.equal(enemyActionRules(stats).generatedAttack, true);
  const view = publicEnemy(enemy), card = deriveMonsterHand(t, view).find(card => card.intent.action === "attack");assert.equal(card.name, "Strike");
  verifyCard(view, card, "Удар");generatedCards++;
  const defaultView = publicEncounter(encounter, [enemy], { enemyNumbers: true });
  const dm = publicEncounter(encounter, [enemy], { enemyNumbers: true, actionRules: true });
  const player = publicEncounter(encounter, [enemy], { actionRules: true });
  assert.equal(Object.hasOwn(defaultView.enemies[0], "actionRules"), false);
  assert.equal(Object.hasOwn(player.enemies[0], "actionRules"), false);
  assert.equal(dm.enemies[0].actionRules.generatedAttack, true);
  assert.deepEqual({ ...dm.enemies[0], actionRules: undefined }, { ...defaultView.enemies[0], actionRules: undefined });permissionCases += 4;
  const authored = { ...stats, attacks: [{ name: "Strike", toHit: 5, damage: "1d8+3", type: "slashing" }] };
  assert.equal(enemyActionRules(authored), undefined);
  const authoredView = publicEnemy(stored(authored, "homebrew:my-authored-foe", cr));
  const authoredCards = deriveMonsterHand(t, authoredView);assert.strictEqual(monsterHandDisplay(authoredCards, authoredView, "ru").cards, authoredCards);protectedCases++;
}
assert.equal(generatedCards, 5);
if (fixture) assert.equal(sourceCards, 34);
if (process.env.OGM_NATIVE_ATTACK_INPUTS_PROOF) fs.writeFileSync(process.env.OGM_NATIVE_ATTACK_INPUTS_PROOF, JSON.stringify({ publicPackSha256: review.publicPackSha256, sourceCards, generatedCards, protectedCases, reviewNegatives, permissionCases, browserCases }, null, 2) + "\n");
console.log(JSON.stringify({ sourceCards, generatedCards, protectedCases, reviewNegatives, permissionCases, canonicalCommandsUnchanged: true, foreignLocalesUnchanged: true }));
