// Screenshot regressions: category interpolation, AC/purse explanations,
// quick-fill spell readback and map skins. No database or model is opened.
import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { toolChoiceLabel } = await import("../src/lib/i18n/tool-choice-display-logic.ts");
const { KNOWN_TOOLS, toolLabel } = await import("../src/lib/srd/tool-choices.ts");
const { armorClassLine, purseViewFor } = await import("../src/app/characters/builder/derivedReasons.ts");
const { formatPrice } = await import("../src/lib/srd/currency.ts");
const { SRD_ARMOR } = await import("../src/lib/srd/armor-table.ts");
const { backgroundBlocks } = await import("../src/app/characters/builder/submit.ts");
const { buildMathSections } = await import("../src/app/characters/builder/buildMath.ts");
const { fillRound } = await import("../src/app/characters/builder/quickBuild.ts");
const { filledPickValue } = await import("../src/app/characters/builder/quick-fill-display-logic.ts");
const { SKINS, GENRES, skinChoices, resolveSkin } = await import("../src/lib/battlemap/skins.ts");
const { openBuilder } = await import("./lib/enforce-builder.mjs");
const builder = await openBuilder();
const translator = locale => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const ru = translator("ru");
assert.equal(ru("Cast",{context:"workshop.system.cast.label"}),"Персонажи");
assert.equal(ru("Cast",{context:"dm.console.tab.cast"}),"Персонажи");
assert.equal(ru("Cast",{context:"board.targeting.cast"}),"Наложить");
const noEnglish = text => assert.doesNotMatch(text.replace(/\b\d*d\d+\b/g, ""), /[A-Za-z]/, text);
let cases = 0;

for (const [count, noun] of [[1,"музыкальный инструмент"],[2,"музыкальных инструмента"],[5,"музыкальных инструментов"],[11,"музыкальных инструментов"],[21,"музыкальный инструмент"]]) {
  assert.equal(toolChoiceLabel("musical instrument", count, "ru"), noun);
  const built = builder.build({ class:"bard", race:"human", background:"criminal", toolPicks:[] });
  const derived = { toolGrants: { choices:[{label:"musical instrument"}], left:[count] } };
  const line = backgroundBlocks(ru, built.state, builder.backgrounds.find(b=>b.id==="criminal"), derived).find(b=>b.target==="tools").message;
  assert.ok(line.includes(`${count} ${noun}`), line);
  noEnglish(line);
  cases++;
}
for (const label of ["artisan's tools", "gaming set", "tool", "replacement tool", "artisan's tools or musical instrument", "musical instrument or gaming set"]) {
  for (const count of [1,2,5,21]) { noEnglish(toolChoiceLabel(label,count,"ru")); cases++; }
  for (const locale of ["en","fr"]) assert.equal(toolChoiceLabel(label,2,locale),label);
}
assert.equal(toolChoiceLabel("Custom instrument or my tool",2,"ru"),"Custom instrument or my tool");
for (const tool of KNOWN_TOOLS) { noEnglish(toolLabel(tool,ru)); cases++; }

