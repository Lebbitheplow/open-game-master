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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-eighth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 60);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 48);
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
has(1118,'две атаки Когтями','Сглаз','если не находится в облике зверя');
has(1119,'Большого или меньшего размера','сохраняет свои игровые параметры','не может накладывать заклинания','говорить','на 10 футов','40 футов','сливается');
has(1120,'обязательством','автоматически проваливает','30 дней','карга причиняет цели вред','Бросьте 1d4');
for(const[index,title]of[[1121,'очарования'],[1122,'страха'],[1123,'неудачи'],[1124,'сна']]){assert.equal(selected(index).russianName,String(index-1120));has(index,'Сглаз '+title);}
has(1123,'длительное дело','карга может');assert.doesNotMatch(selected(1123).russian,/броски.*с помехой/);
has(1127,'Рукопашная атака заклинанием','на 4 часа','После успешного попадания','продолжительный отдых');
has(1128,'Эфирный или обратно','в Ад или Бездну','10 миль');
has(1129,'спящего существа','Эфирном плане','Проклятия ночной карги','Магический круг','Защита от зла и добра','1 час','максимум хитов уменьшается на 5 (1d10)','захватывает её душу','Высшее восстановление');
has(1130,'видимую только одному существу','22 (4d10)','до конца своего хода');assert.doesNotMatch(selected(1130).russian,/конца своего следующего хода/);
has(1131,'ячейки 3-го уровня или ниже','свою заклинательную характеристику','заклинание не срабатывает','5 (1d10) временных хитов','каждый уровень использованной ячейки');assert.doesNotMatch(selected(1131).russian,/спасбросок Мудрости/);
has(1132,'испуганное существо','до 0','При успехе','7 (2d6)');
has(1134,'которое видит каргу','автоматически проваливает','до конца своего следующего хода','Если существо преуспевает','24 часа');assert.doesNotMatch(selected(1134).russian,/или эффект.*оканчивается/);
has(1136,'цель должна совершить спасбросок Телосложения со Сл 15','автоматически проваливает','опутано','следующего хода','При провале','Высшее восстановление');assert.doesNotMatch(selected(1136).russian,/24 часа|Малое восстановление/);
has(1141,'на 3','одной рукопашной атаки','Если атака промахивается','14 (4d6)');
has(1144,'если там есть место','захват оканчивается','Силы или Ловкости со Сл 13','5 футов перемещения');
has(1145,'трёх'.replace('трёх','три'),'двух существ','Панцирным мечом');
has(1147,'действие не требуется','бонусное действие снова','начинающее свой ход','3 (1d6)','КД на 2','первую атаку Панцирным мечом','в каждом ходу');
has(1148,'прикрепляется','не может атаковать','не расходуя своё перемещение','5 футов своего перемещения в свой ход','может действием открепить');assert.doesNotMatch(selected(1148).russian,/проверку|Сл высвобождения/);
has(1149,'Сл высвобождения 12','две клешни');assert.doesNotMatch(selected(1149).russian,/опутана/);
has(1150,'дышащее существо','Силы со Сл 12','вербальными компонентами','начнёт задыхаться','пока захват не окончится');
has(1151,'которое видит или слышит его','начнёт угрожать другой цели','главарь попадает','атакой оружием');
has(1152,'атака должна попасть','союзнику','реакцией','вместо главаря');
has(1155,'Сл 15','отказавшееся от отталкивания','не перемещается вместе с ним и освобождается','проверку Силы со Сл 14','14 (4d6) некротического','только одно существо');
has(1157,'временные хиты','Если желе совершало эту атаку с преимуществом','к лицу','<br>','только действие Поглощающие лопасти','проверке Силы со Сл 12');
has(1158,'хотя бы 1 временный хит','новое багровое желе с хитами','теряет все свои временные хиты','не может получать временные хиты','продолжительный отдых');
has(1159,'1 мили','10 футов','Сопротивление магии','в любой момент и по любой причине');
has(1163,'которую крокодил не удерживает в захвате','Если цель — существо','Силы со Сл 16');
has(1165,'по прямой','Ловкости или Силы со Сл 17 по своему выбору','Если существо преуспевает в спасброске Силы','на этот ход оканчивается','реакцию, если она доступна','впервые за свой ход','50 (10d8 + 5)','лежит ничком');
has(1168,'Телосложения со Сл 13','урон ядом уменьшает','стабильно','даже если восстановит хиты','оно парализовано');assert.doesNotMatch(selected(1168).russian,/без сознания/);
has(1171,'500 зм','нельзя уничтожить','видеть и слышать','ещё одно действие');
has(1173,'обе атаки','Большого или меньшего размера','Телосложения со Сл 14','опутанной','в конце своего следующего хода','окаменевшим при провале');
has(1174,'Интеллекта со Сл 15','ошеломлённым на 1 минуту');assert.doesNotMatch(selected(1174).russian,/половину/);
has(1176,'Осколочным когтем');
has(1177,'Маленького или меньшего размера','Исчадия','не может перемещаться или говорить','превращается вместе с ним','Если он умирает');assert.doesNotMatch(selected(1177).russian,/нельзя уничтожить|500/);
has(1178,'25 процентов','вместо этого','1d4 раунда','на 1 час','бонусным действием');
has(1180,'Среднего или меньшего размера','Сл высвобождения 14','Когда этот захват оканчивается','9 (2d8) рубящего');assert.doesNotMatch(selected(1180).russian,/опутан/);
has(1181,'полученного некротического урона','восстанавливает столько же хитов','продолжительный отдых','Цель умирает');assert.doesNotMatch(selected(1181).russian,/временные хиты/);
has(1182,'5 урона или больше','свой максимум хитов','+1 к КД','выше 20');
const {contentName}=await import('../src/lib/content/names.ts');
for(const row of review.catalogNameAdditions){assert.equal(contentName('monsters',{source:'open5e',slug:row.slug,name:row.name,documentSlug:row.document},'ru'),row.russian);assert.equal(contentName('monsters',row.name,'ru'),row.russian);assert.equal(contentName('monsters',{source:'homebrew',slug:row.slug,name:row.name},'ru'),row.name);for(const locale of ['en','fr'])assert.equal(contentName('monsters',row.name,locale),row.name);}
assert.equal(contentName('feats','Crusher','ru'),'Крушитель','A5EcreatureandTashafeatnamesareindependenttypedentities');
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
