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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighty-seventh-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 36);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 30);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 20);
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
assert.equal(review.existingDependencies.length,14);const formatNegatives=0;
for(const i of [3474,3477,3487])assert.equal(selected(i),undefined,'Incomplete source or orphan lore cannot become an ordinary full-definition binding');
has(3447,'Завораживающую спираль','3 атаки Ложноножкой','Поглощение');has(3448,'Огромного или меньшего','если не способна дышать под водой','в начале каждого хода слизи','Телосложения Сл 16','иначе получает 21 (6d6)','2 Огромных','до 8 существ Большого или меньшего','существо в пределах 5 футов','действием','проверку Силы Сл 16');assert.doesNotMatch(selected(3448).russian,/половину урона/);
has(3449,'видит рыб','Мудрости Сл 16','недееспособным на 1 минуту','скорость уменьшается до 0','в конце каждого своего хода','всех слизей-косяков','24 часа');assert.doesNotMatch(selected(3449).russian,/очарован/);
has(3450,'высотой до 25 футов и радиусом до 25 футов','бонусным действием','ближайшее к отверстию');has(3451,'1 или больше','не более 2','Ловкости Сл 14','Сл высвобождения 14');
has(3452,'три атаки Всплеском краски');has(3453,'18 (3d8+5)','Бросьте кость','чётном','тёплого','нечётном','холодного','сама цель','действием удалить');assert.doesNotMatch(selected(3453).russian,/d6/);
has(3454,'35 (10d6)','холодом, если краска холодного цвета, или огнём, если тёплого','отравленным на 1 минуту','Телосложения Сл 16','Все затронутые существа больше не покрыты');
has(3455,'30 футов по прямой','Большего или меньшего'.replace('Большего','Большого'),'1-й раз','10 (3d6)','18 (4d8)','Ловкости Сл 15','не погребено','опутано','не может дышать и вставать','проверке Силы Сл 15','Погребённое существо со скоростью плавания','с преимуществом');
has(3456,'Ловкости Сл 19','63 (18d6) урона излучением','Гуманоид','до 0','умирает','пепла');assert.doesNotMatch(selected(3456).russian,/урона огнём/);
has(3457,'одну Укусом и одну Отравленной глефой');has(3458,'1d6 змей: ядовитых или летающих','через 1d4 раунда','на 1 час','бонусным действием');has(3459,'7 (1d6 + 4)','Если офиникс заряжен','5 (2d4)');has(3460,'1 минуту или до использования Удара молнией');has(3461,'не более чем в три','Ловкости Сл 12','5 (2d4)','больше не заряжен','не может использовать Удар молнией, пока не заряжен');
has(3462,'трёх видимых существ','Телосложения Сл 15','14 (4d6)','если является Гуманоидом','спорами офиогриба','автоматически преуспевает','даже если задерживает дыхание');assert.doesNotMatch(selected(3462).russian,/становится отравлен/);
has(3464,'две атаки Длинным мечом и одну атаку Дубинкой из черепа','три атаки Длинным луком');has(3466,'дружественное','слышит','следующий бросок атаки до начала следующего хода военачальника');has(3467,'Силы Сл 14','15 футов','на 5 или больше','ошеломлённым до конца своего следующего хода');
has(3468,'слышит менестреля','Мудрости Сл 14','7 (2d6)','первый бросок атаки до конца своего следующего хода');has(3469,'Менестрель или существо, которого он касается','на 1 час','атакует или накладывает');has(3470,'радиусом 10 футов','60 футов','Телосложения Сл 14','13 (3d8)','неорганического материала','с помехой','никто не держит и не носит');has(3471,'120 футов','10 футов от узора','Мудрости Сл 14','очаровано на 1 минуту','недееспособно','скорость равна 0','получает урон','действием встряхивает');assert.doesNotMatch(selected(3471).russian,/повторить спасбросок|30-футовым/);
has(3475,'две атаки');has(3476,'своей скорости','видит или слышит');assert.doesNotMatch(selected(3476).russian,/Рывок|слышащий его/);
has(3478,'18 (3d6 + 8)','Телосложения Сл 18','не может восстанавливать хиты','14 (4d6)','в начале каждого своего хода','в конце каждого своего хода');assert.doesNotMatch(selected(3478).russian,/1 минут/);
has(3479,'укусом','Цепом','Растаптыванием','четыре атаки Броском пламени');has(3480,'проверку характеристики или атаку','с преимуществом');assert.doesNotMatch(selected(3480).russian,/спасброс/);
has(3481,'Мудрости Сл 12','При провале','действием в свой следующий ход','ближайшее существо, кроме сироты тьмы','При успехе существо получает 7 (2d6)','иммунитетом к состоянию Очарованный');
has(3482,'две собачьими головами и одну змеиной','обеими собачьими головами в одном раунде','Силы Сл 12');has(3483,'5 (1d4 + 3)','Телосложения Сл 12','14 (4d6)','отравленной на 1 минуту');assert.doesNotMatch(selected(3483).russian,/повторить|повторять/);
has(3484,'Телосложения Сл 13','14 (4d6)','наибольшему количеству','одному существу','от предыдущего использования этого действия, они складываются','половину его максимума хитов','без крови');
has(3485,'Харизмы Сл 13','не может стать целью','сохраняет контроль','не нужно есть и пить','Сопротивление магии','проверки Харизмы','спасброски Мудрости','дольше одного хода','Один раз в каждые 24 часа','Мудрости (Проницательность) Сл 13','хиты цели не уменьшатся до 0','бонусным действием','Рассеиванием зла и добра','5 футов','60 футов','21 (6d6)','Телосложения Сл 13','24 часа');assert.doesNotMatch(selected(3485).russian,/не может атаковать|4d8|каждого продолжительного отдыха/);
has(3486,'не более девяти','Харизмы Сл 13','3 (1d6)','максимум хитов уменьшается на ту же величину','продолжительный отдых','максимум хитов уменьшается до 0','сразу замечают урон, но не его источник');assert.doesNotMatch(selected(3486).russian,/временные хиты|половину урона/);
has(3488,'30 футов от носителя','Харизмы Сл 13','21 (6d6)','временные хиты','одному существу','Оглохшее существо');
has(3489,'меньше половины максимума хитов','любым другим существом-шотом','10 футов','все свои оставшиеся хиты','превышать обычный максимум хитов','принять такое слияние один раз в 24 часа');assert.doesNotMatch(selected(3489).russian,/временные хиты|умирает/);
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
