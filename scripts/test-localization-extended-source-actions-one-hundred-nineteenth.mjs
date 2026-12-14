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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-nineteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 29);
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
assert.equal(review.existingDependencies.length,27);const formatNegatives=0;
const semanticClauses={"4872": ["10 (2d6 + 3)", "Сл высвобождения 13", "цель опутана", "другую цель"], "4874": ["5 (1d6 + 2)", "20/60 фт.", "под водой не совершаются с помехой"], "4875": ["3 (1d4+1)", "Вместо нанесения урона", "не более 5 фунтов", "в одной руке", "не является оружием", "не обёрнут вокруг цели", "не прикреплён к ней прочно", "но не рубаху или доспех"], "4876": ["5 (1d4+3)", "Вместо нанесения урона", "не более 10 фунтов", "не является оружием", "не обёрнут вокруг цели", "не прикреплён к ней прочно"], "4877": ["видимое ласке существо перемещается", "15 футов", "Телосложения Сл 13", "отравлена до конца своего следующего хода", "Пока существо отравлено", "не может перемещаться", "5 футов"], "4878": ["две атаки Подрезающим клинком или две атаки Челноком с отравленной иглой"], "4879": ["10 (2d6 + 3)", "возможное Разрушение"], "4880": ["7 (1d8 + 3)", "Телосложения Сл 13", "парализована", "в конце каждого своего хода"], "4881": ["ткань, кожу и бумагу", "бросок атаки Подрезающим клинком", "класс доспеха цели на 5 или больше", "Ловкости Сл 13", "один из её предметов", "непригодным для использования или повреждённым до ремонта", "по выбору мастера"], "4882": ["две атаки Ударом", "обе атаки попадают", "Среднего или меньшего", "опутана паутиной", "Действием", "проверку Силы Сл 11", "КД 10; 5 хитов", "уязвимость к урону огнём", "иммунитет к дробящему урону, урону некротической энергией, ядом и психической энергией"], "4883": ["две атаки Ударом или Камнем"], "4884": ["15 (3d6 + 5)", "3 (2d6) урона кислотой", "3 (1d6) урона кислотой в конце своего следующего хода", "она или другое существо", "действие, чтобы стереть кислоту"], "4885": ["видимого ему гуманоида", "30 футов", "Мудрости Сл 13", "очарована на 1 час", "телепатическим приказам", "Подчинение личности", "не требуется концентрация", "не может установить полный и точный контроль", "только одного гуманоида", "предыдущей цели оканчивается"], "4886": ["три атаки", "две Ледяным когтем и одну Укусом", "дважды использовать Ледяной плевок"], "4887": ["В гуманоидном облике", "две атаки Булавой", "В гибридном облике", "одну Укусом и одну Когтями или Булавой"], "4888": ["7 (2d4 + 2)", "Если цель — гуманоид", "Телосложения Сл 14", "проклятием ликантропии летучей мыши-оборотня"], "4889": ["три атаки Когтем или Секирой", "заменить одну атаку Укусом", "в подходящем облике", "две атаки Когтем попадают по одному существу", "Сл высвобождения 15", "только одно существо"], "4890": ["16 (2d10+5)", "Если цель — гуманоид", "Телосложения Сл 14", "проклятием ликантропии вермедведя", "Проклятие ликантропии"], "4891": ["схваченное вермедведем", "сбито с ног и опутано", "пока захват не окончится"], "4892": ["три атаки Молотом или Ударом", "заменить одну атаку Клыками", "в подходящем облике", "две атаки Молотом или Ударом попадают по одному существу", "Силы Сл 13", "сбита с ног"], "4893": ["10 (2d6+3) рубящего урона", "Если цель — гуманоид", "Телосложения Сл 12", "ликантропии вервепря", "Проклятие ликантропии"], "4894": ["видимое ему существо", "30 футов", "Мудрости Сл 13", "испугана до конца своего следующего хода", "с помехой следующий спасбросок против сбивания с ног этим вервепрем"], "4895": ["две атаки", "одну Укусом и одну Когтями или Скимитаром"], "4896": ["7 (1d8 + 3)", "Телосложения Сл 12", "ликантропии гиены-оборотня"], "4897": ["В облике совы", "две атаки Когтем", "В гуманоидном облике", "три атаки Коротким луком или Коротким мечом", "В гибридном облике", "как сова или как гуманоид"], "4898": ["9 (2d6 + 2)", "Если цель — гуманоид", "Телосложения Сл 13", "ликантропии совы-оборотня"], "4899": ["три атаки Когтем или Коротким мечом либо три атаки Ручным арбалетом", "заменить одну атаку Укусом", "подходящем облике"], "4900": ["7 (2d4+2)", "Если цель — гуманоид", "Телосложения Сл 11", "ликантропии веркрысы", "Проклятие ликантропии"], "4901": ["В гуманоидном или гибридном облике", "три атаки Трезубцем"], "4902": ["15 (2d10 + 4)", "Если цель — гуманоид", "Телосложения Сл 14", "ликантропии акулы-оборотня"], "4903": ["четыре атаки Когтем или Скимитаром либо четыре атаки Длинным луком", "заменить одну атаку Укусом", "подходящем облике"], "4904": ["8 (1d10+3)", "Если цель — гуманоид", "Телосложения Сл 13", "ликантропии вертигра", "Проклятие ликантропии"], "4905": ["видимое ему существо", "30 футов", "пока добыча не погибнет", "пока вертигр не погибнет", "это бонусное действие по другому существу", "60 футов от добычи", "точно знает её местоположение", "как минимум двумя рукопашными атаками оружием", "Телосложения Сл 13", "теряет 7 (2d6) хитов в начале своего следующего хода"], "4906": ["три атаки Когтями или Копьём", "заменить одну атаку Укусом", "подходящем облике"], "4907": ["11 (2d8+2)", "Если цель — гуманоид", "Телосложения Сл 13", "ликантропии вервольфа", "Проклятие ликантропии"], "4908": ["видимое ему существо", "30 футов", "Мудрости Сл 13", "испугана до конца своего следующего хода", "к следующему броску атаки по испуганному существу"], "4909": ["20 футов", "Ловкости Сл 15", "21 (6d6) урона силовым полем", "ошеломлено до конца своего следующего хода", "половину урона и не ошеломлено"], "4910": ["13 (3d8) хитов", "любой болезни, яда, слепоты или глухоты"], "4913": ["досягаемость 0 фт.", "в пространстве роя", "21 (6d6)", "10 (3d6)", "половина хитов или меньше"], "4914": ["покидает пространство роя", "1d3 причальника", "в захвате", "Сл высвобождения 10", "Каждый причальник наносит 5 (1d4 + 3)", "в начале ходов существа", "не освободится от захватов"], "4915": ["каждый раунд", "1d6 проверок Ловкости (Ловкость рук)", "против каждого существа в пространстве роя", "10 + модификатор Ловкости цели", "При каждой успешной проверке", "небольшой металлический предмет", "тот же результат не меньше пассивной Внимательности цели"]};for(const[index,clauses]of Object.entries(semanticClauses))has(Number(index),...clauses);assert.equal(Object.keys(semanticClauses).length,41);
assert.ok(!selected(4873),'Restore the complete same-edition Swallow ending separately');assert.doesNotMatch(selected(4876).russian,/одной руке/);assert.doesNotMatch(selected(4880).russian,/отравлена|на 1 минуту/);assert.doesNotMatch(selected(4881).russian,/критическое попадание|5 урона/);assert.doesNotMatch(selected(4882).russian,/спасбросок Силы/);assert.doesNotMatch(selected(4884).russian,/7 \(2d6\)|в начале своего следующего хода/);for(const index of[4888,4890,4893,4896,4898,4900,4902,4904,4907])assert.doesNotMatch(selected(index).russian,/болезн|немедленно превращ/);assert.doesNotMatch(selected(4905).russian,/7 \(2d6\) урона|в начале каждого|за один ход/);assert.doesNotMatch(selected(4910).russian,/прокляти/);assert.doesNotMatch(selected(4915).russian,/5 фунтов|10 фунтов/);for(const i of[4871,4911,4912])assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);assert.ok(review.existingDependencies.find(x=>x.sourceIndex===4892&&x.sourceTitle==='Maul (Humanoid or Hybrid Form Only)').russianName.startsWith('Молот'));for(const i of[4887,4892,4899,4903,4906])assert.equal(selected(i).russianName,'Мультиатака (только в гуманоидном или гибридном облике)');
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,2);for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[['Trimming Blade','Подрезающий клинок'],['Poisoned Needle Shuttle','Челнок с отравленной иглой'],['Unmaking','Разрушение'],['Pin','Прижимание'],['Wharfling','Причальник'],['Sleight of Hand','Ловкость рук'],['Perception','Внимательность']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
