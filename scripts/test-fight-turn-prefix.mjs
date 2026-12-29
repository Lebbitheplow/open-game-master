// What a local narrator reads again on each turn of a fight.
//
// llama-server resumes a prompt it has read only where a message starts. The
// fight's numbers (round, order, hit points, places, the sheets) stood before
// the transcript, and every blow changed them, so each fight turn had the
// moment and everything played behind it read again: 6,000 to 14,000 tokens
// of a 47,000-token prompt at a live table. They now follow the transcript,
// right before the lines the turn answers (src/lib/dm/prompt.ts
// fightStateLast). Held here:
//
// 1. real fight turns, a blow and the next round, send everything up to the
//    new lines byte for byte as the turn before did, with a transcript at its
//    allowance; the figures of what is read again, before and after;
// 2. the player's line is still the last message, right after the round;
// 3. nothing the model read is lost, and every changing figure is said once;
// 4. what the newest lines pick rides with the round, not with what stands;
// 5. for every other narrator nothing moves, and out of a fight the state
//    keeps its place before the transcript, with the date and what the newest
//    lines bring up where the round stands in a fight;
// 6. the transcript's cut is taken on the lines up to the GM's last reply, so
//    the prompt sent ahead of a turn begins on the same line as the turn's.
//
// Usage: node scripts/test-fight-turn-prefix.mjs
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

