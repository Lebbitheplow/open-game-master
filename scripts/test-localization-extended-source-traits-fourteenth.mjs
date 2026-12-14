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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-traits-fourteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 16);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 16);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 11);
assert.equal(new Set(review.entries.map(row => row.document)).size, 6);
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
holds(263,'Бонусным действием','теряет 82 хита','не являются полностью независимыми','но не водяных');
holds(264,'не менее 15','10 футов','Телосложения со Сл 14','канализационной чумой','хохочущей лихорадкой','24 часа','максимум хитов уменьшается на 5 (1d10)','При успехе болезнь излечивается','до 0');assert.equal((selected(264).russian.match(/1 минуту/g)??[]).length,2);assert.doesNotMatch(selected(264).russian,/5 \(1d10\) урона/);
holds(265,'провоцированную атаку','вместо атаки оружием','1 действие','5 футов','других источников','Единственной целью');
holds(266,'кроме урона кислотой','Элофар получает 7 (2d6)','10 футов','Ловкости со Сл 13','половину');assert.equal((selected(266).russian.match(/7 \(2d6\)/g)??[]).length,2);
holds(267,'в начале каждого своего хода','несколько раундов подряд','действие Отход','ближайшее существо','последнее существо, которому нанёс урон','рукопашные атаки');
holds(268,'Интеллект','заклинаний 13, +5','без материальных компонентов','Скольжение','3/день','1/день');assert.doesNotMatch(selected(268).russian,/без компонентов|без вербальных/);
holds(269,'одну дополнительную кость','учтено в атаке','длинным луком','5 футов','других источников');
holds(270,'60 футов за раунд','не получает урона от падения','1 фут снижения','до 5 футов','не может набирать высоту');
holds(271,'Бонусным действием','видимого','30 футов','следующему броску атаки оружием','Харизмы со Сл 15');
holds(272,'двух заклинаниях','третье заклинание','самом раннем заклинании','из-за полученного урона','от 1 до 4','5 или 6','по-прежнему остаётся целью','попадании по существу');
holds(273,'30 футов','Телосложения со Сл 18','следующему броску атаки или проверке характеристики','1 минуты','пьёт воду','овражной лёгочной лихорадкой','Отравленный');
holds(274,'1d4 дня','конце каждого продолжительного отдыха','Телосложения со Сл 18','значение Силы уменьшается на 1d4','отдыха после излечения','до 0','двух успешных спасбросков');assert.doesNotMatch(selected(274).russian,/подряд|максимум хитов/);
holds(275,'на две категории размера','полной скоростью','Маленького или меньшего','проверки характеристик и спасброски','Опутанный');
holds(276,'до начала её следующего хода','первую атаку в свой ход','следующий бросок атаки против неё','не требует действия','реакцию Парирование','18 (4d8)');
holds(277,'не менее 10 минут','не менее 1 часа','вдвое больше','Магические предметы изготовитель создавать не может','качеству сырья');
holds(278,'3 (1d6) урона силовым полем','некогда живого материала','накапливающийся штраф −1 к броскам урона','−5','после нанесения урона','В начале каждого своего хода');
let formatNegatives=0;
for(const row of review.entries.filter(value=>value.sourceFormattingRepair)){
 for(const field of ['rawEnglish','rawSha256','sourceName','sourceDocument']){const changed=structuredClone(row);changed.sourceFormattingRepair[field]+=' My edit.';assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
 const absent=structuredClone(row);delete absent.sourceFormattingRepair;assert.throws(()=>assertPublishedSourceFormatting(absent));formatNegatives++;
}
assert.equal(formatNegatives,15);
const table=selected(267);assert.equal(parseRulesBlocks(table.russian)[1].rows.length,8);
for(const index of [272,276])assert.equal(parseRulesBlocks(selected(index).russian)[1].items.length,index===272?2:3);
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:16,liveFields,creatures:11,publications:6,sourceFormattingRepairs:3,formatNegativeCases:formatNegatives,tableOutcomeRows:6,listItems:5,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
