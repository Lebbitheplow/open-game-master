// News that no longer stands beside what the table has played (arc run
// 2026-12-28, #11): a goal "achieved" by someone who had just given it up to
// the party's face, word of a place the party was standing in, and threads of
// a story that was over still climbing.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-news-stands");
const { setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { upsertNpc, getNpcById, markNpcMet, patchNpcAgency, setNpcState } = await import("../src/lib/db/npcs.ts");
const { DEFAULT_NPC_STATE } = await import("../src/lib/dm/npc-state-logic.ts");
const { insertFact, listNewsFacts } = await import("../src/lib/db/facts.ts");
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { hearNewsOnArrival } = await import("../src/lib/world/news.ts");
const { newsStands, overtakenPlaceNews, seenHere } = await import("../src/lib/world/news-logic.ts");
const { goalOnStage } = await import("../src/lib/dm/npc-goal-logic.ts");
const { drivenBy } = await import("../src/lib/dm/world-arc-logic.ts");
const { advanceNpcAgency } = await import("../src/lib/dm/npc-agency.ts");
const { settleActEnd, settleDriverless } = await import("../src/lib/dm/story-settled.ts");
const { ensureWorldArcs } = await import("../src/lib/dm/world-arc.ts");
const { normalizeStoryArc, storyRests } = await import("../src/lib/dm/arc-logic.ts");
const { tickWorldState } = await import("../src/lib/dm/world-tick.ts");

const GOAL = "Re-cut the Fourth Lamp's binding";
const REFUSAL = 'Brother Reed looks at the Fourth Lamp and at the cut binding on its stand. "I will not re-cut that binding," he says. "Not for her, and not for me."';

async function table() {
  const world = await openWorld({ gameSettings: { worldSimulation: true } });
  world.addHero({ name: "Sarnivax" });
  ensureOpenChapter(world.campaignId);
  let seq = 100;
  const says = (npc, content, line) =>
    insertCampaignMessage({ campaignId: world.campaignId, seq: (seq += 1), authorType: "dm", content, speech: [{ line, speaker: { kind: "npc", id: npc.id, name: npc.name } }] });
  const person = (name, text, extra = {}) => {
    const npc = upsertNpc({ campaignId: world.campaignId, name, ...extra });
    // One lucky step from the end, so a round of dice finishes it.
    if (text) patchNpcAgency(npc.id, { goals: { session: { text, progress: 1, target: 2 } }, personality: { drive: 3, diligence: 3, boldness: 0, warmth: 0, empathy: 0, composure: 0 } });
    return getNpcById(npc.id);
  };
  const state = (npc, patch) => setNpcState(npc.id, { ...DEFAULT_NPC_STATE, ...patch });
  const lives = (options = {}) => {
    world.dice(new Array(40).fill(20));
    const facts = advanceNpcAgency(world.campaignId, "", { rounds: 1, tickPressureCounters: false, ...options });
    world.clearDice();
    return (facts ?? listNewsFacts(world.campaignId)).map((fact) => fact.fact);
  };
  const goalOf = (npc) => getNpcById(npc.id).agency.goals.session ?? null;
  return { world, says, person, state, lives, goalOf };
}

const storyArc = (overrides = {}) =>
  normalizeStoryArc({
    version: 3,
    premise: "Seven lamps hold back the dark.",
    antagonist: "Varn Holst, the last Warden",
    beats: [
      { text: "Light the fourth lamp", status: "active", act: 1 },
      { text: "Face the Warden", status: "pending", act: 1 },
    ],
    acts: 1,
    finale: "",
    saga: null,
    cast: [],
    events: [],
    subArcs: [],
    worldArcs: [{ name: "The Unlit Road", driver: "Varn Holst, the last Warden", rungs: ["A lamp gutters.", "Three lamps fail.", "The road goes dark."], rung: 1 }],
    updatedAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  });

await test("A goal somebody has just talked over with the party is not achieved off screen.", async () => {
  const { person, says, lives, goalOf } = await table();
  const reed = person("Brother Reed", GOAL);
  const other = person("Goodwife Amsel", "Buy back the mill");
  says(reed, REFUSAL, "I will not re-cut that binding,");
  const facts = lives();
  assert.ok(!facts.some((fact) => /Reed/.test(fact)), facts.join(" | "));
  assert.equal(goalOf(reed)?.text, GOAL);
  // Somebody the scene never touched does live on, and is told in one stop.
  assert.ok(facts.some((fact) => fact.endsWith("Buy back the mill.")), facts.join(" | "));
  assert.equal(goalOf(other), null);
});

await test("A goal played on stage is known by its own words, in the inflections of the scene.", () => {
  assert.equal(goalOnStage(GOAL, "english", [REFUSAL], ["Brother Reed", "Reed"]), true);
  assert.equal(goalOnStage(GOAL, "english", ['Reed pours the tea. "The road is long," he says.'], ["Brother Reed"]), false);
  assert.equal(goalOnStage("Find Reed", "english", ["Reed waits."], ["Reed"]), false, "their own name is no goal");
});

await test("Nothing befalls the dead, the taken, the party's own company or whoever the party stands with.", async () => {
  const { world, person, state, lives, goalOf } = await table();
  upsertCurrentLocation({ campaignId: world.campaignId, name: "The Salt Chapel" });
  const people = [
    state(person("Dead Dorn", "Rob the mint"), { condition: "dead" }),
    state(person("Taken Tilla", "Sell the boat"), { custody: "captive", heldBy: "the watch" }),
    state(person("Walking Wren", "Win the horse race"), { withParty: true }),
    person("Keeper Holm", "Repair the chapel roof", { location: "The Salt Chapel" }),
  ];
  const facts = lives();
  assert.deepEqual(facts.filter((fact) => /Dorn|Tilla|Wren|Holm/.test(fact)), []);
  for (const npc of people) assert.ok(goalOf(npc), npc.name);
});

await test("Written news is weighed again when it is heard: what the played scenes overtook is never told.", async () => {
  const { world, person, state, says } = await table();
  const tell = (category, subject, fact) => insertFact({ campaignId: world.campaignId, category, subject, fact, knownBy: "dm", source: "simulation", news: true });
  const reed = person("Brother Reed", "");
  const dorn = person("Dead Dorn", "");
  // Someone the table knows: news of a stranger waits (test-news-told).
  markNpcMet(person("Goodwife Amsel", "").id);
  tell("npc", "Brother Reed", `Off-screen, Brother Reed achieved what they were working toward: ${GOAL}.`);
  tell("npc", "Dead Dorn", "Off-screen, Dead Dorn grew bolder.");
  tell("npc", "Goodwife Amsel", "Off-screen, Goodwife Amsel bought back the mill.");
  // Played afterwards.
  await new Promise((done) => setTimeout(done, 5));
  says(reed, REFUSAL, "I will not re-cut that binding,");
  state(dorn, { condition: "dead" });
  const town = { ...upsertCurrentLocation({ campaignId: world.campaignId, name: "Lowmarket" }), ambience: { bed: "town", music: "" } };
  const heard = hearNewsOnArrival(world.campaign(), town, null);
  assert.deepEqual(heard.news, ["Goodwife Amsel bought back the mill."]);
  assert.deepEqual(listNewsFacts(world.campaignId).filter((fact) => fact.status !== "retired" && /Reed|Dorn/.test(fact.fact)), [], "they left the record");
});

await test("Of two untold changes to one place only the newest stands, and the place underfoot is seen, not heard of.", () => {
  const place = (id, subject, fact, createdAt, more = {}) => ({ id, category: "location", subject, fact, knownBy: "dm", status: "active", news: true, createdAt, ...more });
  const held = place("a", "The Second Lamp", "The Second Lamp is held by the wardens.", "2026-12-28T10:00:00Z");
  const left = place("b", "The Second Lamp", "The Second Lamp stands abandoned.", "2026-12-28T11:00:00Z");
  const mill = place("c", "Millbrook", "Millbrook burned.", "2026-12-28T09:00:00Z");
  assert.deepEqual(overtakenPlaceNews([held, left, mill]), ["a"]);
  assert.deepEqual(seenHere([left, mill], ["The Lamp Room", "The Second Lamp"]).map((fact) => fact.id), ["b"]);
  // Whoever is named in it, what befell a place is a fact about the place.
  assert.equal(newsStands({ ...mill, fact: "Dorn burned Millbrook." }, [{ names: ["Dorn"], out: true, lastOnStage: "" }]), true);
  // A name inside another word is not the person.
  assert.equal(newsStands({ category: "npc", subject: "Corla", fact: "Corla left town.", createdAt: "1" }, [{ names: ["Corl"], out: true, lastOnStage: "" }]), true);
});

await test("An act's end settles the goals that were its business, and the saga's end the rest and its threads.", async () => {
  const { world, person, says, goalOf } = await table();
  const before = storyArc();
  setStoryArc(world.campaignId, before);
  const reed = person("Brother Reed", GOAL);
  says(reed, REFUSAL, "I will not re-cut that binding,");
  const amsel = person("Goodwife Amsel", "Buy back the mill");
  says(amsel, 'Goodwife Amsel nods. "Good morning," she says.', "Good morning,");
  const stranger = person("Tolly", "Win the horse race");
  insertFact({ campaignId: world.campaignId, category: "world", subject: "The Unlit Road", fact: 'Off-screen, "The Unlit Road" advanced: Three lamps fail.', knownBy: "dm", source: "simulation", news: true });
  const act = settleActEnd(world.campaignId, before, before, false);
  assert.equal(goalOf(reed), null, "the act played it out");
  assert.ok(goalOf(amsel));
  assert.equal(act.worldArcs[0].status, "building");
  const saga = settleActEnd(world.campaignId, before, before, true);
  assert.equal(goalOf(amsel), null);
  assert.ok(goalOf(stranger), "nobody the party ever met: the world goes on");
  assert.equal(saga.worldArcs[0].status, "resolved");
  assert.deepEqual(listNewsFacts(world.campaignId).filter((fact) => fact.status !== "retired"), [], "no word of a threat that is over");
});

await test("A thread whose driver is dead is over; one that outlives its leader runs on.", async () => {
  const { world, person, state } = await table();
  const [thread] = storyArc().worldArcs;
  assert.equal(drivenBy({ driver: "the cult of Varn Holst" }, ["Varn Holst"]), false);
  assert.equal(settleDriverless(world.campaignId, [thread])[0].status, "building");
  state(person("Varn Holst", ""), { condition: "dead" });
  assert.equal(settleDriverless(world.campaignId, [thread, { ...thread, id: "wa2", driver: "the cult of Varn Holst" }]).map((one) => one.status).join(), "resolved,building");
  setStoryArc(world.campaignId, storyArc());
  tickWorldState(world.campaignId);
  assert.equal(world.campaign().storyArc.worldArcs[0].status, "resolved", "stored, so no die moves it again");
});

await test("A story at rest is given no new off-screen threat.", async () => {
  const { world } = await table();
  const model = await fakeModel();
  model.pointAt(world);
  const beats = storyArc().beats.map((beat) => ({ ...beat, status: "done" }));
  const saga = { title: "The Seven Lamps", plannedActs: 1, sketches: [{ act: 1, title: "The Lamps", milestone: "Light them all", status: "detailed" }] };
  const resting = storyArc({ beats, saga, worldArcs: [] });
  resting.saga.rest = { since: 1 };
  assert.equal(storyRests(resting), true);
  assert.equal(await ensureWorldArcs(world.campaignId, resting), resting);
  assert.equal(model.requests.length, 0, "the storyteller was asked for a threat to a story that is over");
  await model.close?.();
});

finish();
