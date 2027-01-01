// Begin, end to end: a table started through the campaign route reaches its
// first DM narration through the real queue, in the order the kickoff
// promises. Every other suite opens its world already active, or calls the
// setup pass by itself, so the start that every campaign goes through (the
// lobby rule, the kickoff note, setup, then the arc, then chapter 1's rewind
// point, then the opening turn) was never run whole. Quick Start, the first
// thing a new player presses, gets the same walk from POST /api/starter.
//
// The model is the scripted fake (scripts/lib/enforce-narrator.mjs). It
// hands its replies out in request order, so a planning call added or
// skipped ahead of them would hand one pass's JSON to the next and degrade
// quietly; each pass is therefore found by its system prompt and the test
// checks every scripted reply reached the call it was written for. The
// turn's own requests are the ones that carry the DM's tools.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, held, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { standInStoryteller } from "./lib/stand-in-storyteller.mjs";

// An AI-run table through the routes needs a storyteller set up (the routes
// refuse one otherwise, and seat a person when none is named); this one never
// answers.
standInStoryteller();

const { test, finish } = suite("test-begin-first-turn");

// No speech server, whatever the environment says: Quick Start's table asks
// whether narration can be read aloud, and the answer must not depend on
// what runs on this machine.
process.env.TTS_PROVIDER = "off";

