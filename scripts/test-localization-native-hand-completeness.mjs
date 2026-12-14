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
const {deriveMonsterHand,monsterCalls}=await import("../src/lib/battlemap/monster-hand.ts");
const {getEntryDetail}=await import("../src/lib/content/index.ts"),{parseMonster}=await import("../src/lib/bestiary/statblock.ts"),{enemyActionsView}=await import("../src/lib/dm/enemy-actions-view.ts");
const {translate}=await import("../src/lib/i18n/translate.ts");close=(await import("../src/lib/db/core.ts")).closeDatabaseForRestore;
const hash=value=>createHash("sha256").update(value).digest("hex"),t=(key,vars)=>translate("ru",key,vars);
const mechanics=card=>Object.fromEntries(Object.entries(card).filter(([key])=>!["name","description","rules","resourceLabel","conditionLabel","disabledLabel"].includes(key)));
const encounter={id:"synthetic-encounter",campaignId:"synthetic-campaign",orderReady:true,order:[{kind:"pc",characterId:"synthetic-pc",userId:"synthetic-user",name:"Captain_Willow",initiative:15},{kind:"enemy",enemyId:"synthetic-enemy",name:"Authored vampire",initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:"fight",status:"active",sides:{},reactionsUsed:[],turnBudget:null,legendary:{pools:{},lair:false,lairUsedRound:0}};
assert.equal(enemyActionRules({traits:[]}),undefined);
assert.equal(monsterSectionLine("A","  a\n b  ","Legendary action"),"Legendary action: A. a b");


const {monsterHandDisplay}=await import('../src/lib/i18n/monster-hand-display-logic.ts');
const {cardDiceText,cardRangeText,cardRollText,conditionWord}=await import('../src/lib/battlemap/hand-display.ts');
const require=createRequire(import.meta.url);
const Database=require('better-sqlite3-multiple-ciphers'),fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if(fixture){assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));
const initial=hash(fs.readFileSync(fixture));const db=new Database(fixture,{readonly:true,fileMustExist:true});const slugs=db.prepare('select slug from monsters order by slug').all().map(row=>row.slug);db.close();
t.locale='ru';
const canonicalSeen=new Set();
const rows=[],counts={creatures:0,cards:0,abilityCards:0,translatedAbilities:0,englishCards:0,englishManual:0},all=[];
for(const slug of slugs){
 const entry=getEntryDetail('monsters',slug);if(canonicalSeen.has(entry.slug))continue;canonicalSeen.add(entry.slug);const canonicalSlug=entry.slug;const stats=parseMonster(entry.data,typeof entry.data.cr==='number'?entry.data.cr:1);
 const enemy={id:'synthetic-enemy',encounterId:encounter.id,campaignId:encounter.campaignId,slug:canonicalSlug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:stats.cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
 const actions=enemyActionsView(encounter,enemy),publicEnemy={id:enemy.id,name:enemy.displayName,slug:canonicalSlug,status:enemy.status,conditions:[],actions,actionRules:enemyActionRules(stats)};
 const cards=deriveMonsterHand(t,publicEnemy,{legendaryCards:true,enemyActions:true}),shown=monsterHandDisplay(cards,publicEnemy,'ru');counts.creatures++;counts.cards+=cards.length;
 const snapshot=JSON.stringify({enemy,cards});
 for(const [index,card]of cards.entries()){
  const after=shown.cards[index];assert.deepEqual(mechanics(after),mechanics(card));assert.strictEqual(after.intent,card.intent);assert.deepEqual(monsterCalls(after,['synthetic-target']),monsterCalls(card,['synthetic-target']));const fields={name:after.name,rules:after.rules,description:after.description??'',resource:after.resourceLabel??after.resource,disabled:after.disabledLabel??after.disabled??'',condition:after.conditionLabel??conditionWord(after.condition,t,'ru'),dice:cardDiceText(after,'ru'),range:cardRangeText(after,'ru'),roll:cardRollText(after,'ru')};
  const english=Object.fromEntries(Object.entries(fields).filter(([,value])=>/[A-Za-z]{2,}/.test(value.replaceAll(publicEnemy.name,'').replace(/\b\d*d\d+(?:\s*[+-]\s*\d+)?\b/gi,''))));
  if(card.intent.card==='monster'&&card.intent.action==='ability'){counts.abilityCards++;if(after.name!==card.name)counts.translatedAbilities++;}
  if(Object.keys(english).length){counts.englishCards++;rows.push({slug:canonicalSlug,document:entry.documentSlug,action:card.intent.action,english,canonical:card,displayed:after,enemy:publicEnemy});}
 }
 for(const [index,line]of shown.manual.entries())if(/[A-Za-z]{2,}/.test(line)){counts.englishManual++;all.push({slug:canonicalSlug,document:entry.documentSlug,english:actions.manual[index],displayed:line});}
 assert.equal(JSON.stringify({enemy,cards}),snapshot);
}
assert.equal(hash(fs.readFileSync(fixture)),initial);assert.equal(initial,'f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c');
assert.equal(counts.creatures,2907);assert.equal(counts.cards,11455);assert.equal(counts.abilityCards,2767);assert.equal(counts.translatedAbilities,2767);
assert.equal(counts.englishCards,0,JSON.stringify(rows.map(row=>({slug:row.slug,fields:row.english}))));assert.equal(counts.englishManual,0,JSON.stringify(all));
if(process.env.OGM_NATIVE_HAND_COMPLETENESS_PROOF)fs.writeFileSync(process.env.OGM_NATIVE_HAND_COMPLETENESS_PROOF,JSON.stringify({publicPackSha256:initial,counts,rows,manual:all},null,2)+'\n');console.log(JSON.stringify({scope:'Fresh native UI projections; resource,refusal,condition,dice,range,roll,name and full/compact prose. Authored actor names and dice notation excluded only from display checks.',...counts}));
}
