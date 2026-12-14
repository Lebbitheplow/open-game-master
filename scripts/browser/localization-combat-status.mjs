// Real GM hit-point correction; synthetic API only, no campaign database.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { freePort, launchBrowser, serveFolder } from "./lib.mjs";
const root=path.resolve(import.meta.dirname,"../.."),folder=fs.mkdtempSync(path.join(os.tmpdir(),"ogm-combat-status-"));
const out=path.join(folder,"built"),entry=path.join(folder,"entry.mjs");
const catalogs=Object.fromEntries(["ru","fr"].map(locale=>[locale,JSON.parse(fs.readFileSync(path.join(root,`src/lib/i18n/${locale}.json`)))]));
const authoredName="Captain_Willow · Искра Лесная";
fs.writeFileSync(entry,`
import React from 'react';import {createRoot} from 'react-dom/client';
import '@/app/globals.css';import '@/lib/i18n/ru-catalog';import '@/lib/i18n/fr-catalog';
import {LocaleProvider,useT,writeLocaleChoice} from '@/lib/locale';import {writeThemeChoice,applyTheme} from '@/lib/theme-mode';
import {DmEnemyHpCard} from '@/app/campaigns/[campaignId]/DmEnemyHpCard';
const h=React.createElement,encounter={enemies:[{id:'synthetic-enemy',name:${JSON.stringify(authoredName)},status:'alive',currentHp:12,maxHp:30}]};
localStorage.setItem('odm.locale','ru');
function Screen(){const t=useT();return h('main',{'data-locale':t.locale,style:{padding:12,maxWidth:960,margin:'auto'}},h(DmEnemyHpCard,{campaignId:'synthetic-campaign',encounter}))}
window.switchTest=(locale,light)=>{writeThemeChoice(light?'light':'dark');applyTheme();writeLocaleChoice(locale)};
createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:'ru'},h(Screen)));
`);
console.log(`Combat status artifacts: ${folder}`);
await build({configFile:false,root,publicDir:false,logLevel:"error",resolve:{alias:{"@":path.join(root,"src")},dedupe:["react","react-dom"]},define:{"process.env.NODE_ENV":'"production"',"process.env":'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry,formats:["es"],fileName:()=>"fixture.js",cssFileName:"fixture"}}});
fs.writeFileSync(path.join(out,"index.html"),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const name of fs.readdirSync(path.join(root,"public")))if(!fs.existsSync(path.join(out,name)))fs.symlinkSync(path.join(root,"public",name),path.join(out,name));
const server=await serveFolder(out,await freePort()),browser=await launchBrowser({app:false}),errors=[],calls=[],checks=[];
let responseWoke=true;
try{
 const context=await browser.newContext({reducedMotion:"reduce",viewport:{width:320,height:900}}),page=await context.newPage();
 page.on("pageerror",error=>errors.push(String(error)));page.on("console",message=>{if(message.type()==="error")errors.push(message.text())});
 await page.route("**/api/**",route=>{
  const request=route.request(),pathname=new URL(request.url()).pathname;
  if(pathname!=="/api/campaigns/synthetic-campaign/dm/enemy-hp"||request.method()!=="POST"){errors.push(`Unexpected API ${pathname}`);return route.fulfill({status:400,body:'{}'})}
  calls.push(request.postDataJSON());return route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({name:authoredName,hp:"17/30",woke:responseWoke})});
 });
 await page.goto(server.base);await page.locator('main[data-locale="ru"]').waitFor();
 assert.equal(await page.locator('button.kit-select').textContent(),"Выберите врага");
 await page.locator('button.kit-select').click();await page.getByRole('menuitemradio',{name:new RegExp('Captain_Willow')}).click();
 await page.getByRole('spinbutton').fill('17');
 for(const woke of [true,false]){
  responseWoke=woke;const beforeCalls=calls.length;
  const ruKey=woke?'{name} now has {hp} hit points and wakes.':'{name} now has {hp} hit points.';
  const ruExpected=catalogs.ru.messages[ruKey].replaceAll('{name}',authoredName).replaceAll('{hp}','17/30');
  await page.locator('section button:has(svg.lucide-save)').click();
  await page.waitForFunction(text=>document.querySelector('[role="status"]')?.textContent===text,ruExpected);
  assert.equal(calls.length,beforeCalls+1);assert.deepEqual(calls.at(-1),{enemyId:'synthetic-enemy',currentHp:17});
  for(const width of [320,375,768,1440])for(const light of [false,true])for(const locale of ['ru','en','fr']){
   await page.setViewportSize({width,height:900});await page.evaluate(({locale,light})=>window.switchTest(locale,light),{locale,light});
   await page.locator(`main[data-locale="${locale}"]`).waitFor();
   await page.waitForFunction(light=>document.documentElement.dataset.theme===(light?'light':'dark')&&!document.documentElement.hasAttribute('data-theme-arrival'),light);
   const key=woke?'{name} now has {hp} hit points and wakes.':'{name} now has {hp} hit points.';
   const expected=(catalogs[locale]?.messages[key]??key).replaceAll('{name}',authoredName).replaceAll('{hp}','17/30');
   assert.equal(await page.getByRole('status').textContent(),expected);
   const labelKey='Hit points for {name}',label=(catalogs[locale]?.messages[labelKey]??labelKey).replaceAll('{name}',authoredName);
   assert.equal(await page.getByRole('spinbutton').getAttribute('aria-label'),label);
   assert.equal(calls.length,beforeCalls+1,'Switching language/brightness never repeats a correction');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   checks.push({width,light,locale,woke});
  }
  await page.evaluate(()=>window.switchTest('ru',true));await page.locator('main[data-locale="ru"]').waitFor();
  await page.getByRole('spinbutton').fill('17');
 }
 assert.deepEqual(errors,[]);await page.screenshot({path:path.join(folder,'1440-ru-day-final.png')});
 fs.writeFileSync(path.join(folder,'result.json'),JSON.stringify({checks,calls,errors},null,2));
 console.log(JSON.stringify({transitions:checks.length,corrections:calls.length,zeroReplayOnLocaleSwitch:true,authoredNameUnchanged:true,consoleErrors:errors.length,folder}));
}finally{await browser.close();await server.stop()}
