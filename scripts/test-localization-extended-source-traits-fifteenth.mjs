import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
import { assertTrollSourceTable } from "./lib/localization-cave-troll-source-table.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { parseRulesBlocks } = await import("../src/lib/help/rules-text.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/extended-source-traits-fifteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const joinedParentTable=read("docs/localization/upgrades/v0.45.1/additional-troll-source-tables-review.json").entries.find(row=>row.slug==="faerie-eater-troll-a5e");
assertTrollSourceTable(joinedParentTable,read("src/lib/i18n/printed-source-repairs-ru.json").find(row=>row.id===joinedParentTable.id));

const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 13);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 12);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 10);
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
  assert.deepEqual(parseRulesBlocks(row.russian).map(block=>block.kind),parseRulesBlocks(row.english).map(block=>block.kind));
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
    actual.source = { name: entry.name, document: entry.document };
    const shown=printedBlockDisplay(actual,"ru")[field[1]];
    if(row.sourceIndex===280){
      assert.equal(joinedParentTable.approvedRussianParent.desc,row.russian);
      assert.ok(joinedParentTable.russian.startsWith(row.russian+"\n\n"));
      assert.equal(joinedParentTable.russian.split(row.russian).length-1,1);
      assert.equal(shown.filter(part=>part.name===joinedParentTable.russianName&&part.desc===joinedParentTable.russian).length,1,"The whole exact source table, including the former parent paragraph, appears once");
    }else assert.equal(shown.filter(part=>part.name===row.russianName&&part.desc===row.russian).length,1,"Every other full source field appears once");
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected = index => review.entries.find(row=>row.sourceIndex===index);
const holds = (index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`)};
holds(279,'видит безликого странника или взаимодействует','Мудрости со Сл 11','через 1 минуту после его ухода','само присутствие');
assert.equal(selected(280).russian,Object.entries(registry['pack:menagerie:cave-troll-a5e'].abilities).find(([key])=>key.startsWith('Severed Limbs\0'))[1].desc);
holds(281,'действием','Большим, Средним и Крошечным','дробящий, колющий и рубящий урон','уменьшается вдвое','проверки Силы','проверки Ловкости','характеристики не меняются');assert.doesNotMatch(selected(281).russian,/спасброс/);
holds(282,'пространство другого существа и наоборот','1 дюйм, не протискиваясь','слабо заслонено','укрытие на три четверти','извне тумана');assert.doesNotMatch(selected(282).russian,/полное укрытие|сильно заслонено/);
holds(283,'начинающее свой ход','Мудрости со Сл 13','испуганным до начала','скорость уменьшается до 0','на 5 или более','кратковременному безумию');
holds(284,'Днём','теряет Бестелесное перемещение','Прикосновение забвения','Схваченный и Опутанный','Силы равно 10','На закате или при получении любого урона','Мудрости со Сл 13','до конца своего следующего хода','Утром','спасброски совершать не требуется');
holds(285,'буквальный смысл','устного или письменного','действием читать поверхностные мысли','30 футов','не имеет ограничения длительности','бонусным действием','действием сменить цель');
holds(286,'Снятие проклятия','немедленно уничтожается','убивает гуманоида','1d4 часа','до его превращения');
holds(287,'любое живое существо смотрит прямо','бестелесным','тёмно-серая тень','труднопроходимую местность','5 (1d10) урона силовым полем','кислотой, огнём, электричеством и звуком','от немагических атак','не управляет этой особенностью');assert.doesNotMatch(selected(287).russian,/невидимым|урону холодом/);
holds(288,'30 футов','Мудрости со Сл 16','падает ничком каждый раз','Рывок либо Отход','начать свой ход вне действия взгляда','считается для него невидимым','немедленно');assert.equal((selected(288).russian.match(/Мудрости со Сл 16/g)??[]).length,2);assert.doesNotMatch(selected(288).russian,/Ловкости со Сл 16/);
holds(289,'может заставить','Мудрости со Сл 16','до начала своего следующего хода','не может совершать действия Рывок или Отход','при первом перемещении в свой ход','Ловкости со Сл 16');assert.doesNotMatch(selected(289).russian,/отвести взгляд|каждый раз, когда/);
holds(290,'по земле','по желанию','шириной 10 футов и высотой 10 футов','до начала его следующего хода','впервые за ход','10 (3d6)','горючие предметы');
holds(864,'Рукопашная атака оружием','+5 к попаданию','5 фт.','12 (2d8 + 3)','Мудрости со Сл 13','любые или все события последних 5 минут','Изменение памяти','Мастер определяет');
for(const ref of review.sourceReferences){assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:13,liveFields,creatures:10,publications:5,fullDependencies:1,divergent2016and2023GazesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
