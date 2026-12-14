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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-eighth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 43);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 26);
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
assert.equal(review.existingDependencies.length,17);const formatNegatives=0;
has(4376,'Посеять раздор','Затем','две атаки Когтем');has(4377,'не более двух видимых','30 футов','Мудрости Сл 13','7 (2d6)','до начала следующего хода раздора','половину урона','не может оказывать им помощь или получать помощь','заклинаний','Скрытой атаки','Помощь');has(4378,'промахивается','Мудрости Сл 13','каждый раз','бросок атаки или спасбросок','до конца своего следующего хода','d4','вычесть');
has(4380,'две атаки Когтем и одну атаку Укусом или две атаки Когтем','Спутать ноги');has(4381,'100 футов','Телосложения Сл 16','13 (3d8)','20 футов','Магическое перемещение','не затрагивается','Этот урон можно исцелить только магией','Костей Хитов или отдыхом');assert.doesNotMatch(selected(4381).russian,/60 футов|Сл 18|продолжительный отдых/);
has(4382,'Спутать ноги. Затем','одну атаку Укусом и две атаки Когтем');has(4383,'видимого','60 футов','Телосложения Сл 18','13 (3d8)','10 футов','ниже 0 футов','продолжительный отдых','Высшее восстановление');assert.doesNotMatch(selected(4383).russian,/100 футов|20 футов|только магией/);
has(4384,'надетое и переносимое снаряжение','примерно того же размера','гуманоидного телосложения','бонусным действием или погибает');
has(4385,'одну атаку Укусом и одну атаку Когтями','обе атаки попадают по одной цели','бонусным действием','Хлёсткий удар');has(4386,'одну атаку Укусом и две атаки Когтем','обе атаки Когтем','Силы Сл 15','7 (2d6) рубящего');assert.doesNotMatch(selected(4386).russian,/Хлёсткий удар|бонусным действием/);
has(4387,'две атаки Когтем или одну атаку Когтем и одну атаку Истощающим поцелуем','заменить одну атаку Очарованием');has(4388,'Рукопашная атака заклинанием: +7','согласное существо','очарования, недееспособности или опутанности','15 (3d6+5)','максимум хитов','полученного урона','продолжительный отдых','до 0');assert.doesNotMatch(selected(4388).russian,/спасбросок/);
has(4389,'гуманоид','30 футов','Мудрости Сл 15','на 1 день','бонусным действием','устным или телепатическим приказам','какой-либо вред или самоубийственный приказ','24 часа','<br>','одновременно очаровать только одну цель','на предыдущей цели оканчивается');has(4390,'видимое суккубу','5 футов от очарованного','атакует суккуба','очарованному существу реакцией','одну рукопашную атаку оружием');
has(4391,'одну Укусом, одну Ударом и одну Хвостовой шпорой','две атаки Бомбой');has(4392,'7 (1d6 + 4)','Цель и каждое существо','10 футов','Ловкости Сл 14','14 (4d6)','половину');has(4393,'30 футов','видеть или слышать','Мудрости Сл 14','на 1 минуту','в конце каждого своего хода');has(4394,'дружественное','10 фт.','5 (2d4) хитов','не может использовать','24 часа','солнечный свет');assert.equal(selected(4394).russianName,'Целительное сияние (перезарядка: короткий/продолжительный отдых)');
has(4395,'+6','1 колющего','рот, нос или глаз','два действия и острое лезвие','2 рубящего','с зашитыми ртом и носом начинает задыхаться','в начале своего следующего хода');assert.doesNotMatch(selected(4395).russian,/Сл 12/);
has(4396,'+4','4 (1d4 + 2)','спасброске Ловкости Сл 12','по своему выбору','с зашитым ртом не может говорить','с зашитыми ртом и носом не может дышать','с зашитыми обоими глазами ослеплена','Существо, в том числе цель','действием','одно из зашитых отверстий','проверке Ловкости Сл 12','оружия или инструмента с лезвием');assert.doesNotMatch(selected(4396).russian,/два действия|2 рубящего/);
has(4397,'спасброске Сл 11','отравлена','парализована','3 (1d6)','в начале каждого своего хода','в конце каждого своего хода','Характеристика этого спасброска в источнике не указана');assert.doesNotMatch(selected(4397).russian,/Телосложения|1 минуту/);
has(4398,'Телосложения Сл 11','5 (2d4)','парализована на 1 минуту','половину урона и не парализована','в конце каждого своего хода');assert.doesNotMatch(selected(4398).russian,/отравлена|в начале каждого/);
has(4399,'6 (1d6 + 3)','Среднего или меньшего','прикрепляется к её голове','цель ослеплена','не может атаковать эту цель Ложноножкой','В начале каждого хода пузыря','9 (2d8)','начинает задыхаться','даже если оно задерживает дыхание','не нужно дышать','потратив 5 футов','теряет сознание или погибает','действием','проверке Силы Сл 13');
has(4401,'5 (2d4)','2 (1d4)','Телосложения Сл 11','ослеплена на 1 минуту','в конце каждого своего хода','действием очистить глаза');has(4402,'Две атаки Бей по коленям или Бей по глазам','заменить одну атаку','Поберегись!');has(4403,'18 (4d8)','8 (2d4+3)','Телосложения Сл 15','скорость уменьшена на 10 фт.','до конца её следующего хода');has(4404,'20/60 фт.','18 (4d8)','8 (2d4+3)','Мудрости Сл 15','ослеплена до конца своего следующего хода');has(4405,'одного существа в своём пространстве','бросок Силы Сл 15','Если цель сбита с ног','бонусным действием','Бей по коленям');
has(4406,'7 (2d6) колющего','9 (2d8) урона холодом','3 (1d6) колющего','4 (1d8) урона холодом');for(const idx of[4407,4408])has(idx,'14 (4d6)','7 (2d6)','не больше половины хитов');
has(4409,'10 футов','огибает углы','кроме халкосов','Интеллекта Сл 12','сбито с толку на 1 минуту','в конце каждого своего хода','спасброске или состояние на нём оканчивается','24 часа');has(4410,'14 (4d6)','9 (2d8)','7 (2d6)','4 (1d8)');has(4411,'хотя бы одно существо','Прыжок через лужу','одно существо','телепортируется вместе с роем','бросок Силы Сл 13');
has(4412,'18 (4d8)','9 (2d8)','Телосложения Сл 13','При провале','величину полученного урона','при успехе — на половину','продолжительный отдых','до 0');has(4413,'Устрашающий облик, если тот доступен','Затем','две атаки Опалением');has(4414,'22 (4d10)','11 (2d10)');has(4415,'гуманоид','30 футов','способный видеть','Мудрости Сл 16','на 1 минуту','в конце каждого своего хода');
has(4416,'28 (8d6)','14 (4d6)','может попытаться','один случайный магический эффект 2-го уровня или ниже','Рассеивание магии','всегда должен совершать проверку характеристики','+5');
has(4417,'никто не носит и не несёт','1d4 заряда','одно дневное использование','одноразовый предмет','уничтожается','остальных магических предметов подавлены на 1 минуту','через 1 час');
has(4418,'14 (4d6)','7 (2d6)','Телосложения Сл 13','10 (4d4)','эйфории на 1 минуту','половину урона','спасброски с помехой','в конце каждого своего хода');assert.doesNotMatch(selected(4418).russian,/отравлено/);has(4419,'28 (8d6)','14 (4d6)','Телосложения Сл 13','не может восстанавливать хиты в течение 1 минуты','в конце каждого своего хода');
has(4420,'28 (8d6)','14 (4d6)','Ловкости Сл 13','один надетый или переносимый предмет','10 фунтов','не является оружием','не обёрнут вокруг цели','не закреплён на ней прочно');
assert.ok(!selected(4379));assert.ok(!selected(4400));assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===4400).length,1);const glossary=read('docs/localization/rpg-glossary-ru.json');for(const[english,russian]of[['Greater Restoration','Высшее восстановление'],['Sneak Attack','Скрытая атака'],['Confused','Сбитый с толку'],['Drain Magic Item','Истощение магического предмета']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
