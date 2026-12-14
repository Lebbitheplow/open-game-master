// Full system item-index coverage; localized labels never become saved names.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
await import('../src/lib/i18n/fr-catalog.ts');
const {contentName}=await import('../src/lib/content/names.ts');
const {spellDisplayTitle}=await import('../src/lib/i18n/spell-display-logic.ts');
const {textKey}=await import('../src/lib/language/text-logic.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8'));
const sha=text=>createHash('sha256').update(text).digest('hex');
const review=read('docs/localization/item-names-566-review.json');
const names=read('src/lib/content/names-ru.json');
const glossary=read('docs/localization/rpg-glossary-ru.json');
const inventory=read('src/lib/classes/item-tags.json').items;
const frozen=JSON.stringify(inventory);
assert.equal(review.checked,566);assert.equal(review.entries.length,566);
assert.equal(new Set(review.entries.map(row=>row.slug)).size,566);
const previous=structuredClone(names);for(const {table,key} of review.addedKeys)delete previous[table][key];
// Later reviewed, additive QA catalogs do not invalidate the earlier snapshot.
for(const {table,key} of read("docs/localization/qa13-preserved-names.json").addedLookupKeys)delete previous[table][key];
// Published classes introduced by the upgrade have their own source-bound
// reviews. Remove only those additive keys before checking the original hash.
for(const row of read("docs/localization/upgrades/v0.43.1/public-pack-name-review.json").entries)delete previous[row.nameTable][row.nameKey];
for(const row of read("docs/localization/upgrades/v0.43.1/v2-class-prose-review.json").names)delete previous.classFeatures[row.nameKey];
for(const file of ["monster-name-review.json","published-name-review.json"])for(const {table,key} of read(`docs/localization/upgrades/v0.43.2/${file}`).addedLookupKeys)delete previous[table][key];
// The ready-page review adds only complete species option labels and the
// typed Shade homonym. Verify each value before excluding these new keys
// from the unchanged, pre-upgrade item-name snapshot.
const speciesReview=read("docs/localization/upgrades/v0.44.1/composite-species-review.json");
for(const row of speciesReview.entries)for(const key of row.keys){
 assert.equal(previous.species[key],row.russian);delete previous.species[key];
}
assert.equal(previous.species.shade,speciesReview.shade.russian);delete previous.species.shade;
// Source-qualified background feature labels are additive. Verify all new
// values before removing only their reviewed keys from the old snapshot;
// the original approved hash below remains unchanged.
for(const row of read("docs/localization/upgrades/v0.44.1/structured-background-features-review.json").entries){
 assert.equal(previous.backgroundFeatures[row.nameKey],row.russian);delete previous.backgroundFeatures[row.nameKey];
}
const laterNameReview = read('docs/localization/upgrades/v0.45.0/published-name-preservation-followup-review.json');
assert.deepEqual(laterNameReview.counts, { additions: 2, correctedPriorValues: 1 });
assert.deepEqual(laterNameReview.entries.map(row => row.key).sort(), ['crusher', 'crusher-a5e', 'greater-ghast-of-leng'].sort());
for (const row of laterNameReview.entries) {
 assert.equal(names[row.table][row.key], row.russian);
 const terms = glossary.entries.filter(term => term.key === row.glossaryKey && term.nameTable === row.table && term.nameKey === row.canonicalNameKey);
 assert.equal(terms.length, 1); assert.equal(terms[0].english, row.english); assert.equal(terms[0].russian, row.russian);
 if (row.previousRussian === null) delete previous[row.table][row.key];
 else assert.ok(!Object.hasOwn(previous[row.table], row.key), 'The previously reviewed v0.43.2 name group already excludes this corrected source title from the older snapshot');
}
assert.equal(sha(JSON.stringify(previous)),review.previouslyApprovedNamesSha256,'Previously approved translations unchanged');
for(const row of review.entries){
 assert.match(row.russian,/[а-яё]/i);assert.doesNotMatch(row.russian,/[a-z]/i);
 assert.equal(contentName(row.nameTable,{name:row.english,slug:row.slug,source:'open5e'},'ru'),row.russian,`Typed table ${row.slug}`);
 for(const source of ['open5e','srd','bundled'])assert.equal(contentName('items',{name:row.english,slug:row.slug,source},'ru'),row.russian,`Stored source ${row.slug}/${source}`);
 assert.equal(contentName('items',row.english,'ru'),row.russian,`Name-only historical value ${row.slug}`);
 assert.equal(spellDisplayTitle('ru',row.english,{kind:'items',slug:row.slug,name:row.english}),row.russian,`Info dialog ${row.slug}`);
 assert.equal(spellDisplayTitle('ru','My custom label',{kind:'items',slug:row.slug,name:row.english}),'My custom label');
 assert.equal(spellDisplayTitle('ru',row.english,{kind:'items',slug:'homebrew:'+row.slug}),row.english);
 for(const locale of ['ru','en','fr']){
  assert.equal(contentName('items',{name:row.english,slug:'homebrew:'+row.slug,source:'homebrew'},locale),row.english);
  assert.equal(contentName(row.nameTable,{name:row.english,slug:row.slug,source:'custom'},locale),row.english);
 }
 assert.equal(contentName('items',{name:row.english,slug:row.slug,source:'open5e'},'en'),row.english);
 assert.equal(spellDisplayTitle('en',row.english,{kind:'items',slug:row.slug}),row.english);
 assert.deepEqual(row.english.match(/\+\d+/g)??[],row.russian.match(/\+\d+/g)??[],`Bonus values ${row.slug}`);
 assert.ok(row.rationale.trim());assert.ok(row.sources.length);assert.ok(review.books[row.book]);
 const entry=glossary.entries.find(term=>term.english===row.english&&term.nameTable===row.nameTable&&term.nameKey===row.nameKey);
 assert.ok(entry,`Glossary ${row.slug}`);assert.equal(entry.russian,row.russian);assert.equal(entry.edition,row.edition);
 for(const key of row.aliases)assert.equal(names[row.nameTable][key],row.russian);
}
const missing=inventory.filter(([name,slug])=>contentName('items',{name,slug,source:'open5e'},'ru')===name);
assert.deepEqual(missing,[],'No unreviewed English system item names');
assert.equal(sha(JSON.stringify(inventory.map(([name,slug])=>contentName('items',{name,slug,source:'open5e'},'fr')))),review.frenchItemLabelsSha256,'French labels unchanged');
const coverage=read('docs/localization/iteration17-item-name-gaps.json');assert.equal(coverage.checked,inventory.length);assert.equal(coverage.remaining,0);assert.equal(coverage.localized,inventory.length);assert.deepEqual(coverage.gaps,[]);
assert.equal(contentName('items','An Unknown Handmade Item','ru'),'An Unknown Handmade Item');
assert.equal(contentName('items','Pneumatic War Pick','ru'),'Пневматическая боевая кирка');
assert.equal(contentName('items','Periapt of Proof Against Lies','ru'),'Медальон защиты от лжи');
assert.equal(contentName('items','Essence of Ether','ru'),'Эссенция эфира');
assert.equal(contentName('items','Scale Milk','ru'),'Чешуйчатое молоко');
assert.equal(JSON.stringify(inventory),frozen);
let sourceRows=0;
// Optional offline verification against the pinned files already downloaded
// for review. A normal regression run never needs network or a game database.
if(process.env.OGM_ITEM_NAME_SOURCE_ROOT){
 const base=process.env.OGM_ITEM_NAME_SOURCE_ROOT;const parsed=new Map();
 for(const file of review.files){const buffer=fs.readFileSync(path.join(base,file.path));assert.equal(sha(buffer),file.sha256,file.path);assert.equal(createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${buffer.length}\0`),buffer])).digest('hex'),file.gitBlob);parsed.set(file.path,JSON.parse(buffer));}
 for(const row of review.entries)for(const source of row.sources){const original=parsed.get(source.file).find(item=>String(item.pk)===row.slug);assert.ok(original,row.slug);assert.equal(sha(JSON.stringify(original.fields)),source.definitionSha256);assert.equal(sha(original.fields.desc??''),source.descriptionSha256);assert.equal(original.fields.name,row.english);sourceRows++;}
}
assert.equal(textKey('Trollsblood Elixir'),'trollsblood elixir');
console.log(`Item-name localization: ${review.entries.length} reviewed definitions, ${inventory.length}/${inventory.length} Russian labels, 0 gaps; en/fr and homebrew preserved; ${sourceRows} pinned source rows verified.`);
