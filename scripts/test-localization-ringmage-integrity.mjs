import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {register} from 'node:module';
import {assertRingmageIntegrity} from './lib/localization-ringmage-integrity.mjs';
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-ringmage-integrity-'));
process.env.ODM_ENV_FILE=path.join(scratch,'absent.env');process.env.SQLITE_DB_PATH=path.join(scratch,'test.sqlite');process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString('hex');
globalThis.fetch=async()=>{throw new Error('No service or model is used in the published source test')};
process.once('exit',()=>fs.rmSync(scratch,{recursive:true,force:true}));
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const {printedBlockDisplay}=await import('../src/lib/i18n/printed-ability-display-logic.ts');
const {printedBlockOf}=await import('../src/lib/bestiary/printed-block.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url))),hash=value=>createHash('sha256').update(value).digest('hex');
const review=read('docs/localization/upgrades/v0.44.1/ringmage-source-integrity-review.json'),repairs=read('src/lib/i18n/printed-source-repairs-ru.json'),registry=read('src/lib/i18n/printed-abilities-ru.json');
assertRingmageIntegrity(review,repairs);
const[magic,multi]=review.entries,record=registry[magic.registryKey];
for(const row of review.entries)assert.deepEqual(record.abilities[row.ability+'\0'+row.english],{name:row.russianName,desc:row.russian});
const base={...structuredClone(review.canonicalBlock),source:{name:magic.name,document:magic.sourceTitle}},snapshot=JSON.stringify(base),shown=printedBlockDisplay(base,'ru');
assert.equal(shown.actions.length,4);assert.equal(base.actions.length,3);assert.equal(shown.traits.length,1);
assert.equal(shown.actions[1].name,magic.russianName);assert.equal(shown.actions[1].desc,magic.russian);assert.equal(shown.actions[1].engine,'text');
assert.equal(shown.actions[3].name,multi.russianName);assert.equal(shown.actions[3].desc,multi.russian);assert.equal(shown.actions[3].engine,'text');
for(const index of[0,2])assert.equal(shown.actions[index].engine,base.actions[index].engine);
assert.equal(JSON.stringify(base),snapshot);
for(const locale of['en','fr','es','de','zh'])assert.strictEqual(printedBlockDisplay(base,locale),base);
let protectedCases=0;
const preserved=block=>{const before=JSON.stringify(block),result=printedBlockDisplay(block,'ru');assert.ok(!result.actions.some(row=>row.name===magic.russianName&&row.desc===magic.russian));assert.ok(!result.actions.some(row=>row.name===multi.russianName&&row.desc===multi.russian));assert.equal(JSON.stringify(block),before);protectedCases++};
for(const section of['traits','actions'])for(const[index]of base[section].entries()){
 for(const field of['name','desc','engine']){const changed=structuredClone(base),row=changed[section][index];row[field]=field==='engine'?(row.engine==='text'?'runs':'text'):row[field]+' My own rule.';preserved(changed);}
 const missing=structuredClone(base);missing[section].splice(index,1);preserved(missing);
 const duplicate=structuredClone(base);duplicate[section].push(structuredClone(base[section][index]));preserved(duplicate);
}
for(const source of[undefined,{name:'Captain_Willow',document:magic.sourceTitle},{name:magic.name,document:'My authored notebook'}])preserved({...base,source});
const authored={name:'My authored action',desc:'My custom words and42points',engine:'text'},withExtra={...base,actions:[...base.actions,authored]},extraShown=printedBlockDisplay(withExtra,'ru');
assert.strictEqual(extraShown.actions.at(-1),authored);assert.equal(extraShown.actions.filter(row=>row.name===multi.russianName).length,0,'An authored extra action prevents missing-section append');
const complete={...base,actions:[{name:multi.ability,desc:multi.english,engine:'runs'},...base.actions]},completeBefore=JSON.stringify(complete),completeShown=printedBlockDisplay(complete,'ru');
assert.equal(completeShown.actions.filter(row=>row.name===multi.russianName).length,1);assert.equal(completeShown.actions[0].engine,'runs');assert.equal(completeShown.actions.length,4);assert.equal(JSON.stringify(complete),completeBefore);
let proofNegativeCases=0;
for(const mutate of[
 value=>{value.sourceWitness.license='unknown'},value=>{value.sourceWitness.role='publisher-page'},value=>{value.sourceWitness.identity.hit_points++},value=>{value.sourceWitness.verifiedMissingTail+=' My own rule.'},
 value=>{value.canonicalBlock.actions[1].desc+=' modified'},value=>{value.entries[0].english+=' More.'},value=>{value.entries[0].russian=value.entries[0].russian.replace('рукопашных атак оружием','рукопашных атак')},value=>{value.entries[0].russian=value.entries[0].russian.replace('до начала следующего хода мага колец','до конца следующего хода цели')},value=>{value.entries[1].russian=value.entries[1].russian.replace('три атаки','две атаки')},value=>{value.repairs[0].completeSection=false},value=>{value.engineCompatibility.status='fixed'},
]){const changed=structuredClone(review);mutate(changed);assert.throws(()=>assertRingmageIntegrity(changed,repairs));proofNegativeCases++;}
const glossary=read('docs/localization/rpg-glossary-ru.json');
for(const term of magic.optionTerms){const entry=glossary.entries.find(row=>row.key==='upgrade-v0452:ringmage-options:'+term.english);assert.ok(entry);assert.equal(entry.russian,term.russian);assert.equal(entry.definitionBinding.kind,'printed-reference');assert.equal(entry.definitionBinding.sourceSha256,magic.sourceSha256);assert.equal(entry.definitionBinding.registryKey,magic.registryKey);assert.equal(entry.rationale,term.rationale);}
const legacy=registry['pack:tob:dwarven-ringmage'],legacyDefinitions=Object.entries(legacy.abilities).filter(([key])=>key.startsWith('Ring Magic\0'));assert.equal(legacyDefinitions.length,1);
const[legacyKey,legacyWords]=legacyDefinitions[0];assert.equal(hash(legacyKey.split('\0')[1]),'974061750afcaece104c809bf77645355454621e1aa041764ad3aad092382148');assert.equal(hash(legacyWords.desc),'4a80dfae3dbf87a6bae7dfab27b29c9cebe0f096a14bc4db72663e646a684584');
let actualPublishedSource=false;
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
 const {getEntryDetail}=await import('../src/lib/content/index.ts'),{parseMonster}=await import('../src/lib/bestiary/statblock.ts');
 const entry=getEntryDetail('monsters',magic.slug),before=JSON.stringify(entry);for(const[key,value]of Object.entries(review.sourceWitness.identity))assert.equal(entry.data[key],value);
 const raw=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);assert.deepEqual(raw,review.canonicalBlock);
 const stats=parseMonster(entry.data,entry.data.cr),statsBefore=JSON.stringify(stats),block={...structuredClone(stats.printed),source:base.source},result=printedBlockDisplay(block,'ru');
 assert.equal(result.actions.length,4);assert.equal(result.actions[1].desc,magic.russian);assert.equal(result.actions[3].desc,multi.russian);assert.equal(result.actions[3].engine,'text');assert.equal(stats.printed.actions.some(row=>row.name==='Multiattack'),false,'Display recovery adds no canonical action');
 assert.equal(JSON.stringify(stats),statsBefore);assert.equal(JSON.stringify(entry),before);
 const old=getEntryDetail('monsters','dwarven-ringmage'),oldBefore=JSON.stringify(old),oldRaw=printedBlockOf(old.data,old.data.actions??[],old.data.special_abilities??[],old.data.bonus_actions??[]);oldRaw.source={name:old.name,document:old.document};
 const oldShown=printedBlockDisplay(oldRaw,'ru'),oldFields=['traits','actions','bonus','reactions','legendary'].flatMap(section=>oldShown[section]??[]);assert.equal(oldFields.filter(row=>row.name===legacyWords.name&&row.desc===legacyWords.desc).length,1);assert.ok(!oldFields.some(row=>row.desc===magic.russian));assert.equal(JSON.stringify(old),oldBefore);
 assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);actualPublishedSource=true;
}
console.log(JSON.stringify({completeOptionsRecovered:4,publishedManualActionsRecovered:1,protectedCases,proofNegativeCases,actualPublishedSource,legacy2016ByteExact:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true,executableActionsAdded:0,canonicalMissingMultiattackNotClaimedFixed:true}));
