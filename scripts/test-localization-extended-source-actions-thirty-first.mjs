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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 35);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 16);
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
has(1277,'две атаки Призрачной пикой','Вытягиванием жизни');
has(1278,'Гуманоида','не более 1 минуты','в виде спектра','двенадцати спектров');assert.doesNotMatch(selected(1278).russian,/в виде призрака|пяти призраков/);
has(1279,'в тени, тусклом свете или темноте','30 футов, которое видит','в исходной точке и в месте назначения');
has(1280,'длиной 80 футов','Ловкости со Сл 16','провалившие этот спасбросок','также должны преуспеть в спасброске Телосложения со Сл 16','1d4 раунда');
has(1281,'11 (2d8 + 2)','солдат находится в пределах 5 футов от союзника','не является недееспособным','плюс 2 (1d4)','солдат увеличен');
has(1282,'Большого размера на 1 минуту','проверки Силы и спасброски Силы с преимуществом','уже учтённые');assert.doesNotMatch(selected(1282).russian,/броски атаки с преимуществом/);
has(1285,'Телосложения со Сл 10','в конце каждого своего хода');assert.doesNotMatch(selected(1285).russian,/глух|концентрация/);
has(1286,'Боевой кирки','До начала следующего хода гнома','является магической','2 (1d4) урона силовым полем');
has(1287,'видит','10 футов от этой точки','Телосложения со Сл 12','недееспособно до конца своего следующего хода','чувствительное к магии','с помехой');assert.doesNotMatch(selected(1287).russian,/Магия\)|проверку Магии|ошеломлён/);
has(1288,'воспринимает гнома зрением','Ловкости со Сл 12','этот бросок атаки с помехой');assert.doesNotMatch(selected(1288).russian,/будет ослеплён|станет ослеплён/);
has(1289,'длиной 90 футов и шириной 5 футов','Ловкости со Сл 16','до конца своего следующего хода');assert.doesNotMatch(selected(1289).russian,/Телосложения|1d4 раунда/);
has(1290,'1d4 рифовых акул или 1 рой квипперов','хотя бы частично погружён','способный вместить','через 1d4 раунда','устным командам','бонусным действием','1 мили','магия не принуждает');
has(1291,'Большого или меньшего размера','Силы со Сл 10');
has(1293,'3-го уровня или ниже','4-го уровня или выше','проверку Телосложения со Сл (10 + уровень заклинания или эффекта)');assert.doesNotMatch(selected(1293).russian,/спасбросок|один магический эффект/);
has(1295,'одного существа','один магический эффект 3-го уровня или ниже','всегда должен совершать проверку характеристики','+4');
has(1296,'60 футов и шириной 10 футов','Ловкости со Сл 16','35 (10d6) урона силовым полем','на 20 футов','3 (1d6)','каждые 10 футов');
for(const i of [1297,1302]){has(i,'120 футов','Мудрости со Сл 17','При успехе или если все большие камни душ','40 некротического урона','хотя бы один незанятый камень душ','цель мгновенно умирает','никаким способом','на 30 дней','уничтожается навсегда','в пределах 100 миль','на 24 часа');}
for(const i of [1298,1303]){has(i,'в пределах 30 футов','никто не носит и не держит','меняясь местами','не переместится или не атакует');assert.doesNotMatch(selected(i).russian,/который видит|наложит заклинание/);}
for(const i of [1299,1304]){has(i,'При провале','21 (6d6) некротического','ослеплённым до конца своего следующего хода','Затем демилич перемещается');assert.doesNotMatch(selected(i).russian,/половину урона|не провоцируя|телепортируется/);}
for(const i of [1300,1305])has(i,'которое слышит демилича','Мудрости со Сл 17','до конца своего следующего хода');
for(const i of [1301,1306]){has(i,'Огромного или меньшего размера либо предмет весом до 1 000 фунтов','Силы со Сл 17','а для предмета без спасброска','в том числе вверх','оба получают 10 (3d6)','обычный урон от падения');assert.doesNotMatch(selected(i).russian,/проверку|концентрация/);}
has(1307,'в начале каждого хода балбазу цель теряет','потере хитов от потери крови','При провале цель не осознаёт атаку, а если балбазу невидим, то и его присутствие','При успехе цель осознаёт атаку','пока он остаётся прикреплённым','половине хитов','5 футов своего перемещения','осознающее присутствие балбазу');assert.doesNotMatch(selected(1307).russian,/в начале каждого своего хода цель|временных хитов|проверке Силы/);
has(1308,'следующее действие','одну атаку','видят и цель, и демон-подстрекатель','иммунитетом к очарованию');assert.ok(selected(1308).russianName.includes('перезарядка 5-6'));assert.doesNotMatch(selected(1308).russian,/цель очарована|становится очарованной/);
has(1309,'19 (2d8+10) дробящего','9 (2d8) урона огнём','Сл высвобождения 18','автоматически попадать');assert.doesNotMatch(selected(1309).russian,/19 (2d8+10) колющего/);
has(1310,'приземляется на ноги','72 (16d8)','Силы со Сл 20','отказавшееся от отталкивания','последствия проваленного спасброска');assert.doesNotMatch(selected(1310).russian,/Ловкости/);
has(1311,'одну атаку Укусом и две атаки Укусом щупальца','либо две атаки Укусом');
has(1312,'может прикрепить','каждое существо с прикреплённым щупальцем теряет 11','в начале каждого хода демона','столько же временных хитов','суммировать временные хиты','от Выпуска роя','половину его максимума хитов','бонусным действием открепить одно или оба','проверке Силы со Сл 17');assert.doesNotMatch(selected(1312).russian,/цель схвачена|Сл высвобождения|восстанавливает хиты/);
has(1313,'устным командам','на 1 минуту','текущим хитам роя','с временными хитами от Укуса щупальца','половину его максимума хитов','только один такой рой');assert.doesNotMatch(selected(1313).russian,/максимальным хитам роя|через 1d4/);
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
