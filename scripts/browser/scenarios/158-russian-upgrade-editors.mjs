// New upstream authoring controls on the real local production server.
// Every entity belongs to this disposable browser seed, never a live game.
import fs from "node:fs";
import { check, eventually, untilStill } from "../lib.mjs";

const ru = JSON.parse(fs.readFileSync(new URL("../../../src/lib/i18n/ru.json", import.meta.url), "utf8"));
const label = (key, context) => ru.contexts[key]?.[context] ?? ru.messages[key] ?? key;
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const subclasses = JSON.parse(fs.readFileSync(new URL("../../../src/lib/srd/subclasses.json", import.meta.url), "utf8")).classes;

const scenario = {
  name: "russian-upgrade-editors",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root } = t;
    const errors = [];
    page.on("pageerror", error => errors.push(String(error)));
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Русская проверка ${Date.now().toString(36)}`, description: "" } });
    check(made.ok(), "The disposable workshop is created");
    const workshop = (await made.json()).workshop.id;
    const ids = [];
    let monsterId;
    const name = `Песнь странника северных лесов ${t.viewport}`;
    const prose = "An author's own English description, kept exactly: +1 and 2d6+3.";
    const uses = { count: 2, recharge: "short", action: "bonus", effect: { kind: "heal_touch", dice: "2d6+3" } };
    try {
      const saved = await api.post(`${base}/api/homebrew`, { data: { kind: "feat", name, data: { desc: prose, uses, effects: [{ kind: "ac_bonus", amount: 1 }] } } });
      check(saved.ok(), `The feature is kept (${saved.status()})`);
      const feat = (await saved.json()).entry;
      ids.push(feat.id);
      const caps = await (await api.get(`${base}/api/capabilities`)).json();
      for (const flag of ["workshopUses", "featureEffects", "itemWhenUsed"]) check(caps.features?.[flag] === true, `The real server offers ${flag}`);

      await t.open("/settings");
      const russian = page.locator(`${root}button[aria-pressed]`).filter({ hasText: "Русский" }).first();
      await t.tap(russian);
      await eventually(() => russian.getAttribute("aria-pressed").then(value => value === "true"), { label: "Russian is saved" });
      await t.open(`/workshop/${workshop}?system=homebrew`);
      await eventually(() => page.evaluate(() => document.documentElement.lang === "ru-RU"), { label: "Russian survives the page load" });
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await t.tap(kinds.getByRole("radio", { name: new RegExp(`^${escaped(label("Feats", "homebrew.kind.label"))}`) }));
      await t.tap(page.getByText(name, { exact: true }));
      let editor = page.getByRole("dialog").last();
      await editor.getByLabel(label("Description"), { exact: true }).waitFor();
      check(await editor.getByLabel(label("Description"), { exact: true }).inputValue() === prose, "The author's English is literal");
      const usesGroup = editor.getByRole("button", { name: new RegExp(`^${escaped(label("Limited use"))}`) });
      await t.tap(usesGroup);
      const count = editor.getByRole("spinbutton", { name: label("Uses"), exact: true });
      await count.waitFor();
      check(await count.inputValue() === "2", "The source resource count is unchanged");
      await count.fill("3");
      await count.blur();
      for (const [field, values] of [
        ["Comes back after", ["A short or long rest", "A long rest"]],
        ["Takes", ["An action", "A bonus action", "A reaction", "No action"]],
        ["Effect when used", ["The GM reads its words", "Heals its user", "Heals a creature it touches", "A condition on a failed save"]],
      ]) {
        await t.tap(editor.getByRole("button", { name: label(field), exact: true }));
        const menu = page.getByRole("menu").last();
        for (const value of values) check(await menu.getByRole("menuitemradio", { name: label(value), exact: true }).count() === 1, `${field}: ${value} is localized`);
        await page.keyboard.press("Escape");
      }
      await t.tap(editor.getByRole("button", { name: new RegExp(`^${escaped(label("Always on"))}`) }));
      check(await editor.getByText(label("The engine applies these while the character has this feature, from the level it is gained. No attunement."), { exact: true }).isVisible(), "Standing effect guidance is Russian");
      check(!/Limited use|recharges|Always on|Heals its/.test(await editor.innerText()), "No new English editor labels");
      for (const width of t.viewport === "desktop" ? [320, 375, 768, 1440] : [375]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
        await untilStill(page);
        check(await editor.evaluate(node => node.scrollWidth <= node.clientWidth + 1), `Expanded Russian controls fit ${width}px`);
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `The page fits ${width}px`);
        await t.shot(`expanded-ru-${width}`);
      }
      const keep = editor.locator('[data-tour="homebrew-save"]');
      await t.tap(keep);
      const kept = await eventually(async () => {
        const response = await api.get(`${base}/api/homebrew?kind=feat`);
        return (await response.json()).entries?.find(entry => entry.id === feat.id && entry.data.uses?.count === 3);
      }, { label: "The edited resource is persisted" });
      check(kept.data.uses.recharge === "short" && kept.data.uses.action === "bonus" && kept.data.uses.effect.kind === "heal_touch", "Canonical resource choices are preserved");
      check(kept.data.uses.effect.dice === "2d6+3" && kept.data.desc === prose, "Dice and authored prose are unchanged");
      // The server's write completes before the shelf reload/normalization.
      // Wait for that UI round trip before closing the saved form.
      await eventually(() => keep.isEnabled(), { label: "The saved form has finished reloading" });
      await t.tap(editor.getByRole("button", { name: label("Close"), exact: true }));
      await editor.waitFor({ state: "hidden" });
      await t.tap(page.getByText(name, { exact: true }));
      editor = page.getByRole("dialog").last();
      await t.tap(editor.getByRole("button", { name: new RegExp(`^${escaped(label("Limited use"))}`) }));
      check(await editor.getByRole("spinbutton", { name: label("Uses"), exact: true }).inputValue() === "3", "The resource reopens with its kept value");
      await t.tap(editor.getByRole("button", { name: label("Close"), exact: true }));
      await editor.waitFor({ state: "hidden" });

      // The exact newly assembled catalog paragraph must also project in
      // an actual editor, including a feature title embedded mid-paragraph.
      const source = subclasses.sorcerer.find(row => row.name === "Wild Magic");
      const catalog = await (await api.get(`${base}/api/content/archetypes/sorcerer-wild-magic`)).json();
      check(catalog.entry?.data?.desc?.includes("Tides of Chaos"), "The test exercises the actual public catalog's English source");
      const copyName = `Лаборатория хаоса ${t.viewport}`;
      const copyResponse = await api.post(`${base}/api/homebrew`, { data: { kind: "archetype", name: copyName, data: { classSlug: "sorcerer", desc: catalog.entry.data.desc, levels: source.levels, copiedFrom: { source: "published", name: catalog.entry.name, slug: catalog.entry.slug, document: catalog.entry.document } } } });
      check(copyResponse.ok(), `The disposable published subclass copy is created (${copyResponse.status()})`);
      const copy = (await copyResponse.json()).entry;
      ids.push(copy.id);
      await t.open(`/workshop/${workshop}?system=homebrew`);
      await t.tap(page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first().getByRole("radio", { name: new RegExp(`^${escaped(label("Subclasses", "homebrew.kind.label"))}`) }));
      await t.tap(page.getByText(copyName, { exact: true }));
      editor = page.getByRole("dialog").last();
      const copiedText = editor.getByLabel(label("Description"), { exact: true });
      const projectedText = await copiedText.inputValue();
      check(projectedText.includes("Приливы хаоса") && !/[A-Za-z]{3,}/.test(projectedText.replace(/\b\d*d\d+\b/gi, "")), "Every generated catalog paragraph is Russian");
      await copiedText.focus();
      check(await copiedText.inputValue() === catalog.entry.data.desc, "Focusing exposes the original editable parser text");
      await editor.getByLabel(label("Name"), { exact: true }).focus();
      check(await copiedText.inputValue() === projectedText, "Blurring restores the exact reviewed projection");
      await t.shot("published-subclass-projection");
      await t.tap(editor.getByRole("button", { name: label("Close"), exact: true }));
      await editor.waitFor({ state: "hidden" });
      const reread = await (await api.get(`${base}/api/homebrew?kind=archetype`)).json();
      check(reread.entries.find(row => row.id === copy.id).data.desc === catalog.entry.data.desc, "Reading the translated copy leaves its saved source unchanged");

      const dialectName = `Народ речных островов ${t.viewport}`;
      const knownLanguages = ["Auran", "Aquan", "My own English tongue"];
      const dialectResponse = await api.post(`${base}/api/homebrew`, { data: { kind: "race", name: dialectName, data: { size: "Medium", speed: { walk: 30 }, languages: knownLanguages } } });
      check(dialectResponse.ok(), "The disposable dialect fixture is created");
      const dialect = (await dialectResponse.json()).entry;
      ids.push(dialect.id);
      await t.open(`/workshop/${workshop}?system=homebrew`);
      await t.tap(page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first().getByRole("radio", { name: new RegExp(`^${escaped(label("Species", "homebrew.kind.label"))}`) }));
      await t.tap(page.getByText(dialectName, { exact: true }));
      editor = page.getByRole("dialog").last();
      for (const word of ["Ауран", "Акван", "My own English tongue"]) check(await editor.getByText(word, { exact: true }).count() === 1, `${word}: known dialects project and custom languages remain literal`);
      await t.tap(editor.getByRole("button", { name: label("Close"), exact: true }));
      await editor.waitFor({ state: "hidden" });

      const response = await api.post(`${base}/api/campaigns/${workshop}/dm/bestiary`, { data: { from: "monster", slug: "aboleth", name: "Страж глубин — авторское имя" } });
      check(response.ok(), `The public SRD block is copied (${response.status()})`);
      const monster = (await response.json()).monster;
      monsterId = monster.id;
      const original = JSON.stringify(monster.draft.stats.printed);
      await t.open(`/workshop/${workshop}?system=bestiary`);
      await t.tap(page.getByText("Страж глубин — авторское имя", { exact: true }).last());
      const printed = page.locator(`${root}[data-testid="printed-block"]`).locator("visible=true").first();
      await t.tap(printed.locator("button[aria-expanded]").first());
      await eventually(() => printed.innerText().then(text => text.includes("Мультиатака") && text.includes("Щупальце")), { label: "The whole published ability projection is Russian" });
      const body = await printed.innerText();
      check(!/The aboleth|Melee Weapon Attack|Legendary Actions|Hit Points/.test(body), "Printed source prose uses the reviewed Russian definitions");
      await t.shot("printed-source-ru");
      const reloaded = await (await api.get(`${base}/api/campaigns/${workshop}/dm/bestiary/${monsterId}`)).json();
      check(JSON.stringify(reloaded.monster.draft.stats.printed) === original, "Reading Russian never rewrites the saved source block");
      check(errors.length === 0, `No editor runtime errors: ${errors.join(" | ")}`);
    } finally {
      if (monsterId) await api.delete(`${base}/api/campaigns/${workshop}/dm/bestiary/${monsterId}?purge=1`).catch(() => {});
      for (const id of ids) await api.delete(`${base}/api/homebrew/${id}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${workshop}`).catch(() => {});
    }
  },
};

export default scenario;
