// Real InfoBody React readers, actual public source DTOs and intercepted local
// APIs. No game database, inference service or authored campaign is opened.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire, register } from "node:module";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { launchBrowser, serveFolder, freePort } from "./lib.mjs";
const root = path.resolve(import.meta.dirname, "../..");
register(pathToFileURL(`${root}/scripts/lib/register-alias.mjs`), import.meta.url);
await import(pathToFileURL(`${root}/src/lib/i18n/ru-catalog.ts`));
const { getEntryDetail } = await import(pathToFileURL(`${root}/src/lib/content/index.ts`));
const { describeContentEntry } = await import(pathToFileURL(`${root}/src/lib/help/index.ts`));
const { structuredPublishedDescription } = await import(pathToFileURL(`${root}/src/lib/i18n/published-structured-display-logic.ts`));
const { srdDisplayPageId, srdDisplayPageMatchesKind } = await import(pathToFileURL(`${root}/src/lib/rulebook/display-logic.ts`));
const { rulebookPage } = await import(pathToFileURL(`${root}/src/lib/rulebook/book.ts`));
const { parseRulesBlocks } = await import(pathToFileURL(`${root}/src/lib/help/rules-text.ts`));
const { displayRulesText } = await import(pathToFileURL(`${root}/src/lib/i18n/rules-display-logic.ts`));
const { textKey } = await import(pathToFileURL(`${root}/src/lib/language/text-logic.ts`));
const read = file => JSON.parse(fs.readFileSync(path.join(root, file)));
const review = read("docs/localization/upgrades/v0.44.1/feat-benefits-review.json");
assert.ok(process.env.OGM_UPGRADE_PUBLIC_FIXTURE && process.env.CONTENT_DB_PATH);
assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE));
assert.equal(createHash("sha256").update(fs.readFileSync(process.env.CONTENT_DB_PATH)).digest("hex"), review.publicPackSha256);
const require = createRequire(import.meta.url);
const db = new (require("better-sqlite3-multiple-ciphers"))(process.env.CONTENT_DB_PATH, { readonly: true, fileMustExist: true });
const itemOnly = process.argv.includes("--items-only");
const itemReview = itemOnly ? read("docs/localization/upgrades/v0.44.1/structured-item-readers-review.json") : null;
const itemSlugs = new Set(itemReview?.entries.map(row => row.slug));
const entries = {}, cases = [], seen = new Set();
for (const kind of itemOnly ? ["items"] : ["feats", "backgrounds"]) for (const { slug } of db.prepare(`SELECT slug FROM ${kind}`).all()) {
  const entry = getEntryDetail(kind, slug);
  if (!entry || seen.has(`${kind}/${entry.slug}`) || (itemOnly && !itemSlugs.has(entry.slug))) continue;
  const key = `${kind}/${entry.slug}`;
  seen.add(key);
  entries[key] = entry;
  cases.push({ kind, slug: entry.slug, name: entry.name, key });
}
db.close();
if (itemOnly) assert.equal(cases.length, itemReview.entries.length);
else {
  assert.equal(cases.filter(row => row.kind === "feats").length, 146);
  assert.equal(cases.filter(row => row.kind === "backgrounds").length, 52);
}
const original = JSON.stringify(entries);
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-structured-readers-"));
console.log(`Structured reader browser artifacts: ${folder}`);
const fixture = path.join(folder, "entry.mjs"), out = path.join(folder, "built");
fs.writeFileSync(fixture, `
import React from 'react'; import {createRoot} from 'react-dom/client';
import '@/app/globals.css'; import '@/lib/i18n/ru-catalog'; import '@/lib/i18n/fr-catalog';
import {LocaleProvider,useT,writeLocaleChoice} from '@/lib/locale'; import {InfoBody} from '@/components/ui/InfoDialog';
const h=React.createElement, refs=${JSON.stringify(cases)};
localStorage.setItem('odm.locale','ru');
function Screen(){const t=useT(),[index,setIndex]=React.useState(0);React.useEffect(()=>{window.choosePublishedReader=setIndex;},[]);
 const row=refs[index];return h('main',{'data-locale':t.locale,'data-reader':row.key,style:{padding:12,maxWidth:900,margin:'auto'}},
 h('nav',{style:{display:'flex',gap:12}},...['ru','en','fr'].map(code=>h('button',{'data-switch':code,key:code,onClick:()=>writeLocaleChoice(code)},code))),
 h('h1',null,row.slug),h('section',{'data-body':true,key:row.key+':'+t.locale},h(InfoBody,{reference:{kind:row.kind,slug:row.slug,name:row.name}})));}
createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:'ru'},h(Screen)));
`);
await build({ configFile: false, root, publicDir: false, logLevel: "error",
  resolve: { alias: { "@": path.join(root, "src") }, dedupe: ["react", "react-dom"] },
  define: { "process.env.NODE_ENV": '"production"', "process.env": '{"NODE_ENV":"production"}' },
  build: { outDir: out, emptyOutDir: true, minify: false, lib: { entry: fixture, formats: ["es"], fileName: () => "fixture.js", cssFileName: "fixture" } },
});
fs.writeFileSync(path.join(out, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for (const name of fs.readdirSync(path.join(root, "public"))) if (!fs.existsSync(path.join(out, name))) fs.symlinkSync(path.join(root, "public", name), path.join(out, name));
const inline = text => text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`\s]/g, "").toLocaleLowerCase();
const tableCells = block => block.rows.map(row => row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, "|")))
  .filter(row => !row.every(cell => /^:?-{2,}:?$/.test(cell)));
const plain = text => parseRulesBlocks(text).map(block => block.kind === "table" ? tableCells(block).flat().map(inline).join("")
  : block.kind === "list" ? block.items.map(inline).join("") : block.kind === "paragraph" && block.text.trim() === "---" ? "" : inline(block.text)).join("");
const server = await serveFolder(out, await freePort());
const browser = await launchBrowser({ app: process.argv.includes("--app") });
const errors = [], checked = [];
try {
  const page = await browser.newPage();
  page.on("pageerror", error => errors.push(String(error)));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url()), request = route.request();
    const book = url.pathname.match(/^\/api\/rulebook\/pages\/(.+)$/);
    if (book) {
      const found = rulebookPage(book[1], request.headers()["x-odm-locale"] ?? "en");
      // Return the same missing-page JSON without a browser console 404.
      await route.fulfill({ status: 200, json: found ?? { error: "No such page in the rulebook." } });
      return;
    }
    const key = url.pathname.replace(/^\/api\/content\//, "");
    if (entries[key]) { await route.fulfill({ status: 200, json: { entry: entries[key] } }); return; }
    const hit = cases.find(row => row.kind === key && textKey(row.name) === textKey(url.searchParams.get("q") ?? ""));
    assert.ok(hit, `Unexpected content lookup ${url}`);
    await route.fulfill({ status: 200, json: { results: [entries[hit.key]] } });
  });
  for (const width of [320, 375, 768, 1440]) for (const theme of ["light", "dark"]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(server.base);
    await page.waitForFunction(() => typeof window.choosePublishedReader === "function");
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), theme);
    for (const locale of ["ru", "en", "fr"]) {
      await page.locator(`[data-switch="${locale}"]`).click();
      await page.locator(`main[data-locale="${locale}"]`).waitFor();
      for (const [index, row] of cases.entries()) {
        const entry = entries[row.key];
        const id = locale === "ru" ? srdDisplayPageId(entry) : null;
        const pageFromBook = id ? rulebookPage(id, locale)?.page : null;
        const source = (srdDisplayPageMatchesKind(pageFromBook, row.kind) ? pageFromBook.md : null)
          ?? (locale === "ru" ? structuredPublishedDescription(row.kind, entry, locale) : describeContentEntry(entry.data));
        const expected = source ? displayRulesText(locale, source) : null;
        await page.evaluate(value => window.choosePublishedReader(value), index);
        await page.locator(`main[data-reader="${row.key}"]`).waitFor();
        if (expected) {
          try {
            await page.waitForFunction(expected => {
              const text = document.querySelector('[data-body]')?.innerText ?? '';
              return text.replace(/[*_`\s]/g,'').toLocaleLowerCase().includes(expected);
            }, plain(expected));
          } catch (error) {
            const failure = { ...row, locale, width, theme, expected, actual: await page.locator('[data-body]').innerText(), errors };
            fs.writeFileSync(path.join(folder, "failure.json"), `${JSON.stringify(failure, null, 2)}\n`);
            await page.screenshot({ path: path.join(folder, "failure.png"), fullPage: true });
            throw new Error(`${row.key}/${locale}/${width}/${theme}: full rendered field mismatch; ${folder}/failure.json`, { cause: error });
          }
        } else {
          assert.equal(row.slug, "tenacious", "Only the explicitly reviewed absent canonical reader is accepted");
          await page.locator('[data-body]').getByText(locale === "fr" ? /Aucune description/ : /No description available/).waitFor();
        }
        const text = await page.locator('[data-body]').innerText();
        const expectedTables = expected ? parseRulesBlocks(expected).filter(block => block.kind === "table") : [];
        const tables = page.locator('[data-body] table');
        assert.equal(await tables.count(), expectedTables.length, `${row.key}: every source table is rendered`);
        for (const [position, table] of expectedTables.entries()) {
          const actualCells = await tables.nth(position).locator('tr').evaluateAll(rows => rows.map(row => [...row.cells].map(cell => cell.innerText)));
          assert.deepEqual(actualCells.map(row => row.map(inline)), tableCells(table).map(row => row.map(inline)), `${row.key}: every table row and cell remains intact`);
        }
        if (locale === "ru") assert.doesNotMatch(text.replaceAll("Level Up Advanced 5e", "").replaceAll("Deep Magic", "").replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, `${row.key}: entire rendered reader`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${row.key}/${locale}/${width}/${theme}: page fits`);
        checked.push({ key: row.key, locale, width, theme, sourceHasReader: Boolean(expected) });
        if (itemOnly || ["battle-caster", "tenacious", "criminal", "servant"].includes(row.slug)) await page.screenshot({ path: path.join(folder, `${row.kind}-${row.slug}-${locale}-${width}-${theme}.png`), fullPage: true });
      }
    }
    console.log(`Passed ${width}/${theme}: ${cases.length} complete definitions × 3 locales`);
  }
  assert.equal(checked.length, cases.length * 24);
  assert.equal(JSON.stringify(entries), original);
  assert.deepEqual(errors, []);
  const result = { folder, definitions: cases.length, feats: itemOnly ? 0 : 146, backgrounds: itemOnly ? 0 : 52, items: itemOnly ? cases.length : 0, renders: checked.length, checked, errors, canonicalSourceUnchanged: true };
  fs.writeFileSync(path.join(folder, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({ folder, renders: checked.length, errors }));
} finally { await browser.close(); await server.stop(); }
