// v0.44.1: Russian presentation around the upstream planning protocol,
// ritual receipts and calendar, using only the runner's disposable world.
import fs from "node:fs";
import { check, eventually, freePort, openPanelTab, untilStill } from "../lib.mjs";
import { planningModel } from "./158-ask-plan.mjs";

const ru = JSON.parse(fs.readFileSync(new URL("../../../src/lib/i18n/ru.json", import.meta.url), "utf8"));
const tr = (key, vars = {}, context) => (ru.contexts[key]?.[context] ?? ru.messages[key] ?? key).replace(/\{(\w+)\}/g, (whole, name) => String(vars[name] ?? whole));

const scenario = {
  name: "russian-new-features",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, root, ids, api, base, viewport } = t;
    await t.open("/settings");
    await t.tap(page.getByRole("button", { name: "Русский", exact: true }));
    await eventually(async () => (await page.evaluate(() => document.documentElement.lang)) === "ru-RU", { label: "Russian catalog loaded" });
    const fit = async label => {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      check(overflow <= 1, `${label}: no page overflow (${overflow}px)`);
    };

    // Both receipts come from persisted, structured ritual outcomes. A
    // character name remains literal while the known spells are Russian.
    for (const width of viewport === "phone" ? [320, 375, 768] : [1440]) {
      await page.setViewportSize({ width, height: 900 });
      for (const theme of ["dark", "light"]) {
        await t.open(`/campaigns/${ids.receiptsId}`);
        await page.evaluate(value => {
          localStorage.setItem("odm.theme", value);
          document.documentElement.dataset.theme = value;
        }, theme);
        const cards = page.locator(`${root}.session-transcript .check-card`).filter({ hasText: "Rowan Ashby" });
        await eventually(async () => (await cards.count()) === 2, { timeoutMs: 30_000, label: "both Russian ritual receipts" });
        const texts = await cards.allTextContents();
        check(texts[0].includes(tr("Ritual completed")) && texts[0].includes("Обнаружение магии"), texts[0]);
        check(texts[0].includes("Прошло 10 минут") && texts[0].includes(tr("No spell slot spent")), texts[0]);
        check(texts[1].includes(tr("Ritual not performed")) && texts[1].includes("Доспехи мага"), texts[1]);
        check(!/Ritual completed|Ritual not performed|Detect Magic|Mage Armor|minutes elapsed|spell slot spent/.test(texts.join("|")), "Every receipt system field is Russian");
        await fit("ritual receipts");
        await t.shot(`rituals-ru-${width}-${theme}`);
      }
    }
    await page.setViewportSize(viewport === "phone" ? { width: 375, height: 900 } : { width: 1440, height: 900 });

    const campaign = `${base}/api/campaigns/${ids.planTables[viewport]}`;
    const port = await freePort();
    const model = await planningModel(port);
    try {
      const pointed = await api.patch(`${campaign}/story-settings`, { data: { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${port}/v1`, customModel: "planning-test-model" } });
      check(pointed.ok(), "Planning uses only the localhost stand-in");
      const readArc = async () => (await (await api.get(`${campaign}/arc`)).json()).arc;
      const before = await readArc();
      await t.open(`/campaigns/${ids.planTables[viewport]}`);
      const dock = page.locator(`${root}[data-ask-dock]`).locator("visible=true").first();
      await dock.waitFor({ timeout: 30_000 });
      const toggle = dock.locator('[data-tour="ask-dm"]');
      if (await toggle.getAttribute("aria-expanded") !== "true") await t.tap(toggle);
      const about = dock.getByRole("group", { name: tr("About", {}, "table.ask.aboutAria"), exact: true });
      const plan = about.getByRole("button", { name: tr("Plan"), exact: true });
      await t.tap(plan);
      check(await dock.getByText(tr("Planning is seen only by you."), { exact: true }).isVisible(), "The private planning hint is Russian");
      const question = "The party skipped the mine. Could beat 3 happen at the mill instead?";
      await dock.getByRole("textbox", { name: tr("Talk the plan over with the GM: where the story is going, a beat, a secret") }).fill(question);
      await t.tap(dock.getByRole("button", { name: tr("Ask"), exact: true }));
      const proposals = dock.locator("li[data-proposal]");
      await eventually(async () => (await proposals.count()) === 3, { timeoutMs: 30_000, label: "the same three valid proposals under ru" });
      const reword = proposals.nth(0);
      const title = tr("Reword beat {beat}", { beat: 3 });
      check((await reword.innerText()).includes(title), "The proposal title is Russian");
      check((await reword.innerText()).includes(before.beats[2].text), "The original authored English beat is kept verbatim");
      check(JSON.stringify(await readArc()) === JSON.stringify(before), "Showing a proposal changes no story data");
      for (const key of ["Approve: {change}", "Decline: {change}"]) {
        check(await reword.getByRole("button", { name: tr(key, { change: title }), exact: true }).count() === 1, `${key}: Russian accessible label`);
      }
      await fit("planning proposals");
      await t.shot("planning-proposals-ru");
      await t.tap(reword.getByRole("button", { name: tr("Approve: {change}", { change: title }), exact: true }));
      await eventually(async () => await reword.getAttribute("data-state") === "approved", { timeoutMs: 20_000, label: "canonical approved state" });
      check((await readArc()).beats[2].text === "The party finds the foreman's ledger hidden at the old mill.", "The English protocol proposal is applied without translating its payload");
      check((await reword.innerText()).includes(tr("Approved. It is in Story, Chapters.")), "The saved-state explanation is Russian");
      await t.shot("planning-approved-ru");
    } finally {
      await new Promise(resolve => model.close(resolve));
    }

    const clockUrl = `${base}/api/campaigns/${ids.clockTables[viewport].id}/dm/clock`;
    const before = await (await api.get(clockUrl)).json();
    await t.open(`/campaigns/${ids.clockTables[viewport].id}`);
    await openPanelTab(t, "settings");
    const calendar = page.locator(`${root}#ss-rules [data-pill-group]`).locator("xpath=..").locator("visible=true").first();
    await calendar.waitFor({ timeout: 30_000 });
    await calendar.scrollIntoViewIfNeeded();
    const text = await calendar.innerText();
    for (const key of ["The turning year", "Just count the days", "Save calendar"]) {
      check(await calendar.getByRole("button", { name: tr(key), exact: true }).count() === 1, `Russian calendar control: ${key}`);
    }
    check(!/Now:|year 1|morning|Start from|Save calendar|Who sees it/.test(text), "Calendar system labels and date use the shared Russian display");
    await untilStill(page);
    await fit("calendar");
    await t.shot("calendar-ru");
    const after = await (await api.get(clockUrl)).json();
    check(JSON.stringify(before.clock) === JSON.stringify(after.clock) && before.reads === after.reads, "Russian calendar display never rewrites dates or authored names");
  },
};
export default scenario;
