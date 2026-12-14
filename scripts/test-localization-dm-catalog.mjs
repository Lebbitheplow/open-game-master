import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
register("./lib/register-alias.mjs",import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const {ADJUDICATIONS,consoleAdjudications}=await import("../src/lib/dm/invoke-catalog.ts");
const {dmCatalogEntryDisplay,dmCatalogGroupsDisplay}=await import("../src/lib/i18n/dm-catalog-display-logic.ts");
const {translate}=await import("../src/lib/i18n/translate.ts");
const read=file=>JSON.parse(fs.readFileSync(new URL(`../${file}`,import.meta.url)));
const review=read("docs/localization/upgrades/v0.45.1/console-headings-review.json");
const hash=s=>createHash("sha256").update(s).digest("hex");
const presentation=new Set(["label","summary","help","placeholder","message"]);
const mechanical=value=>Array.isArray(value)?value.map(mechanical):value&&typeof value==="object"?Object.fromEntries(Object.entries(value).filter(([key])=>!presentation.has(key)).map(([key,v])=>[key,mechanical(v)])):value;
const delta=read("docs/localization/upgrades/v0.45.2/console-delta-review.json");
const currentDelta=read("docs/localization/upgrades/v0.45.3/console-delta-review.json");
assert.equal(delta.previousSourceCatalogSha256,review.sourceCatalogSha256);
assert.equal(currentDelta.previousSourceCatalogSha256,delta.sourceCatalogSha256);
const realmDelta=read("docs/localization/upgrades/v0.46.1/console-delta-review.json");
assert.equal(realmDelta.previousSourceCatalogSha256,currentDelta.sourceCatalogSha256);
assert.equal(hash(JSON.stringify(ADJUDICATIONS)),realmDelta.sourceCatalogSha256,"Any new or changed builtin metadata needs a localization review");
const previousCatalog=structuredClone(ADJUDICATIONS);
assert.equal(realmDelta.addedFields.length,2);
for(const added of realmDelta.addedFields){const entry=previousCatalog.find(e=>e.name===added.entry);const index=entry.fields.findIndex(f=>f.name===added.field.name);assert.ok(index>=0);assert.deepEqual(entry.fields[index],added.field);entry.fields.splice(index,1);}
assert.equal(hash(JSON.stringify(previousCatalog)),currentDelta.sourceCatalogSha256,"Removing exactly the two reviewed fields reproduces the previous catalog byte-for-byte");
for(const row of realmDelta.entries){assert.equal(hash(row.english),row.sourceSha256);assert.equal(translate("ru",row.english,{context:row.context}),row.russian);assert.match(row.russian,/[А-Яа-яЁё]/);}
for(const retired of currentDelta.retiredFields){const entry=previousCatalog.find(e=>e.name===retired.entry);assert.ok(entry);assert.ok(!entry.fields.some(f=>f.name===retired.field.name));entry.fields.splice(retired.index,0,retired.field);}
assert.equal(hash(JSON.stringify(previousCatalog)),delta.sourceCatalogSha256,"Reinserting the exact retired field must reproduce every previous canonical byte");
const before=JSON.stringify(ADJUDICATIONS);let fields=0,contextChecks=0;
assert.equal(ADJUDICATIONS.length,95);assert.equal(review.counts.headingAndSummaryFields,190);
for(const entry of ADJUDICATIONS){
 const russian=dmCatalogEntryDisplay(entry,"ru");assert.notStrictEqual(russian,entry);assert.deepEqual(mechanical(russian),mechanical(entry));assert.equal(russian.name,entry.name);fields+=entry.fields.length;
 assert.doesNotMatch((russian.label+" "+russian.summary).replace(/\bSRD\b/g,""),/[A-Za-z]{3,}/,`${entry.name}: every human action heading/summary is Russian`);
 assert.strictEqual(dmCatalogEntryDisplay(russian,"ru"),russian);
 for(const locale of ["en","fr","es","de","zh"]){assert.strictEqual(dmCatalogEntryDisplay(entry,locale),entry);assert.strictEqual(dmCatalogEntryDisplay(russian,locale),entry);}
 const authored={...entry,label:"My authored label · Авторская подпись",summary:"My own prose"};assert.strictEqual(dmCatalogEntryDisplay(authored,"ru"),authored,"A user-created lookalike is not built-in catalog text");
 for(const field of russian.fields)if(entry.fields.find(original=>original.name===field.name).label==="Save"){assert.equal(field.label,"Спасбросок");contextChecks++;}
}
assert.equal(fields,673);assert.equal(contextChecks,4);assert.equal(JSON.stringify(ADJUDICATIONS),before);
const groups=consoleAdjudications(),russianGroups=dmCatalogGroupsDisplay(groups,"ru");assert.equal(russianGroups.length,groups.length);
assert.ok(russianGroups.every(group=>!/[A-Za-z]{3,}/.test(group.label)));assert.equal(russianGroups.find(group=>group.category==="table").label,"Игровой стол");assert.strictEqual(dmCatalogGroupsDisplay(russianGroups,"en"),groups);assert.strictEqual(dmCatalogGroupsDisplay(russianGroups,"ru"),russianGroups);
for(const locale of ["en","fr","es","de","zh"])assert.strictEqual(dmCatalogGroupsDisplay(groups,locale),groups);
for(const row of review.entries){assert.equal(hash(row.english),row.sourceSha256);assert.equal(translate("ru",row.english,row.context?{context:row.context}:undefined),row.russian,row.path);}
const purchase=ADJUDICATIONS.find(entry=>entry.name==="purchase"),russianPurchase=dmCatalogEntryDisplay(purchase,"ru");const canonical=field=>purchase.fields.find(f=>f.name===field),shown=field=>russianPurchase.fields.find(f=>f.name===field);
assert.equal(russianPurchase.label,"Купить или продать");assert.equal(shown("spell").label,"Заклинание на свитке");assert.equal(shown("price").label,"Цена за штуку (зм)");
for(const field of ["spell","tags"]){assert.deepEqual(shown(field).host,canonical(field).host);assert.deepEqual(shown(field).onlyWhen,{field:"action",equals:["buy"]});assert.equal(shown(field).placeholder,canonical(field).placeholder);}
assert.deepEqual(shown("action").options.map(option=>option.value),["buy","sell"]);assert.equal(shown("srdName").placeholder,canonical("srdName").placeholder);assert.ok(shown("tags").help.includes("healing_potion"));
assert.equal(translate("ru","Save"),"Сохранить","The ordinary Save button keeps its existing translation");
console.log(JSON.stringify({actions:95,fields,completeRussianHeadingsAndSummaries:190,saveContexts:contextChecks,reviewRecords:review.entries.length,canonicalIdsOptionsRulesAndHostGatesUnchanged:true,unknownAndAuthoredMetadataUntouched:true,fiveForeignLocalesUnchanged:true,sourceCatalogUnmutated:true,remainingFieldTextsStillUnderReview:false}));

const shared=read("docs/localization/upgrades/v0.45.1/console-shared-terms-review.json");
assert.equal(shared.sourceCatalogSha256,review.sourceCatalogSha256);assert.equal(shared.entries.length,957);
const kinds=new Map();
for(const row of shared.entries){
 const [tool,field,,...value]=row.path.split(":"),id=value.join(":"),entry=ADJUDICATIONS.find(e=>e.name===tool),original=entry.fields.find(f=>f.name===field).options.find(o=>o.value===id),shown=dmCatalogEntryDisplay(entry,"ru").fields.find(f=>f.name===field).options.find(o=>o.value===id);
 assert.equal(original.label,row.english);assert.equal(shown.label,row.russian);assert.equal(shown.value,row.canonicalValue);assert.equal(hash(original.label),row.sourceSha256);assert.doesNotMatch(shown.label,/[A-Za-z]{3,}/);kinds.set(row.kind,(kinds.get(row.kind)??0)+1);
}
assert.deepEqual(Object.fromEntries(kinds),shared.counts.kinds);
for(const row of shared.quantity){const [tool,field]=row.path.split(":"),entry=ADJUDICATIONS.find(e=>e.name===tool),f=dmCatalogEntryDisplay(entry,"ru").fields.find(f=>f.name===field);assert.equal(f.label,"Количество");assert.equal(f.min,row.min);assert.equal(f.max,row.max);}
assert.equal(shared.quantity.length,8);assert.equal(translate("ru","How many"),"Сколько раз");
console.log(JSON.stringify({sharedOptionPaths:957,kinds:Object.fromEntries(kinds),quantityFields:8,newAnimatedForms:5,sourceIdsValuesOrderUnchanged:true,existingDictionariesReused:true}));

// Freeze every human-facing path, not just examples from bug reports. A new
// English field cannot silently fall through this assertion: only a reviewed
// exact parser example at the same path may remain unchanged.
const labels=read('docs/localization/upgrades/v0.45.1/console-labels-review.json');
const help=read('docs/localization/upgrades/v0.45.1/console-help-review.json');
const {ruleQuantities}=await import('./lib/localization-rule-quantities.mjs');
const bindings=[];
const add=(english,russian,path)=>{if(typeof english==='string'&&english)bindings.push({english,russian,path})};
for(const[i,g]of groups.entries())add(g.label,russianGroups[i].label,'category:'+g.category);
for(const entry of ADJUDICATIONS){
 const ru=dmCatalogEntryDisplay(entry,'ru');
 for(const k of ['label','summary'])add(entry[k],ru[k],entry.name+':'+k);
 add(entry.confirm?.message,ru.confirm?.message,entry.name+':confirm');
 for(const[i,f]of entry.fields.entries()){
  const rf=ru.fields[i];
  for(const k of ['label','help','placeholder'])add(f[k],rf[k],entry.name+':'+f.name+':'+k);
  for(const[j,o]of(f.options??[]).entries())add(o.label,rf.options[j].label,entry.name+':'+f.name+':option:'+o.value);
  for(const k of ['label','placeholder'])add(f.other?.[k],rf.other?.[k],entry.name+':'+f.name+':other:'+k);
  for(const k of ['label','help'])add(f.host?.older?.[k],rf.host?.older?.[k],entry.name+':'+f.name+':older:'+k);
 }
}
assert.equal(bindings.length,3236);assert.equal(help.entries.length,312);assert.equal(help.retained.length,43);
assert.equal(hash(JSON.stringify(bindings.map(({path,english})=>({path,english})))),realmDelta.englishPathsSha256);
const newRealmPaths=new Set(realmDelta.entries.map(row=>row.path));
assert.equal(newRealmPaths.size,6);
const previousBindings=bindings.filter(row=>!newRealmPaths.has(row.path));
assert.equal(previousBindings.length,3230);
assert.equal(hash(JSON.stringify(previousBindings.map(({path,english})=>({path,english})))),currentDelta.englishPathsSha256);
for(const row of currentDelta.retired){assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.ok(!bindings.some(r=>r.path===row.path));previousBindings.splice(row.previousIndex,0,{path:row.path,english:row.english,russian:row.russian});}
assert.equal(previousBindings.length,3232);
assert.equal(hash(JSON.stringify(previousBindings.map(({path,english})=>({path,english})))),currentDelta.previousEnglishPathsSha256);
const byPath=new Map(previousBindings.map(r=>[r.path,r]));
const retained=new Map(help.retained.flatMap(row=>row.paths.map(p=>[p,row])));
for(const book of [labels,help]){
 assert.equal(book.sourceCatalogSha256,review.sourceCatalogSha256);
 for(const row of book.entries){
  assert.equal(hash(row.english),row.sourceSha256);assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));
  for(const p of row.paths){assert.equal(byPath.get(p)?.english,row.english,p);}
  assert.equal(translate('ru',row.english,{context:row.context}),row.russian);
 }
}
const overrides=new Map(labels.entries.filter(r=>r.context!=='dm.catalog').flatMap(row=>row.paths.map(p=>[p,row.russian])));
for(const row of [...labels.entries,...help.entries].filter(r=>r.context==='dm.catalog'))for(const p of row.paths)assert.equal(byPath.get(p).russian,overrides.get(p)??row.russian,p);
for(const row of bindings){
 if(row.english===row.russian){const allowed=retained.get(row.path);assert.ok(allowed,'Unreviewed English at '+row.path);assert.equal(allowed.english,row.english);assert.equal(allowed.sourceSha256,hash(row.english));assert.ok(allowed.reason.length>20);}
 else assert.match(row.russian,/[А-Яа-яЁё]/,row.path);
}
assert.equal(bindings.filter(row=>row.english===row.russian).length,68);assert.equal(retained.size,68);
assert.equal(byPath.get('summon_pet:essence:label').russian,'Сущность дракона');
assert.equal(byPath.get('set_weather:temperature:option:cold').russian,'Холодно');
assert.equal(byPath.get('summon_pet:essence:option:cold').russian,'Холод');
assert.equal(byPath.get('move_token:token:label').russian,'Кто перемещается');
assert.equal(byPath.get('romance_advance:initiator:label').russian,'Кто делает первый шаг');
assert.equal(JSON.stringify(ADJUDICATIONS),before);
console.log(JSON.stringify({completeCatalogBindings:3236,translatedUiPaths:3168,reviewedCanonicalExamplePaths:68,retiredPaths:2,newContextualLabels:650,newFullHelpTexts:312,allFieldMetadataReviewed:true,canonicalCatalogSha256:hash(before),unknownUserContentUnchanged:true}));
if(process.env.OGM_DM_CATALOG_PROOF)fs.writeFileSync(process.env.OGM_DM_CATALOG_PROOF,JSON.stringify({entries:ADJUDICATIONS.map(entry=>({name:entry.name,russian:dmCatalogEntryDisplay(entry,'ru')})),bindings,sourceCatalogSha256:hash(before)},null,2)+'\n');

