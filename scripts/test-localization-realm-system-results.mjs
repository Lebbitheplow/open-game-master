import assert from'node:assert/strict';import fs from'node:fs';import{createHash}from'node:crypto';import{register}from'node:module';register('./lib/register-alias.mjs',import.meta.url);await import('../src/lib/i18n/ru-catalog.ts');
const{realmSystemText,realmSystemResult}=await import('../src/lib/i18n/realm-system-display-logic.ts');
const{translate}=await import('../src/lib/i18n/translate.ts');const{dmCatalogResultDisplay}=await import('../src/lib/i18n/dm-catalog-display-logic.ts');
const read=f=>JSON.parse(fs.readFileSync(new URL('../'+f,import.meta.url)));const rows=read('docs/localization/upgrades/v0.46.1/travel-system-review.json');
const nothing='Nothing moved: the clock and the march are as they were.';let checks=0;
function value(expr){
 if(expr==='NOTHING_MOVED')return nothing;
 if(/^(Math\.|days$|others$|rule\.others$|dealt$|off\.percent$)/.test(expr))return'21';
 if(expr==='days === 1 ? "" : "s"')return's';
 if(expr==='label'||expr==='rule.label')return'Teleportation Circle';
 if(expr.includes('formatPrice('))return'40 gp 2 sp';
 if(expr==='HIRED_VESSEL')return'sailing ship';
 if(expr==='off.direction')return'northwest';
 if(expr==='familiarity')return'very familiar';
 if(expr==='roll.rolls.join(", then ")')return'1, then 99';
 if(expr.includes('"by sea" : "overland"'))return'by sea';
 if(expr.includes('"portal" : "teleportation circle"'))return'portal';
 if(expr==='where')return' on the Авторский план · Snow';
 if(expr==='hereName')return' (the party is in Родной мир · Home)';
 if(expr==='who')return' (Капитан Ива · Snow and up to eight others)';
 if(expr.includes('" after rolling the familiarity table"'))return' after rolling the familiarity table';
 if(expr==='head')return'';
 return`Авторский объект ${expr.replace(/[^A-Za-z0-9.]/g,'_')} · A. B. 雪`;
}
const strings=[];
for(const row of rows){
 const source=fs.readFileSync(new URL('../'+row.file,import.meta.url),'utf8');assert.ok(source.includes(row.source),row.source);assert.equal(createHash('sha256').update(row.source).digest('hex'),row.sourceSha256);
 assert.equal(translate('ru',row.english,{context:'realm.system-result'}),row.russian);
 const raw=row.english.replace(/\{v(\d+)\}/g,(_,i)=>value(row.variables[Number(i)]));strings.push(raw);
 const shown=realmSystemText(raw,'ru');assert.notEqual(shown,raw,`registered frame ${row.index}`);assert.match(shown,/[А-Яа-яЁё]/);
 for(const expr of row.variables){if(/^(?:sheet.name|passage.caster|destName|place|target.name|here.name|made.name|landing|crossing.requirement)$/.test(expr))assert.ok(shown.includes(value(expr)),`author value ${expr} in frame ${row.index}`);}
 for(const locale of['en','fr','tr'])assert.equal(realmSystemText(raw,locale),raw);
 const result={ok:true,note:raw,opaque:{text:'My own user text'},characterIds:['sheet-id']},before=JSON.stringify(result);
 const projected=realmSystemResult('travel',result,'ru');assert.equal(projected.note,shown);assert.strictEqual(projected.opaque,result.opaque);assert.equal(JSON.stringify(result),before);
 assert.equal(dmCatalogResultDisplay('travel',result,'ru').note,shown);
 assert.strictEqual(realmSystemResult('custom_tool',result,'ru'),result);checks++;
}
const joined=[strings[2],strings.find(s=>s.startsWith('Each traveller paid ')),strings.find(s=>s.startsWith('The crossing is over:'))].join(' ');
assert.notEqual(realmSystemText(joined,'ru'),joined);assert.doesNotMatch(realmSystemText(joined,'ru'),/Each traveller|crossing is over/);checks++;
for(const text of['My own quest note','Моё описание: Teleport','Each traveller paid a compliment.','The crossing is over: my own prose',strings[0]+' Added user suffix.']){assert.equal(realmSystemText(text,'ru'),text);checks++;}
console.log(JSON.stringify({registeredTravelFrames:rows.length,checks,protocolAndAuthoredDataUnchanged:true}));
// The same new mechanics also write typed journal events and scalar fields.
const {realmAuditReasonDisplay}=await import('../src/lib/i18n/realm-audit-display-logic.ts');
const {sigilLine,sanctuaryLine}=await import('../src/lib/realms/passage-logic.ts');
const {describeAdjudicationResult}=await import('../src/lib/dm/catalog-result.ts');
const place='Дальний порт · Captain_Willow A. B. 雪',name='Искра Лесная · Ilse Marr';
const auditCases=[
 {kind:'modify_gold',reason:`42 gp for passage to ${place}`,delta:{delta:-42}},
 {kind:'learn_sigil',reason:`studied the teleportation circle at ${place}`,delta:{features:[{name:sigilLine(place),source:'story'}]}},
 {kind:'word_of_recall',reason:`${place} is ${name}'s sanctuary`,characterName:name,delta:{features:[{name:sanctuaryLine(place),source:'story'}]}},
 {kind:'gear',reason:`the rod is attuned to the ${place} by its first Plane Shift`,delta:{equipment:[{name:`Мой жезл (attuned to the ${place})`}]}},
];
for(const entry of auditCases){
 const before=JSON.stringify(entry),shown=realmAuditReasonDisplay(entry,name,'ru');assert.ok(shown&&shown!==entry.reason);assert.ok(shown.includes(place));assert.equal(JSON.stringify(entry),before);
 for(const locale of['en','fr','tr'])assert.equal(realmAuditReasonDisplay(entry,name,locale),null);
 assert.equal(realmAuditReasonDisplay({...entry,kind:'custom_kind'},name,'ru'),null);
 assert.equal(realmAuditReasonDisplay({...entry,delta:{}},name,'ru'),null);
}
assert.equal(realmAuditReasonDisplay({...auditCases[0],delta:{delta:-41}},name,'ru'),null);
const words=Object.assign((key,vars)=>translate('ru',key,vars),{locale:'ru'});
const result={crossed:true,arriveAt:'Дальний_порт',milesLeft:21},before=JSON.stringify(result);
const lines=describeAdjudicationResult(result,words).map(row=>row.text).join('\n');
assert.match(lines,/Переход завершён/);assert.match(lines,/Прибытие: Дальний_порт/);assert.match(lines,/Осталось миль: 21/);assert.equal(JSON.stringify(result),before);
for(const locale of['en','fr']){const native=Object.assign((key,vars)=>translate(locale,key,vars),{locale});assert.ok(describeAdjudicationResult(result,native).some(row=>row.text==='Crossed'));}
console.log(JSON.stringify({typedAuditKinds:auditCases.length,canonicalChangeAndNamesPreserved:true,scalarTravelFieldsLocalized:true}));
const {healthStateLabel,healthState,HEALTH_COLORS}=await import('../src/lib/bestiary/health.ts');
const {gmCatalogResultDisplay}=await import('../src/lib/i18n/gm-tracker-display-logic.ts');
const {READIED_WORDS,RELEASE_TOOLS}=await import('../src/lib/dm/readied-kinds.ts');
for(const state of Object.keys(HEALTH_COLORS)){assert.match(healthStateLabel(words,state),/[А-Яа-яЁё]/);for(const locale of['en','fr']){const t=Object.assign((k,v)=>translate(locale,k,v),{locale});assert.equal(healthStateLabel(t,state),translate(locale,state));}}
assert.deepEqual([100,75,50,25,0].map(hp=>healthState(hp,100)),['healthy','wounded','bloodied','near death','dead']);
assert.ok(describeAdjudicationResult({ok:true,healed:2,hp:'30/30'},words).some(row=>row.text==='Восстановлено хитов: 2'));
for(const rounds of[1,2,5,21,100]){const {describeConditionDuration}=await import('../src/lib/dm/condition-logic.ts');const value={ok:true,condition:'poisoned',duration:`${describeConditionDuration(rounds)}, expires automatically`},before=JSON.stringify(value),args={rounds};const shown=gmCatalogResultDisplay('set_condition',value,'ru',args);assert.notEqual(shown.condition,'poisoned');assert.doesNotMatch(shown.duration,/round|min\b|expires/);assert.equal(JSON.stringify(value),before);}
for(const holds of Object.keys(READIED_WORDS)){
 const trigger='когда Captain_Willow скажет «Hold!»';const name='Искра Лесная · Ilse Marr';const applied=`${name} has readied ${READIED_WORDS[holds]} until the start of their next turn, for: ${trigger}. You judge the trigger. When it happens, release it off their turn with ${RELEASE_TOOLS[holds]}: the server spends their reaction and nothing of the acting combatant's turn. Any other action, or a second release, is refused. If the trigger never comes, the readied action is lost.`;
 const result={ok:true,action:'Ready',readied:holds,trigger,applied},before=JSON.stringify(result),shown=gmCatalogResultDisplay('take_action',result,'ru');assert.equal(shown.action,'Подготовка');assert.equal(shown.trigger,trigger);assert.ok(shown.applied.includes(name)&&shown.applied.includes(trigger));assert.doesNotMatch(shown.applied,/take_action|pc_attack|move_token|use_resource|release it|has readied/);assert.equal(JSON.stringify(result),before);
 for(const locale of['en','fr','tr'])assert.strictEqual(gmCatalogResultDisplay('take_action',result,locale),result);
 assert.strictEqual(gmCatalogResultDisplay('take_action',{...result,applied:'My own prose'},'ru').applied,'My own prose');
}
console.log(JSON.stringify({healthStates:5,readyActionKinds:17,conditionDurations:5,allCanonicalValuesAndForeignOutputsPreserved:true}));
for(const holds of Object.keys(READIED_WORDS)){
 const trigger='Captain_Willow · Искра Лесная',raw={ok:true,cost:`their reaction: the readied ${READIED_WORDS[holds]} (${trigger})`},before=JSON.stringify(raw);
 const shown=gmCatalogResultDisplay('take_action',raw,'ru');assert.match(shown.cost,/Реакция/);assert.ok(shown.cost.includes(trigger));assert.equal(JSON.stringify(raw),before);assert.strictEqual(gmCatalogResultDisplay('custom_tool',raw,'ru'),raw);
}
console.log(JSON.stringify({releasedReactionCosts:17,unknownToolRepliesPreserved:true}));
const {sceneSystemCardDisplay}=await import('../src/lib/i18n/scene-system-display-logic.ts');
const {boardTurnCaption,boardInitiativeCaption}=await import('../src/lib/i18n/board-display-logic.ts');
const card={id:'original-card-id',title:'Battle',subtitle:'Roll initiative',tone:'ember',sting:'sword_clash',at:123};
for(const subtitle of ['Roll initiative','The party strikes first']){
 const raw={...card,subtitle},before=JSON.stringify(raw),shown=sceneSystemCardDisplay(raw,'ru');
 assert.equal(shown.title,'Бой');assert.match(shown.subtitle,/[А-Яа-яЁё]/);assert.equal(JSON.stringify(raw),before);
 for(const field of ['id','tone','sting','at'])assert.equal(shown[field],raw[field]);
 const authored={...raw,title:'Captain_Willow · Battle'};assert.equal(sceneSystemCardDisplay(authored,'ru').title,authored.title);
}
const ambush={...card,title:'Ambush',subtitle:'Roll initiative · мой авторский текст'};
assert.equal(sceneSystemCardDisplay(ambush,'ru').title,'Засада');assert.equal(sceneSystemCardDisplay(ambush,'ru').subtitle,ambush.subtitle);
for(const raw of [{...card,tone:'plain'},{...card,sting:undefined},{...card,subtitle:'Моё описание'},{...card,title:'Captain_Willow',subtitle:undefined}])assert.strictEqual(sceneSystemCardDisplay(raw,'ru'),raw);
for(const locale of ['en','fr','es','de','zh','tr'])assert.strictEqual(sceneSystemCardDisplay(card,locale),card);
for(const locale of ['en','ru','fr','es','de','zh','tr'])for(const name of ['the enemy','Captain_Willow · Искра','Battle']){
 assert.equal(boardTurnCaption(name,locale,false),translate(locale,"{name}'s turn",{name}));
 assert.equal(boardTurnCaption(name,locale,false,21),translate(locale,"{name}'s turn · Round {round}",{name,round:21}));
 if(locale!=='ru')assert.equal(boardTurnCaption(name,locale,true),boardTurnCaption(name,locale,false));
}
assert.equal(boardTurnCaption('the enemy','ru',true),'Ходы противников');
assert.equal(boardTurnCaption('the enemy','ru',true,21),'Ходы противников · Раунд 21');
assert.doesNotMatch(boardInitiativeCaption('the enemy',21,'Стороны. ','ru',true),/the enemy/);
assert.ok(boardInitiativeCaption('the enemy',21,'Стороны. ','ru',false).includes('the enemy'));
console.log(JSON.stringify({systemBattleCaptions:3,enemyGroupCaption:true,authoredNamesAndCardTimingUnchanged:true,localeCases:7}));
