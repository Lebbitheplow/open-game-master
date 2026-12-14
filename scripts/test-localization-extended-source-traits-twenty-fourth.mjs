import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
import { assertPublishedSourceFormatting } from "./lib/localization-source-formatting.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 25);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 24);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 22);
assert.equal(new Set(review.entries.map(row => row.document)).size, 7);
const fixture = process.env.OGM_UPGRADE_PUBLIC_FIXTURE;
if (fixture) {
  assert.equal(fs.realpathSync(process.env.CONTENT_DB_PATH), fs.realpathSync(fixture));
  assert.equal(hash(fs.readFileSync(fixture)), review.publicPackSha256);
}
const getEntryDetail = fixture ? (await import("../src/lib/content/index.ts")).getEntryDetail : null;
const bySlug = new Map();
let liveFields = 0;
for (const row of review.entries) {
  assert.equal(hash(row.english), row.sourceSha256);
  assert.equal(hash(row.russian), row.russianSha256);
  assert.equal(hash(row.russianName), row.russianNameSha256);
  assert.deepEqual(ruleQuantities(row.russian), ruleQuantities(row.english));
  assertPublishedSourceFormatting(row);
  assert.deepEqual(ruleQuantities(row.russianName), ruleQuantities(row.ability));
  assert.doesNotMatch(row.russian.replace(/\b\d*d\d+\b/gi, ""), /[A-Za-z]{3,}/);
  const record = registry[row.registryKey];
  assert.ok(record, `${row.slug}: exact source owner has a reviewed translation`);
  assert.equal(record.sourceName, row.name);
  assert.equal(record.sourceDocument, row.sourceTitle);
  assert.deepEqual(record.abilities[`${row.ability}\0${row.english}`], { name: row.russianName, desc: row.russian });
  const field = /^printed\.(\w+)\[(\d+)\]$/.exec(row.field);
  assert.ok(field);
  const block = { source: { name: row.name, document: row.sourceTitle, rulebook: "aboleth" }, traits: [], actions: [], bonus: [], reactions: [], legendary: [] };
  const original = { name: row.ability, desc: row.english, engine: { kind: "unchanged", id: "canonical-action", counter: 3 } };
  block[field[1]].push(original);
  const frozen = JSON.stringify(block);
  const result = printedBlockDisplay(block, "ru")[field[1]][0];
  assert.equal(result.name, row.russianName);
  assert.equal(result.desc, row.russian);
  assert.strictEqual(result.engine, original.engine);
  assert.equal(JSON.stringify(block), frozen);
  for (const locale of ["en", "fr", "es", "de", "zh"]) assert.strictEqual(printedBlockDisplay(block, locale), block);
  const authored = { ...block, [field[1]]: [{ ...original, desc: `${row.english} My own rule.` }] };
  assert.equal(printedBlockDisplay(authored, "ru")[field[1]][0].desc, authored[field[1]][0].desc);
  const renamed = { ...block, [field[1]]: [{ ...original, name: "My custom ability" }] };
  assert.equal(printedBlockDisplay(renamed, "ru")[field[1]][0].name, "My custom ability");
  if (getEntryDetail) {
    const entry = getEntryDetail("monsters", row.slug);
    const before = JSON.stringify(entry);
    if(row.sourceFormattingRepair){const raw=entry.data.special_abilities.find(value=>value.name===row.ability);assert.equal(raw.desc,row.sourceFormattingRepair.rawEnglish);assert.equal(hash(raw.desc),row.sourceFormattingRepair.rawSha256);}
    assert.equal(entry.documentSlug, row.document);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.equal(actual[field[1]][Number(field[2])].name, row.ability);
    assert.equal(actual[field[1]][Number(field[2])].desc, row.english);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]].filter(item => item.name === row.russianName && item.desc === row.russian).length, 1, "Every reviewed complete source field appears once");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected = index => review.entries.find(row=>row.sourceIndex===index);
