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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-tenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 36);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 28);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 15);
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
assert.equal(review.existingDependencies.length,12);let formatNegatives=0;
has(4466,'40-футовым конусом','39 (6d12)','Телосложения Сл 17');has(4467,'10 футов','7 (2d6)','в начале хода туэллая','защищающие от холода','Рассеивания магии','+5','20 футов','Немагическое пламя','в начале его хода');
has(4468,'100 футов','способная слышать','Мудрости Сл 14','в начале своего следующего хода бросает 1d8','в конце каждого своего хода','провал означает','в начале следующего хода','1d8 урона плюс модификатор Силы предметом в руке','ближайшую цель','выбирает случайную');assert.doesNotMatch(selected(4468).russian,/1 минуту|колющего|рубящего|дробящего/);
{const row=selected(4468),lines=row.russian.split('\n'),rows=lines.filter(x=>x.startsWith('|'));assert.equal(rows.length,6);assert.deepEqual(rows.slice(2).map(x=>x.split('|')[1].trim()),['1','2-4','5-6','7-8']);for(const bad of[{...row,slug:'authored-wind'},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawSha256:'0'.repeat(64)}},{...row,russian:row.russian.replace('\n'+rows[5],'')},{...row,russian:row.russian.replace(rows[2]+'\n'+rows[3],rows[3]+'\n'+rows[2])}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}}
has(4469,'Сфера радиусом 50 футов','слабо заслонена','с помехой проверки Мудрости (Внимательность)','на зрение или слух','труднопроходимой местностью','10 минут','перемещается вместе с туэллаем');assert.doesNotMatch(selected(4469).russian,/сильно заслонена/);has(4470,'60-футовым конусом','Ловкости Сл 17','49 (14d6)','половину');assert.doesNotMatch(selected(4470).russian,/Телосложения/);
has(4471,'видимое головорезу','5 футов','Ловкости Сл 12','При провале','2 (1d4)');assert.doesNotMatch(selected(4471).russian,/к попаданию|половину/);has(4474,'одну цель','60 футов','Ловкости Сл 12','28 (8d6)');
has(4475,'Великаны-турсиры','руну Турс','оружие','1d8','до начала своего следующего хода','один час или три попадания','раньше');has(4476,'Когда турсир попадает этим оружием','9 (2d8)','до начала своего следующего хода','1 минуту');assert.doesNotMatch(selected(4476).russian,/один час|три попадания/);
has(4477,'три атаки, не более одной','Сетью','Подтягивание вместо двух атак Когтем');has(4478,'13 (2d8 + 4) дробящего','Сл высвобождения 15','два когтя','только одну цель');has(4479,'20/60 фт.','Большого или меньшего','не действует на бесформенных','Огромного или большего','действием','проверку Силы Сл 15','себя или другое существо','досягаемости','КД 13','15 рубящего','не причиняя ему вреда','уничтожает сеть');
has(4480,'опутанное его сетью','до 20 футов по прямой','в конце этого подтягивания','10 футов','бонусным действием','Когтем');has(4481,'становится целью рукопашной атаки оружием','Ловкости Сл 16','промахивается','должна быть пустая сеть');
has(4483,'обе атаки попадают по одному существу','в начале своего следующего хода','Телосложения Сл 13','теряет 5 (2d4) хитов');assert.doesNotMatch(selected(4483).russian,/каждого|урона/);has(4484,'9 (1d10+4)','Ловкости Сл 14','теряет 5 (1d10) хитов','в начале каждого своего хода','Любое существо может действием','проверке Мудрости (Медицина) Сл 12','магическое исцеление');
has(4485,'25 (3d10 + 9)','Большого или меньшего','Ловкости Сл 18','21 (6d6)','30 или больше урона за один ход','Телосложения Сл 20 в конце этого хода','всех проглоченных','10 футов','20 футов перемещения');has(4486,'18 (2d8 + 9)','Силы Сл 18','до 10 футов','сбита с ног');
has(4487,'до своей скорости плавания','не провоцируя атак','шириной 30 футов, длиной 120 футов и высотой 30 футов','транспортные средства Громадного или меньшего','до 100 футов','50 процентов');assert.doesNotMatch(selected(4487).russian,/урона|спасбросок/);
has(4488,'90-футовым конусом','Телосложения Сл 18','45 (10d8) урона звуком','оглохло на 1 минуту','в конце каждого своего хода','внутри этого транспортного средства','даже находящееся вне области рёва','иначе получает половину урона');
has(4489,'52 (7d12 + 7)','Сл высвобождения 21','не может кусать другое','с преимуществом');has(4490,'46 (6d12 + 7)','двойной урон предметам, транспортным средствам и конструктам');has(4491,'46 (6d12 + 7)','Силы Сл 21','15 футов','сбита с ног');has(4492,'90-футовым конусом','Телосложения Сл 20','52 (15d6) урона огнём');has(4493,'90 футов','Ловкости Сл 17','35 (10d6) урона электричеством');assert.equal(selected(4493).russianName,'Гроза (1/день)');has(4494,'попадают провоцированной атакой','атаку Хвостом');
has(4499,'Под водой','90 футов','огибают углы','сильно заслонена','до конца следующего хода кракена','сильное течение','в момент появления облака, кроме кракенов','Телосложения Сл 24','27 (5d10)','отравлено на 1 минуту','в конце каждого своего хода');has(4500,'10 минут','По истечении 10 минут','1 час','5 миль');has(4501,'снаружи и погода штормовая','три молнии','каждая из которых поражает отдельную цель','120 футов','Ловкости Сл 24','28 (8d6)');
has(4502,'Большого или меньшего','схваченное кракеном','до 60 футов по прямой','Цель падает ничком','21 (6d6)','другое существо','спасбросок Сл 26','Характеристика этого спасброска в источнике не указана');assert.doesNotMatch(selected(4502).russian,/Ловкости/);
has(4505,'21 (3d8 + 8)','Огромного или меньшего','Ловкости Сл 18','21 (6d6)','30 или больше урона за один ход','Телосложения Сл 15 в конце этого хода','всех проглоченных','10 футов','20 футов перемещения');has(4506,'две атаки Укусом или одну атаку Укусом и одну атаку Сдавливанием','заменить одну атаку Укусом','Проглатывания');
has(4507,'одну атаку Укусом по схваченной ею цели Огромного или меньшего','При попадании','захват оканчивается','21 (6d6)','30 или больше урона за один ход','Телосложения Сл 15','всех проглоченных','20 футов перемещения');assert.doesNotMatch(selected(4507).russian,/Ловкости Сл 18|автоматически попадает/);
has(4508,'две атаки, не более одной','Струёй пламени');has(4509,'12 (1d10+7)','При критическом попадании','внутрь горящего брюха');has(4510,'видимую ему точку','100 футов','Все цели в пределах 10 футов','22 (4d10)','Ловкости Сл 16');assert.ok(!selected(4498));
assert.deepEqual(review.existingDependencies.filter(x=>[4472,4473,4482,4495,4496,4497,4503,4504].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4472,4473,4482,4495,4496,4497,4503,4504]);
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,1);for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[['Thunder','Звук'],['Perception','Внимательность'],['Medicine','Медицина']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
