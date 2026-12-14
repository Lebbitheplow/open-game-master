// Isolated real-component browser coverage, with the app's CSS and locale
// store. No application routes, database, provider or model are used.
// ODM_BROWSER=/path/to/chrome node scripts/browser/localization-surfaces.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { parseArgs } from "node:util";
register("../lib/register-alias.mjs", import.meta.url);
const { build } = await import("vite");
const { freePort, launchBrowser, serveFolder } = await import("./lib.mjs");
const { tourInventory, tree } = await import("../lib/localization-tour-inventory.mjs");
await import("../../src/lib/i18n/ru-catalog.ts");
await import("../../src/lib/i18n/fr-catalog.ts");
const { translate } = await import("../../src/lib/i18n/translate.ts");
const { GENERAL_PERSONA } = await import("../../src/lib/backgrounds/persona-data.ts");
const { personaSuggestionLabel } = await import("../../src/lib/backgrounds/persona-display.ts");
const { defaultClock, CALENDAR_PRESETS } = await import("../../src/lib/dm/calendar.ts");
const { parseRulesBlocks } = await import("../../src/lib/help/rules-text.ts");
const sourceProse = JSON.parse(fs.readFileSync(new URL("../../docs/localization/open5e-prose-review.json", import.meta.url), "utf8")).entries.find(row => row.field === "desc" && row.sources.some(source => source.name === "Acid Splash"));
const linkedProse = JSON.parse(fs.readFileSync(new URL("../../docs/localization/open5e-prose-review.json", import.meta.url), "utf8")).entries.find(row => row.field === "desc" && row.sources.some(source => source.name === "Call Shadow Mastiff"));
const catalogProse = JSON.parse(fs.readFileSync(new URL("../../docs/localization/open5e-prose-review.json", import.meta.url), "utf8")).entries;
const engineProse = JSON.parse(fs.readFileSync(new URL("../../docs/localization/open5e-engine-prose-review.json", import.meta.url), "utf8")).entries;
const incompleteProse = JSON.parse(fs.readFileSync(new URL("../../docs/localization/open5e-incomplete-source-translations.json", import.meta.url), "utf8")).entries;
const spellSupportReview = JSON.parse(fs.readFileSync(new URL("../../docs/localization/spell-support-display-review.json", import.meta.url), "utf8")).entries;
const catalogCases = [
  { key: "damage-table", name: "Frenzied Bolt", level: 2, tableRows: 10 },
  { key: "alignment-table", name: "Fluctuating Alignment", level: 4, tableRows: 9 },
  { key: "frostbite-variant", name: "Frostbite", level: 5, tableRows: 0 },
  { key: "reset-spell", name: "Reset", level: 4, tableRows: 0 },
  { key: "snow-boulder", name: "Snow Boulder", level: 2, tableRows: 4 },
  { key: "time-vortex", name: "Time Vortex", level: 4, tableRows: 4 },
  { key: "transformation", name: "Uncontrollable Transformation", level: 7, tableRows: 20 },
  { key: "animate-construct", name: "Animate Construct", document: "dmag-e", level: 1, tableRows: 6, sourceTableRows: 0 },
  { key: "hypnagogia", name: "Hypnagogia", document: "warlock", level: 4, tableRows: 4 },
  { key: "pratfall", name: "Pratfall", document: "warlock", level: 1, tableRows: 0 },
  { key: "selfish-wish", name: "Selfish Wish", document: "kp", sourceFile: "v2/kobold-press/kp/Spell.json", level: 9, tableRows: 0 },
  { key: "butterfly-effect", name: "Butterfly Effect", document: "toh", level: 2, tableRows: 4 },
  { key: "stone-fetch", name: "Stone Fetch", document: "toh", level: 4, tableRows: 0 },
  { key: "pincer-spell", name: "Pincer", document: "toh", level: 6, tableRows: 0 },
  { key: "alter-weather", name: "Alter Weather", document: "spells-that-dont-suck", level: 6, tableRows: 17, sourceTableRows: 0 },
  { key: "blazing-blade", name: "Blazing Blade", document: "spells-that-dont-suck", level: 5, tableRows: 0 },
  { key: "minor-fiends", name: "Conjure Minor Fiends", document: "spells-that-dont-suck", level: 3, tableRows: 1 },
  { key: "corpse-puppets", name: "Corpse Puppets", document: "spells-that-dont-suck", level: 5, tableRows: 2 },
  { key: "reanimation", name: "Reanimation", document: "spells-that-dont-suck", level: 3, tableRows: 0 },
  { key: "benediction-angel", name: "Benediction", document: "deepm", slug: "deepm_benediction", sourceFile: "v1/dmag/Spell.json", russianTitle: "Благословение ангела", level: 0, tableRows: 0 },
  { key: "benediction-guidance", name: "Benediction", document: "spells-that-dont-suck", slug: "spells-that-dont-suck_benediction", sourceFile: "v2/somanyrobots/spells-that-dont-suck/Spell.json", russianTitle: "Благословенное напутствие", level: 0, tableRows: 0 },
  { key: "animal-spirit", name: "Summon Animal Spirit", document: "spells-that-dont-suck", level: 2, tableRows: 1 },
  { key: "golem-spirit", name: "Summon Golem", document: "spells-that-dont-suck", level: 4, tableRows: 1 },
  { key: "grave-spirit", name: "Summon Grave Spirit", document: "spells-that-dont-suck", level: 3, tableRows: 1 },
  { key: "mind-link", name: "Mind Link", document: "spells-that-dont-suck", level: 8, tableRows: 5 },
  { key: "phantasmal-nightmares", name: "Phantasmal Nightmares", document: "spells-that-dont-suck", level: 9, tableRows: 5 },
  { key: "prismatic-bolt", name: "Prismatic Bolt", document: "spells-that-dont-suck", level: 1, tableRows: 8 },
  { key: "scintillant-blast", name: "Scintillant Blast", document: "spells-that-dont-suck", level: 7, tableRows: 8 },
  { key: "sky-omen", name: "Sky Omen", document: "spells-that-dont-suck", level: 6, tableRows: 3, sourceTableRows: null },
  { key: "rejuvenation", name: "Rejuvenation", document: "spells-that-dont-suck", russianTitle: "Омоложение", level: 7, tableRows: 0 },
  { key: "a5e-aid", name: "Aid", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Подмога", level: 2, tableRows: 0 },
  { key: "a5e-hand", name: "Arcane Hand", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Магическая длань", level: 5, tableRows: 0 },
  { key: "a5e-banishment", name: "Banishment", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Изгнание", level: 4, tableRows: 0 },
  { key: "a5e-calculate", name: "Calculate", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Вычисление", level: 0, tableRows: 0 },
  { key: "a5e-darkness", name: "Darkness", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Тьма", level: 2, tableRows: 0 },
  { key: "a5e-enhance", name: "Enhance Ability", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Улучшение характеристики", level: 2, tableRows: 0 },
  { key: "a5e-earthquake", name: "Earthquake", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Землетрясение", level: 8, tableRows: 0 },
  { key: "a5e-friends", name: "Friends", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Дружба", level: 0, tableRows: 0 },
  { key: "a5e-familiar", name: "Find Familiar", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Поиск фамильяра", level: 1, tableRows: 0 },
  { key: "a5e-wards", name: "Guards and Wards", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Стражи", level: 6, tableRows: 0 },
  { key: "engine-hand", name: "Arcane Hand", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Магическая длань", level: 5, tableRows: 0, engine: true },
  { key: "engine-mending", name: "Mending", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Починка", level: 0, tableRows: 0, engine: true },
  { key: "engine-grip", name: "Mental Grip", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Ментальная хватка", level: 2, tableRows: 0, engine: true },
  { key: "incomplete-draining", name: "Draining Bolt", document: "spells-that-dont-suck", russianTitle: "Истощающий заряд", level: 0, tableRows: 0, incomplete: true },
  { key: "incomplete-teleport", name: "Teleport", document: "a5e-ag", sourceFile: "v2/en-publishing/a5e-ag/Spell.json", russianTitle: "Телепортация", level: 7, tableRows: 0, incomplete: true },
  { key: "incomplete-reanimation", name: "Reanimation, Greater", document: "spells-that-dont-suck", russianTitle: "Высшая реанимация", level: 3, tableRows: 0, incomplete: true },
].map(value => {
  const sourceFile = value.sourceFile ?? (value.document === "spells-that-dont-suck"
    ? "v2/somanyrobots/spells-that-dont-suck/Spell.json"
    : `v1/${value.document ?? "dmag"}/Spell.json`);
  const fields = catalogProse.filter(row => row.sources.some(source => source.name === value.name && source.file === sourceFile)).map(row => {
    if (!value.engine) return row;
    const converted = engineProse.find(field => field.field === row.field && field.sourceEnglishSha256 === row.englishSha256);
    return converted ?? row;
  });
  if (value.incomplete) fields.push(...incompleteProse.filter(row => row.sources.some(source => source.name === value.name && source.file === sourceFile)).map(row => ({ ...row, russian: `${row.russian}\n\n*${row.sourceNotice}*` })));
  assert.ok(fields.some(row => row.field === "desc"), `Browser fixture needs the exact reviewed definition: ${value.name}/${sourceFile}`);
  assert.equal(new Set(fields.map(row => row.field)).size, fields.length, "A browser fixture cannot combine same-named definitions from different books");
  return { ...value, sourceFile, fields };
});
const { groups } = await tourInventory();
const { values: args } = parseArgs({ options: { widths: { type: "string", default: "320,375,768,1440" }, "surfaces-only": { type: "boolean", default: false } } });
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-localization-surfaces-"));
const output = path.join(folder, "built");
console.log(`Localization browser artifacts: ${folder}`);
await build({ configFile: false, root: tree, publicDir: false, logLevel: "warn", resolve: { alias: { "@": path.join(tree, "src") } }, define: { "process.env.NODE_ENV": '"production"', "process.env": '{"NODE_ENV":"production"}' }, build: { outDir: output, emptyOutDir: true, minify: false, lib: { entry: path.join(tree, "scripts/fixtures/localization-surfaces.tsx"), formats: ["es"], fileName: () => "fixture.js", cssFileName: "fixture" } } });
fs.writeFileSync(path.join(output, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for (const entry of fs.readdirSync(path.join(tree, "public"))) if (!fs.existsSync(path.join(output, entry))) fs.symlinkSync(path.join(tree, "public", entry), path.join(output, entry));
const server = await serveFolder(output, await freePort());
const browser = await launchBrowser({ app: false });
const errors = [];
let shots = 0;
let walked = 0;
const shopNames = ["Снаряжение Странника", "Снаряжение Странника и принадлежности для невероятно долгих путешествий по забытым землям", "Wanderer's Supplies and Equipment for Very Long Journeys", "Équipement du voyageur et provisions pour les longues expéditions"];
const shops = shopNames.map((name, index) => ({ id: `shop-${index}`, name, kind: "outfitter", size: "city", locationId: "place", keeperNpcId: "keeper", restockDays: 7, preparedStock: null, locationName: "Путь к Забытому гроту Элдор", keeperName: "Архивариус Долгого Пути и Хранитель Северных Врат", keeperPortrait: "", stock: index === 0 ? [{ itemName: "Прочный дорожный плащ хранителя Северных Врат", qty: 1, priceCp: 100, askingCp: 115, note: "Авторское снаряжение" }] : [], buys: index === 0, markup: 1, haggledBy: [], haggles: [], yourMarkup: 1.15, yourHaggle: null, yourPrices: null, haggleDc: 15, standsHere: true }));
const quests = ["dm", "arc"].flatMap(source => ["active", "done", "failed", "hidden"].map(status => ({ id: `${source}-${status}`, campaignId: "fixture", title: source === "dm" && status === "active" ? "Путь к Серебряному мосту" : `${source}: Авторское задание (${status})`, status, objectives: [{ id: "o1", text: "Найти Авторский Скипетр и My Own Relic у O'Rin", done: false }, { id: "o2", text: "Вернуть составной Серебряный ключ Анне-Марии", done: true }], source, sourceRef: source === "arc" ? "sa1" : "", visibility: "party", createdAt: "", updatedAt: "" })));
try {
  for (const width of args.widths.split(",").map(Number)) {
    const context = await browser.newContext({ viewport: { width, height: width <= 375 ? 568 : 900 }, reducedMotion: "reduce", hasTouch: width < 768 });
    const page = await context.newPage();
    let spellBookReads = 0;
    page.on("pageerror", error => errors.push(error.stack ?? String(error)));
    page.on("console", message => { if (message.type() === "error") errors.push(`${message.text()} ${message.location().url}`); });
    await page.route("**/api/**", route => {
      assert.equal(route.request().method(), "GET", "Fixtures never write game data");
      const url = route.request().url();
      if (url.includes("/api/rulebook/pages/acid-splash")) spellBookReads++;
      const label = "Midweek, Greening 1, year 1 (08:00), morning, spring";
      const catalogCase = catalogCases.find(value => url.includes(`/content/spells/${value.slug ?? `fixture-${value.key}`}`));
      const data = catalogCase ? { entry: { name: catalogCase.name, slug: catalogCase.slug ?? `fixture-${catalogCase.key}`, source: "open5e", documentSlug: catalogCase.document ?? "dmag", level: catalogCase.level, data: Object.fromEntries(catalogCase.fields.map(row => [row.field, row.english])) } }
        : url.includes("/content/spells/fixture-acid-splash") ? { entry: { name: "Acid Splash", slug: "fixture-acid-splash", source: "open5e", documentSlug: "wotc-srd", level: 0, school: "conjuration", concentration: false, ritual: false, data: { desc: sourceProse.english } } }
        : url.includes("/content/spells/homebrew%3Afixture") ? { entry: { name: "Fireball", slug: "homebrew:fixture", source: "homebrew", data: { desc: sourceProse.english } } }
        : url.includes("/content/spells/fixture-linked-spell") ? { entry: { name: "Call Shadow Mastiff", slug: "fixture-linked-spell", source: "open5e", documentSlug: "dmag", level: 3, school: "conjuration", concentration: true, ritual: false, data: { desc: linkedProse.english } } }
        : url.includes("/profile/tours") ? { userId: "fixture-user", tours: { "battle-hand-intro": { version: 1, how: "done", at: "2026-01-01T00:00:00Z" } } }
        : url.includes("/capabilities") ? { story: { configured: false, reachable: false }, images: { configured: false, reachable: false, backend: "off" }, utility: { configured: false }, tts: { configured: false, reachable: false }, stt: { configured: false }, voice: { enabled: false, mode: "off" }, features: {} }
        : url.includes("/shops") ? { shops, canPrep: true, places: [], keepers: [], here: { id: "place", name: "Путь к Забытому гроту Элдор" } }
        : url.includes("/timeline") ? { rows: [{ id: "now", kind: "now", title: "Now", when: label, detail: label, order: 1 }, { id: "event", kind: "event", title: "Авторское событие", when: label, detail: "Неизменённое описание события", order: 0 }] }
        : url.includes("/quests") ? { quests }
        : url.includes("/factions") ? { factions: [{ id: "fixture-faction", name: "Союз хранителей Северных Врат и забытого караванного пути", blurb: "Объединение странников и защитников торговых маршрутов.", attitude: "friendly", tags: [], portraitPath: "", standing: 0, members: [], power: 2 }] }
        : url.includes("/dm/clock") ? { clock: defaultClock(), presets: CALENDAR_PRESETS.map(({ id, name }) => ({ id, name })) }
        : url.includes("/calendar/events") ? { events: [{ id: "calendar-event", title: "Авторское событие", body: "Описание", when: label, visibility: "party", repeat: "monthly", fired: false }] }
        : {};
      return route.fulfill({ json: data });
    });
    await page.goto(server.base);
    await page.waitForSelector('html[data-fixture-ready="true"]');
    let reset = 0;
    let config;
    const configure = async (surface, locale, tour = 0, extra = {}) => {
      config = { surface, locale, tour, reset: ++reset, ...extra };
      await page.evaluate(detail => window.dispatchEvent(new CustomEvent("localization-fixture", { detail })), config);
      await page.waitForSelector(`[data-fixture-locale="${locale}"]`);
    };
    const shot = async name => { await page.screenshot({ path: path.join(folder, `${width}-${name}.png`), fullPage: true }); shots++; };
    for (const locale of ["ru", "en", "fr"]) {
      const word = (key, vars) => translate(locale, key, vars);
      // Every step, including those absent from a particular real campaign.
      for (const [index, group] of (args["surfaces-only"] ? [] : groups).entries()) {
        await configure("tour", locale, index);
        const card = page.locator('[data-guided-tour][role="dialog"]');
        for (const [stepIndex, step] of group.steps.entries()) {
          await page.waitForFunction(id => document.querySelector('[data-guided-tour][role="dialog"]')?.getAttribute("data-tour-step") === id, step.id);
          const title = locale === "fr" && step.titleFr ? step.titleFr : word(step.title, { context: "tour.title" });
          const body = locale === "fr" && step.bodyFr ? step.bodyFr : word(step.body);
          assert.equal((await card.locator("h3").textContent()).trim(), title);
          assert.equal((await card.locator(":scope > p").textContent()).trim(), body);
          assert.ok((await card.textContent()).includes(word("{n} of {total}", { n: stepIndex + 1, total: group.steps.length })));
          await page.waitForFunction(() => { const r = document.querySelector('[data-guided-tour][role="dialog"]')?.getBoundingClientRect(); return r && r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; });
          const overflow = await card.evaluate(node => node.scrollWidth > node.clientWidth + 1);
          assert.equal(overflow, false, `${width}/${locale}/${group.id}/${step.id}: no horizontal overflow`);
          if (stepIndex === 0 && index === 3 && locale === "ru") await shot("workshop-tour-ru");
          const last = stepIndex === group.steps.length - 1;
          await card.getByRole("button", { name: last ? word("Done", { context: "tour.done" }) : word("Next"), exact: true }).click();
          walked++;
        }
        await page.waitForSelector('[data-fixture-close="done"]');
      }
      await configure("market", locale, 0, { panelWidth: width === 1440 ? 320 : undefined });
      await page.waitForSelector("[data-shop-heading]");
      for (const heading of await page.locator("[data-shop-heading]").all()) {
        const metrics = await heading.evaluate(node => { const r = node.getBoundingClientRect(); const text = node.querySelector("p").getBoundingClientRect(); const controls = node.parentElement.querySelector("[data-shop-controls]").getBoundingClientRect(); return { width: text.width, rowTop: r.top, rowBottom: r.bottom, controlTop: controls.top, right: controls.right, viewport: innerWidth }; });
        assert.ok(metrics.width >= 170, `Readable shop text at ${width}/${locale}: ${JSON.stringify(metrics)}`);
        assert.ok(metrics.right <= metrics.viewport + 1, "Controls stay inside the screen");
        if (width <= 375) assert.ok(metrics.controlTop >= metrics.rowBottom - 1, "Controls wrap below the heading in narrow panes");
      }
      await shot(`market-${locale}`);
      assert.ok(await page.locator("main").evaluate(node => node.scrollWidth <= node.clientWidth + 1), "Shop stock and inventory names fit the panel");
      await configure("objects", locale);
      await page.getByText("Союз хранителей Северных Врат и забытого караванного пути", { exact: true }).waitFor();
      assert.ok(await page.locator("main").evaluate(node => node.scrollWidth <= node.clientWidth + 1), "NPC and faction cards fit the panel");
      if (locale === "ru") await shot("objects-ru");
      await configure("timeline", locale);
      await page.waitForSelector("article");
      const now = page.locator("article").filter({ hasText: word("Now") }).first();
      assert.equal((await now.textContent()).match(/08:00/g)?.length, 1, "Now displays its date once");
      if (locale === "ru") {
        const text = await page.locator("main").textContent();
        assert.doesNotMatch(text, /Midweek|Greening|year 1|The party|It is now|midday|spring/);
        assert.ok(text.includes("Путь к Забытому гроту Элдор"));
        await shot("timeline-travel-ru");
      }
      await configure("calendar", locale);
      await page.getByRole("spinbutton").first().waitFor();
      if (locale === "ru") {
        assert.equal(await page.getByRole("textbox", { name: "Название месяца 4", exact: true }).inputValue(), "Зеленение");
        await page.getByRole("button", { name: "Повторение", exact: true }).click();
        assert.ok((await page.getByRole("menu").textContent()).includes("Каждый месяц"));
        await page.keyboard.press("Escape");
        assert.doesNotMatch(await page.locator("main").textContent(), /Midweek|Greening|year 1|once|monthly|yearly/);
        assert.ok(await page.getByRole("button", { name: /^Уменьшить / }).count() > 0);
        await shot("calendar-ru");
      }
      await configure("rolls", locale);
      if (locale === "ru") assert.doesNotMatch(await page.locator("main").textContent(), /perception|success|failure|DC 12/);
      await configure("gameplay", locale);
      await page.locator("[data-gameplay-fixture]").waitFor();
      for (const name of ["Control Weather", "Hallow"]) {
        const level = name === "Control Weather" ? "VIII" : "V";
        await page.getByRole("group", { name: word("Spell level"), exact: true }).getByTitle(word("Level {level} spells", { level }), { exact: true }).click();
        const tile = page.locator(`li[data-spell="${name}"]`);
        const row = spellSupportReview.find(row => row.spell === name.toLowerCase());
        const expectedLabel = locale === "ru" ? row.kind === "partial" ? "частично вручную" : "решает мастер" : row.kind === "partial" ? "partly by hand" : "narrated";
        assert.ok((await tile.locator(".spell-tile-state").textContent()).includes(expectedLabel), "Both support kinds are localized on the actual spell tile");
        await tile.locator("button").last().click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        const expectedNote = locale === "ru" ? row.russian : row.english;
        await page.waitForFunction(text => document.querySelector('[role="dialog"]')?.textContent?.replace(/\s+/g, " ").includes(text), expectedNote.replace(/\s+/g, " "));
        assert.ok(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1), "Full support notes fit mobile and desktop");
        if (locale === "ru") await shot(`support-${row.kind}`);
        await dialog.getByRole("button", { name: locale === "ru" ? word("Close") : "Close", exact: true }).click();
        await dialog.waitFor({ state: "hidden" });
      }
      await page.getByRole("group", { name: word("Spell level"), exact: true }).getByTitle(word("Level {level} spells", { level: "I" }), { exact: true }).click();
      if (locale === "ru") {
        const text = await page.locator("main").textContent();
        assert.doesNotMatch(text, /Tides of Chaos|advantage on|Agonizing Mark|Absorb Elements|Session 2|It is now/);
        assert.match(text, /Приливы хаоса/);
        assert.match(text, /0\/1/);
        assert.match(text, /Атака/);
        for (const label of ["Регенерация", "Смертный ужас", "Святой нимб", "Кошачье проворство", "Прыжок", "Сопротивление заклинаниям", "Звёздный облик: Лучник"]) assert.ok(text.includes(label), `Canonical effect label: ${label}`);
        await shot("gameplay-ru");
      }
      assert.ok(await page.locator("main").evaluate(node => node.scrollWidth <= node.clientWidth + 1), "Gameplay cards fit the panel");
      await configure("levelup", locale);
      await page.getByRole("dialog").last().waitFor();
      if (locale === "ru") {
        const text = await page.getByRole("dialog").last().textContent();
        assert.doesNotMatch(text, /Sorcerer|Controlled Chaos|Wild Magic|Constitution/);
        await shot("levelup-ru");
      }
      await configure("quests", locale);
      await page.getByText("Путь к Серебряному мосту", { exact: true }).waitFor();
      assert.ok((await page.locator("main").textContent()).includes("Авторский Скипетр и My Own Relic у O'Rin"), "Author quest objects and names are never globally translated");
      assert.equal(await page.locator('[data-tour="quest-glance"]').count(), 1, "The active quest appears in the adventure glance");
      assert.ok(await page.locator('[data-tour="quest-glance"]').evaluate(node => node.scrollWidth <= node.clientWidth + 1), "Long compound quest names fit");
      await configure("hand", locale);
      await page.getByRole("note").waitFor();
      await configure("hide-controls", locale);
      const fold = page.locator(".hand-fold");
      await fold.waitFor();
      assert.equal(await fold.getAttribute("aria-expanded"), "true");
      assert.equal(await fold.locator(".hand-fold-word").textContent(), word("Hide", { context: "table.hand.hide.foldHide" }));
      assert.equal(await fold.getAttribute("aria-label"), word("Hide your hand"));
      assert.ok(await fold.evaluate(node => { const rect = node.getBoundingClientRect(); return rect.left >= 0 && rect.right <= innerWidth + 1 && node.scrollWidth <= node.clientWidth + 1; }), `${width}/${locale}: folding label fits`);
      await fold.click();
      assert.equal(await fold.getAttribute("aria-expanded"), "false");
      assert.equal(await fold.locator(".hand-fold-word").textContent(), word("Show hand"));
      const collapseFlag = await page.evaluate(() => localStorage.getItem("odm:hand-collapsed"));
      assert.ok(collapseFlag, "The existing collapse preference is still saved");
      // Remount and switch languages while folded: translation must not
      // reopen cards or alter the saved preference.
      await configure("hand", locale);
      await configure("hide-controls", locale === "ru" ? "en" : "ru");
      assert.equal(await fold.getAttribute("aria-expanded"), "false");
      assert.equal(await page.evaluate(() => localStorage.getItem("odm:hand-collapsed")), collapseFlag);
      await configure("hide-controls", locale);
      const visibility = page.locator("[data-token-visibility]");
      assert.equal(await visibility.textContent(), word("Hide", { context: "board.hud.hide" }));
      await visibility.click();
      assert.equal(await visibility.textContent(), word("Reveal", { context: "board.hud.reveal" }));
      await visibility.click();
      await fold.click();
      assert.equal(await fold.getAttribute("aria-expanded"), "true");
      if (locale === "ru") await shot("hide-controls-ru");
      await configure("spell-source", locale);
      await page.locator("[data-source-spell] button").click();
      const info = page.getByRole("dialog");
      // Dialog's existing display overlay translates ru only; keep the
      // older locales' Close control unchanged while checking these paths.
      const closeLabel = locale === "ru" ? word("Close") : "Close";
      const normalize = text => text.replace(/\s+/g, " ").trim();
      const expected = normalize(locale === "ru" ? sourceProse.russian : sourceProse.english);
      await page.waitForFunction(expectedText => document.querySelector('[role="dialog"]')?.textContent?.replace(/\s+/g, " ").includes(expectedText), expected);
      assert.equal(spellBookReads, 0, "A supplied spell definition must not be replaced by the like-named book page");
      assert.ok(await info.evaluate(node => node.scrollWidth <= node.clientWidth + 1), "Source-specific spell text fits");
      await info.getByRole("button", { name: closeLabel, exact: true }).click();
      await info.waitFor({ state: "hidden" });
      await page.locator("[data-homebrew-spell] button").click();
      await page.waitForFunction(expectedText => document.querySelector('[role="dialog"]')?.textContent?.replace(/\s+/g, " ").includes(expectedText), normalize(sourceProse.english));
      assert.equal(await info.getByRole("heading").textContent(), "Fireball", "An author's title remains unchanged even when it matches a built-in spell");
      await info.getByRole("button", { name: closeLabel, exact: true }).click();
      await info.waitFor({ state: "hidden" });
      await page.locator("[data-linked-spell] button").click();
      const referenceLink = info.locator('a[href="https://api.open5e.com/monsters/shadow-mastiff"]');
      await referenceLink.waitFor();
      assert.equal(await referenceLink.textContent(), locale === "ru" ? "теневого мастиффа" : "shadow mastiff");
      assert.ok(!(await info.textContent()).includes("https://api.open5e.com"), "The canonical reference URL is a link destination, not untranslated prose");
      assert.ok(await info.evaluate(node => node.scrollWidth <= node.clientWidth + 1), "Linked spell text fits on mobile");
      await info.getByRole("button", { name: closeLabel, exact: true }).click();
      await info.waitFor({ state: "hidden" });
      await page.locator("[data-source-metadata] button").click();
      assert.ok((await info.textContent()).includes("Save"), "Unknown metadata is not translated by the Save UI button entry");
      assert.ok(!(await info.textContent()).includes("Сохранить"));
      await info.getByRole("button", { name: closeLabel, exact: true }).click();
      await info.waitFor({ state: "hidden" });
      for (const entry of catalogCases) {
        if (entry.key === "reset-spell") {
          assert.equal(await page.locator("[data-reset-ui]").textContent(), word("Reset"));
          assert.ok((await page.locator("[data-reset-spell] button").getAttribute("aria-label")).includes(locale === "ru" ? "Сброс инициативы" : "Reset"));
        }
        await page.locator(`[data-${entry.key}] button`).click();
        for (const field of entry.fields) {
          // Inline emphasis and paragraph boundaries are DOM formatting;
          // keep every word, number and table cell in the comparison.
          const text = parseRulesBlocks(locale === "ru" ? field.russian : field.english).map(block => {
            if (block.kind === "table") return block.rows.filter(row => !/^\|[\s:|-]+\|\s*$/.test(row)).join("").replace(/\|/g, "");
            if (block.kind === "list") return block.items.join("");
            return block.text;
          }).join("").replace(/(?<![\w])_([^_\n]+)_(?![\w])/g, "$1").replace(/[*#\s]/g, "");
          try {
            await page.waitForFunction(expectedText => document.querySelector('[role="dialog"]')?.textContent?.replace(/[*#\s]/g, "").includes(expectedText), text);
          } catch (cause) {
            const key = `${width}-${locale}-${entry.key}-${field.field}`;
            fs.writeFileSync(path.join(folder, `${key}.json`), JSON.stringify({ expected: text, actual: await info.textContent() }, null, 2));
            throw new Error(`Complete dialog text missing: ${key}`, { cause });
          }
        }
        if (entry.tableRows && (locale === "ru" || entry.sourceTableRows !== null)) {
          const actualRows = await info.locator("table tbody tr").count();
          assert.equal(actualRows, locale === "ru" ? entry.tableRows : entry.sourceTableRows ?? entry.tableRows, "Every table keeps all outcomes, including an English table without a header");
        }
        if (entry.key === "reset-spell") assert.equal(await info.getByRole("heading").textContent(), locale === "ru" ? "Сброс инициативы" : "Reset");
        if (entry.key === "pincer-spell") assert.equal(await info.getByRole("heading").textContent(), locale === "ru" ? "Звуковые клещи" : "Pincer", "A typed spell title is independent of the pincer attack label");
        if (entry.russianTitle) assert.equal(await info.getByRole("heading").textContent(), locale === "ru" ? entry.russianTitle : entry.name, "Like-named spells retain their source-specific display titles");
        if (entry.key === "pratfall") assert.equal(await info.locator("li").count(), locale === "ru" ? 5 : 0, "Russian renders the five source paragraphs as a list; English and French keep their original formatting");
        for (const table of await info.locator('div[role="region"]:has(> table)').all()) {
          const scroll = await table.evaluate(node => {
            const maximum = node.scrollWidth - node.clientWidth;
            node.scrollLeft = maximum;
            const reached = node.scrollLeft;
            node.scrollLeft = 0;
            return { maximum, reached };
          });
          assert.ok(scroll.maximum <= 1 || scroll.reached >= scroll.maximum - 1, "Every long table row is reachable through its internal scroll area");
        }
        assert.ok(await info.evaluate(node => node.scrollWidth <= node.clientWidth + 1), "Complete Russian tables and source variants fit mobile dialogs");
        if (locale === "ru") await shot(entry.key);
        await info.getByRole("button", { name: closeLabel, exact: true }).click();
        await info.waitFor({ state: "hidden" });
      }
    }
    // Switch language in the middle: the current step and chosen value stay.
    await configure("tour", "en", 3);
    const card = page.locator('[data-guided-tour][role="dialog"]');
    await card.getByRole("button", { name: "Next", exact: true }).click();
    const stepId = await card.getAttribute("data-tour-step");
    for (const locale of ["ru", "fr", "en"]) {
      config = { ...config, locale };
      await page.evaluate(detail => window.dispatchEvent(new CustomEvent("localization-fixture", { detail })), config);
      await page.waitForSelector(`[data-fixture-locale="${locale}"]`);
      assert.equal(await card.getAttribute("data-tour-step"), stepId);
    }
    await card.getByRole("button", { name: "Back", exact: true }).click();
    await page.waitForFunction(id => document.querySelector('[data-guided-tour][role="dialog"]')?.getAttribute("data-tour-step") === id, groups[3].steps[0].id);
    await card.getByRole("button", { name: "Next", exact: true }).click();
    await page.waitForFunction(id => document.querySelector('[data-guided-tour][role="dialog"]')?.getAttribute("data-tour-step") === id, stepId);
    await configure("persona", "ru");
    for (const label of ["Черта характера", "Идеал", "Привязанность", "Слабость"]) assert.ok((await page.locator("main").textContent()).includes(label));
    const trait = page.getByRole("group", { name: "Черта характера", exact: true }).getByRole("button").first();
    await trait.click();
    await page.getByRole("option", { name: personaSuggestionLabel(GENERAL_PERSONA.trait[0], "ru"), exact: true }).click();
    assert.equal(JSON.parse(await page.locator("[data-persona-value]").textContent()).trait, GENERAL_PERSONA.trait[0], "Translated selection stores the English canonical value");
    await trait.click();
    await page.getByRole("option", { name: "Написать своё", exact: true }).click();
    await page.getByRole("textbox", { name: "Черта характера, своими словами", exact: true }).fill("My own words: Путь к Элдору");
    await shot("personality-ru");
    for (const locale of ["en", "fr", "ru"]) {
      config = { ...config, locale };
      await page.evaluate(detail => window.dispatchEvent(new CustomEvent("localization-fixture", { detail })), config);
      await page.waitForSelector(`[data-fixture-locale="${locale}"]`);
      assert.equal(JSON.parse(await page.locator("[data-persona-value]").textContent()).trait, "My own words: Путь к Элдору");
    }
    console.log(`${width}px: ru/en/fr ${args["surfaces-only"] ? "surfaces" : "tours and surfaces"} passed`);
    await context.close();
  }
  assert.deepEqual(errors, [], "No browser console/runtime errors");
  console.log(`${walked} tour-step renders across ru/en/fr and ${args.widths}px; market, chronology, travel, rolls, persona values and language switching pass. ${shots} screenshots.`);
} catch (error) {
  console.error(`Browser errors: ${errors.join(" | ")}`);
  throw error;
} finally {
  await browser.close();
  await server.stop();
}
