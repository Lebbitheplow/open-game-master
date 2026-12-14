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

const {legendaryProfile}=await import('../src/lib/dm/legendary-logic.ts');
const {legendaryRoutes}=await import('../src/lib/dm/legendary-route-logic.ts');
const {findMonsterAbility,spendAbility}=await import('../src/lib/dm/monster-abilities.ts');
const {turnKey}=await import('../src/lib/db/encounters.ts');
let negativeCases=0;const browserCases=[];const counts={creatures:0,legendaryCreatures:0,limitedRoutes:0,healRoutes:0,emptySpellRoutes:0,states:0,blocked:0,englishCards:0},rows=[],all=[];
for(const slug of slugs){
 const entry=getEntryDetail('monsters',slug);if(canonicalSeen.has(entry.slug))continue;canonicalSeen.add(entry.slug);counts.creatures++;
 const stats=parseMonster(entry.data,typeof entry.data.cr==='number'?entry.data.cr:1),profile=legendaryProfile(stats);if(!profile?.actions.length)continue;counts.legendaryCreatures++;
 const stored={id:'synthetic-enemy',encounterId:encounter.id,campaignId:encounter.campaignId,slug:entry.slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:stats.cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
 for(const option of profile.actions)for(const route of legendaryRoutes(stats,option)){
  const states=[],save=route.steps.find(step=>step.kind==='save'),ability=save?findMonsterAbility(stats,save.ability):null;
  if(ability&&(ability.recharge||ability.perDay||ability.perRest||ability.rechargeSpecial||ability.oncePer||ability.partOf)){
   counts.limitedRoutes++;let ledger;for(let i=0;i<(ability.perDay??1);i++)ledger=spendAbility(ability,ledger,{turn:turnKey(encounter),round:encounter.round});
   states.push({state:'ability-spent',ledger},{state:'ability-spent-next-turn',ledger,turnIndex:1},{state:'ability-spent-next-round',ledger,round:3});
  }
  if(route.steps[0]?.kind==='heal'){counts.healRoutes++;for(const condition of ['chill touch','tetanus','negative energy','cursed (mummy rot)','lanced wound','suffocating'])states.push({state:'heal-blocked:'+condition,conditions:[condition],currentHp:condition==='suffocating'?0:200});}
  if(route.steps.some(step=>step.kind==='spell')){counts.emptySpellRoutes++;states.push({state:'empty-spells',emptySpells:true});}
  for(const state of states){
   const current=structuredClone(encounter);if(state.round)current.round=state.round;if(state.turnIndex)current.turnIndex=state.turnIndex;if(state.ledger)current.legendary.abilities={[stored.id]:state.ledger};
   const source=structuredClone(stored);if(state.conditions)source.conditions=state.conditions;if(state.currentHp!==undefined)source.currentHp=state.currentHp;if(state.emptySpells){source.stats.spellcasting={spells:[]};source.stats.spells=[];}
   const actions=enemyActionsView(current,source),enemy={id:source.id,name:source.displayName,slug:source.slug,status:source.status,conditions:source.conditions,actions,actionRules:enemyActionRules(source.stats)};
   const cards=deriveMonsterHand(t,enemy,{legendaryCards:true}).filter(card=>card.intent.action==='legendary'&&card.intent.legendary===option.name&&(!card.intent.use||card.intent.use===route.use));
   for(const canonical of cards){const displayed=monsterHandDisplay([canonical],enemy,'ru').cards[0];counts.states++;if(canonical.disabled)counts.blocked++;
    const fields={name:displayed.name,rules:displayed.rules,description:displayed.description??'',disabled:displayed.disabledLabel??displayed.disabled??''};const english=Object.fromEntries(Object.entries(fields).filter(([,v])=>/[A-Za-z]{2,}/.test(v.replaceAll(enemy.name,'').replace(/\b\d*d\d+(?:\s*[+-]\s*\d+)?\b/gi,''))));
    assert.equal(displayed.disabled,canonical.disabled);assert.equal(displayed.spent,canonical.spent);assert.strictEqual(displayed.intent,canonical.intent);assert.deepEqual(monsterCalls(displayed,['synthetic-target']),monsterCalls(canonical,['synthetic-target']));
    const machine=card=>Object.fromEntries(Object.entries(card).filter(([field])=>!['name','rules','description','disabledLabel'].includes(field)));assert.deepEqual(machine(displayed),machine(canonical));
    for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(monsterHandDisplay([canonical],enemy,locale).cards[0],canonical);
    for(const field of ['name','rules','description']){const authored={...canonical,[field]:'My authored text'};assert.strictEqual(monsterHandDisplay([authored],enemy,'ru').cards[0],authored);negativeCases++;}
    const unknown=structuredClone(enemy),cut=unknown.actions.legendary.options.find(option=>option.name===canonical.intent.legendary),held=cut.routes.find(route=>route.use===(canonical.intent.use??cut.routes[0].use));held.refusal+=' My authored reason';const authored=deriveMonsterHand(t,unknown,{legendaryCards:true}).find(card=>card.id===canonical.id);assert.ok(authored);assert.strictEqual(monsterHandDisplay([authored],unknown,'ru').cards[0],authored);negativeCases++;
    browserCases.push({slug:entry.slug,document:entry.documentSlug,state:state.state,enemy,canonical,expected:displayed});
    const row={slug:entry.slug,document:entry.documentSlug,state:state.state,enemy,canonical,displayed,english};all.push(row);if(Object.keys(english).length){counts.englishCards++;rows.push(row);}
   }
  }
 }
}

assert.equal(hash(fs.readFileSync(fixture)),initial);assert.equal(initial,'f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c');assert.deepEqual(counts,{creatures:2907,legendaryCreatures:208,limitedRoutes:13,healRoutes:1,emptySpellRoutes:16,states:48,blocked:48,englishCards:0},JSON.stringify(rows.map(row=>({slug:row.slug,state:row.state,english:row.english}))));assert.equal(negativeCases,192);assert.equal(browserCases.length,48);
if(process.env.OGM_NATIVE_LEGENDARY_RESOURCE_PROOF)fs.writeFileSync(process.env.OGM_NATIVE_LEGENDARY_RESOURCE_PROOF,JSON.stringify({counts,negativeCases,publicPackSha256:initial,browserCases},null,2)+'\n');console.log(JSON.stringify({counts,negativeCases,canonicalCallsAndDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
}