const holds = (index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`)};
holds(467,'от 5 до 20 футов','равное выбранному радиусу','бонусным действием','хотя бы одна другая миксина','5 футов','не является недееспособной');assert.doesNotMatch(selected(467).russian,/союзн/);
holds(468,'Бонусным действием','90 футов','5 футов','30-футовым конусом','Каждое существо','Болотная поступь','пока остаётся на освещённом пути','не требует действия');
holds(469,'грязи, камыша','дополнительного перемещения','немагические опасности','зыбучий песок','немагические растения','не получая от них урона');
holds(470,'5 или более лемуров','только одну цель','весь урон, но игнорирует другие эффекты','Среднего или меньшего','одного Среднего','не протискиваясь');
holds(471,'погибший на родном плане','Преисподней','новом теле','1d10 дней','все свои хиты','1 мили','Только окропление','святой водой');assert.doesNotMatch(selected(471).russian,/24 часа|излучением/);
holds(472,'60 футов за раунд','не получает урона от падения','1 фут снижения','до 5 футов','не может набирать высоту');
const greyfur=read('docs/localization/upgrades/v0.44.1/extended-source-traits-twentieth-review.json').entries.find(row=>row.sourceIndex===369);assert.equal(selected(472).english,greyfur.english);assert.equal(selected(472).russian,greyfur.russian);
holds(473,'невидимой бесформенной магической силой','значение Силы равно значению Силы автоматона','15 футов','Маленькому гуманоиду с двумя руками','не может совершать атаки','оружием либо щитом');
holds(474,'100 фунтов','Маленького или меньшего','только книги, свитки, пергамент','бумагу или дерево','Пока автоматон жив, только он','ближайшее к нему свободное');assert.doesNotMatch(selected(474).russian,/только немагическ/);
holds(475,'двух заклинаниях','третье заклинание','самом раннем заклинании','из-за полученного урона','только на самом раннем');
holds(476,'10 минут','согласного','предельного срока жизни','только оговорённое время','отдал флакон добровольно','всю оставшуюся жизнь','только Исполнением желаний');assert.doesNotMatch(selected(476).russian,/максимум хитов/);
holds(477,'начинает свой ход','5 футов','100 футов','Яркий свет становится тусклым','тусклый — тьмой','до тьмы','20 футов','1 часа','немагическое пламя','2-го уровня или ниже');
holds(478,'видеть дрейка','60 футов','не является недееспособным и видит','Телосложения со Сл 16','недееспособным до начала своего следующего хода','не застигнуто врасплох','отвести глаза','немедленно совершить спасбросок');assert.doesNotMatch(selected(478).russian,/ошеломлённым/);
holds(479,'одну степень истощения через час','каждого продолжительного отдыха','Телосложения со Сл 14','не восстанавливает кости хитов','одной степени истощения','кости хитов как обычно','успешными спасбросками','до нуля');assert.doesNotMatch(selected(479).russian,/восстанавливает хиты/);
holds(480,'пространство враждебного существа и останавливаться','1 дюйм','от 10 до 30 футов','равное выбранному радиусу','бонусным действием');
holds(481,'1 фут, не протискиваясь','начинающее свой ход в том же пространстве','Телосложения со Сл 15','7 (2d6)','не может дышать','пока не начнёт свой ход за пределами');assert.doesNotMatch(selected(481).russian,/1 дюйм/);assert.equal(review.sourceIssues[0].kind,'source-unit-difference-retained');
holds(482,'30 футов','Интеллекта со Сл 19','ослеплённым на 1 минуту','эффект на нём заканчивается','24 часа');assert.doesNotMatch(selected(482).russian,/повторить спасбросок|Мудрости/);
holds(483,'не горит','неактивен','без сознания','которое его зажгло','20 футов','Максимум хитов','2 (1d4)','24 часа','Исполнение желаний','максимум хитов уменьшается до 0');
holds(484,'любую часть своего механического тела','воровских инструментов','владеет этими инструментами','с преимуществом проверки характеристик','вскрытия замков и обезвреживания ловушек');
holds(485,'Все гуманоиды','30 футов','смотрящие прямо','Харизмы со Сл 17','независимо от опасности','заканчивается','5 футов','один полный раунд','отведя глаза','все атаки и другие броски','бонусным действием','24 часов');assert.doesNotMatch(selected(485).russian,/очарованным|недееспособной/);
holds(486,'Мудрости со Сл 15','не является недееспособной и видит','очарованным до начала своего следующего хода','недееспособной','5 футов','не избегает провоцированных атак','перед входом в опасную местность','каждый раз при получении урона','повторить спасбросок','оставшуюся часть своего хода');assert.doesNotMatch(selected(486).russian,/24 часа|отвести глаза/);
holds(487,'1 очко заряда','до 4','5 футов','бонусным действием','без расходования ячейки','равное уровню заклинания');
holds(488,'За полчаса','6 липких языков','60 футов','Ловкости со Сл 13','опутанным','КД 12, 10 хитов','весь нанесённый языку урон','24 часов');
const witness=selected(488).sourceWordingClarification;assert.equal(witness.kind,'same-publication-missing-time-unit');assert.equal(witness.license,'OGL-1.0a');assert.equal(witness.url,'https://kpogl.wikidot.com/monster:lou-carcolh');assert.equal(witness.role,'same-publication-independent-open-game-content-transcription-not-publisher-site');assert.ok(witness.publishedEnding.endsWith('24 hours.'));assert.ok(selected(488).english.endsWith('next 24.'));
if(getEntryDetail){const entry=getEntryDetail('monsters',selected(488).slug);for(const[field,value]of Object.entries(witness.identity))assert.equal(entry.data[field],value);}
holds(489,'на закате','нет 4 единиц удачи','2 единицы удачи','больше 4 единиц удачи','1 на d20','броске атаки, проверке характеристики или спасброске','хотя бы 1 единица удачи','должна использовать новый результат','не расходует единицы удачи');
holds(490,'Бонусным действием','1 единицу удачи','следующему броску атаки или спасброску','Туманный шаг','следующего успешного попадания','Кусающие руки','9 (2d8)','каждое существо','60 футов','Телосложения со Сл 16','теряя концентрацию');assert.doesNotMatch(selected(490).russian,/проверке характеристики/);
holds(491,'в лунном свете','всем немагическим атакам','заклинаний или магического оружия','половину урона от материального источника','за исключением урона силовым полем','Святая вода','бестелесную нежить');
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[`${dependency.sourceTitle}\0${dependency.english}`],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let formatNegatives=0;
for(const row of review.entries.filter(value=>value.sourceFormattingRepair)){
 for(const field of ['rawEnglish','rawSha256','sourceName','sourceDocument']){const changed=structuredClone(row);changed.sourceFormattingRepair[field]+=' My edit.';assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
 const absent=structuredClone(row);delete absent.sourceFormattingRepair;assert.throws(()=>assertPublishedSourceFormatting(absent));formatNegatives++;
 assert.equal(parseRulesBlocks(row.russian).find(part=>part.kind==='list').items.length,4);
}assert.equal(formatNegatives,5);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:25,liveFields,creatures:22,publications:7,sourceFormattingRepairs:1,formatNegativeCases:formatNegatives,luckOptions:4,loreleiEditionDifferencesRetained:true,missingTimeUnitConfirmed:true,canonicalFootUnitRetained:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
