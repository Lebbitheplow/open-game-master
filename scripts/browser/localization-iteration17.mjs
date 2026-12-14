// Real UI components with synthetic values; never opens a game database.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {register} from 'node:module';
register('../lib/register-alias.mjs',import.meta.url);
const {build}=await import('vite');
const {freePort,launchBrowser,serveFolder}=await import('./lib.mjs');
const tree=fileURLToPath(new URL('../../',import.meta.url));
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-ru-iteration17-'));
const out=path.join(folder,'built');
console.log(`Iteration 17 browser artifacts: ${folder}`);
await build({configFile:false,root:tree,publicDir:false,logLevel:'error',resolve:{alias:{'@':path.join(tree,'src')}},define:{'process.env.NODE_ENV':'"production"','process.env':'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry:path.join(tree,'scripts/fixtures/localization-iteration17.tsx'),formats:['es'],fileName:()=>'fixture.js',cssFileName:'fixture'}}});
fs.writeFileSync(path.join(out,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const entry of fs.readdirSync(path.join(tree,'public')))if(!fs.existsSync(path.join(out,entry)))fs.symlinkSync(path.join(tree,'public',entry),path.join(out,entry));
const catalogs=Object.fromEntries(['ru','fr'].map(locale=>[locale,JSON.parse(fs.readFileSync(path.join(tree,`src/lib/i18n/${locale}.json`)))]));
const tr=(locale,key)=>catalogs[locale]?.messages[key]??key;
const server=await serveFolder(out,await freePort());const browser=await launchBrowser({app:false});
const errors=[];let renders=0,reset=0;let activePage;
const smoke=process.argv.includes('--smoke');
const surfaces=process.argv.includes('--sheet-only')?['sheet']:['cards','rules','math','abilities','spells','items','map','event','sheet'];
try{
 for(const width of smoke?[320]:[320,375,768,1440]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});const page=await context.newPage();page.setDefaultTimeout(15000);activePage=page;
  page.on('pageerror',error=>errors.push(String(error)));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  await page.route('**/api/**',route=>{
   assert.equal(route.request().method(),'GET','No writes from fixtures');
   const url=route.request().url();
   const data=url.includes('/content/items?')?{results:[{name:'Aberrant Agreement',slug:'aberrant-agreement',source:'open5e',rarity:'rare',data:{}},{name:'Absurdist Web',slug:'absurdist-web-a5e',source:'open5e',rarity:'rare',data:{}},{name:'My Handmade Item',slug:'custom',source:'homebrew',data:{}}]}:{results:[],entry:null};
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  await page.goto(server.base);await page.waitForFunction(()=>document.documentElement.dataset.fixtureReady==='true');
  for(const locale of smoke?['ru']:['ru','en','fr'])for(const light of smoke?[true]:[false,true]){
   for(const surface of surfaces){
    console.log(`Checking ${width}/${locale}/${light?'day':'night'}/${surface}`);
    await page.evaluate(config=>window.dispatchEvent(new CustomEvent('iteration17',{detail:config})),{locale,surface,light,reset:++reset});
    await page.waitForFunction(({locale,surface})=>document.documentElement.lang.startsWith(locale)&&document.querySelector(`main[data-surface="${surface}"]`),{locale,surface});
    const main=page.locator('main');const ru=locale==='ru';
    if(surface==='cards') {const text=await main.innerText();assert.doesNotMatch(text,ru?/HP|Very high|Medium HP/:/НЕВОЗМОЖНЫЙМАРКЕР/);assert.match(text,/d12/);assert.match(text,/d8/);}
    if(surface==='rules'){
     const text=await main.innerText();assert.doesNotMatch(text,/\{#[\w-]+\}/);
     if(ru){assert.doesNotMatch(text,/The Life domain|BONUS PROFICIENCY|Disciple of Life|The Cleric table|Cure Wounds/);assert.match(text,/Поборник жизни/i);}
     assert.ok(await page.locator('[data-rules] table tbody tr').count()>5,'Actual tables, not raw pipes');
     assert.equal(await page.locator('[data-rules] pre').count(),0);if(ru)assert.ok(await page.locator('#preparing-and-casting-spells').count(),'Original explicit anchor still available');
    }
    if(surface==='math'){
     const toggle=page.locator('[data-build-math] button[aria-expanded]');if(await toggle.isVisible())await toggle.click();
     const text=await main.innerText();if(ru){assert.doesNotMatch(text,/Cleric|Dragonborn|Wisdom|Charisma|Strength \+|Insight|Persuasion|30 ft/);assert.match(text,/Проницательность/i);}
     assert.ok(await page.locator('[data-row="ancestry-bonuses"]').isVisible());
     assert.deepEqual(await page.locator('[data-picks-so-far] tbody td, [data-picks-so-far] tbody th').evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.textContent)),[],"Long translated words fit inside their own cells");
    }
    if(surface==='abilities'&&ru){assert.doesNotMatch(await main.innerText(),/Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma/);}
    if(surface==='spells'&&ru){assert.doesNotMatch(await main.innerText(),/Swap|Agonizing Mark|Machine Speech|Machine's Load|Lightless Torch|an action/i);assert.match(await main.innerText(),/Мучительная метка/);}
    if(surface==='items'){
     const name=tr(locale,'Rarity');await page.getByRole('button',{name,exact:true}).click();const menu=page.getByRole('menu');await menu.waitFor();const text=await menu.innerText();if(ru)assert.doesNotMatch(text,/common|uncommon|rare|artifact|legendary/);await page.keyboard.press('Escape');
     const slot=tr(locale,'Worn on');await page.getByRole('button',{name:slot,exact:true}).click();await menu.waitFor();if(ru)assert.doesNotMatch(await menu.innerText(),/Shoulders|Head|Feet|Hands|Wrists|Neck|Waist|Finger|Eyes|Body/);await page.keyboard.press('Escape');
     const raw=JSON.parse(await page.locator('[data-item-value]').innerText());assert.equal(raw.wornOn,'cloak');assert.equal(raw.rarity,'common');assert.deepEqual(raw.tags,['durable','carried']);
     const search=page.getByRole('textbox',{name:tr(locale,'Search the content pack to start from')});await search.fill('Ab');await page.getByText(ru?'Соглашение с аберрацией':'Aberrant Agreement',{exact:true}).first().waitFor();assert.ok(await page.getByText(ru?'Абсурдная паутина':'Absurdist Web',{exact:true}).count());assert.ok(await page.getByText('My Handmade Item',{exact:true}).count());
     await page.getByRole('button',{name:tr(locale,'What is {label}?').replace('{label}',tr(locale,'Places on the body')),exact:true}).click();const dialog=page.getByRole('dialog');await dialog.waitFor();if(ru)assert.doesNotMatch(await dialog.innerText(),/Shoulders|Head \(|Feet \(|Body \(/);await page.keyboard.press('Escape');
    }
    if(surface==='map'){
     await page.getByRole('button',{name:tr(locale,'Kind of card'),exact:true}).click();const menu=page.getByRole('menu');await menu.waitFor();if(ru)assert.doesNotMatch(await menu.innerText(),/What happened before|Something happens|Somebody|Place|A fight/);
     const option=page.getByRole('menuitemradio').filter({hasText:tr(locale,'Something hidden')});await option.click();await page.getByRole('button',{name:tr(locale,'Save the card'),exact:true}).click();assert.equal(JSON.parse(await page.locator('[data-map-value]').innerText()).kind,'secret');await page.locator('[data-reopen]').click();assert.equal(await page.getByRole('button',{name:tr(locale,'Kind of card'),exact:true}).innerText(),tr(locale,'Something hidden'));assert.equal(JSON.parse(await page.locator('[data-map-value]').innerText()).title,'Авторское название My Place');
    }
    if(surface==='event'){if(ru)assert.doesNotMatch(await page.locator('[data-event]').innerText(),/\bgp\b|\bsp\b|\bcp\b/);assert.equal(await page.locator('[data-event-reason]').innerText(),'Loot from the crowd after the grand performance in the port');}
    if(surface==='sheet'){
     const dialog=page.getByRole('dialog');await dialog.waitFor();const text=await dialog.innerText();if(ru){assert.doesNotMatch(text,/\bSTR\b|\bDEX\b|\bCON\b|\bINT\b|\bWIS\b|\bCHA\b|\bGP\b|\bXP\b|\bLB\b/i);assert.match(text,/2927\sзм\s6\sсм\s8\sмм/i);assert.match(text,/2112/);assert.match(text,/14790.82\+/);}
     const help=dialog.locator(".sheet-block-aside button.cursor-help").first();assert.ok(await help.count(),"Saving-throw help remains available");await help.scrollIntoViewIfNeeded();await help.click();await page.locator('[role="dialog"]').last().waitFor();assert.equal(await page.locator('[role="dialog"]').count(),2);await page.locator('[role="dialog"]').last().locator("button[aria-label]").first().click();await page.waitForFunction(()=>document.querySelectorAll('[role="dialog"]').length===1);
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${surface} ${width} ${locale} page fits`);
    const over=await page.evaluate(()=>[...document.querySelectorAll('[role="dialog"], [data-build-math]')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>({width:n.clientWidth,scroll:n.scrollWidth,text:n.textContent.slice(0,120)})));assert.deepEqual(over,[],`${surface}: no squeezed panel overflow`);
    await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-${surface}.png`),fullPage:true});renders++;
   }
   console.log(`${width}px ${locale} ${light?'day':'night'}: ${surfaces.length} surfaces pass`);
  }
  await context.close();
 }
 assert.deepEqual(errors,[],'No browser console/runtime errors');console.log(`${renders} screen renders and screenshots; ${smoke?"smoke: ru/light/320":"ru/en/fr, day/night, 320/375/768/1440"}; display and stored values verified.`);
}catch(error){console.error('Browser errors:',errors);if(activePage){await activePage.screenshot({path:path.join(folder,'failure.png'),fullPage:true});console.error(await activePage.evaluate(()=>[...document.querySelectorAll('*')].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>({tag:n.tagName,cl:n.className,width:n.clientWidth,scroll:n.scrollWidth,text:n.textContent?.slice(0,70)})).slice(0,16)));}throw error;}finally{await browser.close();await server.stop();}
