import assert from "node:assert/strict";
import { openWorld, seedDice } from "./lib/enforce-world.mjs";
import { fakeModel, reply, call as toolCall, settleQueue } from "./lib/enforce-narrator.mjs";
import { call } from "./lib/enforce-campaign.mjs";

const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { getLatestDmTurnId, getDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { subscribe } = await import("../src/lib/events.ts");
const { directQuestionTextRules } = await import("../src/lib/language/text-logic.ts");
const germanQuestions = directQuestionTextRules("german");
assert.equal(germanQuestions.isInformationQuestion("ist das Buch magisch?"), true);
assert.equal(germanQuestions.isInformationQuestion("isté das Buch magisch?"), false);
assert.equal(directQuestionTextRules("constructor"), null);

const model = await fakeModel();
const bad = "Arin greift nach dem Buch. Maren sagt: „Ich spürte Magie nur am Buch.“";
async function exercise({input, language="german", rolls=0, prefix, kind="say", name="Maren", allowLook=false}) {
  const world = await openWorld({gameSettings:{tableLanguage:language,ttsEnabled:false}});
  const chunks = [];
  const stop = subscribe(world.campaignId,(chunk)=>chunks.push(chunk));
  try {
    const hero = world.addHero({name:"Arin",level:1});
    const result = await world.invoke("add_companion",{name,class:"fighter",race:"human",level:1,kind:"party",gender:"Female",personality:"Vorsichtig."});
    assert.ok(result.ok,result.error);
    const companion=listSheets(world.campaignId).find(s=>s.name===name);
    assert.ok(companion);
    world.say("dm", "Auf dem Tisch liegen ein Buch und ein Schild.");
    seedDice(17);
    model.pointAt(world);
    if (prefix !== undefined) model.words([{acts:prefix,holds:false}]);
    else model.words([]);
    model.script([
      reply({text:bad.replace("Maren",name),calls:[
        toolCall("request_roll",{characterId:hero.id,kind:"skill_check",skill:"arcana",dc:10,reason:"identify magic"}),
        ...(allowLook?[]:[toolCall("request_roll",{characterId:companion.id,kind:"saving_throw",ability:"wis",dc:12,reason:"the book"})]),
      ]}),
      reply({text:"Die Untersuchung ist abgeschlossen."}),
    ]);
    world.signIn(world.owner);
    const response=await call(await world.route("campaigns/[campaignId]/actions"),"POST",{content:input,characterId:hero.id,kind},{campaignId:world.campaignId});
    assert.equal(response.status,202);
    await settleQueue(world.campaignId);
    const turn=getDmTurn(getLatestDmTurnId(world.campaignId));
    assert.equal(turn.status,"done");
    assert.equal(listRecentRolls(world.campaignId).length,rolls,"A speech question must not start either roll");
    assert.equal(turn.rollIds.length,rolls);
    const dm=listRecentMessages(world.campaignId).findLast(m=>m.authorType==="dm" && m.dmTurnId===turn.id);
    assert.ok(dm);
    if(!allowLook) {
      assert.ok(dm.speech.some(s=>s.speaker.id===companion.id), "only the addressed companion speaks");
      assert.ok(dm.content.includes("Ich spürte Magie nur am Buch."),dm.content);
    }
    if(!allowLook) {
      assert.ok(!dm.content.includes("greift nach") && !chunks.some(c=>c.includes("greift nach")), "unasked PC narration never appears, even in a streamed draft");
      assert.ok(!model.requests.some(r=>r.tools?.length));
    }
  } finally { stop(); world.close(); }
}

try {
  await exercise({input:"maren ist nur ein gegenstand oder alle verzaubert?"});
  console.log("The reported punctuation-free question creates no Arcana roll, save, or PC narration");
  await exercise({input:"„Arin hat das Buch nicht berührt. Maren, bei welchen Gegenständen hast du Magie gespürt?“",prefix:false});
  console.log("A spoken correction plus a question still goes to dialogue");
  await exercise({input:"Ivo which objects are enchanted?",name:"Ivo",language:"english"});
  console.log("English with a different companion is gated too");
  await exercise({input:"Ich untersuche das Buch auf Magie.",kind:"do",rolls:1,allowLook:true});
  await exercise({input:"Maren, bitte untersuch das Buch?",rolls:1,allowLook:true});
  await exercise({input:"„Ich fasse das Buch an. Maren, ist es magisch?“",prefix:true,rolls:1,allowLook:true});
  console.log("Real investigations, explicit requests and mixed questions with a deed keep their normal rolls");
} finally { model.close(); }
