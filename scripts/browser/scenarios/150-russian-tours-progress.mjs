// The reported shelf tour on the production-built app, plus locale changes
// and account progress. The complete hidden/conditional steps are also
// rendered by scripts/browser/localization-surfaces.mjs.
import { readFileSync } from "node:fs";
import { check, eventually, upTo } from "../lib.mjs";
import { SHELF_TOUR } from "../../../src/lib/tours/workshop.ts";

const russian = JSON.parse(readFileSync(new URL("../../../src/lib/i18n/ru.json", import.meta.url), "utf8"));
const ru = (key, context) => russian.contexts[key]?.[context] ?? russian.messages[key] ?? key;

const scenario = {
  name: "russian-tours-progress",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, api, base, root } = t;
    const errors = [];
    page.on("pageerror", error => errors.push(String(error)));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    const before = (await (await api.get(`${base}/api/profile/tours`)).json()).tours;
    const made = await api.post(`${base}/api/workshops`, { data: { title: "Проверка русского обучения", description: "" } });
    check(made.ok(), "Disposable workshop for all shelf anchors");
    const workshopId = (await made.json()).workshop.id;
    const choose = async (label, language) => {
      await t.open("/settings");
      const button = page.getByRole("button", { name: label, exact: true });
      await button.click();
      await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === language, { timeoutMs: 20_000, label: language });
    };
    try {
      await choose("Русский", "ru-RU");
      await t.open("/workshop");
      await page.locator(`${root}[data-tour="shelf-help"]`).locator("visible=true").first().click();
      await page.getByRole("dialog").getByRole("button", { name: ru("Tour the shelf"), exact: true }).click();
      const card = page.locator('[data-guided-tour][role="dialog"]');
      const shown = [];
      for (let guard = 0; guard < 20; guard++) {
        await eventually(() => card.count(), { timeoutMs: 10_000, label: "Russian tour step" });
        const id = await card.getAttribute("data-tour-step");
        const step = SHELF_TOUR.find(entry => entry.id === id);
        check(step, `Known shelf step ${id}`);
        shown.push(id);
        check((await card.locator("h3").textContent()).trim() === ru(step.title, "tour.title"), `${id}: Russian title`);
        check((await card.locator(":scope > p").textContent()).trim() === ru(step.body), `${id}: Russian body`);
        const done = await card.getByRole("button", { name: ru("Done", "tour.done"), exact: true }).count();
        if (done) {
          await card.getByRole("button", { name: ru("Done", "tour.done"), exact: true }).click();
          break;
        }
        await card.getByRole("button", { name: ru("Next"), exact: true }).click();
        await eventually(async () => (await card.getAttribute("data-tour-step")) !== id, { label: "Next changes the step" });
      }
      check(shown.length === SHELF_TOUR.length, `All shelf steps shown: ${shown.join(", ")}`);
      await eventually(async () => (await card.count()) === 0, { label: "Done closes the Russian tour" });
      await eventually(async () => {
        const record = (await (await api.get(`${base}/api/profile/tours`)).json()).tours["workshop-shelf"];
        return record?.version === before["workshop-shelf"].version && record.how === before["workshop-shelf"].how;
      }, { label: "Russian Done preserves the existing account finish" });
      for (const [label, language] of [["English", "en-US"], ["Français", "fr-FR"], ["Русский", "ru-RU"]]) {
        await choose(label, language);
        await t.open("/workshop");
        check(!(await upTo(() => card.count(), 2_000)), `${language}: finished tour does not reopen`);
      }
      const after = (await (await api.get(`${base}/api/profile/tours`)).json()).tours;
      check(after["workshop-shelf"].version === before["workshop-shelf"].version, "Translation preserves the tour version");
      for (const id of Object.keys(before)) if (id !== "workshop-shelf") check(JSON.stringify(after[id]) === JSON.stringify(before[id]), `${id}: other progress untouched`);
      check(errors.length === 0, `No console/runtime errors: ${errors.join(" | ")}`);
      await t.shot("russian-shelf-finished");
    } finally {
      await api.delete(`${base}/api/workshops/${workshopId}`).catch(() => {});
    }
  },
};

export default scenario;
