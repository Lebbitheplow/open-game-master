// Actual result components, local static server, deterministic dice in memory.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {register} from 'node:module';
register('../lib/register-alias.mjs',import.meta.url);
await import('../../src/lib/i18n/ru-catalog.ts');
await import('../../src/lib/i18n/fr-catalog.ts');
const {translate}=await import('../../src/lib/i18n/translate.ts');
const {skillLabel}=await import('../../src/lib/srd/index.ts');
const {ROLL_CASES,HERO_NAME,TARGET_NAME}=await import('../fixtures/roll-localization-cases.ts');
const {build}=await import('vite');
const {freePort,serveFolder,launchBrowser}=await import('./lib.mjs');
const root=fileURLToPath(new URL('../../',import.meta.url));
const base=path.join(root,'.theme-preview/localization-rolls-20261202');fs.mkdirSync(base,{recursive:true});
const folder=fs.mkdtempSync(path.join(base,'matrix-')),out=path.join(folder,'built');
console.log(`Roll matrix artifacts: ${folder}`);
await build({configFile:false,root,publicDir:false,logLevel:'error',resolve:{alias:{'@':path.join(root,'src')}},define:{'process.env.NODE_ENV':'"production"','process.env':'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry:path.join(root,'scripts/fixtures/localization-roll-matrix.tsx'),formats:['es'],fileName:()=>'fixture.js',cssFileName:'fixture'}}});
fs.writeFileSync(path.join(out,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const name of fs.readdirSync(path.join(root,'public')))if(!fs.existsSync(path.join(out,name)))fs.symlinkSync(path.join(root,'public',name),path.join(out,name));
const server=await serveFolder(out,await freePort()),browser=await launchBrowser({app:false});
const errors=[],requests=[];let page,cardRenders=0,previewRenders=0,screenshots=0;
const byId=new Map(ROLL_CASES.map(row=>[row.id,row]));
const previews=ROLL_CASES.filter(row=>row.skill?['persuasion','intimidation','deception'].includes(row.skill)||row.variant==='failure':['saving_throw-dex-failure','ability_check-cha-failure','attack-success','attack-failure','damage-unjudged','initiative-unjudged','custom-unjudged','death-failure'].includes(row.id));
try{
 for(const width of [320,375,768,1440]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});page=await context.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.route('**/api/**',async route=>{requests.push(route.request().url());await route.fulfill({status:200,contentType:'application/json',body:'{}'});});
  // Freeze the toast's dismissal timer. No application timer is changed.
  await page.clock.install({time:new Date('2026-01-01T00:00:00Z')});await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.goto(server.base);await page.waitForFunction(()=>document.documentElement.dataset.fixtureReady==='true');
  const source=await page.evaluate(()=>window.rollFixtureSource);
  const configure=async config=>{await page.evaluate(c=>window.dispatchEvent(new CustomEvent('roll-matrix',{detail:c})),config);await page.waitForFunction(c=>{const m=document.querySelector('main');return m?.dataset.locale===c.locale&&m?.dataset.preview===c.preview;},config);};
  for(const locale of ['ru','en','fr'])for(const light of [false,true]){
   const t=(key,vars)=>translate(locale,key,vars);
   await configure({locale,light,preview:'intimidation-failure'});
   const cards=await page.locator('[data-roll-case]').evaluateAll(nodes=>nodes.map(node=>({id:node.dataset.rollCase,text:node.textContent,hasMath:!!node.querySelector('.check-dim')})));
   assert.equal(cards.length,ROLL_CASES.length);
   for(const card of cards){
    const row=byId.get(card.id);assert.ok(row);
    if(row.roll.hidden){assert.ok(card.text.includes(t('rolled behind the screen')));assert.equal(card.hasMath,false);assert.ok(!card.text.includes(t('Success!'))&&!card.text.includes(t('Failure!'))&&!card.text.includes(t('Natural 20!')));}
    else{
     assert.equal(card.hasMath,true);
     if(row.roll.dc!==null)assert.ok(card.text.includes(t(row.roll.success?'Success!':'Failure!')),`${card.id}/${locale}: server verdict`);
     else assert.ok(!card.text.includes(t('Success!'))&&!card.text.includes(t('Failure!')),`${card.id}: unjudged has no verdict`);
     if(row.roll.breakdown.crit)assert.ok(card.text.includes(t(row.roll.breakdown.crit==='nat20'?'Natural 20!':'Natural 1')));
    }
    if(locale==='ru'){
     if(!row.authored)assert.doesNotMatch(card.text,/[A-Za-z]{3,}/,`${card.id}: ${card.text}`);
     if(row.skill){assert.ok(card.text.includes(skillLabel(row.skill,locale)));assert.ok(card.text.includes(TARGET_NAME));}
     if(row.authored){assert.ok(card.text.includes(row.roll.detail));assert.ok(card.text.includes('Бросок'));}
    }
    cardRenders++;
   }
   for(const row of previews){
    await configure({locale,light,preview:row.id});
    const rendered=await page.locator('[data-preview-surfaces]').evaluate(node=>({text:node.textContent,toast:node.querySelector('[data-preview-toast]')?.textContent??'',toastVerdict:node.querySelector('.cine-roll-crit')?.textContent??'',chronicleVerdict:node.querySelector('.cine-chronicle-roll-head')?.textContent??'',tray:node.querySelector('[data-preview-tray]')?.textContent??''}));
    if(!row.roll.hidden){
     assert.ok(rendered.toast.includes(HERO_NAME));
     const crit=row.roll.breakdown.crit;
     if(crit){const marker=t(crit==='nat20'?'Natural 20':'Natural 1');assert.equal(rendered.toastVerdict,marker);assert.equal(rendered.chronicleVerdict,marker);assert.ok(rendered.tray.includes(marker));}
     else if(row.roll.success!==null){const verdict=row.roll.kind==='attack'?t(row.roll.success?'Hit':'Miss',row.roll.success?{context:'cine.verdict.hit'}:undefined):row.roll.success?t('Success'):t('Failed',{context:'cine.verdict.failed'});assert.equal(rendered.toastVerdict,verdict,`${row.id}/${locale}: popup outcome`);assert.equal(rendered.chronicleVerdict,verdict);}
     if(locale==='ru'&&row.skill){assert.ok(rendered.toast.includes(skillLabel(row.skill,locale)));assert.ok(rendered.text.includes(TARGET_NAME));assert.doesNotMatch(rendered.text,/[A-Za-z]{3,}/);}
    }
    if(row.authored)assert.ok(rendered.text.includes(row.roll.detail));
    previewRenders++;
   }
   await configure({locale,light,preview:'deception-natural1'});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}/${locale}: page fits`);
   await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'light':'dark'}-rolls.png`)});screenshots++;
   assert.equal(await page.evaluate(()=>window.rollFixtureSource),source,'Language/theme/display does not mutate stored data');
   console.log(`${width}px/${locale}/${light?'light':'dark'}: ${cards.length} cards, ${previews.length} previews`);
  }
  await context.close();
 }
 assert.deepEqual(errors,[]);assert.deepEqual(requests,[],'No game API or model requests');
 const result={skills:18,abilities:6,rollKinds:7,cases:ROLL_CASES.length,cardRenders,previewRenders,screenshots,consoleErrors:errors,apiRequests:requests,folder};fs.writeFileSync(path.join(folder,'results.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}catch(error){if(page&&!page.isClosed()){await page.screenshot({path:path.join(folder,'failure.png')});console.error((await page.locator('[data-preview-surfaces]').innerText()).slice(0,2000));}console.error(errors,requests);throw error;}finally{await browser.close();await server.stop();}
