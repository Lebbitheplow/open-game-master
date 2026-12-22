// Suggest (issue 1410): a coach for a player who does not know what to do.
// In a fight it chooses among the cards the Hand already holds, each kept
// only with the creatures the engine says it reaches, so a pick is a card to
// play; out of a fight it drafts things to try from the chronicle the table
// reads and the character's own sheet. What these cases hold it to:
//   - a pick is always a card and a creature the engine would take now;
//   - the coach is told what the player's screen tells them of a card: what
//     it does, the creatures its roll meets at a disadvantage, how far each
//     creature stands; and End turn is a pick when nothing else is worth one;
//   - it reads nothing a player's screen does not show;
//   - it never holds up a turn: it does not run while the GM is at work,
//     stops when a turn begins or its asker lets go, and on a storyteller
//     served from this machine it does not count as a turn's call (the call
//     that stops the next turn's warm-up);
//   - the same state asked twice costs one model call.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { fakeModel, held, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-suggest");
const logic = await import("../src/lib/dm/suggest-logic.ts");
const hand = await import("../src/lib/battlemap/hand-suggest.ts");
const { suggestFightMoves, suggestSceneIdeas } = await import("../src/lib/dm/suggest.ts");
const { helperSharesLocalNarrator, storyRouteKey } = await import("../src/lib/dm/model.ts");
const { interactiveInFlight } = await import("../src/lib/dm/inference-gate.ts");
const { enqueueDmJob, dmQueueDepth } = await import("../src/lib/dm/queue.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");

// ---- the reply, read ----

const MOVES = [
  { id: "attack:longsword", name: "Longsword", detail: "action; 1d8+3 slashing", aim: "enemy", reaches: [0, 1] },
  { id: "spell:cure wounds", name: "Cure Wounds", detail: "action; heals 1d8+3", aim: "ally", reaches: [2] },
  { id: "basic:dodge", name: "Dodge", detail: "action", aim: "none", reaches: [] },
];
const CREATURES = [
  { id: "e1", name: "Goblin Boss", kind: "enemy", note: "bloodied" },
  { id: "e2", name: "Goblin", kind: "enemy", note: "healthy" },
  { id: "s2", name: "Nyx", kind: "ally", note: "0/11 hit points, down, dying" },
];

await test("A clean reply gives its picks in order, each a card and a creature it reaches.", () => {
  const picks = logic.parseFightPicks(
    JSON.stringify({ picks: [{ move: 2, target: 3, why: "Nyx is dying." }, { move: 1, target: 1, why: "The boss is nearly down." }, { move: 3, target: null, why: "Stay safe." }] }),
    MOVES,
    CREATURES,
  );
  assert.deepEqual(picks, [
    { cardId: "spell:cure wounds", targetId: "s2", why: "Nyx is dying." },
    { cardId: "attack:longsword", targetId: "e1", why: "The boss is nearly down." },
    { cardId: "basic:dodge", targetId: null, why: "Stay safe." },
  ]);
});

await test("Code fences and words around the object are ignored, and numbers written as words of digits are read.", () => {
  const raw = "Here you go:\n```json\n{\"picks\":[{\"move\":\"1\",\"target\":\"2\",\"why\":\"Easy.\"}]}\n```";
  assert.deepEqual(logic.parseFightPicks(raw, MOVES, CREATURES), [{ cardId: "attack:longsword", targetId: "e2", why: "Easy." }]);
});

await test("A move that is not on the list, or a creature the move does not reach, is no pick.", () => {
  const raw = JSON.stringify({ picks: [{ move: 9, target: 1, why: "x" }, { move: 2, target: 1, why: "heal the goblin" }, { move: 0, target: null, why: "x" }] });
  assert.deepEqual(logic.parseFightPicks(raw, MOVES, CREATURES), []);
});

await test("A move with one creature in reach takes it when none is named; with several, a pick that names none is dropped.", () => {
  const raw = JSON.stringify({ picks: [{ move: 2, why: "Help Nyx." }, { move: 1, why: "Hit something." }] });
  assert.deepEqual(logic.parseFightPicks(raw, MOVES, CREATURES), [{ cardId: "spell:cure wounds", targetId: "s2", why: "Help Nyx." }]);
});

