// The dice players roll themselves, in the DM prompt (issue 1239): one block
// for physical dice and for digital dice held for the player, naming each
// seat's hand and kinds of roll, in the turn-to-turn part of the game state.
// Nothing of it in the cached rules, so a player's dice choice never rewrites
// the prompt's start.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";

// buildGameStateBlock reads the scene tracker off the campaign row, so the
// prompt tests need a database. A throwaway encrypted one, so the run does
// not depend on a developer's .env.server (CI has none).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-real-dice-prompt-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");

register("./lib/register-alias.mjs", import.meta.url);

const { buildGameStateBlock, buildDmMessages } = await import("../src/lib/dm/prompt.ts");
const { HELD_DICE_HEADING, heldDiceBlock } = await import("../src/lib/dm/held-dice-logic.ts");
const { THIS_MOMENT_HEADING, THIS_TURN_HEADING } = await import("../src/lib/prompt-boundary.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

function makeSheet(overrides = {}) {
  return {
    id: "sheet-1",
    campaignId: "camp-1",
    userId: "user-1",
    libraryCharacterId: null,
    name: "Testa",
    race: "human",
    class: "fighter",
    subclass: "",
    background: "",
    alignment: "",
    level: 1,
    xp: 0,
    abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
    maxHp: 12,
    currentHp: 12,
    tempHp: 0,
    ac: 16,
    speed: 30,
    hitDice: { die: "d10", total: 1, spent: 0 },
    proficiencies: { saves: ["str", "con"], skills: [], languages: [], tools: [], armor: [], weapons: [] },
    equipment: [],
    gold: 15,
    feats: [],
    spellcasting: null,
    conditions: [],
    portrait: null,
    notes: "",
    backstory: "",
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
    ...overrides,
  };
}

function makeState({ dicePolicy = "digital_only", useRealDice = false, holdRolls = false, diceRolls } = {}) {
  return {
    campaign: {
      id: "camp-1",
      title: "Test Campaign",
      description: "",
      difficulty: "normal",
      theme: "",
      scene: "",
      questLog: [],
      dmOutline: "",
      storyArc: null,
      gameSettings: {
        genre: "high_fantasy",
        customGenreText: "",
        tableLanguage: "english",
        aiStorySetup: true,
        dicePolicy,
        ttsEnabled: false,
        ttsVoice: "af_heart",
        mapsEnabled: false,
        midGameJoinOpen: false,
        holdSubmissions: false,
      },
    },
    members: [
      {
        userId: "user-1",
        username: "kaleb",
        role: "owner",
        ready: true,
        useRealDice,
        holdRolls,
        ...(diceRolls ? { diceRolls } : {}),
        joinedAt: "2026-01-01",
      },
    ],
    sheets: [makeSheet()],
    recentRolls: [],
    storySummary: "",
  };
}

// The rules before the turn heading: what a server caches from one turn to
// the next (stateAfterRules splits the prompt there).
function cachedRules(state) {
  const system = buildDmMessages(state, [])[0].content;
  return system.slice(0, system.indexOf(THIS_TURN_HEADING));
}

function momentOf(state) {
  const block = buildGameStateBlock(state);
  return block.slice(block.indexOf(THIS_MOMENT_HEADING));
}

test("a table whose dice the server rolls says nothing of held dice", () => {
  for (const state of [makeState(), makeState({ dicePolicy: "real_allowed" })]) {
    assert.equal(buildGameStateBlock(state).includes(HELD_DICE_HEADING), false);
    assert.equal(buildGameStateBlock(state).includes("PHYSICAL"), false);
  }
});

test("a player on physical dice at a table that allows them is named with the faces they enter", () => {
  const state = makeState({ dicePolicy: "real_allowed", useRealDice: true });
  const moment = momentOf(state);
  assert.match(moment, /Dice the players roll themselves/);
  assert.match(moment, /- Testa, played by kaleb: PHYSICAL dice for every roll \(their roll card waits until they enter the faces they rolled\)\./);
  assert.match(moment, /never ask anyone for a number/);
  assert.match(moment, /A pc_attack whose attack roll is theirs pauses twice/);
  assert.equal(buildGameStateBlock(state).includes("(rolls PHYSICAL dice)"), false, "the Party list no longer carries the mark");
});

test("a player holding digital rolls is told to press Roll, never to enter a number", () => {
  const state = makeState({ holdRolls: true });
  const moment = momentOf(state);
  assert.match(moment, /- Testa, played by kaleb: on-screen dice for every roll \(their roll card waits until they press Roll; the server draws the number\)\./);
  assert.equal(moment.includes("PHYSICAL"), false, "digital dice are never called physical");
  assert.equal(moment.includes("enter the"), false);
});

test("physical dice asked for at a table without them fall back as the game does: held when the player holds, else the server's", () => {
  const silent = makeState({ dicePolicy: "digital_only", useRealDice: true });
  assert.equal(buildGameStateBlock(silent).includes(HELD_DICE_HEADING), false);
  const held = makeState({ dicePolicy: "digital_only", useRealDice: true, holdRolls: true });
  assert.match(momentOf(held), /on-screen dice for every roll/);
  assert.equal(momentOf(held).includes("PHYSICAL"), false);
});

test("a player who chose by kind is described kind by kind, physical first, the server's rest last", () => {
  const state = makeState({
    dicePolicy: "real_allowed",
    diceRolls: { initiative: "digital", attack: "physical", check: "physical", save: "digital", other: "server" },
  });
  assert.match(
    momentOf(state),
    /- Testa, played by kaleb: PHYSICAL dice for attacks and their damage, checks \(their roll card waits until they enter the faces they rolled\); on-screen dice for initiative, saves \(their roll card waits until they press Roll; the server draws the number\); the server rolls the rest at once\./,
  );
});

test("the block rides after the moment heading and the rules before the turn heading never change with a dice choice", () => {
  const server = makeState({ dicePolicy: "real_allowed" });
  const physical = makeState({ dicePolicy: "real_allowed", useRealDice: true });
  const digital = makeState({ dicePolicy: "real_allowed", holdRolls: true });
  const block = buildGameStateBlock(physical);
  assert.ok(block.indexOf(HELD_DICE_HEADING) > block.indexOf(THIS_MOMENT_HEADING), "below the moment heading");
  assert.ok(block.indexOf(HELD_DICE_HEADING) < block.indexOf("=== END GAME STATE ==="));
  assert.equal(cachedRules(physical), cachedRules(server), "physical dice on: the cached rules are the same bytes");
  assert.equal(cachedRules(digital), cachedRules(server), "held rolls on: the same");
  assert.equal(cachedRules(server).includes("PHYSICAL"), false);
  // A chat model reads the moment after the transcript: the dice ride with it.
  const after = buildDmMessages({ ...physical, momentAfterHistory: true, stateAfterRules: true }, []);
  assert.ok(after.at(-1).content.includes(HELD_DICE_HEADING), "the moment message carries the dice");
  assert.equal(after[0].content.includes(HELD_DICE_HEADING), false);
});

test("the block names only present characters of the player, never a companion", () => {
  const away = makeState({ dicePolicy: "real_allowed", useRealDice: true });
  away.sheets = [makeSheet({ userId: "someone-else" })];
  assert.equal(buildGameStateBlock(away).includes(HELD_DICE_HEADING), false);
  const bot = makeState({ dicePolicy: "real_allowed", useRealDice: true });
  bot.sheets = [makeSheet(), makeSheet({ id: "bot", name: "Guide", isCompanion: true })];
  const moment = momentOf(bot);
  assert.match(moment, /- Testa, played by kaleb/);
  assert.equal(moment.includes("Guide"), false);
});

test("the block builder itself: empty with no held hand, one line per seat that holds", () => {
  assert.equal(heldDiceBlock([{ name: "A", player: "a", hands: [] }]), "");
  const text = heldDiceBlock([
    { name: "A", player: "a", hands: [] },
    { name: "B", player: "b", hands: [{ hand: "digital", groups: ["initiative"] }] },
  ]);
  assert.equal(text.split("\n").filter((line) => line.startsWith("- ")).length, 1);
  assert.match(text, /- B, played by b: on-screen dice for initiative \(their roll card waits until they press Roll; the server draws the number\); the server rolls the rest at once\./);
});

test("human ownership and selection distinguish siblings from AI companions", () => {
  const state = makeState();
  state.members[0].username = "Player A";
  state.members[0].activeCharacterId = "a2";
  state.sheets = [makeSheet({ id: "a1", name: "A1" }), makeSheet({ id: "a2", name: "A2" }), makeSheet({ id: "bot", userId: "bot-user", name: "Guide", isCompanion: true })];
  const block = buildGameStateBlock(state);
  assert.ok(block.includes("- Player A: controls A1 [a1], A2 [a2]; selected A2 [a2]."));
  assert.ok(block.includes("never an AI companion of yours"));
  assert.ok(block.includes("in a fight the one whose turn it is"));
  assert.ok(block.includes("AI companion under your control"));
  // A companion's personality: the persona the sheet block prints, never the
  // backstory labelled as who they are (issue 1234); a GM-written one keeps
  // its brief.
  const bots = [
    makeSheet({ id: "built", userId: "bot-1", name: "Pell", isCompanion: true, libraryCharacterId: "lib-1", backstory: "Born on the barges.", personality: 'trait "Hums"', persona: { trait: "Hums", ideal: "", bond: "", flaw: "" } }),
    makeSheet({ id: "older", userId: "bot-2", name: "Wynn", isCompanion: true, libraryCharacterId: "lib-2", backstory: "A shepherd from the moors.", personality: "A shepherd from the moors." }),
    makeSheet({ id: "gm", userId: "bot-3", name: "Ash", isCompanion: true, backstory: "Quiet and watchful.", personality: "Quiet and watchful." }),
  ];
  const companions = buildGameStateBlock({ ...state, sheets: [...state.sheets, ...bots] });
  const control = (name) => companions.split("\n").find((line) => line.includes(`${name} `) && line.includes("AI companion under your control")) ?? "";
  assert.doesNotMatch(control("Pell"), /personality:/, control("Pell"));
  assert.match(companions, /Personality: trait "Hums"/);
  assert.doesNotMatch(control("Wynn"), /personality: A shepherd/, control("Wynn"));
  assert.match(control("Ash"), /personality: Quiet and watchful\./, control("Ash"));
  // A player can switch the selected character on any input: the section goes in the turn-to-turn part.
  assert.ok(block.indexOf("Players running several characters") > block.indexOf(THIS_MOMENT_HEADING));
  // A one-each table carries none of it: the window stays as it was.
  state.sheets = [makeSheet({ id: "a1", name: "A1" }), makeSheet({ id: "bot", userId: "bot-user", name: "Guide", isCompanion: true })];
  assert.equal(buildGameStateBlock(state).includes("Players running several characters"), false);
});
test("replies that keep ending on the same question get a variety note after the transcript, never in the cached prompt", () => {
  const state = { ...makeState(), momentAfterHistory: true, stateAfterRules: true };
  const line = (seq, authorType, content) => ({ id: `m${seq}`, seq, authorType, content, characterId: authorType === "player" ? "sheet-1" : null });
  const history = [
    line(1, "dm", "Millbrook comes into view, its cows lowing in the mud. What does Testa do?"),
    line(2, "player", "I approach the elder."),
    line(3, "dm", 'Elder Wren turns. "You came," he says. What does Testa do?'),
    line(4, "player", '"Where would we go?"'),
  ];
  const messages = buildDmMessages(state, history);
  const last = messages.at(-1);
  assert.equal(last.role, "user");
  assert.match(last.content, /\[Variety\] Your last replies all ended on the same line \("What does Testa do\?"\)/);
  assert.equal(messages[0].content.includes("[Variety]"), false, "the note changed the cached system message");
  assert.equal(messages.filter((message) => message.content.includes("[Variety]")).length, 1);
  // One reply ending another way, and the note goes.
  history[2] = line(3, "dm", 'Elder Wren turns. "You came," he says, and leans on his staff.');
  assert.equal(buildDmMessages(state, history).some((message) => message.content.includes("[Variety]")), false);
});
test("a player who declares the same walk again gets it finished: the note follows the transcript, and a fight has none", () => {
  const state = { ...makeState(), momentAfterHistory: true, stateAfterRules: true };
  const line = (seq, authorType, content) => ({ id: `m${seq}`, seq, authorType, content, characterId: authorType === "player" ? "sheet-1" : null });
  const history = [
    line(1, "dm", "A corridor runs on before you."),
    line(2, "player", "I walk down the corridor"),
    line(3, "dm", "The corridor is long, its flagstones worn smooth."),
    line(4, "player", "I WALK ALL THE WAY DOWN THE CORRIDOR"),
  ];
  const messages = buildDmMessages(state, history);
  assert.match(messages.at(-1).content, /\[Declared again\] Testa \("I WALK ALL THE WAY DOWN THE CORRIDOR"\)/);
  assert.equal(messages.filter((message) => message.content.includes("[Declared again]")).length, 1);
  assert.equal(buildDmMessages(state, history.slice(0, 2)).some((message) => message.content.includes("[Declared again]")), false);
});
console.log(`test-real-dice-prompt: ${passed} tests passed.`);
