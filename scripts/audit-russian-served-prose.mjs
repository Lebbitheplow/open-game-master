// Read-only actual public-pack display audit. No game database, provider or external model.
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import {parseArgs} from 'node:util';
const root=path.resolve(import.meta.dirname,'..');
const {values:args}=parseArgs({options:{out:{type:'string'}}});
assert.ok(args.out,'Supply an evidence output path with --out.');
const fixture=process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
assert.ok(fixture&&process.env.CONTENT_DB_PATH,'Explicitly supply the same pinned public fixture in both path variables.');
assert.equal(fs.realpathSync(fixture),fs.realpathSync(process.env.CONTENT_DB_PATH));
const expected=JSON.parse(fs.readFileSync(path.join(root,'docs/localization/upgrades/v0.44.1/complete-trait-projection-review.json'))).publicPackSha256;
assert.equal(createHash('sha256').update(fs.readFileSync(fixture)).digest('hex'),expected);
register(pathToFileURL(root+'/scripts/lib/register-alias.mjs'),import.meta.url);
await import(pathToFileURL(root+'/src/lib/i18n/ru-catalog.ts'));
const {getEntryDetail}=await import(pathToFileURL(root+'/src/lib/content/index.ts'));
const {describeContentEntry}=await import(pathToFileURL(root+'/src/lib/help/index.ts'));
const {referenceDescriptionText}=await import(pathToFileURL(root+'/src/lib/i18n/reference-display-logic.ts'));
const {structuredPublishedDescription}=await import(pathToFileURL(root+'/src/lib/i18n/published-structured-display-logic.ts'));
const {backgroundFeatureLabel}=await import(pathToFileURL(root+'/src/lib/content/names.ts'));
const {displayRulesText}=await import(pathToFileURL(root+'/src/lib/i18n/rules-display-logic.ts'));
const {printedBlockDisplay}=await import(pathToFileURL(root+'/src/lib/i18n/printed-ability-display-logic.ts'));
const {printedBlockOf}=await import(pathToFileURL(root+'/src/lib/bestiary/printed-block.ts'));
const {createRequire}=await import('node:module');
const req=createRequire(root+'/package.json');
const Database=req('better-sqlite3-multiple-ciphers');
const db=new Database(fixture,{readonly:true,fileMustExist:true});
const sha=s=>createHash('sha256').update(s).digest('hex');
const proseKeys=new Set(['desc','table','traits','feature_desc','suggested_characteristics','equipment','languages','skill_proficiencies','tool_proficiencies','prof_skills','prof_tools','prof_armor','prof_weapons','prof_saving_throws','hp_at_1st_level','hp_at_higher_levels','subtypes_name','higher_level','higherLevel','description','benefits','effects_desc','prerequisite','prerequisites','feature']);
const printedKeys=new Set(['actions','special_abilities','bonus_actions','reactions','legendary_actions','legendary_desc']);
const rows=[],summaries={},served=new Set();
const seenFields=new Map();
const words=text=>text.replace(/\{#[^}]+\}|<[^<>]+>|\]\([^)]*\)|\b\d*d\d+\b/gi,'').match(/[a-zA-Z]{3,}/g)??[];
function inspect(entry,text,field){
 const structured=field==='reader.assembled'?structuredPublishedDescription(entry.kind,entry,'ru'):undefined;
 const base=structured!==undefined?structured:entry.kind==='backgrounds'&&field==='feature'?backgroundFeatureLabel(entry.slug,text,'ru'):displayRulesText('ru',text,entry.slug);
 const translated=referenceDescriptionText(entry.kind,entry,base,'ru');
 const remaining=[...new Set(words(translated))];
 const row={kind:entry.kind,slug:entry.slug,name:entry.name,document:entry.documentSlug,field,english:text,russian:translated,sourceSha256:sha(text),russianSha256:sha(translated),remaining};
 rows.push(row);
 if(remaining.length)seenFields.set(row.sourceSha256,row);
}
function walk(entry,value,field){
 if(Array.isArray(value)){for(let i=0;i<value.length;i++)walk(entry,value[i],`${field}[${i}]`);return;}
 if(!value||typeof value!=='object')return;
 for(const [key,val]of Object.entries(value)){
  if(printedKeys.has(key)&&entry.kind==='monsters')continue;
  const where=field?`${field}.${key}`:key;
  if(proseKeys.has(key)&&typeof val==='string'&&val.trim())inspect(entry,val,where);
  else if(proseKeys.has(key)&&Array.isArray(val)&&val.every(v=>typeof v==='string'))inspect(entry,val.join('\n\n'),where);
  else if(val&&typeof val==='object')walk(entry,val,where);
 }
}
for(const kind of ['classes','archetypes','races','feats','backgrounds','items','spells','monsters']){
 let raw=0,actual=0;
 for(const row of db.prepare(`select slug from ${kind}`).all()){
  raw++; const entry=getEntryDetail(kind,row.slug);
  if(!entry)continue;
  const identity=kind+'\0'+entry.slug;
  if(served.has(identity))continue;
  served.add(identity); actual++;
  walk({...entry,kind},entry.data,'');
  const assembled=describeContentEntry(entry.data), structured=structuredPublishedDescription(kind,entry,'ru');
  // A prerequisite-only v2 source can have no canonical assembled text.
  // Audit its actual Russian reader as well; do not silently omit the path.
  if(assembled||structured)inspect({...entry,kind},assembled??'','reader.assembled');
  if(kind==='monsters'){
   const data=entry.data;
   const rawBlock=printedBlockOf(data,data.actions??[],data.special_abilities??[],data.bonus_actions??[]);
   if(rawBlock){
    rawBlock.source={name:entry.name,document:entry.document};
    const shown=printedBlockDisplay(rawBlock,'ru');
    for(const field of ['traits','actions','bonus','reactions','legendary'])for(let i=0;i<(rawBlock[field]?.length??0);i++){
     const before=rawBlock[field][i],after=shown[field][i];
     const remaining=[...new Set(words(after.desc))];
     const value={kind,slug:entry.slug,name:entry.name,document:entry.documentSlug,field:`printed.${field}[${i}]`,ability:before.name,english:before.desc,russian:after.desc,sourceSha256:sha(before.desc),russianSha256:sha(after.desc),remaining};
     rows.push(value);if(remaining.length)seenFields.set(value.sourceSha256,value);
    }
    // The full-block reader displays this separately from its action list.
    // Do not lose the introductory count/turn/incapacitation rules merely
    // because they were not stored as an individual named action.
    if(rawBlock.legendary.length && rawBlock.legendaryDesc){
     const english=rawBlock.legendaryDesc,russian=shown.legendaryDesc??english;
     const remaining=[...new Set(words(russian))];
     const value={kind,slug:entry.slug,name:entry.name,document:entry.documentSlug,field:'printed.legendaryDesc',ability:'Legendary actions introduction',english,russian,sourceSha256:sha(english),russianSha256:sha(russian),remaining};
     rows.push(value);if(remaining.length)seenFields.set(value.sourceSha256,value);
    }
   }
  }
 }
 const own=rows.filter(r=>r.kind===kind); summaries[kind]={rawRows:raw,servedRows:actual,fields:own.length,fieldsWithLatin:own.filter(r=>r.remaining.length).length,definitionsWithLatin:new Set(own.filter(r=>r.remaining.length).map(r=>r.slug)).size};
 console.log(kind,summaries[kind]);
}
db.close();
const gaps=[...seenFields.values()];
const report={publicPackSha256:expected,scope:'Actual getEntryDetail responses from the pinned public release pack, including raw prose, effects_desc, prerequisites and complete assembled readers, with contextual feature labels; excluding unsupported 2024 rows. This audits the reference source view; an SRD info dialog may additionally prefer its existing canonical rulebook page. Latin fields are candidates for review, not automatic translation failures: publication titles, technical literals and formulas need source-qualified review.',summaries,uniqueUnreviewedFields:gaps.length,unreviewedWordCount:gaps.reduce((n,r)=>n+(r.english.match(/\S+/g)?.length??0),0),rows};
fs.writeFileSync(path.resolve(args.out),JSON.stringify(report,null,2)+'\n');
console.log('unique candidates',report.uniqueUnreviewedFields,'words',report.unreviewedWordCount);
