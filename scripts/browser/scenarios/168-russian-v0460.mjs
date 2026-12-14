// Real pages and real temporary SQLite writes: the beta's two themes,
// source-pack class features after SSR, and exact quest-console notices.
import fs from "node:fs";
import { check, eventually, openPanelTab, untilStill } from "../lib.mjs";
import { consoleErrors } from "../creator-audit.mjs";

const read = file => JSON.parse(fs.readFileSync(new URL("../../../" + file, import.meta.url)));
const catalogs = Object.fromEntries(["ru", "fr"].map(locale => [locale, read(`src/lib/i18n/${locale}.json`)]));
const additions = read("docs/localization/upgrades/v0.46.0/ui-additions.json").entries;
const tr = (locale, key, vars = {}, context) => (catalogs[locale]?.contexts[key]?.[context] ?? catalogs[locale]?.messages[key] ?? key)
  .replace(/\{(\w+)\}/g, (whole, name) => String(vars[name] ?? whole));
const questText = (key, part) => tr("ru", key, {}, `dm.catalog.set_quest.${part}`) === key
  ? tr("ru", key, {}, "dm.catalog") : tr("ru", key, {}, `dm.catalog.set_quest.${part}`);

const scenario = {
  name: "russian-v0460",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    const errors = consoleErrors(page);
    const originalViewport = page.viewportSize();
    const characterUrl = `${base}/api/characters/${ids.creatorAudit.hootCharacterId}`;
    const character = async () => {
      const response = await api.get(characterUrl);
      check(response.ok(), "The source-pack class character remains readable");
      const { character: value } = await response.json();
      return { ...value.sheet, level: value.level };
    };
    const before = await character();
    check(before.class === "mechanist" && before.level === 11, "The fixture is an eleventh-level Mechanist");
    check(before.features.some(feature => feature.name === "Juggernaut"), "The complete pack feature exists before a server-rendered page");
    const canonicalClass = sheet => JSON.stringify({ class: sheet.class, subclass: sheet.subclass, level: sheet.level, features: sheet.features, proficiencies: sheet.proficiencies, equipment: sheet.equipment });
    const classSnapshot = canonicalClass(before);
    const workshopResponse = await api.post(`${base}/api/workshops`, { data: { title: `Проверка SSR 0.46.0 ${viewport}`, description: "" } });
    check(workshopResponse.ok(), "A disposable workshop change precedes the first class page");
    const workshop = (await workshopResponse.json()).workshop.id;
    try {
      for (const [locale, language, html] of [["ru", "Русский", "ru-RU"], ["en", "English", "en-US"], ["fr", "Français", "fr-FR"]]) {
        await t.open("/settings");
        await t.tap(page.getByRole("button", { name: language, exact: true }));
        await eventually(() => page.evaluate(expected => document.documentElement.lang === expected, html), { label: `${locale}: language retained` });
        await t.open(`/characters/${ids.creatorAudit.hootCharacterId}`);
        await page.getByRole("heading", { name: /Hoot Ashfeather/ }).first().waitFor();
        check(canonicalClass(await character()) === classSnapshot, `${locale}: SSR preserves pack features, class, skills and equipment`);
        const pageText = await page.locator(root || "body").first().innerText();
        if (locale === "ru") check(pageText.includes("Атлетика"), "The Mechanist's conditional Athletics remains visible in Russian");
        await t.shot(`mechanist-features-${locale}`);

        await t.open(`/campaigns/${ids.lobbyId}`);
        const chips = await page.locator(`${root}.lobby-hero-chip`).allTextContents();
        check(chips[1] === tr(locale, "normal"), `${locale}: canonical difficulty uses the existing common translation`);
        check(chips[2] === "high-fantasy", `${locale}: the authored free-text theme stays literal`);
        const themeButton = page.locator(`${root}[data-theme-button]`).locator("visible=true").first();
        await themeButton.waitFor();
        await t.tap(themeButton);
        const panel = page.locator(".theme-panel").locator("visible=true").first();
        await panel.waitFor();
        const more = panel.locator("button.appearance-more");
        if (await more.count() && await more.getAttribute("aria-expanded") === "false") await t.tap(more);
        for (const [id, sourceName] of [["mecha", "Mecha"], ["meltdown", "Meltdown"]]) {
          const name = tr(locale, sourceName, {}, `appearance.theme.${id}`);
          const option = panel.locator(`button.appearance-option:has(.appearance-preview[data-appearance="${id}"])`);
          await option.waitFor();
          check((await option.locator(".appearance-option-title").innerText()).trim() === name, `${id}/${locale}: the visible title is localized`);
          const description = additions.find(row => !row.context && row.english.startsWith(id === "mecha" ? "Gunmetal" : "Shelter pipes"));
          // The upstream phone picker deliberately hides descriptions and
          // scrolls its cards horizontally; their source text still localizes.
          check((await option.textContent()).includes(tr(locale, description.english)), `${id}/${locale}: the complete description is localized`);
          await t.tap(option);
          await eventually(() => page.evaluate(expected => document.documentElement.dataset.appearance === expected, id), { label: `${id}: canonical theme ID applied` });
          for (const width of viewport === "phone" ? [320, 375, 768] : [1440]) for (const brightness of ["light", "dark"]) {
            await page.setViewportSize({ width, height: 900 });
            await page.evaluate(value => { document.documentElement.dataset.theme = value; }, brightness);
            await untilStill(page);
            check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${id}/${locale}/${width}/${brightness}: page fits`);
            check(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1), `${id}/${locale}/${width}/${brightness}: panel fits`);
            await t.shot(`theme-${id}-${locale}-${width}-${brightness}`);
          }
        }
        await page.keyboard.press("Escape");
        if (originalViewport) await page.setViewportSize(originalViewport);
      }

      await t.open("/settings");
      await t.tap(page.getByRole("button", { name: "Русский", exact: true }));
      const campaign = ids.clockTables[viewport].id;
      const endpoint = `${base}/api/campaigns/${campaign}/dm/invoke`;
      const title = `Два предмета · Captain_Willow ${viewport}`;
      const objectives = ["Найти Скипетр похоти · My own objective", "Вернуться к Капитану Грогу"];
      const created = await api.post(endpoint, { data: { name: "set_quest", args: { title, objectives } } });
      check(created.ok(), "An original quest is stored through the canonical engine");
      const originalQuest = (await created.json()).result.quest;
      check(originalQuest.objectives.length === 2, "Both authored objectives were retained");
      await t.open(`/campaigns/${campaign}`);
      await openPanelTab(t, "dm");
      const story = page.locator(`${root}[data-tour="dm-console-tabs"] button`).filter({ hasText: new RegExp(`^${tr("ru", "Story", {}, "dm.catalog.category.story")}$`) }).locator("visible=true").first();
      await story.waitFor(); await t.tap(story);
      const open = page.getByRole("button", { name: new RegExp(`^${questText("Write a quest", "label")}`) }).locator("visible=true").first();
      await open.waitFor(); await t.tap(open);
      const quest = page.getByRole("textbox", { name: questText("Quest to change (its title)", "quest.label"), exact: true }).locator("visible=true").first();
      await quest.waitFor(); await quest.fill(title);
      await page.getByRole("textbox", { name: questText("Objectives, one per line", "objectives.label"), exact: true }).locator("visible=true").first().fill("... ....?");
      const answered = page.waitForResponse(response => response.url().endsWith(`/api/campaigns/${campaign}/dm/invoke`) && response.request().method() === "POST");
      await t.tap(page.getByRole("button", { name: tr("ru", "Run"), exact: true }).locator("visible=true").first());
      const response = await answered;
      check(response.ok(), "The real quest update succeeds");
      const result = (await response.json()).result;
      const note = additions.find(row => row.context === "dm.result.quest.retainedObjectives");
      check(result.note === note.english, "The API still returns its original machine-facing English note");
      check(JSON.stringify(result.quest.objectives) === JSON.stringify(originalQuest.objectives), "The garbled list never replaces either saved objective or its completion state");
      await page.getByText(note.russian, { exact: true }).locator("visible=true").first().waitFor();
      await t.shot("quest-objectives-retained-ru");
      const stored = await api.get(`${base}/api/campaigns/${campaign}/quests`);
      check(stored.ok(), "The old quest remains readable after the console action");
      const payload = await stored.json();
      const saved = payload.quests.find(row => row.id === originalQuest.id);
      check(saved.title === title && JSON.stringify(saved.objectives) === JSON.stringify(originalQuest.objectives), "A separate read keeps authored names and both original objectives unchanged");
      check(errors.seen.length === 0, `No browser console or failed-load errors: ${errors.seen.join(" | ")}`);
    } finally {
      errors.stop();
      await api.delete(`${base}/api/workshops/${workshop}`).catch(() => {});
      if (originalViewport) await page.setViewportSize(originalViewport);
    }
  },
};

export default scenario;
