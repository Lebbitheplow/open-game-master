// Actual release-pack fields copied into a disposable encrypted workshop.
// Russian presentation never replaces the source text sent to the server.
import fs from "node:fs";
import { check, eventually, untilStill } from "../lib.mjs";

const ru = JSON.parse(fs.readFileSync(new URL("../../../src/lib/i18n/ru.json", import.meta.url), "utf8"));
const review = JSON.parse(fs.readFileSync(new URL("../../../docs/localization/upgrades/v0.44.1/srd-equipment-description-review.json", import.meta.url), "utf8"));
const expansion = JSON.parse(fs.readFileSync(new URL("../../../docs/localization/upgrades/v0.44.1/toh-equipment-description-review.json", import.meta.url), "utf8"));
const additional = JSON.parse(fs.readFileSync(new URL("../../../docs/localization/upgrades/v0.44.1/additional-equipment-description-review.json", import.meta.url), "utf8"));
const tr = (key, context) => ru.contexts[key]?.[context] ?? ru.messages[key] ?? key;
const labels = ["srd_acid-vial", "srd_thieves-tools", "bag-of-beans", "potion-of-healing", "esquires-rowels", "heartglow-lantern", "pouch-of-runestones", "mask-of-anonymity-a5e", "bloodprice-armor", "fountmail", "firebird-feather", "headdress-of-majesty", "elixir-of-the-deep"];

const scenario = {
  name: "russian-published-equipment",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, viewport } = t;
    const errors = [];
    page.on("pageerror", error => errors.push(String(error)));
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Русское снаряжение ${viewport}`, description: "" } });
    check(made.ok(), "Disposable equipment workshop");
    const workshop = (await made.json()).workshop.id;
    const entries = [];
    for (const slug of labels) {
      const source = (await (await api.get(`${base}/api/content/items/${slug}`)).json()).entry;
      check(source?.data?.desc, `${slug}: actual public source`);
      const approved = [...review.entries, ...additional.entries].find(row => row.bindings.some(binding => binding.slug === slug)) ?? expansion.entries.find(row => row.slug === slug);
      check(approved.english === source.data.desc, `${slug}: exact reviewed field`);
      const saved = await api.post(`${base}/api/homebrew`, { data: { kind: "item", name: `Авторское имя ${slug} ${viewport}`, data: {
        itemKind: "gear", desc: source.data.desc,
        copiedFrom: { source: "published", name: source.name, document: source.document, slug },
      } } });
      check(saved.ok(), `${slug}: real copied item save`);
      const entry = (await saved.json()).entry;
      // The unchanged upstream schema trims the ends of desc on its first
      // save. Check that normalization separately from every later locale
      // change, which must preserve the already stored value byte for byte.
      check(entry.data.desc === source.data.desc.trim(), `${slug}: canonical source is stored after upstream whitespace normalization`);
      entries.push({ ...entry, approved });
    }
    for (const [locale, language, html] of [["ru", "Русский", "ru-RU"], ["en", "English", "en-US"], ["fr", "Français", "fr-FR"]]) {
      await t.open("/settings");
      await t.tap(page.getByRole("button", { name: language, exact: true }));
      await eventually(() => page.evaluate(expected => document.documentElement.lang === expected, html), { label: `${locale}: catalog` });
      await t.open(`/workshop/${workshop}?system=homebrew`);
      for (const entry of entries) {
        await t.tap(page.getByText(entry.name, { exact: true }));
        const editor = page.getByRole("dialog").last();
        const description = editor.getByRole("textbox", { name: locale === "ru" ? tr("Description") : "Description", exact: true });
        await description.waitFor();
        check(await description.inputValue() === (locale === "ru" ? entry.approved.russian : entry.data.desc), `${entry.name}/${locale}: complete display field`);
        await description.focus();
        check(await description.inputValue() === entry.data.desc, `${entry.name}/${locale}: unchanged source while editing`);
        await description.blur();
        for (const width of viewport === "desktop" ? [1440] : [320, 375, 768]) for (const theme of ["light", "dark"]) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
          await untilStill(page);
          const layout = await page.evaluate(() => ({
            viewport: innerWidth, width: document.documentElement.scrollWidth,
            outside: [...document.querySelectorAll("body *")].filter(node => node.getBoundingClientRect().right > innerWidth + 1).slice(0, 8).map(node => ({ tag: node.tagName, class: node.className, text: node.textContent.slice(0, 80) })),
          }));
          check(layout.width <= layout.viewport + 1, `${entry.name}/${locale}/${width}/${theme}: no page overflow ${JSON.stringify(layout)}`);
          check(await editor.evaluate(node => node.scrollWidth <= node.clientWidth + 1), `${entry.name}/${locale}/${width}/${theme}: no editor overflow`);
        }
        if (locale === "ru") {
          const save = editor.locator('[data-tour="homebrew-save"]');
          await t.tap(save);
          await eventually(async () => {
            const current = (await (await api.get(`${base}/api/homebrew?kind=item`)).json()).entries.find(row => row.id === entry.id);
            return current?.name === entry.name && current.data.desc === entry.data.desc;
          }, { label: `${entry.name}: saving the Russian display keeps English source` });
          await eventually(() => save.isEnabled(), { label: "The saved editor finished reloading" });
        }
        await t.shot(`published-equipment-${entry.data.copiedFrom.slug}-${locale}`);
        // Sheet's existing non-Russian accessibility label is upstream's
        // literal Close; this RU-only change must preserve that behavior.
        const close = locale === "ru" ? tr("Close") : "Close";
        await t.tap(editor.getByRole("button", { name: close, exact: true }));
        await editor.waitFor({ state: "hidden" });
      }
    }
    await t.reload();
    const saved = (await (await api.get(`${base}/api/homebrew?kind=item`)).json()).entries;
    for (const entry of entries) {
      const current = saved.find(row => row.id === entry.id);
      check(current.name === entry.name && current.data.desc === entry.data.desc, "Language changes and reopening preserve the exact saved source and custom name");
    }
    check(errors.length === 0, `No browser errors: ${errors.join(" | ")}`);
  },
};
export default scenario;
