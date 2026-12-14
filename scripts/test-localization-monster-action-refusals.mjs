import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { register } from "node:module";
const directory=fs.mkdtempSync(path.join(os.tmpdir(),"ogm-native-hand-normalization-"));
process.env.ODM_ENV_FILE=path.join(directory,"absent.env");process.env.SQLITE_DB_PATH=path.join(directory,"test.sqlite");process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString("hex");
globalThis.fetch=async()=>{throw new Error("This display profile must not call network services")};
let close=()=>{};process.once("exit",()=>{close();fs.rmSync(directory,{recursive:true,force:true})});
register("./lib/register-alias.mjs",import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const {monsterHandDisplay}=await import("../src/lib/i18n/monster-hand-display-logic.ts");
const {deriveMonsterHand,monsterCalls}=await import("../src/lib/battlemap/monster-hand.ts");
const {enemyActionsView}=await import("../src/lib/dm/enemy-actions-view.ts");
const {parseMonster}=await import("../src/lib/bestiary/statblock.ts");
const {translate}=await import("../src/lib/i18n/translate.ts");
close=(await import("../src/lib/db/core.ts")).closeDatabaseForRestore;


const {monsterActionRefusalDisplay}=await import('../src/lib/i18n/monster-action-refusal-display-logic.ts');
const {CONDITION_EFFECTS}=await import('../src/lib/srd/condition-effects.ts');
const {ENEMY_TAKE_ACTIONS,recordEnemyTurn}=await import('../src/lib/dm/enemy-turn-logic.ts');
const t=(key,vars)=>translate('ru',key,vars);t.locale='ru';
const baseEncounter={orderReady:true,order:[{kind:'pc',characterId:'synthetic-pc',userId:'synthetic-user',name:'Captain_Willow',initiative:15},{kind:'enemy',enemyId:'synthetic-enemy',name:'My own NPC',initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:'fight',status:'active',legendary:{pools:{},lair:false,lairUsedRound:0}};
const stats=parseMonster({name:'My authored foe',actions:[{name:'My own attack',desc:'Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d6+2) bludgeoning damage.'}]},1);
const baseStored={id:'synthetic-enemy',encounterId:'synthetic-encounter',campaignId:'synthetic-campaign',slug:'homebrew:my-authored-foe',displayName:'Captain_Willow · Искра Лесная',maxHp:20,currentHp:20,ac:12,initiative:12,status:'alive',cr:1,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
const cases=[['dead',(encounter,enemy)=>enemy.status='dead'],['fled',(encounter,enemy)=>enemy.status='fled'],...['incapacitated','paralyzed','petrified','stunned','unconscious'].map(condition=>[condition,(encounter,enemy)=>enemy.conditions=[condition]]),...CONDITION_EFFECTS.filter(row=>row.noAction).flatMap(row=>row.match.map(condition=>[condition,(encounter,enemy)=>enemy.conditions=[condition]])),['surprised',(encounter,enemy)=>{encounter.round=1;encounter.surprisedIds=[enemy.id]}],['initiative',(encounter)=>encounter.orderReady=false],['acted',(encounter,enemy)=>encounter.legendary.acted={round:encounter.round,ids:[enemy.id]}],...ENEMY_TAKE_ACTIONS.map(action=>[action,(encounter,enemy)=>{encounter.legendary.acted={round:encounter.round,ids:[enemy.id]};recordEnemyTurn(encounter,enemy.id,{spentOn:action})}])];
let actionStates=0,negativeCases=0;const browserCases=[];
for(const[state,apply]of cases){
 const encounter=structuredClone(baseEncounter),stored=structuredClone(baseStored);apply(encounter,stored);
 const actions=enemyActionsView(encounter,stored),enemy={id:stored.id,name:stored.displayName,slug:stored.slug,status:stored.status,conditions:stored.conditions,actions};const reason=actions.refusal;assert.ok(reason,state);
 const label=monsterActionRefusalDisplay(reason,enemy,'ru');assert.ok(label,state);assert.ok(label.includes(enemy.name));assert.doesNotMatch(label.replaceAll(enemy.name,''),/[A-Za-z]{2,}/);
 const cards=deriveMonsterHand(t,enemy),card=cards.find(card=>card.intent.action==='attack');assert.ok(card);assert.equal(card.name,'My own attack');assert.equal(card.disabled,reason);
 const before=JSON.stringify({encounter,stored,enemy,cards}),shown=monsterHandDisplay([card],enemy,'ru').cards[0];assert.equal(shown.disabledLabel,label);assert.equal(shown.disabled,reason);assert.equal(shown.spent,card.spent);assert.equal(shown.name,card.name);assert.equal(shown.rules,card.rules);assert.strictEqual(shown.intent,card.intent);assert.deepEqual(monsterCalls(shown,['synthetic-target']),monsterCalls(card,['synthetic-target']));actionStates++;
 for(const locale of ['en','fr','es','de','zh']){assert.equal(monsterActionRefusalDisplay(reason,enemy,locale),undefined);assert.strictEqual(monsterHandDisplay([card],enemy,locale).cards[0],card);negativeCases++;}
 for(const note of [reason+' My authored note','Моё пояснение',reason.toUpperCase()]){assert.equal(monsterActionRefusalDisplay(note,enemy,'ru'),undefined);const edited={...enemy,actions:{...actions,refusal:note}},next={...card,disabled:note};assert.strictEqual(monsterHandDisplay([next],edited,'ru').cards[0],next);negativeCases++;}
 assert.equal(monsterActionRefusalDisplay(reason,{...enemy,name:'Different actor'},'ru'),undefined);negativeCases++;
 if(enemy.status==='alive')browserCases.push({slug:stored.slug,state,enemy,canonical:card,expected:shown,expectedManual:[]});
 assert.equal(JSON.stringify({encounter,stored,enemy,cards}),before);
}
assert.equal(actionStates,cases.length);assert.equal(browserCases.length,cases.length-2);
if(process.env.OGM_NATIVE_ACTION_REFUSALS_PROOF)fs.writeFileSync(process.env.OGM_NATIVE_ACTION_REFUSALS_PROOF,JSON.stringify({actionStates,negativeCases,browserCases},null,2)+'\n');
console.log(JSON.stringify({actionStates,negativeCases,browserCases:browserCases.length,canonicalCommandsAndDisabledUnchanged:true,authoredLabelsAndNotesUnchanged:true,fiveForeignLocalesUnchanged:true}));
