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


const {enemyActionRules}=await import('../src/lib/bestiary/action-rules.ts');
const review=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.45.0/native-manual-labels-review.json',import.meta.url)));
const registry=JSON.parse(fs.readFileSync(new URL('../src/lib/i18n/printed-abilities-ru.json',import.meta.url)));
const repairs=JSON.parse(fs.readFileSync(new URL('../src/lib/i18n/printed-source-repairs-ru.json',import.meta.url)));
assert.equal(review.count,59);assert.equal(review.entries.length,59);
for(const row of review.entries){
 const owner=registry[row.registryKey];assert.ok(owner);
 if(row.source.kind==='definition')assert.ok(owner.abilities[row.source.key]);
 else{const repair=repairs.find(r=>r.id===row.source.id);assert.ok(repair);assert.equal(repair.sourceName,owner.sourceName);assert.equal(repair.sourceDocument,owner.sourceDocument);if(!['Bonus action','As a bonus action'].includes(row.canonicalName))assert.ok(repair.translation.name.startsWith(row.russianName));else assert.equal(row.russianName,'Бонусное действие');}
 assert.doesNotMatch(row.russianName,/[A-Za-z]{2,}/);
}
const t=(key,vars)=>translate('ru',key,vars);t.locale='ru';
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
let manualLabels=0,protectedCases=0;const browserCases=[];
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));const initial=createHash('sha256').update(fs.readFileSync(fixture)).digest('hex');assert.equal(initial,review.publicPackSha256);
 const encounter={orderReady:true,order:[{kind:'pc',characterId:'synthetic-pc',userId:'synthetic-user',name:'Captain_Willow',initiative:15},{kind:'enemy',enemyId:'synthetic-enemy',name:'My own NPC',initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:'fight',status:'active',legendary:{pools:{},lair:false,lairUsedRound:0}};
 for(const slug of [...new Set(review.entries.map(row=>row.slug))]){
  const entry=getEntryDetail('monsters',slug),stats=parseMonster(entry.data,1);
  const stored={id:'synthetic-enemy',encounterId:'synthetic-encounter',campaignId:'synthetic-campaign',slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:stats.cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
  const actions=enemyActionsView(encounter,stored),enemy={id:stored.id,name:stored.displayName,slug,status:stored.status,conditions:[],actions,actionRules:enemyActionRules(stats)};
  const cards=deriveMonsterHand(t,enemy,{enemyActions:true,legendaryCards:true}),frozen=JSON.stringify({entry,stored,enemy,cards}),shown=monsterHandDisplay(cards,enemy,'ru');
  for(const row of review.entries.filter(row=>row.slug===slug)){
   const index=actions.manual.indexOf(row.canonicalName);assert.ok(index>=0,slug+': actual native manual heading');assert.equal(shown.manual[index],row.russianName);manualLabels++;
   const authored=structuredClone(enemy);authored.actions.manual[index]+=' My authored note';assert.equal(monsterHandDisplay(cards,authored,'ru').manual[index],authored.actions.manual[index]);protectedCases++;
  }
  assert.doesNotMatch(shown.manual.join(', '),/[A-Za-z]{2,}/,slug+': complete manual list');
  for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(monsterHandDisplay(cards,enemy,locale).manual,actions.manual);
  for(const slug of ['custom','homebrew:'+enemy.slug,undefined])assert.strictEqual(monsterHandDisplay(cards,{...enemy,slug},'ru').manual,actions.manual);
  for(let i=0;i<cards.length;i++)assert.deepEqual(monsterCalls(shown.cards[i],['synthetic-target']),monsterCalls(cards[i],['synthetic-target']));
  const card=cards.find(row=>row.intent.action==='attack');assert.ok(card);browserCases.push({slug,document:entry.documentSlug,enemy,canonical:card,expected:shown.cards[cards.indexOf(card)],expectedManual:shown.manual});
  assert.equal(JSON.stringify({entry,stored,enemy,cards}),frozen);
 }
 assert.equal(manualLabels,59);assert.equal(browserCases.length,48);assert.equal(createHash('sha256').update(fs.readFileSync(fixture)).digest('hex'),initial);
 if(process.env.OGM_NATIVE_MANUAL_PROOF)fs.writeFileSync(process.env.OGM_NATIVE_MANUAL_PROOF,JSON.stringify({publicPackSha256:initial,manualLabels,protectedCases,browserCases},null,2)+'\n');
}
console.log(JSON.stringify({manualLabels,creatures:browserCases.length,protectedCases,canonicalCommandsUnchanged:true,fiveForeignLocalesUnchanged:true,authoredNotesLiteral:true}));
