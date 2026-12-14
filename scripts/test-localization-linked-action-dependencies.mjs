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
const review = read("docs/localization/upgrades/v0.44.1/linked-action-dependencies-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 28);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 14);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 17);
assert.equal(new Set(review.entries.map(row => row.document)).size, 5);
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
const action = index => review.entries.find(row=>row.selectionIndex===index && row.role==="full-referenced-action");
const wrapper = index => review.entries.find(row=>row.selectionIndex===index && row.role==="linked-action");
let references=0;
for(const row of review.entries){
 for(const ref of row.references??[]){
  assert.equal(hash(ref.english),ref.sourceSha256);
  assert.equal(registry[row.registryKey].abilities[`${ref.ability}\0${ref.english}`].name,ref.russianName);
  assert.ok(row.russian.includes(`«${ref.russianName}»`));
  if(getEntryDetail){const e=getEntryDetail("monsters",row.slug);const b=printedBlockOf(e.data,e.data.actions??[],e.data.special_abilities??[],e.data.bonus_actions??[]);assert.ok([...b.actions,...b.traits].some(a=>a.name===ref.ability&&a.desc===ref.english));}
  references++;
 }
 if(row.role==="linked-action" && row.ability.includes("Costs 2 Actions")) {
  assert.ok(row.field.startsWith("printed.legendary["));
  assert.match(row.russianName,/стоит 2 легендарных действия/);
 }
}
assert.equal(review.entries.filter(row=>row.role==="full-referenced-action").length,11);
assert.equal(review.entries.filter(row=>row.role==="linked-action").length,17);
assert.equal(review.reused.length,1);
assert.match(action(2).russian,/18 \(3d6 \+ 8\) урона плюс 3 \(1d6\) урона ядом/);
assert.doesNotMatch(action(2).russian,/колющ/);
assert.match(wrapper(2).russian,/две атаки/);
assert.match(action(10).russian,/до 10 футов.*падает ничком, если столкнётся со стеной/);
assert.match(action(10).russian,/дополнительно 9.*если цель уже лежала ничком/);
assert.match(action(31).russian,/спасбросок Мудрости со Сл 25/);
assert.match(action(31).russian,/действующие на цель заклинания и магические эффекты подавляются/);
assert.match(action(31).russian,/не может накладывать заклинания в течение 1 минуты/);
assert.match(action(31).russian,/повторять спасбросок в конце каждого своего хода/);
assert.doesNotMatch(action(31).russian,/рассеив|все существа|вокруг/);
assert.match(action(39).russian,/дважды за один ход.*Телосложения со Сл 19.*один уровень истощения/);
for(const row of review.entries.filter(row=>row.ability==="Talons (Roc Form Only)")){
 assert.match(row.russianName,/только в облике руха/);
 assert.match(row.russian,/цель схвачена \(Сл высвобождения 17\)/);
 assert.match(row.russian,/цель опутана/);
 if(row.document==="tob"){
  assert.match(row.russian,/21 \(4d6 \+ 7\)/);assert.match(row.russian,/не может использовать когти против другой цели/);
 }else{
  assert.match(row.russian,/17 \(3d6 \+ 7\)/);assert.match(row.russian,/два когтя, каждый из которых может удерживать в захвате только одну цель/);
 }
}
assert.match(review.entries.find(row=>row.selectionIndex===42&&row.ability.startsWith("Fist")).russian,/Сл 21.*ошеломлённой до начала следующего хода Хрёсвельга/);
assert.match(action(51).russian,/метает копьё.*в начале его следующего хода.*до 120 футов к нему в руку/);
assert.match(action(51).russian,/нет свободной руки.*на землю у его ног/);
assert.match(action(57).russian,/спасброске Силы со Сл 18.*до 30 футов.*собьёт с ног/);
assert.match(action(58).russian,/Скорость цели уменьшается на 10 футов до конца её следующего хода/);
const tail=wrapper(60);
assert.equal(tail.references.length,0);
assert.equal(tail.russian,"Тарраск совершает одну атаку хвостом.");
assert.ok(tail.sourceCaveats.some(text=>text.includes("Spiked Tail")));
assert.doesNotMatch(tail.russian,/шип/);
console.log(`Linked dependencies:28 full source fields,17 linked actions,11 new full dependencies,1 approved body reused,${references} exact action references. Untyped damage,form-only restrictions,old/new grapple limits,source-specific stun timing and BFRD unresolved Tail reference preserved. Actual fields:${liveFields}.`);
