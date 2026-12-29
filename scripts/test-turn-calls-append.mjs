// Inside one turn, every call to the narrator is the call before it with new
// messages after it. A local server keeps the prompt it read, and one that
// runs a hybrid model goes back in it only to a checkpoint: the turn's
// table-language note stood last in one call and was gone from the next, and
// the narrator read 55K tokens again (82 seconds) between two calls of a turn.
// Held here, on real turns against the fake model at a German table:
//
// 1. a call and its narration, a fight begun in the turn, a call refused to
//    the last call and told so, a correction, a turn's retry: each request's
//    messages open on every message of the request before it, byte for byte;
// 2. each call still ends on the table's language, said once for each call;
// 3. the notes the turn's end adds (tools closed, an empty last reply) stay
//    for the guard's rewrite;
// 4. an English table is sent no such note, and the note's distances back no
//    figure the prose made up.
//
// Usage: node scripts/test-turn-calls-append.mjs
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call, failure, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { languageDirective, isLanguageNote } = await import("../src/lib/dm/table-language-logic.ts");
const { TOOLS_CLOSED_NOTE } = await import("../src/lib/dm/model.ts");
const { DECIDE_NOW_NOTE } = await import("../src/lib/dm/model-tuning-logic.ts");
const { unrolledFigure } = await import("../src/lib/dm/engine-boundary.ts");
const { traceTurn } = await import("../src/lib/dm/turn-trace-logic.ts");
const { getDmTurn, getLatestDmTurnId } = await import("../src/lib/db/dm-turns.ts");
const { updateGameSettings } = await import("../src/lib/db/campaigns.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const NOTE = languageDirective("german");
// What every call after a turn's first ends on: the directive is above it.
const REMINDER = "TABLE LANGUAGE: Everything the players will read is in German, as said above.";
const world = await openWorld({ gameSettings: { tableLanguage: "german", narrationGuard: true, ttsEnabled: false } });
const kit = await combatKit(world);
const kara = world.addHero({ name: "Kara", class: "fighter", level: 3, abilities: { str: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }] });
const model = await fakeModel();
await model.pointAt(world);

const text = (message) => (typeof message.content === "string" ? message.content : JSON.stringify(message.content));
const notes = (messages) => messages.filter(isLanguageNote).length;

// The turn's own requests, in order, each held to the one before it.
function assertAppends(requests, least) {
  assert.ok(requests.length >= least, `the turn made ${requests.length} calls`);
  for (let at = 1; at < requests.length; at += 1) {
    const [before, after] = [requests[at - 1].messages, requests[at].messages];
    assert.ok(after.length > before.length, `call ${at + 1} added nothing`);
    before.forEach((message, index) =>
      assert.deepEqual(after[index], message, `call ${at + 1} changed message ${index + 1} of ${before.length}: ${text(message).slice(0, 80)}`),
    );
  }
}

async function send(line, replies) {
  model.script(replies);
  await model.turn(world, line, kara.id, kara.userId);
  await settleQueue(world.campaignId);
  world.clearDice();
  const turn = getDmTurn(getLatestDmTurnId(world.campaignId));
  // Upkeep queued behind a turn talks to another prompt.
  const own = model.requests.filter((request) => request.messages[0].content === model.requests[0].messages[0].content);
  return { requests: own, turn };
}

const roll = () => call("request_roll", { characterId: kara.id, rollType: "check", skill: "athletics", dc: 10, reason: "Tor" });

