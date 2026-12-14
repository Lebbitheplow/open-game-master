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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-seventeenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 37);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 26);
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
assert.equal(review.existingDependencies.length,27);let formatNegatives=0;
const semanticClauses={"4781": ["30-футовым конусом", "Телосложения Сл 15", "35 (10d6)", "половину этого урона"], "4782": ["одну атаку Укусом и две атаки Когтем или три атаки Ядовитым шипом"], "4783": ["Лиловый гриб", "10 футов", "кроме конструктов", "Телосложения Сл 10", "5 (2d4)", "половину этого урона"], "4784": ["Осквернённое искусство", "Затем", "две атаки Творческим росчерком"], "4785": ["Рукопашная атака заклинанием", "12 (2d6 + 5)", "Разносторонний творец"], "4786": ["видимое ему существо", "60 футов", "Телосложения Сл 16", "18 (4d8) урона некротической энергией", "половину этого урона", "восстанавливает 18 (4d8) хитов", "сверх максимума хитов", "временными хитами"], "4787": ["гуманоида или зверя", "30 футов", "Мудрости Сл 17", "очарована личом на 1 минуту", "скорость 0", "недееспособна", "в конце каждого своего хода", "или эффект на нём оканчивается", "24 часа", "лич причиняет музе вред", "только одна муза", "предыдущей музе оканчивается", "30 футов от своей музы и видит её", "первую атаку Творческим росчерком в каждом раунде", "не является его музой"], "4790": ["Осквернённое искусство", "три атаки Творческим росчерком", "заменить одну атаку использованием Колдовства"], "4791": ["Рукопашная или дальнобойная атака заклинанием", "дистанция 60 фт.", "18 (3d8+5)", "Разносторонний творец", "9 (2d8) урона силовым полем"], "4792": ["зверя или гуманоида", "30 футов", "Мудрости Сл 17", "на 1 минуту", "скорость равна 0", "недееспособна", "в конце каждого своего хода", "24 часа", "лич причиняет музе вред", "только одна муза", "видит её", "первую атаку Творческим росчерком в каждом раунде", "не является его музой"], "4793": ["видимое ему существо, кроме себя", "60 футов", "Мудрости Сл 17", "ослеплено, очаровано или оглохло по выбору лича", "до конца своего следующего хода", "При успехе существо получает половину урона", "не является недееспособным", "исходный текст не указывает урон", "не называет недееспособность среди последствий провала", "восстанавливает 18 (4d8) хитов", "временными хитами"], "4796": ["13 (4d4+3)", "Сл высвобождения 13", "не может использовать Щупальца по другой цели"], "4799": ["15-футовым конусом", "Ловкости Сл 13", "10 (3d6) урона огнём и 10 (3d6) урона излучением", "половину этого урона"], "4800": ["попадает дальнобойная атака", "увеличить свой КД на 2", "из-за этого увеличения атака промахивается", "30 футов новой целью", "исходный бросок атаки"], "4801": ["преуспевает в спасброске против вражеского заклинания", "не испытывает эффектов", "в свой следующий ход", "Колдовство Пустоты", "всех существ", "попало его заклинание", "провалили спасбросок", "вместо одного существа"], "4802": ["Две атаки Рукавицей Пустоты или три атаки Зарядом Пустоты"], "4803": ["13 (2d6+6)", "18 (4d8)", "Среднего или меньшего", "Силы Сл 16", "при провале сбита с ног"], "4804": ["не более чем трём видимым существам", "60 футов", "не находящимся за полным укрытием", "Силы Сл 16", "до 30 футов к рыцарю", "Затем каждое существо в пределах 5 футов", "36 (8d8)"], "4806": ["куба со стороной 15 футов", "заканчивает падение в кубе", "1d10 дробящего урона", "каждые 10 футов", "максимум 20d10", "впервые за ход", "начинающее там свой ход", "Ловкости Сл 13", "существо опутано", "скорость существа уменьшена вдвое", "в конце каждого своего хода", "оканчивая эффект на себе при успехе", "до начала следующего хода дракона"], "4808": ["2 к своему КД", "атаки, которая попала бы по нему", "должен видеть атакующего"], "4809": ["радиусом 20 футов с центром на себе", "35 (10d6)", "половину урона", "Телосложения Сл 17"], "4810": ["четыре атаки Теневым отростком или Некротическим зарядом", "две атаки Некротическим зарядом попадают по одному существу", "Мудрости Сл 17", "до конца своего следующего хода"], "4811": ["20 футов", "Ловкости Сл 17", "49 (14d6)", "опутано теневыми отростками на 1 минуту", "половину урона и не опутано", "в конце каждого своего хода"], "4812": ["две атаки Когтем", "обе атаки Когтем попадают", "Среднего или меньшего", "Сл высвобождения 13", "Окутывание"], "4813": ["схваченную им цель Среднего или меньшего", "ослеплена, опутана", "не может дышать или говорить", "пока захват не окончится", "перемещается вместе с ним", "только одно существо", "не может использовать особенность Планирование"], "4814": ["окутанное волгулотом", "Силы Сл 13", "10 (3d6)", "начинает задыхаться", "воздух выдавливается из его лёгких"], "4815": ["15 футов", "Ловкости Сл 14", "28 (8d6)", "половину этого урона"], "4816": ["15 футов", "Телосложения Сл 15", "28 (8d6)", "отравлено на 1 минуту", "половину урона и не отравлено", "3 (1d6)", "в начале каждого своего хода", "в конце каждого своего хода", "флакон святой воды"], "4817": ["видимое ему существо", "30 футов", "Телосложения Сл 14", "либо действие, либо бонусное действие, но не оба", "не может совершать реакции", "длительность эффекта в исходном тексте не указана"], "4818": ["видимое грифу существо попадает", "рукопашной атакой", "5 футов", "Телосложения Сл 11", "недееспособен до конца своего следующего хода"], "4819": ["видимое грифу существо попадает", "рукопашной атакой", "5 футов", "Телосложения Сл 13", "5 (2d4) урона кислотой", "недееспособен до конца своего следующего хода"], "4820": ["Дезориентирующий взгляд", "Затем", "две атаки Секирой веттира или Некротическим зарядом"], "4821": ["видимым ему существом", "30 футов", "Харизмы Сл 15", "недееспособна на 1 минуту", "при перемещении", "в случайном направлении", "в конце каждого своего хода", "или эффект на нём оканчивается", "этого веттира", "24 часа"], "4822": ["15-футовым конусом", "Телосложения Сл 15", "21 (6d6)", "отравлено на 1 минуту", "половину урона и не отравлено", "в конце каждого своего хода"], "4823": ["15-футовым конусом", "Ловкости Сл 13", "10 (3d6)", "до 10 футов", "сбито с ног", "половину урона, не оттолкнуто и не сбито с ног"], "4824": ["18 (4d8)", "Харизмы Сл 15", "испугана до конца своего следующего хода", "Пока существо испугано", "скорость уменьшена до 0"], "4825": ["Призрачным когтем", "схваченному им существу Среднего или меньшего", "При попадании", "частично замуровано в стене", "захват оканчивается", "ослеплена и опутана", "9 (2d8)", "в начале каждого хода замурованного ужаса", "только одно существо", "в том числе сама замурованная цель", "действием", "проверке Силы Сл 15", "убитое в замурованном состоянии", "Истинным воскрешением или Исполнением желаний"]};for(const[index,clauses]of Object.entries(semanticClauses))has(Number(index),...clauses);assert.equal(Object.keys(semanticClauses).length,37);
for(const index of[4786,4793]){const row=selected(index);assert.equal(row.sourceFormattingRepair.kind,'restore-explicit-published-inline-named-options');for(const changed of[{...row,russian:row.russian.replace('18 (4d8)','19 (4d8)')},{...row,sourceFormattingRepair:{...row.sourceFormattingRepair,rawSha256:'0'.repeat(64)}}]){assert.throws(()=>assertPublishedSourceFormatting(changed));formatNegatives++;}}assert.doesNotMatch(selected(4793).russian,/18 \(4d8\) урона|Телосложения Сл 16/);assert.doesNotMatch(selected(4796).russian,/опутана/);assert.doesNotMatch(selected(4800).russian,/видимое ему существо|должен видеть/);assert.doesNotMatch(selected(4808).russian,/новой целью|дальнобойная/);assert.doesNotMatch(selected(4817).russian,/ошеломлен|1 минуту|до конца следующего/);assert.doesNotMatch(selected(4818).russian,/урона|половину/);assert.doesNotMatch(selected(4821).russian,/Смятение|сбита с толку/);assert.doesNotMatch(selected(4825).russian,/полное укрытие/);for(const i of[4788,4789,4794,4795,4797,4798,4805,4807])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);const old=review.existingDependencies.find(x=>x.sourceIndex===4798);assert.ok(old.russian.includes('два раза подряд'));assert.doesNotMatch(selected(4806).russian,/дважды подряд|до перезарядки/);assert.equal(selected(4825).russianName,'Погребение');
{const row=selected(4782),rules=read('docs/localization/terminology-scan-rules.json'),key=row.registryKey+':'+row.ability+':'+row.sourceSha256,exception=rules.reviewedExceptions.filter(x=>x.scope==='printed-registry'&&x.key===key&&x.kind==='poisoned');assert.equal(exception.length,1);assert.equal(exception[0].english,row.english);assert.equal(exception[0].russian,row.russian);assert.equal((row.english.match(/\bpoisoned\b/gi)??[]).length,1);assert.ok(row.english.includes('Poisoned Thorn attacks'));assert.ok(row.russian.includes('Ядовитым шипом'));assert.equal(review.existingDependencies.find(x=>x.sourceIndex===4782&&x.sourceTitle==='Poisoned Thorn').russianName,'Ядовитый шип');const exact=(english,russian)=>exception.some(x=>x.english===english&&x.russian===russian);assert.equal(exact(row.english+' The target is poisoned.',row.russian),false);assert.equal(exact(row.english,row.russian+' My own rule.'),false);}
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,0);for(const[english,russian]of[['Violet Fungus','Лиловый гриб'],['Vulture','Гриф'],['Versatile Artist','Разносторонний творец'],['Artistic Flourish','Творческий росчерк'],['Void Twist','Искажение Пустоты'],['Entomb','Погребение'],['True Resurrection','Истинное воскрешение']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
