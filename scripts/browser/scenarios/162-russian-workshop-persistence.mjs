// Every editor goes through the real save route and encrypted disposable
// world, with an author's English prose left literal in a Russian form.
import fs from "node:fs";
import { check, eventually } from "../lib.mjs";

const ru = JSON.parse(fs.readFileSync(new URL("../../../src/lib/i18n/ru.json", import.meta.url), "utf8"));
const tr = (key, context) => ru.contexts[key]?.[context] ?? ru.messages[key] ?? key;
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const kinds = { item: "Items", spell: "Spells", feat: "Feats", background: "Backgrounds", race: "Species", class: "Classes", archetype: "Subclasses", hazard: "Hazards" };

const scenario = {
  name: "russian-workshop-persistence",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root, viewport } = t;
    await t.open("/settings");
    await t.tap(page.getByRole("button", { name: "Русский", exact: true }));
    await eventually(async () => await page.evaluate(() => document.documentElement.lang === "ru-RU"), { label: "Russian catalog" });
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Восемь русских редакторов ${viewport}`, description: "" } });
    check(made.ok(), "A disposable workshop for all editors");
    const workshop = (await made.json()).workshop.id;
    await t.open(`/workshop/${workshop}?system=homebrew`);
    const tabs = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
    await tabs.waitFor({ timeout: 30_000 });
    for (const [kind, label] of Object.entries(kinds)) {
      await t.tap(tabs.getByRole("radio", { name: new RegExp(`^${escaped(tr(label, "homebrew.kind.label"))}`) }));
      await t.tap(page.locator(`${root}[data-tour="homebrew-new"]`).locator("visible=true").first());
      const editor = page.getByRole("dialog").last();
      const name = `Author's ${kind} ${viewport}`;
      const prose = "My own English description, kept exactly: +1 and 2d6+3.";
      await editor.getByRole("textbox", { name: tr("Name"), exact: true }).fill(name);
      await editor.getByRole("textbox", { name: tr("Description"), exact: true }).fill(prose);
      if (kind === "hazard") await editor.getByRole("textbox", { name: tr("Trigger"), exact: true }).fill("An author-defined pressure plate.");
      const save = editor.locator('[data-tour="homebrew-save"]');
      check(await save.isEnabled(), `${kind}: the valid draft can save; findings: ${await editor.innerText()}`);
      const written = page.waitForResponse(response => new URL(response.url()).pathname === "/api/homebrew" && response.request().method() === "POST");
      await t.tap(save);
      const response = await written;
      check(response.ok(), `${kind}: real save returned ${response.status()}`);
      const raw = await response.json();
      const entry = raw.entry;
      check(entry?.id && entry.name === name && entry.data.desc === prose, `${kind}: authored name and prose survive the real API`);
      if (kind === "spell") {
        for (const [key, value] of Object.entries({ casting_time: "1 action", range: "60 feet", components: "V, S", duration: "Instantaneous" })) check(entry.data[key] === value, `${kind}/${key}: canonical parser value`);
      }
      if (kind === "hazard") check(entry.data.trap.save.dc === 13 && entry.data.trap.save.ability === "dex" && entry.data.trap.damage.dice === "2d10" && entry.data.trap.damage.type === "piercing", "Hazard numbers, ability, dice and damage enum are unchanged");
      await eventually(() => save.isEnabled(), { label: `${kind}: saved editor is ready` });
      await t.tap(editor.getByRole("button", { name: tr("Close"), exact: true }));
      await editor.waitFor({ state: "hidden" });
      // Reload the page, so reopening reads SQLite rather than React state.
      await t.reload();
      const currentTabs = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await currentTabs.waitFor({ timeout: 30_000 });
      await t.tap(currentTabs.getByRole("radio", { name: new RegExp(`^${escaped(tr(label, "homebrew.kind.label"))}`) }));
      await t.tap(page.getByText(name, { exact: true }));
      await editor.waitFor();
      check(await editor.getByRole("textbox", { name: tr("Name"), exact: true }).inputValue() === name, `${kind}: saved name reopens after reload`);
      check(await editor.getByRole("textbox", { name: tr("Description"), exact: true }).inputValue() === prose, `${kind}: saved English author prose reopens unchanged under ru`);
      check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${kind}: no horizontal page overflow`);
      await t.shot(`persisted-${kind}-ru`);
      await t.tap(editor.getByRole("button", { name: tr("Close"), exact: true }));
      await editor.waitFor({ state: "hidden" });
    }
  },
};
export default scenario;