await test("A repeated pick is given once, at most three are kept, and a long reason is clipped.", () => {
  const raw = JSON.stringify({
    picks: [
      { move: 1, target: 1, why: "y".repeat(400) },
      { move: 1, target: 1, why: "again" },
      { move: 1, target: 2, why: "b" },
      { move: 2, target: 3, why: "c" },
      { move: 3, why: "d" },
    ],
  });
  const picks = logic.parseFightPicks(raw, MOVES, CREATURES);
  assert.equal(picks.length, logic.SUGGEST_MAX_PICKS);
  assert.deepEqual(picks.map((pick) => `${pick.cardId}>${pick.targetId}`), ["attack:longsword>e1", "attack:longsword>e2", "spell:cure wounds>s2"]);
  assert.ok(picks[0].why.length <= 160);
});

await test("An unusable reply gives no picks and no ideas.", () => {
  for (const raw of ["", "no json here", "{broken", "{\"picks\": \"attack\"}", "{\"ideas\": 3}"]) {
    assert.deepEqual(logic.parseFightPicks(raw, MOVES, CREATURES), []);
    assert.deepEqual(logic.parseSceneIdeas(raw), []);
  }
});

await test("The fight is told to the coach as numbered moves and the creatures each takes.", () => {
  const data = logic.fightCoachData({ actor: "Poppy", state: "9/13 hit points", turn: logic.turnSpentLine({ actionUsed: false, bonusUsed: true }), moves: MOVES, creatures: CREATURES });
  assert.match(data, /^\[you\] Poppy: 9\/13 hit points/);
  assert.match(data, /\[this turn\] bonus action used\./);
  assert.match(data, /1\. Longsword: action; 1d8\+3 slashing\. Takes one of: 1, 2\./);
  assert.match(data, /2\. Cure Wounds: action; heals 1d8\+3\. Takes one of: 3\./);
  assert.match(data, /3\. Dodge: action\. No creature; target null\./);
  assert.match(data, /3\. Nyx \(ally\): 0\/11 hit points, down, dying/);
  assert.equal(logic.turnSpentLine(null), "Nothing used yet.");
  assert.equal(logic.turnSpentLine({ actionUsed: true, attacksMade: 1, attacksAllowed: 2 }), "action used, 1 of 2 attacks made.");
  assert.equal(logic.turnSpentLine({ actionUsed: true, interactionUsed: true }, 20), "action used, free item handling used. 20 ft of movement left.");
  assert.equal(logic.turnSpentLine(null, 0), "Nothing used yet. No movement left.");
  assert.equal(logic.distanceWords(5), "next to you");
  assert.equal(logic.distanceWords(30), "30 ft away");
});

// What the follow-up on issue 1410 found at a real table: a bow recommended
// with an enemy at the elbow, a feature that deals no damage pitched as a way
// to finish someone, and "stow the bow you just fired" as the best move left.
await test("A move is told with what it does, the creatures its roll meets at a disadvantage, and whether it only moves gear.", () => {
  const moves = [
    { id: "attack:shortbow", name: "Shortbow", detail: "action; 1d6+3 piercing; +5 to hit", aim: "enemy", reaches: [0, 1], effect: "damage", hard: [0], easy: [1] },
    { id: "feature:insightful fighting", name: "Insightful Fighting", detail: "bonus action", aim: "enemy", reaches: [0], effect: "none" },
    { id: "spell:cure wounds", name: "Cure Wounds", detail: "action; heals 1d8+3", aim: "ally", reaches: [2], effect: "heal" },
    { id: "gear:draw", name: "Draw a weapon", detail: "free; Rapier.", aim: "none", reaches: [], kind: "gear", effect: "none" },
    { id: "basic:end-turn", name: "End turn", detail: "", aim: "none", reaches: [], kind: "end" },
  ];
  const data = logic.fightCoachData({ actor: "Pell", state: "20/20 hit points", turn: "Nothing used yet.", moves, creatures: CREATURES });
  assert.match(data, /1\. Shortbow: action; 1d6\+3 piercing; \+5 to hit\. Deals damage\. Takes one of: 1, 2\. At a disadvantage against: 1\. With advantage against: 2\./);
  assert.match(data, /2\. Insightful Fighting: bonus action\. Deals no damage\. Takes one of: 1\./);
  assert.match(data, /3\. Cure Wounds: action; heals 1d8\+3\. Heals\. Takes one of: 3\./);
  assert.match(data, /4\. Draw a weapon: free; Rapier\. Gear only\. No creature; target null\./, "a rule line's own full stop is not doubled");
  assert.match(data, /5\. End turn: finishes the turn; nothing more is done after it\. No creature; target null\./);
  for (const rule of [/"At a disadvantage against"/, /"Gear only"/, /"End turn" finishes the turn/, /"Deals no damage"/, /up to 3/]) {
    assert.match(logic.FIGHT_COACH_SYSTEM, rule, "the coach is told what each word means");
  }
});

