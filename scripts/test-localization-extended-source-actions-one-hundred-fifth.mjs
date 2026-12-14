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
const review = read("docs/localization/upgrades/v0.44.1/extended-source-actions-one-hundred-fifth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 32);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 20);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 18);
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
assert.equal(review.existingDependencies.length,22);const formatNegatives=0;
has(4241,'получает урон','видимого ему существа','30 футов','Мудрости Сл 12','до конца своего следующего хода');has(4242,'две атаки Призрачным разрыванием');has(4243,'13 (2d8 + 4)','Мудрости Сл 14','испугана','до 0','Оба эффекта','до конца её следующего хода');
has(4244,'две атаки Призрачным клинком','обе атаки','по одному существу','Телосложения Сл 15','максимум её хитов','суммарный урон некротической энергией','обеими атаками');assert.doesNotMatch(selected(4244).russian,/отдыха|навсегда|восстановить/);
has(4245,'Если чууль держит существо в захвате','использует на нём Щупальце','Затем','две атаки Клешнёй');has(4246,'Большого или меньшего','11 (2d6 + 4)','Если цель — существо','Сл высвобождения 15','с полной скоростью','Клешня, удерживающая','только это существо');
has(4247,'60 футов','3-го уровня или ниже','4-го уровня или выше','проверку характеристики','модификатор Телосложения','10 + уровень заклинания','30 футов','слышит','спасброске Телосложения Сл 14','ошеломлён до конца своего следующего хода');assert.doesNotMatch(selected(4247).russian,/уровень ячейки/);
has(4255,'одну Укусом и две Когтем','заменить атаку Укусом Паутиной');has(4256,'30-футовым конусом','Телосложения Сл 15','42 (12d6)','отравлено','половину урона','в конце каждого своего хода');assert.doesNotMatch(selected(4256).russian,/1 минут/);
has(4257,'Дальнобойная атака оружием: +5','60/120','Большого или меньшего','действием','проверку Силы Сл 16','КД 10, 5 хитов','уязвимость к урону огнём','иммунитет к дробящему урону, урону ядом и психическому урону');assert.doesNotMatch(selected(4257).russian,/колющему урону/);
has(4258,'две атаки Когтем, две атаки Посохом Ленга или по одной каждой');has(4259,'60 фт.','16 (3d8 + 3)','Телосложения Сл 14','отравлена и ослеплена до конца своего следующего хода');has(4260,'9 (2d6 + 2)','13 (2d12)','Мудрости Сл 15','до начала следующего хода паука');has(4261,'до 0','перед смертью','Плевком ядом');
has(4262,'3 (1d4 + 1)','Сл высвобождения 10','Вместо перемещения','входя в пространство цели и оставаясь в нём','Серповидным когтем с преимуществом','схваченного существа в том же пространстве','высвобождается','немедленно','свободное пространство в пределах 5 футов');assert.doesNotMatch(selected(4262).russian,/автоматически попадает/);
has(4263,'видимое ему существо','15 футов','Ловкости Сл 9','скорость уменьшается на 10 футов','Существо может действием снять');assert.doesNotMatch(selected(4263).russian,/1 минут|опутана/);
has(4264,'7 (1d8+3)','Телосложения Сл 13','10 (3d6)','половину этого урона','Если урон ядом уменьшает хиты цели до 0','стабилизирована','отравлена на 1 час, даже после восстановления хитов','парализована, пока отравлена таким образом');
has(4265,'30 футов','спасброске Ловкости Сл 12','опутана','в том числе опутанная цель','действием','проверке Силы Сл 12','КД 10; хиты 5','уязвимость к урону огнём','иммунитет к дробящему урону, урону ядом и психическому урону');
has(4266,'5 (1d6+2)','Телосложения Сл 12','иначе получает 5 (2d4)','Если урон ядом уменьшает хиты цели до 0','стабилизирована','отравлена на 1 час, даже после восстановления хитов','парализована, пока отравлена таким образом');assert.doesNotMatch(selected(4266).russian,/половину/);
has(4268,'две атаки Когтем и одну атаку Посохом Ленга или три атаки Плевком ядом');has(4269,'7 (1d6 + 3)','7 (2d6)','Мудрости Сл 15','до конца своего следующего хода');assert.doesNotMatch(selected(4269).russian,/до начала следующего хода паука/);has(4270,'20/60','16 (3d8 + 3)','Телосложения Сл 15','отравлена и ослеплена до конца своего следующего хода');
has(4271,'добавляет 3','одной рукопашной атаки','видеть атакующего','промаху','4 (1d8) урона ядом');has(4272,'одну атаку Нитью с крюком и одну атаку Серповидным когтем или две атаки Серповидным когтем');
has(4273,'6 (2d4 + 1)','по прямой','до 25 футов','ближайшем к ней свободном пространстве','провоцированные атаки по нему совершаются с помехой');assert.doesNotMatch(selected(4273).russian,/схвачена|не провоцир|пространстве цели/);
has(4274,'точку на поверхности','30 футов','свободное пространство в пределах 5 футов','предметы и согласных существ','общий вес не превышает 100 фунтов','провоцированные атаки по нему совершаются с помехой');assert.doesNotMatch(selected(4274).russian,/не провоцир/);
has(4275,'+13 к попаданию','34 (4d12 + 8)','Большого или меньшего','Сл высвобождения 18','перемещается вместе с ним','цель опутана','другую цель');has(4278,'+12 к попаданию','33 (4d12 + 7)','Большого или меньшего','Сл высвобождения 18','цель опутана','другой цели');
has(4281,'Дальнобойная атака оружием','1 колющего урона плюс 9 (2d8)','При промахе цель всё равно получает 4 (1d8)','Независимо от попадания или промаха','каждое другое существо','10 футов','9 (2d8)','Ловкости Сл 14');
has(4282,'Рукопашная или дальнобойная атака заклинанием','17 (4d6 + 3)','кроме цели','10 футов','Ловкости Сл 13','7 (2d6)');assert.doesNotMatch(selected(4282).russian,/При промахе|Независимо от попадания/);
has(4283,'снаряжением','30 футов','видимое ему свободное пространство','на шпиле здания, мачте корабля, углу крыши','узком выступе');
has(4284,'две атаки Укусом или Плевком ядом','обе атаки','по одному существу','Телосложения Сл 14','отравлена на 1 минуту','в конце каждого своего хода');
assert.ok(!selected(4250));assert.deepEqual(review.existingDependencies.filter(x=>[4248,4249,4251,4252,4253,4254,4267,4276,4277,4279,4280,4285].includes(x.sourceIndex)).map(x=>x.sourceIndex),[4248,4249,4251,4252,4253,4254,4267,4276,4277,4279,4280,4285]);assert.ok(review.existingDependencies.find(x=>x.sourceIndex===4285).russian.includes('Скрыться'));
const glossary=read('docs/localization/rpg-glossary-ru.json');for(const[english,russian]of[['Rend','Разрывание'],['Spit Venom','Плевок ядом'],['Web Shot','Выстрел паутины'],['Hidden Step','Незримая поступь']])assert.ok(glossary.entries.some(x=>x.english===english&&x.russian===russian));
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
