// Real MonsterHand, real server-generated public projections; synthetic
// capabilities/invoke API and no campaign database or provider services.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { freePort, launchBrowser, serveFolder } from "./lib.mjs";
const root=path.resolve(import.meta.dirname,"../.."),folder=fs.mkdtempSync(path.join(os.tmpdir(),"ogm-monster-hand-ui-"));
const abilityMode=process.argv.includes('--abilities'),attackMode=process.argv.includes('--attacks'),fullRulesMode=process.argv.includes('--full-rules'),vampiresOnly=process.argv.includes('--vampires-only');
const nativeNormalizationMode=process.argv.includes('--native-normalization');
const nativeOptionsMode=process.argv.includes('--native-options');
const nativeInputsMode=process.argv.includes('--native-inputs');
const nativeManualMode=process.argv.includes('--native-manual');
const nativeAbilityInputsMode=process.argv.includes('--native-ability-inputs');
const nativeLegendaryMode=process.argv.includes('--native-legendary');
const actionRefusalsMode=process.argv.includes('--action-refusals');
const legendaryPoolsMode=process.argv.includes('--legendary-pools');
const nativeLairMode=process.argv.includes('--native-lair');
const nativeAliasesMode=process.argv.includes('--native-aliases');
const legendaryResourcesMode=process.argv.includes('--legendary-resources');
assert.ok([nativeNormalizationMode,nativeOptionsMode,nativeInputsMode,nativeManualMode,nativeAbilityInputsMode,nativeLegendaryMode,actionRefusalsMode,legendaryPoolsMode,nativeLairMode,nativeAliasesMode,legendaryResourcesMode].filter(Boolean).length<=1);
assert.ok(!vampiresOnly||fullRulesMode);
assert.ok([attackMode,abilityMode,fullRulesMode].filter(Boolean).length<=1);
const targetMode=attackMode||abilityMode;
const proofPath=abilityMode?process.env.OGM_ABILITY_HAND_PROOF:fullRulesMode?process.env.OGM_FULL_ACTION_RULES_PROOF:attackMode?process.env.OGM_ATTACK_HAND_PROOF:process.env.OGM_PROJECTION_PROOF;
assert.ok(proofPath,"Run the source profile with OGM_PROJECTION_PROOF first");
const proof=JSON.parse(fs.readFileSync(proofPath));
if(legendaryResourcesMode){
 assert.ok(fullRulesMode&&!attackMode&&!abilityMode);
 assert.deepEqual(proof.counts,{creatures:2907,legendaryCreatures:208,limitedRoutes:13,healRoutes:1,emptySpellRoutes:16,states:48,blocked:48,englishCards:0});assert.equal(proof.negativeCases,192);assert.equal(proof.browserCases.length,48);
}
else if(nativeLairMode){
 assert.ok(fullRulesMode&&!attackMode&&!abilityMode);
 assert.equal(proof.nativeCards,72);assert.equal(proof.negativeCases,504);assert.equal(proof.reviewNegatives,9);assert.equal(proof.permissionCases,100);
 assert.ok(proof.blockedStates>=240);assert.equal(proof.browserCases.filter(row=>!row.canonical.disabled).length,72);
}
else if(nativeAliasesMode){
 assert.equal(proof.aliasCases,300);assert.equal(proof.cardsChecked,1050);assert.equal(proof.negativeCases,2100);assert.equal(proof.reviewNegatives,7);assert.equal(proof.browserCases.length,10);
 proof.browserCases=proof.browserCases.filter(row=>row.canonical.intent.action===(abilityMode?'ability':attackMode?'attack':'legendary'));
 assert.ok(proof.browserCases.length>0);
}
else if(legendaryPoolsMode){
 assert.ok(fullRulesMode&&!attackMode&&!abilityMode);
 assert.deepEqual(proof.counts,{creatures:2907,legendaryCreatures:214,poolStates:599,cards:1318,disabledCards:321,englishCards:0});assert.equal(proof.negativeCases,321);assert.equal(proof.browserCases.length,18);
}
else if(actionRefusalsMode){
 assert.ok(attackMode&&!fullRulesMode&&!abilityMode);
 assert.equal(proof.actionStates,24);assert.equal(proof.negativeCases,216);assert.equal(proof.browserCases.length,22);
}
else if(nativeLegendaryMode){
 assert.ok(fullRulesMode&&!attackMode&&!abilityMode);
 assert.equal(proof.nativeCards,13);assert.equal(proof.negativeCases,205);assert.equal(proof.browserCases.length,13);
}
else if(nativeAbilityInputsMode){
 assert.ok(abilityMode&&!attackMode&&!fullRulesMode);
 assert.equal(proof.nativeCards,3);assert.equal(proof.negativeCases,21);assert.equal(proof.reviewNegatives,6);assert.equal(proof.browserCases.length,3);
}
else if(nativeManualMode){
 assert.ok(attackMode&&!abilityMode&&!fullRulesMode);
 assert.equal(proof.manualLabels,59);assert.equal(proof.protectedCases,59);assert.equal(proof.browserCases.length,48);
}
else if(nativeInputsMode){
 assert.ok(attackMode&&!abilityMode&&!fullRulesMode);
 assert.equal(proof.sourceCards,34);assert.equal(proof.generatedCards,5);assert.equal(proof.protectedCases,448);assert.equal(proof.permissionCases,20);assert.equal(proof.browserCases.length,39);
}
else if(nativeOptionsMode){
 assert.ok(abilityMode&&!attackMode&&!fullRulesMode);
 assert.equal(proof.nativeCards,23);assert.equal(proof.negativeCases,161);assert.equal(proof.stateCases,4);assert.equal(proof.browserCases.length,27);
}
else if(nativeNormalizationMode){
 assert.ok(targetMode&&!fullRulesMode);
 assert.equal(proof.nativeCards,7);assert.equal(proof.protectedCases,36);assert.equal(proof.browserCases.length,7);
 proof.browserCases=proof.browserCases.filter(row=>row.canonical.intent.action===(abilityMode?'ability':'attack'));
 assert.equal(proof.browserCases.length,abilityMode?5:2);
}
else if(abilityMode){assert.equal(proof.translatedAbilities,2932);assert.equal(proof.translatedResources,1241);assert.equal(proof.browserCases.length,34);}
else if(fullRulesMode){assert.equal(proof.translated,800);assert.equal(proof.newlyTranslated,339);assert.equal(proof.browserCases.length,322)}
else if(attackMode){assert.equal(proof.translatedAttacks,5535);assert.equal(proof.browserCases.length,43)}
else{assert.equal(proof.changed,459);assert.equal(proof.browserCases.length,30)}
if(vampiresOnly){const slugs=new Set(['elder-vampire-a5e','vampire-assassin-a5e','vampire-mage-a5e','vampire-warrior-a5e']);proof.browserCases=proof.browserCases.filter(row=>slugs.has(row.slug));assert.equal(proof.browserCases.length,8)}
const caseSlugs=process.argv.find(value=>value.startsWith('--case-slugs='))?.slice('--case-slugs='.length).split(',');
if(caseSlugs){proof.browserCases=proof.browserCases.filter(row=>caseSlugs.includes(row.slug));assert.ok(proof.browserCases.length>0,'Selected sources must exist in the full validated proof');}
const commitOnly=process.argv.includes('--commit-only');
const reviewedRoutesOnly=process.argv.includes('--reviewed-routes');
if(reviewedRoutesOnly){
 assert.ok(fullRulesMode);
 const review=JSON.parse(fs.readFileSync(path.join(root,'docs/localization/upgrades/v0.45.2/legendary-route-display-review.json')));
 proof.browserCases=proof.browserCases.filter(row=>review.entries.some(item=>item.slug===row.slug&&item.canonicalName===row.canonical.name));
 assert.equal(proof.browserCases.length,17,'Every newly reviewed canonical card, including both selected weapon routes, must be present');
}
const out=path.join(folder,"built"),entry=path.join(folder,"entry.mjs");
fs.writeFileSync(entry,`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import '@/app/globals.css';import '@/lib/i18n/ru-catalog';import '@/lib/i18n/fr-catalog';
import {LocaleProvider,useT,writeLocaleChoice} from '@/lib/locale';import {writeThemeChoice,applyTheme} from '@/lib/theme-mode';
import {MonsterHand} from '@/app/campaigns/[campaignId]/MonsterHand';
import {deriveMonsterHand,monsterCalls} from '@/lib/battlemap/monster-hand';
const h=React.createElement,cases=${JSON.stringify(proof.browserCases)},targetMode=${JSON.stringify(targetMode)};
localStorage.setItem('odm.locale','ru');
let changeCase;
function Screen(){const t=useT(),[index,setIndex]=useState(0);changeCase=setIndex;const selected=cases[index];const encounter={id:'synthetic-encounter',status:'active',kind:'fight',round:2,orderReady:true,order:[{kind:'pc',characterId:'synthetic-pc',name:'Captain_Willow',initiative:15},{kind:'enemy',enemyId:'synthetic-enemy',name:'My own NPC',initiative:12}],turnIndex:0,enemies:[{...selected.enemy,health:'healthy',currentHp:200,maxHp:200,ac:20},...(selected.otherEnemies??[]),...(targetMode?[{id:'synthetic-target-enemy',name:'Authored target · Капитан Ива',status:'alive',health:'healthy',currentHp:20,maxHp:20,ac:12,conditions:[]}]:[])],sides:targetMode?{'synthetic-target-enemy':'party'}:{},enemiesDue:[]};
window.canonicalCalls=()=>{const card=deriveMonsterHand(t,selected.enemy,{legendaryCards:true}).find(row=>row.id===selected.canonical.id);return monsterCalls(card,targetMode?['synthetic-target-enemy']:[],'none',new Set(targetMode?['synthetic-target-enemy']:[]))};
return h('main',{'data-locale':t.locale,'data-case':index,style:{padding:12,maxWidth:960,margin:'auto',minWidth:0}},h(MonsterHand,{key:index,campaignId:'synthetic-campaign',sheets:[],encounter,genre:'fantasy'}));}
window.switchTest=(index,locale,light)=>{changeCase(index);writeThemeChoice(light?'light':'dark');applyTheme();writeLocaleChoice(locale)};
createRoot(document.getElementById('root')).render(h(LocaleProvider,{initialLocale:'ru'},h(Screen)));
`);
console.log(`Monster hand UI artifacts: ${folder}`);
await build({configFile:false,root,publicDir:false,logLevel:"error",resolve:{alias:{"@":path.join(root,"src")},dedupe:["react","react-dom"]},define:{"process.env.NODE_ENV":'"production"',"process.env":'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry,formats:["es"],fileName:()=>"fixture.js",cssFileName:"fixture"}}});
fs.writeFileSync(path.join(out,"index.html"),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const name of fs.readdirSync(path.join(root,"public")))if(!fs.existsSync(path.join(out,name)))fs.symlinkSync(path.join(root,"public",name),path.join(out,name));
const server=await serveFolder(out,await freePort()),browser=await launchBrowser({app:false}),errors=[],calls=[],checks=[];
const capabilities={language:'en',story:{configured:false,reachable:false},utility:{configured:false},images:{configured:false,reachable:false,backend:'none'},tts:{configured:false,reachable:false,provider:'off'},stt:{configured:false,backend:'none'},voice:{enabled:false,mode:'off'},features:{enemyActions:true,legendaryCards:true}};
try{
 const context=await browser.newContext({reducedMotion:"reduce",viewport:{width:320,height:900}}),page=await context.newPage();
 page.on("pageerror",error=>errors.push(String(error)));page.on("console",message=>{if(message.type()==="error")errors.push(message.text())});
 await page.route("**/api/**",route=>{
  const request=route.request(),pathname=new URL(request.url()).pathname;
  if(pathname==='/api/capabilities')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(capabilities)});
  if(pathname==='/api/campaigns/synthetic-campaign/dm/invoke'&&request.method()==='POST'){calls.push(request.postDataJSON());return route.fulfill({status:200,contentType:'application/json',body:'{"ok":true}'})}
  errors.push(`Unexpected API ${pathname}`);return route.fulfill({status:400,body:'{}'});
 });
 await page.goto(server.base);await page.locator('main[data-locale="ru"]').waitFor();
 for(const width of commitOnly?[]:[320,375,768,1440])for(const locale of ['ru','en','fr'])for(const light of [false,true])for(const[index,row]of proof.browserCases.entries()){
  await page.setViewportSize({width,height:900});await page.evaluate(({index,locale,light})=>window.switchTest(index,locale,light),{index,locale,light});
  await page.locator(`main[data-case="${index}"][data-locale="${locale}"]`).waitFor();
  await page.waitForFunction(light=>document.documentElement.dataset.theme===(light?'light':'dark')&&!document.documentElement.hasAttribute('data-theme-arrival'),light);
  const card=page.locator(`[data-card-id=${JSON.stringify(row.canonical.id)}]`);await card.waitFor();
  const name=locale==='ru'?row.expected.name:(row.localeCards?.[locale]?.name??row.canonical.name);
  assert.equal(await card.locator('.hand-name').innerText(),name);
  if(abilityMode)assert.equal(await card.locator('.hand-resource').innerText(),locale==='ru'?(row.expected.resourceLabel??row.canonical.resource):row.canonical.resource);
  if(locale==='ru'){
   assert.equal(await card.locator('.hand-rules').textContent(),row.expected.rules);
   const facts=(await card.locator('.hand-dice, .hand-range, .hand-roll').allTextContents()).join(' ');
   assert.doesNotMatch(facts,/\b(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder|untyped|STR|DEX|CON|INT|WIS|CHA|ft)\b/,`${row.slug}: structured numeric and type cells are localized`);
   if(targetMode&&row.expected.conditionLabel)assert.equal(await card.locator('.hand-cond').textContent(),row.expected.conditionLabel);
  }
  if(targetMode&&row.enemy.actions.manual.length)assert.equal(await page.locator('[data-monster-manual]').getAttribute('title'),(locale==='ru'?row.expectedManual:row.enemy.actions.manual).join(', '));
  if(row.canonical.disabled){
   const reason=locale==='ru'?(row.expected.disabledLabel??row.canonical.disabled):row.canonical.disabled;
   assert.equal(await card.getAttribute('aria-disabled'),'true');assert.ok((await card.getAttribute('aria-label')).includes(reason));
   // aria-disabled cards deliberately remain keyboard reachable to explain
   // the refusal. Playwright click treats aria-disabled as inert.
   await card.focus();await card.press('Enter');
   assert.equal(await page.locator('p[role="status"]').innerText(),reason);
   assert.equal(await page.locator('.hand-aim').count(),0,'Reading a blocked card must never open an action');
   assert.equal(calls.length,0);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   checks.push({width,locale,light,slug:row.slug,option:row.canonical.name,state:row.state??'parent-not-used',disabled:true});
   if(index===proof.browserCases.length-1)await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}.png`),fullPage:true});
   continue;
  }
  // Desktop fans intentionally overlap. Keyboard selection is a real
  // supported interaction; the phone rail is checked through real clicks.
  if(width>=640){await card.focus();await card.press('Enter')}else await card.click();
  const aiming=page.locator('.hand-aim');await aiming.waitFor();
  assert.ok((await aiming.innerText()).includes(name));
  if(locale==='ru'&&row.expected.save){const saveRow=aiming.locator('.hand-row').filter({has:page.locator('.hand-row-value[data-tone="save"]')});assert.equal(await saveRow.locator('.hand-row-key').innerText(),'СПАСБРОСОК');}
  if(abilityMode&&row.canonical.resource)assert.ok((await aiming.innerText()).includes(locale==='ru'?(row.expected.resourceLabel??row.canonical.resource):row.canonical.resource),'The selected preview uses the same localized resource');
  const full=page.locator('[data-published-monster-rules]');
  if(locale==='ru'&&!targetMode){
   await full.waitFor();const normalize=value=>value.replace(/\s+/g,' ').trim();
   const emphasized=[...row.expected.description.matchAll(/(?<![\p{L}\p{N}])_([^_\n]+)_(?![\p{L}\p{N}])|(?<!\*)\*([^*\n]+)\*(?!\*)/gu)].map(match=>match[1]??match[2]);
   const expectedText=row.expected.description.replace(/(?<![\p{L}\p{N}])_([^_\n]+)_(?![\p{L}\p{N}])/gu,'$1').replace(/\*\*([^*]+)\*\*/g,'$1').replace(/\*([^*\n]+)\*/g,'$1').replace(/^[\t ]*-[\t ]+/gm,'');
   assert.equal(normalize(await full.innerText()),normalize(expectedText));
   assert.equal(await full.locator('ul > li').count(),(row.expected.description.match(/^[\t ]*-[\t ]+/gm)??[]).length,'Every published list option remains a separate complete item');
   const renderedEmphasis=await full.locator('em').allTextContents();
   for(const phrase of new Set(emphasized))assert.equal(renderedEmphasis.filter(text=>text===phrase).length,emphasized.filter(text=>text===phrase).length,'Published italic wording must render as emphasis without losing text');
   assert.doesNotMatch(await full.innerText(),/to hit|The dragon|The creature|saving throw/);
  }else assert.equal(await full.count(),0,'An ordinary attack never receives substituted published prose; other locales retain their upstream view');
  const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
  if(!fits){
   const overflow=await page.locator('body *').evaluateAll(nodes=>nodes.map(node=>({tag:node.tagName,classes:node.className,text:node.textContent.slice(0,160),left:node.getBoundingClientRect().left,right:node.getBoundingClientRect().right,width:node.getBoundingClientRect().width,scrollWidth:node.scrollWidth,clientWidth:node.clientWidth})).filter(row=>row.right>innerWidth+1||row.left< -1));
   fs.writeFileSync(path.join(folder,'overflow.json'),JSON.stringify({width,locale,light,slug:row.slug,overflow},null,2));await page.screenshot({path:path.join(folder,'overflow.png'),fullPage:true});
  }
  assert.ok(fits,`${width}/${locale}/${row.slug}: no page overflow`);
  assert.ok((await aiming.innerText()).includes(row.enemy.name),'The unchanged authored actor name stays in the preview');
  assert.equal(calls.length,0,'Rendering,picking and changing locale cannot play an action');
  checks.push({width,locale,light,slug:row.slug,option:row.canonical.name});
  if(index===proof.browserCases.length-1)await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}.png`)});
  // Return through the real Back control. A one-source rerun keeps the same
  // case index, so changing only the locale/theme must not leave the mobile
  // rail hidden behind the previously selected preview.
  await aiming.locator(':scope > div').last().locator('button').first().click();
  await aiming.waitFor({state:'hidden'});
  if(index===proof.browserCases.length-1&&locale==='fr'&&light)console.log(`${width}px: ${proof.browserCases.length}cases/ru-en-fr/both themes,${width>=640?'keyboard fan':'phone clicks'}`);
 }
 const first=proof.browserCases[0];
 if(!targetMode&&!fullRulesMode){assert.equal(first.canonical.intent.legendary,'Detect');assert.equal(first.canonical.target,'none')}
 for(const locale of fullRulesMode||actionRefusalsMode?[]:['ru','en','fr']){
  await page.setViewportSize({width:320,height:900});await page.evaluate(locale=>window.switchTest(0,locale,true),locale);
  await page.locator(`main[data-case="0"][data-locale="${locale}"]`).waitFor();
  const expected=await page.evaluate(()=>window.canonicalCalls());assert.equal(expected.length,1);
  if(attackMode)assert.equal(expected[0].args.attack,first.canonical.intent.attackName,'The translated attack name never enters the command');
  else if(abilityMode)assert.equal(expected[0].args.enemyAbility,first.canonical.intent.ability.name,'The translated ability name never enters the command');
  else assert.equal(expected[0].args.action,'Detect','The translated name never enters the command');
  const before=calls.length;await page.locator(`[data-card-id=${JSON.stringify(first.canonical.id)}]`).click();
  const aiming=page.locator('.hand-aim');await aiming.waitFor();
  if(targetMode)await aiming.getByRole('button',{name:/Authored target/}).click();
  await aiming.locator('button[aria-busy]').click();
  await aiming.waitFor({state:'hidden'});
  assert.deepEqual(calls.slice(before),expected.map(call=>({...call,hand:true})),`${locale}: real component sends the exact canonical calls`);
 }
 assert.equal(calls.length,fullRulesMode||actionRefusalsMode?0:3);assert.deepEqual(errors,[]);
 fs.writeFileSync(path.join(folder,'result.json'),JSON.stringify({checks,calls,errors},null,2));
 console.log(JSON.stringify({attackMode,abilityMode,fullRulesMode,vampiresOnly,cases:proof.browserCases.length,transitions:checks.length,widths:commitOnly?[320]:[320,375,768,1440],locales:['ru','en','fr'],fullRussianRulesVisibleOnPhone:!commitOnly&&!targetMode&&proof.browserCases.some(row=>!row.canonical.disabled),automaticActions:0,explicitCanonicalActions:calls.length,consoleErrors:errors.length,folder}));
}finally{await browser.close();await server.stop()}