// The second report on issue 1410: with the action spent, End turn's reason
// said "try stepping away from the cultist first", leaning on the Disengage
// pick above it. The marks outlive the picks played beside them, so once
// Disengage is gone that reason reads alone, and stepping away without it
// draws the cultist's free swing.
await test("Each reason is told to read alone on its card, and End turn's never says to step away from an enemy at the elbow.", () => {
  assert.match(logic.FIGHT_COACH_SYSTEM, /Each "why" is shown alone on its own card/);
  assert.match(logic.FIGHT_COACH_SYSTEM, /Never refer to another pick or to doing something "first"/);
  assert.match(logic.FIGHT_COACH_SYSTEM, /gives that enemy a free swing/);
  assert.match(logic.FIGHT_COACH_SYSTEM, /For End turn, the "why" [^\n]*never tells them to step away from an enemy next to them/);
  assert.doesNotMatch(logic.FIGHT_COACH_SYSTEM, /where to step first/, "the old invitation to lean on another pick is gone");
});

await test("End turn is held to its place: dropped beside a real move while the action is unused, kept alone, and kept wherever it was ranked once the action is spent.", () => {
  const moves = [...MOVES, { id: "basic:end-turn", name: "End turn", detail: "", aim: "none", reaches: [], kind: "end" }];
  const raw = JSON.stringify({ picks: [{ move: 4, target: null, why: "You are done." }, { move: 1, target: 1, why: "Hit the boss." }] });
  assert.deepEqual(logic.parseFightPicks(raw, moves, CREATURES, true).map((pick) => pick.cardId), ["attack:longsword"], "a turn is not thrown away on a coach's slip");
  assert.deepEqual(logic.parseFightPicks(raw, moves, CREATURES, false).map((pick) => pick.cardId), ["basic:end-turn", "attack:longsword"]);
  const alone = JSON.stringify({ picks: [{ move: 4, target: null, why: "Nothing here helps." }] });
  assert.deepEqual(logic.parseFightPicks(alone, moves, CREATURES, true), [{ cardId: "basic:end-turn", targetId: null, why: "Nothing here helps." }]);
});

await test("Scene drafts are read leniently: one with no words is skipped, one with no label is named by its words, repeats go.", () => {
  const raw = JSON.stringify({
    ideas: [
      { label: "Ask about the cot", text: "I ask Nenna who used to sleep in the empty cot." },
      { label: "Nothing" },
      { text: "I look over the graveyard for fresh earth." },
      { label: "Again", text: "I ask Nenna who used to sleep in the empty cot." },
      { label: "Pray", text: "I say a short prayer for the dead." },
      { label: "Extra", text: "I wait." },
    ],
  });
  const ideas = logic.parseSceneIdeas(raw);
  assert.equal(ideas.length, logic.SUGGEST_MAX_PICKS);
  assert.equal(ideas[0].label, "Ask about the cot");
  assert.equal(ideas[1].label, "I look over the graveyard for fresh earth.");
  assert.equal(ideas[2].text, "I say a short prayer for the dead.");
});

await test("The chronicle is read newest first within its budget, a long line keeping its end.", () => {
  const lines = [
    { who: "GM", text: "old ".repeat(100) },
    { who: "Poppy", text: "I open the door." },
    { who: "GM", text: `${"x".repeat(300)} The cellar smells of salt.` },
  ];
  const kept = logic.recentChronicle(lines, 260, 200);
  assert.equal(kept.length, 3);
  assert.match(kept[2], /^GM: ….*The cellar smells of salt\.$/);
  assert.equal(kept[1], "Poppy: I open the door.");
  assert.ok(kept[0].length < 80, "the oldest line has only what the budget left");
  assert.deepEqual(logic.recentChronicle(lines, 20, 200).length, 1);
});

await test("One player's new asks at one table are counted in a window.", () => {
  const now = 1_000_000_000;
  const full = Array.from({ length: logic.SUGGEST_PER_WINDOW }, (_, index) => now - index * 1_000);
  assert.equal(logic.withinBudget(full, now).allowed, false);
  assert.equal(logic.withinBudget(full.slice(1), now).allowed, true);
  const old = full.map((at) => at - logic.SUGGEST_WINDOW_MS);
  assert.deepEqual(logic.withinBudget(old, now), { asks: [], allowed: true });
});

