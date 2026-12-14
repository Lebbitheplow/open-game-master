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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-traits-twenty-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 26);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 25);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 21);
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
holds(417,'30 футов по прямой','по льду или снегу','Большого или меньшего','Впервые','Силы со Сл 17','36 (8d8)','сбивается с ног','половину урона и не сбивается с ног');
holds(418,'касается','рубящий либо колющий','5 футов','Ловкости со Сл 12','3 (1d6)','в начале каждого его хода','действием','другого','эффекта по области');assert.equal((selected(418).russian.match(/спасброс[а-я]* Ловкости со Сл 12/g)??[]).length,2);assert.doesNotMatch(selected(418).russian,/проверке Ловкости/);
holds(419,'Умиротворение','11 (2d10)','в начале каждого своего хода','сохраняет концентрацию','При успешном спасброске','больше на него не воздействует');assert.equal((selected(419).russian.match(/11 \(2d10\)/g)??[]).length,2);assert.doesNotMatch(selected(419).russian,/половину/);
holds(420,'30 футов','огибающая углы','Тёмное зрение не позволяет','естественный свет','3-го уровня или ниже','Рассеивание магии со Сл 16','подавляет ауру на 1 минуту','до 0');
holds(421,'1 дюйм','5 футов','5 (1d10)','спасброске Силы со Сл 16','оружие застревает','не может или не желает','схваченным','нельзя пользоваться','начале каждого своего хода','отпустить оружие','действием','проверке Силы со Сл 16');
holds(422,'не атакует её первым','принуждают магией','с помехой','Харизмы (Убеждение)');
holds(423,'Бонусным действием','Огромного исчадия','не может восстанавливать хиты или получать временные хиты','дальше 10 футов','действие','Интеллекта (Расследование) со Сл 25','в пределах 10 футов','немедленно','урон звуком','Маленького исчадия','не может захватывать существ или быть схваченным');
holds(424,'20 футов','Крошечный','в начале каждого своего хода','на одну категорию','Большого','3d8 часов','все свои хиты','КД 20, 10 хитов','кроме дробящего','не может возродиться');
holds(425,'урону звуком','не получает урона','5 футов','4 (1d8)','до 0','15 футов','Ловкости со Сл 13','9 (2d8)','половину');
holds(426,'В конце каждого продолжительного отдыха','знает или видел','только добычу','пока он служит','местоположение','направление и расстояние','одном плане');
holds(427,'В начале каждого своего хода','до начала его следующего хода','реакцией','5 футов','Силы со Сл 18','до 10 футов','сбивается с ног','одну дополнительную атаку Рукой-копьём','Удар щитом','КД уменьшается на 2','КД голема увеличивается на 4','не может совершать атаки Удар щитом');
holds(428,'каждой минуты','осадки и силу ветра','1 мили','одну ступень','не требует действия','Власть над погодой','не может менять температуру','немедленно');
holds(429,'Мудрости (Внимательность) со Сл 15','не заметившее','коснувшееся','опутанным','действием','проверке Силы со Сл 12','КД 10; 5 хитов','иммунитет к дробящему');assert.doesNotMatch(selected(429).russian,/спасброске Ловкости/);
holds(430,'не станет атаковать','управляют магически','не атакует его первым','рой пауков','роя насекомых','мысленной команде','без траты действия');
holds(431,'10 минут','ребра 10 футов','двумя твёрдыми опорами','пол, стену либо потолок','толщину 5 футов','Мудрости (Внимательность) со Сл 15','начинающее свой ход','входящее в неё в свой ход','спасброске Ловкости со Сл 13','в том числе опутанное','проверке Силы со Сл 13','КД 10; 5 хитов');
holds(432,'видеть цзянши','30 футов','Мудрости со Сл 14','не является недееспособным','1 минуту','конце каждого своего хода','эффект на нём заканчивается','24 часа');
holds(433,'атаку Корнем','120 футов','исходной точкой атаки','на каждом ходу реакцию','провоцированной атаки этим корнем','КД 15, 45 хитов','немагических атак','не наносит урона дереву','до 5 активных','один из них уходит');
holds(434,'Интеллектом 5 или выше','Мудрости со Сл 16','ничком','недееспособным','1 минуты','в конце каждого своего хода','получает урон, пока лежит ничком','с преимуществом');assert.doesNotMatch(selected(434).russian,/немедленно повторить/);
holds(435,'в 1-й раз за ход','10 футов','Харизмы со Сл 13','намеренно лгать','пока не начнёт свой ход дальше 10 футов','знают о нём','шериф знает');
holds(436,'Бонусным действием','магический доспех','которых касается','КД 13 + модификатор Ловкости','критическое попадание','обычным попаданием','бонусным действием','снимут','умрёт');
holds(437,'Бонусным действием','помеху броскам атаки против него','только на снежной местности','Пролёт (только в облике зимнего вихря)','не вызывает провоцированных атак','вылетает из досягаемости врага');assert.equal(selected(437).russianName,'Скрывающий снег (только в истинном облике)');
holds(438,'чаша пуста','броски атаки и проверки характеристик','не приводят к выплёскиванию','сбив каппу с ног','две успешные атаки захвата','первую','вторую','пока он схвачен');
holds(439,'20 футов по прямой','Рог в тот же ход','Большого или меньшего','Сл высвобождения 15','опутанной','18 (4d8)','в начале каждого своего хода','по другим целям');
holds(440,'три магические носовые фигуры','хотя бы одна','Мудрости (Внимательность)','Вопль','КД 15, 20 хитами','дробящему и колющему','ядом и психической энергией','всех фигур','до 0','не наносит урона крабу');
holds(441,'до 0','ребра 30 футов','1 час','половину своих хитов','больше половины','из воды и высушить','не может восстановить облик');
holds(864,'d6','60 футов','слышит краба','Мудрости со Сл 16','1 минуту','24 часа','18 (4d8)','Телосложения со Сл 16','9 (2d8)','звуком','ошеломлённым до конца своего следующего хода','половину урона и не становится ошеломлённым');
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[`${dependency.sourceTitle}\0${dependency.english}`],{name:dependency.russianName,desc:dependency.russian});assert.equal(review.existingDependencies.length,4);
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let formatNegatives=0;
for(const row of review.entries.filter(value=>value.sourceFormattingRepair)){
 for(const field of ['rawEnglish','rawSha256','sourceName','sourceDocument']){const changed=structuredClone(row);changed.sourceFormattingRepair[field]+=' My edit.';assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
 const absent=structuredClone(row);delete absent.sourceFormattingRepair;assert.throws(()=>assertPublishedSourceFormatting(absent));formatNegatives++;
}
assert.equal(parseRulesBlocks(selected(427).russian)[1].items.length,3);assert.equal(parseRulesBlocks(selected(864).russian)[1].rows.length,5);
for(const replacement of ['| 3-4 | |','| 3-5 | Сводящий с ума вопль.']){const changed=structuredClone(selected(864));changed.russian=changed.russian.replace('| 3-4 | Сводящий с ума вопль.',replacement);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}assert.equal(formatNegatives,12);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:26,liveFields,creatures:21,publications:6,sourceFormattingRepairs:2,formatNegativeCases:formatNegatives,wailOutcomeRows:3,stanceItems:3,fourApprovedChildrenReused:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
