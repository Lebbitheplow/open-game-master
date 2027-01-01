// The arc keeps up with the table, chapters close in time, and the story can
// end. A full four-hero campaign (arc run of 2026-12-26) closed three
// chapters inside running fights, left beats open for hundreds of messages
// after the party had done what they were about, and announced a new saga in
// the breath that ended the old one. Its sentences and its plan are the
// fixtures here.
//
// 1. pure: the moments a close waits for; beats that close with their steps
//    ticked, [NOW] or ahead; the passages of an act a judge is handed;
// 2. with a database and a scripted model: a chapter held open through a
//    fight, a question and a rest, and closed when the moment ends; steps
//    ticked on beats ahead by the calls that do them and by a judge that
//    reads the whole act; a claim checked against the record; a beat that
//    closes by itself; a refresh that reads the act so far; a finished saga
//    that rests, the homecoming, and the lead asked once whether the story
//    ends here or goes on; quests ticked when the story finishes them and a
//    job written down when it is taken; a chapter sealed at once, with what
//    a model writes about it following behind play.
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
const { actTransition, applyArcDelta, completeBeat, normalizeStoryArc, renderArcForPrompt, restSaga, sagaComplete, storyRests } = await import("../src/lib/dm/arc-logic.ts");
const { HOMECOMING_LINES, endingDue, endingOpen, endingRecordOf } = await import("../src/lib/dm/story-ending-logic.ts");
const { jobAlreadyLogged, parseQuestCheck, questSteps, renderQuestSteps } = await import("../src/lib/dm/quest-check-logic.ts");
const { closeTickedBeats, openActBeats, passagesForSteps, passagesOf, tickWaypoints, tickedOut } = await import("../src/lib/dm/waypoint-logic.ts");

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
  assert.equal(closeHold({ ...quiet, aftermath: true }), "aftermath", "a fight that ended with nobody having spoken since");
  assert.equal(closeHold({ ...quiet, postsOpen: true }), "posts", "a move nobody has answered");
  assert.equal(closeHold({ ...quiet, ambush: true }), "ambush");
  const limits = { max: 120, fightOverrun: 60 };
  assert.equal(holdStands("ambush", 119, limits), true);
  assert.equal(holdStands("ambush", 120, limits), false);
  assert.equal(holdStands(null, 500, limits), false);
  assert.equal(holdStands("fight", 120, limits), true, "the cap is where chapter 6 of the run was cut: a fight holds past it");
  assert.equal(holdStands("fight", 179, limits), true);
  assert.equal(holdStands("fight", 180, limits), false, "but a fight nobody ends cannot stop chapters for good");
  assert.equal(holdStands("question", 119, limits), true);
  assert.equal(holdStands("question", 120, limits), false, "a GM who asks a formal question every turn still gets chapters at the cap");
  assert.equal(holdStands("rest", 120, limits), false);
  ok("a close waits for a fight, a roll, a question, a scene cut and a rest, each within its bound");
}

// The run's own lines (messages 1095 and 1107): the journal and the letter,
// found and read in chapter 4, two beats before the plan reached them.
const FOUND =
  "Tobin holds the lamp while Ilvane goes straight to Maerin's desk under the drowned window. She searches it top to bottom, then the false bottom of the inkwell drawer, and her fingers close on a journal bound in oiled hide, the cover still marked in Maerin's hand. In the same instant, pressed flat against the first page of her own spellbook, the one she has carried since the academy, she feels a paper that is not hers. A letter, sealed, in Maerin's handwriting, addressed to Ilvane.";
const READ = "Ilvane breaks the seal and reads Maerin's letter aloud, all of it, her voice steady and only once catching on the last line.";
const statuses = (arc) => arc.beats.map((beat) => beat.status);
const ticks = (arc, number) => (arc.beats[number - 1].waypoints ?? []).map((waypoint) => waypoint.done);

// ---- pure: beats that close with their steps ticked -----------------------------------
{
  const arc = harrowmere();
  assert.deepEqual(openActBeats(arc).map((entry) => entry.number), [3, 4, 5, 6], "[NOW] and the beats ahead of it in the act in play");
  assert.equal(tickedOut(arc.beats[2]), false);
  assert.equal(tickedOut(arc.beats[0]), false, "a beat written with no steps is settled the old way");
  assert.equal(closeTickedBeats(arc).arc, arc, "nothing ticked, nothing closed");

  // The run's act 2: the party met Vesh and destroyed the Wardenless while
  // the plan still stood on the row out to the gates.
  let ahead = tickWaypoints(arc, 4, [0, 1]);
  ahead = tickWaypoints(ahead, 6, [0]);
  const settled = closeTickedBeats(ahead);
  assert.deepEqual(settled.closed, [4, 6], "two beats ahead of [NOW] close at once");
  assert.deepEqual(statuses(settled.arc), ["done", "done", "active", "done", "pending", "done"], "and [NOW] stays where the story stands");

  // The whole act ticked: every beat closes in one pass.
  let whole = arc;
  for (const { beat, number } of openActBeats(arc)) {
    whole = tickWaypoints(whole, number, beat.waypoints.map((_, index) => index));
  }
  assert.deepEqual(closeTickedBeats(whole).closed, [3, 4, 5, 6]);
  assert.equal(statuses(closeTickedBeats(whole).arc).every((status) => status === "done"), true);
  ok("a beat whose steps are all ticked closes by itself, [NOW] or ahead, several at once");
}

