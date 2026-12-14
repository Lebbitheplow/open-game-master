import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { assertPrintedSourceRepair } from "./lib/localization-source-fragments.mjs";
import { assertRecoveredQuartet } from "./lib/localization-quartet-recovery.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const { printedBlockOf, normalizePrintedBlock } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.45.0/printed-source-repairs-review.json");
const repairs = read("src/lib/i18n/printed-source-repairs-ru.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
assert.equal(review.entries.length, 10);
const tableJoins = read('docs/localization/upgrades/v0.45.1/cave-troll-source-table-review.json').entries;
tableJoins.push(...read('docs/localization/upgrades/v0.45.1/additional-troll-source-tables-review.json').entries);
const publishedOptionJoins = read('docs/localization/upgrades/v0.44.1/published-option-joins-review.json').entries;
const { assertPublishedOptionJoin } = await import('./lib/localization-published-option-joins.mjs');
assert.equal(publishedOptionJoins.length, 2);
for (const row of publishedOptionJoins) assertPublishedOptionJoin(row, repairs.find(repair => repair.id === row.id));
const recoveredQuartet = read('docs/localization/upgrades/v0.44.1/recovered-published-quartet-review.json').entries;
assert.equal(recoveredQuartet.length, 1);
for (const row of recoveredQuartet) assertRecoveredQuartet(row, repairs.find(repair => repair.id === row.id));
const bloodHagReview = read('docs/localization/upgrades/v0.44.1/blood-hag-options-review.json');
const { assertBloodHagOptions } = await import('./lib/localization-blood-hag-options.mjs');
assertBloodHagOptions(bloodHagReview, repairs.find(repair => repair.id === bloodHagReview.entries[0].id));
const broodmotherReview = read('docs/localization/upgrades/v0.44.1/broodmother-published-recovery-review.json');
const { assertBroodmotherRecovery } = await import('./lib/localization-broodmother-recovery.mjs');
assertBroodmotherRecovery(broodmotherReview.entries[0],repairs.find(repair=>repair.id===broodmotherReview.entries[0].id));
const cambiumReview = read('docs/localization/upgrades/v0.44.1/cambium-humors-recovery-review.json');
const { assertCambiumHumors } = await import('./lib/localization-cambium-humors.mjs');
assertCambiumHumors(cambiumReview,repairs);
const leadershipReview = read("docs/localization/upgrades/v0.44.1/leadership-source-integrity-review.json");
const { assertLeadershipIntegrity } = await import("./lib/localization-leadership-integrity.mjs");
assertLeadershipIntegrity(leadershipReview,repairs);
const cityWatchOrdersReview = read("docs/localization/upgrades/v0.44.1/city-watch-orders-recovery-review.json");
const { assertCityWatchOrders } = await import("./lib/localization-city-watch-orders.mjs");
assertCityWatchOrders(cityWatchOrdersReview,repairs);
const wallZombieReview=read("docs/localization/upgrades/v0.44.1/wall-ice-zombie-integrity-review.json");
const {assertWallZombieIntegrity}=await import("./lib/localization-wall-zombie-integrity.mjs");
for(const row of wallZombieReview.entries)assertWallZombieIntegrity(row,repairs.find(repair=>repair.id===row.id));
const conscriptionReview=read("docs/localization/upgrades/v0.44.1/darakhul-conscription-integrity-review.json");
const {assertConscriptionIntegrity}=await import("./lib/localization-conscription-integrity.mjs");
assertConscriptionIntegrity(conscriptionReview.entries[0],repairs.find(repair=>repair.id===conscriptionReview.entries[0].id));
const myconidSporesReview=read("docs/localization/upgrades/v0.44.1/myconid-spores-integrity-review.json");
const {assertMyconidSporesIntegrity}=await import("./lib/localization-myconid-spores-integrity.mjs");
assertMyconidSporesIntegrity(myconidSporesReview.entries[0],repairs.find(repair=>repair.id===myconidSporesReview.entries[0].id));
const djinniWhirlwindReview=read("docs/localization/upgrades/v0.44.1/djinni-whirlwind-integrity-review.json");
const {assertDjinniWhirlwindIntegrity}=await import("./lib/localization-djinni-whirlwind-integrity.mjs");
for(const row of djinniWhirlwindReview.entries)assertDjinniWhirlwindIntegrity(row,repairs.find(repair=>repair.id===row.id));
const ringmageIntegrityReview=read("docs/localization/upgrades/v0.44.1/ringmage-source-integrity-review.json");
const {assertRingmageIntegrity}=await import("./lib/localization-ringmage-integrity.mjs");
assertRingmageIntegrity(ringmageIntegrityReview,repairs);
const einherjarIntegrityReview=read("docs/localization/upgrades/v0.44.1/einherjar-blessing-integrity-review.json");
const {assertEinherjarBlessingIntegrity}=await import("./lib/localization-einherjar-blessing-integrity.mjs");
assertEinherjarBlessingIntegrity(einherjarIntegrityReview,repairs);
const firetamerBoundaryReview=read("docs/localization/upgrades/v0.44.1/firetamer-boundary-integrity-review.json");
const {assertFiretamerBoundaryIntegrity}=await import("./lib/localization-firetamer-boundary-integrity.mjs");
assertFiretamerBoundaryIntegrity(firetamerBoundaryReview,repairs,registry);
const lordZombieBoundaryReview=read("docs/localization/upgrades/v0.44.1/lord-zombie-boundary-integrity-review.json");
const {assertLordZombieBoundaryIntegrity}=await import("./lib/localization-lord-zombie-boundary-integrity.mjs");
assertLordZombieBoundaryIntegrity(lordZombieBoundaryReview,repairs,registry);
const greaterSphinxRuleReview=read("docs/localization/upgrades/v0.44.1/greater-sphinx-rule-integrity-review.json");
const {assertGreaterSphinxRuleIntegrity}=await import("./lib/localization-greater-sphinx-rule-integrity.mjs");
assertGreaterSphinxRuleIntegrity(greaterSphinxRuleReview,repairs,registry);
const gugSwallowIntegrityReview=read("docs/localization/upgrades/v0.44.1/gug-swallow-integrity-review.json");
const {assertGugSwallowIntegrity}=await import("./lib/localization-gug-swallow-integrity.mjs");
assertGugSwallowIntegrity(gugSwallowIntegrityReview,repairs,registry);
const savantSoulReview=read("docs/localization/upgrades/v0.44.1/savant-soul-integrity-review.json");
const {assertSavantSoulIntegrity}=await import("./lib/localization-savant-soul-integrity.mjs");
assertSavantSoulIntegrity(savantSoulReview,repairs);
const fateEaterTablesReview=read("docs/localization/upgrades/v0.44.1/fate-eater-table-integrity-review.json");
const {assertFateEaterTableIntegrity}=await import("./lib/localization-fate-eater-table-integrity.mjs");
assertFateEaterTableIntegrity(fateEaterTablesReview,repairs);
const solarCommandReview=read("docs/localization/upgrades/v0.44.1/solar-command-integrity-review.json");
const {assertSolarCommandIntegrity}=await import("./lib/localization-solar-command-integrity.mjs");
assertSolarCommandIntegrity(solarCommandReview,repairs);
const faerieEyeReview=read("docs/localization/upgrades/v0.44.1/faerie-eye-options-integrity-review.json");
for(const row of faerieEyeReview.entries)assertPublishedOptionJoin(row,repairs.find(repair=>repair.id===row.id));
// Every later restoration keeps its own pinned source, full-text hashes and
// negative guards. The inventory still rejects an unreviewed extra repair.
const laterSourceRepairs = [];
const laterSourceChecks = [
  ['body-thief-integrity', 'assertBodyThiefIntegrity'],
  ['hraesvelgr-swallow-integrity', 'assertHraesvelgrSwallowIntegrity'],
  ['hundun-babble-integrity', 'assertHundunBabbleIntegrity'],
  ['iaaffrat-inhabit-integrity', 'assertIaaffratInhabitIntegrity'],
  ['ijiraq-boundary-integrity', 'assertIjiraqBoundaryIntegrity'],
  ['kitsune-boundary-integrity', 'assertKitsuneBoundaryIntegrity'],
  ['library-familiar-integrity', 'assertLibraryFamiliarIntegrity'],
  ['mastiff-pagination-integrity', 'assertMastiffPaginationIntegrity'],
  ['morko-curse-integrity', 'assertMorkoCurseIntegrity'],
  ['night-hag-sorrow-integrity', 'assertNightHagSorrowIntegrity'],
  ['ostinato-symbiosis-integrity', 'assertOstinatoSymbiosisIntegrity'],
  ['phoenixborn-multiattack-integrity', 'assertPhoenixbornMultiattackIntegrity'],
  ['pixie-choices-integrity', 'assertPixieChoicesIntegrity'],
  ['qorgeth-bite-integrity', 'assertQorgethBiteIntegrity'],
  ['sap-possession-integrity', 'assertSapPossessionIntegrity'],
  ['a5e-worm-regurgitation-integrity', 'assertA5eWormRegurgitationIntegrity'],
  ['sathaq-swallow-integrity', 'assertSathaqSwallowIntegrity'],
  ['selang-piping-integrity', 'assertSelangPipingIntegrity'],
  ['fenris-swallow-integrity', 'assertFenrisSwallowIntegrity'],
  ['spark-inhabit-integrity', 'assertSparkInhabitIntegrity'],
  ['sphinx-choices-integrity', 'assertSphinxChoicesIntegrity'],
  ['stryx-familiar-integrity', 'assertStryxFamiliarIntegrity'],
  ['witchlight-familiar-integrity', 'assertWitchlightFamiliarIntegrity'],
  ['young-void-gravity-integrity', 'assertYoungVoidGravityIntegrity'],
  ['titanic-integrity', 'assertTitanicIntegrity'],
  ['trapsmith-choices-integrity', 'assertTrapsmithChoicesIntegrity'],
  ['troglodyte-disease-integrity', 'assertTroglodyteDiseaseIntegrity'],
  ['zimwi-swallow-integrity', 'assertZimwiSwallowIntegrity'],
  ['misplaced-creature-lore-integrity', 'assertMisplacedCreatureLoreIntegrity'],
  ['dokkaebi-bangmangi-integrity', 'assertDokkaebiBangmangiIntegrity'],
  ['a5e-source-boundaries-integrity', 'assertA5eSourceBoundariesIntegrity'],
  ['water-leaper-swallow-integrity', 'assertWaterLeaperSwallowIntegrity'],
  ['vila-choices-integrity', 'assertVilaChoicesIntegrity'],
  ['vellso-disease-integrity', 'assertVellsoDiseaseIntegrity'],
];
for (const [stem, check] of laterSourceChecks) {
  const sourceReview = read(`docs/localization/upgrades/v0.44.1/${stem}-review.json`);
  const validator = (await import(`./lib/localization-${stem}.mjs`))[check];
  assert.equal(typeof validator, 'function');
  validator(sourceReview, repairs, registry);
  laterSourceRepairs.push(...sourceReview.repairs.filter(row => row.mode !== 'append'));
}
assert.deepEqual(repairs.filter(row => row.mode !== 'append').map(row => row.id).sort(), [...review.entries, ...tableJoins, ...recoveredQuartet, ...publishedOptionJoins, bloodHagReview.entries[0],broodmotherReview.entries[0],...cambiumReview.repairs,...leadershipReview.repairs,...cityWatchOrdersReview.repairs,...wallZombieReview.entries,...conscriptionReview.entries,...myconidSporesReview.entries,...djinniWhirlwindReview.entries,...ringmageIntegrityReview.repairs.filter(row=>row.mode!=='append'),...einherjarIntegrityReview.repairs,...faerieEyeReview.entries,...solarCommandReview.entries,...fateEaterTablesReview.repairs,...savantSoulReview.repairs,...firetamerBoundaryReview.repairs,...lordZombieBoundaryReview.repairs,...greaterSphinxRuleReview.repairs,...gugSwallowIntegrityReview.repairs,...laterSourceRepairs].map(row => row.id).sort());
let negatives = 0;
for (const row of review.entries) {
  const repair = repairs.find(item => item.id === row.id);
  assertPrintedSourceRepair(row, repair);
  const paragraphCount=row.reconstruction==='shadow-giant-split-plane-paragraphs'?3:row.reconstruction==='medusa-split-gaze-paragraphs'?2:row.reconstruction==='same-publication-missing-spell-list'?(row.slug==='khalkos-a5e'?2:3):1;
  assert.deepEqual(parseRulesBlocks(row.english).map(item=>item.kind),Array(paragraphCount).fill('paragraph'));
  assert.deepEqual(parseRulesBlocks(row.russian).map(item=>item.kind),Array(paragraphCount).fill('paragraph'));
  if(row.reconstruction==='shadow-giant-split-plane-paragraphs'){
    const oldPlane=row.fragments[2];
    assert.ok(registry[row.registryKey].abilities[`${oldPlane.name}\0${oldPlane.desc}`],'Independent historical fragment retained');
  }
  const fragments=row.fragments.map(({savedName,...fragment})=>{assert.equal(savedName,repair.fragments.find(item=>item.name===fragment.name).savedName);return fragment});
  const sentinel = { name: "My authored rule", desc: "My authored text", engine: "text" };
  const block = { source: { name: row.name, document: row.sourceTitle }, traits: [sentinel, ...structuredClone(fragments), sentinel], actions: [], reactions: [], legendary: [] };
  const snapshot = JSON.stringify(block);
  const shown = printedBlockDisplay(block, "ru");
  assert.equal(shown.traits.length, 3);
  assert.strictEqual(shown.traits[0], sentinel);
  assert.deepEqual(shown.traits[1], { name: row.russianName, desc: row.russian, engine: row.fragments[0].engine });
  assert.strictEqual(shown.traits[2], sentinel);
  for (const locale of ["en", "fr", "es", "de", "zh"]) assert.strictEqual(printedBlockDisplay(block, locale), block);
  assert.equal(JSON.stringify(block), snapshot);
  const unchanged = candidate => {
    const before = JSON.stringify(candidate);
    assert.ok(!printedBlockDisplay(candidate, "ru").traits.some(item => item.name === row.russianName && item.desc === row.russian), "Edited or ambiguous authored text must not be joined");
    assert.equal(JSON.stringify(candidate), before);
    negatives++;
  };
  for (let index = 0; index < row.fragments.length; index++) for (const field of ["name", "desc", "engine"]) {
    const candidate = structuredClone(block);
    candidate.traits[index + 1][field] = field === "engine" ? (candidate.traits[index+1].engine==="text"?"runs":"text") : `${candidate.traits[index + 1][field]} My edit.`;
    unchanged(candidate);
  }
  unchanged({ ...block, source: undefined });
  unchanged({ ...block, source: { name: "My giant", document: row.sourceTitle } });
  unchanged({ ...block, source: { name: row.name, document: "My book" } });
  unchanged({ ...block, traits: [...fragments, ...fragments] });
  if(fragments.length>1)unchanged({ ...block, traits: [fragments[1], fragments[0], ...fragments.slice(2)] });
  for (let index = 0; index < row.fragments.length; index++) unchanged({ ...block, traits: fragments.filter((_, position) => position !== index) });
  for (const field of ["english", "russian", "sourceSha256", "russianSha256"]) assert.throws(() => assertPrintedSourceRepair({ ...row, [field]: `${row[field]}x` }, repair));
  if(row.reconstruction==='shadow-giant-split-plane-paragraphs'){
    assert.match(row.russian,/В конце каждого своего хода.*d20.*11.*План Теней/);
    assert.match(row.russian,/В начале своего следующего хода.*свободное пространство.*видит.*40 футов.*ближайшем свободном/);
    assert.match(row.russian,/120 футов.*не может воздействовать.*сам не подвержен/);
  }else if(row.reconstruction==='medusa-split-gaze-paragraphs'){
    assert.match(row.russian,/60 футов.*закрыть глаза.*не застигнуто врасплох.*не является недееспособным/);
    assert.match(row.russian,/видит своё отражение.*не закрывает глаза.*собственному взгляду/);
    assert.match(row.russian,/Телосложения со Сл 14.*натуральной 1.*мгновенно окаменевает.*ином провале.*опутанным/s);
    assert.match(row.russian,/повторяет спасбросок в конце своего хода.*при успехе.*окаменевая при провале.*Высшим восстановлением/s);
    assert.doesNotMatch(row.russian,/провален на 5|30 футов/);
    // Neither another publication nor a usable engine action may inherit
    // this repair from a similarly named gaze.
    for (const fragment of fragments) assert.equal(fragment.engine,'text');
    const changedWitness=structuredClone(row);changedWitness.sourceWitness.identity.hit_points++;
    assert.throws(()=>assertPrintedSourceRepair(changedWitness,repair));
    const changedHeading=structuredClone(row);changedHeading.rawFragments[1].name+=' altered';
    assert.throws(()=>assertPrintedSourceRepair(changedHeading,repair));
  }else if(row.slug==='flesh-guardian-a5e'){
    assert.match(row.russian,/видит и слышит.*создателя.*действием.*проверку Убеждения со Сл 15.*При успехе.*не находится в ярости/);
  }else if(row.slug==='dead-mans-fingers-a5e'){
    assert.match(row.russian,/Эфирном плане.*погибают.*Материальный план.*твёрдым предметом или существом.*ближайшее свободное.*10 \(3d6\) урона силовым полем/);
  }else if(row.slug==='sluagh-swarm')assert.match(row.russian,/опасности 1\/8 \(25 опыта\), 2 хита.*3 \(1d6\) урона холодом/);
  else if(row.slug==='devil-rimepacted')assert.match(row.russian,/только в немагическом снегу и льду/);
  else if(row.reconstruction==='same-publication-missing-spell-list'){
    assert.equal(row.fragments[0].engine,'text');assert.equal(row.russianName,'Псионическое колдовство');
    const {contentName}=await import('../src/lib/content/names.ts');
    const spells=row.slug==='khalkos-a5e'?['Alter Self','Plane Shift','Telekinesis','Teleportation Circle']:['Mage Armor','Mage Hand','Minor Illusion','Gust of Wind','Invisibility'];
    for(const spell of spells)assert.ok(row.russian.includes(contentName('spells',spell,'ru')),'Shared approved spell name '+spell);
    if(row.slug==='khalkos-a5e')assert.match(row.russian,/Интеллект.*16.*без компонентов.*1\/день каждое:.*Уход в иной мир \(только на себя\)/s);
    else assert.match(row.russian,/Интеллект.*12.*без компонентов.*Неограниченно:.*Малая иллюзия \(только звуки\).*3\/день каждое: Порыв ветра, Невидимость/s);
  }
  else if(row.ability==='Amorphous')assert.match(row.russian,/1 дюйм, не протискиваясь/);
  else {assert.equal(row.ability,'Damage Transfer');assert.match(row.russian,/удерживает.*в захвате.*половину.*другая половина.*поровну между всеми/);assert.doesNotMatch(row.russian,/округлением|одному.*существу/)}

  for(const [index,fragment]of row.fragments.entries())if(fragment.savedName){
    const saved=structuredClone(block);saved.traits[index+1].name=fragment.savedName;const before=JSON.stringify(saved);
    assert.equal(printedBlockDisplay(saved,'ru').traits[1].desc,row.russian);assert.equal(JSON.stringify(saved),before);
  }

}
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(createHash("sha256").update(fs.readFileSync(fixture)).digest("hex"), review.publicPackSha256);
  const { getEntryDetail } = await import("../src/lib/content/index.ts");
  for (const row of review.entries) {
    const entry = getEntryDetail("monsters", row.slug), before = JSON.stringify(entry);
    assert.equal(entry.name, row.name);
    assert.equal(entry.document, row.sourceTitle);
    if(row.reconstruction==='same-publication-missing-spell-list')assert.deepEqual(entry.data.spell_list,[],'Published list restoration never enables a new engine spell');
    if(row.sourceWitness)for(const [field,value]of Object.entries(row.sourceWitness.identity))assert.equal(entry.data[field],value,`${row.slug}:same-publication stat identity ${field}`);
    const index=Number(/^printed\.traits\[(\d+)/.exec(row.field)[1]);
    assert.deepEqual(entry.data.special_abilities.slice(index,index+row.fragments.length),row.rawFragments);
    const block = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.deepEqual(block.traits.slice(index,index+row.fragments.length),row.fragments.map(({name,desc,engine})=>({name,desc,engine})));
    block.source = { name: entry.name, document: entry.document };
    assert.deepEqual(printedBlockDisplay(block, "ru").traits[index], { name: row.russianName, desc: row.russian, engine: row.fragments[0].engine });
    assert.equal(printedBlockDisplay(normalizePrintedBlock(block),"ru").traits[index].desc,row.russian,"The existing saved-block normalizer stays compatible");
    assert.equal(JSON.stringify(entry), before);
  }
}
assert.equal(negatives, 94);
console.log(JSON.stringify({ completeSourceRepairs: 10, exactFragments: 13, restoredParagraphs: 16, protectedAuthoredCases: negatives, canonicalAndSavedDataUnchanged: true, foreignLocalesUnchanged: 5 }));
