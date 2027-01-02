// Only what was played counts. A full campaign (2027-01-01) closed two heroes'
// own quests on lines of its prologue, four more in the very break that wrote
// them, threw away three acts at the end of the first, ended the second act
// with the ledger it was about still in the hold, and ticked a tavern for a
// move to a boat landing. The run's own steps and lines are the fixtures.
import assert from "node:assert/strict";
import http from "node:http";
import { openWorld } from "./lib/enforce-world.mjs";

const { courseUnproven, findQuote, questUnproven, retold, stepUnproven } = await import("../src/lib/dm/story-evidence-logic.ts");
const { questSteps } = await import("../src/lib/dm/quest-check-logic.ts");
const { saysAbsent } = await import("../src/lib/dm/story-words.ts");
const { TABLE_LANGUAGES } = await import("../src/lib/schemas/game-settings-options.ts");
const { openLeads, placeFitsStep, skipsAllowed } = await import("../src/lib/dm/waypoint-logic.ts");
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");

let passed = 0;
const ok = (name) => {
  passed += 1;
  console.log(`ok: ${name}`);
};
const gm = (seq, content, at = "") => ({ seq, who: "GM", content, at });
const player = (seq, content, at = "") => ({ seq, who: "Player", content, at });
const record = (parts = {}) => ({ play: [], places: [], people: [], held: [], beaten: [], fights: [], since: "", language: "english", ...parts });

const PROLOGUE = "A sandbank vanished from the maps of two harbours at once. Then a lighthouse stopped appearing in any account of the coast.";
const HEDDA = "She was a sergeant of the Candlewick harbour guard until she refused an order to fire on a grain boat. She was dismissed the same night.";
const HEARSAY = 'The old man scratches his chin. "One sergeant of the harbour guard refused an order to fire on a grain boat, and was dismissed that night. People still say so."';

// ---- a quest's step: newer words, and words that answer it ------------------------------
{
  assert.equal(retold(HEARSAY.slice(HEARSAY.indexOf('"')), [HEDDA], "english"), true, "a hero's own history out of a stranger's mouth");
  assert.equal(retold("The grain boat's entry is there, countersigned twice, and one line names where the cargo waits.", [HEDDA], "english"), false, "what play adds to it is play");
  assert.equal(retold("a grain boat", [HEDDA], "english"), false, "a few words are no retelling");

  const goal = "Learn who gave the order to fire on the grain boat";
  const named = '"It was Teague who gave the order to fire on that boat," Wendel Ash says, and will not look at Hedda.';
  const told = record({ play: [gm(1, HEARSAY), gm(4, named), player(5, "Hedda says nothing for a while.")], before: [HEDDA] });
  assert.equal(questUnproven(goal, { quote: HEARSAY }, told, []), "told before play");
  assert.equal(questUnproven(goal, { quote: "It was Teague who gave the order to fire on that boat", answer: "Teague, the harbourmaster" }, told, []), null);
  assert.equal(questUnproven(goal, { quote: "It was Teague who gave the order to fire on that boat" }, told, []), null, "a reply that leaves the answer out is read by its quote");
  assert.equal(questUnproven(goal, { quote: "It was Teague who gave the order to fire on that boat", answer: "the order to fire on the boat" }, told, []), "no answer", "the goal said back is no answer");
  assert.equal(questUnproven(goal, { quote: "It was Teague who gave the order to fire on that boat", answer: "Admiral Corvane Thessaly" }, told, []), "no answer", "nor is a name the story never said");

  const search = "Vesper goes through the coat for the ledger, but the search comes up empty. The orders are not there.";
  const empty = record({ play: [gm(1, search), player(2, "I look again.")] });
  assert.equal(questUnproven("Find the agent's ledger and the orders", { quote: search, answer: "the coat was searched" }, empty, []), "said to be missing");
  assert.equal(stepUnproven({ kind: "item", text: "The agent's ledger with crew manifest and the orders" }, search, empty), "said to be missing");
  const found = "Under the boards lies the agent's ledger, the orders folded inside it, and the lamp oil is gone from the shelf.";
  assert.equal(stepUnproven({ kind: "item", text: "The agent's ledger with crew manifest and the orders" }, found, record({ play: [gm(1, found), player(2, "I take it.")] })), null, "a find is a find, whatever else is gone");
  const gone = "The reeve opens the vault and the crown is gone.";
  assert.equal(stepUnproven({ kind: "item", text: "The crown is missing from the vault" }, gone, record({ play: [gm(1, gone), player(2, "Who had the key?")] })), null, "a step about the loss itself is proved by it");
  for (const language of TABLE_LANGUAGES) {
    assert.equal(saysAbsent("", language), false, language);
  }
  for (const [language, line] of [["german", "Die Papiere sind nicht da."], ["french", "Le registre est introuvable."], ["spanish", "Las órdenes no están allí."], ["russian", "Приказов там нет."], ["dutch", "Van het boek is geen spoor van te vinden."]]) {
    assert.equal(saysAbsent(line, language), true, line);
  }

  const quest = (id, createdAt) => ({ id, title: id, status: "active", createdAt, objectives: [{ id: `${id}1`, text: "Find it", done: false }] });
  assert.deepEqual(questSteps([quest("old", "2027-01-01T10"), quest("new", "2027-01-01T12")], "2027-01-01T11").map((step) => step.quest), ["old"], "a quest made in this break waits for the next");
  ok("a quest's step is finished by newer words that answer it");
}

