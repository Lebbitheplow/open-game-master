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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-sixty-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 38);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 22);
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
assert.equal(review.existingDependencies.length,10);let formatNegatives=0;
has(2548,'кислотой, холодом, огнём или электричеством','свой следующий спасбросок','выбранный тип урона');
has(2549,'Бонусным действием','спасбросок Мудрости Сл 13','до начала своего следующего хода');
has(2550,'требуется спасбросок Интеллекта Сл 13');has(2554,'преуспеть в спасброске Интеллекта Сл 13');for(const i of [2550,2554])assert.doesNotMatch(selected(i).russian,/проверка Интеллекта/);
has(2551,'с преимуществом атаки заклинаниями','Снятие проклятия','помехой спасброски против заклинаний и способностей');assert.doesNotMatch(selected(2551).russian,/24 часа/);
has(2552,'Среднего или Большого размера','две атаки ложноножкой');
has(2553,'на 24 часа','с преимуществом броски атаки','с помехой спасброски');
has(2554,'расходуя свиток','нет дьяволов');
has(2555,'атака заклинанием попадает','Интеллекта Сл 12','перенаправляется и попадает');assert.doesNotMatch(selected(2555).russian,/переброс/);
has(2556,'18 (4d8) урона силовым полем','9 (2d8) урона силовым полем','половины хитов');
has(2557,'испугана до конца своего следующего хода','на 5 или больше','кратковременного ужаса на 1 минуту');assert.doesNotMatch(selected(2557).russian,/безум/);
has(2558,'Телосложения Сл 11','Если урон ядом опускает хиты цели до 0','стабилизирована','даже после восстановления хитов','парализована, пока отравлена');
has(2560,'через 1d4 раунда или если цель получает урон огнём','в начале каждого своего хода','действием удалить слизь до её воспламенения');
has(2562,'Сл высвобождения 12','две клешни','только одну цель');
has(2563,'атакует его','спасброске Ловкости Сл 12','5 (1d10)');assert.doesNotMatch(selected(2563).russian,/попадает|ядом/);
has(2564,'только другими осами','свой следующий бросок атаки','до конца своего следующего хода');
has(2566,'существо с мозгом','Интеллекта Сл 13','потрясённой на 1 минуту','уже потрясена под действием «Плети эго»','также становится ошеломлённой','оканчивая оба эффекта');assert.doesNotMatch(selected(2566).russian,/испуган|которое видит/);
has(2569,'Если цель — добыча охотника','скорость уменьшается вдвое');
has(2570,'дышащего существа','не может говорить или накладывать заклинания с вербальными компонентами','на 5 или больше','также становится недееспособным и задыхается');
has(2572,'Сплетни','один раз','Радужный выброс');
has(2574,'промахивается','дальнобойной атакой','Первоначальный нападающий должен перебросить');
has(2575,'длиной 20 футов и шириной 5 футов','22 (4d10)');
has(2576,'четыре атаки рукой-копьём','заменить одну','Удар щитом');
has(2577,'в пределах 15 футов','54 (12d8)');
has(2578,'одну атаку укусом и одну атаку когтем либо три атаки глефой');
has(2579,'цель — Гуманоид','Телосложения Сл 13','лихорадкой даракхулов');
has(2580,'эльфом или Нежитью','Телосложения Сл 13','парализована на 1 минуту');
has(2581,'+14 к попаданию','предыдущим укусом','Сл высвобождения 20');
has(2582,'на 30 футов по прямой','до 30 футов по воздуху','76 (12d10 + 10)','на 10 футов под поверхность воды','спасброске Силы Сл 20','Лодки и сооружения');
has(2583,'36 (8d8)','двух Больших, четырёх Средних или шесть Маленьких','40 или больше','Телосложения Сл 20','20 футов перемещения');assert.doesNotMatch(selected(2583).russian,/в конце этого хода/);
has(2584,'+15 к попаданию','Ловкости Сл 18','21 (6d6)','не более четырёх существ','30 или больше','в конце этого хода','Телосложения Сл 23','20 футов перемещения');
has(2585,'проплывает как минимум 20 футов','единица расстояния в источнике не указана','Ловкости Сл 18','49 (14d6)','по своему выбору','Если в пределах этой дистанции нет свободного пространства');
has(2588,'до трёх деревянных кукол','Маленького предмета независимо от своего настоящего размера','не более пяти кукол');
has(2589,'Гуманоид или Зверь','реакцией в начале хода цели','не может заставить цель накладывать заклинания','броски атаки и проверки характеристик','самоубийственный приказ','только одну цель','его тело становится деревянной куклой');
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
