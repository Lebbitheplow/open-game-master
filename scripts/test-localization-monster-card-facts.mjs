import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
await import("../src/lib/i18n/ru-catalog.ts");
const { cardDiceText, cardRangeText, cardRollText, conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { deriveMonsterHand, monsterCalls } = await import("../src/lib/battlemap/monster-hand.ts");
const { previewRows } = await import("../src/lib/battlemap/hand-play.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
const { DAMAGE_TYPES } = await import("../src/lib/dm/damage-logic.ts");
assert.equal(DAMAGE_TYPES.length, 13, 'The untyped display marker never becomes a new mechanical damage type');
const t = (key, vars) => translate("ru", key, vars);
const types = { acid:"кислота",bludgeoning:"дробящий",cold:"холод",fire:"огонь",force:"силовое поле",lightning:"электричество",necrotic:"некротическая энергия",piercing:"колющий",poison:"яд",psychic:"психическая энергия",radiant:"излучение",slashing:"рубящий",thunder:"звук" };
const attack = type => ({name:"Captain_Willow's own attack",toHit:5,damage:"2d6+3",type,range:"5 ft / 20/60 ft",melee:true,swings:["Captain_Willow's own attack"]});
const enemy = type => ({id:"synthetic-enemy",name:"Искра Лесная",status:"alive",conditions:[],actions:{speed:"30 ft.",attacks:[attack(type)],abilities:[],refusal:null,acted:false,manual:[]}});
let cases=0;
for(const[type,russian]of Object.entries(types)){
  const card=deriveMonsterHand(t,enemy(type))[0],before=JSON.stringify(card),calls=monsterCalls(card,["synthetic-target"]);
  assert.equal(cardDiceText(card,"ru"),`2d6+3 ${russian}`);
  assert.equal(cardRangeText(card,"ru"),`${translate("ru","{feet} ft",{feet:5})} / ${translate("ru","{feet} ft",{feet:"20/60"})}`);
  assert.equal(cardRollText(card,"ru"),card.roll);
  const rows=previewRows(card,null,[],{},t,"ru");
  assert.equal(rows.find(row=>row.key===translate("ru","Damage",{context:"table.hand.preview.damage"})).value,`2d6+3 ${russian}`);
  for(const locale of ["en","fr","es","de","zh"]){assert.equal(cardDiceText(card,locale),card.dice);assert.equal(cardRangeText(card,locale),card.range);assert.equal(cardRollText(card,locale),card.roll);}
  assert.equal(card.name,"Captain_Willow's own attack");assert.equal(JSON.stringify(card),before);assert.deepEqual(monsterCalls(card,["synthetic-target"]),calls);cases++;
}
const mixed=deriveMonsterHand(t,enemy("piercing/poison"))[0];assert.equal(cardDiceText(mixed,"ru"),"2d6+3 колющий/яд");cases++;
const unspecified=deriveMonsterHand(t,enemy("untyped"))[0];assert.equal(cardDiceText(unspecified,"ru"),"2d6+3 тип не определён");assert.equal(unspecified.damageType,"untyped");cases++;
for(const custom of ["starfire","fire/Captain_Willow's type"]){const card=deriveMonsterHand(t,enemy(custom))[0];assert.equal(cardDiceText(card,"ru"),card.dice);cases++;}
const base=deriveMonsterHand(t,enemy("fire"))[0];
for(const dice of ["My own fire description","2d6+3 fire changed by the author","2d6 cold"]){const card={...base,dice};assert.equal(cardDiceText(card,"ru"),dice);cases++;}
for(const range of ["My own 60 ft road","touch","5 ft then teleport",""]){const card={...base,range};assert.equal(cardRangeText(card,"ru"),range);cases++;}
const pc={...base,intent:{card:"attack",weapon:"My own weapon"}};assert.equal(cardDiceText(pc,"ru"),pc.dice);assert.equal(cardRangeText(pc,"ru"),pc.range);cases++;
for(const[ability,abbr]of Object.entries({STR:"СИЛ",DEX:"ЛОВ",CON:"ТЕЛ",INT:"ИНТ",WIS:"МДР",CHA:"ХАР"})){
  const vars={ability,dc:17,context:"table.hand.monster.saveRoll"},card={...base,save:{ability,dc:17},roll:t("{ability} save DC {dc}",vars)};
  assert.equal(cardRollText(card,"ru"),t("{ability} save DC {dc}",{...vars,ability:abbr}));
  assert.equal(card.save.ability,ability);assert.equal(card.save.dc,17);
  const saveRow=previewRows(card,null,[],{},t,'ru').find(row=>row.tone==='save');assert.ok(saveRow);assert.equal(saveRow.key,'Спасбросок');
  assert.equal(t('Save'),'Сохранить','A saving throw caption cannot change the Save command');
  assert.equal(cardRollText({...card,roll:"My own DEX note"},"ru"),"My own DEX note");
  for(const locale of ["en","fr","es","de","zh"])assert.equal(cardRollText(card,locale),card.roll);cases++;
}
const condition={...base,damage:null,dice:"frightened",condition:"frightened"};
assert.equal(cardDiceText(condition,"ru"),"Испуганный");assert.equal(condition.condition,"frightened");cases++;
assert.equal(conditionWord('cursed (mummy rot)',t,'ru'),'Проклятие: гниль мумии');
assert.equal(conditionWord('grappled, restrained',t,'ru'),'Схваченный, Опутанный');
for(const raw of ['Fireball','grappled, Captain_Willow','cursed (Captain_Willow)','cursed (mummy rot) My note'])assert.equal(conditionWord(raw,t,'ru'),raw);
for(const locale of ['en','fr','es','de','zh']){
  assert.equal(conditionWord('cursed (mummy rot)',undefined,locale),'cursed (mummy rot)');
  assert.equal(conditionWord('grappled, restrained',undefined,locale),'grappled, restrained');
}
cases+=6;
console.log(`Monster card facts:${cases}cases;13damage types,compound types,6save abbreviations,generated ranges,preview values and condition cells;unknown/authored text,five foreign locales,canonical commands and numeric fields unchanged.`);