for (const locale of ["ru","en","fr"]) {
  const t = translator(locale);
  for (const armor of SRD_ARMOR) {
    for (const mod of [-1,0,2]) {
      const parts = [`${armor.name} 11`, `DEX ${mod >= 0 ? "+" : ""}${mod}`];
      const before = structuredClone(parts);
      const line = armorClassLine(t,11+mod,parts);
      assert.equal(line.value,String(11+mod));
      assert.deepEqual(parts,before);
      if (locale==="ru") noEnglish(line.reason);
      if (locale==="en") assert.equal(line.reason,`From what is worn: ${parts.join(" + ")}.`);
      cases++;
    }
  }
  const line = armorClassLine(t,13,["Leather 11","DEX +2"]);
  if(locale==="ru") { assert.match(line.reason,/Кожан/); assert.match(line.reason,/ЛОВ \+2/); }
  const built = builder.build({ class:"bard",race:"human",background:"criminal",equipment:[{name:"Leather",qty:1,equipped:true}] });
  const builtBefore = JSON.stringify(built);
  const rows = buildMathSections({t,derived:built.derived,scores:built.state.scores,klass:builder.classes.find(k=>k.id==="bard"),atTable:false});
  const ac = rows.flatMap(s=>s.rows).find(r=>r.id==="ac");
  assert.equal(Number(ac.value),built.derived.acInfo?.ac??built.derived.ac);
  if(locale==="ru") for(const row of rows.flatMap(s=>s.rows)) { noEnglish(row.label); noEnglish(row.value); noEnglish(row.working); }
  assert.equal(JSON.stringify(built),builtBefore);

  const purseInput = {purse:{gold:15,copper:68,spentCopper:321,problems:[],method:"kit"},keepsStoredGear:false,backgroundName:"Criminal",backgroundId:"criminal",backgroundPurse:15,classId:"bard",className:"Bard",table:{wealth:null}};
  for (const background of builder.backgrounds) {
    const input={...purseInput,backgroundName:background.name,backgroundId:background.id,backgroundSource:background.source,backgroundPurse:background.purse??0};
    const before=JSON.stringify(input);
    const view=purseViewFor(t,input);
    assert.ok(view.source.includes(contentName("backgrounds",{name:background.name,slug:background.id,source:background.source},locale)),view.source);
    assert.equal(view.gold,15); assert.equal(view.copper,68);
    if(locale==="ru") noEnglish(view.source);
    assert.equal(JSON.stringify(input),before);
    cases++;
  }
  const custom=purseViewFor(t,{...purseInput,backgroundName:"Criminal",backgroundId:"homebrew:criminal",backgroundSource:"homebrew"});
  assert.ok(custom.source.includes("Criminal"));
  const customClass=purseViewFor(t,{...purseInput,purse:{...purseInput.purse,method:"rolled"},className:"Bard",classId:"homebrew:bard",classSource:"homebrew"});
  assert.ok(customClass.source.includes("Bard"));
  for (const klass of builder.classes) {
    const view=purseViewFor(t,{...purseInput,purse:{...purseInput.purse,method:"rolled"},className:klass.name,classId:klass.id,classSource:klass.source});
    if(locale==="ru") noEnglish(view.source);
    cases++;
  }
  assert.equal(formatPrice(1568," ",locale),locale==="ru"?"15 зм 6 см 8 мм":locale==="fr"?"15 po 6 pa 8 pc":"15 gp 6 sp 8 cp");
  for(const id of ["wizard","warlock"]) for(const level of [1,5,11,17,20]) {
    const high=builder.build({class:id,race:"human",background:"criminal",level});
    const rows=buildMathSections({t,derived:high.derived,scores:high.state.scores,klass:builder.classes.find(k=>k.id===id),atTable:false});
    const slots=rows.flatMap(s=>s.rows).filter(row=>row.id.startsWith("slots-"));
    assert.ok(slots.length);
    if(locale==="ru") for(const row of slots) { noEnglish(row.label); noEnglish(row.value); }
    cases++;
  }

  for (const klass of builder.classes.filter(k=>k.casterType!=="none")) {
    const built=builder.build({class:klass,race:"human",background:"criminal"});
    const builtBefore=JSON.stringify(built);
    const round=fillRound({t,locale,fields:built.state,derived:built.derived,klass,race:builder.races.find(r=>r.id==="human"),background:builder.backgrounds.find(b=>b.id==="criminal"),only:["spells"],offered:{classes:builder.classes,races:builder.races,backgrounds:builder.backgrounds}});
    for(const pick of round.filled.filter(p=>p.target==="spells")) {
      assert.ok(pick.spells?.names.length || pick.spells?.prepared);
      const value=filledPickValue(pick,locale);
      if(locale==="ru") noEnglish(value);
      if(locale==="en") assert.equal(value,pick.value);
      cases++;
    }
    assert.equal(JSON.stringify(built),builtBefore);
  }
  const names=["Vicious Mockery","Minor Illusion","Healing Word","Faerie Fire","Dissonant Whispers","Sleep"];
  const pick={target:"spells",label:"Spells",value:names.join(", "),spells:{names}};
  const pickBefore=JSON.stringify(pick);
  const value=filledPickValue(pick,locale);
  if(locale==="ru") { noEnglish(value); assert.ok(value.split(", ").length===6); }
  assert.equal(JSON.stringify(pick),pickBefore);
  assert.ok(filledPickValue({...pick,spells:{names:["My spell, with commas"]}},locale).includes("My spell, with commas"));
  const prepared=filledPickValue({...pick,spells:{names:[],prepared:3,owner:{name:"Wizard",slug:"wizard"}}},locale);
  if(locale==="ru") noEnglish(prepared);
  assert.equal(filledPickValue({target:"name",label:"Name",value:"Sylvar Ashvale"},locale),"Sylvar Ashvale");

  const skinsBefore=JSON.stringify(SKINS);
  for(const genre of [null,"high_fantasy",...GENRES]) {
    const groups=skinChoices(genre,t);
    const all=groups.flatMap(g=>g.skins);
    assert.equal(all.length,SKINS.length);
    for(const skin of all) {
      const original=SKINS.find(s=>s.id===skin.id);
      assert.deepEqual(skin.bind,original.bind);
      assert.equal(skin.name,t(original.name,{context:"map.skin.name"}));
      if(locale==="ru") { noEnglish(skin.name); noEnglish(skin.note); }
      assert.deepEqual(resolveSkin(genre,"field",{id:skin.id,bind:{}}),original);
      cases++;
    }
  }
  assert.equal(JSON.stringify(SKINS),skinsBefore);
}
console.log(`builder feedback localization: ${cases} cases; ${builder.backgrounds.length} backgrounds, ${builder.classes.length} classes, ${KNOWN_TOOLS.length} tools, ${SKINS.length} map skins; ru/en/fr; no source mutations`);
