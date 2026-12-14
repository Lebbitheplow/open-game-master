// Full Russian builder -> real save -> reopen, then switch languages.
// Quick fill uses local rule tables; no model is configured or called.
import fs from "node:fs";
import { check, currentStep, eventually, upTo } from "../lib.mjs";

const ru = JSON.parse(fs.readFileSync(new URL("../../../src/lib/i18n/ru.json", import.meta.url), "utf8"));
const tr = (key, context) => ru.contexts[key]?.[context] ?? ru.messages[key] ?? key;
const scenario = {
  name: "russian-character-persistence",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, api, base, viewport } = t;
    await t.open("/settings");
    await t.tap(page.getByRole("button", { name: "Русский", exact: true }));
    await eventually(async () => await page.evaluate(() => document.documentElement.lang === "ru-RU"), { label: "Russian catalog" });
    await page.evaluate(() => localStorage.removeItem("odm:builder-draft:library"));
    await t.open("/characters/new");
    const active = `${root}section[data-active]`;
    const barbarian = page.locator(`${active} .creator-card[aria-label^="Варвар"]`).locator("visible=true").first();
    await barbarian.waitFor({ timeout: 30_000 });
    await t.tap(barbarian);
    const fill = page.locator(`${active} [data-quick-fill]`).locator("visible=true").first();
    await fill.waitFor();
    await t.tap(fill);
    const readback = page.locator(`${root}[data-quick-readback]`).locator("visible=true").first();
    await readback.waitFor({ timeout: 30_000 });
    await t.tap(readback.getByRole("button", { name: tr("Keep them"), exact: true }));
    const stepNumber = async () => Number((await currentStep(page, root)).match(/\d+/)?.[0]);
    const name = viewport === "phone" ? "Герой телефонной проверки" : "Герой настольной проверки";
    for (let step = 1; step <= 5; step++) {
      check(await stepNumber() === step, `Russian builder is on step ${step}`);
      if (step === 5) await page.locator(active).getByRole("textbox", { name: tr("Name"), exact: true }).fill(name);
      await t.shot(`create-step-${step}-ru`);
      const next = page.locator(`${root}button.wizard-continue`).locator("visible=true").first();
      await eventually(async () => {
        if (await stepNumber() === step + 1) return true;
        if (await next.isEnabled()) await t.tap(next);
        await upTo(async () => await stepNumber() === step + 1, 800);
        return await stepNumber() === step + 1;
      }, { timeoutMs: 20_000, label: `Russian Continue ${step} -> ${step + 1}` });
    }
    await page.locator(`${active} [data-finish-summary]`).waitFor();
    const save = page.getByRole("button", { name: tr("Save to library"), exact: true }).locator("visible=true").first();
    check(await save.isEnabled(), "The complete build can be saved through the UI");
    const written = page.waitForResponse(response => new URL(response.url()).pathname === "/api/characters" && response.request().method() === "POST");
    await t.tap(save);
    const response = await written;
    check(response.ok(), `Real character save returned ${response.status()}`);
    // Saving navigates immediately to the hero page. Read the stored row
    // through the independent API context instead of a discarded page's
    // response body, which Chromium can release during that navigation.
    const stored = await eventually(async () => {
      const payload = await (await api.get(`${base}/api/characters`)).json();
      return payload.characters?.find(character => character.name === name);
    }, { label: "The new character is actually in SQLite" });
    const id = stored.id;
    const before = (await (await api.get(`${base}/api/characters/${id}`)).json()).character.sheet;
    check(before.name === name && before.class === "barbarian", `The real save retains the Russian name and canonical class: ${JSON.stringify({name:before.name,class:before.class})}`);
    await eventually(async () => (await t.url()).pathname.startsWith(`/characters/${id}`), { timeoutMs: 30_000, label: "The saved hero is opened on the current platform" });
    await page.getByRole("heading", { name: new RegExp(name) }).first().waitFor({ timeout: 30_000 });
    const readyText = await page.locator(root || "body").first().innerText();
    check(!/\bGreataxe\b|\bRage\b|\braging\b|\bto hit\b|Minotaur|Bhain Kwai/.test(readyText), `Ready-page names and system values are Russian: ${readyText}`);
    for (const width of viewport === "phone" ? [320, 375, 768] : [1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ["dark", "light"]) {
        await page.evaluate(value => {
          localStorage.setItem("odm.theme", value);
          document.documentElement.dataset.theme = value;
        }, theme);
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Ready page fits ${width}px/${theme}`);
        for (const [role, key] of [["button", "Bring to a table"], ["link", "Done"]]) {
          const control = page.getByRole(role, { name: tr(key), exact: true });
          check(await control.evaluate(element => {
            const box = element.getBoundingClientRect();
            return element.scrollWidth <= element.clientWidth + 1 && box.left >= -1 && box.right <= innerWidth + 1;
          }), `The complete ${key} label fits ${width}px/${theme}`);
        }
        await t.shot(`ready-ru-${width}px-${theme}`);
      }
    }
    for (const [label, lang] of [["Русский", "ru-RU"], ["English", "en-US"], ["Français", "fr-FR"]]) {
      await t.open("/settings");
      await t.tap(page.getByRole("button", { name: label, exact: true }));
      await eventually(async () => await page.evaluate(code => document.documentElement.lang === code, lang), { label: `Character locale ${lang}` });
      await t.open(`/characters/${id}`);
      await page.getByRole("heading", { name: new RegExp(name) }).first().waitFor({ timeout: 30_000 });
      const after = (await (await api.get(`${base}/api/characters/${id}`)).json()).character.sheet;
      check(JSON.stringify(after) === JSON.stringify(before), `Saved character data remains identical under ${lang}`);
      await t.shot(`saved-character-${lang}`);
    }
  },
};
export default scenario;
