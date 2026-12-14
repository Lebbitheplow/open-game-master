// Native production pages and real API persistence, using only the browser
// harness's disposable encrypted world and the pinned public content pack.
import fs from "node:fs";
import { check, eventually, untilStill } from "../lib.mjs";

const read = file => JSON.parse(fs.readFileSync(new URL(`../../../${file}`, import.meta.url), "utf8"));
const catalogs = Object.fromEntries(["ru", "fr"].map(locale => [locale, read(`src/lib/i18n/${locale}.json`)]));
const tr = (locale, key) => catalogs[locale]?.messages[key] ?? key;
const ownAttackProof = read("docs/localization/upgrades/v0.45.0/own-attack-reference-consistency-review.json");
const ownAttackRegistry = read("src/lib/i18n/printed-abilities-ru.json");
const ownAttackParents = ownAttackProof.reviews.flatMap(row => read(row.file).entries)
  .filter(row => ownAttackProof.entries.some(changed => changed.registryKey === row.registryKey && changed.english === row.english));
const ownAttackOnly = process.env.OGM_BROWSER_OWN_ATTACK_REFERENCES_ONLY === "1";
const rows = ["reused-published-ability-bindings", "additional-creature-traits-review", "multiattack-projection-review", "supplemental-published-traits-review", "innate-spellcasting-review"]
  .flatMap(file => read(`docs/localization/upgrades/v0.44.1/${file}.json`).entries).concat(ownAttackParents);
const supplemental = read("docs/localization/upgrades/v0.44.1/supplemental-published-traits-review.json");
const ruleSamples = [...new Set(supplemental.entries.map(row => row.parameters.rule))].map(rule => supplemental.entries.find(row => row.parameters.rule === rule).slug);
const allSlugs = [...new Set([...ruleSamples, "giant-water-scorpion", "siren-a5e", "invisible_stalker_bf", "young-shadow-dragon-a5e", "aalpamac", "blood-flurry", "swarm-ice-borers", "angelic-enforcer", "aridni", "clurichaun", "dullahan"])];
const slugs = ownAttackOnly ? ownAttackProof.entries.map(row => row.slug) : [...new Set([...allSlugs, ...ownAttackProof.entries.map(row => row.slug)])];
const normalize = text => text.replace(/[\\*_\s]/g, "").toLocaleLowerCase("ru");

