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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-ninth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 39);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 32);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 21);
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
assert.equal(review.existingDependencies.length,15);const formatNegatives=0;
assert.equal(selected(3971).russianName,'Хлёсткий удар (пока окровавлен)');has(3971,'перемещается на расстояние до своей скорости','Хвостом и Укусом');has(3972,'одно состояние или эффект');assert.doesNotMatch(selected(3972).russian,/хиты|лечит/);
has(3973,'15 или больше','рукопашной атаки','видимого ему существа');has(3974,'15 или больше','существа или предмета','атаку Хвостом');
has(3975,'Смертельный взгляд','две атаки Когтем');has(3976,'Мудрости Сл 12','до конца своего следующего хода','уже испугана и проваливает','до 0','стабилизировано');assert.doesNotMatch(selected(3976).russian,/погибает|умирает/);has(3977,'видимого ей источника','уменьшая урон на 4 (1d8)');
has(3979,'Среднего или меньшего','10 футов','Силы Сл 12','Сл высвобождения 12','цель опутана','другом существе');
has(3980,'6 (1d4 + 4)','Снотворного яда');has(3981,'80/320','5 (1d6 + 2)','Снотворного яда');has(3982,'Телосложения Сл 14','2d6 раундов','Отравленное таким образом','без сознания','получает урон','действием растормошит');
has(3983,'все существа','60 футов','Мудрости Сл 14','Заражения, Смятения, Неудержимой пляски или Жуткого смеха','24 часа','каждый','один раз в день');has(3984,'может использовать Потустороннюю музыку','Затем','Кинжалом или Ядовитым зарядом');
has(3986,'обе атаки','Большого или меньшего','Мудрости Сл 15','не является оружием или доспехом','одной руке','случайное свободное пространство','200 футов','Пока предмет не возвращён');
has(3987,'скорость уменьшена вдвое','не может восстанавливать хиты','24 часа','не открывает и не узнаёт ничего нового','10 (3d6)','Снятие проклятия');assert.doesNotMatch(selected(3987).russian,/максимум.*хитов/);
has(3988,'две атаки','только одна','Сдавливанием');
has(3989,'сохраняется 2d4 раунда','Ловкости Сл 13','ближайшее свободное пространство','автоматически покрывается','Телосложения Сл 15','до начала своего следующего хода','1d4 часа','20 минут','водой с мылом');assert.doesNotMatch(selected(3989).russian,/21 \(6d6\)|10 минут/);
has(3990,'Ловкости Сл 13','21 (6d6)','на 1 час','10 минут','до конца своего хода');assert.doesNotMatch(selected(3990).russian,/Телосложения Сл 15|2d4 раунда|20 минут/);
has(3991,'Укусом','Булавой Пожирателя');has(3992,'если цель — гуманоид','Телосложения Сл 13','Даракхульской лихорадкой');has(3993,'9 (2d8)','Пока булава находится в руках слуги','магическая');has(3994,'30 футов','Телосложения Сл 13','21 (6d6)');
has(3996,'Телосложения Сл 14','21 (6d6)','без сознания 1 минуту','После пробуждения существо отравлено','короткого или продолжительного отдыха','не действует на конструктов и нежить');
has(3997,'10 (3d6) урона ядом','Телосложения Сл 13','недееспособна','7 (2d6)','в начале каждого своего хода','в конце каждого своего хода');assert.doesNotMatch(selected(3997).russian,/1 минут/);
has(3998,'Телосложения Сл 15','до конца своего следующего хода');has(3999,'15-футовом кубе','Телосложения Сл 15','18 (4d8) дробящего урона и 18 (4d8) урона ядом','Канализационной чумой','не заражается');
has(4000,'Телекинез','Наббутом');has(4001,'Телосложения Сл 15','Могильной скверной','Скорость проклятой цели уменьшена вдвое','3 (1d6)','24 часа','до 0','тело рассыпается в прах','Снятие проклятия');assert.equal(selected(4001).russianName,'Наббут');
has(4002,'проверке Силы Сл 15','до 30 футов','в том числе вверх','до конца следующего хода шабти');assert.doesNotMatch(selected(4002).russian,/спасброс/);
has(4003,'15 футов','огибающая углы','концентрацию','10 минут','Тёмное зрение не позволяет','2-го уровня или ниже','рассеивается');has(4004,'60 футов','слышит','Мудрости Сл 13','до начала следующего хода шадхавара','недееспособно','до 0','с преимуществом');
has(4005,'15-футовом конусе','Силы Сл 15','на 10 футов');has(4006,'1d4','Пробужденные кусты','под своим контролем','3 (1d6)','до истечения 1 часа','новыми теневыми заразами');
has(4007,'немагическое пламя','ячейкой заклинания 2-го уровня или ниже','60 футов','тусклым светом на 10 минут');assert.doesNotMatch(selected(4007).russian,/тьма|рассеивается/);
has(4008,'гуманоида','5 футов','тусклом свете и не видит демона','Телосложения Сл 13','При успехе цель осознаёт','При провале','неотличимый от обычной тени','половину урона с округлением вниз','другую половину','до 0','на демона или цель','Рассеивание зла и добра','начинает свой ход в области солнечного света');assert.doesNotMatch(selected(4008).russian,/недееспособна|управляет телом|одержима/);
has(4010,'Мудрости Сл 12','22 (4d8)');has(4011,'В рамках этой атаки','может отравить клинок','7 (2d6)');has(4012,'Телосложения Сл 13','на 1 час','на 5 или больше','не перестанет быть отравленной','не получит урон','действием не растормошит');
has(4014,'20-футовый куб','60 футов','двумя твёрдыми опорами','5 футов','входящее в неё в свой ход','Ловкости Сл 15','проверку Силы Сл 15','5-футовый куб','1 раунд','5 (2d4)','1 час');assert.doesNotMatch(selected(4014).russian,/действием высвободиться/);assert.equal(selected(4014).russianName,'Паутина (2-й уровень; В, С, М, концентрация)');
assert.deepEqual(review.existingDependencies.filter(x=>[3978,3995,4009,4013,4015].includes(x.sourceIndex)).map(x=>x.sourceIndex),[3978,3995,4009,4013,4015]);assert.ok(!selected(3985));
const glossary=read('docs/localization/rpg-glossary-ru.json');for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}assert.ok(glossary.entries.some(x=>x.english==='Nabboot'&&x.russian==='Наббут'&&x.rationale.includes('транскрипция')));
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
