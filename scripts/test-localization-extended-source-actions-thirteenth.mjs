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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 53);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 37);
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
has(529,'непрозрачную стену','укрытие наполовину','прикоснулось к азеру','повторного использования');
has(530,'При успехе','и отталкивается, но не сбивается с ног','Весь немагический огонь');
has(531,'радиусе 5 миль','происходят мгновенно','**Призыв молнии (стоимость 2 действия).**','в пределах 100 футов','в пределах 5 футов','Ловкости со Сл 20');
assert.equal(selected(531).english.split('Call Lightning (Cost 2 Actions).').length,2);
assert.equal(selected(531).russian.split('Призыв молнии (стоимость 2 действия).').length,2);
has(532,'отравленной на 1 минуту');has(533,'как при провале спасброска от заклинания Смятение','до конца своего следующего хода');
has(534,'которое азиза видит','выбирает её целью рукопашной атаки','с помехой');assert.doesNotMatch(selected(534).russian,/ослепл[её]н|попадает/);
has(535,'+6 к попаданию','3 (1d6)','Заразной молнии');assert.doesNotMatch(selected(535).russian,/спасброс/);
has(537,'+5 к попаданию','6 (1d6 + 3)','спасброске Телосложения со Сл 10');
has(536,'внутри этого эффекта или в пределах 5 футов');assert.doesNotMatch(selected(536).russian,/30 футов/);
has(538,'в пределах 30 футов','места удара молнии или нанесения урона');
for(const i of [540,542,544]){has(i,'попадает по цели рукопашной атакой','3d10 лет','проверки характеристик и спасброски','Силу, Ловкость и Телосложение','умирает','автоматически','через 24 часа','Высшего восстановления');assert.doesNotMatch(selected(i).russian,/продолжительного отдыха|16 \(3d10\)/);}
assert.equal(selected(540).russian,selected(542).russian);assert.equal(selected(540).russian,selected(544).russian);
has(545,'в пределах 5 футов','с помехой','Зачарованное оружие');has(546,'двумя руками','Зачарованное оружие');
has(547,'22 (4d6 + 4)','Зачарованное оружие');assert.doesNotMatch(selected(547).russian,/18 \(4d6 \+ 4\)/);
has(548,'которое всадник видит','за последнюю минуту','Зарядом всадника или Длинным мечом','16 (3d10)','до завершения существом продолжительного отдыха','на 24 часа');assert.doesNotMatch(selected(548).russian,/копь|автоматически обращается вспять через 24/);
assert.ok(selected(548).field.startsWith('printed.bonus['));
has(549,'спасброске Мудрости со Сл 11','бросок атаки с помехой');assert.doesNotMatch(selected(549).russian,/испуган/);
has(550,'Дальнобойная атака оружием','урона звуком','Если паук-крикун наносит критическое попадание, он отталкивается на 5 футов от цели');
has(551,'Паук-крикун отталкивается на 15 футов','противоположном конусу');has(552,'союзник в пределах 15 футов','урон звуком','одну из целей','с помехой');
has(553,'Дальнобойная атака оружием','14 (2d10 + 3)','лишь один спасбросок за ход','каждого квадрата','3 раунда');assert.doesNotMatch(selected(553).russian,/половину.*урона|1 минуту/);
has(554,'видит в пределах 30 футов','18 (4d8)','половину урона','на 1 минуту');assert.doesNotMatch(selected(554).russian,/лишь один спасбросок|3 раунда/);
has(555,'восстанавливает 7 (2d6)','избавляется от любой болезни или яда','Затем цель','скорость уменьшается вдвое','штраф −2 к КД и спасброскам Ловкости');
for(const i of [557,558])has(i,'не может восстанавливать хиты до начала следующего хода балары');
has(559,'вплоть до половины своей скорости','не провоцирует атаки');has(560,'через те же пространства','в пространстве существа или ближайшем к нему пространстве');
has(562,'критическое попадание','1-3','4-6','требующее двух рук','скорость уменьшается вдвое','без конечностей');
has(563,'либо перемещаться, либо совершать действие, но не то и другое');assert.doesNotMatch(selected(563).russian,/1 минут|конца.*хода/);
has(564,'схваченной','Сл высвобождения 13','парить','1 единицу урона электричеством в начале каждого своего хода','проверку Ловкости (Акробатика) со Сл 12','пролететь 10 футов');assert.doesNotMatch(selected(564).russian,/опутан|спасбросок Ловкости/);
has(565,'всех существ','вплоть до 10 футов','бонусным действием','одну атаку Укусом');
has(567,'досягаемость 45 футов','Силы со Сл 19','вплоть до 40 футов');has(572,'досягаемость 30 футов','Силы со Сл 20','вплоть до 25 футов');
has(568,'90-футовый','Телосложения со Сл 19','28 (8d6) урона огнём и 28 (8d6) урона звуком','падая ничком при провале');
has(569,'от рукопашной атаки оружием','Молниевым мечом');has(570,'дальнобойной атаки оружием, заклинания, эффекта области или магического эффекта','Телепортацию, а затем','Огненным кнутом');
has(571,'бросает кости урона трижды вместо двух раз');assert.doesNotMatch(selected(571).russian,/утраивает.*урон|модификатор.*три/);
for(const i of [574,581]){has(i,'невраждебное существо','бросок атаки или спасбросок','слышит и понимает','только одну кость Лидерства','главарь недееспособен');assert.doesNotMatch(selected(i).russian,/с преимуществом|проверку характеристики/);}
has(575,'выбирает его целью атаки','меняются местами','союзник становится целью');
for(const [i,dc]of [[576,11],[579,14]])has(i,`спасброске Ловкости со Сл ${dc}`,'носит или несёт','не больше 10 фунтов','не может быть оружием','обвивать цель или быть прочно к ней прикреплённым');
has(578,'разбойник и головорез под командованием','половины своей скорости','не провоцирует атаки');
has(580,'5 (1d4 + 3)','8 (2d4 + 3)','для рукопашной атаки');
for(const dependency of review.existingDependencies)assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
let negativeSources=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of [undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});
  assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,completeCombinedLegendaryField:1,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
