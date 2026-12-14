import assert from'node:assert/strict';
import fs from'node:fs';
import os from'node:os';
import path from'node:path';
import{createHash,randomBytes}from'node:crypto';
import{register}from'node:module';
import{assertCityWatchOrders}from'./lib/localization-city-watch-orders.mjs';
const directory=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-city-watch-orders-'));
process.env.ODM_ENV_FILE=path.join(directory,'absent.env');process.env.SQLITE_DB_PATH=path.join(directory,'test.sqlite');process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString('hex');
globalThis.fetch=async()=>{throw new Error('This source display regression must not call network services');};
let close=()=>{};process.once('exit',()=>{close();fs.rmSync(directory,{recursive:true,force:true});});
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const{printedBlockDisplay}=await import('../src/lib/i18n/printed-ability-display-logic.ts');
const{printedBlockOf,normalizePrintedBlock}=await import('../src/lib/bestiary/printed-block.ts');
const{monsterHandDisplay}=await import('../src/lib/i18n/monster-hand-display-logic.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url))),hash=value=>createHash('sha256').update(value).digest('hex');
const review=read('docs/localization/upgrades/v0.44.1/city-watch-orders-recovery-review.json'),repairs=read('src/lib/i18n/printed-source-repairs-ru.json'),registry=read('src/lib/i18n/printed-abilities-ru.json');
assertCityWatchOrders(review,repairs);
const base=structuredClone(review.canonicalBlock);base.source={name:review.name,document:review.sourceTitle};
let variants=0,negativeCases=0,proofNegativeCases=0,liveGroups=0;
function verify(value){const before=JSON.stringify(value),shown=printedBlockDisplay(value,'ru');assert.equal(shown.actions.length,4);assert.equal(shown.actions[3].name,review.russianName);assert.equal(shown.actions[3].desc,review.russian);assert.equal(shown.actions[3].engine,'text');assert.equal(JSON.stringify(value),before);variants++;}
verify(base);verify(normalizePrintedBlock(base));
function refuse(value){const before=JSON.stringify(value),shown=printedBlockDisplay(value,'ru');assert.ok(!shown.actions.some(row=>row.desc===review.russian));assert.equal(JSON.stringify(value),before);negativeCases++;}
for(const field of['name','desc','engine']){const value=structuredClone(base),row=value.actions[3];row[field]=field==='engine'?'runs':row[field]+' My own words.';refuse(value);}
const missing=structuredClone(base);missing.actions.splice(3,1);refuse(missing);const duplicate=structuredClone(base);duplicate.actions.push(structuredClone(base.actions[3]));refuse(duplicate);
for(const requirement of review.canonicalRequirements)for(const field of['name','desc','engine']){const value=structuredClone(base),row=value[requirement.section].find(row=>row.name===requirement.fragment.name&&row.desc===requirement.fragment.desc);row[field]=field==='engine'?row.engine==='text'?'runs':'text':row[field]+' Authored edit.';refuse(value);}
for(const source of[undefined,{name:'Captain_Willow',document:review.sourceTitle},{name:review.name,document:'My notebook'},{name:review.name,document:'Tome of Beasts'}])refuse({...base,source});
for(const locale of['en','fr','es','de','zh'])assert.strictEqual(printedBlockDisplay(base,locale),base);
const authored={name:'Captain_Willow',desc:'My rule · Моё правило.',engine:'runs'};assert.strictEqual(printedBlockDisplay({...base,actions:[...base.actions,authored]},'ru').actions.at(-1),authored);
const legacy=review.entries[0];assert.deepEqual(registry[legacy.registryKey].abilities[legacy.ability+'\0'+legacy.english],{name:legacy.russianName,desc:legacy.russian});
const partial={...base,traits:[],actions:[base.actions[3]]};assert.equal(printedBlockDisplay(partial,'ru').actions[0].desc,review.russianIntroduction,'An isolated old introduction is translated without inventing options or claiming a full source snapshot');
for(const mutate of[value=>{value.canonicalBlock.actions[3].desc+=' Authored';},value=>{value.canonicalRequirements=[];},value=>{value.options[0].facts.advantage=false;},value=>{value.options[1].facts.ends='start-of-targets-next-turn';},value=>{value.options[2].facts.movement='full-speed';},value=>{value.options.reverse();},value=>{value.russian=value.russian.replace('+2','+3');},value=>{value.repairs[0].requires=[];}]){const changed=structuredClone(review);mutate(changed);assert.throws(()=>assertCityWatchOrders(changed,repairs));proofNegativeCases++;}
if(process.env.OGM_UPGRADE_PUBLIC_FIXTURE){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE));assert.equal(hash(fs.readFileSync(process.env.CONTENT_DB_PATH)),review.publicPackSha256);
 const{getEntryDetail}=await import('../src/lib/content/index.ts'),{parseMonster}=await import('../src/lib/bestiary/statblock.ts'),{enemyActionsView}=await import('../src/lib/dm/enemy-actions-view.ts');close=(await import('../src/lib/db/core.ts')).closeDatabaseForRestore;
 const source=getEntryDetail('monsters',review.slug),before=JSON.stringify(source);assert.equal(source.documentSlug,review.document);
 const block=printedBlockOf(source.data,source.data.actions??[],source.data.special_abilities??[],source.data.bonus_actions??[]);assert.deepEqual(block,review.canonicalBlock);block.source={name:source.name,document:source.document};verify(block);
 const cr=typeof source.data.cr==='number'?source.data.cr:1,stats=parseMonster(source.data,cr);
 const encounter={id:'synthetic-encounter',campaignId:'synthetic-campaign',orderReady:true,order:[],turnIndex:0,round:1,surprisedIds:[],kind:'fight',status:'active',sides:{},reactionsUsed:[],turnBudget:null,legendary:{pools:{},lair:false,lairUsedRound:0}};
 const enemy={id:'synthetic-enemy',encounterId:encounter.id,campaignId:encounter.campaignId,slug:review.slug,displayName:'Captain_Willow · Искра Лесная',maxHp:91,currentHp:91,ac:15,initiative:12,status:'alive',cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
 const actions=enemyActionsView(encounter,enemy),publicEnemy={id:enemy.id,name:enemy.displayName,slug:review.slug,status:enemy.status,conditions:[],actions},snapshot=JSON.stringify({enemy,actions});
 assert.ok(actions.manual.includes('Issue Orders'));assert.ok(monsterHandDisplay([],publicEnemy,'ru').manual.includes('Отдача приказов'),'The common combat manual-action label agrees with the full source rule');
 for(const locale of['en','fr','es','de','zh'])assert.strictEqual(monsterHandDisplay([],publicEnemy,locale).manual,actions.manual);
 const custom={...publicEnemy,actions:{...actions,manual:[...actions.manual,'Captain_Willow','Issue Orders My Own']}};assert.deepEqual(monsterHandDisplay([],custom,'ru').manual.slice(-2),['Captain_Willow','Issue Orders My Own']);
 assert.strictEqual(monsterHandDisplay([],{...publicEnemy,slug:'homebrew:'+review.slug},'ru').manual,actions.manual);assert.equal(JSON.stringify({enemy,actions}),snapshot);assert.equal(JSON.stringify(source),before);assert.equal(hash(fs.readFileSync(process.env.CONTENT_DB_PATH)),review.publicPackSha256);liveGroups++;
}
console.log(JSON.stringify({completeRulesRestored:1,choiceItems:3,legacyBindings:1,variants,negativeCases,proofNegativeCases,liveGroups,manualCombatTitleChecked:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
