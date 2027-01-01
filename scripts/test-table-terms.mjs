// Issue 1321: a table asked for a peaceful errand (ask the herbalist which
// tea holds mint, read its price, tell her) with no payment, threat, magic or
// travel, and the story planner gave act 1 a boss fight as its last beat and
// the right answer a protective spell. Every act had to have a boss, act 1
// had to end on its fight, and only the very first plan ever read the
// table's premise and combat pace: act detail, the refresh, the re-plot, the
// sequel, the extension, the upgrade, the waypoint fill and the off-screen
// world arcs never did.
//
// 1. pure: the table's terms as the planner reads them, and a saga with no
//    boss anywhere is a whole saga;
// 2. with a database and a scripted model: the planner is told the limits
//    and that an act may have no boss, a peaceful plan is kept as written,
//    the passes after the first plan are handed the table's premise and
//    pace, and the waypoint judge may credit a foe settled without a fight.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-table-terms-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.OPENAI_COMPAT_CONTEXT = "32768";
register("./lib/register-alias.mjs", import.meta.url);

const { pacingLine, tableTermsLines, TABLE_LIMITS_RULE } = await import("../src/lib/dm/table-terms-logic.ts");
const { completeBeat, lengthProfile, parseOpeningActJson, parseSagaPlanJson, renderArcForPrompt, sagaShapeProblems, sagaWithOpeningAct } =
  await import("../src/lib/dm/arc-logic.ts");

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`ok: ${name}`);
}
const text = (value) => JSON.stringify(value);
const step = (kind, words) => ({ kind, text: words });
const standard = lengthProfile("standard");

const PREMISE =
  "At Mera's herbalist shop, ask which tea contains mint, read its price, and report it back without buying. There is no payment, reward, threat, magical property or travel.";

// The plan a planner that honors the premise writes: no act builds to a
// fight, so no act has a boss, and the saga has no final boss.
const peacefulPlan = {
  title: "The Herbalist's Question",
  premise: PREMISE,
  stakes: "Mera's trust in the party's word.",
  villain: null,
  actPlan: [
    { title: "Mint and Chamomile", place: "Mera's herbalist shop", milestone: "The party tells Mera the right price", boss: null, allies: [], hooks: [] },
    { title: "The Market Morning", place: "The market square", milestone: "The party settles a price dispute between two stalls", boss: null, allies: [], hooks: [] },
    { title: "The Guild Fair", place: "The guild hall", milestone: "The party judges the guild's tea contest", boss: null, allies: [], hooks: [] },
    { title: "The Drying Lofts", place: "The drying lofts", milestone: "The party saves the wet harvest", boss: null, allies: [], hooks: [] },
    { title: "The Long Table", place: "The harvest green", milestone: "The town sits down to one table", boss: null, allies: [], hooks: [] },
  ],
  finale: "The town's tea fair opens on the party's word.",
  finaleBoss: null,
  cast: [{ name: "Mera", role: "herbalist", agenda: "keep her labels honest" }],
  subArcs: [],
};
const peacefulOpening = {
  beats: [
    { text: "Mera asks which tea holds mint", waypoints: [step("place", "Mera's herbalist shop"), step("npc", "Mera")] },
    { text: "The party reads the labels on the shelf", waypoints: [step("narrative", "Silver Tea is mint, 2 copper")] },
    { text: "A label turns out to be in the wrong jar", waypoints: [step("narrative", "The jars are put right")] },
    { text: "Mera hears the right price", waypoints: [step("npc", "Mera")] },
  ],
  events: [{ kind: "npc_encounter", name: "A neighbour drops by", detail: "Asks after chamomile", trigger: "when the party reads the labels", actHint: 1 }],
};
const peacefulDetail = {
  beats: [
    { text: "Two stalls argue over a price", waypoints: [step("place", "The market square")] },
    { text: "The party finds the true scale", waypoints: [step("npc", "The weighmaster")] },
    { text: "The scale is carried across the square", waypoints: [step("narrative", "Both stalls look on")] },
    { text: "The stalls agree on a price", waypoints: [step("narrative", "Both stalls agree")] },
  ],
  title: "The Market Morning",
  milestone: "The party settles a price dispute between two stalls",
  finale: "The town's tea fair opens on the party's word.",
  bossEvent: null,
  newEvents: [],
  newCast: [],
};

