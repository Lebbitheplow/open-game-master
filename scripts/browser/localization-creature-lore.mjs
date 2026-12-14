// Actual InfoBody loaders and the full SRD page, with a pinned public pack.
// Every request is intercepted; no game database, provider or real campaign.
import assert from "node:assert/strict";import fs from "node:fs";import os from "node:os";import path from "node:path";
import {createHash,randomBytes} from "node:crypto";import {register} from "node:module";import {pathToFileURL} from "node:url";
import {build} from "vite";import {launchBrowser,serveFolder,freePort} from "./lib.mjs";
// Future content loaders may consult author data; keep that database disposable too.
const databaseScratch=fs.mkdtempSync(path.join(os.tmpdir(),"ogm-lore-browser-db-"));
process.env.ODM_ENV_FILE=path.join(databaseScratch,"absent.env");process.env.SQLITE_DB_PATH=path.join(databaseScratch,"game.sqlite");process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString("hex");let closeDatabase=()=>{};process.once("exit",()=>{closeDatabase();fs.rmSync(databaseScratch,{recursive:true,force:true})});
const root=path.resolve(import.meta.dirname,"../..");register(pathToFileURL(root+'/scripts/lib/register-alias.mjs'),import.meta.url);
await import(pathToFileURL(root+'/src/lib/i18n/ru-catalog.ts'));await import(pathToFileURL(root+'/src/lib/i18n/fr-catalog.ts'));
const {getEntryDetail}=await import(pathToFileURL(root+'/src/lib/content/index.ts'));
closeDatabase=(await import(pathToFileURL(root+'/src/lib/db/core.ts'))).closeDatabaseForRestore;
const {describeContentEntry}=await import(pathToFileURL(root+'/src/lib/help/index.ts'));
const {parseRulesBlocks,stripMarkdown}=await import(pathToFileURL(root+'/src/lib/help/rules-text.ts'));
const {needsDisplayNote}=await import(pathToFileURL(root+'/src/lib/i18n/needs-display-logic.ts'));
const {translate}=await import(pathToFileURL(root+'/src/lib/i18n/translate.ts'));
const {rulebookPage}=await import(pathToFileURL(root+'/src/lib/rulebook/book.ts'));
const baseReview=JSON.parse(fs.readFileSync(root+'/docs/localization/upgrades/v0.45.0/creature-lore-review.json'));
const recoveredReview=JSON.parse(fs.readFileSync(root+'/docs/localization/upgrades/v0.45.0/recovered-source-lore-review.json'));
assert.equal(recoveredReview.publicPackSha256,baseReview.publicPackSha256);
const expandedReview=JSON.parse(fs.readFileSync(root+'/docs/localization/upgrades/v0.45.0/creature-lore-expansion-review.json'));
assert.equal(expandedReview.publicPackSha256,baseReview.publicPackSha256);
const truncatedReview=JSON.parse(fs.readFileSync(root+'/docs/localization/upgrades/v0.45.0/truncated-creature-lore-review.json'));
assert.equal(truncatedReview.publicPackSha256,baseReview.publicPackSha256);
const carrionReview=JSON.parse(fs.readFileSync(root+'/docs/localization/upgrades/v0.45.0/carrion-beetle-lore-recovery-review.json'));
assert.equal(carrionReview.publicPackSha256,baseReview.publicPackSha256);
const review={...baseReview,entries:[...baseReview.entries,...recoveredReview.entries,...expandedReview.entries,...truncatedReview.entries,...carrionReview.entries]};
assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE));
assert.equal(createHash('sha256').update(fs.readFileSync(process.env.CONTENT_DB_PATH)).digest('hex'),review.publicPackSha256);
const entries=Object.fromEntries(review.entries.map(row=>['monsters/'+row.slug,getEntryDetail('monsters',row.slug)]));
entries['monsters/authored-bull']={...entries['monsters/bull'],slug:'authored-bull',name:'Captain_Willow · Искра Лесная',source:'homebrew',needs:[],bestEffort:false};
const original=JSON.stringify(entries),folder=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-creature-lore-')),out=path.join(folder,'built'),entry=path.join(folder,'entry.mjs');
fs.writeFileSync(entry,`
import React from 'react';import {createRoot} from 'react-dom/client';import '@/app/globals.css';
import '@/lib/i18n/ru-catalog';import '@/lib/i18n/fr-catalog';
import {LocaleProvider,useT,writeLocaleChoice} from '@/lib/locale';import {applyTheme,writeThemeChoice} from '@/lib/theme-mode';
import {InfoBody} from '@/components/ui/InfoDialog';
const h=React.createElement,rows=${JSON.stringify(Object.values(entries).map(e=>({slug:e.slug,name:e.name})))};
localStorage.setItem('odm.locale','ru');
function Screen(){const t=useT();return h('main',{'data-locale':t.locale,style:{padding:12,maxWidth:960,margin:'auto'}},...rows.map(row=>h('section',{'data-lore':row.slug,key:row.slug,style:{marginBottom:16}},h(InfoBody,{reference:{kind:'monsters',slug:row.slug,name:row.name}}))))}
window.switchTest=(locale,light)=>{writeThemeChoice(light?'light':'dark');applyTheme();writeLocaleChoice(locale)};
createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:'ru'},h(Screen)));
`);
console.log(`Creature lore artifacts: ${folder}`);
await build({configFile:false,root,publicDir:false,logLevel:'error',resolve:{alias:{'@':path.join(root,'src')},dedupe:['react','react-dom']},define:{'process.env.NODE_ENV':'"production"','process.env':'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry,formats:['es'],fileName:()=> 'fixture.js',cssFileName:'fixture'}}});
fs.writeFileSync(path.join(out,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const name of fs.readdirSync(path.join(root,'public')))if(!fs.existsSync(path.join(out,name)))fs.symlinkSync(path.join(root,'public',name),path.join(out,name));
const server=await serveFolder(out,await freePort()),browser=await launchBrowser({app:false}),errors=[],checks=[],requests=[];
const warning="Best effort: the app read this entry's rules from its text, and nobody has checked that reading yet. If it plays differently from what the text says, the text and the GM win, and a workshop copy can fix it for your table.";
// Foreign rendering retains unmatched source punctuation. stripMarkdown
// deliberately drops such punctuation, so it is only the Russian baseline.
const foreignPlain = text => text.replace(/\*\*([^*]+)\*\*/g,'$1').replace(/\*([^*]+)\*/g,'$1').replace(/(?<!\w)_([^_\n]+)_(?!\w)/g,'$1').replace(/\s+/g,' ').trim();
function expectedFor(locale){return Object.fromEntries(Object.values(entries).map(e=>{
 let text=describeContentEntry(e.data);
 if(locale==='ru'&&e.source!=='homebrew')text=e.slug==='blink-dog'?rulebookPage('blink-dog','ru').page.md:review.entries.find(row=>row.slug===e.slug).russian;
 const notes=[needsDisplayNote(e.needs??[],locale),e.bestEffort?translate(locale,warning):null].filter(Boolean);if(text&&notes.length)text=notes.join('\n\n')+'\n\n'+text;
 if(!text)text=translate(locale,"No description available. The content pack may not be installed, or this entry was added by hand.");
 return[e.slug,parseRulesBlocks(text).filter(block=>block.kind==='paragraph'||block.kind==='heading').map(block=>locale==='ru'?stripMarkdown(block.text):foreignPlain(block.text))];
}));}
try{
 const page=await browser.newPage({reducedMotion:'reduce'});page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await page.route('**/api/**',route=>{
  const request=route.request(),pathname=new URL(request.url()).pathname;requests.push({method:request.method(),path:pathname});
  if(request.method()!=='GET'){errors.push('Unexpected mutation');return route.fulfill({status:400,body:'{}'})}
  if(pathname.startsWith('/api/rulebook/pages/')){const id=pathname.slice('/api/rulebook/pages/'.length);assert.equal(id,'blink-dog');return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(rulebookPage(id,request.headers()['x-odm-locale']??'en'))})}
  if(pathname==='/api/content/monsters'){const query=new URL(request.url()).searchParams.get('q');return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({results:Object.values(entries).filter(entry=>entry.name.toLowerCase()===query)})})}
  const key=pathname.replace(/^\/api\/content\//,'');assert.ok(entries[key],`Unexpected source API ${key}`);return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({entry:entries[key]})});
 });
 await page.goto(server.base);
 for(const width of [320,375,768,1440])for(const light of [false,true])for(const locale of ['ru','en','fr','ru']){
  await page.setViewportSize({width,height:900});await page.evaluate(({locale,light})=>window.switchTest(locale,light),{locale,light});
  await page.locator(`main[data-locale="${locale}"]`).waitFor();await page.waitForFunction(light=>document.documentElement.dataset.theme===(light?'light':'dark')&&!document.documentElement.hasAttribute('data-theme-arrival'),light);
  const expected=expectedFor(locale);
  try {
   await page.waitForFunction(expected=>Object.entries(expected).every(([slug,texts])=>JSON.stringify([...document.querySelectorAll(`[data-lore="${slug}"] p`)].map(node=>node.textContent.replace(/\s+/g,' ').trim()))===JSON.stringify(texts)),expected);
  } catch(error) {
   const actual=await page.locator('[data-lore]').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.dataset.lore,[...node.querySelectorAll('p')].map(p=>p.textContent.replace(/\s+/g,' ').trim())])));
   const differences=Object.entries(expected).filter(([slug,paras])=>JSON.stringify(paras)!==JSON.stringify(actual[slug])).map(([slug,paras])=>({slug,expected:paras,actual:actual[slug]}));
   fs.writeFileSync(path.join(folder,'differences.json'),JSON.stringify({width,light,locale,differences,errors,requests},null,2));
   await page.screenshot({path:path.join(folder,'failure.png')});
   console.log(JSON.stringify({locale,width,differenceFile:path.join(folder,'differences.json'),slugs:differences.map(x=>x.slug)}));
   throw error;
  }
  const actual=await page.locator('[data-lore]').evaluateAll(nodes=>Object.fromEntries(nodes.map(node=>[node.dataset.lore,[...node.querySelectorAll('p')].map(p=>p.textContent.replace(/\s+/g,' ').trim())])));
  assert.deepEqual(actual,expected,'Every source paragraph stays complete and in order');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(locale==='ru'){
   const dog=await page.locator('[data-lore="blink-dog"]').innerText();assert.match(dog,/Класс [Дд]оспеха|КД/);assert.match(dog,/Хиты|ХИТЫ|хиты/);
   assert.ok(requests.some(r=>r.path==='/api/rulebook/pages/blink-dog'),'Full SRD rules page kept before source lore fallback');
  }
  checks.push({width,light,locale,readers:Object.keys(actual).length});
  if(locale==='ru')await page.screenshot({path:path.join(folder,`${width}-${light?'day':'night'}-ru.png`)});
 }
 assert.equal(JSON.stringify(entries),original);assert.deepEqual(errors,[]);
 fs.writeFileSync(path.join(folder,'result.json'),JSON.stringify({checks,errors,requests},null,2));
 console.log(JSON.stringify({transitions:checks.length,fullReaderRenders:checks.length*Object.keys(entries).length,publishedDefinitions:review.entries.length,recoveredDescriptions:recoveredReview.entries.length,authoredCopyUntouched:true,srdCompletePagePreserved:true,consoleErrors:errors.length,folder}));
}finally{await browser.close();await server.stop()}
