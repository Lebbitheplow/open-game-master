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
const {monsterHandDisplay}=await import("../src/lib/i18n/monster-hand-display-logic.ts");
const {deriveMonsterHand,monsterCalls}=await import("../src/lib/battlemap/monster-hand.ts");
const {enemyActionsView}=await import("../src/lib/dm/enemy-actions-view.ts");
const {parseMonster}=await import("../src/lib/bestiary/statblock.ts");
const {getEntryDetail}=await import("../src/lib/content/index.ts");
const {translate}=await import("../src/lib/i18n/translate.ts");
close=(await import("../src/lib/db/core.ts")).closeDatabaseForRestore;


const {assertNativeAbilityInputs}=await import('./lib/localization-native-attack-inputs.mjs');
const read=file=>JSON.parse(fs.readFileSync(new URL(file,import.meta.url)));
const review=read('../docs/localization/upgrades/v0.45.0/native-ability-inputs-review.json'),catalog=read('../src/lib/i18n/printed-abilities-ru.json'),repairs=read('../src/lib/i18n/printed-source-repairs-ru.json');
assert.equal(assertNativeAbilityInputs(review,catalog,repairs),3);let reviewNegatives=0;
for(const mutate of [x=>x.entries[0].input.name+=' My authored name',x=>x.entries[0].input.desc+=' An authored line',x=>x.entries[0].facts.dc++,x=>x.entries[0].repairId='other',x=>x.entries[0].sourceName='My NPC',x=>x.entries.pop()]){const changed=structuredClone(review);mutate(changed);assert.throws(()=>assertNativeAbilityInputs(changed,catalog,repairs));reviewNegatives++;}
const t=(key,vars)=>translate('ru',key,vars);t.locale='ru';const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
let nativeCards=0,negativeCases=0;const browserCases=[];
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));const initial=createHash('sha256').update(fs.readFileSync(fixture)).digest('hex');assert.equal(initial,review.publicPackSha256);
 const encounter={orderReady:true,order:[{kind:'pc',characterId:'synthetic-pc',userId:'synthetic-user',name:'Captain_Willow',initiative:15},{kind:'enemy',enemyId:'synthetic-enemy',name:'My own NPC',initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:'fight',status:'active',legendary:{pools:{},lair:false,lairUsedRound:0}};
 for(const row of review.entries){
  const entry=getEntryDetail('monsters',row.slug);assert.deepEqual(entry.data.actions.find(action=>action.name===row.input.name),row.input);
  const stats=parseMonster(entry.data,1),stored={id:'synthetic-enemy',encounterId:'synthetic-encounter',campaignId:'synthetic-campaign',slug:row.slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:stats.cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
  const actions=enemyActionsView(encounter,stored),enemy={id:stored.id,name:stored.displayName,slug:row.slug,status:stored.status,conditions:[],actions};
  const cards=deriveMonsterHand(t,enemy,{enemyActions:true,legendaryCards:true}),frozen=JSON.stringify({entry,stored,enemy,cards}),card=cards.find(card=>card.intent.action==='ability'&&card.name===row.facts.name);assert.ok(card);
  const shown=monsterHandDisplay([card],enemy,'ru').cards[0];assert.equal(shown.name,row.russianName);assert.doesNotMatch(shown.name,/[A-Za-z]{2,}/);
  for(const field of Object.keys(card).filter(key=>!['name','resourceLabel','conditionLabel','disabledLabel'].includes(key)))assert.deepEqual(shown[field],card[field]);
  assert.deepEqual(monsterCalls(shown,['synthetic-target']),monsterCalls(card,['synthetic-target']));nativeCards++;
  for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(monsterHandDisplay([card],enemy,locale).cards[0],card);
  for(const field of ['dc','damage','rounds','resource']){const changed=structuredClone(enemy),ability=changed.actions.abilities.find(ability=>ability.name===row.facts.name);ability[field]=field==='dc'?997:field==='rounds'?999:field==='damage'?'999d99':'Authored limit';const next=deriveMonsterHand(t,changed).find(next=>next.id===card.id);assert.equal(monsterHandDisplay([next],changed,'ru').cards[0].name,card.name);negativeCases++;}
  for(const slug of ['custom','homebrew:'+enemy.slug]){assert.strictEqual(monsterHandDisplay([card],{...enemy,slug},'ru').cards[0],card);negativeCases++;}
  const authored={...card,rules:'My authored rules',description:'Моя история'},kept=monsterHandDisplay([authored],enemy,'ru').cards[0];assert.equal(kept.rules,authored.rules);assert.equal(kept.description,authored.description);negativeCases++;
  browserCases.push({slug:row.slug,document:entry.documentSlug,enemy,canonical:card,expected:shown,expectedManual:monsterHandDisplay(cards,enemy,'ru').manual});assert.equal(JSON.stringify({entry,stored,enemy,cards}),frozen);
 }
 assert.equal(nativeCards,3);assert.equal(createHash('sha256').update(fs.readFileSync(fixture)).digest('hex'),initial);
 if(process.env.OGM_NATIVE_ABILITY_INPUTS_PROOF)fs.writeFileSync(process.env.OGM_NATIVE_ABILITY_INPUTS_PROOF,JSON.stringify({publicPackSha256:initial,nativeCards,negativeCases,reviewNegatives,browserCases},null,2)+'\n');
}
console.log(JSON.stringify({nativeCards,negativeCases,reviewNegatives,canonicalCommandsUnchanged:true,fiveForeignLocalesUnchanged:true,authoredProseUnchanged:true}));