// ---- pure: the table's terms ---------------------------------------------------------
{
  assert.equal(pacingLine("balanced"), "", "a balanced table adds nothing");
  assert.equal(pacingLine(undefined), "");
  assert.match(pacingLine("rare"), /give an act a boss only when its story turns on a fight/);
  assert.match(pacingLine("frequent"), /this table wants more fights/);

  const terms = tableTermsLines({ description: PREMISE, theme: "a quiet market town", gameSettings: { genre: "custom", customGenreText: "Cozy, low stakes.", combatPace: "rare" } });
  assert.match(terms, /^What the table set this story up as; it bounds the whole plan:/);
  assert.match(terms, /^The table's own premise: At Mera's herbalist shop/m);
  assert.match(terms, /^World\/theme set by the table: a quiet market town$/m);
  assert.match(terms, /^Tone and world, set by the table: Cozy, low stakes\.$/m);
  assert.match(terms, /^Pacing: this table wants fewer fights/m);
  assert.doesNotMatch(
    tableTermsLines({ description: "", theme: "", gameSettings: { genre: "high_fantasy", customGenreText: "ignored", combatPace: "balanced" } }),
    /Tone and world/,
    "a preset genre's leftover custom text is not the table's",
  );
  assert.equal(tableTermsLines({ description: "", theme: "", gameSettings: { genre: "high_fantasy" } }), "", "a table that set nothing adds no block");
  assert.match(TABLE_LIMITS_RULE, /an act with no fight to build to has no boss and no fight step/);
  ok("the table's premise, world and pace read as one block, and only what the table set is in it");
}

// ---- pure: a saga with no boss anywhere ------------------------------------------------
{
  const arc = sagaWithOpeningAct(parseSagaPlanJson(text(peacefulPlan), standard), parseOpeningActJson(text(peacefulOpening)), standard);
  assert.ok(arc, "a plan with no boss is still a plan");
  assert.deepEqual(arc.saga.sketches.map((sketch) => sketch.boss), [null, null, null, null, null]);
  assert.equal(arc.saga.finaleBoss, null);
  assert.equal(arc.beats.flatMap((beat) => beat.waypoints ?? []).filter((waypoint) => waypoint.kind === "fight").length, 0, "and act 1 ends on its turning point, not a fight");
  assert.deepEqual(sagaShapeProblems(arc), [], "nothing about it asks for another plot");
  assert.doesNotMatch(renderArcForPrompt(arc), /planned boss|final boss:|final boss is/i, "and the GM is never shown a boss it does not have");
  ok("a saga whose acts build to something other than a fight is whole, and asks for no boss");
}

// ---- a scripted model ----------------------------------------------------------------
const requests = [];
const script = { judge: "[]" };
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
    const kinds = [
      ["closing a chapter", "chapter"],
      ["maintain the AI GM's secret story arc", "refresh"],
      ["checking the secret story plan", "course"],
      ["writing the opening act", "opening"],
      ["You plot the secret story saga", "plan"],
      ["has finished the current act", "detail"],
      ["closing an act", "recap"],
      ["OFF-SCREEN side", "world"],
      ["checking which steps of a D&D story", "judge"],
    ];
    const kind = kinds.find(([words]) => system.includes(words))?.[1] ?? "other";
    requests.push({ kind, system, user });
    const replies = {
      chapter: () => ({ title: "Mint and Chamomile", summary: "The party told Mera the price of the mint tea.", highlights: ["Mera heard the right price."], facts: [] }),
      refresh: () => ({}),
      course: () => ({ antagonist: "at large", stakes: "open", acts: [], note: "" }),
      opening: () => peacefulOpening,
      plan: () => peacefulPlan,
      detail: () => peacefulDetail,
      recap: () => ({ title: "Mint and Chamomile", recap: "You told Mera the price." }),
      world: () => [],
      judge: () => script.judge,
      other: () => ({}),
    };
    const answer = replies[kind]();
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

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setCampaignStatus, setStoryArc, updateStorySettings, allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { maybeCloseChapter: sealChapter } = await import("../src/lib/dm/chapter-close.ts");
const { chapterUpkeepSettled } = await import("../src/lib/dm/chapter-upkeep.ts");
// The close as these checks read it: the chapter sealed, and what is written
// about it behind play (its summary, its facts, the arc's refresh) landed.
const maybeCloseChapter = async (campaignId, signals) => {
  await sealChapter(campaignId, signals);
  await chapterUpkeepSettled(campaignId);
};
const { generateStoryArc } = await import("../src/lib/dm/arc.ts");
const { judgeWaypoints } = await import("../src/lib/dm/waypoint-tick.ts");

