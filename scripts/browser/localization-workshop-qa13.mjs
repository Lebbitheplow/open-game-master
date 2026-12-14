// Isolated real UI: static local server, synthetic API, no game database.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {register} from 'node:module';
register('../lib/register-alias.mjs',import.meta.url);
const {build}=await import('vite');
const {freePort,launchBrowser,serveFolder}=await import('./lib.mjs');
const {normalizeHomebrewForSave}=await import('../../src/lib/homebrew/species-choice-server.ts');
const {bundledSpellFacts}=await import('../../src/lib/srd/spell-facts.ts');
const root=fileURLToPath(new URL('../../',import.meta.url));
const artifactRoot=process.env.OGM_QA13_OUTPUT_ROOT??os.tmpdir();fs.mkdirSync(artifactRoot,{recursive:true});
const folder=fs.mkdtempSync(path.join(artifactRoot,'ogm-ru-qa13-browser-'));
const out=path.join(folder,'built');
console.log(`QA13 browser artifacts: ${folder}`);
await build({configFile:false,root,publicDir:false,logLevel:'error',resolve:{alias:{'@':path.join(root,'src')}},define:{'process.env.NODE_ENV':'"production"','process.env':'{"NODE_ENV":"production"}'},build:{outDir:out,emptyOutDir:true,minify:false,lib:{entry:path.join(root,'scripts/fixtures/localization-workshop-qa13.tsx'),formats:['es'],fileName:()=>'fixture.js',cssFileName:'fixture'}}});
fs.writeFileSync(path.join(out,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
for(const entry of fs.readdirSync(path.join(root,'public')))if(!fs.existsSync(path.join(out,entry)))fs.symlinkSync(path.join(root,'public',entry),path.join(out,entry));
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p)));
const catalogs=Object.fromEntries(['ru','fr'].map(locale=>[locale,read(`src/lib/i18n/${locale}.json`)]));
const tr=(locale,key,context)=>catalogs[locale]?.contexts[key]?.[context]??catalogs[locale]?.messages[key]??key;
const kinds={item:'Items',spell:'Spells',feat:'Feats',background:'Backgrounds',race:'Species',class:'Classes',archetype:'Subclasses',hazard:'Hazards'};
const reviews=read('docs/localization/qa13-catalog-name-review.json').entries;
const traits=read('scripts/fixtures/qa13-species-traits.json').traits;
const classes=read('scripts/fixtures/qa13-srd-class-variants.json').classes;
const subclasses=read('scripts/fixtures/qa13-srd-subclass-variants.json').subclasses;
const stableAttacks=read('scripts/fixtures/qa13-stable-published-attacks.json').cases;
const smoke=process.argv.includes('--smoke');
const rollOnly=process.argv.includes('--roll-only');
const reactionOnly=process.argv.includes('--reaction-only');
const equipmentOnly=process.argv.includes('--equipment-only');
const additionalEquipmentOnly=process.argv.includes('--additional-equipment-only');
const sourceSidebarsOnly=process.argv.includes('--source-sidebars-only');
const sourceTablesOnly=process.argv.includes('--source-tables-only');
const missingPublishedActionsOnly=process.argv.includes('--missing-published-actions-only');
const recoveredQuartetOnly=process.argv.includes('--recovered-quartet-only');
const faerieEyeOptionsOnly=process.argv.includes('--faerie-eye-options-only');
const publishedOptionJoinsOnly=process.argv.includes('--published-option-joins-only');
const cambiumHumorsOnly=process.argv.includes('--cambium-humors-only');
const leadershipIntegrityOnly=process.argv.includes('--leadership-integrity-only');
const cityWatchOrdersOnly=process.argv.includes('--city-watch-orders-only');
const wallZombieIntegrityOnly=process.argv.includes('--wall-zombie-integrity-only');
const conscriptionIntegrityOnly=process.argv.includes('--conscription-integrity-only');
const myconidSporesIntegrityOnly=process.argv.includes('--myconid-spores-integrity-only');
const djinniIntegrityOnly=process.argv.includes('--djinni-integrity-only');
const ringmageIntegrityOnly=process.argv.includes('--ringmage-integrity-only');
const einherjarIntegrityOnly=process.argv.includes('--einherjar-integrity-only');
const solarCommandIntegrityOnly=process.argv.includes('--solar-command-integrity-only');
const sourceRepairIds=process.argv.find(value=>value.startsWith('--source-repair-ids='))?.slice('--source-repair-ids='.length).split(',');
const sourceRepairsOnly=process.argv.includes('--source-repairs-only')||sourceSidebarsOnly||sourceTablesOnly||missingPublishedActionsOnly||recoveredQuartetOnly||publishedOptionJoinsOnly||cambiumHumorsOnly||leadershipIntegrityOnly||cityWatchOrdersOnly||wallZombieIntegrityOnly||conscriptionIntegrityOnly||myconidSporesIntegrityOnly||djinniIntegrityOnly||ringmageIntegrityOnly||einherjarIntegrityOnly||faerieEyeOptionsOnly||solarCommandIntegrityOnly||Boolean(sourceRepairIds);
const sourceRepairRows=read(faerieEyeOptionsOnly?'docs/localization/upgrades/v0.44.1/faerie-eye-options-integrity-review.json':publishedOptionJoinsOnly?'docs/localization/upgrades/v0.44.1/published-option-joins-review.json':recoveredQuartetOnly?'docs/localization/upgrades/v0.44.1/recovered-published-quartet-review.json':missingPublishedActionsOnly?'docs/localization/upgrades/v0.44.1/akkorokamui-missing-actions-review.json':`docs/localization/upgrades/v0.45.0/${sourceSidebarsOnly?'printed-source-sidebars-review':sourceTablesOnly?'printed-source-tables-review':'printed-source-repairs-review'}.json`).entries.map(row=>recoveredQuartetOnly?{...row,section:'actions',mode:'replace',fragments:[row.canonicalFragment],requires:row.canonicalRequirements}:row);
if(sourceTablesOnly)sourceRepairRows.push(...read('docs/localization/upgrades/v0.45.1/cave-troll-source-table-review.json').entries);
if(sourceTablesOnly)sourceRepairRows.push(...read('docs/localization/upgrades/v0.45.1/additional-troll-source-tables-review.json').entries);
const sourceRepairDefinitions=read('src/lib/i18n/printed-source-repairs-ru.json');
if(solarCommandIntegrityOnly){const review=read('docs/localization/upgrades/v0.44.1/solar-command-integrity-review.json'),anchor=review.repairs[0];sourceRepairRows.splice(0,sourceRepairRows.length,{...anchor,slug:review.entries[0].slug,registryKey:review.entries[0].registryKey,russianName:anchor.translation.name,russian:anchor.translation.desc});}
if(einherjarIntegrityOnly){const review=read('docs/localization/upgrades/v0.44.1/einherjar-blessing-integrity-review.json'),anchor=review.repairs[0];sourceRepairRows.splice(0,sourceRepairRows.length,{...anchor,slug:review.entries[0].slug,registryKey:review.entries[0].registryKey,russianName:anchor.translation.name,russian:anchor.translation.desc});}
if(ringmageIntegrityOnly){const review=read('docs/localization/upgrades/v0.44.1/ringmage-source-integrity-review.json'),anchor=review.repairs[0];sourceRepairRows.splice(0,sourceRepairRows.length,{...anchor,slug:review.entries[0].slug,registryKey:review.entries[0].registryKey,russianName:anchor.translation.name,russian:anchor.translation.desc});}
if(cambiumHumorsOnly){
 const review=read('docs/localization/upgrades/v0.44.1/cambium-humors-recovery-review.json');
 sourceRepairRows.splice(0,sourceRepairRows.length,...review.repairs.map(repair=>{const group=review.groups.find(group=>repair.id.startsWith(group.id));return {...repair,slug:group.slug,registryKey:group.registryKey,russianName:repair.translation.name,russian:repair.translation.desc};}));
}
if(leadershipIntegrityOnly){const review=read('docs/localization/upgrades/v0.44.1/leadership-source-integrity-review.json');sourceRepairRows.splice(0,sourceRepairRows.length,...review.repairs.map(repair=>({...repair,slug:review.sourceFamily.slug,registryKey:review.entries[0].registryKey,russianName:repair.translation.name,russian:repair.translation.desc})));}
if(cityWatchOrdersOnly){const review=read('docs/localization/upgrades/v0.44.1/city-watch-orders-recovery-review.json');sourceRepairRows.splice(0,sourceRepairRows.length,...review.repairs.map(repair=>({...repair,slug:review.slug,registryKey:review.registryKey,russianName:review.russianName,russian:review.russian})));}
if(wallZombieIntegrityOnly){const review=read('docs/localization/upgrades/v0.44.1/wall-ice-zombie-integrity-review.json');sourceRepairRows.splice(0,sourceRepairRows.length,...review.entries.map(row=>({...row.repair,slug:row.slug,registryKey:row.registryKey,russianName:row.russianName,russian:row.russian})));}
if(conscriptionIntegrityOnly){const review=read('docs/localization/upgrades/v0.44.1/darakhul-conscription-integrity-review.json');sourceRepairRows.splice(0,sourceRepairRows.length,...review.entries.map(row=>({...row.repair,slug:row.slug,registryKey:row.registryKey,russianName:row.russianName,russian:row.russian})));}
if(myconidSporesIntegrityOnly){const review=read('docs/localization/upgrades/v0.44.1/myconid-spores-integrity-review.json');sourceRepairRows.splice(0,sourceRepairRows.length,...review.entries.map(row=>({...row.repair,slug:row.slug,registryKey:row.registryKey,russianName:row.russianName,russian:row.russian})));}
if(djinniIntegrityOnly){const review=read('docs/localization/upgrades/v0.44.1/djinni-whirlwind-integrity-review.json');sourceRepairRows.splice(0,sourceRepairRows.length,...review.entries.map(row=>({...row.repair,slug:row.slug,registryKey:row.registryKey,russianName:row.russianName,russian:row.russian})));}
const sourceAbilityDefinitions=read('src/lib/i18n/printed-abilities-ru.json');
let selectedBodyThiefReview=null;
if(sourceRepairIds?.includes('a5e-intellect-devourer-body-thief-paragraphs')){
 selectedBodyThiefReview=read('docs/localization/upgrades/v0.44.1/body-thief-integrity-review.json');
 const {assertBodyThiefIntegrity}=await import('../lib/localization-body-thief-integrity.mjs');
 assertBodyThiefIntegrity(selectedBodyThiefReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
let selectedVellsoDiseaseReview=null;
if(sourceRepairIds?.includes('vellso-claws-carrion-disease-boundary')){
 selectedVellsoDiseaseReview=read('docs/localization/upgrades/v0.44.1/vellso-disease-integrity-review.json');
 const {assertVellsoDiseaseIntegrity}=await import('../lib/localization-vellso-disease-integrity.mjs');
 assertVellsoDiseaseIntegrity(selectedVellsoDiseaseReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
let selectedVilaChoicesReview=null;
if(sourceRepairIds?.includes('vila-2023-song-of-forest-complete-choices')){
 selectedVilaChoicesReview=read('docs/localization/upgrades/v0.44.1/vila-choices-integrity-review.json');
 const {assertVilaChoicesIntegrity}=await import('../lib/localization-vila-choices-integrity.mjs');
 assertVilaChoicesIntegrity(selectedVilaChoicesReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
let selectedWaterLeaperSwallowReview=null;
if(sourceRepairIds?.includes('water-leaper-2023-swallow-complete-ending')){
 selectedWaterLeaperSwallowReview=read('docs/localization/upgrades/v0.44.1/water-leaper-swallow-integrity-review.json');
 const {assertWaterLeaperSwallowIntegrity}=await import('../lib/localization-water-leaper-swallow-integrity.mjs');
 assertWaterLeaperSwallowIntegrity(selectedWaterLeaperSwallowReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
let selectedZimwiSwallowReview=null;
if(sourceRepairIds?.includes('zimwi-2023-swallow-complete-ending')){
 selectedZimwiSwallowReview=read('docs/localization/upgrades/v0.44.1/zimwi-swallow-integrity-review.json');
 const {assertZimwiSwallowIntegrity}=await import('../lib/localization-zimwi-swallow-integrity.mjs');
 assertZimwiSwallowIntegrity(selectedZimwiSwallowReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
let selectedTroglodyteDiseaseReview=null;
if(sourceRepairIds?.includes('a5e-troglodyte-stench-disease-sidebar')){
 selectedTroglodyteDiseaseReview=read('docs/localization/upgrades/v0.44.1/troglodyte-disease-integrity-review.json');
 const {assertTroglodyteDiseaseIntegrity}=await import('../lib/localization-troglodyte-disease-integrity.mjs');
 assertTroglodyteDiseaseIntegrity(selectedTroglodyteDiseaseReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
let selectedTrapsmithChoicesReview=null;
if(sourceRepairIds?.includes('trapsmith-2023-makeshift-trap-complete-choices')){
 selectedTrapsmithChoicesReview=read('docs/localization/upgrades/v0.44.1/trapsmith-choices-integrity-review.json');
 const {assertTrapsmithChoicesIntegrity}=await import('../lib/localization-trapsmith-choices-integrity.mjs');
 assertTrapsmithChoicesIntegrity(selectedTrapsmithChoicesReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
let selectedTitanicReview=null;
if(sourceRepairIds?.some(id=>['titanic-turtle-lightning-complete-condition','titanic-kraken-bite-complete-ending'].includes(id))){
 selectedTitanicReview=read('docs/localization/upgrades/v0.44.1/titanic-integrity-review.json');
 const {assertTitanicIntegrity}=await import('../lib/localization-titanic-integrity.mjs');
 assertTitanicIntegrity(selectedTitanicReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
const a5eBoundaryRepairIds=['dread-knight-a5e-ice-wall-complete-boundary','dread-knight-champion-a5e-ice-wall-complete-boundary','gelatinous-wall-engulf-complete-boundary'];
let selectedA5eBoundariesReview=null;
if(sourceRepairIds?.some(id=>a5eBoundaryRepairIds.includes(id))){selectedA5eBoundariesReview=read('docs/localization/upgrades/v0.44.1/a5e-source-boundaries-integrity-review.json');const {assertA5eSourceBoundariesIntegrity}=await import('../lib/localization-a5e-source-boundaries-integrity.mjs');assertA5eSourceBoundariesIntegrity(selectedA5eBoundariesReview,sourceRepairDefinitions,sourceAbilityDefinitions);}
let selectedDokkaebiBangmangiReview=null;
if(sourceRepairIds?.includes('dokkaebi-2022-bangmangi-magic-item-sidebar')){selectedDokkaebiBangmangiReview=read('docs/localization/upgrades/v0.44.1/dokkaebi-bangmangi-integrity-review.json');const {assertDokkaebiBangmangiIntegrity}=await import('../lib/localization-dokkaebi-bangmangi-integrity.mjs');assertDokkaebiBangmangiIntegrity(selectedDokkaebiBangmangiReview,sourceRepairDefinitions,sourceAbilityDefinitions);}
let selectedWitchlightFamiliarReview=null;
if(sourceRepairIds?.some(id=>['witchlight-2023-familiar-sidebar','whiteape-2023-misplaced-witchlight-familiar'].includes(id))){
 selectedWitchlightFamiliarReview=read('docs/localization/upgrades/v0.44.1/witchlight-familiar-integrity-review.json');
 const {assertWitchlightFamiliarIntegrity}=await import('../lib/localization-witchlight-familiar-integrity.mjs');
 assertWitchlightFamiliarIntegrity(selectedWitchlightFamiliarReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
let selectedStryxFamiliarReview=null;
if(sourceRepairIds?.some(id=>['stryx-2023-familiar-sidebar','strife-2023-misplaced-stryx-familiar'].includes(id))){
 selectedStryxFamiliarReview=read('docs/localization/upgrades/v0.44.1/stryx-familiar-integrity-review.json');
 const {assertStryxFamiliarIntegrity}=await import('../lib/localization-stryx-familiar-integrity.mjs');
 assertStryxFamiliarIntegrity(selectedStryxFamiliarReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
let selectedLibraryFamiliarReview=null;
if(sourceRepairIds?.some(id=>['library-automaton-2023-familiar-sidebar','leshy-2023-misplaced-library-familiar'].includes(id))){
 selectedLibraryFamiliarReview=read('docs/localization/upgrades/v0.44.1/library-familiar-integrity-review.json');
 const {assertLibraryFamiliarIntegrity}=await import('../lib/localization-library-familiar-integrity.mjs');
 assertLibraryFamiliarIntegrity(selectedLibraryFamiliarReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
let selectedFallingFortunesReview=null;
if(sourceRepairIds?.includes('luck-leech-falling-fortunes-sidebar')){
 selectedFallingFortunesReview=read('docs/localization/upgrades/v0.44.1/falling-fortunes-integrity-review.json');
 const {assertFallingFortunesIntegrity}=await import('../lib/localization-falling-fortunes-integrity.mjs');
 assertFallingFortunesIntegrity(selectedFallingFortunesReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
if(sourceRepairIds?.includes('blackflag-mastiff-bite-pagination')){const review=read('docs/localization/upgrades/v0.44.1/mastiff-pagination-integrity-review.json');const {assertMastiffPaginationIntegrity}=await import('../lib/localization-mastiff-pagination-integrity.mjs');assertMastiffPaginationIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);}
let selectedMorkoReview=null;
if(sourceRepairIds?.includes('morko-disdainful-eye-charisma-boundary')){selectedMorkoReview=read('docs/localization/upgrades/v0.44.1/morko-curse-integrity-review.json');const {assertMorkoCurseIntegrity}=await import('../lib/localization-morko-curse-integrity.mjs');assertMorkoCurseIntegrity(selectedMorkoReview,sourceRepairDefinitions,sourceAbilityDefinitions);}
if(sourceRepairIds?.includes('blackflag-night-hag-cause-sorrow-order')){const review=read('docs/localization/upgrades/v0.44.1/night-hag-sorrow-integrity-review.json');const {assertNightHagSorrowIntegrity}=await import('../lib/localization-night-hag-sorrow-integrity.mjs');assertNightHagSorrowIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);}
let selectedArtisanCursesReview=null;
if(sourceRepairIds?.includes('ogre-artisan-curses-sidebar')){
 selectedArtisanCursesReview=read('docs/localization/upgrades/v0.44.1/artisan-curses-integrity-review.json');
 const {assertArtisanCursesIntegrity}=await import('../lib/localization-artisan-curses-integrity.mjs');
 assertArtisanCursesIntegrity(selectedArtisanCursesReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
if(sourceRepairIds?.includes('ostinato-2023-symbiosis-complete-ending')){const review=read('docs/localization/upgrades/v0.44.1/ostinato-symbiosis-integrity-review.json');const {assertOstinatoSymbiosisIntegrity}=await import('../lib/localization-ostinato-symbiosis-integrity.mjs');assertOstinatoSymbiosisIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);}
let selectedMisplacedCreatureLoreReview=null;
if(sourceRepairIds?.some(id=>['city-watch-2016-orders-description-boundary','ghost-dwarf-misplaced-darakhul-description','orc-minstrel-misclassified-description','ork-urk-misclassified-description'].includes(id))){selectedMisplacedCreatureLoreReview=read('docs/localization/upgrades/v0.44.1/misplaced-creature-lore-integrity-review.json');const {assertMisplacedCreatureLoreIntegrity}=await import('../lib/localization-misplaced-creature-lore-integrity.mjs');assertMisplacedCreatureLoreIntegrity(selectedMisplacedCreatureLoreReview,sourceRepairDefinitions,sourceAbilityDefinitions);}
let selectedYoungVoidGravityReview=null;
if(sourceRepairIds?.includes('young-void-2016-gravitic-breath-paragraph-boundary')){selectedYoungVoidGravityReview=read('docs/localization/upgrades/v0.44.1/young-void-gravity-integrity-review.json');const {assertYoungVoidGravityIntegrity}=await import('../lib/localization-young-void-gravity-integrity.mjs');assertYoungVoidGravityIntegrity(selectedYoungVoidGravityReview,sourceRepairDefinitions,sourceAbilityDefinitions);}
let selectedPhoenixbornReview=null;
if(sourceRepairIds?.includes('phoenixborn-sorcerer-multiattack-sentence-boundary')){selectedPhoenixbornReview=read('docs/localization/upgrades/v0.44.1/phoenixborn-multiattack-integrity-review.json');const {assertPhoenixbornMultiattackIntegrity}=await import('../lib/localization-phoenixborn-multiattack-integrity.mjs');assertPhoenixbornMultiattackIntegrity(selectedPhoenixbornReview,sourceRepairDefinitions,sourceAbilityDefinitions);}
let selectedPixieChoicesReview=null;
if(sourceRepairIds?.some(id=>['a5e-pixie-complete-blessing-choices','a5e-pixie-complete-curse-choices'].includes(id))){selectedPixieChoicesReview=read('docs/localization/upgrades/v0.44.1/pixie-choices-integrity-review.json');const {assertPixieChoicesIntegrity}=await import('../lib/localization-pixie-choices-integrity.mjs');assertPixieChoicesIntegrity(selectedPixieChoicesReview,sourceRepairDefinitions,sourceAbilityDefinitions);}
if(sourceRepairIds?.includes('qorgeth-2023-bite-complete-ending')){const review=read('docs/localization/upgrades/v0.44.1/qorgeth-bite-integrity-review.json');const {assertQorgethBiteIntegrity}=await import('../lib/localization-qorgeth-bite-integrity.mjs');assertQorgethBiteIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);}
if(sourceRepairIds?.includes('sap-demon-2023-possession-complete-ending')){const review=read('docs/localization/upgrades/v0.44.1/sap-possession-integrity-review.json');const {assertSapPossessionIntegrity}=await import('../lib/localization-sap-possession-integrity.mjs');assertSapPossessionIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);}
if(sourceRepairIds?.some(id=>['a5e-ice-worm-bite-complete-ending','a5e-sand-worm-bite-complete-ending'].includes(id))){const review=read('docs/localization/upgrades/v0.44.1/a5e-worm-regurgitation-integrity-review.json');const {assertA5eWormRegurgitationIntegrity}=await import('../lib/localization-a5e-worm-regurgitation-integrity.mjs');assertA5eWormRegurgitationIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);}
if(sourceRepairIds?.includes('sathaq-2023-swallow-complete-ending')){const review=read('docs/localization/upgrades/v0.44.1/sathaq-swallow-integrity-review.json');const {assertSathaqSwallowIntegrity}=await import('../lib/localization-sathaq-swallow-integrity.mjs');assertSathaqSwallowIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);}
if(sourceRepairIds?.includes('selang-2023-alien-piping-complete-melodies')){const review=read('docs/localization/upgrades/v0.44.1/selang-piping-integrity-review.json');const {assertSelangPipingIntegrity}=await import('../lib/localization-selang-piping-integrity.mjs');assertSelangPipingIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);}
if(sourceRepairIds?.includes('fenris-2023-bite-complete-ending')){const review=read('docs/localization/upgrades/v0.44.1/fenris-swallow-integrity-review.json');const {assertFenrisSwallowIntegrity}=await import('../lib/localization-fenris-swallow-integrity.mjs');assertFenrisSwallowIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);}
if(sourceRepairIds?.includes('spark-2023-inhabit-complete-ending')){const review=read('docs/localization/upgrades/v0.44.1/spark-inhabit-integrity-review.json');const {assertSparkInhabitIntegrity}=await import('../lib/localization-spark-inhabit-integrity.mjs');assertSparkInhabitIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);}
let selectedSphinxChoicesReview=null;const sphinxChoiceRepairIds=['sphinx-a5e-planar-jaunt-complete-destinations','sphinx-a5e-speed-time-complete-condition','greater-sphinx-a5e-planar-jaunt-complete-destinations'];
if(sourceRepairIds?.some(id=>sphinxChoiceRepairIds.includes(id))){selectedSphinxChoicesReview=read('docs/localization/upgrades/v0.44.1/sphinx-choices-integrity-review.json');const {assertSphinxChoicesIntegrity}=await import('../lib/localization-sphinx-choices-integrity.mjs');assertSphinxChoicesIntegrity(selectedSphinxChoicesReview,sourceRepairDefinitions,sourceAbilityDefinitions);}
let selectedKitsuneReview=null;
if(sourceRepairIds?.includes('kitsune-rapier-dagger-source-boundaries')){
 selectedKitsuneReview=read('docs/localization/upgrades/v0.44.1/kitsune-boundary-integrity-review.json');
 const {assertKitsuneBoundaryIntegrity}=await import('../lib/localization-kitsune-boundary-integrity.mjs');
 assertKitsuneBoundaryIntegrity(selectedKitsuneReview,sourceRepairDefinitions,sourceAbilityDefinitions);
}
if(sourceRepairIds?.includes('iaaffrat-2023-inhabit-complete-ending')){
 const review=read('docs/localization/upgrades/v0.44.1/iaaffrat-inhabit-integrity-review.json');
 const {assertIaaffratInhabitIntegrity}=await import('../lib/localization-iaaffrat-inhabit-integrity.mjs');
 assertIaaffratInhabitIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);
}
if(sourceRepairIds?.includes('hraesvelgr-2023-swallow-complete-ending')){
 const review=read('docs/localization/upgrades/v0.44.1/hraesvelgr-swallow-integrity-review.json');
 const {assertHraesvelgrSwallowIntegrity}=await import('../lib/localization-hraesvelgr-swallow-integrity.mjs');
 assertHraesvelgrSwallowIntegrity(review,sourceRepairDefinitions,sourceAbilityDefinitions);
}
if(sourceRepairIds){
 assert.equal(new Set(sourceRepairIds).size,sourceRepairIds.length,'Every selected repair is checked once');
 sourceRepairRows.splice(0,sourceRepairRows.length,...sourceRepairIds.map(id=>{
  const repair=sourceRepairDefinitions.find(row=>row.id===id);assert.ok(repair,'A selected repair must exist in the exact source registry');if(repair.id==='ogre-artisan-curses-sidebar'){assert.ok(selectedArtisanCursesReview);assert.deepEqual(repair,selectedArtisanCursesReview.repairs[0]);assert.equal(repair.mode,'append');}else if(repair.id==='luck-leech-falling-fortunes-sidebar'){assert.ok(selectedFallingFortunesReview);assert.deepEqual(repair,selectedFallingFortunesReview.repairs[0]);assert.equal(repair.mode,'append');}else if(repair.id==='a5e-troglodyte-stench-disease-sidebar'){assert.ok(selectedTroglodyteDiseaseReview);assert.deepEqual(repair,selectedTroglodyteDiseaseReview.repairs[0]);assert.equal(repair.mode,'append');}else if(repair.id==='dokkaebi-2022-bangmangi-magic-item-sidebar'){assert.ok(selectedDokkaebiBangmangiReview);assert.deepEqual(repair,selectedDokkaebiBangmangiReview.repairs[0]);assert.equal(repair.mode,'append');}else if(repair.id==='witchlight-2023-familiar-sidebar'){assert.ok(selectedWitchlightFamiliarReview);assert.deepEqual(repair,selectedWitchlightFamiliarReview.repairs[0]);assert.equal(repair.mode,'append');}else if(repair.id==='stryx-2023-familiar-sidebar'){assert.ok(selectedStryxFamiliarReview);assert.deepEqual(repair,selectedStryxFamiliarReview.repairs[0]);assert.equal(repair.mode,'append');}else if(repair.id==='library-automaton-2023-familiar-sidebar'){assert.ok(selectedLibraryFamiliarReview);assert.deepEqual(repair,selectedLibraryFamiliarReview.repairs[0]);assert.equal(repair.mode,'append');}else assert.equal(repair.mode,'replace');if(repair.id==='a5e-intellect-devourer-body-thief-paragraphs'){
   assert.ok(selectedBodyThiefReview);assert.deepEqual(repair,selectedBodyThiefReview.repairs[0]);assert.equal(repair.fragments.length,2,'Only the complete reviewed BodyThief pair is merged');
  }else if(repair.id==='ogre-artisan-curses-sidebar'){assert.equal(repair.fragments.length,3);assert.equal(repair.completeSection,true);}else if(repair.id==='luck-leech-falling-fortunes-sidebar'){assert.equal(repair.fragments.length,3);assert.equal(repair.completeSection,true);}else if(repair.id==='a5e-troglodyte-stench-disease-sidebar'){assert.equal(repair.fragments.length,2);assert.equal(repair.completeSection,true);}else if(repair.id==='dokkaebi-2022-bangmangi-magic-item-sidebar'){assert.equal(repair.fragments.length,2);assert.equal(repair.completeSection,true);}else if(repair.id==='witchlight-2023-familiar-sidebar'){assert.equal(repair.fragments.length,3);assert.equal(repair.completeSection,true);}else if(repair.id==='stryx-2023-familiar-sidebar'){assert.equal(repair.fragments.length,3);assert.equal(repair.completeSection,true);}else if(repair.id==='library-automaton-2023-familiar-sidebar'){assert.equal(repair.fragments.length,4);assert.equal(repair.completeSection,true);}else if(['a5e-pixie-complete-blessing-choices','a5e-pixie-complete-curse-choices'].includes(repair.id)){assert.ok(selectedPixieChoicesReview);assert.deepEqual(repair,selectedPixieChoicesReview.repairs.find(value=>value.id===repair.id));assert.equal(repair.fragments.length,repair.id==='a5e-pixie-complete-curse-choices'?3:1,'Only the exact reviewed Pixie groups are recovered');}else if(a5eBoundaryRepairIds.includes(repair.id)){assert.ok(selectedA5eBoundariesReview);assert.deepEqual(repair,selectedA5eBoundariesReview.repairs.find(value=>value.id===repair.id));assert.equal(repair.fragments.length,repair.id==='gelatinous-wall-engulf-complete-boundary'?3:2);}else if(repair.id==='young-void-2016-gravitic-breath-paragraph-boundary'){assert.ok(selectedYoungVoidGravityReview);assert.deepEqual(repair,selectedYoungVoidGravityReview.repairs[0]);assert.equal(repair.fragments.length,2,'Only the exact consecutive young GraviticBreath fragments are joined');}else if(repair.id==='phoenixborn-sorcerer-multiattack-sentence-boundary'){assert.ok(selectedPhoenixbornReview);assert.deepEqual(repair,selectedPhoenixbornReview.repairs[0]);assert.equal(repair.fragments.length,2,'Only the exact reviewed Phoenixborn pair is merged');}else if(repair.id==='morko-disdainful-eye-charisma-boundary'){assert.ok(selectedMorkoReview);assert.deepEqual(repair,selectedMorkoReview.repairs[0]);assert.equal(repair.fragments.length,2,'Only the complete reviewed Morko pair is merged');}else if(repair.id==='kitsune-rapier-dagger-source-boundaries'){assert.ok(selectedKitsuneReview);assert.deepEqual(repair,selectedKitsuneReview.repairs[0]);assert.equal(repair.fragments.length,2);}else if(['sphinx-a5e-planar-jaunt-complete-destinations','greater-sphinx-a5e-planar-jaunt-complete-destinations'].includes(repair.id)){assert.ok(selectedSphinxChoicesReview);assert.deepEqual(repair,selectedSphinxChoicesReview.repairs.find(value=>value.id===repair.id));assert.equal(repair.fragments.length,4);assert.deepEqual(repair.fragments.map(value=>value.name),['Planar Jaunt (1/Day)','Different Location or Plane of Existence','Demiplane','Time']);}else assert.equal(repair.fragments.length,1,'Other selected-repair checks preserve one canonical row');
  const owners=Object.entries(sourceAbilityDefinitions).filter(([,owner])=>owner.sourceName===repair.sourceName&&owner.sourceDocument===repair.sourceDocument);assert.equal(owners.length,1);const[registryKey,owner]=owners[0];
  return{...repair,registryKey,slug:owner.sourceSlug??registryKey,russianName:repair.translation.name,russian:repair.translation.desc};
 }));
}

const reusedAbilitiesOnly=process.argv.includes('--reused-abilities-only')||process.argv.includes('--published-abilities-only');
const abilityName=process.argv.find(value=>value.startsWith('--ability-name='))?.slice('--ability-name='.length);
const abilityRule=process.argv.find(value=>value.startsWith('--ability-rule='))?.slice('--ability-rule='.length);
const abilityReview=process.argv.find(value=>value.startsWith('--ability-review='))?.slice('--ability-review='.length);
const abilitySlugs=process.argv.find(value=>value.startsWith('--ability-slugs='))?.slice('--ability-slugs='.length).split(',');
const captureSelected=process.argv.includes('--capture-selected');
const abilityReviews=['reused-published-ability-bindings','additional-creature-traits-review','multiattack-projection-review','supplemental-published-traits-review','innate-spellcasting-review','senses-movement-swarm-review','qualified-innate-spellcasting-review','published-spellcasting-review','legendary-resistance-review','regeneration-review','pack-tactics-variants-review','senses-motion-light-review','evasion-escape-review','senses-intrinsic-review','complete-attack-additions-review','conditional-attack-review','multiattack-additions-review','frightful-wings-review','visibility-abilities-review', 'movement-assault-review', 'grappling-attacks-review', 'poison-attacks-review', 'multiattack-followup-review', 'elemental-breaths-review', 'additional-breaths-review', 'complete-stat-attacks-review', 'reviewed-stat-attacks-review', 'structured-multiattacks-review', 'stat-attack-source-variants-review', 'exact-definition-reuse-review', 'basic-movement-actions-review', 'short-intrinsic-traits-review', 'short-linked-actions-review', 'psionic-elemental-traits-review', 'title-bound-multiattacks-review', 'linked-action-dependencies-review', 'conditional-boundary-traits-review', 'compound-multiattacks-review', 'save-boundary-traits-review', 'source-context-followups-review', 'shape-definitions-review', 'short-source-definitions-review', 'approved-attack-multiattacks-review', 'published-actor-multiattacks-review', 'compact-trait-followups-review', 'compact-trait-second-review', 'compact-trait-third-review', 'compact-trait-fourth-review', 'compact-trait-last-review', 'source-marker-followups-review', 'bfrd-status-breaths-review', 'bfrd-metallic-multiattacks-review', 'a5e-vampire-linked-review', 'medium-intrinsic-traits-review', 'medium-intrinsic-second-review', 'medium-intrinsic-third-review', 'medium-intrinsic-fourth-review', 'medium-intrinsic-fifth-review', 'medium-intrinsic-sixth-review', 'medium-intrinsic-seventh-review', 'medium-intrinsic-eighth-review', 'medium-intrinsic-ninth-review', 'medium-intrinsic-tenth-review', 'medium-intrinsic-eleventh-review', 'medium-intrinsic-twelfth-review', 'medium-intrinsic-thirteenth-review', 'long-intrinsic-first-review', 'long-intrinsic-second-review', 'source-wording-followups-review', 'single-save-attacks-review', 'long-intrinsic-third-review', 'linked-multiattack-followups-review', 'long-intrinsic-fourth-review', 'long-intrinsic-fifth-review', 'long-intrinsic-sixth-review', 'long-intrinsic-seventh-review', 'long-intrinsic-eighth-review', 'long-intrinsic-ninth-review', 'linked-multiattack-second-review', 'conditional-attack-grammar-review', 'extended-source-traits-first-review', 'extended-source-traits-second-review', 'extended-source-traits-third-review', 'extended-source-traits-fourth-review', 'extended-source-traits-fifth-review', 'extended-source-traits-sixth-review', 'extended-source-traits-seventh-review', 'extended-source-traits-eighth-review', 'extended-source-traits-ninth-review', 'extended-source-traits-tenth-review', 'extended-source-traits-eleventh-review', 'extended-source-traits-twelfth-review', 'source-bound-short-multiattacks-review', 'extended-source-traits-thirteenth-review', 'source-bound-conjunctive-multiattacks-review', 'extended-source-traits-fourteenth-review', 'extended-source-traits-fifteenth-review', 'extended-source-traits-sixteenth-review', 'extended-source-traits-seventeenth-review', 'extended-source-traits-eighteenth-review', 'extended-source-traits-nineteenth-review', 'extended-source-traits-twentieth-review', 'extended-source-traits-twenty-first-review', 'extended-source-traits-twenty-second-review', 'extended-source-traits-twenty-third-review', 'extended-source-traits-twenty-fourth-review', 'source-bound-adverb-multiattacks-review', 'extended-source-traits-twenty-fifth-review', 'extended-source-traits-twenty-sixth-review', 'extended-source-traits-twenty-seventh-review', 'extended-source-traits-twenty-eighth-review', 'extended-source-traits-twenty-ninth-review', 'extended-source-traits-thirtieth-review', 'extended-source-traits-thirty-first-review', 'extended-source-traits-thirty-second-review', 'extended-source-traits-thirty-third-review', 'extended-source-traits-thirty-fourth-review', 'extended-source-traits-thirty-fifth-review', 'extended-source-traits-thirty-sixth-review', 'extended-source-traits-thirty-seventh-review', 'extended-source-traits-thirty-eighth-review', 'extended-source-traits-thirty-ninth-review', 'extended-source-traits-fortieth-review', 'extended-source-traits-forty-first-review', 'source-bound-exact-action-reuse-review', 'extended-source-actions-first-review', 'extended-source-actions-second-review', 'akkorokamui-missing-actions-review', 'extended-source-actions-third-review', 'extended-source-actions-fourth-review', 'short-bonus-actions-first-review', 'short-bonus-actions-second-review', 'source-bound-exact-action-reuse-second-review', 'extended-source-actions-fifth-review', 'extended-source-actions-sixth-review', 'extended-source-actions-seventh-review', 'extended-source-actions-eighth-review', 'extended-source-actions-ninth-review', 'extended-source-actions-tenth-review', 'recovered-published-quartet-review', 'extended-source-actions-eleventh-review', 'published-option-joins-review', 'published-option-fragments-review', 'extended-source-actions-twelfth-review', 'extended-source-actions-thirteenth-review', 'extended-source-actions-fourteenth-review', 'extended-source-actions-fifteenth-review', 'extended-source-actions-sixteenth-review', 'blood-hag-options-review', 'extended-source-actions-seventeenth-review', 'extended-source-actions-eighteenth-review', 'extended-source-actions-nineteenth-review', 'broodmother-published-recovery-review', 'extended-source-actions-twentieth-review', 'extended-source-actions-twenty-first-review', 'cambium-humors-recovery-review', 'extended-source-actions-twenty-second-review', 'leadership-source-integrity-review', 'extended-source-actions-twenty-third-review', 'extended-source-actions-twenty-fourth-review', 'city-watch-orders-recovery-review', 'extended-source-actions-twenty-fifth-review', 'extended-source-actions-twenty-sixth-review', 'extended-source-actions-twenty-seventh-review', 'extended-source-actions-twenty-eighth-review', 'wall-ice-zombie-integrity-review', 'extended-source-actions-twenty-ninth-review', 'darakhul-conscription-integrity-review', 'extended-source-actions-thirtieth-review', 'myconid-spores-integrity-review', 'extended-source-actions-thirty-first-review', 'extended-source-actions-thirty-second-review', 'extended-source-actions-thirty-third-review', 'source-bound-exact-action-reuse-third-review', 'extended-source-actions-thirty-fourth-review', 'djinni-whirlwind-integrity-review', 'extended-source-actions-thirty-fifth-review', 'engine-corrected-source-actions-review', 'extended-source-actions-thirty-sixth-review', 'missing-published-owner-actions-review', 'extended-source-actions-thirty-seventh-review', 'extended-source-actions-thirty-eighth-review', 'ringmage-source-integrity-review', 'source-bound-multiattack-followups-review', 'extended-source-actions-thirty-ninth-review', 'einherjar-blessing-integrity-review', 'extended-source-actions-fortieth-review', 'extended-source-actions-forty-first-review', 'faerie-eye-options-integrity-review', 'extended-source-actions-forty-second-review', 'solar-command-integrity-review', 'extended-source-actions-forty-third-review', 'extended-source-actions-forty-fourth-review', 'fate-eater-table-integrity-review', 'extended-source-actions-forty-fifth-review', 'savant-soul-integrity-review', 'extended-source-actions-forty-sixth-review', 'clipped-shield-headings-review', 'firetamer-boundary-integrity-review', 'extended-source-actions-forty-seventh-review', 'extended-source-actions-forty-eighth-review', 'extended-source-actions-forty-ninth-review', 'extended-source-actions-fiftieth-review', 'extended-source-actions-fifty-first-review', 'extended-source-actions-fifty-second-review', 'source-bound-exact-action-reuse-fourth-review', 'remaining-legendary-definitions-review', 'legendary-route-source-actions-review', 'lord-zombie-source-actions-review', 'extended-source-actions-fifty-third-review', 'greater-sphinx-rule-integrity-review', 'extended-source-actions-fifty-fourth-review', 'extended-source-actions-fifty-fifth-review', 'extended-source-actions-fifty-sixth-review', 'gug-swallow-integrity-review', 'extended-source-actions-fifty-seventh-review', 'extended-source-actions-fifty-eighth-review', 'extended-source-actions-fifty-ninth-review', 'extended-source-actions-sixtieth-review', 'extended-source-actions-sixty-first-review', 'extended-source-actions-sixty-second-review', 'hundun-babble-integrity-review', 'source-bound-exact-action-reuse-fifth-review', 'extended-source-actions-sixty-third-review', 'ijiraq-boundary-integrity-review', 'extended-source-actions-sixty-fourth-review', 'body-thief-integrity-review', 'extended-source-actions-sixty-fifth-review', 'hraesvelgr-swallow-integrity-review', 'extended-source-actions-sixty-sixth-review', 'iaaffrat-inhabit-integrity-review', 'extended-source-actions-sixty-seventh-review', 'kitsune-boundary-integrity-review', 'extended-source-actions-sixty-eighth-review', 'extended-source-actions-sixty-ninth-review', 'extended-source-actions-seventieth-review', 'extended-source-actions-seventy-first-review', 'extended-source-actions-seventy-second-review', 'falling-fortunes-integrity-review', 'extended-source-actions-seventy-third-review', 'extended-source-actions-seventy-fourth-review', 'library-familiar-integrity-review', 'extended-source-actions-seventy-fifth-review', 'mastiff-pagination-integrity-review', 'extended-source-actions-seventy-sixth-review', 'extended-source-actions-seventy-seventh-review', 'extended-source-actions-seventy-eighth-review', 'extended-source-actions-seventy-ninth-review', 'morko-curse-integrity-review', 'extended-source-actions-eightieth-review', 'extended-source-actions-eighty-first-review', 'extended-source-actions-eighty-second-review', 'night-hag-sorrow-integrity-review', 'extended-source-actions-eighty-third-review', 'extended-source-actions-eighty-fourth-review', 'extended-source-actions-eighty-fifth-review', 'artisan-curses-integrity-review', 'extended-source-actions-eighty-sixth-review', 'extended-source-actions-eighty-seventh-review', 'ostinato-symbiosis-integrity-review', 'extended-source-actions-eighty-eighth-review', 'extended-source-actions-eighty-ninth-review', 'phoenixborn-multiattack-integrity-review', 'extended-source-actions-ninetieth-review', 'pixie-choices-integrity-review', 'extended-source-actions-ninety-first-review', 'extended-source-actions-ninety-second-review', 'qorgeth-bite-integrity-review', 'extended-source-actions-ninety-third-review', 'extended-source-actions-ninety-fourth-review', 'extended-source-actions-ninety-fifth-review', 'extended-source-actions-ninety-sixth-review', 'extended-source-actions-ninety-seventh-review', 'sap-possession-integrity-review', 'a5e-worm-regurgitation-integrity-review', 'extended-source-actions-ninety-eighth-review', 'sathaq-swallow-integrity-review', 'extended-source-actions-ninety-ninth-review', 'selang-piping-integrity-review', 'extended-source-actions-one-hundredth-review', 'extended-source-actions-one-hundred-first-review', 'extended-source-actions-one-hundred-second-review', 'extended-source-actions-one-hundred-third-review', 'extended-source-actions-one-hundred-fourth-review', 'fenris-swallow-integrity-review', 'spark-inhabit-integrity-review', 'extended-source-actions-one-hundred-fifth-review', 'sphinx-choices-integrity-review', 'extended-source-actions-one-hundred-sixth-review', 'extended-source-actions-one-hundred-seventh-review', 'extended-source-actions-one-hundred-eighth-review', 'extended-source-actions-one-hundred-ninth-review', 'stryx-familiar-integrity-review', 'extended-source-actions-one-hundred-tenth-review', 'titanic-integrity-review', 'extended-source-actions-one-hundred-eleventh-review', 'trapsmith-choices-integrity-review', 'extended-source-actions-one-hundred-twelfth-review', 'troglodyte-disease-integrity-review', 'extended-source-actions-one-hundred-thirteenth-review', 'extended-source-actions-one-hundred-fourteenth-review', 'extended-source-actions-one-hundred-fifteenth-review', 'vellso-disease-integrity-review', 'extended-source-actions-one-hundred-sixteenth-review', 'vila-choices-integrity-review', 'extended-source-actions-one-hundred-seventeenth-review', 'extended-source-actions-one-hundred-eighteenth-review', 'extended-source-actions-one-hundred-nineteenth-review', 'water-leaper-swallow-integrity-review', 'extended-source-actions-one-hundred-twentieth-review', 'witchlight-familiar-integrity-review', 'extended-source-actions-one-hundred-twenty-first-review', 'extended-source-actions-one-hundred-twenty-second-review', 'extended-source-actions-one-hundred-twenty-third-review', 'young-void-gravity-integrity-review', 'extended-source-actions-one-hundred-twenty-fourth-review', 'zimwi-swallow-integrity-review', 'misplaced-creature-lore-integrity-review', 'dokkaebi-bangmangi-integrity-review', 'extended-source-actions-one-hundred-twenty-fifth-review', 'a5e-source-boundaries-integrity-review'];
const reusedRows=abilityReviews.flatMap(review=>read(`docs/localization/upgrades/v0.44.1/${review}.json`).entries.map(row=>({...row,review}))).map((row,index)=>({...row,sourceIndex:index})).filter(row=>(!abilityName||row.ability===abilityName)&&(!abilityRule||row.parameters?.rule===abilityRule)&&(!abilityReview||row.review===abilityReview)&&(!abilitySlugs||abilitySlugs.includes(row.slug)));
assert.ok(reusedRows.length,'A named ability filter must select actual reviewed fields');
const {parseRulesBlocks}=await import('../../src/lib/help/rules-text.ts');
const equipmentSources=read('docs/localization/upgrades/v0.44.1/srd-equipment-description-review.json').entries;
const equipmentExpansion=read('docs/localization/upgrades/v0.44.1/toh-equipment-description-review.json').entries;
const equipmentAdditional=read('docs/localization/upgrades/v0.44.1/additional-equipment-description-review.json').entries;
const selectedEquipment=process.argv.find(value=>value.startsWith('--equipment-slugs='))?.slice('--equipment-slugs='.length).split(',');
const equipmentLabels=['srd_acid-vial','srd_thieves-tools','bag-of-beans','potion-of-healing','esquires-rowels','heartglow-lantern','pouch-of-runestones','mask-of-anonymity-a5e','bloodprice-armor','circlet-of-holly','fountmail','firebird-feather','headdress-of-majesty','elixir-of-the-deep'];
const equipmentRows=additionalEquipmentOnly?equipmentAdditional.filter(row=>!selectedEquipment||row.bindings.some(binding=>selectedEquipment.includes(binding.slug))).map(row=>({...row,slug:row.bindings[0].slug})):equipmentLabels.map(slug=>{
 const row=[...equipmentSources,...equipmentAdditional].find(row=>row.bindings.some(binding=>binding.slug===slug))??equipmentExpansion.find(row=>row.slug===slug);
 assert.ok(row,`${slug}: the requested browser fixture must exist`);return {...row,slug};
});
assert.equal(equipmentRows.length,additionalEquipmentOnly?(selectedEquipment?.length??equipmentAdditional.length):14);
assert.ok(equipmentRows.length,'A requested equipment subset must not silently become empty');
const server=await serveFolder(out,await freePort());const browser=await launchBrowser({app:false});
const errors=[];const apiErrors=[];let page;let saves=0,reopens=0,screens=0,classRenders=0,catalogChecks=0,languageChecks=0,rollRenders=0;
let reusedAbilityRenders=0,settledThemeChecks=0;
const rulesTableInterfacesOnly=process.argv.includes('--rules-table-interfaces-only');
let rulesTableInterfaceRenders=0;
const sourceRepairCaptures=[];
try{
 for(const width of smoke?[320]:[320,375,768,1440]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});page=await context.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  const entries=[];const posts=[];const reactionPosts=[];
  await page.route('**/api/**',async route=>{
   const request=route.request(),url=new URL(request.url()),method=request.method();let payload;
   try{
    if(url.pathname==='/api/campaigns/qa13/pending-rolls/qa13-reaction/watch'&&method==='POST'){reactionPosts.push(request.postDataJSON());payload={ok:true};}
    else if(url.pathname==='/api/homebrew'&&method==='GET')payload={entries:url.searchParams.has('archived')?[]:entries};
    else if(url.pathname==='/api/homebrew'&&method==='POST'){
     const sent=request.postDataJSON();const normalized=normalizeHomebrewForSave(sent.kind,sent.data,sent.name,name=>{const f=bundledSpellFacts(name);return f?{name:f.name,level:f.level}:null;});
     assert.ok(!('error' in normalized),JSON.stringify(normalized));
     const entry={id:`qa13-${entries.length}`,kind:sent.kind,name:sent.name,data:normalized.data,updatedAt:'2026-01-01T00:00:00Z'};entries.push(entry);posts.push(sent);payload={entry};
    }else if(url.pathname==='/api/capabilities')payload={story:{configured:false,reachable:false},utility:{configured:false},images:{configured:false,reachable:false,backend:'none'},tts:{configured:false,reachable:false},features:{speciesSpells:true,subclassChoices:true,customSpellLists:true}};
    else if(url.pathname==='/api/content/items/spiked-armor')payload={entry:{name:'Spiked Armor',slug:'spiked-armor',source:'open5e',documentSlug:'toh',data:{name:'Spiked Armor',category:'Medium Armor',base_ac:14,plus_dex_mod:true,plus_max:2,ac_string:'14 + Dex modifier (max 2)',strength_requirement:'None',stealth_disadvantage:true,weight:'45 lb.',cost:'75 gp'}}};
    else if(url.pathname==='/api/content/items')payload={results:[]};
    else if(url.pathname.startsWith('/api/content/')){
     const kind=url.pathname.split('/')[3],q=url.searchParams.get('q')?.toLowerCase()??'';
     if(kind==='races'&&url.searchParams.get('limit')==='500')payload={results:[...Map.groupBy(traits,t=>t.slug)].map(([slug,rows])=>({slug,name:rows[0].species,source:'open5e',data:{traits:rows.map(t=>`**_${t.name}._** ${t.text}`).join('\n\n')}}))};
     else payload={packInstalled:true,results:reviews.filter(r=>({feats:'feats',backgrounds:'backgrounds',species:'races',subclasses:'archetypes'})[r.category]===kind&&(!q||r.name.toLowerCase().includes(q)||String(r.slug)===q)).slice(0,40).map(r=>({name:r.name,slug:r.slug,source:'open5e',document:({toh:'Tome of Heroes',a5e:'Level Up Advanced 5e',o5e:'Open5e',taldorei:'Tal’Dorei', 'wotc-srd':'SRD 5.1'})[r.source],documentSlug:r.source,data:{}}))};
    }else payload={results:[],entries:[]};
    await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload)});
   }catch(e){apiErrors.push(String(e));await route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({error:String(e)})});}
  });
  await page.goto(server.base);await page.waitForFunction(()=>document.documentElement.dataset.fixtureReady==='true');
  const configure=async config=>{
   await page.evaluate(c=>window.dispatchEvent(new CustomEvent('qa13',{detail:c})),config);
   await page.waitForFunction(c=>document.querySelector(`main[data-surface="${c.surface}"][data-locale="${c.locale}"]`),config);
   // Theme selection starts an asynchronous View Transition even with
   // reduced motion. A locale/render match alone could capture the old mode.
   await page.waitForFunction(light=>document.documentElement.dataset.theme===(light?'light':'dark')&&!document.documentElement.hasAttribute('data-theme-arrival'),Boolean(config.light));
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).colorScheme),config.light?'light':'dark');
   settledThemeChecks++;
  };
  const fits=async label=>{assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' page fits');const over=await page.locator('[role="dialog"]').evaluateAll(nodes=>nodes.filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+1).map(n=>({width:n.clientWidth,scroll:n.scrollWidth,text:n.textContent.slice(0,150)})));assert.deepEqual(over,[],label+' dialog fits');};
  const stableViews=async(locale,light)=>{
   for(const surface of ['feature-roll','custom-feature-roll']){
    await configure({surface,locale,light});const card=page.locator('[data-feature-roll]');await card.locator('.check-card').waitFor();
    const text=await card.innerText();if(locale==='ru'&&surface==='feature-roll'){assert.doesNotMatch(text,/Second Wind/);assert.match(text,/Второе дыхание/);}else{assert.match(text,/Second Wind/);assert.doesNotMatch(text,/Второе дыхание/);}
    assert.match(text,/Искра Лесная/);assert.match(text,/1d10\+1/);await fits(`${width}/${locale}/${surface}`);await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-${surface}.png`)});screens++;rollRenders++;
   }
   await configure({surface:'published-attacks',locale,light});const blocks=page.locator('[data-testid="printed-block"]');await blocks.first().waitFor();assert.equal(await blocks.count(),6);
   for(let i=0;i<6;i++){
    const block=blocks.nth(i);const toggle=block.locator('button[aria-expanded]').first();if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
    const text=await block.locator('li').first().innerText();const row=stableAttacks[i];assert.ok(text.includes(locale==='ru'?row.russian:row.english));
    assert.ok(text.includes(locale==='ru'?row.russianName:row.ability));if(locale==='ru')assert.doesNotMatch(text,/Attack:| to hit|Hit:| damage/);
   }
   await fits(`${width}/${locale}/six source-bound attack blocks`);await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-published-attacks.png`),fullPage:true});screens++;
  };
  if(rulesTableInterfacesOnly){
   for(const locale of ['ru','en','fr'])for(const light of [false,true]){
    await configure({surface:'rules-table-interfaces',locale,light});
    const root=page.locator('[data-rules-table-interface]'),authored=root.locator('[data-authored-rule-table]'),lineage=root.locator('[data-lineage-details]');
    await root.waitFor();
    for(const literal of ['Strength','Captain_Willow','Tower Old Miller','1-2','1/2','21+']){assert.ok((await authored.innerText()).includes(literal));assert.ok((await lineage.innerText()).includes(literal));}
    assert.ok((await lineage.innerText()).includes('My private language'));
    for(const container of [authored,lineage]){
     assert.equal(await container.getByRole('region').getAttribute('aria-label'),locale==='ru'?'Таблица правил':'Rules table');
     for(const cell of await container.locator('tbody td').all())if(/^\d+(?:[-–/]\d+)?\+?$/.test((await cell.innerText()).trim()))assert.equal(await cell.evaluate(node=>getComputedStyle(node).whiteSpace),locale==='ru'?'nowrap':'normal');
    }
    const text=await lineage.innerText();
    if(locale==='ru'){assert.ok(text.includes(tr('ru','{feet} ft').replace('{feet}','30')));assert.match(text,/Общий, Дварфский/);assert.match(text,/Жрец/);assert.match(text,/Друид/);assert.doesNotMatch(text,/Cleric|Druid|30 ft/);}
    else{assert.match(text,/30 ft/);assert.match(text,/Common, Dwarvish/);assert.match(text,/Cleric/);assert.match(text,/Druid/);}
    await fits(`${width}/${locale}/authored and lineage tables`);await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-rules-table-interface.png`),fullPage:true});screens++;rulesTableInterfaceRenders++;
   }
   console.log(`${width}px: authored tables and lineage facts preserve data in ru/en/fr and both themes`);
   await context.close();continue;
  }
  if(sourceRepairsOnly){
   assert.equal(sourceRepairRows.length,sourceRepairIds?sourceRepairIds.length:solarCommandIntegrityOnly||faerieEyeOptionsOnly||einherjarIntegrityOnly||ringmageIntegrityOnly?1:djinniIntegrityOnly?2:myconidSporesIntegrityOnly?1:conscriptionIntegrityOnly?1:wallZombieIntegrityOnly?2:leadershipIntegrityOnly||cityWatchOrdersOnly?1:cambiumHumorsOnly?3:publishedOptionJoinsOnly?2:recoveredQuartetOnly?1:missingPublishedActionsOnly?4:sourceTablesOnly?5:sourceSidebarsOnly?1:10);
   for(const row of sourceRepairRows)for(const locale of ['ru','en','fr'])for(const light of [false,true]){
    const repairIndex=sourceRepairDefinitions.findIndex(item=>item.id===row.id);assert.ok(repairIndex>=0);
    await configure({surface:'published-source-repair',locale,light,repairIndex});
    await page.locator(`[data-source-repair][data-repair-index="${repairIndex}"]`).waitFor();
    const block=page.getByTestId('printed-block');await block.waitFor();
    const toggle=block.locator('button[aria-expanded]').first();if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
    const originals=[...row.fragments,...(row.requires??[]).map(item=>item.fragment)];
    const items=['a5e-pixie-complete-blessing-choices','a5e-pixie-complete-curse-choices','ogre-artisan-curses-sidebar','luck-leech-falling-fortunes-sidebar','library-automaton-2023-familiar-sidebar','leshy-2023-misplaced-library-familiar','stryx-2023-familiar-sidebar','strife-2023-misplaced-stryx-familiar','witchlight-2023-familiar-sidebar','whiteape-2023-misplaced-witchlight-familiar','dokkaebi-2022-bangmangi-magic-item-sidebar','titanic-turtle-lightning-complete-condition','titanic-kraken-bite-complete-ending','trapsmith-2023-makeshift-trap-complete-choices','vila-2023-song-of-forest-complete-choices','a5e-troglodyte-stench-disease-sidebar','selang-2023-alien-piping-complete-melodies',...sphinxChoiceRepairIds].includes(row.id)?block.locator('section > ul > li'):block.locator('li');
    if(sourceRepairIds){
     const normalize=value=>value.replace(/<br\s*\/?>/gi,'').replace(/[\\*_\s|]/g,'').toLocaleLowerCase('ru');
     const pixieChoices=['a5e-pixie-complete-blessing-choices','a5e-pixie-complete-curse-choices'].includes(row.id);
     let expected;
     if(pixieChoices&&locale==='ru'){assert.ok(selectedPixieChoicesReview);expected=[...selectedPixieChoicesReview.entries.map(value=>({name:value.russianName,desc:value.russian})),...selectedPixieChoicesReview.existingDependencies.map(value=>({name:value.russianName,desc:value.russian}))];}
     else if(sphinxChoiceRepairIds.includes(row.id)&&locale==='ru'){
      assert.ok(selectedSphinxChoicesReview);const source=selectedSphinxChoicesReview.owners.find(value=>value.name===row.sourceName);assert.ok(source);const parent=selectedSphinxChoicesReview.entries.find(value=>value.slug===source.slug&&value.ability==='Planar Jaunt (1/Day)'),speed=selectedSphinxChoicesReview.entries.find(value=>value.sourceIndex===4250),legacy=read('docs/localization/upgrades/v0.44.1/greater-sphinx-rule-integrity-review.json').entries;assert.ok(parent);assert.ok(speed);
      expected=['traits','actions','bonus','reactions','legendary'].flatMap(section=>(source.canonicalBlock[section]??[]).flatMap((fragment,index)=>{if(section==='bonus'){if(index===0)return[{name:speed.russianName,desc:speed.russian}];if(index===1)return[{name:parent.russianName,desc:parent.russian}];return[];}const words=sourceAbilityDefinitions[source.registryKey].abilities[fragment.name+'\0'+fragment.desc];if(words)return[words];const recovered=legacy.filter(value=>JSON.stringify(value.canonicalFragment)===JSON.stringify(fragment));assert.equal(recovered.length,1,'Only a previously reviewed exact greater-sphinx source recovery supplies a clipped sibling');return[{name:recovered[0].russianName,desc:recovered[0].russian}];}));
     }
     else expected=locale==='ru'?[row.translation,...(row.additionalTranslations??[]),...(row.requires??[]).map(({fragment})=>{const words=sourceAbilityDefinitions[row.registryKey].abilities[fragment.name+'\0'+fragment.desc];assert.ok(words,'Every unchanged sibling has its whole reviewed translation');return words})]:originals;
     if(sphinxChoiceRepairIds.includes(row.id)){assert.ok(selectedSphinxChoicesReview);const source=selectedSphinxChoicesReview.owners.find(value=>value.name===row.sourceName);assert.ok(source);const originalCount=source.slug==='sphinx-a5e'?11:16;assert.equal(expected.length,originalCount-(locale==='ru'?3:0));assert.equal(await items.count(),expected.length,'Both full Sphinx rules and every exact sibling remain; only the three destination rows become choices');if(locale==='ru'){const parent=items.filter({has:page.getByText('Планарное путешествие (1/день).',{exact:true})});assert.equal(await parent.count(),1);assert.equal(await parent.locator('ul > li').count(),3,'All three complete destination choices remain separate');for(const name of ['Другое место или план существования.','Демиплан.','Время.'])assert.equal(await parent.getByText(name,{exact:true}).count(),1);assert.equal(await items.filter({has:page.getByText('Ускорение времени (1/день, пока окровавлен).',{exact:true})}).count(),1,'The published Bloodied restriction is visible for either Sphinx');}}
     if(['ogre-artisan-curses-sidebar','luck-leech-falling-fortunes-sidebar','library-automaton-2023-familiar-sidebar','stryx-2023-familiar-sidebar','witchlight-2023-familiar-sidebar','dokkaebi-2022-bangmangi-magic-item-sidebar','a5e-troglodyte-stench-disease-sidebar'].includes(row.id)){
      if(locale==='ru')expected=[...row.fragments.map(fragment=>{const words=sourceAbilityDefinitions[row.registryKey].abilities[fragment.name+'\0'+fragment.desc];assert.ok(words);return words}),...expected];
      const originalCount=row.id==='ogre-artisan-curses-sidebar'?7:['stryx-2023-familiar-sidebar','witchlight-2023-familiar-sidebar','dokkaebi-2022-bangmangi-magic-item-sidebar'].includes(row.id)?5:6;assert.equal(expected.length,originalCount+(locale==='ru'?1:0));assert.equal(await items.count(),expected.length,'Only the exact reviewed missing sidebar is added; all canonical rows remain');
     }
     if(row.id==='vellso-claws-carrion-disease-boundary'){assert.ok(selectedVellsoDiseaseReview);assert.equal(expected.length,locale==='ru'?8:7);assert.equal(await items.count(),expected.length,'Both full claw and manual disease remain visible with all six unchanged canonical siblings');if(locale==='ru')assert.equal(row.additionalTranslations[0].engine,'text');}
     if(row.id==='vila-2023-song-of-forest-complete-choices'){assert.ok(selectedVilaChoicesReview);assert.equal(expected.length,8);assert.equal(await items.count(),8,'One full song and all seven canonical siblings remain');if(locale==='ru'){const parent=items.filter({has:page.getByText('Песнь леса.',{exact:true})});assert.equal(await parent.locator('ul > li').count(),3,'All three complete songs remain separate');for(const choice of selectedVilaChoicesReview.choices)assert.equal(await parent.getByText(choice.russianName+'.',{exact:true}).count(),1);}}
     if(row.id==='water-leaper-2023-swallow-complete-ending'){assert.ok(selectedWaterLeaperSwallowReview);assert.equal(expected.length,6);assert.equal(await items.count(),6,'One complete2023Swallow and all five canonical siblings remain');}
     if(row.id==='zimwi-2023-swallow-complete-ending'){assert.ok(selectedZimwiSwallowReview);assert.equal(expected.length,5);assert.equal(await items.count(),5,'One complete2023Swallow and all four canonical siblings remain');}
     if(row.id==='ogre-artisan-curses-sidebar'&&locale==='ru'){const sidebar=items.filter({has:page.getByText('Проклятия ремесленника.',{exact:true})});assert.equal(await sidebar.locator('ul > li').count(),4,'All four item categories remain distinct');}
     if(['titanic-turtle-lightning-complete-condition','titanic-kraken-bite-complete-ending'].includes(row.id)){assert.ok(selectedTitanicReview);const index=row.id==='titanic-turtle-lightning-complete-condition'?0:1;assert.deepEqual(row.fragments,selectedTitanicReview.repairs[index].fragments);assert.equal(expected.length,index===0?15:14);assert.equal(await items.count(),expected.length,'All exact Titanic sibling rows and the complete recovered rule remain');if(locale==='ru'){if(index===0){assert.ok((await block.innerText()).includes('Гроза (1/день, пока окровавлена)'));assert.ok((await block.innerText()).includes('Гроза (1/день)'));}else assert.ok((await block.innerText()).includes('за один ход наносит кракену 50 или больше урона'));}}
     if(row.id==='trapsmith-2023-makeshift-trap-complete-choices'){assert.ok(selectedTrapsmithChoicesReview);assert.deepEqual(row.fragments,selectedTrapsmithChoicesReview.repairs[0].fragments);assert.equal(expected.length,7);assert.equal(await items.count(),7,'One complete trap ability and all six canonical siblings remain');if(locale==='ru'){const parent=items.filter({has:page.getByText('Самодельная ловушка.',{exact:true})});assert.equal(await parent.locator('ul > li').count(),4,'All four exact trap choices remain separate');for(const choice of selectedTrapsmithChoicesReview.choices)assert.equal(await parent.getByText(choice.russianName+'.',{exact:true}).count(),1);}}
     if(row.id==='whiteape-2023-misplaced-witchlight-familiar'){assert.ok(selectedWitchlightFamiliarReview);assert.deepEqual(row.fragments,selectedWitchlightFamiliarReview.repairs[1].fragments);assert.equal(expected.length,8);assert.equal(await items.count(),8,'The complete misplaced paragraph and all seven unchanged siblings remain');if(locale==='ru')assert.ok((await block.innerText()).includes('ошибочно помещён в исходную запись белой обезьяны'));}
     if(row.id==='strife-2023-misplaced-stryx-familiar'){assert.ok(selectedStryxFamiliarReview);assert.deepEqual(row.fragments,selectedStryxFamiliarReview.repairs[1].fragments);assert.equal(expected.length,8);assert.equal(await items.count(),8,'The complete misplaced paragraph and all seven unchanged siblings remain');if(locale==='ru')assert.ok((await block.innerText()).includes('ошибочно помещён в исходную запись раздора'));}
     if(row.id==='leshy-2023-misplaced-library-familiar'){assert.ok(selectedLibraryFamiliarReview);assert.deepEqual(row.fragments,selectedLibraryFamiliarReview.repairs[1].fragments);assert.equal(expected.length,9);assert.equal(await items.count(),9,'The complete misplaced paragraph and all eight unchanged siblings remain');if(locale==='ru')assert.ok((await block.innerText()).includes('ошибочно помещён в исходную запись лешего'));}
     if(pixieChoices){assert.equal(expected.length,locale==='ru'?6:8);assert.equal(await items.count(),expected.length,'Both full Pixie rules and every untouched sibling remain exactly once');if(locale==='ru')for(const [index,value]of selectedPixieChoicesReview.entries.entries()){const parent=items.filter({has:page.getByText(`${value.russianName}.`,{exact:true})});assert.equal(await parent.locator('ul > li').count(),index?4:3,'All seven published choices remain distinct');}}
     if(['city-watch-2016-orders-description-boundary','ghost-dwarf-misplaced-darakhul-description','orc-minstrel-misclassified-description','ork-urk-misclassified-description'].includes(row.id)){assert.ok(selectedMisplacedCreatureLoreReview);const index=selectedMisplacedCreatureLoreReview.repairs.findIndex(x=>x.id===row.id);const count=[7,9,10,7][index]+(locale==='ru'&&index<2?1:0);assert.equal(expected.length,count);assert.equal(await items.count(),count,'Mechanical rules, all complete prose and every canonical sibling remain');}
     if(a5eBoundaryRepairIds.includes(row.id)){assert.ok(selectedA5eBoundariesReview);const originalCount=row.id==='gelatinous-wall-engulf-complete-boundary'?8:row.id==='dread-knight-a5e-ice-wall-complete-boundary'?10:11;assert.equal(expected.length,originalCount-(locale==='ru'?row.fragments.length-1:0));assert.equal(await items.count(),expected.length,'Only complete reviewed source fragments are joined, with every sibling preserved');}
     if(row.id==='young-void-2016-gravitic-breath-paragraph-boundary'){assert.ok(selectedYoungVoidGravityReview);assert.equal(expected.length,locale==='ru'?9:10);assert.equal(await items.count(),expected.length,'One full gravity rule replaces two source fragments; every sibling remains');}
     if(row.id==='phoenixborn-sorcerer-multiattack-sentence-boundary'){assert.ok(selectedPhoenixbornReview);assert.equal(expected.length,locale==='ru'?6:7);assert.equal(await items.count(),expected.length,'One full routine replaces only its two source fragments; every sibling remains');}
     if(row.id==='morko-disdainful-eye-charisma-boundary'){assert.ok(selectedMorkoReview);assert.equal(expected.length,locale==='ru'?4:5);assert.equal(await items.count(),expected.length,'One full curse replaces only its two source fragments; every sibling remains');}
     if(row.id==='a5e-intellect-devourer-body-thief-paragraphs')assert.equal(await items.count(),expected.length,'Both original fields and every sibling are verified; Russian merges only the exact reviewed pair');
     if(row.id==='kitsune-rapier-dagger-source-boundaries'){assert.equal(expected.length,6);assert.equal(await items.count(),6,'Two recovered complete attacks and every unchanged sibling remain present');}
     if(row.id==='hraesvelgr-2023-swallow-complete-ending')assert.equal(await items.count(),expected.length,'All17canonicalrowsincludingthethreeexistingcross-sectionrepeatsremainpresent');
     if(row.id==='iaaffrat-2023-inhabit-complete-ending'){assert.equal(expected.length,19);assert.equal(await items.count(),19,'All19exact2023source rows remain, including the three published cross-section repeats');}
     for(const words of expected){
      const exactHeading=new RegExp('^'+`${words.name}.`.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$');
      const item=row.id==='a5e-troglodyte-stench-disease-sidebar'?items.filter({has:page.locator(':scope > p:first-child > span:first-child').filter({hasText:exactHeading})}):items.filter({has:page.getByText(`${words.name}.`,{exact:true})});
      const titanic=['titanic-turtle-lightning-complete-condition','titanic-kraken-bite-complete-ending'].includes(row.id);
      const multiplicity=(titanic||a5eBoundaryRepairIds.includes(row.id)||row.id==='hraesvelgr-2023-swallow-complete-ending'||row.id==='iaaffrat-2023-inhabit-complete-ending')?expected.filter(value=>value.name===words.name).length:1;
      assert.equal(await item.count(),multiplicity,'Every complete source row preserves its exact reviewed multiplicity');
      const body=locale==='ru'?parseRulesBlocks(words.desc).flatMap(part=>part.kind==='list'?part.items:part.kind==='table'?part.rows.filter(line=>!/^\s*\|?\s*:?-{2,}/.test(line)):part.text).join(''):words.desc;
      if(titanic||a5eBoundaryRepairIds.includes(row.id)){const matching=(await item.allInnerTexts()).filter(text=>normalize(text).includes(normalize(body)));const expectedExact=expected.filter(value=>value.name===words.name&&value.desc===words.desc).length;assert.equal(matching.length,expectedExact,'Each same-named Titanic action or reaction has its own complete exact definition');}else for(const text of await item.allInnerTexts())assert.ok(normalize(text).includes(normalize(body)),'Every occurrence has its complete independent definition');
     }
     if(locale==='ru'){
      const parent=items.filter({has:page.getByText(`${row.russianName}.`,{exact:true})});assert.doesNotMatch((await parent.innerText()).replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
      if(row.id==='selang-2023-alien-piping-complete-melodies'){assert.equal(await items.count(),5,'One full ability and all four unchanged siblings remain');assert.equal(await parent.locator('ul > li').count(),5,'Every restored melody remains a separate complete choice');for(const name of ['Плясовая мелодия.','Пленительная мелодия.','Дезориентирующая мелодия.','Дремотная мелодия.','Пугающая мелодия.'])assert.equal(await parent.getByText(name,{exact:true}).count(),1);}
     if(row.id==='firetamer-2017-split-scimitar-flamecharm')assert.ok(!(await parent.innerText()).includes('Подчинение чудовища'),'The repeated Flamecharm body is absent only from this reviewed attack');
     }
     await fits(`${width}/${locale}/${row.id}`);await page.evaluate(()=>window.scrollTo(0,0));
     await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-selected-source-repair-${repairIndex}.png`),fullPage:true});screens++;reusedAbilityRenders++;continue;
    }
    if(einherjarIntegrityOnly||solarCommandIntegrityOnly){
     const review=read(solarCommandIntegrityOnly?'docs/localization/upgrades/v0.44.1/solar-command-integrity-review.json':'docs/localization/upgrades/v0.44.1/einherjar-blessing-integrity-review.json'),complete=review.entries[0];
     const normalize=value=>value.replace(/[\s*_-]/g,'').toLocaleLowerCase('ru');
     assert.equal(originals.length,solarCommandIntegrityOnly?3:7);assert.equal(await items.count(),originals.length+(locale==='ru'?review.counts.missingOptions:0),'Every original rule remains with all source-qualified options only in Russian');
     for(const fragment of originals){
      const expected=locale==='ru'?(fragment.name===complete.ability?{name:complete.russianName,desc:complete.russian}:sourceAbilityDefinitions[row.registryKey].abilities[fragment.name+'\0'+fragment.desc]):fragment;assert.ok(expected);
      const item=items.filter({has:page.getByText(`${expected.name}.`,{exact:true})});assert.equal(await item.count(),1);
      const body=locale==='ru'?parseRulesBlocks(expected.desc).flatMap(part=>part.kind==='list'?part.items:part.text).join(''):expected.desc;
      assert.ok(normalize(await item.innerText()).includes(normalize(body)),'Each complete paragraph and choice remains present');
      if(fragment.name===complete.ability&&locale==='ru'){
       assert.equal(await item.locator('ul > li').count(),review.counts.missingOptions);const text=await item.innerText();if(solarCommandIntegrityOnly){assert.ok(text.includes('преуспевшее в спасброске, получает 21 (6d6) урона звуком'));assert.ok(text.includes('реакцию, если она доступна'));assert.ok(text.includes('провоцированных атак'));}else{assert.ok(text.includes('любым оружием'));assert.ok(text.includes('пока оно не завершит продолжительный отдых'));}
      }
     }
     if(locale==='ru')assert.doesNotMatch((await items.allTextContents()).join('\n').replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
     await fits(`${width}/${locale}/${row.slug}/blessing`);await page.evaluate(()=>window.scrollTo(0,0));
     await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-${solarCommandIntegrityOnly?'solar-command':'einherjar'}-${repairIndex}.png`),fullPage:true});screens++;reusedAbilityRenders++;continue;
    }
    if(djinniIntegrityOnly){
     const normalize=value=>value.replace(/[\s*_-]/g,'').toLocaleLowerCase('ru');
     assert.equal(await items.count(),originals.length-(locale==='ru'?1:0),'Three unchanged bonus fragments become exactly two complete rules only in Russian');
     const familyKeys=new Set(sourceRepairRows.flatMap(item=>item.fragments.map(fragment=>fragment.name+'\0'+fragment.desc)));
     if(locale==='ru'){
      for(const complete of sourceRepairRows){
       const parent=items.filter({has:page.getByText(`${complete.russianName}.`,{exact:true})});assert.equal(await parent.count(),1);
       const text=await parent.innerText();assert.ok(normalize(text).includes(normalize(complete.russian)));
       assert.doesNotMatch(text.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
      }
     }
     for(const fragment of originals){
      if(locale==='ru'&&familyKeys.has(fragment.name+'\0'+fragment.desc))continue;
      const expected=locale==='ru'?sourceAbilityDefinitions[row.registryKey].abilities[fragment.name+'\0'+fragment.desc]:fragment;assert.ok(expected);
      const item=items.filter({has:page.getByText(`${expected.name}.`,{exact:true})});assert.equal(await item.count(),1);
      assert.ok(normalize(await item.innerText()).includes(normalize(expected.desc)));
     }
     await fits(`${width}/${locale}/${row.slug}/djinni`);await page.evaluate(()=>window.scrollTo(0,0));
     await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-djinni-${repairIndex}.png`),fullPage:true});screens++;reusedAbilityRenders++;continue;
    }
    if(ringmageIntegrityOnly){
     const review=read('docs/localization/upgrades/v0.44.1/ringmage-source-integrity-review.json'),magic=review.entries[0],multi=review.entries[1];
     assert.equal(originals.length,4);assert.equal(await items.count(),locale==='ru'?9:4,'Four raw fields remain, with one manual rule and four recovered options only in Russian');
     const normalize=value=>value.replace(/[\s*_-]/g,'').toLocaleLowerCase('ru');
     for(const fragment of originals){
      const expected=locale==='ru'?(fragment.name==='Ring Magic'?{name:magic.russianName,desc:magic.russian}:sourceAbilityDefinitions[row.registryKey].abilities[fragment.name+'\0'+fragment.desc]):fragment;assert.ok(expected);
      const item=items.filter({has:page.getByText(`${expected.name}.`,{exact:true})});assert.equal(await item.count(),1);
      const body=locale==='ru'?parseRulesBlocks(expected.desc).flatMap(part=>part.kind==='list'?part.items:part.text).join(''):expected.desc;
      assert.ok(normalize(await item.innerText()).includes(normalize(body)),'Every original or recovered paragraph is complete');
      if(fragment.name==='Ring Magic'&&locale==='ru'){assert.equal(await item.locator('ul > li').count(),4);const text=await item.innerText();assert.ok(text.includes('рукопашных атак оружием'));assert.ok(text.includes('до начала следующего хода мага колец'));}
     }
     if(locale==='ru'){
      const item=items.filter({has:page.getByText(`${multi.russianName}.`,{exact:true})});assert.equal(await item.count(),1);assert.ok(normalize(await item.innerText()).includes(normalize(multi.russian)));
      const text=(await items.allTextContents()).join('\n');assert.doesNotMatch(text.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
     }else assert.equal(await block.getByText(`${multi.ability}.`,{exact:true}).count(),0,'No missing action is inserted into foreign-language source data');
     await fits(`${width}/${locale}/ringmage`);await page.evaluate(()=>window.scrollTo(0,0));
     await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-ringmage.png`),fullPage:true});screens++;reusedAbilityRenders++;continue;
    }
    if(cambiumHumorsOnly||leadershipIntegrityOnly||cityWatchOrdersOnly||wallZombieIntegrityOnly||conscriptionIntegrityOnly||myconidSporesIntegrityOnly){
     const choiceCount=cityWatchOrdersOnly?3:myconidSporesIntegrityOnly?2:leadershipIntegrityOnly||wallZombieIntegrityOnly||conscriptionIntegrityOnly?0:4;
     assert.equal(await items.count(),locale==='ru'?originals.length-row.fragments.length+1+choiceCount:originals.length,'Full rules keep every verified sibling and named choice without duplicate headings');
     const normalize=value=>value.replace(/[\s*_-]/g,'').toLocaleLowerCase('ru');
     if(locale==='ru'){
      const parent=items.filter({has:page.getByText(`${row.russianName}.`,{exact:true})});assert.equal(await parent.count(),1);
      assert.equal(await parent.locator('ul > li').count(),choiceCount);
      const text=await parent.innerText();
      assert.ok(normalize(text).includes(normalize(parseRulesBlocks(row.russian).flatMap(part=>part.kind==='list'?part.items:part.text).join(''))));
      assert.doesNotMatch(text.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
      for(const {fragment}of row.requires){
       const expected=sourceAbilityDefinitions[row.registryKey].abilities[fragment.name+'\0'+fragment.desc];assert.ok(expected);
       const sibling=items.filter({has:page.getByText(`${expected.name}.`,{exact:true})});assert.equal(await sibling.count(),1);
       assert.ok(normalize(await sibling.innerText()).includes(normalize(expected.desc)));
      }
     }else for(const fragment of originals){
      const item=items.filter({has:page.getByText(`${fragment.name}.`,{exact:true})});assert.equal(await item.count(),1);
      assert.ok(normalize(await item.innerText()).includes(normalize(fragment.desc)));
     }
     await fits(`${width}/${locale}/${row.slug}/humors`);await page.evaluate(()=>window.scrollTo(0,0));
     await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-${myconidSporesIntegrityOnly?'myconid-spores':conscriptionIntegrityOnly?'conscription':wallZombieIntegrityOnly?'wall-zombie':cityWatchOrdersOnly?'city-watch-orders':leadershipIntegrityOnly?'leadership':'humors'}-${repairIndex}.png`),fullPage:true});screens++;reusedAbilityRenders++;continue;
    }
    if(publishedOptionJoinsOnly||faerieEyeOptionsOnly){
     if(locale==='ru'){
      const item=items.filter({has:page.getByText(`${row.russianName}.`,{exact:true})});assert.equal(await item.count(),1);
      const text=await item.innerText(),parts=parseRulesBlocks(row.russian);
      const normalize=value=>value.replace(/[\s*_-]/g,'').toLocaleLowerCase('ru');
      assert.ok(normalize(text).includes(normalize(parts.flatMap(part=>part.kind==='list'?part.items:part.text).join(''))));
      assert.equal(await item.locator('ul > li').count(),row.fragments.length-1,'Every published effect has its own complete list item');
      assert.equal(await items.count(),row.fragments.length,'One parent plus all effect options; no duplicated false ability headings');
      assert.doesNotMatch(text.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
      if(row.slug==='aridni-tob1-2023')assert.ok(!text.includes('Мидгард'));
     }else{
      assert.equal(await items.count(),row.fragments.length);
      for(const[index,fragment]of row.fragments.entries()){
       const text=await items.nth(index).innerText();assert.ok(text.includes(fragment.name));assert.ok(text.includes(fragment.desc));
      }
     }
     await fits(`${width}/${locale}/${row.slug}/published-options`);await page.evaluate(()=>window.scrollTo(0,0));
     await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-${row.slug}-options.png`),fullPage:true});screens++;reusedAbilityRenders++;continue;
    }
    if(recoveredQuartetOnly){
     assert.equal(originals.length,8);
     assert.equal(await items.count(),8+(locale==='ru'?3:0),'All eight published rules and three recovered song options appear once');
     for(const fragment of originals){
      const expected=locale==='ru'?(fragment===row.fragments[0]?{name:row.russianName,desc:row.russian}:sourceAbilityDefinitions[row.registryKey].abilities[fragment.name+'\0'+fragment.desc]):fragment;
      assert.ok(expected);
      const item=items.filter({has:page.getByText(`${expected.name}.`,{exact:true})});assert.equal(await item.count(),1);
      const text=await item.innerText();
      const normalize=value=>value.replace(/[\s*_-]/g,'').toLocaleLowerCase('ru');
      const body=locale==='ru'?parseRulesBlocks(expected.desc).flatMap(part=>part.kind==='list'?part.items:part.text).join(''):expected.desc;
      assert.ok(normalize(text).includes(normalize(body)),'The complete published description remains visible');
      if(fragment===row.fragments[0]&&locale==='ru'){
       assert.equal(await item.locator('ul > li').count(),3);
       assert.ok(text.includes('Харизмы со Сл 14'));
       assert.ok(text.includes('на 1 минуту'));
       assert.ok(text.includes('получает урон, эффект на нём оканчивается'));
      }
     }
     await fits(`${width}/${locale}/recovered-quartet`);await page.evaluate(()=>window.scrollTo(0,0));
     await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-recovered-quartet.png`),fullPage:true});screens++;reusedAbilityRenders++;continue;
    }
    if(missingPublishedActionsOnly){
     assert.equal(await items.count(),originals.length+(locale==='ru'?sourceRepairRows.length:0));
     const expectedRows=locale==='ru'?
      [...originals.map(fragment=>sourceAbilityDefinitions[row.registryKey].abilities[fragment.name+'\0'+fragment.desc]),...sourceRepairRows.map(repair=>({name:repair.russianName,desc:repair.russian}))]:originals;
     for(const expected of expectedRows){
      assert.ok(expected,'Every canonical sibling has a source-qualified approved translation');
      const item=items.filter({has:page.getByText(`${expected.name}.`,{exact:true})});
      assert.equal(await item.count(),1,'Every full published action or sibling appears once');
      const text=await item.innerText();
      for(const paragraph of expected.desc.split('\n\n'))assert.ok(text.includes(paragraph),'Every full published paragraph is visible');
      if(locale==='ru')assert.doesNotMatch(text.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
     }
     await fits(`${width}/${locale}/missing-published-actions`);
     await page.evaluate(()=>window.scrollTo(0,0));
     await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-missing-action-${repairIndex}.png`),fullPage:true});
     screens++;reusedAbilityRenders++;continue;
    }
    assert.equal(await items.count(),row.mode==='append'?originals.length+(locale==='ru'?1:0):locale==='ru'?1:row.fragments.length);
    if(locale==='ru'){
     const restoredItem=items.nth(row.mode==='append'?1:0);
     const text=await restoredItem.innerText();
     assert.ok(text.includes(row.russianName));
     if(sourceTablesOnly){
      const table=restoredItem.locator('table');assert.equal(await table.count(),1);
      assert.equal(await table.locator('thead th').count(),2);assert.equal(await table.locator('tbody tr').count(),row.variants.length);
      assert.equal(await table.locator('tbody td').count(),row.variants.length*2);
      for(const[index,variant]of row.variants.entries()){
       const cells=table.locator('tbody tr').nth(index).locator('td');
       assert.equal((await cells.nth(0).innerText()).trim(),String(variant.index));
       assert.equal((await cells.nth(1).innerText()).trim(),`${variant.russianTitle}. ${variant.russian}`);
      }
     }else{
      for(const paragraph of row.russian.split('\n\n'))assert.ok(text.includes(paragraph),'Every restored paragraph appears completely');
      assert.equal(await restoredItem.locator('div.space-y-2 > p').count(),row.russian.split('\n\n').length);
     }
     assert.doesNotMatch(text.replace(/\bd\d+\b/g,''),/[A-Za-z]{3,}/);
     if(row.mode==='append')for(const[index,fragment]of originals.entries()){
      const expected=sourceAbilityDefinitions[row.registryKey].abilities[fragment.name+'\0'+fragment.desc];
      const shown=await items.nth(index===0?0:2).innerText();assert.ok(shown.includes(expected.name));assert.ok(shown.includes(expected.desc));
     }
    }else{
     for(const [index,fragment]of originals.entries()){
      const text=await items.nth(index).innerText();assert.ok(text.includes(fragment.name));assert.ok(text.includes(fragment.desc));
     }
    }
    await fits(`${width}/${locale}/source-repair`);
    const beforeCapture={scroll:await page.evaluate(()=>({x:scrollX,y:scrollY})),box:await block.boundingBox()};
    // Fixture changes can retain the scroll position of a longer preceding
    // definition. Capture the full source from its actual top, after finite
    // entry animations settle, and assert that no CSS still clips the header.
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.waitForFunction(()=>scrollY===0);
    await block.evaluate(async node=>{await Promise.all(node.getAnimations({subtree:true}).filter(animation=>animation.effect?.getTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{})))});
    const afterCapture={scroll:await page.evaluate(()=>({x:scrollX,y:scrollY})),box:await block.boundingBox()};
    assert.ok(afterCapture.box.y>=0,'The complete published source header is onscreen');
    sourceRepairCaptures.push({width,locale,light,repairIndex,before:beforeCapture,after:afterCapture});

    await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-source-repair-${repairIndex}.png`),fullPage:true});screens++;reusedAbilityRenders++;
   }
   console.log(`${width}px: ${sourceRepairRows.length} exact source ${sourceTablesOnly?'tables':sourceSidebarsOnly?'sidebars':'repairs'},complete published content,ru/en/fr and both themes`);
   await context.close();continue;
  }
  if(reusedAbilitiesOnly){
   for(const locale of ['ru','en','fr'])for(const light of [false,true])for(const [position,row] of reusedRows.entries()){
    const index=row.sourceIndex;
    await configure({surface:'published-reused',locale,light,reusedIndex:index});
    await page.locator(`[data-published-reused][data-reused-index="${index}"]`).waitFor();
    const block=page.getByTestId('printed-block');await block.waitFor();
    const toggle=block.locator('button[aria-expanded]').first();if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
    const text=await block.locator('li').first().innerText();
    if(row.sourceEngine)assert.ok(text.toLocaleLowerCase(locale).includes(tr(locale,row.sourceEngine==='runs'?'the engine runs it':'yours to run').toLocaleLowerCase(locale)),`${row.slug}: canonical engine/manual badge`);
    const normalize=value=>value.replace(/<br\s*\/?>/gi,'').replace(/[\\*_\s|]/g,'').toLocaleLowerCase('ru');
    const expectedBody=locale==='ru'?parseRulesBlocks(row.russian).flatMap(part=>part.kind==='list'?part.items:part.kind==='table'?part.rows.filter(line=>!/^\s*\|?\s*:?-{2,}/.test(line)):part.text).join(''):row.english;
    assert.ok(normalize(text).includes(normalize(expectedBody)),`${row.slug}/${row.ability}/${locale}: the complete published definition is visible`);
    assert.ok(text.includes(locale==='ru'?row.russianName:row.ability));
    if(locale==='ru'&&row.sourceFormattingRepair){
     const body=block.locator('li').first(),parts=parseRulesBlocks(row.russian),tables=parts.filter(part=>part.kind==='table');
     assert.equal(await body.locator('table').count(),tables.length,`${row.slug}: restored table count`);
     for(const[index,table]of tables.entries()){
      const rendered=body.locator('table').nth(index),cells=line=>line.split('|').slice(1,-1).map(value=>value.trim());
      assert.deepEqual(await rendered.locator('thead th').allTextContents(),cells(table.rows[0]));
      assert.equal(await rendered.locator('tbody tr').count(),table.rows.length-2);
      for(const[j,line]of table.rows.slice(2).entries())assert.deepEqual((await rendered.locator('tbody tr').nth(j).locator('td').allTextContents()).map(value=>value.trim()),cells(line));
      for(const rowNode of await rendered.locator('tbody tr').all())for(const cell of await rowNode.locator('td').all())if(/^\d+(?:[-–/]\d+)?\+?$/.test((await cell.innerText()).trim()))assert.equal(await cell.evaluate(node=>getComputedStyle(node).whiteSpace),'nowrap','Russian table quantities and die ranges stay on one line');
      assert.equal(await rendered.locator('..').getAttribute('aria-label'),'Таблица правил','The published table uses the active Russian locale');
     }
     const items=parts.filter(part=>part.kind==='list').flatMap(part=>part.items);
     assert.equal(await body.locator('ul > li').count(),items.length,`${row.slug}: restored list item count`);
    }
    if(locale==='ru'){
     assert.equal(await block.locator('li').first().locator('br').count(),(row.russian.match(/<br\s*\/?>/gi)??[]).length,`${row.slug}: every published line break renders`);
     let prose=text;
     for(const title of row.preservedPublicationTitles??[]){
      assert.ok(row.english.includes(title)&&row.russian.includes(title),`${row.slug}: an unchanged publication title is present in both complete fields`);
      prose=prose.replaceAll(title,'');
     }
     assert.doesNotMatch(prose.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
     assert.match(await block.getByTestId('printed-source').innerText(),/^Источник:/);
     if(row.field.startsWith('printed.traits['))assert.equal((await block.locator('h4').innerText()).toLocaleLowerCase('ru'),'особенности');
    }
    await fits(`${width}/${locale}/${row.slug}/${row.ability}`);reusedAbilityRenders++;
    if(position===0||position===reusedRows.length-1||row.sourceFormattingRepair||['Claw','Shapechanger','Water Form'].includes(row.ability)){
     await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-reused-${index}.png`),fullPage:Boolean(row.sourceFormattingRepair)});screens++;
    }
   }
   console.log(`${width}px: ${reusedRows.length} exact published ability bindings, complete text, ru/en/fr and both themes`);
   await context.close();continue;
  }
  if(equipmentOnly||additionalEquipmentOnly){
   for(const locale of ['ru','en','fr'])for(const light of [false,true])for(const row of equipmentRows){
    await configure({surface:'published-equipment',locale,light,equipmentSlug:row.slug});
    const body=page.locator('[data-published-equipment]');await body.waitFor();
    const text=await body.innerText();
    if(locale==='ru'){
     const followingHeader={"serpent-staff":"Облик змеи.","staff-of-the-peaks":"Каменный удар.","staff-of-winter-and-ice":"Карающий удар."}[row.slug];
     if(followingHeader)assert.equal(await body.locator('strong').filter({hasText:followingHeader}).count(),1,`${row.slug}: spell footnotes must not consume the next ability heading`);
     const markers=row.russian.match(/(?<=[а-яё])\*(?=\s|[),;])/gi)?.length??0;
     assert.equal(text.match(/(?<=[а-яё])\*(?=\s|[),;])/gi)?.length??0,markers,`${row.slug}: actual spell footnote markers remain visible`);
    }
    if(locale==='ru'){
     const normalize=value=>value.replace(/[\\*_\s|]/g,'').toLocaleLowerCase('ru');
     const rendered=normalize(text);let cursor=0;
     const blocks=parseRulesBlocks(row.russian);
     const separators=blocks.filter(block=>block.kind==='paragraph'&&block.text.trim()==='---');
     assert.equal(await body.locator('hr').count(),separators.length,`${row.slug}: Markdown separators render as rules`);
     const fragments=blocks.filter(block=>!separators.includes(block)).flatMap(block=>block.kind==='list'?block.items:block.kind==='table'?block.rows.filter(line=>!/^\s*\|?\s*:?-{2,}/.test(line)):[block.text]);
     for(const fragment of fragments){
      const expected=normalize(fragment);const start=rendered.indexOf(expected,cursor);
      assert.ok(start>=0,`${row.slug}: every complete Russian paragraph, list item and table row is visible in source order: ${fragment}`);
      cursor=start+expected.length;
     }
    }
    let reviewedText=text;
    for(const title of row.preservedPublicationTitles??[])reviewedText=reviewedText.replaceAll(title,'');
    if(row.preservedMechanicalLiterals){
      assert.equal(row.slug,'zlicks-message-cushion-a5e');
      assert.deepEqual(row.preservedMechanicalLiterals,['laughter','mockery','whisper']);
      for(const literal of row.preservedMechanicalLiterals){
        assert.ok(row.english.includes(literal));
        reviewedText=reviewedText.replaceAll(literal,'');
      }
    }
    if(locale==='ru')assert.doesNotMatch(reviewedText.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/,`${row.slug}: no English prose in the real reader`);
    else assert.match(text,/[A-Za-z]{3,}/,`${row.slug}: unchanged upstream fallback`);
    if(locale==='ru')assert.doesNotMatch(text,/(?<![\p{L}\d_])(?:__[^_\n]+__|\*\*[^*\n]+\*\*)(?![\p{L}\d_])/u,`${row.slug}: Markdown emphasis is rendered, not exposed as delimiters`);
    const expected=parseRulesBlocks(locale==='ru'?row.russian:row.english).filter(block=>block.kind==='table');
    const tables=body.getByRole('table');assert.equal(await tables.count(),expected.length);
    for(let i=0;i<expected.length;i++){
     // Some upstream fields glue their header to the previous paragraph.
     // Their unchanged en/fr fallback has no header separator in position 2;
     // Russian repairs the exact source field, without editing that fallback.
     const rows=expected[i].rows;
     const headerRule=rows.length>1&&rows[1].trim().replace(/^\||\|$/g,'').split('|').every(cell=>/^:?-{2,}:?$/.test(cell.trim()));
     assert.equal(await tables.nth(i).getByRole('row').count(),rows.length-(headerRule?1:0),`${row.slug}: every table row is rendered`);
     // A complete DOM table can still hide its final columns on a phone.
     // Exercise the existing scroll region rather than only counting cells.
     const scroll=await tables.nth(i).evaluate(table=>{
      const region=table.closest('[role="region"]');
      if(!region||region.scrollWidth<=region.clientWidth+1)return {needed:false};
      region.scrollLeft=region.scrollWidth;
      const cell=table.rows[0]?.lastElementChild;
      const edge=region.getBoundingClientRect(),last=cell?.getBoundingClientRect();
      const result={needed:true,moved:region.scrollLeft>0,lastColumnVisible:Boolean(last&&last.right<=edge.right+1&&last.right>edge.left)};
      region.scrollLeft=0;return result;
     });
     if(scroll.needed){assert.ok(scroll.moved,`${row.slug}: wide rules table can scroll`);assert.ok(scroll.lastColumnVisible,`${row.slug}: final column remains reachable`);}
    }
    if(locale==='ru'&&row.slug==='rain-of-chaos'){
     const rendered=await tables.first().getByRole('row').allTextContents();
     assert.deepEqual(rendered.map(value=>value.replace(/\s/g,'')),['d8Видурона','1Кислота','2Холод','3Огонь','4Электричество','5Некротическаяэнергия','6Яд','7Излучение','8Звук']);
    }
    if(locale==='ru'&&row.slug==='philter-of-luck'){
     const rendered=await tables.first().getByRole('row').allTextContents();
     assert.deepEqual(rendered.map(value=>value.replace(/\s/g,'')),['d3Областьпримененияудачи','1Проверкихарактеристик','2Спасброски','3Броскиатаки']);
    }
    assert.doesNotMatch(text,/\{#|\[\^1\]/,'No visible anchors or raw footnotes');
    await fits(`${width}/${locale}/${row.slug}`);
    if(!additionalEquipmentOnly||equipmentLabels.includes(row.slug)||(captureSelected&&(row===equipmentRows[0]||row===equipmentRows.at(-1)||expected.length>0))){
     await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-${row.slug}.png`)});screens++;
    }
   }
   console.log(`${width}px: ${equipmentRows.length} complete published equipment readers, ru/en/fr, both themes, all table rows intact`);
   await context.close();continue;
  }
  if(reactionOnly){
   for(const locale of ['ru','en','fr'])for(const light of [false,true])for(const surface of ['reaction-choices','reaction-spell-hit','reaction-casting','reaction-observer']){
    await configure({surface,locale,light});const card=page.locator('[data-reaction-stop] .check-card');await card.waitFor();
    const text=await card.innerText();if(surface!=='reaction-casting')assert.match(text,/Искра Without Translation/);
    if(locale==='ru'){
     assert.doesNotMatch(text,/\bShield\b|\bCounterspell\b|Uncanny Dodge|Take a reaction|is deciding|\bhit\b/);
     if(surface==='reaction-casting')assert.match(text,/Контрзаклинание/);
     else if(surface==='reaction-choices'||surface==='reaction-spell-hit'){assert.match(text,/Щит[\s\S]*Невероятное уклонение/);if(surface==='reaction-spell-hit'){assert.match(text,/Огненный снаряд/);assert.doesNotMatch(text,/Fire Bolt/);}}
     else assert.match(text,/решает, использовать ли реакцию/);
    }
    if(surface!=='reaction-observer'){
     const group=card.getByRole('group',{name:tr(locale,'Take a reaction, or let it stand'),exact:true});
     const use=group.getByRole('button').nth(0),pass=group.getByRole('button').nth(1);
     if(surface==='reaction-choices'||surface==='reaction-spell-hit'){
      assert.equal(await use.isDisabled(),true);
      const radio=card.getByRole('radio',{name:locale==='ru'?'Невероятное уклонение':'Uncanny Dodge',exact:true});await radio.click();
      assert.equal(await radio.getAttribute('aria-checked'),'true');
     }
     if(locale==='ru'){assert.match(await use.innerText(),/Использовать:/);assert.match(await use.getAttribute('title'),/Потратьте реакцию/);assert.match(await pass.innerText(),/Без реакции/);}
     const taken=page.waitForResponse(response=>response.url().endsWith('/qa13-reaction/watch')&&response.request().method()==='POST');await use.click();await taken;
     assert.deepEqual(reactionPosts.at(-1),surface==='reaction-casting'?{shift:true}:{shift:true,choice:1});
     const passed=page.waitForResponse(response=>response.url().endsWith('/qa13-reaction/watch')&&response.request().method()==='POST');await pass.click();await passed;assert.deepEqual(reactionPosts.at(-1),{pass:true});
    }
    await fits(`${width}/${locale}/${surface}`);await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-${surface}.png`)});screens++;
   }
   console.log(`${width}px: reaction choices, Counterspell and observer; ru/en/fr, both themes, unchanged shift/choice/pass bodies; ${reactionPosts.length} requests`);
   await context.close();continue;
  }
  if(rollOnly){
   for(const locale of ['ru','en','fr'])for(const light of [false,true]){
    await configure({surface:'roll',locale,light});const card=page.locator('[data-roll-detail] .check-card');await card.waitFor();
    const text=await page.locator('[data-roll-detail]').innerText();if(locale==='ru'){assert.doesNotMatch(text,/persuasion|toward/);assert.match(text,/Убеждение · цель: Капитан Ива/);assert.match(text,/Успех!/i);assert.match(text,/Искра Лесная/);}else assert.match(text,/persuasion toward Капитан Ива/);
    await fits(`${width}/${locale}/actual roll result`);await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-roll.png`)});screens++;rollRenders++;
    await stableViews(locale,light);
   }
   await context.close();continue;
  }
  for(const locale of smoke?['ru']:['ru','en','fr'])for(const light of smoke?[true]:[false,true]){
   await configure({surface:'workshop',locale,light});
   const nav=page.locator('[data-tour="homebrew-kinds"]');await nav.waitFor();
   if(locale==='ru')assert.doesNotMatch(await nav.innerText(),/SUBCLASSES|HAZARDS|Subclasses|Hazards/);
   for(const [kind,label] of Object.entries(kinds)){
    await nav.getByRole('radio',{name:new RegExp('^'+tr(locale,label,'homebrew.kind.label'))}).click();
    await page.locator('[data-tour="homebrew-new"]').click();
    let dialog=page.getByRole('dialog').last();await dialog.waitFor();
    const name=`QA ${width} ${locale} ${light?'day':'night'} ${kind}`;
    await dialog.getByLabel(tr(locale,'Name'),{exact:true}).fill(name);
    // The user's own English rule words are an intentional parser fixture.
    const description='Custom author rule: a creature takes 2d8 fire damage.';
    await dialog.getByLabel(tr(locale,'Description'),{exact:true}).fill(description);await dialog.getByLabel(tr(locale,'Name'),{exact:true}).focus();
    if(kind==='spell'){
     if(locale==='ru'){
      assert.equal(await dialog.getByLabel(tr(locale,'Casting time'),{exact:true}).inputValue(),'1 действие');
      assert.doesNotMatch(await dialog.getByLabel(tr(locale,'Duration'),{exact:true}).inputValue(),/Instantaneous/);
      assert.doesNotMatch(await dialog.getByLabel(tr(locale,'Components'),{exact:true}).inputValue(),/[VSM]/);
     }
     const time=dialog.getByLabel(tr(locale,'Casting time'),{exact:true});await time.focus();assert.equal(await time.inputValue(),'1 action');await dialog.getByLabel(tr(locale,'Name'),{exact:true}).focus();
    }
    if(kind==='class'){
     await dialog.getByLabel(tr(locale,'Feature name'),{exact:true}).first().waitFor();
     if(locale==='ru'){assert.equal(await dialog.getByLabel(tr(locale,'Feature name'),{exact:true}).first().inputValue(),'Увеличение характеристик');assert.doesNotMatch(await dialog.getByLabel(tr(locale,'What it does'),{exact:true}).first().inputValue(),/Raise one/);}
    }
    if(kind==='hazard'&&locale==='ru')assert.doesNotMatch(await dialog.innerText(),/DC 13 DEX|2d10 piercing|Spotted with/);
    const before=posts.length;
    const saved=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/homebrew');await dialog.locator('[data-tour="homebrew-save"]').click();await saved;
    await page.waitForFunction(label=>[...document.querySelectorAll('[role="dialog"] [data-tour="homebrew-save"]')].some(b=>b.textContent.trim()===label&&!b.disabled),tr(locale,'Save','workshop.party.save'));
    assert.equal(posts.length,before+1);const sent=posts.at(-1);assert.equal(sent.data.desc,description);assert.equal(sent.name,name);
    if(locale==='ru'){const summary=page.getByText(name,{exact:true}).first().locator('..').locator(':scope > span').nth(1);assert.doesNotMatch(await summary.innerText(),/[A-Za-z]{3,}/);}
    if(kind==='spell'){assert.equal(sent.data.casting_time,'1 action');assert.equal(sent.data.range,'60 feet');assert.equal(sent.data.duration,'Instantaneous');assert.equal(sent.data.components,'V, S');}
    if(kind==='class')for(const [level,features] of Object.entries(sent.data.levels)){assert.ok([4,8,12,16,19].includes(Number(level)));assert.equal(features[0].n,'Ability Score Improvement');assert.match(features[0].d,/^Raise one ability score/);}
    saves++;
    await fits(`${width}/${locale}/${kind}`);
    await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-${kind}.png`)});screens++;
    await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
    await page.getByText(name,{exact:true}).click();dialog=page.getByRole('dialog').last();await dialog.waitFor();
    assert.equal(await dialog.getByLabel(tr(locale,'Description'),{exact:true}).inputValue(),description);reopens++;
    if(locale==='ru'&&kind==='spell'){
     for(const other of ['en','fr','ru']){await configure({surface:'workshop',locale:other,light});const reopened=page.getByRole('dialog').last();await reopened.getByLabel(tr(other,'Description'),{exact:true}).waitFor();assert.equal(await reopened.getByLabel(tr(other,'Description'),{exact:true}).inputValue(),description);languageChecks++;}
    }
    await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
   }
   for(const [surface,records] of [['classes',classes],['subclasses',subclasses]])for(const klass of smoke?records.filter(c=>c.slug===(surface==='classes'?'cleric':'life-domain')):records){
    await configure({surface,locale,light,classId:klass.slug});await page.waitForFunction(id=>document.querySelector(`main[data-class="${id}"]`),klass.slug);
    const prose=page.locator('[data-class-rules]');const text=await prose.innerText();
    if(locale==='ru'){assert.doesNotMatch(text,/The Cleric table|Divinity twice|Destroy Undead|Destroys Undead|or lower|Your game statistics|Difficult terrain doesn.t slow/);assert.doesNotMatch(text,/\{#[^}]+\}/);if(klass.slug==='cleric'){assert.match(text,/4 или ниже/);const row=prose.locator('table tr').filter({hasText:'17-й'}).filter({hasText:'4 или ниже'});assert.equal(await row.count(),1);}}
    if(surface==='classes')assert.ok(await prose.locator('table').count());if(locale==='ru')assert.doesNotMatch(text,/[A-Za-z]{3,}/);await fits(`${klass.slug}/${width}/${locale}`);classRenders++;
   }
   await configure({surface:'gear',locale,light});await page.locator('[data-gear-info] button').click();const info=page.getByRole('dialog').last();await info.waitFor();await info.getByText(locale==='ru'?'14 + ЛОВ (не больше 2)':'14 + Dex (max 2)',{exact:true}).waitFor();
   if(locale==='ru'){const text=await info.innerText();assert.doesNotMatch(text,/Medium armor|WEIGHT|45 LB|DEX|Add your Dexterity|No minimum|Disadvantage on Dexterity/i);assert.match(text,/45 фунт/);assert.doesNotMatch(await page.locator('tfoot').innerText(),/\bgp\b/);assert.doesNotMatch(await page.locator('[data-spell-desk]').innerText(),/cleric|WIS|1st|Cleric level/i);}
   await fits(`${width}/${locale}/gear`);await page.screenshot({path:path.join(folder,`${width}-${locale}-${light?'day':'night'}-armor.png`)});screens++;await page.keyboard.press('Escape');
   await configure({surface:'roll',locale,light});if(locale==='ru'){const text=await page.locator('[data-roll-detail]').innerText();assert.doesNotMatch(text,/persuasion|toward/);assert.match(text,/Капитан Ива/);}
   await stableViews(locale,light);
   console.log(`${width}px/${locale}/${light?'day':'night'}: 8 saves/reopens, ${smoke?1:12} class readers, armor, currencies, spell desk, roll`);
  }
  // Every new catalog label through the real search; no mocked Russian labels.
  if(width===(smoke?320:1440)){
   await configure({surface:'workshop',locale:'ru',light:true});
   // Borrowing a published rule displays Russian and stores the original
   // parser text, including after a real save and reopen.
   await page.locator('[data-tour="homebrew-kinds"]').getByRole('radio',{name:/^Виды/}).click();await page.locator('[data-tour="homebrew-new"]').click();
   let speciesDialog=page.getByRole('dialog').last();
   const borrowed=traits.find(t=>t.name==='Dwarven Stoutness');assert.ok(borrowed);
   await speciesDialog.getByRole('textbox',{name:tr('ru','Search the published species traits')}).fill(borrowed.name);
   const traitList=speciesDialog.locator('[data-species-trait-picker]');await traitList.getByRole('button',{name:new RegExp('^'+borrowed.label)}).first().click();
   const traitText=speciesDialog.getByLabel(tr('ru','Traits'),{exact:true});await speciesDialog.getByLabel(tr('ru','Name'),{exact:true}).fill('Проверка опубликованной особенности');
   assert.doesNotMatch(await traitText.inputValue(),/Dwarven Stoutness|hit point/);await traitText.focus();assert.match(await traitText.inputValue(),/Dwarven Stoutness/);await speciesDialog.getByLabel(tr('ru','Name'),{exact:true}).focus();
   const traitSaved=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/homebrew');await speciesDialog.locator('[data-tour="homebrew-save"]').click();await traitSaved;saves++;
   await page.waitForFunction(label=>[...document.querySelectorAll('[role="dialog"] [data-tour="homebrew-save"]')].some(b=>b.textContent.trim()===label&&!b.disabled),tr('ru','Save','workshop.party.save'));
   assert.match(posts.at(-1).data.traits,/Dwarven Stoutness/);assert.match(posts.at(-1).data.traits,/hit point/);
   await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});await page.getByRole('button').filter({has:page.getByText('Проверка опубликованной особенности',{exact:true})}).click();speciesDialog=page.getByRole('dialog').last();await speciesDialog.waitFor();assert.doesNotMatch(await speciesDialog.getByLabel(tr('ru','Traits'),{exact:true}).inputValue(),/Dwarven Stoutness|hit point/);reopens++;await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
   for(const [kind,category] of [['feat','feats'],['background','backgrounds'],['race','species'],['archetype','subclasses']]){
    await page.locator('[data-tour="homebrew-kinds"]').getByRole('radio',{name:new RegExp('^'+tr('ru',kinds[kind],'homebrew.kind.label'))}).click();await page.locator('[data-tour="homebrew-new"]').click();
    const dialog=page.getByRole('dialog').last();await dialog.waitFor();const search=dialog.getByRole('textbox',{name:tr('ru','Search the content pack to start from')});
    for(const row of reviews.filter(r=>r.category===category).slice(0,smoke?1:undefined)){
     if(kind==='archetype'){await dialog.getByRole('button',{name:tr('ru','Class to browse'),exact:true}).click();await page.getByRole('menuitemradio').filter({hasText:read('src/lib/content/names-ru.json').classes[row.classId]}).click();}
     await search.fill(row.name);await dialog.getByText(row.ru,{exact:true}).first().waitFor();catalogChecks++;
    }
    await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});
   }
  }
  await context.close();
 }
 assert.deepEqual(errors,[],'No browser console/runtime errors');assert.deepEqual(apiErrors,[],'Actual normalizers accept synthetic saves');
 if(sourceRepairsOnly)fs.writeFileSync(path.join(folder,'source-repair-captures.json'),JSON.stringify(sourceRepairCaptures,null,2));
 fs.writeFileSync(path.join(folder,'results.json'),JSON.stringify({saves,reopens,screens,classRenders,catalogChecks,languageChecks,rollRenders,reusedAbilityRenders,settledThemeChecks,rulesTableInterfaceRenders,consoleErrors:errors,apiErrors},null,2));
 console.log(JSON.stringify({saves,reopens,screens,classRenders,catalogChecks,languageChecks,rollRenders,reusedAbilityRenders,settledThemeChecks,rulesTableInterfaceRenders,consoleErrors:errors.length,apiErrors:apiErrors.length,folder}));
}catch(e){console.error(errors,apiErrors);if(page&&!page.isClosed()){await page.screenshot({path:path.join(folder,'failure.png')});console.error((await page.locator('body').innerText()).slice(-9000));console.error(await page.locator('textarea').evaluateAll(nodes=>nodes.map(n=>({html:n.outerHTML,label:n.closest('label')?.outerHTML,dialog:n.closest('[role=dialog]')?.getAttribute('id')}))));}throw e;}finally{await browser.close();await server.stop();}
