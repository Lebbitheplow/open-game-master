// Real pinned TokenPlate, no map backend or provider. Book ids are optional
// display context; token/mount names and persisted map values stay literal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {register} from 'node:module';
import {pathToFileURL} from 'node:url';
import {build} from 'vite';
import {freePort,launchBrowser,serveFolder} from './lib.mjs';
const root=path.resolve(import.meta.dirname,'../..');register(pathToFileURL(root+'/scripts/lib/register-alias.mjs'),import.meta.url);
await import(pathToFileURL(root+'/src/lib/i18n/ru-catalog.ts'));await import(pathToFileURL(root+'/src/lib/i18n/fr-catalog.ts'));
const {contentName}=await import(pathToFileURL(root+'/src/lib/content/names.ts'));
const {translate}=await import(pathToFileURL(root+'/src/lib/i18n/translate.ts'));
const base={id:'synthetic-token',refId:'synthetic-creature',name:'Wolf',kind:'pc',x:2,y:2,mine:false,down:false,hidden:false,light:null,stamp:''};
const cases=[
 {token:base,sourceSlug:'wolf',russian:'Wolf'},
 {token:{...base,kind:'npc',name:'Harpy'},sourceSlug:'harpy',russian:'Harpy'},
 {token:{...base,kind:'enemy'},sourceSlug:'wolf',russian:'Волк'},
 {token:{...base,kind:'enemy'},sourceSlug:'harpy',russian:'Wolf'},
 {token:{...base,kind:'enemy',name:'Harpy'},russian:'Harpy'},
 {token:base,mount:{name:'Harpy',slug:'harpy',face:[]},russian:'Wolf',russianMount:'Гарпия'},
 {token:{...base,kind:'enemy'},sourceSlug:'wolf',mount:{name:'Wolf',slug:'harpy',face:[]},russian:'Волк',russianMount:'Wolf'},
 {token:{...base,name:'Harpy — Имя, придуманное игроком'},sourceSlug:'harpy',mount:{name:'Wolf_Original · Моя лошадь',face:[]},russian:'Harpy — Имя, придуманное игроком',russianMount:'Wolf_Original · Моя лошадь'},
];
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-token-name-')),out=folder+'/built',entry=folder+'/entry.mjs';
fs.writeFileSync(entry,`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import '@/app/globals.css';
import '@/lib/i18n/ru-catalog';import '@/lib/i18n/fr-catalog';
import {LocaleProvider,useT,writeLocaleChoice} from '@/lib/locale';import {writeThemeChoice,applyTheme} from '@/lib/theme-mode';
import {TokenPlate} from '@/app/campaigns/[campaignId]/BoardChrome';
const h=React.createElement,cases=${JSON.stringify(cases)},original=JSON.stringify(cases);let changeCase;
localStorage.setItem('odm.locale','ru');
function Screen(){const t=useT(),[index,setIndex]=useState(0);changeCase=setIndex;const row=cases[index];return h('main',{'data-locale':t.locale,'data-case':index,style:{padding:12,maxWidth:960,margin:'auto'}},h('div',{style:{position:'relative',height:400}},h(TokenPlate,{key:index,token:row.token,sourceSlug:row.sourceSlug,mount:row.mount,boardWidth:10,boardHeight:10,footprint:1,face:[],health:'healthy',conditions:[{id:'poisoned',label:'poisoned'}],anchor:[0.5,0.2,0.3],pinned:true})));}
window.configure=(index,locale,light)=>{changeCase(index);writeThemeChoice(light?'light':'dark');applyTheme();writeLocaleChoice(locale)};
window.unchanged=()=>JSON.stringify(cases)===original;
createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:'ru'},h(Screen)));
`);
console.log('Token name browser artifacts: '+folder);
await build({configFile:false,root,publicDir:false,logLevel:'error',resolve:{alias:{'@':root+'/src'},dedupe:['react','react-dom']},define:{'process.env.NODE_ENV':'"production"','process.env':'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry,formats:['es'],fileName:()=> 'fixture.js',cssFileName:'fixture'}}});
fs.writeFileSync(out+'/index.html','<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const name of fs.readdirSync(root+'/public'))if(!fs.existsSync(out+'/'+name))fs.symlinkSync(root+'/public/'+name,out+'/'+name);
const server=await serveFolder(out,await freePort()),browser=await launchBrowser({app:false}),errors=[],checks=[];
try{
 const page=await browser.newPage({viewport:{width:320,height:900},reducedMotion:'reduce'});page.on('pageerror',error=>errors.push(String(error)));page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
 await page.route('**/api/**',route=>{errors.push('Unexpected API request '+route.request().url());return route.fulfill({status:400,body:'{}'})});
 await page.goto(server.base);
 for(const width of [320,375,768,1440])for(const locale of ['ru','en','fr'])for(const light of [false,true])for(const[index,row]of cases.entries()){
  await page.setViewportSize({width,height:900});await page.evaluate(({index,locale,light})=>window.configure(index,locale,light),{index,locale,light});await page.locator(`main[data-locale="${locale}"][data-case="${index}"]`).waitFor();
  await page.waitForFunction(light=>document.documentElement.dataset.theme===(light?'light':'dark')&&!document.documentElement.hasAttribute('data-theme-arrival'),light);
  const name=locale==='ru'?row.russian:contentName('monsters',row.token.name,locale),mountName=row.mount?(locale==='ru'?row.russianMount:contentName('monsters',row.mount.name,locale)):null;
  const accessible=row.mount?translate(locale,'{rider} on {mount}: details',{rider:locale==='ru'?name:row.token.name,mount:locale==='ru'?mountName:row.mount.name}):translate(locale,'{name}: details',{name:locale==='ru'?name:row.token.name});
  const plate=page.getByRole('dialog',{name:accessible,exact:true});await plate.waitFor();assert.equal(await plate.locator('[data-plate-name]').textContent(),name);
  if(row.mount)assert.equal(await plate.locator('[data-plate-mount-name]').textContent(),translate(locale,'Riding {mount}',{mount:mountName}));
  else assert.equal(await plate.locator('[data-plate-mount-name]').count(),0);
  assert.equal(await page.evaluate(()=>window.unchanged()),true);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const bounds=await plate.boundingBox();assert.ok(bounds.x>=-1&&bounds.x+bounds.width<=width+1,`${width}/${locale}/${index}: plate fits`);
  checks.push({width,locale,light,index,name,mountName});
  if(locale==='ru'&&light&&index===6)await page.screenshot({path:folder+'/'+width+'-ru-light.png'});
 }
 assert.deepEqual(errors,[]);fs.writeFileSync(folder+'/result.json',JSON.stringify({checks,errors},null,2));
 console.log(JSON.stringify({cases:cases.length,renders:checks.length,authoredPcNpcAndMountNamesPreserved:true,canonicalTokensUnchanged:true,apiCalls:0,consoleErrors:errors.length,folder}));
}finally{await browser.close();await server.stop()}
