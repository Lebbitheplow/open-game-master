// The v0.45.3 delta is Russian presentation only. Its narrator protocol,
// canonical examples, original catalog entries and foreign files stay native.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {register} from 'node:module';
register('./lib/register-alias.mjs',import.meta.url);
await import('../src/lib/i18n/ru-catalog.ts');
const {translate,builderSpeaks}=await import('../src/lib/i18n/translate.ts');
const {requestT}=await import('../src/lib/request-locale.ts');
const {generateImageTool,imageToolArgsSchema}=await import('../src/lib/image-tool.ts');
const {scareReadMessages,parseScareReading}=await import('../src/lib/dm/scare-judge.ts');
const {ADJUDICATIONS}=await import('../src/lib/dm/invoke-catalog.ts');
const {dmCatalogEntryDisplay}=await import('../src/lib/i18n/dm-catalog-display-logic.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url)));
const hash=value=>createHash('sha256').update(value).digest('hex');
const selection=read('docs/localization/upgrades/v0.45.3/source-selection.json');
assert.equal(selection.upstreamTag,'v0.45.3');assert.equal(selection.upstreamCommit,'33615ace4e0d75c61b509414f4dd2fbc1d186ece');assert.equal(selection.prerelease,false);
const current=read(`docs/localization/upgrades/${read('docs/localization/upgrades/v0.45.0/validation-progress.json').upstreamTag}/source-selection.json`);
assert.equal(read('package.json').version,current.upstreamTag.slice(1));
for(const locale of['fr','es','de','zh'])assert.equal(hash(fs.readFileSync(new URL(`../src/lib/i18n/${locale}.json`,import.meta.url))),current.foreignCatalogHashes[locale]);
const review=read('docs/localization/upgrades/v0.45.3/ui-additions.json');assert.equal(review.entries.length,49);
let requests=0;
for(const row of review.entries){
 assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);
 assert.equal(translate('ru',row.english,row.context?{context:row.context}:undefined),row.russian);assert.equal(translate('en',row.english,row.context?{context:row.context}:undefined),row.english);assert.match(row.russian,/[А-Яа-яЁё]/);
 for(const locale of['ru','en','fr']){const request=new Request('http://127.0.0.1/api/synthetic',{headers:{'X-Odm-Locale':locale}}),t=requestT(request);assert.equal(t.locale,locale);assert.equal(t(row.english,row.context?{context:row.context}:undefined),translate(locale,row.english,row.context?{context:row.context}:undefined));requests++;}
 for(const file of row.sourcePaths)assert.ok(fs.readFileSync(new URL('../'+file,import.meta.url),'utf8').includes(row.english),file);
}
for(const [layer,expected]of [['Room','Следующий вариант окружения'],['Music','Следующий вариант музыки']]) assert.equal(translate('ru','Next {layer} take',{layer:translate('ru',layer,{context:'sound.next.layer'})}),expected);
assert.deepEqual(['en','ru','fr','es','de','zh'].map(builderSpeaks),[false,true,true,false,false,true]);
const tool=ADJUDICATIONS.find(e=>e.name==='request_roll'),before=JSON.stringify(tool),shown=dmCatalogEntryDisplay(tool,'ru');
assert.equal(shown.fields.find(f=>f.name==='tool').placeholder,"thieves' tools");assert.equal(translate('ru',"thieves' tools"),'воровские инструменты');assert.equal(JSON.stringify(tool),before);
const machine=JSON.stringify(generateImageTool);
assert.deepEqual(Object.keys(generateImageTool.function.parameters.properties).sort(),['characterIds','prompt','reason']);assert.doesNotMatch(machine,/scare|sting|calm/i);
assert.deepEqual(imageToolArgsSchema.parse({prompt:'Captain_Willow · Искра Лесная',scare:true,sting:'scream_close'}),{prompt:'Captain_Willow · Искра Лесная',scare:true,sting:'scream_close'});
const sounds=['scream','scream_close','roar'],passage='Капитан Ива отступает: из воды внезапно поднимается лицо!',picture='A shrouded face rises out of the water.';
const messages=scareReadMessages(passage,picture,sounds);assert.match(messages[0].content,/in any language/);assert.match(messages[0].content,/one English sentence/);assert.ok(messages[1].content.includes(passage));assert.ok(messages[1].content.includes(picture));
assert.deepEqual(parseScareReading(JSON.stringify({scare:true,sound:'scream_close',picture}),sounds),{scare:true,sound:'scream_close',picture});assert.equal(JSON.stringify(generateImageTool),machine);
for(const authored of ['Captain_Willow','Мой thieves\' tools','Личная заметка о споре'])for(const locale of['ru','en','fr'])assert.equal(translate(locale,authored),authored);
console.log(JSON.stringify({tag:'v0.45.3',stable:true,newRussianUiAndApiBindings:49,requestLocaleChecks:requests,foreignCatalogsExactUpstream:4,builderRussianGatePreserved:true,canonicalParserExamplePreserved:true,modelImageToolUnchanged:true,russianPassagePassedVerbatimToNativeReader:true,realProvidersUsed:0}));
