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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-seventy-eighth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 31);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 15);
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
assert.equal(review.existingDependencies.length,4);let formatNegatives=0;
has(3079,'Телосложения Сл 15','24 часа','одному из следующих эффектов','кроме Запугивания','половину потерянных хитов','результат бросков Костей Хитов','скорость уменьшается на 10 футов','проверки и спасброски Силы');assert.doesNotMatch(selected(3079).russian,/значение её Харизмы уменьшается|1d6/);
has(3080,'Вместо причинения урона','один выбранный им магический эффект 2-го уровня или ниже','всегда должен совершать проверку характеристики','+4');assert.doesNotMatch(selected(3080).russian,/автоматически оканчивает|спасбросок/);
has(3081,'Ловкости Сл 11','14 (4d6) рубящего','до начала следующего хода дракона');has(3082,'Материального плана на Эфирный или обратно','При выходе с Материального плана или возвращении на него','серого дыма');
has(3083,'две атаки Мясистым усиком');has(3084,'Большого или меньшего размера','Сл высвобождения 14');has(3085,'Интеллекта Сл 14','22 (5d8)','уменьшается на величину полученного урона','до 0','малым изменчивцем');
has(3086,'одного другого среднего изменчивца','одновременно использовать этот вариант действия','сумме хитов','Два средних изменчивца','одного старшего','Четыре средних изменчивца','одного громадного');has(3087,'четырёх малых','делённым на 4 с округлением вниз','все состояния, заклинания и другие магические эффекты');has(3088,'10 урона от одной атаки','поровну распределяется');
has(3089,'две атаки Клинком ужаса');has(3090,'Телосложения Сл 17','полученного урона некротической энергией','до 0');has(3091,'не являющееся скелетом','Ловкости Сл 16','опутанным','на 1 минуту','в начале каждого своего хода','проверке Силы Сл 16');assert.doesNotMatch(selected(3091).russian,/нежить|спасброске Силы|в пределах 5/);
has(3092,'20 фт.','Большого или меньшего размера','Сл высвобождения 14','опутано','два усика','только одну цель');has(3093,'атакой оружием','до конца этого хода');assert.doesNotMatch(selected(3093).russian,/немагическ|своего следующего/);
has(3096,'11 (2d10) урона холодом или огнём');has(3098,'13 (3d8) урона холодом или огнём');
for(const[i,dc]of [[3097,14],[3099,12]]){has(i,'при дворе фей или в замке фей',`Харизмы Сл ${dc}`,'невидимой, безмолвной и парализованной на 1 минуту','остаётся видимой и слышимой','в конце каждого своего хода','уничтожая иллюзорного двойника');}has(3099,'9 (2d6 + 2) рубящего');assert.doesNotMatch(selected(3099).russian,/9 \(2d6 \+ 2\) колющего/);
has(3100,'Перевёртыш, получивший от этой атаки урон излучением','истинный облик','1d4 раундов');
has(3101,'иначе излечивается от ликантропии','добровольно провалить этот спасбросок','не может избавить прирождённого ликантропа');assert.doesNotMatch(selected(3101).russian,/урона|хитов/);
has(3102,'Телосложения Сл 15','33 (6d10)','Перевёртыш совершает спасбросок с помехой','При провале','1d4 раундов');
has(3103,'получает урон или становится опутанным','до конца своего следующего хода','сопротивление урону холодом, огнём и электричеством','иммунитет','от немагических атак','не менее 1 дюйма','прозрачные предметы','5 (1d10) урона силовым полем');
has(3104,'две атаки Обольщающим прикосновением или две атаки Лунным лучом');has(3105,'Дальнобойная атака оружием','+6','120 фт.','ослеплена до конца своего следующего хода');assert.doesNotMatch(selected(3105).russian,/атака заклинанием|спасбросок/);
has(3106,'Мудрости Сл 14','Мудрости Сл 10','При втором проваленном спасброске','недееспособным от страха на 1 раунд','Мудрости Сл 12','хиты уменьшаются до 0');assert.doesNotMatch(selected(3106).russian,/умирает|смерть/);
has(3107,'дружественное существо','он видит','Если цель слышит','кость ободрения — d6','Один раз','10 минут','проверке характеристики, броску атаки или спасброску');assert.doesNotMatch(selected(3107).russian,/Вдохновение барда|с преимуществом/);
has(3108,'Если цель видит нагу','до конца следующего хода наги','После успешного спасброска','этой наги');has(3109,'четыре атаки крылом','дважды использовать Сияющую стрелу');has(3110,'При критическом попадании','Телосложения Сл 15','на 1 минуту');has(3111,'Уход в иной мир','только на себя и согласного всадника','не может изгнать несогласное существо');
for(const i of [3079,3086])for(const mutate of [x=>{x.slug='my-homebrew'},x=>{x.russian=x.russian.split('\n').slice(0,-1).join('\n')},x=>{x.sourceFormattingRepair.rawEnglish+=' My own rule.';x.sourceFormattingRepair.rawSha256=hash(x.sourceFormattingRepair.rawEnglish)},x=>{x.russian=x.russian.replace('10 футов','11 футов')},x=>{x.russian=x.russian+'\n- Лишний вариант.'}]){const changed=structuredClone(selected(i));mutate(changed);assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}
const curse=selected(3079);const changed=structuredClone(curse);changed.russian=changed.russian.replace('**Иссушение.**','**Болезненность.**');assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;
const fusion=structuredClone(selected(3086));fusion.russian=fusion.russian.replace('одного старшего','одного среднего');assert.throws(()=>assertPublishedSourceFormatting(fusion));formatNegatives++;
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
