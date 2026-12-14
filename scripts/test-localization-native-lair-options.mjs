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


const {assertNativeLairOptions}=await import('./lib/localization-native-lair-options.mjs');
const read=file=>JSON.parse(fs.readFileSync(new URL(file,import.meta.url)));const review=read('../docs/localization/upgrades/v0.45.0/native-lair-options-review.json'),catalog=read('../src/lib/i18n/printed-abilities-ru.json'),lore=read('../src/lib/i18n/published-creature-descriptions-ru.json');assert.deepEqual(assertNativeLairOptions(review,catalog,lore),{cards:72,creatures:25,newTranslations:0});let reviewNegatives=0;
for(const mutate of [x=>x.entries[0].pointer.block=999,x=>x.entries[0].pointer.item=999,x=>x.entries[0].russian+=' My text',x=>x.entries[0].line+=' My text',x=>x.entries[0].parentRussianSha256='changed',x=>x.entries[0].registryKey='custom',x=>x.entries[0].pointer.key='unknown',x=>x.entries[0].documentSlug='custom',x=>x.entries.pop()]){const changed=structuredClone(review);mutate(changed);assert.throws(()=>assertNativeLairOptions(changed,catalog,lore));reviewNegatives++;}
const {lairChoices,lairRepeatRefusal,legendaryLairLines}=await import('../src/lib/dm/legendary-logic.ts');
const {enemyActionRules}=await import('../src/lib/bestiary/action-rules.ts');
const {publicEncounter}=await import('../src/lib/db/encounter-view.ts');
const {stripMarkdown}=await import('../src/lib/help/rules-text.ts');
const t=(key,vars)=>translate('ru',key,vars);t.locale='ru';const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
let nativeCards=0,negativeCases=0,blockedStates=0,permissionCases=0,multiSourceCases=0;const browserCases=[];const mechanical=card=>Object.fromEntries(Object.entries(card).filter(([field])=>!['name','rules','description','disabledLabel'].includes(field)));
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));const initial=createHash('sha256').update(fs.readFileSync(fixture)).digest('hex');assert.equal(initial,review.publicPackSha256);
 const encounter={id:'synthetic-encounter',campaignId:'synthetic-campaign',orderReady:true,order:[{kind:'pc',characterId:'synthetic-pc',userId:'synthetic-user',name:'Captain_Willow',initiative:15},{kind:'enemy',enemyId:'synthetic-enemy',name:'My own NPC',initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:'fight',status:'active',sides:{},reactionsUsed:[],turnBudget:null,legendary:{pools:{},lair:true,lairDue:2,lairUsedRound:0}};
 for(const slug of [...new Set(review.entries.map(row=>row.slug))]){
  const entry=getEntryDetail('monsters',slug),stats=parseMonster(entry.data,typeof entry.data.cr==='number'?entry.data.cr:1),stored={id:'synthetic-enemy',encounterId:encounter.id,campaignId:encounter.campaignId,slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:stats.cr,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
  const view=(source=stored,state=encounter)=>({id:source.id,name:source.displayName,slug:source.slug,status:source.status,conditions:source.conditions,actions:enemyActionsView(state,source,undefined,lairChoices([source],state.legendary)),actionRules:enemyActionRules(source.stats)});
  const enemy=view(),cards=deriveMonsterHand(t,enemy,{enemyActions:true,legendaryCards:true}).filter(card=>card.intent.action==='lair'),frozen=JSON.stringify({entry,stored,enemy,cards});
  for(const card of cards){
   const row=review.entries.find(row=>row.slug===slug&&row.number===card.intent.lair.number);assert.ok(row);assert.equal(card.description,row.line);
   const shown=monsterHandDisplay([card],enemy,'ru').cards[0];assert.equal(shown.description,row.russian);assert.ok(shown.rules.startsWith(stripMarkdown(row.russian)));assert.match(shown.name,/^Логово: /);assert.doesNotMatch(shown.name,/[A-Za-z]{2,}/);assert.deepEqual(mechanical(shown),mechanical(card));assert.strictEqual(shown.intent,card.intent);assert.deepEqual(monsterCalls(shown,['synthetic-target']),monsterCalls(card,['synthetic-target']));nativeCards++;
   browserCases.push({slug,document:entry.documentSlug,enemy,canonical:card,expected:shown});
   for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(monsterHandDisplay([card],enemy,locale).cards[0],card);
   for(const field of ['name','rules','description']){const authored={...card,[field]:'My authored text'};assert.strictEqual(monsterHandDisplay([authored],enemy,'ru').cards[0],authored);negativeCases++;}
   for(const slug of ['custom','homebrew:'+enemy.slug]){const copy={...enemy,slug};const literal=monsterHandDisplay([card],copy,'ru').cards[0];assert.equal(literal.description,card.description);assert.ok(literal.rules.startsWith(card.description));negativeCases++;}
   const authored=structuredClone(enemy),option=authored.actions.lair.find(option=>option.number===card.intent.lair.number);option.line+=' My authored tail';const next=deriveMonsterHand(t,authored,{legendaryCards:true}).find(next=>next.intent.action==='lair'&&next.intent.lair.number===option.number);const kept=monsterHandDisplay([next],authored,'ru').cards[0];assert.equal(kept.description,option.line);assert.ok(kept.rules.startsWith(option.line));negativeCases++;
   const offset=structuredClone(enemy);for(const option of offset.actions.lair)option.number+=7;const renumbered=deriveMonsterHand(t,offset,{legendaryCards:true}).find(next=>next.intent.action==='lair'&&next.intent.lair.number===card.intent.lair.number+7);const display=monsterHandDisplay([renumbered],offset,'ru').cards[0];assert.equal(display.description,shown.description);assert.equal(display.intent.lair.number,renumbered.intent.lair.number);assert.deepEqual(monsterCalls(display,['synthetic-target']),monsterCalls(renumbered,['synthetic-target']));negativeCases++;
   for(const condition of ['stunned','paralyzed','unconscious']){
    const source={...stored,conditions:[condition]},blocked=view(source),canonical=deriveMonsterHand(t,blocked,{legendaryCards:true}).find(next=>next.intent.action==='lair'&&next.intent.lair.number===card.intent.lair.number);assert.ok(canonical.disabled);const displayed=monsterHandDisplay([canonical],blocked,'ru').cards[0];assert.ok(displayed.disabledLabel);assert.doesNotMatch(displayed.disabledLabel.replaceAll(source.displayName,''),/[A-Za-z]{2,}/);assert.equal(displayed.disabled,canonical.disabled);assert.equal(displayed.spent,canonical.spent);assert.deepEqual(monsterCalls(displayed,['synthetic-target']),monsterCalls(canonical,['synthetic-target']));blockedStates++;
    if(browserCases.filter(row=>row.canonical.disabled&&row.state==='incapacitated').length<3&&condition==='stunned')browserCases.push({slug,document:entry.documentSlug,enemy:blocked,canonical,expected:displayed,state:'incapacitated'});
   }
  }
  const used=structuredClone(encounter);used.legendary.lairUsedRound=used.round;assert.equal(view(stored,used).actions.lair,undefined,'An already spent lair turn stays spent');
  const defaults=publicEncounter(encounter,[stored],{enemyNumbers:true}),dm=publicEncounter(encounter,[stored],{enemyNumbers:true,actionRules:true}),player=publicEncounter(encounter,[stored],{actionRules:true});assert.equal(Object.hasOwn(defaults.enemies[0],'actionRules'),false);assert.equal(Object.hasOwn(player.enemies[0],'actionRules'),false);assert.deepEqual(dm.enemies[0].actionRules.lair,legendaryLairLines([stored]));assert.deepEqual({...dm.enemies[0],actionRules:undefined},{...defaults.enemies[0],actionRules:undefined});permissionCases+=4;
  if(enemy.actions.lair.length>1){
   const repeated=structuredClone(enemy),lines=repeated.actions.lair.map(option=>option.line),option=repeated.actions.lair[0];option.refusal=lairRepeatRefusal(lines,option.line,{lairLast:option.line,lairUsedRound:1},2,true);assert.ok(option.refusal);const card=deriveMonsterHand(t,repeated,{legendaryCards:true}).find(card=>card.intent.action==='lair'&&card.intent.lair.number===option.number),shown=monsterHandDisplay([card],repeated,'ru').cards[0];assert.ok(shown.disabledLabel);assert.doesNotMatch(shown.disabledLabel.replace(/\b\d*d\d+(?:\s*[+-]\s*\d+)?\b/gi,''),/[A-Za-z]{2,}/);assert.equal(shown.disabled,card.disabled);assert.deepEqual(monsterCalls(shown,['synthetic-target']),monsterCalls(card,['synthetic-target']));blockedStates++;
   if(browserCases.filter(row=>row.state==='repeat').length<3)browserCases.push({slug,document:entry.documentSlug,enemy:repeated,canonical:card,expected:shown,state:'repeat'});
  }
  assert.equal(JSON.stringify({entry,stored,enemy,cards}),frozen);
 }

 // Global option numbers and repeat alternatives span the whole encounter,
 // including a dead owner whose text remains in the engine's exact refusal.
 const representatives=browserCases.filter(row=>!row.canonical.disabled);
 const first=representatives[0],second=representatives.find(row=>row.slug!==first.slug);
 const a=structuredClone(first.enemy),b=structuredClone(second.enemy);a.id='synthetic-enemy';b.id='other-owner';b.status='dead';b.name='My authored second NPC';
 const alternatives=[a,b].flatMap(owner=>owner.actions.lair.map(option=>({slug:owner.slug,line:option.line})));const lines=alternatives.map(option=>option.line);
 let offset=0;for(const owner of [a,b])for(const option of owner.actions.lair)option.number=++offset;
 const picked=a.actions.lair[0];picked.refusal=lairRepeatRefusal(lines,picked.line,{lairLast:picked.line,lairUsedRound:1},2,true);assert.ok(picked.refusal);
 const canonical=deriveMonsterHand(t,a,{legendaryCards:true}).find(card=>card.intent.action==='lair'&&card.intent.lair.number===picked.number),expected=monsterHandDisplay([canonical],a,'ru',{lairOptions:alternatives}).cards[0];assert.ok(expected.disabledLabel);assert.doesNotMatch(expected.disabledLabel.replace(/\b\d*d\d+(?:\s*[+-]\s*\d+)?\b/gi,''),/[A-Za-z]{2,}/);assert.equal(expected.disabled,canonical.disabled);assert.deepEqual(monsterCalls(expected,[]),monsterCalls(canonical,[]));multiSourceCases++;
 browserCases.push({slug:first.slug,enemy:a,canonical,expected,state:'repeat-across-owners',otherEnemies:[b]});
 const customLine='My authored sanctuary';const custom=[...alternatives,{slug:'homebrew:my-object',line:customLine}],edited=structuredClone(a);edited.actions.lair[0].refusal=lairRepeatRefusal([...lines,customLine],picked.line,{lairLast:picked.line,lairUsedRound:1},2,true);const customCard=deriveMonsterHand(t,edited,{legendaryCards:true}).find(card=>card.intent.action==='lair'&&card.intent.lair.number===picked.number);assert.ok(monsterHandDisplay([customCard],edited,'ru',{lairOptions:custom}).cards[0].disabledLabel.includes(customLine));multiSourceCases++;
 assert.equal(nativeCards,72);assert.equal(createHash('sha256').update(fs.readFileSync(fixture)).digest('hex'),initial);
 for(const row of browserCases)row.localeCards=Object.fromEntries(['en','fr'].map(locale=>{const foreignT=(key,vars)=>translate(locale,key,vars);foreignT.locale=locale;return [locale,deriveMonsterHand(foreignT,row.enemy,{legendaryCards:true}).find(card=>card.id===row.canonical.id)]}));
 if(process.env.OGM_NATIVE_LAIR_PROOF)fs.writeFileSync(process.env.OGM_NATIVE_LAIR_PROOF,JSON.stringify({nativeCards,negativeCases,reviewNegatives,blockedStates,permissionCases,multiSourceCases,publicPackSha256:initial,browserCases},null,2)+'\n');
}
console.log(JSON.stringify({nativeCards,negativeCases,reviewNegatives,blockedStates,permissionCases,multiSourceCases,sourceProseReused:true,canonicalCallsAndNumberingUnchanged:true,authoredTextUnchanged:true,fiveForeignLocalesUnchanged:true}));
