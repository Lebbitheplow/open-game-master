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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-traits-eighteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 26);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 24);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 22);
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
    if(row.sourceFormattingRepair){const raw=[...(entry.data.special_abilities??[]),...(entry.data.actions??[])].find(value=>value.name===row.ability);assert.equal(raw.desc,row.sourceFormattingRepair.rawEnglish);assert.equal(hash(raw.desc),row.sourceFormattingRepair.rawSha256);}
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
holds(318,'За каждого очарованного союзника','20 футов','5 временных хитов','на 1','2 (1d4)','каждую 1 минуту');assert.doesNotMatch(selected(318).russian,/максимум хитов/);
holds(319,'без проверок характеристик','изо льда и снега','спасброски Силы и Ловкости','сбить его с ног');
holds(320,'20 футов по прямой','диаметром 5 футов','глубиной 20 футов','Среднего или меньшего','Большого или большего','обычный урон от падения','ничком или опутана','бонусным действием');assert.equal((selected(320).russian.match(/Ловкости со Сл 13/g)??[]).length,2);
holds(321,'В начале каждого своего хода морозный Джек','5 (2d4)','Телосложения со Сл 16','каждую минуту','одну степень истощения','Незащищённое немагическое','3-го уровня или ниже','немедленно заканчиваются','1 минуты');
holds(322,'видеть глаза','не является недееспособным и видит','30 футов','Телосложения со Сл 16','провале на 5 или больше','в конце своего следующего хода','Высшее восстановление','не застигнуто врасплох','отвести глаза','немедленно совершить спасбросок');assert.doesNotMatch(selected(322).russian,/в конце каждого/);
holds(323,'роет ход','20 футов по прямой','диаметром 10 футов','глубиной 20 футов','Большого или меньшего','14 (4d6)','урон от падения','Ловкости со Сл 15','Шипом грибницы','бонусным действием');
holds(324,'30 футов','Телосложения со Сл 17','до начала своего следующего хода','не может совершать реакции','уменьшается вдвое','больше одной','либо действие, либо бонусное действие','24 часа');
holds(325,'Предсказание и Знание легенд','по одному разу в день каждое','без материальных компонентов','Мудрость','не может получать сведения о самом себе');
holds(326,'Когда чесночник получает урон','5 футов','кроме аллиумитов и чесночников','Телосложения со Сл 14','до начала своего следующего хода','всех аллиумитов и чесночников','1 минуту');
holds(327,'три головы','больше одной головы','ошеломления и потери сознания','25 или больше урона за один ход','все головы','В конце своего хода','по две головы','с прошлого хода','10 хитов');
holds(328,'Гуманоид','до 0','пока он схвачен','Предсказание','только в виде мысленного видения','ближайшие 30 дней','снова в течение 30 дней');
holds(329,'полное укрытие','существо или предмет','действием','проверка Силы со Сл 13','10 (3d6)','одно Большое','четырёх');assert.equal((selected(329).russian.match(/<br>/g)??[]).length,1);
for(const index of [330,335]){holds(index,'воздух и сон','2 фунтов','24 часа','теряет иммунитет к истощению','степени истощения от голода','не может снимать степени истощения','4 фунта');assert.doesNotMatch(selected(index).russian,/не нуждается в пище/);}
holds(331,'24 часов','Мудрости (Внимательность)','10 минут','невидимый сенсор','любом месте своего леса','1 мили','60 футов','собственными органами чувств','1 минуту','не требует действия');
holds(332,'1d4 дня','все свои хиты','10 футов','предмет или сведения','Мудрости со Сл 13','до конца своего следующего хода','этот же источник','24 часов','умирает окончательно');
holds(333,'Бонусным действием','Атаки не прекращают','Ловкости (Скрытность)','немагических атак','Парализованный, Окаменевший, Лежащий ничком, Опутанный, Ошеломлённый','бонусным действием или умирает');
holds(334,'24 часов','Телосложения со Сл 17','каждого продолжительного отдыха','14 (4d6)','максимум хитов','даже после излечения','двух дней подряд','ежедневную проверку Телосложения с преимуществом','1d20','текущий модификатор Телосложения');assert.doesNotMatch(selected(334).russian,/отдыха после излечения/);
holds(336,'заканчивающее свой ход','5 (1d10)','рукопашной атакой','радиусе 30 футов','ещё на 30 футов');
holds(337,'скорость ходьбы на этот раунд','50 футов','Харизмы со Сл 13','1d6 раундов','в конце каждого своего хода');
holds(338,'умирает','20 футов','7 дней','Телосложения со Сл 16','Снятие проклятия','первый бросок атаки в каждый свой ход','Исчадия');
holds(340,'60 футов','24 часа','Харизмы со Сл 18','дружеским знакомым','его союзников','на следующие 24 часа','В начале своего хода');
holds(341,'полное укрытие','вытащить из него существо','проверка Силы со Сл 15','22 (3d10 + 6)','одно Большое','шести');assert.doesNotMatch(selected(341).russian,/или предмет/);
holds(864,'+7','15 футов','15 (2d10+4)','2 других существ','Сл высвобождения 15','спасброске Силы со Сл 15');
holds(865,'до своей скорости','Большого или меньшего','Ловкости со Сл 13','5 футов назад','решившее не отталкиваться','10 (3d6)','не может дышать','21 (6d6)','в начале каждого хода куба','проверку Силы со Сл 13');
holds(866,'до своей скорости','Большого или меньшего','Ловкости со Сл 16','5 футов назад','решившее не отталкиваться','не может дышать','в начале каждого хода аквариума','проверку Силы со Сл 15');assert.equal((selected(866).russian.match(/22 \(3d10 \+ 6\)/g)??[]).length,2);
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let formatNegatives=0;
for(const row of review.entries.filter(value=>value.sourceFormattingRepair)){
 for(const field of ['rawEnglish','rawSha256','sourceName','sourceDocument']){const changed=structuredClone(row);changed.sourceFormattingRepair[field]+=' My edit.';assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
 const absent=structuredClone(row);delete absent.sourceFormattingRepair;assert.throws(()=>assertPublishedSourceFormatting(absent));formatNegatives++;
}
for(const replacement of ['| 17-20 | |','| 10-16 | Даракхул |','| 22+ | Даракхул |']){const changed=structuredClone(selected(334));changed.russian=changed.russian.replace(replacement.includes('17-20')?'| 17-20 | Вурдалак |':replacement.includes('10-16')?'| 10-16 | Упырь |':'| 21+ | Даракхул |',replacement);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
assert.equal(formatNegatives,13);assert.equal(parseRulesBlocks(selected(334).russian)[1].rows.length,6);assert.equal(parseRulesBlocks(selected(866).russian).length,4);
assert.ok(!review.entries.some(row=>row.sourceIndex===339));assert.ok(!Object.values(registry).some(owner=>owner.sourceName==='Giant Husk'&&Object.keys(owner.abilities).some(key=>key.startsWith('Damage Transfer\0'))),'Guarded existing source repair must not be shadowed');
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:26,liveFields,creatures:22,publications:7,sourceFormattingRepairs:2,formatNegativeCases:formatNegatives,tableOutcomeRows:4,restoredEngulfParagraphs:4,oldTobDiseaseMechanicsPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
