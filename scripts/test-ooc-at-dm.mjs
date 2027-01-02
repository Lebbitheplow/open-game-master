// Table talk put to the GM ("@GM can I jump that gap?", or the older "@DM") is answered at once,
// out of character, instead of waiting for the next move anyone makes
// (src/lib/dm/ooc-question.ts, answerOutOfCharacter in src/lib/dm/turn-open.ts).
// Table talk naming neither still wakes nothing, and the answer spends
// nothing a turn would: no turn row, no pointer moved in a fight. It is
// answered on its own whenever it comes, with nobody's move spent on it, and
// it can put the record right with the tools that only change the record
// (arc run 2026-12-26, #13 and #64).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, failure, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-ooc-at-dm");

const { addressesDm, answerAlone, personNotAskedAbout, placeNotAskedAbout, questionLine, isNarration, moveAwaitsTurn, oocQuestionKind, oocQuestionPending, oocAnswer, OOC_ANSWER_INSTRUCTION, OOC_PROMISE_PROMPT, OOC_RECORD_TOOLS, OOC_UNANSWERED_PREFIX, promisesChange, saidAloud, withinAnAnswer } =
  await import("../src/lib/dm/ooc-question.ts");
const { getDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { getLatestDmMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { setFloor } = await import("../src/lib/db/campaigns.ts");
const { declaredThisTurn } = await import("../src/lib/dm/player-word.ts");
const { getLatestDmTurnId } = await import("../src/lib/db/dm-turns.ts");
const { dmQueueDepth } = await import("../src/lib/dm/queue.ts");
const { getDmStatus } = await import("../src/lib/dm/status.ts");

await test("A line said aloud opens on a quotation mark of any table language; a move, table talk or a quote inside a move is no line said aloud (issue 1191).", () => {
  for (const line of ['"Who goes there?"', "“Who goes there?”", "„Wofür ist das Seil?“", "»Wofür ist das Seil?«", "« Qui va là ? »", "「誰だ？」", '  "Wait."']) {
    assert.equal(saidAloud(line), true, line);
  }
  for (const line of ["I search the shelves.", "Ich frage: „Wofür ist das Seil?“", "(ooc) brb", "'Tis late, I say."]) {
    assert.equal(saidAloud(line), false, line);
  }
});

await test("@GM is a word anywhere in the line, any case; an email address or a word that only starts with it is not.", () => {
  for (const line of ["@GM can I jump that gap?", "quick one @gm, does the guard look nervous?", "(@GM) is it night yet", "ok @Gm: rules question"]) {
    assert.equal(addressesDm(line), true, line);
  }
  for (const line of ["is anyone hungry", "mail me at kara@gm.example", "@gmail is down again", "the GM said so"]) {
    assert.equal(addressesDm(line), false, line);
  }
});

await test("@DM, the mention players typed before the role was the GM, still asks the same way.", () => {
  for (const line of ["@DM can I jump that gap?", "quick one @dm, does the guard look nervous?", "(@DM) is it night yet", "ok @Dm: rules question"]) {
    assert.equal(addressesDm(line), true, line);
  }
  for (const line of ["mail me at kara@dm.example", "@dmitri you're up", "the DM said so", "@gdm or @md are no one"]) {
    assert.equal(addressesDm(line), false, line);
  }
});

await test("Only table talk since the DM last spoke, one line naming the DM, makes the turn an answer.", () => {
  const dm = { authorType: "dm", content: "The bridge sways." };
  const ask = { authorType: "player", content: "(ooc) @DM could I jump it?" };
  const chat = { authorType: "player", content: "(ooc) brb" };
  const move = { authorType: "player", content: "I jump the gap." };
  const note = { authorType: "system", content: "Kara ends their turn." };
  assert.equal(oocQuestionPending([dm, chat, ask]), true);
  assert.equal(oocQuestionPending([ask]), true, "a question before the DM has ever spoken");
  assert.equal(oocQuestionPending([dm, chat]), false, "table talk not put to the DM");
  assert.equal(oocQuestionPending([dm, ask, move]), false, "a move since is owed its turn as well");
  assert.equal(oocQuestionKind([dm, ask, move]), "answer_first", "and the question is answered first, on its own");
  assert.equal(oocQuestionKind([dm, move, ask]), "answer_first");
  assert.equal(oocQuestionPending([ask, dm]), false, "already answered");
  assert.equal(oocQuestionKind([dm, move]), "none");
  // A table note asks for no turn (arc run 2026-12-26: "The party is together
  // again", a chapter closing or news stood between the GM's last line and
  // the question, and five of eight questions became a story turn).
  assert.equal(oocQuestionPending([dm, note, ask]), true, "a table note since is passed over");
  assert.equal(oocQuestionPending([dm, { authorType: "system", content: 'Chapter 8, "The Thrall", comes to a close.' }, { authorType: "system", content: "The party is together again at Harrowmere waterfront." }, ask]), true);
  // What does owe a turn is told by the caller: a whisper waiting, a fight whose turn passed to a foe.
  assert.equal(oocQuestionKind([dm, note, ask], { turnOwed: true }), "answer_first");
  // A spotlight still waiting on others, or a table still gathering its
  // answers, holds the moves already in: a question among them is still only
  // a question, and the round does not end on it.
  assert.equal(oocQuestionPending([dm, move, ask], { heldMoves: true }), true, "a held move");
  assert.equal(oocQuestionKind([dm, move, note, ask], { heldMoves: true }), "answer");
  // A move posted before an answer is still owed its turn after it.
  const answered = { authorType: "dm", content: "(ooc) About ten feet." };
  assert.equal(moveAwaitsTurn([dm, move, ask, answered]), true);
  assert.equal(moveAwaitsTurn([dm, ask, answered]), false);
  assert.equal(oocQuestionKind([dm, move, ask, answered]), "none", "answered once");
  // A question that got no answer leaves a table note; asking again is
  // still only a question.
  const unanswered = { authorType: "system", content: `${OOC_UNANSWERED_PREFIX}. Ask again, or carry on.` };
  assert.equal(oocQuestionPending([dm, ask, unanswered, ask]), true, "asked again after a failure");
  // The same note in the wording an older table stored it with.
  const unansweredBefore = { authorType: "system", content: "The Dungeon Master could not answer that out of character. Ask again, or carry on." };
  assert.equal(oocQuestionPending([dm, ask, unansweredBefore, ask]), true, "asked again after a failure noted in the old wording");
  const askGm = { authorType: "player", content: "(ooc) @GM could I jump it?" };
  assert.equal(oocQuestionPending([dm, chat, askGm]), true, "a question put to the GM by its new name");
  const answer = { authorType: "dm", content: "(ooc) Yes." };
  assert.equal(isNarration(dm), true);
  assert.equal(isNarration(answer), false, "an out-of-character answer is not narration");
  assert.equal(isNarration(ask), false);
  assert.equal(oocAnswer("(ooc) Yes, with a DC 12 Athletics check."), "(ooc) Yes, with a DC 12 Athletics check.");
  assert.equal(oocAnswer("OOC: The bell is out of reach."), "(ooc) The bell is out of reach.", "Codex's own label");
  assert.equal(oocAnswer("(ooc) OOC - not yet."), "(ooc) not yet.");
  assert.equal(oocAnswer("Ooch, that's a long way down."), "(ooc) Ooch, that's a long way down.");
});

async function settle(campaignId) {
  const end = Date.now() + 30_000;
  while (dmQueueDepth(campaignId) > 0) {
    if (Date.now() > end) {
      throw new Error("the DM queue never ran dry");
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function act(world, userId, content, kind) {
  const route = await world.route("campaigns/[campaignId]/actions");
  world.signIn({ id: userId });
  const response = await route.POST(
    new Request("http://test/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, kind }),
    }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  await settle(world.campaignId);
  return response.status;
}

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kara = world.addHero({ name: "Kara", class: "fighter", level: 1 });
const userId = world.sheet(kara.id).userId;
const model = await fakeModel();
model.pointAt(world);
// The first message at a table wakes the DM whatever it is (the opening), so
// the story has begun.
world.say("dm", "A rope bridge sways over the gorge, its middle planks gone.");
const said = () => listRecentMessages(world.campaignId, 50).map((message) => [message.authorType, message.content]);

await test("Table talk naming neither @GM nor @DM wakes nothing.", async () => {
  model.script([]);
  assert.equal(await act(world, userId, "is anyone else hungry", "ooc"), 202);
  assert.equal(model.served(), 0, "plain table talk woke the DM");
});

await test("An answer promises no change it does not make, and stays an answer: the words that give a promise away, the tools it may call, and where a long one is cut.", () => {
  // The run's three answers that promised and changed nothing.
  for (const promise of ["Both are in Ilvane's keeping. I'll add them to her sheet as story items shortly.", "That slot never needed spending; I'll have the server correct it back to Ilvane's L1 pool.", "Agreed, so I'll correct it now. Let me fix the map record first."]) {
    assert.equal(promisesChange(promise), true, promise);
  }
  for (const plain of ["Yes, it's about ten feet. You can try it with an Athletics check when you act.", "I will say this much: the bell is under the chapel.", "Put back: the waterskin is on Pip's sheet again."]) {
    assert.equal(promisesChange(plain), false, plain);
  }
  for (const tool of ["grant_item", "update_sheet", "tick_objective", "move_party", "update_location", "modify_gold"]) {
    assert.equal(OOC_RECORD_TOOLS.has(tool), true, tool);
  }
  for (const tool of ["request_roll", "start_encounter", "take_rest", "pass_time", "complete_beat", "request_player_input", "pc_attack", "social_check"]) {
    assert.equal(OOC_RECORD_TOOLS.has(tool), false, tool);
  }
  // Turn 622eac: the answer went on into the last scene, which the next turn told again.
  const slid = `Both quests are closed in the log. Now for the last scene of this story.\n\n${"Pip's list is full. He has written every name the lake took, each with the date they went in. ".repeat(12)}`;
  const kept = withinAnAnswer(slid);
  assert.ok(kept.startsWith("Both quests are closed in the log.") && kept.length <= 900, String(kept.length));
  assert.ok(/[.!?]$/.test(kept), `cut inside a sentence: ${kept.slice(-60)}`);
  assert.equal(withinAnAnswer("About ten feet."), "About ten feet.");
});

await test("@GM gets an out-of-character answer at once: one call, written as table talk, with no turn row and nothing read aloud.", async () => {
  const turnBefore = getLatestDmTurnId(world.campaignId);
  model.script([reply({ text: "Yes, it's about ten feet. You can try it with a Strength (Athletics) check when you act." })]);
  assert.equal(await act(world, userId, "@GM could I jump the gap to the far ledge?", "ooc"), 202);
  assert.equal(model.served(), 1, "the question did not wake the DM");
  const request = model.requests[0];
  // The turn's tools stay in the prompt so a local narrator's cache holds
  // (src/lib/dm/turn-context.ts proseOnlyTools); the answer may call none of them.
  assert.ok(request.tools?.length, "the answer's prompt lost the turn's tools");
  // With nothing rolled, refused or undone, all it is sent beside the question
  // is where each hero stands.
  const [told, asked, ...facts] = request.messages.at(-1).content.split("\n");
  assert.equal(told, OOC_ANSWER_INSTRUCTION);
  assert.equal(asked, "The question: Kara: @GM could I jump the gap to the far ledge?", "the question is not named beside the instruction");
  assert.equal(facts.length, 1);
  assert.match(facts[0], /^Each hero's level as their sheet has it: /);
  assert.equal(request.stream, true, "the answer is not streamed, so its time-out is for the whole reply");
  assert.match(JSON.stringify(request.messages), /could I jump the gap/);
  assert.deepEqual(said().at(-1), ["dm", "(ooc) Yes, it's about ten feet. You can try it with a Strength (Athletics) check when you act."]);
  const stored = listRecentMessages(world.campaignId, 1)[0];
  assert.equal(stored.dmTurnId ?? null, null, "the answer is linked to a turn");
  assert.equal(getLatestDmTurnId(world.campaignId), turnBefore, "the answer made a turn row");
  assert.equal(getDmStatus(world.campaignId), "idle");
  // The passage a reroll or a Continue takes is still the story's last one.
  assert.equal(getLatestDmMessage(world.campaignId)?.content, "A rope bridge sways over the gorge, its middle planks gone.");
});

await test("The next move is a real turn, and the DM has its own answer in front of it.", async () => {
  model.script([reply({ text: "You take a running start and leap. What do you do?" })]);
  assert.equal(await act(world, userId, "I take a run at the gap and jump.", "do"), 202);
  assert.equal(model.served(), 1);
  assert.ok(model.requests[0].tools?.length, "a move ran without the DM's tools");
  assert.match(JSON.stringify(model.requests[0].messages), /about ten feet/);
});

// Audit 2026-12-06, C2: the model reads "(ooc)" on every line of table talk
// and on its own stored answers, and opened a move's reply on it. Stored as
// it came, the whole passage read as an aside: a grey bubble with no speaker
// cards, Reroll and Continue on the passage before it, and a console queue
// that still listed the move.
await test("A move's reply that opens on the table-talk label is stored as the story it is, and an answer to @GM keeps its label.", async () => {
  const story = "Kara backs up three steps, runs and leaps. Her boots strike the far ledge and skid on wet stone.";
  model.script([]);
  assert.equal(await act(world, userId, "can I even jump that without a roll?", "ooc"), 202);
  model.script([reply({ text: `(ooc) Yes: a running jump clears ten feet, so no check is needed.\n\n${story}` })]);
  assert.equal(await act(world, userId, "I back up and take the jump again.", "do"), 202);
  assert.equal(model.served(), 1);
  const stored = listRecentMessages(world.campaignId, 1)[0];
  assert.equal(stored.content, `Yes: a running jump clears ten feet, so no check is needed.\n\n${story}`);
  assert.equal(isNarration(stored), true, "the passage reads as an out-of-character answer");
  assert.equal(getLatestDmMessage(world.campaignId)?.id, stored.id, "Reroll and Continue act on the passage before it");
  model.script([reply({ text: "OOC: About ten feet." })]);
  assert.equal(await act(world, userId, "@GM how wide was it?", "ooc"), 202);
  assert.deepEqual(said().at(-1), ["dm", "(ooc) About ten feet."]);
  assert.equal(getLatestDmMessage(world.campaignId)?.id, stored.id, "the answer is still an aside");
});

await test("A question while a spotlight waits on another player is answered, and the moves already in wait for the last answer.", async () => {
  const bram = world.addHero({ name: "Bram", class: "rogue", level: 1 });
  const bramUser = world.sheet(bram.id).userId;
  world.say("dm", "The far ledge crumbles. Kara, Bram: what do you do?");
  setFloor(world.campaignId, { mode: "spotlight", userIds: [userId, bramUser], prompt: "What do you do?", respondedUserIds: [] });
  model.script([]);
  assert.equal(await act(world, userId, "I throw my rope to the far post.", "do"), 202);
  assert.equal(model.served(), 0, "the spotlight still waits on Bram");
  model.script([reply({ text: "The post looks solid enough to hold one of you at a time." })]);
  assert.equal(await act(world, bramUser, "@DM would the post hold both of us?", "ooc"), 202);
  assert.equal(model.served(), 1);
  assert.equal(model.requests[0].messages.at(-1).content.split("\n")[0], OOC_ANSWER_INSTRUCTION, "the question ran a real turn while the spotlight waited");
  assert.match(said().at(-1)[1], /^\(ooc\) The post looks solid/);
  assert.equal(declaredThisTurn(world.campaignId, kara.id), true, "the answer took Kara's move from the turn");
  model.script([reply({ text: "Kara's rope snaps taut around the post, and Bram goes first." })]);
  assert.equal(await act(world, bramUser, "I cross on the rope first.", "do"), 202);
  assert.equal(model.served(), 1, "the last answer wakes the turn");
  assert.ok(model.requests[0].tools?.length);
  assert.match(JSON.stringify(model.requests[0].messages), /throw my rope/);
});

await test("A question the backend could not answer says so, and asking again is still a question.", async () => {
  model.script(Array.from({ length: 12 }, () => failure(500)));
  assert.equal(await act(world, userId, "@GM is the rope still there?", "ooc"), 202);
  assert.ok(model.served() >= 1);
  const [author, content] = said().at(-1);
  assert.equal(author, "system");
  // In plain words: what the backend said of itself is for the server's log.
  assert.equal(content, `${OOC_UNANSWERED_PREFIX}. Ask again, or carry on.`);
  assert.equal(getDmStatus(world.campaignId), "idle");
  model.script([reply({ text: "It is, tied off on this side." })]);
  assert.equal(await act(world, userId, "@GM is the rope still there?", "ooc"), 202);
  assert.equal(model.served(), 1);
  assert.equal(model.requests[0].messages.at(-1).content.split("\n")[0], OOC_ANSWER_INSTRUCTION, "asking again ran a real turn");
  assert.deepEqual(said().at(-1), ["dm", "(ooc) It is, tied off on this side."]);
});

await test("@DM, the older mention, in a fight answers and moves nothing: the turn, the round and the floor stay where they were.", async () => {
  await world.beginFight([{ monster: "goblin", count: 1 }], { heroFaces: { [kara.id]: 19 }, enemyFace: 1 });
  const before = world.encounter();
  model.script([reply({ text: "The goblin is about twenty feet off, well within your reach after a move." })]);
  assert.equal(await act(world, userId, "@DM how far is the goblin from me?", "ooc"), 202);
  assert.equal(model.served(), 1);
  const after = world.encounter();
  assert.equal(after.round, before.round);
  assert.equal(after.turnIndex, before.turnIndex);
  assert.deepEqual(after.legendary.due ?? [], before.legendary.due ?? []);
  assert.equal(world.enemies()[0].currentHp, world.enemies()[0].maxHp);
  assert.match(said().at(-1)[1], /^\(ooc\) The goblin is about twenty feet off/);
});

// ---- arc run 2026-12-26: the record put right, and the round left alone ----

{
  const table = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: "english" } });
  const pip = table.addHero({ name: "Pip", class: "rogue", level: 2, equipment: [{ name: "Shortbow", qty: 1 }] });
  const grusha = table.addHero({ name: "Grusha", class: "fighter", level: 2 });
  const pipUser = table.sheet(pip.id).userId;
  model.pointAt(table);
  table.say("dm", "Vesh sets the waterskin down by the cold hearth and looks at the four of you.");
  const lines = () => listRecentMessages(table.campaignId, 50).map((message) => [message.authorType, message.content]);
  const carries = (name) => table.sheet(pip.id).equipment.some((line) => line.name === name);
  const giveBack = () => call("grant_item", { characterId: pip.id, items: [{ item: "Waterskin", srdName: "Waterskin" }], reason: "taken back from Vesh, and missing from the sheet" });

  await test("Seq 1022: \"my waterskin is gone from my sheet, can you put it back?\" is put back by the answer itself, under a turn of its own, and the answer says so.", async () => {
    const turnBefore = getLatestDmTurnId(table.campaignId);
    model.script([reply({ calls: [giveBack()] }), reply({ text: "Put back: the waterskin is on Pip's sheet again." })]);
    assert.equal(await act(table, pipUser, "@GM Pip took his waterskin back from Vesh, but it's gone from my sheet. Can you put it back?", "ooc"), 202);
    assert.equal(model.served(), 2);
    assert.equal(model.requests[0].tool_choice, "auto", "the answer was offered no tool to put the record right with");
    assert.ok(carries("Waterskin"), "the waterskin is still off the sheet");
    assert.deepEqual(lines().at(-1), ["dm", "(ooc) Put back: the waterskin is on Pip's sheet again."]);
    const stored = listRecentMessages(table.campaignId, 1)[0];
    const turnId = getLatestDmTurnId(table.campaignId);
    assert.notEqual(turnId, turnBefore, "the change was filed under no turn");
    assert.equal(stored.dmTurnId, turnId, "the answer is not linked to the turn that made its change");
    assert.equal(getDmTurn(turnId).status, "done");
    assert.equal(getDmStatus(table.campaignId), "idle");
    assert.equal(isNarration(stored), false, "an answer that changed the record reads as story");
  });

  await test("A tool that rolls dice or moves the story is refused in the answer, in words that say why, and nothing happens.", async () => {
    const roll = call("request_roll", { kind: "skill_check", skill: "perception", characterId: pip.id, dc: 10, reason: "looking for the waterskin" });
    model.script([reply({ calls: [roll, call("pass_time", { amount: 1, unit: "hours" })] }), reply({ text: "It is by the hearth, where Vesh set it down." })]);
    assert.equal(await act(table, pipUser, "@GM where did the waterskin end up?", "ooc"), 202);
    const answers = model.results(model.requests[1]).map((entry) => entry.result);
    assert.equal(answers.length, 2);
    for (const answer of answers) {
      assert.equal(answer.refused, "rules", JSON.stringify(answer));
      assert.match(answer.error, /out-of-character answer: only the record can be put right here\. Nothing happened\./);
    }
    assert.deepEqual(lines().at(-1), ["dm", "(ooc) It is by the hearth, where Vesh set it down."]);
  });

  await test("Seq 1740: an answer that promises a correction and calls nothing is asked once to make it or to say who can.", async () => {
    model.script([reply({ text: "Good catch. I'll have the server put the crowbar back on Pip's sheet." }), reply({ calls: [call("grant_item", { characterId: pip.id, items: [{ item: "Crowbar", srdName: "Crowbar" }], reason: "handed back, and missing from the sheet" })] }), reply({ text: "Done: the crowbar is back on Pip's sheet." })]);
    assert.equal(await act(table, pipUser, "@GM Grusha gave the crowbar back to me, can you fix my sheet?", "ooc"), 202);
    assert.equal(model.served(), 3);
    assert.equal(model.requests[1].messages.at(-1).content, OOC_PROMISE_PROMPT);
    assert.ok(carries("Crowbar"), "the promised correction was never made");
    assert.deepEqual(lines().at(-1), ["dm", "(ooc) Good catch. Done: the crowbar is back on Pip's sheet."]);
    assert.ok(!lines().some(([, content]) => content.includes("I'll have the server")), "the promise reached the table");
  });

  await test("Seq 3200: a table note between the GM's last line and the question does not make the question a story turn.", async () => {
    table.say("dm", "The boat comes in easy, and Tobin helps Vesh down onto the shingle.");
    table.say("system", "The party is together again at Harrowmere waterfront.");
    model.script([reply({ text: "Both are marked done in the quest log." })]);
    assert.equal(await act(table, pipUser, "@GM two housekeeping things: are the quests marked done?", "ooc"), 202);
    assert.equal(model.served(), 1, "the question ran more than its answer");
    assert.equal(model.requests[0].messages.at(-1).content.split("\n")[0], OOC_ANSWER_INSTRUCTION);
    assert.deepEqual(lines().at(-1), ["dm", "(ooc) Both are marked done in the quest log."]);
    assert.equal(getLatestDmMessage(table.campaignId)?.content, "The boat comes in easy, and Tobin helps Vesh down onto the shingle.", "the answer told a scene");
  });

  await test("Seq 81: a question asked with a move already in is answered first, on its own, and the move then gets its turn with the answer in front of it.", async () => {
    table.say("player", "I plant my boots on the planks between the lake and the others.", grusha);
    model.script([reply({ text: "Guidance needs a free hand, and Tobin's were full." }), reply({ text: "Grusha plants her boots on the planks, and the lake stirs once behind her." })]);
    assert.equal(await act(table, pipUser, "@GM why was Guidance refused for Tobin?", "ooc"), 202);
    assert.equal(model.served(), 2);
    assert.equal(model.requests[0].messages.at(-1).content.split("\n")[0], OOC_ANSWER_INSTRUCTION, "the question was folded into a story turn");
    assert.match(JSON.stringify(model.requests[1].messages), /Guidance needs a free hand/, "the turn does not have the answer in front of it");
    assert.deepEqual(lines().slice(-2), [["dm", "(ooc) Guidance needs a free hand, and Tobin's were full."], ["dm", "Grusha plants her boots on the planks, and the lake stirs once behind her."]]);
  });

  // ---- full epic run 2027-01-01, #42 ----

  // Seq 1269: asked whether a Sleep had cost its slot, the GM set the prisoner
  // free on the record, for a move that still waited, and was then asked what
  // it had not done: its defence of itself was the only answer posted.
  await test("The answer stands when it ends on what the GM will do next, a person the question does not name is left alone, and no call is spent on a promise nobody made.", async () => {
    const free = call("npc_state", { npc: "Aldous Peen", state: "with_party", reason: "freed from his bonds at his own asking" });
    const answer = "You were right about the range: the man with the punt had drifted out on the tide, so the spell found nobody and the slot was not spent. The Gullsay run is yours to declare next turn, and I'll move Auntie out on it then.";
    model.script([reply({ calls: [free] }), reply({ text: `Out of character: ${answer}` })]);
    assert.equal(await act(table, pipUser, "@GM Sleep works on creatures within 90 feet, and I meant the man, not the boat. Was he out of range when I cast, and did I spend the slot or not?", "ooc"), 202);
    assert.equal(model.served(), 2, "the answer was sent back for a promise");
    const [refused] = model.results(model.requests[1]).map((entry) => entry.result);
    assert.match(refused.error, /The question does not speak of Aldous Peen/);
    assert.deepEqual(lines().at(-1), ["dm", `(ooc) ${answer}`]);
  });

  // Seq 2192: asked what the letters said, the GM moved the whole party up to
  // the terrace their open moves were about to climb to, and told no story.
  await test("An answer moves nobody for a question about something else, and puts the party where a player says it stands when the record is wrong.", async () => {
    const { getCurrentLocation } = await import("../src/lib/db/locations.ts");
    const stands = () => getCurrentLocation(table.campaignId)?.name ?? null;
    const climb = () => call("move_party", { name: "The Middle Terrace", visionClear: false });
    const before = stands();
    const letters = "No roll needed for what Pip already read: Sable Cray's letters name Threepenny, and carry the physician's own seal.";
    model.script([reply({ calls: [climb()] }), reply({ text: letters })]);
    assert.equal(await act(table, pipUser, "@GM Last night I opened Sable Cray's sealed letters and read for Teague, Threepenny, the fish-hook-and-wave mark and who's paying. What did I find, or do you need a roll?", "ooc"), 202);
    const [refused] = model.results(model.requests[1]).map((entry) => entry.result);
    assert.match(refused.error, /nobody was moved\. Going to The Middle Terrace belongs to the table's next turn/);
    assert.equal(stands(), before, "the party was moved unasked");
    assert.deepEqual(lines().at(-1), ["dm", `(ooc) ${letters}`]);
    model.script([reply({ calls: [climb()] }), reply({ text: "You're right, the map now has you on the Middle Terrace." })]);
    assert.equal(await act(table, pipUser, "@GM the map still shows us down on the quay, but we climbed to the Middle Terrace last scene. Can you fix it?", "ooc"), 202);
    assert.equal(stands(), "The Middle Terrace", "the wrong place was not put right");
    assert.deepEqual(lines().at(-1), ["dm", "(ooc) You're right, the map now has you on the Middle Terrace."]);
  });

  await test("A call that failed is made once more by itself, with no thought, and the answer comes.", async () => {
    model.script([failure(400), reply({ text: "Yes, take level 4 on your sheets now." })]);
    assert.equal(await act(table, pipUser, "@GM The act ended and said we level up: do we do level 4 on our sheets now?", "ooc"), 202);
    assert.deepEqual(lines().at(-1), ["dm", "(ooc) Yes, take level 4 on your sheets now."]);
  });

  table.close();
}

// The replies of the run, whole, and the answer in each.
const TOLD_FIRST = "The whistle goes out twice into the rain and Fen's head stays tilted, listening \u2014 nothing answers it yet, and whether the sea has anything to say to that call is a matter for the next turn's dice, not mine.\n\nOOC, again: the Act I milestone put each of you at 300 XP, which is the level 2 step \u2014 level 3 is 900, so level 3 was never on offer. Your sheets already read level 2 with the level-up waiting on them, so yes, take it from your sheets during tonight's long rest; nothing further is needed from me.";
const TOLD_AFTER = "Yes \u2014 the act's milestone XP is on the record, so each of you can now take level 4 on your own sheets in the app; the level-up itself (HP, features, spells) is yours to choose there, and I can't set it for you. And yes, a long rest on the way is fine \u2014 say the word in-fiction and it's yours.\n\nThe water gave Fen an answer, though not the one he wanted. Muriella watched his hand and the slipway and said, flat and low: \"It heard you, Oakapple. It sent your two notes back \u2014 but from water that is not near, and it sent them the way it sends nothing else: away.\" She did not soften it. \"Gullsay heard your sisters' names and your own. Whether it wants to be found by you yet is not mine to say, and I will not pretend otherwise.\" Fen tied the goodberry he shaped to the top step of Amberley Stair with a hook of string, a mark left the way he found a place, and turned back to the boat.\n\nHedda counted heads aboard \u2014 every soul accounted for, the bells hanging quiet on Auntie's rail \u2014 and the party pushed off from the tide-kept mark into the hard wind, heading south along the Grey Passage's wake toward Threepenny. Muriella did not come with them, but she did not stay silent either: as the shore fell behind, she called up from the stair where Teague can be found \u2014 that the harbourmaster keeps his own hours now, and that the grey coats answer to no bell but his. Whether the Terraces hold the second verse of the hanged man's song is a question for Threepenny, not for this water.\n\nThe oar-strokes settled into a rhythm, and the wind had its back taken off it as the coast opened south. Jory, sung dry and spent, leaned back with the lute across his knees. The long rest is yours to take whenever you call it \u2014 the water is calm enough to sleep on.";
const BELOW_A_RULE = "**OOC:** You're right on the record \u2014 the server awarded each of you the chapter 10 milestone XP, but it has not flagged you as ready to level up, so your sheets are still showing 3. Level-ups happen on your own sheets once the server says a character can take one; if the table feels the milestone should have opened level 4, the party lead can adjust the record or grant it from the console. Nothing you need to roll for \u2014 it's purely bookkeeping on your side.\n\n---\n\n\"Two pull, two rest, and nobody talks on the swap,\" Hedda says, and her crossbow sits loaded and dry against her knee while she takes the oar again. The rhythm is good work: Fen at the tiller, Jory on the rest turns humming Lobb's verse low enough that only the water hears it, and the ebb and the gale doing most of the pulling for them. Two hours out of Threepenny, the shelf has closed behind them and there is nothing ahead but open southeast water running clean and weak under a clear sky.\n\nVesper has spent her watch on the stern and the answer is nothing. No boat of Sela's comes out of the terraces behind them, no sail on the horizon, no oar-strings in the wake \u2014 whatever Sela's crew decided on the guild-house stair, they stayed on the shelf. The water ahead is the colour Lobb named, not the colour of the crust, and a single gull drops out of the wind, lands thirty feet off the starboard bow, and sits on the water without trying to fly off.\n\nFen leans over the rail, squints at her, and says, very seriously, \"Mrs. Button. You can come aboard, love, if you like the herring.\" The gull does not move, but it does not leave either, and it rides the swell alongside them like a passenger who has decided the ferry is better than the shelf. The oars are still in the water \u2014 say the word, and the party rows on through the day.";
const ANSWERED_BOTH = "Two things, Vesper. First, the OOC question: the act's milestone XP is already banked on your sheets, so you can take level 5 right now from your own character sheets \u2014 no long rest needed, and Counterspell is on the sorcerer list at 3rd level, so it's yours the moment you hit 5. Second, the spring: Muriella's answer is the whole of it, and the water running east out of this chamber is the same water the shelf carries to the sea. That is the proof.\n\nFen wades on east, torch up, calling for his sisters by name, and the channel answers the way it answered everything \u2014 the water takes the words and gives them back as the run's own sound, and the pale shrimp he names Gerald scuttle off the ledge and are gone. He looks for fresh footprints and finds none: the spring's run is too steady and too warm to hold a print, and the ledge east of the hooks is bare. What the dark does hold is the crust, thicker the further he goes, and the seam coming out of the rock every twenty paces, and the water going on east with no end he can see. Dorrit is not here. The run is not finished.\n\nHedda takes the front beside him, greatsword out, counting heads the way she always does, and the dark holds \u2014 no shape, no sound but the water and the drip of the seam. Behind her Muriella watches the chamber she has just named the source of, and Jory's line lands on her: *if Dorrit isn't at the end of this, we take it to him and make him tell us his price.* Muriella does not soften. \"The physician is beaten by the rot because he has been selling the cure and never asking where it comes from,\" she says. \"Take the crust, take the phrase, take the proof of the spring, and go to him with all three. He will want the price before he will want the answer. That is not a threat, it is the trade.\"\n\nThe proof is in Hedda's tinderbox and on the back of Jory's pages. The run goes on east into the dark, and the way back is the black stair they came down. The choice of what to do with the source of the rot, and with the physician who will want his price, is theirs.";

await test("Of a reply that also told the players' open moves, the table reads the answer alone, with no label of the model's own.", () => {
  assert.match(answerAlone(TOLD_FIRST, true), /^The Act I milestone put each of you at 300 XP.*nothing further is needed from me\.$/s);
  assert.match(answerAlone(TOLD_AFTER, true), /^Yes .*say the word in-fiction and it's yours\.$/s);
  assert.match(answerAlone(BELOW_A_RULE, true), /^You're right on the record.*bookkeeping on your side\.$/s);
  assert.match(answerAlone(ANSWERED_BOTH, true), /^Two things, Vesper\..*That is the proof\.$/s);
  // The lead into the story goes with the story (live run 2027-01-01).
  assert.equal(answerAlone("You are all level 1 with 30 XP each.\n\nNow back to the table:\n\nVesper's eyes rake the fog, and there is nothing to put to sleep.", true), "You are all level 1 with 30 XP each.");
  // Where the words of a table are not known, a line of speech ends the answer.
  for (const reply of [TOLD_FIRST, TOLD_AFTER, BELOW_A_RULE]) {
    assert.equal(answerAlone(reply, false), answerAlone(reply, true));
  }
});

await test("An answer in several paragraphs or a list stays whole, and so does one that quotes a rule's name or a word.", () => {
  const two = "Yes, a short rest gives Second Wind back.\n\nYou can also spend hit dice while you are at it.";
  assert.equal(answerAlone(two, true), two);
  // A paragraph that only states a rule names nobody at the table.
  for (const rule of ["Guidance lasts up to a minute and ends once it is used.", "Advantage and disadvantage cancel out, however many of each there are.", "A grappled creature has a speed of 0 and nothing more.", "Long rests restore everything; short rests give back hit dice."]) {
    assert.equal(answerAlone(`Yes, that works.\n\n${rule}`, true), `Yes, that works.\n\n${rule}`, rule);
  }
  const list = "Three ways over the wall:\n\n- the rope Fen left\n- the gate, if somebody has the key\n\nEach needs its own check when you act.";
  assert.equal(answerAlone(list, true), list);
  const word = "The word \"lunge\" is only flavour.\n\nFor the rule you want \"Ready\", on your own turn.";
  assert.equal(answerAlone(word, true), word);
  const german = "Ja, das geht.\n\nEine Aktion reicht daf\u00fcr, und der Zauberplatz bleibt.";
  assert.equal(answerAlone(german, false), german);
  for (const labelled of ["(OOC) About ten feet.", "**OOC:** About ten feet.", "OOC: About ten feet.", "Out of character: about ten feet."]) {
    assert.equal(answerAlone(labelled, true), "About ten feet.", labelled);
  }
});

await test("The party is moved only for a question that says it stands somewhere else.", () => {
  const to = (name, question, english = true) => placeNotAskedAbout("move_party", { name }, `The question: Jory Quill: @GM ${question}`, english)?.refused ?? "moved";
  for (const question of [
    "We're on the Middle Terrace by now, aren't we?",
    "Did we not climb up to the middle terrace already?",
    "You have us in the wrong place, we left the quay last scene.",
    "The map still says the Keel, can you put that right?",
    "Where are we, by the record?",
    "you never moved us off the boat",
  ]) {
    assert.equal(to("The Middle Terrace", question), "moved", question);
  }
  // The run's other questions, and each place the open moves were going to.
  for (const [place, question] of [
    ["The Middle Terrace", "Last night I opened Sable Cray's sealed letters and read for Teague, Threepenny, the fish-hook-and-wave mark and who's paying. What did I find, or do you need a roll?"],
    ["Threepenny", "The act ended and said we level up: do we do level 4 on our sheets now, and can we take a long rest on the way to Threepenny? I'm nearly out of slots and inspiration."],
    ["Gullsay", "Sleep works on creatures within 90 feet, and I meant the man, not the boat. Was he out of range when I cast, and did I spend the slot or not?"],
    ["The Tide-Mark Post", "Where is Muriella right now? We left her at Amberley Stair, a night's row back, so is the tide-mark post here in Threepenny, and can we reach it before second bell past the ebb?"],
    ["The Eastern Quay", "We'd like a long rest in watches while Auntie runs east: Hedda first, then me, then Jory, and Vesper sleeps through. Can we finish it before we reach the quay, and wake us if anything comes near?"],
  ]) {
    assert.equal(to(place, question), "rules", question);
  }
  // In any other language, the place is named.
  assert.equal(to("Die Weide", "Wir stehen doch l\u00e4ngst auf der Weide, oder?", false), "moved");
  assert.equal(to("Die Weide", "Was steht in den Briefen?", false), "rules");
  assert.equal(placeNotAskedAbout("update_location", {}, "The question: Jory Quill: @GM the map shows no door on the north wall", true), null);
});

await test("The record of a person is changed only for a question that speaks of them.", () => {
  const question = questionLine([{ who: "Vesper Ilmarin", content: "(ooc) @GM did I spend the slot on the man in the punt?" }]);
  assert.equal(personNotAskedAbout("npc_state", { npc: "Aldous Peen" }, question)?.refused, "rules");
  assert.equal(personNotAskedAbout("npc_state", { npc: "Aldous Peen" }, "The question: Hedda: @GM Peen is still tied up on our list, can you fix it?"), null);
  assert.equal(personNotAskedAbout("set_npc", { name: "The Warden" }, "The question: Hedda: @GM why is the warden listed as dead?"), null);
  assert.equal(personNotAskedAbout("grant_item", { name: "Crowbar" }, question), null, "only a person's record is held to this");
  // An accent typed as a mark of its own is the same name.
  assert.equal(personNotAskedAbout("set_npc", { name: "Dré Tólv" }, "The question: Hedda: @GM is DRE\u0301 still at the quay?"), null);
});

model.close();
world.close();
finish();
