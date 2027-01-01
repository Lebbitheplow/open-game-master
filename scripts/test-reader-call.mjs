// The per-turn readers (the claims read, the hand-off read, the parting read,
// the NPC state guard, the read of a player's words) are small calls that
// answer one JSON object, and each fails open: a read that finds nothing
// lets the narration stand. So an empty reply cost the table the check: a
// roll the narrator asked for in prose was told and never made (audit
// 2026-12-06, D1). They also ran unstreamed with no reply cap under the
// eight-minute arc timeout, so a runaway reader held the turn that long (D9).
// All five now go through one call (src/lib/dm/reader-call.ts): capped, on
// the transport's own timeout, asked once more when the reply holds no
// answer and was not cut at its cap, and read from reasoning_content when
// the answer was left there.
//
// The backend is a stubbed fetch; the model's name picks how the readers are
// answered:
// - good: the answer, in content;
// - blank-once: an empty reply the first time a request is seen, the answer
//   the second;
// - reasoning: content "", the answer in reasoning_content;
// - capped: half an answer, cut at the cap (finish "length");
// - silent: an empty reply every time.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { openWorld } from "./lib/enforce-world.mjs";

process.env.OPENAI_COMPAT_CONTEXT = "65536";
process.env.DM_TURN_WARMUP = "0";

const READER = "You read one passage of a tabletop RPG game master's narration";
const PARTING = "You read what the players at a tabletop RPG table just said";
const STATE = "You compare a game master's narration with the server's record";
const WORDS = "You read what a tabletop RPG player wrote for their own character";

function kindOf(body) {
  const first = String(body.messages?.[0]?.content ?? "");
  const second = String(body.messages?.[1]?.content ?? "");
  if (first.startsWith(READER)) return second.startsWith("Ask: item\n") ? "items" : "claims";
  if (first.startsWith(PARTING)) return "parting";
  if (first.startsWith(STATE)) return "npc_state";
  if (first.startsWith(WORDS)) return "player_word";
  return "story";
}

// What each reader is answered with when it is answered.
const answers = {
  claims: { claims: [] },
  items: { claims: [] },
  parting: { who: [], done: false },
  npc_state: { clashes: [], unrecorded: [] },
  player_word: { acts: true, holds: false, declines: false, ends: false },
};
const seen = [];
const asked = new Set();
let story = [];

const whole = (message, finish = "stop") => Response.json({ choices: [{ index: 0, finish_reason: finish, message: { role: "assistant", ...message } }] });
const sse = (text) =>
  new Response(
    [{ choices: [{ delta: { content: text } }] }, { choices: [{ delta: {}, finish_reason: "stop" }] }].map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n",
    { status: 200, headers: { "Content-Type": "text/event-stream" } },
  );

globalThis.fetch = async (url, init) => {
  if (!new URL(String(url)).pathname.endsWith("/chat/completions")) {
    return new Response("Not Found", { status: 404 });
  }
  const body = JSON.parse(init.body);
  const kind = kindOf(body);
  seen.push({ kind, body });
  if (kind === "story") {
    const text = story.shift() ?? "The moment settles.";
    return body.stream ? sse(text) : whole({ content: text });
  }
  const answer = JSON.stringify(answers[kind]);
  const mode = String(body.model);
  const key = createHash("sha1").update(JSON.stringify(body.messages)).digest("hex");
  const again = asked.has(key);
  asked.add(key);
  if (mode === "silent" || (mode === "blank-once" && !again)) return whole({ content: "" });
  if (mode === "reasoning") return whole({ content: "", reasoning_content: `The passage asks for nothing else. ${answer}` });
  if (mode === "capped") return whole({ content: answer.slice(0, Math.ceil(answer.length / 2)) }, "length");
  return whole({ content: answer });
};