// ---- an act ahead, and the course check's lines ------------------------------------------
{
  const play = [gm(3, HEARSAY), player(4, "I nod.")];
  assert.equal(courseUnproven({ about: "The sergeant who refused to fire on the grain boat is heard", names: [] }, HEARSAY, { play, language: "english", before: [HEDDA] }), "told before play");
  ok("the course check takes no line that only retells what was written before play");
}

// ---- skips, and what an act leaves open ----------------------------------------------------
const STATS = { ac: 15, maxHp: 60, dexMod: 1, speed: "30 ft.", attacks: [{ name: "Mace", toHit: 5, damage: "1d6+3", type: "bludgeoning" }], traits: [], resist: "", immune: "", vulnerable: "", conditionImmune: "", cr: 5, xp: 1800 };
const step = (kind, text, done = false) => ({ kind, text, done });
{
  const arc = normalizeStoryArc({
    premise: "p",
    beats: [
      { text: "The ship is boarded", act: 1, status: "done" },
      { text: "The ledger is found", act: 1, status: "done" },
      { text: "The party must reach the Grey Passage's lower hold", act: 1, status: "active", waypoints: [step("place", "The Grey Passage's lower hold"), step("item", "The survey pages", true)] },
      { text: "The road north", act: 2, status: "pending" },
    ],
    acts: 2,
  });
  assert.deepEqual(skipsAllowed(arc, [3], 1), [], "half an act done is no leave to drop the beat its goal is in");
  const left = { ...arc, beats: arc.beats.map((beat, at) => (at === 2 ? { ...beat, status: "skipped" } : beat)) };
  assert.deepEqual(openLeads(left, 1), ["The Grey Passage's lower hold"]);
  assert.deepEqual(openLeads(arc, 1), []);
  ok("the last beat of an act waits while its goal is open, and what an act lets go is a lead");
}

// ---- a tag and the place it is put on --------------------------------------------------------
{
  const keel = "The Salted Keel tavern in Candlewick's lower town";
  const at = (names, within = [], told = "") => ({ names, within, told });
  assert.equal(placeFitsStep(keel, at(["The mooring basin"], ["Candlewick's lower town"], "Skiffs knock together under a wet stone wall."), "english"), false, "the same town is not the same place");
  assert.equal(placeFitsStep(keel, at(["The Keel"], ["Candlewick's lower town"]), "english"), true);
  assert.equal(placeFitsStep(keel, at(["A smoky taproom"], ["Candlewick's lower town"], "The Salted Keel's low room, full of dockers."), "english"), true, "what is written of it says which place it is");
  assert.equal(placeFitsStep("Reach the Drowned Cathedral of Vael", at(["the sunken church of Vael"]), "english"), true);
  assert.equal(placeFitsStep("Reach Candlewick's lower town", at(["The mooring basin"], ["Candlewick's lower town"]), "english"), true, "the bigger place is reached with any part of it");
  ok("a place tag counts only when the place is the one the step means");
}

