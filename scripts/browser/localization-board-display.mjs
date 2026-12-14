// Actual board/hover/initiative components, synthetic state and mocked commands.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {build} from 'vite';
import {freePort,launchBrowser,serveFolder} from './lib.mjs';
const root=path.resolve(import.meta.dirname,'../..'),folder=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-board-ru-ui-'));
const out=path.join(folder,'built'),entry=path.join(folder,'entry.mjs');
fs.writeFileSync(entry,`
import React,{useState}from'react';import{createRoot}from'react-dom/client';
import'@/app/globals.css';import'@/lib/i18n/ru-catalog';import'@/lib/i18n/fr-catalog';
import{LocaleProvider,useT,writeLocaleChoice}from'@/lib/locale';import{writeThemeChoice,applyTheme}from'@/lib/theme-mode';
import{TokenFigure}from'@/app/campaigns/[campaignId]/BoardStage';
import{DropLayer}from'@/app/campaigns/[campaignId]/BoardStageLayers';
import{TokenPlate,ConditionChip}from'@/app/campaigns/[campaignId]/BoardChrome';
import{DmInitiativePanel}from'@/app/campaigns/[campaignId]/DmInitiativePanel';
import{ConditionChips}from'@/components/sheet/SheetParts';
const h=React.createElement,author='Captain_Willow · Искра Лесная',item='My own Fireball_{name}';
const enemy={id:'book-enemy',name:'Ancient Titan',slug:'ancienttitan-tob1-2023',status:'alive',health:'healthy',conditions:[]};
const encounter={id:'synthetic-encounter',status:'active',kind:'fight',round:2,orderReady:true,turnIndex:0,order:[{id:'synthetic-pc',name:author,kind:'pc',hidden:false,initiative:15},{id:enemy.id,name:enemy.name,kind:'enemy',hidden:false,initiative:12},{id:'named-enemy',name:author,kind:'enemy',hidden:false,initiative:10},{id:'pc-titan',name:'Ancient Titan',kind:'pc',hidden:false,initiative:9,reflex:true}],enemies:[enemy,{...enemy,id:'named-enemy',name:author}],enemiesDue:[{id:enemy.id,name:enemy.name,acted:false}]};
const drops=[{id:'drop',name:item,by:author,reach:true,x:1,y:1}];let update;
window.boardCanonical=()=>JSON.stringify({encounter,drops});
function Screen(){const t=useT(),[variant,setVariant]=useState(0);update=setVariant;const token={id:'board-token',kind:'enemy',refId:enemy.id,name:variant===2?author:enemy.name,x:0,y:0,mine:false,down:false,hidden:false,light:null,stamp:'',side:'party'};const rounds=[1,2,5,21][variant];const conditions=[{id:'tides of chaos (attack)',label:'tides of chaos (attack)',rounds,note:'My authored note'},{id:'poisoned',label:'Poisoned',rounds},{id:'my-condition',label:'Fireball',note:'User-authored Fireball text'}];
return h('main',{'data-board-fixture':'','data-locale':t.locale,'data-variant':variant,style:{padding:8,maxWidth:960,margin:'auto',minWidth:0}},h('div',{'data-svg-frame':'',style:{position:'relative',height:180}},h('svg',{viewBox:'0 0 180 140',style:{maxWidth:'100%',height:160}},h(TokenFigure,{token,conditions,footprint:1,isCurrent:false,held:false,showsNumbers:false,clickable:false}),h(DropLayer,{drops})),variant===1?null:h(TokenPlate,{token,sourceSlug:variant===3?undefined:enemy.slug,boardWidth:8,boardHeight:8,footprint:1,face:[],conditions,pinned:true,onClose:()=>setVariant(1)})),h('div',{'data-chip-fixture':''},h(ConditionChip,conditions[0]),h(ConditionChip,conditions[2])),h('div',{'data-sheet-conditions':''},h(ConditionChips,{conditions:['tides of chaos (attack)','poisoned (Fireball)','Fireball'],rounds:{'tides of chaos (attack)':{rounds:2}}})),h('div',{'data-initiative-fixture':''},h(DmInitiativePanel,{campaignId:'synthetic-campaign',encounter})));}
window.switchBoardTest=(locale,light,variant)=>{update(variant);writeThemeChoice(light?'light':'dark');applyTheme();writeLocaleChoice(locale)};
localStorage.setItem('odm.locale','ru');createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:'ru'},h(Screen)));
`);
console.log('Board display UI artifacts:',folder);
await build({configFile:false,root,publicDir:false,logLevel:'error',resolve:{alias:{'@':path.join(root,'src')},dedupe:['react','react-dom']},define:{'process.env.NODE_ENV':'"production"','process.env':'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry,formats:['es'],fileName:()=> 'fixture.js',cssFileName:'fixture'}}});
fs.writeFileSync(path.join(out,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const name of fs.readdirSync(path.join(root,'public')))if(!fs.existsSync(path.join(out,name)))fs.symlinkSync(path.join(root,'public',name),path.join(out,name));
const server=await serveFolder(out,await freePort()),browser=await launchBrowser({app:false}),errors=[],unexpected=[],commands=[];let renders=0,screens=0;
try{
 for(const width of [320,375,768,1440]){
  const context=await browser.newContext({viewport:{width,height:900}}),page=await context.newPage();
  page.on('pageerror',error=>errors.push(String(error)));page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
  await page.route('**/api/**',async route=>{
   const request=route.request(),pathname=new URL(request.url()).pathname;
   if(pathname==='/api/campaigns/synthetic-campaign/dm/initiative'&&request.method()==='POST'){
    commands.push(request.postDataJSON());await route.fulfill({json:{}});return;
   }
   unexpected.push(pathname);await route.fulfill({status:500,json:{error:'No external services in display tests'}});
  });
  await page.goto(server.base);await page.locator('[data-board-fixture]').waitFor();
  const original=await page.evaluate(()=>window.boardCanonical());
  for(const locale of ['ru','en','fr'])for(const light of [false,true])for(const variant of [0,1,2,3]){
   await page.evaluate(({locale,light,variant})=>window.switchBoardTest(locale,light,variant),{locale,light,variant});
   await page.locator(`[data-board-fixture][data-locale="${locale}"][data-variant="${variant}"]`).waitFor();
   const figure=page.locator('svg [role="img"]').first(),aria=await figure.getAttribute('aria-label');
   const drop=await page.locator('[data-board-drops] title').textContent();
   assert.ok(drop.includes('My own Fireball_{name}'));assert.ok(drop.includes('Captain_Willow · Искра Лесная'));
   const row=page.locator('[data-initiative-fixture] ol > li').nth(1);
   const chip=page.locator('[data-chip-fixture]');
   assert.ok((await chip.innerText()).includes('Fireball'),'Authored condition caption is not a spell lookup');
   const sheetText=await page.locator('[data-sheet-conditions]').textContent();assert.ok(sheetText.includes('Fireball'));
   if(locale==='ru'){assert.ok(sheetText.includes('Приливы хаоса (Атака)'));assert.ok(sheetText.includes('Отравленный (Fireball)'));assert.ok(!sheetText.includes('Огненный шар'));assert.ok(sheetText.includes('2 раунда'));}
   else assert.ok(sheetText.includes('tides of chaos (attack)'));
   if(locale==='ru'){
    assert.ok(aria.includes('на стороне отряда'));assert.ok(aria.includes('Приливы хаоса'));assert.ok(!aria.includes('tides of chaos'));
    assert.ok(drop.startsWith('На земле:'));assert.ok(drop.includes('в пределах досягаемости'));
    assert.ok((await row.innerText()).includes('Древний титан'));
    assert.ok((await chip.innerText()).toLocaleLowerCase('ru').includes('приливы хаоса'));
    const reflex=page.locator('[data-initiative-fixture] ol > li').nth(3).locator('span.motion-pop[title]');
    assert.ok(!(await reflex.getAttribute('title')).includes("Thief's Reflexes"));
   }else{
    assert.ok(aria.includes('with the party'));assert.ok(aria.includes('tides of chaos'));
    assert.equal(drop,'My own Fireball_{name} on the ground, dropped by Captain_Willow · Искра Лесная: within reach');
    assert.ok((await row.innerText()).includes('Ancient Titan'));
   }
   if(variant!==1){
    const plate=page.getByRole('dialog');await plate.waitFor();
    assert.ok((await plate.innerText()).includes('Fireball'));
    if(locale==='ru'){
     assert.ok((await plate.innerText()).toLocaleLowerCase('ru').includes('приливы хаоса'));
     const expected=variant===0?'Древний титан':variant===2?'Captain_Willow · Искра Лесная':'Ancient Titan';
     assert.ok((await plate.getAttribute('aria-label')).includes(expected));
    }
    const box=await plate.boundingBox();assert.ok(box.x>=-1&&box.x+box.width<=width+1,'The real hover plate fits the viewport');
    await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-${variant}.png`),fullPage:true});screens++;
   }else{
    const before=commands.length;
    const answered=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/campaigns/synthetic-campaign/dm/initiative'&&response.request().method()==='POST');
    await row.locator('button').nth(1).click();await answered;
    assert.equal(commands.length,before+1);assert.deepEqual(commands.at(-1),{op:'move',id:'book-enemy',direction:'up'});
   }
   assert.equal(await page.evaluate(()=>window.boardCanonical()),original,'No canonical state changed during display or language switch');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal page overflow');renders++;
  }
  await context.close();console.log(`${width}px: actual board, hover, chips and initiative;ru/en/fr,both themes;canonical commands retained`);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.equal(commands.length,24);
 const result={renders,screens,canonicalCommands:commands.length,consoleErrors:errors.length,unexpectedApiCalls:unexpected.length,realDatabaseOrProvidersUsed:false,folder};fs.writeFileSync(path.join(folder,'result.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
}finally{await browser.close();await server.stop();}