await test("A request with too many cards, or none, or no mode, is refused by its shape.", () => {
  const move = { id: "a", name: "A", intent: { card: "basic", action: "dodge" }, aim: "none" };
  assert.equal(logic.suggestSchema.safeParse({ mode: "fight", characterId: "c", moves: [move] }).success, true);
  assert.equal(logic.suggestSchema.safeParse({ mode: "fight", characterId: "c", moves: [] }).success, false);
  assert.equal(logic.suggestSchema.safeParse({ mode: "fight", characterId: "c", moves: Array.from({ length: logic.SUGGEST_MAX_MOVES + 1 }, () => move) }).success, false);
  assert.equal(logic.suggestSchema.safeParse({ mode: "scene" }).success, true);
  assert.equal(logic.suggestSchema.safeParse({ characterId: "c" }).success, false);
});

// ---- the Hand's half ----

const card = (over) => ({
  id: "attack:longsword",
  type: "attack",
  name: "Longsword",
  cost: "action",
  range: "5 ft",
  dice: "1d8+3 slashing",
  roll: "+5 to hit",
  rules: "",
  resource: "",
  condition: "",
  target: "enemy",
  disabled: null,
  spent: false,
  compose: false,
  intent: { card: "attack", weapon: "Longsword" },
  ...over,
});
const chip = (id, name, kind) => ({ id, name, kind, note: "" });
const POOLS = {
  enemies: [chip("e1", "Goblin Boss", "enemy"), chip("e2", "Goblin", "enemy")],
  party: [chip("me", "Poppy", "self"), chip("s2", "Nyx", "ally")],
  dead: [chip("s3", "Old Tam", "ally")],
};
const HAND = [
  card({}),
  card({ id: "spell:cure wounds", type: "mend", name: "Cure Wounds", target: "ally", dice: "heals 1d8+3", roll: "", resource: "Slot 1 · 2/3", intent: { card: "spell", spell: "Cure Wounds", slotLevel: 1 } }),
  card({ id: "spell:revivify", type: "mend", name: "Revivify", target: "ally", takesTheDead: true, intent: { card: "spell", spell: "Revivify", slotLevel: 3 } }),
  card({ id: "basic:dodge", type: "basic", name: "Dodge", target: "none", dice: "", roll: "", intent: { card: "basic", action: "dodge" } }),
  card({ id: "feature:second wind", type: "feature", name: "Second Wind", cost: "bonus", target: "self", intent: { card: "feature", resourceId: "second_wind" } }),
  card({ id: "offhand:dagger", name: "Dagger", cost: "bonus", disabled: "You have used your bonus action.", spent: true }),
  card({ id: "rider:divine smite", type: "rider", name: "Divine Smite", cost: "rider", intent: { card: "rider", rider: "Divine Smite", slotLevel: 1 } }),
  card({ id: "reaction:shield", type: "ward", name: "Shield", cost: "reaction", target: "self", intent: { card: "reaction", feature: "Shield" } }),
  card({ id: "basic:end-turn", type: "basic", name: "End turn", cost: "free", target: "none", intent: { card: "basic", action: "end-turn" } }),
  card({ id: "feature:lay on hands", type: "mend", name: "Lay on Hands", target: "ally", compose: true, intent: { card: "feature", resourceId: "lay_on_hands" } }),
];

await test("The Hand asks about the cards that can be played now, each with the creatures it is offered.", () => {
  const moves = hand.suggestMoves(HAND, POOLS);
  assert.deepEqual(
    moves.map((move) => [move.id, move.aim, move.targets]),
    [
      ["attack:longsword", "enemy", ["e1", "e2"]],
      ["spell:cure wounds", "ally", ["me", "s2"]],
      ["spell:revivify", "ally", ["s3"]],
      ["basic:dodge", "none", []],
      ["feature:second wind", "self", []],
      ["feature:lay on hands", "ally", ["me", "s2"]],
      ["basic:end-turn", "none", []],
    ],
    "a spent card, a rider and a reaction are not moves to coach; End turn is, and goes last whatever seat it keeps",
  );
  assert.equal(moves[0].detail, "action; 1d8+3 slashing; +5 to hit");
  assert.equal(moves[1].detail, "action; heals 1d8+3; Slot 1 · 2/3");
  assert.deepEqual(moves[0].intent, { card: "attack", weapon: "Longsword" });
  assert.equal(logic.suggestSchema.safeParse({ mode: "fight", characterId: "me", moves }).success, true, "what the Hand sends is what the route takes");
});

await test("A card that needs a creature and is offered none is left out.", () => {
  const moves = hand.suggestMoves(HAND, { ...POOLS, enemies: [], dead: [] });
  assert.deepEqual(moves.map((move) => move.id), ["spell:cure wounds", "basic:dodge", "feature:second wind", "feature:lay on hands", "basic:end-turn"]);
});