// ---- a fight is proof of where it was fought ---------------------------------------------------
{
  const deck = { kind: "place", text: "The deck of the Grey Passage" };
  const line = "The crossbowman takes the fire full in the chest and dies at his post. The last man standing at the Grey Passage's rail is gone.";
  const fight = { id: "f1", from: "2027-01-01T10", to: "2027-01-01T12", place: "The working anchorage", foes: ["Grey Passage deck hand 1", "Grey Oilskin Agent"], beaten: ["Grey Passage deck hand 1"], beat: 0 };
  const seen = (at, more = {}) => record({ play: [gm(5, line, at)], places: [{ names: ["The working anchorage"], within: [] }], fights: [fight], ...more });
  assert.equal(stepUnproven(deck, line, seen("2027-01-01T11")), null, "told while they fought there");
  assert.equal(stepUnproven(deck, line, seen("2027-01-01T13")), "not there", "told after it, the record decides as before");
  assert.equal(stepUnproven({ kind: "place", text: "The Grey Passage's lower hold" }, line, seen("2027-01-01T11")), "not there", "the deck is not the hold");
  assert.equal(stepUnproven(deck, line, record({ play: [gm(5, line, "2027-01-01T13")], places: [{ names: ["aboard the Grey Passage"], within: ["The working anchorage"] }] })), "not there");
  const said = "He leans on the rail and looks down the deck. \"You will not find her master here,\" he says.";
  assert.equal(stepUnproven(deck, said, record({ play: [gm(5, said)], places: [{ names: ["aboard the Grey Passage"], within: ["The working anchorage"] }] })), null, "a talk aboard her is a visit too");
  assert.ok(findQuote(line, [gm(5, line)]));
  ok("having fought or talked at a place is having been there");
}

