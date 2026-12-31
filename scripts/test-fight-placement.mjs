// Who is not where a fight breaks out, read from the story by the app
// (src/lib/dm/fight-placement-logic.ts, fight-placement.ts) instead of being
// asked of the narrator in the call that opens it.
//   - the question holds the people, the place and the newest of the story;
//   - an answer counts only with words the story has, and a reading that would
//     leave nobody to fight is dropped;
//   - the AI's call that opens a fight is placed by it, through both doors a
//     model's call comes in by; a person's call, one that says it itself, and a
//     table whose narrator places people are left as they came;
//   - a read that fails keeps nobody out of the fight;
//   - a table is offered the fields and the rule exactly when the app does not
//     read it, and the prompt is smaller for it;
//   - the scorer (scripts/score-fight-placement.mjs) scores what the engine
//     holds, against a scripted model.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { HEROES, PLACEMENT_CASES } from "./lib/placement-cases.mjs";

const { test, finish } = suite("test-fight-placement");
const logic = await import("../src/lib/dm/fight-placement-logic.ts");
const { placementQuestion, readPlacement, saidInStory, storyThatFits, withPlacement, saysWhoIsApart, foesOf, STORY_CHARS, PLACEMENT_PROMPT_START } = logic;

const people = HEROES.map((name) => ({ id: name.toLowerCase(), name, hero: true }));
const scene = (over = {}) => ({ people, place: "The Old Mill", layout: "", building: false, story: ["[GM] Bram climbs down and the trapdoor drops shut behind them. Avery and Cora wait by the sacks."], ...over });
const answer = (...apart) => JSON.stringify({ apart });
const NOBODY = { door: [], cutOff: [], outside: [] };

await test("Every case of the scorer: its answer is in its own story, and read back whole.", () => {
  for (const entry of PLACEMENT_CASES) {
    const story = entry.story.map(([who, words]) => `[${who}] ${words}`);
    const listed = Object.entries(entry.apart).map(([name, { how, quote }]) => ({ name, how, quote }));
    const read = readPlacement(answer(...listed), scene({ story }));
    const ids = (how) => listed.filter((each) => each.how === how).map((each) => each.name.toLowerCase());
    assert.deepEqual(read, { door: ids("door"), cutOff: ids("cut_off"), outside: [] }, entry.id);
    assert.ok(entry.story.every(([who]) => who === "GM" || HEROES.includes(who)), entry.id);
  }
  assert.ok(PLACEMENT_CASES.filter((entry) => !Object.keys(entry.apart).length).length >= PLACEMENT_CASES.length / 2, "half the cases have everyone there");
});

await test("The question: the people, the place and the newest words, with outside asked only of a building.", () => {
  const [system, user] = placementQuestion(scene({ layout: "One room, a trapdoor." }));
  assert.ok(system.content.startsWith(PLACEMENT_PROMPT_START));
  assert.match(user.content, /The characters: Avery, Bram, Cora\nThey are at: The Old Mill\. One room, a trapdoor\.\nThe story, oldest first:/);
  assert.doesNotMatch(system.content, /"outside"/);
  assert.match(placementQuestion(scene({ building: true }))[0].content, /"outside": the others are inside a building/);
  const long = Array.from({ length: 60 }, (_, index) => `[GM] Passage ${index}. ${"The rain goes on and on. ".repeat(12)}`);
  const kept = storyThatFits(long);
  assert.equal(kept.at(-1), long.at(-1), "the newest is kept");
  assert.ok(kept.length < long.length && kept.join("").length <= STORY_CHARS);
  const [cut] = storyThatFits([`${"a ".repeat(3_000)}and the hatch falls shut.`]);
  assert.match(cut, /^… .*the hatch falls shut\.$/, "a long passage keeps its end");
});

