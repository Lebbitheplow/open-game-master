// Every builder step, language switching and the actual stored draft values.
// New names may be Cyrillic; existing names and canonical choices stay put.
import { check, eventually, untilStill } from "../lib.mjs";
import fs from "node:fs";
const ru = JSON.parse(fs.readFileSync(new URL("../../../src/lib/i18n/ru.json", import.meta.url), "utf8"));
const fr = JSON.parse(fs.readFileSync(new URL("../../../src/lib/i18n/fr.json", import.meta.url), "utf8"));

const scenario = {
  name: "russian-builder-gameplay",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root } = t;
    const errors = [];
    page.on("pageerror", error => errors.push(String(error)));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    const fits = async (panel, label) => {
      const result = await panel.evaluate(node => {
        const box = node.getBoundingClientRect();
        return { fits: node.scrollWidth <= node.clientWidth + 1, width: node.clientWidth, scroll: node.scrollWidth, overflow: [...node.querySelectorAll("*")].filter(child => child.clientWidth > 0 && child.scrollWidth > child.clientWidth + 1).slice(0, 18).map(child => ({ tag: child.tagName, class: child.className, text: child.textContent?.slice(0, 90), width: child.clientWidth, scroll: child.scrollWidth })), outside: [...node.querySelectorAll("*")].filter(child => { const r = child.getBoundingClientRect(); return r.width && (r.right > box.right + 1 || r.left < box.left - 1); }).slice(0, 12).map(child => ({ tag: child.tagName, class: child.className, text: child.textContent?.slice(0, 90), width: child.getBoundingClientRect().width })) };
      });
      check(result.fits, `${label}: ${JSON.stringify(result)}`);
    };
    const setLocale = async locale => {
      if (await page.evaluate(locale => localStorage.getItem("odm.locale") === locale && document.documentElement.lang.startsWith(locale), locale)) return;
      await t.open("/settings");
      const label = { en: "English", ru: "Русский", fr: "Français" }[locale];
      const button = page.locator(`${root}button[aria-pressed]`).filter({ hasText: label }).first();
      await eventually(() => button.isVisible(), { timeoutMs: 30000, label: `Language ${label}` });
      await t.tap(button);
      await eventually(async () => (await page.evaluate(() => document.documentElement.lang)).startsWith(locale), { timeoutMs: 20000, label: `builder language ${locale}` });
      await eventually(() => button.getAttribute("aria-pressed").then(value => value === "true"), { timeoutMs: 20000, label: `Saved language ${locale}` });
    };
    const openDraft = async (step, locale, fields) => {
      await setLocale(locale);
      // Native navigation to the same route preserves the active builder.
      // Leave it before installing another independent draft fixture.
      if (t.app) await t.open("/characters");
      await page.evaluate(({ step, fields }) => {
        for (const key of Object.keys(localStorage)) if (key.startsWith("odm:builder-draft:")) localStorage.removeItem(key);
        localStorage.setItem("odm:builder-draft:library", JSON.stringify({ v: 2, savedAt: Date.now(), step, fields }));
      }, { step, fields });
      await t.open("/characters/new");
      await eventually(() => page.evaluate(locale => document.documentElement.lang.startsWith(locale) && localStorage.getItem("odm.locale") === locale, locale), { timeoutMs: 20000, label: `Builder locale after navigation (${locale})` });
      const label = locale === "ru" ? ru.messages.Resume : locale === "fr" ? fr.messages.Resume : "Resume";
      const resume = page.locator(`${root}[data-builder-root] > [role="status"]`).getByRole("button", { name: label, exact: true });
      try {
        await eventually(() => resume.isVisible(), { timeoutMs: 30000, label: `Localized draft resume (${locale}: ${label})` });
      } catch (error) {
        const state = await page.evaluate(() => ({
          lang: document.documentElement.lang,
          choice: localStorage.getItem("odm.locale"),
          cookie: document.cookie.split(";").find(part => part.trim().startsWith("odm_locale=")),
          buttons: [...document.querySelectorAll('[data-builder-root] > [role="status"] button')].map(button => ({ text: button.textContent, hydrated: Object.keys(button).some(key => key.startsWith("__reactFiber$")) })),
        }));
        throw new Error(`${error.message}; locale state: ${JSON.stringify(state)}`);
      }
      await t.tap(resume);
      const panel = page.locator(`${root}[data-builder-root] section[data-active]`).first();
      await panel.waitFor({ state: "visible", timeout: 30000 });
      return panel;
    };
    const fields = { name: "Имя игрока", classId: "sorcerer", subclass: "Wild Magic", level: 18, raceId: "human", backgroundId: "acolyte", method: "standard", scores: { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 15 }, chosenSkills: ["persuasion", "arcana"], bonusLanguages: ["Dwarvish"] };
    await t.open("/characters");
    for (const step of ["calling", "ancestry", "abilities", "spells-gear", "identity", "finish"]) {
      for (const locale of ["ru", "fr", "en"]) {
        const panel = await openDraft(step, locale, fields);
        await untilStill(page);
        const text = await panel.innerText();
        if (locale === "ru") {
          check(!/\bSorcerer\b|\bConstitution\b|\bCharisma\b|Wild Magic Surge|Tides of Chaos|\bCantrips\b|from the .* table/.test(text), `No reported English leaks on ${step}`);
          if (step === "calling") check(text.includes("Приливы хаоса"), "All-level Wild Magic feature label");
          await fits(panel, `Russian ${step} fits its panel`);
          await t.shot(`builder-${step}-ru`);
        }
        if (step === "identity") {
          const name = panel.locator('input[data-builder-target="name"], input[aria-label="Name"], input[aria-label="Имя"], input[aria-label="Nom"]').first();
          if (await name.count()) check(await name.inputValue() === fields.name, `Existing name unchanged in ${locale}`);
        }
      }
    }
    const identity = await openDraft("identity", "ru", fields);
    await t.tap(identity.getByRole("button", { name: ru.messages["Roll a name"], exact: true }));
    const chosenName = await identity.getByRole("textbox", { name: ru.messages.Name, exact: true }).inputValue();
    check(/^[А-Яа-яЁё -]+$/.test(chosenName), "A newly accepted suggestion is Cyrillic");
    await eventually(() => page.evaluate(expected => JSON.parse(localStorage.getItem("odm:builder-draft:library") ?? "null")?.fields?.name === expected, chosenName), { timeoutMs: 10000, label: "The chosen Cyrillic name is saved in the draft unchanged" });
    // The same Russian steps on narrower phones; these checks do not depend
    // on the harness's default desktop or 412px phone width.
    if (t.viewport === "desktop") for (const width of [320, 375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const step of ["calling", "ancestry", "abilities", "spells-gear", "identity", "finish"]) {
        const panel = await openDraft(step, "ru", fields);
        await untilStill(page);
        await fits(panel, `Russian ${step} fits ${width}px`);
        // Diamond tap targets intentionally reach into the page gutter.
        // They must remain inside the screen, while content fits its pane.
        check(await page.locator(`${root}[data-builder-root]`).first().evaluate(node => node.getBoundingClientRect().left + node.scrollWidth <= innerWidth && document.documentElement.scrollWidth <= innerWidth), `Builder stays inside the ${width}px screen`);
        await t.shot(`builder-${step}-ru-${width}px`);
      }
    }
    check(errors.length === 0, `No builder runtime errors: ${errors.join(" | ")}`);
  },
};

export default scenario;
