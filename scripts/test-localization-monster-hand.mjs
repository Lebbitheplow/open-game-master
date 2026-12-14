import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createRequire, register } from "node:module";
// Some real route projections consult active effects. They read an empty,
// disposable encrypted test database, never a campaign database or .env file.
const testDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-monster-hand-display-"));
process.env.ODM_ENV_FILE = path.join(testDirectory, "absent.env");
process.env.SQLITE_DB_PATH = path.join(testDirectory, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
globalThis.fetch = async () => { throw new Error("This display profile must not call network services"); };
let closeTestDatabase = () => {};
process.once("exit", () => { closeTestDatabase(); fs.rmSync(testDirectory, { recursive: true, force: true }); });
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { monsterHandCardDisplay } = await import("../src/lib/i18n/monster-hand-display-logic.ts");
const { deriveMonsterHand, monsterCalls, monsterSentence } = await import("../src/lib/battlemap/monster-hand.ts");
const { parseMonster } = await import("../src/lib/bestiary/statblock.ts");
const { enemyActionsView } = await import("../src/lib/dm/enemy-actions-view.ts");
const { getEntryDetail } = await import("../src/lib/content/index.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { parseLegendaryLine } = await import("../src/lib/dm/legendary-logic.ts");
closeTestDatabase = (await import("../src/lib/db/core.ts")).closeDatabaseForRestore;
const hash = text => createHash("sha256").update(text).digest("hex");
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
const catalog = JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/printed-abilities-ru.json", import.meta.url)));
const identities = JSON.parse(fs.readFileSync(new URL("../docs/localization/upgrades/v0.45.0/printed-source-identities-review.json", import.meta.url)));
assert.equal(identities.entries.length, 307);
assert.equal(new Set(identities.entries.map(row => row.sourceSlug)).size, 307);
for (const row of identities.entries) {
  const owner = catalog[row.registryKey];
  assert.equal(owner.sourceSlug, row.sourceSlug);
  assert.equal(owner.sourceName, row.sourceName);
  assert.equal(owner.sourceDocument, row.sourceDocument);
}
const t = (key, vars) => translate("ru", key, vars);
const mechanics = card => Object.fromEntries(Object.entries(card).filter(([key]) => !["name", "rules", "description", "resourceLabel","disabledLabel"].includes(key)));
const empty = { id: "unknown", name: "My own NPC", slug: "custom", status: "alive", conditions: [], actions: { speed: "30 ft.", attacks: [], abilities: [], refusal: null, acted: false, manual: [] } };
for (const card of deriveMonsterHand(t, empty)) assert.strictEqual(monsterHandCardDisplay(card, empty, "ru"), card);
let total = 0, changed = 0, printedOptions = 0, multiRoute = 0, translatedMultiRoute = 0, unknownSource = 0;
const creatures = new Set(), publications = new Set(), proofs = [], browserCases = [];
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  const originalHash = hash(fs.readFileSync(fixture));
  assert.equal(originalHash, identities.publicPackSha256);
  for (const row of identities.entries) {
    const source = getEntryDetail("monsters", row.sourceSlug);
    assert.equal(source.source, "open5e");
    assert.equal(source.name, row.sourceName);
    assert.equal(source.document, row.sourceDocument);
  }
  const require = createRequire(import.meta.url), Database = require("better-sqlite3-multiple-ciphers");
  const db = new Database(fixture, { readonly: true, fileMustExist: true });
  const slugs = db.prepare("select slug from monsters where json_array_length(json_extract(data_json,'$.legendary_actions'))>0 order by slug").all().map(row => row.slug);
  db.close();
  const encounter = { orderReady: true, order: [{ kind: "pc", characterId: "synthetic-pc", userId: "synthetic-user", name: "Captain_Willow", initiative: 15 }, { kind: "enemy", enemyId: "synthetic-enemy", name: "My own NPC", initiative: 12 }], turnIndex: 0, round: 2, surprisedIds: [], kind: "fight", status: "active", legendary: { pools: {}, lair: false, lairUsedRound: 0 } };
  for (const slug of slugs) {
    const entry = getEntryDetail("monsters", slug);
    const stats = parseMonster(entry.data, entry.data.cr ?? 1);
    const enemy = { id: "synthetic-enemy", encounterId: "synthetic-encounter", campaignId: "synthetic-campaign", slug, displayName: "Captain_Willow · Искра Лесная", maxHp: 200, currentHp: 200, ac: 20, initiative: 12, status: "alive", cr: entry.data.cr ?? 1, xp: 0, conditions: [], conditionMeta: {}, concentration: null, stats, createdAt: "", updatedAt: "" };
    const actions = enemyActionsView(encounter, enemy);
    const publicEnemy = { id: enemy.id, name: enemy.displayName, slug, status: enemy.status, conditions: [], actions };
    const before = JSON.stringify({ entry, enemy, publicEnemy });
    const cards = deriveMonsterHand(t, publicEnemy, { legendaryCards: true, enemyActions: true });
    for (const card of cards) {
      total++;
      const frozen = JSON.stringify(card);
      const result = monsterHandCardDisplay(card, publicEnemy, "ru");
      for (const locale of ["en", "fr", "es", "de", "zh"]) assert.strictEqual(monsterHandCardDisplay(card, publicEnemy, locale), card);
      assert.equal(JSON.stringify(card), frozen);
      assert.strictEqual(result.intent, card.intent);
      assert.deepEqual(mechanics(result), mechanics(card), `${slug}: only explicit presentation fields change`);
      const choices = { square: { x: 2, y: 3 }, spell: "Fireball" };
      assert.deepEqual(monsterCalls(result, ["synthetic-target"], "none", new Set(), choices), monsterCalls(card, ["synthetic-target"], "none", new Set(), choices), `${slug}: machine calls are identical`);
      if (card.intent.card === "monster" && card.intent.action === "ability") {
        assert.equal(result.rules, card.rules);
        assert.equal(result.description, card.description);
        assert.equal(result.resource, card.resource);
        if (result !== card) {
          assert.notEqual(result.name, card.name);
          assert.match(result.name, /[А-Яа-яЁё]/);
        }
        assert.strictEqual(monsterHandCardDisplay(card, { ...publicEnemy, slug: "custom" }, "ru"), card);
        assert.strictEqual(monsterHandCardDisplay(card, { ...publicEnemy, slug: `homebrew:${slug}` }, "ru"), card);
        continue;
      }
      if (card.intent.card !== "monster" || card.intent.action !== "legendary") { assert.strictEqual(result, card); continue; }
      printedOptions++;
      const option = actions.legendary.options.find(row => row.name === card.intent.legendary);
      if (option.routes.length > 1) multiRoute++;
      const owner = Object.entries(catalog).filter(([key, record]) => record.sourceSlug === slug || record.sourceAliases?.includes(slug) || key === slug || key.startsWith("pack:") && key.endsWith(`:${slug}`));
      if (owner.length !== 1) { unknownSource++; assert.strictEqual(result, card); }
      const edited = structuredClone(publicEnemy), editedCard = { ...card, description: `${option.text} My own rule.` };
      edited.actions.legendary.options.find(row => row.name === option.name).text = editedCard.description;
      assert.strictEqual(monsterHandCardDisplay(editedCard, edited, "ru"), editedCard, `${slug}: edited prose stays literal`);
      assert.strictEqual(monsterHandCardDisplay(card, { ...publicEnemy, slug: `homebrew:${slug}` }, "ru"), card);
      assert.strictEqual(monsterHandCardDisplay(card, { ...publicEnemy, slug: "custom" }, "ru"), card);
      const changedCost = structuredClone(publicEnemy);
      changedCost.actions.legendary.options.find(row => row.name === option.name).cost += 5;
      assert.strictEqual(monsterHandCardDisplay(card, changedCost, "ru"), card, `${slug}: edited cost is a different definition`);
      if (result === card) continue;
      changed++; creatures.add(slug); publications.add(entry.documentSlug);
      assert.notEqual(result.name, card.name);
      if (option.routes.length > 1) {
        // These routes gained source-qualified display support after this
        // suite's original literal-only expectation. Check their approved
        // full rule and exact localized route instead of accepting any text.
        const approved = Object.values(owner[0][1].abilities).filter(words => words.desc === result.description);
        assert.ok(approved.length);
        const route = option.routes.find(value => value.use === card.intent.use);
        assert.ok(route);
        const [parent, ...labels] = result.name.split(": ");
        assert.ok(approved.some(words => parseLegendaryLine(`${words.name}. ${words.desc}`).name === parent));
        const label = labels.join(": ");
        assert.match(label, /[А-Яа-яЁё]/);
        if (route.how === `One ${route.use} attack`) {
          assert.equal(result.rules, t("One {attack} attack.", {attack:`«${label}»`,context:"table.hand.monster.legendaryRoute"}));
        } else if (route.ability) {
          const reach=route.target==='one'&&route.most===1?'one creature':route.target==='many'&&route.most===undefined?'everyone caught':null;assert.ok(reach);
          assert.equal(route.how,`${route.ability.save.toUpperCase()} save DC ${route.ability.dc} on ${reach}`);
          assert.equal(result.rules,t(reach==='one creature'?"{ability} save DC {dc} on one creature.":"{ability} save DC {dc} on everyone caught.",{ability:t(route.ability.save.toUpperCase()),dc:route.ability.dc,context:"table.hand.monster.legendaryRoute"}));
        } else if (route.use==='Fling') {
          assert.equal(entry.slug,'kraken');assert.equal(entry.documentSlug,'wotc-srd');assert.equal(route.how,'Throws a creature it grapples up to 60 ft in a random direction, prone');
          assert.equal(result.rules,t("Throws a creature it grapples up to {feet} ft in a random direction, prone.",{feet:60,context:"table.hand.monster.legendaryRoute"}));
        } else {
          assert.equal(route.use, "Swallow");
          assert.ok(['A Bite attack on a huge or smaller creature it grapples, swallowing it on a hit','A Bite attack on a large or smaller creature it grapples, swallowing it on a hit'].includes(route.how));
          assert.equal(result.rules, t(route.how+'.', {context:"table.hand.monster.legendaryRoute"}));
        }
        translatedMultiRoute++;
      } else assert.equal(result.rules, result.description);
      assert.ok(monsterSentence(t, publicEnemy.name, result, ["My own target"]).includes(result.name));
      assert.equal(JSON.stringify({ entry, enemy, publicEnemy }), before);
      proofs.push({ slug, document: entry.documentSlug, option: option.name, cost: option.cost, sourceSha256: hash(option.text), russianName: result.name, russianSha256: hash(result.description) });
      // Keep representative real server projections for the separate real
      // component browser run, without storing or using any campaign data.
      const category = option.routes[0]?.target ?? "manual";
      if (!browserCases.some(row => row.document === entry.documentSlug && row.category === category)) browserCases.push({ slug, document: entry.documentSlug, category, enemy: { ...publicEnemy, actions: { ...actions, legendary: { ...actions.legendary, options: [option] } } }, canonical: card, expected: result });
    }
  }
  assert.ok(changed >= 268, "All268currently reviewed actual legendary cards keep their source-qualified projection");
  assert.ok(creatures.size >= 160);
  assert.equal(publications.size, 8);
  assert.equal(hash(fs.readFileSync(fixture)), originalHash);
  if (process.env.OGM_PROJECTION_PROOF) fs.writeFileSync(process.env.OGM_PROJECTION_PROOF, JSON.stringify({ publicPackSha256: originalHash, total, printedOptions, changed, creatures: creatures.size, publications: [...publications], multiRoute, unknownSource, proofs, browserCases }, null, 2) + "\n");
}
console.log(JSON.stringify({ totalCards: total, legendaryCards: printedOptions, translated: changed, creatures: creatures.size, publications: publications.size, translatedMultiRoute, multiRouteLeftLiteral: multiRoute-translatedMultiRoute, unknownSourceLeftLiteral: unknownSource, foreignLocalesUnchanged: true, canonicalCallsUnchanged: true, authoredTextUnchanged: true }));
