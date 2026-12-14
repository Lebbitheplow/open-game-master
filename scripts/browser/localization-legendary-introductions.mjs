// Actual PrintedBlockView, source-qualified published paragraphs, no game DB/API.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { freePort, launchBrowser, serveFolder } from "./lib.mjs";
const root = path.resolve(import.meta.dirname, "../..");
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-legendary-intros-"));
const out = path.join(folder, "built"), entry = path.join(folder, "entry.mjs");
const review = JSON.parse(fs.readFileSync(path.join(root, "docs/localization/upgrades/v0.45.0/legendary-introductions-review.json")));
fs.writeFileSync(entry, `
import React from 'react';
import {createRoot} from 'react-dom/client';
import '@/app/globals.css';
import '@/lib/i18n/ru-catalog';
import '@/lib/i18n/fr-catalog';
import {LocaleProvider,useT,writeLocaleChoice} from '@/lib/locale';
import {writeThemeChoice,applyTheme} from '@/lib/theme-mode';
import {blankDraft} from '@/lib/bestiary/monster-draft';
import {PrintedBlockView} from '@/app/workshop/bestiary/PrintedBlockView';
localStorage.setItem('odm.locale','ru');
const h=React.createElement,rows=${JSON.stringify(review.entries.map(row => ({ name: row.name, document: row.sourceTitle, english: row.english })))};
function Screen(){const t=useT();return h('main',{'data-locale':t.locale,style:{padding:12,maxWidth:960,margin:'auto'}},...rows.map((row,index)=>{const draft=blankDraft();draft.stats.printed={source:{name:row.name,document:row.document},traits:[],actions:[],reactions:[],legendary:[{name:'Private action',desc:'Private authored rule',engine:'text'}],legendaryDesc:row.english};return h('article',{'data-intro':index,key:index,style:{marginBottom:12}},h(PrintedBlockView,{draft}))}))}
window.switchTest=(locale,light)=>{writeThemeChoice(light?'light':'dark');applyTheme();writeLocaleChoice(locale)};
createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:'ru'},h(Screen)));
`);
console.log(`Legendary introductions artifacts: ${folder}`);
await build({ configFile: false, root, publicDir: false, logLevel: "error", resolve: { alias: { "@": path.join(root, "src") }, dedupe: ["react", "react-dom"] }, define: { "process.env.NODE_ENV": '"production"', "process.env": '{"NODE_ENV":"production"}' }, build: { outDir: out, emptyOutDir: true, minify: false, lib: { entry, formats: ["es"], fileName: () => "fixture.js", cssFileName: "fixture" } } });
fs.writeFileSync(path.join(out, "index.html"), '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for (const name of fs.readdirSync(path.join(root, "public"))) if (!fs.existsSync(path.join(out, name))) fs.symlinkSync(path.join(root, "public", name), path.join(out, name));
const server = await serveFolder(out, await freePort()), browser = await launchBrowser({ app: false });
const errors = [], checks = [];
try {
 const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 320, height: 900 } });
 const page = await context.newPage();
 page.on("pageerror", error => errors.push(String(error)));
 page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
 await page.route("**/api/**", route => { errors.push(`Unexpected API ${route.request().url()}`); return route.fulfill({ status: 400, body: '{}' }); });
 await page.goto(server.base);
 await page.locator('main[data-locale="ru"]').waitFor();
 await page.locator('[data-testid="printed-block"] > button').evaluateAll(buttons => buttons.forEach(button => button.click()));
 await page.locator('[data-intro="156"] section > p').waitFor();
 for (const width of [320,375,768,1440]) for (const light of [false,true]) for (const locale of ["ru","en","fr"]) {
  await page.setViewportSize({ width, height: 900 });
  await page.evaluate(({locale,light})=>window.switchTest(locale,light),{locale,light});
  await page.locator(`main[data-locale="${locale}"]`).waitFor();
  await page.waitForFunction(light=>document.documentElement.dataset.theme===(light?'light':'dark') && !document.documentElement.hasAttribute('data-theme-arrival'),light);
  const shown = await page.locator('[data-intro]').evaluateAll(nodes=>nodes.map(node=>{const paragraph=node.querySelector('section > p');const r=paragraph.getBoundingClientRect();return {text:paragraph.textContent,left:r.left,right:r.right,width:r.width,scroll:paragraph.scrollWidth,client:paragraph.clientWidth,custom:node.querySelector('li').textContent}}));
  assert.equal(shown.length,157);
  shown.forEach((value,index)=>{
   assert.equal(value.text, locale==='ru'?review.entries[index].russian:review.entries[index].english,`${review.entries[index].slug}/${locale}/${width}`);
   assert.ok(value.width>=width*0.55 || value.width>=700,`Readable paragraph width ${value.width}`);
   assert.ok(value.left>=0 && value.right<=width+1 && value.scroll<=value.client+1,`No horizontal paragraph clipping ${review.entries[index].slug}`);
   assert.ok(value.custom.includes('Private action')&&value.custom.includes('Private authored rule'));
  });
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  checks.push({width,light,locale,paragraphs:shown.length});
  await page.screenshot({path:path.join(folder,`${width}-${light?'day':'night'}-${locale}.png`)});
 }
 assert.deepEqual(errors,[]);
 fs.writeFileSync(path.join(folder,'result.json'),JSON.stringify({checks,errors},null,2));
 console.log(JSON.stringify({paragraphs:157,renders:checks.length*157,transitions:checks.length,widths:[320,375,768,1440],locales:['ru','en','fr'],themes:2,consoleErrors:errors.length,folder}));
} finally { await browser.close(); await server.stop(); }
