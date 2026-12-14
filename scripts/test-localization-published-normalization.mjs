import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {register} from 'node:module';
register('./lib/register-alias.mjs',import.meta.url);
const {correctedMonsterData}=await import('../src/lib/bestiary/pack-corrections.ts');
const {normalizedPublishedAbility,publishedAbilityWords,publishedFragmentDescriptionMatches}=await import('../src/lib/i18n/published-ability-normalization.ts');
const owner=(document,abilities)=>({sourceName:'Published fixture',sourceDocument:document,abilities,legendary:{}});
const normalize=(document,name,desc)=>correctedMonsterData({document__slug:document,slug:'test-no-actor-correction',actions:[{name,desc}]}).actions[0].desc.replace(/\s+/g,' ').trim();
let cases=0;
for(const [document,label,english,russian]of[
 ['tob3','Tome of Beasts 3',"Each creature within 20': DC 16 Wis save or take 11 (2d10) radiant.",'Каждое существо в пределах 20 футов совершает спасбросок Мудрости со Сл 16; при провале получает 11 (2d10) урона излучением.'],
 ['tob3','Tome of Beasts 3','All within 15 feet: 14 (2d6+7) bludgeoning damage and knocked prone (DC 21 Wis negates).','Существа в пределах 15 футов совершают спасбросок Мудрости со Сл 21; при провале получают 14 (2d6+7) дробящего урона и сбиваются с ног.'],
 ['blackflag','Black Flag Roleplaying','The target makes a DC 17 DEX save and is blinded for 1 min.','Цель совершает спасбросок Ловкости со Сл 17 и ослеплена на 1 минуту.'],
 ['menagerie','Level Up Advanced 5e Monstrous Menagerie','One creature makes a DC 15 Con save.','Одно существо совершает спасбросок Телосложения со Сл 15.'],
]){
 const name='Reviewed action',key=name+'\0'+english,words={name:'Проверенное действие',desc:russian},record=owner(label,{[key]:words}),immutable=JSON.stringify(record),normalized=normalize(document,name,english);
 assert.notEqual(normalized,english);assert.deepEqual(normalizedPublishedAbility(record,key),{name,desc:normalized});
 assert.ok(publishedFragmentDescriptionMatches(record,{name,desc:english},normalized));
 assert.ok(publishedFragmentDescriptionMatches(record,{name,desc:english},english));
 assert.equal(publishedFragmentDescriptionMatches(record,{name,desc:english},normalized+' My authored rule.'),false);
 assert.strictEqual(publishedAbilityWords(record,key),words);assert.strictEqual(publishedAbilityWords(record,name+'\0'+normalized),words);
 assert.equal(publishedAbilityWords(record,name+'\0'+normalized+' My authored rule.'),undefined);
 assert.equal(publishedAbilityWords(record,'My custom action\0'+normalized),undefined);
 assert.equal(JSON.stringify(record),immutable);cases++;
}
const raw='A creature makes a DC 13 Con save.',normalized=normalize('tob3','Action',raw),direct={name:'Прямое соответствие',desc:'Уже проверенный текст.'};
const preferred=owner('Tome of Beasts 3',{['Action\0'+raw]:{name:'Исходное соответствие',desc:'Другой проверенный текст.'},['Action\0'+normalized]:direct});
assert.strictEqual(publishedAbilityWords(preferred,'Action\0'+normalized),direct);assert.equal(normalizedPublishedAbility(preferred,'Action\0'+raw),null);
const alternative='A creature makes a DC 13 Con. save.';assert.equal(normalize('tob3','Action',alternative),normalized);
const ambiguous=owner('Tome of Beasts 3',{['Action\0'+raw]:{name:'Первый вариант',desc:'Первый текст.'},['Action\0'+alternative]:{name:'Второй вариант',desc:'Второй текст.'}});
assert.equal(publishedAbilityWords(ambiguous,'Action\0'+normalized),undefined,'Different reviewed definitions never become an arbitrary fallback');
const wrongDocument=owner('Creature Codex',{'Action\0All within 15 feet: 14 (2d6+7) bludgeoning damage (DC 21 Wis negates).':direct});
const tob3Expanded=normalize('tob3','Action','All within 15 feet: 14 (2d6+7) bludgeoning damage (DC 21 Wis negates).');
assert.equal(publishedAbilityWords(wrongDocument,'Action\0'+tob3Expanded),undefined,'The Tome 3 bracket dialect is not applied to another publication');
const solarRaw='Ranged Weapon Attack: +13 to hit, range 150/600 ft., one target. Hit: 15 (2d8+6) piercing damage plus 27 (6d8) radiant damage. A creature that has 190 hit points or fewer must make a DC 15 Con save or die.';
const correctedSolar=correctedMonsterData({document__slug:'wotc-srd',slug:'solar',actions:[{name:'Slaying Longbow',desc:solarRaw}]}).actions[0].desc;
assert.match(correctedSolar,/100 hit points/);
const solarOwner=owner('System Reference Document 5.1',{['Slaying Longbow\0'+solarRaw]:{name:'Смертоносный длинный лук',desc:'Исходный текст с порогом 190 хитов.'}});
assert.equal(publishedAbilityWords(solarOwner,'Slaying Longbow\0'+correctedSolar),undefined,'A per-creature rules correction needs its own translation, never the old numbers');
assert.equal(publishedFragmentDescriptionMatches(solarOwner,{name:'Slaying Longbow',desc:solarRaw},correctedSolar),false,'Source repair guards cannot borrow per-creature numeric corrections');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url))),hash=value=>createHash('sha256').update(value).digest('hex');
const manifest=read('docs/localization/upgrades/v0.45.2/normalized-published-ability-display-review.json'),registry=read('src/lib/i18n/printed-abilities-ru.json');
assert.equal(manifest.entries.length,52);
let liveSources=0;
for(const row of manifest.entries){
 const record=registry[row.registryKey];assert.equal(record.sourceName,row.sourceName);assert.equal(record.sourceDocument,row.sourceDocument);
 const originals=Object.entries(record.abilities).filter(([key,words])=>{const split=key.indexOf('\0');return key.slice(0,split)===row.originalAbilityName&&hash(key.slice(split+1))===row.originalSourceSha256&&hash(words.desc)===row.russianFullTextSha256;});assert.equal(originals.length,1);
 const [key,words]=originals[0],variant=normalizedPublishedAbility(record,key);assert.ok(variant);assert.equal(hash(variant.desc),row.normalizedSourceSha256);assert.strictEqual(publishedAbilityWords(record,variant.name+'\0'+variant.desc),words);
 if(process.env.OGM_UPGRADE_PUBLIC_FIXTURE){
  const {getEntryDetail}=await import('../src/lib/content/index.ts'),{parseMonster}=await import('../src/lib/bestiary/statblock.ts');
  const entry=getEntryDetail('monsters',row.slug),immutable=JSON.stringify(entry),stats=parseMonster(entry.data,typeof entry.data.cr==='number'?entry.data.cr:1);
  assert.equal(entry.documentSlug,row.document);assert.equal(stats.printed.legendary.filter(field=>field.name===variant.name&&field.desc===variant.desc).length,1);assert.equal(JSON.stringify(entry),immutable);liveSources++;
 }
}
console.log(JSON.stringify({normalizationCases:cases,reviewedFullLegendaryPaths:52,liveSources,directBindingsPreferred:true,editedAndAmbiguousDefinitionsRefused:true,publicationDialectPreserved:true,perCreatureRulesCorrectionsExcluded:true,sourceDataUnchanged:true}));