await test("A reading counts only with the story's own words, one answer a person, for people who were asked about.", () => {
  const quote = "the trapdoor drops shut behind them";
  assert.deepEqual(readPlacement(answer({ name: "Bram", how: "door", quote }), scene()), { ...NOBODY, door: ["bram"] });
  assert.deepEqual(readPlacement(answer({ name: "bram", how: "cut_off", quote }), scene()), { ...NOBODY, cutOff: ["bram"] });
  assert.deepEqual(readPlacement(answer({ name: "Bram", how: "door", quote: "Bram is asleep upstairs in bed" }), scene()), NOBODY, "words nobody wrote");
  assert.deepEqual(readPlacement(answer({ name: "Bram", how: "door" }), scene()), NOBODY, "no words at all");
  assert.deepEqual(readPlacement(answer({ name: "Bram", how: "near", quote }, { name: "Mira", how: "door", quote }, null, "Bram"), scene()), NOBODY);
  assert.deepEqual(readPlacement(answer({ name: "Bram", how: "door", quote }, { name: "Bram", how: "cut_off", quote }), scene()), { ...NOBODY, door: ["bram"] }, "the first answer stands");
  assert.deepEqual(readPlacement(`Here you go:\n\`\`\`json\n${answer({ name: "Bram", how: "door", quote })}\n\`\`\``, scene()), { ...NOBODY, door: ["bram"] });
  assert.deepEqual(readPlacement('{"apart":[]}', scene()), NOBODY);
  assert.equal(readPlacement("Bram is behind the door.", scene()), null);
  assert.equal(readPlacement('{"who":[]}', scene()), null);
  // A name two people answer to is nobody's.
  const twins = [{ id: "a", name: "Tom Reed", hero: true }, { id: "b", name: "Tom Vale", hero: true }, { id: "c", name: "Ilse", aliases: ["the captain"], hero: false }];
  assert.deepEqual(readPlacement(answer({ name: "Tom", how: "door", quote }, { name: "The Captain", how: "door", quote }), scene({ people: twins })), { ...NOBODY, door: ["c"] });
});

await test("The story's words, near enough: an article dropped from a longer quote passes, a short or changed one does not.", () => {
  const story = ["[GM] Bram steps into the store room and eases the heavy door shut to listen."];
  assert.ok(saidInStory("eases the heavy door shut", story));
  assert.ok(saidInStory("Bram steps into store room and eases heavy door shut", story));
  assert.ok(!saidInStory("the door locked", story));
  assert.ok(!saidInStory("Bram locks himself in the tower and bolts the door", story));
  assert.ok(!saidInStory("", story));
});

await test("Somebody is left to fight: a reading that sends every hero away is dropped, and nobody is outside a building with no one in it.", () => {
  const quote = "the trapdoor drops shut behind them";
  const all = (how) => answer(...HEROES.map((name) => ({ name, how, quote })));
  assert.deepEqual(readPlacement(all("cut_off"), scene()), NOBODY);
  assert.deepEqual(readPlacement(all("door"), scene()), NOBODY, "a fight with no hero in it");
  assert.deepEqual(readPlacement(all("outside"), scene({ building: true })), NOBODY);
  assert.deepEqual(readPlacement(answer({ name: "Bram", how: "outside", quote }), scene()), NOBODY, "outside of no building");
  assert.deepEqual(readPlacement(answer({ name: "Bram", how: "outside", quote }), scene({ building: true })), { ...NOBODY, outside: ["bram"] });
});

await test("The call: what was read goes in the fields a person fills in, and one that says it itself is known.", () => {
  const args = { enemies: [{ monster: "goblin" }], building: { enemySide: "north" } };
  assert.deepEqual(withPlacement(args, { door: ["b"], cutOff: ["c"], outside: ["a"] }), { ...args, absent: ["c"], behindDoor: ["b"], building: { enemySide: "north", outside: ["a"] } });
  assert.deepEqual(withPlacement({ enemies: [] }, { door: [], cutOff: [], outside: ["a"] }), { enemies: [] });
  for (const said of [{ absent: "Bram" }, { behindDoor: ["Bram"] }, { building: { enemySide: "north", outside: ["Bram"] } }]) assert.ok(saysWhoIsApart(said));
  for (const said of [{}, { absent: [], behindDoor: "" }, { absent: null }, { building: { enemySide: "north" } }]) assert.ok(!saysWhoIsApart(said));
  assert.equal(foesOf({ enemies: [{ monster: "bandit", name: "Raider", count: 2 }, { monster: "wolf" }], summary: "They break in" }), "Raider x2, wolf. They break in");
  assert.equal(foesOf({ monster: "goblin", count: 3 }), "goblin x3");
  assert.equal(foesOf({ name: "The Goblin Gate" }), "The Goblin Gate");
});