await test("The Hand says what a card does and which creatures its roll meets at a disadvantage, as its aim bar would preview them.", () => {
  const edge = (over) => ({ cover: 0, flanking: false, adjacent: false, feet: 30, ...over });
  const pools = {
    enemies: [{ ...chip("e1", "Cultist", "enemy"), edge: edge({ adjacent: true, feet: 5, hostileBeside: true }) }, { ...chip("e2", "Scout", "enemy"), edge: edge({ hostileBeside: true }) }],
    party: [chip("me", "Pell", "self")],
    dead: [],
  };
  const bow = card({ id: "attack:shortbow", name: "Shortbow", melee: false, toHit: 5, damage: "1d6+3", shot: { reachFt: 0, normalFt: 80, longFt: 320, thrown: false } });
  const blade = card({ id: "attack:rapier", name: "Rapier", melee: true, toHit: 5, damage: "1d8+3" });
  const read = card({ id: "feature:insightful fighting", type: "feature", name: "Insightful Fighting", cost: "bonus", toHit: null, damage: null, intent: { card: "feature", resourceId: "insightful_fighting" } });
  const mend = card({ id: "spell:cure wounds", type: "mend", name: "Cure Wounds", target: "ally", toHit: null, damage: "1d8+3", heals: true, intent: { card: "spell", spell: "Cure Wounds", slotLevel: 1 } });
  const moves = hand.suggestMoves([bow, blade, read, mend], pools);
  const of = (id) => moves.find((move) => move.id === id);
  assert.deepEqual(of("attack:shortbow").hard, ["e1", "e2"], "a bow with an enemy at the elbow rolls at a disadvantage against everyone");
  assert.deepEqual(of("attack:rapier").hard, []);
  const down = { ...pools, enemies: [{ ...pools.enemies[0], conditions: ["prone"] }] };
  assert.deepEqual(hand.suggestMoves([blade], down)[0].easy, ["e1"], "a blade on the prone creature beside them rolls with advantage");
  assert.equal(of("attack:shortbow").effect, "damage");
  assert.equal(of("feature:insightful fighting").effect, "none");
  assert.deepEqual(of("feature:insightful fighting").hard, [], "a card with no roll to hit has no odds to tell");
  assert.equal(of("spell:cure wounds").effect, "heal");
  assert.equal(logic.suggestSchema.safeParse({ mode: "fight", characterId: "me", moves }).success, true);
});

await test("End turn is shown, never played for the player: it cannot be taken back.", () => {
  const [shown] = hand.resolvePicks([{ cardId: "basic:end-turn", targetId: null, why: "" }], HAND, POOLS);
  assert.equal(shown.card.id, "basic:end-turn");
  assert.equal(shown.ready, false);
});

await test("A pick is shown only while its card can still be played at a creature still offered; a card that needs finishing is not sent for the player.", () => {
  const picks = [
    { cardId: "attack:longsword", targetId: "e2", why: "a" },
    { cardId: "offhand:dagger", targetId: "e1", why: "spent since" },
    { cardId: "spell:cure wounds", targetId: "gone", why: "fell since" },
    { cardId: "feature:second wind", targetId: null, why: "b" },
    { cardId: "feature:lay on hands", targetId: "s2", why: "c" },
    { cardId: "nothing", targetId: null, why: "d" },
  ];
  const shown = hand.resolvePicks(picks, HAND, POOLS);
  assert.deepEqual(
    shown.map((entry) => [entry.card.id, entry.target?.id ?? null, entry.ready]),
    [
      ["attack:longsword", "e2", true],
      ["feature:second wind", null, true],
      ["feature:lay on hands", "s2", false],
    ],
  );
});

await test("A suggested card wears one mark: its place among the picks, the creature it was picked for, and why.", () => {
  const shown = hand.resolvePicks(
    [
      { cardId: "spell:cure wounds", targetId: "s2", why: "Nyx is dying." },
      { cardId: "attack:longsword", targetId: "e1", why: "The boss is nearly down." },
      { cardId: "attack:longsword", targetId: "e2", why: "Or the other one." },
      { cardId: "basic:dodge", targetId: null, why: "" },
    ],
    HAND,
    POOLS,
  );
  const marks = hand.suggestionMarks(shown);
  assert.deepEqual([...marks], [
    ["spell:cure wounds", { rank: 1, targetId: "s2", why: "Nyx is dying." }],
    ["attack:longsword", { rank: 2, targetId: "e1", why: "The boss is nearly down." }],
    ["basic:dodge", { rank: 4, targetId: null, why: "" }],
  ], "a card picked for two creatures keeps the better pick's mark");
  assert.equal(hand.suggestionMarks([]).size, 0);
});