{
  // What the GM is shown: the checklist of a beat ahead once play has
  // ticked something on it, and a header that says a step counts whenever
  // it happens.
  const plain = renderArcForPrompt(harrowmere());
  assert.match(plain, /completes by itself once every one is ticked/);
  assert.match(plain, /a step counts whenever it happens, on a beat ahead too, and is never played twice/);
  assert.equal((plain.match(/waypoints: /g) ?? []).length, 1, "only [NOW] shows its checklist while nothing ahead is ticked");
  const credited = renderArcForPrompt(tickWaypoints(harrowmere(), 5, [1]));
  assert.match(credited, /5\. \[ahead\] The party searches the flooded scriptorium[^\n]*\n {3}waypoints: 1\. \[ \] The flooded scriptorium[^|]*\| 2\. \[x\] Maerin's journal recovered/, "a step ticked ahead is shown as credited");

  // A beat the refresh marks done has done its steps.
  const refreshed = applyArcDelta(harrowmere(), { beatsDone: [3], beatsSkipped: [], beatAnnotations: [], activeBeat: null, subArcUpdates: [], newSubArcs: [], eventsFired: [], eventsDropped: [], newEvents: [], castUpdates: [], newCast: [], beatRewrites: [], sketchUpdates: [], worldArcUpdates: [] });
  assert.deepEqual(ticks(refreshed, 3), [true, true, true]);
  ok("the GM is shown what is already credited on a beat ahead, and a done beat has done its steps");
}

// ---- pure: the passages of an act a judge is handed -----------------------------------
{
  const record = [
    { seq: 10, who: "GM", content: "The passage runs on under the lake, black water to the knee.\n\nIlvane's light is up, and the wet stone throws it back." },
    { seq: 12, who: "Player", content: "Ilvane goes on ahead with her staff raised." },
    { seq: 40, who: "GM", content: FOUND },
    { seq: 44, who: "GM", content: READ },
    { seq: 60, who: "GM", content: "Vesh takes the fish and sets it down beside the chalk circle." },
  ].flatMap((message) => passagesOf(message, 360));
  assert.equal(record.every((passage) => passage.text.length <= 720), true);
  assert.equal(passagesOf({ seq: 40, who: "GM", content: FOUND }, 360).length > 1, true, "a long paragraph is handed over in runs of whole sentences");
  const [letter, gate, journal] = passagesForSteps(
    ["Ilvane finds Maerin's last letter hidden inside her own spellbook", "The drowned quarter's stone gate arch", "Maerin's journal recovered from the scriptorium's remains"],
    record,
    "english",
  );
  assert.deepEqual(letter.map((passage) => passage.seq).sort(), [40, 44], "the scene the letter was found in and the one it was read in, not every line that names Ilvane");
  assert.match(letter.find((passage) => passage.seq === 40).text, /first page of her own spellbook/, "and of a long message, the paragraph that says it");
  assert.deepEqual(gate, [], "a step nothing in the act speaks of is handed no passage");
  assert.match(journal[0].text, /journal bound in oiled hide/);
  assert.deepEqual(passagesForSteps([], record, "english"), []);
  ok("each open step is handed the passages of the act that share its own words");
}

// The saga's last act with its last beat in play: the Tidefather at the altar.
function finale(ticked = false) {
  const arc = harrowmere({ 3: { status: "done" }, 4: { status: "done" }, 5: { status: "done" }, 6: { status: "done" } });
  return normalizeStoryArc({
    ...arc,
    beats: [
      ...arc.beats,
      { text: "In the shattered chapel the Tidefather rises through the gap in the ward, and the party settles its fate.", act: 3, status: "active", waypoints: [step("fight", "The Tidefather", ticked), step("narrative", "The Tidefather is bound again or ended", ticked)] },
    ],
    saga: { ...arc.saga, sketches: arc.saga.sketches.map((sketch) => ({ ...sketch, status: sketch.act === 3 ? "detailed" : "done" })) },
  });
}

// ---- pure: a finished saga rests, and its lead is asked once --------------------------
{
  const playing = finale();
  assert.equal(sagaComplete(playing), false);
  assert.equal(restSaga(playing, 40), playing, "a saga still in play does not rest");
  const done = completeBeat(playing, 7).arc;
  assert.equal(sagaComplete(done), true);
  assert.equal(storyRests(done), false, "finished, and not yet marked at rest");
  const rested = restSaga(done, 40);
  assert.deepEqual(rested.saga.rest, { since: 40 });
  assert.equal(storyRests(rested), true);
  assert.equal(restSaga(rested, 99), rested, "the rest keeps the line it began on");
  assert.deepEqual(normalizeStoryArc(JSON.parse(text(rested))).saga.rest, { since: 40 }, "and survives the round trip to storage");

  // The table hears the saga close with its last act, though no sequel follows.
  const told = actTransition(playing, rested);
  assert.equal(told.ended.act, 3);
  assert.equal(told.ended.sagaEnded, true);
  assert.equal(told.ended.sagaTitle, "The Drowned Bell of Harrowmere");
  assert.equal(told.began, null, "and no new act begins over the ending");

  // What the GM is told: the homecoming, and no new hook. Told a sequel
  // "will be planned at the chapter break", the run's narrator closed a last
  // quiet scene on "footsteps in the shallows".
  const render = renderArcForPrompt(rested);
  assert.match(render, /The saga has reached its end\. Play the homecoming and let the party savor the outcome/);
  assert.match(render, /The story rests here: nothing new is planned unless the party lead asks for it\. Open no new hook: no new threat, no stranger with a job, no ominous last line\./);
  assert.doesNotMatch(render, /sequel|will be planned/);
  ok("a saga played to its end rests: the table hears it close, nothing follows, and the GM is told to play the homecoming with no new hook");
}

{
  const base = { rests: true, sagaIndex: 1, record: null, linesSinceEnd: HOMECOMING_LINES, held: false };
  assert.equal(endingDue(base), true);
  assert.equal(endingDue({ ...base, linesSinceEnd: HOMECOMING_LINES - 1 }), false, "the homecoming has its lines first");
  assert.equal(endingDue({ ...base, held: true }), false, "never in the middle of a fight or a roll");
  assert.equal(endingDue({ ...base, rests: false }), false);
  assert.equal(endingDue({ ...base, record: { sagaIndex: 1, state: "asked" } }), false, "asked once");
  assert.equal(endingDue({ ...base, record: { sagaIndex: 1, state: "later" } }), false, "an answer of not now is an answer: the story rests");
  assert.equal(endingDue({ ...base, sagaIndex: 2, record: { sagaIndex: 1, state: "continue" } }), true, "the next saga's own ending asks again");
  assert.equal(endingOpen(true, 1, { sagaIndex: 1, state: "asked" }), true);
  assert.equal(endingOpen(true, 1, { sagaIndex: 1, state: "later" }), false);
  assert.equal(endingOpen(false, 1, { sagaIndex: 1, state: "asked" }), false);
  assert.deepEqual(endingRecordOf({ sagaIndex: 2, state: "continue", storyEnding: null }), { sagaIndex: 2, state: "continue" });
  assert.equal(endingRecordOf({ sagaIndex: 0, state: "asked" }), null);
  assert.equal(endingRecordOf({ sagaIndex: 1, state: "maybe" }), null);
  ok("the lead is asked once a saga, after the homecoming and outside any moment the table is in");
}

// ---- pure: the quest check's list and its answer --------------------------------------
{
  const quest = (id, title, status, objectives) => ({ id, campaignId: "c", title, status, objectives, source: "arc", sourceRef: id, visibility: "party", createdAt: "", updatedAt: "" });
  // The run's log at the saga's end: the main quest open with its goal unticked.
  const log = [
    quest("q1", "The Cracked Bells", "done", [{ id: "goal", text: "Track the source of the bell's renewed sound", done: true }]),
    quest("q2", "The Ferry Job", "active", [{ id: "goal", text: "Investigate the nightly disappearances at Harrowmere and find out what is pulling people into the water", done: false }]),
    quest("q3", "The Missing Daughter", "active", [{ id: "o1", text: "Find Mira, the fisherman's daughter", done: true }, { id: "o2", text: "Do it before the drowned bell rings again", done: false }]),
    quest("q4", "A favour owed", "active", []),
    quest("q5", "A thing kept quiet", "hidden", [{ id: "o1", text: "Never shown", done: false }]),
  ];
  const steps = questSteps(log);
  assert.deepEqual(steps.map((step) => `${step.quest}/${step.objectiveId}`), ["The Ferry Job/goal", "The Missing Daughter/o2", "A favour owed/"], "open steps of open quests; a quest with no step is its own");
  assert.equal(renderQuestSteps(steps), "Quest: The Ferry Job\n1. Investigate the nightly disappearances at Harrowmere and find out what is pulling people into the water\nQuest: The Missing Daughter\n2. Do it before the drowned bell rings again\nQuest: A favour owed\n3. A favour owed");

  assert.deepEqual(parseQuestCheck('{"done": [{"step": 1, "quote": "a"}, {"step": 9, "quote": "b"}, {"step": 1, "quote": "c"}], "taken": null}', 3), { done: [{ at: 0, quote: "a" }], taken: null, promised: [] }, "a number out of range or said twice is dropped");
  assert.deepEqual(parseQuestCheck("[2]", 3), { done: [{ at: 1, quote: "" }], taken: null, promised: [] }, "a bare list is claimed with nothing to show for it");
  assert.deepEqual(parseQuestCheck('```json\n{"done": [], "taken": {"title": "The Alderman\'s Contract", "goal": "Stop the disappearances for Alderman Besskara: 50 gp a head, half paid now"}}\n```', 3).taken, { title: "The Alderman's Contract", goal: "Stop the disappearances for Alderman Besskara: 50 gp a head, half paid now", pay: "" });
  assert.deepEqual(parseQuestCheck("The party did well.", 3), { done: [], taken: null, promised: [] }, "prose changes no quest");
  assert.equal(parseQuestCheck('{"done": [], "taken": {"title": "No goal"}}', 3).taken, null);

  assert.equal(jobAlreadyLogged({ title: "the ferry job", goal: "x" }, log, "english"), true, "the same title");
  assert.equal(jobAlreadyLogged({ title: "The Disappearances", goal: "Investigate the nightly disappearances at Harrowmere" }, log, "english"), true, "the same job under another title");
  assert.equal(jobAlreadyLogged({ title: "The Alderman's Contract", goal: "Stop the disappearances for Alderman Besskara: 50 gp a head, half paid now" }, log, "english"), false, "a contract with its price is a job of its own");
  assert.equal(jobAlreadyLogged({ title: "", goal: "" }, log, "english"), true, "a job with no words is never added");
  assert.deepEqual(parseQuestCheck('{"done": [2], "taken": null}', 3), { done: [{ at: 1, quote: "" }], taken: null, promised: [] });
  ok("the quest check lists the open steps, reads its answer strictly, and never adds a job the log already holds");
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
  ["keep the quest log", "quests"],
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
  quests: () => ({ done: [], taken: null }),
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
const { createCampaign, getCampaignById, setCampaignStatus, setDmMode, setFloor, setStoryArc, updateStorySettings, allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { dmQueueDepth } = await import("../src/lib/dm/queue.ts");
const { answerEnding, storyAtRest, storyEndingOn } = await import("../src/lib/dm/story-ending.ts");
const { listQuests } = await import("../src/lib/db/quests.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { insertCampaignMessage, listMessagesPage } = await import("../src/lib/db/messages.ts");
const { listChapters, ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { createEncounter, endEncounter, insertEnemy } = await import("../src/lib/db/encounters.ts");
const { insertRoll } = await import("../src/lib/db/rolls.ts");
const { askedParts, checkParts } = await import("../src/lib/roll-parts.ts");
const { openShortRestWindow } = await import("../src/lib/db/clock.ts");
const { maybeCloseChapter: sealChapter } = await import("../src/lib/dm/chapter-close.ts");
const { chapterUpkeepSettled } = await import("../src/lib/dm/chapter-upkeep.ts");
const { getChapterUpkeep, setChapterUpkeep } = await import("../src/lib/db/chapters.ts");
const { getBoundarySnapshot } = await import("../src/lib/db/snapshots.ts");
const { enqueueDmJob } = await import("../src/lib/dm/queue.ts");
const { performRollback } = await import("../src/lib/dm/rollback.ts");
// The close as a suite reads it: the chapter sealed, and what is written
// behind play landed.
async function maybeCloseChapter(campaignId, signals) {
  await sealChapter(campaignId, signals);
  await chapterUpkeepSettled(campaignId);
}
const { claimBeat } = await import("../src/lib/dm/arc.ts");
const { markActiveBeat, settleEarlyTicks, tickWaypointsFromCalls } = await import("../src/lib/dm/waypoint-tick.ts");

// The sequel a planner writes when the lead says the story goes on.
const boss = (name) => ({ name, detail: "x" });
const SEQUEL = {
  previousResolution: "The party bound the Tidefather at Osseth's altar.",
  title: "The Unspoken Line",
  premise: "With the bell silent, Harrowmere's divers go down for what the drowned quarter still holds.",
  stakes: "What they bring up was sunk for a reason.",
  antagonist: "Salvage-master Dain, who will sell anything the lake gives back.",
  actPlan: [
    { title: "The Quiet Shore", place: "Harrowmere's waterfront", milestone: "The first salvage comes up wrong", boss: boss("The Hook Crew"), allies: [], hooks: [] },
    { title: "The Dried Cove", place: "The dried cove", milestone: "The buyers are found", boss: boss("Factor Yle"), allies: [], hooks: [] },
    { title: "The Deep Stair", place: "The deep stair", milestone: "The divers are brought back", boss: boss("The Stair Warden"), allies: [], hooks: [] },
    { title: "The Salvage Court", place: "The salvage court", milestone: "The trade is ended", boss: boss("Salvage-master Dain"), allies: [], hooks: [] },
  ],
  finale: "End the salvage trade or take it over.",
  finaleBoss: boss("Salvage-master Dain"),
  cast: [{ name: "Vesh", role: "keeper of the ward", agenda: "keep the line unbroken" }],
  subArcs: [],
};
const SEQUEL_OPENING = {
  beats: [
    { text: "A diver surfaces with a bell-clapper that hums", waypoints: [step("place", "Harrowmere's waterfront")] },
    { text: "The Hook Crew come for it by night", waypoints: [step("fight", "The Hook Crew")] },
    { text: "The clapper's buyer is named", waypoints: [step("npc", "Factor Yle")] },
  ],
  events: [],
};
async function queueIdle(campaignId) {
  for (let waited = 0; dmQueueDepth(campaignId) > 0; waited += 20) {
    assert.ok(waited < 20_000, "the queue ran dry");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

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
function table(title, arc, equipment = []) {
  const campaign = createCampaign(lead.id, { title, description: "A test of the arc.", theme: "a drowned town", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { ttsEnabled: false } });
  updateStorySettings(campaign.id, { textProvider: "custom", customBaseUrl: baseUrl, customModel: "fake", imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(campaign.id, "active");
  const sheet = createSheet(campaign.id, lead.id, 1, createSheetSchema.parse({
    name: "Ilvane", race: "human", class: "wizard", abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 12, cha: 10 }, maxHp: 8, ac: 12,
    hitDice: { die: "d6", total: 1, spent: 0 },
    proficiencies: { saves: ["int", "wis"], skills: ["arcana"], languages: ["common"], tools: [], armor: [], weapons: [] },
    equipment,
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
    assert.equal(closed(game.id), 0, "nor on the turn the fight ends: what it came to is the players' to say first");
    play(game, 2);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 1, "what the chapter earned stayed counted: it closes once they have spoken");
    ok("a chapter with its quota full is held open through a fight and closes when the fight is over and answered");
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
    // The run's first two chapters: one closed as the party let itself down
    // a rope into a guarded building, the Stealth checks just thrown, the
    // other on a door they lay in wait behind.
    const game = table("Held through an ambush", harrowmere());
    play(game, 20);
    fresh();
    const lines = (post, told) => {
      say(game.id, "player", post, game.sheetId);
      if (told) say(game.id, "dm", told);
    };
    lines("Handaxe ready. First one through gets it.", "Boots on the stair, slow and heavy. They stop on the other side of the door.");
    await maybeCloseChapter(game.id, { beatCompleted: true, beatGated: true });
    assert.equal(closed(game.id), 0, "an action held back waits for what it was held for");
    lines("Up the side of the hull, hand over hand.", "The rail is a hand's breadth above you.");
    insertRoll({ campaignId: game.id, characterId: game.sheetId, requestedBy: "dm", kind: "skill_check", parts: askedParts("skill_check", checkParts({ skill: "stealth" })), dc: 12, result: { total: 15, rolls: [{ sides: 20, value: 15, kept: true }], expression: "1d20", modifier: 0 } });
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 0, "nor does it close between creeping up and being there");
    await new Promise((resolve) => setTimeout(resolve, 3));
    lines("I climb over the rail and look about me.");
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 0, "nor on a move nobody has answered");
    say(game.id, "dm", "The deck is empty, and the lamp swings.");
    say(game.id, "player", "(ooc) is this an ambush?", game.sheetId);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 1, "table talk holds nothing, and what was earned stayed counted");
    ok("a chapter is not closed on an ambush, a held action or a move still to be answered");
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
    // The GM's last line names a choice, with no floor handed over.
    say(game.id, "player", "I hold the lamp up.", game.sheetId);
    say(game.id, "dm", "The passage forks. Does the party take the flooded stair down to the chapel, or the dry gallery back to the lake?");
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 0, "nor on a choice put to the players");
    play(game, 2);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(closed(game.id), 1);

    // A GM that ends every reply on a choice holds nothing for good.
    const asking = table("Always asking", harrowmere());
    play(asking, 20);
    for (let round = 0; round < 3; round += 1) {
      say(asking.id, "player", "We go on.", asking.sheetId);
      say(asking.id, "dm", "Another fork. Does the party take the flooded stair down to the chapel, or the dry gallery back to the lake?");
      await maybeCloseChapter(asking.id, { beatCompleted: round === 0, beatGated: true });
      assert.equal(closed(asking.id), round < 2 ? 0 : 1);
    }

    const asked = table("A question at the cap", harrowmere());
    play(asked, 40);
    setFloor(asked.id, { mode: "spotlight", userIds: [lead.id], prompt: "What do you do?", respondedUserIds: [] });
    await maybeCloseChapter(asked.id, { beatCompleted: false });
    assert.equal(closed(asked.id), 1, "at the cap a question no longer holds the chapter");
    ok("a question and a rest hold a close the story earned, and give way at the cap");
  }

  {
    // A person runs the table and it plays out loud: the transcript is the
    // GM's own beats, with hardly a player's post between them.
    const spoken = table("Told out loud", harrowmere());
    setDmMode(spoken.id, "human", lead.id);
    fresh();
    const passage = (count) => {
      for (let line = 0; line < count; line += 1) {
        say(spoken.id, "dm", "They cross the causeway by lantern light and find the chapel door barred.");
      }
    };
    passage(20);
    const undertow = fight(spoken, "The Undertow");
    await maybeCloseChapter(spoken.id, { beatCompleted: true, beatGated: true });
    assert.equal(closed(spoken.id), 0, "their fight holds it as anybody's does");
    endEncounter(undertow.id, "victory");
    await new Promise((resolve) => setTimeout(resolve, 5));
    passage(1);
    await maybeCloseChapter(spoken.id, { beatCompleted: false });
    assert.equal(closed(spoken.id), 1, "and what the GM tells after it closes the chapter: nobody types a post here");
    const { storyRecord } = await import("../src/lib/dm/story-evidence.ts");
    assert.equal(storyRecord(getCampaignById(spoken.id), [], "").spoken, true, "their telling is the record of where the party stands (test-story-evidence.mjs)");

    // A session uploaded to a table the AI runs is beats alone too.
    const uploaded = table("Uploaded", harrowmere());
    for (let line = 0; line < 20; line += 1) {
      say(uploaded.id, "dm", "They cross the causeway by lantern light and find the chapel door barred.");
    }
    await maybeCloseChapter(uploaded.id, { beatCompleted: true, beatGated: true });
    assert.equal(closed(uploaded.id), 1);
    ok("a table that plays out loud closes its chapters on the story told, with no player's post to count");
  }

  // ---- #5: the calls that do a thing tick it on whichever beat lists it ----------------
  {
    const game = table("Ran ahead", harrowmere());
    const call = (name, args) => ({ name, rawArguments: text(args) });
    // Somebody written down is not somebody met: noted from the boat, with the
    // party nowhere near her beat, she ticks nothing of it.
    const noted = call("set_npc", { name: "Vesh", attitude: "indifferent" });
    assert.deepEqual(await tickWaypointsFromCalls(game.id, [noted], { accepted: new Set([noted]) }), []);
    assert.deepEqual(ticks(game.arc(), 4), [false, false]);
    // Chapter 4 of the run, with the plan still on the row out to the gates.
    const side = call("move_party", { name: "A dry side-chamber" });
    const vesh = call("set_npc", { name: "Vesh", attitude: "indifferent" });
    const scriptorium = call("move_party", { name: "The flooded scriptorium" });
    const journal = call("grant_item", { characterId: game.sheetId, item: "Maerin's journal" });
    const calls = [side, vesh, scriptorium, journal];
    const ticked = await tickWaypointsFromCalls(game.id, calls, { accepted: new Set(calls) });
    assert.deepEqual(ticked.sort(), ["A dry side-chamber off the flooded street junction", "Maerin's journal recovered from the scriptorium's remains", "The flooded scriptorium beneath the old quarter", "Vesh, Maerin's apprentice, rescued from the sealed chamber"]);
    assert.deepEqual(ticks(game.arc(), 3), [false, false, false], "nothing of [NOW] was done");
    assert.deepEqual(ticks(game.arc(), 4), [true, true]);
    assert.deepEqual(ticks(game.arc(), 5), [true, true, false], "the letter is a thing told, and waits for the judge");

    // A step a refused call named is open again, on a beat ahead as on [NOW].
    const before = markActiveBeat(game.id);
    const end = call("end_encounter", { outcome: "victory" });
    await tickWaypointsFromCalls(game.id, [end], { enemyNames: ["The Wardenless"] });
    assert.deepEqual(ticks(game.arc(), 6), [true]);
    assert.deepEqual(settleEarlyTicks(game.id, before, [end], { enemyNames: ["The Wardenless"], accepted: new Set(), refused: new Set([end]) }), ["The Wardenless"]);
    assert.deepEqual(ticks(game.arc(), 6), [false]);
    await tickWaypointsFromCalls(game.id, [end], { enemyNames: ["The Wardenless"], accepted: new Set([end]) });

    play(game, 6);
    fresh();
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.deepEqual(statuses(game.arc()), ["done", "done", "active", "done", "pending", "done"], "the beats play ran ahead of are done, and the plan still stands on [NOW]");
    assert.equal(requests.length, 0, "with no model call");
    ok("a place reached, a person met, a thing gained and a foe beaten tick the beat that lists them, [NOW] or ahead");

    // ---- the judge reads the act, not the last eight messages -------------------------
    say(game.id, "dm", FOUND);
    say(game.id, "player", "The letter is mine. The journal is everyone's.", game.sheetId);
    say(game.id, "dm", READ);
    play(game, 12);
    const stepNumbered = (user, words) => Number((user.match(new RegExp(`^(\\d+)\\. [^\\n]*${words}`, "m")) ?? [])[1]);
    // Its word alone credits nothing, and neither does a line nobody told.
    fresh({ steps: ({ user }) => `[${stepNumbered(user, "last letter")}]` });
    assert.equal((await claimBeat(game.id, text({ beat: 5 }), false)).completed, false);
    play(game, 2);
    fresh({ steps: ({ user }) => [{ step: stepNumbered(user, "last letter"), quote: "Ilvane opens her spellbook and the last letter falls out" }] });
    assert.equal((await claimBeat(game.id, text({ beat: 5 }), false)).completed, false);
    play(game, 2);
    fresh({ steps: ({ user }) => [{ step: stepNumbered(user, "last letter"), quote: "pressed flat against the first page of her own spellbook, the one she has carried since the academy" }] });
    const claimed = await claimBeat(game.id, text({ beat: 5 }), false);
    const asked = sent("steps")[0];
    assert.match(asked.system, /at any time in this act/);
    assert.match(asked.user, /^Open steps:\nBeat 3 \(now\): Corl rows the party/m);
    assert.match(asked.user, /^Beat 5 \(ahead\): The party searches the flooded scriptorium/m, "the steps of a beat ahead are asked about too");
    assert.match(asked.user, /Passages of the act's play, picked for the steps:\n(?:.|\n)*\(for step 4\) GM: [^\n]*first page of her own spellbook/, "with the scene the letter was found in, sixteen lines back");
    assert.doesNotMatch(asked.user, /Maerin's journal recovered/, "a step already ticked is not asked again");
    assert.equal(claimed.completed, true, "the claim is believed: the record bears it out");
    assert.equal(claimed.result.completedBeat, 5);
    assert.deepEqual(statuses(game.arc()), ["done", "done", "active", "done", "done", "done"]);
    ok("complete_beat on a beat with a step open is checked against the whole act and believed when the record shows it");

    // ---- a claim the record does not bear out -----------------------------------------
    fresh({ steps: () => "[]" });
    const refusedClaim = await claimBeat(game.id, "{}", false);
    assert.equal(refusedClaim.completed, false);
    assert.equal(refusedClaim.result.retry, true);
    assert.match(refusedClaim.result.error, /Beat 3 is not done yet\. The record of this act does not show: Corl rows the party to the point above the chapel; The drowned quarter's stone gate arch; The bell's source confirmed beneath the lake floor\./);
    assert.match(refusedClaim.result.error, /never send the party back to replay a scene/);
    assert.doesNotMatch(refusedClaim.result.error, /[Ss]teer/, "the GM is never told to steer the party to the steps");
    assert.equal(sent("steps").length, 1);
    await claimBeat(game.id, "{}", false);
    assert.equal(sent("steps").length, 1, "the same claim again, with nothing new said, is not read a second time");

    // A person in the GM's seat is the record.
    const believed = await claimBeat(game.id, "{}", false, { believed: true });
    assert.equal(believed.completed, true);
    assert.deepEqual(ticks(game.arc(), 3), [true, true, true]);
    assert.equal(sent("steps").length, 1);
    ok("a claim the record does not show names what is missing and never sends the party back; a human GM's word stands");
  }

  {
    // What the server itself holds is told to the judge as fact.
    const game = table("On the sheet", harrowmere(), [{ name: "Maerin's journal", quantity: 1 }, { name: "Rope, hempen (50 feet)", quantity: 1 }]);
    play(game, 4);
    fresh();
    await claimBeat(game.id, text({ beat: 5 }), false);
    assert.match(sent("steps")[0].user, /The server's own record:\nIlvane carries: Maerin's journal\./);
    assert.doesNotMatch(sent("steps")[0].user, /Rope/, "gear no step names is not listed");
    ok("a thing on a hero's sheet that a step names is handed to the judge as the server's own record");
  }

  // ---- #5: a beat with every step ticked closes by itself and counts for the chapter ----
  {
    // Beat 7 of the run stood [NOW] for 330 messages with its steps ticked,
    // while a yes/no judge read the last eight messages and said NO.
    const game = table("Ticked out", tickWaypoints(harrowmere(), 3, [0, 1, 2]));
    play(game, 20);
    fresh();
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.deepEqual(statuses(game.arc()).slice(2, 4), ["done", "active"], "no complete_beat, no judge: the beat is done and [NOW] moves on");
    assert.equal(sent("beat").length + sent("steps").length, 0);
    assert.equal(closed(game.id), 1, "and it counts for the chapter the way a reported beat does");

    // The refresh at the next close reads the act so far, not one chapter.
    play(game, 20);
    fresh();
    await maybeCloseChapter(game.id, { beatCompleted: false, manual: true });
    const refresh = sent("refresh")[0];
    assert.match(refresh.user, /Earlier chapters of this act, already played \(what they hold is done, whatever the chapter that just closed says\):\nChapter 1, "The Word Spoken": The party went down under the lake\./);
    assert.match(refresh.system, /An annotation says what the table DID, never what it has not done yet/);
    assert.match(refresh.system, /a beat ahead of \[NOW\] counts when the party already did what it is about/);
    ok("a beat ticked out closes by itself, and the refresh is given the act's earlier chapters");
  }

  // ---- #7: the saga ends, the story rests, and the lead is asked once ------------------
  {
    // The run's finale: the line after "comes to a close, and with it the
    // saga" was "Act I begins: the saga of ...", in the same close.
    const game = table("The end", finale(true));
    play(game, 20);
    fresh({ sequel: () => SEQUEL, opening: () => SEQUEL_OPENING, recap: () => ({ title: "The Tidefather Rises", recap: "You bound the thing under the bell." }) });
    await maybeCloseChapter(game.id, { beatCompleted: false });
    // Everything in the last beat is told; the end is the players' to give.
    assert.equal(sagaComplete(game.arc()), false, "the saga does not close over the players' heads");
    assert.equal(closed(game.id), 0);
    assert.equal(typeof game.arc().beats[6].readyAt, "number");
    const claimedEnd = await claimBeat(game.id, "{}", false);
    assert.equal(claimedEnd.completed, false);
    assert.equal(claimedEnd.result.error, undefined, "the GM's report is taken, not refused");
    assert.match(claimedEnd.result.note, /closes by itself once the players have answered this scene/);
    say(game.id, "player", "We bind it, and we stay to hear it go quiet.", game.sheetId);
    say(game.id, "dm", "The bell goes quiet. Does Ilvane leave the staff on the altar, or carry it home?");
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(sagaComplete(game.arc()), false, "nor on a choice still open");
    say(game.id, "player", "I leave it.", game.sheetId);
    say(game.id, "dm", "The staff stays on the stone.");
    await maybeCloseChapter(game.id, { beatCompleted: false });
    const rested = game.arc();
    assert.equal(sagaComplete(rested), true);
    assert.equal(rested.saga.sagaIndex, 1, "no sequel replaced the saga");
    assert.equal(typeof rested.saga.rest.since, "number");
    assert.equal(sent("sequel").length + sent("opening").length + sent("course").length, 0, "nothing is planned, and no plan ahead is checked");
    const told = notes(game.id).join("\n");
    assert.match(told, /Act III, "The Tidefather Rises", comes to a close, and with it the saga of "The Drowned Bell of Harrowmere"\. You bound the thing under the bell\./);
    assert.doesNotMatch(told, /begins/, "no new act is announced while the heroes still stand in the nave");
    assert.equal(storyEndingOn(getCampaignById(game.id)), null, "and the lead is not asked in the breath that ends the finale");

    // The homecoming has its lines first.
    play(game, 4);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(storyEndingOn(getCampaignById(game.id)), null);
    // And the question never goes up in the middle of a fight.
    play(game, 2);
    const brawl = fight(game, "A dockside brawl");
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(storyEndingOn(getCampaignById(game.id)), null);
    endEncounter(brawl.id, "victory");
    play(game, 2);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.deepEqual(storyEndingOn(getCampaignById(game.id)), { saga: "The Drowned Bell of Harrowmere", sagaIndex: 1 }, "then the lead is asked");

    // Not now: the question is put away, the story rests, the choice stays.
    assert.deepEqual(answerEnding(game.id, "later"), { ok: true });
    assert.equal(storyEndingOn(getCampaignById(game.id)), null);
    play(game, 12);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.equal(storyEndingOn(getCampaignById(game.id)), null, "asked once: it does not come back by itself");
    assert.deepEqual(storyAtRest(getCampaignById(game.id)), { saga: "The Drowned Bell of Harrowmere", sagaIndex: 1 }, "the Story panel still offers the choice");
    assert.equal(sent("sequel").length, 0, "with no answer the story rests");

    // Keep playing: the next saga is plotted then, and announced.
    assert.deepEqual(answerEnding(game.id, "continue"), { ok: true });
    await queueIdle(game.id);
    const next = game.arc();
    assert.equal(next.saga.sagaIndex, 2);
    assert.equal(next.saga.title, "The Unspoken Line");
    assert.equal(next.saga.rest, undefined);
    assert.match(next.saga.priorSagas[0].resolution, /bound the Tidefather/);
    assert.match(notes(game.id).join("\n"), /Act I, "The Quiet Shore", begins: the saga of "The Unspoken Line"\./);
    assert.equal(storyAtRest(getCampaignById(game.id)), null);
    assert.deepEqual(answerEnding(game.id, "end"), { error: "The story has not reached its end." }, "an answer with no question standing is refused");
    assert.equal(getCampaignById(game.id).status, "active");
    ok("the saga ends and rests; the lead is asked once after the homecoming; not now leaves it at rest; keep playing plots the next saga");
  }

  {
    // End the story here: the campaign is finished the way the app knows it.
    const game = table("Ended here", restSaga(completeBeat(finale(), 7).arc, 0));
    play(game, 8);
    fresh();
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.ok(storyEndingOn(getCampaignById(game.id)));
    assert.deepEqual(answerEnding(game.id, "end"), { ok: true });
    assert.equal(getCampaignById(game.id).status, "ended");
    assert.equal(storyEndingOn(getCampaignById(game.id)), null);
    assert.equal(requests.length, 0, "ending plans nothing");

    // A person in the GM's seat ends their own story, from the settings.
    const human = table("A person's table", restSaga(completeBeat(finale(), 7).arc, 0));
    setDmMode(human.id, "human", lead.id);
    play(human, 8);
    await maybeCloseChapter(human.id, { beatCompleted: false });
    assert.equal(storyEndingOn(getCampaignById(human.id)), null);
    assert.equal(storyAtRest(getCampaignById(human.id)), null);
    ok("ending the story marks the campaign ended, and a human GM's table is never asked");
  }

  // ---- what the refresh calls finished is checked against the play ---------------------
  {
    // The run's refresh marked a beat done two fights before the party
    // reached it, resolved a thread the players had only talked of, and
    // called the finale played on the line that offered its last choice.
    const arc = harrowmere();
    const game = table("The refresh is checked", normalizeStoryArc({
      ...arc,
      beats: arc.beats.map((beat, index) => (index === 3 || index === 5 ? { text: beat.text, act: beat.act, status: beat.status } : beat)),
      subArcs: arc.subArcs,
    }));
    play(game, 18);
    say(game.id, "player", "We should look for Vesh after the gates.", game.sheetId);
    say(game.id, "dm", "In a dry side-chamber they find Vesh, Maerin's apprentice, alive behind the sealed door.");
    play(game, 2);
    const [ferry, debt] = game.arc().subArcs;
    fresh({
      refresh: () => ({ beatsDone: [3, 4, 6], beatsSkipped: [], subArcUpdates: [{ id: ferry.id, status: "resolved", resolution: "They know." }, { id: debt.id, status: "abandoned" }], beatAnnotations: [{ beat: 3, detail: "Corl turned the boat back at the arch." }] }),
      steps: () => [{ step: 1, quote: "Corl rows the party out to the point above the chapel" }],
      beat: ({ user }) => (user.includes("finds Vesh") ? 'YES: "In a dry side-chamber they find Vesh, Maerin\'s apprentice, alive"' : "YES"),
    });
    await maybeCloseChapter(game.id, { beatCompleted: false, manual: true });
    assert.deepEqual(statuses(game.arc()), ["done", "done", "active", "done", "pending", "pending"], "only the beat the play shows is done: not the one with open steps, nor a bare yes");
    assert.deepEqual(ticks(game.arc(), 3), [false, false, false]);
    assert.equal(game.arc().beats[2].detail, "Corl turned the boat back at the arch.", "the rest of the refresh lands as before");
    assert.deepEqual(game.arc().subArcs.map((thread) => thread.status), ["active", "active"], "a thread on the party's log is the quest check's to finish");
    assert.deepEqual(listQuests(game.id).map((quest) => quest.status), ["active", "active"]);
    assert.match(sent("beat")[0].system, /copied word for word from the play/);

    const end = table("The finale is not skipped", finale());
    play(end, 20);
    fresh({ refresh: () => ({ beatsDone: [7], beatsSkipped: [7] }) });
    await maybeCloseChapter(end.id, { beatCompleted: false, manual: true });
    assert.equal(end.arc().beats[6].status, "active");
    assert.equal(sagaComplete(end.arc()), false, "no refresh ends the saga, by calling its last beat done or by skipping it");
    ok("what the refresh calls finished counts only when the play shows it, and it never ends the saga or shuts a quest");
  }

  {
    // The course check may find the saga settled, but not over a choice
    // still in the players' hands.
    const game = table("Settled, or asked", harrowmere());
    const bound = "The Tidefather sinks back beneath the drowned chapel, bound once more.";
    const saved = "The ward holds, and nobody on the shore walks into the water again.";
    const settled = { course: () => ({ antagonist: "defeated", antagonistQuote: bound, stakes: "settled", stakesQuote: saved, acts: [], note: "The Tidefather is bound." }) };
    play(game, 18);
    say(game.id, "dm", `${bound} ${saved}`);
    say(game.id, "player", "We hold the line.", game.sheetId);
    say(game.id, "dm", "The bell hangs still. Does the party bind the Tidefather again under the chapel, or let the lake keep him?");
    fresh(settled);
    await maybeCloseChapter(game.id, { beatCompleted: false, manual: true });
    assert.equal(sagaComplete(game.arc()), false);
    play(game, 6);
    fresh(settled);
    await maybeCloseChapter(game.id, { beatCompleted: false, manual: true });
    assert.equal(sagaComplete(game.arc()), true);
    ok("a saga is not called settled while the choice that settles it is open");
  }

  // ---- #47: quests are ticked when done and written down when given --------------------
  {
    const game = table("The quest log", harrowmere());
    const log = () => Object.fromEntries(listQuests(game.id).map((quest) => [quest.title, quest]));
    assert.deepEqual(Object.keys(log()).sort(), ["The Ferry Job", "The Smuggler's Debt"], "the arc's threads are on the log from the start");
    play(game, 20);
    const stepOf = (user, words) => Number((user.match(new RegExp(`^(\\d+)\\. [^\\n]*${words}`, "m")) ?? [])[1]);
    const contract = { title: "The Alderman's Contract", goal: "Stop the disappearances for Alderman Besskara: 50 gp a head, half paid now" };
    // Two claims with nothing to show for them, and the one the play tells.
    say(game.id, "player", "So that is what took them.", game.sheetId);
    say(game.id, "dm", "The nightly disappearances have their answer now: the bell was pulling people into the water, and Harrowmere's lake is still.");
    play(game, 2);
    fresh({ quests: ({ user }) => ({ done: [{ step: stepOf(user, "nightly disappearances"), quote: "the bell was pulling people into the water, and Harrowmere's lake is still" }, { step: stepOf(user, "stolen pay"), quote: "Pip has his stolen pay back" }, stepOf(user, "stolen pay")], taken: contract }) });
    await maybeCloseChapter(game.id, { beatCompleted: false, manual: true });
    const asked = sent("quests")[0];
    assert.match(asked.user, /^The party's open quests:\nQuest: The Ferry Job\n1\. Investigate the nightly disappearances/m);
    assert.match(asked.user, /The chapter that just closed, "The Word Spoken":\nThe party went down under the lake\./);
    assert.match(asked.user, /How that chapter ended, word for word:/);
    assert.equal(log()["The Ferry Job"].status, "done", "the main quest is finished when the story finishes it, with nobody asked");
    assert.equal(log()["The Ferry Job"].objectives[0].done, true);
    assert.equal(game.arc().subArcs.find((thread) => thread.name === "The Ferry Job").status, "resolved", "and its thread closes in the arc the GM steers by");
    assert.equal(log()["The Smuggler's Debt"].status, "active", "a quest the story has not finished stays open");
    assert.equal(log()["The Alderman's Contract"].objectives[0].text, contract.goal, "a job taken with its price is written down");
    const told = notes(game.id).join("\n");
    assert.match(told, /Quest finished: The Ferry Job\./);
    assert.match(told, /New quest: The Alderman's Contract\./);

    // The same job named again is not a second quest.
    play(game, 20);
    fresh({ quests: () => ({ done: [], taken: { title: "Besskara's Contract", goal: "Stop the disappearances for Alderman Besskara, 50 gp a head" } }) });
    await maybeCloseChapter(game.id, { beatCompleted: false, manual: true });
    assert.equal(listQuests(game.id).length, 3);
    assert.doesNotMatch(sent("quests")[0].user, /The Ferry Job/, "a finished quest is not asked about again");
    ok("a chapter's close ticks the quest the story finished and writes down the job the party took, once");
  }

  {
    // The saga's end: the check is told the central conflict is settled, and
    // a quest still needs its own words. Told that quests about the conflict
    // were finished with it, the run's check swept its log shut.
    const game = table("The log at the end", finale(true));
    play(game, 18);
    say(game.id, "player", "It is done, then.", game.sheetId);
    say(game.id, "dm", "What was pulling people into the water lies bound under Harrowmere, and there will be no more disappearances.");
    fresh({ quests: ({ user }) => ({ done: [{ step: Number((user.match(/^(\d+)\. Investigate/m) ?? [])[1]), quote: "What was pulling people into the water lies bound under Harrowmere" }, { step: Number((user.match(/^(\d+)\. Recover/m) ?? [])[1]), quote: "" }], taken: null }) });
    await maybeCloseChapter(game.id, { beatCompleted: false });
    play(game, 2);
    await maybeCloseChapter(game.id, { beatCompleted: false });
    assert.match(sent("quests")[0].user, /The saga "The Drowned Bell of Harrowmere" is over and its central conflict is settled\.$/m);
    assert.match(sent("quests")[0].user, /Lines of the play that speak of the steps:\n\(for step 1\) GM: What was pulling people/);
    assert.equal(listQuests(game.id).find((quest) => quest.title === "The Smuggler's Debt").status, "active", "the saga's end sweeps no other quest shut");
    assert.match(sent("quests")[0].user, /What the story has finished in this act:\n- In the shattered chapel the Tidefather rises/, "with the beats the arc knows are done");
    assert.equal(listQuests(game.id).find((quest) => quest.title === "The Ferry Job").status, "done", "at the saga's end the log shows the story as finished");

    // A person in the GM's seat keeps their own log.
    const human = table("A person's log", harrowmere());
    setDmMode(human.id, "human", lead.id);
    play(human, 20);
    fresh();
    await maybeCloseChapter(human.id, { beatCompleted: false, manual: true });
    assert.equal(sent("quests").length, 0);
    ok("the saga's end is told to the quest check, and a human GM's log is left alone");
  }

  // ---- #69: the table does not wait on the chapter close -------------------------------
  {
    // An ordinary close of the run was 55 to 85 seconds inside the turn's
    // job (summary, refresh, course check); an act's end up to 150.
    const game = table("Sealed at once", harrowmere());
    const chapters = () => listChapters(game.id);
    play(game, 20);
    fresh();
    const order = [];
    await sealChapter(game.id, { beatCompleted: false, manual: true });
    // What the turn waited for: the seal, and nothing a model writes.
    assert.equal(requests.length, 0, "the close returns before any model call");
    assert.equal(chapters()[0].status, "closed");
    assert.equal(chapters()[0].title, "Chapter 1", "sealed under its stand-in title");
    assert.equal(chapters()[1].status, "open", "and the next chapter is open for the next post");
    assert.match(notes(game.id).join("\n"), /^Chapter 1 comes to a close\.$/m);
    assert.equal(getChapterUpkeep(chapters()[0].id), "summary", "the row says what is still owed");
    assert.ok(getBoundarySnapshot(game.id, 2), "the rewind point is taken at the boundary");

    // A turn posted now runs between the steps, not after the lot.
    enqueueDmJob(game.id, async () => {
      order.push(`turn after ${requests.map((request) => request.kind).join(",")}`);
    });
    await chapterUpkeepSettled(game.id);
    assert.deepEqual(order, ["turn after chapter"], "the players' turn waited for the one step in flight, and ran before the arc's");
    assert.deepEqual(requests.map((request) => request.kind), ["chapter", "refresh", "course", "world", "quests"], "each piece is its own step, in order");
    assert.equal(chapters()[0].title, "The Word Spoken", "the chapter takes its name when the summary lands");
    assert.equal(chapters()[0].summary, "The party went down under the lake.");
    assert.match(notes(game.id).join("\n"), /^Chapter 1, "The Word Spoken", comes to a close\.$/m, "and so does the line the table read");
    assert.equal(chapters()[1].act, 2, "the open chapter is stamped with its act");
    assert.equal(getChapterUpkeep(chapters()[0].id), "", "nothing is owed, and the rewind point holds the work");
    ok("a chapter is sealed at once and its summary, arc refresh and quest check follow as steps a turn can run between");
  }

  {
    // The table plays on before the upkeep has finished: the rewind point
    // taken at the boundary stands, and the row says so.
    const game = table("Played on", harrowmere());
    play(game, 20);
    fresh({ refresh: () => ({ beatAnnotations: [{ beat: 3, detail: "they rowed out at dusk" }] }) });
    await sealChapter(game.id, { beatCompleted: false, manual: true });
    say(game.id, "player", "I light the lantern and go on.", game.sheetId);
    await chapterUpkeepSettled(game.id);
    const [first] = listChapters(game.id);
    assert.equal(getChapterUpkeep(first.id), "kept");
    assert.equal(game.arc().beats[2].detail, "they rowed out at dusk");
    assert.equal(JSON.parse(getBoundarySnapshot(game.id, 2).payload.campaign.story_arc_json).beats[2].detail, undefined, "the point taken at the boundary is not written over with play in it");

    // A rewind to that point owes the chapter's work again, and it is done.
    say(game.id, "dm", "The lantern shows the gate arch ahead.");
    fresh({ refresh: () => ({ beatAnnotations: [{ beat: 3, detail: "they rowed out at dusk" }] }) });
    const rewound = await performRollback(game.id, 2, lead.id);
    assert.equal(rewound.ok, true);
    assert.equal(game.arc().beats[2].detail, undefined, "the restored arc is the boundary's");
    await chapterUpkeepSettled(game.id);
    assert.equal(game.arc().beats[2].detail, "they rowed out at dusk", "and the refresh it was taken without is written again");
    assert.deepEqual(sent("chapter").length + sent("refresh").length, 2);
    ok("a rewind point taken before the upkeep landed is kept as it was, and a rewind to it owes the work again");
  }

  {
    // A restart: the row still says what is owed, and the next turn's end
    // takes it up.
    const game = table("After a restart", harrowmere());
    play(game, 20);
    fresh();
    await maybeCloseChapter(game.id, { beatCompleted: false, manual: true });
    const [first] = listChapters(game.id);
    setChapterUpkeep(first.id, "arc");
    play(game, 2);
    fresh();
    await sealChapter(game.id, { beatCompleted: false });
    await chapterUpkeepSettled(game.id);
    assert.deepEqual(requests.map((request) => request.kind), ["refresh", "course", "world", "quests"], "the arc's steps run again; the summary it already has is not rewritten");
    assert.notEqual(getChapterUpkeep(first.id), "arc");
    ok("work a restart left owed is taken up at the next turn's end");
  }

  console.log(`\n${passed} checks passed.`);
} finally {
  server.close();
  removeTempDir(dir);
}
