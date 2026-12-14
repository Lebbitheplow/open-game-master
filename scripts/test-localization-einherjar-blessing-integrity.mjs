import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {register} from 'node:module';
import {assertEinherjarBlessingIntegrity} from './lib/localization-einherjar-blessing-integrity.mjs';
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'ogm-einherjar-integrity-'));
process.env.ODM_ENV_FILE=path.join(scratch,'absent.env');process.env.SQLITE_DB_PATH=path.join(scratch,'test.sqlite');process.env.DB_ENCRYPTION_KEY=randomBytes(32).toString('hex');
globalThis.fetch=async()=>{throw new Error('No service or model is used in the published source test')};
process.once('exit',()=>fs.rmSync(scratch,{recursive:true,force:true}));
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const {printedBlockDisplay}=await import('../src/lib/i18n/printed-ability-display-logic.ts');
const {printedBlockOf}=await import('../src/lib/bestiary/printed-block.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url))),hash=value=>createHash('sha256').update(value).digest('hex');
const review=read('docs/localization/upgrades/v0.44.1/einherjar-blessing-integrity-review.json'),repairs=read('src/lib/i18n/printed-source-repairs-ru.json'),registry=read('src/lib/i18n/printed-abilities-ru.json');
assertEinherjarBlessingIntegrity(review,repairs);
const row=review.entries[0],record=registry[row.registryKey];
assert.deepEqual(record.abilities[row.ability+'\0'+row.english],{name:row.russianName,desc:row.russian});
assert.ok(!record.abilities[row.ability+'\0'+review.sourceWitness.availableCanonicalPrefix],'A truncated intro must not be approved as a complete definition');
const base={...structuredClone(review.canonicalBlock),source:{name:row.name,document:row.sourceTitle}},snapshot=JSON.stringify(base),shown=printedBlockDisplay(base,'ru');
assert.equal(shown.actions.length,4);assert.equal(base.actions.length,4);assert.equal(shown.traits.length,3);
assert.equal(shown.actions[3].name,row.russianName);assert.equal(shown.actions[3].desc,row.russian);assert.equal(shown.actions[3].engine,'runs');
for(const section of ['traits','actions'])for(const[index,item]of base[section].entries())assert.equal(shown[section][index].engine,item.engine);
assert.equal(JSON.stringify(base),snapshot);
for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(printedBlockDisplay(base,locale),base);
let protectedCases=0;
const preserved=block=>{const before=JSON.stringify(block),result=printedBlockDisplay(block,'ru');assert.ok(!result.actions.some(x=>x.name===row.russianName&&x.desc===row.russian));assert.equal(JSON.stringify(block),before);protectedCases++};
for(const section of ['traits','actions'])for(const[index]of base[section].entries()){
 for(const field of ['name','desc','engine']){const changed=structuredClone(base),item=changed[section][index];item[field]=field==='engine'?(item.engine==='text'?'runs':'text'):item[field]+' My own rule.';preserved(changed);}
 const missing=structuredClone(base);missing[section].splice(index,1);preserved(missing);
 const duplicate=structuredClone(base);duplicate[section].push(structuredClone(base[section][index]));preserved(duplicate);
}
for(const source of [undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}])preserved({...base,source});
const authored={name:'My authored action',desc:'My custom words and42points',engine:'text'},extra={...base,actions:[...base.actions,authored]};assert.strictEqual(printedBlockDisplay(extra,'ru').actions.at(-1),authored);
const complete=structuredClone(base);complete.actions[3].desc=row.english;const completeBefore=JSON.stringify(complete),completeShown=printedBlockDisplay(complete,'ru');assert.equal(completeShown.actions.length,4);assert.equal(completeShown.actions[3].desc,row.russian);assert.equal(completeShown.actions[3].engine,'runs');assert.equal(JSON.stringify(complete),completeBefore);
let proofNegativeCases=0;
for(const mutate of [value=>{value.sourceWitness.license='unknown'},value=>{value.sourceWitness.role='publisher-page'},value=>{value.sourceWitness.identity.hit_points++},value=>{value.sourceWitness.verifiedMissingTail+=' My own rule.'},value=>{value.canonicalBlock.actions[3].desc+=' modified'},value=>{value.entries[0].english+=' More.'},value=>{value.entries[0].russian=value.entries[0].russian.replace('любым оружием','рукопашным оружием')},value=>{value.entries[0].russian=value.entries[0].russian.replace('пока оно не завершит','пока эйнхерий не завершит')},value=>{value.repairs[0].requires.pop()},value=>{value.entries[0].sourceEngine='text'},value=>{value.engineCompatibility.status='fixed'}]){const changed=structuredClone(review);mutate(changed);assert.throws(()=>assertEinherjarBlessingIntegrity(changed,repairs));proofNegativeCases++;}
const glossary=read('docs/localization/rpg-glossary-ru.json');
for(const term of row.optionTerms){const entry=glossary.entries.find(x=>x.key==='upgrade-v0452:einherjar-options:'+term.english);assert.ok(entry);assert.equal(entry.russian,term.russian);assert.equal(entry.definitionBinding.kind,'printed-reference');assert.equal(entry.definitionBinding.sourceSha256,row.sourceSha256);assert.equal(entry.definitionBinding.registryKey,row.registryKey);assert.equal(entry.rationale,term.rationale);}
assert.equal(hash(JSON.stringify(registry['pack:tob:einherjar'])),review.legacy2016RegistrySha256);
let actualPublishedSource=false;
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
 const {getEntryDetail}=await import('../src/lib/content/index.ts'),{parseMonster}=await import('../src/lib/bestiary/statblock.ts');
 const entry=getEntryDetail('monsters',row.slug),before=JSON.stringify(entry);for(const[key,value]of Object.entries(review.sourceWitness.identity))assert.equal(entry.data[key],value);
 const raw=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);assert.deepEqual(raw,review.canonicalBlock);
 const stats=parseMonster(entry.data,entry.data.cr),statsBefore=JSON.stringify(stats),block={...structuredClone(stats.printed),source:base.source},result=printedBlockDisplay(block,'ru');
 assert.equal(result.actions.length,4);assert.equal(result.actions[3].desc,row.russian);assert.equal(result.actions[3].engine,stats.printed.actions[3].engine);assert.equal(stats.printed.actions[3].desc,review.sourceWitness.availableCanonicalPrefix);
 assert.equal(JSON.stringify(stats),statsBefore);assert.equal(JSON.stringify(entry),before);
 const old=getEntryDetail('monsters','einherjar'),oldBefore=JSON.stringify(old),oldRaw=printedBlockOf(old.data,old.data.actions??[],old.data.special_abilities??[],old.data.bonus_actions??[]);oldRaw.source={name:old.name,document:old.document};
 assert.ok(!printedBlockDisplay(oldRaw,'ru').actions.some(x=>x.desc===row.russian));assert.equal(JSON.stringify(old),oldBefore);
 assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);actualPublishedSource=true;
}
console.log(JSON.stringify({completeOptionsRecovered:2,protectedCases,proofNegativeCases,actualPublishedSource,legacy2016ByteExact:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true,executableActionsAdded:0,noDurationInvented:true}));
