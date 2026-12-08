// The Plan scope of Ask (issue 1227), through the real route and a stand-in
// model: a player's seat and a table a person runs are refused before any
// model call, the seat that keeps the story's secrets is answered with the
// plan in front of the model, the ask is private and listed to nobody else,
// it changes nothing in the story, and each kind of proposal is approved
// through the route its hand control uses (the arc's PATCH, the facts' POST,
// the director's POST), which refuses it exactly as it refuses a hand edit.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, held, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-ask-plan-route");

const campaigns = await import("../src/lib/db/campaigns.ts");
const asks = await import("../src/lib/db/asks.ts");
const facts = await import("../src/lib/db/facts.ts");
const factions = await import("../src/lib/db/factions.ts");
const messages = await import("../src/lib/db/messages.ts");
const { getDirectorArm } = await import("../src/lib/db/director-arms.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { approvalRequest } = await import("../src/lib/dm/ask-plan-logic.ts");
const { runAsk } = await import("../src/lib/dm/ask.ts");
const frCatalog = JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/fr.json", import.meta.url), "utf8"));

const ARC = {
  version: 3,
  premise: "A mining town is being bled dry.",
  stakes: "The town starves by winter.",
  antagonist: "Baron Oswin",
  beats: [
    { text: "The party arrives in Brackwater.", status: "done", act: 1 },
    { text: "The party hears of the missing miners.", status: "active", act: 1 },
    { text: "The party finds the foreman's ledger in the mine.", status: "pending", act: 1 },
    { text: "The baron's men come for the ledger.", status: "pending", act: 2 },
  ],
  acts: 2,
  finale: "The baron is unmasked at the harvest fair.",
  saga: null,
  cast: [],
  events: [],
  subArcs: [],
  worldArcs: [],
  actRecaps: [],
  updatedAt: "2026-01-01T00:00:00.000Z",
};
const SECRET = "Baron Oswin is the patron who hired the party.";
const STORYTELLER = "Mirelle only pretends to care for Kara.";
const GOAL = "to buy every claim in the valley before the frost";
const OUTLINE = "The baron bleeds the town through the company store.";

// A table an AI narrates: the owner leads it (and so steers the story) and
// plays Kara; one more player plays Brann.
async function table(gameSettings = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, ...gameSettings } });
  const lead = world.owner;
  const player = world.addUser("player");
  world.addHero({ user: lead, name: "Kara" });
  world.addHero({ user: player, name: "Brann" });
  campaigns.setStoryArc(world.campaignId, structuredClone(ARC));
  campaigns.setDmOutline(world.campaignId, OUTLINE);
  facts.insertFact({ campaignId: world.campaignId, category: "world", subject: "Baron Oswin", fact: SECRET, knownBy: "dm", source: "manual" });
  facts.insertFact({ campaignId: world.campaignId, category: "npc", subject: "Mirelle", fact: STORYTELLER, knownBy: "storyteller", source: "manual" });
  facts.insertFact({ campaignId: world.campaignId, category: "world", subject: "Brackwater", fact: "The mine closed a month ago.", source: "manual" });
  factions.insertFaction(world.campaignId, { name: "The Company", blurb: "Owns the store.", goal: GOAL, attitude: "unfriendly", power: 4, tags: [] });
  world.say("dm", "The road into Brackwater is quiet, and the company store is the only lit window.");
  const model = await fakeModel();
  model.pointAt(world);
  const send = async (method, name, user, body, headers = {}) => {
    world.signIn(user);
    const mod = await world.route(name);
    const response = await mod[method](
      new Request("http://test/", { method, headers: { "content-type": "application/json", ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    return { status: response.status, json: await response.json() };
  };
  const ask = (user, body) => send("POST", "campaigns/[campaignId]/ask", user, body);
  // Approve as the panel does: the request ask-plan-logic.ts names for the
  // proposal, sent to the route its hand control uses, naming the proposal
  // it settles.
  const approve = (user, ask, index, headers) => {
    const { route, method, body } = approvalRequest(ask.proposals[index], { askId: ask.id, proposal: index });
    return send(method, `campaigns/[campaignId]/${route}`, user, body, headers);
  };
  const states = (askId) => asks.getAskById(askId).proposals.map((proposal) => proposal.state);
  const list = async (user) => (await send("GET", "campaigns/[campaignId]/ask", user)).json.asks;
  const rows = () => getDatabase().prepare(`SELECT * FROM campaign_asks WHERE campaign_id = ? ORDER BY created_at, id`).all(world.campaignId);
  const arc = () => campaigns.getCampaignById(world.campaignId).storyArc;
  return { world, lead, player, model, send, ask, approve, states, list, rows, arc };
}

const answer = (text, propose) => reply({ text: JSON.stringify({ answer: text, citations: [], ...(propose === undefined ? {} : { propose }) }) });
const evidenceOf = (request) => request.messages.at(-1).content;

await test("a player's seat is refused, in words that say why, before any model call and with nothing stored", async () => {
  const t = await table();
  t.model.script([answer("This must never be asked for.")]);
  const refused = await t.ask(t.player, { question: "Where is the arc going?", scope: "plan" });
  assert.equal(refused.status, 403);
  assert.match(refused.json.error, /keeps the story's secrets/);
  assert.equal(t.model.requests.length, 0, "the model was called for a seat that may not plan");
  assert.equal(t.rows().length, 0, "a refused planning ask left a row");
  // The function that reads the secrets refuses on its own too.
  const direct = await runAsk({ campaignId: t.world.campaignId, userId: t.player.id, question: "Where is the arc going?", scope: "plan" });
  assert.match(direct.error, /keeps the story's secrets/);
  assert.equal(t.model.requests.length, 0);
  t.model.close();
});

await test("a table a person runs is refused for every seat, the GM's included", async () => {
  const t = await table({ dmMode: "human" });
  assert.equal(campaigns.capsFor(t.world.campaign(), t.lead.id).secretStory, true, "the owner should hold the GM seat here");
  t.model.script([answer("This must never be asked for.")]);
  for (const user of [t.lead, t.player]) {
    const refused = await t.ask(user, { question: "Where is the arc going?", scope: "plan" });
    assert.equal(refused.status, 403);
    assert.match(refused.json.error, /A person runs this one/);
  }
  assert.equal(t.model.requests.length, 0);
  assert.equal(t.rows().length, 0);
  // The other scopes still answer there.
  const story = await t.ask(t.player, { question: "What town is this?", scope: "story" });
  assert.equal(story.status, 200);
  t.model.close();
});

await test("an assisted table, which a person runs with the AI's help, is refused too, and lists no planning ask", async () => {
  const t = await table({ dmMode: "assisted" });
  assert.equal(campaigns.capsFor(t.world.campaign(), t.lead.id).role, "dm", "the owner should hold the GM seat here");
  assert.equal(campaigns.capsFor(t.world.campaign(), t.lead.id).secretStory, true);
  t.model.script([answer("This must never be asked for.")]);
  for (const user of [t.lead, t.player]) {
    const refused = await t.ask(user, { question: "Where is the arc going?", scope: "plan" });
    assert.equal(refused.status, 403);
    assert.match(refused.json.error, /A person runs this one/);
  }
  assert.equal(t.model.requests.length, 0, "the model was called at a table a person runs");
  assert.equal(t.rows().length, 0);
  const direct = await runAsk({ campaignId: t.world.campaignId, userId: t.lead.id, question: "Where is the arc going?", scope: "plan" });
  assert.match(direct.error, /A person runs this one/);
  // A planning ask made while the AI narrated is not listed once a person
  // runs the table with its help.
  getDatabase()
    .prepare(`INSERT INTO campaign_asks (id, campaign_id, user_id, visibility, scope, question, answer, created_at) VALUES ('old-plan', ?, ?, 'private', 'plan', 'q', 'a', '2026-01-01T00:00:00.000Z')`)
    .run(t.world.campaignId, t.lead.id);
  assert.deepEqual(await t.list(t.lead), []);
  t.model.close();
});

await test("the seat that keeps the secrets is answered with the plan in front of the model, out of character", async () => {
  const t = await table();
  t.model.script([answer("The arc is heading for the harvest fair.")]);
  const asked = await t.ask(t.lead, { question: "Where is the arc going?", scope: "plan" });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  assert.equal(asked.json.ask.answer, "The arc is heading for the harvest fair.");
  assert.equal(asked.json.ask.scope, "plan");
  assert.deepEqual(asked.json.ask.proposals, []);
  const [request] = t.model.requests;
  const system = request.messages[0].content;
  assert.match(system, /talking the plan over with the person who steers this table/);
  assert.match(system, /You never narrate scenes, advance time, roll dice/);
  assert.match(system, /"kind":"reword_beat","beat":4/, "the worked example is gone");
  const evidence = evidenceOf(request);
  assert.match(evidence, /\[beat:3\] \(act 1, pending\) The party finds the foreman's ledger in the mine\./);
  assert.match(evidence, /\[beat:2\] \(act 1, NOW\)/);
  assert.ok(evidence.includes(`[outline] The GM's outline:\n${OUTLINE}`), "the outline is missing");
  assert.match(evidence, new RegExp(`\\[secret:[0-9a-f]{8}\\] \\(world, about baron oswin\\) ${SECRET}`), "the GM-only fact is missing");
  assert.ok(evidence.includes(`[faction:The Company]`) && evidence.includes(GOAL), "the faction's goal is missing");
  // What Ask already gathers is still there.
  assert.match(evidence, /\[fact:[0-9a-f]{8}\] \(world, about brackwater\) The mine closed a month ago\./);
  assert.match(evidence, /\[recent:\d+\] GM: The road into Brackwater is quiet/);
  assert.match(evidence, /\[vitals\] Kara:/);
  // The lead plays a character, so the storyteller's own secret stays out.
  assert.ok(!evidence.includes(STORYTELLER), "a storyteller secret reached a lead's planning ask");
  // The whole record is data inside the user message; one system message.
  assert.equal(request.messages.filter((message) => message.role === "system").length, 1);
  assert.ok(evidence.indexOf("READ-ONLY DATA START") < evidence.indexOf("[plan]") && evidence.indexOf(SECRET) < evidence.indexOf("READ-ONLY DATA END"));
  t.model.close();
});

await test("a steering GM, who is the storyteller, reads the storyteller's secrets too", async () => {
  const t = await table({ dmMode: "steered" });
  assert.equal(campaigns.capsFor(t.world.campaign(), t.lead.id).role, "dm");
  t.model.script([answer("Mirelle is playing Kara.")]);
  const asked = await t.ask(t.lead, { question: "What is Mirelle up to?", scope: "plan" });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  assert.ok(evidenceOf(t.model.requests[0]).includes(STORYTELLER));
  // The player at that table is still refused.
  assert.equal((await t.ask(t.player, { question: "What is Mirelle up to?", scope: "plan" })).status, 403);
  t.model.close();
});

await test("every other scope still reads none of it, for the same seat", async () => {
  const t = await table();
  for (const scope of ["auto", "story", "rules", "sheet"]) {
    t.model.script([reply({ text: '{"answer":"A plain answer.","scope":"story","citations":[]}' })]);
    const asked = await t.ask(t.lead, { question: "Who is behind the missing miners?", scope });
    assert.equal(asked.status, 200);
    const request = t.model.requests[0];
    const sent = JSON.stringify(request.messages);
    for (const secret of [SECRET, STORYTELLER, GOAL, OUTLINE, "[plan]", "[beat:", "The baron's men come for the ledger."]) {
      assert.ok(!sent.includes(secret), `scope "${scope}" was sent ${secret}`);
    }
    assert.doesNotMatch(request.messages[0].content, /talking the plan over/);
  }
  t.model.close();
});

await test("a planning ask is private whatever the request names, and is listed to no other seat", async () => {
  const t = await table();
  t.model.script([answer("The baron is the patron; keep it for the fair.")]);
  const asked = await t.ask(t.lead, { question: "Should the baron be the patron?", scope: "plan", visibility: "table" });
  assert.equal(asked.status, 200);
  assert.equal(asked.json.ask.visibility, "private");
  assert.equal(t.rows()[0].visibility, "private");
  assert.deepEqual(await t.list(t.player), [], "another seat was listed a planning ask");
  assert.equal((await t.list(t.lead)).length, 1);
  // Even a row marked for the table by some other road stays out of every
  // other seat's list.
  getDatabase().prepare(`UPDATE campaign_asks SET visibility = 'table' WHERE campaign_id = ?`).run(t.world.campaignId);
  assert.deepEqual(await t.list(t.player), []);
  assert.deepEqual(asks.listAsksForUser(t.world.campaignId, t.player.id, true), [], "not even for a seat that may plan itself");
  getDatabase().prepare(`UPDATE campaign_asks SET visibility = 'private' WHERE campaign_id = ?`).run(t.world.campaignId);
  // A seat that no longer keeps the secrets is not shown its old planning
  // asks: a person takes the GM seat, and the lead is a player again.
  campaigns.updateGameSettings(t.world.campaignId, { dmMode: "steered" });
  campaigns.setHumanDm(t.world.campaignId, t.player.id);
  assert.equal(campaigns.capsFor(t.world.campaign(), t.lead.id).secretStory, false);
  assert.deepEqual(await t.list(t.lead), [], "a seat that lost the secrets still reads its planning asks");
  t.model.close();
});

await test("the planning talk and the ordinary thread never share a prompt", async () => {
  const t = await table();
  t.model.script([answer("PLAN-ANSWER: the baron is the patron.")]);
  await t.ask(t.lead, { question: "PLAN-QUESTION about the patron?", scope: "plan" });
  t.model.script([reply({ text: '{"answer":"STORY-ANSWER: Brackwater.","scope":"story","citations":[]}' })]);
  await t.ask(t.lead, { question: "STORY-QUESTION which town?", scope: "story", visibility: "table" });
  const story = JSON.stringify(t.model.requests[0].messages);
  assert.ok(!story.includes("PLAN-ANSWER") && !story.includes("PLAN-QUESTION"), "a planning answer rode into an ordinary ask the table reads");
  t.model.script([answer("And so the fair is the finale.")]);
  await t.ask(t.lead, { question: "And then?", scope: "plan" });
  const plan = JSON.stringify(t.model.requests[0].messages);
  assert.ok(plan.includes("PLAN-ANSWER") && plan.includes("PLAN-QUESTION"), "a follow-up lost the planning talk before it");
  assert.ok(!plan.includes("STORY-ANSWER"), "the ordinary thread rode into the planning talk");
  t.model.close();
});

await test("a planning ask moves nothing: no message, no sequence number, no turn, the arc as it was", async () => {
  const t = await table();
  const before = {
    seq: getDatabase().prepare(`SELECT next_seq FROM campaigns WHERE id = ?`).get(t.world.campaignId).next_seq,
    messages: messages.listRecentMessages(t.world.campaignId, 50).length,
    turns: getDatabase().prepare(`SELECT COUNT(*) AS n FROM dm_turns WHERE campaign_id = ?`).get(t.world.campaignId).n,
    arc: JSON.stringify(t.arc()),
    facts: facts.listActiveFacts(t.world.campaignId).length,
  };
  t.model.script([
    answer("Proposed, all of it.", [
      { kind: "reword_beat", beat: 3, text: "The party finds the foreman's ledger hidden at the old mill." },
      { kind: "skip_beat", beat: 4 },
      { kind: "fact", subject: "The well", text: "The well is poisoned." },
      { kind: "direction", text: "Open with the ambush at the bridge." },
    ]),
  ]);
  const asked = await t.ask(t.lead, { question: "Rework the middle for me.", scope: "plan" });
  assert.equal(asked.json.ask.proposals.length, 4);
  assert.equal(getDatabase().prepare(`SELECT next_seq FROM campaigns WHERE id = ?`).get(t.world.campaignId).next_seq, before.seq);
  assert.equal(messages.listRecentMessages(t.world.campaignId, 50).length, before.messages);
  assert.equal(getDatabase().prepare(`SELECT COUNT(*) AS n FROM dm_turns WHERE campaign_id = ?`).get(t.world.campaignId).n, before.turns);
  assert.equal(JSON.stringify(t.arc()), before.arc, "a proposal changed the arc before anyone approved it");
  assert.equal(facts.listActiveFacts(t.world.campaignId).length, before.facts, "a proposal wrote a fact before anyone approved it");
  assert.equal(getDirectorArm(t.world.campaignId), null, "a proposal armed a direction before anyone approved it");
  // No tool that writes was offered to the call: only the read-only search.
  assert.deepEqual((t.model.requests[0].tools ?? []).map((tool) => tool.function.name), ["search_campaign_records"]);
  t.model.close();
});

await test("a broken propose is a plain answer, and the malformed entries of a mixed one are dropped", async () => {
  const t = await table();
  t.model.script([reply({ text: '{"answer":"Still an answer.","citations":[],"propose":"reword beat 3 to the mill"}' })]);
  const broken = await t.ask(t.lead, { question: "Rework beat 3?", scope: "plan" });
  assert.equal(broken.status, 200);
  assert.equal(broken.json.ask.answer, "Still an answer.");
  assert.deepEqual(broken.json.ask.proposals, []);
  t.model.script([
    answer("Two of these hold up.", [
      { kind: "move_beat", beat: 3, direction: "up" },
      { kind: "new_act", text: "A third act." },
      { kind: "skip_beat", beat: "4" },
      { kind: "reword_beat", beat: 3 },
      { kind: "direction", text: "Open at the bridge." },
    ]),
  ]);
  const mixed = await t.ask(t.lead, { question: "And these?", scope: "plan" });
  assert.deepEqual(mixed.json.ask.proposals, [
    { kind: "skip_beat", beat: 4, was: "The baron's men come for the ledger.", state: "open" },
    { kind: "direction", text: "Open at the bridge.", state: "open" },
  ]);
  // A proposal never rides on any other scope, whatever the model writes.
  t.model.script([reply({ text: '{"answer":"A story answer.","scope":"story","citations":[],"propose":[{"kind":"skip_beat","beat":4}]}' })]);
  const story = await t.ask(t.lead, { question: "What town is this?", scope: "story" });
  assert.deepEqual(story.json.ask.proposals, []);
  assert.equal(t.rows().at(-1).proposals_json, "[]");
  t.model.close();
});

await test("each kind of proposal, sent as the panel sends it, lands through the route its hand control uses, and is marked approved by that route", async () => {
  const t = await table();
  t.model.script([
    answer("Proposed.", [
      { kind: "reword_beat", beat: 3, text: "The party finds the foreman's ledger hidden at the old mill." },
      { kind: "add_beat", act: 1, text: "The foreman asks for safe passage." },
      { kind: "fact", subject: "The well", text: "The well is poisoned." },
      { kind: "direction", text: "Open with the ambush at the bridge." },
    ]),
    answer("And this one.", [{ kind: "skip_beat", beat: 5 }]),
  ]);
  const first = (await t.ask(t.lead, { question: "Rework the middle.", scope: "plan" })).json.ask;
  const mark = (user, askId, proposal, state) => t.send("PATCH", "campaigns/[campaignId]/ask", user, { askId, proposal, state });

  // A beat reworded and a beat added: the arc's PATCH, as the Chapters tab sends it.
  assert.equal((await t.approve(t.lead, first, 0)).status, 200);
  assert.equal(t.arc().beats[2].text, "The party finds the foreman's ledger hidden at the old mill.");
  assert.deepEqual(t.states(first.id), ["approved", "open", "open", "open"], "the edit did not mark its proposal");
  assert.equal((await t.approve(t.lead, first, 1)).status, 200);
  assert.deepEqual(t.arc().beats.map((beat) => beat.act), [1, 1, 1, 1, 2], "the new beat is not at the end of its act");
  assert.equal(t.arc().beats[3].text, "The foreman asks for safe passage.");

  // A beat skipped (it is beat 5 now that one was added before it).
  const second = (await t.ask(t.lead, { question: "Drop the last one.", scope: "plan" })).json.ask;
  assert.equal(second.proposals[0].was, "The baron's men come for the ledger.");
  assert.equal((await t.approve(t.lead, second, 0)).status, 200);
  assert.equal(t.arc().beats[4].status, "skipped");
  assert.equal(t.arc().acts, 2, "skipping changed the acts");
  assert.deepEqual(t.states(second.id), ["approved"]);

  // A fact only the GM knows: the facts' POST, with its `secret`.
  const made = await t.approve(t.lead, first, 2);
  assert.equal(made.status, 200, JSON.stringify(made.json));
  assert.equal(made.json.fact.knownBy, "dm");
  {
    t.world.signIn(t.player);
    const mod = await t.world.route("campaigns/[campaignId]/facts");
    const seen = await (await mod.GET(new Request("http://test/?secrets=1"), { params: Promise.resolve({ campaignId: t.world.campaignId }) })).json();
    assert.ok(!seen.facts.some((entry) => entry.fact === "The well is poisoned."), "a player reads the approved GM-only fact");
  }
  // Without `secret` the route still writes a fact the party reads, as before.
  const open = await t.send("POST", "campaigns/[campaignId]/facts", t.lead, { category: "world", subject: "The inn", fact: "The inn is full." });
  assert.equal(open.json.fact.knownBy, "party");
  // A player cannot write one either way.
  assert.equal((await t.send("POST", "campaigns/[campaignId]/facts", t.player, { category: "world", subject: "x", fact: "y", secret: true })).status, 403);

  // A direction for the next turn: the director's POST, as the composer's private direction sends it.
  const armed = await t.approve(t.lead, first, 3);
  assert.equal(armed.status, 200);
  assert.equal(getDirectorArm(t.world.campaignId).absoluteCommand, "Open with the ambush at the bridge.");
  assert.deepEqual((await t.list(t.lead)).find((ask) => ask.id === first.id).proposals.map((proposal) => proposal.state), ["approved", "approved", "approved", "approved"]);

  // The ask route's own mark only declines, and changes nothing in the story.
  t.model.script([answer("One more.", [{ kind: "skip_beat", beat: 2 }, { kind: "direction", text: "Close on the storm." }])]);
  const third = (await t.ask(t.lead, { question: "And these?", scope: "plan" })).json.ask;
  const arcBefore = JSON.stringify(t.arc());
  assert.equal((await mark(t.lead, third.id, 0, "approved")).status, 400, "a proposal was marked approved without its change");
  const declined = await mark(t.lead, third.id, 0, "declined");
  assert.equal(declined.status, 200);
  assert.deepEqual(declined.json.ask.proposals.map((proposal) => proposal.state), ["declined", "open"]);
  assert.equal(JSON.stringify(t.arc()), arcBefore);
  assert.equal((await mark(t.lead, third.id, 0, "declined")).status, 409, "a settled proposal was settled again");
  assert.equal((await mark(t.lead, first.id, 0, "declined")).status, 409, "an approved proposal was declined");
  // Nobody else marks it, and nothing that is not there is marked.
  assert.equal((await mark(t.player, third.id, 1, "declined")).status, 403);
  assert.equal((await mark(t.lead, third.id, 9, "declined")).status, 404);
  assert.equal((await mark(t.lead, "no-such-ask", 0, "declined")).status, 404);
  assert.equal((await mark(t.lead, third.id, 1, "open")).status, 400);
  t.model.close();
});

await test("a proposal makes its change once: approved again, as after a reload that lost the answer, it is refused and nothing is added twice", async () => {
  const t = await table();
  t.model.script([
    answer("Proposed.", [
      { kind: "add_beat", act: 1, text: "The foreman asks for safe passage." },
      { kind: "fact", subject: "The well", text: "The well is poisoned." },
      { kind: "direction", text: "Open with the ambush at the bridge." },
      { kind: "skip_beat", beat: 4 },
    ]),
  ]);
  const asked = (await t.ask(t.lead, { question: "Rework the middle.", scope: "plan" })).json.ask;
  const beats = () => t.arc().beats.length;
  const wells = () => facts.listActiveFacts(t.world.campaignId).filter((fact) => fact.fact === "The well is poisoned.").length;

  // The page sent the add, went away before the answer, and came back. The
  // card it reads is settled, and a request from a stale card is refused.
  assert.equal((await t.approve(t.lead, asked, 0)).status, 200);
  assert.equal(beats(), ARC.beats.length + 1);
  assert.equal((await t.list(t.lead))[0].proposals[0].state, "approved", "a reload reads the card as open again");
  const again = await t.approve(t.lead, asked, 0);
  assert.equal(again.status, 409);
  assert.equal(again.json.error, "That proposal is already settled.");
  assert.equal(beats(), ARC.beats.length + 1, "the beat was added twice");

  assert.equal((await t.approve(t.lead, asked, 1)).status, 200);
  assert.equal((await t.approve(t.lead, asked, 1)).status, 409);
  assert.equal(wells(), 1, "the fact was written twice");

  assert.equal((await t.approve(t.lead, asked, 2)).status, 200);
  // The armed direction is spent or replaced; a stale card does not arm it again.
  await t.send("DELETE", "campaigns/[campaignId]/director", t.lead);
  assert.equal((await t.approve(t.lead, asked, 2)).status, 409);
  assert.equal(getDirectorArm(t.world.campaignId), null, "a settled direction was armed again");

  // A declined proposal is not approved afterwards.
  assert.equal((await t.send("PATCH", "campaigns/[campaignId]/ask", t.lead, { askId: asked.id, proposal: 3, state: "declined" })).status, 200);
  const before = JSON.stringify(t.arc());
  assert.equal((await t.approve(t.lead, asked, 3)).status, 409);
  assert.equal(JSON.stringify(t.arc()), before, "a declined proposal changed the arc");
  assert.deepEqual(t.states(asked.id), ["approved", "approved", "approved", "declined"]);

  // A request settles only a proposal of the kind its route makes: an arc
  // edit does not mark a fact's card, nor a fact a beat's.
  t.model.script([answer("Two more.", [{ kind: "fact", subject: "The mill", text: "The mill is watched." }, { kind: "add_beat", act: 2, text: "The mill burns." }])]);
  const next = (await t.ask(t.lead, { question: "And the mill?", scope: "plan" })).json.ask;
  const crossed = await t.send("PATCH", "campaigns/[campaignId]/arc", t.lead, { op: "add", act: 2, text: "The mill burns.", approves: { askId: next.id, proposal: 0 } });
  assert.equal(crossed.status, 404);
  assert.equal((await t.send("POST", "campaigns/[campaignId]/facts", t.lead, { category: "world", subject: "x", fact: "y", secret: true, approves: { askId: next.id, proposal: 1 } })).status, 404);
  assert.equal((await t.send("POST", "campaigns/[campaignId]/director", t.lead, { oneShot: null, absoluteCommand: "z", approves: { askId: "no-such-ask", proposal: 0 } })).status, 404);
  assert.deepEqual(t.states(next.id), ["open", "open"]);
  assert.equal(beats(), ARC.beats.length + 1);
  // A hand edit names no proposal and is held to none of this.
  assert.equal((await t.send("PATCH", "campaigns/[campaignId]/arc", t.lead, { op: "add", act: 2, text: "Added by hand." })).status, 200);
  assert.equal((await t.send("PATCH", "campaigns/[campaignId]/arc", t.lead, { op: "add", act: 2, text: "Added by hand." })).status, 200);
  t.model.close();
});

await test("another GM seat's planning ask is not theirs to settle", async () => {
  const t = await table({ dmMode: "steered" });
  const co = t.world.addUser("co-gm");
  t.world.addHero({ user: co, name: "Temp" });
  campaigns.setAssistantDm(t.world.campaignId, co.id);
  assert.equal(campaigns.capsFor(t.world.campaign(), co.id).secretStory, true);
  t.model.script([answer("Proposed.", [{ kind: "skip_beat", beat: 4 }])]);
  const asked = (await t.ask(t.lead, { question: "Drop the last one?", scope: "plan" })).json.ask;
  assert.deepEqual(await t.list(co), [], "a co-GM was listed the GM's planning ask");
  const marked = await t.send("PATCH", "campaigns/[campaignId]/ask", co, { askId: asked.id, proposal: 0, state: "declined" });
  assert.equal(marked.status, 404);
  // Nor by the edit that would approve it: the co-GM may skip the beat by
  // hand, but not in the name of the GM's proposal.
  const before = JSON.stringify(t.arc());
  const approved = await t.approve(co, asked, 0);
  assert.equal(approved.status, 404);
  assert.equal(approved.json.error, "Proposal not found.");
  assert.equal(JSON.stringify(t.arc()), before);
  assert.equal(asks.getAskById(asked.id).proposals[0].state, "open");
  t.model.close();
});

await test("a proposal the hand edit would refuse is refused on approval in the hand edit's words", async () => {
  const t = await table();
  t.model.script([
    answer("Proposed.", [
      { kind: "reword_beat", beat: 1, text: "The party never came to Brackwater." },
      { kind: "skip_beat", beat: 1 },
      { kind: "add_beat", act: 3, text: "A beat for an act nobody wrote." },
    ]),
  ]);
  const asked = (await t.ask(t.lead, { question: "Undo the arrival.", scope: "plan" })).json.ask;
  const before = JSON.stringify(t.arc());
  const refusals = [];
  for (const index of asked.proposals.keys()) {
    const refused = await t.approve(t.lead, asked, index);
    assert.equal(refused.status, 409);
    refusals.push(refused.json.error);
  }
  assert.deepEqual(refusals, [
    "That beat already played. Its text is part of the record now.",
    "That beat is already settled.",
    "That act does not exist yet.",
  ]);
  assert.equal(JSON.stringify(t.arc()), before, "a refused proposal changed the arc");
  // A refused proposal stays open, to be declined or asked again.
  assert.deepEqual(t.states(asked.id), ["open", "open", "open"], "a refused edit marked its proposal");
  // The refusal is said in the asker's language, on the card and in the
  // Chapters tab alike (the arc route's words were English only).
  const french = await t.approve(t.lead, asked, 0, { "x-odm-locale": "fr" });
  assert.equal(french.status, 409);
  assert.equal(french.json.error, frCatalog.messages["That beat already played. Its text is part of the record now."]);
  assert.notEqual(french.json.error, refusals[0]);
  // The beat cap holds for a proposal as for a hand edit.
  const full = structuredClone(ARC);
  full.beats = Array.from({ length: 40 }, (_, index) => ({ text: `Beat ${index + 1}.`, status: index ? "pending" : "active", act: 1 }));
  campaigns.setStoryArc(t.world.campaignId, full);
  const capped = await t.send("PATCH", "campaigns/[campaignId]/arc", t.lead, { op: "add", act: 1, text: "One beat too many." });
  assert.equal(capped.status, 409);
  assert.match(capped.json.error, /40-beat limit/);
  // And a player cannot send the edit a proposal stands for.
  assert.equal((await t.send("PATCH", "campaigns/[campaignId]/arc", t.player, { op: "skip", beat: 2 })).status, 403);
  t.model.close();
});

await test("a campaign with no arc yet is still answered, and told there are no beats", async () => {
  const t = await table();
  getDatabase().prepare(`UPDATE campaigns SET story_arc_json = '' WHERE id = ?`).run(t.world.campaignId);
  assert.equal(t.arc(), null);
  t.model.script([answer("There is no arc yet.", [{ kind: "skip_beat", beat: 1 }])]);
  const asked = await t.ask(t.lead, { question: "Where is the arc going?", scope: "plan" });
  assert.equal(asked.status, 200);
  assert.match(evidenceOf(t.model.requests[0]), /\[plan\] No story arc has been written/);
  assert.deepEqual(asked.json.ask.proposals, [], "a beat was proposed with no arc to name it in");
  t.model.close();
});

await test("a beat proposal does not land on another beat: the arc refuses an edit whose beat reads differently now", async () => {
  const t = await table();
  t.model.script([
    answer("Proposed.", [
      { kind: "reword_beat", beat: 3, text: "The ledger is hidden at the old mill." },
      { kind: "skip_beat", beat: 4 },
      { kind: "add_beat", act: 2, text: "The baron sues for peace." },
      // Beat 5 does not exist yet; approving the add above would make one.
      { kind: "reword_beat", beat: 5, text: "Words meant for no beat that was shown." },
      { kind: "skip_beat", beat: 5 },
    ]),
  ]);
  const asked = (await t.ask(t.lead, { question: "Rework the middle.", scope: "plan" })).json.ask;
  assert.deepEqual(asked.proposals.map((proposal) => proposal.kind), ["reword_beat", "skip_beat", "add_beat"], "a beat that was not shown was proposed");

  // A beat goes in ahead of them, as a turn or a co-GM's hand may do between
  // the answer and the click: every later beat's number moves up by one.
  const shifted = structuredClone(t.arc());
  shifted.beats.splice(1, 0, { text: "A stranger arrives.", status: "pending", act: 1 });
  campaigns.setStoryArc(t.world.campaignId, shifted);
  const before = JSON.stringify(t.arc());
  for (const index of [0, 1]) {
    const refused = await t.approve(t.lead, asked, index);
    assert.equal(refused.status, 409, asked.proposals[index].kind);
    assert.equal(refused.json.error, "That beat has changed since this was proposed. Ask again to get a fresh proposal.");
  }
  assert.equal(JSON.stringify(t.arc()), before, "a stale proposal changed the arc");
  // Adding a beat names an act, not a beat, so it still lands.
  assert.equal((await t.approve(t.lead, asked, 2)).status, 200);
  assert.deepEqual(t.states(asked.id), ["open", "open", "approved"]);

  // A hand edit sends no `was` and is held to nothing new; one that does
  // name the words it means is let through while they still read so.
  const arc = t.arc();
  const third = arc.beats[2].text;
  assert.equal((await t.send("PATCH", "campaigns/[campaignId]/arc", t.lead, { op: "rename", beat: 3, text: "Reworded by hand.", was: third })).status, 200);
  assert.equal((await t.send("PATCH", "campaigns/[campaignId]/arc", t.lead, { op: "rename", beat: 3, text: "Reworded by hand again." })).status, 200);
  assert.equal(t.arc().beats[2].text, "Reworded by hand again.");
  t.model.close();
});

await test("the words kept with a proposal are the shown beat's, though the arc moved while the ask waited", async () => {
  const t = await table();
  // The storyteller is busy: a beat is added after the planning ask gathered
  // the plan and before its answer is read.
  const slow = held(answer("Proposed.", [{ kind: "skip_beat", beat: 4 }]));
  t.model.script([slow.entry]);
  const shown = t.arc().beats[3].text;
  const pending = t.ask(t.lead, { question: "Drop the last one?", scope: "plan" });
  // The model has the plan in front of it and has not answered yet.
  for (let waited = 0; t.model.requests.length === 0; waited += 1) {
    assert.ok(waited < 400, "the planning call never reached the model");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(evidenceOf(t.model.requests[0]).includes("[beat:4] (act 2, pending) The baron's men come for the ledger."));
  const moved = structuredClone(t.arc());
  moved.beats.splice(1, 0, { text: "A beat that arrived meanwhile.", status: "pending", act: 1 });
  campaigns.setStoryArc(t.world.campaignId, moved);
  slow.release();
  const asked = (await pending).json.ask;
  assert.equal(asked.proposals[0].was, shown, "the words were read from an arc the model never saw");
  const refused = await t.approve(t.lead, asked, 0);
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, /has changed since this was proposed/);
  t.model.close();
});

finish();
