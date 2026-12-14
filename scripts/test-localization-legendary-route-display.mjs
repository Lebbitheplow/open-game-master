import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { createRequire, register } from "node:module";
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"ogm-full-action-rules-"));
process.env.ODM_ENV_FILE=path.join(dir,"absent.env");process.env.SQLITE_DB_PATH=path.join(dir,"test.sqlite");process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString("hex");
globalThis.fetch=async()=>{throw new Error("This display profile must not call network services")};
let close=()=>{};process.once("exit",()=>{close();fs.rmSync(dir,{recursive:true,force:true})});
register("./lib/register-alias.mjs",import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const {enemyActionRules}=await import("../src/lib/bestiary/action-rules.ts"),{monsterSectionLine}=await import("../src/lib/bestiary/section-line.ts");
const {monsterHandCardDisplay}=await import("../src/lib/i18n/monster-hand-display-logic.ts"),{deriveMonsterHand,monsterCalls}=await import("../src/lib/battlemap/monster-hand.ts");
const {getEntryDetail}=await import("../src/lib/content/index.ts"),{parseMonster}=await import("../src/lib/bestiary/statblock.ts"),{enemyActionsView}=await import("../src/lib/dm/enemy-actions-view.ts");
const {publicEncounter}=await import("../src/lib/db/encounter-view.ts"),{translate}=await import("../src/lib/i18n/translate.ts");close=(await import("../src/lib/db/core.ts")).closeDatabaseForRestore;
const hash=value=>createHash("sha256").update(value).digest("hex"),t=(key,vars)=>translate("ru",key,vars);
const mechanics=card=>Object.fromEntries(Object.entries(card).filter(([key])=>!["name","description","rules"].includes(key)));
const encounter={id:"synthetic-encounter",campaignId:"synthetic-campaign",orderReady:true,order:[{kind:"pc",characterId:"synthetic-pc",userId:"synthetic-user",name:"Captain_Willow",initiative:15},{kind:"enemy",enemyId:"synthetic-enemy",name:"Authored vampire",initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:"fight",status:"active",sides:{},reactionsUsed:[],turnBudget:null,legendary:{pools:{},lair:false,lairUsedRound:0}};

const review=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.45.2/legendary-route-display-review.json',import.meta.url)));
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
assert.equal(review.entries.length,17);assert.equal(review.counts.newFullSourcePaths,1);
let checked=0,negative=0,commands=0;
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
 for(const row of review.entries){
  const entry=getEntryDetail('monsters',row.slug),stats=parseMonster(entry.data,entry.data.cr),enemy={id:'synthetic-enemy',encounterId:encounter.id,campaignId:encounter.campaignId,slug:row.slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:entry.data.cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
  const actions=enemyActionsView(encounter,enemy),shown={id:enemy.id,name:enemy.displayName,slug:row.slug,status:'alive',conditions:[],actions,actionRules:enemyActionRules(stats)};
  const cards=deriveMonsterHand(t,shown,{legendaryCards:true}),card=cards.find(x=>x.name===row.canonicalName&&x.intent.action==='legendary');assert.ok(card,row.canonicalName);
  const snapshot=JSON.stringify({shown,card}),after=monsterHandCardDisplay(card,shown,'ru');assert.notStrictEqual(after,card);assert.equal(after.name,row.russianName);assert.equal(hash(after.description),row.russianFullTextSha256);assert.equal(after.rules,row.russianRules);assert.deepEqual(mechanics(after),mechanics(card));assert.strictEqual(after.intent,card.intent);
  for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(monsterHandCardDisplay(card,shown,locale),card);
  for(const field of ['name','description','rules','damage','range','toHit']){const changed={...card,[field]:typeof card[field]==='number'?card[field]+1:String(card[field])+' Authored.'};assert.strictEqual(monsterHandCardDisplay(changed,shown,'ru'),changed);negative++;}
  assert.strictEqual(monsterHandCardDisplay(card,{...shown,slug:'homebrew:'+row.slug},'ru'),card);negative++;
  const wrongCost=structuredClone(shown);wrongCost.actions.legendary.options.find(x=>x.name===row.option).cost++;assert.strictEqual(monsterHandCardDisplay(card,wrongCost,'ru'),card);negative++;
  const badIntent={...card,intent:{...card.intent,legendary:'My action'}};assert.strictEqual(monsterHandCardDisplay(badIntent,shown,'ru'),badIntent);negative++;
  const {legendaryCard}=await import('../src/lib/battlemap/monster-hand-legendary.ts');
  if(card.intent.use){
   for(const mutate of [route=>{route.attack.toHit++},route=>{route.attack.damage='99d20'},route=>{route.attack.type='fire'},route=>{route.attack.swings.push('My attack')},route=>{route.how='My authored instructions'},route=>{route.target='many'},route=>{route.pick='all'}]){
    const edited=structuredClone(shown),option=edited.actions.legendary.options.find(x=>x.name===row.option),route=option.routes.find(x=>x.use===card.intent.use);mutate(route);const editedCard=legendaryCard(edited,edited.actions.legendary,option,route,t);assert.strictEqual(monsterHandCardDisplay(editedCard,edited,'ru'),editedCard);negative++;
   }
  }else if(row.slug==='ur-otyugh-a5e'){
   assert.strictEqual(monsterHandCardDisplay(card,{...shown,actionRules:undefined},'ru'),card);negative++;
   const edited=structuredClone(shown);edited.actionRules.legendary.forEach(x=>x.desc+=' My rule.');assert.strictEqual(monsterHandCardDisplay(card,edited,'ru'),card);negative++;
   for(const field of ['dc','damage','save']){const edited=structuredClone(shown),option=edited.actions.legendary.options.find(x=>x.name===row.option),route=option.routes[0];route.ability[field]=field==='dc'?99:field==='damage'?'99d20':'wis';const editedCard=legendaryCard(edited,edited.actions.legendary,option,route,t);assert.strictEqual(monsterHandCardDisplay(editedCard,edited,'ru'),editedCard);negative++;}
  }
  for(const targets of [[],['synthetic-target'],['first','second']]){assert.deepEqual(monsterCalls(after,targets,'none',new Set(),{square:{x:2,y:3},spell:'Fireball'}),monsterCalls(card,targets,'none',new Set(),{square:{x:2,y:3},spell:'Fireball'}));commands++;}
  assert.equal(JSON.stringify({shown,card}),snapshot);checked++;
 }
 assert.equal(checked,17);assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
}
console.log(JSON.stringify({sourceBoundCards:review.entries.length,checked,negative,commands,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
