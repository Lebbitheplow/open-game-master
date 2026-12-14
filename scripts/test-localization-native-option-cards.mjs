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
const {spendAbility}=await import('../src/lib/dm/monster-abilities.ts');
const {turnKey}=await import('../src/lib/db/encounters.ts');
close=(await import("../src/lib/db/core.ts")).closeDatabaseForRestore;


const t=(key,vars)=>translate('ru',key,vars);t.locale='ru';
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
let nativeCards=0,negativeCases=0,stateCases=0;const browserCases=[];
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));const initial=createHash('sha256').update(fs.readFileSync(fixture)).digest('hex');assert.equal(initial,'f5538c67290b5b63dba2ace3d3de4b9f7776446aa917228785cd471c541c756c');
 const encounter={orderReady:true,order:[{kind:'pc',characterId:'synthetic-pc',userId:'synthetic-user',name:'Captain_Willow',initiative:15},{kind:'enemy',enemyId:'synthetic-enemy',name:'My own NPC',initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:'fight',status:'active',legendary:{pools:{},lair:false,lairUsedRound:0}};
 const cases=[['adult-brass-dragon',[['Fire Breath','Огненное дыхание'],['Sleep Breath','Усыпляющее дыхание']]],
  ['air-elemental',[['Whirlwind (Dexterity save)',/Спасбросок ЛОВ\)$/]]],
  ['young-void-dragon',[['Stellar Flare Breath','Дыхание звёздной вспышки']]],
  ['alchemical-skunk',[['Pleasant Mist','Приятная дымка'],['Laughing Gas','Веселящий газ']]],
  ['animated-instrument-quartet',[['Dreadful Dirge','Зловещая панихида']]],
  ['stone_giant_bf',[['Throw','Бросок']]],
  ['runeswarm',[['Dagaz','Дагаз']]],
  ['mycolid_spore_lord_bf',[['Fungal Toxicity (second save)',/Второй спасбросок\)$/]]],
  ['accursed-spirit-naga-a5e',[['Lightning Bolt','Молния (3-й уровень; В)']]],
  ['gelatinous-wall-a5e',[['Engulf','Поглощение']]],
  ['cambium-tob1-2023',[['Imbalance Humors','Дисбаланс гуморов']]],
  ['forest-emperor',[['Multiattack','Мультиатака']]],
  ['animated-instrument-quartet',[['Seditious Sonata','Мятежная соната']]],
  ['anzu',[['Fire Breath','Огненное дыхание'],['Water Breath','Водяное дыхание']]],
  ['dancing-foliage',[['Alluring Dance','Чарующий танец']]],
  ['ghillie-dubh',[['Remove Knowledge','Лишить знаний']]],
  ['zouyu',[['Steal Luck','Похитить удачу']]],
  ['silver-dragon-wyrmling-skeleton',[['Shard Breath','Дыхание осколками']]],
  ['bloodstone-sentinel',[['Inspire Fury','Побуждение к ярости']]],
  ['chronomatic-enhancer',[['Slowing Gas','Замедляющий газ']]]];
 for(const[slug,expected]of cases){
  const entry=getEntryDetail('monsters',slug),stats=parseMonster(entry.data,1);
  const stored={id:'synthetic-enemy',encounterId:'synthetic-encounter',campaignId:'synthetic-campaign',slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:1,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
  const actions=enemyActionsView(encounter,stored),enemy={id:stored.id,name:stored.displayName,slug,status:stored.status,conditions:[],actions};
  const cards=deriveMonsterHand(t,enemy,{enemyActions:true,legendaryCards:true}),frozen=JSON.stringify({entry,stored,enemy,cards});
  for(const[name,russian]of expected){
   const card=cards.find(row=>row.intent.action==='ability'&&row.name===name);assert.ok(card,slug+':'+name);
   const shown=monsterHandDisplay([card],enemy,'ru').cards[0];
   if(typeof russian==='string')assert.equal(shown.name,russian);else assert.match(shown.name,russian);
   assert.doesNotMatch(shown.name,/[A-Za-z]{2,}/);
   assert.strictEqual(shown.intent,card.intent);assert.equal(shown.resource,card.resource);assert.equal(shown.rules,card.rules);assert.equal(shown.description,card.description);assert.equal(shown.damage,card.damage);assert.deepEqual(shown.save,card.save);
   assert.equal(shown.disabled,card.disabled);assert.equal(shown.spent,card.spent);
   if(card.disabled){assert.ok(shown.disabledLabel);assert.ok(shown.disabledLabel.includes(stored.displayName));assert.doesNotMatch(shown.disabledLabel.replaceAll(stored.displayName,''),/[A-Za-z]{2,}/);}
   assert.deepEqual(monsterCalls(shown,['synthetic-target']),monsterCalls(card,['synthetic-target']));nativeCards++;
   browserCases.push({slug,document:entry.documentSlug,enemy,canonical:card,expected:shown,expectedManual:monsterHandDisplay(cards,enemy,'ru').manual});
   for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(monsterHandDisplay([card],enemy,locale).cards[0],card);
   for(const field of ['dc','damage','rounds','resource']){
    const edited=structuredClone(enemy);const option=edited.actions.abilities.find(row=>row.name===name);option[field]=field==='dc'?997:field==='rounds'?999:field==='damage'?'999d99':'My own resource';
    const next=deriveMonsterHand(t,edited).find(row=>row.intent.action==='ability'&&row.name===name);
    assert.equal(monsterHandDisplay([next],edited,'ru').cards[0].name,name,'Changed source facts cannot borrow an option label');negativeCases++;
   }
   for(const slug of ['custom','homebrew:'+enemy.slug]){assert.strictEqual(monsterHandDisplay([card],{...enemy,slug},'ru').cards[0],card);negativeCases++;}
   const prose={...card,description:'My authored story',rules:'Моя собственная история'};const kept=monsterHandDisplay([prose],enemy,'ru').cards[0];assert.equal(kept.description,prose.description);assert.equal(kept.rules,prose.rules);negativeCases++;
   const secondary=stats.specials?.find(row=>row.name===name&&row.partOf);
   if(secondary){
    const parent=stats.specials.find(row=>row.name===secondary.partOf);assert.ok(parent);assert.ok(card.disabled);
    const used=structuredClone(encounter);used.legendary.abilities={[stored.id]:spendAbility(parent,undefined,{turn:turnKey(encounter),round:encounter.round})};
    for(const state of ['parent-used-this-turn','next-turn']){
     const current=structuredClone(used);if(state==='next-turn')current.turnIndex=1;
     const currentEnemy={...enemy,actions:enemyActionsView(current,stored)};
     const currentCards=deriveMonsterHand(t,currentEnemy,{enemyActions:true,legendaryCards:true});
     const canonical=currentCards.find(row=>row.id===card.id),display=monsterHandDisplay([canonical],currentEnemy,'ru').cards[0];
     assert.equal(Boolean(canonical.disabled),state==='next-turn','The second save belongs to the same turn as its parent');
     assert.equal(display.disabled,canonical.disabled);assert.equal(display.spent,canonical.spent);
     assert.equal(display.name,shown.name);assert.equal(display.resource,card.resource);assert.equal(display.resourceLabel,shown.resourceLabel);
     if(canonical.disabled){assert.ok(display.disabledLabel);assert.doesNotMatch(display.disabledLabel.replaceAll(stored.displayName,''),/[A-Za-z]{2,}/);}else assert.equal(display.disabledLabel,undefined);
     assert.deepEqual(monsterCalls(display,['synthetic-target']),monsterCalls(canonical,['synthetic-target']));
     browserCases.push({slug,document:entry.documentSlug,state,enemy:currentEnemy,canonical,expected:display,expectedManual:monsterHandDisplay(currentCards,currentEnemy,'ru').manual});stateCases++;
    }
   }
  }
  assert.equal(JSON.stringify({entry,stored,enemy,cards}),frozen);
 }
 assert.equal(nativeCards,23);assert.equal(stateCases,4);assert.equal(createHash('sha256').update(fs.readFileSync(fixture)).digest('hex'),initial);
 if(process.env.OGM_NATIVE_OPTION_CARDS_PROOF)fs.writeFileSync(process.env.OGM_NATIVE_OPTION_CARDS_PROOF,JSON.stringify({publicPackSha256:initial,nativeCards,negativeCases,stateCases,browserCases},null,2)+'\n');
}
console.log(JSON.stringify({nativeCards,negativeCases,stateCases,canonicalCommandsUnchanged:true,fiveForeignLocalesUnchanged:true,authoredProseUnchanged:true,networkServicesUsed:false}));
