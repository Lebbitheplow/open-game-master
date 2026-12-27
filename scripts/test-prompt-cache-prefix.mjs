// What a local narrator reads again on a turn that only added a line of chat.
//
// llama-server keeps a hybrid model's cache only where a message starts. The
// game state was one message, and a line of chat changed it nearly every turn
// (other lore, other planned events, the NPC just named listed first), so the
// whole state was read again with the transcript behind it. It now goes to a
// local narrator as two messages (src/lib/dm/prompt.ts momentApart): what only
// an event changes, then the rest. Held here:
// The first message must also outlast ordinary play: a move, another sound, a
// ticked step or a change of heart each had 4,500 to 6,000 tokens read again
// (7 to 9 seconds at a live table), so those sections ride in the second.
//
// The second message, the moment, is told after the transcript and before the
// lines the turn answers (prompt.ts stateBeforeAnswers), so the transcript is
// not read again either: from one turn to the next the prompt is the same up
// to where the moment stood.
//
// 1. two real turns at a stocked table send everything before the moment byte
//    for byte the same, and the figures of what is read again before and after;
// 2. so do two states that differ in every way talk alone can change one;
// 3. the split loses, adds and repeats no line of what the model reads;
// 4. a round of a fight changes neither message (what it does change follows
//    the transcript: scripts/test-fight-turn-prefix.mjs);
// 5. every other narrator is sent the one message it was;
// 6. turns that move the party, change the sound, tick a waypoint, finish a
//    beat, turn an NPC's attitude or meet someone leave the first message
//    byte for byte the same;
// 7. so do turns that hurt a hero, spend a slot or a coin, hand over an item,
//    record an event or kill someone: the sheets' changing lines ride in the
//    second, under the hero's name and characterId;
// 8. so do a fact learned, the world's off-screen tick, a fight begun or
//    ended and a chapter sealed before its summary is written: before 51 of
//    178 turns of a recorded campaign one of those changed the first message.
//
// Usage: node scripts/test-prompt-cache-prefix.mjs
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { FIGHT_STATE_CUE, THIS_TURN_HEADING, THIS_MOMENT_HEADING } = await import("../src/lib/prompt-boundary.ts");
const { buildDmMessages, PLAYER_WHISPER_RULES } = await import("../src/lib/dm/prompt.ts");
const { ARC_TURNING_HEADING, completeBeat, normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { getCampaignById, listMembers, setCampaignScene, setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { listSheets, patchSheet } = await import("../src/lib/db/sheets.ts");
const { setAmbience } = await import("../src/lib/db/ambience.ts");
const { upsertNpc } = await import("../src/lib/db/npcs.ts");
const { insertFact } = await import("../src/lib/db/facts.ts");
const { insertNote } = await import("../src/lib/db/notes.ts");
const { insertLoreEntry } = await import("../src/lib/db/lore.ts");
const { insertQuest } = await import("../src/lib/db/quests.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const world = await openWorld();
const hero = world.addHero({ name: "Kara", class: "fighter", level: 3 });
world.addHero({
  name: "Iris",
  class: "cleric",
  level: 3,
  spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } }, known: [], prepared: ["Cure Wounds", "Bless"], cantrips: ["Sacred Flame"] },
});

// ---- a table some chapters in ----

