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
// Both stand before the transcript. After it, right before the lines the turn
// answers, come the few lines of right now (prompt.ts nowLast): the date and
// time, what is said once, what the newest lines add to the blocks they choose
// from. Everything before them is known when the turn before ends, so it is
// sent ahead while the table reads (src/lib/dm/turn-ahead.ts) and a turn's
// first call reads only those lines and the new ones. Held here too:
// 8. what the newest lines choose stands as the scene had it when the GM last
//    spoke, and only what they add follows the transcript;
// 9. the clock, a director's note, a private message and a conversation in
//    flight change nothing before the transcript;
// 10. after a quiet line of talk, a walk that ticks a step of the plan, a
//    spent slot, a hero hurt, a purchase, a refused call, a parting and the
//    minutes a turn takes, what a turn's end knows (turn-state.ts
//    nextTurnPrefix) is what the next turn opens on, message for message; and
//    after talk the state is byte for byte what it was;
// 11. a secret told to some, ties from both ends, languages, tactics and a
//    prepared fight's notes are all in that, and no quiet turn moves them.
//
// Usage: node scripts/test-prompt-cache-prefix.mjs
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { FIGHT_STATE_CUE, MOMENT_INSTRUCTION, RIGHT_NOW_HEADING, THIS_TURN_HEADING, THIS_MOMENT_HEADING } = await import("../src/lib/prompt-boundary.ts");
const { nextTurnPrefix } = await import("../src/lib/dm/turn-state.ts");
const { CHANGED_HEADING } = await import("../src/lib/dm/kept-state-logic.ts");
const { keepStateBuiltAhead } = await import("../src/lib/dm/kept-state.ts");
const { pickedBeyond } = await import("../src/lib/dm/block-parts-logic.ts");
const { renderHouseRulesWithTrace } = await import("../src/lib/dm/rules-logic.ts");
const { renderLoreBlock } = await import("../src/lib/dm/world-lore-logic.ts");
const { usableTokens } = await import("../src/lib/dm/context-budget.ts");
const { requestTokens } = await import("../src/lib/dm/request-fit.ts");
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
// The lines of right now, told after the transcript.
const nowAt = (messages) => messages.findIndex((message) => String(message.content).startsWith(RIGHT_NOW_HEADING));
const nowOf = (messages) => messages[nowAt(messages)].content;
// The layout as it was: the state's two messages as the one.
const asOne = (messages) => {
  const at = messages.findIndex((message) => String(message.content).startsWith(THIS_MOMENT_HEADING));
  return messages.flatMap((message, index) => (index === at ? [] : index === at - 1 ? [{ ...message, content: `${message.content}\n\n${messages[at].content}` }] : [message]));
};

await test("two real turns a line of chat apart send the standing state byte for byte the same", async () => {
  const model = await fakeModel({ slots: 2 });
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
  // The lines of right now stand after the transcript, and the line the turn
  // answers is still the last thing read.
  const now = nowAt(first);
  assert.equal(first.at(-1).content, "[Kara | attempt] I sit down beside Osric and ask about the ford.");
  assert.equal(now, first.length - 2, "the lines of right now do not stand right before the line the turn answers");
  assert.match(first[now].content, /^=== RIGHT NOW ===\n\nDate and time: /);
  assert.ok(first[now].content.endsWith(FIGHT_STATE_CUE), "the lines of right now do not hand the turn to the lines after them");
  assert.equal(second[at].content, first[at].content, "a line of chat changed the standing state");
  // The next turn's prompt is this one's up to there: the line this one
  // answered and the reply to it stand where the lines of right now stood.
  // A line of talk changed nothing that stands: the lore, the planned events
  // and the people it brought up follow the transcript.
  assert.equal(second[at + 1].content, first[at + 1].content, "a line of chat changed the moment before the transcript");
  assert.equal(firstChange(first, second), now, "something before the lines of right now changed");
  assert.notEqual(nowOf(second), nowOf(first), "the lines brought up nothing else: the fixture proves nothing");
  assert.equal(second[now].content, first.at(-1).content);
  assert.equal(second[now + 1].role, "assistant");
  const behind = tokens(second.slice(at, nowAt(second)));
  const turn = tokens(second.slice(nowAt(second)));
  assert.ok(turn < behind / 4, `the turn's own call reads ${turn} tokens beside the ${behind} that stand`);
  console.log(`  read by a turn's first call after one line of chat (chars/3.6): ${turn} tokens, with the ${behind} of the state and the transcript sent ahead (standing state ${tokens([second[at]])}, moment ${tokens([second[at + 1]])}, transcript ${tokens(second.slice(at + 2, nowAt(second)))}, right now ${tokens([second[nowAt(second)]])})`);
});

