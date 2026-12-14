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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 42);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 32);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 17);
assert.equal(new Set(review.entries.map(row => row.document)).size, 5);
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
has(1314,'одному существу двумя атаками Когтем','Мудрости со Сл 17','до конца своего следующего хода','атаки оружием, использующие Силу или Ловкость');
has(1315,'роняет всё, что держит','недееспособно','в начале каждого своего хода','в конце каждого своего хода','умирает во время смеха');assert.doesNotMatch(selected(1315).russian,/0 хитов/);
has(1316,'труп Гуманоида','видит в пределах 30 футов','скелета или зомби');assert.doesNotMatch(selected(1316).russian,/24 часа|Восставший труп|не более четырёх/);
has(1317,'одному находящемуся под его контролем','которое видит','реакцией одну атаку оружием','с преимуществом');assert.doesNotMatch(selected(1317).russian,/30 футов/);
has(1318,'опускаются до 0','кроме Нежити и ветал','дробящего урона, если взорвался зомби','рубящего урона, если взорвался скелет','половину обоих видов урона');
has(1319,'сколько щупалец у него сейчас есть','одну атаку Клювом');
has(1320,'на прежнем месте','хиты опустятся до 0','в начале каждого из своих следующих трёх ходов');assert.doesNotMatch(selected(1320).russian,/цель умирает|временных хитов|которое видит/);
has(1321,'своей скорости полёта');assert.doesNotMatch(selected(1321).russian,/половин|не провоцирует/);
has(1322,'В начале следующего хода чудовища','рой насекомых');
has(1323,'одну атаку Когтем','две атаки Скимитаром');
has(1324,'11 (2d6+4) дробящего','Среднего или меньшего размера','Сл высвобождения 15','цель опутана');assert.doesNotMatch(selected(1324).russian,/11 (2d6+4) колющего/);
has(1325,'находящиеся в здравом уме','начинающие свой ход','Харизмы со Сл 13','1d4 раунда','психический эффект','того же эмбрионального саванта','пока эмбриональный савант использует Обмен душами');assert.doesNotMatch(selected(1325).russian,/урона психической|которые слышат|Мудрости со Сл/);
has(1326,'собственное тело в качестве сосуда','только с одним другим существом','Харизмы со Сл 13','на 24 часа','с 0 хитов находится при смерти','спасброски от смерти','превышает 90 футов','оба существа погибают','парализована и беспомощна');assert.doesNotMatch(selected(1326).russian,/только над Гуманоидом/);
has(1327,'Боевым топором или Метанием адского огня');
has(1328,'при использовании двумя руками, плюс 7 (2d6) урона огнём');
has(1329,'Дальнобойная атака заклинанием','существо или легковоспламеняющийся предмет','какое-либо существо','в начале каждого своего хода');
has(1330,'следующий ход','заклинание Приказ','не обязательно понимать язык','должен видеть атакующего','способен говорить');assert.doesNotMatch(selected(1330).russian,/60 футов/);
has(1331,'Мудрости со Сл 13','в конце каждого своего хода');assert.doesNotMatch(selected(1331).russian,/24 часа|иммунитет/);
has(1332,'видит его и не является дерро','Мудрости со Сл 15','или эффект для него оканчивается','на следующие 24 часа');
has(1333,'две атаки Коротким мечом','Щупальцем пустоты');
has(1334,'3 (1d6) урона холодом','3 (1d6) урона силовым полем','равную полученному урону','продолжительный отдых','максимум хитов цели до 0');assert.doesNotMatch(selected(1334).russian,/равную некротическому/);
has(1335,'слышит эту тираду','до конца своего следующего хода','не становится недееспособным');
has(1336,'При провале на 5 или больше','При другом провале','в начале каждого хода слизи','Слизь может одновременно','перемещается вместе с ней','проверке Силы со Сл 13','предпринимающее эту попытку');assert.doesNotMatch(selected(1336).russian,/при успехе захват оканчивается|в начале каждого хода цели/);
has(1338,'3 атаки Пылающим кулаком','3 атаки Божественным разрядом');
has(1339,'каждое схваченное им существо','половине суммарного причинённого некротического урона');assert.doesNotMatch(selected(1339).russian,/временные хиты|за каждое щупальце/);
has(1340,'некротического урона, если активно Отчаяние','излучением, если активен Гнев');assert.doesNotMatch(selected(1340).russian,/огнём/);
has(1341,'урона огнём','урона излучением','половину обоих видов урона');
has(1342,'не более 3 существ','реакцией','своей полной скорости','самому безопасному','не провоцирует атаки','не отдаляется');assert.doesNotMatch(selected(1342).russian,/испуган/);
has(1343,'Одновременно активен только один аспект','перестаёт быть схваченным');
has(1344,'одну Секирой и одну Когтем');
has(1345,'другого существа','20 (4d8+2)','проклятий, болезней, отравления, слепоты и глухоты');assert.doesNotMatch(selected(1345).russian,/паралич|себя/);
has(1346,'Большого или меньшего размера','Сл высвобождения 15','против других целей');
has(1347,'5-го уровня или ниже','срабатывает обычным образом','с вероятностью 50%','за каждый уровень наложенного заклинания');assert.doesNotMatch(selected(1347).russian,/Контрзаклинание|временных/);
has(1348,'2 атаками Ловким прикосновением или 2 атаками Сферой','своего следующего');assert.doesNotMatch(selected(1348).russian,/одним Прикосновением и одной Сферой/);
has(1349,'Вместо причинения урона','не более 15 фунтов','не обёрнут вокруг цели','не прикреплён к ней прочно');assert.doesNotMatch(selected(1349).russian,/Ловкость рук|проверку/);
has(1350,'видит в пределах 90 футов','4 существам в пределах 30 футов от цели','никто не носит и не держит');
has(1351,'которого жонглёр видит','попадает по нему атакой','урон вдвое');
has(1352,'заменить Колдовством');has(1355,'заменить Колдовством');
has(1353,'Вместо причинения урона психической энергией','до конца её следующего хода');
has(1354,'наставник преуспевает в спасброске','Мудрости со Сл 18','14 (4d6)','следующий спасбросок');
has(1356,'Мудрости со Сл 15','7 (2d6)','не получает помеху');assert.doesNotMatch(selected(1356).russian,/Сл 18|14 \(4d6\)/);
for(const[first,second]of review.exactDuplicateOwners){const a=selected(first),b=selected(second);assert.equal(a.english,b.english);assert.equal(a.russian,b.russian);assert.equal(a.russianName,b.russianName);assert.notEqual(a.registryKey,b.registryKey);}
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
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
