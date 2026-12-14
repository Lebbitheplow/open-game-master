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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fifteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 51);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 33);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 27);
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
has(625,'две атаки Ударом','Вместо этого','дважды использует Стальной снаряд');
has(626,'36 (8d8) дробящего урона','половину урона','не сбивается с ног','Голем немедленно рассыпается');assert.doesNotMatch(selected(626).russian,/умирает/);
has(627,'две атаки Молотом','Большого или меньшего размера','спасброске Силы со Сл 17');
has(628,'спасброске Ловкости со Сл 17','9 (2d8) урона излучением в начале каждого своего хода','Любое существо может действием','проверке Мудрости (Медицина) со Сл 14','магическое лечение');
has(629,'видит в пределах 120 футов','Ловкости со Сл 17','опутанной','до конца своего следующего хода');has(630,'враждебное существо','слышит рёв','Мудрости со Сл 17','до конца своего следующего хода');
for(const[i,other]of[[629,631],[630,632]]){assert.equal(selected(i).sourceDuplicateFields.length,1);assert.equal(selected(i).sourceDuplicateFields[0].sourceIndex,other);assert.ok(selected(i).field.startsWith('printed.bonus['));assert.ok(selected(i).sourceDuplicateFields[0].field.startsWith('printed.legendary['));}
assert.equal(selected(634).russianName,'Клешня');has(634,'Среднего или меньшего размера','цель опутана','каждая из которых может держать в захвате только одну цель');
has(635,'в один ход','один спасбросок с помехой','суммарного урона всех перекрывающихся конусов','вместо отдельного спасброска');
has(636,'досягаемость 0 футов, 1 цель в пространстве роя','половина хитов или меньше');
has(637,'Телосложения со Сл 13','Паразитические амёбы');
has(638,'спасбросок Силы со Сл 13','если не умеет дышать под водой','цель выталкивается','В начале каждого хода аномалии','Телосложения со Сл 13','действие','проверке Силы со Сл 13');
for(const i of[639,640])has(i,'не являющееся эльфом или нежитью','парализованной на 1 минуту','в конце каждого своего хода');
has(641,'Харизмы со Сл 14','броски рукопашной атаки с преимуществом','к ближайшему существу, кроме духа','броски атаки по цели в ярости');assert.doesNotMatch(selected(641).russian,/сопротивлени/);
has(642,'у которого есть голова и меньше половины его максимума хитов','одна голова','если не может выжить без утраченной головы');
has(643,'а затем атаку Сдавливанием');has(644,'схваченное бехиром','ещё никого не проглотил','полное укрытие от атак извне','в начале каждого хода бехира');assert.doesNotMatch(selected(644).russian,/изрыгает|других эффектов/);
assert.ok(!selected(645).ability.endsWith(')'));assert.ok(selected(645).russianName.endsWith(')'));has(645,'попадают рукопашной атакой','немедленно перезаряжает и использует Электрическое дыхание','включая атакующего');
has(646,'дальнобойной атакой или атакой по области','которое он видит','Телосложения со Сл 13','ослеплённым на 1 минуту','в конце каждого своего хода');
has(647,'Получив урон от атаки','невидимым на 1 минуту или до того, как совершит атаку');has(648,'не получает урона','атакующий или заклинатель','равный нанесённому урону электричеством');
has(649,'заменить атаку Укусом использованием Проглатывания');
has(650,'захват оканчивается','только одно существо','30 урона или больше','в конце этого хода','падает ничком','в пределах 10 футов','15 футов перемещения');
has(651,'1d6 флаконов','2d6 раундов','бонус +4 к значениям Силы и Телосложения','увеличивается вчетверо','штраф -4 к значениям Интеллекта и Мудрости');assert.doesNotMatch(selected(651).russian,/с преимуществом|удваивается/);
has(652,'из крови Мечуити','В течение 1 минуты','с преимуществом спасброски и проверки характеристик','скорость ходьбы и лазания удваивается','помеху на спасброски и проверки характеристик','1d4 + 1');assert.doesNotMatch(selected(652).russian,/бонус \+4|вчетверо/);
has(653,'2 степени истощения','уже полученные степени истощения сохраняются','не умирает автоматически','до полного восстановления цели от урона холодом');
has(654,'одну степень истощения','любого бели','шестую степень истощения','вместо этого оно опускается до 0 хитов','Существо, опустившееся до 0 хитов таким образом');assert.doesNotMatch(selected(654).russian,/полного восстановления.*холод/);
has(655,'спасброске Силы со Сл 16','и сбивается с ног');has(656,'44 (8d10) рубящего урона','Ловкости со Сл 16');
has(657,'куба со стороной до 10 футов','со всем, что носит или несёт','Огромной','проверки Силы и спасброски Силы','наибольшего размера','труднопроходимой местностью');
has(658,'Сл высвобождения 12','немедленно бонусным действием','Удушение');has(659,'бонусным действием','спасброске Силы со Сл 14','захват разрывается');assert.doesNotMatch(selected(659).russian,/22 \(5d8\)|Телосложения/);
has(660,'прикрепляется','только действие Удушение','не расходуя собственного перемещения','5 футов своего перемещения','включая саму цель','проверке Силы со Сл 14');
has(661,'не являющемуся конструктом или нежитью','Телосложения со Сл 14','22 (5d8) урона ядом','половину урона','оставшееся число раундов, на которые хватает воздуха, уменьшается на 1');
has(663,'больше не схвачено, но ослеплено и опутано','14 (2d8 + 5) колющего урона плюс 27 (5d10) урона ядом','20 урона или больше','Телосложения со Сл 17','5 футов перемещения');
has(664,'две атаки Ударом','Среднего или меньшего размера','Заключение в нарост');has(665,'Большого или меньшего размера','двух других существ');
has(666,'в мшистый нарост','захват оканчивается','21 (6d6) урона ядом','только одно существо');assert.doesNotMatch(selected(666).russian,/27 \(5d10\)|извергает|20 урона/);
has(667,'а также в пределах 5 футов','Силы со Сл 12','половину дробящего урона');
has(668,'все три атаки Щупальцем','Подтягивания');has(669,'Среднего или меньшего размера','то же щупальце против другой цели','двумя щупальцами или большим их числом','также опутано');assert.doesNotMatch(selected(669).russian,/Попадание:.*урона/);
has(672,'результат спасброска ниже Сл на 5 или больше','одну степень истощения');
has(673,'Независимо от попадания или промаха','в пределах 15 футов от цели','знающие о присутствии','на 1 минуту');
has(675,'существам без плоти','металлу, дереву','в начале каждого своего хода','проверки характеристик, чтобы плыть','потратив 5 футов перемещения','проверке Силы со Сл 15');assert.equal(selected(675).sourceWitness.confirmedText,'creatures without flesh');
has(676,'2 атаки Укусом или больше','Силы со Сл 17','в случайном направлении','сбивается с ног');
has(677,'следующие два спасброска от смерти','в течение следующих 7 дней','не совершит два спасброска от смерти','Снятие проклятия');
has(678,'которое слышит вой','Мудрости со Сл 17','Испуганное существо, концентрирующееся на заклинании','Телосложения со Сл 17');
assert.ok(!selected(670),'The already translated Ice Slide is preserved');
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let negativeSources=0,duplicateSourceFields=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of[undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
 if(getEntryDetail)for(const duplicate of row.sourceDuplicateFields??[]){
  const entry=getEntryDetail('monsters',row.slug),before=JSON.stringify(entry),actual=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);actual.source={name:entry.name,document:entry.document};
  const field=/^printed\.(\w+)\[(\d+)\]$/.exec(duplicate.field),raw=actual[field[1]][+field[2]];assert.equal(raw.name,row.ability);assert.equal(raw.desc,row.english);assert.equal(raw.engine,duplicate.sourceEngine);
  const shown=printedBlockDisplay(actual,'ru')[field[1]][+field[2]];assert.equal(shown.name,row.russianName);assert.equal(shown.desc,row.russian);assert.equal(shown.engine,duplicate.sourceEngine);assert.equal(JSON.stringify(entry),before);duplicateSourceFields++;
 }
}
if(fixture){assert.equal(duplicateSourceFields,2);assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);}
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,duplicateSourceFields,existingDependencies:review.existingDependencies.length,alreadyReviewedIceSlideUntouched:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