const PEOPLE = ["Marla", "Osric", "Tamsin", "Bertram", "Ysolde", "Corvin", "Hedda", "Lucan", "Petra", "Aldous", "Wenna", "Garrick"];
setStoryArc(world.campaignId, normalizeStoryArc({
  version: 3,
  premise: "A drowned coast, and the thing the millers feed under the wheel.",
  stakes: "The tide takes a village each new moon.",
  antagonist: "The Reeve of the Low Water",
  beats: Array.from({ length: 12 }, (_, i) => ({ text: `The party learns the ${i + 1}th part of what the bell was cast for`, status: i < 3 ? "done" : i === 3 ? "active" : "pending", act: 1, ...(i === 3 ? { waypoints: [{ kind: "place", text: "Reach the chapel", done: false }, { kind: "npc", text: "Speak with Garrick", done: false }] } : {}) })),
  acts: 1,
  finale: "The wheel is stopped.",
  saga: null,
  cast: PEOPLE.slice(0, 6).map((name, i) => ({ id: `c${i}`, name, role: "villager", agenda: "keeps what they saw to themselves", status: "active", notes: "" })),
  // More than fit, so the newest line picks among them.
  events: PEOPLE.map((name, i) => ({ id: `ev${i + 1}`, kind: "setpiece", name: `${name}'s errand`, detail: `${name} asks for help with a matter at the ${["ford", "mill", "chapel", "quay"][i % 4]}, and what follows is not what was promised to anyone who went before.`, trigger: `The party speaks with ${name}.`, actHint: null, status: "pending" })),
  subArcs: [],
  worldArcs: [],
  updatedAt: "2026-10-13T00:00:00.000Z",
}));
PEOPLE.forEach((name, i) => upsertNpc({ campaignId: world.campaignId, name, trait: `speaks low and never of the wheel (${i})`, location: i < 3 ? "The Eel Pot" : "The mill" }));
PEOPLE.forEach((name, i) => insertFact({ campaignId: world.campaignId, category: "npc", subject: name, fact: `${name} lost a brother to the tide in the year of the ${i + 1}th bell and has not gone near the water since.`, source: "manual" }));
for (let i = 0; i < 6; i += 1) {
  insertNote({ campaignId: world.campaignId, characterId: null, authorUserId: hero.userId, visibility: "public", status: "active", title: `Clue ${i + 1}`, body: `The mark on door ${i + 1} is a wheel with a spoke missing. `.repeat(4).trim(), seq: i + 1 });
}
for (const [title, body] of [["The Drowned Bell", "The bell was cast from a drowned saint's chains."], ["The Ford", "The ford is safe only while the mill wheel turns."], ["The Chapel", "The chapel has no door on its seaward side."]]) {
  insertLoreEntry({ campaignId: world.campaignId, category: "history", title, body, tags: [], visibility: "party" });
}
insertQuest({ campaignId: world.campaignId, title: "Find the missing ferryman" });
for (let i = 1; i <= 5; i += 1) insertQuest({ campaignId: world.campaignId, title: `Errand ${i}`, status: "done" });

// ---- measuring ----

// The report's figure for this model's tokenizer, not the packer's estimate.
const tokens = (messages) => Math.round(messages.reduce((sum, message) => sum + String(message.content).length, 0) / 3.6);
const firstChange = (a, b) => {
  let at = 0;
  while (at < Math.min(a.length, b.length) && a[at].role === b[at].role && a[at].content === b[at].content) at += 1;
  return at;
};
const momentAt = (messages) => messages.findIndex((message) => String(message.content).startsWith(THIS_MOMENT_HEADING));
const standingAt = (messages) => messages.findIndex((message) => String(message.content).startsWith(THIS_TURN_HEADING));
// The layout as it was: the state's two messages as the one, before the
// transcript.
const asOne = (messages) => {
  const at = momentAt(messages);
  const table = standingAt(messages);
  return messages.flatMap((message, index) => (index === at ? [] : index === table ? [{ ...message, content: `${message.content}\n\n${messages[at].content}` }] : [message]));
};
// And as PR 1575 left it: two messages, both before the transcript.
const momentFirst = (messages) => {
  const at = momentAt(messages);
  const table = standingAt(messages);
  return messages.flatMap((message, index) => (index === at ? [] : index === table ? [message, messages[at]] : [message]));
};

const standingOf = (messages) => messages.find((message) => message.content.startsWith(THIS_TURN_HEADING)).content;
const momentOf = (messages) => messages.find((message) => message.content.startsWith(THIS_MOMENT_HEADING)).content;

await test("two real turns a line of chat apart send the standing state byte for byte the same", async () => {
  const model = await fakeModel();
  await model.pointAt(world);
  const send = async (line, answer) => {
    model.script([reply({ text: answer })]);
    await model.turn(world, line, hero.id, hero.userId);
    await settleQueue(world.campaignId);
    return model.requests[0].messages;
  };
  await send("Good evening to you all.", "The common room of the Eel Pot goes on with its evening.");
  const first = await send("I sit down beside Osric and ask about the ford.", "Osric turns his cup and says the ford is no place to be after dark.");
  const second = await send("And what does Garrick at the chapel say about the bell?", "Osric only shrugs and looks to the window.");
  model.close();

  const at = standingAt(first);
  assert.ok(at > 0, "the standing state is a message of its own");
  const moment = momentAt(first);
  assert.ok(moment > at + 1, "the transcript stands between the standing state and the moment");
  assert.equal(first.at(-1).content, "[Kara | attempt] I sit down beside Osric and ask about the ford.", "the line the turn answers is still the last thing read");
  assert.equal(moment, first.length - 2, "and the moment stands right before it");
  assert.ok(first[moment].content.endsWith(FIGHT_STATE_CUE), "the moment hands the turn to the lines after it");
  assert.equal(second[at].content, first[at].content, "a line of chat changed the standing state");
  assert.notEqual(second[momentAt(second)].content, first[moment].content, "the lines brought up nothing else: the fixture proves nothing");
  // The next turn's prompt is this one's up to the moment; the line this one
  // answered and the reply to it stand where the moment stood.
  assert.equal(firstChange(first, second), moment, "something before the moment changed");
  assert.equal(second[moment].content, first.at(-1).content);
  assert.equal(second[moment + 1].role, "assistant");
  const before = tokens(asOne(second).slice(firstChange(asOne(first), asOne(second))));
  const between = tokens(momentFirst(second).slice(firstChange(momentFirst(first), momentFirst(second))));
  const after = tokens(second.slice(firstChange(first, second)));
  assert.ok(after < between && between < before, "the new order reads no less again");
  console.log(`  read again after one line of chat (chars/3.6): ${before} tokens as one message, ${between} with the moment before the transcript, ${after} with it after (standing state ${tokens([second[at]])}, moment ${tokens([second[momentAt(second)]])}, transcript ${tokens(second.slice(at + 1)) - tokens([second[momentAt(second)]])})`);
});

