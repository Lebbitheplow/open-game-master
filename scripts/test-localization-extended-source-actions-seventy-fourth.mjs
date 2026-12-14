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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 29);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 16);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 14);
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
assert.equal(review.existingDependencies.length,17);let formatNegatives=0;
has(2922,'попадает дальнобойная атака','по атакующему','из других источников');assert.doesNotMatch(selected(2922).russian,/Волшебную стрелу|дальнобойная атака оружием/);
has(2923,'Большого или меньшего размера','Силы Сл 17','Сл высвобождения 17','цель опутана');assert.doesNotMatch(selected(2923).russian,/урона|бросок атаки/);
has(2924,'три атаки когтями','Жалом хвоста-плети');
has(2925,'на 1 раунд','длительность отравления складывается');
has(2926,'досягаемость 5 фт.','1d6 урона ядом','также отравлена когтями мамуры','в начале каждого своего хода');
has(2927,'три атаки когтями','Жалом хвоста-плети');has(2928,'досягаемость 10 фт.','7 (2d6)','на 1 минуту','3 (1d6)','в конце каждого своего хода');
has(2929,'Ловкости Сл 15','случайно выбранный магический предмет','Разрушение маны','Харизмы Сл 15','непотраченных ячеек заклинаний самого низкого уровня');
has(2930,'обе атаки попадают по одному живому существу','ошеломлённым до конца своего следующего хода');assert.doesNotMatch(selected(2930).russian,/спасбросок|Сл /);
has(2931,'Телосложения Сл 13','на 5 или больше','на 10 или больше','теряет сознание','в конце каждого своего хода');assert.doesNotMatch(selected(2931).russian,/на 1 минуту/);
has(2935,'столько атак укусом, сколько у него голов','две атаки секирой');
has(2936,'параметры роя насекомых','скорость полёта 30 футов','на 1 день','только один рой','предыдущий рой рассеивается');
has(2937,'обе атаки Хвостовым шипом попадают по одному существу','Телосложения Сл 13');has(2938,'попадает по ней рукопашной атакой','Ловкости Сл 13');assert.doesNotMatch(selected(2938).russian,/половину/);
for(const i of [2939,2944])has(i,'две атаки трезубцем','Одну из них');
for(const i of [2940,2945])has(i,'5 (1d10) урона электричеством','возвращается в руку марида');
for(const i of [2941,2946]){has(i,'Большого, Среднего или Маленького размера','проверку Силы Сл 18','КД 10, 20 хитами','уязвимостью к рубящему урону','иммунитетом к дробящему урону, яду и психической энергии');assert.doesNotMatch(selected(i).russian,/Крошечн|Огромн|спасбросок/);}
for(const i of [2942,2947]){has(i,'радиусом 30 футов','10 миль в час','через 10 минут','Марид видит сквозь этот туман');assert.doesNotMatch(selected(i).russian,/концентрац|на 1 час/);}
for(const i of [2943,2948]){has(i,'на 20 футов','не дальше чем на 60 футов от него','падает ничком','Ловкости Сл 18');assert.ok(selected(i).russianName.includes('когда окровавлен'));}
has(2949,'две атаки кинжалами, две атаки булавами и две атаки длинными мечами','Две атаки кинжалами','одной атакой хвостом');
has(2950,'может автоматически попадать по ней хвостом','Сл высвобождения 17');assert.doesNotMatch(selected(2950).russian,/автоматически получает|каждый ход|бесплатн/);
has(2951,'не более чем двум дружественным существам','которых видит','реакцией','половины своей скорости','не провоцирует атаки','доступ к реакции Парирование','следующий бросок атаки оружием','до начала следующего хода марилит');
has(2952,'две когтями и одну Удушающей лозой');has(2953,'не может дышать, говорить','с вербальными компонентами','в начале каждого хода болотного ужаса','три лозы','только одну цель');
const tactics=selected(2951);for(const mutate of [x=>{x.slug='my-homebrew'},x=>{x.russian=x.russian.split('\n').slice(0,-1).join('\n')},x=>{x.russian=x.russian.replace('**Марш!**','**Другая команда!**')},x=>{x.sourceFormattingRepair.rawEnglish+=' My own rule.';x.sourceFormattingRepair.rawSha256=hash(x.sourceFormattingRepair.rawEnglish)},x=>{x.russian=x.russian.replace('**Вспомните выучку!**','**Защищайтесь!**')}]){const changed=structuredClone(tactics);mutate(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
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
