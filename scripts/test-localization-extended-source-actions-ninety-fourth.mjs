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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 42);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 22);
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
assert.equal(review.existingDependencies.length,25);const formatNegatives=0;
has(3747,'две атаки Ударом','Взрывающимся стручком');has(3748,'Рукопашная дальнобойная атака (так обозначена в источнике)','8 (1d6 + 5)','5 (2d4)','Ловкости Сл 15');assert.doesNotMatch(selected(3748).russian,/атака оружием|12 \(2d6/);
has(3749,'Ловкости Сл 13','Мудрости Сл 14 в начале каждого своего хода','командные слова','вербальным компонентом','рукопашные атаки','проверку Силы Сл 15');assert.doesNotMatch(selected(3749).russian,/Харизмы|ослеплена/);
has(3750,'обе атаки Ударом','Среднего или меньшего','Сл высвобождения 14','Скорбное поглощение');
has(3751,'Дальнобойная атака оружием','12 (2d6 + 5)','включая саму цель','Ловкости Сл 15');
has(3752,'ослеплена и опутана','полное укрытие','в начале каждого хода равеналы','Харизмы Сл 14','всё ещё может действовать','вербальными компонентами','только одно');assert.doesNotMatch(selected(3752).russian,/Мудрости|проверку Силы Сл 15/);
has(3753,'10 (3d6)','болезней, яда, слепоты и глухоты');has(3754,'немагическим растениям','30 футов','20 футов','24 часа');
for(const i of [3755,3757,3759])has(i,'до начала следующего хода воронолюда');for(const i of [3762,3765,3767]){has(i,'до начала своего следующего хода');assert.doesNotMatch(selected(i).russian,/до начала следующего хода воронолюда/);}
has(3756,'одну атаку Клевком','ещё одну рукопашную или дальнобойную');
has(3758,'Сияющим рунным копьём','Длинным луком','Призрачными крыльями','любую атаку одной атакой Клевком');
has(3760,'Отход','атака уменьшит его хиты до 10 или меньше');assert.doesNotMatch(selected(3760).russian,/половины|телепорт/);
has(3761,'одну атаку Клевком и одну Рунным посохом','две атаки Рунным выбросом','Пророческого карканья');assert.match(selected(3761).english,/Prophetic Call/);assert.match(selected(3764).ability,/Prophetic Caw/);
has(3763,'неограниченно','Гадание','заговор Чудотворство','материальных компонентах','Мудрость');
has(3764,'30 футов','слышит','Мудрости Сл 15','Воронолюды совершают этот спасбросок с преимуществом','испугано на 1 минуту','При успехе','первый бросок атаки в каждый свой ход');
has(3766,'Клевком и одну Рунным копьём','две атаки Длинным луком','Призрачных крыльев');
has(3768,'получает урон','меньше половины максимума хитов','до половины своей скорости','не вызывая провоцированных атак');assert.doesNotMatch(selected(3768).russian,/10 хитов|Отход/);
has(3769,'10 футов','Ловкости Сл 14','21 (6d6)','половину');
has(3770,'1 колющего урона','Телосложения Сл 10','3 (1d6)','до начала следующего хода паука','другой краснополосый паук','автоматически проваливает','дополнительно 1d6');
has(3771,'Дальнобойная атака оружием','60 футов','Укус с преимуществом','выше цели','10 футах');
has(3772,'30 футов','свободное пространство','5 футов','провоцированные атаки против него совершаются с помехой','15 футов по прямой','следующую атаку Укусом','до начала своего следующего хода');assert.doesNotMatch(selected(3772).russian,/не вызывая провоцированных атак/);
has(3773,'30 футов','3 раунда','выбранное каргой','начинающее свой ход','18 (4d6 + 4)','Телосложения Сл 15');
has(3774,'10 (3d6)','спасброске Телосложения Сл 15','один успешный спасбросок оканчивает все кровотечения','проверке Мудрости (Медицина) Сл 15','любым количеством магического лечения','Конструкты и нежить');
has(3775,'одну атаку Кровоточащим укусом','две атаки Пикой');
has(3776,'спасброске Телосложения Сл 15','теряет 7 (2d6) хитов','в начале каждого своего хода','спасбросок в конце','проверке Мудрости (Медицина) Сл 13');assert.doesNotMatch(selected(3776).russian,/некротической энергией/);
has(3778,'две атаки Когтем или три атаки Кровавым зарядом','Колдовства');
has(3779,'20 футов','не являющееся конструктом или нежитью','Телосложения Сл 16','35 (10d6)','хотя бы одно существо провалит','следующее заклинание','на два уровня выше минимального уровня');
has(3780,'два Призрачных укуса','оба попадают по одной цели','10 (3d6)','Телосложения Сл 13','ни этого урона, ни уменьшения максимума','продолжительного отдыха','до 0');
has(3781,'меньше половины максимума','параметры Тени','не имеет особенности Слабость к солнечному свету','не может создавать новых Теней','свободном пространстве','5 футов','той же инициативой','После завершения продолжительного отдыха');
has(3782,'Укусом, а затем атаку Сдавливанием');
has(3783,'40 (6d10+7)','Ловкости Сл 17','10 (3d6) урона кислотой и 10 (3d6) урона огнём','за один ход не менее 30','Телосложения Сл 19 в конце этого хода','всех проглоченных','15 футов перемещения','ничком');
assert.equal(selected(3784).russianName,'Сброс жара (119 хитов или меньше)');has(3784,'5 футов','Телосложения Сл 17','одну степень истощения');
has(3785,'Интеллекта Сл 15','14 (4d6)','недееспособно на 1 минуту','не становится ошеломлённым','Примечание к источнику','названы разные состояния');
has(3786,'Среднего или меньшего','Сл высвобождения 12','не может совершать атаки Языком по другим');
has(3787,'две атаки Удушением','Пылающей ненависти');has(3788,'Большого или меньшего','Сл высвобождения 15','не может дышать','не может использовать Удушение на других');
has(3789,'Грозное преследование','30 футов','Мудрости Сл 15','14 (4d6)','парализована до конца своего следующего хода','При успехе','испугана до конца своего следующего хода');
assert.deepEqual(review.existingDependencies.filter(x=>[3777,3790].includes(x.sourceIndex)).map(x=>x.sourceIndex),[3777,3790]);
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
