import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { withRollFeatureNames } = await import("../src/lib/i18n/roll-feature-display-logic.ts");
const { workshopArmorTrainingLabel, workshopOptionLabel } = await import("../src/lib/i18n/workshop-display-logic.ts");
const { featureParts, healingParts, dieParts, dieSaid, featureUsed, sheetTarget } = await import("../src/lib/roll-parts.ts");
const { rollWords } = await import("../src/lib/roll-words.ts");
const { pendingReason, pendingWords, rollCardLabel, rollChronicleLead, rollToastLead } = await import("../src/lib/roll-labels.ts");
const translator = locale => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const ru = translator("ru");
const hero = { id: "hero", name: "English Hero", class: "fighter", classes: [], features: [{ name: "Second Wind", source: "class", level: 1 }] };
const sorcerer = { id: "sorcerer", name: "Имя Without Translation", class: "sorcerer", classes: [], features: [{ name: "Tides of Chaos", source: "class", level: 1 }] };
const sheets = [hero, sorcerer];
const original = JSON.stringify(sheets);
const t = withRollFeatureNames(ru, sheets, hero.id);
assert.equal(t.featureName("Second Wind"), "Второе дыхание");
assert.equal(t.featureName("Tides of Chaos", sheetTarget(sorcerer)), "Приливы хаоса", "The source sheet wins over the roller");
for (const owner of [{ kind: "enemy", id: hero.id, name: hero.name }, { kind: "sheet", name: hero.name }, { kind: "sheet", id: "missing", name: hero.name }]) {
  assert.equal(t.featureName("Second Wind", owner), "Second Wind", "An unproven owner never inherits the roller's class");
}
for (const patch of [
  { class: "homebrew-fighter" },
  { features: undefined },
  { features: [{ name: "Second Wind", source: "story" }] },
  { features: [{ name: "Second Wind", source: "feat" }] },
  { features: [{ name: "Second Wind (my version)", source: "class" }] },
  { features: [{ name: "Second Wind", source: "class", classId: "unowned-class" }] },
  { features: [...hero.features, { name: "Second Wind", source: "story" }] },
]) {
  assert.equal(withRollFeatureNames(ru, [{ ...hero, ...patch }], hero.id).featureName("Second Wind"), "Second Wind");
}
const multiclass = { ...sorcerer, classes: [{ id: "sorcerer", level: 1 }, { id: "fighter", level: 1 }], features: [{ name: "Second Wind", source: "class", classId: "fighter", level: 1 }] };
assert.equal(withRollFeatureNames(ru, [multiclass], multiclass.id).featureName("Second Wind"), "Второе дыхание");
for (const locale of ["en", "fr", "es", "de"]) {
  const foreign = translator(locale);
  assert.equal(withRollFeatureNames(foreign, sheets, hero.id), foreign, "Other locales receive the original translator unchanged");
}

for (const parts of [featureParts("Second Wind"), healingParts("Second Wind"), dieParts(dieSaid("plain", { from: featureUsed("Second Wind"), of: sheetTarget(hero) }))]) {
  const snapshot = JSON.stringify(parts);
  assert.match(rollWords(t, parts), /Второе дыхание/);
  const pending = { characterId: hero.id, kind: "damage", detail: rollWords(translator("en"), parts), parts, reason: "" };
  pending.reason = pending.detail;
  assert.match(pendingWords(t, pending), /Второе дыхание/);
  assert.match(pendingReason(t, pending, false), /Второе дыхание/);
  for (const formatter of [rollCardLabel, rollChronicleLead, rollToastLead]) assert.match(formatter(t, pending, hero.name), /Второе дыхание/);
  assert.equal(JSON.stringify(parts), snapshot, "No machine value or note is rewritten");
  assert.match(rollWords(translator("en"), parts), /Second Wind/);
}
const typed = featureParts("Second Wind", null, { typed: "Second Wind: my own prose" });
assert.match(rollWords(t, typed), /Second Wind: my own prose/, "Free typed notes stay literal");
assert.equal(JSON.stringify(sheets), original);

for (const [value, expected] of [["light", "Лёгкий доспех"], ["medium", "Средний доспех"], ["heavy", "Тяжёлый доспех"], ["shields", "Щиты"]]) {
  assert.equal(workshopArmorTrainingLabel(value, "ru"), expected);
  for (const locale of ["en", "fr", "es", "de"]) assert.equal(workshopArmorTrainingLabel(value, locale), value);
}
assert.equal(workshopArmorTrainingLabel("my armor", "ru"), "my armor");
assert.equal(workshopOptionLabel("light", "ru"), "Лёгкое", "The weapon-property context retains its own meaning");
const read = file => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
for (const file of ["PendingRollCard", "AfterRollCard", "RollCard", "CinematicParts"]) assert.ok(read(`src/app/campaigns/[campaignId]/${file}.tsx`).includes("withRollFeatureNames"), `${file}: actor context reaches the shared formatter`);
assert.equal((read("src/app/campaigns/[campaignId]/MessageContent.tsx").match(/sheets=\{\[\.\.\.sheetsById\.values\(\)\]\}/g) ?? []).length, 3, "All transcript roll branches pass available source sheets");
console.log("RU feature roll context: all five formatter paths, explicit owners, multiclass, custom/story/departed negatives, machine preservation and four armor categories passed; other locale translators unchanged.");
