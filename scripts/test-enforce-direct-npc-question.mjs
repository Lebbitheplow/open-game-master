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
const { partyDialogueAnswers } = await import("../src/lib/dm/direct-npc-question.ts");
assert.deepEqual(partyDialogueAnswers(JSON.stringify("Ich würde mit der Wache sprechen."), 1), ["Ich würde mit der Wache sprechen."]);
assert.deepEqual(partyDialogueAnswers(JSON.stringify("Kein Sprecher festgelegt."), 2), []);
assert.deepEqual(partyDialogueAnswers(JSON.stringify(['"Ich würde sie liegen lassen."', '„Wir könnten später wiederkommen.“']), 2), ['Ich würde sie liegen lassen.', 'Wir könnten später wiederkommen.']);
assert.deepEqual(partyDialogueAnswers(JSON.stringify(['"Er sagt: "Ich gehe.""']), 2), [null]);
const germanQuestions = directQuestionTextRules("german");
assert.equal(germanQuestions.isInformationQuestion("ist das Buch magisch?"), true);
assert.equal(germanQuestions.isInformationQuestion("isté das Buch magisch?"), false);
assert.equal(directQuestionTextRules("constructor"), null);
// French opens a favour like a question ("est-ce que tu peux ...?"), and
// French and Spanish tables ask for advice in their own words.
const frenchQuestions = directQuestionTextRules("french");
const spanishQuestions = directQuestionTextRules("spanish");
assert.equal(frenchQuestions.requestsAction("Maren, est-ce que tu peux soigner Arin ?"), true);
assert.equal(frenchQuestions.requestsAction("Maren, est-ce que la porte est fermée ?"), false);
assert.equal(frenchQuestions.isPartyOpinion("Qu'en pensez-vous, on laisse les objets ?"), true);
assert.equal(frenchQuestions.isNamedAdvice("devrions-nous d'abord demander à Elsa ?"), true);
assert.equal(spanishQuestions.isPartyOpinion("¿Qué opináis, dejamos las cosas?"), true);
assert.equal(spanishQuestions.isNamedAdvice("¿deberíamos preguntar a Elsa primero?"), true);

