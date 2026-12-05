// The GM tells a move again, or answers a line with an earlier one.
//
// Two reports from one German table (desktop 0.33.3, server 0.42.3):
//   - Issue 1191: after a turn about a book, the player asked about a rope,
//     and the GM's reply was the book and its outcome again. Two ways the
//     server got there:
//       * The book turn parked on the player's own dice. Its narration is
//         written only once the dice land. A table that waits for everyone
//         holds a line posted meanwhile for that narration, but with the
//         wait off (and for a spotlight's answer) nothing held the queue for
//         a parked turn, so the rope line woke a turn at once. That turn read
//         the book line with no reply under it and told the book. A line
//         posted while the narration waits on dice outside a fight now waits
//         for that narration and is answered by the turn after it
//         (loop.ts requestDmTurn).
//       * A line posted between a Retry click and the retry's run took the
//         seq above the replayed narration, so the follow-up turn found the
//         GM's message last and answered nothing. The retry now holds the
//         narration's place from the click (retry-turn.ts).
//     And a reply that told an earlier passage again with a word or two
//     changed went to the table, where only a copy word for word was sent
//     back (narration-tidy-logic.ts repeatsNarration).
//   - Issue 1190: in a German conversation an NPC kept coming back to the
//     same warning, and a second NPC said it too. A line said again in the
//     GM's newest passages is now named to the model after the transcript,
//     and the conversation note says that a line given once was heard.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call as callRoute } from "./lib/enforce-campaign.mjs";
import { call, failure, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-told-again");
// The table does not wait for everyone: each post asks for its turn at once.
const world = await openWorld({ gameSettings: { ttsEnabled: false, dicePolicy: "real_allowed", waitForTable: false } });
const model = await fakeModel();
model.pointAt(world);
const { listOpenPendingRolls, getDmTurn, getLatestDmTurnId } = await import("../src/lib/db/dm-turns.ts");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { enqueueDmJob } = await import("../src/lib/dm/queue.ts");
const { buildDmMessages } = await import("../src/lib/dm/prompt.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");

const bran = world.addHero({ name: "Bran", class: "wizard", level: 3, maxHp: 20 });
const actions = await world.route("campaigns/[campaignId]/actions");
const submitRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
const retryRoute = await world.route("campaigns/[campaignId]/dm-turn/retry");

const transcript = () => listRecentMessages(world.campaignId, 60);
const narrations = () => transcript().filter((message) => message.authorType === "dm");
const lineOf = (text) => transcript().find((message) => message.authorType === "player" && message.content === text);
// What a request's transcript holds, in order: each message's role and words.
const sent = (request) => request.messages.map((message) => `${message.role}: ${String(message.content ?? "")}`);

async function post(content) {
  const answered = await callRoute(actions, "POST", { content, characterId: bran.id }, { campaignId: world.campaignId });
  assert.ok(answered.status === 200 || answered.status === 202, `${answered.status} ${JSON.stringify(answered.json)}`);
}

async function rollCards(face) {
  const cards = listOpenPendingRolls(world.campaignId);
  for (const card of cards) {
    const answered = await callRoute(submitRoute, "POST", { dice: [face] }, { campaignId: world.campaignId, pendingRollId: card.id });
    assert.equal(answered.status, 200, JSON.stringify(answered.json));
    await settleQueue(world.campaignId);
  }
  return cards.map((card) => `${card.kind}:${card.detail}`);
}

const BOOK = "Ich schlage das alte Buch auf und lese.";
const ROPE = "Wofür ist das Seil an der Wand?";
const BOOK_TOLD = "Bran blättert durch die vergilbten Seiten. Zwischen Staub und Runen findet er eine Karte, die einen Gang unter der Kapelle zeigt.";
const ROPE_TOLD = "Das Seil ist alt, aber fest geknotet. Jemand hat es an einen Haken über dem Brunnenschacht gebunden, als wäre hier schon einmal jemand hinabgestiegen.";

await test("A line posted while the GM's narration waits on the player's own dice is answered after it, and the move before it is told once (issue 1191)", async () => {
  setMemberRealDice(world.campaignId, bran.userId, true);
  world.signIn({ id: bran.userId });
  try {
    model.claims([]);
    model.script([
      reply({ calls: [call("request_roll", { kind: "skill_check", characterId: bran.id, skill: "investigation", dc: 12, reason: "reading the old book" })] }),
      reply({ text: BOOK_TOLD }),
      reply({ text: ROPE_TOLD }),
    ]);
    const first = await model.turn(world, BOOK, bran.id, bran.userId);
    assert.equal(first, null, "the book turn did not wait on the dice");
    await post(ROPE);
    await settleQueue(world.campaignId);
    assert.equal(model.served(), 1, "a turn ran while the book's narration waited on the dice, and read the book line with no reply under it");
    assert.deepEqual(await rollCards(15), ["skill_check:investigation"]);
    assert.deepEqual(listOpenPendingRolls(world.campaignId), [], "the book's check was asked again");
    assert.equal(model.served(), 3, `the rope line was not answered after the book (${model.served()} calls)`);
    const told = narrations().slice(-2);
    assert.ok(told[0]?.content.includes(BOOK_TOLD) && told[1]?.content.includes(ROPE_TOLD), JSON.stringify(told.map((message) => message.content)));
    const rope = lineOf(ROPE);
    assert.ok(told[0].seq < rope.seq && rope.seq < told[1].seq, "the book's narration does not stand above the rope line, with the answer under it");
    // The turn that answered the rope read the book as told.
    const asked = sent(model.requests.at(-1));
    const bookAt = asked.findIndex((entry) => entry.startsWith("assistant:") && entry.includes("vergilbten Seiten"));
    const ropeAt = asked.findIndex((entry) => entry.startsWith("user:") && entry.includes(ROPE));
    assert.ok(bookAt >= 0 && ropeAt > bookAt, "the rope's turn did not read the book's narration before the rope line");
  } finally {
    setMemberRealDice(world.campaignId, bran.userId, false);
  }
});

await test("A line posted after Retry is pressed, before the retry runs, comes after the retried narration and gets its own answer (issue 1191)", async () => {
  world.signIn({ id: bran.userId });
  model.claims([]);
  model.script([failure(500)]);
  const halted = await model.turn(world, "Ich lese die letzte Seite des Buchs.", bran.id, bran.userId);
  assert.equal(halted, null, "the halted turn posted narration");
  const turnId = getLatestDmTurnId(world.campaignId);
  assert.equal(getDmTurn(turnId).status, "failed");

  // The queue is busy when Retry is pressed, as when another job runs: the
  // retry waits its turn, and the player asks about the rope meanwhile.
  let release = () => {};
  const busy = new Promise((resolve) => (release = resolve));
  enqueueDmJob(world.campaignId, () => busy, { kind: "turn" });
  const weight = "Bran zieht prüfend am Seil. Die Fasern knirschen, doch der Knoten hält, und der Haken sitzt tief im Stein.";
  model.script([reply({ text: "Auf der letzten Seite steht nur ein Name: Ysolde." }), reply({ text: weight })]);
  world.signIn(world.owner);
  const retried = await callRoute(retryRoute, "POST", { turnId }, { campaignId: world.campaignId });
  assert.equal(retried.status, 200, JSON.stringify(retried.json));
  world.signIn({ id: bran.userId });
  const rope = "Und das Seil? Hält es mein Gewicht?";
  await post(rope);
  release();
  await settleQueue(world.campaignId);

  const line = lineOf(rope);
  const after = transcript().filter((message) => message.authorType === "dm" && message.seq > line.seq);
  const before = narrations().filter((message) => message.seq < line.seq);
  assert.match(before.at(-1)?.content ?? "", /Ysolde/, "the retried narration landed under the rope line");
  assert.equal(after.length, 1, `the rope line was answered ${after.length} times`);
  assert.equal(after[0].content, weight);
  assert.equal(model.served(), 2);
});

await test("A reply that tells the turn before it again with a word or two changed is sent back, and the answer to the new line is what the table reads (issue 1191)", async () => {
  world.signIn({ id: bran.userId });
  const chapel = "Im Buch beschreibt ein Mönch die Krypta unter der Kapelle. Er schreibt von einem Brunnen, dessen Wasser in Vollmondnächten silbern leuchtet.";
  // The first sentence said as it was, and the second with its verb changed.
  const retold = chapel.replace("Er schreibt von", "Er erzählt von");
  const hook = "Der Haken über dem Brunnen ist frisch geschmiedet, und am Seil hängen noch Kalkspuren, als hätte es erst gestern jemand benutzt.";
  model.claims([]);
  model.script([reply({ text: chapel })]);
  await post("Ich lese weiter im Buch.");
  await settleQueue(world.campaignId);
  model.script([reply({ text: retold }), reply({ text: hook })]);
  await post("Ich sehe mir das Seil genauer an.");
  await settleQueue(world.campaignId);
  const answer = narrations().at(-1);
  assert.equal(answer?.content, hook, `the table read: ${answer?.content}`);
  assert.equal(model.served(), 2, "the retelling was not sent back");
  assert.ok(sent(model.requests[1]).some((entry) => /repeats one of your earlier narrations/.test(entry) && /answer their newest lines/.test(entry)), "the model was not told to answer the newest lines");
});

await test("A warning said again in the GM's newest replies is named to the model after the transcript (issue 1190)", async () => {
  const campaign = getCampaignById(world.campaignId);
  const history = [
    { id: "a", seq: 1, authorType: "dm", content: "Die alte Seherin hebt die Hand. „Die alten Götter warnen mich. Hier liegt... eine Falle.“", characterId: null },
    { id: "b", seq: 2, authorType: "player", content: "„Was für eine Falle?“", characterId: bran.id },
    { id: "c", seq: 3, authorType: "dm", content: "Der Jäger nickt düster. „Die Götter warnen uns. Hier liegt eine Falle.“", characterId: null },
    { id: "d", seq: 4, authorType: "player", content: "„Wo genau?“", characterId: bran.id },
  ].map((message) => ({ campaignId: world.campaignId, userId: null, createdAt: new Date().toISOString(), ...message }));
  const messages = buildDmMessages({ campaign, sheets: [world.sheet(bran.id)], members: [], contextLimitTokens: 32_000, recentRolls: [] }, history);
  const tail = messages.slice(messages.findIndex((message) => String(message.content).includes("Wo genau?")) + 1);
  assert.ok(tail.some((message) => /\[Variety\] "Die Götter warnen uns\. Hier liegt eine Falle\." has now been said more than once/.test(String(message.content))), JSON.stringify(tail));
  // A question put in German quotation marks reaches the model as words said
  // aloud, not as an attempt to resolve.
  assert.ok(messages.some((message) => message.content === "[Bran] „Wo genau?“"), JSON.stringify(messages.map((message) => String(message.content).slice(0, 40))));
  // Said once, nothing is named.
  const once = buildDmMessages({ campaign, sheets: [world.sheet(bran.id)], members: [], contextLimitTokens: 32_000, recentRolls: [] }, history.slice(0, 2));
  assert.ok(!once.some((message) => /has now been said more than once/.test(String(message.content))));
});

model.close();
world.close();
finish();