// The window of the live table this was measured at.
process.env.OPENAI_COMPAT_CONTEXT = "65536";
const boundary = await import("../src/lib/prompt-boundary.ts");
const { FIGHT_STATE_CUE, MOMENT_INSTRUCTION, RIGHT_NOW_HEADING, THIS_FIGHT_HEADING, THIS_MOMENT_HEADING, THIS_ROUND_HEADING, THIS_TURN_HEADING } = boundary;
const { buildDmMessages } = await import("../src/lib/dm/prompt.ts");
const { traceTurn } = await import("../src/lib/dm/turn-trace-logic.ts");
const { fitHistory, fitHistoryAhead, HISTORY_CUT_STEP_TOKENS } = await import("../src/lib/dm/context-budget.ts");
const { allocateSeq, getCampaignById, listMembers, setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { endOwnTurn } = await import("../src/lib/dm/encounter-tools.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { upsertNpc } = await import("../src/lib/db/npcs.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const textOf = (message) => String(message.content);
const tokens = (messages) => Math.round(messages.reduce((sum, message) => sum + textOf(message).length, 0) / 3.6);
const at = (messages, heading) => messages.findIndex((message) => textOf(message).startsWith(heading));
const firstChange = (a, b) => {
  let index = 0;
  while (index < Math.min(a.length, b.length) && a[index].role === b[index].role && a[index].content === b[index].content) index += 1;
  return index;
};
// The layout as it was: the round's state with the moment, before the transcript.
const asBefore = (messages) => {
  const round = messages[at(messages, THIS_ROUND_HEADING)];
  return messages.filter((message) => message !== round).map((message) => (textOf(message).startsWith(THIS_MOMENT_HEADING) ? { ...message, content: `${message.content}\n\n${round.content}` } : message));
};

const world = await openWorld({ campaign: { maxPlayers: 8, difficulty: "deadly" }, gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const kara = world.addHero({ name: "Kara", class: "fighter", level: 3, abilities: { str: 16, dex: 10, con: 14, wis: 10 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }, { name: "Torch", qty: 4 }], backstory: "Kara kept the lamp at the ford until the tide took it. ".repeat(8).trim() });
const iris = world.addHero({
  name: "Iris",
  class: "cleric",
  level: 3,
  proficiencies: TRAINED,
  spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Cure Wounds", "Bless"], cantrips: ["Sacred Flame"] },
});
const userId = world.sheet(kara.id).userId;
const PEOPLE = ["Marla", "Osric", "Tamsin", "Bertram", "Ysolde", "Corvin", "Hedda", "Lucan"];
setStoryArc(world.campaignId, normalizeStoryArc({
  version: 3, premise: "A drowned coast.", stakes: "The tide takes a village.", antagonist: "The Reeve",
  beats: Array.from({ length: 8 }, (_, i) => ({ text: `The party learns the ${i + 1}th part of what the bell was cast for`, status: i < 3 ? "done" : i === 3 ? "active" : "pending", act: 1 })),
  acts: 1, finale: "The wheel is stopped.", saga: null, cast: [],
  events: PEOPLE.map((name, i) => ({ id: `ev${i + 1}`, kind: "setpiece", name: `${name}'s errand`, detail: `${name} asks for help at the ${["ford", "mill", "chapel", "quay"][i % 4]}, and what follows is not what was promised to anyone who went there before.`.repeat(2), trigger: `The party speaks with ${name}.`, actHint: null, status: "pending" })),
  subArcs: [], worldArcs: [], updatedAt: "2026-10-13T00:00:00.000Z",
}));
PEOPLE.forEach((name, i) => upsertNpc({ campaignId: world.campaignId, name, trait: `speaks low and never of the wheel (${i})`, location: "The mill" }));

// An evening's play behind the fight, more than a prompt's transcript holds,
// where the oldest line used to go every turn. It ends about halfway through
// a step of the cut (context-budget.ts HISTORY_CUT_STEP_TOKENS), so a few more
// lines of rules do not move the cut into the turns measured below.
for (let i = 0; i < 98; i += 1) {
  insertCampaignMessage({
    campaignId: world.campaignId,
    seq: allocateSeq(world.campaignId),
    authorType: i % 2 ? "dm" : "player",
    ...(i % 2 ? {} : { userId, characterId: kara.id }),
    content: i % 2 ? `Passage ${i}: ${"the water moves under the boards and the wheel turns once more. ".repeat(10)}` : `Line ${i}: I follow the sound along the race and keep the lamp low.`,
  });
}

const model = await fakeModel();
model.pointAt(world);
async function send(line, hero, replies) {
  model.script(replies);
  await model.turn(world, line, hero.id, world.sheet(hero.id).userId);
  await settleQueue(world.campaignId);
  world.clearDice();
  // The turn's own first call; a reader's side call may come before it.
  return model.requests.find((request) => textOf(request.messages[0]).length > 20_000).messages;
}

await world.beginFight([{ monster: "goblin", count: 2 }], { heroFaces: { [kara.id]: 19, [iris.id]: 12 }, enemyFace: 1 });
for (const goblin of world.enemies()) kit.setEnemy(goblin.id, { ac: 15, maxHp: 30, currentHp: 30 });
const [first, second] = world.enemies();
kit.place(kara.id, 5, 5);
kit.place(iris.id, 5, 8);
kit.place(first.id, 4, 6);
kit.place(second.id, 6, 6);

// The fight's first turn leaves out what does not fit any more, and the
// summary then takes that in: a change of what stands, but once in many turns.
await send('"Stay close to me, Kara!"', iris, [reply({ text: "Iris's call rings off the beams." })]);
await send('"And mind the race!"', iris, [reply({ text: "Black water slides past under the boards." })]);

const turns = [];
await test("a blow and the next round leave everything before the new lines as the turn before sent it", async () => {
  const hp = () => world.enemies().map((enemy) => enemy.currentHp).join(",");
  const swing = (target) => call("pc_attack", { characterId: kara.id, targetEnemyId: target.id, weapon: "Longsword" });
  world.dice(new Array(40).fill(11));
  turns.push(await send("I attack Goblin 1 with my Longsword.", kara, [reply({ calls: [swing(first)] }), reply({ text: "Kara's longsword bites into the goblin's shoulder." })]));
  assert.notEqual(hp(), "30,30", "the blow landed");
  assert.ok(endOwnTurn(world.campaignId, userId), "Kara's player ends her turn");
  world.dice(new Array(40).fill(11));
  turns.push(await send("I dodge behind my shield.", iris, [reply({ text: "Iris sets her feet behind the shield rim." })]));
  assert.ok(endOwnTurn(world.campaignId, world.sheet(iris.id).userId), "Iris's player ends hers");
  const unhurt = world.sheet(kara.id).currentHp;
  world.dice(new Array(40).fill(18));
  turns.push(await send("Brace, they are coming!", iris, [reply({ calls: world.enemies().map((goblin) => call("enemy_attack", { enemyId: goblin.id, targetCharacterId: kara.id })) }), reply({ text: "The goblins crowd in on Kara with their blades." })]));
  assert.ok(world.sheet(kara.id).currentHp < unhurt, "the goblins' blows landed");
  world.dice(new Array(40).fill(11));
  turns.push(await send("I attack Goblin 2 with my Longsword.", kara, [reply({ calls: [swing(second)] }), reply({ text: "The second goblin reels back from the blow." })]));
  assert.ok(world.encounter().round >= 2, "the next round began");
  assert.ok(turns.at(-1).some((message) => /Active combat, round 2/.test(textOf(message))), "and the narrator was told");

  let before = 0;
  let after = 0;
  for (let i = 1; i < turns.length; i += 1) {
    const [last, next] = [turns[i - 1], turns[i]];
    const round = at(last, THIS_ROUND_HEADING);
    assert.ok(round > 0, "the round is a message of its own");
    assert.equal(firstChange(last, next), round, "something before the last turn's new lines changed");
    assert.notEqual(textOf(next[at(next, THIS_ROUND_HEADING)]), textOf(last[round]), "the fight stood still: the fixture proves nothing");
    const reread = (a, b) => tokens(b.slice(firstChange(a, b)));
    const was = reread(asBefore(last), asBefore(next));
    const is = reread(last, next);
    before += was;
    after += is;
    console.log(`  fight turn ${i + 1}: read again ${was} tokens before, ${is} after (of ${tokens(next)}; the round ${tokens([next[at(next, THIS_ROUND_HEADING)]])})`);
    assert.ok(is < was / 3, "what is read again is a small part of what it was");
  }
  console.log(`  together: ${before} before, ${after} after`);
});

await test("the table's line is the last thing the model reads, right after the round", () => {
  for (const messages of turns) {
    const round = at(messages, THIS_ROUND_HEADING);
    assert.equal(messages[round - 1].role, "assistant", "the round follows the last narration");
    assert.ok(textOf(messages[round]).endsWith(FIGHT_STATE_CUE));
    assert.ok(messages.slice(round + 1).every((message) => message.role === "user"));
    assert.match(textOf(messages.at(-1)), /^\[(Kara|Iris) \| attempt\]/);
    assert.ok(at(messages, THIS_FIGHT_HEADING) < at(messages, THIS_TURN_HEADING) && at(messages, THIS_MOMENT_HEADING) < round);
  }
});
model.close();

// ---- the prompt on its own ----

const line = (seq, authorType, content) => ({ id: `m${seq}`, seq, authorType, characterId: authorType === "player" ? kara.id : null, content, intent: null });
const history = [line(1, "player", "I draw."), line(2, "dm", "The goblins hiss."), line(3, "player", "I strike Goblin 1.")];
const encounter = {
  round: 2, orderReady: true, order: [{ name: "Kara", current: true }, { name: "Goblin 1", current: false }], awaitingInitiative: [], turnBudget: "has an action left", movementLeft: "20 ft", awaitingPlayer: null,
  enemies: [{ enemyId: "e1", name: "Goblin 1", status: "alive", hp: "5/7", ac: 15, attacks: [], traits: [], conditions: [] }], map: "Battle map: Kara at (5,5).",
};
const npc = (name) => ({ name, location: "", attitude: "indifferent", trait: "", agency: "", aliases: [], witnessNote: "", statBlock: "", identity: "", state: "", inView: false });
const state = (extra = {}) => ({
  campaign: getCampaignById(world.campaignId), members: listMembers(world.campaignId), sheets: listSheets(world.campaignId), encounter,
  recentRolls: [], storySummary: "They came by the coast road.", contextLimitTokens: 131_072, npcs: PEOPLE.map(npc), stateAfterRules: true, momentApart: true, ...extra,
});
// Each figure on its own, since the round takes some off a shared line.
const parts = (messages) => messages.flatMap((message) => textOf(message).split(/\n| \| /)).map((text) => text.trim()).filter(Boolean).sort();

await test("nothing the model read is lost, and nothing that changes is said twice", () => {
  const sheets = listSheets(world.campaignId).map((sheet) => ({ ...sheet, currentHp: 4, tempHp: 2, conditions: ["prone"], ...(sheet.id === iris.id ? { concentratingOn: "Bless" } : {}) }));
  const full = { sheets, npcMomentText: "Hedda screams.", recentPlayerLine: "I call to Lucan.", loreBlock: "WORLD LORE: the bell.", pendingPlayerWhispers: [{ from: "Avery", content: "I pocket the key." }], foesAbout: "Still about: a wolf.", directorNotes: ["The fog thickens."] };
  const old = parts(buildDmMessages(state({ ...full, momentApart: false }), history));
  const now = parts(buildDmMessages(state(full), history));
  const left = [...now];
  const lost = old.filter((part) => {
    const found = left.indexOf(part);
    if (found >= 0) left.splice(found, 1);
    return found < 0;
  });
  // The heading of the sheets says where their numbers are.
  assert.deepEqual(lost, ["Party:"]);
  const added = left.filter((part) => !part.startsWith("===") && !part.startsWith("Party") && part !== FIGHT_STATE_CUE && !/^- (Kara|Iris) characterId=/.test(part) && !part.startsWith("GM story arc, where it stands") && !part.startsWith("More planned events"));
  assert.deepEqual(added, []);
  const built = buildDmMessages(state(full), history);
  const stands = built.slice(0, at(built, THIS_ROUND_HEADING)).map(textOf).join("\n");
  for (const part of ["HP 4/", "Conditions:", "Concentrating on", "Spell slots: L", "Purse:", "WORLD LORE", "I pocket the key.", "The fog thickens."]) {
    assert.ok(!stands.includes(part), `"${part}" stands before the transcript`);
    assert.ok(textOf(built[at(built, THIS_ROUND_HEADING)]).includes(part), `the round lacks "${part}"`);
  }
});

await test("who and what the newest lines bring up goes with the round", () => {
  const crowd = Array.from({ length: 25 }, (_, i) => npc(`Villager${i + 1}`));
  const quiet = buildDmMessages(state({ npcs: crowd }), history);
  const named = buildDmMessages(state({ npcs: crowd, npcMomentText: "Villager24 waves.", recentPlayerLine: "I ask Lucan at the quay." }), history);
  assert.equal(firstChange(quiet, named), at(quiet, THIS_ROUND_HEADING));
  assert.ok(textOf(named[at(named, THIS_ROUND_HEADING)]).includes("- Villager24:"));
  assert.ok(textOf(named[at(named, THIS_ROUND_HEADING)]).includes("[ev8]"), "a planned event the line touches is told");
});

await test("with no new line from the table, the round ends on the instruction to take the turn", () => {
  const messages = buildDmMessages(state(), history.slice(0, 2));
  assert.ok(textOf(messages.at(-1)).startsWith(THIS_ROUND_HEADING) && textOf(messages.at(-1)).endsWith(MOMENT_INSTRUCTION));
});

await test("the trace says where the transcript ends, so no call drops the round or the new line", () => {
  const kept = state();
  const messages = buildDmMessages(kept, history);
  const { historyStart, historyEnd, answersEnd, promptMessages } = kept.contextTrace.shape;
  assert.deepEqual(messages.slice(historyStart, historyEnd).map(textOf), ["[Kara | attempt] I draw.", "The goblins hiss."]);
  assert.ok(textOf(messages[historyEnd]).startsWith(THIS_ROUND_HEADING));
  assert.equal(textOf(messages[answersEnd - 1]), "[Kara | attempt] I strike Goblin 1.");
  assert.equal(promptMessages, messages.length);
  const turn = { id: "t", actor: "ai", status: "done", callIndex: 1, conversation: messages, narrationParts: [], rollIds: [], contextTrace: kept.contextTrace, createdAt: "", updatedAt: "" };
  assert.deepEqual(traceTurn(turn, new Map()).answered, ["[Kara | attempt] I strike Goblin 1."], "the turn's trace names the line it answered, not the round");
});

await test("a transcript over its allowance begins on the same line for many turns, and never drops more than it did", () => {
  const entries = Array.from({ length: 200 }, (_, i) => ({ id: `e${i}`, text: "x".repeat(400), gm: i % 2 === 1 }));
  const starts = new Set();
  for (let count = 120; count < 160; count += 1) {
    const plain = fitHistory(entries.slice(0, count), 8_192);
    const steady = fitHistory(entries.slice(0, count), 8_192, { roomTokens: 20_000 });
    assert.ok(steady.dropped <= plain.dropped && steady.tokens <= 8_192 + HISTORY_CUT_STEP_TOKENS);
    starts.add(steady.dropped);
  }
  assert.ok(starts.size <= 2, `the start moved ${starts.size} times in 40 lines`);
  const tight = fitHistory(entries.slice(0, 140), 8_192, { roomTokens: 8_192 });
  assert.ok(tight.tokens <= 8_192, "no room to spare: a little more goes instead");
  assert.ok(tight.tokens > 8_192 - HISTORY_CUT_STEP_TOKENS - 200, "and no more than a step");
  assert.deepEqual(fitHistory(entries.slice(0, 5), 8_192, { roomTokens: 20_000 }), fitHistory(entries.slice(0, 5), 8_192));
});

await test("for every other narrator nothing moves, and out of a fight a narrator that is read ahead has a few lines where the round stands", () => {
  for (const extra of [{ momentApart: false }, { momentApart: false, stateAfterRules: false }, { momentAfterHistory: true }]) {
    const messages = buildDmMessages(state(extra), history);
    assert.equal(at(messages, THIS_ROUND_HEADING), -1);
    assert.equal(at(messages, RIGHT_NOW_HEADING), -1);
    assert.ok(!messages.some((message) => textOf(message).includes(FIGHT_STATE_CUE)));
  }
  // Out of a fight, a custom address whose server did not show that it keeps
  // a slot reads the moment whole before the transcript, as it always did.
  const other = buildDmMessages(state({ encounter: null }), history);
  assert.equal(at(other, RIGHT_NOW_HEADING), -1, "a narrator that is not read ahead was given the new order");
  assert.equal(at(other, THIS_MOMENT_HEADING), other.length - history.length - 1);
  assert.ok(textOf(other[at(other, THIS_MOMENT_HEADING)]).includes("Date and time: "), "the date left the moment of a narrator that is not read ahead");
  // One that is read ahead (prompt.ts nowLast): the moment before the
  // transcript, and after it the date and what the newest lines bring up.
  const quiet = buildDmMessages(state({ encounter: null, readAhead: true }), history);
  assert.equal(at(quiet, THIS_ROUND_HEADING), -1);
  const moment = at(quiet, THIS_MOMENT_HEADING);
  assert.ok(textOf(quiet[moment]).includes("Party, as they stand now:"), "the heroes' numbers ride in the moment");
  assert.equal(moment, quiet.length - history.length - 2, "the moment keeps its place before the transcript");
  const now = at(quiet, RIGHT_NOW_HEADING);
  const answered = history.length - 1 - history.findLastIndex((entry) => entry.authorType === "dm");
  assert.equal(now, quiet.length - answered - 1, "the lines of right now stand right before the lines the turn answers");
  assert.match(textOf(quiet[now]), /^=== RIGHT NOW ===\n\nDate and time: /);
  assert.ok(textOf(quiet[now]).endsWith(FIGHT_STATE_CUE));
  assert.ok(!textOf(quiet[now]).includes("Party, as they stand now:"), "the heroes' numbers follow the transcript");
});

await test("for a narrator that is read ahead the cut is taken on the lines up to the GM's last reply, whatever follows them", () => {
  const entry = (index, gm, size) => ({ id: `e${index}`, seq: index, text: "x".repeat(size * 4), gm });
  // Twelve thousand tokens stood when the GM last spoke: at the edge of what
  // is kept. A long new line would have tipped the cut a step further.
  const stood = Array.from({ length: 24 }, (_, index) => entry(index, index % 2 === 1, 500));
  const asked = [...stood, entry(24, false, 900)];
  const room = { cutTokens: 40_000, fitTokens: 40_000, settled: stood.length };
  const before = fitHistoryAhead(stood, 8_192, room);
  const after = fitHistoryAhead(asked, 8_192, room);
  assert.equal(before.dropped, after.dropped, "the new line moved the cut");
  assert.deepEqual(after.kept.slice(0, before.kept.length), before.kept, "the turn's transcript does not begin as the one sent ahead");
  assert.equal(after.kept.at(-1), asked.at(-1), "the new line was dropped");
  assert.ok(fitHistory(asked, 8_192, { roomTokens: 40_000 }).dropped > after.dropped, "counted whole, the same lines cut no further: the fixture proves nothing");
  // What really follows the transcript does not move the cut while it fits:
  // the turn's room is smaller than the one sent ahead by all that the turn
  // says, and the two begin on the same line.
  const tight = { cutTokens: 9_000, settled: stood.length };
  const sent = fitHistoryAhead(stood, 8_192, { ...tight, fitTokens: 11_000 });
  const opened = fitHistoryAhead(asked, 8_192, { ...tight, fitTokens: 9_900 });
  assert.ok(sent.dropped > 0, "nothing was cut: the fixture proves nothing");
  assert.equal(opened.dropped, sent.dropped, "what follows the transcript moved the cut");
  // Only a prompt that would not fit gives a step more, and never a line the
  // turn answers.
  const over = fitHistoryAhead(asked, 8_192, { ...tight, fitTokens: 7_000 });
  assert.ok(over.dropped > sent.dropped && over.tokens <= 7_000, `the lines kept are ${over.tokens} tokens of the 7,000 there are`);
  assert.equal(over.kept.at(-1), asked.at(-1));
});

console.log(`PASS: ${passed} checks: a fight turn reads the round and the new lines, not the evening.`);