await test("a turn that failed and is retried goes on from what the failed call read, with one retry note however often", async () => {
  model.script([reply({ calls: [roll()] }), failure(500)]);
  world.dice(new Array(20).fill(15));
  await model.turn(world, "Ich schiebe die Truhe weg.", kara.id, kara.userId).catch(() => null);
  await settleQueue(world.campaignId);
  const id = getLatestDmTurnId(world.campaignId);
  const all = [...model.requests];
  for (const replies of [[failure(500)], [reply({ text: "Die Truhe rutscht zur Seite und gibt eine Falltür frei." })]]) {
    model.script(replies);
    const route = await world.route("campaigns/[campaignId]/dm-turn/retry");
    world.signIn(world.owner);
    const retried = await route.POST(
      new Request("http://test/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turnId: id }) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    assert.ok(retried.status < 300, `the retry was refused (${retried.status}: ${await retried.text()})`);
    await settleQueue(world.campaignId);
    all.push(...model.requests);
  }
  world.clearDice();
  const own = all.filter((request) => request.messages[0].content === all[0].messages[0].content);
  // The second retry asks for the very same: nothing new was said.
  const different = own.filter((request, at) => JSON.stringify(own[at - 1]?.messages) !== JSON.stringify(request.messages));
  assertAppends(different, 3);
  assert.equal(own.at(-1).messages.filter((message) => /interrupted by an internal error/.test(text(message))).length, 1);
});

await test("a tool call and its narration: the second call opens on the whole of the first, and both end on the language", async () => {
  world.dice(new Array(20).fill(15));
  const { requests, turn } = await send("Ich stemme das Tor auf.", [reply({ calls: [roll()] }), reply({ text: "Das Tor gibt knirschend nach, und kalte Luft strömt heraus." })]);
  assertAppends(requests, 2);
  requests.forEach((request, at) => {
    assert.equal(text(request.messages.at(-1)), at ? REMINDER : NOTE, `call ${at + 1} ends on the language`);
    assert.equal(notes(request.messages), at + 1, "said once for each call");
  });
  // The trace of the turn tells what happened, and the note is none of it.
  const trace = traceTurn(turn);
  assert.ok(!JSON.stringify(trace.rows).includes("TABLE LANGUAGE"));
});

await test("a reply sent back to the tools stays where it was, with the correction after it", async () => {
  world.dice(new Array(20).fill(15));
  const { requests } = await send("Ich klettere die Mauer hoch.", [reply({ text: "Kara greift in den Stein. [roll:athletics]" }), reply({ calls: [roll()] }), reply({ text: "Sie zieht sich über die Kante und liegt im nassen Gras." })]);
  assertAppends(requests, 3);
});

await test("a call refused again and again: the last call is told what was not done, after all it had read", async () => {
  const refused = () => call("update_sheet", { characterId: "niemand", hpDelta: 5, reason: "Heilung" });
  const { requests } = await send("Ich atme durch.", [reply({ calls: [refused()] }), reply({ calls: [refused()] }), reply({ calls: [refused()] }), reply({ text: "Kara lehnt sich an die Wand und lauscht in die Dunkelheit." })]);
  assertAppends(requests, 4);
  const last = requests[3].messages.slice(-2).map(text);
  assert.match(last[0], /^\[System\] Not done this turn/);
  assert.equal(last[1], REMINDER);
});

await test("the rescue of an empty turn and the guard's rewrite after it go on from what was read", async () => {
  const wrong = "Kara zaubert Hold Person. Der Nebel legt sich über den Hof, und irgendwo schlägt eine Tür im kalten Wind.";
  // The read of the first empty rescue is answered with no claims.
  model.claims([[], [{ kind: "cast", caster: kara.id, spell: "Hold Person", quote: "Kara zaubert Hold Person." }]]);
  const { requests } = await send("Ich warte.", [
    reply({ text: "" }), reply({ text: "" }), reply({ text: "" }),
    reply({ text: wrong }),
    reply({ text: "Der Nebel legt sich über den Hof, und irgendwo schlägt eine Tür im kalten Wind. Nichts rührt sich." }),
  ]);
  const different = requests.filter((request, at) => JSON.stringify(requests[at - 1]?.messages) !== JSON.stringify(request.messages));
  assertAppends(different, 3);
  assert.ok(different.some((request) => /Tools are closed for this turn/.test(text(request.messages.at(-1)))), "the rescue ran");
  assert.equal(different.at(-1).messages.at(-2).role, "assistant", "the guard's rewrite ran");
});

await test("a last call that came back empty keeps the note it was asked again with", async () => {
  const wrong = "Kara zaubert Hold Person. Der Regen läuft über die Schindeln, und der Hof liegt still in der Dämmerung.";
  world.dice(new Array(40).fill(15));
  model.claims([[], [], [], [{ kind: "cast", caster: kara.id, spell: "Hold Person", quote: "Kara zaubert Hold Person." }]]);
  const { requests } = await send("Ich sehe mich um.", [
    reply({ calls: [roll()] }), reply({ calls: [roll()] }), reply({ calls: [roll()] }),
    reply({ text: "" }), reply({ text: wrong }),
    reply({ text: "Der Regen läuft über die Schindeln, und der Hof liegt still in der Dämmerung. Niemand kommt." }),
  ]);
  assertAppends(requests, 5);
  assert.ok(requests.some((request) => text(request.messages.at(-1)) === TOOLS_CLOSED_NOTE), "asked again, told so");
});

await test("a fight begun in the turn: the second call goes on from the first", async () => {
  world.dice(1, 20, ...new Array(40).fill(10));
  const { requests } = await send("Ich trete in die Kammer und ziehe mein Schwert.", [
    reply({ calls: [call("start_encounter", { enemies: [{ monster: "goblin", name: "Grik" }] })] }),
    reply({ text: "Grik fährt fauchend aus dem Schatten hoch, die Klinge schon in der Hand." }),
  ]);
  assert.ok(world.encounter(), "the fight began");
  assertAppends(requests, 2);
  assert.equal(text(requests[1].messages.at(-1)), REMINDER);
});

await test("the note's distances back no figure the prose made up", () => {
  const eighteen = { kind: "amount", value: 18, of: "damage", quote: "18 Schaden" };
  assert.equal(unrolledFigure([eighteen], [{ role: "system", content: "Regeln" }, { role: "user", content: NOTE }], "german"), "18 Schaden");
});

await test("an English table is sent no note, and its calls append as well", async () => {
  await kit.endFight();
  updateGameSettings(world.campaignId, { tableLanguage: "english" });
  world.dice(new Array(20).fill(15));
  const { requests } = await send("I force the gate.", [reply({ calls: [roll()] }), reply({ text: "The gate grinds open and cold air spills out." })]);
  assertAppends(requests, 2);
  assert.equal(notes(requests.at(-1).messages), 0);
});

// The arc run of 2026-12-26: one reply thought all 16,384 tokens of its cap
// and said nothing (362 seconds), and the same call was asked again as it
// was. The second ask does not think, and is told to decide.
await test("a reply cut at the output cap mid-thought is asked again at once, without thinking and told to decide; the turn goes on from the note", async () => {
  const { requests } = await send("I listen at the gate.", [
    // Varied, so the loop guard leaves it be: this thought ran out of room.
    reply({ thinking: ["gate", "hinge", "rust", "draft", "drip", "stone", "moss", "key"].map((word, index) => `Thought ${index}: the ${word} matters ${index * 7} ways, and do I narrate before the tool's result or after it?`).join(" "), finish: "length" }),
    reply({ text: "Beyond the gate, water drips in the dark." }),
  ]);
  assertAppends(requests, 2);
  assert.equal(text(requests[1].messages.at(-1)), DECIDE_NOW_NOTE, "the second ask was not told to decide");
  assert.equal(requests[1].messages.filter((message) => text(message) === DECIDE_NOW_NOTE).length, 1);
  assert.ok(requests[1].chat_template_kwargs?.enable_thinking !== true || requests[1].reasoning_budget_tokens === 0, "the second ask thought again");
  assert.ok(!requests[0].messages.some((message) => text(message) === DECIDE_NOW_NOTE));
  // An empty reply that chose to say nothing is asked again as it was.
  const plain = await send("I wait.", [reply({ text: "" }), reply({ text: "Nothing stirs." })]);
  assert.ok(!plain.requests.some((request) => request.messages.some((message) => text(message) === DECIDE_NOW_NOTE)), "a reply that was not cut was told its thinking ran long");
});

model.close();
world.close();
console.log(`${passed} checks passed`);