const campaigns = await import("../src/lib/db/campaigns.ts");
const { getLatestDmMessage, insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { isNarration, isPrologue } = await import("../src/lib/dm/ooc-question.ts");
const { requestDmTurn } = await import("../src/lib/dm/loop.ts");
const { getBoundarySnapshot } = await import("../src/lib/db/snapshots.ts");
const { getDmStatus } = await import("../src/lib/dm/status.ts");
const { dmQueueDepth } = await import("../src/lib/dm/queue.ts");
const { STARTER_ONE_SHOT } = await import("../src/lib/starter/one-shot.ts");

const OUTLINE = "1. The sexton rang the bell for the smugglers. 2. The crypt opens on the river.";
const SETUP = JSON.stringify({
  premise: "The chapel bell has stopped and the sexton is gone.",
  openingScene: "The council room above the granary, at dusk, with Tamsin Reed at the ledger.",
  secretOutline: OUTLINE,
});
const ARC = JSON.stringify({
  premise: "The chapel bell has stopped and the sexton is gone.",
  stakes: "The village loses its nerve and its river trade.",
  antagonist: "The Hook, a smuggling crew working under the chapel.",
  acts: [
    { beats: ["Tamsin Reed hires the party for the council", "The sexton's ledger is found", "The crypt gate is forced"] },
    { beats: ["The Hook's cache under the chapel", "The bell is raised again"] },
  ],
  finale: "Ring the bell again with the Hook driven off.",
  cast: [{ name: "Tamsin Reed", role: "council clerk", agenda: "Keep the granary's books shut" }],
});

async function send(world, user, name, method, body, campaignId = world.campaignId) {
  const route = await world.route(name);
  world.signIn(user);
  const response = await route[method](
    new Request("http://test/", {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    }),
    { params: Promise.resolve({ campaignId }) },
  );
  return { status: response.status, json: await response.json().catch(() => ({})) };
}

const begin = (world, user, campaignId) =>
  send(world, user, "campaigns/[campaignId]", "PATCH", { status: "active" }, campaignId);
const ready = (world, user, campaignId) =>
  send(world, user, "campaigns/[campaignId]/ready", "POST", { ready: true }, campaignId);

// The story chosen before the setup pass writes it out (story-pitch.ts): what
// follows the mark is kept.
const STORY = "Ansel Birch, the sexton, sells the bell metal a pound at a time to pay his brother's keep. ".repeat(5).trim();
const PITCH = `Three pitches.\n\n===\n${STORY}`;

// A DM turn's request offers the DM's tools; setup and the arc ask for JSON,
// each under its own system prompt (src/lib/dm/setup.ts, src/lib/dm/arc.ts).
const isTurnRequest = (body) => Array.isArray(body.tools) && body.tools.length > 0;
const systemPrompt = (body) => String(body?.messages?.[0]?.content ?? "");
const SETUP_PROMPT = /You design the seed/;
const ARC_PROMPT = /You plot the secret story saga/;
// What the fake model narrates once its script runs out: the opening turn's
// own words, which the empty-turn fallback line would not contain.
const OPENING = /The moment settles, and the table waits/;

function transcript(campaignId) {
  const all = listRecentMessages(campaignId, 50);
  return {
    kickoff: all.filter((message) => message.authorType === "system"),
    dm: all.filter((message) => message.authorType === "dm"),
  };
}

await test("Begin is refused until the table is ready, then runs setup, the arc, chapter 1's rewind point and one opening narration, in that order.", async () => {
  const world = await openWorld({ status: "lobby", gameSettings: { ttsEnabled: false, aiStorySetup: true } });
  world.addHero({ name: "Kara", class: "fighter", level: 1 });
  const model = await fakeModel();
  model.pointAt(world);
  model.script([reply({ text: PITCH }), reply({ text: SETUP }), reply({ text: ARC })]);
  model.sceneNotes([{ people: [{ name: "Tamsin Reed", manner: "Reads every sum twice.", wants: "The party gone before the auditor comes." }] }, { first: "The clapper is carried in on a door.", line: "Tamsin Reed: \"Mind the ledger.\"", press: "The door bearers will not wait." }]);

  const early = await begin(world, world.owner);
  assert.equal(early.status, 400, JSON.stringify(early.json));
  assert.match(early.json.error ?? "", /ready up/);
  assert.equal(world.campaign().status, "lobby");
  // The route returns before any job it queued reaches the model, so the
  // queue is read first, then given the time a queued job would need.
  assert.equal(dmQueueDepth(world.campaignId), 0, "a refused start queued DM work");
  await settleQueue(world.campaignId);
  assert.equal(model.requests.length, 0, "a refused start reached the model");

  assert.equal((await ready(world, world.owner)).status, 200);
  const started = await begin(world, world.owner);
  assert.equal(started.status, 200, JSON.stringify(started.json));
  await settleQueue(world.campaignId);

  const campaign = world.campaign();
  assert.equal(campaign.status, "active");
  assert.equal(campaign.dmOutline, `${STORY}\n\n${OUTLINE}`, "the setup pass did not run, or lost the story it was told");
  assert.ok(campaign.storyArc, "the arc planner wrote no arc");

  const { kickoff, dm } = transcript(world.campaignId);
  assert.equal(kickoff.length, 1, "one kickoff note");
  assert.match(kickoff[0].content, /The party is assembled/);
  // The table reads the note; the instruction for the opening is the
  // model's alone (found playing Quick Start: it showed in the story log).
  assert.doesNotMatch(kickoff[0].content, /Introduce the opening scene/, "the DM's instruction is in the table's note");
  const opening = model.requests.find(isTurnRequest);
  assert.match(JSON.stringify(opening?.messages ?? []), /The party is assembled and the adventure begins\. Introduce the opening scene/, "the opening turn was not asked for the opening scene");
  // The opening has its notes: no turn comes before it to make them after.
  assert.match(JSON.stringify(opening?.messages ?? []), /- Tamsin Reed talks like this: Reads every sum twice\. Wants now: The party gone before the auditor comes\./, "the opening was told without its notes");
  assert.deepEqual(model.sceneNoteRequests.slice(0, 2).map((body) => body.response_format?.json_schema.name), ["scene_notes", "moment_notes"], "each ask carries the shape of its own reply");
  assert.match(JSON.stringify(opening?.messages ?? []), /How you open [^"]*- What happens: The clapper is carried in on a door\./, "nobody worked out how the story opens");
  // Issue 1318: a job the premise gives the party is where the story opens,
  // and it goes on the quest log even when the arc's planner left it off.
  assert.match(JSON.stringify(opening?.messages ?? []), /A job the premise already gives them goes on the quest log: add it with set_quest unless the quest log already holds it/);
  assert.match(JSON.stringify(opening?.messages ?? []), /when play finishes or fails a whole quest \(the job reported done, the captive freed, the chance lost\), set_quest it done or failed by its name in that same reply/, "the GM is told to settle a quest the story finished");
  // Issue 1319: the opening starts where the premise puts the party and
  // takes no step for them, not through the door it starts them before.
  assert.match(JSON.stringify(opening?.messages ?? []), /Open where the premise puts the party[^"]*take no step for them[^"]*before a building is outside it, not inside/, "the opening turn was not held to where the premise starts the party");
  assert.equal(dm.length, 1, `expected one opening narration, found ${dm.length}`);
  assert.match(dm[0].content, OPENING, "the opening turn narrated nothing of its own");
  assert.ok(dm[0].seq > kickoff[0].seq, "the narration came before the kickoff");

  // Chapter 1's rewind point is the world before the opening scene, and
  // after setup and the arc, so a rewind to chapter 1 keeps both.
  const snapshot = getBoundarySnapshot(world.campaignId, 1);
  assert.ok(snapshot, "no chapter 1 rewind point");
  assert.ok(snapshot.meta.boundarySeq < dm[0].seq, "the rewind point was taken after the opening");
  assert.equal(snapshot.payload.campaign.dm_outline, `${STORY}\n\n${OUTLINE}`, "the rewind point was taken before the setup pass");
  assert.match(String(snapshot.payload.campaign.story_arc_json ?? ""), /The sexton's ledger is found/, "the rewind point was taken before the arc");

  // Each scripted reply reached the call it was written for: the pitch, the
  // setup pass that writes it out, then the arc, which reads the outline and
  // pitches nothing of its own.
  assert.match(systemPrompt(model.requests[0]), /First pitch three different stories/, "the first call was not the pitch");
  assert.match(systemPrompt(model.requests[1]), SETUP_PROMPT, "the second call was not the setup pass");
  assert.ok(model.requests[1].messages[1].content.includes(STORY), "the setup pass was not told the story");
  assert.match(systemPrompt(model.requests[2]), ARC_PROMPT, "the third call was not the arc planner");
  assert.ok(model.requests[2].messages[1].content.includes(STORY), "the arc planner was not told the story");
  // Both ran before the turn, and the turn read what they wrote: with an arc
  // in place the prompt carries the arc instead of the outline
  // (src/lib/dm/prompt.ts), so the arc's beats are the proof.
  const firstTurn = model.requests.findIndex(isTurnRequest);
  assert.ok(firstTurn >= 3, `the turn ran before setup and the arc (request ${firstTurn})`);
  assert.match(JSON.stringify(model.requests[firstTurn].messages), /The sexton's ledger is found/);
  assert.equal(getDmStatus(world.campaignId), "idle");

  // A second Begin changes nothing.
  const again = await begin(world, world.owner);
  assert.equal(again.status, 400);
  assert.match(again.json.error ?? "", /already started/);
  await settleQueue(world.campaignId);
  assert.equal(transcript(world.campaignId).dm.length, 1, "a second Begin narrated again");
  model.close();
  world.close();
});

await test("Quick Start: the starter route, a ready-made hero, Begin, and the opening narration.", async () => {
  const world = await openWorld({ status: "lobby" });
  const created = await send(world, world.owner, "starter", "POST", { solo: true });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  assert.equal(created.json.campaign.role, "owner", "the starter told its creator they are a player");
  const campaignId = created.json.campaign.id;
  assert.equal(campaigns.getCampaignById(campaignId).status, "lobby");

  const model = await fakeModel();
  model.pointAt({ owner: world.owner, campaignId });
  // The starter's outline is written before Begin, so the setup pass stands
  // aside (src/lib/dm/setup.ts) and the arc planner is the first call.
  model.script([reply({ text: ARC })]);

  const seated = await send(world, world.owner, "campaigns/[campaignId]/sheet/pregen", "POST", { id: "kara" }, campaignId);
  assert.equal(seated.status, 201, JSON.stringify(seated.json));
  assert.match(seated.json.sheet?.name ?? "", /Kara/);

  assert.equal((await ready(world, world.owner, campaignId)).status, 200);
  const started = await begin(world, world.owner, campaignId);
  assert.equal(started.status, 200, JSON.stringify(started.json));
  await settleQueue(campaignId);

  const table = campaigns.getCampaignById(campaignId);
  assert.equal(table.status, "active");
  assert.equal(table.dmOutline, STARTER_ONE_SHOT.outline, "the starter's outline was replaced");
  assert.ok(table.storyArc, "the arc planner wrote no arc");
  assert.ok(!model.requests.some((body) => SETUP_PROMPT.test(systemPrompt(body))), "the setup pass ran over the starter's outline");
  assert.match(systemPrompt(model.requests[0]), ARC_PROMPT, "the arc's reply went to another call");
  assert.match(JSON.stringify(model.requests[0].messages), /Aldo Merrin/, "the arc planner never read the starter's outline");

  const { kickoff, dm } = transcript(campaignId);
  assert.equal(kickoff.length, 1);
  assert.equal(dm.length, 1, `expected one opening narration, found ${dm.length}`);
  assert.ok(dm[0].seq > kickoff[0].seq);
  assert.match(dm[0].content, OPENING, "the opening turn narrated nothing of its own");
  const firstTurn = model.requests.findIndex(isTurnRequest);
  assert.ok(firstTurn > 0, "the opening turn never asked the model");
  assert.match(JSON.stringify(model.requests[firstTurn].messages), /The sexton's ledger is found/, "the opening turn did not read the arc");
  // The premise has them arrive at dusk, and the opening turn is told so.
  assert.match(JSON.stringify(model.requests[firstTurn].messages), /Date and time: Midweek, Greening 1, year 1 \(18:00\), evening/);
  model.close();
  world.close();
});

// A table begun the whole way, its opening narrated: setup, the arc, then
// the opening turn's own words.
async function begun() {
  const world = await openWorld({ status: "lobby", gameSettings: { ttsEnabled: false, aiStorySetup: true } });
  world.addHero({ name: "Kara", class: "fighter", level: 1 });
  const model = await fakeModel();
  model.pointAt(world);
  model.script([reply({ text: PITCH }), reply({ text: SETUP }), reply({ text: ARC })]);
  assert.equal((await ready(world, world.owner)).status, 200);
  assert.equal((await begin(world, world.owner)).status, 200);
  await settleQueue(world.campaignId);
  assert.equal(transcript(world.campaignId).dm.length, 1, "the table never got its opening");
  return { world, model };
}

const rewindToChapterOne = (world) =>
  send(world, world.owner, "campaigns/[campaignId]/chapters/rollback", "POST", { chapterIndex: 1, confirm: true });

// What the table is read before the first scene (src/lib/dm/prologue.ts).
const PROLOGUE = [
  "Folk here live by the river and the granary, and nobody fords after the bell. It has not rung for nine days. The sexton went up to grease it and did not come down, and the council has locked the chapel until somebody will say why.",
  "Kara is the one with the soldier's boots. The carter who brought her says she walked beside the mules the whole way and never once asked how far it was.",
  "The council has asked her up to the room above the granary, where there is a lamp lit and a chair drawn out for her.",
].join("\n\n");

await test("The table is read a prologue while the story is planned: once, from what it may know, and the opening goes on from it.", async () => {
  const world = await openWorld({ status: "lobby", gameSettings: { ttsEnabled: false, aiStorySetup: true } });
  world.addHero({ name: "Kara", class: "fighter", level: 1, backstory: "Walked home from a war that had already ended." });
  const model = await fakeModel();
  model.pointAt(world);
  model.script([reply({ text: PITCH }), reply({ text: SETUP }), reply({ text: ARC })]);
  model.prologue(`**Prologue**\n\n${PROLOGUE}\n\nWhat do you do?`);
  assert.equal((await ready(world, world.owner)).status, 200);
  assert.equal((await begin(world, world.owner)).status, 200);
  await settleQueue(world.campaignId);

  const { kickoff, dm } = transcript(world.campaignId);
  assert.equal(dm.length, 2, "the prologue and the opening scene");
  const [prologue, opening] = dm;
  assert.equal(prologue.content, PROLOGUE, "the title and the closing question are not part of it");
  assert.ok(isPrologue(prologue) && !isNarration(prologue) && isNarration(opening));
  assert.ok(kickoff[0].seq < prologue.seq && prologue.seq < opening.seq);
  assert.match(opening.content, OPENING, "the table read the prologue and never got its first scene");

  // It is told what the players may know and nothing of the secret story.
  assert.equal(model.prologueRequests.length, 1);
  const asked = JSON.stringify(model.prologueRequests[0].messages);
  assert.match(asked, /The chapel bell has stopped and the sexton is gone/);
  assert.match(asked, /The council room above the granary/);
  assert.match(asked, /Walked home from a war/);
  assert.match(asked, /tell of their own hero as/, "one player is spoken to");
  assert.doesNotMatch(asked, /smugglers|Ansel Birch|crypt opens/, "the prologue was told the secret story");

  // The planner keeps to it, and plans a story that has not begun.
  const plan = model.requests.find((body) => ARC_PROMPT.test(systemPrompt(body)));
  assert.ok(plan.messages[1].content.includes(PROLOGUE), "the plan was made without what the players were told");
  assert.doesNotMatch(plan.messages[1].content, /already under way/, "the prologue was taken for play");

  // The opening turn reads it once, in the note it answers, and is not asked
  // to introduce what the table has just read.
  const lines = model.requests.find(isTurnRequest).messages;
  assert.equal(JSON.stringify(lines).split("nobody fords after the bell").length - 1, 1);
  assert.equal(lines.findLast((line) => line.role !== "system").role, "user", "the opening answered a line of its own");
  assert.match(JSON.stringify(lines), /Begin the first scene where the prologue left off[^"]*Open where the premise puts the party/);
  assert.doesNotMatch(JSON.stringify(lines), /Introduce the opening scene/);

  // The passage a reroll or a picture means is the opening, and a rewind to
  // chapter 1 keeps the prologue and tells the opening again.
  assert.equal(getLatestDmMessage(world.campaignId).id, opening.id);
  model.script([]);
  assert.equal((await rewindToChapterOne(world)).status, 200);
  await settleQueue(world.campaignId);
  const after = transcript(world.campaignId).dm;
  assert.deepEqual([after.length, after[0].id], [2, prologue.id], "the prologue is read once, and the opening told again");
  assert.match(JSON.stringify(model.requests.find(isTurnRequest)?.messages ?? []), /Begin the first scene where the prologue left off/);
  model.close();
  world.close();
});

await test("A rewind to chapter 1 takes the opening with it, and the DM tells the opening again on its own.", async () => {
  const { world, model } = await begun();
  model.script([]);
  const rewound = await rewindToChapterOne(world);
  assert.equal(rewound.status, 200, JSON.stringify(rewound.json));
  await settleQueue(world.campaignId);

  const all = listRecentMessages(world.campaignId, 50);
  const note = all.find((message) => /The story rewinds to the start of Chapter 1/.test(message.content));
  assert.ok(note, "no rewind note");
  const dm = all.filter((message) => message.authorType === "dm");
  // Found on 2026-10-23: the table read the note and then sat silent for 25
  // minutes, the opening gone and nothing asking for another.
  assert.equal(dm.length, 1, `expected one new opening narration, found ${dm.length}`);
  assert.ok(dm[0].seq > note.seq, "the narration is not the new opening");
  const turn = model.requests.find(isTurnRequest);
  assert.ok(turn, "no turn reached the model after the rewind");
  assert.match(JSON.stringify(turn.messages), /The party is assembled and the adventure begins\. Introduce the opening scene/, "the new turn was not asked for the opening scene");
  assert.equal(getDmStatus(world.campaignId), "idle");
  model.close();
  world.close();
});

await test("A rewind goes ahead of the work queued behind the turn it stops, and that work runs after it.", async () => {
  const { world, model } = await begun();
  const ARC_AGAIN = ARC.replace("The sexton's ledger is found", "The bell-rope is found cut");
  const slow = held(reply({ text: "The council falls quiet as" }));
  model.script([slow.entry, reply({ text: ARC_AGAIN })]);
  // A player speaks; the DM's answer is still being written.
  const seq = campaigns.allocateSeq(world.campaignId);
  insertCampaignMessage({ campaignId: world.campaignId, seq, authorType: "player", userId: world.owner.id, content: "I ask the council what they need." });
  requestDmTurn(world.campaignId);
  while (!model.requests.some(isTurnRequest)) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  // The lead asks for a new story plan (queued behind the turn), then rewinds.
  assert.equal((await send(world, world.owner, "campaigns/[campaignId]/arc", "POST", {})).status, 202);
  const rewound = await rewindToChapterOne(world);
  assert.equal(rewound.status, 200, JSON.stringify(rewound.json));
  slow.release();
  await settleQueue(world.campaignId);

  // The rewind restores the arc of chapter 1's rewind point. Behind the
  // queue it ran after the new plan and put the old one back; first, it
  // runs before, and the plan the lead asked for is the one that stands.
  const arc = JSON.stringify(world.campaign().storyArc);
  assert.match(arc, /The bell-rope is found cut/, "the new plan was undone by the rewind behind it");
  const arcAt = model.requests.findIndex((body) => ARC_PROMPT.test(systemPrompt(body)));
  const openingAt = model.requests.findIndex((body, index) => index > arcAt && isTurnRequest(body));
  assert.ok(arcAt > 0 && openingAt > arcAt, "the opening was not told after the new plan");
  assert.match(JSON.stringify(model.requests[openingAt].messages), /The bell-rope is found cut/, "the new opening did not read the new plan");
  const dm = transcript(world.campaignId).dm;
  assert.equal(dm.length, 1, `expected the one new opening, found ${dm.length}`);
  assert.doesNotMatch(dm[0].content, /The council falls quiet as/, "the stopped turn's words survived the rewind");
  model.close();
  world.close();
});

finish();
