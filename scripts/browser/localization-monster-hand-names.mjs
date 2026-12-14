// Actual hand and targeting UI, canonical public-pack attacks, synthetic
// participant names/capabilities/invoke. No campaign database or providers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {register} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'vite';
import {freePort,launchBrowser,serveFolder} from './lib.mjs';
const root=path.resolve(import.meta.dirname,'../..');register(pathToFileURL(root+'/scripts/lib/register-alias.mjs'),import.meta.url);
assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE));
await import(pathToFileURL(root+'/src/lib/i18n/ru-catalog.ts'));await import(pathToFileURL(root+'/src/lib/i18n/fr-catalog.ts'));
const {getEntryDetail}=await import(pathToFileURL(root+'/src/lib/content/index.ts'));
const {parseAttack}=await import(pathToFileURL(root+'/src/lib/bestiary/attack-parse.ts'));
const {enemyAttackFacts}=await import(pathToFileURL(root+'/src/lib/dm/enemy-attack-facts.ts'));
const {contentName}=await import(pathToFileURL(root+'/src/lib/content/names.ts'));
const {translate}=await import(pathToFileURL(root+'/src/lib/i18n/translate.ts'));
const {createSheetSchema}=await import(pathToFileURL(root+'/src/lib/schemas/sheet.ts'));
const {heroSheet}=await import('../lib/smoke-measure.mjs');
const creature=slug=>{
 const source=getEntryDetail('monsters',slug),attack=source.data.actions.map(parseAttack).find(Boolean);assert.ok(attack);
 return {id:slug,name:source.name,slug,status:'alive',health:'healthy',currentHp:20,maxHp:20,ac:12,conditions:[],hidden:false,groupKey:slug,actions:{speed:'30 ft.',attacks:[{...enemyAttackFacts(attack),swings:[attack.name]}],abilities:[],refusal:null,acted:false,manual:[]}};
};
const wolf=creature('wolf'),harpy=creature('harpy');
const enemies=[wolf,{...wolf,id:'custom-wolf',slug:'custom'},{...harpy,id:'renamed-harpy',name:'Wolf'},{...harpy,id:'known-harpy'},{...harpy,id:'party-harpy'}];
const sheets=['Wolf','Harpy'].map((name,index)=>({...createSheetSchema.parse(heroSheet({name,class:'fighter',level:1,hitDice:{die:'d10',total:1,spent:0},equipment:[]})),id:'pc-'+index,level:1,currentHp:30,conditions:[],resources:{},conditionMeta:{}}));
const encounter={id:'synthetic-encounter',status:'active',round:2,turnIndex:0,orderReady:true,order:[{kind:'pc',id:'pc-0',name:'Wolf',hidden:false}],enemies,enemiesDue:[{id:wolf.id,name:wolf.name,acted:false}],sides:{'party-harpy':'party'}};
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-monster-name-')),out=folder+'/built',entry=folder+'/entry.mjs';
fs.writeFileSync(entry,`
import React from 'react';import {createRoot} from 'react-dom/client';import '@/app/globals.css';
import '@/lib/i18n/ru-catalog';import '@/lib/i18n/fr-catalog';
import {LocaleProvider,useT,writeLocaleChoice} from '@/lib/locale';import {writeThemeChoice,applyTheme} from '@/lib/theme-mode';
import {MonsterHand} from '@/app/campaigns/[campaignId]/MonsterHand';
import {deriveMonsterHand,monsterCalls} from '@/lib/battlemap/monster-hand';
const h=React.createElement,encounter=${JSON.stringify(encounter)},sheets=${JSON.stringify(sheets)},original=JSON.stringify({encounter,sheets});
localStorage.setItem('odm.locale','ru');
function Screen(){const t=useT();window.expectedCalls=id=>{const card=deriveMonsterHand(t,encounter.enemies[0],{enemyActions:true,legendaryCards:true}).find(row=>row.intent.action==='attack');return monsterCalls(card,[id],'none',new Set(id==='party-harpy'?[id]:[]))};return h('main',{'data-locale':t.locale,style:{padding:12,maxWidth:960,margin:'auto'}},h(MonsterHand,{campaignId:'synthetic-campaign',sheets,encounter,genre:'fantasy'}));}
window.canonicalUnchanged=()=>JSON.stringify({encounter,sheets})===original;
window.switchTest=(locale,light)=>{writeThemeChoice(light?'light':'dark');applyTheme();writeLocaleChoice(locale)};
createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:'ru'},h(Screen)));
`);
console.log('Monster name browser artifacts: '+folder);
await build({configFile:false,root,publicDir:false,logLevel:'error',resolve:{alias:{'@':root+'/src'},dedupe:['react','react-dom']},define:{'process.env.NODE_ENV':'"production"','process.env':'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry,formats:['es'],fileName:()=> 'fixture.js',cssFileName:'fixture'}}});
fs.writeFileSync(out+'/index.html','<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const name of fs.readdirSync(root+'/public'))if(!fs.existsSync(out+'/'+name))fs.symlinkSync(root+'/public/'+name,out+'/'+name);
const server=await serveFolder(out,await freePort()),browser=await launchBrowser({app:false}),errors=[],calls=[],checks=[];
const capabilities={language:'en',story:{configured:false,reachable:false},utility:{configured:false},images:{configured:false,reachable:false,backend:'none'},tts:{configured:false,reachable:false,provider:'off'},stt:{configured:false,backend:'none'},features:{enemyActions:true,legendaryCards:true}};
try{
 const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});page.on('pageerror',error=>errors.push(String(error)));page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
 await page.route('**/api/**',route=>{
  const request=route.request(),pathname=new URL(request.url()).pathname;
  if(pathname==='/api/capabilities')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(capabilities)});
  if(pathname==='/api/campaigns/synthetic-campaign/dm/invoke'&&request.method()==='POST'){calls.push(request.postDataJSON());return route.fulfill({status:200,contentType:'application/json',body:'{"ok":true}'})}
  errors.push('Unexpected request '+pathname);return route.fulfill({status:400,body:'{}'});
 });
 await page.goto(server.base);
 for(const width of [320,375,768,1440])for(const locale of ['ru','en','fr'])for(const light of [false,true]){
  await page.setViewportSize({width,height:900});await page.evaluate(({locale,light})=>window.switchTest(locale,light),{locale,light});await page.locator(`main[data-locale="${locale}"]`).waitFor();
  await page.waitForFunction(light=>document.documentElement.dataset.theme===(light?'light':'dark')&&!document.documentElement.hasAttribute('data-theme-arrival'),light);
  const tr=(key,vars)=>translate(locale,key,vars),roster=page.getByRole('group',{name:tr('Which monster'),exact:true}),buttons=roster.locator('button');assert.equal(await buttons.count(),5);
  const names=await buttons.locator(':scope > span:first-child').allTextContents();
  assert.deepEqual(names,locale==='ru'?['Волк','Wolf','Wolf','Гарпия','Гарпия']:enemies.map(enemy=>contentName('monsters',enemy.name,locale)));
  const caption=tr('Before {name}: play each one, then hand on the turn.',{name:locale==='ru'?'Wolf':contentName('monsters','Wolf',locale)});
  assert.ok((await page.locator('main').textContent()).includes(caption),'The current PC named Wolf stays authored in Russian');
  await buttons.nth(0).click();const card=page.locator('.hand-fan [data-card-id]').first();if(width>=640){await card.focus();await card.press('Enter')}else await card.click();
  const targets=page.getByRole('group',{name:tr('Targets'),exact:true}),targetButtons=targets.locator('button');assert.equal(await targetButtons.count(),3);
  assert.deepEqual(await targetButtons.locator(':scope > span:first-child').allTextContents(),['Wolf','Harpy',locale==='ru'?'Гарпия':'Harpy']);
  await targetButtons.nth(0).click();
  assert.ok((await page.locator('.hand-aim').textContent()).includes(tr('Lined up on {name}.',{name:locale==='ru'?'Wolf':contentName('monsters','Wolf',locale)})));
  if(locale==='ru'){
   await targetButtons.nth(2).click();
   assert.ok((await page.locator('.hand-aim').textContent()).includes(tr('Lined up on {name}.',{name:'Гарпия'})));
   assert.match(await page.locator('.hand-aim > p.italic').textContent(),/Гарпия/,'The preview localizes the known enemy target without rewriting its canonical name');
  }
  assert.equal(await page.evaluate(()=>window.canonicalUnchanged()),true);assert.equal(calls.length,0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));checks.push({width,locale,light});
  if(locale==='ru'&&light)await page.screenshot({path:folder+'/'+width+'-ru-light.png'});
 }
 for(const locale of ['ru','en','fr'])for(const [targetIndex,id]of [[0,'pc-0'],[2,'party-harpy']]){
  await page.setViewportSize({width:320,height:900});await page.evaluate(locale=>window.switchTest(locale,true),locale);await page.locator(`main[data-locale="${locale}"]`).waitFor();
  const roster=page.getByRole('group',{name:translate(locale,'Which monster'),exact:true});await roster.locator('button').first().click();await page.locator('.hand-fan [data-card-id]').first().click();
  await page.getByRole('group',{name:translate(locale,'Targets'),exact:true}).locator('button').nth(targetIndex).click();
  const expected=await page.evaluate(id=>window.expectedCalls(id),id),before=calls.length;await page.locator('.hand-aim button[aria-busy]').click();await page.locator('.hand-aim').waitFor({state:'hidden'});
  assert.deepEqual(calls.slice(before),expected.map(call=>({...call,hand:true})));assert.equal(await page.evaluate(()=>window.canonicalUnchanged()),true);
 }
 assert.deepEqual(errors,[]);assert.equal(calls.length,6);fs.writeFileSync(folder+'/result.json',JSON.stringify({checks,calls,errors},null,2));
 console.log(JSON.stringify({transitions:checks.length,rosterNamesChecked:checks.length*5,targetNamesChecked:checks.length*3,authoredPcNamesPreserved:true,renamedNpcPreserved:true,explicitCanonicalActions:6,consoleErrors:errors.length,folder}));
}finally{await browser.close();await server.stop()}
