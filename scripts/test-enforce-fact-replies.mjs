import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { call } from "./lib/enforce-campaign.mjs";

const { insertFact, retireFacts } = await import("../src/lib/db/facts.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getLatestDmTurnId, getDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { subscribe } = await import("../src/lib/events.ts");
const model = await fakeModel();
const secret = "Nur der Spielleitung bekannt: MOORCHIFFRE.";
const stale = "Die Brücke versank gestern im Nebel, ihr Zustand war unbekannt.";
const current = "Die Brücke steht noch; zwei Bretter sind gebrochen.";
const wrong = "„Ich war schon lange nicht mehr dort. Die Brücke ist eingestürzt“, sagt Ivo.";
const organic = "Ivo nickt. „Sie steht noch. Zwei Bretter sind gebrochen.“";
const creative = "Ein Windstoß lässt die Laternen am Ufer schwanken.";
const uncertainty = "Das lässt sich mit dem, was bisher bekannt ist, nicht sicher beantworten.";

async function play({ companion=false, name=companion?"Ivo":"Lina", subject=companion?"Brücke":"Glocke",
  question, draft, verdict, expect, reviews=1, setup=true, kind="say", addHuman=false, retireDuringReview=false, narrationGuard=true }) {
  const world = await openWorld({gameSettings:{tableLanguage:"german",ttsEnabled:false,narrationGuard}});
  const chunks = [];
  const unsubscribe = subscribe(world.campaignId, (chunk)=>chunks.push(chunk));
  try {
    const hero = world.addHero({name:"Arin",level:1});
    if (addHuman) world.addHero({name,level:1});
    const result = await world.invoke(companion?"add_companion":"set_npc", companion?
      {name,class:"fighter",race:"human",level:1,kind:"party",gender:"Male",personality:"Vorsichtig."}:
      {name,gender:"Female",description:"Eine wachsame Dorfbewohnerin."});
    assert.ok(result.ok,result.error);
    world.say("dm","Ihr sprecht am Ufer miteinander.");
    let active;
    if(setup) {
      const add = (fact, knownBy="party") => insertFact({campaignId:world.campaignId,subject,fact,knownBy,category:"world",source:"chapter"});
      const prior = add(stale);
      assert.equal(retireFacts(world.campaignId,[prior.id]),1);
      active = add(current);
      add(secret,"dm");
      add("PRIVATE FACKEL.",[hero.id]);
    }
    model.pointAt(world);
    model.script([reply({text:draft})]);
    model.factReview(retireDuringReview ? () => {
      assert.equal(retireFacts(world.campaignId,[active.id]),1);
      return verdict;
    } : verdict);
    world.signIn(world.owner);
    const response = await call(await world.route("campaigns/[campaignId]/actions"),"POST",{content:question,characterId:hero.id,kind},{campaignId:world.campaignId});
    assert.equal(response.status,202);
    await settleQueue(world.campaignId);
    const turn = getDmTurn(getLatestDmTurnId(world.campaignId));
    assert.equal(turn.status,"done");
    const posted = listRecentMessages(world.campaignId).findLast((m)=>m.authorType==="dm" && m.dmTurnId===turn.id);
    assert.equal(posted?.content,expect);
    assert.equal(model.factReviewRequests.length,reviews);
    if(reviews) {
      const request = model.factReviewRequests[0];
      const data = JSON.parse(request.messages.at(-1).content);
      assert.deepEqual(data.records,[{record:1,fact:current}]);
      assert.equal(data.speaker,name);
      assert.ok(!Object.hasOwn(data,"draft"));
      const full = JSON.stringify(request);
      assert.ok(!full.includes("MOORCHIFFRE") && !full.includes("PRIVATE FACKEL") && !full.includes(stale));
    }
    if(expect!==draft) assert.ok(!chunks.some((chunk)=>chunk.includes(draft) || chunk.includes("ist eingestürzt")));
    if(!reviews) assert.ok(chunks.some((chunk)=>chunk.includes("event: dm_delta")), "ordinary turns still stream");
  } finally { unsubscribe(); world.close(); }
}

try {
  await play({companion:true,question:"Ivo, ist die Brücke eingestürzt?",draft:wrong,verdict:'{"verdict":"record","record":1}',expect:current});
  console.log("companion: contradictory draft withheld; current fact published");
  await play({question:"Lina, hast du etwas über die Glocke gehört?",draft:"„Die Glocke wurde von einem Fremden gestohlen“, sagt Lina.",verdict:'{"verdict":"record","record":999}',expect:uncertainty});
  console.log("NPC: nonexistent fact reference cannot become a published claim");
  await play({companion:true,question:"Ivo, was weißt du über die Brücke?",draft:organic,verdict:'{"verdict":"record","record":1}',expect:current});
  console.log("a correct record is printed verbatim rather than as model prose");
  await play({question:"Lina, was weißt du über die Glocke?",draft:creative,verdict:'nonsense',expect:uncertainty});
  console.log("malformed check has a non-invented fallback");
  await play({companion:true,question:"Ivo, wie stark ist die Brücke beschädigt?",draft:wrong,verdict:'{"verdict":"record","record":1,"extra":"Die Balken sind morsch."}',expect:uncertainty});
  console.log("a reader cannot attach generated facts to a valid record");
  await play({companion:true,question:"Ivo, wer hat die Brücke gebaut?",draft:wrong,verdict:'{"verdict":"unknown"}',expect:uncertainty});
  console.log("a topically related fact is not necessarily an answer");
  await play({question:"Lina, was passiert, wenn wir die Glocke läuten?",draft:creative,verdict:'{"verdict":"outside"}',expect:creative});
  console.log("hypothetical question still permits creative narration");
  await play({question:"Wir gehen zum Ufer.",kind:"do",draft:creative,expect:creative,reviews:0});
  await play({question:"Lina, was weißt du über die Glocke?",setup:false,draft:creative,expect:creative,reviews:0});
  await play({question:"Lina, was weißt du über die Glocke?",addHuman:true,draft:creative,expect:creative,reviews:0});
  await play({question:"Lina, was weißt du über die Glocke?",narrationGuard:false,draft:creative,expect:creative,reviews:0});
  console.log("ordinary action, no matching evidence, ambiguous names and disabled narration guard skip review");
  await play({companion:true,question:"Ivo, ist die Brücke eingestürzt?",draft:wrong,verdict:'{"verdict":"record","record":1}',expect:uncertainty,retireDuringReview:true});
  console.log("facts retired during review do not become public answers");
} finally { model.close(); }
