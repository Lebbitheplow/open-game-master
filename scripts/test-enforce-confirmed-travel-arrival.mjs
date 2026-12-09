import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call } from "./lib/enforce-campaign.mjs";
import { fakeModel,reply,call as tool,settleQueue } from "./lib/enforce-narrator.mjs";
const {listRecentMessages} = await import("../src/lib/db/messages.ts");
const {getCurrentLocation} = await import("../src/lib/db/locations.ts");
// The notice is the table's line in its own language (tableT).
await import("../src/lib/i18n/de-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");

const from = "Innenhof des alten Zollhauses", to = "Hafen von Graufurt";
const travel = "Wir gehen zum Hafen von Graufurt und treffen Ida am Anleger. Ich transportiere keinen Gegenstand und gebe nichts ab.";
const returned = "Ich verlasse mit Mira und Odo das alte Zollhaus und gehe zurück zum Hafen von Graufurt. Ich folge dazu dem bekannten Rückweg.";
const fictionalArrival = "Ihr erreicht den Hafen von Graufurt. Der Nebel hat sich leicht gelichtet, aber die Luft ist noch immer von einer unheimlichen Kälte erfüllt. Die Fährfrau Ida steht am Ufer, wartend.";
const anaphoric = "Die drei verlassen das alte Zollhaus und folgen dem Pfad zurück zum Hafen von Graufurt. Der Weg ist bekannt, und ihr kommt sicher an.";

async function scene(input, prose, options = {}) {
 const model=await fakeModel();
 const w=await openWorld({gameSettings:{tableLanguage:options.language??"german",ttsEnabled:false,dmMode:"ai"}});
 try{
  const hero=w.addHero({name:"Heda",level:1});
  assert.ok((await w.invoke("move_party",{name:options.from??from,visionClear:false,layoutDescription:"Bleibt zunächst hier."})).ok);
  w.say("dm", "Mira und Odo stehen wachsam neben euch.");
  model.pointAt(w);
  model.script([reply({text:prose,calls:options.move?[tool("move_party",{name:options.moveTo??to,visionClear:false,layoutDescription:"Der Anleger."})]:[]}),reply({text:prose})]);
  w.signIn(w.owner);
  const a=await call(await w.route("campaigns/[campaignId]/actions"),"POST",{characterId:hero.id,kind:options.kind??"do",content:input},{campaignId:w.campaignId});
  assert.equal(a.status,202);
  await settleQueue(w.campaignId);
  return {saved:getCurrentLocation(w.campaignId)?.name,text:listRecentMessages(w.campaignId).findLast(m=>m.authorType==="dm")?.content};
 }finally{model.close();w.close();}
}

const said = await scene(travel, fictionalArrival);
assert.equal(said.saved,from);
assert.doesNotMatch(said.text,/Ihr erreicht|Ida steht am Ufer/);
assert.match(said.text,/nicht auf der Karte bestätigt/);
const previous = await scene(returned,anaphoric);
assert.equal(previous.saved,from);
assert.doesNotMatch(previous.text,/kommt sicher an/);
assert.match(previous.text,/folgen dem Pfad/);
const confirmed=await scene(travel,fictionalArrival,{move:true});
assert.equal(confirmed.saved,to);
assert.match(confirmed.text,/Ihr erreicht den Hafen von Graufurt/);
const setback="Der Pfad zum Hafen von Graufurt ist überschwemmt. Ihr erreicht den Hafen von Graufurt noch nicht.";
const blocked=await scene(travel,setback);
assert.equal(blocked.saved,from);
assert.match(blocked.text,/ist überschwemmt/);
assert.match(blocked.text,/noch nicht/);
const quote='Ida ruft: „Wenn ihr den Hafen von Graufurt erreicht, wartet am Anleger.“';
assert.match((await scene(travel,quote)).text,/Wenn ihr/);
const declined="Wir gehen noch nicht zum Hafen von Graufurt. Wir warten am Zollhaus.";
const decline=await scene(declined,"Ihr wartet im vertrauten Innenhof des Zollhauses.");
assert.equal(decline.saved,from);
assert.match(decline.text,/wartet/);
const en=await scene("We walk to the Harbor of Grayford.","You reach the Harbor of Grayford.",{language:"english"});
assert.match(en.text,/not been confirmed on the map/);
assert.equal(en.saved,from);
// A move this turn made is the map agreeing, under whatever name the
// narrator gave the place: the name the player typed is not the map's.
const renamed=await scene(travel,fictionalArrival,{move:true,moveTo:"Graufurts Hafen"});
assert.equal(renamed.saved,"Graufurts Hafen");
assert.match(renamed.text,/Ihr erreicht den Hafen von Graufurt/);
// French and Spanish tables: the same false arrival, cut with the notice in
// the table's language; a quoted or negated arrival stays.
const fr=await scene("Nous allons au port de Graufurt.","Vous atteignez le port de Graufurt. Ida attend sur le quai.",{language:"french",from:"Cour de l'ancienne douane"});
assert.equal(fr.saved,"Cour de l'ancienne douane");
assert.doesNotMatch(fr.text,/Vous atteignez|Ida attend/);
assert.match(fr.text,/pas encore été confirmé sur la carte/);
const frNot=await scene("Nous allons au port de Graufurt.","Le chemin est inondé. Vous n'atteignez pas encore le port de Graufurt.",{language:"french",from:"Cour de l'ancienne douane"});
assert.match(frNot.text,/pas encore le port/);
const es=await scene("Vamos al puerto de Graufurt.","Llegáis al puerto de Graufurt. Ida espera en el muelle.",{language:"spanish",from:"Patio de la vieja aduana"});
assert.equal(es.saved,"Patio de la vieja aduana");
assert.doesNotMatch(es.text,/Llegáis|Ida espera/);
assert.match(es.text,/aún no se ha confirmado en el mapa/);
const esQuote=await scene("Vamos al puerto de Graufurt.",'Ida grita: «Si llegáis al puerto de Graufurt, esperad en el muelle.»',{language:"spanish",from:"Patio de la vieja aduana"});
assert.match(esQuote.text,/Si llegáis/);
// Issue 1315: the way there between the verb and the place ("gemeinsam über
// die Holzbrücke") named no place, so the arrival went uncaught; a "nicht"
// among those words still declines the walk.
const bridge=await scene("Wir gehen gemeinsam über die Holzbrücke zur Weide und bleiben dort stehen.","Ihr überquert gemeinsam die Holzbrücke. Ihr erreicht die Weide und seht die blaue Bank.",{from:"Der Wegweiser"});
assert.equal(bridge.saved,"Der Wegweiser");
assert.match(bridge.text,/überquert gemeinsam die Holzbrücke/);
assert.doesNotMatch(bridge.text,/blaue Bank/);
assert.match(bridge.text,/nicht auf der Karte bestätigt/);
const bridgeNot=await scene("Wir gehen heute noch nicht über die Holzbrücke zur Weide.","Ihr erreicht die Weide nicht, Mira hält euch zurück.",{from:"Der Wegweiser"});
assert.match(bridgeNot.text,/Mira hält euch zurück/);
const enBridge=await scene("We cross the wooden bridge together to the pasture.","You cross the brook. You reach the pasture and the blue bench.",{language:"english",from:"The Signpost"});
assert.match(enBridge.text,/not been confirmed on the map/);
assert.doesNotMatch(enBridge.text,/blue bench/);
console.log("15 travel route scenarios passed.");
