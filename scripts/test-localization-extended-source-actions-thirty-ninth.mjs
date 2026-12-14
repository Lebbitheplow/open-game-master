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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-thirty-ninth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 36);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 24);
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
assert.equal(review.existingDependencies.length,3);assert.ok(!selected(1637));
has(1632,'Среднего или меньшего размера','Силы Сл 13','не сбивается с ног');
has(1633,'гуманоид и великан','300 футов','Мудрости (Выживание)','дополнительных затрат перемещения','бонусное действие','недееспособной','действием завершить песню','Множественное внушение','8 часов','продолжительный отдых');assert.doesNotMatch(selected(1633).russian,/Массовое внушение/);
has(1634,'три атаки асгардским боевым топором или одну атаку ручным топором');has(1635,'одной рукой','двумя руками');
has(1636,'две атаки боевым топором или три атаки «Небесный заряд»','одну атаку','если оно доступно');
has(1638,'не может использовать мультиатаку','в первый раз');
for(const i of [1639,1644])has(i,'Среднего или большего размера','как минимум 10 хитов','электричеством или рубящему','половина текущих хитов','в меньшую сторону','на одну категорию размера меньше');
has(1640,'целью атаки или заклинания','сопротивление любому урону, кроме урона силовым полем','схваченный','опутанный');assert.doesNotMatch(selected(1640).russian,/невидим|на 1 минуту|сквозь стен/);
has(1642,'которую он видит','радиусом 20 футов','на 1 минуту','в момент его появления','магической тьмой','1-го уровня или ниже','рассеивается');assert.doesNotMatch(selected(1642).russian,/в начале каждого|каждый ход|впервые за ход/);
has(1643,'значение Интеллекта уменьшается на 1d4','Интеллект до 0','короткий или продолжительный отдых');assert.doesNotMatch(selected(1643).russian,/максимум хитов/);
has(1646,'Большого или меньшего размера','в течение 1 минуты','спасброски Мудрости','проверку Силы Сл 15','5 рубящего урона','КД 10');assert.doesNotMatch(selected(1646).russian,/спасбросок Силы/);
has(1647,'на земле','первозданной чумой','Носитель чумы','половину урона, не сбивается с ног и не заражается');
has(1648,'Три атаки «Удар» или две атаки «Скачущий камень»');has(1649,'другому существу','Сл 16, иначе','9 (2d8)');assert.doesNotMatch(selected(1649).russian,/половину/);
has(1650,'Стихийный локус','заменить одну атаку','Порождения элементалей');
has(1651,'Большого или меньшего размера','Сл высвобождения 15','только одно существо');
has(1652,'Оживление отрубленной головы','затем','2 атаки','Бородовидный топор','Метательные топоры');
has(1653,'уязвимость','в начале каждого хода палача','каждая прикреплённая голова','спасброски Телосложения для поддержания концентрации','не более 4 голов','Любое существо, включая цель','действием отсоединить','30 футов за раунд');assert.doesNotMatch(selected(1653).russian,/проверку Силы|4 существ/);
has(1657,'Два элитных кобольда','объединить свои действия','шириной 5 футов','одного из них','половину урона и не сбивается с ног');
for(const i of [1658,1659])has(i,'спасброске Силы','на расстояние до');
has(1661,'каждого врага','от точки, которую он видит');assert.doesNotMatch(selected(1661).russian,/каждого существа/);
has(1662,'Вместо нанесения урона','Любое существо, включая цель','проверку Силы Сл 14');assert.doesNotMatch(selected(1662).russian,/спасбросок Силы/);
has(1664,'существо или воспламеняющийся предмет','действие','в начале каждого своего хода');has(1665,'никто не носит и не несёт');
has(1666,'Телосложения Сл 11','урона звуком');assert.doesNotMatch(selected(1666).russian,/психической энергией|некротической энергией/);
has(1667,'25 футов','выйти за эти пределы','союзников опасности','В начале каждого своего хода','Харизмы Сл 13');
has(1668,'гуманоида','ошеломлённой на 1 раунд');
has(1669,'одну рукопашную атаку и накладывает заговор');
has(1670,'попадают рукопашной атакой','реакцией','ячейку заклинания','10 (3d6)','2-го уровня или выше','1d6 за каждый уровень ячейки выше 1-го');
has(1671,'видимое им','Интеллектом 6 или выше','превышает Сл на 5 или больше','В остальных случаях цель не замечает','сопротивление урону психической энергией','с помехой','Принуждения','только к одной цели','на предыдущей оканчивается');assert.doesNotMatch(selected(1671).russian,/очарован/);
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
