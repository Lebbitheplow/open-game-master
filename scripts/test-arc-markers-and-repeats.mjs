// Issues 941 and 942, both from Qwen3.6-35B on a desktop world:
// - 941: a scene ended on the story arc's bookkeeping, "[waypoint=3]" and
//   "The [NOW] beat is complete.", copied out of the GM's secret arc block;
// - 942: after two rolls the tools-closed narration was, word for word, the
//   GM's passage from four replies back (the loot of a body searched long
//   before), and one of the rolls was a custom "1d20+3" for "Dexterity
//   (Physical)" that read nothing of the sheet.
// The texts below are the reporter's, from the reports' transcripts. Pure
// helpers first, then the real turn machine against a fake
// OpenAI-compatible server on a throwaway database.
//
// Usage: node scripts/test-arc-markers-and-repeats.mjs
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";
import { answerReader, isReaderRequest } from "./lib/claims-reader.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-arc-repeat-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.OPENAI_COMPAT_CONTEXT = "65536";

register("./lib/register-alias.mjs", import.meta.url);

const { ARC_MARKER } = await import("../src/lib/dm/tool-text.ts");
const { withoutAsides } = await import("../src/lib/dm/claims-logic.ts");
const { freshPartOfRepeat, repeatsEarlierNarration, tableNarrationParts, withoutToolTalk } = await import("../src/lib/dm/narration-tidy-logic.ts");
const { createStreamingArtifactFilter } = await import("../src/lib/story-prompt.ts");
const { customRollIsCheck } = await import("../src/lib/dm/rolls.ts");
const { buildOneShotDirective } = await import("../src/lib/dm/director-logic.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, setCampaignStatus, updateStorySettings, allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { getDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { DECIDE_NOW_NOTE } = await import("../src/lib/dm/model-tuning-logic.ts");
const { startDmTurn, MAX_MODEL_CALLS } = await import("../src/lib/dm/turn.ts");

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
};

// Issue 941's last GM passage, as the table read it.
const JOURNAL_SCENE =
  "With the journal secured and the survivor walking close behind, you stand in the moonlit chamber. The sealed door is open, the journal is in your hands, and the temple stretches out before you.\n\n[waypoint=3]\n\nThe [NOW] beat is complete. What do you do next?";
const JOURNAL_CLEAN =
  "With the journal secured and the survivor walking close behind, you stand in the moonlit chamber. The sealed door is open, the journal is in your hands, and the temple stretches out before you.\n\nWhat do you do next?";
// Issue 942: the passage the rescue wrote again, and the three after it.
const LOOT =
  "You crouch beside the massive corpse, your fingers working through the tattered leathers and heavy cloak. The Butcher's hands are calloused and stained with old blood. You find a heavy iron key tucked inside a leather pouch at his belt.\n\nThe key is old, rusted, and heavy, clearly meant for a lock of significant size. You also find a few copper pieces, a pouch of dried meat, and a crude map of the temple grounds, marked with several X's leading toward the sealed door.\n\nThe key glints in the moonlight as you hold it up. The sealed door at the end of the corridor awaits.\n\nWhat do you do next?";
const DOOR =
  "You slide the heavy iron key into the rusted lock. It meets resistance for a moment, then turns with a grinding screech that echoes through the corridor. In the center stands a stone pedestal, and on it rests a single, unassuming object: a leather-bound journal.";
const PLEA =
  "\"I can't go back to the village,\" he says, his voice trembling. The journal sits heavy in your hand, its pages fluttering in the draft. The survivor waits, hope and fear warring in his expression.";
const DEAL =
  "The survivor nods eagerly, relief washing over his face. He steps closer, still clutching his crude knife, his eyes scanning the shadows of the corridor. You hold the journal, feeling its worn cover beneath your fingers.";
const NARRATION =
  "The journal's last pages are a list of names in a cramped hand, each one crossed out but the final three. A loose page slips free and drifts to the stone. What do you do?";

// What a rescue adds after an earlier passage said again.
const AFTER_LOOT = "Behind you the survivor stirs, and somewhere above the temple's old bell gives one dull note that no wind could have rung.";

