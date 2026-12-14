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

const {spendAbility,abilityFromLine}=await import('../src/lib/dm/monster-abilities.ts');
const {turnKey}=await import('../src/lib/db/encounters.ts');
const {sectionOfLine}=await import('../src/lib/bestiary/block-sections.ts');
const failures=[];const counts={creatures:0,limitedAbilities:0,secondarySaves:0,stateCards:0,englishCards:0};
for(const slug of slugs){
 const entry=getEntryDetail('monsters',slug);if(canonicalSeen.has(entry.slug))continue;canonicalSeen.add(entry.slug);const stats=parseMonster(entry.data,typeof entry.data.cr==='number'?entry.data.cr:1);
 const enemy={id:'synthetic-enemy',encounterId:encounter.id,campaignId:encounter.campaignId,slug:entry.slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:stats.cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
 const abilities=stats.specials?.length?stats.specials:(stats.traits??[]).filter(line=>sectionOfLine(line).section!=='lair').map(abilityFromLine).filter(Boolean);counts.creatures++;
 const seen=new Set();
 for(const ability of abilities){
  if(!ability.save||!ability.dc||ability.legendaryCost||seen.has(ability.name))continue;seen.add(ability.name);
  const states=[];
  if(ability.partOf){counts.secondarySaves++;const parent=abilities.find(value=>value.name===ability.partOf)??{name:ability.partOf};const ledger=spendAbility(parent,undefined,{turn:turnKey(encounter),round:encounter.round});states.push(['parent-used',ledger,0,2],['parent-used-other-turn',ledger,1,2],['parent-used-other-round',ledger,0,3]);}
  if(ability.recharge||ability.perDay||ability.perRest||ability.rechargeSpecial||ability.oncePer){counts.limitedAbilities++;let ledger;for(let i=0;i<(ability.perDay??1);i++)ledger=spendAbility(ability,ledger,{turn:turnKey(encounter),round:encounter.round});states.push(['resource-spent',ledger,0,2],['resource-spent-next-turn',ledger,1,2],['resource-spent-next-round',ledger,0,3]);}
  for(const[state,ledger,index,round]of states){
   const current=structuredClone(encounter);current.turnIndex=index;current.round=round;current.legendary.abilities={[enemy.id]:ledger};
   const actions=enemyActionsView(current,enemy),publicEnemy={id:enemy.id,name:enemy.displayName,slug:entry.slug,status:enemy.status,conditions:[],actions,actionRules:enemyActionRules(stats)};
   const cards=deriveMonsterHand(t,publicEnemy,{legendaryCards:true,enemyActions:true}),card=cards.find(row=>row.intent.action==='ability'&&row.name===ability.name);if(!card)continue;
   const shown=monsterHandDisplay([card],publicEnemy,'ru').cards[0];assert.equal(shown.disabled,card.disabled);assert.equal(shown.spent,card.spent);assert.strictEqual(shown.intent,card.intent);assert.deepEqual(monsterCalls(shown,['synthetic-target']),monsterCalls(card,['synthetic-target']));
   const fields={name:shown.name,resource:shown.resourceLabel??shown.resource,disabled:shown.disabledLabel??shown.disabled??'',condition:shown.conditionLabel??conditionWord(shown.condition,t,'ru')};
   const english=Object.fromEntries(Object.entries(fields).filter(([,value])=>/[A-Za-z]{2,}/.test(value.replaceAll(publicEnemy.name,'').replace(/\b\d*d\d+(?:\s*[+-]\s*\d+)?\b/gi,''))));counts.stateCards++;
   if(Object.keys(english).length){counts.englishCards++;failures.push({slug:entry.slug,name:ability.name,state,english,canonical:card,displayed:shown,enemy:publicEnemy});}
  }
 }
}
assert.equal(hash(fs.readFileSync(fixture)),initial);assert.equal(initial,'f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c');assert.deepEqual(counts,{creatures:2907,limitedAbilities:1118,secondarySaves:38,stateCards:3468,englishCards:0},JSON.stringify(failures.map(row=>({slug:row.slug,name:row.name,state:row.state,english:row.english}))));
if(process.env.OGM_NATIVE_ABILITY_STATES_PROOF)fs.writeFileSync(process.env.OGM_NATIVE_ABILITY_STATES_PROOF,JSON.stringify({counts,failures,publicPackSha256:initial},null,2)+'\n');console.log(JSON.stringify(counts));
}
