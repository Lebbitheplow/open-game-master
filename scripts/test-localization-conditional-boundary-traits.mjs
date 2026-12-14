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
const review = read("docs/localization/upgrades/v0.44.1/conditional-boundary-traits-review.json");
const registry = read("src/lib/i18n/printed-abilities-ru.json");
const hash = text => createHash("sha256").update(text).digest("hex");
assert.equal(review.entries.length, 120);
assert.equal(new Set(review.entries.map(row => row.ability)).size, 16);
assert.equal(new Set(review.entries.map(row => row.slug)).size, 114);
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
const bySlugName = (slug, ability) => review.entries.find(row=>row.slug===slug&&(!ability||row.ability===ability));
for(const row of review.entries){
 const p=row.parameters;
 switch(p.rule){
 case "Relentless (Recharges after a Short or Long Rest)":
  assert.ok(row.english.includes(`${p.damageMaximum} damage or less`));assert.ok(row.russian.includes(`не более ${p.damageMaximum} урона`));
  assert.match(row.russian,/до 0.*вместо этого уменьшаются до 1/);
  assert.match(row.russianName,/после короткого или продолжительного отдыха/);break;
 case "Inscrutable":
  assert.match(row.russian,/эмоции.*мысли/);assert.match(row.russian,/Проницательност/);assert.match(row.russian,/с помехой/);
  assert.equal(row.russian.includes("Мудрости"),p.wisdomExplicit);
  if(p.divination==="unconditional") assert.doesNotMatch(row.russian,/отказывается/);else assert.match(row.russian,/отказывается/);break;
 case "Reckless":
  assert.match(row.russian,/В начале своего хода.*все броски рукопашных атак оружием/);
  assert.match(row.russian,/но броски атаки по нему.*с преимуществом до начала его следующего хода/);
  if(p.ancestralSpirits)assert.match(row.russian,/даруют духи предков/);
  if(p.elephantBoundaryFeet)assert.match(row.russian,/слона в пределах 120 футов.*постоянно.*не начнёт свой ход более чем в 120 футах от слона/);break;
 case "Mounted Warrior":
  if(p.armorClass)assert.ok(row.russian.includes(`Класс Доспеха до ${p.armorClass}`));
  if(p.mountDismountFeet)assert.match(row.russian,/сесть на коня или спешиться.*только 5 футов/);
  if(p.necroticImmunity)assert.match(row.russian,/иммунитетом к урону некротической энергией/);
  if(p.mechanism?.includes("evasion"))assert.match(row.russian,/не находятся верхом и меньше его скакуна.*спасброске Ловкости.*не получает урона.*при провале получает половину/);
  else assert.match(row.russian,/Пока.*верхом.*не может быть очарован(?:а)? или испуган(?:а)?/);break;
 case "Nimbleness":
  assert.match(row.russian,/Среднего или более крупного существа/);
  assert.equal(row.russian.includes("враждебного"),p.hostileOnly);
  assert.equal(row.russian.includes("не считается для него труднопроходимой"),p.noDifficultTerrain);break;
 case "Wakeful":
  if(p.awakeHeadsMinimum===1)assert.match(row.russian,/как минимум одна из его голов бодрствует/);else assert.match(row.russian,/одни головы гидры спят, другие бодрствуют/);break;
 case "Woodland Walk":
  assert.equal(row.russian.includes("немагическ"),p.nonmagicalPlantsOnly);
  assert.match(row.russian,/не требует.*дополнительного перемещения/);assert.match(row.russian,/не замедляясь и не получая.*урона.*шипов, колючек/);break;
 case "Dark Devotion":
  if(p.mechanism==="save-advantage"){assert.match(row.russian,/с преимуществом спасброски/);assert.doesNotMatch(row.russian,/иммунитет|устойчивост/);}
  else{assert.equal(row.document,"blackflag");assert.match(row.russian,/устойчивостью к состояниям/);assert.doesNotMatch(row.russian,/иммунитет/);}break;
 case "Chill of the Void":case "Fire Incarnate":
  assert.match(row.russian,/игнорирует сопротивление.*но не иммунитет/);break;
 case "Divine Awareness":assert.equal(row.russian,"Существо распознаёт услышанную ложь.");break;
 case "Void Traveler":
  if(p.starlight)assert.match(row.russian,/ненадолго.*светом звёзд несколько раз в год/);
  if(p.noNeed?.includes("warmth")){assert.match(row.russian,/воздух, тепло, внешнее давление, пища или вода/);assert.doesNotMatch(row.russian,/сон/);}
  if(p.solarWinds)assert.match(row.russian,/солнечных ветрах/);break;
 case "Void Dweller":
  if(p.sourceReferenceOnly){assert.equal(row.russian,"Как у древнего дракона пустоты.");assert.doesNotMatch(row.russian,/не нуждаются/);}
  if(p.BFRDTerrain){assert.match(row.russian,/иммунитетом к эффектам местности «Пустота»/);assert.match(row.russian,p.travelMode==="fly-as-air"?/летать.*по воздуху/:/плавать.*в воде/);}break;
 case "Transparent":
  if(p.mechanism==="fixed-stealth"){assert.match(row.russian,/значение Скрытности равно 15/);assert.doesNotMatch(row.russian,/преимуществ|проверки|Сл/);}
  if(p.mechanism==="perception-check"){assert.match(row.russian,/проверке Внимательности со Сл 15/);assert.doesNotMatch(row.russian,/Мудрости/);}
  if(p.invisible)assert.match(row.russian,/тусклого или яркого света.*невидим.*В темноте.*без тёмного зрения/);
  if(p.surpriseOnEntry)assert.match(row.russian,/не двигалась и не атаковала.*Сл 16.*войти в пространство.*врасплох/);break;
 case "Etherealness":case "Ethereal Jaunt":
  assert.match(row.russian,/Материальн/);assert.match(row.russian,/Эфирн/);
  assert.equal(row.russian.includes("Бонусным действием"),p.bonusActionExplicit===true);
  if(p.borderEtherealExplicit!==undefined)assert.equal(row.russian.includes("Пограничном Эфире"),p.borderEtherealExplicit);
  if(p.grappleEnds)assert.match(row.russian,/снаряжение перемещается вместе.*схваченное.*не перемещается.*захват оканчивается/);
  if(p.invitationRequired)assert.match(row.russian,/Если гуманоид на Материальном плане приглашает.*действием/);
  if(p.crossPlanarException)assert.match(row.russian,/Причинение скорби.*без сознания.*на другом плане.*в остальных случаях/);break;
 default:assert.fail(p.rule);
 }
}
assert.equal(bySlugName("gelatinous_cube_bf").parameters.fixedStealth,15);
assert.equal(bySlugName("sphinx-a5e").parameters.wisdomExplicit,false);
assert.equal(bySlugName("ratfolk-tob1-2023").parameters.hostileOnly,true);
assert.equal(bySlugName("ratfolk").parameters.hostileOnly,false);
assert.equal(bySlugName("vinelord-tob1-2023").parameters.nonmagicalPlantsOnly,false);
assert.equal(bySlugName("wood_herald_bf").parameters.nonmagicalPlantsOnly,true);
console.log(`Conditional boundaries:120 full traits/114creatures/16families/7publications. HP thresholds,turn limits,rider/mount targets,plant magic,planar visibility,grapple/gear transfer,physical needs,fixed Stealth,save advantage versus condition resistance and custom/foreign boundaries passed. Actual fields:${liveFields}.`);
