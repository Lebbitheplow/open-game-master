// Optional read-only source audit. Never opens a game/content database.
// Usage: node scripts/audit-workshop-localization-qa13.mjs /path/to/open5e-api
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { register } from 'node:module';
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const {contentName,subclassName}=await import('../src/lib/content/names.ts');
const {displayRulesText}=await import('../src/lib/i18n/rules-display-logic.ts');
const {parseRulesBlocks}=await import('../src/lib/help/rules-text.ts');
const root=path.resolve(import.meta.dirname,'..');
const source=process.argv[2];
if(!source)throw new Error('Supply the pinned Open5e source checkout, never a game database.');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'docs/localization/qa13-source-snapshot.json')));
const records=[];
const kindOf={CharClass:'classes',Archetype:'subclasses',Race:'species',Subrace:'species',Feat:'feats',Background:'backgrounds'};
for(const file of manifest.files){
 const bytes=fs.readFileSync(path.join(source,file.path));
 assert.equal(createHash('sha256').update(bytes).digest('hex'),file.sha256,file.path);
 assert.equal(createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`),bytes])).digest('hex'),file.gitBlob,file.path);
 const kind=kindOf[path.basename(file.path,'.json')];
 for(const row of JSON.parse(bytes)){
  const f=row.fields;const sourceBook=file.path.split('/')[2];
  const name=kind==='subclasses'?subclassName(f.char_class,f.name,'ru'):contentName(kind,{name:f.name,slug:String(row.pk),source:'open5e'},'ru');
  const sourceText=[f.desc,f.table,f.traits].filter(value=>typeof value==='string'&&value).join('\n\n');
  const russian=displayRulesText('ru',sourceText,f.char_class??String(row.pk));
  const englishBlocks=parseRulesBlocks(russian).flatMap(b=>b.kind==='list'?b.items:b.kind==='table'?b.rows:[b.text]).filter(value=>/[A-Za-z]{3,}/.test(value.replace(/\{#[^}]+\}/g,'').replace(/Deep Magic for 5th Edition/g,'')));
  records.push({kind,book:sourceBook,slug:String(row.pk),name:f.name,russianName:name,nameTranslated:name!==f.name,englishBlocks:englishBlocks.length,sourceSha256:createHash('sha256').update(JSON.stringify(f)).digest('hex')});
 }
}
const groups=Object.fromEntries(Object.keys(kindOf).map(key=>kindOf[key]).filter((v,i,a)=>a.indexOf(v)===i).map(kind=>{
 const rows=records.filter(r=>r.kind===kind);return[kind,{definitions:rows.length,namesTranslated:rows.filter(r=>r.nameTranslated).length,nameGaps:rows.filter(r=>!r.nameTranslated).map(r=>r.slug),definitionsWithEnglishProse:rows.filter(r=>r.englishBlocks).length,proseGaps:rows.filter(r=>r.englishBlocks).map(r=>({book:r.book,slug:r.slug,englishBlocks:r.englishBlocks}))}];
}));
const result={scope:'Pinned workshop sources: catalog names and full prose are counted separately. Unknown published prose remains visible and is not approved by a Cyrillic-only title check.',commit:manifest.commit,files:manifest.files.length,groups,records};
const target=process.argv[3]??path.join(root,'docs/localization/qa13-catalog-coverage.json');fs.writeFileSync(target,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({files:manifest.files.length,groups},null,2));
assert.ok(records.every(r=>r.nameTranslated),'Missing published catalog name');
assert.ok(records.filter(r=>r.book==='wotc-srd'&&['classes','subclasses','species'].includes(r.kind)).every(r=>!r.englishBlocks),'Untranslated SRD core source prose');
