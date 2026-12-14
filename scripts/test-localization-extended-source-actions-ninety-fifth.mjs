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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-ninety-fifth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 31);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 23);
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
assert.equal(review.existingDependencies.length,17);let formatNegatives=0;
has(3791,'10 футов','Ловкости Сл 15','сбито с ног');
has(3792,'Если цель видит щит','Мудрости Сл 15','22 (4d10)','испугана на 1 минуту','злым мировоззрением','с помехой','начале каждого своего хода','11 (2d10)','конце каждого своего хода');
has(3793,'добавляет 3 к своему КД','одной рукопашной атаки','должен видеть атакующего','Если атака промахивается','11 (2d10)');
has(3794,'20 футов','Мудрости Сл 10','очаровано','недееспособно','в начале своего хода','до своей скорости','в 5 футах','конце каждого своего хода');
has(3795,'Покрытым инеем отростком','Оледенения добычи');has(3796,'12 (2d6 + 5)','9 (2d8)','Среднего или меньшего','не держит в захвате другое','Сл высвобождения 15');
has(3797,'схваченное','Телосложения Сл 15','окаменевает во льду на 1 минуту','в конце каждого своего хода','урон огнём','с преимуществом');assert.doesNotMatch(selected(3797).russian,/ошеломлено|лёд тает/);
has(3798,'30-футовом конусе','Телосложения Сл 15','36 (8d8)','на 1 минуту','труднопроходимой');has(3799,'20 футов','Ловкости Сл 16','45 (10d8)','силовым полем');
has(3800,'немагическим рукопашным оружием','никто не носит и не несёт','Силы Сл 15','1 минуты','сопротивлением типу урона','Кулаком с клинком','2 (1d4)','трёх единиц оружия','24 часа');
has(3801,'15 футов','5 футов','Ловкости Сл 11','14 (4d6)');
has(3802,'60 футов','высотой 15 футов и радиусом 10 футов','Силы Сл 18','36 (8d8)','Существо, отказавшееся от этого, испытывает последствия проваленного спасброска','если не умеет дышать под водой','18 (4d8)','проверке Силы Сл 18','скоростью плавания','с преимуществом');assert.doesNotMatch(selected(3802).russian,/концентрац/);
has(3803,'5 футов','встаёт из положения лёжа','одну атаку Длинным мечом');
has(3806,'две рукопашные атаки','два дротика');has(3807,'Рывок или Отход','5 футов','Телосложения Сл 13','до конца своего следующего хода');assert.doesNotMatch(selected(3807).russian,/огнём|взрыв/);
has(3808,'Клювом и одну Когтями','отпускает схваченное существо или удерживаемый предмет');has(3809,'16 (3d6+6)','Сл высвобождения 17','цель опутана','не может атаковать Когтями другую');assert.doesNotMatch(selected(3809).russian,/Большого|Среднего/);
has(3810,'видимое','попадает','рукопашной атакой оружием','Клювом');
has(3811,'две атаки Когтем','Огромного или Громадного','Сл высвобождения 17','цель опутана');has(3812,'23 (4d6+9)','Большого или меньшего','Сл высвобождения 17');
has(3813,'не более двух видимых','60 футов','Харизмы Сл 17','до конца своего следующего хода','действие Рывок','самым безопасным','есть куда двигаться');
has(3814,'Вместо нанесения урона','10 фунтов','не оружие','не обёрнут','не прикреплён','шляпу или поясную сумку','не рубашку или доспех');
has(3815,'10 фунтов','пустую руку','дружественного','30 футов','не рокада','Ловкости Сл 14','поймать','5 футов');
has(3817,'любым видимым существом','15 футов','Не желающее','Ловкости Сл 14','Если обмен удаётся','становится целью атаки');assert.doesNotMatch(selected(3817).russian,/атака попадает|попадает автоматически/);
has(3818,'две атаки Укусом','дважды использовать Плевок кислотой');has(3819,'5 (1d6 + 2)','3 (1d6)','в начале своего следующего хода','немедленно не потратит реакцию');
has(3820,'Касаясь камня','соединённый с ним камень','один из следующих','Ловкости Сл 12','Силы Сл 12','до конца своего следующего хода','КД саламандры увеличивается на 2 до начала её следующего хода');
const stone=selected(3820);const stoneList=stone.russian.split('\n').filter(line=>line.startsWith('- '));assert.equal(stoneList.length,3);
for(const bad of [{...stone,slug:'my-stone-pet'},{...stone,sourceFormattingRepair:{...stone.sourceFormattingRepair,sourceDocument:'My authored notes'}},{...stone,sourceFormattingRepair:{...stone.sourceFormattingRepair,rawSha256:'0'.repeat(64)}},{...stone,russian:stone.russian.replace('10 футов','11 футов')},{...stone,russian:stone.russian.replace('\n'+stoneList[1],'')},{...stone,russian:stone.russian.replace(stoneList[0]+'\n'+stoneList[1],stoneList[1]+'\n'+stoneList[0])}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}
has(3821,'по 1 цели','5 футов','Ловкости Сл 15','9 (2d8)','сбито с ног');has(3822,'18 (3d8+5)','Большого или меньшего','Силы Сл 15');
has(3823,'разуме','не являющееся нежитью или конструктом','Мудрости Сл 13','испугано и опутано на 1 минуту','оканчивая оба эффекта');
has(3825,'держащее существо в захвате, уничтожено','10 футов','Ловкости Сл 15');
has(3826,'обе атаки попадают по одному','Телосложения Сл 14','Могильная гниль');has(3827,'досягаемость 0 фт.','12 (2d6 + 5)','10 (3d6)');
has(3828,'Рогами','Когтем');has(3829,'Силы Сл 15');has(3831,'Рогами','Когтем');has(3832,'Силы Сл 16');
has(3830,'150 футов','20 футов','36 (8d8) урона электричеством','Ловкости Сл 16','до начала следующего хода рюбецаля');has(3833,'150 футов','20 футов','36 (8d8) урона электричеством','до конца своего следующего хода');for(const i of [3830,3833]){assert.equal(selected(i).russianName,'Удар молнии (перезарядка 5-6)');assert.doesNotMatch(selected(i).russian,/урона громом/);}
has(3834,'20 футов','5 футов','Ловкости Сл 15','21 (6d6)','В конце своего следующего хода','Телосложения Сл 15','окаменевает','при успехе эффект оканчивается');
has(3835,'Среднего или меньшего','Сл высвобождения 13','опутана, ослеплена и не может дышать','не может летать','на другой цели');
assert.deepEqual(review.existingDependencies.filter(x=>[3804,3805,3816,3824].includes(x.sourceIndex)).map(x=>x.sourceIndex),[3804,3805,3816,3824]);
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
