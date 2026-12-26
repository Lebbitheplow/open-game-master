// The arc keeps up with the table, chapters close in time, and the story can
// end. A full four-hero campaign (arc run of 2026-12-26) closed three
// chapters inside running fights, left beats open for hundreds of messages
// after the party had done what they were about, and announced a new saga in
// the breath that ended the old one. Its sentences and its plan are the
// fixtures here.
//
// 1. pure: the moments a close waits for;
// 2. with a database and a scripted model: a chapter held open through a
//    fight, a question and a rest, and closed when the moment ends.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-arc-keeps-up-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.OPENAI_COMPAT_CONTEXT = "32768";
process.env.TTS_PROVIDER ??= "off";
// A small cap, so a chapter reaches it in a few lines of play.
process.env.DM_CHAPTER_MAX = "40";
process.env.DM_CHAPTER_FIGHT_OVERRUN = "20";
register("./lib/register-alias.mjs", import.meta.url);

const { closeHold, holdStands } = await import("../src/lib/dm/chapter-logic.ts");
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`ok: ${name}`);
}
const text = (value) => JSON.stringify(value);
const step = (kind, words, done = false) => ({ kind, text: words, done });

// Act 2 of the run's saga, as its planner wrote it: four beats under the
// lake, each with its steps.
function harrowmere(beats = {}) {
  return normalizeStoryArc({
    premise: "A drowned bell rings beneath Harrowmere's lake, and each night it rings somebody walks into the water.",
    stakes: "When the ward breaks, every soul on the shore walks into the water.",
    antagonist: "The Tidefather, bound beneath the drowned chapel.",
    finale: "The party decides the Tidefather's fate at the altar.",
    beats: [
      { text: "The party proves the disappearances are real and finds the undercroft.", status: "done", act: 1 },
      { text: "The drowned sailors bar the way down.", status: "done", act: 1 },
      {
        text: "Corl rows the party to the centre of the lake, and they reach the drowned quarter's outer gates on foot.",
        act: 2,
        status: "active",
        waypoints: [step("npc", "Corl rows the party to the point above the chapel"), step("place", "The drowned quarter's stone gate arch"), step("narrative", "The bell's source confirmed beneath the lake floor")],
        ...beats[3],
      },
      {
        text: "The party finds Vesh, Maerin's apprentice, in a dry side-chamber.",
        act: 2,
        waypoints: [step("place", "A dry side-chamber off the flooded street junction"), step("npc", "Vesh, Maerin's apprentice, rescued from the sealed chamber")],
        ...beats[4],
      },
      {
        text: "The party searches the flooded scriptorium for Maerin's journal, past the Wardenless that patrols the hall.",
        act: 2,
        waypoints: [
          step("place", "The flooded scriptorium beneath the old quarter"),
          step("item", "Maerin's journal recovered from the scriptorium's remains"),
          step("narrative", "Ilvane finds Maerin's last letter hidden inside her own spellbook"),
        ],
        ...beats[5],
      },
      { text: "The Wardenless is destroyed and the way to the chapel stands open.", act: 2, waypoints: [step("fight", "The Wardenless")], ...beats[6] },
    ],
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
    subArcs: [
      { name: "The Ferry Job", goal: "Investigate the nightly disappearances at Harrowmere and find out what is pulling people into the water", hook: "The bell is a ward", beats: ["Ask the families", "Find the undercroft"], status: "active" },
      { name: "The Smuggler's Debt", goal: "Recover Pip's stolen pay from a boat crew that vanished in calm water", hook: "The crew are the drowned sailors", beats: ["Find the Marrow's Lark"], status: "active" },
    ],
  });
}

// ---- pure: the moments a close waits for ----------------------------------------------
{
  const quiet = { fight: false, rollOwed: false, questionOpen: false, sceneCutDue: false, restOpen: false };
  assert.equal(closeHold(quiet), null);
  assert.equal(closeHold({ ...quiet, fight: true, rollOwed: true }), "fight", "a fight outranks what happens inside it");
  assert.equal(closeHold({ ...quiet, rollOwed: true }), "roll");
  assert.equal(closeHold({ ...quiet, questionOpen: true }), "question");
  assert.equal(closeHold({ ...quiet, sceneCutDue: true }), "scene");
  assert.equal(closeHold({ ...quiet, restOpen: true }), "rest");
  const limits = { max: 120, fightOverrun: 60 };
  assert.equal(holdStands(null, 500, limits), false);
  assert.equal(holdStands("fight", 120, limits), true, "the cap is where chapter 6 of the run was cut: a fight holds past it");
  assert.equal(holdStands("fight", 179, limits), true);
  assert.equal(holdStands("fight", 180, limits), false, "but a fight nobody ends cannot stop chapters for good");
  assert.equal(holdStands("question", 119, limits), true);
  assert.equal(holdStands("question", 120, limits), false, "a GM who asks a formal question every turn still gets chapters at the cap");
  assert.equal(holdStands("rest", 120, limits), false);
  ok("a close waits for a fight, a roll, a question, a scene cut and a rest, each within its bound");
}

