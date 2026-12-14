import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs",import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const {monsterOnHitDisplay}=await import("../src/lib/i18n/monster-hand-display-logic.ts");
const {enemyOnHitLine}=await import("../src/lib/dm/enemy-attack-facts.ts");
const {previewRows}=await import("../src/lib/battlemap/hand-play.ts");
const {deriveMonsterHand}=await import("../src/lib/battlemap/monster-hand.ts");
const {translate}=await import("../src/lib/i18n/translate.ts");
const review=JSON.parse(fs.readFileSync(new URL('../docs/localization/upgrades/v0.45.0/monster-card-ui-review.json',import.meta.url)));
const catalog=JSON.parse(fs.readFileSync(new URL('../src/lib/i18n/ru.json',import.meta.url))),hash=text=>createHash('sha256').update(text).digest('hex');
assert.equal(review.entries.length,3);
for(const row of review.entries){assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.equal(catalog.messages[row.english],row.russian);assert.deepEqual(row.english.match(/\{\w+\}/g)?.sort(),row.russian.match(/\{\w+\}/g)?.sort());}
const samples=[
 [{condition:'poisoned',save:'con',dc:13},'Отравленный при провале (ТЕЛ, Сл 13)'],
 [{condition:'grappled',alsoCondition:'restrained'},'Схваченный, Опутанный'],
 [{condition:'poisoned',unconsciousFailBy:5},'Отравленный, также без сознания при провале на 5 или больше'],
 [{condition:'poisoned',unconsciousAtMost:5},'Отравленный, также без сознания при результате 5 или ниже'],
 [{damage:'2d6+3',damageType:'poison'},'2d6+3 яд'],
 [{damage:'1d4',damageType:'untyped'},'1d4 тип не определён'],
 [{condition:'Captain_Willow own condition',damage:'1d6',damageType:'Captain_Willow fire'},'Captain_Willow own condition, 1d6 Captain_Willow fire'],
 [{condition:'poisoned',unconsciousAtMost:0},'Отравленный'],
 [{condition:'prone',save:'str',dc:0},'сбит с ног'],
];
for(const[rider,expected]of samples){const before=JSON.stringify(rider);assert.equal(monsterOnHitDisplay(rider,'ru'),expected);assert.deepEqual(ruleQuantities(expected),ruleQuantities(enemyOnHitLine(rider)??''));for(const locale of ['en','fr','es','de','zh'])assert.equal(monsterOnHitDisplay(rider,locale),enemyOnHitLine(rider)??'');assert.equal(JSON.stringify(rider),before);}
assert.equal(monsterOnHitDisplay(undefined,'ru'),'');
for(const ability of ['str','dex','con','int','wis','cha']){const text=monsterOnHitDisplay({condition:'poisoned',save:ability,dc:17},'ru');assert.doesNotMatch(text,/\bSTR|\bDEX|\bCON|\bINT|\bWIS|\bCHA|спасброс/);assert.match(text,/Сл 17/);}
const t=(key,vars)=>translate('ru',key,vars),enemy={id:'synthetic-enemy',name:'Captain_Willow',status:'alive',conditions:[],actions:{speed:'30 ft.',attacks:[{name:'Bite',toHit:4,damage:'1d6',type:'piercing',range:'5 ft',melee:true,swings:['Bite']}],abilities:[],refusal:null,acted:false,manual:[]}};
const card={...deriveMonsterHand(t,enemy)[0],condition:'poisoned',conditionLabel:'Только русский показ'};
assert.equal(previewRows(card,null,[],{},t,'ru').find(row=>row.key===t('Applies')).value,card.conditionLabel);
for(const locale of ['en','fr','es','de','zh']){const tr=(key,vars)=>translate(locale,key,vars);assert.notEqual(previewRows(card,null,[],{},tr,locale).find(row=>row.key===tr('Applies')).value,card.conditionLabel,'A retained Russian display label cannot leak into another locale');}
console.log('Monster on-hit:3template bindings,9structured examples,6ability codes,five foreign locales,source quantities,unknown authored values and retained-label language switching passed. Raw conditions,roll kinds,counters and API strings unchanged.');
