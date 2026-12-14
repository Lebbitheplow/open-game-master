// Fresh English browser, then real lazy chunks: no static locale imports in
// the generated entry, no live database and no external model requests.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {register} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {build} from 'vite';
import {freePort,launchBrowser,serveFolder} from './lib.mjs';
const root=path.resolve(import.meta.dirname,'../..');
register(pathToFileURL(root+'/scripts/lib/register-alias.mjs'),import.meta.url);
const read=file=>JSON.parse(fs.readFileSync(root+'/'+file));
const repairs=read('src/lib/i18n/printed-source-repairs-ru.json');
const lore=read('docs/localization/upgrades/v0.45.0/creature-lore-review.json');
assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE));
assert.equal(createHash('sha256').update(fs.readFileSync(process.env.CONTENT_DB_PATH)).digest('hex'),lore.publicPackSha256);
const {getEntryDetail}=await import(pathToFileURL(root+'/src/lib/content/index.ts'));
const {stripMarkdown}=await import(pathToFileURL(root+'/src/lib/help/rules-text.ts'));
// Bull has published lore and no full SRD page that supersedes it.
const bull=lore.entries.find(row=>row.slug==='bull'),entry=getEntryDetail('monsters',bull.slug);
const blocks=repairs.map(repair=>{
 const block={source:{name:repair.sourceName,document:repair.sourceDocument},traits:[],actions:[],bonus:[],reactions:[],legendary:[]};
 block[repair.section].push(...structuredClone(repair.fragments));
 for(const requirement of repair.requires??[])block[requirement.section].push(structuredClone(requirement.fragment));
 return block;
});
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-lazy-russian-')),out=path.join(folder,'built'),fixture=path.join(folder,'entry.mjs');
fs.writeFileSync(fixture,`
import React from 'react';import {createRoot} from 'react-dom/client';import '@/app/globals.css';
import {LocaleProvider,useT,writeLocaleChoice} from '@/lib/locale';
import {loadCatalog} from '@/lib/i18n/catalog-loader';import {ruTables} from '@/lib/i18n/ru-tables';
import {applyTheme,writeThemeChoice} from '@/lib/theme-mode';
import {PrintedBlockView} from '@/app/workshop/bestiary/PrintedBlockView';
import {blankDraft} from '@/lib/bestiary/monster-draft';
import {InfoBody} from '@/components/ui/InfoDialog';
const h=React.createElement,blocks=${JSON.stringify(blocks)},original=JSON.stringify(blocks);
localStorage.setItem('odm.locale','en');
window.catalogState=()=>({installed:!!ruTables(),repairs:ruTables()?.printedSourceRepairs?.length??0,lore:Object.keys(ruTables()?.creatureDescriptions??{}).length,canonicalUnchanged:JSON.stringify(blocks)===original});
window.switchCatalog=async(locale,light)=>{await loadCatalog(locale);writeThemeChoice(light?'light':'dark');applyTheme();writeLocaleChoice(locale)};
function Screen(){const t=useT();return h('main',{'data-locale':t.locale,style:{padding:12,maxWidth:960,margin:'auto'}},h('section',{'data-lore':true},h(InfoBody,{reference:{kind:'monsters',slug:'bull',name:'Bull'}})),...blocks.map((block,i)=>h('section',{'data-repair':i,key:i,style:{marginBottom:16}},h(PrintedBlockView,{draft:{...blankDraft(),stats:{...blankDraft().stats,printed:block}}}))));}
createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:'en'},h(Screen)));
`);
console.log('Lazy Russian browser artifacts: '+folder);
await build({configFile:false,root,publicDir:false,logLevel:'error',resolve:{alias:{'@':root+'/src'},dedupe:['react','react-dom']},define:{'process.env.NODE_ENV':'"production"','process.env':'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry:fixture,formats:['es'],fileName:()=> 'fixture.js',cssFileName:'fixture'}}});
fs.writeFileSync(out+'/index.html','<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const name of fs.readdirSync(root+'/public'))if(!fs.existsSync(out+'/'+name))fs.symlinkSync(root+'/public/'+name,out+'/'+name);
const server=await serveFolder(out,await freePort()),browser=await launchBrowser({app:false}),errors=[],checks=[];
try{
 for(const width of [320,375,768,1440]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'}),page=await context.newPage();
  page.on('pageerror',error=>errors.push(String(error)));page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
  await page.route('**/api/**',route=>{
   assert.equal(route.request().method(),'GET');assert.equal(new URL(route.request().url()).pathname,'/api/content/monsters/bull');
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({entry})});
  });
  await page.goto(server.base);await page.locator('main[data-locale="en"]').waitFor();
  assert.equal((await page.evaluate(()=>window.catalogState())).installed,false,'English startup must not install a Russian catalog');
  for(const light of [false,true])for(const locale of ['ru','en','fr','ru']){
   await page.evaluate(({locale,light})=>window.switchCatalog(locale,light),{locale,light});
   await page.locator(`main[data-locale="${locale}"]`).waitFor();
   await page.waitForFunction(light=>document.documentElement.dataset.theme===(light?'light':'dark')&&!document.documentElement.hasAttribute('data-theme-arrival'),light);
   const state=await page.evaluate(()=>window.catalogState());assert.deepEqual(state,{installed:true,repairs:repairs.length,lore:lore.entries.length,canonicalUnchanged:true});
   for(const [index,repair]of repairs.entries()){
    const section=page.locator(`[data-repair="${index}"]`),toggle=section.locator('button[aria-expanded]').first();
    if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
    const text=(await section.innerText()).replace(/\s+/g,' ');
    if(locale==='ru'){
     const prose=repair.translation.desc.split('\n').filter(line=>!/^\s*\|?[\s:|-]+\|\s*$/.test(line)).join('\n');
     const expected=stripMarkdown(prose);
     if(!text.includes(expected))fs.writeFileSync(folder+'/difference.json',JSON.stringify({id:repair.id,width,light,locale,text,expected,errors},null,2));
     assert.ok(text.includes(expected),repair.id+' complete Russian text');
    }else for(const row of repair.fragments)assert.ok(text.includes(stripMarkdown(row.desc)),repair.id+' source text retained');
   }
   const expected=stripMarkdown(locale==='ru'?bull.russian:bull.english).replace(/\s+/g,' ');
   await page.waitForFunction(expected=>document.querySelector('[data-lore]')?.textContent.replace(/\s+/g,' ').includes(expected),expected);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   checks.push({width,light,locale,repairs:repairs.length,lore:1});
   if(locale==='ru'&&light)await page.screenshot({path:folder+'/'+width+'-ru-light.png'});
  }
  await context.close();
 }
 assert.deepEqual(errors,[]);
 fs.writeFileSync(folder+'/result.json',JSON.stringify({checks,errors},null,2));
 console.log(JSON.stringify({languageTransitions:checks.length,sourceRepairRenders:checks.length*repairs.length,loreRenders:checks.length,englishStartsWithoutRussianTables:true,consoleErrors:errors.length,folder}));
}finally{await browser.close();await server.stop()}
