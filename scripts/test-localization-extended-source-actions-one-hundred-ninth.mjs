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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-ninth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 20);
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
assert.equal(review.existingDependencies.length,18);let formatNegatives=0;
has(4421,'две атаки Призрачными укусами');has(4422,'14 (4d6) урона холодом','9 (2d8)','7 (2d6) урона холодом','4 (1d8)','не больше половины хитов');has(4423,'15 футов','способное слышать','спасбросок Телосложения Сл 15','35 (10d6)','испугано на 1 минуту','на 5 или больше','одну степень истощения','спасбросок Мудрости Сл 15 в конце каждого своего хода');
has(4424,'11 (2d6 + 4)','Большого или меньшего','Сл высвобождения 14','цель опутана','не может атаковать Ударом другие цели');has(4425,'схваченное','Силы Сл 14','21 (5d6 + 4)','половину');has(4426,'обе атаки попадают','Среднего или меньшего','Сл высвобождения 13');has(4427,'в своём пространстве или схваченное','21 (6d6)','Ловкости Сл 13','половине полученного целью урона','не является конструктом или нежитью');
has(4428,'одну атаку Укусом и одну атаку Когтем');has(4429,'10 (2d6 + 3)','не являющееся эльфом или нежитью','Телосложения Сл 11','парализована на 1 минуту','в конце каждого своего хода');has(4430,'квадрате со стороной 10 футов','5 футов','Ловкости Сл 13','источника огня','урон огнём','3 (1d6) раунда','действие на тушение','5 (1d10)','в этой области или если к началу хода покрыто горящей смолой');
has(4431,'две атаки Ложноножкой','обе атаки попадают по одной цели','Липкое положение');has(4432,'14 (4d6) урона некротической энергией','Ловкости Сл 14','покрыта смолой','Липкое положение');has(4433,'Ужасающее присутствие. Затем','одну атаку Укусом, четыре атаки Когтем и одну атаку Шипастым хвостом или пять атак Плевком кислотой');
has(4434,'36 (4d12+10)','Если цель — существо','Ловкости Сл 27','ослеплено и опутано','полное укрытие','42 (12d6)','в начале каждого хода тараска','60 или больше урона за один ход от существа внутри него','Телосложения Сл 20 в конце этого хода','всех проглоченных существ','10 футов','20 футов перемещения');assert.doesNotMatch(selected(4434).russian,/Большого или меньшего|схвачена/);
has(4436,'15-футовым конусом','21 (6d6)','отравлено на 1 минуту','Телосложения Сл 14','половину урона и не отравлено','в конце каждого своего хода');
has(4439,'критическое попадание','Среднего или меньшего','ниже половины максимума','Телосложения Сл 15','мгновенно погибает','иммунитет к колющему урону, не имеет головы или не нуждается в ней');has(4440,'30-футовым конусом','Мудрости Сл 15','21 (6d6)','недееспособно на 1 минуту','на 5 или больше','кратковременному безумию','в конце каждого своего хода','оканчивая на себе состояние недееспособности');assert.doesNotMatch(selected(4440).russian,/оканчивая.*безумие/);
has(4441,'17 (3d8 + 4)','9 (2d4 + 4)','Сл высвобождения 14','Телосложения Сл 15','ошеломлена до конца своего следующего хода');has(4442,'две атаки Укусом','обе атаки попадают','Среднего или меньшего','спасброске Силы Сл 15','9 (2d8)','Сл высвобождения 15','цель опутана','не может кусать другую цель');assert.doesNotMatch(selected(4442).russian,/ошеломлена|Сл 14/);
has(4443,'12 (4d4 + 2)','5 футов от цели','Ловкости Сл 13','5 (2d4)');assert.doesNotMatch(selected(4443).russian,/половину/);has(4444,'14 (3d6 + 4)','Телосложения Сл 12','7 (2d6)','в начале своего следующего хода');assert.doesNotMatch(selected(4444).russian,/каждого/);
has(4445,'Две атаки Ударом или две атаки Изменением плоти');{const row=selected(4446),items=row.russian.split('\n').filter(x=>x.startsWith('- '));assert.equal(items.length,3);for(const bad of[{...row,slug:'authored-choice'},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawSha256:'0'.repeat(64)}},{...row,russian:row.russian.replace('\n'+items[0],'')},{...row,russian:row.russian.replace(items[0]+'\n'+items[1],items[1]+'\n'+items[0])}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}}
has(4446,'14 (4d4+4)','не может восстанавливать хиты до начала следующего хода плоти','11 (2d6+4)','Сл высвобождения 13','цель опутана','до двух щупалец','только одну цель','14 (4d6) урона кислотой','7 (2d6) урона кислотой в начале её следующего хода','немедленно не использует реакцию');
has(4447,'труп гуманоида или зверя Среднего или меньшего','5 фт.','кроме размера, не изменяются','снаряжение сливается','не может активировать, использовать, держать в руках','если погибает, совершает атаку Изменением плоти или использует Принять облик');
has(4448,'три рукопашные атаки','Поглощающий укус только один раз');has(4449,'15 (2d8 + 6)','7 (2d6)','на величину полученного урона некротической энергией','восстанавливает столько же хитов','продолжительный отдых','до 0');assert.doesNotMatch(selected(4449).russian,/половину/);
has(4451,'получившее от него урон огнём за последнюю минуту','30 футов','включая цель','Ловкости Сл 17','35 (10d6)','никто не носит и не несёт');has(4452,'две Шипастым двуручным мечом и одну Терновым хлыстом');has(4453,'11 (2d6 + 4)','Сл высвобождения 16','Среднего или меньшего','цель опутана','автоматически попадает','не может атаковать Терновым хлыстом другие цели');
has(4454,'20 футов','труднопроходимой местностью на 1 минуту','от самого стража дополнительного перемещения','входящее в эту область или начинающее там свой ход','спасброске Силы Сл 16','7 (2d6)','в начале каждого своего хода','Существо, в том числе опутанная цель','действием','проверке Силы Сл 16');
has(4455,'Распыление масла. Затем','пять атак: три Укусом и две Кулаком');has(4456,'30-футовым конусом','Ловкости Сл 19','уязвимость к урону огнём до конца следующего хода дракона');has(4457,'15 футов','Ловкости Сл 19','16 (2d8 + 7)','половину урона и не сбито с ног');
has(4458,'Две атаки Вытягивающим копьём или Дезориентирующим стрёкотом');has(4459,'13 (2d8+4)','7 (2d6)','половину полученного урона некротической энергией','восстанавливает столько же хитов','короткий или продолжительный отдых','до 0');assert.doesNotMatch(selected(4459).russian,/округлен|округлён/);
has(4460,'16 (3d8+3) урона звуком','Мудрости Сл 14','сбита с ног');has(4461,'видимое','30 футов','Контрзаклинание','+6','только заклинания школ очарования или иллюзии','проверку независимо от уровня заклинания');
has(4462,'20 футов','Силы Сл 17','35 (10d6) урона звуком','до 10 футов','оглохло до конца своего следующего хода','половину урона, не оттолкнуто и не оглохло');has(4463,'видимой траммрену атаки','сам стать целью этой атаки вместо всадника');assert.doesNotMatch(selected(4463).russian,/попадает|попадание/);has(4464,'две атаки Когтем');has(4465,'15 (2d8 + 6)','26 (4d12)','металлический доспех','Телосложения Сл 17','одну степень истощения');
assert.deepEqual(review.existingDependencies.filter(x=>[4435,4437,4438,4450].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4435,4437,4438,4450]);
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,2);for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[['Tentacle','Щупальце'],['Thunder','Звук'],['Short-term Madness','Кратковременное безумие'],['Counterspell','Контрзаклинание']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
