// Stable v0.43.2: both v2 class readers and the new lending controls in RU.
// Every write belongs to the runner's disposable workshop/table fixtures.
import fs from "node:fs";
import { check, eventually, untilStill, upTo } from "../lib.mjs";

const ru = JSON.parse(fs.readFileSync(new URL("../../../src/lib/i18n/ru.json", import.meta.url), "utf8"));
const display = JSON.parse(fs.readFileSync(new URL("../../../src/lib/i18n/ru-display.json", import.meta.url), "utf8"));
const tr = (key, vars = {}, context) => (ru.contexts[key]?.[context] ?? ru.messages[key] ?? key).replace(/\{(\w+)\}/g, (whole, name) => String(vars[name] ?? whole));
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const plain = text => text.replace(/\{#[^}]+\}/g, "").replace(/^\s*[-+*]\s+/gm, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[*_`]/g, "").replace(/[#|]/g, " ").replace(/\s+/g, " ").trim();
const classes = [["marshal", "Marshal", "Маршал"], ["mechanist", "Mechanist", "Механист"]];
const classSourceRepairs=JSON.parse(fs.readFileSync(new URL('../../../src/lib/i18n/published-class-source-repairs-ru.json',import.meta.url)));
const expectedFeature=(slug,feature)=>classSourceRepairs.find(repair=>repair.sourceSlug===slug&&repair.features.some(row=>JSON.stringify(row)===JSON.stringify(feature)))?.replacement.desc??display[feature.desc];

const scenario = {
  name: "russian-stable-upgrade",
  viewports: ["desktop", "phone"],
  async run(t) {
    const { page, base, api, root, ids, viewport } = t;
    const errors = [];
    page.on("pageerror", error => errors.push(String(error)));
    await t.open("/settings");
    for (const [label, locale] of [["English", "en"], ["Français", "fr"], ["Español", "es"], ["Deutsch", "de"]]) {
      const option = page.locator(`${root}button[aria-pressed]`).filter({ hasText: label }).first();
      await t.tap(option);
      await eventually(() => page.evaluate(locale => document.documentElement.lang.startsWith(locale) && localStorage.getItem("odm.locale") === locale, locale), { label: `${label}: its existing catalog loads and the language choice is retained` });
    }
    const language = page.locator(`${root}button[aria-pressed]`).filter({ hasText: "Русский" }).first();
    await t.tap(language);
    await eventually(() => language.getAttribute("aria-pressed").then(value => value === "true"), { label: "Russian is saved" });
    const response = await api.post(`${base}/api/workshops`, { data: { title: `Справки 0.43.2 ${viewport}`, description: "" } });
    check(response.ok(), "The disposable workshop is created");
    const workshop = (await response.json()).workshop.id;
    const source = new Map();
    const draftKey = "odm:builder-draft:library";
    let oldDraft;
    const lent = ids.lentTables[viewport];
    try {
      await t.open(`/workshop/${workshop}?system=homebrew`);
      await eventually(() => page.evaluate(() => document.documentElement.lang === "ru-RU"), { label: "Russian survives the page load" });
      const kinds = page.locator(`${root}[data-tour="homebrew-kinds"]`).locator("visible=true").first();
      await t.tap(kinds.getByRole("radio", { name: new RegExp(`^${escaped(tr("Classes", {}, "homebrew.kind.label"))}`) }));
      await t.tap(page.locator(`${root}[data-tour="homebrew-new"]`).locator("visible=true").first());
      let editor = page.getByRole("dialog").last();
      for (const label of ["Лёгкий доспех", "Средний доспех", "Тяжёлый доспех", "Щиты"]) {
        const armor = editor.getByRole("button", { name: label, exact: true });
        await armor.waitFor();
        check(await armor.count() === 1, `${label}: armor-training labels use the armor context`);
      }
      const search = editor.getByRole("textbox", { name: tr("Search the content pack to start from"), exact: true });
      for (const [slug, english, russian] of classes) {
        const found = await api.get(`${base}/api/content/classes/${slug}`);
        check(found.ok(), `${slug}: the original public class is available`);
        const entry = (await found.json()).entry;
        source.set(slug, JSON.stringify(entry.data));
        await search.fill(english);
        const info = editor.getByRole("button", { name: tr("What is {label}?", { label: russian }), exact: true });
        await info.waitFor();
        await t.tap(info);
        const details = page.getByRole("dialog").last();
        const innerText = await details.innerText();
        const textContent = await details.textContent();
        const body = plain(innerText);
        fs.writeFileSync(t.shotPath(`${slug}-rules-text`).replace(/\.png$/, ".json"), JSON.stringify({ innerText, textContent, expected: entry.data.features.filter(feature => feature.desc?.trim()).map(feature => ({ name: feature.name, tail: plain(expectedFeature(slug,feature) ?? "").slice(-100) })) }, null, 2));
        check(!body.includes(tr("No description available. The content pack might not be installed, or this entry was added by hand.")), `${slug}: available rules are not reported as missing`);
        let fields = 0;
        for (const feature of entry.data.features) if (feature.desc?.trim()) {
          const translated = expectedFeature(slug,feature);
          check(Boolean(translated), `${slug}/${feature.name}: the complete source has an exact Russian projection`);
          check(body.includes(plain(translated).slice(-100)), `${slug}/${feature.name}: the complete field's tail reaches the dialog`);
          fields++;
        }
        check(fields === (slug === "marshal" ? 28 : 21), `${slug}: every source section is read, including unlevelled option lists`);
        for (const width of viewport === "desktop" ? [320, 375, 768, 1440] : [375]) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
          await untilStill(page);
          check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${slug}: the page fits ${width}px`);
          check(await details.evaluate(node => node.scrollWidth <= node.clientWidth + 1), `${slug}: the rules dialog fits ${width}px`);
          await t.shot(`${slug}-rules-${width}`);
        }
        await t.tap(details.getByRole("button", { name: tr("Close"), exact: true }));
      }
      await t.tap(editor.getByRole("button", { name: tr("Close"), exact: true }));

      // The builder fetches the same source through ContentBody, rather than
      // receiving the workshop's direct reader text.
      oldDraft = await page.evaluate(key => localStorage.getItem(key), draftKey);
      for (const [slug, , russian] of classes) {
        const offered = (await (await api.get(`${base}/api/content/classes?limit=100`)).json()).results;
        if (slug === "marshal") {
          check(!offered.some(row => row.slug === slug), "Upstream keeps the A5E Marshal out of SRD 5.1 play");
          const reference = (await (await api.get(`${base}/api/content/classes?all=1&q=Marshal&limit=100`)).json()).results.find(row => row.slug === slug);
          check(Boolean(reference?.needs?.length), "The reference retains the Marshal with its incompatible-rules warning");
          continue;
        }
        check(offered.some(row => row.slug === slug), `${slug}: an offered class is available in the builder`);
        // Leave an earlier builder before changing its stored draft; its
        // autosave would otherwise replace this fixture during navigation.
        await t.open("/settings");
        await page.evaluate(({ key, slug }) => {
          localStorage.setItem(key, JSON.stringify({ v: 2, savedAt: Date.now(), step: "calling", fields: { name: "Проверка полных правил", classId: slug, level: 2, subclass: "", alignment: "N", method: "standard", scores: { str: 10, dex: 12, con: 14, int: 13, wis: 15, cha: 8 } } }));
        }, { key: draftKey, slug });
        await t.open("/characters/new");
        const resume = page.locator(`${root}[data-builder-root] > [role="status"]`).getByRole("button", { name: tr("Resume"), exact: true });
        await resume.waitFor();
        await t.tap(resume);
        const info = page.getByRole("button", { name: tr("What is {label}?", { label: russian }), exact: true }).locator("visible=true").first();
        try { await info.waitFor(); } catch (error) {
          const listed = await (await api.get(`${base}/api/content/classes?limit=100`)).json();
          fs.writeFileSync(t.shotPath(`${slug}-builder-diagnostic`).replace(/\.png$/, ".json"), JSON.stringify({ listed, draft: await page.evaluate(key => localStorage.getItem(key), draftKey), buttons: await page.getByRole("button").allTextContents(), text: await page.locator("body").innerText() }, null, 2));
          throw error;
        }
        await t.tap(info);
        const details = page.getByRole("dialog").last();
        const last = JSON.parse(source.get(slug)).features.filter(feature => feature.desc?.trim()).at(-1);
        await eventually(async () => plain(await details.innerText()).includes(plain(display[last.desc]).slice(-100)), { label: `${slug}: the builder loads the full final options section` });
        await t.shot(`${slug}-builder-rules`);
        await t.tap(details.getByRole("button", { name: tr("Close"), exact: true }));
        const again = (await (await api.get(`${base}/api/content/classes/${slug}`)).json()).entry;
        check(JSON.stringify(again.data) === source.get(slug), `${slug}: reading rules never changes the source`);
      }

      await api.patch(`${base}/api/campaigns/${lent.id}/sheets/${lent.dunmore}/played-by`, { data: { playedBy: null } });
      await t.open(`/campaigns/${lent.id}`);
      const cards = () => page.locator(`${root}[data-party-card]`).locator("visible=true");
      await eventually(() => page.locator(`${root}.cine-stage`).count(), { timeoutMs: 30_000, label: "the disposable table opens" });
      for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
        if ((await cards().count()) >= 3) break;
        const door = page.locator(selector).locator("visible=true").first();
        if (await door.count()) { await t.tap(door); await upTo(async () => (await cards().count()) >= 3, 1_000); }
      }
      await eventually(async () => (await cards().count()) >= 3, { label: "the party cards are visible" });
      await t.tap(page.getByRole("button", { name: tr("Options for {name}", { name: "Dunmore" }), exact: true }).locator("visible=true").first());
      await t.tap(page.getByRole("menuitem", { name: tr("Let another player play them"), exact: true }));
      const picker = page.locator(`${root}[data-played-by="${lent.dunmore}"]`).locator("visible=true").first();
      const group = picker.getByRole("radiogroup", { name: tr("Who plays {name}", { name: "Dunmore" }), exact: true });
      await group.waitFor();
      check((await picker.innerText()).includes(tr("Pick another player to play {name} while their own player is away.", { name: "Dunmore" })), "The lending hint is Russian");
      await t.tap(group.getByRole("radio", { name: tr("You"), exact: true }));
      await eventually(async () => (await picker.innerText()).includes("Вы временно управляете персонажем Dunmore."), { label: "The saved holder is described in Russian" });
      check(!/Played by|sheet stays|another player|Who plays/.test(await picker.innerText()), "No new English lending controls remain");
      await t.shot("ru-played-by-saved");
      await t.open(`/campaigns/${lent.id}`);
      for (const selector of [`${root}[data-tour="tab-party"]`, `${root}.cine-party button`]) {
        if (await picker.isVisible().catch(() => false)) break;
        const door = page.locator(selector).locator("visible=true").first();
        if (await door.count()) { await t.tap(door); await upTo(() => picker.isVisible().catch(() => false), 1_000); }
      }
      await eventually(async () => (await picker.innerText()).includes("Вы временно управляете персонажем Dunmore."), { label: "The Russian saved-holder state survives reopening the table" });
      check(errors.length === 0, `No browser errors: ${errors.join("; ")}`);
    } finally {
      await api.patch(`${base}/api/campaigns/${lent.id}/sheets/${lent.dunmore}/played-by`, { data: { playedBy: null } });
      if (oldDraft !== undefined) await page.evaluate(({ key, value }) => value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value), { key: draftKey, value: oldDraft });
      await api.delete(`${base}/api/workshops/${workshop}`);
    }
  },
};

export default scenario;
