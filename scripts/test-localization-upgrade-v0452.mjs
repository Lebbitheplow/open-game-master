// The v0.45.2 interface reads in Russian while its new flags, typed roll
// records and hidden-creature boundary keep their canonical values.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {register} from 'node:module';
register('./lib/register-alias.mjs',import.meta.url);
globalThis.fetch=async()=>{throw new Error('This regression uses no provider')};
await import('../src/lib/i18n/ru-catalog.ts');
await import('../src/lib/i18n/fr-catalog.ts');
const {translate}=await import('../src/lib/i18n/translate.ts');
const {ADJUDICATIONS}=await import('../src/lib/dm/invoke-catalog.ts');
const {dmCatalogEntryDisplay}=await import('../src/lib/i18n/dm-catalog-display-logic.ts');
const {DEFAULT_STORY_SETTINGS}=await import('../src/lib/defaults.ts');
const {scaresOn,scareReady,SCARE_COOLDOWN_MS}=await import('../src/lib/dm/scare-logic.ts');
const {hideNames}=await import('../src/lib/hidden-names-logic.ts');
const {healingOnParts,effectUsed,sheetTarget,castParts,spellUsed,actionUsed,ownDieParts,recordedUsed}=await import('../src/lib/roll-parts.ts');
const {rollWords,wordParts}=await import('../src/lib/roll-words.ts');
const read=file=>JSON.parse(fs.readFileSync(new URL('../'+file,import.meta.url)));
const hash=value=>createHash('sha256').update(value).digest('hex');
const selection=read('docs/localization/upgrades/v0.45.2/source-selection.json');
assert.equal(selection.upstreamTag,'v0.45.2');assert.equal(selection.upstreamCommit,'087397c3ab69e67de54af790dc332f7d573bed48');assert.equal(selection.prerelease,true);
const current=read(`docs/localization/upgrades/${read('docs/localization/upgrades/v0.45.0/validation-progress.json').upstreamTag}/source-selection.json`);
assert.equal(read('package.json').version,current.upstreamTag.slice(1));
for(const locale of['fr','es','de','zh'])assert.equal(hash(fs.readFileSync(new URL(`../src/lib/i18n/${locale}.json`,import.meta.url))),current.foreignCatalogHashes[locale]);
const additions=read('docs/localization/upgrades/v0.45.2/ui-additions.json');assert.equal(additions.entries.length,18);
for(const row of additions.entries){assert.equal(hash(row.english),row.sourceSha256);assert.equal(hash(row.russian),row.russianSha256);assert.equal(translate('ru',row.english,row.context?{context:row.context}:undefined),row.russian);assert.equal(translate('en',row.english,row.context?{context:row.context}:undefined),row.english);}
const authoredCaption='Captain_Willow · Искра Лесная';
for(const locale of['en','ru','fr'])assert.equal(translate(locale,'Enlarge image: {label}',{label:authoredCaption}),(locale==='ru'?'Увеличить изображение: ':'Enlarge image: ')+authoredCaption,'The image caption is inserted verbatim');
const source=ADJUDICATIONS.find(entry=>entry.name==='generate_image');assert.ok(source);const original=JSON.stringify(source),shown=dmCatalogEntryDisplay(source,'ru');
// v0.45.3 keeps scare/sting on the human form, but retires calm. The
// historical complete field remains pinned in the exact delta proof.
for(const name of['scare','sting']){const canonical=source.fields.find(field=>field.name===name),display=shown.fields.find(field=>field.name===name);assert.equal(display.name,canonical.name);assert.deepEqual(display.onlyWhen,canonical.onlyWhen);assert.deepEqual(display.host,canonical.host);assert.equal(display.variant,canonical.variant);assert.match(display.label,/[А-Яа-яЁё]/);}
assert.ok(!source.fields.some(field=>field.name==='calm'));
const retired=read('docs/localization/upgrades/v0.45.3/console-delta-review.json');assert.equal(retired.retiredFields[0].field.name,'calm');assert.equal(retired.retired.length,2);
const cue=shown.fields.find(field=>field.name==='sting').options.find(option=>option.value==='scream_close');assert.equal(cue.label,'Крик вблизи');assert.equal(cue.value,'scream_close');
for(const locale of['en','fr','es','de','zh'])assert.strictEqual(dmCatalogEntryDisplay(source,locale),source);
assert.equal(JSON.stringify(source),original);assert.equal(DEFAULT_STORY_SETTINGS.popScares,false);
const on={...DEFAULT_STORY_SETTINGS,imageGenerationEnabled:true,popScares:true},beforeSettings=JSON.stringify(on);
for(const locale of['en','ru','fr']){assert.equal(scaresOn(DEFAULT_STORY_SETTINGS,'standard'),false);assert.equal(scaresOn(on,'standard'),true);assert.equal(scaresOn(on,'family'),false);assert.equal(scaresOn({...on,imageGenerationEnabled:false},'standard'),false);assert.equal(scareReady(1000,1000+SCARE_COOLDOWN_MS-1),false);assert.equal(scareReady(1000,1000+SCARE_COOLDOWN_MS),true);assert.equal(translate(locale,'Close the picture'),locale==='ru'?'Закрыть изображение':locale==='fr'?'Fermer l’image':'Close the picture');}
assert.equal(JSON.stringify(on),beforeSettings);
const t=locale=>Object.assign((key,vars)=>translate(locale,key,vars),{locale});
const target=sheetTarget({id:'synthetic-hero',name:'Искра Лесная · Captain_Willow'}),heal=healingOnParts(effectUsed('healing'),target),healBefore=JSON.stringify(heal);let healingChecks=0,hiddenChecks=0;
for(const locale of['ru','en','fr']){const line=rollWords(t(locale),wordParts(heal));assert.ok(line.includes(target.name));if(locale==='ru'){assert.doesNotMatch(line,/Healing|\bvs\b|против/);assert.match(line,/[А-Яа-яЁё]/);}healingChecks++;}
assert.equal(JSON.stringify(heal),healBefore);assert.equal(heal.aim,'on');
const hidden={kind:'enemy',id:'hidden-enemy-id',name:'Secret_Raven'},seen=sheetTarget({id:'seen-hero',name:'Captain_Willow'});
const cases=[{roll:{id:'r-target',attacker:seen,targetEnemyId:hidden.id,parts:castParts('Fireball',hidden)}},{roll:{id:'r-actor',attacker:hidden,targetEnemyId:null,parts:ownDieParts(actionUsed({name:'Bite'}),hidden)}}];
for(const raw of cases){const before=JSON.stringify(raw),publicRow=hideNames(raw,[hidden.name],{ids:new Set([hidden.id])});assert.doesNotMatch(JSON.stringify(publicRow),/Secret_Raven|hidden-enemy-id/);for(const locale of['ru','en','fr']){const parts=wordParts(publicRow.roll.parts);assert.ok(parts);const line=rollWords(t(locale),parts);assert.doesNotMatch(line,/Secret_Raven|hidden-enemy-id/);if(locale==='ru')assert.doesNotMatch(line,/someone unseen/i);assert.ok(line.length>0);hiddenChecks++;}assert.equal(JSON.stringify(raw),before);}
const used=spellUsed('Fireball'),record={attacker:{kind:'sheet'},attack:'Fireball',used},beforeRecord=JSON.stringify(record);assert.strictEqual(recordedUsed(record),used);
const ruSpell=rollWords(t('ru'),{used:recordedUsed(record),targets:[target],aim:'vs'});assert.match(ruSpell,/Огненный шар/);assert.ok(ruSpell.includes(target.name));
const legacy=recordedUsed({attacker:{kind:'sheet'},attack:'Fireball'});assert.equal(rollWords(t('ru'),{used:legacy}),'Fireball','A historical untyped user weapon name is not guessed to be a spell');assert.equal(JSON.stringify(record),beforeRecord);
console.log(JSON.stringify({version:'v0.45.2-on-v0.45.3',uiTranslations:18,currentFieldFlagsPreserved:2,retiredCalmFieldReviewed:true,scareDefaultsAndGatesUnchanged:true,healingChecks,hiddenChecks,typedAndLegacyUsedValuesPreserved:true,foreignCatalogsExactUpstream:4,canonicalDataAndUserNamesUnchanged:true,providersUsed:0}));