const scenario = {
  name: "russian-published-creatures",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, viewport, root } = t;
    const errors = [];
    page.on("pageerror", error => errors.push(String(error)));
    check(allSlugs.length === 24, "All original thirteen trait rules, disguises, breathing and spell-component cases remain selected");
    check(slugs.length === (ownAttackOnly ? 5 : 29), "Five exact same-owner attack-reference regressions are added without removing the original 24 cases");
    const made = await api.post(`${base}/api/workshops`, { data: { title: `Опубликованные особенности ${viewport}`, description: "" } });
    check(made.ok(), "Disposable creature workshop");
    const workshop = (await made.json()).workshop.id;
    const endpoint = `${base}/api/campaigns/${workshop}/dm/bestiary`;
    const entries = [];
    try {
      for (const [index, slug] of slugs.entries()) {
        const name = `Страж северных переходов ${index} ${viewport}`;
        const response = await api.post(endpoint, { data: { from: "monster", slug, name } });
        check(response.ok(), `${slug}: actual published creature copy (${response.status()})`);
        const monster = (await response.json()).monster;
        const approved = rows.filter(row => row.slug === slug);
        const changedParent = ownAttackProof.entries.find(row => row.slug === slug);
        if (changedParent) for (const reference of changedParent.references) {
          const actions = monster.draft.stats.printed.actions;
          const index = actions.findIndex(row => row.name === reference.ability && row.desc === reference.english);
          check(index >= 0, `${slug}: exact full own-source attack is still stored`);
          const words = ownAttackRegistry[changedParent.registryKey].abilities[`${reference.ability}\0${reference.english}`];
          approved.push({ ...changedParent, field: `printed.actions[${index}]`, ability: reference.ability, english: reference.english, russianName: words.name, russian: words.desc });
        }
        check(approved.length > 0, `${slug}: complete approved source definitions`);
        const original = JSON.stringify(monster.draft.stats.printed);
        for (const row of approved) {
          const [, section, index] = /^printed\.(\w+)\[(\d+)\]$/.exec(row.field);
          check(monster.draft.stats.printed[section][Number(index)].desc === row.english, `${slug}/${row.ability}: exact English source stored`);
        }
        entries.push({ monster, approved, original });
      }
      for (const [locale, language, html] of [["ru", "Русский", "ru-RU"], ["en", "English", "en-US"], ["fr", "Français", "fr-FR"]]) {
        await t.open("/settings");
        await t.tap(page.getByRole("button", { name: language, exact: true }));
        await eventually(() => page.evaluate(expected => document.documentElement.lang === expected, html), { label: `${locale}: language saved` });
        for (const { monster, approved, original } of entries) {
          await t.open(`/workshop/${workshop}?system=bestiary`);
          await t.tap(page.getByText(monster.draft.name, { exact: true }).last());
          const printed = page.locator(`${root}[data-testid="printed-block"]`).locator("visible=true").first();
          await printed.waitFor();
          const toggle = printed.locator("button[aria-expanded]").first();
          if (await toggle.getAttribute("aria-expanded") === "false") await t.tap(toggle);
          const visible = normalize(await printed.innerText());
          for (const row of approved) {
            check(visible.includes(normalize(locale === "ru" ? row.russian : row.english)), `${monster.draft.name}/${row.ability}/${locale}: whole source-specific ability visible`);
            check(visible.includes(normalize(locale === "ru" ? row.russianName : row.ability)), `${row.ability}/${locale}: shared approved title`);
          }
          for (const width of viewport === "desktop" ? [1440] : [320, 375, 768]) for (const theme of ["light", "dark"]) {
            await page.setViewportSize({ width, height: 900 });
            await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
            await untilStill(page);
            check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${monster.draft.name}/${locale}/${width}/${theme}: page fits`);
            check(await printed.evaluate(node => node.scrollWidth <= node.clientWidth + 1), `${monster.draft.name}/${locale}/${width}/${theme}: complete block fits`);
          }
          if (locale === "ru") {
            const pending = page.waitForResponse(response => response.url().endsWith(`/dm/bestiary/${monster.id}`) && response.request().method() === "PATCH");
            await t.tap(page.getByRole("button", { name: tr(locale, "Save the block"), exact: true }).locator("visible=true").last());
            const saved = await pending;
            check(saved.ok(), `${monster.draft.name}: native editor resave`);
            const current = (await saved.json()).monster;
            check(JSON.stringify(current.draft.stats.printed) === original, "Russian display never replaces stored English mechanics or source metadata");
            check(current.draft.name === monster.draft.name, "Author's name is unchanged");
          }
          await t.shot(`published-creature-${monster.id}-${locale}`);
          const current = (await (await api.get(`${endpoint}/${monster.id}`)).json()).monster;
          check(JSON.stringify(current.draft.stats.printed) === original, `${locale}: reading and saving preserve the complete original block`);
        }
      }
      await t.reload();
      for (const { monster, original } of entries) {
        const current = (await (await api.get(`${endpoint}/${monster.id}`)).json()).monster;
        check(current.draft.name === monster.draft.name && JSON.stringify(current.draft.stats.printed) === original, "Reload keeps custom name and canonical published block");
      }
      check(errors.length === 0, `No creature editor runtime errors: ${errors.join(" | ")}`);
    } finally {
      for (const { monster } of entries) await api.delete(`${endpoint}/${monster.id}?purge=1`).catch(() => {});
      await api.delete(`${base}/api/workshops/${workshop}`).catch(() => {});
    }
  },
};
export default scenario;
