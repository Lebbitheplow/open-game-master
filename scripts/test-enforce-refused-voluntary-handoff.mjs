import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call } from "./lib/enforce-campaign.mjs";
import { fakeModel,reply,settleQueue,call as tool } from "./lib/enforce-narrator.mjs";
const {getDmTurn,getLatestDmTurnId}=await import("../src/lib/db/dm-turns.ts");
const {listOpenItemProposals}=await import("../src/lib/db/item-proposals.ts");
const {refusesVoluntaryItemHandoff,soundsLikeCombatResult,mostlyEnglishNarration}=await import("../src/lib/language/text-logic.ts");

// The readers behind it, at every table language that has them: a refusal
// in the player's own words, a narrated hit the reader gets a second look
// at, and English prose at a table that does not play in English.
assert.equal(refusesVoluntaryItemHandoff("Je ne donne rien.", "Heda remet la fléchette à Ida", "french"), true);
assert.equal(refusesVoluntaryItemHandoff("Je ne lui remets pas la fléchette.", "Heda remet la fléchette à Ida", "french"), true);
assert.equal(refusesVoluntaryItemHandoff("Je donne la fléchette à Ida.", "Heda remet la fléchette à Ida", "french"), false);
assert.equal(refusesVoluntaryItemHandoff("No entrego nada.", "Heda entrega el dardo a Ida", "spanish"), true);
assert.equal(refusesVoluntaryItemHandoff("Le doy el dardo a Ida.", "Heda entrega el dardo a Ida", "spanish"), false);
assert.equal(soundsLikeCombatResult("L'épée d'Alden touche le gobelin.", "french"), true);
assert.equal(soundsLikeCombatResult("La espada de Alden golpea al goblin.", "spanish"), true);
assert.equal(soundsLikeCombatResult("Alden lève son épée.", "french"), false);
const english = "A cold shadow peels away from Vesper and settles on the cleric. A black mark blooms on his tunic, and for a minute nothing he does will escape it. The candles gutter in the cold chapel as the cleric stares at the mark with growing dread and the warlock smiles at him.";
assert.equal(mostlyEnglishNarration(english, "french"), true);
assert.equal(mostlyEnglishNarration(english, "spanish"), true);
assert.equal(mostlyEnglishNarration(english, "english"), false);
assert.equal(mostlyEnglishNarration("Une ombre froide se détache de Vesper et se pose sur le clerc. Une marque noire fleurit sur sa tunique, et pendant une minute rien de ce qu'il fait ne lui échappera dans la chapelle froide avec les bougies.", "french"), false);

const model=await fakeModel();
async function refused(language, words, reason, quote, other) {
 const w=await openWorld({gameSettings:{tableLanguage:language,ttsEnabled:false,inventoryApprovals:true}});
 try{
  const hero=w.addHero({name:"Heda",level:1,equipment:[{name:"Dart",qty:1}]});
  w.say("dm","Heda hat am Anleger noch einen Wurfpfeil bei sich.");
  model.pointAt(w);
  const item="Dart";
  const prose=quote+" "+other;
  const claim={kind:"item",who:hero.id,change:"gives",item,qty:1,quote};
  model.items([[claim],[claim]]);
  model.script([reply({calls:[tool("remove_item",{characterId:hero.id,item,qty:1,reason})]}),reply({text:prose})]);
  w.signIn(w.owner);
  const r=await call(await w.route("campaigns/[campaignId]/actions"),"POST",{kind:"do",characterId:hero.id,content:words},{campaignId:w.campaignId});
  assert.equal(r.status,202);
  await settleQueue(w.campaignId);
  assert.ok(w.sheet(hero.id).equipment.some(i=>i.name===item));
  const turn=getDmTurn(getLatestDmTurnId(w.campaignId));
  assert.ok(turn.conversation.some(m=>m.role==="tool"&&String(m.content).includes("explicitly declined")), `${language}: the rule must explicitly refuse the offer rather than fail for another reason`);
  const open=listOpenItemProposals(w.campaignId);
  assert.equal(open.length,0,`${language}: an explicit refusal must not generate a voluntary handoff offer`);
  assert.ok(w.sheet(hero.id).equipment.some(i=>i.name===item));
 }finally{w.close();}
}
try{
 await refused("german","Ich gehe zu Ida an den Anleger. Den Wurfpfeil habe ich bei mir. Ich gebe nichts ab.","Heda übergibt den Wurfpfeil an Ida","Heda hält den Wurfpfeil fest.","Ida wartet am Anleger.");
 await refused("french","Je vais voir Ida au ponton. J'ai la fléchette sur moi. Je ne donne rien.","Heda remet la fléchette à Ida","Heda garde la fléchette en main.","Ida attend au ponton.");
 await refused("spanish","Voy a ver a Ida al muelle. Llevo el dardo conmigo. No entrego nada.","Heda entrega el dardo a Ida","Heda aprieta el dardo en la mano.","Ida espera en el muelle.");
 console.log("Explicit refusal leaves the item in the sheet and creates no transfer offer, at German, French and Spanish tables.");
}finally{model.close();}
