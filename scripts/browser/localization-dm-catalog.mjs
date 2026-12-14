// Real human-GM form renderer and canonical metadata; local browser only.
// APIs are scripted, no campaign database, provider or actual command used.
import assert from'node:assert/strict';import fs from'node:fs';import os from'node:os';import path from'node:path';import{build}from'vite';import{freePort,launchBrowser,serveFolder}from'./lib.mjs';
const root=path.resolve(import.meta.dirname,'../..'),proof=JSON.parse(fs.readFileSync(process.env.OGM_DM_CATALOG_PROOF));assert.equal(proof.entries.length,95);assert.equal(proof.bindings.length,3232);
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-dm-catalog-ui-')),out=path.join(folder,'built'),entry=path.join(folder,'entry.mjs');
fs.writeFileSync(entry,`
import React,{useState}from'react';import{createRoot}from'react-dom/client';import'@/app/globals.css';import'@/lib/i18n/ru-catalog';import'@/lib/i18n/fr-catalog';import'@/lib/i18n/es-catalog';import'@/lib/i18n/de-catalog';import'@/lib/i18n/zh-catalog';
import{LocaleProvider,useT,writeLocaleChoice}from'@/lib/locale';import{applyTheme,writeThemeChoice}from'@/lib/theme-mode';import{ADJUDICATIONS}from'@/lib/dm/invoke-catalog';import{PathParamsContext}from'${root}/node_modules/next/dist/shared/lib/hooks-client-context.shared-runtime.js';import{DmActionForm}from'@/app/campaigns/[campaignId]/DmActionForm';
const h=React.createElement;localStorage.setItem('odm.locale','ru');let changeCase;
const sheets=[{id:'synthetic-pc',name:'Authored hero · Авторское имя',hitDice:{die:'d8',total:3,spent:0}}];const encounter={id:'synthetic-encounter',status:'active',kind:'fight',round:2,orderReady:true,order:[],turnIndex:0,enemies:[{id:'synthetic-enemy',name:'Authored enemy · Авторский противник',status:'alive',currentHp:12,maxHp:12,ac:13,conditions:[]}]};
function Screen(){const t=useT(),[index,setIndex]=useState(0);changeCase=setIndex;const selected=ADJUDICATIONS[index];return h('main',{'data-locale':t.locale,'data-case':index,style:{padding:12,maxWidth:960,margin:'auto',minWidth:0}},h(DmActionForm,{key:index,campaignId:'synthetic-campaign',entry:selected,sheets,encounter,initialArgs:{reason:'Authored explanation · Авторское пояснение',...(selected.name==='generate_image'?{scare:true,sting:'scream_close',calm:'Authored calm scene · Авторский кадр'}:{})},variantRules:{supplies:true,popScares:true}}))}
window.switchTest=(index,locale,light)=>{changeCase(index);writeThemeChoice(light?'light':'dark');applyTheme();writeLocaleChoice(locale)};createRoot(document.getElementById('root')).render(h(PathParamsContext.Provider,{value:{campaignId:'synthetic-campaign'}},h(LocaleProvider,{initialLocale:'ru'},h(Screen))));
`);
console.log('DM catalog UI artifacts:',folder);
await build({configFile:false,root,publicDir:false,logLevel:'error',resolve:{alias:{'@':path.join(root,'src')},dedupe:['react','react-dom']},define:{'process.env.NODE_ENV':'"production"','process.env':'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry,formats:['es'],fileName:()=> 'fixture.js',cssFileName:'fixture'}}});
fs.writeFileSync(path.join(out,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');for(const name of fs.readdirSync(path.join(root,'public')))if(!fs.existsSync(path.join(out,name)))fs.symlinkSync(path.join(root,'public',name),path.join(out,name));
const server=await serveFolder(out,await freePort()),browser=await launchBrowser({app:false}),errors=[],calls=[],checks=[];const normalize=s=>s.replace(/\s+/g,' ').trim();
const capabilities={language:'en',story:{configured:false,reachable:false},utility:{configured:false},images:{configured:false,reachable:false,backend:'none'},tts:{configured:false,reachable:false,provider:'off'},stt:{configured:false,backend:'none'},voice:{enabled:false,mode:'off'},features:Object.fromEntries(['summonPicker','purchaseGoods','enemyActions','magicAmmo','suppliesMeal','improvisedActions','fightAbsent','fightInBuilding','setTraps','typedReactions','petSaves','petHealing','petStrikes','npcRace','carriedTravel','carriedDeck','moveWithAction','manaclesBound','frigidWater','actionParts','chargeRuns','scrollCopy','itemCastFields','popScares'].map(k=>[k,true]))};
try{
 const context=await browser.newContext({reducedMotion:'reduce',viewport:{width:320,height:900}}),page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await page.route('**/api/**',route=>{const p=new URL(route.request().url()).pathname;
  if(p==='/api/capabilities')return route.fulfill({status:200,json:capabilities});
  if(p==='/api/campaigns/synthetic-campaign/dm/pet-forms')return route.fulfill({status:200,json:{familiar:[],beast_companion:[],drake:[],other:[]}});
  if(p==='/api/campaigns/synthetic-campaign/summons')return route.fulfill({status:200,json:{forms:[],kinds:[],mix:false}});
  calls.push(p);return route.fulfill({status:400,json:{error:'No real API is available in this display fixture'}});
 });
 await page.goto(server.base);await page.locator('main[data-locale="ru"]').waitFor();
 for(const width of[320,375,768,1440]){
  await page.setViewportSize({width,height:900});
  for(const[index,row]of proof.entries.entries())for(const light of[false,true])for(const locale of['ru','en','fr','es','de','zh']){
   await page.evaluate(({index,locale,light})=>window.switchTest(index,locale,light),{index,locale,light});const main=page.locator('main[data-case="'+index+'"][data-locale="'+locale+'"]');await main.waitFor();await page.waitForFunction(light=>document.documentElement.dataset.theme===(light?'light':'dark')&&!document.documentElement.hasAttribute('data-theme-arrival'),light);
   const expect=locale==='ru'?row.russian:null,canonical=proof.bindings.find(b=>b.path===row.name+':label').english;
   assert.equal(normalize(await main.locator('p.gold-title').innerText()),normalize(expect?.label??canonical),row.name+'/'+locale);
   const summary=await main.locator('p.text-xs').first().innerText();assert.equal(normalize(summary),normalize(expect?.summary??proof.bindings.find(b=>b.path===row.name+':summary').english));
   const reason=main.locator('input,textarea').filter({visible:true});const values=await reason.evaluateAll(nodes=>nodes.map(n=>n.value));if(row.russian.fields.some(f=>f.name==='reason'&&['text','longtext'].includes(f.kind)))assert.ok(values.includes('Authored explanation · Авторское пояснение'),row.name+' preserves authored value through locale changes');
   if(row.name==='generate_image'){
    assert.ok(values.includes('Authored calm scene · Авторский кадр'),'The calm-view prompt stays exactly as entered across locale changes');
    if(locale==='ru')for(const label of['Скример','Звук скримера','Спокойный кадр перед скримером','Крик вблизи'])assert.ok(await main.getByText(label,{exact:true}).count()>0,'New image control is Russian: '+label);
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),row.name+'/'+width+'/'+locale+' fits viewport');assert.equal(calls.length,0);assert.deepEqual(errors,[]);
   checks.push({width,index,name:row.name,locale,light});if(['start_encounter','pc_attack','cast_at_enemy','purchase','use_reaction','afflict','generate_image'].includes(row.name)&&locale==='ru')await page.screenshot({path:path.join(folder,width+'-'+row.name+'-'+(light?'day':'night')+'.png'),fullPage:true});
  }
  console.log(width+'px:95forms,six locales,both themes; authored values preserved');
 }
 assert.equal(checks.length,4560);assert.deepEqual(errors,[]);assert.deepEqual(calls,[]);fs.writeFileSync(path.join(folder,'result.json'),JSON.stringify({checks,errors,calls},null,2));console.log(JSON.stringify({forms:95,renders:checks.length,widths:[320,375,768,1440],locales:['ru','en','fr','es','de','zh'],screens:56,apiMutations:0,consoleErrors:errors.length,folder}));
}catch(error){console.error(JSON.stringify({errors,calls,lastCheck:checks.at(-1),folder}));throw error;}finally{await browser.close();await server.stop()}