// ---- a scripted model -----------------------------------------------------------------
// Answers by what the request's system prompt asks for, so a test never has
// to count calls. `script` holds what each kind answers next.
const requests = [];
const script = {};
const KINDS = [
  ["closing a chapter", "chapter"],
  ["condense one part of a chapter", "span"],
  ["maintain the AI GM's secret story arc", "refresh"],
  ["checking the secret story plan", "course"],
  ["Plot the SEQUEL saga", "sequel"],
  ["writing the opening act", "opening"],
  ["has finished the current act", "detail"],
  ["closing an act", "recap"],
  ["checking which steps", "steps"],
  ["checking whether one specific story beat", "beat"],
  ["OFF-SCREEN side", "world"],
];
const DEFAULTS = {
  chapter: () => ({ title: "The Word Spoken", summary: "The party went down under the lake.", highlights: ["The party went down under the lake."], facts: [] }),
  span: () => "The party went on under the lake.",
  refresh: () => ({}),
  course: () => ({ antagonist: "at large", stakes: "open", acts: [], note: "" }),
  recap: () => ({ title: "The Drowned Quarter", recap: "You went under the lake and came back." }),
  steps: () => "[]",
  beat: () => "NO",
  world: () => ({}),
};
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    if (!req.url.endsWith("/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const system = String(body.messages?.[0]?.content ?? "");
    const user = String(body.messages?.[1]?.content ?? "");
    const kind = KINDS.find(([words]) => system.includes(words))?.[1] ?? "other";
    requests.push({ kind, system, user });
    const answer = (script[kind] ?? DEFAULTS[kind] ?? (() => "{}"))({ system, user });
    const written = typeof answer === "string" ? answer : text(answer);
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${text({ choices: [{ index: 0, delta: { content: written }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${text({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
      res.end("data: [DONE]\n\n");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" }).end(text({ choices: [{ message: { content: written }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
const sent = (kind) => requests.filter((request) => request.kind === kind);
function fresh(answers = {}) {
  requests.length = 0;
  for (const key of Object.keys(script)) {
    delete script[key];
  }
  Object.assign(script, answers);
}

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setCampaignStatus, setFloor, setStoryArc, updateStorySettings, allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { insertCampaignMessage, listMessagesPage } = await import("../src/lib/db/messages.ts");
const { listChapters, ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { createEncounter, endEncounter, insertEnemy } = await import("../src/lib/db/encounters.ts");
const { openShortRestWindow } = await import("../src/lib/db/clock.ts");
const { maybeCloseChapter } = await import("../src/lib/dm/chapter-close.ts");

const lead = createUser(`lead${randomBytes(3).toString("hex")}`, "x", { isAdmin: true });
function say(campaignId, author, content, sheetId = null) {
  return insertCampaignMessage({
    campaignId,
    seq: allocateSeq(campaignId),
    authorType: author,
    userId: author === "player" ? lead.id : null,
    characterId: author === "player" ? sheetId : null,
    content,
  });
}
// `lines` of ordinary play, a player's line and the GM's answer by turns.
function play(game, lines) {
  for (let index = 0; index < lines; index += 1) {
    if (index % 2) {
      say(game.id, "dm", "The passage runs on under the lake, black water to the knee.");
    } else {
      say(game.id, "player", "I go on down the passage.", game.sheetId);
    }
  }
}
function table(title, arc) {
  const campaign = createCampaign(lead.id, { title, description: "A test of the arc.", theme: "a drowned town", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { ttsEnabled: false } });
  updateStorySettings(campaign.id, { textProvider: "custom", customBaseUrl: baseUrl, customModel: "fake", imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(campaign.id, "active");
  const sheet = createSheet(campaign.id, lead.id, 1, createSheetSchema.parse({
    name: "Ilvane", race: "human", class: "wizard", abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 12, cha: 10 }, maxHp: 8, ac: 12,
    hitDice: { die: "d6", total: 1, spent: 0 },
    proficiencies: { saves: ["int", "wis"], skills: ["arcana"], languages: ["common"], tools: [], armor: [], weapons: [] },
  }));
  if (arc) {
    setStoryArc(campaign.id, arc);
  }
  ensureOpenChapter(campaign.id);
  return { id: campaign.id, sheetId: sheet.id, arc: () => getCampaignById(campaign.id).storyArc };
}
const notes = (campaignId) =>
  listMessagesPage(campaignId, 0, 500)
    .filter((message) => message.authorType === "system")
    .map((message) => message.content);
const closed = (campaignId) => listChapters(campaignId).filter((chapter) => chapter.status === "closed").length;
const foe = { ac: 13, maxHp: 58, dexMod: 1, speed: "30 ft.", attacks: [{ name: "Strike", toHit: 5, damage: "2d8+3", type: "bludgeoning" }], traits: [], resist: "", immune: "", vulnerable: "", conditionImmune: "", cr: 4, xp: 1100 };
function fight(game, name) {
  const encounter = createEncounter(game.id, name, "fight");
  insertEnemy({ encounterId: encounter.id, campaignId: game.id, slug: "guard", displayName: name, initiative: 12, stats: foe });
  return encounter;
}

try {
  // ---- #4: a chapter that has earned its close waits for the fight to end -------------
  {
    // Chapter 10 of the run: its quota was filled at ten messages, and it
    // closed at the floor, in round 1 of the final fight.
    const game = table("Held through a fight", harrowmere());
    play(game, 20);
    const undertow = fight(game, "The Undertow");
    fresh();
    await maybeCloseChapter(game.id, { beatCompleted: true, beatGated: true });
    assert.equal(closed(game.id), 0, "the quota is full and the chapter is long enough, but a fight is running");
    play(game, 4);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 0, "and it stays open round after round");
    assert.equal(requests.length, 0, "nothing is asked of the model while it waits: no judge, no summary");
    assert.equal(notes(game.id).some((line) => /comes to a close/.test(line)), false);
    endEncounter(undertow.id, "victory");
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 1, "what the chapter earned stayed counted: it closes at the end of the turn that ends the fight");
    ok("a chapter with its quota full is held open through a fight and closes when the fight ends");
  }

  {
    // Chapter 6 of the run: the size cap fell in round 1 of a fight.
    const game = table("The cap in a fight", harrowmere());
    play(game, 40);
    const undertow = fight(game, "The Undertow");
    fresh();
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 0, "the cap does not cut a fight");
    play(game, 20);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 1, "a fight that runs half a chapter past the cap no longer holds it");
    endEncounter(undertow.id, "victory");
    ok("the size cap waits for a fight too, and only so long");
  }

  {
    // The lead's own Close chapter is their call.
    const game = table("Closed by hand", harrowmere());
    play(game, 20);
    fight(game, "The Undertow");
    fresh();
    await maybeCloseChapter(game.id, { beatCompleted: false, manual: true });
    assert.equal(closed(game.id), 1);
    ok("the lead's own close is not held");
  }

  {
    // The other moments: a question the GM handed the floor for, and a short
    // rest whose hit dice are still being chosen.
    const game = table("Held through a question", harrowmere());
    play(game, 20);
    setFloor(game.id, { mode: "spotlight", userIds: [lead.id], prompt: "Something is tapping at the barred door. Pip?", respondedUserIds: [] });
    fresh();
    await maybeCloseChapter(game.id, { beatCompleted: true, beatGated: true });
    assert.equal(closed(game.id), 0, "the chapter does not close on a question nobody has answered");
    setFloor(game.id, { mode: "open" });
    openShortRestWindow(game.id, [game.sheetId]);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 0, "nor inside a rest the players are still settling");
    openShortRestWindow(game.id, []);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 1);

    const asked = table("A question at the cap", harrowmere());
    play(asked, 40);
    setFloor(asked.id, { mode: "spotlight", userIds: [lead.id], prompt: "What do you do?", respondedUserIds: [] });
    await maybeCloseChapter(asked.id, { beatCompleted: false });
    assert.equal(closed(asked.id), 1, "at the cap a question no longer holds the chapter");
    ok("a question and a rest hold a close the story earned, and give way at the cap");
  }

  console.log(`\n${passed} checks passed.`);
} finally {
  server.close();
  removeTempDir(dir);
}
