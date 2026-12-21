// The rest by the fire speaks the table's language (issue #1499): the
// moment printed "A long rest", "fully restored" and "x/y hit points" in
// English at a French table, and the log's reason as it was stored. The
// expected words are read from the French catalog, not written here.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { restLine } = await import("../src/app/campaigns/[campaignId]/moments-logic.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const catalog = JSON.parse(read("src/lib/i18n/fr.json"));
const fr = catalog.messages;
installCatalog("fr", catalog);
const t = (key, vars) => translate("fr", key, vars);
const line = (key, vars = {}) => {
  assert.ok(fr[key], `the French catalog carries "${key}"`);
  return fr[key].replace(/\{(\w+)\}/g, (_, name) => String(vars[name]));
};

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const sheet = { maxHp: 24, conditions: [], conditionMeta: {}, exhaustion: 0, features: [], feats: [], equipment: [] };

test("a long rest, a short rest's hit points and a bare rest read from the catalog", () => {
  assert.equal(restLine({ kind: "rest_long", delta: {}, reason: "" }, sheet, t), line("fully restored"));
  assert.equal(restLine({ kind: "rest_short", delta: { currentHp: 18 }, reason: "" }, sheet, t), line("{hp}/{max} hit points", { hp: 18, max: 24 }));
  assert.equal(restLine({ kind: "rest_short", delta: {}, reason: "" }, sheet, t), line("rested"));
});

test("a rest's logged reason goes through the table's translation of the log", () => {
  const reason = "Short rest: hit dice spent by the player";
  assert.equal(restLine({ kind: "rest_short", delta: {}, reason }, sheet, t, (text) => `«${text}»`), `«${reason}»`);
});

test("the moments' fixed words are asked of the translator, and each has its French line", () => {
  const source = read("src/app/campaigns/[campaignId]/Moments.tsx");
  for (const key of ["Level up", "{name} reaches level {level}", "Dismiss", "Select anywhere, or press Esc, to return to the table"]) {
    assert.ok(source.includes(`t("${key}"`), `Moments.tsx asks t() for "${key}"`);
    line(key);
  }
  for (const key of ["A long rest", "A short rest"]) {
    assert.ok(source.includes(`t("${key}", { context: REST_TITLE })`), `Moments.tsx asks t() for "${key}" as the moment's title`);
    assert.ok(catalog.contexts[key]?.["table.moment.rest"], `the French catalog carries "${key}" as the moment's title`);
  }
});

console.log(`moments-logic: ${passed} tests passed`);
