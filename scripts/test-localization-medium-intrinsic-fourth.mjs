import assert from "node:assert/strict";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { register } from "node:module";
import { ruleQuantities } from "./lib/localization-rule-quantities.mjs";
import { assertTrollSourceTable } from "./lib/localization-cave-troll-source-table.mjs";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { printedBlockDisplay } = await import("../src/lib/i18n/printed-ability-display-logic.ts");
const { printedBlockOf } = await import("../src/lib/bestiary/printed-block.ts");
const read = file => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url)));
const review = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-fourth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const joinedTrollTable = read("docs/localization/upgrades/v0.45.1/additional-troll-source-tables-review.json").entries.find(row => row.slug === "dread-troll-a5e");
assertTrollSourceTable(joinedTrollTable, read("src/lib/i18n/printed-source-repairs-ru.json").find(row => row.id === joinedTrollTable.id));
const tableOutcomes = review.entries.filter(row => row.slug === "dread-troll-a5e" && [259, 260].includes(row.sourceIndex));
assert.deepEqual(tableOutcomes.map(row => row.sourceIndex), [259, 260]);
for (const row of tableOutcomes) {
  assert.ok(joinedTrollTable.fragments.some(fragment => fragment.name === row.ability && fragment.desc === row.english));
  assert.equal(joinedTrollTable.russian.split(row.russian).length - 1, 1, "The entire previously approved outcome appears once in its reconstructed table");
}

