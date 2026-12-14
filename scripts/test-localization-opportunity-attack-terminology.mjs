import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {ruleQuantities} from './lib/localization-rule-quantities.mjs';
import {hasOpportunityAttackCalque} from './lib/localization-opportunity-attack-terminology.mjs';
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url))),hash=value=>createHash('sha256').update(value).digest('hex');
for(const russian of['Совершает атаку по возможности.','Не провоцирует атаку по возможности.','Не избегает атак по возможности.','АТАКИ ПО ВОЗМОЖНОСТИ.','Совершает провоцированную атаку, а затем атаку по возможности.'])assert.equal(hasOpportunityAttackCalque('A creature makes opportunity attacks.',russian),true,russian);
for(const russian of['Совершает провоцированную атаку.','Не вызывает провоцированных атак.','По возможности совершает провоцированную атаку.','Совершает провоцированную атаку по возможности.'])assert.equal(hasOpportunityAttackCalque('A creature makes an opportunity attack.',russian),false,russian);
assert.equal(hasOpportunityAttackCalque('Trees take root where possible.','Деревья по возможности укореняются.'),false,'The ordinary adverb is not a game term');
const registry=read('src/lib/i18n/printed-abilities-ru.json'),glossary=read('docs/localization/rpg-glossary-ru.json'),review=read('docs/localization/upgrades/v0.45.2/opportunity-attack-term-review.json');
assert.ok(glossary.entries.some(row=>row.english==='Opportunity attack'&&row.russian==='Провоцированная атака'));
assert.equal(review.entries.length,4);
for(const row of review.entries){
 assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.previousRussian),row.previousRussianSha256);assert.equal(hash(row.russian),row.russianSha256);assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.previousRussian));assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
 assert.equal(registry[row.registryKey].abilities[row.ability+'\0'+row.english].desc,row.russian);assert.equal(hasOpportunityAttackCalque(row.english,row.previousRussian),true);assert.equal(hasOpportunityAttackCalque(row.english,row.russian),false);assert.match(row.russian,/провоцированн[а-яё]*\s+атак[а-яё]*/i);
 const source=read('docs/localization/upgrades/v0.44.1/'+row.sourceReview+'.json').entries.filter(value=>value.registryKey===row.registryKey&&value.ability===row.ability&&value.sourceSha256===row.sourceSha256);assert.equal(source.length,1);assert.equal(source[0].russian,row.russian);assert.equal(source[0].russianSha256,row.russianSha256);
}
let checked=0;
for(const[registryKey,owner]of Object.entries(registry))for(const[key,words]of Object.entries(owner.abilities)){const english=key.slice(key.indexOf('\0')+1);if(!/\bopportunity attacks?\b/i.test(english))continue;assert.equal(hasOpportunityAttackCalque(english,words.desc),false,registryKey+'/'+key.split('\0')[0]);checked++;}
console.log(JSON.stringify({correctedDefinitions:4,allPublishedOpportunityDefinitionsChecked:checked,ordinaryAdverbPreserved:true,canonicalEnglishAndNumbersUnchanged:true,auditTightenedWithoutNewExceptions:true}));
