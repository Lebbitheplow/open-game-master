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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-twelfth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 44);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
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
assert.equal(review.existingDependencies.length,30);const formatNegatives=0;
has(4556,'Укусом и Когтями');has(4557,'4 (1d4 + 2)','Телосложения Сл 12','заражается Зловонием троглодита');assert.doesNotMatch(selected(4557).russian,/отравлена до начала|1 час/);
has(4558,'Три атаки Ударом или Водяным выбросом','две атаки Ударом попадают','Большого или меньшего','Силы Сл 15','до 15 фт.','свободное пространство, видимое троллю','сбита с ног');has(4559,'длиной 30 футов и шириной 10 фт.','28 (8d6)','до 15 фт.','Силы Сл 15','половину урона и не оттолкнуто','до начала следующего хода тролля','приближающееся к троллю','2 фута перемещения за каждый 1 фут','под водой','спасбросок с помехой','4 фута перемещения за каждый 1 фут');
has(4560,'Одна атака Укусом и две атаки Когтями','заменить атаку Укусом атакой Липким языком');has(4561,'7 (1d6+4)','20 фт.','Силы Сл 14','до 15 фт.');has(4562,'14 (2d8+5)','7 (2d6)','Телосложения Сл 15','отравлена на 1 минуту','не может восстанавливать хиты','в конце каждого своего хода');has(4563,'30-футовым конусом','28 (8d6)','Телосложения Сл 15','половину урона и не отравлено','не может восстанавливать хиты','в конце каждого своего хода');
has(4564,'Две атаки Укусом и две Когтем','одну атаку Когтем Метанием конечности','не получает помеху','5 футов','из других источников');has(4565,'до половины своей скорости','одну атаку Укусом','видимому','половине нанесённого урона');assert.equal(selected(4565).russianName,'Голодное неистовство (52 хита или меньше)');assert.doesNotMatch(selected(4565).russian,/временные хиты|не провоцируя/);
has(4566,'Пометить врага','две атаки Броском пламени или три атаки Посохом');has(4567,'3 (1d6)','4 (1d8)','2 руками');has(4568,'видимое шаману','60 футов','Мудрости Сл 13','магическим огнём на 1 минуту','действие Скрыться','становиться невидимым','В следующий раз, получая урон','7 (2d6)','огонь оканчивается');has(4569,'Когда шаман получает урон','5 футов','Ловкости Сл 13','7 (2d6)','Затем','30 футов','видимое ему свободное пространство');assert.equal(selected(4569).russianName,'Огненный побег (2/день)');
has(4570,'Одна атака Двуручным мечом и две атаки Ударом или три атаки Метательным топором');has(4571,'5 фт.','промахивается','рукопашной атакой','Силы Сл 15','сбит с ног');assert.doesNotMatch(selected(4571).russian,/урона|попадает/);has(4572,'Две атаки Когтем или Стихийным выбросом');has(4573,'16 (3d8+3)','вне колдовской ярости','12 (2d8+3)','во время колдовской ярости');has(4574,'14 (3d6+4)','холодом, огнём, электричеством или звуком','по выбору троллькина');assert.equal(selected(4574).russianName,'Стихийный выброс (только во время колдовской ярости)');
{const row=selected(4575),old=review.existingDependencies.filter(x=>x.sourceIndex===4575);assert.equal(old.length,1);assert.equal(old[0].registryKey,row.registryKey);assert.equal(old[0].russian,row.russian,'Keep the approved complete Russian spellcasting paragraph byte-exact');assert.equal(old[0].russianName,row.russianName);assert.ok(row.english.includes('thunderwave3/day'));assert.ok(row.english.includes('firebal1/day'));assert.ok(old[0].english.includes('call lightning, fireball'));has(4575,'без материальных компонентов','Харизма','15','Неограниченно: «Волна грома»','По 3 раза в день каждое: «Призыв молнии», «Огненный шар»','1 раз в день: «Огненный щит»');}
has(4576,'1 минуты','с помехой спасброски Мудрости','скорость полёта 60 футов','бонусным действием','опускается на 60 футов за раунд','на твёрдую поверхность','продолжать концентрацию');assert.equal(selected(4576).russianName,'Колдовская ярость (3/день)');
has(4577,'три рукопашные атаки','две Когтем и одну Укусом или две Боевым топором и одну Ручным топором','две дальнобойные атаки');has(4578,'8 (1d8 + 4)','9 (1d10 + 4)','двумя руками','исключает использование Ручного топора');has(4579,'Не более трёх союзников','слышащих','30 футов','реакцией','рукопашной атаке');assert.doesNotMatch(selected(4579).russian,/преимуществом|видимых|атаку оружием/);
has(4580,'не более трёх видимых ему троллькинов','с преимуществом броски атаки и спасброски','до конца следующего хода шамана','10 временных хитов');assert.doesNotMatch(selected(4580).russian,/30 футов/);has(4581,'две атаки Копьём или Длинным луком');has(4582,'одну атаку Укусом и две атаки Когтем или три атаки Ручным топором','заменить одну атаку Когтем атакой Боевым топором');has(4583,'трём дружественным существам','видит в пределах 30 футов','реакцией','одну атаку оружием с преимуществом');assert.doesNotMatch(selected(4583).russian,/слышащ|рукопашной/);
has(4584,'Три атаки Тесаком пожирателя или Некротическим зарядом','одну атаку Вытягиванием жизни');has(4585,'17 (3d8+4)','Максимум хитов','полученного урона','Телосложения Сл 16 предотвращает уменьшение максимума хитов','продолжительный отдых','до 0');assert.doesNotMatch(selected(4585).russian,/половину урона/);has(4587,'6 (1d8+2)','Силы Сл 12','сбита с ног');
has(4588,'действием','40 футов','кроме создателя тульпы','Мудрости Сл 13','до конца своего следующего хода и проклято','Интеллектом 5 или ниже нельзя проклясть','завершая продолжительный отдых','за три дня','собственную тульпу');
has(4589,'не все хиты','15 футов','Телосложения Сл 14','21 (6d6) урона кислотой','ближайшее видимое существо','предпочитая рукопашные атаки дальнобойным или магическим','атакует предмет','предметы меньше себя','не потеряет сознание','не восстановит все хиты','Малым восстановлением');assert.doesNotMatch(selected(4589).russian,/1 минуту|в конце каждого/);
has(4590,'13 (3d6 + 3)','10 (3d6) урона электричеством','Сл высвобождения 13','цель опутана','не может использовать эту атаку по другим целям','Среднего или меньшего','перемещается вместе с ней');assert.doesNotMatch(selected(4590).russian,/в начале каждого/);has(4591,'длиной 20 футов и шириной 5 футов','Телосложения Сл 13','отравлено на 1 минуту','на 5 или больше','теряет сознание на ту же длительность','в конце каждого своего хода');assert.doesNotMatch(selected(4591).russian,/урона|растормош/);
has(4592,'одну атаку Рогами и одну атаку Наэлектризованными щупальцами');has(4593,'14 (3d6 + 4)','Среднего или меньшего','Сл высвобождения 13','14 (4d6) урона электричеством в начале каждого своего хода','по другой цели');has(4594,'21 (6d6)','Телосложения Сл 13','половину урона и не отравлено','без сознания, пока отравлено таким образом','если получает урон','действием растормошит','в конце каждого своего хода');
has(4595,'две атаки Длинным мечом Нифльхейма');has(4596,'7 (1d6 + 4)','10 (3d6)','до конца следующего хода твейрхерьяра','Огонь фей','только твейрхерьяр','не поглощается его Длинным мечом Нифльхейма');assert.equal(review.existingDependencies.filter(x=>x.sourceTitle==='Niflheim Longsword').length,2,'Action and trait with the same heading have distinct full definitions');
has(4597,'одно видимое','30 футов','Если существо видит','Мудрости Сл 15','на 1 минуту','Пока существо испугано, оно парализовано','в конце каждого своего хода');assert.doesNotMatch(selected(4597).russian,/24 часа/);has(4598,'12 (2d6 + 5)','Сл высвобождения 16','цель опутана','не может атаковать Когтями другую цель');has(4599,'одну атаку Укусом и одну атаку Хвостом','не может совершить обе атаки по одной цели');has(4600,'31 (4d12+5)','Большого или меньшего','Сл высвобождения 16','цель опутана','не может кусать другую цель');
assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===4586).length,1);const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,1);for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[['Thunder','Звук'],['Thunderwave','Волна грома'],['Call Lightning','Призыв молнии'],['Fireball','Огненный шар'],['Fire Shield','Огненный щит'],['Faerie Fire','Огонь фей']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