// Issue 1095's passage, as the table read it: the beat's end noted in bold
// where the complete_beat call belonged, the secret plan's line word for word.
const LEDGER_OPEN =
  "She steps forward and presses a soot-stained ledger into your hands. It's charred at the edges but legible. \"It lists who they sold to. Names, dates, prices.\"";
const LEDGER_CLOSE = "The wind howls through the ruined courtyard, carrying the scent of ash. You have the evidence. Now you need to decide how to proceed.";
const LEDGER_SCENE = `${LEDGER_OPEN}\n\n**Beat Complete: Jason hears of a bandit lord who burned his village.**\n\n${LEDGER_CLOSE}`;
const LEDGER_CLEAN = `${LEDGER_OPEN}\n\n${LEDGER_CLOSE}`;

// ---- the pure helpers --------------------------------------------------------
await check("the arc's markers are found, and story brackets are not", () => {
  for (const marked of ["[waypoint=3]", "The [NOW] beat is complete.", "[ahead] the gate", "waypoint 2 is done", "waypoint: 3", "1. [x] Find the key"]) {
    assert.ok(ARC_MARKER.test(marked), marked);
  }
  for (const story of ["A [faded] sign hangs crooked.", "The next waypoint on the old road is a ruined tower.", "Now is the time.", "\"[Now] then,\" she says"]) {
    assert.equal(ARC_MARKER.test(story), false, story);
  }
});

await check("a sentence holding an arc marker is cut from the reply, at any table", () => {
  for (const language of ["english", "italian"]) {
    // A cut leaves the next sentence's own space at the line's start; the
    // turn's tidy takes it (the turn checks below read the posted text).
    assert.equal(withoutAsides(JOURNAL_SCENE, [], language).replace(/^[ \t]+/gm, "").trim(), JOURNAL_CLEAN);
  }
  // A reply that was only the bookkeeping keeps nothing.
  assert.equal(withoutAsides("[waypoint=3]\n\nThe [NOW] beat is complete.", [], "english"), "");
});

await check("the turn's tidy cuts the same sentences (a reroll, a continued scene)", () => {
  assert.equal(withoutToolTalk(JOURNAL_SCENE).trim(), JOURNAL_CLEAN);
  assert.deepEqual(tableNarrationParts([JOURNAL_SCENE], [], "english"), [JOURNAL_CLEAN]);
});

await check("issue 1095: a beat's end noted in the story is an arc marker, however it is capitalised, and a beat in the story is not", () => {
  for (const marked of ["**Beat Complete: Jason hears of a bandit lord who burned his village.**", "Beat complete.", "(beat 2 completed)", "BEAT COMPLETE: the ledger", "The beat is complete.", "This is the twist [ev2] coming due."]) {
    assert.ok(ARC_MARKER.test(marked), marked);
  }
  for (const story of ["The drummer's beat complete with a flourish rolls on.", "You beat complete strangers at dice.", "Her heart skips a beat, complete silence after.", "The watch walks its beat, completely unaware."]) {
    assert.equal(ARC_MARKER.test(story), false, story);
  }
});

await check("issue 1095: the note is cut whole, and the bold marks it stood in do not stay behind on a line of their own", () => {
  assert.deepEqual(tableNarrationParts([LEDGER_SCENE], ["Jason"], "english"), [LEDGER_CLEAN]);
  for (const language of ["english", "italian"]) {
    assert.deepEqual(tableNarrationParts([withoutAsides(LEDGER_SCENE, [], language)], ["Jason"], language), [LEDGER_CLEAN], language);
  }
  // A rule across the page is three marks or more, and stays; so does emphasis around words.
  assert.deepEqual(tableNarrationParts(["The gate.\n\n***\n\nThe **old** road."], [], "english"), ["The gate.\n\n***\n\nThe **old** road."]);
});

