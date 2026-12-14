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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-first-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 35);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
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
assert.equal(review.existingDependencies.length,19);let formatNegatives=0;
has(2819,'враждебных существ','не являющихся конструктами или нежитью','наибольшего урона','одной цели','до конца своего следующего хода');assert.doesNotMatch(selected(2819).russian,/сумм/);
has(2821,'Дыхание излучением.','Ловкости Сл 12','Слепящее дыхание.','Телосложения Сл 12','Мудрости Сл 12','ПО 1/2 или ниже','Длительность ослепления в источнике не указана');
has(2822,'Ловкости Сл 13','Телосложения Сл 13 в конце каждого своего хода');
has(2823,'Получив урон','Телосложения Сл 12','в конце каждого своего хода');
has(2824,'Бонусным действием','которое видит','проверки навыков');assert.doesNotMatch(selected(2824).russian,/Сл |60 футов/);
has(2825,'Взгляд неудачи','четыре атаки когтями');has(2826,'60 футов','Харизмы Сл 15','проверки характеристик');
has(2827,'18 (4d8) урона огнём и 18 (4d8) урона излучением','Ловкости Сл 17');
has(2828,'только на себя','не может использовать этот эффект, чтобы изгнать несогласное существо');
has(2829,'Телосложения Сл 14','лихорадкой линдвурма');
has(2830,'заменить одной атакой Сдавливанием');
has(2831,'отравленной до её излечения','В конце каждого продолжительного отдыха','не восстанавливает потраченные Кости Хитов','степень истощения уменьшается на одну','ниже 1');
has(2832,'Телосложения Сл 13','броски атаки с помехой');assert.doesNotMatch(selected(2832).russian,/ошеломл/);
has(2833,'Сияющим прикосновением','Лучом света','обе атаки','по одному существу','Телосложения Сл 16');
has(2834,'Мудрости Сл 16','бонусное действие','скорость уменьшается до 0','любой урон','действием растормошит');assert.doesNotMatch(selected(2834).russian,/концентрац|на 1 минуту/);
has(2835,'скорость уменьшается вдвое','пока существо не потратит действие');assert.doesNotMatch(selected(2835).russian,/повторять|повторяет/);
has(2836,'Звёздной вспышкой','Серебряный луч');
has(2837,'Ловкости Сл 13','Огонь огибает углы','если их никто не несёт и не носит');
has(2838,'четыре атаки Духовным выбросом');has(2839,'Телосложения Сл 18','59 (17d6)');
has(2840,'Силы Сл 18','если оно дышит','до начала следующего хода колосса','с вербальными компонентами','на 5 или больше');
has(2841,'кроме самого колосса','14 (4d6) временных хитов','на 1 минуту','до 0','вместо этого она восстанавливает 14 (4d8) хитов');
has(2842,'Ловкости Сл 12','Затем живой фитиль умирает');assert.doesNotMatch(selected(2842).russian,/огибает углы/);
for(const i of [2843,2844])has(i,'уменьшив урон','до своей скорости','не провоцируя атаки');assert.ok(selected(2843).russianName.includes('5 хитов'));assert.ok(selected(2844).russianName.includes('9 хитов'));
has(2845,'10 (2d6 + 3)','временные хиты в размере половины причинённого урона');
has(2846,'Ловкости Сл 13','При провале','огнём или излучением');assert.doesNotMatch(selected(2846).russian,/половину/);
has(2847,'Тяжёлой дубинкой','две атаки метательным копьём');
has(2848,'промахивается','держит щит','Силы Сл 12','10 футов');assert.doesNotMatch(selected(2848).russian,/5 футов/);
has(2849,'две атаки укусом','три атаки метательным копьём');
has(2850,'10 (2d6+3) колющего урона в рукопашном бою','6 (1d6+3) колющего урона при дальнобойной атаке');
has(2851,'против вызова','кроме правителя','против угрозы','свой следующий бросок атаки');
has(2852,'попадает атака','5 (2d4) временных хитов на 1 минуту');
has(2853,'Ритуальным посохом','Болотным снарядом');
has(2854,'Он получает 3 (1d6)','в следующий раз','в пределах 5 футов','попадает по нему рукопашной атакой','7 (2d6)');
const breath=selected(2821);assert.equal(breath.sourceFormattingRepair.kind,'restore-explicit-published-inline-breaths');assert.equal(breath.russian.split('\n\n').length,3);
for(const mutate of [x=>{x.slug='my-homebrew-dragon'},x=>{x.russian=x.russian.split('\n\n').slice(0,2).join('\n\n')},x=>{x.russian=x.russian.replace('Слепящее дыхание.','Другое дыхание.')},x=>{const parts=x.russian.split('\n\n');parts[1]=parts[1].replace('15-футовым','12-футовым');parts[2]=parts[2].replace('Телосложения Сл 12','Телосложения Сл 15');x.russian=parts.join('\n\n')},x=>{x.sourceFormattingRepair.rawEnglish+=' My own rule.';x.sourceFormattingRepair.rawSha256=hash(x.sourceFormattingRepair.rawEnglish)}]){const changed=structuredClone(breath);mutate(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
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