assert.equal(shown("action").label,"Действие");assert.equal(translate("ru","Do"),"Действовать");

// The upstream delta is explicit: every previous path and every mechanical
// field must remain identical after removing only the reviewed additions.
const addedPaths=new Set(delta.entries.map(row=>row.path));
assert.equal(addedPaths.size,38);
for(const row of delta.entries){const shown=byPath.get(row.path);assert.equal(shown?.english,row.english);assert.equal(shown?.russian,row.russian);assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.deepEqual(ruleQuantities(row.russian),ruleQuantities(row.english));}
assert.equal(hash(JSON.stringify(previousBindings.filter(row=>!addedPaths.has(row.path)).map(({path,english})=>({path,english})))),delta.previousEnglishPathsSha256);
const withoutDelta=structuredClone(previousCatalog);
for(const entry of withoutDelta){if(entry.name==='generate_image')entry.fields=entry.fields.filter(field=>!delta.newCanonicalFields.generate_image.includes(field.name));for(const field of entry.fields)if(field.options)field.options=field.options.filter(option=>option.value!==delta.newCanonicalCue);}
assert.equal(hash(JSON.stringify(mechanical(withoutDelta))),delta.previousMechanicalSha256);
assert.equal(hash(JSON.stringify(mechanical(ADJUDICATIONS))),realmDelta.mechanicalSha256);
console.log(JSON.stringify({upstream:'v0.45.3',historicalV0452NewFields:3,historicalNewHumanDisplayPaths:38,completeDisplayPaths:3236,retiredHumanFields:1,previous3194EnglishPathsUnchanged:true,previousMechanicalProjectionUnchangedExceptExactRetiredCalmField:true}));
