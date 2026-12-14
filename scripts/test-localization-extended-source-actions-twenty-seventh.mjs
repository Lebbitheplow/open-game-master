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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-twenty-seventh-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 39);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 31);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 14);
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
has(1075,'коралловая рыба видит','20 футов','атакует её','половины своей скорости','атаку Укусом');assert.doesNotMatch(selected(1075).russian,/куролиск|попадает|не провоцируя/);
has(1078,'проверке Силы со Сл 17','существо рядом','действием','проверке Силы (Атлетика) со Сл 17');assert.doesNotMatch(selected(1078).russian,/спасброс/);
has(1079,'атаки Размашистым ударом'.replace('атаки','атаку'),'против опутанного','втягивается на 5 футов','оканчивает состояния схваченный и сбитый с ног','полное укрытие','21 (6d6) некротического','спасброске Силы со Сл 17','30 урона или больше','в конце этого хода','до 4 существ');
has(1080,'Ловкости со Сл 13','не является оружием или доспехом','в одной руке');
has(1081,'Сл высвобождения 13','Срыгивание','Телосложения со Сл 12 от болезни','Каждые 24 часа','максимум хитов уменьшается на 5 (1d10)','Существо умирает');
has(1082,'Среднего или меньшего размера','только одно','20 урона или больше','Телосложения со Сл 12','10 футов перемещения');
has(1083,'видит','попадает по нему атакой','в пределах 5 футов от цели','Если червь срыгивает','по 7 (2d6) урона кислотой');assert.doesNotMatch(selected(1083).russian,/повторять спасбросок/);
has(1084,'21 (6d6) урона излучением','до 15 футов','Силы со Сл 15','каждые 10 футов','Ловкости со Сл 15');
has(1085,'обе атаки','Большого или меньшего размера','немедленно');
has(1087,'спасброске Силы со Сл 17','Существо, включая опутанную цель','проверке Силы со Сл 17');assert.doesNotMatch(selected(1087).russian,/Атлетика|рядом с ней/);
has(1088,'Большого или меньшего размера','в пределах 5 футов','опутанное её Костяным осколком','удерживает в захвате','не может дышать','спасброске Силы со Сл 17','18 (2d10 + 7) дробящего','четырёх существ');assert.doesNotMatch(selected(1088).russian,/21|некротического|полное укрытие|30 урона/);
has(1089,'реакцией','рукопашную атаку','своих союзников','существо атакует себя');
has(1090,'пока не окончится её концентрация','снаряжение');assert.doesNotMatch(selected(1090).russian,/если.*атакует|1 час/);
has(1091,'20 футов по прямой','9 (2d8) дробящего','Силы со Сл 16');
has(1093,'радиусом 15 футов','огибающая углы','Тёмное зрение и естественный свет','2-го уровня или ниже','10 минут','пока единорог не получит урон','не мешает зрению');
has(1094,'согласного существа','в том числе себя','одно из следующих');
assert.ok(selected(1096).russianName.includes('сияющая частица света вращается вокруг головы существа'));has(1096,'24 часа','проваливает спасбросок','реакцией израсходовать','преуспеть');assert.doesNotMatch(selected(1096).russian,/переброс/);
has(1097,'иммунитет к очарованию и испугу на 24 часа');
has(1099,'одному Великану','видит в пределах 30 футов','преимущество на следующий бросок атаки','против цели','с помехой');assert.doesNotMatch(selected(1099).russian,/которого слышит|дружественному/);
has(1100,'Мудрости со Сл 15','до конца своего следующего хода');
has(1102,'25 (10d4) колющего','не покрывается скарабеями','2 (1d4) колющего','в начале каждого своего хода','проверке Ловкости со Сл 15');assert.doesNotMatch(selected(1102).russian,/отравлен/);
has(1103,'обе атаки попадают по одному существу','немагический кожаный, металлический или деревянный','не может уничтожать доспехи или оружие');
has(1104,'умирает','в гуманоидном облике'.replace('в','В',1),'не может использовать оружие или щит либо надевать доспехи');
has(1106,'Рукопашная или дальнобойная атака заклинанием','60/120 футов','27 (5d8+5) урона звуком','Цель и каждое существо','до конца своего следующего хода');
has(1107,'по выбору симфонии','120 футов','недееспособным на 1 минуту','на 5 или больше','вместо этого становится ошеломлённым','24 часа');
has(1108,'45 (10d8) урона звуком','предотвращает глухоту','в конце каждого своего хода');assert.doesNotMatch(selected(1108).russian,/ошеломлён|недееспособ/);
has(1109,'половины своей скорости полёта','не провоцируя атаки');has(1110,'18 (4d8)');has(1111,'9 (2d8)','Телосложения со Сл 18');
has(1115,'причиняют урон','выпивает зелье');
has(1116,'Если урон ядом','до 0','коатль может','стабильной','на 1 час','даже если она восстановит хиты','она без сознания');assert.doesNotMatch(selected(1116).russian,/1 день/);
has(1117,'воспринимает','5 футов','10 (3d6)','болезни или яда');assert.doesNotMatch(selected(1117).russian,/которое видит/);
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
