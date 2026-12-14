// Run in a fresh process: importing ru-catalog.ts here would hide a missing
// browser chunk. Exercise the same loader used by LocaleProvider instead.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {register} from 'node:module';
register('./lib/register-alias.mjs',import.meta.url);
const {loadCatalog}=await import('../src/lib/i18n/catalog-loader.ts');
const {catalogInstalled,translate}=await import('../src/lib/i18n/translate.ts');
const {ruTables}=await import('../src/lib/i18n/ru-tables.ts');
const {printedBlockDisplay}=await import('../src/lib/i18n/printed-ability-display-logic.ts');
const {referenceDescriptionText}=await import('../src/lib/i18n/reference-display-logic.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url)));
assert.equal(catalogInstalled('ru'),false);
assert.equal(ruTables(),null);
const first=loadCatalog('ru');
assert.strictEqual(loadCatalog('ru'),first,'Concurrent readers share the same chunk request');
await first;
assert.equal(catalogInstalled('ru'),true);
assert.notEqual(translate('ru','Loading…'),'Loading…');
const tables=ruTables();
for(const [field,file]of Object.entries({resources:'src/lib/srd/class-resources-ru.json',display:'src/lib/i18n/ru-display.json',printedAbilities:'src/lib/i18n/printed-abilities-ru.json',printedSourceRepairs:'src/lib/i18n/printed-source-repairs-ru.json',creatureDescriptions:'src/lib/i18n/published-creature-descriptions-ru.json',spellMaterials:'src/lib/i18n/spell-material-sources-ru.json',classSourceRepairs:'src/lib/i18n/published-class-source-repairs-ru.json'}))assert.deepEqual(tables[field],read(file),`Lazy loading installs the complete ${field} projection`);
const repairs=read('src/lib/i18n/printed-source-repairs-ru.json');
const descriptions=Object.values(read('src/lib/i18n/published-creature-descriptions-ru.json'));
const missingDescriptions=read('src/lib/i18n/published-missing-descriptions.json');
const blocks=repairs.map(repair=>{
 const block={source:{name:repair.sourceName,document:repair.sourceDocument},traits:[],actions:[],bonus:[],reactions:[],legendary:[]};
 block[repair.section].push(...structuredClone(repair.fragments));
 for(const requirement of repair.requires??[])block[requirement.section].push(structuredClone(requirement.fragment));
 return block;
});
const originals=JSON.stringify(blocks);
let repairChecks=0,loreChecks=0;
for(const locale of ['ru','en','fr','ru']){
 await loadCatalog(locale);
 assert.strictEqual(ruTables(),tables,'Changing interface language retains the complete Russian projection');
 for(const [index,block]of blocks.entries()){
  const repair=repairs[index],shown=printedBlockDisplay(block,locale);
  if(locale==='ru'){for(const words of [repair.translation,...(repair.additionalTranslations??[])])assert.equal(shown[repair.section].filter(row=>row.name===words.name&&row.desc===words.desc).length,1,repair.id);}
  else assert.strictEqual(shown,block);
  repairChecks++;
 }
 for(const row of descriptions){
  const data=row.sourceRecovery?{...structuredClone(row.sourceRecovery.fields),desc:row.sourceRecovery.description}:{desc:row.english};
  const sourceText=row.sourceRecovery?row.sourceRecovery.reader:row.english;
  const entry={source:'open5e',slug:row.slug,documentSlug:row.documentSlug,name:row.sourceName,data};
  const before=JSON.stringify(entry);
  assert.equal(referenceDescriptionText('monsters',entry,sourceText,locale),locale==='ru'?row.russian:sourceText);
  assert.equal(referenceDescriptionText('monsters',{...entry,source:'homebrew'},sourceText,locale),sourceText);
  const edited=row.english+' My own addition.';
  assert.equal(referenceDescriptionText('monsters',{...entry,data:{...data,desc:edited}},edited,locale),edited);
  if(row.sourceRecovery){
   const broken={...entry,data:{...data,actions:[]}};
   const knownMissing=locale==='ru'&&row.documentSlug===missingDescriptions.documentSlug&&missingDescriptions.names[row.slug]===row.sourceName&&sourceText===missingDescriptions.rawValue;
   const expected=knownMissing?translate(locale,'No description in the source.'):sourceText;
   const shown=referenceDescriptionText('monsters',broken,sourceText,locale);
   assert.equal(shown,expected,'A broken full-source guard must keep only the exact existing missing-description fallback');
   assert.notEqual(shown,row.russian,'A blank description alone cannot restore the complete narrative');
  }
  assert.equal(JSON.stringify(entry),before);
  loreChecks++;
 }
}
assert.equal(JSON.stringify(blocks),originals);
assert.strictEqual(loadCatalog('ru'),first,'Subsequent visits reuse the successfully installed request');
console.log(JSON.stringify({lazyLoader:true,sourceRepairs:repairs.length,creatureDescriptions:descriptions.length,repairChecks,loreChecks,languageSequence:['ru','en','fr','ru'],canonicalDataUnchanged:true,authoredContentUntouched:true}));
