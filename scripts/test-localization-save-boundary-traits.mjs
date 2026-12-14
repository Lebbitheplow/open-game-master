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
const review = read("docs/localization/upgrades/v0.44.1/save-boundary-traits-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 56);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 5);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 48);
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
const expected=new Map([["Sneak Attack (1/Turn)",17],["Stench",17],["Water Susceptibility",7],["Limited Magic Immunity",8],["Master of Disguise",7]]);
for(const[rule,count]of expected)assert.equal(review.entries.filter(row=>row.parameters.rule===rule).length,count);
for(const row of review.entries){
 const p=row.parameters;
 if(p.rule==="Sneak Attack (1/Turn)"){
  assert.match(row.russianName,/1\/ход/);
  assert.ok(row.russian.includes(`${p.extraDamage} (${p.dice}) урона`));
  assert.match(row.russian,/при попадании/iu);
  assert.equal(row.russian.includes("атакой оружием"),p.weaponAttackOnly);
  assert.equal(row.russian.includes("союзник дееспособен"),p.nonIncapacitatedAllyRequired);
  assert.match(row.russian,/хотя бы одно из условий.*с преимуществом; либо цель.*5 футов.*не совершает.*с помехой/);
  assert.doesNotMatch(row.russian,/колющего|рубящего|дробящего|психической/);
 }else if(p.rule==="Stench"){
  assert.ok(row.russian.includes(`${p.radiusFeet} футов`));assert.ok(row.russian.includes(`Сл ${p.saveDc}`));
  assert.match(row.russian,/начинающее свой ход.*спасброске Телосложения.*отравлено до начала своего следующего хода/);
  assert.equal(row.russian.includes("кроме нежити"),p.excludesUndead);
  assert.equal(row.russian.includes("кроме троглодита"),p.excludesTroglodytes);
  assert.equal(row.russian.includes("24 часа"),p.immunityHours===24);
  assert.equal(row.russian.includes("или эффект на нём окончится"),p.immunityAlsoWhenEffectEnds);
  assert.equal(row.russian.includes("Мастер маскировки"),p.disablesMasterOfDisguise);
  if(p.disablesMasterOfDisguise){assert.match(row.russian,/не может одновременно получать пользу/);const other=review.entries.find(x=>x.slug===row.slug&&x.ability==="Master of Disguise");assert.ok(other);}
 }else if(p.rule==="Master of Disguise"){
  assert.match(row.russian,/Подготовив маскировку.*с преимуществом проверки Харизмы \(Обман\).*выдать себя за живое существо.*лишается «Зловония»/);
  assert.doesNotMatch(row.russian,/Скрытност|Ловкост|комплект/);
 }else if(p.rule==="Water Susceptibility"){
  assert.match(row.russian,/за каждые 5 футов.*в воде.*каждый галлон/);
  assert.ok(row.russian.includes(`${p.damage} урона ${p.damageType==="cold"?"холодом":"кислотой"}`));
  assert.equal(row.russian.startsWith("Пока существо горит"),p.requiresOnFire);
  if(p.requiresOnFire)assert.match(row.russian,/не менее 100 урона холодом в течение 1 минуты.*пламя гаснет/);
  assert.doesNotMatch(row.russian,/литр|удвоен|сопротивлен/);
 }else if(p.mechanism==="ends-any-ongoing-spell-at-own-turn-end"){
  assert.equal(row.slug,"nullicorn");assert.match(row.russian,/В конце хода нулликорна любое.*с длительностью.*Удержание чудовища.*Доспехи мага.*немедленно оканчивается/);
  assert.doesNotMatch(row.russian,/не могут воздействовать|с преимуществом|уровня/);
 }else{
  assert.match(row.russian,/само того не желает/);assert.match(row.russian,/не могут воздействовать на него или обнаруживать его/);
  assert.match(row.russian,/спасброски от всех остальных заклинаний и магических эффектов/);
  if(p.cantripsOnly){assert.match(row.russian,/заговоры/);assert.doesNotMatch(row.russian,/уровня/);}else assert.ok(row.russian.includes(`${p.maximumSpellLevel}-го уровня и ниже`));
 }
}
const selectedSlug=slug=>review.entries.find(row=>row.slug===slug);
assert.equal(selectedSlug("firegeist").parameters.damage,3);assert.equal(selectedSlug("firegeist-tob1-2023").parameters.damage,1);
assert.equal(selectedSlug("desert-troll").parameters.damageType,"acid");
assert.equal(selectedSlug("otyugh_bf").parameters.immunityHours,null);
assert.equal(selectedSlug("cutthroat-a5e").parameters.nonIncapacitatedAllyRequired,false);
assert.equal(selectedSlug("crystalline-devil").parameters.weaponAttackOnly,false);
console.log(`Save boundaries:56 complete fields/48creatures/5families/7publications. Source-specific Sneak Attack restrictions,Stench targets/recovery,prepared disguise,water quantities,cold/acid,cantrip/1st/2nd/4th/6th/7th immunity and Nullicorn timing preserved. Actual fields:${liveFields}.`);
