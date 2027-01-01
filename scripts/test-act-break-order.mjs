// What an act break runs, and when. In a full epic campaign the "End of Act"
// card stood alone for three and a half minutes: the recap, the level and the
// hoard waited behind the plan's refresh, the course check and the whole next
// act, one call after another on a model server with slots to spare (epic run
// 2027-01-01, #46). The plan is that run's own shape of an act played out.
//
// 1. pure: which slot a second helper call takes, and when there is none;
// 2. on a server that says it has the slots, the act's recap is written beside
//    the refresh and the quest check beside the course check, never on a
//    turn's slot, and both of what they write is kept;
// 3. on one that does not, one call at a time, the recap first;
// 4. either way the table reads the act's end before the next act is planned,
//    once, with its level; and a saga the course check then ends is still told.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-act-break-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.OPENAI_COMPAT_CONTEXT = "32768";
process.env.TTS_PROVIDER ??= "off";
register("./lib/register-alias.mjs", import.meta.url);

const { besideSlotFor, turnSlotFor } = await import("../src/lib/dm/prompt-snapshot-logic.ts");
const { sideBySide, sideOfWork } = await import("../src/lib/dm/side-by-side.ts");
const { actRecapFor, normalizeStoryArc, sagaComplete } = await import("../src/lib/dm/arc-logic.ts");

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`ok: ${name}`);
}
const text = (value) => JSON.stringify(value);

// ---- pure: the slots ------------------------------------------------------------------
{
  assert.deepEqual([1, 2].flatMap((total) => [besideSlotFor(total, "first"), besideSlotFor(total, "second")]), [null, null, null, null], "one slot, or one beside the turns': nothing runs beside anything");
  for (const total of [3, 4, 6]) {
    const pair = [besideSlotFor(total, "first"), besideSlotFor(total, "second")];
    assert.deepEqual(pair, [total - 1, total - 2], "two calls at once are on two slots");
    assert.ok(![0, 1, 2, 3].some((table) => pair.includes(turnSlotFor(total, table))), "and neither is a turn's");
  }
  assert.equal(besideSlotFor(3, "second", 2), null, "with two tables at play on three slots, the second is theirs");
  ok("two pieces of work side by side take the last two slots, and only where no turn has them");

  const seen = [];
  await sideBySide(
    async () => void seen.push(`first ${sideOfWork()}`),
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      seen.push(`second ${sideOfWork()}`);
    },
  );
  assert.deepEqual(seen, ["first first", "second second"]);
  assert.equal(sideOfWork(), null, "and nothing after it is");
  ok("each of two pieces of work is known for which it is, and nothing else is");
}

