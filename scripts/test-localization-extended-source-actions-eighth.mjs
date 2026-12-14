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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-eighth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 45);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 32);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 19);
assert.equal(new Set(review.entries.map(row => row.document)).size, 4);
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
const selected = index => review.entries.find(row => row.sourceIndex === index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
has(277,'две атаки Двуручным мечом или две атаки Длинным луком');
has(278,'Телосложения со Сл 17','1d6 × 10','за каждые 10 футов','Преграда магии','до конца следующего хода','Заклинания титана');
has(282,'пока оружие дыхания','два раза подряд');assert.doesNotMatch(selected(282).russian,/20d10|сохраняется 1 минуту/);
has(283,'45 (13d6) урона огнём и 45 (13d6) урона излучением');
has(284,'дальнобойная атака','Если из-за этого увеличения','КД на 7');assert.doesNotMatch(selected(284).russian,/видеть атакующего|на 5 или более/);
has(289,'84 (24d6)');assert.doesNotMatch(selected(289).russian,/отравленным/);
has(290,'Высшее восстановление','не становится отравленным');assert.doesNotMatch(selected(290).russian,/короткий отдых|каждого часа/);
has(292,'Громадного или меньшего размера','кроме размера и скорости');
has(294,'Вместо нанесения урона','7-й уровень или ниже');
has(295,'проверке Мудрости (Медицина) со Сл 16','магическое исцеление');
has(296,'Ловкости со Сл 22','7 (2d6)','за каждые пройденные 5 футов');assert.doesNotMatch(selected(296).russian,/Телосложения/);
has(298,'может использовать','две атаки','три атаки');
has(299,'атаки, проверки характеристик и спасброски с помехой');
has(300,'по выбору титана','Вместо отталкивания или притягивания','один магический эффект','4-го уровня или ниже','не требует от титана дополнительного перемещения');
has(301,'до трёх существ, которых видит','ошеломлённым','в конце каждого своего хода');
has(305,'не более 20d10','Куб сохраняется 1 минуту');assert.doesNotMatch(selected(305).russian,/два раза подряд|пока оружие дыхания/);
has(307,'видеть атакующего','на 5 или более','другим существом, которое видит');
has(308,'появляясь в свободном пространстве','Ловкости со Сл 21','17 (5d6) урона холодом');
has(309,'36 (8d8) дробящего урона и 36 (8d8) урона электричеством','Немагический огонь');
has(311,'источниками пресной воды','не может перемещаться обычным способом','любое другое действие');
has(312,'не получает урона','трёх существ Среднего размера или четырёх','срыгивает всех','свободным действием','15 футов перемещения');
has(313,'каждый раунд в конце своего хода','Истинного превращения','постоянен','Исполнение желаний');
has(314,'четыре атаки','Магическим зарядом','Колдовством');
assert.equal(selected(315).field,'printed.bonus[0]');has(315,'до трёх существ, которых видит','300 футов','Грохочущий рёв','половину урона атаками оружием','испугано, его скорость равна 0','парализовано, пока испугано','оглохшей');assert.doesNotMatch(selected(315).russian,/ошеломлён/);
has(316,'теряет 5 (1d10) хитов','проверке Мудрости (Медицина)','магическое исцеление');
for(const i of [318,320])has(i,'колющего урона','парализованным болью','конца своего следующего хода');
has(322,'божественное заклинание','проверке Харизмы','10 + уровень заклинания');assert.doesNotMatch(selected(322).russian,/спасброс|уровень персонажа/);
has(323,'один разлом','не оставляя следов','3 (1d6) хита');
has(324,'Одну из них можно заменить Сдавливанием');
has(326,'яркий свет','тусклый свет','До начала следующего хода','рукопашной атакой');
has(327,'возвращается в его руки','в начале его следующего хода');
has(328,'согласное существо','гигантского осьминога, охотничью акулу или плезиозавра','бонусное действие','Интеллекта, Мудрости и Харизмы','Остальные её параметры заменяются');
has(329,'кислород','Подводного дыхания','начинающее свой ход','начинает задыхаться','может выбрать любых существ');
has(331,'Исчадие или Нежить','дополнительно 10 (3d6)');
has(333,'Малое восстановление');
has(334,'отравленное ангелом под покровом','начинает свой ход','хиты уменьшаются до 0','следующее действие','урон ядом отравленной цели');
for(const action of ['приблизиться','бросить','убежать','пасть ниц','замереть'])assert.ok(selected(334).russian.includes(action));
for(const dependency of review.existingDependencies){
 assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
}
for(const ref of review.sourceReferences){
 assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);
 assert.ok(selected(ref.fromSourceIndex).russian.includes(ref.russianSurface));
}
let negativeSources=0;
for(const row of review.entries){
 const section=/^printed\.(\w+)\[/.exec(row.field)[1];
 for(const source of [undefined,{name:'Captain_Willow',document:row.sourceTitle},{name:row.name,document:'My authored notebook'}]){
  const block={source,traits:[],actions:[],bonus:[],reactions:[],legendary:[]};
  block[section].push({name:row.ability,desc:row.english,engine:row.sourceEngine});
  assert.strictEqual(printedBlockDisplay(block,'ru'),block);negativeSources++;
 }
}
let duplicateSourceFields=0;
if(getEntryDetail)for(const row of review.entries){
 const entry=getEntryDetail('monsters',row.slug),actual=printedBlockOf(entry.data,entry.data.actions??[],entry.data.special_abilities??[],entry.data.bonus_actions??[]);actual.source={name:entry.name,document:entry.document};
 for(const duplicate of row.sourceDuplicateFields??[]){
  const field=/^printed\.(\w+)\[(\d+)\]$/.exec(duplicate.field),raw=actual[field[1]][+field[2]];
  assert.equal(raw.name,row.ability);assert.equal(raw.desc,row.english);assert.equal(raw.engine,duplicate.sourceEngine);
  const shown=printedBlockDisplay(actual,'ru')[field[1]][+field[2]];assert.equal(shown.name,row.russianName);assert.equal(shown.desc,row.russian);assert.equal(shown.engine,duplicate.sourceEngine);duplicateSourceFields++;
 }
}
let formatNegativeCases=0;
for(const row of review.entries.filter(row=>row.sourceFormattingRepair)){
 for(const change of [r=>{r.document='my-source';},r=>{r.slug='my-creature';},r=>{r.sourceFormattingRepair.rawSha256='0'.repeat(64);},r=>{r.russian=r.russian.replaceAll('\n\n',' ');},r=>{r.russian=r.russian.replace(/\d/,digit=>String((+digit+1)%10));}]){
  const changed=structuredClone(row);change(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegativeCases++;
 }
}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,duplicateSourceFields,formatNegativeCases,existingDependencies:review.existingDependencies.length,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