const model = await fakeModel();
const bad = "Arin greift nach dem Buch. Maren sagt: „Ich spürte Magie nur am Buch.“";
async function exercise({input, language="german", rolls=0, prefix, kind="say", name="Maren", allowLook=false, advice=false}) {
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
      reply({text:advice ? JSON.stringify(['"Ich spürte Magie nur am Buch."']) : bad.replace("Maren",name),calls:[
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
      // A local narrator may be shown the turn's list, so it keeps the prompt
      // it has read; it is told to call nothing, and the roll above went unmade.
      assert.ok(!model.requests.some(r=>r.tools?.length && r.tool_choice!=="none"));
    }
  } finally { stop(); world.close(); }
}

// A bare group opinion in Say is not a request for the GM to replay the
// scene. Seed the model with the kind of narration the normal path produced,
// and answer only the new, tool-free advice request as two companions.
async function groupOpinion(input, language, { malformed = false } = {}) {
  const world = await openWorld({ gameSettings: { tableLanguage: language, ttsEnabled: false } });
  try {
    const hero = world.addHero({ name: "Arin", level: 1 });
    const party = [];
    for (const name of ["Mira", "Ivo"]) {
      const result = await world.invoke("add_companion", { name, class: "fighter", race: "human", level: 1, kind: "party", gender: "Female", personality: name === "Mira" ? "Vorsichtig und nüchtern." : "Neugierig und pragmatisch." });
      assert.ok(result.ok, result.error);
      party.push(listSheets(world.campaignId).find((sheet) => sheet.name === name));
    }
    const recap = "Die Gruppe ist längst oben. Arin kletterte als Letzter.";
    world.say("dm", recap);
    model.pointAt(world);
    model.words([]);
    const ordinary = "Ihr steht wieder vor dem Tisch. Was tust du, Arin?";
    const advice = malformed ? ordinary : JSON.stringify(["Ich würde das erst mal liegen lassen.", "Aus Abstand nachsehen wäre eine Möglichkeit."]);
    model.script([reply({ text: advice, calls: [
      toolCall("request_roll", { characterId: hero.id, kind: "skill_check", skill: "arcana", dc: 10, reason: "identify magic" }),
    ] })]);
    world.signIn(world.owner);
    const response = await call(await world.route("campaigns/[campaignId]/actions"), "POST", { content: input, characterId: hero.id, kind: "say" }, { campaignId: world.campaignId });
    assert.equal(response.status, 202);
    await settleQueue(world.campaignId);
    const turn = getDmTurn(getLatestDmTurnId(world.campaignId));
    assert.equal(turn.status, "done");
    assert.equal(turn.rollIds.length, 0, "Group advice must not roll even if the model emits a tool call");
    const dm = listRecentMessages(world.campaignId).findLast((m) => m.authorType === "dm" && m.dmTurnId === turn.id);
    assert.ok(dm);
    assert.deepEqual(dm.speech.map((line) => line.speaker.id).sort(), (malformed ? [party[0].id] : party.map((sheet) => sheet.id)).sort());
    assert.ok(!dm.content.includes("Was tust du") && !dm.content.includes(recap), dm.content);
    assert.equal(model.requests.length, 1, "Use a single companion call, not the GM tools loop");
    assert.ok(!model.requests[0].tools?.length);
    const qwenPrompt=JSON.stringify(model.requests[0].messages);
    assert.ok(qwenPrompt.includes("Vorsichtig und nüchtern"));
    assert.ok(qwenPrompt.includes("Neugierig und pragmatisch"));
    assert.ok(!JSON.stringify(model.requests[0].messages).includes(recap), "Do not give the opinion call stale scene narration to repeat");
    if (malformed) assert.match(dm.content, /nicht sicher sagen/);
    else assert.match(dm.content, /Aus Abstand nachsehen/);
  } finally { world.close(); }
}

// A question to an NPC keeps the GM's own turn and its tools (a shop to open
// for "what do you sell?", a quest to set), and so does a French request to
// a companion, which opens like a question.
async function keepsTurn(input, { language = "english", npc = false } = {}) {
  const world = await openWorld({ gameSettings: { tableLanguage: language, ttsEnabled: false } });
  try {
    const hero = world.addHero({ name: "Arin", level: 1 });
    const result = npc
      ? await world.invoke("set_npc", { name: "Hilda", gender: "Female", description: "A trader at the market." })
      : await world.invoke("add_companion", { name: "Maren", class: "cleric", race: "human", level: 1, kind: "party", gender: "Female", personality: "Careful." });
    assert.ok(result.ok, result.error);
    world.say("dm", "The market is busy.");
    model.pointAt(world);
    model.words([]);
    const narration = "A bell rings across the square.";
    model.script([reply({ text: narration })]);
    world.signIn(world.owner);
    const response = await call(await world.route("campaigns/[campaignId]/actions"), "POST", { content: input, characterId: hero.id, kind: "say" }, { campaignId: world.campaignId });
    assert.equal(response.status, 202);
    await settleQueue(world.campaignId);
    const turn = getDmTurn(getLatestDmTurnId(world.campaignId));
    assert.equal(turn.status, "done");
    assert.ok(model.requests[0]?.tools?.length, `the GM's own turn, with its tools: ${input}`);
    const dm = listRecentMessages(world.campaignId).findLast((m) => m.authorType === "dm" && m.dmTurnId === turn.id);
    assert.ok(dm?.content.includes(narration), dm?.content);
  } finally { world.close(); }
}

try {
  await keepsTurn("Hilda, what do you have for sale?", { npc: true });
  await keepsTurn("Maren, est-ce que tu peux soigner Arin ?", { language: "french" });
  console.log("An NPC question and a French request keep the GM's turn and tools");
  await groupOpinion("Qu'en pensez-vous, on laisse les objets ou on les prend ?", "french");
  await groupOpinion("¿Qué opináis, dejamos las cosas o las cogemos?", "spanish");
  await exercise({input:"Maren, devrions-nous d'abord demander à Elsa ?",language:"french",advice:true});
  await exercise({input:"Maren, ¿deberíamos preguntar a Elsa primero?",language:"spanish",advice:true});
  console.log("French and Spanish advice asks for speech, not an action");
  await groupOpinion('"was meint ihr sollen wir die gegenstände liegenlassen oder was für möglichkeiten haben wir"', "german");
  await groupOpinion("What do you all think: leave the things or take them?", "english");
  await groupOpinion("Was denkt ihr?", "german", { malformed: true });
  await groupOpinion("Was meint ihr, Mira und Odo? Wie können wir dem Wachmann zeigen, dass Ida uns geschickt hat, ohne gleich etwas zu versprechen?", "german");
  await groupOpinion("What do you all think? How can we reassure the guard without making a promise?", "english");
  await groupOpinion("was haltet ihr davon erst an der tür zu lauschen", "german");
  console.log("Collective advice is attributed, roll-free, and never replays the scene");
  await exercise({input:"maren ist nur ein gegenstand oder alle verzaubert?"});
  console.log("The reported punctuation-free question creates no Arcana roll, save, or PC narration");
  await exercise({input:"„Arin hat das Buch nicht berührt. Maren, bei welchen Gegenständen hast du Magie gespürt?“",prefix:false});
  console.log("A spoken correction plus a question still goes to dialogue");
  await exercise({input:"Ivo which objects are enchanted?",name:"Ivo",language:"english"});
  console.log("English with a different companion is gated too");
  await exercise({input:"Maren, sollen wir erst Elsa fragen oder gleich zum Ufer gehen?",advice:true});
  await exercise({input:"maren was hältst du davon erst elsa zu fragen",advice:true});
  await exercise({input:"Ivo, should we ask Elsa first or go to the bank?",name:"Ivo",language:"english",advice:true});
  await exercise({input:"Maren, sollen wir bitte das Buch untersuchen?",rolls:1,allowLook:true});
  console.log("Named German and English advice asks for speech, not an action");

  await exercise({input:"Ich untersuche das Buch auf Magie.",kind:"do",rolls:1,allowLook:true});
  await exercise({input:"Maren, bitte untersuch das Buch?",rolls:1,allowLook:true});
  await exercise({input:"„Ich fasse das Buch an. Maren, ist es magisch?“",prefix:true,rolls:1,allowLook:true});
  await exercise({input:"„Ich fasse das Buch an. Was meint ihr?“",prefix:true,rolls:1,allowLook:true});
  await exercise({input:"Was meint ihr, bitte untersucht das Buch?",rolls:1,allowLook:true});
  console.log("Real investigations, explicit requests and mixed questions with a deed keep their normal rolls");
} finally { model.close(); }
