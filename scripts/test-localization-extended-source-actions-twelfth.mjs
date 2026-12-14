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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twelfth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 50);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 39);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 23);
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
const selected = index => review.entries.find(row => row.sourceIndex === index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
has(473,'против болезни','Каждые прошедшие 24 часа','максимум хитов','до излечения болезни');assert.doesNotMatch(selected(473).russian,/При успехе болезнь оканчивается/);
has(475,'При успехе болезнь оканчивается','максимум хитов уменьшается до 0');for(const i of [474,476])has(i,'колющего урона','цель опутана','атаке Укус');
has(478,'шесть раз');has(479,'которого великий мастер видит','уменьшает вдвое');
has(480,'укрытие наполовину','со Сл 14','1d6 раундов');assert.doesNotMatch(selected(480).russian,/сильно заслонена|1 минуту/);
has(484,'на 1 минуту','огибает углы','сильно заслонена','не являющееся пепельным дрейком','впервые в свой ход','со Сл 13','Пепел перемещается');
has(481,'20-футовый','Ловкости со Сл 13','одну минуту');has(485,'30-футовым','Ловкости со Сл 13','1 минуту');
has(482,'обе атаки','по одной цели','спасброске Силы со Сл 16','половине нанесённого урона');assert.doesNotMatch(selected(482).russian,/Телосложения/);
has(483,'урона некротической энергией');assert.doesNotMatch(selected(483).russian,/урона огнём/);
has(486,'Рождённый дыханием');has(487,'новом спасброске каждый раунд','до четырёх целей','по-прежнему может совершать атаки','даже если уже держит четырёх');
has(489,'досягаемость 0 футов','в пространстве роя','половина хитов или меньше, плюс 14 (4d6) урона ядом');
has(490,'Маленького или большего','хотя бы 10 хитов','округлением в меньшую сторону','одну категорию размера меньше','1 мили','общим разумом');
has(491,'Мудрости со Сл 13','Астральный план','Астральное пожирание');
has(493,'иммунитетом','Спутанные нити','проверке Силы со Сл 10','при провале спасброска или половину урона при успехе');assert.deepEqual(parseRulesBlocksForPouch(selected(493).russian),['1','2','3','4','5','6']);
function parseRulesBlocksForPouch(text){return text.split('\n').filter(line=>/^\| [1-6] \|/.test(line)).map(line=>line.split('|')[1].trim());}
assert.equal(selected(493).sourceWitness.confirmedThreadRule,'Strength check');assert.ok(selected(493).sourceWitness.confirmedAmbiguousText.includes('scattering at the end'));
has(495,'10 или меньше','Мудрости (Медицина) со Сл 15','без затраты действия','до 8 часов','1-я атака в течение 1 раунда');
has(496,'другого существа','14 (3d8 + 1)','болезни, яда, слепоты или глухоты');assert.doesNotMatch(selected(496).russian,/проклят/);
has(497,'совершает атаку','отличного от астри','должен видеть атакующего');
has(499,'Большого или меньшего','не держит в захвате другое');
has(500,'сохраняет способность слышать и говорить','равном нанесённому урону','уже оглохли и не могут говорить','если оглох');assert.doesNotMatch(selected(500).russian,/ошеломл/);
has(501,'Речи Пустоты либо понимать','бонусное действие','становится недееспособным','Смятение','24 часа','дольше 1 минуты','долговременного безумия');
has(502,'две рукопашные атаки','только один раз за ход');has(503,'схваченной','и опутанной','только две цели','одним Кнутом','в начале своего хода');
has(504,'в начале хода дьявола','противопоставленные проверки Силы (Атлетика)','побеждает схваченное существо','остаётся схваченным','49 (4d20 + 7)','на следующем ходу дьявола','только одно существо');assert.doesNotMatch(selected(504).russian,/спасбросок/);
has(505,'больше не может','того же дьявола');assert.doesNotMatch(selected(505).russian,/24 часа|1 минут|повторять/);
has(506,'одну атаку Укусом, одну Кнутом и две Когтем','Две атаки Когтем');assert.doesNotMatch(selected(507).russian,/опутан/);has(508,'10 футов','спасбросок Силы со Сл 17','36 (8d8)');assert.doesNotMatch(selected(508).russian,/Атлетика|4d20/);
has(509,'критическое попадание','Среднего или меньшего','хотя бы одно существо','не может перемещаться','не может совершать атаки Ногой','всех нанизанных существ бонусным действием');
has(510,'Ловкости со Сл 15','оглохшим на 1 час');assert.doesNotMatch(selected(510).russian,/Телосложения|ошеломл/);
has(511,'меньше половины','могут превышать обычный максимум','любое количество');assert.doesNotMatch(selected(511).russian,/временн/);
has(513,'видит аватара','Телосложения со Сл 20','говорящее на каком-либо языке','Харизмы со Сл 20','ошеломлённым');
has(514,'одно заклинание','неограниченно');assert.doesNotMatch(selected(514).russian,/заговор/);has(516,'если она доступна');
has(517,'рукопашной атаки оружием','видеть атакующего','не должно было перемещаться в свой предыдущий ход');
has(518,'9 (1d12+3) колющего урона','Силы со Сл 13');assert.doesNotMatch(selected(518).russian,/рубящего/);
has(519,'рукопашной атаки оружием','свой предыдущий ход');assert.equal(selected(519).russian,selected(517).russian);assert.equal(selected(519).english,'As Avestruzi above.');
has(520,'видит в пределах 30 футов','0 хитов','стабильным');assert.doesNotMatch(selected(520).russian,/восстанавливает/);
has(521,'слышит песнь','1d4 хитов');assert.doesNotMatch(selected(521).russian,/видит/);
has(524,'неорганического материала','с помехой','Немагический предмет','никто не носит и не несёт');
has(526,'20/60 футов','возвращается в его руку после броска');has(527,'со стороной 5 футов','впервые за ход','действием потушить');assert.doesNotMatch(selected(527).russian,/спасброс|концентраци/);
for(const dependency of review.existingDependencies){
 assert.deepEqual(registry[dependency.registryKey].abilities[dependency.sourceTitle+'\0'+dependency.english],{name:dependency.russianName,desc:dependency.russian});
}
for(const ref of review.sourceReferences){
 if(ref.crossOwnerSamePublication){assert.equal(ref.fromSourceIndex,519);assert.equal(ref.toSourceIndex,517);assert.equal(selected(519).document,selected(517).document);assert.equal(selected(519).sourceReference.sourceSha256,selected(517).sourceSha256);assert.equal(selected(519).sourceReference.registryKey,selected(517).registryKey);}else assert.equal(selected(ref.fromSourceIndex).registryKey,selected(ref.toSourceIndex).registryKey);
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
