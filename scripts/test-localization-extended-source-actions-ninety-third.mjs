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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 43);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 31);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 20);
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
assert.equal(review.existingDependencies.length,13);const formatNegatives=0;
has(3704,'3 атаки Кнутом из лозы','заменить 1 атаку','Кровавого корня');has(3705,'Ловкости Сл 15','14 (4d6)','или его носитель, по выбору','равном полученному целью урону');assert.doesNotMatch(selected(3705).russian,/временные хиты|половину/);
has(3706,'до 10 дней','тело ещё цело','не может стать нежитью','бонусным действием','не может совершать другие действия','при жизни умел говорить','вернуть к жизни');
has(3707,'5 (1d6 + 2)','3 (1d6) урона ядом','Мудрости Сл 12','приступ ярости','броски рукопашных атак с преимуществом','рукопашные атаки оружием','кроме многоножки ярости','случайном направлении','в конце каждого своего хода');assert.doesNotMatch(selected(3707).russian,/сопротивление|отравлена|отравленное/);
has(3708,'Раздвоенным скимитаром или Магическим зарядом');has(3709,'Вместо нанесения урона','спасброске Силы Сл 12','случайное пространство','10 футов');
has(3710,'видимое мирмидону существо','в пределах 5 футов от мирмидона','помеху этому броску атаки','должен держать щит');assert.doesNotMatch(selected(3710).russian,/союзник/);
has(3711,'дважды использует Лживые обещания','одно использование Лживых обещаний использованием Колдовства');
has(3712,'Мудрости Сл 15','18 (4d8)','очарована на 1 минуту','половину урона и не очарована','заклинаний пустакама школы Очарования','конце каждого своего хода');
has(3713,'15 футов','до половины своей скорости','не вызывая провоцированных атак','5 футов','сам становится целью атаки');assert.doesNotMatch(selected(3713).russian,/автоматически попадает/);
has(3714,'три атаки Рапирой или Лёгким арбалетом');has(3715,'9 (1d8+5)','7 (2d6) урона ядом','Телосложения Сл 16','до конца своего следующего хода');
has(3716,'30 футов','следующий бросок атаки','до начала своего следующего хода','атака оружием','9 (2d8)');
has(3717,'в пределах 5 футов','тусклом свете или темноте','видимое свободное пространство','30 футов','Место назначения также');
has(3718,'четыре атаки','две атаки Когтем','не получает никаких преимуществ','короткого или продолжительного отдыха','Снятие проклятия');
has(3719,'Уход в иной мир','только на себя','не может этим действием изгнать существо против его воли');
has(3720,'Если цель видит ракшаса','Харизмы Сл 18','конце каждого своего хода','не более трёх');assert.doesNotMatch(selected(3720).russian,/Мудрости/);
has(3721,'всё, что носит или несёт','примерно того же размера','гуманоидного телосложения','бонусным действием или погибает','физической проверки','действием осмотреть','проверке Интеллекта (Расследование) Сл 25');assert.doesNotMatch(selected(3721).russian,/спасброс/);
has(3722,'две атаки Ударом молнии');has(3723,'14 (4d6)','не может совершать реакции до начала следующего хода рамага');
has(3724,'Печать врат','60 футов','внутри этой области или в неё','Харизмы Сл 15','автоматически не срабатывают','пока находятся в области','1 час','концентрацию');
has(3725,'видимых свободных пространствах','100 футов от себя','непрозрачные','немедленно','1 минуту','концентрацию');
has(3726,'60 футов','Если в месте назначения находится существо','Интеллекта Сл 13','При провале рамаг меняется','при успехе рамагу не удаётся','При любом исходе');assert.doesNotMatch(selected(3726).russian,/свободное пространство/);
has(3727,'Телосложения Сл 15','одну степень истощения','двух продолжительных отдыхов подряд','Малое восстановление','от одной степени истощения после каждого');
has(3728,'три Роя крыс','немедленно','60 футов','занятых другими существами','1 час или до его смерти');assert.doesNotMatch(selected(3728).russian,/бонусным/);
has(3729,'наносит урон','часть роя','восстанавливает хиты','урону, который он нанёс');assert.doesNotMatch(selected(3729).russian,/временные хиты/);
has(3730,'Телосложения Сл 13','крысиная чума','Больные крысы','по выбору мастера');has(3731,'досягаемость 0 фт.','7 (2d6)','3 (1d6)','Телосложения Сл 9','по выбору мастера');
has(3732,'1 колющего урона','14 (4d6)','Мудрости Сл 14','на 1 раунд','случайно выбранного союзника');assert.equal(selected(3732).russianName,'Рога');
has(3733,'До шести','которые слышат','Харизмы Сл 14','Смятение','1 минуты');has(3734,'которое слышит','Мудрости Сл 14','союзника','боеприпас или ячейка заклинания','автоматически промахивается');
has(3735,'Рогами или Раздражающим стрекотанием','Сеющей раздор болтовни');
has(3736,'не более четырёх видимых','Харизмы Сл 14','раздражение на 1 минуту','тратить действие','союзников','пустяковому поводу');assert.doesNotMatch(selected(3736).russian,/Смятение/);
has(3737,'видимое рататоску','5 футов от себя','Мудрости Сл 14','вместо рататоска атакует');assert.doesNotMatch(selected(3737).russian,/слышит/);
has(3738,'не является рататоском','Харизмы Сл 15','все броски атаки с помехой','до начала следующего хода');
has(3739,'обе атаки Коротким мечом','бонусным действием автоматически','4 (1d8)');has(3740,'нынешнего нанимателя','+2 к КД','5 футов');assert.doesNotMatch(selected(3740).russian,/щит|видит/);
has(3741,'каждому существу','10 футов','Мудрости Сл 13','опутано','до конца следующего хода крысолюда-колдуна');assert.doesNotMatch(selected(3741).russian,/магическую тьму|магическая тьма/);
has(3742,'Телосложения Сл 14','7 (2d6) урона ядом','в конце каждого продолжительного отдыха','Истощение длится до завершения продолжительного отдыха после излечения','преуспевшее в двух спасбросках');assert.doesNotMatch(selected(3742).russian,/подряд|от одной степени/);
has(3743,'2d4 Крыс','1d4 Гигантских крыс','1 Рой крыс','1d4 раунда','устным приказам','бонусным действием');
has(3744,'дружественная','начинает свой ход','5 футов','цель погибает','временные хиты','оставшимся хитам цели');assert.doesNotMatch(selected(3744).russian,/восстанавливает хиты/);
has(3745,'15 футов','Ловкости Сл 13','14 (4d6)','половину');has(3746,'досягаемость 5 фт.','9 (2d8)','4 (1d8)');
const glossary=read('docs/localization/rpg-glossary-ru.json');for(const c of review.newGlossaryConcepts){const row=selected(c.sourceIndex);assert.ok(row.english.toLowerCase().includes(c.englishSurface));assert.ok(row.russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===row.sourceSha256));}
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