const world = await openWorld({ campaign: { maxPlayers: 6 }, gameSettings: { ttsEnabled: false, narrationGuard: true } });
const campaigns = await import("../src/lib/db/campaigns.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const messages = await import("../src/lib/db/messages.ts");
const { startDmTurn } = await import("../src/lib/dm/turn.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { DEFAULT_STORY_SETTINGS } = await import("../src/lib/defaults.ts");
const { askReader } = await import("../src/lib/dm/reader-call.ts");
const { READER_REPLY_TOKENS, readerAnswer, readerCallOptions, worthAskingAgain } = await import("../src/lib/dm/reader-call-logic.ts");
const { readWords } = await import("../src/lib/dm/player-word-read.ts");

let passed = 0;
const ok = (name) => {
  passed += 1;
  console.log(`ok: ${name}`);
};

{
  const readable = (text) => text.includes("{");
  assert.equal(readerAnswer({ content: '{"claims":[]}' }, readable), '{"claims":[]}');
  assert.equal(readerAnswer({ content: "", reasoning_content: 'So: {"claims":[]}' }, readable), 'So: {"claims":[]}', "an answer left in the reasoning is read there");
  assert.equal(readerAnswer({ content: "Nothing to report.", reasoning_content: '{"claims":[]}' }, readable), null, "a reply that says something else is not replaced by its reasoning");
  assert.equal(readerAnswer({ content: "", reasoning_content: "Let me think." }, readable), null);
  assert.equal(readerAnswer({ content: "" }, readable), null);
  assert.equal(readerAnswer(undefined, readable), null);
  assert.equal(worthAskingAgain("stop", false), true);
  assert.equal(worthAskingAgain(undefined, false), true);
  assert.equal(worthAskingAgain("length", false), false, "a reply cut at its cap would be cut again");
  assert.equal(worthAskingAgain("stop", true), false, "an agent program's reply is its answer");
  ok("where a reader's answer is looked for, and when it is asked once more");
}

{
  const options = readerCallOptions({ task: "claims" });
  assert.equal(options.timeoutMs, undefined, "no timeout of its own: the transport's, as a story call's, not the eight-minute arc timeout");
  assert.equal(options.maxOutputTokens, READER_REPLY_TOKENS);
  assert.equal(options.thinking, false);
  assert.equal(options.temperature, 0);
  // The claims reader's largest answer: its schema's 40 claims
  // (claims-logic.ts replySchema), each a speaker line with a quoted
  // sentence, beside the 1,024 tokens of reasoning the app's own
  // llama-server preset allows before the answer.
  const fullAnswer = JSON.stringify({ claims: Array.from({ length: 40 }, (_, index) => ({ kind: "speaker", ref: `n${index + 1}`, quote: "Leave that be, and mind the ledger while you are at it, or the reeve hears of this before nightfall." })) });
  assert.ok(Math.ceil(fullAnswer.length / 4) + 1_024 <= READER_REPLY_TOKENS, `a full claims answer (${Math.ceil(fullAnswer.length / 4)} tokens) fits the cap beside the reasoning`);
  assert.ok(READER_REPLY_TOKENS <= 4_096, "and a runaway reader is cut well short of the backend's 16,384");
  ok("a reader's call is capped to what its largest answer needs and keeps no eight-minute timeout");
}

const settingsFor = (model) => ({ ...DEFAULT_STORY_SETTINGS, textProvider: "custom", customBaseUrl: "https://reader.test/v1", customModel: model, customApiKey: "test-key" });
const reading = [
  { role: "system", content: `${READER}.` },
  { role: "user", content: "Narration:\nThe rain keeps on." },
];
const holdsClaims = (text) => text.includes('"claims"');

{
  seen.length = 0;
  assert.equal(await askReader(settingsFor("good"), reading, { task: "claims" }, holdsClaims), '{"claims":[]}');
  assert.equal(seen.length, 1, "a read that parses costs one call");
  assert.equal(seen[0].body.max_tokens, READER_REPLY_TOKENS);
  assert.equal(seen[0].body.stream, undefined);
  ok("a reader that answers is asked once, with its reply capped");
}

{
  seen.length = 0;
  asked.clear();
  assert.equal(await askReader(settingsFor("blank-once"), reading, { task: "claims" }, holdsClaims), '{"claims":[]}');
  assert.equal(seen.length, 2, "asked once more");
  assert.deepEqual(seen[1].body, seen[0].body, "the same request, so the server's cache of the prompt holds");
  ok("an empty reader reply is asked once more with the same request");
}

{
  seen.length = 0;
  const reply = await askReader(settingsFor("reasoning"), reading, { task: "claims" }, holdsClaims);
  assert.match(reply, /\{"claims":\[\]\}$/);
  assert.equal(seen.length, 1, "nothing is asked again when the answer is in the reasoning");
  ok("an answer the server left in reasoning_content is read from there");
}

{
  seen.length = 0;
  const reply = await askReader(settingsFor("capped"), reading, { task: "claims" }, (text) => text.endsWith("}"));
  assert.equal(reply, '{"claim', "the cut reply is the reader's to call unreadable");
  assert.equal(seen.length, 1, "a reply cut at its cap is not asked again");
  seen.length = 0;
  asked.clear();
  assert.equal(await askReader(settingsFor("silent"), reading, { task: "claims" }, holdsClaims), "");
  assert.equal(seen.length, 2, "one more ask and no more");
  ok("a reply cut at its cap is not asked again, and a reader that stays silent is asked twice in all");
}

// A whole turn at a table: the narrator asks for a save in words and calls
// nothing. The claims reader's answer is what makes the server roll it.
getDatabase().prepare(`UPDATE users SET is_admin = 1 WHERE id = ?`).run(world.owner.id);
const avery = world.addHero({ name: "Avery", class: "fighter", level: 3, abilities: { wis: 10 }, maxHp: 30 });
world.addHero({ name: "Kara", class: "rogue", level: 3, maxHp: 24 });
const ASK = "Avery, make a Wisdom saving throw, DC 13.";
answers.claims = { claims: [{ kind: "roll_ask", character: avery.id, check: "save", ability: "wis", dc: 13, quote: ASK }] };

async function turn(model, line, replies) {
  campaigns.updateStorySettings(world.campaignId, { textProvider: "custom", customBaseUrl: "http://127.0.0.1:9/v1", customModel: model, imageGenerationEnabled: false, autoImages: false });
  globalThis.__odmReaderReplies?.clear();
  globalThis.__odmItemReadings?.clear();
  seen.length = 0;
  asked.clear();
  story = [...replies];
  const seq = campaigns.allocateSeq(world.campaignId);
  messages.insertCampaignMessage({ campaignId: world.campaignId, seq, authorType: "player", userId: avery.userId, characterId: avery.id, content: line });
  const before = listRecentRolls(world.campaignId, 500).length;
  await startDmTurn(world.campaignId);
  const count = (kind) => seen.filter((entry) => entry.kind === kind).length;
  return { rolls: listRecentRolls(world.campaignId, 500).length - before, calls: seen.length, claims: count("claims"), items: count("items"), parting: count("parting") };
}

{
  const good = await turn("good", "I slip off alone to the study and open the black book.", [`A cold whisper presses at the edge of thought. ${ASK}`, "The whisper fades."]);
  assert.equal(good.rolls, 1, "the reader's claim has the server make the roll");
  const readers = seen.filter((entry) => entry.kind !== "story");
  assert.deepEqual([...new Set(readers.map((entry) => entry.kind))].sort(), ["claims", "items", "parting"], "the turn's three reads");
  for (const entry of readers) {
    assert.equal(entry.body.max_tokens, READER_REPLY_TOKENS, `${entry.kind}: the read is capped`);
  }

  const blank = await turn("blank-once", "I slip off alone to the study and open the red book.", [`The red cover is warm under the hand, and something behind the eyes pushes back. ${ASK}`, "The warmth drains from the cover."]);
  assert.equal(blank.rolls, 1, "an empty first reply no longer loses the roll");
  assert.deepEqual(
    [blank.claims, blank.items, blank.parting],
    [good.claims * 2, good.items * 2, good.parting * 2],
    "each read came back empty once and was asked once more",
  );

  const reasoning = await turn("reasoning", "I slip off alone to the study and open the grey book.", [`Grey dust lifts from the pages and hangs there, humming a single low note. ${ASK}`, "The dust settles on the floorboards."]);
  assert.equal(reasoning.rolls, 1, "the claim is read out of reasoning_content");
  assert.equal(reasoning.calls, good.calls, "with no call more than a turn whose reader answers in content");
  ok("a roll the narrator asked for in prose is made when the claims reader's first reply is empty, or its answer is in reasoning_content");
}

{
  // The read of a player's words (a table that does not play in English)
  // shares the call.
  const campaign = { ...world.campaign(), settings: { ...world.campaign().settings, customModel: "blank-once" } };
  seen.length = 0;
  asked.clear();
  assert.deepEqual(await readWords(campaign, "Ich greife den Goblin an."), { acts: true, holds: false, declines: false, ends: false, looks: false });
  assert.equal(seen.filter((entry) => entry.kind === "player_word").length, 2);
  assert.equal(seen[0].body.max_tokens, READER_REPLY_TOKENS);
  ok("the read of a player's words is asked once more after an empty reply");
}

world.close();
console.log(`${passed} checks passed`);