await test("a real turn that pays a hero, hands over an item, records an event or loses one of them leaves the standing state as it was", async () => {
  const model = await fakeModel({ slots: 2 });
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
  // The state stands as the turn before read it, and what changed of it is
  // told after the transcript, before the line the turn answers.
  for (const [what, line, shown, change] of [
    ["gold, an item and an event", "I hold the key to the light.", ["Brass Key", "Was given the mill's key."], () => patchSheet(world.sheet(hero.id).id, { deathSaves: { successes: 0, failures: 3, stable: false, dead: true }, currentHp: 0 })],
    ["the death of a hero", "Whose hand was that?", ["| DEAD"], () => {}],
  ]) {
    const next = await send(line);
    assert.equal(next[at(next)].content, last[at(last)].content, `${what} changed the standing state`);
    assert.equal(next[at(next) + 1].content, last[at(last) + 1].content, `${what} changed the moment before the transcript`);
    assert.equal(firstChange(last, next), nowAt(last), `${what} changed something before the lines of right now`);
    assert.ok(nowOf(next).includes(CHANGED_HEADING), `${what} is not told as a change`);
    for (const part of shown) {
      assert.ok(nowOf(next).includes(part), `the changes lack "${part}"`);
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
  // The narrator's server keeps a slot for the table (turn-warmup.ts
  // narratorKeepsTableSlot): the table whose order this suite is about.
  readAhead: true,
  ...extra,
});
// The same with the sheets' lines cut into their figures: a sheet in two parts
// takes the slots off the line that lists the spells, says each hero's name
// again over their changing lines, and says in its heading where those are.
const parts = (messages) => messages.flatMap((message) => message.content.split(/\n| \| /)).map((text) => text.trim()).filter(Boolean);
const NOW_HEADING = "Party, as they stand now:";
const figures = (messages) =>
  parts(messages)
    .filter((text) => text !== ARC_TURNING_HEADING && text !== NOW_HEADING && text !== RIGHT_NOW_HEADING && text !== FIGHT_STATE_CUE && !/^- [^(]+ characterId=\S+$/.test(text))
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
  for (const part of ["WORLD LORE", "HOUSE RULES", "WORLD: the wheel.", ARC_TURNING_HEADING, "Recent rolls", "a dropped torch"]) {
    assert.ok(moment.includes(part), `the moment lacks ${part.slice(0, 40)}`);
  }
  // What is said once, and what no turn before this one could know, follows
  // the transcript.
  const now = nowOf(busy);
  for (const part of ["Date and time: ", "DIRECTOR NOTES", "I pocket the key.", PLAYER_WHISPER_RULES, "Keep them at the inn."]) {
    assert.ok(now.includes(part), `the lines of right now lack ${part.slice(0, 40)}`);
    assert.ok(!moment.includes(part), `${part.slice(0, 40)} stands before the transcript`);
  }
  assert.ok(`${moment}\n${now}`.includes("Errand 1: completed"), "the quest the newest line names is not told");
  assert.ok(!standingOf(busy).includes("Keep them at the inn."));
});

// A block as the retrieval hands it over: its text and its parts.
const told = (rendered) => ({ text: rendered.text, parts: rendered.parts });
const blocks = (full, stood) => ({ block: full.text, standing: stood.text, picked: pickedBeyond(full, stood) });

await test("what rides whatever is said stands before the transcript, and what the table's lines pick beyond it follows under its own heading", () => {
  const chunk = (heading, text) => ({ heading, text });
  const rules = [chunk("Critical hits", "A critical hit doubles the dice, never the modifier.")];
  const picks = [chunk("Potions", "Drinking a potion is a bonus action.")];
  const house = blocks(told(renderHouseRulesWithTrace(rules, picks, 4_000)), told(renderHouseRulesWithTrace(rules, [], 4_000)));
  const empty = { houseRulesBlock: "", loreBlock: "", worldBlock: "", languagesBlock: "" };
  const built = buildDmMessages(state({ houseRulesBlock: house.block, standing: { ...empty, houseRulesBlock: house.standing }, picked: { ...empty, houseRulesBlock: house.picked } }), history);
  assert.ok(momentOf(built).includes(house.standing), "the rule that is always on does not stand");
  assert.ok(!momentOf(built).includes("Potions"), "what the lines picked stands before the transcript");
  assert.ok(nowOf(built).includes("- Potions: Drinking a potion is a bonus action."));
  assert.ok(nowOf(built).includes("HOUSE RULES (set by the party lead; they override the standard rules. The sections picked for this moment"), "what the lines picked is not told under the block's own heading");
  assert.ok(!nowOf(built).includes("Critical hits"), "an entry is said twice");
  // With nothing standing, the block itself is said.
  const alone = buildDmMessages(state({ houseRulesBlock: house.block, standing: empty, picked: empty }), history);
  assert.ok(nowOf(alone).includes(house.block) && !momentOf(alone).includes("HOUSE RULES"));
  // The lines picked nothing more: nothing of it follows.
  const same = buildDmMessages(state({ houseRulesBlock: house.standing, standing: { ...empty, houseRulesBlock: house.standing }, picked: empty }), history);
  assert.equal(momentOf(same), momentOf(built));
  assert.ok(!nowOf(same).includes("HOUSE RULES"));
  // A block of several parts: each added entry keeps the heading of its part,
  // so one that is the GM's alone is never told under another's.
  const inPlay = "From the world's WorldForge, about who and what is in play now:";
  const secret = "From the world's WorldForge (GM-only; never state them outright):";
  const stood = { sections: [{ heading: inPlay, entries: ["- The Eel Pot: a low inn."] }, { heading: secret, entries: ["- Secret: the cellar door"] }] };
  const named = { sections: [{ heading: inPlay, entries: ["- The Eel Pot: a low inn.", "- Osric: the ferryman's brother."] }, { heading: secret, entries: ["- Secret: the cellar door", "- The Mill: the wheel is fed."] }] };
  assert.equal(
    pickedBeyond({ text: "named", parts: named }, { text: "stood", parts: stood }),
    [inPlay, "- Osric: the ferryman's brother.", secret, "- The Mill: the wheel is fed."].join("\n"),
    "an added entry lost the heading of its part",
  );
  // A block whose parts are not known is said whole: nothing can be left out
  // of it safely.
  assert.equal(pickedBeyond({ text: "A\n- one\n- two" }, { text: "A\n- one" }), "A\n- one\n- two");
});

// The review's two cases (2026-12-27). Told apart line by line, a section of
// three lines kept its first and last and lost the middle, and a pinned
// secret's second line was said again, with no mark, where the lore's heading
// should have stood.
await test("an entry of more than one line follows the transcript whole or not at all, with every mark it had", () => {
  const empty = { houseRulesBlock: "", loreBlock: "", worldBlock: "", languagesBlock: "" };
  const flanking = "Two allies on opposite sides of a foe flank it.\nA flanker has +2 to hit, never advantage.\nLarge creatures need three flankers.";
  const potions = "Drinking a potion is a bonus action.\nFeeding one to another takes an action.";
  const pinnedRules = [{ heading: "Critical hits", text: "A critical hit doubles the dice.\nNever the modifier." }];
  const pickedRules = [{ heading: "Flanking", text: flanking }, { heading: "Potions", text: potions }];
  const house = blocks(told(renderHouseRulesWithTrace(pinnedRules, pickedRules, 4_000)), told(renderHouseRulesWithTrace(pinnedRules, [], 4_000)));

  const lore = (id, title, body, extra = {}) => ({ id, title, body, category: "history", tags: [], visibility: "party", pinned: false, ...extra });
  const reeve = lore("l1", "The Reeve", "The reeve keeps the tide tables.\nHe has sold three villages to the water already.", { visibility: "dm", pinned: true });
  const bell = lore("l2", "The Drowned Bell", "The bell was cast from a drowned saint's chains.\nIt rings when the wheel stops.");
  const ford = lore("l3", "The Ford", "The ford is safe only while the mill wheel turns.");
  const world = blocks(
    told(renderLoreBlock({ pinned: [reeve], picked: [{ entry: bell, reason: "named" }, { entry: ford, reason: "close" }], budget: 4_000 })),
    told(renderLoreBlock({ pinned: [reeve], picked: [], budget: 4_000 })),
  );
  const built = buildDmMessages(
    state({
      houseRulesBlock: house.block,
      loreBlock: world.block,
      standing: { ...empty, houseRulesBlock: house.standing, loreBlock: world.standing },
      picked: { ...empty, houseRulesBlock: house.picked, loreBlock: world.picked },
    }),
    history,
  );
  const now = nowOf(built);
  // Every line of each picked section, in order, under the block's heading.
  assert.ok(now.includes(`- Flanking: ${flanking}\n- Potions: ${potions}`), "a picked section of several lines was cut up");
  assert.ok(now.includes("A flanker has +2 to hit, never advantage."), "the middle line of a picked section is nowhere in the prompt");
  assert.ok(/HOUSE RULES \([^\n]*\):\n- Flanking: /.test(now), "the picked sections are not under the block's heading");
  assert.ok(!now.includes("Critical hits") && !now.includes("Never the modifier."), "a line of the pinned section is said again");
  // The pinned secret stands once, whole, with its mark; no line of it is
  // said after the transcript, and the picks open on the lore's own heading.
  const secret = "- [history] The Reeve (SECRET: the party does not know this): The reeve keeps the tide tables.\nHe has sold three villages to the water already.";
  assert.ok(momentOf(built).includes(secret), "the pinned secret does not stand whole with its mark");
  assert.ok(!now.includes("He has sold three villages to the water already."), "the secret's second line is said after the transcript, without its mark");
  assert.ok(/WORLD LORE \([^\n]*\):\n- \[history\] The Drowned Bell: The bell was cast from a drowned saint's chains\.\nIt rings when the wheel stops\.\n- \[history\] The Ford: /.test(now), `the picked lore is not whole under its heading: ${now}`);
  // Nothing of either block is lost: every line of the whole blocks is before
  // or after the transcript.
  const said = `${momentOf(built)}\n${now}`;
  for (const part of [...house.block.split("\n").slice(1), ...world.block.split("\n").slice(1)]) {
    assert.ok(said.includes(part), `"${part.slice(0, 50)}" is nowhere in the prompt`);
  }
});

// An offer settled lately is told with its age in real minutes, and a plan
// the players settled is told until it is narrated (review, 2026-12-27):
// before the transcript they parted the turn from the prompt sent ahead of it
// on every turn of a table that uses approvals.
await test("nothing that reads the clock on the wall, or that the players settled since the last reply, stands before the transcript", () => {
  const offer = (minutesAgo) => ({ summary: "5 gp to Iris", characterName: "Iris", status: "approved", outcome: "", minutesAgo });
  const sent = buildDmMessages(state({ offers: [offer(0)] }), history);
  const opened = buildDmMessages(state({ offers: [offer(3)], coordinationBlock: "THE PARTY'S PLAN: Kara holds the door." }), history);
  assert.equal(firstChange(sent, opened), nowAt(sent), "three minutes changed what stands before the transcript");
  assert.ok(nowOf(opened).includes("ACCEPTED 3 min ago") && !momentOf(opened).includes("ACCEPTED"));
  assert.ok(nowOf(opened).includes("THE PARTY'S PLAN") && !momentOf(opened).includes("THE PARTY'S PLAN"));
  // Every other narrator reads them where they stood.
  const other = buildDmMessages(state({ readAhead: false, offers: [offer(3)], coordinationBlock: "THE PARTY'S PLAN: Kara holds the door." }), history);
  assert.ok(momentOf(other).includes("ACCEPTED 3 min ago") && momentOf(other).includes("THE PARTY'S PLAN"));
});

// The review's probe (2026-12-27): with 1,200 tokens picked after the
// transcript the turn began its transcript a step later than the prompt sent
// ahead on 48 to 60 of 121 turns at a tight window.
await test("the transcript begins on the same line in the prompt sent ahead and in the turn's, whatever follows it, and the prompt fits its window", () => {
  const long = (words) => Array.from({ length: words }, (_, i) => `word${i}`).join(" ");
  const evening = [];
  for (let turn = 0; turn < 121; turn += 1) {
    evening.push(line(evening.length + 1, "player", `I ask about night ${turn}. ${long(40)}`));
    evening.push(line(evening.length + 1, "dm", `The answer of night ${turn}. ${long(120)}`));
  }
  const empty = { houseRulesBlock: "", loreBlock: "", worldBlock: "", languagesBlock: "" };
  // What follows the transcript in the turn: picked lore of `tokens` tokens,
  // a private message with its rules, a conversation in flight.
  const after = (tokens) => ({
    standing: empty,
    picked: { ...empty, loreBlock: `WORLD LORE (picked):\n- [history] The Bell: ${"x".repeat(tokens * 4)}` },
    pendingPlayerWhispers: [{ from: "Avery", content: "I pocket the key." }],
    conversation: { with: "Osric", answering: ["Kara"] },
  });
  // A window that leaves `room` tokens behind the rules and the state, as
  // the review measured it: 6,000, 12,000 and 20,000.
  const loose = buildDmMessages(state({ standing: empty, picked: empty }), evening.slice(0, 2));
  const before = requestTokens(loose.slice(0, loose.findIndex((message) => String(message.content).startsWith(THIS_MOMENT_HEADING)) + 1));
  const windowFor = (room) => {
    let limit = before + room;
    while (usableTokens(limit) < before + room) {
      limit += 64;
    }
    return limit;
  };
  for (const contextLimitTokens of [windowFor(6_000), windowFor(12_000), windowFor(20_000), 131_072]) {
    for (const picked of [400, 1_200]) {
      let parted = 0;
      for (let turn = 2; turn <= 121; turn += 1) {
        const settled = evening.slice(0, turn * 2);
        const ahead = buildDmMessages(state({ contextLimitTokens, standing: empty, picked: empty }), settled);
        const asked = [...settled, line(settled.length + 1, "player", "And then?")];
        const turnState = state({ contextLimitTokens, ...after(picked) });
        const opened = buildDmMessages(turnState, asked);
        const prefix = ahead.slice(0, nowAt(ahead));
        if (firstChange(prefix, opened) < prefix.length) {
          parted += 1;
        }
        assert.ok(requestTokens(opened) <= usableTokens(contextLimitTokens), `${contextLimitTokens}: the turn's prompt is ${requestTokens(opened)} tokens of ${usableTokens(contextLimitTokens)}`);
      }
      assert.equal(parted, 0, `window ${contextLimitTokens}, ${picked} tokens picked: the turn left the prompt sent ahead on ${parted} of 120 turns`);
    }
  }
  // Past its share (2,048 tokens with the new lines) what follows takes the
  // room kept for the turn's own calls, and the cut gives a step only when
  // the prompt would not fit its window: it always fits.
  let parted = 0;
  for (let turn = 2; turn <= 121; turn += 1) {
    const settled = evening.slice(0, turn * 2);
    const tight = windowFor(12_000);
    const ahead = buildDmMessages(state({ contextLimitTokens: tight, standing: empty, picked: empty }), settled);
    const asked = [...settled, ...Array.from({ length: 5 }, (_, i) => line(settled.length + 1 + i, "player", long(225)))];
    const opened = buildDmMessages(state({ contextLimitTokens: tight, ...after(2_400) }), asked);
    const prefix = ahead.slice(0, nowAt(ahead));
    parted += firstChange(prefix, opened) < prefix.length ? 1 : 0;
    assert.ok(requestTokens(opened) <= usableTokens(tight), `the turn's prompt is ${requestTokens(opened)} tokens of ${usableTokens(tight)}`);
    // A variety note stands after the newest line, when there is one to say.
    assert.ok(opened.slice(-2).some((message) => message.content.includes("word224")), "the newest line was dropped");
  }
  console.log(`  five lines of 450 tokens and 2,400 tokens picked with 12,000 tokens of room: the prompt fits on all 120 turns, and left the one sent ahead on ${parted}`);
});

await test("the clock, a note from the director, a private message and a conversation in flight change nothing before the transcript", () => {
  const campaign = getCampaignById(world.campaignId);
  const at = (instant) => ({ ...campaign, clock: { calendar: "standard", instant } });
  const quiet = buildDmMessages(state({ campaign: at(600) }), history);
  const later = buildDmMessages(state({
    campaign: at(613),
    directorNotes: ["The fog thickens."],
    pendingPlayerWhispers: [{ from: "Avery", content: "I pocket the key." }],
    conversation: { with: "Osric", answering: ["Kara"] },
    partingBlock: "PARTING NOW: Kara goes on alone.",
  }), history);
  assert.equal(firstChange(quiet, later), nowAt(quiet), "something before the lines of right now changed");
  assert.notEqual(nowOf(later), nowOf(quiet));
  for (const part of ["DIRECTOR NOTES", "I pocket the key.", "IN CONVERSATION", "PARTING NOW: Kara goes on alone."]) {
    assert.ok(nowOf(later).includes(part), `the lines of right now lack ${part}`);
  }
  const talking = buildDmMessages(state({ campaign: at(613), conversation: { with: "Osric", answering: ["Kara"] } }), history);
  console.log(`  the lines of right now (chars/3.6): ${tokens([{ content: nowOf(quiet) }])} tokens on a turn with nothing to add, ${tokens([{ content: nowOf(talking) }])} with a conversation in flight, ${tokens([{ content: nowOf(later) }])} with that, a director's note, a private message and its rules, and a parting`);
  // Nothing to answer (the table only waits): the lines of right now are the
  // last thing read, and say whose turn it is.
  const waiting = buildDmMessages(state(), [...history, line(4, "dm", "Silence.")]);
  assert.equal(nowAt(waiting), waiting.length - 1);
  assert.ok(nowOf(waiting).endsWith(MOMENT_INSTRUCTION));
  // What a companion can cast and the records a question asks after are still
  // said last, beside the question.
  const asked = buildDmMessages(state({ factCue: "On record about the ford: it is safe while the wheel turns." }), history);
  assert.ok(asked.at(-1).content.startsWith("On record about the ford"), "the records a question asks after are not said last");
  assert.equal(nowAt(asked), asked.length - 3);
});

await test("with more people than the list holds, the ones the newest lines pick follow the transcript", () => {
  const crowd = Array.from({ length: 25 }, (_, i) => npc(`Villager${i + 1}`));
  const quiet = buildDmMessages(state({ npcs: crowd }), history);
  const named = buildDmMessages(state({ npcs: crowd, npcMomentText: "Villager24 waves." }), history);
  assert.equal(standingOf(named), standingOf(quiet));
  assert.equal(momentOf(named), momentOf(quiet), "a name in the newest line changed what stands before the transcript");
  assert.ok(nowOf(named).includes("- Villager24:") && !nowOf(quiet).includes("- Villager24:"));
});

const encounter = { round: 2, orderReady: true, order: [{ name: "Goblin", current: true }], awaitingInitiative: [], turnBudget: null, movementLeft: null, awaitingPlayer: null, enemies: [], map: null };

await test("the split loses, adds and repeats no line of what the model reads", () => {
  for (const extra of [{}, { pendingPlayerWhispers: [{ from: "Avery", content: "I pocket the key." }], loreBlock: "WORLD LORE: the bell." }]) {
    const one = buildDmMessages(state({ ...extra, momentApart: false }), history);
    const two = buildDmMessages(state(extra), history);
    assert.equal(two.length, one.length + 2, "two messages more: the moment, and the lines of right now");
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
    // The transcript the fit may drop from ends where the lines of right now
    // stand; the lines the turn answers follow them and are never dropped.
    assert.equal(historyEnd, nowAt(two), "the lines of right now are not where the trace says the transcript ends");
    assert.deepEqual([...two.slice(historyStart, historyEnd), ...two.slice(historyEnd + 1, answersEnd)], one.slice(historyStart - 1), "the transcript is where the trace says");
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
      // The date and time is told after the transcript; the rest stands.
      assert.ok((part === "Date and time: " ? nowOf(next) : momentOf(next)).includes(part), `the moment lacks "${part}" when ${what}`);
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

// Last, since it plays the table on. What a turn's end knows of the next
// turn's prompt (src/lib/dm/turn-state.ts nextTurnPrefix, which the read-ahead
// sends) against what that turn then opens on, for the things ordinary play
// does. The arc wave's own lines are among them (2026-12-26): the clock that
// moves by itself, a step of the plan a move ticks, what the last turn was
// refused (told to the next as a fact), the party split.
await test("what a turn's end knows is what the next turn opens on, message for message, whatever the turn did", async () => {
  const model = await fakeModel({ slots: 2 });
  await model.pointAt(world);
  const iris = listSheets(world.campaignId).find((sheet) => sheet.name === "Iris");
  // An earlier case left Kara dead and the plan played on; she is up again,
  // hurt enough to heal and with coin to spend, and a step of the plan waits.
  patchSheet(hero.id, { deathSaves: { successes: 0, failures: 0, stable: false, dead: false }, currentHp: Math.max(1, world.sheet(hero.id).maxHp - 9), conditions: [], gold: 60 });
  const arc = structuredClone(getCampaignById(world.campaignId).storyArc);
  const active = arc.beats.find((beat) => beat.status === "active") ?? arc.beats.at(-1);
  active.status = "active";
  active.waypoints = [{ kind: "place", text: "Reach the chapel", done: false }, { kind: "npc", text: "Speak with Garrick", done: false }];
  setStoryArc(world.campaignId, arc);
  const sizes = [];
  let known = null;
  const send = async (what, line, calls = [], who = hero) => {
    model.script([...(calls.length ? [reply({ calls })] : []), reply({ text: `The evening goes on. ${line}` })]);
    await model.turn(world, line, who.id, who.userId);
    await settleQueue(world.campaignId);
    const opened = model.requests[0].messages;
    if (known) {
      assert.ok(known.length >= 4, `only ${known.length} messages were known before ${what}`);
      assert.deepEqual(opened.slice(0, known.length), known, `the turn after ${what} does not open on what its end knew`);
      assert.equal(nowAt(opened), known.length, `the lines of right now do not follow what was known after ${what}`);
    }
    sizes.push(tokens([opened[nowAt(opened)]]));
    // As the read-ahead builds it once the turn has ended.
    known = await nextTurnPrefix(world.campaignId, opened[0].content);
    keepStateBuiltAhead(world.campaignId);
    assert.ok(known, `nothing could be sent ahead after "${line}"`);
    return opened;
  };
  const stateOf = (messages) => messages.slice(standingAt(messages), standingAt(messages) + 2).map((message) => message.content);
  const standingAt = (messages) => messages.findIndex((message) => String(message.content).startsWith(THIS_TURN_HEADING));
  let last = await send("the table sat down", "I look about the room.");
  const talk = await send("a line of talk", "A quiet night, then.");
  const more = await send("a second line of talk", "I say nothing more of it.");
  // Talk moved the clock and nothing that stands: the state is byte for byte
  // what it was, and the date told after the transcript is not.
  assert.deepEqual(stateOf(more), stateOf(talk), "a line of talk changed the state before the transcript");
  const clock = (messages) => /Date and time: .*/.exec(nowOf(messages))[0];
  assert.notEqual(clock(more), clock(talk), "the turn's own minutes did not move the clock: the fixture proves nothing");
  last = more;
  let afresh = 0;
  for (const [what, line, calls, who, shown] of [
    ["a walk that ticks a step of the plan", "I walk up to the chapel.", [call("move_party", { name: "The chapel", layoutDescription: "A low chapel with no door on its seaward side.", waypoint: 1 })], hero, /\[x\] Reach the chapel/],
    ["a spent slot", "I lay my hands on Kara and cast Cure Wounds.", [call("heal", { characterId: hero.id, casterId: iris.id, spell: "Cure Wounds" })], iris, /Spell slots: L1 3\/4/],
    ["a hero hurt", "I put my hand in the brazier.", [call("apply_damage", { characterId: hero.id, dice: "1d4", type: "fire", reason: "the brazier" })], hero, () => new RegExp(`Kara characterId=\\S+\\n {2}HP ${world.sheet(hero.id).currentHp}/`)],
    ["a purchase", "I buy a shield from the sexton.", [call("purchase", { characterId: hero.id, action: "buy", items: [{ item: "Shield", price: 10 }], reason: "bought from the sexton" })], hero, /Shield/],
    ["a refused call", "I hand the key to the stranger.", [call("grant_item", { characterId: "nobody-at-this-table", item: "Brass Key", tags: [], qty: 1, reason: "Handed over" })], hero, /Last turn the engine refused/],
    ["a parting", "I go on alone to the quay; Iris stays in the chapel.", [call("move_party", { name: "The quay", layoutDescription: "Wet stone and a single mooring ring.", characterIds: [hero.id] })], hero, /move_party with name "[^"]+" and characterIds \["everyone"\]/],
  ]) {
    const hurtBefore = world.sheet(hero.id).currentHp;
    await send(what, line, calls, who);
    const next = await send(`the turn after ${what}`, "I wait and watch.");
    const told = typeof shown === "function" ? shown() : shown;
    // Told once: among what changed since the state was read, or in the state
    // itself once that was written afresh.
    const again = stateOf(next).join() !== stateOf(last).join();
    afresh += again ? 1 : 0;
    assert.doesNotMatch(stateOf(last).join("\n\n"), told, `${what} changed nothing: the fixture proves nothing`);
    assert.match(again ? stateOf(next).join("\n\n") : nowOf(next), told, `the turn after ${what} is not told it`);
    assert.equal(nowOf(next).includes(CHANGED_HEADING), nowOf(next).search(told) >= 0, `what ${what} changed is told outside its own heading`);
    if (what === "a hero hurt") {
      assert.ok(world.sheet(hero.id).currentHp < hurtBefore, "the brazier did not burn: the fixture proves nothing");
    }
    last = next;
  }
  assert.ok(afresh <= 2, `the state was written afresh after ${afresh} of six small changes`);
  sizes.sort((a, b) => a - b);
  console.log(`  the lines of right now over ${sizes.length} turns (chars/3.6): ${sizes[0]} to ${sizes.at(-1)} tokens, median ${sizes[Math.floor(sizes.length / 2)]}`);
  model.close();
});

// The text the 0.51 features write into the prompt, all at one table: a
// secret told to one character, ties read from both ends, who leads a
// faction, languages in play, a Workshop creature's own way of fighting and a
// prepared fight's notes with a named leader. Each stands before the
// transcript, is in what a turn's end sends ahead, and stays byte for byte
// where it was while the table only talks or trades blows.
await test("a secret told to one, ties from both ends, languages, creatures' tactics and a prepared fight's notes are all sent ahead, and a quiet turn changes none of them", async () => {
  const { THIS_ROUND_HEADING } = await import("../src/lib/prompt-boundary.ts");
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
  const { insertFaction } = await import("../src/lib/db/factions.ts");
  const { getWorldDoc, revealSecret, saveWorldDoc, tellSecret } = await import("../src/lib/db/world-forge.ts");
  const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
  const { applyTemplateExtras } = await import("../src/lib/dm/template-apply.ts");
  const table = await openWorld({ gameSettings: { ttsEnabled: false } });
  const kara = table.addHero({ name: "Kara", class: "fighter", level: 5 });
  const iris = table.addHero({ name: "Iris", class: "cleric", level: 5 });
  const [mira, ivo] = ["Mira", "Ivo"].map((name) => upsertNpc({ campaignId: table.campaignId, name, trait: "keeps the ferry", location: "The ford" }));
  const court = insertFaction(table.campaignId, { name: "The Reed Court" });
  const link = (id, from, to, label) => ({ id, from, to, label, veracity: "true", oneway: false, rank: "" });
  const secret = (id, title) => ({ id, title, subject: `npc:${mira.id}`, notes: "The toll buys silence.", knownBy: [`npc:${mira.id}`], partyKnows: false });
  saveWorldDoc(table.campaignId, {
    ...getWorldDoc(table.campaignId),
    links: [link("l1", `npc:${mira.id}`, `npc:${ivo.id}`, "parent of"), link("l2", `npc:${mira.id}`, `faction:${court.id}`, "leads")],
    secrets: [secret("s1", "Who paid for the ferry"), secret("s2", "What sleeps under the ford")],
  });
  assert.ok(!("error" in revealSecret(table.campaignId, "s1", { title: "Who paid", body: "The Court did." }, [kara.id])), "the secret was not told");
  createHomebrew(table.owner.id, { kind: "language", name: "Rivermouth", data: { desc: "The ferry tongue.", speakers: "Ferry crews along the lower river", sound: "Soft and rolling" } });
  getDatabase().prepare("UPDATE character_sheets SET proficiencies_json = json_set(proficiencies_json, '$.languages', json(?)) WHERE id = ?").run('["Rivermouth"]', kara.id);

  const model = await fakeModel({ slots: 2 });
  await model.pointAt(table);
  let known = null;
  const send = async (what, line, heading, who = kara) => {
    model.script([reply({ text: `The river goes by. ${line}` })]);
    await model.turn(table, line, who.id, who.userId);
    await settleQueue(table.campaignId);
    const opened = model.requests.find((request) => String(request.messages[0].content).length > 20_000).messages;
    if (known) {
      assert.deepEqual(opened.slice(0, known.length), known, `the turn after ${what} does not open on what its end knew`);
      assert.ok(String(opened[known.length].content).startsWith(heading), `what the turn adds does not follow what was known after ${what}`);
    }
    await ahead(opened);
    return opened;
  };
  const ahead = async (opened) => {
    known = await nextTurnPrefix(table.campaignId, opened[0].content);
    keepStateBuiltAhead(table.campaignId);
    assert.ok(known, "nothing could be sent ahead");
  };
  const stands = (messages) => {
    const from = messages.findIndex((message) => String(message.content).startsWith(THIS_TURN_HEADING));
    return messages.slice(from, from + 2).map((message) => String(message.content)).join("\n\n");
  };
  const says = (messages, told) => {
    for (const words of told) assert.ok(stands(messages).includes(words), `"${words}" does not stand before the transcript`);
  };

  const away = ["Only Kara: Who paid for the ferry", "parent of Ivo", "child of Mira", "leads The Reed Court"];
  await send("the table sat down", "I ask Mira about Ivo in Rivermouth.", RIGHT_NOW_HEADING);
  await send("a first question", "I wait for the Rivermouth ferry.", RIGHT_NOW_HEADING);
  const quiet = await send("a wait", "I say no more of it, and hum a Rivermouth tune.", RIGHT_NOW_HEADING);
  const still = await send("a second wait", "A quiet night in Rivermouth, then.", RIGHT_NOW_HEADING);
  says(quiet, away);
  // A language only talked of is told where talk is: after the transcript.
  assert.ok(nowOf(quiet).includes("Ferry crews along the lower river") && !stands(quiet).includes("Ferry crews"), "a language the lines name is not told after the transcript");
  assert.equal(stands(still), stands(quiet), "a line of talk changed the state before the transcript");
  // Told to the second of them too: the state changes once, and what is sent
  // ahead after it is what the next turn opens on.
  assert.ok(!("error" in tellSecret(table.campaignId, "s1", [iris.id])));
  await ahead(still);
  const both = await send("the secret went to Iris too", "We look at each other.", RIGHT_NOW_HEADING, iris);
  // The state stands as it was read, and the one changed line follows the
  // transcript under the heading that keeps it from the rest of the table.
  assert.equal(stands(both), stands(quiet), "a secret told to one more changed the state before the transcript");
  assert.match(nowOf(both), /CHANGED SINCE[^]*secrets only the named characters have learned[^]*Only Kara, Iris: Who paid for the ferry/, "who knows the secret now is not told");

  await table.beginFight([{ monster: "goblin", count: 2 }], { heroFaces: { [kara.id]: 19, [iris.id]: 12 }, enemyFace: 1 });
  const fight = table.encounter().id;
  getDatabase().prepare("UPDATE encounter_enemies SET current_hp = 60, max_hp = 60, stat_json = json_set(stat_json, '$.tactics', 'Shoots from the treeline and falls back.', '$.languages', 'Rivermouth') WHERE encounter_id = ?").run(fight);
  known = null;
  await send("the fight began", "I hold my ground.", THIS_ROUND_HEADING);
  const shot = await send("a first turn of the fight", "I hold still.", THIS_ROUND_HEADING);
  says(shot, ["Shoots from the treeline and falls back.", "leads The Reed Court"]);
  // In a fight what the lines may pick from is told whole with the round.
  const roundOf = (messages) => String(messages.find((message) => String(message.content).startsWith(THIS_ROUND_HEADING)).content);
  const round = roundOf(shot);
  for (const words of ["Only Kara, Iris: Who paid for the ferry", "Ferry crews along the lower river"]) {
    assert.ok(round.includes(words) && !stands(shot).includes(words), `"${words}" is not told with the round`);
  }
  getDatabase().prepare("UPDATE encounter_enemies SET current_hp = 41 WHERE id = ?").run(table.enemies()[0].id);
  await ahead(shot);
  const hurt = await send("a blow", "I hold.", THIS_ROUND_HEADING);
  assert.equal(stands(hurt), stands(shot), "a blow changed the state before the transcript");
  // The plan laid on the fight: its notes take the creatures' line's place.
  applyTemplateExtras(table.campaign(), table.owner.id, insertEncounterTemplate({
    campaignId: table.campaignId, name: "The treeline", enemies: [{ monster: "goblin", count: 2 }], battlefield: "",
    map: { mapId: null, scene: null, seed: null, theme: null, ambient: null, width: null, height: null },
    notes: "Scatter when the shaman drops.", extras: { leader: { slot: 1 } }, createdByUserId: table.owner.id,
  }));
  assert.equal(table.enemies().filter((enemy) => enemy.leads).length, 1, "the plan's leader is not marked: the fixture proves nothing");
  await ahead(hurt);
  const noted = await send("the plan was laid", "I hold my shield up.", THIS_ROUND_HEADING);
  const planned = roundOf(noted);
  assert.match(planned, /CHANGED SINCE[^]*Scatter when the shaman drops\./, "the plan's notes are not told");
  assert.match(planned, /No longer so: How these creatures fight/, "the creatures' line still holds beside the plan's notes");
  assert.equal(stands(noted), stands(hurt), "a plan laid changed the state before the transcript");
  assert.equal(stands(await send("a turn under the plan", "I hold on.", THIS_ROUND_HEADING)), stands(noted), "a turn changed the state before the transcript");
  model.close();
  table.close();
});

// The worst a turn brings at the two windows the docs promise: a transcript
// past its allowance, five long lines from the players, lore picked for
// them, a private message. On 48K (full rules, trimmed tools) the table is
// read ahead and packed by the new cut; on 16K it plays on the compact
// profile, which is not read ahead and is packed as it always was.
await test("with a long evening behind it, five long lines, picked lore and a private message, a turn's prompt fits a 48K window and a 16K one", async () => {
  const { getDmTurn, getLatestDmTurnId } = await import("../src/lib/db/dm-turns.ts");
  const { requestTokens } = await import("../src/lib/dm/request-fit.ts");
  const { insertPlayerWhisper } = await import("../src/lib/db/dm-whispers.ts");
  const was = process.env.OPENAI_COMPAT_CONTEXT;
  const long = (words, tag) => Array.from({ length: words }, (_, i) => `${tag}${i}`).join(" ");
  try {
    for (const window of [48_000, 16_384]) {
      process.env.OPENAI_COMPAT_CONTEXT = String(window);
      const table = await openWorld({ gameSettings: { ttsEnabled: false } });
      const model = await fakeModel({ slots: 2 });
      // The server counts a prompt that its window can hold: the table's
      // own estimate is scaled to what the server reports.
      model.slots.prompt = Math.round(window * 0.7);
      await model.pointAt(table);
      const kara = table.addHero({ name: "Kara", class: "fighter", level: 3 });
      const iris = table.addHero({ name: "Iris", class: "cleric", level: 3, spellcasting: { ability: "wis", slots: { 1: { max: 4, used: 0 } }, known: [], prepared: ["Bless"], cantrips: [] } });
      for (const [title, body] of [["The Drowned Bell", "The bell was cast from a drowned saint's chains.\nIt rings when the wheel stops."], ["The Ford", "The ford is safe only while the mill wheel turns."], ["The Chapel", "The chapel has no door on its seaward side."]]) {
        insertLoreEntry({ campaignId: table.campaignId, category: "history", title, body, tags: [], visibility: "party" });
      }
      // An evening of some 14,000 tokens.
      for (let turn = 0; turn < 40; turn += 1) {
        table.say("player", `I ask about night ${turn}. ${long(40, "ask")}`, table.sheet(kara.id));
        table.say("dm", `The answer of night ${turn}. ${long(180, "told")}`);
      }
      // A turn first, so the next one is the kind that is read ahead.
      model.script([reply({ text: "The evening goes on." })]);
      await model.turn(table, "I wait.", kara.id, kara.userId);
      await settleQueue(table.campaignId);
      // Five lines of about 450 tokens each on 48K; on 16K, where the
      // rules and the tools leave some 3,000 tokens for everything else,
      // five of about 80.
      const words = window === 48_000 ? 330 : 60;
      for (let i = 0; i < 4; i += 1) {
        table.say("player", `What of the bell, the ford and the chapel? ${long(words, `line${i}x`)}`, table.sheet(i % 2 ? iris.id : kara.id));
      }
      insertPlayerWhisper(table.campaignId, iris.userId, iris.id, "I pocket the key while nobody looks.");
      model.script([reply({ text: "The bell does not ring." })]);
      await model.turn(table, `And the wheel? ${long(words, "lastx")} lastword`, kara.id, kara.userId);
      await settleQueue(table.campaignId);
      assert.ok(model.requests.length >= 1, `${window}: the turn made no call (${table.messages?.().at(-1)?.content ?? "no notice read"})`);
      const sent = model.requests[0];
      const first = sent.messages;
      const trace = getDmTurn(getLatestDmTurnId(table.campaignId)).contextTrace;
      // The request as it left: messages, the tools offered and the room
      // kept for the reply.
      const size = requestTokens(sent.messages, sent.tools);
      assert.ok(size + (sent.max_tokens ?? 0) <= window, `${window}: the request is ${size} tokens and keeps ${sent.max_tokens} for the reply`);
      assert.ok(first.some((message) => String(message.content).includes("lastword")), `${window}: the end of the newest line is not in the prompt`);
      const readAhead = first.some((message) => String(message.content).startsWith(RIGHT_NOW_HEADING));
      assert.equal(readAhead, window === 48_000, `${window}: ${readAhead ? "a small window was given the order of a table that is read ahead" : "a 48K table on a server that keeps slots was not read ahead"}`);
      console.log(`  ${window}: ${size} tokens sent, ${sent.max_tokens} kept for the reply (${trace.profile?.name ?? "full"} profile, ${first.length} messages${readAhead ? `, right now ${tokens([first[nowAt(first)]])}` : ""})`);
      model.close();
    }
  } finally {
    if (was === undefined) delete process.env.OPENAI_COMPAT_CONTEXT;
    else process.env.OPENAI_COMPAT_CONTEXT = was;
  }
});

console.log(`PASS: ${passed} checks: a local narrator reads the standing state once, not every turn.`);
