// Actual release components, synthetic API and device preferences only.
// No game database, provider, external agent or production server is used.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { freePort, launchBrowser, serveFolder } from "./lib.mjs";

const root = path.resolve(import.meta.dirname, "../..");
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-v0450-ru-ui-"));
const out = path.join(folder, "built"), entry = path.join(folder, "entry.mjs");
const review = JSON.parse(fs.readFileSync(path.join(root, "docs/localization/upgrades/v0.45.0/ui-review.json")));
const contextNames = review.entries.filter(row => row.context === "appearance.theme");
const catalogs = Object.fromEntries(["ru", "fr", "es", "de", "zh"].map(locale => [locale, JSON.parse(fs.readFileSync(path.join(root, `src/lib/i18n/${locale}.json`)))]));
const themeLabel = (locale, row) => {
  if (locale === "ru") return row.russian;
  const context = review.entries.find(entry => entry.english === row.english && entry.context?.startsWith("appearance.theme."))?.context;
  return catalogs[locale]?.contexts[row.english]?.[context] ?? catalogs[locale]?.messages[row.english] ?? row.english;
};
fs.writeFileSync(entry, `
import React from 'react';
import {createRoot} from 'react-dom/client';
import '@/app/globals.css';
import '@/lib/i18n/ru-catalog';
import '@/lib/i18n/fr-catalog';
import '@/lib/i18n/es-catalog';
import '@/lib/i18n/de-catalog';
import '@/lib/i18n/zh-catalog';
import {LocaleProvider,useT,writeLocaleChoice} from '@/lib/locale';
import {writeThemeChoice,applyTheme} from '@/lib/theme-mode';
import {AppearancePicker} from '@/components/AppearancePicker';
import {DiceLookEditor} from '@/components/DiceLookEditor';
import {StarOnGitHub} from '@/components/StarOnGitHub';
import {WATCH_LINES,says,watchLineWords} from '@/lib/dm/watch-line';
const h=React.createElement,vars={who:'Hero_Name: First',target:'Captain_Willow',targets:'Captain_Willow, Имя Two',source:'My authored source',spell:'My authored spell',leaving:'Name With Apostrophe',count:21};
localStorage.setItem('odm.locale','ru');
function Screen(){const t=useT();return h('main',{'data-locale':t.locale,style:{padding:12,maxWidth:1000,margin:'auto'}},
 h('nav',{style:{display:'flex',flexWrap:'wrap',gap:10}},...['ru','en','fr','es','de','zh'].map(code=>h('button',{'data-switch':code,key:code,onClick:()=>writeLocaleChoice(code)},code))),
 h('section',{'data-case':'appearance'},h(AppearancePicker)),
 h('section',{'data-case':'dice'},h(DiceLookEditor)),
 h('section',{'data-case':'star'},h(StarOnGitHub)),
 h('section',{'data-case':'watch'},...Object.entries(WATCH_LINES).map(([id,text])=>{const said=says(text,vars);return h('p',{'data-watch':id,key:id},watchLineWords(said.say,said.line,t))})),
 h('div',{'data-case':'author'},'My private feature_name, Captain_Willow, 21 gp')
)}
window.testMode=light=>{writeThemeChoice(light?'light':'dark');applyTheme()};
createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:'ru'},h(Screen)));
`);
console.log(`v0.45.0 UI browser artifacts: ${folder}`);
await build({ configFile: false, root, publicDir: false, logLevel: "error",
  resolve: { alias: { "@": path.join(root, "src") }, dedupe: ["react", "react-dom"] },
  define: { "process.env.NODE_ENV": '"production"', "process.env": '{"NODE_ENV":"production"}' },
  build: { outDir: out, emptyOutDir: true, minify: false, lib: { entry, formats: ["es"], fileName: () => "fixture.js", cssFileName: "fixture" } },
});
fs.writeFileSync(path.join(out, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for (const name of fs.readdirSync(path.join(root, "public"))) if (!fs.existsSync(path.join(out, name))) fs.symlinkSync(path.join(root, "public", name), path.join(out, name));
const server = await serveFolder(out, await freePort());
const browser = await launchBrowser({ app: false });
const errors = [], cases = [];
let profile = { settings: {} };
try {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 320, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(String(error)));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.route("**/api/**", route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname === "/api/profile") {
      if (route.request().method() === "PATCH") profile = route.request().postDataJSON();
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(profile) });
    }
    if (pathname !== "/api/capabilities") {
      errors.push(`Unexpected intercepted API: ${pathname}`);
      return route.fulfill({ status: 400, contentType: "application/json", body: '{}' });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ features: { appearanceThemes: true }, story: { configured: false }, images: { configured: false }, tts: { configured: false } }) });
  });
  await page.goto(server.base);
  await page.locator('main[data-locale="ru"]').waitFor();
  for (const width of [320, 375, 768, 1440]) for (const light of [true, false]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(value => window.testMode(value), light);
    await page.waitForFunction(value => document.documentElement.dataset.theme === (value ? "light" : "dark") && !document.documentElement.hasAttribute("data-theme-arrival"), light);
    for (const locale of ["ru", "en", "fr", "es", "de", "zh", "ru"]) {
      await page.locator(`[data-switch="${locale}"]`).click();
      await page.locator(`main[data-locale="${locale}"]`).waitFor();
      const appearance = page.locator('[data-case="appearance"]');
      for (const row of contextNames) await appearance.getByText(themeLabel(locale, row), { exact: true }).first().waitFor();
      if (locale === "ru") {
        const titles = await appearance.locator('.appearance-option-title').allTextContents();
        assert.equal(titles.length, 19, "Every shipped theme is shown");
        for (const title of titles) assert.match(title, /[А-Яа-яЁё]/, "All earlier and new theme names are Russian");
        const watch = await page.locator('[data-case="watch"]').innerText();
        assert.doesNotMatch(watch, /is about to|is casting|turn is ending/);
        assert.equal(await page.locator('[data-watch]').count(), 20);
        for (const name of ["Hero_Name: First", "Captain_Willow", "My authored source", "My authored spell"]) assert.ok(watch.includes(name));
        await page.locator('[data-case="star"]').getByText("Поставить звезду на GitHub", { exact: true }).waitFor();
        await page.locator('[data-case="dice"]').getByText("Для читаемости эти цифры всё равно будут обведены контуром.", { exact: true }).waitFor();
        const switcher = page.getByRole("switch", { name: "Обвести цифры контуром", exact: true });
        await switcher.click();
        await page.getByLabel("Цвет контура", { exact: true }).fill("#ffe0a0");
        await page.getByText("Цвет контура слишком близок к цвету цифр, поэтому на кубиках он не отображается.", { exact: true }).waitFor();
        await switcher.click();
      }
      assert.equal(await page.locator('[data-case="author"]').innerText(), "My private feature_name, Captain_Willow, 21 gp");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${locale}/${width}: no horizontal page overflow`);
      const clipped = await appearance.locator('.appearance-option-title,.appearance-option-description').evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.textContent));
      assert.deepEqual(clipped, [], `${locale}/${width}: full theme names and descriptions fit`);
      if (locale === "ru") await page.screenshot({ path: path.join(folder, `${width}-${light ? "day" : "night"}-${cases.length}.png`), fullPage: true });
      cases.push({ width, light, locale });
    }
  }
  assert.deepEqual(errors, []);
  const result = { folder, cases: cases.length, viewports: [320, 375, 768, 1440], locales: ["ru", "en", "fr", "es", "de", "zh"], watchTemplates: 20, newThemes: 4, errors, databaseUsed: false, liveProvidersUsed: false };
  fs.writeFileSync(path.join(folder, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
  await server.stop();
}
