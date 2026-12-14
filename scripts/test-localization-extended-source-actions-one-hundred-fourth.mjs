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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 39);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 32);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 23);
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
has(4196,'30 футов','5 футов','50% или больше','1-е существо','следующей минуты','спасброске Силы Сл 15','в том числе опутанное','действием','проверку Силы Сл 15','не более 3 силков','4-й','самый старый');
has(4197,'до 30 футов по прямой','Среднего или меньшего','впервые входит','Ловкости Сл 14','14 (4d6)','в своём пространстве под кучей земли','не может дышать или встать на ноги','в том числе погребённое','действием','проверке Силы Сл 14');has(4198,'30-футовым конусом','Ловкости Сл 14','18 (4d8)','сбито с ног','половину');
has(4199,'три атаки Двуручным мечом или Зарядом священного огня','заменить одну','Колдовства','две атаки','по одному существу','Телосложения Сл 22','до конца своего следующего хода');has(4200,'другого существа','40 (8d8+4)','проклятия, болезни, яда, слепоты или глухоты');
{const row=selected(4201),items=row.russian.split('\n').filter(x=>x.startsWith('- '));assert.equal(items.length,3);assert.ok(items[0].includes('следующий бросок атаки оружием'));assert.ok(items[1].includes('14 (4d6) временных хитов'));assert.ok(items[2].includes('реакцией'));assert.doesNotMatch(items[2],/30 футов/);for(const bad of [{...row,slug:'authored-choice'},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawSha256:'0'.repeat(64)}},{...row,russian:row.russian.replace('\n'+items[0],'')},{...row,russian:row.russian.replace(items[0]+'\n'+items[1],items[1]+'\n'+items[0])}]){assert.throws(()=>assertPublishedSourceFormatting(bad));formatNegatives++;}}
has(4201,'один из следующих','до двух дружественных','30 футов','следующий бросок атаки оружием','до начала следующего хода солара','7 (2d6)','14 (4d6) временных хитов','иммунитет','любые эффекты','оканчиваются','до трёх','реакцией','до половины своей скорости','выбранном соларом','Труднопроходимая местность не влияет','не провоцирует атак');
has(4204,'5 (1d6 + 2)','9 (2d6 + 2)','солдат находится в пределах 5 футов от союзника','не находящегося в состоянии недееспособности');has(4206,'31 (6d6 + 10)','половина этого урона','отряд окровавлен');
has(4208,'Дальнобойная атака оружием','цель опутана','действием','проверку Силы Сл 15','КД 10; хиты 10','уязвимость к урону излучением','иммунитет к дробящему, колющему урону, урону ядом и психическому урону');has(4209,'опутанного его паутиной','Царство Теней или на Материальный план','свободных пространствах','5 футов друг от друга','10 футов от закреплённой паутины','Если цель не согласна','Харизмы Сл 14','мрачный ткач, но не цель');
has(4210,'19 (2d10 + 8)','5 (1d10)','Сл высвобождения 18','уже была схвачена','28 (8d6)','в начале каждого хода сына Фенриса','только одно существо','45 или больше урона','за один ход','Телосложения Сл 17 в конце этого хода','10 футов','потратив 15 футов перемещения');assert.doesNotMatch(selected(4210).russian,/Большого или меньшего|Ловкости Сл 18|21 \(6d6\)/);
has(4211,'30-футовым конусом','600 футов','Телосложения Сл 15','17 (5d6) урона звуком','оглохло на 1 минуту','Существа и предметы из стекла или кристалла','с помехой','35 (10d6) урона звуком');has(4212,'10 (3d4 + 3)','60 футов','Воителя племени','Среди призванных духов','древний чемпион','Берсерка','1 час','до 0','приказы ангела');assert.doesNotMatch(selected(4212).russian,/дополнительно.*чемпион/);
has(4213,'видимое ангелу','проваливает проверку характеристики или спасбросок','промахивается атакой оружием','слышит','повторить','с преимуществом');
has(4214,'одну атаку Укусом и две атаки Ударом или четыре атаки Божественным зарядом');has(4216,'13 (1d10 + 8)','10 (3d6)','некротической энергией или излучением','по выбору');has(4217,'18 (4d6 + 4)','некротической энергией или излучением','по выбору');has(4218,'Два змеиных языка','30 футов','5 футов','две линии','Ловкости Сл 18','45 (10d8)','один спасбросок с помехой только против одной из линий');
has(4219,'радиусом 20 футов','Телосложения Сл 11','4 (1d8)','до конца своего следующего хода');has(4220,'Шот','меньше половины максимума хитов','другим шотом','10 футов','свои оставшиеся хиты','превысить обычный максимум','одно такое слияние каждые 24 часа');assert.doesNotMatch(selected(4220).russian,/временных/);
has(4221,'две атаки Когтем');has(4222,'13 (2d6 + 6)','7 (2d6)','половина психического урона','Телосложения Сл 15');has(4223,'бонусным действием','Телосложения Сл 13','При успехе цель мертва','Двойником, Оживлением или Реинкарнацией','Воскрешение, Чудо или Исполнение желаний','проверке своей базовой характеристики заклинаний Сл 15','120 футов','не дольше 1 минуты','без сознания, стабилизированной, с 0 хитов');
has(4224,'20 футов','Харизмы Сл 14','31 (9d6)','этим эффектом уменьшены ниже половины','1 минуты','с помехой','Поглощения души');has(4225,'Телосложения Сл 14','немедленно погибает','только Истинным воскрешением или Исполнением желаний','120 футов','не дольше 1 минуты','без сознания, стабилизированной, с 0 хитов');assert.doesNotMatch(selected(4225).russian,/бонусным действием|Сл 13|проверке.*Сл 15/);
has(4226,'Рукопашная атака оружием: +6','Харизмы Сл 14','Подчинение личности','не получает урон от физических атак','Ловкости и Харизмы','бонус +4','пассивной Внимательностью 14','Врождённое колдовство','ещё один спасбросок Харизмы Сл 14','свободном пространстве','5 футов','24 часа','Телосложения Сл 15','2d6 урона электричеством','максимум его хитов уменьшается на ту же величину','до 0','продолжительного отдыха после изгнания');
has(4227,'10 футов','Ловкости Сл 11','синим светом на 1 минуту','не получает преимуществ от невидимости','броски атаки','с преимуществом');assert.doesNotMatch(selected(4227).russian,/концентраци/);
has(4229,'две Когтем и одну Укусом','заменить атаку Укусом Плевком мрака');has(4230,'Телосложения Сл 14','Кровь ночи');has(4231,'20 (3d8 + 7)','Большого или меньшего','Сл высвобождения 17','цель опутана','другую цель');
has(4232,'17 (3d6 + 7)','14 (4d6)','Телосложения Сл 17','величину полученного урона некротической энергией','короткого или продолжительного отдыха','до 0','никаких физических следов');has(4233,'хотя бы 20 футов','природный камень','в конце этого перемещения','план нежити','2d4 раунда','больше одного портала');
has(4234,'30 футов','которое его видит','Харизмы Сл 15','При провале существо очаровано на 1 минуту. При успехе существо получает 14 (4d6) психического урона');assert.doesNotMatch(selected(4234).russian,/в конце каждого|половину/);
has(4235,'одну атаку Укусом и две атаки Жалом','заменить атаку Укусом Кашлем насекомыми','если тот доступен');has(4236,'рой насекомых','союзник','устным приказам','сразу после хода отродья','1 минуту','бонусным действием','не более двух роёв');has(4237,'1d4 роёв насекомых','через 1d4 раунда','1 час','устным приказам','бонусным действием');
has(4238,'до 3 Вурдалаков','видимых','свободных пространствах','30 футов','иммунитетом к их Зловонию','не более 3 Вурдалаков');assert.doesNotMatch(selected(4238).russian,/1 час|1 минут/);
has(4239,'радиусом 15 футов','60 футов','заклинание Тьма','существа внутри совершают спасброски с помехой','на говорящего и призванных им Вурдалаков эта тьма не действует');assert.equal(selected(4239).russianName,'Погасить свет (1/отдых)');
has(4240,'12 (3d6+2)','Телосложения Сл 12','величину полученного урона','продолжительного отдыха','до 0, цель погибает');
assert.ok(!selected(4215));assert.ok(!selected(4228));assert.deepEqual(review.existingDependencies.filter(x=>[4202,4203,4205,4207].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4202,4203,4205,4207]);
const glossary=read('docs/localization/rpg-glossary-ru.json');for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[['Ghast','Вурдалак'],['Tribal Warrior','Воитель племени'],['Shoth','Шот']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
