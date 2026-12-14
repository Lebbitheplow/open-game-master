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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 34);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 25);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 16);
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
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,...clauses)=>{for(const clause of clauses)assert.ok(selected(index).russian.includes(clause),`${index}: ${clause}`);};
assert.equal(review.existingDependencies.length,8);assert.ok(!selected(1786));
has(1773,'может использовать','Оглушающий рёв','Затем','три атаки','одну укусом и две когтями');
has(1774,'слышит','Телосложения Сл 18','оглохшим на 1 минуту','в конце каждого своего хода','преуспевает в спасброске или эффект на нём оканчивается','24 часа');assert.doesNotMatch(selected(1774).russian,/ошеломлён/);
has(1775,'90-футовым конусом','Телосложения Сл 20','70 (20d6)','не покрывается желчью','Пока существо покрыто желчью, оно отравлено','Любое существо','может действием убрать желчь');assert.doesNotMatch(selected(1775).russian,/на 1 минуту|повторять спасбросок/);
has(1776,'20 футов по прямой к цели','Силы Сл 14','при провале падает ничком','через пространство сбитого с ног существа','не оканчивает там свой ход');
has(1777,'Кошмар и всадник','с Эфирного плана на Материальный план или наоборот');assert.doesNotMatch(selected(1777).russian,/других существ|три/);
for(const i of [1778,1781])has(i,'две атаки некротическим ударом');
has(1779,'11 (2d8 + 2)','4 (1d8)','величину всего полученного урона','продолжительный отдых','максимум хитов до 0');assert.doesNotMatch(selected(1779).russian,/полученного некротического урона/);
has(1780,'Бонусным действием','7 (2d6)','всем врагам','проваливают спасбросок Ловкости Сл 14','уменьшения складываются','до 0 футов','парализованным');assert.doesNotMatch(selected(1780).russian,/половину|продолжительный отдых/);
has(1782,'9 (2d6 + 2)','9 (2d8)','Если цель — существо','величину полученного некротического урона','продолжительный отдых','максимум хитов до 0');assert.doesNotMatch(selected(1782).russian,/всего полученного урона/);
has(1783,'Каждое существо','Ловкости Сл 14','половину этого урона при успехе','бонусное действие','не может использовать','скорость равна 0','продолжительный отдых');assert.doesNotMatch(selected(1783).russian,/парализован|только врагам/);
has(1784,'видит','30 футов','до начала своего следующего хода','атакой оружием','1d6 урона того же типа');assert.doesNotMatch(selected(1784).russian,/в конце|заклинанием/);
has(1785,'получает урон','до 10 футов','не провоцируя атаки');
has(1787,'две рукопашные или дальнобойные атаки');
has(1788,'Мудрости Сл 15','35 (10d6)','испуганным на 1 минуту','половину урона и не становится испуганным','в конце каждого своего хода');
has(1789,'15-футовым конусом','Мудрости Сл 16','очарованным на 1 минуту','не может совершать бонусные действия и реакции','проверки навыков и спасброски Интеллекта, Мудрости и Харизмы с помехой');assert.doesNotMatch(selected(1789).russian,/ошеломлён|повторять спасбросок|все проверки характеристик/);
has(1790,'7 (1d6 + 4)','7 (2d6)','холодом, огнём или электричеством','по выбору рыцаря');
has(1791,'150/600','14 (4d6) урона ядом','Если урон ядом уменьшает хиты цели до 0','стабилизируется','отравленной на 1 час','даже если восстановит хиты','спит');assert.doesNotMatch(selected(1791).russian,/умирает|повторять спасбросок/);
has(1792,'гуманоида','Мудрости Сл 13','на 1 день','один из его союзников','причиняет цели вред','преуспевает в спасброске или эффект на ней оканчивается','Чарам фей','на год и один день');assert.doesNotMatch(selected(1792).russian,/в конце каждого|24 часа/);
has(1793,'должна попасть атака','в пределах 5 футов','другого большого растения','КД против этой атаки','на 3');
has(1794,'три атаки','Одну атаку','Хватки королевы');
has(1795,'30/60','опутана','в начале каждого своего хода','проверку Силы Сл 15','КД 10; 5 хитов','сопротивление дробящему, колющему и рубящему','иммунитет к урону холодом, некротическому урону, урону ядом и психической энергией');assert.doesNotMatch(selected(1795).russian,/спасбросок Силы/);
has(1796,'две атаки веткой с острыми листьями','бонусным действием','стоящему рядом');
has(1797,'радиусом 20 футов','Ловкости Сл 16','21 (6d6)','половину');has(1798,'20 футов','Ловкости Сл 15','28 (8d6)','половину');
has(1799,'две атаки длинным мечом или две атаки длинным луком','в облике орла','две атаки когтями и одну атаку клювом');
has(1800,'три атаки длинным мечом или сияющим зарядом','Вместо этого','одну атаку клювом и две атаки когтями');
has(1801,'более чем в 1 миле','надетым и переносимым снаряжением','в свободное пространство','10 футов','на другом плане');assert.doesNotMatch(selected(1801).russian,/1 час|других существ/);
has(1802,'которое видит','Если существо видит фирстьеррена','Мудрости Сл 15','до конца следующего хода фирстьеррена');
has(1803,'показатель опасности не превышает 1/2','Мудрости Сл 15','не может совершать реакции','устным и телепатическим приказам','до двенадцати','теряет воспоминания','24 часа','более чем в 300 футах','бонусным действием','Каждый слуга может повторить спасбросок','вновь утвердить свою власть');assert.doesNotMatch(selected(1803).russian,/в конце каждого своего хода/);
has(1804,'Большого или меньшего размера','Силы Сл 19','При провале','до 10 футов','сбивает с ног');
has(1805,'по каждому существу в пределах 10 футов');assert.ok(selected(1805).russianName.includes('пока окровавлен'));
has(1806,'огненного великана по выбору великана','30 футов','В течение следующей минуты','7 (2d6) урона огнём');
has(1807,'радиусом 10 футов и высотой 40 футов','видит в пределах 60 футов','Ловкости Сл 18','56 (16d6)','половину','никто не носит и не несёт');assert.doesNotMatch(selected(1807).russian,/ничейные|Божественный огонь|урона излучением/);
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
console.log(JSON.stringify({fields:review.entries.length,liveFields,negativeSources,existingDependencies:review.existingDependencies.length,sourceSpecificRulesPreserved:true,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
