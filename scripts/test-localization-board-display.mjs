import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { register } from 'node:module';
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-board-ru-'));
process.env.ODM_ENV_FILE=path.join(scratch,'absent.env');
process.env.SQLITE_DB_PATH=path.join(scratch,'test.sqlite');
process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString('hex');
globalThis.fetch=async()=>{throw new Error('Display tests must not contact a provider')};
process.once('exit',()=>fs.rmSync(scratch,{recursive:true,force:true}));
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
await import('../src/lib/i18n/fr-catalog.ts');
const { boardDropText,boardStageRowText,encounterActorName,boardTranslator }=await import('../src/lib/i18n/board-display-logic.ts');
const { describeExhaustion }=await import('../src/lib/dm/condition-logic.ts');
const { characterStageRows,enemyStageRows }=await import('../src/lib/battlemap/view-stage.ts');
const { extraTurnTagT,REFLEX_LABEL }=await import('../src/lib/battlemap/initiative-rows.ts');
const { translate }=await import('../src/lib/i18n/translate.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url)));
const review=read('docs/localization/upgrades/v0.45.1/board-display-review.json');
assert.equal(createHash('sha256').update(fs.readFileSync(new URL('../src/lib/dm/condition-logic.ts',import.meta.url))).digest('hex'),review.sourceSha256);
const tFor=boardTranslator;
assert.equal(tFor('ru').locale,'ru');
for(const locale of ['en','fr'])assert.equal(tFor(locale).locale,undefined);
let pureCases=0;
for(const locale of ['ru','en','fr'])for(const by of ['', 'Captain_Willow · Искра Лесная'])for(const reach of [false,true]){
 const drop={name:'My Fireball_{name} · Мой меч 1d20',by,reach},before=JSON.stringify(drop);
 const text=boardDropText(drop,locale);assert.ok(text.includes(drop.name));if(by)assert.ok(text.includes(by));
 if(locale==='ru'){assert.ok(text.startsWith('На земле: '));assert.equal(text.includes('в пределах досягаемости'),reach);assert.ok(!text.includes('on the ground'));}
 else assert.equal(text,`${drop.name} on the ground${by?', dropped by '+by:''}${reach?': within reach':''}`);
 assert.equal(JSON.stringify(drop),before);pureCases++;
}
for(const [count,words]of [[1,'1 раунд'],[2,'2 раунда'],[5,'5 раундов'],[21,'21 раунд']]){
 const row={id:'poisoned',label:'Poisoned',rounds:count,note:'My authored Fireball note · 1d20'};const before=JSON.stringify(row),ru=boardStageRowText(row,'ru');
 assert.ok(ru.includes(words));assert.ok(!ru.includes('Poisoned'));assert.ok(ru.includes(row.note));
 for(const locale of ['en','fr'])assert.equal(boardStageRowText(row,locale),`${row.label} (${count} rd, ${row.note})`);
 assert.equal(JSON.stringify(row),before);pureCases++;
}
const pending={id:'tides of chaos (attack)',label:'tides of chaos (attack)'};
assert.equal(boardStageRowText(pending,'ru'),'Приливы хаоса (Атака)');
for(const row of [{id:'my-condition',label:'Tides of Chaos'},{id:'fireball',label:'Fireball'},{id:'my own shield',label:'My own shield'},{id:'my-concentration',label:'Concentrating: My Fireball'}])assert.equal(boardStageRowText(row,'ru'),row.label);
assert.ok(boardStageRowText({id:'concentrating',label:'Concentrating: My Fireball'},'ru').includes('My Fireball'));
assert.ok(!boardStageRowText({id:'concentrating',label:'Concentrating: My Fireball'},'ru').includes('Concentrating:'));
for(const row of review.exhaustion){
 assert.equal(describeExhaustion(row.level),row.english);assert.equal(translate('ru',row.english),row.russian);
 for(const locale of ['en','fr','ru']){
  const holder={id:'synthetic-pc',conditions:[],conditionMeta:{},currentHp:20,exhaustion:row.level};const before=JSON.stringify(holder);
  const state=characterStageRows(holder,()=>null,tFor(locale)).find(item=>item.id==='exhaustion');
  assert.equal(state.note,locale==='ru'?row.russian:row.english);assert.equal(JSON.stringify(holder),before);pureCases++;
 }
}
assert.ok(review.exhaustion.at(-1).russian.endsWith('смерть)'));
const holder={id:'synthetic-enemy',conditions:['tides of chaos (attack)','poisoned'],conditionMeta:{'tides of chaos (attack)':{source:'visible-author-id'}},currentHp:20};
const stateBefore=JSON.stringify(holder),ruRows=enemyStageRows(holder,id=>id==='visible-author-id'?'Captain_Willow · Искра Лесная':null,tFor('ru'));
const meaning=ruRows.find(row=>row.id==='tides of chaos (attack)').note;
assert.ok(meaning.includes('Captain_Willow · Искра Лесная'));
assert.match(meaning,/преимуществ/);assert.ok(!meaning.includes('Tides of Chaos'));
assert.ok(!enemyStageRows(holder,()=>null,tFor('ru'))[0].note.includes('Captain_Willow'),'An unknown/hidden source identity must stay hidden');
assert.equal(JSON.stringify(holder),stateBefore);
for(const locale of ['en','fr','ru']){
 const t=tFor(locale),row={reflex:true},extra={reflex:true,extra:'Strength before Death'};
 const tag=extraTurnTagT(t,row),extraTag=extraTurnTagT(t,extra);
 if(locale==='ru'){assert.ok(!tag.title.includes(REFLEX_LABEL));assert.ok(!extraTag.title.includes('Strength before Death'));}
 else{assert.equal(tag.title,t('{label}: a second turn this round',{label:REFLEX_LABEL}));assert.equal(extraTag.title,t('{extra}: an extra turn, taken now',{extra:extra.extra}));}
 assert.ok(extraTurnTagT(t,{reflex:true,extra:'My authored Fireball'}).title.includes('My authored Fireball'));
 assert.ok(extraTurnTagT(t,{reflex:true,extra:'Fireball'}).title.includes('Fireball'),'An extra-turn author label is not a spell name');
 pureCases+=3;
}
const enemy={id:'book-enemy',name:'Ancient Titan',slug:'ancienttitan-tob1-2023'},actor={id:enemy.id,kind:'enemy',name:enemy.name};
const frozen=JSON.stringify({enemy,actor});assert.equal(encounterActorName(actor,[enemy],'ru'),'Древний титан');
for(const locale of ['en','fr'])assert.equal(encounterActorName(actor,[enemy],locale),actor.name);
for(const kind of ['pc','npc'])assert.equal(encounterActorName({...actor,kind},[enemy],'ru'),actor.name);
for(const changed of [{...enemy,slug:undefined},{...enemy,slug:'custom'},{...enemy,id:'other-enemy'},{...enemy,name:'My authored titan'}])assert.equal(encounterActorName(actor,[changed],'ru'),actor.name);
const named={...actor,name:'Captain_Willow · Искра Лесная'};assert.equal(encounterActorName(named,[{...enemy,name:named.name}],'ru'),named.name);
assert.equal(encounterActorName(actor,[enemy,enemy],'ru'),actor.name);assert.equal(JSON.stringify({enemy,actor}),frozen);
const {createElement:h}=await import('react');const{renderToReadableStream}=await import('react-dom/server');
const {LocaleProvider}=await import('../src/lib/locale.tsx');
const {DropLayer}=await import('../src/app/campaigns/[campaignId]/BoardStageLayers.tsx');
const {TokenFigure}=await import('../src/app/campaigns/[campaignId]/BoardStage.tsx');
const {DmInitiativePanel}=await import('../src/app/campaigns/[campaignId]/DmInitiativePanel.tsx');
const {ConditionChip}=await import('../src/app/campaigns/[campaignId]/BoardChrome.tsx');
let ssrCases=0;
for(const locale of ['ru','en','fr']){
 const titleRow={id:'tides of chaos (attack)',label:'tides of chaos (attack)',rounds:2,note:'My authored note'};
 const token={id:'synthetic-token',kind:'pc',refId:'synthetic-pc',name:'Captain_Willow · Искра Лесная',x:0,y:0,mine:true,down:false,hidden:false,light:null,stamp:'',side:'foe'};
 const encounter={id:'synthetic-encounter',status:'active',kind:'fight',round:2,orderReady:true,turnIndex:0,order:[{...actor,hidden:false,initiative:15},{id:'pc2',name:'Captain_Willow',kind:'pc',hidden:false,initiative:12,reflex:true}],enemies:[{...enemy,status:'alive',health:'healthy',conditions:[]}],enemiesDue:[{id:enemy.id,name:enemy.name,acted:false}]};
 const before=JSON.stringify({token,titleRow,encounter});
 const stream=await renderToReadableStream(h(LocaleProvider,{initialLocale:locale},h('div',null,h('svg',{viewBox:'0 0 160 160'},h(TokenFigure,{token,conditions:[titleRow],footprint:1,isCurrent:false,held:false,showsNumbers:false,clickable:false}),h(DropLayer,{drops:[{id:'my-drop',name:'My own Fireball',by:token.name,reach:true,x:1,y:1}]})),h(ConditionChip,titleRow),h(DmInitiativePanel,{campaignId:'synthetic-campaign',encounter}))));
 await stream.allReady;
 const html=await new Response(stream).text();
 assert.ok(html.includes('Captain_Willow'));assert.ok(html.includes('My own Fireball'));
 if(locale==='ru'){assert.ok(html.includes('На земле:'));assert.ok(html.includes('против отряда'));assert.ok(html.includes('Приливы хаоса'));assert.ok(html.includes('Древний титан'));assert.ok(!html.includes('Ancient Titan'));assert.ok(!html.includes('Thief&#x27;s Reflexes'));}
 else{assert.ok(html.includes('on the ground'));assert.ok(html.includes('against the party'));assert.ok(html.includes('Ancient Titan'));}
 assert.equal(JSON.stringify({token,titleRow,encounter}),before);ssrCases++;
}
console.log(JSON.stringify({pureCases,ssrCases,actualEngineExhaustionLevels:6,englishFrenchSourceBehaviorPreserved:true,canonicalObjectsAndUserNamesUnchanged:true,networkServicesUsed:false}));
