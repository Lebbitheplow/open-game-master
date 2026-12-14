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
const t=(key,vars)=>translate('ru',key,vars);t.locale='ru';
const baseline=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.45.0/monster-attack-projection-baseline.json',import.meta.url)));
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
let nativeCards=0,protectedCases=0;
const browserCases=[];
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));
 const hash=value=>createHash('sha256').update(value).digest('hex');const initial=hash(fs.readFileSync(fixture));assert.equal(initial,baseline.publicPackSha256);
 const encounter={orderReady:true,order:[{kind:'pc',characterId:'synthetic-pc',userId:'synthetic-user',name:'Captain_Willow',initiative:15},{kind:'enemy',enemyId:'synthetic-enemy',name:'My own NPC',initiative:12}],turnIndex:0,round:2,surprisedIds:[],kind:'fight',status:'active',legendary:{pools:{},lair:false,lairUsedRound:0}};
 const cases=[['abaasy',[['attack','Shield Shove','Толчок щитом'],['ability','Eyebeam','Луч из глаза (перезарядка 5-6)']]],
  ['aboleth-nihilith',[['ability','Infecting Telepathy','Заражающая телепатия']]],
  ['adult-black-dragon',[['attack','Bite','Укус']]],
  ['aboleth_bf',[['ability','Multiattack','Мультиатака'],['ability','Slimy Skin','Слизистая кожа'],['ability','Slime Pox','Слизистая оспа']]]];
 for(const[slug,expected]of cases){
  const entry=getEntryDetail('monsters',slug),stats=parseMonster(entry.data,1);
  const stored={id:'synthetic-enemy',encounterId:'synthetic-encounter',campaignId:'synthetic-campaign',slug,displayName:'Captain_Willow · Искра Лесная',maxHp:200,currentHp:200,ac:20,initiative:12,status:'alive',cr:1,xp:0,conditions:[],conditionMeta:{},concentration:null,stats,createdAt:'',updatedAt:''};
  const actions=enemyActionsView(encounter,stored);assert.equal(hash(JSON.stringify(actions)),baseline.projections.find(row=>row.slug===slug).sha256);
  const enemy={id:stored.id,name:stored.displayName,slug,status:stored.status,conditions:[],actions,actionRules:enemyActionRules(stats)};
  const cards=deriveMonsterHand(t,enemy,{enemyActions:true,legendaryCards:true}),frozen=JSON.stringify({entry,stored,enemy,cards});
  for(const[action,name,russian]of expected){
   const card=cards.find(row=>row.intent.action===action&&row.name===name);assert.ok(card,slug+':'+name);
   const shown=monsterHandDisplay([card],enemy,'ru').cards[0];assert.equal(shown.name,russian,slug+':'+name);
   browserCases.push({slug,document:entry.documentSlug,enemy,canonical:card,expected:shown,expectedManual:monsterHandDisplay(cards,enemy,'ru').manual});
   assert.strictEqual(shown.intent,card.intent);assert.equal(shown.damage,card.damage);assert.equal(shown.dice,card.dice);assert.equal(shown.resource,card.resource);
   assert.deepEqual(monsterCalls(shown,['synthetic-target']),monsterCalls(card,['synthetic-target']));nativeCards++;
   for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(monsterHandDisplay([card],enemy,locale).cards[0],card);
   for(const field of ['name','dice','damageType','range']){
    const changed={...card,[field]:'My own value'};assert.strictEqual(monsterHandDisplay([changed],enemy,'ru').cards[0],changed);protectedCases++;
   }
   if(action==='attack'){
    for(const damage of ['2d10+1d8-6','2d10+1d8+7','2d10+1d6+6','2d10+1d8+6+0']){
     const changed=structuredClone(enemy);changed.actions.attacks.find(row=>row.name===name).damage=damage;
     const fresh=deriveMonsterHand(t,changed).find(row=>row.intent.action==='attack'&&row.name===name);
     assert.equal(monsterHandDisplay([fresh],changed,'ru').cards[0].name,name,'Changed signed terms cannot borrow the published name');protectedCases++;
    }
   }
  }
  assert.equal(JSON.stringify({entry,stored,enemy,cards}),frozen);
 }
 assert.equal(hash(fs.readFileSync(fixture)),initial);
}
if(process.env.OGM_NATIVE_HAND_NORMALIZATION_PROOF){
 assert.equal(nativeCards,7);assert.equal(protectedCases,36);
 fs.writeFileSync(process.env.OGM_NATIVE_HAND_NORMALIZATION_PROOF,JSON.stringify({publicPackSha256:baseline.publicPackSha256,nativeCards,protectedCases,browserCases},null,2)+'\n');
}
console.log(JSON.stringify({nativeCards,protectedCases,canonicalCommandsUnchanged:true,fiveForeignLocalesUnchanged:true,networkServicesUsed:false}));
