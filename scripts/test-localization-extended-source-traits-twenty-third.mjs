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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-third-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 24);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 24);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 17);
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
holds(443,'начинающее свой ход','5 футов','Телосложения со Сл 12','броски атаки с помехой','до начала своего следующего хода','24 часа');
holds(444,'до шести','КД 20; 15 хитов','ядом и психической энергией','не наносит урона','действием','проверке Силы со Сл 18','продолжительного отдыха');
holds(445,'1 минуту','внутри строения','другой символ','5 футов','действием коснуться','50 фунтов немагических','только кикимора','2 на 2 фута','выйти действием','свободном пространстве','10 футов');
holds(446,'убил противника в этот ход','бонусным действием','24 часа','становится равным 20','той же расы','с помехой');
holds(447,'Бонусным действием','видимое','100 футов','спутников','определённой теневой дороге','не откроется','ключа Велеса','извилистой петле','9 (2d8) дней','не снимет его или не умрёт');
holds(448,'В начале каждого своего хода','до начала его следующего хода','начинающее свой ход','15 футов','первый бросок атаки','до окончания этого присутствия','Враждебные существа','с помехой','5 футов','устойчиво к состояниям Очарованный и Испуганный');assert.doesNotMatch(selected(448).russian,/иммунитет/);
holds(449,'Среднего или большего','гигантской ящерицы','Независимо от Интеллекта','управляемое ездовое животное','устным приказам','5 футов перемещения');
holds(450,'до 30 футов по прямой','Большого или меньшего','не провоцирует атак','10 футах за целью','Копьём','с преимуществом','кости урона трижды','скорость полёта','Ловкости со Сл 13','недееспособным','до конца своего следующего хода','скорость плавания','Силы со Сл 13','10 (3d6)','сбивается с ног');assert.doesNotMatch(selected(450).russian,/утраивает весь урон/);
holds(451,'30 футов','Ловкости со Сл 17','36 (8d8)','излучением','половину','Нежить','ошеломлённой до конца своего следующего хода');
holds(452,'на две категории размера','полной скоростью','Среднего или меньшего','проверки характеристик и спасброски','Опутанный');assert.doesNotMatch(selected(452).russian,/Маленького или меньшего/);
holds(453,'обнаружения, обезвреживания, избегания','проверки или спасброски со Сл 13','+5','воровские инструменты','5 минут','нажимные плиты','растяжки');
holds(454,'20-футовой сфере','сильно заслонена','дышащее существо','при создании облака','начинающее в нём свой ход','становится отравленным','Покинув облако','Телосложения со Сл 13','в конце своих ходов','10 минут','1 раунд');assert.doesNotMatch(selected(454).russian,/радиусом|диаметром/);
holds(455,'с преимуществом','+5','0 футов','2 (1d4)','14 (4d6)','Телосложения со Сл 13','урон ядом уменьшается вдвое');assert.doesNotMatch(selected(455).russian,/весь урон уменьшается/);
holds(456,'рукопашную атаку оружием','первой цели','+5','15 футов','11 (2d10)','дробящий','колющий','рубящий');
holds(457,'Ловкости со Сл 13','вниз головой','5 футах','опутанным','Сл высвобождения 13','КД 10','5 хитов');
holds(458,'либо совершить действие, либо переместиться','но не оба','до трёх Маленьких','весь свой ход','дополнительные операторы','критическое попадание','вместо неё','операторов нельзя выбирать целями','иммунитетом к урону');
holds(459,'яйцо с душой Кощея','действием','Подчинение чудовища','провалил спасбросок','душа находится в игле','не может умереть окончательно','1d10 дней','Если иглу сломать','можно убить');
holds(460,'инициативы 20','два раунда подряд','100 футов','10 футов','до 50 футов','впервые за ход','Силы со Сл 15','18 (4d8)','действием повторить спасбросок','5 футов','до трёх существ','одна атака с +8','10 (3d6)','инициативы 20 следующего раунда','кроме исчадия','Мудрости со Сл 15','по-прежнему накладывает заклинание','другое существо');
holds(461,'один или несколько','5 миль','атакуют только загнанными в угол','охотой','половину обычного количества еды','любом заклинании','источник магии','направление к заклинателю','1d10 дней');assert.equal((selected(461).russian.match(/5 миль/g)??[]).length,3);
holds(462,'неограниченно','Малого восстановления','раз в неделю','Высшего восстановления','одного слушателя','один час без перерывов','договориться','подчинить его магией');
holds(463,'сквозь другое существо','бонусным действием','Харизмы со Сл 16','парализованное кюльмкингом','с помехой','2d4 дня','хаотично-злое','через 24 часа','Снятие проклятия','до смерти существа','следующие 24 часа');
holds(464,'через фамильяра','чувства исчадия','исходит от куунганиши','возникает в ход куунганиши','в свой собственный ход','Концентрацию','хозяин');
holds(465,'погружён в воду','10 футов','1-й раз за ход','Телосложения со Сл 15','остаётся в области','1 минуту после выхода','не находящееся в воде','в конце каждого своего хода','Очищение пищи и питья','5 футов','на 1 минуту');
holds(466,'1 дюйм','5 футов','5 (1d10)','пространство враждебного существа и останавливаться','впервые за ход','загорается','действие','в начале каждого своего хода');assert.equal((selected(466).russian.match(/5 \(1d10\)/g)??[]).length,3);assert.doesNotMatch(selected(466).russian,/спасброс/);
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[`${dependency.sourceTitle}\0${dependency.english}`],{name:dependency.russianName,desc:dependency.russian});
assert.ok(!review.entries.some(row=>row.sourceIndex===442));assert.ok(!Object.values(registry).some(owner=>owner.sourceName==='Khalkos'&&Object.keys(owner.abilities).some(key=>key.startsWith('Psionic Spellcasting\0'))),'Guarded existing complete spell-list repair must not be shadowed');
let formatNegatives=0;
for(const row of review.entries.filter(value=>value.sourceFormattingRepair)){
 for(const field of ['rawEnglish','rawSha256','sourceName','sourceDocument']){const changed=structuredClone(row);changed.sourceFormattingRepair[field]+=' My edit.';assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
 const absent=structuredClone(row);delete absent.sourceFormattingRepair;assert.throws(()=>assertPublishedSourceFormatting(absent));formatNegatives++;
 assert.equal(parseRulesBlocks(row.russian).filter(part=>part.kind==='list').flatMap(part=>part.items).length,3);
}
assert.equal(formatNegatives,15);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:24,liveFields,creatures:17,publications:6,sourceFormattingRepairs:3,formatNegativeCases:formatNegatives,presenceAndLairListItems:9,existingKhalkosRepairReused:true,trapDamageAndFamilarTimingPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
