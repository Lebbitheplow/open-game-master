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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-fourteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 42);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 33);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 21);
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
has(582,'отступить за союзника','в незанятое пространство','союзник становится целью');assert.doesNotMatch(selected(582).russian,/меняются местами/);
has(583,'гася открытый огонь','Телосложения со Сл 13','на 1 минуту','броски атаки оружием и спасброски Телосложения для поддержания концентрации','в конце каждого своего хода');assert.doesNotMatch(selected(583).russian,/все спасброски|броски атаки заклинанием/);
has(584,'слышит её предсказание','Мудрости со Сл 14','магически проклинается на 1 час','спасброски от Зловещего воя');has(585,'получает урон','в пределах 60 футов','Предречение смерти');
for(const i of [586,587])has(i,'Рукопашная атака оружием','дистанция 0 футов','в пространстве трактирной потасовки','половина хитов или меньше');
has(588,'Дальнобойная атака оружием','20/40 футов','колющего урона');
has(590,'воспламеняемый предмет, который никто не носит и не несёт');has(591,'две атаки','заменить одну атаку','Колдовства');
for(const i of [592,593])has(i,'Творческое самовыражение');
has(594,'видит или слышит','14 (4d6) урона звуком и 7 (2d6) урона психической энергией','броски атаки и проверки характеристик','до конца своего следующего хода','половину урона');assert.doesNotMatch(selected(594).russian,/спасброски.*с помехой/);
has(596,'Среднего или меньшего размера','спасброске Силы со Сл 14');
has(597,'2d4 привидений доброго мировоззрения, уреев или коатлей','1d4 храмовых псов, единорогов или призраков доброго мировоззрения','одного бурака или дэва','на 1 минуту','отпустит их действием');
has(598,'бонус +5 к КД до начала своего следующего хода');has(599,'одну атаку Когтями');has(600,'немедленно повторить спасбросок','одно действующее на него состояние');
has(601,'империи упырей','нежити или небожителю','может реакцией','и совершить одну атаку','не провоцирует атаки','**Летучие мыши.**','мышей-посыльных','гигантская вампировая летучая мышь','даракхулов, летучих мышей-оборотней, дампиров и вампиров');
assert.equal(selected(601).english.split(selected(601).editorialSourceBoundary.exactMarker).length,2);assert.equal(selected(601).russian.split('**Летучие мыши.**').length,2);assert.ok(selected(601).editorialSourceBoundary.mechanicalEnglish.endsWith("The creature doesn't provoke an opportunity attack from this movement."));
has(602,'Если обе атаки','по одному существу','отравленной до конца своего следующего хода');
has(603,'гуманоида','видит в пределах 30 футов','слышит кошку','с обычной скоростью','в конце каждого своего хода','24 часа');assert.doesNotMatch(selected(603).russian,/недееспособна|получает урон не от кошки|лаву|провоцированных атак/);
has(604,'она недееспособна','по кратчайшему пути','в пределах 5 футов','не избегает провоцированных атак','перед перемещением на местность, наносящую урон','получает урон не от кошки','24 часа');
has(605,'Если цель слышит визг','Телосложения со Сл 12','до конца своего следующего хода','в случайном направлении');assert.doesNotMatch(selected(605).russian,/ошеломл|Смятение/);
has(606,'досягаемость 0 футов','в пространстве роя','3 (1d6)','половина хитов или меньше');
has(607,'три рукопашные атаки','Вместо этого','дважды использовать Обжигающую струю');
has(608,'в пределах 20 футов','Телосложения со Сл 14','ослеплённой на 1 минуту','в конце каждого своего хода');
has(609,'вплоть до 10 футов');
has(610,'радиусом 10 футов и глубиной 5 футов','впервые за ход','спасброске Силы со Сл 13','схваченным песком','в начале каждого своего хода','при провале погружается','2 фута или больше','3 фута или больше','вместо этого становится опутанным');assert.doesNotMatch(selected(610).russian,/проверку Силы|задыха|4 фута/);
for(const[i,dc]of[[611,14],[612,15]])has(i,'обе атаки попадают по одному существу',`Сл высвобождения ${dc}`,'только одно существо');
has(613,'две атаки Шипами бороды и одну атаку Глефой');
has(614,'отравленной на 1 минуту','Пока цель отравлена таким образом','не может восстанавливать хиты','в конце каждого своего хода');
has(615,'не являющееся конструктом или нежитью','теряет 3 (1d6) хита в начале каждого своего хода','урон от раны увеличивается на 3 (1d6)','Любое существо может действием','проверке Мудрости (Медицина) со Сл 10','при условии, что она способна восстанавливать хиты');
has(616,'отравлено атакой Шипы бороды этого дьявола','адской раны, нанесённой его Глефой','недееспособной до конца своего следующего хода');
has(617,'две атаки Боевым топором и одну атаку Укусом');
has(618,'может реакцией','невраждебное существо','бросок атаки или спасбросок','слышит и понимает','только одну кость Лидерства','вождь медведелюдов недееспособен');assert.doesNotMatch(selected(618).russian,/с преимуществом/);
has(619,'Громовой топот или Боевую песнь','1 атаку Укусом и 1 атаку Боевой флейтой');
has(620,'кубом со стороной 15 футов','спасбросок Силы со Сл 15 предотвращает и урон, и падение');assert.doesNotMatch(selected(620).russian,/половину урона|Телосложения/);
has(621,'дружественное существо','против очарования или испуга','до конца следующего хода медведелюда');
has(623,'Если цель слышит медведелюда','Харизмы со Сл 15','проверки характеристик, броски атаки и спасброски','до начала следующего хода медведелюда');
has(624,'сопротивлением дробящему, колющему и рубящему урону','Броски атаки по медведелюду в бешенстве совершаются с преимуществом');assert.doesNotMatch(selected(624).russian,/немагическ/);
assert.ok(!selected(622),'The already reviewed thunderstomper Frenzy is not rewritten or counted again');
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
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,editorialSourceBoundaryRetained:1,alreadyReviewedFrenzyUntouched:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
