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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-sixth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 41);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 30);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 20);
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
assert.equal(review.existingDependencies.length,24);const formatNegatives=0;
has(4286,'две атаки Когтем или Щепкой');has(4287,'14 (3d6+4)','7 (2d6)','кроме нежити или конструкта','Телосложения Сл 15','4 (1d8)','в начале каждого своего хода','Любое существо может действием','проверке Мудрости (Медицина) Сл 14','магическое исцеление');assert.doesNotMatch(selected(4287).russian,/повторять спасбросок/);
has(4288,'15-футовым конусом','спасбросок Ловкости Сл 15','45 (10d8)','ослеплено на 1 минуту','спасбросок Телосложения Сл 15 в конце каждого своего хода');
has(4289,'Телосложения Сл 12','7 (2d6)','заражается спорами','Через 1 час','В конце каждого продолжительного отдыха','больше не должно совершать','каждый день в течение 7 дней','9 (2d8)','Малое восстановление');assert.doesNotMatch(selected(4289).russian,/отравлено|погибает|умирает/);
has(4290,'обе атаки','по одной цели','Мудрости Сл 14','испугана на 1 минуту','верит, что уменьшилось вдвое','Все атаки по существу','7 (2d6)','атаки самого существа наносят половину урона','в конце каждого своего хода');assert.doesNotMatch(selected(4290).russian,/размер.*становится|броски атаки с помехой/);
has(4291,'6 (1d6+3)','Телосложения Сл 13','отравлена на 1 минуту','на 5 или больше','на ту же длительность','пока не получит урон','действием не растормошит');has(4292,'касается','текущее эмоциональное состояние','Харизмы Сл 13','злые намерения','следующего часа','Небожители, исчадия и нежить автоматически');assert.doesNotMatch(selected(4292).russian,/мировоззрени/);
has(4293,'10 (2d6 + 3)','Сл высвобождения 12','Среднего или меньшего','двух других существ','цель опутана','в жидкости','рискует задохнуться');has(4294,'5 футов','Мудрости Сл 13','преимущество на следующий бросок атаки против этой цели');assert.doesNotMatch(selected(4294).russian,/до конца|до начала/);
has(4296,'набор для грима','проверку Обмана','настоящую личность нельзя определить','даже если маскировка неудачна');has(4297,'сражающегося существа','все броски атаки и проверки характеристик в состязаниях','24 часов','пока не изучит другое существо');assert.doesNotMatch(selected(4297).russian,/спасброски|все проверки характеристик/);
has(4298,'одну Укусом и одну Длинным мечом','дважды использовать Плевок огнём');has(4299,'Благословенные крылья','две атаки «Рассечение крылом» или «Сияющее крыло»');has(4300,'одно видимое существо','30 футов','Если цель враждебна','следующий бросок атаки против неё','до начала следующего хода мотылька','дружественное существо','бонус +2 к КД');assert.doesNotMatch(selected(4300).russian,/невраждебное/);
has(4301,'40-футовым конусом','78 (12d12)','огнём или холодом по выбору','Ловкости Сл 18');has(4302,'Дальнобойная атака заклинанием: +12','65 (10d12) урона силовым полем','Телосложения Сл 18','навсегда ослеплена');assert.doesNotMatch(selected(4302).russian,/до конца|на 1 минуту/);
has(4306,'300 футов','Мутагенным ядом','гуманоида','видит его глазами и слышит','особых чувств цели','до начала своего следующего хода','бонусным действием продлевать');has(4307,'300 футов','Мутагенным ядом','Мудрости Сл 16','иначе следует предложенному плану','При успехе гуманоид получает 11 (2d10)','с помехой следующий спасбросок','Внушение','не осознаёт');assert.doesNotMatch(selected(4307).russian,/24 часа|иммунитет/);
has(4308,'может использовать Дезинтегрирующий взгляд','а также','одну атаку Сокрушающими когтями и одну атаку Пространственным топотом');assert.doesNotMatch(selected(4308).russian,/заменить/);
has(4309,'Дальнобойная атака заклинанием: +15','32 (5d12)','Телосложения Сл 20','Газообразная форма','в конце каждого своего хода','При успехе эффект','при провале существо получает ещё 32 (5d12)','до 0','окончательно распадается','Исполнением желаний','не требуется часть трупа');has(4310,'18 (2d20 + 7)','Ловкости Сл 15','Переносящей двери','не может быть занято другим предметом или существом');
has(4311,'5 (1d4+3)','прикрепляется к цели','только действие Обмен мыслями и бонусное действие Ослепляющая вспышка','не расходуя своего перемещения','потратив 5 футов','в том числе цель','действием','проверке Силы Сл 13');has(4312,'воспоминаний','5 (2d4)','Харизмы Сл 13','до конца своего следующего хода');has(4313,'30 футов','Телосложения Сл 13','до конца своего следующего хода');
has(4314,'одну атаку Укусом и две атаки Когтем или четыре атаки Обжигающей звездой','две атаки Обжигающей звездой','по одному существу','Телосложения Сл 18','до конца своего следующего хода');assert.doesNotMatch(selected(4314).russian,/навсегда/);has(4315,'Уход в иной мир','только себя','не может этим действием изгнать несогласное существо');assert.doesNotMatch(selected(4315).russianName,/день/);has(4316,'60-футовым конусом','Ловкости Сл 18','55 (10d10)','силовым полем');
has(4317,'3 атаки «Укус» или «Удар» и 2 атаки «Хлыст щупальцем»','заменить 1 Укус Ловушкой из крыльев');has(4318,'Если в ловушке нет существ','5 футов','Ловкости Сл 16','14 (4d6)','захват оканчивается','Существо, схваченное звездочётом','с помехой','ослеплено, опутано','полное укрытие','10 (3d6)','в начале каждого хода звездочёта','действием','проверку Силы Сл 16','до 2 существ','1 существо или больше','не может рыть','не может кусать существ снаружи');has(4319,'1 существо или больше','10 футов прямо над скрытым','прорыть до 10 футов','с одним или несколькими другими существами','Ловкости Сл 16','как при провале спасброска');
has(4320,'две атаки Сокрушающими когтями и одну атаку Пространственным топотом или три атаки Зарядом Пустоты','заменить одну атаку Дезинтегрирующим взглядом');has(4321,'18 (2d20 + 7)','13 (3d8)','Харизмы Сл 19','свободное пространство','в пределах 30 футов');assert.doesNotMatch(selected(4321).russian,/Ловкости Сл 15|Переносящ/);
has(4322,'60 футов','Телосложения Сл 19','27 (6d8)','на 1 минуту','Единственный способ перемещения','полёт со скоростью 10 футов','занимать его','не может говорить, атаковать, накладывать заклинания или манипулировать предметами','нельзя бросить, использовать','в конце каждого своего хода','13 (3d8)','Истинным воскрешением или Исполнением желаний');assert.doesNotMatch(selected(4322).russian,/к попаданию|Газообразная форма|32 \(5d12\)/);has(4323,'снаряжением','30 футов','свободное пространство','бонусное действие','в начальной и конечной точках');
has(4324,'одну атаку Укусом и одну атаку Рукой-клинком');has(4325,'10 (2d6+3)','Эфирном или Материальном плане');has(4326,'радиусом 5 футов','20-футовый куб, прилегающий к нему','38 (7d10)','Телосложения Сл 17');assert.doesNotMatch(selected(4326).russian,/Ловкости|54 \(12d8\)/);
has(4327,'противник в пределах 30 футов','пытается наложить','Телосложения Сл 17','При успехе заклинание накладывается','При провале заклинание не наложено','ячейка заклинания не тратится, но действие заклинателя потрачено');assert.doesNotMatch(selected(4327).russian,/видит|слышит/);
has(4328,'15-футовым конусом','Телосложения Сл 11','5 (2d4)','одну степень истощения','больше двух степеней истощения от Парового дыхания','независимо от числа проваленных спасбросков или количества');has(4329,'Размытый образ без материальных компонентов','Мудрость','базовой характеристики заклинаний');has(4330,'30-футовым конусом','радиусом 10 футов','огибая углы','Ловкости Сл 17','54 (12d8)');assert.doesNotMatch(selected(4330).russian,/Телосложения|38 \(7d10\)/);
assert.deepEqual(review.existingDependencies.filter(x=>[4295,4303,4304,4305].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4295,4303,4304,4305]);assert.ok(review.existingDependencies.some(x=>x.sourceIndex===4308&&x.sourceTitle==='Multiattack'&&x.russian.includes('Дезинтегрирующий взгляд')));
const glossary=read('docs/localization/rpg-glossary-ru.json');for(const[english,russian]of[['Faerie Fire','Огонь фей'],['Moonbeam','Лунный луч'],['Blur','Размытый образ'],['Suggestion','Внушение'],['Gaseous Form','Газообразная форма']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
