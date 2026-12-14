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
const review = read("docs/localization/upgrades/v0.44.1/medium-intrinsic-ninth-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const scragTable = read("docs/localization/upgrades/v0.45.1/additional-troll-source-tables-review.json").entries.find(row => row.slug === "scrag-a5e");
assertTrollSourceTable(scragTable, read("src/lib/i18n/printed-source-repairs-ru.json").find(row => row.id === scragTable.id));
const tableOutcomes = review.entries.filter(row => row.slug === "scrag-a5e" && [971, 972].includes(row.sourceIndex));
assert.deepEqual(tableOutcomes.map(row => row.sourceIndex), [971, 972]);
for (const row of tableOutcomes) {
  assert.ok(scragTable.fragments.some(fragment => fragment.name === row.ability && fragment.desc === row.english));
  assert.equal(scragTable.russian.split(row.russian).length - 1, 1, "The entire previously approved outcome appears once in its reconstructed table");
}

const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 82);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 71);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 70);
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
    if (row.slug === "scrag-a5e" && [971, 972].includes(row.sourceIndex)) {
      assert.equal(displayed.traits.filter(part => part.name === scragTable.russianName && part.desc === scragTable.russian).length, 1, "Both complete outcome rows belong to one exact reviewed source table");
      assert.equal(scragTable.russian.split(row.russian).length - 1, 1);
    } else assert.equal(displayed[field[1]][Number(field[2])].desc, row.russian);
    assert.equal(JSON.stringify(entry), before);
    liveFields++;
  }
  bySlug.set(`${row.slug}\0${row.ability}`, row);
}
const selected=index=>review.entries.find(row=>row.sourceIndex===index);
const has=(index,pattern)=>assert.match(selected(index).russian,pattern,`${index}: source mechanic`);
for(const row of review.entries)for(const ref of row.sourceReferences??[]){assert.equal(ref.document,row.document);assert.equal(hash(ref.english),ref.sourceSha256);assert.equal(registry[ref.registryKey].sourceDocument,row.sourceTitle);assert.equal(registry[ref.registryKey].abilities[ref.ability+'\0'+ref.english].name,ref.russianName)}
assert.equal(review.entries.reduce((n,row)=>n+(row.sourceReferences?.length??0),0),2);
let reused=0;
for(const row of review.entries){
 const donor=row.exactDefinitionReuse;if(!donor)continue;reused++;
 assert.match(donor.review,/^medium-intrinsic-(?:traits|second|third|fourth|fifth|sixth|seventh|eighth)-review$/);
 const source=read(`docs/localization/upgrades/v0.44.1/${donor.review}.json`).entries.find(x=>x.slug===donor.slug&&x.ability===donor.ability&&x.sourceSha256===donor.sourceSha256);assert.ok(source);
 assert.equal(source.english,row.english);assert.equal(source.ability,row.ability);assert.equal(source.document,row.document);assert.equal(source.russian,row.russian);assert.equal(source.russianName,row.russianName);
 assert.equal(hash(row.russian),donor.russianSha256);assert.equal(hash(row.russianName),donor.russianNameSha256);
}
assert.equal(reused,11);
const glossary=read('docs/localization/rpg-glossary-ru.json').entries;
for(const [english,russian,surface,index]of [['Falseheart','Лжесердце','лжесердцем',626],['Nihilethic Rot','Гниль нихилета','Гниль нихилета',627]]){
 const entries=glossary.filter(x=>x.english===english&&x.russian===russian);assert.equal(entries.length,1);const entry=entries[0],row=selected(index);assert.equal(entry.definitionBinding.kind,'printed-reference');assert.equal(entry.definitionBinding.sourceSha256,row.sourceSha256);assert.equal(entry.definitionBinding.registryKey,row.registryKey);assert.equal(entry.definitionBinding.russianSurface,surface);assert.ok(row.english.toLowerCase().includes(english.toLowerCase()));assert.ok(row.russian.toLowerCase().includes(surface.toLowerCase()));
}
has(575,/Мастер-убийца.*Перезарядка лёгких арбалетов/);has(603,/рыцарь-капитан.*немагического оружия на 5/);
for(const index of [576,579]){has(index,/владеет.*удваивает свой бонус мастерства.*проверок характеристик/);assert.doesNotMatch(selected(index).russian,/кость экспертности/)}
has(577,/застала врасплох.*очаровано ею либо её союзниками/);
has(578,/кошмаром.*95%/);
has(581,/со змеями.*змеи не могут быть окаменены/);
has(582,/Ловкости со Сл 12.*с преимуществом.*половина хитов или меньше/);
has(583,/любой металл.*600 футов.*направление.*конкретный тип металла/);assert.doesNotMatch(selected(583).russian,/только желез/);
has(584,/испуган и видит источник своего страха.*с преимуществом вместо помехи/);
has(585,/начинает ход.*5 футов.*преимущество.*помеху, и наоборот, до начала его следующего хода/);
has(586,/Телосложения со Сл 13.*болезнью «Гниение разума»/);
has(587,/очарованное существо входит.*15 футов.*или начинает свой ход.*7 \(2d6\)/);assert.doesNotMatch(selected(587).russian,/очарованное осколком|первый раз/);
has(589,/до 0 рукопашной атакой в свой ход.*бонусным действием.*максимум хитов увеличивается на 5 за каждые десять/);
has(590,/проверки и спасброски.*не заблудиться.*пройденный путь/);
has(591,/не менее чем 1 галлоном.*истинный облик.*Липкость.*до 10 до конца его следующего хода/);
has(592,/застал существо врасплох.*бонусное действие.*первый ход боя.*когтем.*укусом.*Болотным плевком/);
has(594,/Бонусным действием.*30 футов.*одну атаку реакцией.*в этом раунде/);
has(595,/Интеллектом 8 или ниже.*120 футов/);
for(const index of [596,597])has(index,/внутреннее пламя.*оружие или кулаки.*огнём либо холодом/);
has(598,/критического попадания.*уничтожаются/);
has(599,/не может быть опутан магической или немагической паутиной.*все ограничения перемещения, вызванные паутиной/);
has(601,/начинающее свой ход в захвате.*Телосложения со Сл 15.*отравленным на 1 минуту.*в конце каждого своего хода/);
has(602,/толкнуть, притянуть или сбить с ног.*не сбивается с ног.*уменьшается на 10 футов/);
has(604,/Движение почвы.*не имеет длительности.*любой камень, природный или обработанный/);assert.doesNotMatch(selected(604).russian,/времени накладывания|Бонусным действием/);
has(608,/Интеллекта больше 3.*500 футов/);assert.doesNotMatch(selected(608).russian,/3 или выше/);
has(609,/120 футов.*до 120 футов.*другими миколидами/);has(610,/1 мили.*до 1 мили.*другими миколидами/);
has(612,/Уход за животными.*Слизь.*Интеллекта 5 или ниже.*никогда не атакует.*не спровоцировать/);
has(614,/критическое попадание немагическим оружием.*учетверяет количество бросаемых костей вместо удвоения/);
has(615,/разумное оружие.*ментальные характеристики и мировоззрение/);
has(616,/рукопашной атакой немагическим оружием.*15 футов.*Телосложения со Сл 16.*оглохшим на 1 минуту/);
has(617,/Уход в иной мир только на себя.*Мудрость/);
has(618,/не являющееся конструктом или нежитью.*использующие Силу броски атаки, спасброски и проверки характеристик.*5 футов/);
has(619,/колющий или рубящий урон клинковым оружием.*30 футов.*дважды бросить урон и выбрать меньший/);
has(620,/каждую голову сверх одной.*дополнительную реакцию.*только для провоцированных атак/);
has(621,/был ли слон.*180 футов.*48 часов/);has(622,/точно.*материала слонового происхождения.*48 часов.*120 футов/);
has(623,/другому существу.*\+1 ко всем спасброскам на 24 часа/);
has(626,/игнорирует ограничение дистанции.*лжесердцем, порождённым этим найтгармом.*не обязаны.*одном плане/);
has(627,/телепатически или.*урон психической энергией.*Мудрости со Сл 15.*Гниль нихилета/);assert.doesNotMatch(selected(627).russian,/Телосложения/);
for(const index of [628,630,631])has(index,/начинает свой ход увеличенным.*действие не требуется/);
has(629,/4 \(1d8\) урона холодом.*увеличен.*теряет этот дополнительный урон.*КД увеличивается до 16/);
has(632,/без всадника.*10 футов.*5 футов.*с преимуществом в этом ходу/);
has(633,/модификатор Харизмы.*КД.*устойчивостью к состояниям очарованный и испуганный/);assert.doesNotMatch(selected(633).russian,/спасброски с преимуществом/);
has(634,/Одно из оружий.*этим оружием считаются магическими.*бонус Харизмы/);
has(636,/60 футов.*приземлиться в конце своего хода или упасть.*броски дальнобойных атак/);assert.doesNotMatch(selected(636).russian,/атак оружием/);
has(637,/Харизмы к своему КД.*и спасброскам.*преимуществом спасброски от очарования или испуга/);assert.doesNotMatch(selected(637).russian,/устойчивостью/);
has(639,/не носит доспех и не использует щит.*модификаторы Ловкости и Мудрости/);assert.doesNotMatch(selected(639).russian,/в сознании/);
has(641,/не обладает сопротивлением.*иммунитетом.*не действует/);
has(642,/половине того количества пищи и питья/);assert.doesNotMatch(selected(642).russian,/воздух/);
has(644,/3d6 урона кислотой, холодом, огнём, электричеством или звуком/);assert.doesNotMatch(selected(644).russian,/являются магическими|ядом/);
has(645,/заклинание или магический эффект.*спасбросок.*не получает урона при успехе.*половину.*при провале/);assert.doesNotMatch(selected(645).russian,/Ловкости/);
has(646,/Ужас.*Харизма/);
has(647,/пустыне или на песчаной местности под водой/);
has(648,/безопасной твёрдой.*со своей скоростью ходьбы/);
has(649,/5 футов от лавы.*того же водоёма лавы, которого касается он сам/);
has(977,/до 20 футов.*Телосложения со Сл 11.*ослеплённой на 1d4 раунда/);assert.doesNotMatch(selected(977).russian,/урона кислотой|повторять спасбросок/);
if(fixture)assert.equal(hash(fs.readFileSync(fixture)),review.publicPackSha256);
console.log(JSON.stringify({fields:82,creatures:70,publications:7,liveFields,exactSamePublicationDefinitionReuse:11,newSourceQualifiedNouns:2,canonicalAndAuthoredDataUnchanged:true,fiveForeignLocalesUnchanged:true}));
