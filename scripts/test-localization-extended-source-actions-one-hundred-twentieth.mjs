import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
import { assertPublishedSourceFormatting } from "./lib/localization-source-formatting.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twentieth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 32);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 23);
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
  const titles=[];assert.deepEqual(row.preservedPublicationTitles??[],titles);let prose=row.russian;for(const title of titles){assert.equal(row.english.split(title).length,2);assert.equal(row.russian.split(title).length,2);prose=prose.replaceAll(title,'');}assert.doesNotMatch(prose.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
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
    assert.equal(entry.documentSlug, row.document);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.equal(actual[field[1]][Number(field[2])].name, row.ability);
    assert.equal(actual[field[1]][Number(field[2])].desc, row.english);
    assert.equal(actual[field[1]][Number(field[2])].engine, row.sourceEngine);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]].filter(item => item.name === row.russianName && item.desc === row.russian).length, 1, "Every reviewed complete source field appears once");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
assert.equal(review.existingDependencies.length,15);let formatNegatives=0;
const semanticClauses={"4916": ["4 (1d4 + 2)", "Вместо нанесения урона", "не более 10 фунтов", "не является оружием", "не обёрнут вокруг цели", "не прикреплён к ней прочно"], "4917": ["две атаки Хваткой Пустоты"], "4918": ["Телосложения Сл 14", "Магическим угасанием"], "4919": ["два или более врага", "Вместо обычной Мультиатаки", "одну атаку Укусом и две атаки Когтем по каждому врагу", "5 футов", "Рукопашные атаки", "с конца этого хода до начала следующего хода"], "4920": ["Телосложения Сл 15", "Магическим угасанием"], "4921": ["Каждое существо", "10 футов", "Ловкости Сл 15", "35 (10d6)", "до 10 футов", "половину урона", "Существо, преуспевшее", "до конца своего следующего хода"], "4923": ["видимое ему существо", "60 футов", "слышит", "понимать его ей необязательно", "Мудрости Сл 11", "следующий бросок атаки", "до конца своего следующего хода"], "4924": ["15 (2d10 + 4)", "5 (1d10)", "Сл высвобождения 16", "два кулака", "одну цель"], "4925": ["по схваченной им цели", "При попадании", "захват оканчивается", "ослеплено, опутано", "полное укрытие", "17 (5d6)", "в начале каждого хода", "до 6 существ Среднего или меньшего", "25 или больше урона", "Телосложения Сл 14", "10 футов", "15 футов перемещения"], "4926": ["две атаки Длинным мечом или Длинным луком", "заменить одну атаку Вытягиванием жизни"], "4927": ["Рукопашная атака заклинанием", "10 (2d6+3)", "Телосложения Сл 13", "максимум её хитов", "продолжительный отдых", "до 0", "24 часа", "зомби", "двенадцати"], "4928": ["пяти дружественным скелетам или зомби", "становится целью атаки", "реакцией перехватить", "каждая цель в свой ход", "другая цель этого приказа", "не находится в состоянии недееспособности", "провоцированная атака совершается с помехой"], "4929": ["Силы Сл 15", "21 (6d6)", "20 футов", "сбито с ног", "за каждые 10 футов", "Ловкости Сл 15", "в начале каждого своего хода"], "4930": ["видимое ему существо", "15 футов", "Ловкости Сл 11", "опутана до конца своего следующего хода"], "4931": ["Три атаки Посохом дикой природы"], "4932": ["30-футовым конусом", "Ловкости Сл 15", "28 (8d6)", "половину"], "4933": ["убивает гуманоида", "немедленно", "зверя", "показателя опасности или уровня", "Реинкарнация"], "4934": ["не более двух видимых", "Мудрости Сл 15", "на 1 минуту", "броски рукопашной атаки", "не различает друзей и врагов", "кроме ивового призрака", "в случайном направлении", "в конце каждого своего хода"], "4935": ["Каждое выбранное", "Мудрости Сл 15", "18 (4d8)", "кратковременным безумием", "на 5 или больше", "долговременным безумием", "Побудить к убийству"], "4936": ["видимого", "15 футов", "до 0", "7 (2d6) временных хитов", "следующий спасбросок от смерти", "до конца следующего хода огонька"], "4937": ["видимое", "урон атакой", "до своей скорости", "не провоцируя атаки"], "4938": ["Две атаки Ударом или одна атака Ударом и использование Захвата"], "4939": ["Среднего или меньшего", "в своём пространстве", "Ловкости Сл 13", "не может быть поражена Ударом", "5 (2d4)", "соматическим компонентом", "только одно существо", "действием вытащить", "проверке Силы Сл 13", "пытающееся вытащить цель существо получает"], "4940": ["урон от рукопашной атаки", "половины своей скорости полёта", "не провоцирует атаки", "выпускает захваченное существо"], "4941": ["Силы Сл 12", "9 (2d8)", "до 5 футов", "Незащищённое пламя", "50 процентов"], "4942": ["две атаки Инфернальным шумом"], "4943": ["Ловкости Сл 14", "13 (3d8)", "7 (2d6) урона звуком", "Дьяволы невосприимчивы"], "4944": ["60 футов", "Контрзаклинание", "только против заклинаний 3-го уровня или ниже"], "4945": ["Дальнобойная атака оружием", "14 (4d6)", "Силы Сл 15", "до 10 футов", "сбита с ног"], "4946": ["Ловкости Сл 15", "14 (4d6)", "испугано на 1 минуту", "в конце каждого своего хода", "до 0", "навсегда", "белых волос"], "4951": ["видимого ему существа", "Телосложения Сл 13", "на 1 минуту", "в конце каждого своего хода", "урон огнём", "следующему спасброску", "при его первом получении в каждом ходу", "не может дышать или говорить", "Скорость цели уменьшается до 0", "проверки Ловкости и спасброски Ловкости", "броски атаки оружием с использованием этой конечности"], "4952": ["одну Укусом и одну Когтем или две Когтями"], "4953": ["7 (1d8 + 3)", "4 (1d8)", "Если цель — гуманоид", "Телосложения Сл 13", "Ползучим холодом"], "4954": ["10 (2d6 + 3)", "кроме нежити", "Телосложения Сл 13", "парализована на 1 минуту", "в конце каждого своего хода"], "4955": ["5 (1d4 + 3)", "Телосложения Сл 13", "отравлена на 1 минуту", "в конце каждого своего хода"], "4956": ["5 (1d4 + 3)", "20/60 фт.", "Телосложения Сл 13", "отравлена на 1 минуту", "в конце каждого своего хода"], "4957": ["Перезарядка 5-6", "15-футовым конусом", "кроме грибов вирбельн", "Телосложения Сл 13", "5 (1d10)", "на 1 минуту", "каждый раунд", "в конце каждого своего хода"], "4958": ["6 (1d6 + 3)", "Харизмы Сл 14", "реакцией перемещается", "до своей скорости", "рукопашную атаку", "по ближайшему врагу королевы-ведьмы"], "4959": ["Две атаки Ударом", "заменить одну из них Удушением"], "4960": ["18 (4d6+4)", "Сл высвобождения 15", "Среднего или меньшего", "двух других существ"], "4965": ["20 футов", "Ловкости Сл 12", "ослеплено на 1 минуту", "спасбросок Телосложения Сл 12", "в конце каждого своего хода"]};
for(const[i,clauses]of Object.entries(semanticClauses))has(Number(i),...clauses);
for(const i of[4923,4936])assert.doesNotMatch(selected(i).russian,/урона психической энергией|цель погибает|восстанавливает хиты/);
assert.doesNotMatch(selected(4925).russian,/за один ход|в конце хода/);
assert.doesNotMatch(selected(4939).russian,/ослеплена|полное укрытие/);
assert.doesNotMatch(selected(4954).russian,/эльф/);
for(const i of[4928,4951,4957]){
 const row=selected(i);assert.ok(row.sourceFormattingRepair);
 assert.throws(()=>assertPublishedSourceFormatting({...row,slug:row.slug+'-custom'}));formatNegatives++;
 assert.throws(()=>assertPublishedSourceFormatting({...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawEnglish:row.sourceFormattingRepair.rawEnglish+' changed'}}));formatNegatives++;
 assert.throws(()=>assertPublishedSourceFormatting({...row,russian:row.russian.replace(/\n- \*\*[^\n]+/, '')}));formatNegatives++;
}
const spores=selected(4957);assert.throws(()=>assertPublishedSourceFormatting({...spores,russian:spores.russian.replace('каждый раунд','в начале каждого хода')}));formatNegatives++;
assert.throws(()=>assertPublishedSourceFormatting({...spores,russian:spores.russian.replace('\n\nЦель может повторять',' Цель может повторять')}));formatNegatives++;
for(const i of[4947,4948,4949,4950])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,6);
for(const c of review.newGlossaryConcepts){has(c.sourceIndex,c.russianSurface[0].toUpperCase()+c.russianSurface.slice(1));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}
for(const[english,russian]of[['Thunder','Звук'],['Protect','Защита'],['Pilfering Bite','Воровской укус'],['Tempest Breath (Recharge 5-6)','Дыхание бури (перезарядка 5-6)']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
for(const row of review.entries)assert.doesNotMatch(row.russian,/[А-Яа-яЁё][A-Za-z]|[A-Za-z][А-Яа-яЁё]/);
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let negativeSources=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of[undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,formatNegatives,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
