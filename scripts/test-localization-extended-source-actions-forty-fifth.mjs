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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-forty-fifth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 34);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 29);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 22);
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
assert.equal(review.existingDependencies.length,5);for(const index of[1821,1836])assert.ok(!selected(index));
has(1808,'попадает рукопашная атака','Среднего или меньшего размера','видит в пределах 10 футов','Ловкости Сл 19','При провале','14 (3d4 + 7)','до 20 футов','падает ничком');assert.doesNotMatch(selected(1808).russian,/половину|промахивается/);
has(1809,'Рукопашная атака заклинанием','7 (2d4 + 2)','никто не носит и не несёт','Ловкости Сл 12','2 (1d4)','в начале своего следующего хода');assert.doesNotMatch(selected(1809).russian,/каждого своего хода/);
has(1810,'Дальнобойная атака заклинанием','150 фт.','5 (2d4)','никто не носит и не несёт');assert.doesNotMatch(selected(1810).russian,/спасбросок/);
has(1811,'30-футовым конусом','Ловкости Сл 12','21 (6d6) урона огнём','не сбивается с ног');assert.doesNotMatch(selected(1811).russian,/урона холодом/);
has(1812,'до 20 футов по прямой','Большого или меньшего размера','не провоцируя атаки','до начала следующего хода элементаля','впервые за ход','или начинает там свой ход','Ловкости Сл 14','5 (1d10)');assert.doesNotMatch(selected(1812).russian,/действие Рывок|половину|до конца/);
has(1813,'15 футов','Ловкости Сл 16','36 (8d8)','не сбивается с ног','с помехой следующий спасбросок','Пирокластического потока','до начала следующего хода великана');
has(1814,'длиной 60 футов и шириной 5 футов','Ловкости Сл 16','отравленным до конца своего следующего хода','до 15 футов','на 5 или больше','окаменевает','на 1 час','1 минуту','прохладной водой');assert.doesNotMatch(selected(1814).russian,/половину|Телосложения/);
has(1815,'шириной 5 футов и длиной до 50 футов','Ловкости Сл 15','24 (7d6)','на 1d4 раунда','предотвращает ослепление');assert.doesNotMatch(selected(1815).russian,/до конца своего следующего хода/);
has(1816,'длиной 30 футов и шириной 5 футов','17 (5d6)','до конца своего следующего хода','не становится ослеплённым');assert.doesNotMatch(selected(1816).russian,/1d4 раунда/);
has(1817,'другого существа','10 (3d6) хитов','болезни, отравления, слепоты или глухоты');assert.doesNotMatch(selected(1817).russian,/проклятия|временных/);
has(1818,'совершая атаку ударом','немедленно','Ловкости Сл 13','дополнительно 5 (1d10)','в начале своего следующего хода','действие','5 (1d10) урона огнём в начале каждого своего хода');assert.doesNotMatch(selected(1818).russian,/при попадании|половину/);
has(1819,'7 (1d6 + 4)','7 (2d6)','Если цель — горючий предмет, он загорается','Ловкости Сл 13','3 (1d6)','в начале каждого своего хода');assert.doesNotMatch(selected(1819).russian,/никто не носит|никто не несёт/);
has(1820,'видит в пределах 30 футов','Мудрости Сл 13','14 (4d6) урона огнём','испуганной на 1 минуту','3 (1d6) урона огнём','в начале каждого своего хода','в конце каждого своего хода');assert.doesNotMatch(selected(1820).russian,/урона психической энергией/);
has(1822,'Подчинение чудовища','Сл спасброска 16','огненного элементаля','150 хитов или больше','с преимуществом');assert.doesNotMatch(selected(1822).russian,/меньше|Сл спасброска 15/);
has(1823,'две атаки ударом','обе попадают','Сл высвобождения 15','бонусным действием','Прижать весом');assert.doesNotMatch(selected(1823).russian,/Среднего или меньшего/);
has(1824,'схваченной и опутанной','Сл высвобождения 17','атаковать другую цель','перемещается из своего текущего пространства','до двух существ Среднего или меньшего размера','9 (1d8 + 5)','начинает свой ход');assert.doesNotMatch(selected(1824).russian,/спасбросок|в начале каждого хода великана/);
has(1825,'обе атаки попадают','Среднего или меньшего размера','Сл высвобождения 15');assert.doesNotMatch(selected(1825).russian,/бонусным действием|опутанной/);
has(1826,'схваченное','спасбросок Силы Сл 15','22 (5d6 + 5)','пока захват не окончится','половину урона и не становится опутанным, но остаётся схваченным','8 (1d6 + 5)','в начале каждого хода великана','цель больше не опутана и не схвачена');assert.doesNotMatch(selected(1826).russian,/проверку Силы|в начале каждого своего хода/);
has(1827,'досягаемость 0 фт.','в пространстве роя','7 (2d6)','3 (1d6)','половина хитов или меньше');
has(1828,'Телосложения Сл 18','28 (8d6)','половину','Угли гаснут через несколько мгновений');
has(1829,'использует «Вой агонии»','Затем','две атаки когтями');assert.doesNotMatch(selected(1829).russian,/может использовать/);
has(1830,'видит в пределах 30 футов','Мудрости Сл 14','10 (3d6) урона психической энергией','недееспособной','не становится недееспособной');assert.doesNotMatch(selected(1830).russian,/1 минуту|до конца|повторять|ошеломлён/);
has(1831,'80 футов и шириной 5 футов','Ловкости Сл 15','28 (8d6)','половину');assert.ok(selected(1831).russianName.includes('пока окровавлен'));
has(1832,'Мудрости Сл 15','31 (9d6)','недееспособным до конца своего следующего хода','не становится недееспособным');
has(1833,'не являющееся конструктом или нежитью','Телосложения Сл 14','призрачной на 1 минуту','Бестелесное перемещение','может воздействовать особенность','Пожиратель привидений','в конце каждого своего хода');assert.doesNotMatch(selected(1833).russian,/становится уязвимым|двойной урон/);
has(1834,'Мудрости Сл 14','смятение на 1 минуту','заклинания «Смятение»','в конце каждого своего хода','преуспевает в спасброске или эффект на нём оканчивается','24 часа');assert.doesNotMatch(selected(1834).russian,/которое слышит|ошеломлён/);
has(1835,'15-футовым конусом','Ловкости Сл 14','18 (4d8) колющего','половину');
has(1837,'дальнобойной атаки оружием','преимущественно из дерева','например стрелу','Ловкости Сл 14','При успехе','3 (1d6) временных хита','предотвращает урон от атаки');assert.doesNotMatch(selected(1837).russian,/атакой заклинанием|восстанавливает хиты/);
has(1838,'которое флитидир видит','промахивается','может наложить','Злая насмешка');
has(1839,'15-футовом конусе','Ловкости Сл 10','1 часа','любое существо в пределах 5 футов','отравлены','искупавшись во время отдыха');assert.doesNotMatch(selected(1839).russian,/только продолжительного/);
has(1840,'две атаки костяным шипом или две атаки мучительным взглядом');
has(1841,'17 (2d12 + 4) рубящего','11 (2d10) некротического','по одному существу за один ход','Сл высвобождения 10','Бонусным действием','дробящий, колющий или рубящий');
has(1842,'120 футов','способное видеть порхающую плоть','18 (4d8)','парализованным на 1d4 раунда','Мудрости Сл 15','половину урона','к одной и той же цели дважды за один ход');assert.doesNotMatch(selected(1842).russian,/дважды за раунд/);
has(1843,'11 (2d6 + 4)','При критическом попадании','27 (5d10)','Телосложения Сл 12','При провале','случайно выбранную конечность','равном нанесённому дополнительному рубящему урону');assert.doesNotMatch(selected(1843).russian,/всему нанесённому урону|конечность по выбору/);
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
