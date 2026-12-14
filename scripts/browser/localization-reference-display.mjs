// Actual React readers and badges; a pinned public pack and intercepted API,
// never a game database or model service.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { launchBrowser, serveFolder, freePort } from "./lib.mjs";
const root = path.resolve(import.meta.dirname, "../..");
register(pathToFileURL(`${root}/scripts/lib/register-alias.mjs`), import.meta.url);
await import(pathToFileURL(`${root}/src/lib/i18n/ru-catalog.ts`));
const { getEntryDetail } = await import(pathToFileURL(`${root}/src/lib/content/index.ts`));
const { needsNote } = await import(pathToFileURL(`${root}/src/lib/content/levelup-logic.ts`));
const review = JSON.parse(fs.readFileSync(`${root}/docs/localization/upgrades/v0.44.1/reference-display-review.json`));
assert.ok(process.env.OGM_UPGRADE_PUBLIC_FIXTURE && process.env.CONTENT_DB_PATH);
assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE));
assert.equal(createHash("sha256").update(fs.readFileSync(process.env.CONTENT_DB_PATH)).digest("hex"), review.publicPackSha256);
const entries = {
  "monsters/abominablebeauty-tob1-2023": getEntryDetail("monsters", "abominablebeauty-tob1-2023"),
  "feats/battle-caster": getEntryDetail("feats", "battle-caster"),
};
assert.equal(entries["monsters/abominablebeauty-tob1-2023"].data.desc, "False");
assert.ok(entries["feats/battle-caster"].needs.includes("expertise dice"));
const original = JSON.stringify(entries);
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-reference-display-"));
const out = path.join(folder, "built"), fixture = path.join(folder, "entry.mjs");
fs.writeFileSync(fixture, `
import React from 'react';
import {createRoot} from 'react-dom/client';
import '@/app/globals.css';
import '@/lib/i18n/ru-catalog';
import '@/lib/i18n/fr-catalog';
import {LocaleProvider,useT,writeLocaleChoice} from '@/lib/locale';
import {InfoBody} from '@/components/ui/InfoDialog';
import {ResultBadges} from '@/app/reference/ResultBadges';
import {needsDisplayNote} from '@/lib/i18n/needs-display-logic';
const h=React.createElement, needs=${JSON.stringify(review.canonicalNeeds)};
const locale=new URLSearchParams(location.search).get('locale')||'ru';
localStorage.setItem('odm.locale',locale);
function Screen(){const t=useT();return h('main',{'data-locale':t.locale,style:{padding:12,maxWidth:900,margin:'auto'}},
 h('nav',{style:{display:'flex',gap:12}},...['ru','en','fr'].map(code=>h('button',{'data-switch':code,key:code,onClick:()=>writeLocaleChoice(code)},code))),
 h('section',{'data-case':'description'},h(InfoBody,{reference:{kind:'monsters',slug:'abominablebeauty-tob1-2023',name:'Abominable Beauty'}})),
 h('section',{'data-case':'source-warning'},h(InfoBody,{reference:{kind:'feats',slug:'battle-caster',name:'Battle Caster'}})),
 h('section',{'data-case':'warning'},h(InfoBody,{text:needsDisplayNote(needs,t.locale)})),
 h('section',{'data-case':'badges'},
  ...['abjuration','conjuration','divination','enchantment','evocation','illusion','necromancy','transmutation'].map((school,i)=>h('div',{key:school,style:{display:'flex',marginTop:8}},h(ResultBadges,{category:'spells',row:{source:'open5e',documentSlug:'a5e',data:{},level:i,school,ritual:true,concentration:true,needs:i===0?needs:[]}}))),
  ...['common','uncommon','rare','very rare','legendary','artifact'].map((rarity,i)=>h('div',{key:rarity,style:{display:'flex',marginTop:8}},h(ResultBadges,{category:'items',row:{source:'open5e',documentSlug:'vom',data:{},kind:['weapon','armor','gear','magic_item'][i%4],rarity,cost:'15 gp'}}))),
  ...['aberration','beast','celestial','construct','dragon','elemental','fey','fiend','giant','humanoid','monstrosity','ooze','plant','undead'].map(type=>h('div',{key:type,style:{display:'flex',marginTop:8}},h(ResultBadges,{category:'monsters',row:{source:'open5e',documentSlug:'tob-2023',data:{type,challenge_rating:'1/4'}}})))
 ),
 h('section',{'data-case':'author'},h(InfoBody,{text:'My private False description.',preserveText:true}))
)}
createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:locale},h(Screen)));
`);
await build({ configFile: false, root, publicDir: false, logLevel: "error",
  resolve: { alias: { "@": path.join(root, "src") }, dedupe: ["react", "react-dom"] },
  define: { "process.env.NODE_ENV": '"production"', "process.env": '{"NODE_ENV":"production"}' },
  build: { outDir: out, emptyOutDir: true, minify: false, lib: { entry: fixture, formats: ["es"], fileName: () => "fixture.js", cssFileName: "fixture" } },
});
fs.writeFileSync(path.join(out, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for (const name of fs.readdirSync(path.join(root, "public"))) if (!fs.existsSync(path.join(out, name))) fs.symlinkSync(path.join(root, "public", name), path.join(out, name));
const server = await serveFolder(out, await freePort());
const browser = await launchBrowser({ app: false });
const errors = [], cases = [];
try {
  const page = await browser.newPage();
  page.on("pageerror", error => errors.push(String(error)));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.route("**/api/**", async route => {
    const key = new URL(route.request().url()).pathname.replace(/^\/api\/content\//, "");
    assert.ok(entries[key], `Unexpected API path ${key}`);
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ entry: entries[key] }) });
  });
  for (const width of [320, 375, 768, 1440]) for (const theme of ["light", "dark"]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${server.base}?locale=ru`);
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    for (const locale of ["ru", "en", "fr", "ru"]) {
      await page.locator(`[data-switch="${locale}"]`).click();
      await page.locator(`main[data-locale="${locale}"]`).waitFor();
      const description = page.locator('[data-case="description"]');
      await description.getByText(locale === "ru" ? "В источнике нет описания." : "False", { exact: true }).waitFor();
      const warning = page.locator('[data-case="source-warning"]');
      await warning.getByText(locale === "ru" ? /Кости экспертности/ : /Level Up Advanced 5e/).first().waitFor();
      const allWarning = await page.locator('[data-case="warning"]').innerText();
      if (locale === "ru") {
        const feat = await warning.innerText();
        assert.match(feat, /кость экспертности 1d6/);
        assert.match(feat, /видимым компонентом/);
        assert.doesNotMatch(feat.replaceAll("Level Up Advanced 5e", "").replace(/\b\d*d\d+\b/gi, ""), /[a-z]{3,}/i, "The entire published feat reader, including prerequisites and every benefit, is Russian");
        assert.doesNotMatch(allWarning.replaceAll("Level Up Advanced 5e", "").replaceAll("Deep Magic", ""), /[a-z]{3,}/i);
        const badges = await page.locator('[data-case="badges"]').innerText();
        for (const expected of ["заговор", "уровень 2", "Прорицание", "концентрация", "ритуал", "15 зм", "Аберрация", "Великан", "Душевное истощение"]) assert.ok(badges.includes(expected), `${expected}: ${badges}`);
        assert.doesNotMatch(badges.replaceAll("a5e", "").replaceAll("vom", "").replaceAll("tob-2023", ""), /[a-z]{3,}/i);
      } else assert.equal(allWarning, needsNote(review.canonicalNeeds));
      assert.equal(await page.locator('[data-case="author"]').innerText(), "My private False description.");
      const overflow = await page.evaluate(() => ({ page: document.documentElement.scrollWidth > innerWidth + 1,
        badges: [...document.querySelectorAll('.ref-badge')].filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.textContent) }));
      assert.deepEqual(overflow, { page: false, badges: [] }, `${locale}/${width}/${theme}: complete words wrap within badges`);
      cases.push({ locale, width, theme });
      if (locale !== "ru" || cases.length % 4 === 1) await page.screenshot({ path: path.join(folder, `${width}-${theme}-${locale}.png`), fullPage: true });
    }
  }
  assert.equal(JSON.stringify(entries), original);
  assert.deepEqual(errors, []);
  const result = { folder, cases: cases.length, viewports: [320, 375, 768, 1440], locales: ["ru", "en", "fr"], errors, canonicalSourceUnchanged: true };
  fs.writeFileSync(path.join(folder, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
} finally {
  await browser.close();
  await server.stop();
}
