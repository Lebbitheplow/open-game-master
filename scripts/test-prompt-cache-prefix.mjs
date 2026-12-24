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
// 1. two real turns at a stocked table send the first of them byte for byte
//    the same, and the figures of what is read again before and after;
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
//    second, under the hero's name and characterId.
//
// Usage: node scripts/test-prompt-cache-prefix.mjs
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { THIS_TURN_HEADING, THIS_MOMENT_HEADING } = await import("../src/lib/prompt-boundary.ts");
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
// The layout as it was: the state's two messages as the one.
const asOne = (messages) => {
  const at = messages.findIndex((message) => String(message.content).startsWith(THIS_MOMENT_HEADING));
  return messages.flatMap((message, index) => (index === at ? [] : index === at - 1 ? [{ ...message, content: `${message.content}\n\n${messages[at].content}` }] : [message]));
};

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

  const at = first.findIndex((message) => String(message.content).startsWith(THIS_TURN_HEADING));
  assert.ok(at > 0, "the standing state is a message of its own");
  assert.ok(first[at + 1].content.startsWith(THIS_MOMENT_HEADING), "the moment is the next");
  assert.equal(first[at + 2].role, "user", "and the transcript follows both");
  assert.equal(second[at].content, first[at].content, "a line of chat changed the standing state");
  assert.notEqual(second[at + 1].content, first[at + 1].content, "the lines brought up nothing else: the fixture proves nothing");
  assert.equal(firstChange(first, second), at + 1);
  const before = tokens(asOne(second).slice(firstChange(asOne(first), asOne(second))));
  const after = tokens(second.slice(firstChange(first, second)));
  assert.ok(Math.abs(before - after - tokens([second[at]])) <= 1, "what is saved is the standing state");
  console.log(`  read again after one line of chat (chars/3.6): ${before} tokens before, ${after} after (standing state ${tokens([second[at]])}, moment ${tokens([second[at + 1]])}, transcript ${tokens(second.slice(at + 2))})`);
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
    assert.equal(firstChange(last, next), at(next) + 1, `${what} changed the rules`);
    for (const part of shown) {
      assert.ok(next[at(next) + 1].content.includes(part), `the moment lacks "${part}"`);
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
    .filter((text) => text !== ARC_TURNING_HEADING && text !== NOW_HEADING && !/^- [^(]+ characterId=\S+$/.test(text))
    .map((text) => (text.startsWith("Party (their hit points") ? "Party:" : text))
    .sort();
const standingOf = (messages) => messages.find((message) => message.content.startsWith(THIS_TURN_HEADING)).content;
const momentOf = (messages) => messages.find((message) => message.content.startsWith(THIS_MOMENT_HEADING)).content;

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
    const { historyStart, historyEnd, promptMessages } = moved.contextTrace.shape;
    assert.deepEqual(two.slice(historyStart, historyEnd), one.slice(historyStart - 1, historyEnd - 1), "the transcript is where the trace says");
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

console.log(`PASS: ${passed} checks: a local narrator reads the standing state once, not every turn.`);
