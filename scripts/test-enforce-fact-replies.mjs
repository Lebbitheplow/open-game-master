// A question put to one NPC or companion about something the party has on
// record carries those records into the GM's prompt, beside the question
// (src/lib/dm/fact-question.ts, PR 1278). The scenes are Bjark1997's: a
// bridge reported lost in the fog yesterday and seen standing today, and a
// missing bell. The GM still answers in the NPC's voice, on the stream, with
// no extra model call; a storyteller's secret, one player's private fact and
// a retired record never reach the cue.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { call } from "./lib/enforce-campaign.mjs";

const { insertFact, retireFacts } = await import("../src/lib/db/facts.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getLatestDmTurnId, getDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { subscribe } = await import("../src/lib/events.ts");
const { matchFactQuestion, factQuestionCue } = await import("../src/lib/dm/fact-question.ts");
const model = await fakeModel();
const secret = "Nur der Spielleitung bekannt: MOORCHIFFRE.";
const stale = "Die Brücke versank gestern im Nebel, ihr Zustand war unbekannt.";
const current = "Die Brücke steht noch; zwei Bretter sind gebrochen.";
const draft = "Ivo nickt. „Sie steht noch. Zwei Bretter sind gebrochen.“";
const ninaDraft = "Lina zuckt mit den Schultern. „Der Glöckner hat sie versteckt, sagt man.“";

const CUE = "[On record]";
const promptOf = (request) => JSON.stringify(request.messages);

async function play({ companion = false, name = companion ? "Ivo" : "Lina", subject = companion ? "Brücke" : "Glocke",
  question, text = companion ? draft : ninaDraft, cue = true, setup = true, kind = "say", addHuman = false, narrationGuard = true }) {
  const world = await openWorld({ gameSettings: { tableLanguage: "german", ttsEnabled: false, narrationGuard } });
  const chunks = [];
  const unsubscribe = subscribe(world.campaignId, (chunk) => chunks.push(chunk));
  try {
    const hero = world.addHero({ name: "Arin", level: 1 });
    if (addHuman) world.addHero({ name, level: 1 });
    const result = await world.invoke(companion ? "add_companion" : "set_npc", companion
      ? { name, class: "fighter", race: "human", level: 1, kind: "party", gender: "Male", personality: "Vorsichtig." }
      : { name, gender: "Female", description: "Eine wachsame Dorfbewohnerin." });
    assert.ok(result.ok, result.error);
    world.say("dm", "Ihr sprecht am Ufer miteinander.");
    if (setup) {
      const add = (fact, knownBy = "party") => insertFact({ campaignId: world.campaignId, subject, fact, knownBy, category: "world", source: "chapter" });
      const prior = add(stale);
      assert.equal(retireFacts(world.campaignId, [prior.id]), 1);
      add(current);
      add(secret, "dm");
      add("PRIVATE FACKEL.", [hero.id]);
    }
    model.pointAt(world);
    model.script([reply({ text })]);
    const before = model.requests.length;
    world.signIn(world.owner);
    const response = await call(await world.route("campaigns/[campaignId]/actions"), "POST", { content: question, characterId: hero.id, kind }, { campaignId: world.campaignId });
    assert.equal(response.status, 202);
    await settleQueue(world.campaignId);
    const turn = getDmTurn(getLatestDmTurnId(world.campaignId));
    assert.equal(turn.status, "done");
    const sent = model.requests.slice(before);
    assert.ok(sent.length >= 1, "the GM was asked");
    const prompt = promptOf(sent[0]);
    if (cue) {
      assert.ok(prompt.includes(CUE), "the records ride with the question");
      assert.ok(prompt.includes(JSON.stringify(current).slice(1, -1)), "the record that stands is in the cue");
      // The cue is the last thing the GM reads before it answers.
      const last = sent[0].messages.findLast((m) => m.role === "user" && typeof m.content === "string" && m.content.includes(CUE));
      assert.ok(last, "the cue is a message of its own after the transcript");
      assert.ok(!last.content.includes("MOORCHIFFRE") && !last.content.includes("PRIVATE FACKEL") && !last.content.includes(stale));
    } else {
      assert.ok(!prompt.includes(CUE), "no cue where none applies");
    }
    // The GM's own words stand: nothing replaces them with a record.
    const posted = listRecentMessages(world.campaignId).findLast((m) => m.authorType === "dm" && m.dmTurnId === turn.id);
    assert.ok(posted?.content, "the GM's answer is posted");
    assert.notEqual(posted.content, current);
    return { chunks, sent };
  } finally { unsubscribe(); world.close(); }
}

try {
  // The pure reading first.
  const facts = [
    { id: "a", subject: "Brücke", fact: current, knownBy: "party", witnessedBy: [], status: "active", category: "world" },
    { id: "b", subject: "Brücke", fact: stale, knownBy: "party", witnessedBy: [], status: "retired", category: "world" },
    { id: "c", subject: "Brücke", fact: secret, knownBy: "dm", witnessedBy: [], status: "active", category: "world" },
    { id: "d", subject: "Brücke", fact: "Ivo sah Fackeln.", knownBy: "party", witnessedBy: ["npc-ivo"], status: "active", category: "event" },
  ];
  const cast = [{ id: "npc-ivo", name: "Ivo" }, { id: "npc-ida", name: "Ida" }, { id: "pc", name: "Arin", human: true }];
  const line = (content) => [{ authorType: "dm", content: "Am Ufer.", intent: null }, { authorType: "player", content, intent: null }];
  const asked = matchFactQuestion(line("„Ivo, ist die Brücke eingestürzt?“"), cast, facts, "german");
  assert.deepEqual(asked?.facts.map((f) => f.id), ["a", "d"]);
  assert.equal(asked.speaker, "Ivo");
  assert.equal(matchFactQuestion(line("„Ida, ist die Brücke eingestürzt?“"), cast, facts, "german")?.facts.map((f) => f.id).join(), "a",
    "an event the speaker did not witness is not theirs to tell");
  assert.equal(matchFactQuestion(line("„Arin, ist die Brücke eingestürzt?“"), cast, facts, "german"), null, "a player's own character is not cued");
  assert.equal(matchFactQuestion(line("„Ivo, wie spät ist es?“"), cast, facts, "german"), null, "no record touches the question");
  assert.equal(matchFactQuestion(line("Ich gehe zur Brücke."), cast, facts, "german"), null, "a move is no question");
  assert.equal(matchFactQuestion(line("„Wir warten hier. Ivo, ist die Brücke eingestürzt?“"), cast, facts, "german")?.speaker, "Ivo",
    "the question in the last sentence counts");
  const cue = factQuestionCue(asked);
  assert.ok(cue.startsWith(CUE) && cue.includes(current) && !cue.includes(stale) && !cue.includes("MOORCHIFFRE"));
  assert.equal(factQuestionCue(null), "");
  console.log("the reading: one named listener, the last sentence, standing party records only");

  const npc = await play({ question: "Lina, hast du etwas über die Glocke gehört?" });
  assert.equal(npc.sent.length, 1, "no extra model call");
  assert.ok(npc.chunks.some((chunk) => chunk.includes("event: dm_delta")), "an NPC's answer still streams");
  console.log("NPC: the records ride with the question, the answer streams in her own words");

  await play({ companion: true, question: "Ivo, ist die Brücke eingestürzt?" });
  console.log("companion: the dialogue answer reads the same records");

  await play({ question: "Lina, was weißt du über die Glocke?", narrationGuard: false });
  console.log("the cue does not wait on the narration guard");

  await play({ question: "Wir gehen zum Ufer.", kind: "do", cue: false });
  await play({ question: "Lina, was weißt du über die Glocke?", setup: false, cue: false });
  await play({ question: "Lina, was weißt du über die Glocke?", addHuman: true, cue: false });
  console.log("a move, no record, and a name a player also holds carry no cue");
} finally { model.close(); }
