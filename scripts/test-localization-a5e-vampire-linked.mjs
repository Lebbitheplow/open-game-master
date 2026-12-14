import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/a5e-vampire-linked-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 36);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 9);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 4);
assert.equal(new Set(review.entries.map(row => row.document)).size, 1);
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
    actual.source = { name: entry.name, document: entry.document };
    assert.equal(printedBlockDisplay(actual, "ru")[field[1]][Number(field[2])].desc, row.russian);
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const family=name=>review.entries.filter(row=>row.ability===name);
assert.equal(new Set(review.entries.map(row=>row.english)).size,9);
assert.equal(review.entries.reduce((n,row)=>n+(row.sourceReferences?.length??0),0),28);
for(const row of review.entries){assert.equal(row.document,'menagerie');for(const ref of row.sourceReferences??[]){assert.equal(ref.slug,row.slug);assert.equal(ref.registryKey,row.registryKey);assert.equal(hash(ref.english),ref.sourceSha256);const owner=registry[ref.registryKey];assert.equal(owner.sourceDocument,row.sourceTitle);assert.equal(owner.abilities[ref.ability+'\0'+ref.english].name,ref.russianName)}}
for(const row of family('Misty Recovery')){assert.match(row.russian,/до 0.*вместо потери сознания.*не может вернуться.*2 часа.*погибнет.*места покоя.*парализованным на 1 час.*1 хит.*Пока он парализован.*огнём, излучением.*магического оружия.*деревянным колом.*иммунитетом к урону/);assert.doesNotMatch(row.russian,/2 минуты|на рассвете/)}
for(const row of family('Vampire Weaknesses')){assert.match(row.russian,/оканчивает ход.*20 урона излучением.*контакт.*Регенерация.*Туманный облик.*Смена облика/);assert.doesNotMatch(row.russian,/начале.*хода|кислотой|Полное превращение/)}
for(const row of family('Resting Place')){assert.match(row.russian,/ежедневно.*не менее часа.*землёй с родины.*Если землю рассеяли.*Благословения.*Святилища.*погибает, когда.*до 0/)}
for(const row of family('Charm')){assert.match(row.russian,/существо в пределах 30 футов.*Мудрости со Сл 16.*24 часа.*надёжным другом.*добровольно.*Каждый раз.*получает урон.*повторяет спасбросок.*именно этого вампира на 24 часа/);assert.doesNotMatch(row.russian,/гуманоида|должно видеть вампира|безусловно подчиняется/)}
for(const row of family('Bite')){assert.match(row.field,/printed.bonus/);assert.match(row.russian,/схвачена, недееспособна, опутана, согласна на укус или не знает о присутствии вампира/);assert.doesNotMatch(row.russian,/схвачена вампиром/);assert.match(row.russian,/10 \(1d10 \+ 5\).*21 \(6d6\).*Максимум хитов.*нанесённого урона некротической энергией.*восстанавливает такое же количество.*продолжительный отдых.*атака уменьшает хиты цели до 0.*следующей ночью.*подчинённым этому вампиру.*Благословение.*Нетленные останки.*до первого восстания.*предотвращает/)}
for(const row of family('Hissing Scuttle (1/Day)')){assert.match(row.field,/printed.reactions/);assert.match(row.russian,/урон излучением.*не превышающее его скорость.*не провоцируя атак/);assert.doesNotMatch(row.russian,/Рывок|в противоположном направлении/)}
for(const row of family('Warding Charm (1/Day)')){assert.match(row.field,/printed.reactions/);assert.match(row.russian,/видимое вампиру существо.*рукопашной атаки.*Очарование.*до совершения атаки/);assert.doesNotMatch(row.russian,/попадает|бонус КД/)}
for(const row of family('Blood Charm')){assert.match(row.field,/printed.legendary/);assert.match(row.russian,/первоначальный спасбросок с помехой.*попадал.*Укус.*последних 24 часов/)}
for(const row of family('Mist Form')){assert.match(row.field,/printed.legendary/);assert.match(row.russian,/скорость полёта 30,.*не может говорить, совершать действия или манипулировать предметами.*иммунитетом к немагическому урону от оружия.*преимуществом спасброски и проверки Скрытности.*1 дюйм, не протискиваясь.*не может проходить через воду.*Всё, что он несёт/);assert.doesNotMatch(row.russian,/30 футов|бонусные действия|реакции|легендарные действия|надетое/)}
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:36,creatures:4,publications:1,wholeDefinitions:9,sourceReferences:28,liveFields,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
