import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call } from "./lib/enforce-campaign.mjs";
import { fakeModel,reply,settleQueue,call as tool } from "./lib/enforce-narrator.mjs";
const {listRecentMessages}=await import("../src/lib/db/messages.ts");
const {listOpenItemProposals}=await import("../src/lib/db/item-proposals.ts");
// The waiting line is the table's, from the catalog (tableT).
await import("../src/lib/i18n/de-catalog.ts");
const model=await fakeModel();
const w=await openWorld({gameSettings:{tableLanguage:"german",ttsEnabled:false,inventoryApprovals:true}});
try{
 const hero=w.addHero({name:"Heda",level:1,equipment:[{name:"Dart",qty:1}]});
 w.say("dm","Heda hat am Anleger noch einen Wurfpfeil bei sich.");
 model.pointAt(w);
 const item="Dart";
 const quote="Heda übergibt den Wurfpfeil an Ida.";
 const other="Ida wartet am Anleger.";
 const prose=quote+" "+other;
 const claim={kind:"item",who:hero.id,change:"gives",item,qty:1,quote};
 model.items([[claim],[claim]]);
 // The words are read once for the look-only gate (player-word.ts lookedOnly).
 model.words([{acts:true,holds:false,looks:false}]);
 model.script([reply({calls:[tool("remove_item",{characterId:hero.id,item,qty:1,reason:"Ida erhält den Wurfpfeil"})]}),reply({text:prose})]);
 w.signIn(w.owner);
 const r=await call(await w.route("campaigns/[campaignId]/actions"),"POST",{kind:"do",characterId:hero.id,content:"Ich gehe zu Ida an den Anleger. Den Wurfpfeil habe ich bei mir."},{campaignId:w.campaignId});
 assert.equal(r.status,202);
 await settleQueue(w.campaignId);
 const out=listRecentMessages(w.campaignId).findLast(m=>m.authorType==="dm");
 assert.ok(w.sheet(hero.id).equipment.some(i=>i.name===item));
 const open=listOpenItemProposals(w.campaignId);
 assert.equal(open.length,1);
 assert.ok(out?.content.includes(other),out?.content);
 assert.ok(!out?.content.includes(quote),out?.content);
 assert.match(out?.content??"",/wartet noch auf deine Bestätigung/);
 const resolved=await call(await w.route("campaigns/[campaignId]/item-proposals/[proposalId]"),"POST",{action:"approve"},{campaignId:w.campaignId,proposalId:open[0].id});
 assert.equal(resolved.status,200,JSON.stringify(resolved.json));
 assert.ok(!w.sheet(hero.id).equipment.some(i=>i.name===item));
 console.log("Offering to remove a named item never describes it as already handed over.");
}finally{model.close();w.close();}
