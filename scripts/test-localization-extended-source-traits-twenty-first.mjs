import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
import { assertPublishedSourceFormatting } from "./lib/localization-source-formatting.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 25);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 22);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 22);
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
    if(row.sourceFormattingRepair){const raw=entry.data.special_abilities.find(value=>value.name===row.ability);assert.equal(raw.desc,row.sourceFormattingRepair.rawEnglish);assert.equal(hash(raw.desc),row.sourceFormattingRepair.rawSha256);}
    assert.equal(entry.documentSlug, row.document);
    const actual = printedBlockOf(entry.data, entry.data.actions ?? [], entry.data.special_abilities ?? [], entry.data.bonus_actions ?? []);
    assert.equal(actual[field[1]][Number(field[2])].name, row.ability);
    assert.equal(actual[field[1]][Number(field[2])].desc, row.english);
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]].filter(item => item.name === row.russianName && item.desc === row.russian).length, 1, "Every reviewed complete source field appears once");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected = index => review.entries.find(row=>row.sourceIndex===index);
const holds = (index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`)};
holds(392,'Мудрости (Внимательность)','обоняние','фею, великана или гуманоида','Пограничный Эфир','1 минуты','100 футов за раз');
holds(393,'инициативы 20','проигрывая при равенстве','два раунда подряд','60-футовым конусом','Ловкости со Сл 15','Силы со Сл 15','опутанным','15 футах над землёй','проверке Силы','другое существо','Летающее существо','действием повторить спасбросок','5 футов','это действие снова или не умрёт','30 футов','Телосложения со Сл 15','1 минуту','в конце своего хода');
holds(394,'один или несколько','6 миль','пернатые звери','10 миль','1d10 дней');
holds(395,'В начале каждой минуты','осадки и силу ветра','3 миль','на одну ступень','не требует действия','Власть над погодой','не может менять температуру','немедленно');
holds(396,'реакцией','Маленького до Огромного','после совершения атаки, но до нанесения урона','существа и предметы','Силы со Сл 15','пропорционально растут','1 раунда','до 0','5 степеней истощения','Умиротворение','доверяет','днями');
holds(397,'Дружественное существо','мирно общавшееся','облике щенка','должен слышать','действие на проверку Харизмы (Убеждение) со Сл 15','в свой следующий ход','Если до этого он получит урон','останется');
holds(398,'ближайшее существо, которое видит','предпочитая предметы меньшего размера','два хода подряд','Смену облика','прекращает атаковать');
holds(399,'не менее 1 часа','стоячей или медленно текущей','ядов и болезней','через 1 час','попадёт загрязнение','в отсутствие');
holds(400,'пять голов','устойчива к состояниям','Ослеплённый, Очарованный, Оглохший, Испуганный, Ошеломлённый и Бессознательный','25 или больше урона за один ход','все головы','В конце своего хода','по две головы','с прошлого хода','10 хитов');assert.doesNotMatch(selected(400).russian,/иммунитет/);assert.equal((selected(400).russian.match(/<br>/g)??[]).length,1);
for(const index of [401,402])holds(index,'три или более гиены','30 футов','10 футов','начинающее свой ход','Телосложения','оглохшим до начала своего следующего хода','8 плюс количество участвующих гиен');holds(401,'со Сл 10');assert.doesNotMatch(selected(402).russian,/со Сл 10/);assert.equal(review.sourceIssues[0].kind,'contradictory-canonical-dc');
holds(403,'недееспособного или мёртвого','1 минуту','Маленького, Среднего или Большого','зомби','действием покинуть','половину урона','сопротивления и иммунитеты','Подчинение чудовища','Сл спасброска 19','5 (2d4)','столько же хитов','На себя','Харизмы (Обман)','пассивной Проницательности','Высшее восстановление');
holds(404,'50 миль','не может быть застигнут врасплох','до половины или ниже','значение Интеллекта уменьшается до 10','немедленно','бесформенный','не восстановит хиты выше половины или не завершит продолжительный отдых');assert.doesNotMatch(selected(404).russian,/полностью восстановит/);
holds(405,'5 футов','слабо заслонена','кроме самого','не являющееся дьяволом','Телосложения со Сл 18','до конца своего хода','В начале каждого своего хода');assert.doesNotMatch(selected(405).russian,/до конца своего следующего хода/);
holds(406,'Небольшое немагическое','больше 10 минут','15 футов','Телосложения со Сл 15','сильного холода','становятся целями эффекта Рассеивание магии');assert.doesNotMatch(selected(406).russian,/немедленно заканчиваются/);
holds(407,'угрожающе демонстрируют огонь','получает урон огнём','Мудрости со Сл 13','до конца своего следующего хода','уже испугал','этот же источник','24 часов');
holds(408,'5 футов','Ловкости со Сл 11','опутанным льдом на 1 минуту','в том числе опутанное','действием','проверке Силы со Сл 11','опутанное существо получает урон огнём','немедленно тает');
holds(409,'начинающее свой ход','15 футов','Телосложения со Сл 16','3 (1d6)','Незащищённое немагическое','1 минуты');assert.doesNotMatch(selected(409).russian,/Рассеивание магии|10 минут/);
holds(410,'с помехой броски атаки','5 футов','Естественное тепло теплокровного','не считается','точно определяет','90 футов','общее направление','1 мили');
holds(411,'Жрец или паладин','видящий идольное божество','классовую особенность','Мудрости со Сл 16','расходуется','не оказывает эффекта');
holds(412,'Когда существо','силу небожителей','Божественную кару','Мудрости со Сл 16','расходуется','не оказывает эффекта');assert.doesNotMatch(selected(412).russian,/видящ|видит/);
holds(413,'негорючее','Под водой','30 футов','Каждый раз','больше чем на 10 футов','Силы со Сл 15','до конца своего следующего хода','Свободы перемещения');
holds(414,'кровь в воде','5 миль','свежая кровь или старая','тип существа','Мудрости (Внимательность)','Мудрости (Выживание)','неполным запасом хитов');
holds(415,'начинающее свой ход','60 футов','Мудрости со Сл 18','1 минуту','Погружённое в воду','с помехой','в конце каждого своего хода','эффект на нём заканчивается','24 часа');
holds(416,'60-футовым конусом','Ловкости со Сл 17','17 (5d6) урона кислотой','17 (5d6) урона ядом','отравленным на 1 минуту','половину урона и не становится отравленным','в конце каждого своего хода','проглоченные существа','падают ничком','10 футов');
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[`${dependency.sourceTitle}\0${dependency.english}`],{name:dependency.russianName,desc:dependency.russian});
let formatNegatives=0;
for(const row of review.entries.filter(value=>value.sourceFormattingRepair)){
 for(const field of ['rawEnglish','rawSha256','sourceName','sourceDocument']){const changed=structuredClone(row);changed.sourceFormattingRepair[field]+=' My edit.';assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
 const absent=structuredClone(row);delete absent.sourceFormattingRepair;assert.throws(()=>assertPublishedSourceFormatting(absent));formatNegatives++;
 assert.equal(parseRulesBlocks(row.russian).filter(part=>part.kind==='list').flatMap(part=>part.items).length,3);
 assert.equal(parseRulesBlocks(row.russian).filter(part=>part.kind==='list').length,3);
}
assert.equal(formatNegatives,10);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:25,liveFields,creatures:22,publications:5,sourceFormattingRepairs:2,formatNegativeCases:formatNegatives,lairAndRegionalListItems:6,blackflagConditionResistanceNotImmunity:true,hyenaSourceDcContradictionPreserved:true,editionDifferencesRetained:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