await test("a real turn that pays a hero, hands over an item, records an event or loses one of them leaves the standing state as it was", async () => {
  const model = await fakeModel();
  await model.pointAt(world);
  const send = async (line, calls = []) => {
    model.script([...(calls.length ? [reply({ calls })] : []), reply({ text: `The room takes note. ${line}` })]);
    await model.turn(world, line, hero.id, hero.userId);
    await settleQueue(world.campaignId);
    return model.requests[0].messages;
  };
  const at = (messages) => messages.findIndex((message) => String(message.content).startsWith(THIS_TURN_HEADING));
  let last = await send("I lean on the bar.", [
    call("modify_gold", { characterId: hero.id, coins: "+3 gp", reason: "Found under the bar" }),
    call("grant_item", { characterId: hero.id, item: "Brass Key", tags: [], qty: 1, reason: "Handed over" }),
    call("record_event", { characterId: hero.id, kind: "story", summary: "Was given the mill's key." }),
  ]);
  for (const [what, line, shown, change] of [
    ["gold, an item and an event", "I hold the key to the light.", ["Brass Key", "Was given the mill's key."], () => patchSheet(world.sheet(hero.id).id, { deathSaves: { successes: 0, failures: 3, stable: false, dead: true }, currentHp: 0 })],
    ["the death of a hero", "Whose hand was that?", ["| DEAD"], () => {}],
  ]) {
    const next = await send(line);
    assert.equal(next[at(next)].content, last[at(last)].content, `${what} changed the standing state`);
    assert.equal(firstChange(last, next), momentAt(last), `${what} changed the prompt before the moment`);
    for (const part of shown) {
      assert.ok(next[momentAt(next)].content.includes(part), `the moment lacks "${part}"`);
    }
    console.log(`  after ${what}: read again ${tokens(next.slice(at(next)))} tokens before, ${tokens(next.slice(firstChange(last, next)))} after`);
    last = next;
    change();
  }
  model.close();
});

// ---- the prompt on its own ----