// ---- the table ----

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const kit = await combatKit(world);
const kara = world.addHero({ name: "Kara", class: "fighter", level: 3, maxHp: 30, abilities: { str: 16 }, proficiencies: { ...TRAINED, skills: ["Athletics", "Perception"] }, background: "Soldier", equipment: [{ name: "Longsword", qty: 1, equipped: true }] });
const iris = world.addHero({ name: "Iris", class: "wizard", level: 3, maxHp: 20, abilities: { int: 16 }, equipment: [{ name: "Dagger", qty: 1 }] });

const SWING = { card: "attack", weapon: "Longsword" };
async function stage() {
  await kit.endFight();
  await kit.fight(2);
  const [near, far] = world.enemies();
  kit.place(kara.id, 2, 2);
  kit.place(near.id, 2, 3);
  kit.place(iris.id, 3, 2);
  kit.giveTurn(kara.id);
  const names = new Map(activePublicEncounter(world.campaignId).enemies.map((enemy) => [enemy.id, enemy.name]));
  return { near, far, nearName: names.get(near.id), farName: names.get(far.id) };
}
const fightMoves = (near, far) => [
  { id: "attack:longsword", name: "Longsword", detail: "action; 1d8+3 slashing; +5 to hit", intent: SWING, aim: "enemy", targets: [near.id, far.id] },
  { id: "basic:dodge", name: "Dodge", detail: "action", intent: { card: "basic", action: "dodge" }, aim: "none", targets: [] },
  { id: "reaction:shield", name: "Shield", detail: "reaction", intent: { card: "reaction", feature: "Shield" }, aim: "self", targets: [] },
];
// Read as the route reads a posted body, so a move has what the schema gives it.
const posted = (characterId, moves) => logic.suggestSchema.parse({ mode: "fight", characterId, moves });
const ask = (moves, signal) => suggestFightMoves(world.campaign(), kara.userId, posted(kara.id, moves), signal);
const until = async (done, label) => {
  const end = Date.now() + 10_000;
  while (!done()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};
const picks = (list) => reply({ text: JSON.stringify({ picks: list }) });
// A turn's stand-in on the GM's queue: work that holds the queue until let go.
function gmAtWork() {
  let release = () => {};
  const gate = new Promise((resolve) => (release = resolve));
  const job = enqueueDmJob(world.campaignId, () => gate);
  return { finish: () => (release(), job) };
}

await test("In a fight the coach is shown only the creatures a card reaches from where the hero stands, and its pick comes back as that card and that creature.", async () => {
  const { near, far, nearName, farName } = await stage();
  model.script([picks([{ move: 1, target: 1, why: "It is right beside you." }, { move: 2, target: null, why: "Stay on your feet." }])]);
  const answer = await ask(fightMoves(near, far));
  assert.deepEqual(answer, {
    mode: "fight",
    picks: [
      { cardId: "attack:longsword", targetId: near.id, why: "It is right beside you." },
      { cardId: "basic:dodge", targetId: null, why: "Stay on your feet." },
    ],
  });
  assert.equal(model.requests.length, 1, "one model call");
  const [request] = model.requests;
  assert.equal(request.tools, undefined, "the coach is offered no tools");
  const data = request.messages[1].content;
  assert.match(data, /1\. Longsword: action; 1d8\+3 slashing; \+5 to hit\. Takes one of: 1\./);
  assert.ok(data.includes(`1. ${nearName} (enemy): `), data);
  assert.ok(nearName === farName || !data.includes(farName), "an enemy out of reach is not offered");
  assert.equal((data.match(/\(enemy\)/g) ?? []).length, 1, `only the enemy in reach is listed: ${data}`);
  assert.doesNotMatch(data, /Shield/, "a reaction is not a move to coach");
  assert.match(data, /\[you\] Kara: 30\/30 hit points/);
  assert.doesNotMatch(data, new RegExp(`${nearName}[^\\n]*\\d+\\/\\d+`), "an enemy is told by its health word, never its numbers");
  assert.ok(new RegExp(`1\\. ${nearName} \\(enemy\\): [^\\n]*next to you`).test(data), `how far the enemy stands is told as the board shows it: ${data}`);
  assert.match(data, /\[this turn\] Nothing used yet\. \d+ ft of movement left\./);
});

await test("The Hand's word on a card goes to the coach only for the creatures the engine kept, and End turn is listed last.", async () => {
  const { near, far } = await stage();
  kit.setEnemy(near.id, { conditions: ["frightened"] });
  model.script([picks([{ move: 3, target: null, why: "Done." }, { move: 1, target: 1, why: "Swing." }])]);
  const moves = [
    { id: "basic:end-turn", name: "End turn", detail: "free", intent: { card: "basic", action: "end-turn" }, aim: "none", targets: [] },
    { ...fightMoves(near, far)[0], effect: "damage", hard: [near.id, far.id], easy: [] },
    fightMoves(near, far)[1],
    { id: "gear:unequip:longsword", name: "Stow a weapon", detail: "free; Longsword", intent: { card: "gear", action: "unequip" }, aim: "none", targets: [] },
  ];
  const answer = await ask(moves);
  const data = model.requests[0].messages[1].content;
  assert.doesNotMatch(data, /Stow a weapon/, "putting a weapon away is never the coach's to suggest");
  assert.match(data, /1\. Longsword: [^\n]*Deals damage\. Takes one of: 1\. At a disadvantage against: 1\./);
  assert.match(data, /3\. End turn: finishes the turn/);
  assert.deepEqual(answer.picks.map((pick) => pick.cardId), ["attack:longsword"], "End turn ranked first with the action unused is dropped, not played");
});

await test("With nothing left but End turn, End turn is the suggestion and no model is asked.", async () => {
  const { far } = await stage();
  model.script([]);
  const answer = await ask([
    { id: "attack:longsword", name: "Longsword", detail: "", intent: SWING, aim: "enemy", targets: [far.id] },
    { id: "basic:end-turn", name: "End turn", detail: "free", intent: { card: "basic", action: "end-turn" }, aim: "none", targets: [] },
  ]);
  assert.deepEqual(answer, { mode: "fight", picks: [{ cardId: "basic:end-turn", targetId: null, why: "" }] });
  assert.equal(model.requests.length, 0);
});

await test("The same state asked again is answered from the last answer: no second model call.", async () => {
  const { near, far } = await stage();
  model.script([picks([{ move: 1, target: 1, why: "First." }]), picks([{ move: 2, why: "Second." }])]);
  const first = await ask(fightMoves(near, far));
  const second = await ask(fightMoves(near, far));
  assert.deepEqual(second, first);
  assert.equal(model.requests.length, 1);
});

await test("A pick of something that was not offered gives no suggestion, not a guess.", async () => {
  const { near, far } = await stage();
  kit.setEnemy(near.id, { conditions: ["prone"] });
  model.script([picks([{ move: 7, target: 1, why: "Invented." }])]);
  const answer = await ask(fightMoves(near, far));
  assert.equal(answer.status, 502);
  assert.match(answer.error, /No suggestion came back/);
});

await test("Only the player whose turn it is may ask, and only for the character whose turn it is.", async () => {
  const { near, far } = await stage();
  model.script([]);
  const other = await suggestFightMoves(world.campaign(), iris.userId, posted(iris.id, fightMoves(near, far)));
  assert.deepEqual(other, { error: "It is not your turn.", status: 409 });
  const wrong = await suggestFightMoves(world.campaign(), kara.userId, posted(iris.id, fightMoves(near, far)));
  assert.equal(wrong.status, 409);
  assert.equal(model.requests.length, 0, "nobody was asked");
});

await test("With nothing the engine would take, nobody is asked.", async () => {
  const { far } = await stage();
  model.script([]);
  const answer = await ask([{ id: "attack:longsword", name: "Longsword", detail: "", intent: SWING, aim: "enemy", targets: [far.id] }]);
  assert.deepEqual(answer, { error: "Nothing in your hand can be played right now.", status: 409 });
  assert.equal(model.requests.length, 0);
});

await test("While the GM is at work on the table the coach is not asked.", async () => {
  const { near, far } = await stage();
  kit.setEnemy(near.id, { conditions: ["restrained"] });
  model.script([]);
  const turn = gmAtWork();
  assert.ok(dmQueueDepth(world.campaignId) > 0);
  const answer = await ask(fightMoves(near, far));
  await turn.finish();
  assert.equal(answer.status, 409);
  assert.match(answer.error, /Game Master is at work/);
  assert.equal(model.requests.length, 0);
});

await test("An ask under way is let go the moment a turn begins, and it never counted as a turn's call on the storyteller's own server.", async () => {
  const { near, far } = await stage();
  kit.setEnemy(near.id, { conditions: ["blinded"] });
  assert.equal(await helperSharesLocalNarrator(world.campaign().settings), true, "the fake narrator is on this machine with no helper of its own");
  const slow = held(picks([{ move: 1, target: 1, why: "Too late." }]));
  model.script([slow.entry]);
  const pending = ask(fightMoves(near, far));
  await until(() => model.requests.length === 1, "the coach's call to reach the model");
  assert.equal(interactiveInFlight(storyRouteKey(world.campaign().settings)), 0, "the call does not stop the next turn's warm-up");
  const turn = gmAtWork();
  const answer = await pending;
  slow.release();
  await turn.finish();
  assert.equal(answer.status, 409, JSON.stringify(answer));
  assert.match(answer.error, /Game Master is at work/);
});

await test("An ask its player lets go of (they played a card) ends the model call with the request.", async () => {
  const { near, far } = await stage();
  kit.setEnemy(near.id, { conditions: ["poisoned"] });
  const slow = held(picks([{ move: 1, target: 1, why: "Unread." }]));
  model.script([slow.entry]);
  const controller = new AbortController();
  const pending = ask(fightMoves(near, far), controller.signal);
  await until(() => model.requests.length === 1, "the coach's call to reach the model");
  controller.abort();
  const answer = await pending;
  slow.release();
  assert.equal(answer.status, 409);
  // Nothing was kept for the state: the next ask is a new one.
  model.script([picks([{ move: 1, target: 1, why: "Asked again." }])]);
  const again = await ask(fightMoves(near, far));
  assert.equal(again.picks?.[0]?.why, "Asked again.");
});

await test("A helper model on another address is no part of the storyteller's server.", async () => {
  const settings = { ...world.campaign().settings, utilityProvider: "custom", utilityModel: "helper", utilityBaseUrl: "https://helper.example/v1" };
  assert.equal(await helperSharesLocalNarrator(settings), false);
});

await test("Out of a fight the coach reads the character and the chronicle the table reads, and its drafts come back as words for the box.", async () => {
  await kit.endFight();
  world.say("dm", "Nenna wipes down the bar and will not look at the empty cot by the hearth.");
  world.say("player", "I sit down by the fire.", kara);
  model.script([reply({ text: JSON.stringify({ ideas: [{ label: "Ask about the cot", text: "I ask Nenna who used to sleep in the empty cot." }, { label: "Keep watch", text: "I take a seat where I can see the door." }] }) })]);
  const answer = await suggestSceneIdeas(world.campaign(), kara.userId, { characterId: kara.id });
  assert.deepEqual(answer, {
    mode: "scene",
    ideas: [
      { label: "Ask about the cot", text: "I ask Nenna who used to sleep in the empty cot." },
      { label: "Keep watch", text: "I take a seat where I can see the door." },
    ],
  });
  const data = model.requests[0].messages[1].content;
  assert.match(data, /\[you\] Kara, level 3 human fighter; background: Soldier; good at: Athletics, Perception\./);
  assert.match(data, /GM: Nenna wipes down the bar/);
  assert.match(data, /Kara: I sit down by the fire\./);
  const sections = data.match(/^\[[a-z ]+\]/gm);
  assert.deepEqual(sections, ["[you]", "[story]"], "nothing but the character and the chronicle is read");
  // Asked again with nothing new said, it is the same answer and no call.
  const again = await suggestSceneIdeas(world.campaign(), kara.userId, { characterId: kara.id });
  assert.deepEqual(again, answer);
  assert.equal(model.requests.length, 1);
});

await test("Scene ideas are not offered in a fight, nor before the story has begun.", async () => {
  await stage();
  model.script([]);
  const fighting = await suggestSceneIdeas(world.campaign(), kara.userId, {});
  assert.equal(fighting.status, 409);
  const quiet = await openWorld({ gameSettings: { ttsEnabled: false } });
  model.pointAt(quiet);
  const hero = quiet.addHero({ name: "Aerin" });
  const early = await suggestSceneIdeas(quiet.campaign(), hero.userId, {});
  assert.deepEqual(early, { error: "Suggestions wait for the story to begin.", status: 409 });
  assert.equal(model.requests.length, 0);
});

await test("The route refuses a body it cannot read, in the asker's words, before anything is asked.", async () => {
  await kit.endFight();
  world.signIn(world.owner);
  model.script([]);
  const { POST } = await world.route("campaigns/[campaignId]/suggest");
  const response = await POST(new Request(`http://test/api/campaigns/${world.campaignId}/suggest`, { method: "POST", body: JSON.stringify({ mode: "fight", characterId: kara.id, moves: [] }) }), { params: Promise.resolve({ campaignId: world.campaignId }) });
  assert.equal(response.status, 400);
  assert.equal(typeof (await response.json()).error, "string");
  assert.equal(model.requests.length, 0);
});

model.close();
world.close();
finish();
