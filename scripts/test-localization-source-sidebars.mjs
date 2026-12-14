import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {register} from 'node:module';
import {assertPrintedSourceSidebar} from './lib/localization-source-sidebars.mjs';
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const {printedBlockDisplay}=await import('../src/lib/i18n/printed-ability-display-logic.ts');
const {printedBlockOf,normalizePrintedBlock}=await import('../src/lib/bestiary/printed-block.ts');
const {parseRulesBlocks}=await import('../src/lib/help/rules-text.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url)));
const review=read('docs/localization/upgrades/v0.45.0/printed-source-sidebars-review.json');
const repairs=read('src/lib/i18n/printed-source-repairs-ru.json');
const row=review.entries[0],repair=repairs.find(item=>item.id===row.id);
assert.equal(review.entries.length,1);
const approvedAppendIds = [
  "mold-zombie-iumenta-pox-sidebar",
  "tob-2023:rift-swine:chaos-mutations-table",
  "tob3:akkorokamui:missing-published-action:4",
  "tob3:akkorokamui:missing-published-action:3",
  "tob3:akkorokamui:missing-published-action:2",
  "tob3:akkorokamui:missing-published-action:1",
  "tob-2023:dwarvenringmage:missing-published-multiattack",
  "luck-leech-falling-fortunes-sidebar",
  "library-automaton-2023-familiar-sidebar",
  "ogre-artisan-curses-sidebar",
  "stryx-2023-familiar-sidebar",
  "a5e-troglodyte-stench-disease-sidebar",
  "witchlight-2023-familiar-sidebar",
  "dokkaebi-2022-bangmangi-magic-item-sidebar"
];
assert.deepEqual(repairs.filter(item => item.mode === 'append').map(item => item.id).sort(), approvedAppendIds.toSorted());
assert.ok(approvedAppendIds.includes(row.id));
for (const table of read('docs/localization/upgrades/v0.45.0/printed-source-tables-review.json').entries) assert.ok(approvedAppendIds.includes(table.id));
assertPrintedSourceSidebar(row,repair);
const make=()=>({source:{name:row.name,document:row.sourceTitle},traits:structuredClone(row.fragments),actions:row.requires.filter(item=>item.section==='actions').map(item=>structuredClone(item.fragment)),reactions:[],legendary:[]});
const block=make(),before=JSON.stringify(block),shown=printedBlockDisplay(block,'ru');
assert.equal(shown.traits.length,2);assert.equal(shown.actions.length,1);
assert.deepEqual(shown.traits[1],{name:row.russianName,desc:row.russian,engine:'text'});
assert.match(shown.traits[0].name,/Споровая гибель/);assert.match(shown.actions[0].name,/Чумное дыхание/);
assert.equal(shown.traits[0].engine,block.traits[0].engine);assert.equal(shown.actions[0].engine,block.actions[0].engine);
assert.equal(JSON.stringify(block),before);
assert.deepEqual(printedBlockDisplay(shown,'ru'),shown,'The display projection cannot append the sidebar twice');
assert.deepEqual(parseRulesBlocks(row.english).map(item=>item.kind),['paragraph','paragraph']);
assert.deepEqual(parseRulesBlocks(row.russian).map(item=>item.kind),['paragraph','paragraph']);
assert.match(row.russian,/заражённого гуманоида через 1d4 дня/);
assert.match(row.russian,/конце каждого продолжительного отдыха.*Телосложения со Сл 13.*7 \(2d6\).*максимум хитов.*равную полученному урону.*пока болезнь не будет вылечена/);
assert.match(row.russian,/максимум хитов до 0.*плесневым зомби через 1d4 часа после смерти.*двумя успешными спасбросками/);
assert.doesNotMatch(row.russian,/подряд|состояние «отравленный»|состояние «удушье»|половину урона/);
let negatives=0;
const reject=candidate=>{const before=JSON.stringify(candidate);assert.ok(!printedBlockDisplay(candidate,'ru').traits.some(item=>item.name===row.russianName&&item.desc===row.russian));assert.equal(JSON.stringify(candidate),before);negatives++};
for(const section of ['traits','actions'])for(const field of ['name','desc','engine']){
 const edited=make();edited[section][0][field]=field==='engine'?'text':edited[section][0][field]+' My edit.';reject(edited);
}
for(const section of ['traits','actions']){const missing=make();missing[section]=[];reject(missing);const duplicate=make();duplicate[section].push(structuredClone(duplicate[section][0]));reject(duplicate)}
reject({...make(),source:undefined});reject({...make(),source:{name:'My zombie',document:row.sourceTitle}});reject({...make(),source:{name:row.name,document:'My book'}});
for(const locale of ['en','fr','es','de','zh'])assert.strictEqual(printedBlockDisplay(block,locale),block);
for(const field of ['english','russian','sourceSha256','russianSha256','requiresSha256'])assert.throws(()=>assertPrintedSourceSidebar({...row,[field]:row[field]+'x'},repair));
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
let actualSourceChecked=false;
if(fixture){
 const hash=value=>createHash('sha256').update(value).digest('hex');
 assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH),fs.realpathSync(fixture));assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
 const {getEntryDetail}=await import('../src/lib/content/index.ts');
 const entry=getEntryDetail('monsters',row.slug),before=JSON.stringify(entry);assert.equal(entry.data.desc,'');
 for(const[key,value]of Object.entries(row.sourceWitness.identity))assert.equal(entry.data[key],value);
 assert.deepEqual(entry.data.special_abilities.find(item=>item.name==='Spore Death'),row.rawTrigger);
 assert.deepEqual(entry.data.actions.find(item=>item.name==='Plague Breath (Recharge 6)'),row.rawRequirement);
 const actual=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);actual.source={name:entry.name,document:entry.document};
 const canonical=JSON.stringify(actual);const shown=printedBlockDisplay(actual,'ru');assert.equal(shown.traits.length,actual.traits.length+1);assert.equal(shown.actions.length,actual.actions.length);
 assert.deepEqual(shown.traits[1],{name:row.russianName,desc:row.russian,engine:'text'});
 assert.equal(printedBlockDisplay(normalizePrintedBlock(actual),'ru').traits[1].desc,row.russian);
 assert.equal(JSON.stringify(actual),canonical);assert.equal(JSON.stringify(entry),before);assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);actualSourceChecked=true;
}
console.log(JSON.stringify({publishedSidebars:1,completeSourceRulesRequired:2,paragraphs:2,negativeAuthoredCases:negatives,actualSourceChecked,newExecutableRules:0,canonicalAndSavedDataUnchanged:true,foreignLocalesUnchanged:5}));
