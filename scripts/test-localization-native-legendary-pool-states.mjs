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
const encounter={id:"synthetic-encounter",campaignId:"synthetic-campaign",orderReady:true,order:[{kind:"pc",characterId:"synthetic-pc",userId:"synthetic-user",name:"Captain_Willow",initiative:15},{kind:"enemy",enemyId:"synthetic-enemy",name:"Authored vampire",initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:"fight",status:"active",sides:{},reactionsUsed:[],turnBudget:null,legendary:{pools:{},lair:false,lairUsedRound:0}};
assert.equal(enemyActionRules({traits:[]}),undefined);
assert.equal(monsterSectionLine("A","  a\n b  ","Legendary action"),"Legendary action: A. a b");


const {monsterHandDisplay}=await import('../src/lib/i18n/monster-hand-display-logic.ts');
const {conditionWord}=await import('../src/lib/battlemap/hand-display.ts');
const require=createRequire(import.meta.url);
const Database=require('better-sqlite3-multiple-ciphers'),fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if(fixture){assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));
const initial=hash(fs.readFileSync(fixture));const db=new Database(fixture,{readonly:true,fileMustExist:true});const slugs=db.prepare('select slug from monsters order by slug').all().map(row=>row.slug);db.close();
t.locale='ru';
const canonicalSeen=new Set();

const {legendaryProfile,freshPool}=await import('../src/lib/dm/legendary-logic.ts');
const counts={creatures:0,legendaryCreatures:0,poolStates:0,cards:0,disabledCards:0,englishCards:0};const failures=[],browserCases=[],categories=new Set();let negativeCases=0;
for(const slug of slugs){
 const entry=getEntryDetail('monsters',slug);if(canonicalSeen.has(entry.slug))continue;canonicalSeen.add(entry.slug);const stats=parseMonster(entry.data,typeof entry.data.cr==='number'?entry.data.cr:1);counts.creatures++;
 const profile=legendaryProfile(stats);if(!profile)continue;counts.legendaryCreatures++;
 const enemy={id:'synthetic-enemy',encounterId:encounter.id,campaignId:encounter.campaignId,slug:entry.slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:stats.cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
 for(let left=0;left<profile.actionsPerRound;left++){
  const current=structuredClone(encounter);current.legendary.pools={[enemy.id]:{...freshPool(profile),actions:left}};const actions=enemyActionsView(current,enemy),publicEnemy={id:enemy.id,name:enemy.displayName,slug:entry.slug,status:enemy.status,conditions:[],actions,actionRules:enemyActionRules(stats)};
  const cards=deriveMonsterHand(t,publicEnemy,{legendaryCards:true,enemyActions:true}).filter(card=>card.intent.action==='legendary'),shown=monsterHandDisplay(cards,publicEnemy,'ru');counts.poolStates++;
  if(left===0)assert.equal(cards.length,0,'Exhausted legendary pools offer no legendary cards');
  for(const[index,card]of cards.entries()){
   const after=shown.cards[index];counts.cards++;if(card.disabled)counts.disabledCards++;
   assert.equal(after.disabled,card.disabled);assert.equal(after.spent,card.spent);assert.equal(after.resource,card.resource);assert.strictEqual(after.intent,card.intent);assert.deepEqual(monsterCalls(after,['synthetic-target']),monsterCalls(card,['synthetic-target']));
   if(card.disabled){
    const option=publicEnemy.actions.legendary.options.find(option=>option.name===card.intent.legendary);assert.ok(after.disabledLabel);assert.ok(after.disabledLabel.includes(String(left)));assert.ok(after.disabledLabel.includes(String(option.cost)));
    for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(monsterHandDisplay([card],publicEnemy,locale).cards[0],card);
    const edited=structuredClone(publicEnemy),option2=edited.actions.legendary.options.find(option=>option.name===card.intent.legendary);option2.refusal+=' My authored note';const next=deriveMonsterHand(t,edited,{legendaryCards:true}).find(next=>next.id===card.id);assert.ok(next);const literal=monsterHandDisplay([next],edited,'ru').cards[0];assert.equal(literal.disabledLabel,undefined);assert.equal(literal.disabled,option2.refusal);negativeCases++;
    const category=JSON.stringify([entry.documentSlug,option.cost,Boolean(card.intent.use)]);if(!categories.has(category)){categories.add(category);browserCases.push({slug:entry.slug,left,cost:option.cost,document:entry.documentSlug,enemy:publicEnemy,canonical:card,expected:after});}
   }

   const fields={name:after.name,rules:after.rules,description:after.description??'',resource:after.resourceLabel??after.resource,disabled:after.disabledLabel??after.disabled??'',condition:after.conditionLabel??conditionWord(after.condition,t,'ru')};
   const english=Object.fromEntries(Object.entries(fields).filter(([,value])=>/[A-Za-z]{2,}/.test(value.replaceAll(publicEnemy.name,'').replace(/\b\d*d\d+(?:\s*[+-]\s*\d+)?\b/gi,''))));
   if(Object.keys(english).length){counts.englishCards++;failures.push({slug:entry.slug,left,english,canonical:card,displayed:after,enemy:publicEnemy});}
  }
 }
}
assert.equal(hash(fs.readFileSync(fixture)),initial);assert.equal(initial,'f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c');assert.deepEqual(counts,{creatures:2907,legendaryCreatures:214,poolStates:599,cards:1318,disabledCards:321,englishCards:0},JSON.stringify(failures.map(row=>({slug:row.slug,fields:row.english}))));assert.equal(negativeCases,321);
if(process.env.OGM_LEGENDARY_POOL_STATES_PROOF)fs.writeFileSync(process.env.OGM_LEGENDARY_POOL_STATES_PROOF,JSON.stringify({counts,failures,negativeCases,publicPackSha256:initial,browserCases},null,2)+'\n');console.log(JSON.stringify({counts,negativeCases,browserCases:browserCases.length}));
}
