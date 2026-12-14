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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-fourteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 33);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 13);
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
assert.equal(review.existingDependencies.length,25);const formatNegatives=0;
has(4646,'может использовать Парализующий взгляд','Затем','четыре атаки Щупальцем');has(4647,'видимое ему существо','60 футов','Мудрости Сл 19','парализована на 1 минуту','в конце каждого своего хода','или эффект на ней оканчивается','этого урочара','24 часа');has(4648,'Каждое существо, схваченное урочаром','Силы Сл 19','36 (8d8)','не может дышать, пока захват не окончится','половину урона и по-прежнему может дышать');has(4649,'надетым и несомым снаряжением','до 30 футов','видимое ему свободное пространство','действие Скрыться','больше не схвачены и не телепортируются вместе с ним');
has(4650,'30 футов','видящее световой узор','Мудрости Сл 15','21 (6d6)','ошеломлено на 1 минуту','половину урона и не ошеломлено','в конце каждого своего хода','любой урон','другое существо действием растормошит');assert.equal(selected(4650).russianName,'Гипнотическое сияние (перезарядка 5-6)');
has(4651,'2 атаки Укусом или 1 атака Укусом и 1 атака Ядовитым сдавливанием');has(4652,'12 (2d8+3)','Сл высвобождения 15','цель опутана','10 (3d6)','в начале каждого своего хода','по другой цели','Каждый раз','Телосложения Сл 15','Болезнью уруси');has(4653,'одну атаку Скипетром меджая и одну атаку Хопешем');has(4654,'две атаки Наббутом');has(4655,'12 (2d6 + 5)','13 (3d8)','Телосложения Сл 16','проклята Могильной скверной','Скорость проклятой цели уменьшена вдвое','3 (1d6)','каждые прошедшие 24 часа','до 0','тело превращается в пыль','Снятие проклятия');assert.doesNotMatch(selected(4655).russian,/продолжительный отдых/);
has(4656,'двух Гигантских ядовитых змей','союзники ушабти','устным приказам','на 1 час','ушабти не погибнет','одну или обеих бонусным действием','вновь образуют наручи');has(4657,'Одно видимое','60 футов','Силы Сл 16','до 30 футов','в том числе вверх','опутана до начала следующего хода ушабти');
has(4658,'может использовать Лишающее дыхания присутствие','Затем','две атаки Хопешем и одну атаку Скипетром меджая');has(4659,'выбранное ушабти существо','30 футов','осознающее его присутствие','Телосложения Сл 18','9 (2d8)','не может говорить или дышать на 1 минуту','в конце каждого своего хода','или эффект на нём оканчивается','этого ушабти','24 часа');has(4660,'30 футов','Телосложения Сл 18','49 (11d8)','половину этого урона','не может дышать из-за Лишающего дыхания присутствия','с помехой','на 5 или больше','одну степень истощения','Гуманоид, убитый этим эффектом','1d4 часа','мумией','не вернут к жизни или его тело не уничтожат','не более пяти мумий');has(4661,'дальше 5 футов','перемещается в пространство в пределах 5 футов','одну атаку Хопешем');assert.doesNotMatch(selected(4661).russian,/покидает|удаляется/);
has(4664,'15-футовым конусом','Телосложения Сл 13','на 1d4 раунда');assert.doesNotMatch(selected(4664).russian,/в конце каждого/);has(4665,'30 футов','Харизмы Сл 12','эффекту заклинания Смятение','на 1d4 раунда','При успешном спасброске','24 часа');has(4666,'6 (1d6 + 3)','Телосложения Сл 13','отравлена на 1 минуту','в начале каждого своего хода','спасброске Мудрости Сл 13','тратит действие','в конце каждого своего хода');has(4667,'видимое валькрунгу','целью рукопашной атаки оружием','Ловкости Сл 13','случайное свободное пространство','5 футов','не может использовать эту реакцию','с тяжёлым или двуручным оружием');assert.doesNotMatch(selected(4667).russian,/попадает/);
has(4673,'может использовать Взгляд рока','Затем','две атаки Длинным мечом и одну атаку Копьём или три атаки Сияющим зарядом');has(4674,'видимому ей существу','60 футов','Мудрости Сл 16','испугана на 1 минуту','в конце каждого своего хода');assert.doesNotMatch(selected(4674).russian,/24 часа/);has(4675,'другого существа','21 (6d6)','любого проклятия, болезни, яда, слепоты или глухоты');has(4676,'дружественного существа','видимого валькирии','в её Ауре доблести','до 0 во время рукопашного боя','в Гладиатора','в течение 1 минуты','как минимум трёх существ до 0','в Эйнхерия','не более двух существ в час');
has(4679,'одну атаку Шипастым языком','схваченной им цели Среднего или меньшего размера','При попадании','захват оканчивается','ослеплена и опутана','полное укрытие','10 (3d6)','в начале каждого хода валловекса','только одно существо','за один ход','15 или больше урона','Телосложения Сл 15 в конце этого хода','в пределах 5 футов','10 футов перемещения','ничком');
has(4680,'радиусом 40 футов','водоём, которого касается','1 час','Гуманоид или зверь','Телосложения Сл 15','только одного головастика','в конце каждого продолжительного отдыха','Силы хозяина уменьшается на 1d4','продолжительного отдыха после исцеления болезни','до 0','из трупа появляется валловекс','в трёх спасбросках или болезнь исцелена магией');assert.doesNotMatch(selected(4680).russian,/подряд|последовательн/);
has(4682,'120 футов','радиусе 20 футов','огибая углы','Ловкости Сл 15','21 (6d6)','половину урона');assert.doesNotMatch(selected(4682).russian,/150|8d6/);has(4683,'живое существо или растение','30 футов','Телосложения Сл 15','36 (8d8)','половину урона','Существа-растения','с помехой и получают максимальный урон','Немагическое растение погибает');
has(4686,'может использовать Леденящий взгляд','две атаки','только одна','Укусом');has(4687,'согласное существо','схваченное вампиром-патрицием, недееспособное или опутанное','7 (1d6 + 4)','7 (2d6)','полученного урона некротической энергией','восстанавливает столько же хитов','продолжительный отдых','до 0','погребённый в земле','следующей ночью','Отродьем вампира');has(4688,'видимого ему гуманоида','30 футов','Если цель видит патриция','Харизмы Сл 17','парализована от страха до конца своего следующего хода');assert.doesNotMatch(selected(4688).russian,/испугана|1 минуту/);has(4689,'4d6 охотничьих псов','Мастифа','На открытом воздухе','4d6 охотничьих хищных птиц','Кровавого ястреба','1d4 раунда','устным приказам','1 час','патриций не погибнет','бонусным действием');has(4690,'Чарующий взгляд','две атаки','только одна','Укусом');
for(const i of[4662,4663,4668,4669,4670,4671,4672,4677,4678,4681,4684,4685])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);const oldSpear=review.existingDependencies.find(x=>x.sourceIndex===4669);assert.ok(oldSpear.english.includes('reach 10 ft.'));assert.ok(oldSpear.russian.includes('11 (2d10)'));const shield=review.existingDependencies.find(x=>x.sourceIndex===4684);assert.equal(shield.russianName,'Щит (1-й уровень; В, С)');
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,1);for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[['Tomb Taint','Могильная скверна'],['Urushi Blight','Болезнь уруси'],['Giant Poisonous Snake','Гигантская ядовитая змея'],['Einherjar','Эйнхерий'],['Blight','Усыхание'],['Confusion','Смятение']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
