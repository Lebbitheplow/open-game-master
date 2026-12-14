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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-eleventh-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 39);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 31);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 17);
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
assert.equal(review.existingDependencies.length,18);const formatNegatives=0;
has(4511,'две атаки Ударом','заменить одну атаку','Горящего брюха');has(4512,'одну атаку Ударом по схваченной','При попадании','захват оканчивается','цель опутана','укрытие на три четверти','14 (4d6)','в начале каждого своего хода','Существо, в том числе цель','действием','проверке Силы Сл 16','Существо, совершающее попытку','7 (2d6)');assert.doesNotMatch(selected(4512).russian,/полное укрытие|автоматически попадает/);has(4513,'100 футов','10 футов','Ловкости Сл 16','35 (10d6)');
has(4514,'две атаки Укусом','дважды использовать Злобный вой');has(4515,'одно видимое','30 футов','Если цель слышит','Мудрости Сл 16','18 (4d8)','некротической энергией');has(4516,'не более трёх видимых','60 футов','Мудрости Сл 16','21 (6d6)','на 1 минуту','d6','без сознания (1), оглохшее (2), недееспособное (3), ошеломлённое (4), испуганное (5), парализованное (6)','в конце каждого своего хода');has(4517,'получает урон','2d8','уменьшите урон');assert.doesNotMatch(selected(4517).russian,/временные хиты/);
has(4518,'30 футов','не являющееся тоскули','Телосложения Сл 18','ослеплено на 1 минуту','в конце каждого своего хода');has(4519,'недееспособное','5 футов','не являющееся нежитью или конструктом','отравлено, парализовано','не нуждается в еде или питье','1d6 недель','убивает существо-носителя','проверкой Мудрости (Медицина) Сл 20','исцеляющим болезнь');assert.doesNotMatch(selected(4519).russian,/30 дней|действием/);
has(4522,'7 (1d6 + 4)','10 (3d6)','Если урон ядом уменьшает хиты цели до 0','стабилизирована','отравлена на 1 час даже после восстановления хитов','парализована, пока отравлена таким образом');has(4523,'атакует королеву','бонус +2 к КД','5 футов от неё');assert.doesNotMatch(selected(4523).russian,/попадает/);
has(4524,'+7','одно парализованное существо','10 (2d4 + 5)','8 часов','проверкой Мудрости (Медицина) Сл 20','исцеляющим болезнь','автоматически критическое','дополнительный урон уже включён');assert.doesNotMatch(selected(4524).russian,/Сл 13|действием/);
has(4525,'недееспособное','5 футов','отравлено, парализовано','30 дней','убивая его','действием удалить яйцо','проверке Мудрости (Медицина) Сл 20','исцеляющий болезнь','уничтожает');assert.doesNotMatch(selected(4525).russian,/1d6 недель/);
has(4528,'5 футов','парализованного атакой Жалом тоскули','Телосложения Сл 13','8 часов','больше не совершает спасбросков','если цель получает урон','меньше половины максимума хитов','исцеляющим болезнь');assert.doesNotMatch(selected(4528).russian,/Медицина|к попаданию|10 \(2d4/);
has(4529,'одну Укусом и две Когтем');has(4530,'Дальнобойная атака оружием','30/60 фт.','Действием опутанная цель','проверку Силы Сл 13','КД 10; хиты 5','уязвимость к урону огнём','иммунитет к дробящему урону, урону ядом и психическому урону');assert.doesNotMatch(selected(4530).russian,/колющему/);has(4531,'длиной 30 футов и шириной 5 футов','Ловкости Сл 15','28 (8d6)');assert.equal(selected(4531).russianName,'Лунный столп (перезарядка 5-6)');
has(4532,'Самодельную ловушку, затем','одну атаку Кинжалом или Запасной деталью');has(4533,'6 (1d6 + 3)','дробящего или рубящего','по выбору мастера ловушек');assert.ok(!selected(4534));assert.deepEqual(review.pendingSourceReferences,[{fromSourceIndex:4532,toSourceIndex:4534,russianSurface:'Самодельную ловушку',reason:'Missing four options require a separate exact-owner full-source repair.'}]);
has(4535,'Крошечного существа или предмета','способы перемещения','но не другие его особые качества');has(4536,'теплокровного','4 (1d8)','некротической энергией за каждый час','максимум хитов','не замечает урона','пока не прервёт соприкосновение','Когда соприкосновение прервано','проверке Мудрости (Внимательность) Сл 13');assert.doesNotMatch(selected(4536).russian,/продолжительного отдыха|погибает|до 0/);assert.equal(selected(4536).russianName,'Высасывание крови (1/час)');
has(4537,'прикрепляется к цели','не может атаковать','в начале каждого её хода','теряет 5 (2d4) хитов','проверке Мудрости (Внимательность) Сл 14','не знает, что теряет хиты из-за патоки','меньше половины максимума хитов','автоматически преуспевает');assert.doesNotMatch(selected(4537).russian,/спасбросок|урона некротической/);
has(4538,'видимое патоке существо','120 футов','Крошечного зверя или предмета','наименее опасным','белой, бледной или перламутровой','плоть патоки не меняется','8 часов','другое видимое ей существо','120 футов');
has(4539,'три атаки Ударом или две атаки Броском камня','две атаки Ударом попадают по одному','Силы Сл 17','сбита с ног');has(4540,'2 дерева или 2d6 кустов','60 футов','**пробуждённого дерева**','**пробуждённого куста**','союзники','устным приказам','1 час','погибнет','бонусным действием');has(4541,'не более двух видимых','30 футов','Силы Сл 17','опутана корнями до конца своего следующего хода','соприкасающихся с землёй','не может выбирать существ на искусственном полу');
has(4542,'6 (1d6 + 3)','Телосложения Сл 13','7 (2d6)','отравлена до конца своего следующего хода');has(4543,'20 фт.','10 (2d6 + 3)','Большого или меньшего','Сл высвобождения 13','не более двух существ');assert.equal(selected(4543).russianName,'Кнут из лозы (только в облике дерева)');assert.doesNotMatch(selected(4543).russian,/опутана/);has(4544,'одну атаку Кнутом из лозы','схваченному','При попадании','не может дышать','с вербальными компонентами','пока этот захват не окончится');assert.doesNotMatch(selected(4544).russian,/автоматически/);
has(4545,'одну Укусом и одну Боданием или две Хвостовым шипом','не может использовать Бодание','опутанного его Укусом');has(4546,'34 (4d12 + 8)','Среднего или меньшего','Сл высвобождения 18','цель опутана','не может кусать другую цель');
has(4547,'30-футовым конусом','Мудрости Сл 14','испугано до конца своего следующего хода','бонусное действие до перемещения на 20 футов','Сокрушительного разбега','этот спасбросок с помехой','Растаптыванием без расходования бонусного действия','провалила спасбросок Силы');
has(4548,'4 (1d6 + 1)','потратить ячейку заклинания','7 (2d6)','3 (1d6)','за каждый уровень потраченной ячейки выше 1-го');has(4549,'видимое','60 футов','Ловкости Сл 13','9 (2d8)','игнорирует укрытие');assert.doesNotMatch(selected(4549).russian,/половину/);has(4550,'Жрец или существо, которого он касается','на 1 час','атакует или накладывает');assert.equal(selected(4550).russianName,'Невидимость (2-й уровень; В, С, М, концентрация)');
has(4551,'10 футов на 10 минут','выбрать видимых ему существ','труднопроходимой местностью','впервые за ход','начинает там свой ход','Мудрости Сл 13','10 (3d6)','излучением или некротической энергией по выбору жреца','половину');assert.doesNotMatch(selected(4551).russian,/15 футов|3d8/);assert.equal(selected(4551).russianName,'Духовные стражи (3-й уровень; В, С, М, концентрация)');
has(4553,'Две атаки Укусом или одна атака Укусом и две атаки Лозой-растяжкой');has(4554,'20 фт.','7 (1d6+4)','Силы Сл 14','сбита с ног и подтянута','до 15 фт.');has(4555,'сбитое с ног существо','5 фт.','встаёт','одну атаку Укусом');assert.doesNotMatch(selected(4555).russian,/покидает|провоцирован/);
assert.deepEqual(review.existingDependencies.filter(x=>[4520,4521,4526,4527,4552].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4520,4521,4526,4527,4552]);const glossary=read('docs/localization/rpg-glossary-ru.json');for(const[english,russian]of[['Blood Drain','Высасывание крови'],['Implant Egg','Внедрение яйца'],['Lunar Beam','Лунный столп'],['Medicine','Медицина'],['Perception','Внимательность']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