const lead = createUser(`lead${randomBytes(3).toString("hex")}`, "x", { isAdmin: true });
function play(campaignId, sheetId, lines, words = ["I ask Mera which tea holds mint.", "Mera points to the shelf of tins."]) {
  for (let index = 0; index < lines; index += 1) {
    insertCampaignMessage({
      campaignId,
      seq: allocateSeq(campaignId),
      authorType: index % 2 ? "dm" : "player",
      userId: index % 2 ? null : lead.id,
      characterId: index % 2 ? null : sheetId,
      content: words[index % 2],
    });
  }
}
function table(title) {
  const campaign = createCampaign(lead.id, {
    title,
    description: PREMISE,
    theme: "a quiet market town",
    maxPlayers: 2,
    startingLevel: 1,
    difficulty: "normal",
    gameSettings: { ttsEnabled: false, combatPace: "rare", worldSimulation: true },
  });
  updateStorySettings(campaign.id, { textProvider: "custom", customBaseUrl: baseUrl, customModel: "fake", imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(campaign.id, "active");
  const sheet = createSheet(campaign.id, lead.id, 1, createSheetSchema.parse({
    name: "Bram", race: "human", class: "fighter", abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 }, maxHp: 12, ac: 16,
    hitDice: { die: "d10", total: 1, spent: 0 },
    proficiencies: { saves: ["str", "con"], skills: ["athletics"], languages: ["common"], tools: [], armor: [], weapons: [] },
  }));
  ensureOpenChapter(campaign.id);
  return { id: campaign.id, sheetId: sheet.id, arc: () => getCampaignById(campaign.id).storyArc };
}
const sent = (kind) => requests.filter((request) => request.kind === kind);
const TERMS = /The table's own premise: At Mera's herbalist shop[\s\S]*Pacing: this table wants fewer fights/;

try {
  // ---- the reported table: a peaceful premise is planned peacefully ------------------
  const game = table("The mint tea");
  {
    requests.length = 0;
    await generateStoryArc(game.id);
    const [planAsk] = sent("plan");
    assert.ok(planAsk, "the saga was plotted");
    assert.ok(planAsk.system.includes(TABLE_LIMITS_RULE), "the planner is told the premise bounds the plan");
    assert.match(planAsk.system, /"boss": \{"name": string, "detail": string, "kind": string\}\|null/, "an act's boss may be null");
    assert.match(planAsk.system, /or is null when the act builds to something other than a fight/);
    assert.match(planAsk.system, /"finaleBoss": \{"name": string, "detail": string, "kind": string\}\|null/);
    assert.match(planAsk.user, /^Premise: At Mera's herbalist shop/m);
    assert.match(planAsk.user, /give an act a boss only when its story turns on a fight/, "and the table's pace reaches it");
    const [openingAsk] = sent("opening");
    assert.match(openingAsk.system, /when act 1 has no boss, the turning point that settles its milestone/, "act 1 need not end on a fight");
    assert.match(openingAsk.system, /A fight step is for a foe with the will and the means to hurt the party\. They may still be talked down/);
    assert.ok(openingAsk.system.includes(TABLE_LIMITS_RULE));
    assert.equal(sent("plan").length + sent("opening").length, 2, "a plan with no boss is not plotted again");
    const arc = game.arc();
    assert.deepEqual(arc.saga.sketches.map((sketch) => sketch.boss), [null, null, null, null, null]);
    assert.equal(arc.villain, undefined, "and nobody is made up to be against");
    assert.equal(arc.saga.finaleBoss, null);
    assert.equal(arc.beats.flatMap((beat) => beat.waypoints ?? []).filter((waypoint) => waypoint.kind === "fight").length, 0);
    const [worldAsk] = sent("world");
    assert.ok(worldAsk, "the off-screen clocks were planned");
    assert.match(worldAsk.user, TERMS, "the off-screen clocks are planned against the table's terms");
    assert.ok(worldAsk.system.includes(TABLE_LIMITS_RULE));
    ok("a peaceful premise: the planner is told its limits, act 1 ends on a turning point, and no act has a boss");
  }

  // ---- the passes after the first plan read the table's terms too ---------------------
  {
    let arc = game.arc();
    for (let beat = 1; beat <= arc.beats.length; beat += 1) {
      arc = completeBeat(arc, beat)?.arc ?? arc;
    }
    setStoryArc(game.id, arc);
    play(game.id, game.sheetId, 20);
    requests.length = 0;
    await maybeCloseChapter(game.id, { beatCompleted: false, manual: true });
    const [refreshAsk] = sent("refresh");
    assert.ok(refreshAsk, "the arc was refreshed at the close");
    assert.match(refreshAsk.user, TERMS, "the refresh reads the table's premise and pace");
    assert.ok(refreshAsk.system.includes(TABLE_LIMITS_RULE));
    const [detailAsk] = sent("detail");
    assert.ok(detailAsk, "act 2 was written from its sketch");
    assert.match(detailAsk.user, TERMS, "act 2 is written against the table's premise and pace");
    assert.ok(detailAsk.system.includes(TABLE_LIMITS_RULE));
    assert.match(detailAsk.system, /they build to its own climax \(its boss, when it has one\)/);
    assert.match(detailAsk.system, /null when the sketch planned no boss/);
    assert.doesNotMatch(detailAsk.user, /Planned boss:/, "a sketch with no boss names none");
    const after = game.arc();
    assert.deepEqual(after.beats.filter((beat) => beat.act === 2).map((beat) => beat.text), peacefulDetail.beats.map((beat) => beat.text));
    assert.equal(after.events.some((event) => event.kind === "setpiece"), false, "and no boss set piece is added for it");
    ok("the refresh and the next act's detail are handed the table's premise and pace, and act 2 stays peaceful");
  }

  // ---- a foe settled without a fight ---------------------------------------------------
  {
    const judged = table("Talked down");
    // A foe on the way, not the act's boss (a boss's step moves to the act's
    // last beat).
    const opening = { ...peacefulOpening, beats: [{ text: "Garrick will not let anyone in", waypoints: [step("npc", "Mera"), step("fight", "Old Garrick")] }, ...peacefulOpening.beats.slice(1)] };
    setStoryArc(judged.id, sagaWithOpeningAct(parseSagaPlanJson(text(peacefulPlan), standard), parseOpeningActJson(text(opening)), standard));
    play(judged.id, judged.sheetId, 4, ["I tell Garrick the shop is open to all, and he grumbles and steps aside.", "Garrick shrugs and lets you pass."]);
    requests.length = 0;
    script.judge = [{ step: 2, quote: "Garrick shrugs and lets you pass." }];
    const ticked = await judgeWaypoints(judged.id);
    const [judgeAsk] = sent("judge");
    assert.ok(judgeAsk, "the judge was asked");
    assert.match(judgeAsk.system, /has also happened when the party settled them without a fight/, "the judge may credit a foe talked down");
    assert.deepEqual(ticked, ["Old Garrick"], "and its answer ticks the fight step");
    assert.deepEqual(judged.arc().beats[0].waypoints.map((waypoint) => waypoint.done), [false, true]);
    ok("a fight step can be settled without a fight, so a peaceful table is never held at it");
  }

  console.log(`test-table-terms: ${passed} checks passed`);
} finally {
  server.close();
  removeTempDir(dir);
}
