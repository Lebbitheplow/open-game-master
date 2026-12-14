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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 42);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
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
assert.equal(review.existingDependencies.length,18);let formatNegatives=0;
has(4106,'две атаки Ударом','Колокольный звон');has(4107,'один из следующих','Дыхание осколками','15-футовым конусом','Ловкости Сл 13','18 (4d8)','Ядовитое дыхание','Телосложения Сл 13','отравлено на 1 минуту','в конце каждого своего хода');
{const row=selected(4107),items=row.russian.split('\n').filter(x=>x.startsWith('- '));assert.equal(items.length,2);assert.ok(items[0].includes('18 (4d8)'));assert.doesNotMatch(items[1],/урона/);for(const bad of [{...row,slug:'authored-choice'},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawSha256:'0'.repeat(64)}},{...row,russian:row.russian.replace('\n'+items[0],'')},{...row,russian:row.russian.replace(items[0]+'\n'+items[1],items[1]+'\n'+items[0])}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}}
has(4108,'две атаки Картикой','одну атаку Картикой и одну Укусом');has(4109,'16 (2d10 + 5)','до 0','убивает цель','голову');assert.doesNotMatch(selected(4109).russian,/ha/);
has(4110,'15 футов','Силы Сл 16','13 (3d8)','сбито с ног','половину урона');has(4111,'40 футов','Харизмы Сл 15','испугано на 1 минуту','в конце каждого своего хода','11 (2d10)','при провале','при успехе');assert.doesNotMatch(selected(4111).russian.split('Существо может повторять')[0],/11|психического урона/);
has(4112,'30-футовом конусе','Силы Сл 15','27 (6d8)','на 10 футов','сбито с ног');
has(4113,'Манящий шёпот','затем','три атаки Шипами или Психическим хлыстом');has(4114,'16 (4d6+2)','гуманоид','Телосложения Сл 19','Болезнью рабства','особенность Болезнь рабства');
has(4115,'всем гуманоидам','120 футов','Мудрости Сл 19','очарована на 1 минуту','недееспособно','дальше 5 футов','кратчайшим путём','коснуться','не избегает провоцированных атак','перед тем, как войти','отличного от синстара','в конце каждого своего хода','Преуспевшее в спасброске','этого синстара','24 часа');assert.doesNotMatch(selected(4115).russian,/эффект.*оканчивается.*или.*спасброске/);
has(4118,'15 футов','Ловкости Сл 13','10 (3d6)','парализовано до конца своего следующего хода','половину');
has(4119,'Гарпия','две атаки Когтем');has(4120,'гуманоид и великан','300 футов','Мудрости Сл 12','продолжает песню бонусным действием','недееспособно','игнорирует песни других гарпий','провоцированных атак и опасностей','каждый раз, когда получает урон','перед тем, как войти','или эффект на нём оканчивается','любой гарпии','24 часа');assert.doesNotMatch(selected(4120).russian,/в конце каждого|отличного от/);
has(4121,'две атаки Неумолимыми нитями');has(4122,'27 (5d8 + 5)','до 0','один спасбросок от смерти','каждое попадание','три или больше раз','немедленно погибает','продолжительного отдыха');assert.doesNotMatch(selected(4122).russian,/с помехой|короткого отдыха/);
has(4123,'Мудрости Сл 18','случайным союзником','вместо неё','и наоборот','только с одним другим','одно из затронутых существ не получит уровень','Полным исцелением','Пиром героев');
has(4124,'60-футовый конус','55 (10d10)','Мудрости Сл 18','более чем на одну цель','между целями, провалившими спасбросок');
has(4125,'три атаки Неумолимой нитью','две атаки','по одному существу','Телосложения Сл 17','помеху на следующий спасбросок от смерти','короткого отдыха','до трёх следующих спасбросков');assert.doesNotMatch(selected(4125).russian,/немедленно погибает|уже провалила|продолжительного отдыха/);
has(4126,'60-футовом конусе','Мудрости Сл 17','55 (10d10)','хотя бы на одно существо','недееспособность или отравление','между всеми существами, провалившими спасбросок');has(4127,'Мудрости Сл 17','выбранным случайно','вместо неё','и наоборот','только с одним другим','Полное исцеление, Пир героев или подобной магией');assert.doesNotMatch(selected(4127).russian,/получит уровень|Сл 18/);
has(4128,'снаряжением','30 футов','видимое ей свободное пространство','бонусное действие','в начальной и конечной точках');has(4129,'4-го уровня или ниже','нацелено только на неё','преуспевает в спасброске на 5 или больше','отражается обратно','уровень ячейки','Сл спасброска','бонус атаки','базовую характеристику');
has(4130,'в пределах досягаемости','промахивается рукопашной атакой','по скелету или существу в пределах 5 футов','по атакующему','реакции','должен держать длинный меч');assert.doesNotMatch(selected(4130).russian,/держать щит/);
has(4131,'Укусом','Хвостом','двум разным целям');has(4132,'25 (3d12 + 6)','Сл высвобождения 17','другое существо','с преимуществом');assert.doesNotMatch(selected(4132).russian,/Большого|Среднего/);
has(4133,'7 (1d6 + 4)','хотя бы на 20 футов прямо к цели','Силы Сл 14','сбита с ног');for(const i of [4134,4135])has(i,'27 (5d6 + 10)','половина этого урона','орда окровавлена');has(4136,'видимое скелету существо','попадает','может','одну атаку Коротким мечом или Коротким луком');
has(4137,'Телосложения Сл 10','парализована на 1d4 раунда','Кроме того','прикрепляется к цели','не может кусать другое','автоматически попадает','проверка Силы Сл 11','5 (1d4 + 3) рубящего урона','иммунитет к яду','24 часа');assert.doesNotMatch(selected(4137).russian,/действием.*снять/);
has(4138,'Телосложения Сл 10','парализована до конца своего следующего хода','При успехе','эта летучая мышь','24 часов');assert.doesNotMatch(selected(4138).russian,/1d4 раунда|прикрепляется|автоматически попадает/);
has(4139,'ниже половины максимума','под землёй или снаружи ночью','инициативы 20 следующего раунда','1d6','не находятся под её контролем','защищают её');
has(4140,'две атаки Когтем и одну атаку Жалом');has(4141,'6 (1d8 + 2)','5 (1d10)','Сл высвобождения 12','два когтя','одну цель');assert.doesNotMatch(selected(4141).russian,/Среднего|опутан/);
for(const i of [4142,4146])has(i,'30 футов','5 футов','18 (4d8)','Ловкости Сл 14');has(4143,'одну атаку Жвалами и одну атаку Жалом или две атаки Жалом');has(4144,'5 (1d4 + 2)','9 (2d8)','Среднего или меньшего','Сл высвобождения 12','существо опутано','другой цели');
has(4145,'Зверя Большого или меньшего размера с экзоскелетом','5 футов','Телосложения Сл 14','отравлена, пока','Каждые 24 часа','7 (2d6)','максимум её хитов уменьшается на эту величину','продолжительного отдыха после того, как вселенец покинет её','до 0','погибает','контроль над телом','двух спасбросках подряд','этого вселенца','24 часа');
has(4147,'15-футовым конусом','Телосложения Сл 13','14 (4d6)','до 0, погибает');has(4148,'15 футов','5 футов','Ловкости Сл 13','7 (2d6)');has(4149,'одну атаку Укусом и одну атаку Ударом','обе атаки','одному гуманоиду','Телосложения Сл 12','Апокалиптическим грибком','см. врезку');
assert.deepEqual(review.existingDependencies.filter(x=>[4116,4117,4150].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4116,4117,4150]);
const glossary=read('docs/localization/rpg-glossary-ru.json');for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}assert.ok(glossary.entries.some(x=>x.english==='apocalyptic fungus'&&x.russian==='Апокалиптический грибок'));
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
