// All newly translated names through the actual catalog; no existing DB.
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';import {register} from 'node:module';
register('../lib/register-alias.mjs',import.meta.url);
const {build}=await import('vite');const {freePort,launchBrowser,serveFolder}=await import('./lib.mjs');
await import('../../src/lib/i18n/ru-catalog.ts');await import('../../src/lib/i18n/fr-catalog.ts');
const {contentName}=await import('../../src/lib/content/names.ts');
const tree=fileURLToPath(new URL('../../',import.meta.url));const review=JSON.parse(fs.readFileSync(path.join(tree,'docs/localization/item-names-566-review.json')));
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-ru-item-names-'));const output=path.join(folder,'built');console.log(`Item-name browser artifacts: ${folder}`);
await build({configFile:false,root:tree,publicDir:false,logLevel:'error',resolve:{alias:{'@':path.join(tree,'src')}},define:{'process.env.NODE_ENV':'"production"','process.env':'{"NODE_ENV":"production"}'},build:{outDir:output,emptyOutDir:true,minify:false,lib:{entry:path.join(tree,'scripts/fixtures/localization-item-names.tsx'),formats:['es'],fileName:()=>'fixture.js',cssFileName:'fixture'}}});
fs.writeFileSync(path.join(output,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const entry of fs.readdirSync(path.join(tree,'public')))if(!fs.existsSync(path.join(output,entry)))fs.symlinkSync(path.join(tree,'public',entry),path.join(output,entry));
const server=await serveFolder(output,await freePort());const browser=await launchBrowser({app:false});const context=await browser.newContext({viewport:{width:375,height:900},reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(15000);
const errors=[];page.on('pageerror',error=>errors.push(String(error)));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
let offered=[],checks=0,dialogs=0,screenshots=0;
const own={name:'Potion of Healing',slug:'homebrew:author-owned',source:'homebrew',rarity:'rare',data:{desc:'My own text is not translated.'}};
const offeredRow=row=>({name:row.english,slug:row.slug,source:'open5e',rarity:'rare',document:review.books[row.book].title,documentSlug:row.book,data:{}});
const label=(entry,locale)=>contentName('items',entry,locale);
const locale=async(language,light)=>{await page.evaluate(config=>window.dispatchEvent(new CustomEvent('item-name-locale',{detail:config})),{locale:language,light});await page.waitForFunction(language=>document.querySelector('main')?.dataset.itemNameLocale===language,language);};
const options=()=>page.locator('main ul li > button:first-child');
const search=()=>page.locator('main input[aria-label]').first();
const inspect=async(row,language)=>{
 const expected=label(row,language);await options().filter({hasText:expected}).first().click();
 const saved=JSON.parse(await page.locator('[data-picked-value]').textContent());assert.equal(saved.name,row.name);assert.equal(saved.slug,row.slug);assert.equal(saved.source,row.source);
 assert.equal(await page.locator('[data-picked-label]').textContent(),expected);
 await page.locator('[data-picked-item] > button').click();const dialog=page.getByRole('dialog');await dialog.waitFor();assert.equal(await dialog.getByRole('heading').textContent(),expected);assert.ok(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1),'Long title fits its dialog');
 await dialog.locator('button[aria-label]').first().click();await dialog.waitFor({state:'detached'});dialogs++;
};
try{
 await page.route('**/api/**',route=>{assert.equal(route.request().method(),'GET','No writes to game data');return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({results:offered})});});
 await page.goto(server.base);await page.waitForFunction(()=>document.documentElement.dataset.fixtureReady==='true');
 for(const language of ['ru','en','fr']){
  await locale(language,true);
  for(let index=0;index<review.entries.length;index+=12){
   const batch=review.entries.slice(index,index+12);offered=[...batch.map(offeredRow),own];
   await search().fill(`review-${language}-${index}`);await page.waitForFunction(expected=>document.querySelectorAll('main ul li').length===expected,offered.length);
   // A second batch has the same length: wait for the actual first label too.
   await options().first().filter({hasText:label(offered[0],language)}).waitFor();
   const actual=await options().evaluateAll(nodes=>nodes.map(node=>node.querySelector('span.truncate')?.textContent));assert.deepEqual(actual,offered.map(row=>label(row,language)));
   if(language==='ru')for(let i=0;i<batch.length;i++){assert.equal(actual[i],batch[i].russian);assert.doesNotMatch(actual[i],/[a-z]/i);}
   assert.equal(actual.at(-1),own.name,'Author title remains English even if it matches a system item');checks+=batch.length;
   await inspect(offered[0],language);
   if(index===0){offered=[own];await search().fill(`own-${language}`);await options().filter({hasText:own.name}).first().waitFor();await inspect(own,language);}
  }
  console.log(`${language}: ${review.entries.length} catalog labels and canonical picks passed`);
 }
 // The longest names also cross every layout, theme and locale combination.
 const longest=[...review.entries].sort((a,b)=>b.russian.length-a.russian.length).slice(0,10);
 for(const width of [320,375,768,1440])for(const language of ['ru','en','fr'])for(const light of [false,true]){
  await page.setViewportSize({width,height:900});await locale(language,light);offered=[...longest.map(offeredRow),own];
  await search().fill(`long-${width}-${language}-${light}`);await options().first().filter({hasText:label(offered[0],language)}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Catalog fits viewport');
  await inspect(offered[0],language);
  // Language changes must not rewrite the already selected canonical record.
  const saved=JSON.parse(await page.locator('[data-picked-value]').textContent());await locale('ru',light);assert.deepEqual(JSON.parse(await page.locator('[data-picked-value]').textContent()),saved);await locale(language,light);
  await page.screenshot({path:path.join(folder,`${width}-${language}-${light?'day':'night'}.png`),fullPage:true});screenshots++;
 }
 assert.deepEqual(errors,[],'No browser errors');console.log(`${checks} name renders, ${dialogs} selection/dialog checks, ${screenshots} layout screenshots; ru/en/fr and authored values pass.`);
}catch(error){console.error('Browser errors:',errors);await page.screenshot({path:path.join(folder,'failure.png'),fullPage:true});throw error;}finally{await browser.close();await server.stop();}
