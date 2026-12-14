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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 43);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 34);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 19);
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
assert.equal(review.existingDependencies.length,17);const formatNegatives=0;
has(4061,'Среднего или меньшего','в своём пространстве','Ловкости Сл 13','на 1 минуту','с помехой','Соединение','не получает урон от действия Осколки','5 (2d4)','действие, требующее движения','соматическими компонентами','в пределах 5 футов','действием вытащить','проверка Силы Сл 13','совершающее попытку существо получает');
has(4064,'7 (1d8 + 3)','Большого или меньшего','Сл высвобождения 13','только схваченное существо','с преимуществом');has(4065,'10 (2d6 + 3)','Большого или меньшего','Сл высвобождения 13','до двух целей');assert.doesNotMatch(selected(4065).russian,/с преимуществом|только схваченное/);
has(4066,'Среднего или меньшего','Захват оканчивается','опутана','7 (2d6)','в начале каждого хода скелета','перемещается вместе с ним','только одну цель','в том числе пожранная цель','действием','проверке Силы Сл 13');assert.doesNotMatch(selected(4066).russian,/ослеплена|не может дышать/);
has(4067,'досягаемость 15 фт.','12 (2d8 + 3)','Сл высвобождения 13','опутана и отравлена','спасбросок Силы Сл 13','1 раунд после','бонусным действием','до 15 футов','только это существо');assert.doesNotMatch(selected(4067).russian,/Телосложения|Большого или меньшего/);
has(4068,'Укусом','Когтем');has(4069,'Большого или меньшего','Сл высвобождения 13','существо опутано','два когтя','только одно существо');assert.doesNotMatch(selected(4069).russian,/отравлен|1 раунд/);
has(4070,'Касаясь воды','20 футов','60 футов','1 минуту','огибает углы','сильно заслонена','впервые за ход','начинающее там свой ход','Телосложения Сл 13','отравлено и не может дышать','если не умеет дышать под водой','в конце каждого своего хода');
has(4071,'3 атаки','Когтем или Некротическим зарядом','заменить 1','Колдовством');has(4072,'кроме конструкта или нежити','15 футов','Телосложения Сл 18','54 (12d8)','на 5 или больше','одну степень истощения');
has(4073,'две атаки Рунным кулаком или три атаки Рунным зарядом');has(4074,'60 футов','видимое ему свободное пространство','5 футов','носителя амулета');has(4075,'видимое стражу существо','носителя амулета','бонус +2 к КД','5 футов');assert.doesNotMatch(selected(4075).russian,/Волшебной стрел|\+5/);
has(4076,'1d4 + 1','В начале каждого хода','заново бросьте кость');has(4077,'четыре атаки Ударом','заменить две','Сдавливания');has(4078,'до двух схваченных','Силы Сл 19','30 (4d10 + 8)','не может дышать','пока захват не окончится','больше не опутано и может дышать, но остаётся схваченным');
has(4079,'25 футов','Магнитный панцирь','При провале спасброска','металлические предметы','состоит из металла','металлический доспех','на расстояние до 25 футов','прилипают','опутаны');assert.doesNotMatch(selected(4079).russian,/Сл \d/);
has(4080,'добавляет 4','одной рукопашной атаки','Пока он не выйдет','КД увеличен на 4','0 фт.','не может использовать Когти или Магнитный импульс','бонусным действием');
has(4081,'17 (3d6 + 7)','Сл высвобождения 19','цель опутана','другой цели');assert.doesNotMatch(selected(4081).russian,/Среднего|Большого/);
has(4082,'30-футовом конусе','Телосложения Сл 16','42 (12d6) урона звуком','на 5 или больше','ошеломлена на 1 минуту','в конце каждого своего хода');has(4083,'чувствует','30 футов','Ловкости Сл 10','2 (1d4) урона звуком');
has(4084,'300 футов','30 футов','не является растением и слышит','Мудрости Сл 10','пока визг не окончится','бонусное действие','в любой момент','если визгун недееспособен','<br>','в конце каждого своего хода','Преуспевшее в спасброске','этого визгуна','24 часа');has(4085,'яркий свет','не являющееся растением','30 футов','может использовать Визг','если ещё не визжит');
has(4086,'3 (1d4 + 1)','Силы цели уменьшается на половину этого урона','до 0','погибает','короткого или продолжительного отдыха','не имеющий злого мировоззрения','1d4 часа','новая тень');assert.doesNotMatch(selected(4086).russian,/округлен|округлён|уменьшается на 1d4/);
has(4087,'плащевик','Сл высвобождения 15','имеет преимущество','прикрепляется к её голове','ослеплена и задыхается','автоматически попадает','с округлением вниз','другую половину','только одно существо');has(4088,'3 (1d6) урона ядом','Телосложения Сл 13','до конца следующего хода плащевика');
has(4089,'кроме аберрации','60 футов','слышит','Мудрости Сл 13','до конца следующего хода плащевика','Если существо преуспевает','24 часа');assert.doesNotMatch(selected(4089).russian,/или эффект оканчивается/);
has(4090,'с помехой','1 минуту','яркого света','успешно хватает');has(4091,'попадает','промахивается','Хвостом');has(4092,'получает урон','Стон');
has(4093,'3 (1d4 + 1)','до конца своего следующего хода','с помехой атаки оружием, использующие Силу','не имеющий злого мировоззрения','1d4 часа','новый саван');assert.doesNotMatch(selected(4093).russian,/уменьшается|новая тень/);
has(4094,'четыре копии','Топороклюва','Множество глаз и Собственная стая','120 футов','союзники','телепатическим приказам','бонусным действием','24 часа','разрывает телепатическую связь','самостоятельно мыслящим','1 месяц');has(4095,'видимое шуканкору существо','целью атаки','копию в пределах 5 футов','Вместо него целью атаки');assert.doesNotMatch(selected(4095).russian,/попадает|попадание/);
has(4096,'три атаки','одну Вырезанием и две Вставкой');has(4097,'7 (1d6 + 4)','одну из атак оружием цели','1 минуту');has(4098,'+7','кость и тип урона','скопированной Вырезанием','светящиеся руны');assert.doesNotMatch(selected(4098).russian,/модификатор.*копир/);
has(4099,'внутри книги заклинаний','наивысшего','затем покидает книгу','следующей атаке Вставкой','число костей урона, равное уровню','или восстановить 3 хита за каждый уровень','только одно заклинание','использовать его энергию','другую книгу','половину золота и времени','заклинание подготовлено','продолжительного отдыха без дополнительных затрат');
has(4100,'четыре атаки','Наполненной холодом джамбией или Водяным всплеском','две атаки Водяным всплеском','одному существу','Силы Сл 17','до 15 футов');has(4101,'одного элементаля, связанного с водой','показателем опасности 5 или ниже','свободном пространстве','30 футов','устным приказам','1 час','погибнет','бонусным действием');
has(4102,'Уход в иной мир','только саму силу','нельзя изгнать несогласное существо');has(4103,'до двух','30 футов','Ловкости Сл 17','до конца своего следующего хода');
has(4104,'облако густого тумана Среднего размера','параметры одинаковы','снаряжение превращается вместе','При смерти','бонусным действием','вместилища Среднего или меньшего размера');has(4105,'гуманоидов','60 футов','4d4 Обывателей или 1 Трактирной потасовки','не атакуют силенала','10 минут','бонусным действием');
assert.deepEqual(review.existingDependencies.filter(x=>[4062,4063].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4062,4063]);
const glossary=read('docs/localization/rpg-glossary-ru.json');for(const[english,russian]of[['Axe Beak','Топороклюв'],['Bar Brawl','Трактирная потасовка'],['Plane Shift','Уход в иной мир']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
