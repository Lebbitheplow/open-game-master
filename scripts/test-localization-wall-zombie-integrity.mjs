import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {register} from 'node:module';
import {assertWallZombieIntegrity} from './lib/localization-wall-zombie-integrity.mjs';
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const {printedBlockDisplay}=await import('../src/lib/i18n/printed-ability-display-logic.ts');
const {printedBlockOf,normalizePrintedBlock}=await import('../src/lib/bestiary/printed-block.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url))),hash=value=>createHash('sha256').update(value).digest('hex');
const review=read('docs/localization/upgrades/v0.44.1/wall-ice-zombie-integrity-review.json'),repairs=read('src/lib/i18n/printed-source-repairs-ru.json'),registry=read('src/lib/i18n/printed-abilities-ru.json');
assert.equal(review.entries.length,2);
let negatives=0,proofNegatives=0,liveSources=0,sourceVariants=0;
for(const row of review.entries){
 const repair=repairs.find(x=>x.id===row.id);assertWallZombieIntegrity(row,repair);
 const before=JSON.stringify(row.canonicalBlock),base=structuredClone(row.canonicalBlock);
 const variants=[base,normalizePrintedBlock(base)];
 if(row.slug==='coven-winter-hag-a5e'){
  const fullName=structuredClone(base);fullName.actions[7].name=row.sourceWitness.rawContinuationName;variants.push(fullName,normalizePrintedBlock(fullName));
 }
 for(const block of variants){
  const original=JSON.stringify(block),shown=printedBlockDisplay(block,'ru');assert.equal(shown.actions.length,block.actions.length-row.canonicalFragments.length+1);
  const fields=shown.actions.filter(x=>x.name===row.russianName);assert.equal(fields.length,1);assert.equal(fields[0].desc,row.russian);assert.equal(fields[0].engine,row.sourceEngine);
  assert.equal(JSON.stringify(block),original);for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(printedBlockDisplay(block,locale),block);sourceVariants++;
 }
 assert.equal(JSON.stringify(row.canonicalBlock),before);
 const known=registry[row.registryKey].abilities[row.ability+'\0'+row.english];assert.deepEqual(known,{name:row.russianName,desc:row.russian});
 const completeSaved={source:base.source,traits:[],actions:[{name:row.ability,desc:row.english,engine:row.sourceEngine}],bonus:[],reactions:[],legendary:[]};assert.equal(printedBlockDisplay(completeSaved,'ru').actions[0].desc,row.russian);
 const refuse=block=>{const before=JSON.stringify(block);assert.ok(!printedBlockDisplay(block,'ru').actions.some(x=>x.desc===row.russian));assert.equal(JSON.stringify(block),before);negatives++;};
 for(const section of ['traits','actions','bonus','reactions','legendary'])for(let i=0;i<(base[section]??[]).length;i++){
  for(const field of ['name','desc','engine']){const changed=structuredClone(base);changed[section][i][field]=field==='engine'?(changed[section][i].engine==='runs'?'text':'runs'):changed[section][i][field]+' My own change.';refuse(changed);}
  const missing=structuredClone(base);missing[section].splice(i,1);refuse(missing);
  const duplicate=structuredClone(base);duplicate[section].push(structuredClone(base[section][i]));refuse(duplicate);
 }
 for(const source of [undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My notebook'},{name:row.name,document:row.document==='cc'?'Tome of Beasts 2023':'SRD 5.1'}])refuse({...base,source});
 const sentinel={name:'My ability',desc:'My own rule · Авторское правило.',engine:'text'};assert.strictEqual(printedBlockDisplay({...base,actions:[...base.actions,sentinel]},'ru').actions.at(-1),sentinel);
 for(const mutate of [x=>{x.slug='my-copy';},x=>{x.english+=' Invented rule.';x.sourceSha256=hash(x.english);},x=>{x.russian=x.russian.replace(/\d+/,'999');x.russianSha256=hash(x.russian);},x=>{x.sourceWitness.role='unsupported-guess';},x=>{x.canonicalRequirements[0].fragment.desc+=' Edited.';},x=>{x.canonicalFragments[0].engine='unknown';}]){const changed=structuredClone(row);mutate(changed);assert.throws(()=>assertWallZombieIntegrity(changed,repair));proofNegatives++;}
 if(process.env.OGM_UPGRADE_PUBLIC_FIXTURE){
  const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
  const {getEntryDetail}=await import('../src/lib/content/index.ts'),entry=getEntryDetail('monsters',row.slug),before=JSON.stringify(entry),actual=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);actual.source={name:entry.name,document:entry.document};assert.deepEqual(actual,base);
  if(row.slug==='crypt-spider')for(const[k,v]of Object.entries(row.sourceWitness.identity))assert.equal(entry.data[k],v);
  else assert.deepEqual(entry.data.actions[7],row.sourceWitness.rawContinuation);
  assert.equal(printedBlockDisplay(actual,'ru').actions.filter(x=>x.desc===row.russian).length,1);assert.equal(JSON.stringify(entry),before);assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);liveSources++;
 }
}
console.log(JSON.stringify({completeRules:2,canonicalFields:3,sourceVariants,negatives,proofNegatives,liveSources,canonicalAndAuthoredDataUnchanged:true,foreignLocalesUnchanged:5}));
