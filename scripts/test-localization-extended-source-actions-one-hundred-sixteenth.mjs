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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-sixteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 40);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 20);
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
assert.equal(review.existingDependencies.length,25);const formatNegatives=0;
const semanticClauses={"4738": ["10 (2d6 + 3)", "10 (3d6) урона некротической энергией", "Телосложения Сл 12", "Яд Селькет"], "4739": ["10 (3d6) урона ядом", "24 часа", "Телосложения Сл 12", "7 (2d6)", "максимум её хитов уменьшается на столько же", "продолжительного отдыха после снятия проклятия", "до 0", "Снятие проклятия"], "4740": ["20 фт.", "16 (2d8 + 7)", "Сл высвобождения 18", "Большого или меньшего", "двух других существ", "цель опутана"], "4741": ["60-футовым конусом", "Телосложения Сл 19", "52 (15d6)", "ослеплено на 1 минуту", "половину урона и не ослеплено", "в конце каждого своего хода"], "4742": ["видимому существу", "30 футов", "Мудрости Сл 14", "правдиво и полностью", "на следующий 1 час", "все броски атаки, спасброски и проверки характеристик", "Длительность суммируется", "выбирает помеху", "не может лукавить или умалчивать", "веритиджиббет получает 3 (1d6)", "иммунитетом к очарованию"], "4743": ["надетым и несомым снаряжением", "до 120 футов", "видимое свободное пространство", "невидимым по прибытии"], "4744": ["30 футов", "лжёт", "Ловкости Сл 14", "3 (1d6)", "загорается", "действие на тушение", "в начале каждого своего хода"], "4745": ["Опутывание 4 раза", "Подтягивание и Поглощение", "по одному разу", "теряет одну атаку", "каждый уничтоженный рой корешков"], "4746": ["всех опутанных или находящихся без сознания", "5 футов от основного тела", "2 Больших, 4 Средних или 8 Маленьких", "полное укрытие", "21 (6d6)", "в начале каждого хода везикулозы", "перемещается вместе с ней", "действие на проверку Силы Сл 15", "выбранное им пространство", "5 футов от основного тела"], "4747": ["четыре атаки Корнем или Плевком сладкой водой"], "4748": ["18 (3d8 + 5)", "Сл высвобождения 16", "цель опутана", "четыре корня", "только одну цель"], "4749": ["18 (3d10 + 2)", "Телосложения Сл 16", "теряет сознание на 1 минуту", "если получает урон", "другое существо действием растормошит"], "4750": ["Одно существо, схваченное", "сбито с ног", "погребено прямо под поверхностью", "оканчивает захват", "опутано и не может дышать или вставать", "в том числе погребённое", "действием", "проверке Силы Сл 16", "Это бонусное действие не пробуждает", "Сладкая вода", "Плевок сладкой водой"], "4751": ["две атаки Длинным мечом", "Если у него обнажён Короткий меч", "атаку Коротким мечом"], "4752": ["две атаки Длинным мечом и две атаки Коротким мечом или три атаки Длинным мечом"], "4754": ["три атаки", "одну Укусом и две Когтями", "обе атаки Когтями попадают по одной цели", "цель и каждое существо", "5 футов", "Мудрости Сл 15", "до конца своего следующего хода"], "4755": ["две атаки", "только одна", "Укусом"], "4756": ["12 (2d8 + 3)", "Среднего или меньшего", "Ловкости Сл 13", "ослеплено и опутано", "полное укрытие", "7 (2d6) урона кислотой", "отравлено или болеет", "вместо этого", "3 (1d6) урона некротической энергией", "в начале каждого хода виирета", "повторить спасбросок соответствующего состояния или болезни", "словно завершило продолжительный отдых", "не получает отрицательных последствий при провале", "с преимуществом", "только одно существо", "за один ход", "10 или больше урона", "Телосложения Сл 13", "ничком в пределах 5 футов", "бонусным действием", "не отравлено и не болеет", "60 футов", "виирет погибает", "10 футов перемещения"], "4757": ["две атаки Коротким мечом или две атаки Коротким луком"], "4758": ["60 футов", "которые её слышат", "Харизмы Сл 14", "ошеломлены на 1d4 раунда", "Преуспевшие в спасброске", "24 часа"], "4759": ["2d6 Волков или 2 Кошек-вампусов", "1d4 раунда", "устным приказам", "1 час", "вила не погибнет", "бонусным действием"], "4760": ["может использовать Песнь леса", "Затем", "две атаки Коротким мечом или Коротким луком"], "4762": ["1d4 Волков или 1 Кошку-вампуса", "1d4 раунда", "устным приказам", "1 час", "вила не погибнет", "бонусным действием"], "4763": ["схваченное мерзким цирюльником, недееспособное или опутанное", "6 (1d4 + 4)", "7 (2d6)", "Существо и все его союзники, видящие эту атаку", "Мудрости Сл 15", "на 1d4 раунда"], "4764": ["две атаки Опасной бритвой", "обе атаки попадают по одному существу", "Ловкости Сл 14", "теряет 3 (1d6) хита", "в начале каждого своего хода", "в конце каждого своего хода", "Любое существо может действием", "проверке Мудрости (Медицина) Сл 12", "магическое исцеление"], "4765": ["7 (1d6 + 4)", "Вместо нанесения урона", "надетый или несомый", "не более 10 фунтов", "не является оружием", "не обёрнут вокруг цели", "не прикреплён к ней прочно"], "4766": ["одну атаку Опасной бритвой", "видимому ему существу", "5 футов", "попадает и наносит урон", "7 (2d6)", "каждое существо, видящее эту атаку", "15 футов от цели", "Мудрости Сл 14", "на 1 минуту", "в конце каждого своего хода"], "4768": ["три атаки", "одну Укусом, одну Когтем и одну Ударом лозой"], "4769": ["8 (1d8 + 4)", "4 (1d8)", "Телосложения Сл 14", "отравлена на 1 минуту", "в конце каждого своего хода"], "4770": ["8 (1d8 + 4)", "Сл высвобождения 15", "Среднего или меньшего", "цель опутана", "по другой цели"], "4771": ["8 (1d8 + 4)", "Силы Сл 14", "до 10 футов"], "4772": ["Среднего или меньшего", "13 (2d8 + 4)", "Сл высвобождения 11", "цель опутана", "другую цель"], "4773": ["две атаки Когтем и четыре атаки Щупальцем", "не может быть целью более одной атаки Щупальцем за ход"], "4774": ["1d4 зелёных споровых стручка", "3 дня", "на стручок наступить, сорвать его или иначе потревожить", "Гуманоид или зверь", "вдохнувший", "Телосложения Сл 14 против болезни", "внутри его тела", "не вылечить за 3 месяца", "нервную систему", "Лозовой марионеткой"], "4775": ["одно или два видимых ему дерева", "60 футов", "параметры Трента", "Интеллекта и Харизмы равны 1", "не могут говорить", "только действием Удар", "союзник повелителя лоз", "1 день", "дальше 120 футов", "бонусным действием", "по возможности пускает корни"], "4776": ["12 (2d8 + 3)", "сферой радиусом 10 футов", "кроме исходной цели", "4 (1d8)", "половину урона", "Ловкости Сл 13"], "4777": ["7 (1d4 + 5)", "7 (2d6)", "Телосложения Сл 16", "заражается семенем лозы", "особенность Семя лозы"], "4778": ["1d4 Пробуждённых деревьев или Лозовых марионеток", "1 растение с показателем опасности 4 или ниже", "1d4 раунда", "устным приказам", "1 час", "повелитель лоз не погибнет", "бонусным действием"], "4779": ["три атаки", "две Ударом и одну Колючим хлыстом"], "4780": ["15 (2d10 + 4)", "Сл высвобождения 15", "цель опутана", "два колючих хлыста", "каждый", "только одну цель"]};for(const[index,clauses]of Object.entries(semanticClauses))has(Number(index),...clauses);assert.equal(Object.keys(semanticClauses).length,40);
assert.doesNotMatch(selected(4738).russian,/урона ядом/);assert.doesNotMatch(selected(4739).russian,/некротической энергией/);assert.doesNotMatch(selected(4743).russian,/1 минуту|совершит атаку/);assert.doesNotMatch(selected(4746).russian,/ослеплен|ослеплён/);assert.doesNotMatch(selected(4749).russian,/в конце каждого/);assert.doesNotMatch(selected(4756).russian,/в конце этого хода/);assert.doesNotMatch(selected(4764).russian,/3 \(1d6\) урона/);assert.ok(!selected(4761),'The incomplete Vila song needs full independent choice recovery');for(const i of[4736,4737,4753,4767])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);assert.equal(review.existingDependencies.find(x=>x.sourceIndex===4753).russianName,'Удар плечом');for(const title of['+1 Shortsword','+1 Shortbow'])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===4757&&x.sourceTitle===title).length,1,'Pin the actual2016enchantedweapons without inventingnewnumbersinMultiattack');
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,1);for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[["Selket's Venom",'Яд Селькет'],['Treant','Трент'],['Wampus Cat','Кошка-вампус'],['Tendril Puppet','Лозовая марионетка'],['Vine Seed','Семя лозы'],['Thorned Vine','Шипастая лоза']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