// ---- the engine -------------------------------------------------------------------

const world = await openWorld({ campaign: { maxPlayers: 12 }, gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const { placeFighters, appPlacesFighters, startPlacing } = await import("../src/lib/dm/fight-placement.ts");
const { createDmTurn, getDmTurn, getLatestDmTurnId } = await import("../src/lib/db/dm-turns.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { allocateSeq, updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { handleNpcState } = await import("../src/lib/dm/npc-state-tools.ts");
const { upsertNpc } = await import("../src/lib/db/npcs.ts");
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { EMPTY_TEMPLATE_MAP } = await import("../src/lib/dm/encounter-template-logic.ts");
const { dmTurnTools } = await import("../src/lib/dm/turn-tools.ts");
const { dmSystemText } = await import("../src/lib/dm/prompt-rules.ts");
const { estimateTokens } = await import("../src/lib/dm/context-budget.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");

const [avery, bram, cora] = HEROES.map((name) => world.addHero({ name, level: 3, maxHp: 30 }));
const model = await fakeModel();
await model.pointAt(world);
const tell = (content, characterId = null) => insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: characterId ? "player" : "dm", userId: characterId ? world.owner.id : null, characterId, content, speech: [] });
const QUOTE = "the trapdoor drops shut over the shaft";
tell(`Bram climbs down into the cistern, and ${QUOTE}. Avery and Cora search the sacks.`);

const OPENS = { enemies: [{ monster: "goblin", count: 1 }], summary: "A goblin breaks in" };
const aiTurn = (conversation = [], actor = "ai") => createDmTurn(world.campaignId, conversation, actor);
let story = 0;
// A new line of the story, so no reading kept from the test before answers.
const fresh = () => tell(`The wind turns over a shutter, ${(story += 1)} times now.`);
const placed = async (args, read, { turn = aiTurn(), name = "start_encounter" } = {}) => JSON.parse(await placeFighters(world.campaign(), turn, name, JSON.stringify(args), read));
const never = async () => assert.fail("the question was asked");

await test("Asked once for the same story, of the people who could be apart, with what this reply has already told; a refused roster sent again asks nothing.", async () => {
  await kit.endFight();
  const asked = [];
  const read = async (messages) => (asked.push(messages[1].content), answer({ name: "Bram", how: "door", quote: QUOTE }));
  const turn = aiTurn([{ role: "system", content: "x" }, { role: "assistant", content: "An old passage." }, { role: "user", content: "y" }, { role: "assistant", content: "Cora slips into the loft and bolts it.", tool_calls: [] }]);
  assert.deepEqual(await placed(OPENS, read, { turn }), { ...OPENS, behindDoor: [bram.id] });
  assert.match(asked[0], /The characters: Avery, Bram, Cora\n/);
  assert.match(asked[0], /\[GM\] Cora slips into the loft and bolts it\.$/);
  assert.doesNotMatch(asked[0], /An old passage/);
  assert.deepEqual(await placed({ ...OPENS, enemies: [{ monster: "wolf" }] }, read, { turn }), { ...OPENS, enemies: [{ monster: "wolf" }], behindDoor: [bram.id] });
  assert.equal(asked.length, 1);
});

await test("Sent ahead as the narrator begins the call: the call waits on that one question, unless its own is another.", async () => {
  await kit.endFight();
  fresh();
  const asked = [];
  let give;
  const slow = (messages) => (asked.push(messages[1].content), new Promise((resolve) => { give = () => resolve(answer({ name: "Bram", how: "door", quote: QUOTE })); }));
  const turn = aiTurn();
  startPlacing(world.campaign(), turn, "add_enemies", never);
  startPlacing(world.campaign(), aiTurn([], "human_dm"), "start_encounter", never);
  startPlacing(world.campaign(), turn, "start_encounter", slow);
  assert.equal(asked.length, 1);
  const out = placed(OPENS, never, { turn });
  give();
  assert.deepEqual(await out, { ...OPENS, behindDoor: [bram.id] });
  // One that failed is asked for again by the call.
  fresh();
  startPlacing(world.campaign(), turn, "start_encounter", async () => { throw new Error("gone"); });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.deepEqual(await placed(OPENS, async () => answer({ name: "Bram", how: "door", quote: QUOTE }), { turn }), { ...OPENS, behindDoor: [bram.id] });
  // The enemies outside a building is another question.
  fresh();
  startPlacing(world.campaign(), turn, "start_encounter", async () => answer());
  const inside = { ...OPENS, building: { enemySide: "north" } };
  assert.deepEqual(await placed(inside, async () => answer({ name: "Bram", how: "outside", quote: QUOTE }), { turn }), { ...inside, building: { enemySide: "north", outside: [bram.id] } });
});

await test("Not asked: another call, a person's, one that says it itself, a fight already on, a table whose narrator places people, or with nobody beside the hero.", async () => {
  fresh();
  assert.deepEqual(await placed(OPENS, never, { name: "add_enemies" }), OPENS);
  assert.deepEqual(await placed(OPENS, never, { turn: aiTurn([], "human_dm") }), OPENS);
  assert.deepEqual(await placed({ ...OPENS, absent: ["Cora"] }, never), { ...OPENS, absent: ["Cora"] });
  assert.equal(await placeFighters(world.campaign(), aiTurn(), "start_encounter", "{not json", never), "{not json");
  updateGameSettings(world.campaignId, { narrationGuard: false });
  assert.equal(appPlacesFighters(world.campaign()), false);
  assert.deepEqual(await placed(OPENS, never), OPENS);
  updateGameSettings(world.campaignId, { narrationGuard: true });
  assert.equal(appPlacesFighters(world.campaign()), true);
  assert.equal(appPlacesFighters({ ...world.campaign(), settings: { ...world.campaign().settings, textProvider: "harness" } }), false, "an agent program names them itself");
  await kit.endFight();
  await invokeEngine(world.campaign(), { kind: "ai", turnId: aiTurn().id }, { name: "start_encounter", args: { ...OPENS, absent: ["Cora"] } });
  assert.ok(world.encounter(), "no fight to ask beside");
  assert.deepEqual(await placed(OPENS, never), OPENS);
});

await test("A read that fails, or answers with nothing usable, keeps nobody out.", async () => {
  await kit.endFight();
  fresh();
  assert.deepEqual(await placed(OPENS, async () => null), OPENS);
  assert.deepEqual(await placed(OPENS, async () => "I could not say."), OPENS);
  assert.deepEqual(await placed(OPENS, async () => '{"apart":[]}'), OPENS);
});

await test("An NPC with the party is placed too, and nobody the call fields as a foe is.", async () => {
  await kit.endFight();
  fresh();
  const vesh = upsertNpc({ campaignId: world.campaignId, name: "Vesh Tarn", role: "guard", attitude: "friendly" });
  handleNpcState(world.campaign(), JSON.stringify({ name: "Vesh Tarn", withParty: true }));
  const npcId = vesh.npc?.id ?? vesh.id;
  const out = await placed(OPENS, async () => answer({ name: "Vesh Tarn", how: "cut_off", quote: QUOTE }));
  assert.deepEqual(out.absent, [npcId]);
  fresh();
  const against = { enemies: [{ monster: "guard", name: "Vesh Tarn" }] };
  assert.deepEqual(await placed(against, async (messages) => (assert.doesNotMatch(messages[1].content, /characters: .*Vesh/), answer({ name: "Vesh Tarn", how: "cut_off", quote: QUOTE }))), against);
  handleNpcState(world.campaign(), JSON.stringify({ name: "Vesh Tarn", withParty: false }));
});

const opened = async (apart, call_) => {
  await kit.endFight();
  fresh();
  model.placement([apart]);
  model.script([reply({ calls: [call_] }), reply({ text: "The goblin is through the door." })]);
  await model.turn(world, "A goblin breaks the door in and I draw on it.", avery.id);
  return world.encounter();
};
const inOrder = (fight) => fight.order.flatMap((entry) => entry.characterId ?? []).sort();

await test("A whole turn: the narrator names the enemies alone, and the fight opens with the one below in the order and the one far off out of it.", async () => {
  const fight = await opened([{ name: "Bram", how: "door", quote: QUOTE }], call("start_encounter", OPENS));
  assert.ok(fight, "no fight opened");
  assert.equal(model.placementRequests.length, 1);
  assert.deepEqual(inOrder(fight), [avery.id, bram.id, cora.id].sort());
  assert.deepEqual(fight.awayIds, []);
  const told = getDmTurn(getLatestDmTurnId(world.campaignId)).conversation.map((message) => String(message.content ?? "")).join("\n");
  const { listRecentMessages } = await import("../src/lib/db/messages.ts");
  const lines = listRecentMessages(world.campaignId, 40).map((line) => line.content).join("\n");
  assert.ok(/Bram: behind a shut door, in the order/.test(told) || lines.includes("Bram opens the door and comes into the fight."), "nobody was told of the door");
  const without = await opened([{ name: "Cora", how: "cut_off", quote: QUOTE }], call("start_encounter", OPENS));
  assert.deepEqual(without.awayIds, [cora.id]);
  assert.deepEqual(inOrder(without), [avery.id, bram.id].sort());
});

await test("A prepared fight, and a connected agent's door, are placed the same way.", async () => {
  insertEncounterTemplate({ campaignId: world.campaignId, name: "Goblin pack", enemies: [{ monster: "goblin", count: 1 }], notes: "", battlefield: "", map: EMPTY_TEMPLATE_MAP, createdByUserId: world.owner.id });
  const prepared = await opened([{ name: "Cora", how: "cut_off", quote: QUOTE }], call("run_prepared_encounter", { name: "Goblin pack" }));
  assert.deepEqual(prepared?.awayIds, [cora.id]);
  await kit.endFight();
  fresh();
  model.placement([[{ name: "Bram", how: "cut_off", quote: QUOTE }]]);
  const out = await invokeEngine(world.campaign(), { kind: "ai", turnId: aiTurn().id }, { name: "start_encounter", args: { enemies: "goblin" } });
  assert.notEqual(out.ok, false, JSON.stringify(out));
  assert.equal(model.placementRequests.length, 1);
  assert.deepEqual(world.encounter()?.awayIds, [bram.id]);
  await kit.endFight();
});

// ---- what the narrator is sent ------------------------------------------------------

await test("Exactly one of the two places people: the fields and the rule go to a table whose app does not, on every profile, and cost the others nothing.", () => {
  const reads = world.campaign();
  const asks = { ...reads, gameSettings: { ...reads.gameSettings, narrationGuard: false } };
  const find = (campaign, name, lean, steady) => dmTurnTools(campaign, false, false, lean, steady).find((tool) => tool.function.name === name);
  for (const [lean, steady] of [[false, false], [true, false], [false, true]]) {
    for (const name of ["start_encounter", "run_prepared_encounter"]) {
      const both = [find(reads, name, lean, steady), find(asks, name, lean, steady)];
      if (name !== "start_encounter" && !both[0] && !both[1]) continue; // not in this set for either
      const [without, withThem] = both.map((tool) => tool.function.parameters);
      for (const field of ["absent", "behindDoor"]) {
        assert.ok(!(field in without.properties) && !without.required.includes(field), `${name} still asks for ${field}`);
        assert.ok(field in withThem.properties && withThem.required.includes(field), `${name} lost ${field} where nobody reads it`);
      }
      assert.ok(!("outside" in without.properties.building.properties) && "outside" in withThem.properties.building.properties);
    }
  }
  const rule = /Before the call, check where each party character is/;
  assert.match(dmSystemText(false), rule);
  assert.doesNotMatch(dmSystemText(false, null, true), rule);
  // No rule speaks of a field the call does not have.
  assert.doesNotMatch(dmSystemText(false, null, true), /behindDoor|goes in absent|NOT absent|in its outside/);
  const cost = (campaign, places) => estimateTokens(JSON.stringify(dmTurnTools(campaign, false, false, false))) + estimateTokens(dmSystemText(false, null, places));
  const freed = cost(asks, false) - cost(reads, true);
  assert.ok(freed >= 220, `the narrator's prompt is only ${freed} tokens smaller`);
  console.log(`  ${freed} tokens freed`);
});

model.close();

// ---- the scorer ---------------------------------------------------------------------

await test("The scorer scores the fight the engine holds, the question asked while the narrator still writes its call: right where the model places people, wrong where it does not, and compares two reports.", async () => {
  const byStory = (text) => PLACEMENT_CASES.find((entry) => text.includes(entry.story[0][1].slice(0, 60)));
  // The question is answered from the case; "came-back" is answered wrongly.
  // The narrator's reply is not ended before the question has come.
  let askedNow = () => {};
  let late = 0;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", async () => {
      if (!req.url.endsWith("/chat/completions")) return void res.writeHead(404).end();
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const text = body.messages.map((message) => String(message.content ?? "")).join("\n");
      if (!body.tools?.length) {
        const entry = text.startsWith(PLACEMENT_PROMPT_START) ? byStory(text) : null;
        if (entry) askedNow(true);
        const apart = entry?.id === "came-back" ? [{ name: "Bram", how: "door", quote: "the trapdoor drops shut" }] : Object.entries(entry?.apart ?? {}).map(([name, how]) => ({ name, ...how }));
        res.writeHead(200, { "Content-Type": "application/json" });
        return void res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(entry ? { apart } : { claims: [] }) } }] }));
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const delta = { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "start_encounter", arguments: JSON.stringify({ enemies: [{ monster: "bandit", count: 2 }] }) } }] };
      const asked = new Promise((resolve) => { askedNow = resolve; setTimeout(resolve, 5_000, false); });
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
      if (!(await asked)) late += 1;
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`);
      res.end("data: [DONE]\n\n");
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "score-"));
  const script = path.join(import.meta.dirname, "score-fight-placement.mjs");
  const run = (...args) => new Promise((resolve, reject) => execFile(process.execPath, ["--no-warnings", script, ...args], { timeout: 240_000 }, (error, stdout, stderr) => (error ? reject(new Error(`${error.message}\n${stdout}\n${stderr}`)) : resolve(stdout))));
  const live = ["--url", `http://127.0.0.1:${server.address().port}/v1`, "--model", "fake", "--context", "48000", "--out", out];
  try {
    const turns = await run(...live, "--label", "turns");
    assert.equal(late, 0, "the question waited for the narrator's call to end");
    await run(...live, "--label", "question", "--reader");
    for (const label of ["turns", "question"]) {
      const { summary, results } = JSON.parse(fs.readFileSync(path.join(out, `${label}.json`), "utf8"));
      assert.equal(summary.played, PLACEMENT_CASES.length, turns);
      assert.equal(summary.noFight, 0, turns);
      assert.deepEqual(results.filter((each) => !each.right).map((each) => each.id), ["came-back"], turns);
      assert.equal(summary.keptOut, 1);
      assert.equal(summary.missed, 0);
      assert.equal(summary.storyCut, 0, "the narrator was not sent the story");
    }
    const table = await run("--compare", path.join(out, "turns.json"), path.join(out, "question.json"));
    assert.match(table, /\| {2}\| turns \| question \|/);
    assert.match(table, new RegExp(`Everyone where the story has them \\| ${PLACEMENT_CASES.length - 1} \\| ${PLACEMENT_CASES.length - 1} \\|`));
    assert.match(table, /\| came-back \| 0\/1 \| 0\/1 \|/);
  } finally {
    server.close();
    fs.rmSync(out, { recursive: true, force: true });
  }
});

finish();