const line = (seq, authorType, content) => ({ id: `m${seq}`, seq, authorType, characterId: authorType === "player" ? hero.id : null, content, intent: null });
const history = [line(1, "player", "I sit down."), line(2, "dm", "The room is quiet."), line(3, "player", "I ask Osric about the ford.")];
const npc = (name, location = "") => ({ name, location, attitude: "indifferent", trait: "", agency: "", aliases: [], witnessNote: "", statBlock: "", identity: "", state: "", inView: false });
const state = (extra = {}) => ({
  campaign: getCampaignById(world.campaignId),
  members: listMembers(world.campaignId),
  sheets: listSheets(world.campaignId),
  encounter: null,
  recentRolls: [],
  storySummary: "They came by the coast road.",
  contextLimitTokens: 131_072,
  npcs: PEOPLE.map((name) => npc(name)),
  stateAfterRules: true,
  momentApart: true,
  ...extra,
});
// The same with the sheets' lines cut into their figures: a sheet in two parts
// takes the slots off the line that lists the spells, says each hero's name
// again over their changing lines, and says in its heading where those are.
const parts = (messages) => messages.flatMap((message) => message.content.split(/\n| \| /)).map((text) => text.trim()).filter(Boolean);
const NOW_HEADING = "Party, as they stand now:";
const figures = (messages) =>
  parts(messages)
    .filter((text) => text !== ARC_TURNING_HEADING && text !== NOW_HEADING && text !== FIGHT_STATE_CUE && !/^- [^(]+ characterId=\S+$/.test(text))
    .map((text) => (text.startsWith("Party (their hit points") ? "Party:" : text))
    .sort();

await test("nothing that comes and goes with talk is in the standing state", () => {
  const cover = { turnsLeft: 2, brief: "Keep them at the inn.", byUserId: hero.userId, startedAt: "2026-01-01" };
  const covered = (turnsLeft) => ({ ...getCampaignById(world.campaignId), dmCover: { ...cover, turnsLeft } });
  const quiet = buildDmMessages(state({ campaign: covered(2) }), history);
  const busy = buildDmMessages(state({
    campaign: covered(1),
    recentPlayerLine: "We ask Garrick at the quay about Errand 1.",
    npcMomentText: "Garrick looks up.",
    loreBlock: "WORLD LORE: the bell.",
    houseRulesBlock: "HOUSE RULES: potions are a bonus action.",
    worldBlock: "WORLD: the wheel.",
    directorNotes: ["The fog thickens."],
    pendingPlayerWhispers: [{ from: "Avery", content: "I pocket the key." }],
    groundItems: ["a dropped torch"],
    recentRolls: [{ characterId: hero.id, kind: "skill_check", detail: "perception", total: 14, dc: 12, success: true, visibility: "public", breakdown: { crit: null } }],
  }), [...history, line(4, "dm", "Garrick looks up."), line(5, "player", "Garrick, is Errand 1 done?")]);
  assert.equal(standingOf(busy), standingOf(quiet));
  const moment = momentOf(busy);
  for (const part of ["WORLD LORE", "HOUSE RULES", "DIRECTOR NOTES", "I pocket the key.", PLAYER_WHISPER_RULES, "Keep them at the inn.", ARC_TURNING_HEADING, "Errand 1: completed", "Recent rolls"]) {
    assert.ok(moment.includes(part), `the moment lacks ${part.slice(0, 40)}`);
  }
  assert.ok(!standingOf(busy).includes("Keep them at the inn."));
});

await test("with more people than the list holds, the ones the newest lines pick ride in the moment", () => {
  const crowd = Array.from({ length: 25 }, (_, i) => npc(`Villager${i + 1}`));
  const quiet = buildDmMessages(state({ npcs: crowd }), history);
  const named = buildDmMessages(state({ npcs: crowd, npcMomentText: "Villager24 waves." }), history);
  assert.equal(standingOf(named), standingOf(quiet));
  assert.ok(momentOf(named).includes("- Villager24:") && !momentOf(quiet).includes("- Villager24:"));
});

const encounter = { round: 2, orderReady: true, order: [{ name: "Goblin", current: true }], awaitingInitiative: [], turnBudget: null, movementLeft: null, awaitingPlayer: null, enemies: [], map: null };

await test("the split loses, adds and repeats no line of what the model reads", () => {
  for (const extra of [{}, { pendingPlayerWhispers: [{ from: "Avery", content: "I pocket the key." }], loreBlock: "WORLD LORE: the bell." }]) {
    const one = buildDmMessages(state({ ...extra, momentApart: false }), history);
    const two = buildDmMessages(state(extra), history);
    assert.equal(two.length, one.length + 1, "one message more");
    // The planned events say again that they are secret, away from the arc's
    // own heading, which said it for them.
    assert.deepEqual(figures(two), figures(one));
    // Each hero's changing lines stand under their name and id, once.
    for (const sheet of listSheets(world.campaignId)) {
      assert.equal(momentOf(two).split(`- ${sheet.name} characterId=${sheet.id}\n  HP `).length, 2, `${sheet.name}'s numbers are not under their name`);
      assert.ok(standingOf(two).includes(`characterId=${sheet.id} played by`), "who they are stands");
    }
    const moved = state(extra);
    buildDmMessages(moved, history);
    const { historyStart, historyEnd, answersEnd, promptMessages } = moved.contextTrace.shape;
    // The transcript the fit may drop from ends where the moment stands; the
    // lines the turn answers follow it and are never dropped.
    assert.equal(historyEnd, momentAt(two), "the moment is not where the trace says the transcript ends");
    assert.deepEqual([...two.slice(historyStart, historyEnd), ...two.slice(historyEnd + 1, answersEnd)], one.slice(historyStart), "the transcript is where the trace says");
    assert.equal(promptMessages, two.length);
  }
});

await test("turns of ordinary play leave the standing state as it was", () => {
  const arc = () => getCampaignById(world.campaignId).storyArc;
  const sound = (extra) => setAmbience(world.campaignId, { bed: null, music: null, held: [], updatedAt: "", ...extra });
  let at = { name: "The Eel Pot", layoutDescription: "A low common room.", connections: ["The mill road"], partOf: "" };
  let visited = ["The Eel Pot"];
  let people = PEOPLE.map((name) => npc(name));
  let party = { location: "The Eel Pot", activity: "resting", copper: 500 };
  let clock = { calendar: "standard", instant: 600 };
  let foesAbout = "";
  let standings = ["Kara and Marla: neutral"];
  let whispers = [];
  // The part of the moment each turn has to show the model, so a section
  // that went nowhere fails here and not only at a live table.
  const turns = [
    ["the party moves on", () => {
      at = { name: "The Mill", layoutDescription: "A wheel over black water.", connections: ["The Eel Pot", "The ford"], partOf: "", regionLines: ["Kingdom here: Vell. Nearest others: Orrin (east, at the border)."], placeLines: ["The ford is flooded."] };
      visited = [...visited, "The Mill"];
      party = { ...party, location: "The Mill", activity: "searching" };
    }, ["Current location: The Mill", "Exits/known routes: The Eel Pot, The ford", "Previously visited: The Eel Pot", "Where they are: The Mill", "Kingdom here: Vell.", "- The ford is flooded."]],
    ["the scene is set anew", () => setCampaignScene(world.campaignId, "Rain on the mill wheel."), ["Current scene: Rain on the mill wheel."]],
    ["the sound changes", () => sound({ bed: "rain" }), ["Sound now playing: "]],
    ["a waypoint is ticked", () => {
      const next = structuredClone(arc());
      next.beats[3].waypoints[0].done = true;
      setStoryArc(world.campaignId, next);
    }, ["1. [x] Reach the chapel"]],
    ["a beat is done, told as the table played it, and an NPC warms to them", () => {
      const next = completeBeat(arc(), 4).arc;
      next.beats[3].detail = "Kara broke the lock herself";
      setStoryArc(world.campaignId, next);
      people = people.map((entry) => (entry.name === "Marla" ? { ...entry, attitude: "friendly" } : entry));
      standings = ["Kara and Marla: cordial"];
    }, ["4. [done]", "5. [NOW]", "table: Kara broke the lock herself", "- Marla: friendly", "Kara and Marla: cordial"]],
    ["someone new is met", () => { people = [...people, npc("Sister Anwen", "The Mill")]; }, ["- Sister Anwen: indifferent"]],
    ["a planned event is played, a note is slipped to a player", () => {
      const next = structuredClone(arc());
      next.events[0].status = "fired";
      setStoryArc(world.campaignId, next);
      whispers = [{ to: "Avery", content: "The key is warm." }];
    }, ["Planned events", "- to Avery: The key is warm."]],
    ["time passes, the purse lightens, a foe got away", () => {
      clock = { ...clock, instant: 1_300 };
      party = { ...party, copper: 120 };
      foesAbout = "Still about: a wounded wolf.";
    }, ["Date and time: ", "Common purse: ", "Still about: a wounded wolf."]],
    ["an errand's step is ticked", () => insertQuest({ campaignId: world.campaignId, title: "The miller's ledger", objectives: [{ id: "o1", text: "Find the ledger", done: true }] }), ["- The miller's ledger ([x] Find the ledger)"]],
  ];
  const build = (extra = {}) => {
    const campaign = getCampaignById(world.campaignId);
    return buildDmMessages(state({
      campaign: { ...campaign, party: { ...campaign.party, ...party }, clock, gameSettings: { ...campaign.gameSettings, ambienceEnabled: true } },
      currentLocation: at,
      visitedLocationNames: visited,
      npcs: people,
      relationships: standings,
      recentWhispers: whispers,
      foesAbout,
      enemySuggestions: [{ slug: "wolf", name: "Marsh wolf", cr: 0.25 }],
      ...extra,
    }), history);
  };
  sound({});
  let last = build();
  let spent = 0;
  let kept = 0;
  for (const [what, play, shown] of turns) {
    play();
    const next = build();
    assert.equal(standingOf(next), standingOf(last), `the standing state changed when ${what}`);
    assert.notEqual(momentOf(next), momentOf(last), `nothing changed when ${what}: the turn proves nothing`);
    for (const part of shown) {
      assert.ok(momentOf(next).includes(part), `the moment lacks "${part}" when ${what}`);
    }
    assert.deepEqual(figures(next), figures(build({ momentApart: false })), `a line was lost or said twice when ${what}`);
    // A change in the first message had both and the transcript read again,
    // as the one message does.
    const before = tokens(asOne(next).slice(firstChange(asOne(last), asOne(next))));
    const after = tokens(next.slice(firstChange(last, next)));
    spent += before;
    kept += after;
    console.log(`  ${what}: read again ${before} tokens before, ${after} after`);
    last = next;
  }
  console.log(`  ${turns.length} turns together: ${spent} before, ${kept} after (standing state ${tokens([{ content: standingOf(last) }])}, moment ${tokens([{ content: momentOf(last) }])})`);
});

await test("what play does to the sheets leaves the standing state as it was", () => {
  let sheets = listSheets(world.campaignId);
  let events = new Map();
  let between = new Map();
  let elsewhere = new Map();
  const on = (name, change) => {
    sheets = sheets.map((sheet) => (sheet.name === name ? { ...sheet, ...change(sheet) } : sheet));
  };
  const turns = [
    ["a trap hurts Kara", () => on("Kara", () => ({ currentHp: 3, tempHp: 2, conditions: ["poisoned"] })), ["HP 3/", "Conditions: poisoned"]],
    ["Iris spends a slot and holds Bless", () => on("Iris", (sheet) => ({ concentratingOn: "Bless", spellcasting: { ...sheet.spellcasting, slots: { ...sheet.spellcasting.slots, 1: { max: 4, used: 1 } } } })), ["Spell slots: L1 3/4 L2 2/2 | Concentrating on: Bless"]],
    ["Kara finds a lantern", () => on("Kara", (sheet) => ({ equipment: [...sheet.equipment, { name: "Hooded Lantern", qty: 1 }] })), ["Hooded Lantern"]],
    ["Kara is paid", () => on("Kara", () => ({ gold: 77 })), ["Purse: 77 gp"]],
    ["an event is recorded", () => { events = new Map([[sheets[0].id, ["Broke the mill's lock."]]]); }, ["Recent developments: Broke the mill's lock."]],
    ["Iris falls ill", () => { between = new Map([[sheets[1].id, ["Sewer Plague, day 1"]]]); }, ["Sewer Plague, day 1"]],
    ["Iris goes off on her own", () => { elsewhere = new Map([[sheets[1].id, "The quay"]]); }, ["NOT IN THIS SCENE: elsewhere, at The quay."]],
    ["Kara dies", () => {
      on("Kara", () => ({ currentHp: 0, conditions: ["unconscious"], deathSaves: { successes: 0, failures: 3, stable: false, dead: true } }));
      events = new Map([[sheets[0].id, ["Broke the mill's lock.", "Died at the wheel."]]]);
    }, ["| DEAD", "Broke the mill's lock. | Died at the wheel."]],
  ];
  const build = (extra = {}) => buildDmMessages(state({ sheets, recentEventsByCharacter: events, betweenBySheet: between, elsewhere, ...extra }), history);
  let last = build();
  let spent = 0;
  let after = 0;
  // The layout as it was: a sheet that changed changed the standing state,
  // and all behind the rules was read again.
  const behindRules = (messages) => tokens(messages.slice(messages.findIndex((message) => message.content.startsWith(THIS_TURN_HEADING))));
  for (const [what, play, shown] of turns) {
    play();
    const next = build();
    assert.equal(standingOf(next), standingOf(last), `the standing state changed when ${what}`);
    for (const part of shown) {
      assert.ok(momentOf(next).includes(part), `the moment lacks "${part}" when ${what}`);
    }
    assert.deepEqual(figures(next), figures(build({ momentApart: false })), `a line was lost or said twice when ${what}`);
    const now = tokens(next.slice(firstChange(last, next)));
    spent += behindRules(next);
    after += now;
    console.log(`  ${what}: read again ${behindRules(next)} tokens before, ${now} after`);
    last = next;
  }
  console.log(`  ${turns.length} turns together: ${spent} before, ${after} after`);
});

await test("from one turn to the next the prompt is the same up to the moment", () => {
  const arc = () => getCampaignById(world.campaignId).storyArc;
  const build = (lines, extra = {}) => buildDmMessages(state({ currentLocation: { name: "The Eel Pot", layoutDescription: "A low common room.", connections: [], partOf: "" }, ...extra }), lines);
  let lines = history;
  let last = build(lines);
  const turns = [
    ["a waypoint is ticked and an hour passes", () => {
      const next = structuredClone(arc());
      const beat = next.beats.find((entry) => entry.status === "active") ?? next.beats.at(-1);
      beat.waypoints = [{ kind: "place", text: "Cross the ford", done: true }, { kind: "npc", text: "Wake the miller", done: false }];
      setStoryArc(world.campaignId, next);
      return { campaign: { ...getCampaignById(world.campaignId), clock: { calendar: "standard", instant: 4_000 } } };
    }],
    ["the party moves on", () => ({ currentLocation: { name: "The Ford", layoutDescription: "Black water over stones.", connections: ["The Eel Pot"], partOf: "" } })],
    ["a slot is spent and a hero is hurt", () => ({ sheets: listSheets(world.campaignId).map((sheet) => ({ ...sheet, currentHp: 2 })) })],
  ];
  let extra = {};
  for (const [what, play] of turns) {
    extra = { ...extra, ...play() };
    lines = [...lines, line(lines.length + 1, "dm", `The room answers (${what}).`), line(lines.length + 2, "player", `And then (${what})?`)];
    const next = build(lines, extra);
    const moment = momentAt(last);
    assert.equal(firstChange(last, next), moment, `the prompt changed before the moment when ${what}`);
    assert.notEqual(next[momentAt(next)].content, last[moment].content, `nothing changed when ${what}: the turn proves nothing`);
    // What the turn before answered is transcript now, in the moment's place.
    assert.deepEqual(next.slice(moment, moment + 2).map((message) => message.role), ["user", "assistant"]);
    assert.equal(momentAt(next), next.length - 2, `the moment is not right before the newest line when ${what}`);
    const old = tokens(momentFirst(next).slice(firstChange(momentFirst(last), momentFirst(next))));
    console.log(`  ${what}: read again ${old} tokens with the moment before the transcript, ${tokens(next.slice(moment))} after it`);
    last = next;
  }
  // A turn with nothing to answer (the table only waits) ends on the moment.
  const waiting = build([...lines, line(lines.length + 1, "dm", "Silence.")], extra);
  assert.equal(momentAt(waiting), waiting.length - 1);
  // What a companion can cast is still said last, beside the question.
  const asked = build(lines, { ...extra, factCue: "On record about the ford: it is safe while the wheel turns." });
  assert.ok(asked.at(-1).content.startsWith("On record about the ford"), "the records a question asks after are not said last");
  assert.equal(momentAt(asked), asked.length - 3);
});

await test("a fact learned, the world's tick, a fight's start and a chapter sealed leave the standing state as it was", () => {
  const campaign = getCampaignById(world.campaignId);
  const worldArc = (now) => ({ id: "wa1", name: "The Pulling Tide", driver: "the lake", rungs: [now, "The cove runs dry."], rung: 0, stance: "unaware", cadence: 30, consequences: [], status: "active", places: [] });
  const withWorld = (now) => ({ ...campaign, gameSettings: { ...campaign.gameSettings, worldSimulation: true }, storyArc: { ...campaign.storyArc, worldArcs: [worldArc(now)] } });
  const fact = (subject, text, knownBy = "party") => ({ category: "world", subject, fact: text, pinned: false, knownBy });
  const chapters = [{ id: "c1", index: 1, title: "The Ferry", summary: "They crossed at dusk and the bell rang once.", oneLiner: "" }];
  const base = {
    campaign: withWorld("Fishermen report the lake running low overnight."),
    facts: [fact("the bell", "It was cast from a drowned saint's chains."), fact("the reeve", "He feeds the wheel.", "dm")],
    enemySuggestions: [{ slug: "wolf", name: "Marsh wolf", cr: 0.25 }],
    preparedFightsBlock: "Prepared fights: the mill at night.",
    chapters,
  };
  const quiet = buildDmMessages(state(base), history);
  for (const part of ["Established facts", "GM-only facts", "Enemy picks for this world", "The Pulling Tide", "Prepared fights"]) {
    assert.ok(momentOf(quiet).includes(part), `the moment lacks ${part}`);
    assert.ok(!standingOf(quiet).includes(part), `${part} still stands before the transcript`);
  }
  assert.deepEqual(figures(quiet), figures(buildDmMessages(state({ ...base, momentApart: false }), history)), "a line was lost or said twice");
  const turns = [
    ["a fact is learned", { facts: [...base.facts, fact("neris", "Corl outmaneuvered Neris; she resents it.")] }, "- [World state] neris"],
    ["the world moves off-screen", { campaign: withWorld("Three fishing boats fail to return.") }, "Three fishing boats fail to return."],
    ["a chapter is sealed, its summary not yet written", { chapters: [...chapters, { id: "c2", index: 2, title: "Chapter 2", summary: "", oneLiner: "" }] }, ""],
  ];
  for (const [what, extra, shown] of turns) {
    const next = buildDmMessages(state({ ...base, ...extra }), history);
    assert.equal(standingOf(next), standingOf(quiet), `the standing state changed when ${what}`);
    assert.ok(momentOf(next).includes(shown), `the moment lacks "${shown}" when ${what}`);
    assert.equal(firstChange(quiet, next), shown ? momentAt(quiet) : quiet.length, `the prompt changed before the moment when ${what}`);
  }
  // Written, the chapter is told: once, not twice.
  const written = buildDmMessages(state({ ...base, chapters: [...chapters, { id: "c2", index: 2, title: "The Low Way", summary: "They took the low way under the mill.", oneLiner: "" }] }), history);
  assert.ok(standingOf(written).includes("Chapter 2 - The Low Way"));
  // A fight begun: what is said only out of one was never in the standing state.
  const fight = buildDmMessages(state({ ...base, encounter, preparedFightsBlock: "" }), history);
  assert.equal(standingOf(fight), standingOf(quiet), "a fight's start changed the standing state");
});

await test("a round of a fight leaves the standing state and the moment as they were", () => {
  const hurt = listSheets(world.campaignId).map((sheet) => ({ ...sheet, currentHp: 1 }));
  const first = buildDmMessages(state({ encounter }), history);
  const next = buildDmMessages(state({ encounter: { ...encounter, round: 3 }, sheets: hurt }), history);
  assert.equal(standingOf(next), standingOf(first));
  assert.equal(momentOf(next), momentOf(first));
  assert.ok(!standingOf(first).includes("  HP ") && !momentOf(first).includes("  HP "), "hit points are told with the round");
  assert.ok(standingOf(buildDmMessages(state(), history)).includes("  Languages ("), "who the heroes are and what they can do stands");
});

await test("asked to follow the transcript, the moment still does", () => {
  const messages = buildDmMessages(state({ momentAfterHistory: true }), history);
  const { historyEnd } = (() => { const kept = state({ momentAfterHistory: true }); buildDmMessages(kept, history); return kept.contextTrace.shape; })();
  assert.ok(messages[historyEnd].content.startsWith(THIS_MOMENT_HEADING));
  assert.equal(messages.filter((message) => message.content.startsWith(THIS_MOMENT_HEADING)).length, 1);
});

// Last, since it plays the table on: the arc wave's own lines (2026-12-26),
// which each branch added on the old
// order and none could hold to the new one by itself: the clock that moves
// by itself and the time a walk takes, a step of the plan a move ticks, a
// slot spent, what the last turn was refused (told to the next as a fact),
// and the party split with the block that names the call that ends it. Each
// changes what the model reads; none of it may stand before the moment.
await test("a walk, a step of the plan met, a spent slot, a refusal left behind and a parting leave the standing state as it was", async () => {
  const model = await fakeModel();
  await model.pointAt(world);
  const iris = listSheets(world.campaignId).find((sheet) => sheet.name === "Iris");
  const send = async (line, calls = [], who = hero) => {
    model.script([...(calls.length ? [reply({ calls })] : []), reply({ text: `The evening goes on. ${line}` })]);
    await model.turn(world, line, who.id, who.userId);
    await settleQueue(world.campaignId);
    return model.requests[0].messages;
  };
  // An earlier case left Kara dead; she is up again, and hurt enough to heal.
  patchSheet(hero.id, { deathSaves: { successes: 0, failures: 0, stable: false, dead: false }, currentHp: Math.max(1, world.sheet(hero.id).maxHp - 9), conditions: [] });
  let last = await send("I look about the room.");
  for (const [what, line, calls, who, shown] of [
    ["a walk that meets a step of the plan", "I walk up to the chapel.", [call("move_party", { name: "The chapel", layoutDescription: "A low chapel with no door on its seaward side." })], hero, /\[x\] 1\. Reach the chapel|Reach the chapel[^\n]*(?:done|met)|The chapel/],
    ["a spent slot", "I lay my hands on Kara and cast Cure Wounds.", [call("heal", { characterId: hero.id, casterId: iris.id, spell: "Cure Wounds" })], iris, /1st[^\n]*3\/4|slots[^\n]*3\/4|3\/4/],
    ["a refusal left behind", "I hand the key to the stranger.", [call("grant_item", { characterId: "nobody-at-this-table", item: "Brass Key", tags: [], qty: 1, reason: "Handed over" })], hero, /Last turn the engine refused/],
    ["a parting", "I go on alone to the quay; Iris stays in the chapel.", [call("move_party", { name: "The quay", layoutDescription: "Wet stone and a single mooring ring.", characterIds: [hero.id] })], hero, /move_party with name "[^"]+" and characterIds \["everyone"\]/],
  ]) {
    const acted = await send(line, calls, who);
    const next = await send("I wait and watch.");
    // The turn that acted read the prompt as the turn before left it.
    assert.equal(standingOf(acted), standingOf(last), `the turn before ${what} changed the standing state`);
    assert.equal(standingOf(next), standingOf(acted), `${what} changed the standing state`);
    assert.equal(firstChange(acted, next), momentAt(acted), `${what} changed the prompt before the moment`);
    assert.match(momentOf(next), shown, `the moment after ${what} does not show it`);
    assert.doesNotMatch(standingOf(next), shown, `${what} is told in the standing state`);
    console.log(`  after ${what}: read again ${tokens(next.slice(firstChange(acted, next)))} tokens (standing state ${tokens([next[standingAt(next)]])})`);
    last = next;
  }
  model.close();
});

console.log(`PASS: ${passed} checks: a local narrator reads the standing state once, not every turn.`);
