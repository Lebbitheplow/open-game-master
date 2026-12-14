// Quest provenance matters: a free title/objective is never a catalog key.
import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { systemDisplayText } = await import("../src/lib/i18n/system-display-logic.ts");
const { languageDirective, withLanguage } = await import("../src/lib/dm/table-language-logic.ts");
const { QUEST_STATUSES, normalizeObjectives, questGlanceOf, questLogLines, questLogForExport, questsVisibleTo, renderQuestsForPrompt } = await import("../src/lib/dm/quest-logic.ts");
const quests = ["arc", "dm"].flatMap(source => QUEST_STATUSES.map((status, index) => ({
  id: `${source}-${status}`, campaignId: "fixture", source, sourceRef: source === "arc" ? "sa1" : "",
  title: `${source}: Поиск авторского Скипетра и My Own Relic`, status, visibility: "party",
  objectives: [{ id: "old-objective", text: "Вернуть Серебряный ключ и Scepter of Lust владельцу O'Rin", done: false }, { id: "done-objective", text: "Поговорить с Анной-Марией у Чёрного озера", done: true }],
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-02T00:00:00Z", order: index,
})));
const before = JSON.stringify(quests);
for (const locale of ["ru", "en", "fr"]) {
  // The same stored record, multiple named objects and mixed author spelling
  // survive every path. Source=arc is not proof of an item identity either.
  for (const quest of quests) {
    const glance = questGlanceOf([quest]);
    assert.equal(glance?.title ?? null, quest.status === "active" ? quest.title : null);
    assert.equal(glance?.step ?? null, quest.status === "active" ? quest.objectives[0].text : null);
    const normalized = normalizeObjectives(quest.objectives.map(objective => objective.text), quest.objectives);
    assert.deepEqual(normalized, quest.objectives, "Existing objective ids and ticks remain intact");
    assert.equal(systemDisplayText(quest.title, locale), quest.title);
    assert.equal(systemDisplayText(quest.objectives[0].text, locale), quest.objectives[0].text);
  }
  const lines = questLogLines(quests);
  assert.equal(lines.length, 2);
  for (const line of lines) assert.ok(line.includes("My Own Relic") && line.includes("Scepter of Lust") && line.includes("O'Rin"));
  assert.equal(questLogForExport(quests).length, 6, "Hidden rows stay out of the exported story");
  assert.equal(questsVisibleTo(quests, false).length, 6);
  assert.equal(questsVisibleTo(quests, true).length, 8);
  const statusWords = ["Active", "Done", "Failed", "Hidden"].map(key => translate(locale, key));
  if (locale === "ru") for (const label of statusWords) assert.match(label, /[А-Яа-яЁё]/);
  if (locale === "en") assert.deepEqual(statusWords, ["Active", "Done", "Failed", "Hidden"]);
  if (locale === "fr") for (const label of statusWords) assert.ok(label.length);
  const prompt = renderQuestsForPrompt(quests, 8000);
  assert.match(prompt, /\[ \] Вернуть Серебряный ключ и Scepter of Lust владельцу O'Rin/);
  assert.match(prompt, /\[x\] Поговорить с Анной-Марией/);
  assert.equal(JSON.stringify(quests), before);
}
assert.equal(withLanguage("Machine schema: set_quest, tick_objective", "english"), "Machine schema: set_quest, tick_objective");
assert.match(languageDirective("russian"), /correct cases and agreement/);
assert.match(languageDirective("russian"), /preserve player-authored names/);
assert.match(languageDirective("russian"), /Keep JSON keys, enums and exact lookup arguments unchanged/);
assert.doesNotMatch(languageDirective("french"), /Russian prose must/);
console.log("Quest localization: 2 sources × 4 statuses × ru/en/fr; objectives, glance, log, export, prompt and saved record preservation passed. Free text is intentionally not auto-corrected.");