await check("the draft never shows a bracketed arc marker as it streams", () => {
  const filter = createStreamingArtifactFilter();
  const chunks = ["The temple stretches out before you.\n\n[way", "point=3]\n\nThe [N", "OW] beat is complete."];
  const streamed = chunks.map((chunk) => filter.push(chunk)).join("") + filter.flush();
  assert.ok(!/\[waypoint|\[NOW\]/.test(streamed), streamed);
});

await check("issue 1095: nor a planned event's id", () => {
  const filter = createStreamingArtifactFilter();
  const streamed = ["Captain Mira looks up [e", "v1] from the fire."].map((chunk) => filter.push(chunk)).join("") + filter.flush();
  assert.ok(!/\[ev\d/.test(streamed), streamed);
});

await check("an earlier passage said again is found, not only the newest", () => {
  const recent = [LOOT, DOOR, PLEA, DEAL];
  assert.equal(repeatsEarlierNarration(LOOT, recent), true);
  assert.equal(repeatsEarlierNarration(NARRATION, recent), false);
  // A reply that shares one line with a passage is new.
  assert.equal(repeatsEarlierNarration(`${NARRATION} The key glints in the moonlight as you hold it up.`, recent), false);
});

await check("a custom d20 that is a check is told apart from a table roll", () => {
  assert.equal(customRollIsCheck({ kind: "custom", expression: "1d20+3", reason: "Dexterity (Physical)" }), true);
  assert.equal(customRollIsCheck({ kind: "custom", expression: "1d20", reason: "Dexterity (Physical)" }), true);
  assert.equal(customRollIsCheck({ kind: "custom", expression: "1d20 - 1", reason: "dodge the falling stones" }), true);
  assert.equal(customRollIsCheck({ kind: "custom", expression: "1d20", reason: "Sleight of Hand to palm the key" }), true);
  assert.equal(customRollIsCheck({ kind: "custom", expression: "1d20", reason: "which trinket is in the pouch" }), false);
  assert.equal(customRollIsCheck({ kind: "custom", expression: "2d6+1", reason: "Dexterity" }), false);
  assert.equal(customRollIsCheck({ kind: "damage", expression: "1d20+3", reason: "falling" }), false);
  assert.equal(customRollIsCheck({ kind: "custom", expression: "1d100", reason: "wild table" }), false);
});

await check("the Combat cue starts a fight on the board", () => {
  assert.match(buildOneShotDirective("combat"), /start_encounter/);
});

// ---- the turn machine ----------------------------------------------------------
const lead = createUser(`lead${randomBytes(3).toString("hex")}`, "x", { isAdmin: true });
let script = [];
let calls = 0;
let requests = [];
let sheetId = "";
// Varied, so the loop guard leaves it be: a thought that ran on, not one that
// went round.
const thought = (length, from = 0) =>
  Array.from({ length }, (_, i) => `Thought ${from + i}: the ${["gate", "hinge", "rust", "draft", "drip", "stone", "moss", "key"][i]} matters ${(from + i) * 7} ways, and is it told before the roll or after? `).join("");
function sse(res, deltas, finish = "stop") {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  for (const delta of deltas) {
    res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
  }
  res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: finish }] })}\n\n`);
  res.end("data: [DONE]\n\n");
}
const toolCall = (name, args) => ({
  tool_calls: [{ index: 0, id: `call_${name}_${calls}`, type: "function", function: { name, arguments: JSON.stringify(args) } }],
});
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    if (!req.url.endsWith("/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (isReaderRequest(body)) {
      answerReader(res);
      return;
    }
    requests.push(body);
    const reply = script[calls] ?? "narrate";
    if (reply === "empty") {
      sse(res, []);
    } else if (reply === "loot") {
      sse(res, [{ content: LOOT }]);
    } else if (reply === "loot-roll") {
      sse(res, [{ content: `${LOOT}\n\n[roll:perception]` }]);
    } else if (reply === "journal") {
      sse(res, [{ content: JOURNAL_SCENE }]);
    } else if (reply === "ledger") {
      sse(res, [{ content: LEDGER_SCENE }]);
    } else if (reply === "loot-and-more") {
      sse(res, [{ content: `${LOOT}\n\n${AFTER_LOOT}` }]);
    } else if (reply === "cut-mid-thought") {
      sse(res, [{ reasoning_content: thought(8) }], "length");
    } else if (reply === "thinks-on") {
      sse(res, Array.from({ length: 40 }, (_, i) => ({ reasoning_content: thought(8, i * 8) })));
    } else if (reply === "unknown-tool") {
      sse(res, [toolCall("dance_wildly", { style: "jig" })]);
    } else if (reply === "custom-dex") {
      sse(res, [toolCall("request_roll", { characterId: sheetId, kind: "custom", expression: "1d20+3", reason: "Dexterity (Physical)" })]);
    } else if (reply === "trinket") {
      sse(res, [toolCall("request_roll", { characterId: sheetId, kind: "custom", expression: "1d20", reason: "which trinket is in the pouch" })]);
    } else {
      sse(res, [{ content: NARRATION }]);
    }
    calls += 1;
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;

function table(title, earlier) {
  const campaign = createCampaign(lead.id, {
    title,
    description: "A test of the arc markers and earlier passages.",
    theme: "ruined temple",
    maxPlayers: 2,
    startingLevel: 1,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false },
  });
  updateStorySettings(campaign.id, {
    textProvider: "custom",
    customBaseUrl: baseUrl,
    customModel: "fake",
    imageGenerationEnabled: false,
    autoImages: false,
  });
  setCampaignStatus(campaign.id, "active");
  const sheet = createSheet(
    campaign.id,
    lead.id,
    1,
    createSheetSchema.parse({
      name: "Jason",
      race: "human",
      class: "fighter",
      abilities: { str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 10 },
      maxHp: 12,
      ac: 16,
      hitDice: { die: "d10", total: 1, spent: 0 },
      proficiencies: { saves: ["str", "con"], skills: ["athletics"], languages: ["common"], tools: [], armor: [], weapons: [] },
    }),
  );
  sheetId = sheet.id;
  for (const passage of earlier) {
    insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "player", userId: lead.id, characterId: sheet.id, content: "I go on." });
    insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "dm", content: passage, speech: [] });
  }
  insertCampaignMessage({
    campaignId: campaign.id,
    seq: allocateSeq(campaign.id),
    authorType: "player",
    userId: lead.id,
    characterId: sheet.id,
    content: "Before progressing, I look in the journal in case there's something I need to be aware of that's ahead of us.",
  });
  return campaign;
}

async function run(title, replies, earlier = [LOOT, DOOR, PLEA, DEAL]) {
  script = replies;
  calls = 0;
  requests = [];
  const campaign = table(title, earlier);
  await startDmTurn(campaign.id);
  const messages = listRecentMessages(campaign.id, 40);
  const dm = messages.filter((m) => m.authorType === "dm");
  return { campaign, newest: dm.at(-1)?.content ?? "", dm, messages, calls, requests };
}
const asked = (request, pattern) => request.messages.some((m) => m.role === "user" && pattern.test(String(m.content)));
const toolResults = (request) => new Map(request.messages.filter((m) => m.role === "tool").map((m) => [m.tool_call_id, JSON.parse(m.content)]));

await check("issue 941: a reply that ticks the arc in words is sent back once to make the calls", async () => {
  const result = await run("Arc markers", ["journal", "narrate"]);
  assert.equal(result.newest, NARRATION);
  assert.equal(result.calls, 2);
  const told = result.requests[1].messages.at(-1).content;
  assert.match(told, /story arc's bookkeeping/);
  assert.match(told, /"\[waypoint=3\]"/, "the model is shown its own marked sentence");
  assert.match(told, /grant_item for a thing gained/);
  assert.match(told, /complete_beat/);
});

await check("issue 941: a second reply with the markers reaches the table without them", async () => {
  const result = await run("Arc markers twice", ["journal", "journal"]);
  assert.equal(result.calls, 2, "sent back once, not in a loop");
  assert.equal(result.newest, JOURNAL_CLEAN);
});

await check("issue 1095: a reply that notes the beat's end in words is sent back once to call complete_beat, shown its own note", async () => {
  const result = await run("Beat note", ["ledger", "narrate"]);
  assert.equal(result.newest, NARRATION);
  assert.equal(result.calls, 2);
  const told = result.requests[1].messages.at(-1).content;
  assert.match(told, /story arc's bookkeeping/);
  assert.match(told, /Beat Complete: Jason hears of a bandit lord who burned his village\./, "the model is shown its own note");
  assert.match(told, /a beat ends only with complete_beat/);
});

await check("issue 1095: a second reply with the note reaches the table without it", async () => {
  const result = await run("Beat note twice", ["ledger", "ledger"]);
  assert.equal(result.calls, 2, "sent back once, not in a loop");
  assert.equal(result.newest, LEDGER_CLEAN);
});

await check("issue 942: a passage from four replies back is sent back once, not posted", async () => {
  const result = await run("Earlier passage", ["loot", "narrate"]);
  assert.equal(result.newest, NARRATION);
  assert.equal(result.calls, 2);
  assert.ok(asked(result.requests[1], /repeats one of your earlier narrations/), "the second call says why");
});

await check("issue 942: the tools-closed narration that copies an earlier passage is asked once more, told so", async () => {
  const result = await run("Rescue copies", ["empty", "empty", "loot", "narrate"]);
  assert.equal(result.newest, NARRATION, `got: ${result.newest}`);
  assert.equal(result.calls, 4);
  assert.ok(asked(result.requests[3], /repeated one of your earlier narrations almost word for word/), "the second rescue says why");
  assert.equal(result.dm.filter((m) => m.content === LOOT).length, 1, "the copy was never posted");
});

await check("freshPartOfRepeat keeps a new tail of a copy and nothing of a whole copy", () => {
  const tail = "Du schließt die Tür der Scheune hinter dir ab, und der Riegel fällt mit einem dumpfen Klack in die Halterung, während draußen der Wind auffrischt.";
  assert.equal(freshPartOfRepeat(LOOT, [LOOT]), "");
  assert.equal(freshPartOfRepeat(`${LOOT}\n\n${tail}`, [LOOT]), tail);
  assert.equal(freshPartOfRepeat(`${LOOT}\n\nKurz.`, [LOOT]), "");
});

await check("a rescue that copies twice is no error for the player: the copy is never posted and the table reads a plain line, the turn done", async () => {
  const result = await run("Rescue copies twice", ["empty", "empty", "loot", "loot"]);
  assert.equal(result.calls, 4, "one more ask, no loop");
  assert.equal(result.dm.filter((m) => m.content === LOOT).length, 1, "the copy was never posted");
  assert.ok(!result.messages.some((m) => m.authorType === "system" && /repeated an earlier passage|ran into a problem/.test(m.content)), "no error banner for a repeat");
  assert.ok(result.dm.length > 4 && result.newest.trim().length > 0 && result.newest !== LOOT, `the table is answered: ${result.newest}`);
});

await check("a copy a correction held back is not posted either when the rescue copies too", async () => {
  const result = await run("Held copy", ["loot-roll", "empty", "empty", "loot", "loot"]);
  assert.ok(asked(result.requests[1], /wrote a roll as text/), "the first copy was held back for its written roll");
  assert.equal(result.calls, 5, "no call beyond the rescue's second ask");
  assert.equal(result.dm.length, 5, "the turn is answered");
  assert.ok(!result.newest.includes("The key glints in the moonlight"), `got: ${result.newest}`);
  assert.ok(result.newest.trim().length > 0, "with a line of its own");
});

// The rescue beside the first draft a correction held back and the thinking
// cap: each has its own way to answer a turn that came back empty, and the
// table reads one of them, once.
const postedNow = (result) => result.dm.slice(4).map((m) => m.content).join("\n\n");
const once = (whole, part) => assert.equal(whole.split(part).length - 1, 1, `not told once: ${part.slice(0, 40)}`);

// The draft sent back for its calls alone stands while they are asked for
// (full epic run 2027-01-01, #9): an empty answer leaves it, and costs no more.
await check("a draft asked only for the calls behind it stands when the answer is empty, once, with no call more", async () => {
  const result = await run("Draft, then nothing", ["journal", "empty"]);
  assert.equal(result.calls, 2, "the standing draft cost a call");
  assert.equal(postedNow(result), JOURNAL_CLEAN, "the table does not read the draft, and only it");
});

// Another call than the ones asked for takes the draft back, to be told again
// from that call's result.
await check("a rescue that only copies leaves the held-back draft standing, once, with no call more", async () => {
  const result = await run("Draft, then copies", ["journal", "unknown-tool", "loot", "loot", "loot"]);
  assert.equal(result.calls, 5, "the held-back draft cost a call");
  assert.equal(postedNow(result), JOURNAL_CLEAN, "the table does not read the draft, and only it");
});

await check("the new part of a rescue's second copy and the held-back draft are each told once, the copy never", async () => {
  const result = await run("Draft, then a copy with more", ["journal", "unknown-tool", "loot", "loot", "loot-and-more"]);
  assert.equal(result.calls, 5);
  const posted = postedNow(result);
  once(posted, AFTER_LOOT);
  assert.ok(posted.split("With the journal secured").length <= 2, "the draft is told twice");
  assert.ok(!posted.includes("You crouch beside the massive corpse"), "the copy was posted");
});

await check("a reply cut mid-thought, then a draft held back, then a rescue that copies: one narration, no call more than each asks", async () => {
  const result = await run("Cap, draft, copy", ["cut-mid-thought", "journal", "unknown-tool", "loot", "narrate"]);
  assert.equal(result.calls, 5);
  const posted = postedNow(result);
  once(posted, NARRATION);
  assert.ok(posted.split("With the journal secured").length <= 2, "the draft is told twice");
  assert.ok(!posted.includes("You crouch beside the massive corpse"), "the copy was posted");
});

await check("a rescue that thinks past the cap is cut and decides, and its copy is still asked for anew", async () => {
  const result = await run("Rescue thinks on", ["empty", "empty", "thinks-on", "loot", "narrate"]);
  assert.equal(postedNow(result), NARRATION);
  assert.equal(result.calls, 5, "one ask for the thought, one for the copy");
  assert.ok(asked(result.requests[4], /repeated one of your earlier narrations/), "the copy was not named");
  assert.equal(result.requests[4].messages.filter((m) => m.content === DECIDE_NOW_NOTE).length, 1, "the note to decide is not there once");
});

await check("issue 942: a forced last call that copies an earlier passage gets the narration asked for anew", async () => {
  const result = await run("Last call copies", [...Array(MAX_MODEL_CALLS - 1).fill("unknown-tool"), "loot", "narrate"]);
  assert.equal(result.requests[MAX_MODEL_CALLS - 1].tool_choice, "none", "the copy was the forced last call");
  assert.equal(result.newest, NARRATION, `got: ${result.newest}`);
  assert.ok(asked(result.requests[MAX_MODEL_CALLS], /repeated one of your earlier narrations/));
});

await check("issue 942: a custom d20 check for a party character is refused and nothing is rolled", async () => {
  const result = await run("Custom check", ["custom-dex", "narrate"]);
  const answer = toolResults(result.requests[1]).get("call_request_roll_0");
  assert.match(answer?.error ?? "", /rolls it from their sheet/);
  assert.equal(answer?.retry, true);
  assert.equal(listRecentRolls(result.campaign.id).length, 0, "no roll was made");
});

await check("a bare d20 to roll on a table still rolls", async () => {
  const result = await run("Table roll", ["trinket", "narrate"]);
  const answer = toolResults(result.requests[1]).get("call_request_roll_0");
  assert.equal(answer?.error, undefined, JSON.stringify(answer));
  assert.equal(listRecentRolls(result.campaign.id).length, 1);
});

server.close();
removeTempDir(dir);
console.log(`PASS: ${passed} checks: the arc's markers never reach the table, earlier passages are not posted again, a custom d20 check is refused.`);
