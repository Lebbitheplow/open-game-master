import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {register} from 'node:module';
import {assertMissingPublishedAction} from './lib/localization-missing-published-actions.mjs';
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const {printedBlockDisplay}=await import('../src/lib/i18n/printed-ability-display-logic.ts');
const {printedBlockOf}=await import('../src/lib/bestiary/printed-block.ts');
const {contentName}=await import('../src/lib/content/names.ts');
const read=name=>JSON.parse(fs.readFileSync(new URL('../'+name,import.meta.url)));
const hash=text=>createHash('sha256').update(text).digest('hex');
const review=read('docs/localization/upgrades/v0.44.1/akkorokamui-missing-actions-review.json');
const registry=read('src/lib/i18n/printed-abilities-ru.json');
const repairs=read('src/lib/i18n/printed-source-repairs-ru.json');
assert.equal(review.entries.length,4);
assert.deepEqual(review.entries.map(row=>row.ability),['Tentacle','Radiant Wave (Recharge 6)','Healing Touch (3/Day)','Spellcasting']);
for(const row of review.entries){
 assertMissingPublishedAction(row,repairs.find(repair=>repair.id===row.id));
 assert.deepEqual(registry[row.registryKey].abilities[row.ability+'\0'+row.english],{name:row.russianName,desc:row.russian});
}
const first=review.entries[0],source={name:first.name,document:first.sourceTitle};
const base={source,traits:[],actions:structuredClone(first.canonicalActionFragments),bonus:[],reactions:[],legendary:[]};
for(const {section,fragment}of first.canonicalRequirements)base[section].push(structuredClone(fragment));
const frozen=JSON.stringify(base),shown=printedBlockDisplay(base,'ru');
assert.equal(shown.actions.length,5);
assert.deepEqual(shown.actions.slice(1).map(row=>({name:row.name,desc:row.desc,engine:row.engine})),review.entries.map(row=>({name:row.russianName,desc:row.russian,engine:'text'})));
assert.equal(shown.actions[0].engine,base.actions[0].engine);
assert.equal(JSON.stringify(base),frozen);
for(const section of ['traits','actions','bonus','reactions','legendary'])for(const row of shown[section]){
 assert.doesNotMatch((row.name+' '+row.desc).replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/,'Every rule of this restored published creature is Russian');
}
for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(printedBlockDisplay(base,locale),base);
let protectedCases=0;
const noAppend=block=>{const before=JSON.stringify(block);assert.equal(printedBlockDisplay(block,'ru').actions.length,block.actions.length);assert.equal(JSON.stringify(block),before);protectedCases++;};
for(const field of ['name','desc','engine']){
 const edited=structuredClone(base);
 edited.actions[0][field]=field==='engine'?(edited.actions[0].engine==='text'?'runs':'text'):edited.actions[0][field]+' My custom rule.';
 noAppend(edited);
}
for(const [index,requirement]of first.canonicalRequirements.entries()){
 for(const field of ['name','desc','engine']){
  const edited=structuredClone(base),position=first.canonicalRequirements.slice(0,index).filter(row=>row.section===requirement.section).length;
  edited[requirement.section][position][field]=field==='engine'?(edited[requirement.section][position].engine==='text'?'runs':'text'):edited[requirement.section][position][field]+' My edited rule.';
  noAppend(edited);
 }
 const duplicate=structuredClone(base);duplicate[requirement.section].push(structuredClone(requirement.fragment));noAppend(duplicate);
}
const extra=structuredClone(base);extra.actions.push({name:'My authored ability',desc:'A custom action with its own rules.',engine:'text'});noAppend(extra);
assert.strictEqual(printedBlockDisplay(extra,'ru').actions.at(-1),extra.actions.at(-1));
for(const wrong of [undefined,{name:'Captain_Willow',document:first.sourceTitle},{name:first.name,document:'My authored book'}]){
 const block={...base,source:wrong};assert.strictEqual(printedBlockDisplay(block,'ru'),block);protectedCases++;
}
const legacy={...structuredClone(base),actions:[...structuredClone(base.actions),...review.entries.map(row=>({name:row.ability,desc:row.english,engine:'runs'}))]};
const old=JSON.stringify(legacy),legacyShown=printedBlockDisplay(legacy,'ru');
assert.equal(legacyShown.actions.length,5,'A complete old source snapshot is never appended twice');
for(const [index,row]of review.entries.entries())assert.deepEqual(legacyShown.actions[index+1],{name:row.russianName,desc:row.russian,engine:'runs'});
assert.equal(JSON.stringify(legacy),old);
for(const[index,row]of review.entries.entries()){
 const changed=structuredClone(legacy);changed.actions[index+1].desc+=' My own extra effect.';
 assert.strictEqual(printedBlockDisplay(changed,'ru').actions[index+1],changed.actions[index+1]);noAppend(changed);
 const renamed=structuredClone(legacy);renamed.actions[index+1].name='My custom '+row.ability;
 assert.strictEqual(printedBlockDisplay(renamed,'ru').actions[index+1],renamed.actions[index+1]);noAppend(renamed);
}
let witnessNegativeCases=0;
for(const row of review.entries)for(const mutate of [
 row=>{row.slug='MyNpc';},row=>{row.sourceTitle='MyBook';},row=>{row.english+=' extra';},
 row=>{row.russian+=' 99';},row=>{row.sourceWitness.identity.hit_points++;},
 row=>{row.canonicalRequirements[0].fragment.desc+=' edited';},
 row=>{row.completeSection=false;},row=>{row.canonicalSourceEngine='runs';},
]){
 const changed=structuredClone(row);mutate(changed);
 assert.throws(()=>assertMissingPublishedAction(changed,repairs.find(repair=>repair.id===row.id)));witnessNegativeCases++;
}
assert.match(review.entries[0].russian,/восемь щупалец.*одну цель/);
assert.match(review.entries[1].russian,/враждебное.*Телосложения со Сл 17.*36 \(8d8\) урона излучением.*Нежить.*с помехой/s);
assert.match(review.entries[2].russian,/другого существа.*20 \(3d8 \+ 2\).*проклятий, болезней, яда, слепоты и глухоты/);
for(const spell of review.spellNames)assert.ok(review.entries[3].russian.includes(contentName('spells',spell,'ru')));
assert.match(review.entries[3].russian,/Мудрость.*Сл спасброска от заклинаний 17.*Неограниченно.*3\/день каждое.*Знание легенд \(действием\).*1\/день.*Обет \(действием\)/s);
let actualCurrentSource=false,actualLegacyNormalized=false;
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if(fixture){
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
 const {getEntryDetail}=await import('../src/lib/content/index.ts');
 const entry=getEntryDetail('monsters',first.slug),original=JSON.stringify(entry);
 assert.equal(entry.name,first.name);assert.equal(entry.document,first.sourceTitle);assert.deepEqual(entry.data.spell_list,[]);
 for(const[key,value]of Object.entries(first.sourceWitness.identity))assert.equal(entry.data[key],value);
 const block=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);block.source=source;
 assert.deepEqual(block.actions,first.canonicalActionFragments);
 for(const requirement of first.canonicalRequirements)assert.equal(block[requirement.section].filter(row=>row.name===requirement.fragment.name&&row.desc===requirement.fragment.desc&&row.engine===requirement.fragment.engine).length,1);
 assert.equal(printedBlockDisplay(block,'ru').actions.length,5);assert.equal(JSON.stringify(entry),original);actualCurrentSource=true;
 const historicalData=structuredClone(entry.data);historicalData.actions.push(...review.entries.map(row=>({name:row.ability,desc:row.sourceWitness.english})));
 const oldBlock=printedBlockOf(historicalData,historicalData.actions,historicalData.special_abilities??[],historicalData.bonus_actions??[]);oldBlock.source=source;
 const before=JSON.stringify(oldBlock),translated=printedBlockDisplay(oldBlock,'ru');assert.equal(translated.actions.length,5);
 for(const row of review.entries){const index=oldBlock.actions.findIndex(a=>a.name===row.ability&&a.desc===row.english);assert.ok(index>=0,'A normalizer-derived complete historical action matches the source witness');assert.equal(translated.actions[index].name,row.russianName);assert.equal(translated.actions[index].desc,row.russian);assert.equal(translated.actions[index].engine,oldBlock.actions[index].engine);}
 assert.equal(JSON.stringify(oldBlock),before);assert.equal(JSON.stringify(entry),original);assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);actualLegacyNormalized=true;
}
console.log(JSON.stringify({restoredPublishedRules:4,currentRussianActions:5,sourceSiblingGuards:12,protectedCases,witnessNegativeCases,actualCurrentSource,actualLegacyNormalized,canonicalSpellListRemainsEmpty:true,newExecutableActions:0,persistedDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
