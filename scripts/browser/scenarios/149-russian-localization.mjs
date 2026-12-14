// Language changes must load the matching catalog/book without a restart,
// survive SSR/hydration and retain canonical ids on the network.
import { check, eventually, untilStill } from "../lib.mjs";

const scenario = {
  name: "russian-localization",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, base, api } = t;
    const errors = [];
    page.on("pageerror", error => errors.push(String(error)));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    await t.open("/settings");
    const choose = async (label, lang) => {
      const button = page.locator(`${root}button[aria-pressed]`).filter({ hasText: label }).first();
      await eventually(() => button.count(), { timeoutMs: 30_000, label: `Language ${label}` });
      if (label === "Русский") {
        await button.focus();
        check(await button.evaluate(element => element === document.activeElement), "The Russian language choice receives keyboard focus");
        await page.keyboard.press("Enter");
      } else {
        await t.tap(button);
      }
      await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === lang, { timeoutMs: 20_000, label: `html lang ${lang}` });
    };
    await choose("English", "en-US");
    await choose("Русский", "ru-RU");
    check((await page.locator(root || "body").first().innerText()).includes("Язык"), "Russian settings heading");
    check(await page.evaluate(() => localStorage.getItem("odm.locale") === "ru"), "Russian choice saved on device");
    await t.shot("settings-ru");
    if (!t.app) {
      await page.reload();
      await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === "ru-RU", { timeoutMs: 20_000, label: "Russian after reload" });
      const html = await (await page.request.get(page.url())).text();
      check(html.includes('lang="ru-RU"'), "SSR honors Russian cookie");
    }
    const responses = await page.evaluate(async () => {
      const ask = async locale => {
        const r = await fetch("/api/rulebook/pages/fireball", { headers: { "X-Odm-Locale": locale }, cache: "no-store" });
        return { status: r.status, ...(await r.json()) };
      };
      const search = await fetch(`/api/rulebook/search?q=${encodeURIComponent("огненный шар")}`, { headers: { "X-Odm-Locale": "ru" } });
      return { en: await ask("en"), ru: await ask("ru"), fr: await ask("fr"), search: await search.json() };
    });
    for (const [locale, name] of [["en", "Fireball"], ["ru", "Огненный шар"], ["fr", "Boule de feu"]]) {
      check(responses[locale].status === 200 && responses[locale].page?.title === name, `${locale} book title`);
      check(responses[locale].page.id === "fireball", `${locale} keeps canonical page id`);
    }
    check(JSON.stringify(responses.search).includes('"fireball"'), "Russian search finds canonical spell");
    await t.open("/rulebook?page=fireball");
    await eventually(async () => /Огненный шар/.test(await page.locator(root || "body").first().innerText()), { timeoutMs: 30_000, label: "Russian spell in book reader" });
    await untilStill(page);
    check(!/The cast tools/.test(await page.locator(`${root}[data-testid="rulebook-prep"]`).first().innerText()), "Rulebook guidance is Russian too");
    await t.shot("fireball-ru");
    await t.open("/rulebook?page=wizard&at=arcane-recovery");
    await eventually(async () => /Магическое восстановление/.test(await page.locator(root || "body").first().innerText()), { timeoutMs: 30_000, label: "Russian class and preserved deep link" });
    await untilStill(page);
    await t.shot("wizard-ru");
    await t.open("/characters/new");
    await page.locator(`${root}[data-builder-root]`).first().waitFor({ state: "visible", timeout: 30_000 });
    await page.locator(`${root}section[data-active] .creator-card`).first().waitFor({ state: "visible", timeout: 30_000 });
    const cards = page.locator(`${root}section[data-active] .creator-card`);
    check((await cards.allTextContents()).some(text => /Воин|Варвар|Волшебник|Плут/.test(text)), "Russian SRD class names on cards");
    await cards.first().scrollIntoViewIfNeeded();
    await untilStill(page);
    await t.shot("builder-ru");
    await t.open("/workshop");
    await eventually(async () => /Мастерская/.test(await page.locator(root || "body").first().innerText()), { timeoutMs: 30_000, label: "Russian workshop" });
    await untilStill(page);
    await t.shot("workshop-ru");
    const created = await api.post(`${base}/api/workshops`, { data: { title: `Russian catalog ${t.viewport}`, description: "" } });
    check(created.ok(), "Disposable workshop for Russian catalog labels");
    const workshopId = (await created.json()).workshop.id;
    await t.open(`/workshop/${workshopId}?system=homebrew`);
    const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
    await eventually(() => kinds.isVisible(), { timeoutMs: 30_000, label: "Russian homebrew kinds" });
    check(!(await page.locator(root || "body").first().innerText()).includes("workshop.system."), "Workshop counters never show an opaque translation key");
    await t.tap(kinds.getByRole("radio", { name: /^Заклинания/ }));
    await t.tap(page.locator(`${root}[data-tour="homebrew-new"]`).locator("visible=true").first());
    const editor = page.getByRole("dialog").last();
    const catalogSearch = editor.getByRole("textbox", { name: "Найти основу в наборе материалов" });
    await eventually(() => catalogSearch.isVisible(), { timeoutMs: 20_000, label: "Russian catalog search" });
    await catalogSearch.fill("Fireball");
    const fireball = editor.getByRole("button").filter({ hasText: "Огненный шар" }).first();
    await eventually(() => fireball.isVisible(), { timeoutMs: 20_000, label: "Russian bundled spell result" });
    await t.shot("catalog-ru");
    await t.tap(fireball);
    check(await editor.getByRole("textbox", { name: "Название", exact: true }).inputValue() === "Fireball Variant", "Picking a Russian label retains the canonical English copy name");
    const binding = editor.getByRole("combobox", { name: /^Исполняется как/ });
    check(await binding.inputValue() === "Огненный шар", "The engine binding has a Russian display label");
    await binding.focus();
    check(await binding.inputValue() === "Fireball", "Editing exposes the unchanged canonical engine binding");
    await binding.blur();
    check(await binding.inputValue() === "Огненный шар", "Leaving the unchanged field restores its Russian label");
    const material = editor.getByRole("textbox", { name: "Материалы", exact: true });
    check(await material.inputValue() === "крошечный шарик из гуано летучей мыши и серы", "The exact published material uses its existing Russian translation");
    await material.focus();
    check(await material.inputValue() === "A tiny ball of bat guano and sulfur.", "The material parser still receives the original English value");
    await material.blur();
    check((await editor.locator('[data-testid="copy-source"]').innerText()).includes("Огненный шар"), "The source caption shows its Russian name");
    check(await editor.getByRole("combobox", { name: "Выбрать", exact: true }).count() > 0, "Suggestion controls have Russian prompts");
    await t.tap(editor.getByRole("button", { name: "Что такое Школы магии?", exact: true }));
    const glossary = page.getByRole("dialog").last();
    check((await glossary.innerText()).includes("Прорицание: Познание"), "The school glossary translates both its names and its explanations");
    await untilStill(page);
    await t.shot("glossary-ru");
    await t.tap(glossary.getByRole("button", { name: "Закрыть", exact: true }));
    const savedName = `Проверка материалов ${t.viewport}`;
    await editor.getByRole("textbox", { name: "Название", exact: true }).fill(savedName);
    const keep = editor.locator('[data-tour="homebrew-save"]');
    await t.tap(keep);
    const kept = await eventually(async () => {
      const entries = (await (await api.get(`${base}/api/homebrew?kind=spell`)).json()).entries;
      return entries.find(entry => entry.name === savedName);
    }, { label: "The copied spell is actually saved" });
    check(kept.data.runsAs === "Fireball" && kept.data.material === "A tiny ball of bat guano and sulfur.", "The saved spell keeps both canonical English parser values");
    await eventually(() => keep.isEnabled(), { label: "The saved spell has finished reloading" });
    await t.tap(editor.getByRole("button", { name: "Закрыть", exact: true }));
    await editor.waitFor({ state: "hidden" });
    await t.tap(page.getByText(savedName, { exact: true }));
    await material.waitFor();
    check(await material.inputValue() === "крошечный шарик из гуано летучей мыши и серы", "The source material reopens in Russian without a data migration");
    const authoredMaterial = "My own English reagent.";
    // Focus swaps the display projection for parser syntax. Select and
    // replace only after that swap, as a person does when editing it.
    await material.focus();
    check(await material.inputValue() === "A tiny ball of bat guano and sulfur.", "The reopened field exposes the canonical material before editing");
    await material.fill(authoredMaterial);
    await material.blur();
    check(await material.inputValue() === authoredMaterial, "An edited material stays in the author's own words");
    await t.tap(keep);
    await eventually(async () => {
      const entries = (await (await api.get(`${base}/api/homebrew?kind=spell`)).json()).entries;
      return entries.find(entry => entry.id === kept.id)?.data.material === authoredMaterial;
    }, { label: "The edited material is saved literally" });
    await t.open("/settings");
    await choose("Français", "fr-FR");
    check((await page.locator(root || "body").first().innerText()).includes("Langue"), "French after Russian");
    await t.shot("settings-fr");
    if (!t.app) {
      await page.reload();
      await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === "fr-FR", { timeoutMs: 20_000, label: "French language after reload" });
    }
    const hydration = errors.filter(e => /hydrat|did not match|Minified React error #4(18|19|23|25)/i.test(e));
    check(hydration.length === 0, `No hydration errors: ${hydration.join(" | ")}`);
  },
};
export default scenario;
