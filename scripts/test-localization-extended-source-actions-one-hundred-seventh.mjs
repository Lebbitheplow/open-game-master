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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-seventh-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 38);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 31);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 16);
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
  const titles=[];assert.deepEqual(row.preservedPublicationTitles??[],titles);let prose=row.russian;for(const title of titles){assert.equal(row.english.split(title).length,2);assert.equal(row.russian.split(title).length,2);prose=prose.replaceAll(title,'');}assert.doesNotMatch(prose.replace(/\b\d*d\d+\b/gi,''),/[A-Za-z]{3,}/);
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
assert.equal(review.existingDependencies.length,15);let formatNegatives=0;
has(4331,'видимое паровому голему существо','30 футов','накладывает заклинание','Телосложения Сл 17','не срабатывает и не имеет эффекта');assert.doesNotMatch(selected(4331).russian,/ячейка|потрачено|слышит/);
has(4332,'одну Ударом головой и одну Ударом хвостом','дважды использовать Энергетический всплеск');has(4333,'себя','согласное существо внутри своей пасти','Астральный, Эфирный или Материальный план либо в Пустоту','Уход в иной мир','любое число','не может изгнать несогласное существо');
for(const idx of[4336,4351])has(idx,'30 (7d6 + 6)','Силы Сл 18','при провале сбита с ног');
for(const idx of[4337,4352]){has(idx,'Страж','30 футов','Мудрости Сл 17','замедлена на 1 минуту','в конце каждого своего хода');assert.doesNotMatch(selected(idx).russian,/бонусное действие|реакци|одной атаки/);}
has(4342,'обработанного камня','кислоту в раствор','10 футов от стены','10-футовом кубе под потолком','Ловкости Сл 12','7 (2d6)','Существо под потолком, провалившее','сбито с ног','опутана, не может дышать или встать','действием','проверке Силы Сл 10');
has(4343,'10 (2d6+3)','3 (1d6)','Телосложения Сл 14','окаменевает на 1 минуту','в конце каждого своего хода');
has(4344,'окаменевшего существа','немагического предмета или сооружения','кристалла или камня','5 футов','не носят и не несут','6 дюймов','10 (3d6)','Ловкости Сл 14','Телосложения Сл 14','21 (6d6)','Окаменение не даёт существу сопротивления','половине полученного целью урона','каменный доспех или каменный щит','постоянный накапливающийся штраф −1','КД уменьшен до 10','бонус уменьшен до +0','штраф −1 к броскам урона','штрафа −5');assert.doesNotMatch(selected(4344).russian,/к броскам атаки/);
has(4345,'дважды атакует Палицей или дважды бросает Камень');has(4346,'20 (4d6 + 6)','Большого или меньшего','Силы Сл 19','10 футов','Среднего или меньшего','до 30 футов','цель и брошенное существо','15 (3d6 + 5)','При промахе урон получает только брошенное существо','ничком в свободном пространстве в 5 футах');
has(4347,'необработанного камня','60 футов','10 футов','спасбросок Ловкости','28 (8d6)','Сл этого спасброска в источнике не указана');has(4348,'120 футов','60 футов','кроме каменных великанов','спасбросок Силы','17 (5d6)','сбито с ног','плоской поверхности или края области','Сл этого спасброска в источнике не указана');for(const idx of[4347,4348])assert.doesNotMatch(selected(idx).russian,/Сл \d+/);
has(4349,'5 футов','Ловкости Сл 13','Сл высвобождения 17','не может схватить другую','Палицей','с преимуществом');has(4350,'Маленького или большего','Ловкости Сл 10','не получает от него дробящего или колющего урона','не оттолкнут и не сбит с ног');
has(4353,'две атаки Каменным кулаком или Камнем');has(4354,'24 (4d8+6)','Сл высвобождения 17','Большого или меньшего','ещё не держит другое');
for(const[idx,count]of[[4355,4],[4358,2]]){const row=selected(idx),items=row.russian.split('\n').filter(x=>x.startsWith('- '));assert.equal(items.length,count);for(const bad of[{...row,slug:'authored-choice'},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawSha256:'0'.repeat(64)}},{...row,russian:row.russian.replace('\n'+items[0],'')},{...row,russian:row.russian.replace(items[0]+'\n'+items[1],items[1]+'\n'+items[0])}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}}
has(4355,'одного схваченного','Силы Сл 17','снова не использует это бонусное действие или захват не окончится','с помехой броски атаки и проверки для высвобождения','не может говорить','с вербальными компонентами','сбита с ног и опутана','до 30 футов в случайном направлении','захват оканчивается','3 (1d6)','за каждые 10 футов','Ловкости Сл 17');assert.doesNotMatch(selected(4355).russian,/не может дышать/);
has(4356,'видимое великану','дальнобойную атаку оружием','добавить 3 к своему КД','атака промахивается','атака использовала снаряд','обычный бонус дальнобойной атаки оружием и обычный урон оружия');
has(4357,'10 футов','Мудрости Сл 17','не может использовать реакции','скорость уменьшена вдвое','больше одной атаки','либо действие, либо бонусное действие, но не оба','1 минуту','в конце каждого своего хода');
has(4358,'бонусным действием','снова не использует','не станет недееспособным','КД уменьшается на 2','5 футов','попадает по нему рукопашной атакой','5 (2d4) колющего','скорость уменьшается на 10 футов','каждый раз, когда он получает урон','уменьшается на 5 (2d4)');assert.doesNotMatch(selected(4358).russian,/временные хиты/);
has(4359,'три атаки Гранитной кувалдой');has(4360,'11 (2d6 + 4)','При попадании','немедленно','Волну грома бонусным действием','тратит ячейку заклинания','не требует материальных компонентов');has(4361,'5 футов','цель, отличную от камнестража','один бросок атаки');has(4362,'от немагических атак до конца хода атакующего');assert.doesNotMatch(selected(4362).russian,/своего.*хода/);
has(4363,'500 футов','10 футов','Ловкости Сл 18','56 (16d6) урона электричеством при успехе','половину этого урона при провале','приведено в исходном правиле');has(4364,'Двуручным мечом по каждому существу','10 футов','Силы Сл 22','при провале сбито с ног');assert.equal(selected(4364).russianName,'Взмах мечом (пока окровавлен)');
has(4365,'30 футов','Телосложения Сл 17','54 (12d8) урона звуком','Глухота сохраняется','Малое восстановление');assert.doesNotMatch(selected(4365).russian,/в конце каждого|1 минуту/);
has(4366,'14 (4d6)','Телосложения Сл 13','недееспособна до конца своего следующего хода');assert.doesNotMatch(selected(4366).russian,/ошеломлена/);has(4367,'10 футов','Ловкости Сл 12','При провале','5 (2d4) урона электричеством и 5 (2d4) урона звуком','10 футов в случайном направлении','сбито с ног');assert.doesNotMatch(selected(4367).russian,/половину/);
has(4368,'три атаки Двуручным мечом или четыре атаки Молнией');has(4369,'22 (4d8+4)','При критическом попадании','Телосложения Сл 17','парализована до конца своего следующего хода');has(4370,'500 футов','10 футов','Ловкости Сл 17','36 (8d8)','21 (6d6) урона звуком','ошеломлено до конца своего следующего хода','половину урона и не ошеломлено');
has(4371,'видимое','5 футов','попадает','рукопашной атакой','Силы Сл 17','до 15 футов','сбит с ног');assert.doesNotMatch(selected(4371).russian,/урона/);
has(4372,'11 (2d6 + 4) рубящего','11 (2d10)','надетый','немагический металлический доспех','постоянный накапливающийся штраф −2','КД до 10');assert.doesNotMatch(selected(4372).russian.split('Кроме того,')[1],/щит|оружи/);
has(4373,'до своей скорости','не провоцируя атак','сквозь существ и предметы','труднопроходимую местность','оканчивает ход внутри предмета','5 (1d10) урона силовым полем','ближайшее свободное пространство','Ловкости Сл 15','22 (4d10)','половину');
has(4374,'до 20 футов','труднопроходимая местность не требует','10 футов от кабана в момент прыжка','10 футов от места его приземления','Телосложения Сл 15','16 (3d10) урона звуком','до 10 футов','половину урона и не оттолкнуто');assert.doesNotMatch(selected(4374).russian,/сбит.*с ног/);
assert.deepEqual(review.existingDependencies.filter(x=>[4334,4335,4338,4339,4340,4341,4375].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4334,4335,4338,4339,4340,4341,4375]);
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,5);for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[['Throw','Бросок'],['Thunder','Звук'],['Thunderwave','Волна грома']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
