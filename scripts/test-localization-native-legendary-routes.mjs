import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { register } from "node:module";
const directory=fs.mkdtempSync(path.join(os.tmpdir(),"ogm-native-hand-normalization-"));
process.env.ODM_ENV_FILE=path.join(directory,"absent.env");process.env.SQLITE_DB_PATH=path.join(directory,"test.sqlite");process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString("hex");
globalThis.fetch=async()=>{throw new Error("This display profile must not call network services")};
let close=()=>{};process.once("exit",()=>{close();fs.rmSync(directory,{recursive:true,force:true})});
register("./lib/register-alias.mjs",import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const {monsterHandDisplay,monsterHandCardDisplay}=await import("../src/lib/i18n/monster-hand-display-logic.ts");
const {deriveMonsterHand,monsterCalls}=await import("../src/lib/battlemap/monster-hand.ts");
const {enemyActionsView}=await import("../src/lib/dm/enemy-actions-view.ts");
const {parseMonster}=await import("../src/lib/bestiary/statblock.ts");
const {getEntryDetail}=await import("../src/lib/content/index.ts");
const {translate}=await import("../src/lib/i18n/translate.ts");
close=(await import("../src/lib/db/core.ts")).closeDatabaseForRestore;


const {enemyActionRules}=await import('../src/lib/bestiary/action-rules.ts');
const review=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.45.0/native-legendary-routes-review.json',import.meta.url))),catalog=JSON.parse(fs.readFileSync(new URL('../src/lib/i18n/printed-abilities-ru.json',import.meta.url)));
assert.equal(review.count,13);assert.equal(review.entries.length,13);
const hash=value=>createHash('sha256').update(value).digest('hex');
for(const row of review.entries){const words=catalog[row.registryKey]?.abilities[row.definition];assert.ok(words);assert.equal(hash(words.desc),row.russianFullTextSha256);assert.doesNotMatch(row.russianName+' '+row.russianRules,/[A-Za-z]{2,}/);}
const t=(key,vars)=>translate('ru',key,vars);t.locale='ru';const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
let nativeCards=0,negativeCases=0;const browserCases=[];
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));const initial=hash(fs.readFileSync(fixture));assert.equal(initial,review.publicPackSha256);
 const encounter={orderReady:true,order:[{kind:'pc',characterId:'synthetic-pc',userId:'synthetic-user',name:'Captain_Willow',initiative:15},{kind:'enemy',enemyId:'synthetic-enemy',name:'My own NPC',initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:'fight',status:'active',legendary:{pools:{},lair:false,lairUsedRound:0}};
 for(const row of review.entries){
  const entry=getEntryDetail('monsters',row.slug),stats=parseMonster(entry.data,typeof entry.data.cr==='number'?entry.data.cr:1),stored={id:'synthetic-enemy',encounterId:'synthetic-encounter',campaignId:'synthetic-campaign',slug:row.slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:stats.cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
  const actions=enemyActionsView(encounter,stored),enemy={id:stored.id,name:stored.displayName,slug:row.slug,status:stored.status,conditions:[],actions,actionRules:enemyActionRules(stats)};
  const cards=deriveMonsterHand(t,enemy,{enemyActions:true,legendaryCards:true}),frozen=JSON.stringify({entry,stored,enemy,cards}),card=cards.find(card=>card.intent.action==='legendary'&&card.name===row.canonicalName);assert.ok(card);
  const shown=monsterHandDisplay([card],enemy,'ru').cards[0];assert.equal(shown.name,row.russianName);assert.equal(shown.rules,row.russianRules);assert.equal(hash(shown.description),row.russianFullTextSha256);
  const option=actions.legendary.options.find(option=>option.name===card.intent.legendary);assert.equal(option.cost,row.cost);
  for(const field of Object.keys(card).filter(key=>!['name','rules','description'].includes(key)))assert.deepEqual(shown[field],card[field]);
  assert.deepEqual(monsterCalls(shown,['synthetic-target'],'none',new Set(),{square:{x:2,y:3},spell:'Spell'}),monsterCalls(card,['synthetic-target'],'none',new Set(),{square:{x:2,y:3},spell:'Spell'}));nativeCards++;
  for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(monsterHandDisplay([card],enemy,locale).cards[0],card);
  const route=option.routes.find(route=>route.use===card.intent.use)??option.routes[0];assert.ok(route);
  const mutations=[(enemy,option)=>option.cost+=5,(enemy,option)=>option.text+=' An authored rule',(enemy,option,route)=>route.how+=' An authored route',(enemy,option,route)=>route.target='none',(enemy,option,route)=>route.pick='anyone',(enemy,option,route)=>route.rows=!route.rows,(enemy,option,route)=>route.most=999,(enemy,option,route)=>route.refusal='My authored reason'];
  if(route.attack)mutations.push((enemy,option,route)=>route.attack.toHit+=99,(enemy,option,route)=>route.attack.damage='999d99',(enemy,option,route)=>route.attack.swings.push('My attack'));
  if(route.ability)mutations.push((enemy,option,route)=>route.ability.dc+=99,(enemy,option,route)=>route.ability.damage='999d99',(enemy,option,route)=>route.ability.rounds=999);
  for(const mutate of mutations){const edited=structuredClone(enemy),option2=edited.actions.legendary.options.find(option=>option.name===card.intent.legendary),route2=option2.routes.find(value=>value.use===route.use);mutate(edited,option2,route2);const next=deriveMonsterHand(t,edited,{legendaryCards:true}).find(next=>next.id===card.id);assert.ok(next);assert.strictEqual(monsterHandCardDisplay(next,edited,'ru'),next,`${row.slug}/${row.canonicalName}: ${mutate}`);negativeCases++;}
  for(const field of ['name','rules','description']){const authored={...card,[field]:'My authored text'};assert.strictEqual(monsterHandCardDisplay(authored,enemy,'ru'),authored);negativeCases++;}
  for(const slug of ['custom','homebrew:'+enemy.slug]){assert.strictEqual(monsterHandDisplay([card],{...enemy,slug},'ru').cards[0],card);negativeCases++;}
  browserCases.push({slug:row.slug,document:entry.documentSlug,enemy,canonical:card,expected:shown});assert.equal(JSON.stringify({entry,stored,enemy,cards}),frozen);
 }
 assert.equal(nativeCards,13);assert.equal(hash(fs.readFileSync(fixture)),initial);
 if(process.env.OGM_NATIVE_LEGENDARY_PROOF)fs.writeFileSync(process.env.OGM_NATIVE_LEGENDARY_PROOF,JSON.stringify({publicPackSha256:initial,nativeCards,negativeCases,browserCases},null,2)+'\n');
}
console.log(JSON.stringify({nativeCards,negativeCases,canonicalCommandsUnchanged:true,fiveForeignLocalesUnchanged:true,authoredProseLiteral:true}));
