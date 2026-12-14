import assert from'node:assert/strict';
import fs from'node:fs';
import{createHash}from'node:crypto';
import{register}from'node:module';
import{assertLeadershipIntegrity}from'./lib/localization-leadership-integrity.mjs';
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const{printedBlockDisplay}=await import('../src/lib/i18n/printed-ability-display-logic.ts');
const{printedBlockOf,normalizePrintedBlock}=await import('../src/lib/bestiary/printed-block.ts');
const{displayRulesText}=await import('../src/lib/i18n/rules-display-logic.ts');
const{contentName}=await import('../src/lib/content/names.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url))),hash=value=>createHash('sha256').update(value).digest('hex');
const review=read('docs/localization/upgrades/v0.44.1/leadership-source-integrity-review.json'),repairs=read('src/lib/i18n/printed-source-repairs-ru.json'),registry=read('src/lib/i18n/printed-abilities-ru.json');
assertLeadershipIntegrity(review,repairs);
const base=structuredClone(review.sourceFamily.canonicalBlock);base.source={name:'Centaur Chieftain',document:'Creature Codex'};
let sourceVariants=0,negativeCases=0,liveFields=0;
function verify(value){const before=JSON.stringify(value),shown=printedBlockDisplay(value,'ru');assert.equal(shown.actions.length,6);assert.equal(shown.actions[4].name,review.entries[0].russianName);assert.equal(shown.actions[4].desc,review.entries[0].russian);assert.equal(shown.actions[4].engine,value.actions[4].engine);assert.equal(JSON.stringify(value),before);sourceVariants++;}
verify(base);verify(normalizePrintedBlock(base));
function refuse(value){const before=JSON.stringify(value),shown=printedBlockDisplay(value,'ru');assert.ok(!shown.actions.some(row=>row.desc===review.entries[0].russian));assert.equal(JSON.stringify(value),before);negativeCases++;}
for(const index of[4,5]){
 for(const field of['name','desc','engine']){const value=structuredClone(base),row=value.actions[index];row[field]=field==='engine'?row.engine==='text'?'runs':'text':row[field]+' My own words.';refuse(value);}
 const missing=structuredClone(base);missing.actions.splice(index,1);refuse(missing);
 const duplicate=structuredClone(base);duplicate.actions.push(structuredClone(base.actions[index]));refuse(duplicate);
}
for(const requirement of review.sourceFamily.canonicalRequirements)for(const field of['name','desc','engine']){const value=structuredClone(base),row=value[requirement.section].find(row=>row.name===requirement.fragment.name&&row.desc===requirement.fragment.desc);row[field]=field==='engine'?row.engine==='text'?'runs':'text':row[field]+' Authored edit.';refuse(value);}
const reordered=structuredClone(base);[reordered.actions[4],reordered.actions[5]]=[reordered.actions[5],reordered.actions[4]];refuse(reordered);
for(const source of[undefined,{name:'Captain_Willow',document:'Creature Codex'},{name:'Centaur Chieftain',document:'My notebook'}])refuse({...base,source});
for(const locale of['en','fr','es','de','zh'])assert.strictEqual(printedBlockDisplay(base,locale),base);
const authored={name:'Captain_Willow',desc:'My rule · Моё правило.',engine:'runs'};assert.strictEqual(printedBlockDisplay({...base,actions:[...base.actions,authored]},'ru').actions.at(-1),authored);
for(const row of review.entries){
 assert.deepEqual(registry[row.registryKey].abilities[row.ability+'\0'+row.english],{name:row.russianName,desc:row.russian});
 const value={source:{name:row.name,document:row.sourceTitle},traits:[],actions:[{name:row.ability,desc:row.english,engine:row.sourceEngine}],bonus:[],reactions:[],legendary:[]};const before=JSON.stringify(value);
 const shown=printedBlockDisplay(value,'ru').actions[0];assert.equal(shown.name,row.russianName);assert.equal(shown.desc,row.russian);assert.equal(JSON.stringify(value),before);
 for(const locale of['en','fr','es','de','zh'])assert.strictEqual(printedBlockDisplay(value,locale),value);
}
for(const name of['Detect Thoughts','Mage Hand','Dimension Door','Telekinesis','Hallucinatory Terrain'])assert.ok(review.entries[1].russian.includes(contentName('spells',name,'ru')));
assert.ok(review.entries[1].russian.includes('рука невидима'));assert.ok(review.entries[1].russian.includes('Мираж (действием)'));assert.ok(review.entries[1].russian.includes('3/день каждое'));
const correction=review.correction;
assert.equal(registry.knight.abilities[correction.abilityKey].desc,correction.russianAfter);
const page=read('src/lib/rulebook/srd-5.1-ru.json').pages.find(row=>row.id==='knight');assert.equal(hash(page.md),correction.rulebookPageAfterSha256);assert.ok(!page.md.includes(correction.russianBefore));
assert.ok(displayRulesText('ru',correction.displayKey).includes(correction.russianAfter));for(const locale of['en','fr','es','de','zh'])assert.equal(displayRulesText(locale,correction.displayKey),correction.displayKey);
const own='My authored rule: grant advantage and d4 to Captain_Willow.';assert.equal(displayRulesText('ru',own),own);
let proofNegativeCases=0;for(const mutate of[value=>{value.sourceFamily.canonicalBlock.actions[5].desc+=' Authored';},value=>{value.sourceFamily.canonicalFragments.reverse();},value=>{value.entries[0].english+=' Another rule.';},value=>{value.repairs[0].requires=[];},value=>{value.correction.russianAfter=value.correction.russianBefore;},value=>{value.entries[1].russian=value.entries[1].russian.replace('18','17');}]){const value=structuredClone(review);mutate(value);assert.throws(()=>assertLeadershipIntegrity(value,repairs));proofNegativeCases++;}
if(process.env.OGM_UPGRADE_PUBLIC_FIXTURE){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(process.env.OGM_UPGRADE_PUBLIC_FIXTURE));assert.equal(hash(fs.readFileSync(process.env.CONTENT_DB_PATH)),review.publicPackSha256);
 const{getEntryDetail}=await import('../src/lib/content/index.ts');
 for(const slug of['centaur-chieftain','cave-sovereign']){const source=getEntryDetail('monsters',slug),before=JSON.stringify(source);const block=printedBlockOf(source.data,source.data.actions??[],source.data.special_abilities??[],source.data.bonus_actions??[]);block.source={name:source.name,document:source.document};
  if(slug==='centaur-chieftain')verify(block);else{assert.equal(block.actions[5].desc,review.entries[1].english);assert.equal(block.actions[5].engine,review.entries[1].sourceEngine);assert.equal(printedBlockDisplay(block,'ru').actions[5].desc,review.entries[1].russian);}
  assert.equal(JSON.stringify(source),before);liveFields++;
 }
 assert.equal(hash(fs.readFileSync(process.env.CONTENT_DB_PATH)),review.publicPackSha256);
}
console.log(JSON.stringify({completeRules:2,canonicalFields:3,sourceVariants,negativeCases,proofNegativeCases,liveSourceGroups:liveFields,correctedExactDisplayProjections:3,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
