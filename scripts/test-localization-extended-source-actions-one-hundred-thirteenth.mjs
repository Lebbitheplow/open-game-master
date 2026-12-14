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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-thirteenth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 38);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 27);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 15);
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
assert.equal(review.existingDependencies.length,18);const formatNegatives=0;
has(4601,'Силы Сл 16','6 (1d12)','до 20 футов в случайном направлении','сбито с ног','3 (1d6)','каждые 10 футов','Ловкости Сл 16','тот же урон');assert.doesNotMatch(selected(4601).russian,/захват оканчивается/i);
has(4602,'одну атаку Укусом и четыре атаки Когтем');has(4603,'до 20 футов','атаку Когтем','При попадании','Мудрости Сл 15','на 1 минуту','в 20 футах от тела в случайном направлении','невидимой душой','труднопроходимую местность','не может накладывать заклинания или совершать действия','падает без сознания','нельзя пробудить','в конце каждого своего хода','начинает свой ход в пределах 5 футов','за 1 минуту','хиты тела уменьшатся до 0');assert.doesNotMatch(selected(4603).russian,/скорость полёта/);
has(4604,'13 (2d8 + 4)','Телосложения Сл 15','7 (2d6)','урон ядом уменьшает хиты цели до 0','стабилизирована','на 1 час даже после восстановления хитов','парализована, пока отравлена таким образом');
has(4605,'две одинаковые копии','до 1 часа','делённым на 2 с округлением вниз','все состояния, заклинания и другие магические эффекты','ни у одной нет этого действия','том же значении инициативы','свободные пространства в пределах 5 футов','начинает свой ход в пределах 5 футов','каждая использовав свою реакцию','сумме хитов обеих улнорий','в конце часа обе половины живы','только одна улнория','после завершения продолжительного отдыха');assert.doesNotMatch(selected(4605).russian,/максимум хитов/);
has(4606,'До начала своего следующего хода','3 футов','хотя бы одна его сторона','тусклом свете или темноте','5 (1d10)','начинает свой ход внутри');assert.doesNotMatch(selected(4606).russian,/заканчивает свой ход/);
has(4607,'может использовать Теневой захват','Затем','две атаки Теневым прикосновением');has(4608,'17 (3d8 + 4)','Силы цели уменьшается на 1d4','Сила уменьшается до 0','короткий или продолжительный отдых','Гуманоид без злого мировоззрения','через 24 часа восстаёт тенью','не вернут к жизни','не более пяти теней');has(4609,'видимое ему существо','30 футов','тусклом свете или темноте','Ловкости Сл 15','опутана','на 1 минуту','9 (2d8)','в начале каждого своего хода','в конце каждого своего хода','не более двух существ');assert.doesNotMatch(selected(4609).russian,/схвачена/);
has(4610,'две Когтями и одну Разлагающим укусом');has(4611,'15 (2d8 + 6)','14 (4d6)','Телосложения Сл 15','проклята вечным разложением','не может восстанавливать хиты','Снятие проклятия');assert.doesNotMatch(selected(4611).russian,/1 минуту|продолжительный отдых/);
has(4612,'Две атаки Косой или Погребальным звоном');has(4613,'Дальнобойная атака заклинанием','16 (3d8+3)','22 (3d12+3)','не хватает хотя бы части хитов');has(4614,'по каждому существу в пределах досягаемости','получившее урон некротической энергией','до конца своего следующего хода');has(4615,'30-футовым конусом','Ловкости Сл 14','16 (3d10)','половину этого урона','не может говорить до конца своего следующего хода');
has(4616,'одну атаку Копытами и одну атаку Рогом или две атаки Зарядом из рога');has(4617,'неограниченно','Пляшущие огоньки и Искусство друидов','без материальных компонентов','Мудрость');has(4618,'другого существа','11 (2d8+2)','всех действующих на неё проклятий, болезней и ядов');has(4619,'видимое единорогу','30 футов','в том числе сам единорог','становится целью атаки','добавляет 3','против этой атаки');assert.doesNotMatch(selected(4619).russian,/попадает|\+5/);
has(4623,'две атаки Когтем и одну атаку Языком или три атаки Чернильным выбросом');has(4624,'10 (2d6+3)','3 (1d6)','Телосложения Сл 14','отравлена на 1 минуту','с помехой спасброски против Чернильного вихря','в конце каждого своего хода');has(4625,'12 (2d8+3)','Телосложения Сл 14','максимум её хитов','полученного урона','продолжительный отдых','до 0');has(4626,'12 (3d6+2)','Телосложения Сл 14','следующий спасбросок','до начала следующего хода унски');has(4627,'видимое ей существо','30 футов','Мудрости Сл 14','очарована, дезориентирована или испугана','по выбору унски','до конца своего следующего хода','движется в случайном направлении');
has(4628,'Силы Сл 14','10 (2d6 + 3)','ошеломлена до конца следующего хода отиджа','до 5 футов','половину урона');has(4629,'Телосложения Сл 14','Пока цель больна, она отравлена','каждые 24 часа','5 (1d10)','не ниже 1 хита','при успехе она выздоравливает','пока болезнь не будет исцелена');assert.doesNotMatch(selected(4629).russian,/погибает|до 0/);has(4630,'нет другого существа','Укус по ошеломлённому','Среднего или меньшего','При попадании','полное укрытие','ослеплено и опутано','10 (3d6)','в начале каждого хода отиджа','за один ход','15 или больше урона','или отидж погибает','изрыгает это существо');assert.doesNotMatch(selected(4630).russian,/спасброс|сбито с ног|в конце хода/);
has(4632,'9 (2d8) урона ядом','Телосложения Сл 12','на 1 минуту','9 (2d8) урона огнём','в начале своего хода');has(4635,'9 (2d8) урона ядом','3 (1d6) урона огнём','в начале каждого своего хода');for(const i of[4633,4636])has(i,'15-футовым конусом','Ловкости Сл 12','10 (3d6)');has(4634,'перенести урон на себя','Сопротивления и иммунитеты','не применяются');has(4638,'предотвращает этот урон','теряет столько же хитов независимо от типа');has(4637,'с согласным существом в пределах 5 футов','расстояние и направление','общее состояние здоровья','на разных планах существования','пока урей или подопечный не погибнет','бонусным действием','с другим существом');
has(4639,'13 (2d6 + 6)','18 (4d8)','огнём, электричеством или излучением');has(4640,'30-футовым конусом','Телосложения Сл 18','45 (10d8) урона звуком','на 5 или больше','испугана на 1 минуту','в конце каждого своего хода','Исчадия','с помехой');has(4641,'четыре атаки Щупальцем');has(4642,'одно существо в пределах 60 футов','Мудрости Сл 19','парализована на 1 минуту','в конце каждого своего хода','или эффект на ней оканчивается','этого наблюдателя','24 часа');assert.doesNotMatch(selected(4642).russian,/видимое|слышащее/);
const retained=[4620,4621,4622,4631,4643,4644,4645];for(const i of retained)assert.equal(review.existingDependencies.filter(x=>x.sourceIndex===i).length,1);const fuzz=review.existingDependencies.find(x=>x.sourceIndex===4631);assert.equal(fuzz.russianName,'Психический шум (стоит 2 действия)');assert.doesNotMatch(fuzz.russianName,/окровавлен/);assert.ok(review.sourceIssues.some(x=>x.sourceIndices.includes(4631)&&x.issue.includes('WhileBloodied')));
const glossary=read('docs/localization/rpg-glossary-ru.json');assert.equal(review.newGlossaryConcepts.length,1);for(const c of review.newGlossaryConcepts){assert.ok(selected(c.sourceIndex).english.toLowerCase().includes(c.englishSurface));assert.ok(selected(c.sourceIndex).russian.toLowerCase().includes(c.russianSurface));assert.ok(glossary.entries.some(x=>x.english===c.english&&x.russian===c.russian&&x.definitionBinding?.sourceSha256===selected(c.sourceIndex).sourceSha256));}for(const[english,russian]of[['Thunder','Звук'],['Shadow Touch','Теневое прикосновение'],['Umbral Grasp','Теневой захват'],['Druidcraft','Искусство друидов'],['Dancing Lights','Пляшущие огоньки']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
