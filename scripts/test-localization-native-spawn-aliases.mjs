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
const {getEntryDetail}=await import("../src/lib/content/index.ts"),{parseMonster}=await import("../src/lib/bestiary/statblock.ts"),{enemyActionsView}=await import("../src/lib/dm/enemy-actions-view.ts");
const {translate}=await import("../src/lib/i18n/translate.ts");
const {deriveMonsterHand,monsterCalls}=await import("../src/lib/battlemap/monster-hand.ts");
close=(await import("../src/lib/db/core.ts")).closeDatabaseForRestore;
const hash=value=>createHash("sha256").update(value).digest("hex"),t=(key,vars)=>translate("ru",key,vars);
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

const {resolveMonster}=await import('../src/lib/bestiary/index.ts');
const catalog=JSON.parse(fs.readFileSync(new URL('../src/lib/i18n/printed-abilities-ru.json',import.meta.url)));

const {assertNativeSpawnAliases}=await import('./lib/localization-native-spawn-aliases.mjs');const review=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.45.0/native-spawn-aliases-review.json',import.meta.url)));assert.equal(assertNativeSpawnAliases(review,catalog),300);
const resolvedRefs=slugs.filter(ref=>resolveMonster(ref,{genre:'high_fantasy'})!==null);assert.equal(resolvedRefs.length,2847);assert.equal(slugs.length-resolvedRefs.length,360,'Existing unresolved refs keep their upstream behavior');
let reviewNegatives=0;for(const mutate of [x=>x.rows[0].alias='homebrew:my-copy',x=>x.rows[0].canonicalEntrySlug=x.rows[0].alias,x=>x.rows[0].sourceName='My NPC',x=>x.rows[0].sourceDocument='My Book',x=>x.rows.pop(),x=>x.rows[1].alias=x.rows[0].alias,x=>x.rows[0].alias='aboleth']){const changed=structuredClone(review);mutate(changed);assert.throws(()=>assertNativeSpawnAliases(changed,catalog));reviewNegatives++;}
const {monsterNameDisplay}=await import('../src/lib/i18n/monster-hand-display-logic.ts');const {contentName}=await import('../src/lib/content/names.ts');
let aliasCases=0,cardsChecked=0,negativeCases=0;const failures=[],browserCases=[];t.locale='ru';
for(const row of review.rows){
 const result=resolveMonster(row.alias,{genre:'high_fantasy'});assert.ok(result);assert.equal(result.slug,row.alias);assert.equal(result.baseName,row.resolvedBaseName);assert.equal(hash(JSON.stringify(result.stats)),row.canonicalStatsSha256);
 const entry=getEntryDetail('monsters',row.alias);assert.equal(entry.slug,row.canonicalEntrySlug);assert.equal(entry.name,row.sourceName);assert.equal(entry.document,row.sourceDocument);assert.equal(hash(JSON.stringify(parseMonster(entry.data,typeof entry.data.cr==='number'?entry.data.cr:0))),row.canonicalStatsSha256);
 assert.equal(monsterNameDisplay({slug:row.alias,name:result.baseName},'ru'),contentName('monsters',result.baseName,'ru'));
 assert.equal(monsterNameDisplay({slug:row.alias,name:'Captain_Willow · Искра Лесная'},'ru'),'Captain_Willow · Искра Лесная');
 const stored={id:'synthetic-enemy',encounterId:encounter.id,campaignId:encounter.campaignId,slug:result.slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:result.stats.cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats:result.stats,createdAt:'',updatedAt:''};
 const actions=enemyActionsView(encounter,stored),enemy={id:stored.id,name:stored.displayName,slug:stored.slug,status:stored.status,conditions:[],actions,actionRules:enemyActionRules(stored.stats)};
 const cards=deriveMonsterHand(t,enemy,{legendaryCards:true,enemyActions:true}),shown=monsterHandDisplay(cards,enemy,'ru'),frozen=JSON.stringify({result,entry,stored,enemy,cards});
 for(const[index,card]of cards.entries()){
  const after=shown.cards[index];cardsChecked++;assert.strictEqual(after.intent,card.intent);assert.equal(after.disabled,card.disabled);assert.equal(after.spent,card.spent);assert.equal(after.resource,card.resource);assert.deepEqual(monsterCalls(after,['synthetic-target']),monsterCalls(card,['synthetic-target']));
  const fields={name:after.name,rules:after.rules,description:after.description??'',resource:after.resourceLabel??after.resource,disabled:after.disabledLabel??after.disabled??'',condition:after.conditionLabel??conditionWord(after.condition,t,'ru'),dice:cardDiceText(after,'ru'),range:cardRangeText(after,'ru'),roll:cardRollText(after,'ru')};
  const english=Object.fromEntries(Object.entries(fields).filter(([,value])=>/[A-Za-z]{2,}/.test(value.replaceAll(enemy.name,'').replace(/\b\d*d\d+(?:\s*[+-]\s*\d+)?\b/gi,''))));if(Object.keys(english).length)failures.push({alias:row.alias,card:card.name,fields:english});
  for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(monsterHandDisplay([card],enemy,locale).cards[0],card);
  for(const slug of ['custom','homebrew:'+row.alias]){assert.strictEqual(monsterHandDisplay([card],{...enemy,slug,actionRules:undefined},'ru').cards[0],card);negativeCases++;}
  if(['aboleth-a5e','goblin-a5e','adult-brass-dragon-a5e','mummy-lord-a5e'].includes(row.alias)&&['attack','ability','legendary'].includes(card.intent.action)&&!browserCases.some(other=>other.slug===row.alias&&other.canonical.intent.action===card.intent.action))browserCases.push({slug:row.alias,document:entry.documentSlug,enemy,canonical:card,expected:after,expectedManual:shown.manual});
 }
 assert.doesNotMatch(shown.manual.join(', '),/[A-Za-z]{2,}/);assert.equal(JSON.stringify({result,entry,stored,enemy,cards}),frozen);aliasCases++;
}
assert.equal(aliasCases,300);assert.deepEqual(failures,[]);assert.equal(hash(fs.readFileSync(fixture)),initial);assert.equal(initial,review.publicPackSha256);
if(process.env.OGM_NATIVE_SPAWN_ALIAS_PROOF)fs.writeFileSync(process.env.OGM_NATIVE_SPAWN_ALIAS_PROOF,JSON.stringify({aliasCases,cardsChecked,negativeCases,reviewNegatives,publicPackSha256:initial,browserCases},null,2)+'\n');console.log(JSON.stringify({aliasCases,cardsChecked,negativeCases,reviewNegatives,browserCases:browserCases.length,sourceStatsAndCanonicalCallsUnchanged:true,authoredNamesUnchanged:true,foreignLocalesUnchanged:true}));
}