const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 81);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 66);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 65);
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
    const displayed = printedBlockDisplay(actual, "ru");
    if (row.slug === "dread-troll-a5e" && [259, 260].includes(row.sourceIndex)) {
      assert.equal(displayed.traits.filter(part => part.name === joinedTrollTable.russianName && part.desc === joinedTrollTable.russian).length, 1, "Both complete outcome rows belong to one exact reviewed source table");
      assert.equal(joinedTrollTable.russian.split(row.russian).length - 1, 1);
    } else assert.equal(displayed[field[1]][Number(field[2])].desc, row.russian);
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,pattern)=>assert.match(selected(index).russian,pattern,`${index}: source mechanic`);
for(const row of review.entries)for(const ref of row.sourceReferences??[]){assert.equal(ref.document,row.document);assert.equal(hash(ref.english),ref.sourceSha256);assert.equal(registry[ref.registryKey].sourceDocument,row.sourceTitle);assert.equal(registry[ref.registryKey].abilities[ref.ability+'\0'+ref.english].name,ref.russianName)}
has(200,/проверки характеристик, броски атаки и спасброски с помехой.*более 1 часа.*прямыми/);
has(201,/Бонусным действием после выстрела.*7 \(2d6\)/);
has(202,/застал существо врасплох.*первом раунде.*10 \(3d6\)/);assert.doesNotMatch(selected(202).russian,/колющ/);
has(203,/добровольно.*30 футов.*проверке Мудрости \(Уход за животными\) со Сл 15/);
for(const index of [204,206,208]){has(index,/В свой следующий ход после того.*10 или больше урона от одной атаки/);assert.doesNotMatch(selected(index).russian,/до конца своего следующего хода/)}
has(204,/атаку когтями.*\+2 к урону/);has(206,/атаки с преимуществом.*\+4.*одну дополнительную.*Нечестивым трезубцем/);has(208,/рукопашные атаки.*\+4 к урону заклинаний и когтей/);
for(const index of [211,212]){has(index,/10 или больше.*до конца своего следующего хода/);assert.doesNotMatch(selected(index).russian,/В свой следующий ход после/)}
has(211,/Когтями.*\+2 к урону Когтей/);has(212,/рукопашных атак.*\+4 к броскам рукопашного урона/);
has(205,/от 16 до 30 лет/);has(207,/не заклинание.*подчиняются добровольно/);
has(210,/достаточно места.*половиной.*скорости копания.*Крошечного/);
for(const index of [213,214]){assert.equal(selected(index).russianName,'Избегание');has(index,/не получает урона при успехе и получает половину урона при провале/)}
has(216,/5 футов.*не являющийся другим балбазу.*бонусным действием.*не более чем на 10.*столько же хитов/);
has(217,/входит.*30 футов.*или начинает.*Телосложения со Сл 17.*на 10 футов.*пока.*начнёт свой ход за пределами ауры/);
has(218,/Один раз в свой ход.*10 футов.*2-го.*60 футов от 1-го.*5 футов от 2-го/);
has(219,/гуманоид или подконтрольная ему нежить.*1 минуту.*скелетом или зомби.*не вернули к жизни.*не уничтожено.*20 таких существ/);
has(220,/парализованным или опутанным/);
has(222,/30 футов.*бонусным действием вернуть аклис.*по той же цели/);
has(224,/Отход или Скрыться бонусным действием.*провоцированные атаки.*с помехой/);
has(225,/1d6 урона холодом и 1d6 урона силовым полем.*уже включено/);
has(227,/Бонусным действием.*нежити.*30 футов.*реакцию.*одной атаки.*в этом раунде/);
has(228,/Мудрости \(Внимательность\).*потери сознания/);
has(230,/15 футов за ход.*видящее это перемещение.*Телосложения со Сл 18.*отравленным до конца своего следующего хода/);
has(233,/21 временный хит.*враждебного существа до 0/);
has(234,/Бонусным действием.*любой Нижний план и обратно.*не может брать с собой других существ/);
has(235,/20 или меньше урона.*ниже 1.*вместо этого.*до 1/);
has(236,/проверке Мудрости \(Внимательность\) со Сл 15/);assert.doesNotMatch(selected(236).russian,/спасброс/);
has(240,/не могут.*твёрдой скале.*диаметром 5 футов/);has(241,/не могут.*твёрдой скале.*диаметром 10 футов/);
has(242,/проверки и спасброски Силы и Ловкости.*толкают его или сбивают с ног/);
has(243,/касается.*успешно атакует.*5 \(1d10\)/);assert.doesNotMatch(selected(243).russian,/5 футов/);has(254,/5 футов.*5 \(1d10\)/);
has(244,/во время|Во время/);has(244,/Полёт.*скорость плавания/);
for(const index of [246,248,250,252]){has(index,/рукопашной атакой оружием.*Телосложения со Сл.*броски атаки и проверки характеристик.*до конца своего следующего хода/);assert.doesNotMatch(selected(index).russian,/раз за ход|каждом ходу/)}
has(253,/\(1d6\).*одного из типов урона.*драконьего повелителя/);
has(255,/преимуществом проверки характеристик и спасброски.*против воли по земле.*реакцией.*не более чем на 10 футов/);
has(257,/урон огнём.*Дрожжевую взвесь в свой следующий ход.*проваливает спасбросок.*магического эффекта.*отравленным до конца/);
has(258,/Ловкости со Сл 13.*4 \(1d8\) колющего/);
has(261,/Любой гуманоид.*через 1 час.*под контролем/);
has(262,/в лесу.*не может быть застигнута врасплох.*не оставляет следов/);
has(263,/в начале своего хода.*сбит с ног.*немедленно встать, не тратя перемещения/);
has(264,/начинает свой ход увеличенным.*действие не требуется/);
has(265,/Бонусным действием.*на том же плане существования/);assert.doesNotMatch(selected(265).russian,/спасброс|100 футов/);
for(const index of [268,269,270]){has(index,/скрывающийся.*Мудрости со Сл.*до конца своего следующего хода/);assert.doesNotMatch(selected(index).russian,/укрытия/)}
has(271,/5 футов.*другого стражника.*или капитана.*укрытие наполовину от дальнобойных атак/);
has(273,/100 футов.*может его слышать.*спасброски для поддержания концентрации с помехой/);
has(274,/нежить начинает свой ход.*30 футов.*Мудрости со Сл 17.*обращённой в бегство/);assert.doesNotMatch(selected(274).russian,/изгнанн/);
has(275,/двух союзников, не являющихся недееспособными.*спасброски от испуга/);
has(276,/Один раз за ход.*10 \(3d6\).*атакой оружием.*5 футов.*союзника.*недееспособным/);
has(278,/не может совершать.*провоцированные атаки до начала своего следующего хода/);
has(279,/Внушение.*не нуждаясь в материальных компонентах.*Харизма/);
has(971,/Телосложения со Сл 11.*7 \(2d6\).*отравленным на 24 часа.*При успехе.*половину урона.*отравленным на 1 час/);
const term=review.sourceTermDecisions[0];assert.equal(term.english,'Yeast Slurry');assert.equal(hash(term.englishDefinition),term.sourceSha256);assert.match(term.englishDefinition,/Yeast Slurry/);assert.equal(term.russian,'Дрожжевая взвесь');
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:81,creatures:65,publications:7,liveFields,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
