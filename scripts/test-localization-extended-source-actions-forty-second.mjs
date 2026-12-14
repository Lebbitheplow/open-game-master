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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-second-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 17);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 15);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 4);
assert.equal(new Set(review.entries.map(row => row.document)).size, 1);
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
assert.equal(review.existingDependencies.length,2);assert.ok(!selected(1749));
has(1732,'которое знатная фея видит','попадает по ней рукопашной атакой','сверкающим скимитаром');assert.doesNotMatch(selected(1732).russian,/промахивается/);
has(1733,'в пределах 60 футов','дальнобойной атакой или выбирает её целью заклинания','Дурной глаз','если они видят друг друга');
has(1734,'провоцированные атаки против дэва','до начала своего следующего хода');assert.doesNotMatch(selected(1734).russian,/атак[а-яё]* по возможности|до конца|следующего хода дэва/);
has(1735,'другого существа','Если цель несогласна','бросок атаки с бонусом +8','восстановить цели 60 хитов','Вместо этого','нанести цели 60 урона излучением');assert.doesNotMatch(selected(1735).russian,/спасбросок|временные хиты/);
has(1736,'Зверя или Гуманоида','включая речь и телепатию','размера, способов перемещения и особенностей');
for(const i of [1737,1742,1746]){
 has(i,'гуманоида','последнего часа','временные хиты','половине максимума хитов мёртвого существа','пока не будут израсходованы','ячейки 9-го уровня');assert.doesNotMatch(selected(i).russian,/заклинание 9-го уровня|максимума хитов ангела|продолжительн.*отдых/);assert.equal(selected(i).english,selected(1737).english);assert.equal(selected(i).russian,selected(1737).russian);
}
has(1738,'дважды атакует пылающим мечом');
has(1739,'20 (4d6 + 6) рубящего урона','21 (6d6) периодического урона огнём или излучением','по выбору планетара','действием потушить','на себе или на существе в пределах 5 футов');assert.doesNotMatch(selected(1739).russian,/в начале|в конце/);
has(1740,'длиной 100 футов и шириной 5 футов','спасбросок Ловкости','56 (16d6)');assert.doesNotMatch(selected(1740).russian,/Сл|Сложност/);
for(const i of [1741,1748]){has(i,'другого существа','60 хитов','слепоту, проклятие, глухоту, болезнь или отравление');assert.doesNotMatch(selected(i).russian,/временные хиты|истощение/);}
has(1743,'90 футов','Мудрости Сл 20','до конца своего следующего хода','Если цель преуспевает в спасброске','любого ангела','24 часа');assert.doesNotMatch(selected(1743).russian,/или эффект на ней оканчивается/);
has(1744,'по существу в пределах 5 футов','должна попасть рукопашная атака','помеху');assert.doesNotMatch(selected(1744).russian,/союзник|щит|которое видит/);
has(1745,'радиусом 10 футов и высотой 30 футов','которую солар видит','60 футов','Ловкости Сл 21','21 (6d6) урона огнём и 21 (6d6) урона излучением');
has(1747,'промахивается по солару рукопашной атакой','Атакующий получает 21 (6d6) урона электричеством и совершает спасбросок','Телосложения Сл 24','При провале его отталкивает на 10 футов','сбивается с ног');assert.doesNotMatch(selected(1747).russian,/при успехе|половину|урона звуком/);assert.ok(selected(1747).russianName.includes('пока окровавлен'));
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