// ---- a scripted model -----------------------------------------------------------------
const KINDS = [
  ["closing a chapter", "chapter"],
  ["maintain the AI GM's secret story arc", "refresh"],
  ["checking the secret story plan", "course"],
  ["has finished the current act", "detail"],
  ["closing an act", "recap"],
  ["OFF-SCREEN side", "world"],
  ["keep the quest log", "quests"],
];
const RECAP = { title: "The Drowned Quarter", recap: "You went under the lake, and the way to the chapel stands open." };
const DETAIL = {
  beats: [
    { text: "The party crosses the broken nave.", waypoints: [{ kind: "place", text: "The shattered chapel" }] },
    { text: "The ward-line starts to part.", waypoints: [{ kind: "narrative", text: "The ward is seen to fail" }] },
    { text: "The Tidefather rises through the gap.", waypoints: [{ kind: "fight", text: "The Tidefather" }] },
  ],
};
const DEFAULTS = {
  chapter: () => ({ title: "The Hall Falls Quiet", summary: "The party destroyed the Wardenless.", highlights: ["The party destroyed the Wardenless."], facts: [] }),
  refresh: () => ({ beatAnnotations: [{ beat: 3, detail: "They rowed out at dusk." }] }),
  course: () => ({ antagonist: "at large", stakes: "open", acts: [], note: "" }),
  recap: () => RECAP,
  detail: () => DETAIL,
  quests: () => ({ done: [], taken: null }),
};
// What a server of this kind was asked, in order, and how many calls were open
// at once. `meet` names two kinds neither of which is answered until both are
// in flight: a close that asks them one after another never ends, whatever the
// speed of the machine.
function modelServer({ slots = 0 } = {}) {
  const log = { requests: [], open: 0, most: 0, script: {}, meet: [], onRequest: null };
  let waiting = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const json = (status, value) => res.writeHead(status, { "Content-Type": "application/json" }).end(text(value));
      const url = new URL(req.url, "http://fake");
      if (!url.pathname.endsWith("/chat/completions")) {
        if (slots && url.pathname === "/props") {
          return json(200, { total_slots: slots, n_ctx: 65536 });
        }
        if (slots && url.pathname.startsWith("/slots/")) {
          return json(400, { error: { code: 400, message: "Invalid action", type: "invalid_request_error" } });
        }
        return json(404, {});
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const system = String(body.messages?.[0]?.content ?? "");
      const kind = KINDS.find(([words]) => system.includes(words))?.[1] ?? "other";
      log.requests.push({ kind, slot: body.id_slot });
      log.onRequest?.(kind);
      log.open += 1;
      log.most = Math.max(log.most, log.open);
      const answer = () => {
        log.open -= 1;
        const value = (log.script[kind] ?? DEFAULTS[kind] ?? (() => ({})))();
        const written = typeof value === "string" ? value : text(value);
        if (body.stream) {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          res.write(`data: ${text({ choices: [{ index: 0, delta: { content: written }, finish_reason: null }] })}\n\n`);
          res.write(`data: ${text({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
          res.end("data: [DONE]\n\n");
          return;
        }
        json(200, { choices: [{ message: { content: written }, finish_reason: "stop" }] });
      };
      const pair = log.meet.find((kinds) => kinds.includes(kind));
      if (!pair) {
        return void answer();
      }
      waiting.push({ kind, answer });
      if (pair.every((other) => waiting.some((entry) => entry.kind === other))) {
        const ready = waiting.filter((entry) => pair.includes(entry.kind));
        waiting = waiting.filter((entry) => !ready.includes(entry));
        ready.forEach((entry) => entry.answer());
      }
    });
  });
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve({ log, baseUrl: `http://127.0.0.1:${server.address().port}/v1`, close: () => server.close() })),
  );
}

const { createUser } = await import("../src/lib/db/users.ts");
const { allocateSeq, createCampaign, getCampaignById, setCampaignStatus, setStoryArc, updateStorySettings } = await import("../src/lib/db/campaigns.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { insertCampaignMessage, listMessagesPage } = await import("../src/lib/db/messages.ts");
const { ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { createQuest } = await import("../src/lib/db/quests.ts").then((quests) => ({ createQuest: quests.insertQuest }));
const { maybeCloseChapter } = await import("../src/lib/dm/chapter-close.ts");
const { chapterUpkeepSettled } = await import("../src/lib/dm/chapter-upkeep.ts");
const { askPromptSlots } = await import("../src/lib/dm/prompt-snapshot.ts");

const waypoint = (kind, words, done = true) => ({ kind, text: words, done });
// Act II played out, act III a sketch: the plan as the run's act break found it.
function playedOut() {
  return normalizeStoryArc({
    premise: "A drowned bell rings beneath Harrowmere's lake, and each night it rings somebody walks into the water.",
    stakes: "When the ward breaks, every soul on the shore walks into the water.",
    antagonist: "The Tidefather, bound beneath the drowned chapel.",
    finale: "The party decides the Tidefather's fate at the altar.",
    beats: [
      { text: "The party proves the disappearances are real and finds the undercroft.", status: "done", act: 1 },
      { text: "The drowned sailors bar the way down.", status: "done", act: 1 },
      { text: "Corl rows the party to the centre of the lake.", act: 2, status: "done", waypoints: [waypoint("place", "The drowned quarter's stone gate arch")] },
      { text: "The Wardenless is destroyed and the way to the chapel stands open.", act: 2, status: "done", waypoints: [waypoint("fight", "The Wardenless")] },
    ],
    actRecaps: [{ act: 1, sagaIndex: 1, title: "The Quiet Shore", recap: "You found the way down." }],
    saga: {
      title: "The Drowned Bell of Harrowmere",
      plannedActs: 3,
      sagaIndex: 1,
      sketches: [
        { act: 1, title: "The Quiet Shore", milestone: "The party finds the undercroft.", boss: null, allies: [], hooks: [], status: "done" },
        { act: 2, title: "The Drowned Quarter", milestone: "The party learns the rite.", boss: { name: "The Wardenless", detail: "A guardian of the hall" }, allies: [], hooks: [], status: "detailed" },
        { act: 3, title: "The Tidefather Rises", place: "The shattered chapel", milestone: "The party settles the Tidefather's fate.", boss: { name: "The Tidefather", detail: "The thing under the bell" }, allies: [], hooks: [], status: "sketch" },
      ],
      finaleBoss: { name: "The Tidefather", detail: "The thing under the bell" },
      priorSagas: [],
    },
    cast: [{ name: "Vesh", role: "Maerin's apprentice", agenda: "finish the rite" }],
    events: [],
    subArcs: [],
  });
}

const lead = createUser(`lead${randomBytes(3).toString("hex")}`, "x", { isAdmin: true });
async function table(title, model, last = []) {
  const campaign = createCampaign(lead.id, { title, description: "A test of an act break.", theme: "a drowned town", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { ttsEnabled: false } });
  updateStorySettings(campaign.id, { textProvider: "custom", customBaseUrl: model.baseUrl, customModel: "fake", imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(campaign.id, "active");
  const sheet = createSheet(campaign.id, lead.id, 1, createSheetSchema.parse({
    name: "Ilvane", race: "human", class: "wizard", abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 12, cha: 10 }, maxHp: 8, ac: 12,
    hitDice: { die: "d6", total: 1, spent: 0 },
    proficiencies: { saves: ["int", "wis"], skills: ["arcana"], languages: ["common"], tools: [], armor: [], weapons: [] },
    equipment: [],
  }));
  setStoryArc(campaign.id, playedOut());
  ensureOpenChapter(campaign.id);
  createQuest({ campaignId: campaign.id, title: "The Ferry Job", objectives: [{ id: "goal", text: "Find out what pulls people into the water", done: false }], source: "dm", visibility: "party" });
  for (let line = 0; line < 10; line += 1) {
    insertCampaignMessage({
      campaignId: campaign.id,
      seq: allocateSeq(campaign.id),
      authorType: line % 2 ? "dm" : "player",
      userId: line % 2 ? null : lead.id,
      characterId: line % 2 ? null : sheet.id,
      content: line % 2 ? "The hall is quiet, and the black water settles." : "I go on to the far door.",
    });
  }
  for (const line of last) {
    insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "dm", userId: null, characterId: null, content: line });
  }
  // What a turn asks before its first call: how many slots the server has.
  await askPromptSlots({ baseUrl: model.baseUrl, model: "fake", apiKey: "" });
  return { id: campaign.id, arc: () => getCampaignById(campaign.id).storyArc };
}
const notes = (campaignId) =>
  listMessagesPage(campaignId, 0, 500)
    .filter((message) => message.authorType === "system")
    .map((message) => message.content);
async function close(campaignId) {
  await maybeCloseChapter(campaignId, { beatCompleted: false, manual: true });
  await chapterUpkeepSettled(campaignId);
}
// The lines the table held when the next act's plan was asked for.
function notesAtPlan(game, model) {
  const at = { notes: null };
  model.log.onRequest = (kind) => {
    if (kind === "detail" && !at.notes) {
      at.notes = notes(game.id);
    }
  };
  return at;
}
const ACT_END = /^Act II, "The Drowned Quarter", comes to a close\. You went under the lake, and the way to the chapel stands open\.$/;
function toldOnce(game, before) {
  assert.equal(before.filter((line) => ACT_END.test(line)).length, 1, "the act's end is on the table before the next act is planned");
  const all = notes(game.id);
  assert.equal(all.filter((line) => /^Act II\b.*comes to a close/.test(line)).length, 1, "and told once");
  assert.equal(all.filter((line) => /^Act III, "The Tidefather Rises", begins/.test(line)).length, 1);
  const levels = all.filter((line) => /experience for a new level/i.test(line));
  assert.equal(levels.length, 1, "the act's end is a milestone");
  assert.equal(before.filter((line) => /experience for a new level/i.test(line)).length, levels.length, "the level came with the recap, once");
  const arc = game.arc();
  assert.equal(actRecapFor(arc, 2, 1).recap, RECAP.recap, "the recap is on the plan");
  assert.equal(arc.beats[2].detail, "They rowed out at dusk.", "and so is what the refresh wrote beside it");
  assert.equal(arc.beats.filter((beat) => beat.act === 3).length, 3, "and the next act");
}

const models = [];
{
  const model = await modelServer({ slots: 4 });
  models.push(model);
  const game = await table("Slots to spare", model);
  const at = notesAtPlan(game, model);
  model.log.meet = [["refresh", "recap"], ["course", "quests"]];
  await close(game.id);
  toldOnce(game, at.notes);
  assert.equal(model.log.most, 2, "two at a time, never three");
  const slotOf = (kind) => model.log.requests.find((request) => request.kind === kind).slot;
  assert.notEqual(slotOf("refresh"), slotOf("recap"), "side by side on two slots");
  assert.notEqual(slotOf("course"), slotOf("quests"));
  const turns = new Set([0, 1, 2, 3].map((ordinal) => turnSlotFor(4, ordinal)));
  assert.ok(model.log.requests.every((request) => request.slot === undefined || !turns.has(request.slot)), "no slot a table's turn is kept on is taken");
  ok("with slots to spare the recap is written beside the refresh, the quest check beside the course check, and nothing either wrote is lost");
}

for (const [name, slots] of [["a server with two slots", 2], ["a server that says nothing of slots", 0]]) {
  const model = await modelServer({ slots });
  models.push(model);
  const game = await table(name, model);
  const at = notesAtPlan(game, model);
  await close(game.id);
  toldOnce(game, at.notes);
  assert.equal(model.log.most, 1, `${name} is asked one thing at a time`);
  const order = model.log.requests.map((request) => request.kind).filter((kind) => ["recap", "refresh", "course", "detail", "quests"].includes(kind));
  assert.deepEqual([...new Set(order)], ["recap", "refresh", "course", "detail", "quests"], "the recap first: it is what the table waits for");
  ok(`${name}: one call after another, the recap first`);
}

for (const slots of [4, 0]) {
  // The course check finds the conflict settled, two acts in: the saga ends
  // with the act whose end the table has just read.
  const model = await modelServer({ slots });
  models.push(model);
  const bound = "The Tidefather is bound beneath the drowned chapel, and the chain goes slack in Ilvane's hands.";
  const saved = "The ward stands whole again, and no soul on the shore walks into the water any more.";
  const game = await table(`Settled early, ${slots} slots`, model, [`${bound} ${saved}`]);
  model.log.script.course = () => ({ antagonist: "defeated", antagonistQuote: bound, stakes: "settled", stakesQuote: saved, acts: [], note: "The Tidefather is bound again, and the lake is only a lake." });
  await close(game.id);
  const arc = game.arc();
  assert.equal(sagaComplete(arc), true);
  assert.equal(typeof arc.saga.rest?.since, "number", "a saga over rests");
  const told = notes(game.id).filter((line) => /^Act II\b.*comes to a close/.test(line));
  assert.equal(told.length, 2);
  assert.match(told[0], ACT_END);
  assert.match(told[1], /^Act II, "The Drowned Quarter", comes to a close, and with it the saga of "The Drowned Bell of Harrowmere"\. The Tidefather is bound again, and the lake is only a lake\.$/);
  assert.equal(model.log.requests.filter((request) => request.kind === "recap").length, 1, "one recap, not two");
  assert.equal(actRecapFor(arc, 2, 1).recap, RECAP.recap);
  ok(`a saga the course check ends is still told as ended, after the act's recap (${slots || "no"} slots)`);
}

for (const model of models) {
  model.close();
}
removeTempDir(dir);
console.log(`\n${passed} passed`);