// ---- at a real table ------------------------------------------------------------------------------
const answers = { quests: () => "{}", judge: () => "[]", other: () => "{}" };
const asked = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const system = String(body.messages?.[0]?.content ?? "");
    const kind = system.startsWith("You keep the quest log") ? "quests" : system.startsWith("You are checking which steps") ? "judge" : "other";
    asked.push({ kind, user: String(body.messages?.[1]?.content ?? "") });
    const content = answers[kind]();
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const world = await openWorld({ campaign: { title: "The Vanished Coast" }, gameSettings: { dmMode: "ai", ttsEnabled: false } });
try {
  const { updateStorySettings, setStoryArc, allocateSeq, getCampaignById } = await import("../src/lib/db/campaigns.ts");
  const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
  const { closeChapterRow, ensureOpenChapter, getOpenChapter, listChapters } = await import("../src/lib/db/chapters.ts");
  const { getQuest, insertQuest } = await import("../src/lib/db/quests.ts");
  const { insertKnownLocation, upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
  const { upsertNpc } = await import("../src/lib/db/npcs.ts");
  const { createEncounter, endEncounter, insertEnemy, patchEnemyHp } = await import("../src/lib/db/encounters.ts");
  const { PROLOGUE_GLYPH } = await import("../src/lib/dm/ooc-question.ts");
  const { checkQuests } = await import("../src/lib/dm/quest-check.ts");
  const { playSince } = await import("../src/lib/dm/story-evidence.ts");
  const { courseProof } = await import("../src/lib/dm/course-proof.ts");
  const { settleRefreshClaims } = await import("../src/lib/dm/beat-judge.ts");
  const { judgeWaypoints, markActiveBeat, settleEarlyTicks, tagNote, tickWaypointsFromCalls } = await import("../src/lib/dm/waypoint-tick.ts");

  const { getDatabase } = await import("../src/lib/db/core.ts");
  // Only an administrator's own table may use a server on this machine.
  getDatabase().prepare(`UPDATE users SET is_admin = 1 WHERE id = ?`).run(world.owner.id);
  const hero = world.addHero({ name: "Hedda Karrow", class: "fighter", level: 3, backstory: HEDDA });
  const id = world.campaignId;
  updateStorySettings(id, { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${server.address().port}/v1`, customModel: "fake", imageGenerationEnabled: false, autoImages: false });
  // Two rows a millisecond apart are two moments.
  const tick = () => new Promise((resolve) => setTimeout(resolve, 3));
  const say = async (who, content, more = {}) => {
    await tick();
    insertCampaignMessage({ campaignId: id, seq: allocateSeq(id), authorType: who, userId: who === "player" ? world.owner.id : null, characterId: who === "player" ? hero.id : null, content, ...more });
    await tick();
  };
  const arcOf = () => getCampaignById(id).storyArc;

  // ---- quests ----
  {
    const grain = insertQuest({ campaignId: id, title: "The Grain Boat", objectives: ["Learn who gave the order to fire on the grain boat"] });
    await say("dm", PROLOGUE, { glyph: PROLOGUE_GLYPH });
    const vanished = insertQuest({ campaignId: id, title: "The Vanished Places", objectives: ["Learn why a sandbank and a lighthouse vanished from the maps"] });
    ensureOpenChapter(id);
    await say("player", "(ooc) is the sandbank one of the vanished places on the maps?");
    await say("dm", HEARSAY);
    await say("player", "I ask which captain that was.");
    assert.doesNotMatch(playSince(id, 0).map((line) => line.content).join("\n"), /sandbank/, "play begins after the prologue, and table talk is none of it");
    const sealed = getOpenChapter(id);
    closeChapterRow(sealed.id, { title: "The Ferry", summary: "", highlights: [], seqEnd: 4 });
    await tick();
    ensureOpenChapter(id);
    await tick();
    const fresh = insertQuest({ campaignId: id, title: "The Captain's Name", objectives: ["Ask the captain of the harbour guard about the dismissed sergeant"] });
    answers.quests = () => JSON.stringify({ done: [{ step: 1, quote: HEARSAY.slice(HEARSAY.indexOf('"') + 1, -1), answer: "a sergeant refused" }, { step: 2, quote: PROLOGUE, answer: "the maps were changed" }], taken: null, promised: [] });
    const chapter = listChapters(id).find((entry) => entry.status === "closed");
    const first = await checkQuests(id, chapter);
    assert.deepEqual(first.finished, [], "neither the prologue nor a hero's own history closes a quest");
    assert.doesNotMatch(asked.at(-1).user, /The Captain's Name/, "a quest this break made is not asked about");
    assert.equal(getQuest(vanished.id).status, "active");
    assert.equal(getQuest(fresh.id).status, "active");
    await say("dm", '"It was Teague who gave the order to fire on that boat," Wendel Ash says, and will not look at Hedda.');
    await say("player", "Hedda says nothing for a while.");
    answers.quests = () => JSON.stringify({ done: [{ step: 1, quote: "It was Teague who gave the order to fire on that boat", answer: "Teague gave it" }], taken: null, promised: [] });
    const second = await checkQuests(id, chapter);
    assert.deepEqual(second.finished, ["The Grain Boat"]);
    assert.equal(getQuest(grain.id).status, "done");
    ok("at the table: the prologue and a backstory close nothing, and the answer played does");
  }

  // ---- the course check ----
  {
    setStoryArc(id, normalizeStoryArc({
      premise: "p", stakes: "s", antagonist: "Sable Cray, the buyer",
      beats: [{ text: "b1", act: 1, status: "active" }, { text: "b2", act: 1, status: "pending" }],
      acts: 1,
      saga: { title: "t", plannedActs: 3, sketches: [
        { act: 1, milestone: "The custom-house gives up its papers", place: "Candlewick's lower town", boss: null, status: "detailed" },
        { act: 2, milestone: "Jory's song is matched to the tide bells in the tavern district", place: "Candlewick's lower town and tavern district", boss: { name: "unchanged", detail: "" }, status: "sketch" },
        { act: 3, milestone: "The physician's hall gives up Sable Cray's letters", place: "The physician's hall", boss: { name: "The Plate-Thief", detail: "" }, status: "sketch" },
      ] },
    }));
    const song = "Jory hums the song under his breath in the tavern district, and somewhere out on the water the tide bells seem unchanged by it.";
    const letters = "They say Sable Cray's letters are kept in the physician's hall, behind three locks.";
    await say("dm", song);
    await say("dm", letters);
    await say("player", "We listen.");
    upsertCurrentLocation({ campaignId: id, name: "Candlewick's lower town" });
    const proof = () => courseProof(getCampaignById(id), arcOf(), playSince(id, 0));
    assert.equal(proof().act(2, song), false, "a place the first act is set in too is no sign of the second, and 'unchanged' is nobody's name");
    assert.equal(proof().act(3, letters), false, "letters somebody has heard of are not an act played");
    upsertCurrentLocation({ campaignId: id, name: "The physician's hall" });
    assert.equal(proof().act(3, letters), true, "the act's own place entered, and a line of play");
    assert.equal(proof().act(3, "The party read every letter in the hall and left"), false, "the place alone, with no line, is not enough");
    ok("an act ahead is done only with a fact on record beside the line");
  }

  // ---- the refresh's skips ----
  const beat = (text, act, status, waypoints) => ({ text, act, status, ...(waypoints ? { waypoints } : {}) });
  const delta = (more) => ({ beatsDone: [], beatsSkipped: [], beatAnnotations: [], activeBeat: null, subArcUpdates: [], newSubArcs: [], eventsFired: [], eventsDropped: [], newEvents: [], castUpdates: [], newCast: [], beatRewrites: [], sketchUpdates: [], worldArcUpdates: [], ...more });
  {
    setStoryArc(id, normalizeStoryArc({ premise: "p", beats: [beat("b1", 1, "done"), beat("b2", 1, "done"), beat("The lower hold", 1, "active"), beat("The chase along the quay", 1, "pending"), beat("b5", 1, "pending")], acts: 1 }));
    const settled = await settleRefreshClaims(id, arcOf(), delta({ beatsSkipped: [3, 4, 5], activeBeat: 5, beatRewrites: [{ beat: 3, text: "The party must reach the lower hold" }] }), new Set());
    assert.deepEqual(settled.beatsSkipped, [4], "the beat it writes anew and the one it calls current are played, not skipped");
    ok("a beat the same answer rewrites or calls active is not skipped");
  }

  // ---- tags, and one fight for one step ----
  {
    setStoryArc(id, normalizeStoryArc({
      premise: "p",
      beats: [
        beat("The tavern talk", 1, "active", [step("place", "The Salted Keel tavern in Candlewick's lower town"), step("npc", "Speak with Wendel Ash about the chart"), step("fight", "The deck crew with cutlasses")]),
        beat("The hold", 1, "pending", [step("fight", "The deck crew who burn the cargo hold"), step("item", "The survey pages from the hold"), step("place", "The deck of the Grey Passage")]),
        beat("b3", 1, "pending"),
      ],
      acts: 1,
    }));
    insertKnownLocation({ campaignId: id, name: "The mooring basin", layoutDescription: "Skiffs knock together under a wet stone wall.", parentName: "Candlewick's lower town" });
    upsertCurrentLocation({ campaignId: id, name: "The mooring basin" });
    upsertNpc({ campaignId: id, name: "Wendel Ash" });
    upsertNpc({ campaignId: id, name: "Mattis Rennick" });
    const mark = markActiveBeat(id);
    const moved = { name: "move_party", rawArguments: '{"name":"The mooring basin","waypoint":1}' };
    const spoke = { name: "social_check", rawArguments: '{"npc":"Mattis Rennick","waypoint":2}' };
    assert.deepEqual(await tickWaypointsFromCalls(id, [moved, spoke], { accepted: new Set([moved, spoke]) }), []);
    assert.match(tagNote(id, mark, moved), /^Step 1 is "The Salted Keel tavern in Candlewick's lower town", and The mooring basin is not that, so the step stays open/);
    assert.match(tagNote(id, mark, spoke), /^Step 2 is "Speak with Wendel Ash/);
    const right = { name: "social_check", rawArguments: '{"npc":"Wendel Ash","waypoint":2}' };
    assert.equal(tagNote(id, mark, right), null);
    assert.deepEqual(await tickWaypointsFromCalls(id, [right], { accepted: new Set([right]) }), ["Speak with Wendel Ash about the chart"]);
    ok("a tag on the wrong place or the wrong person ticks nothing, and the call is told which step it named");

    const fight = createEncounter(id, "The deck", "fight");
    const foes = [1, 2].map((n) => insertEnemy({ encounterId: fight.id, campaignId: id, slug: "bandit", displayName: `Deck crew ${n}`, initiative: 1, stats: STATS }));
    const end = { name: "end_encounter", rawArguments: '{"outcome":"victory"}' };
    const enemyNames = foes.map((foe) => foe.displayName);
    await tick();
    const before = markActiveBeat(id);
    // The tick runs before the call and once more after it.
    assert.deepEqual(await tickWaypointsFromCalls(id, [end], { enemyNames }), ["The deck crew with cutlasses"]);
    for (const foe of foes) patchEnemyHp(foe.id, 0, "dead");
    await say("dm", "The last of the deck crew goes over the rail of the Grey Passage, the cargo hold smoking behind him.");
    endEncounter(fight.id, "victory");
    await tick();
    assert.deepEqual(await tickWaypointsFromCalls(id, [end], { enemyNames, accepted: new Set([end]) }), [], "one fight is the fight of one beat");
    assert.deepEqual(settleEarlyTicks(id, before, [end], { enemyNames, accepted: new Set([end]) }), []);
    assert.equal(arcOf().beats[0].waypoints[2].fight, fight.id, "the step keeps which fight it was");
    await say("dm", "Under the bench lies a slate with soundings on it, a page of the survey, cut along one edge.");
    await say("player", "We catch our breath.");
    const slate = "a slate with soundings on it, a page of the survey, cut along one edge";
    answers.judge = () => JSON.stringify([{ step: 2, quote: "The last of the deck crew goes over the rail of the Grey Passage" }, { step: 3, quote: slate }, { step: 4, quote: "The last of the deck crew goes over the rail of the Grey Passage" }]);
    const judged = await judgeWaypoints(id);
    assert.deepEqual(judged, ["The survey pages from the hold", "The deck of the Grey Passage"], "the judge may not count that fight again, and it shows where the party was");
    ok("one fight ticks the fight of one beat, for the tools and for the judge");
  }
} finally {
  world.close();
  server.close();
}

console.log(`test-played-counts: ${passed} passed`);
