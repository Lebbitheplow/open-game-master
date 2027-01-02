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
//   - how far off, who is unnoticed, who is sprung on and the ground are read
//     by the same question and reach the board (player report, 2026-12-31: a
//     shot from 120 feet opened at 20, in a closed room, the sneak forgotten);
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
import { HEROES, kitOf, OPENING_CASES, PLACEMENT_CASES } from "./lib/placement-cases.mjs";

const { test, finish } = suite("test-fight-placement");
const logic = await import("../src/lib/dm/fight-placement-logic.ts");
const { foesFartherOff } = await import("../src/lib/dm/foes-farther-logic.ts");
const { placementQuestion, readOpening, readPlacement, saidInStory, storyThatFits, withPlacement, saysWhoIsApart, foesOf, STORY_CHARS, PLACEMENT_PROMPT_START } = logic;

const catalog = await import("../src/lib/ambience/catalog.ts");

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

await test("Every hero of the scorer's cases carries what the story puts in their hands, so a refused attack is the app's doing.", () => {
  const THINGS = [
    [/\b(?:axe|ascia)\b/i, /axe/i],
    [/\bshield\b/i, /^shield$/i],
    [/\bmace\b/i, /^mace$/i],
    [/\b(?:knife|dagger|stab)\b/i, /^(?:dagger|shortsword)$/i],
    [/\bcrossbow\b/i, /^crossbow/i],
    [/(?<!cross)\b(?:bow|longbow|arrow|shoot|loose|disparo|schieße)\b/i, /^longbow$/i],
    [/\b(?:sword|blade|spada|Schwert)\b/i, /^longsword$/i],
    [/\b(?:shortsword|kurzschwert|espada corta|épée courte)\b/i, /^shortsword$/i],
  ];
  // What a passage puts in one hero's hands, by their name.
  const HELD = [[/(\w+)'s lamp\b|(\w+) holds the lamp/, /^lamp$/i], [/(\w+)'s lantern/, /^lantern/i], [/(\w+) kneels behind the chimney with the crossbow/, /^crossbow/i], [/(\w+) has stayed up on the rim with the longbow/, /^longbow$/i]];
  const has = (name, item) => kitOf(name).some((each) => item.test(each.name));
  let checked = 0;
  for (const { id, story } of [...PLACEMENT_CASES, ...OPENING_CASES]) {
    for (const [who, words] of story) {
      for (const [said, item] of who === "GM" ? [] : THINGS) if (said.test(words)) assert.ok((checked += 1) && has(who, item), `${id}: ${who} says "${words}"`);
      for (const [said, item] of who === "GM" ? HELD : []) {
        const name = said.exec(words)?.slice(1).find(Boolean);
        if (HEROES.includes(name)) assert.ok((checked += 1) && has(name, item), `${id}: ${words}`);
      }
    }
  }
  assert.ok(checked >= 40, String(checked));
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

const QUOTED = "the trapdoor drops shut behind them";
const opening = (said, over = {}, placement = NOBODY) => readOpening(JSON.stringify({ apart: [], ...said }), scene(over), placement);
const STILL = { feet: null, farther: [], onTheirOwn: [], foesFarther: [], unseen: [], noticed: [], foeGroups: [], allUnseen: false, sprungOn: false, light: null, room: null, scene: null };
const byName = (names, quote) => Object.fromEntries(names.map((name) => [name, quote]));
const each = (...list) => list.map(([name, feet]) => ({ name, ...(feet ? { feet } : {}), quote: QUOTED }));

await test("The question asks how the fight opens too, and an answer without it changes nothing.", () => {
  const [system] = placementQuestion(scene());
  for (const field of ["distance", "farther", "to_others", "on_their_own", "enemy_groups", "unseen", "ambush", "ground", "land"]) assert.match(system.content, new RegExp(`- "${field}": [\\s\\S]*"${field}":`));
  assert.deepEqual(opening({}), STILL);
  assert.deepEqual(opening({ distance: null, farther: null, unseen: "Bram", ambush: null, ground: 4, land: null }), STILL);
  assert.deepEqual(readOpening("no idea", scene(), NOBODY), STILL);
});

await test("The distance: the words' own, in feet; an archer's is the archer's; a few steps back is not farther.", () => {
  const distance = (feet) => ({ distance: { feet, quote: QUOTED } });
  assert.equal(opening(distance(120)).feet, 120);
  assert.equal(opening(distance("120")).feet, 120);
  assert.equal(opening(distance(9_000)).feet, 600);
  for (const feet of [null, 0, -5, "far"]) assert.equal(opening(distance(feet)).feet, null);
  assert.equal(opening({ distance: { feet: 120, quote: "a mile off across the moor" } }).feet, null, "words nobody wrote");
  const roof = opening({ ...distance(10), farther: each(["Avery", 150]) });
  assert.deepEqual([roof.feet, roof.farther], [10, [{ who: "avery", feet: 150 }]]);
  assert.deepEqual(opening({ ...distance(120), farther: each(["Cora", 130]) }).farther, [], "a few steps behind");
  const only = opening({ ...distance(100), farther: each(["Avery", 100]) });
  assert.deepEqual([only.feet, only.farther], [null, [{ who: "avery", feet: 100 }]], "the one distance told is the archer's");
  const all = opening({ farther: each(["Avery", 100], ["Bram", 100], ["Cora", 180]) });
  assert.deepEqual([all.feet, all.farther], [100, [{ who: "cora", feet: 180 }]]);
});

await test("A second group of enemies: well behind the nearest, in the story's words, and never without them.", () => {
  const boat = (feet, over = {}) => ({ who: "the guards in the boat", count: 2, feet, quote: QUOTED, ...over });
  const read = (list, feet = 25) => opening({ distance: { feet, quote: QUOTED }, enemy_groups: list }).foesFarther;
  assert.deepEqual(read([boat(90)]), [{ who: "the guards in the boat", count: 2, feet: 90 }]);
  assert.deepEqual(read([boat(90, { count: null })]), [{ who: "the guards in the boat", feet: 90 }]);
  assert.deepEqual(read([boat(40), boat(90, { quote: "a boat nobody told of anywhere" }), boat(null), boat(90, { who: 3 }), null]), [], "a few steps behind, made up, or no answer");
  assert.equal(opening({ distance: { feet: 90, quote: QUOTED }, enemy_groups: [boat(90)] }).feet, 90, "the only group told keeps its distance");
  assert.deepEqual(withPlacement({}, NOBODY, opening({ distance: { feet: 25, quote: QUOTED }, enemy_groups: [boat(90)] })).foesFarther, [{ who: "the guards in the boat", count: 2, feet: 90 }]);
});

await test("Somebody on their own: a hero or an NPC beside them, well away, and never with nobody left to be away from.", () => {
  const people = [...scene().people, { id: "mirel", name: "Mirel", hero: false }];
  const read = (extra, feet = 40) => readOpening(JSON.stringify({ apart: [], distance: { feet, quote: QUOTED }, ...extra }), scene({ people }), NOBODY);
  const own = (name, others, foes = null, quote = QUOTED) => ({ name, from_others: others, from_enemies: foes, quote });
  const list = (...entries) => read({ on_their_own: entries }).onTheirOwn;
  assert.deepEqual(list(own("Mirel", 100, 10), own("Bram", 80)), [{ who: "mirel", others: 100, foes: 10 }, { who: "bram", others: 80, foes: null }]);
  assert.deepEqual(list(own("Mirel", 15), own("Cora", 90, 10, "words that nobody ever wrote"), own("Nobody", 90), null), [], "a few steps, made up, a stranger");
  assert.deepEqual(list(own("Bram", null)), [{ who: "bram", others: 50, foes: null }], "away, with no number told");
  assert.deepEqual(list(...HEROES.map((name) => own(name, 80))).map((each) => each.who).length, HEROES.length - 1, "one of them is who the rest are away from");
  const roof = read({ farther: [{ name: "Mirel", feet: 150, quote: QUOTED }, { name: "Bram", feet: 120, quote: QUOTED }], on_their_own: [own("Bram", 90)] });
  assert.deepEqual([roof.farther, roof.onTheirOwn], [[{ who: "bram", feet: 120 }], [{ who: "mirel", others: null, foes: 150 }]], "farther back is farther back, for an NPC as well");
  assert.equal(read({ on_their_own: [own("Mirel", 100, 5)] }, 5).feet, null, "five feet is how near she is to them, and the party is a hundred from her");
  assert.equal(read({ on_their_own: [own("Bram", 80, 40)] }, 40).feet, 40, "forty feet from either");
  const archer = read({ on_their_own: [own("Bram", 140, 150)] }, 10);
  assert.deepEqual([archer.farther, archer.onTheirOwn], [[{ who: "bram", feet: 150 }], []], "a hero alone far behind the rest is the archer on the roof");
  const beside = read({ on_their_own: [own("Mirel", 100, 10)], farther: HEROES.map((name) => ({ name, feet: 100, quote: QUOTED })) }, 10);
  assert.deepEqual([beside.feet, beside.farther], [100, []], "the party's distance is its own, not that of the one by the enemies");
  assert.deepEqual(withPlacement({ absent: ["bram"] }, NOBODY, read({ on_their_own: [own("Mirel", 100, 10), own("Bram", 80)] })).onTheirOwn, [{ who: "mirel", others: 100, foes: 10 }]);
});

await test("Which creatures that group is: by the words of their names, the last of the list when nothing else tells, and never all of them.", () => {
  const rows = (...names) => names.map((name, index) => ({ id: String(index), names: [name, "guard"] }));
  const far = (list, ...groups) => [...foesFartherOff(list, groups)];
  const two = { who: "the two guards in the boat", count: 2, feet: 90 };
  assert.deepEqual(far(rows("Dock Guard 1", "Dock Guard 2", "Boat Guard 1", "Boat Guard 2"), two), [["2", 90], ["3", 90]]);
  assert.deepEqual(far(rows("Boat Guard 1", "Boat Guard 2", "Scribe"), two), [["0", 90], ["1", 90]], "wherever they stand in the list");
  assert.deepEqual(far(rows("Guard 1", "Guard 2", "Guard 3", "Guard 4"), two), [["2", 90], ["3", 90]]);
  assert.deepEqual(far(rows("Guardia della barca 1", "Scrivano"), { who: "le guardie sulla barca", feet: 60 }), [["0", 60]]);
  assert.deepEqual(far(rows("Guard 1", "Guard 2"), two), [], "all of them far off is nobody farther");
  assert.deepEqual(far([{ id: "a", names: ["Ogre"] }, { id: "b", names: ["Wolf"] }], two), [], "nobody of that name");
});

await test("Unseen: only heroes at the fight, all of them or some; enemies who spring on them have seen them.", () => {
  assert.deepEqual(opening({ unseen: { ...byName(["Avery", "Mira"], QUOTED), Bram: null, Cora: "words that nobody ever wrote" } }), { ...STILL, unseen: ["avery"] });
  assert.equal(opening({ unseen: byName(HEROES, QUOTED) }).allUnseen, true);
  const below = { ...NOBODY, door: ["bram"] };
  assert.deepEqual(opening({ unseen: byName(HEROES, QUOTED) }, {}, below), { ...STILL, unseen: ["avery", "cora"], allUnseen: true });
  for (const ambush of [{ quote: QUOTED }, QUOTED]) assert.deepEqual(opening({ ambush, unseen: byName(["Avery"], QUOTED) }), { ...STILL, sprungOn: true });
  assert.equal(opening({ ambush: { quote: "goblins leap from the thatch" } }).sprungOn, false);
});

await test("The ground: named only where it is plainly not the place's own.", () => {
  const ground = (said, land, bed, building = false) => opening({ ground: said, land }, { bed, building }).scene;
  // Out of the inn, into the yard; the wood outside the town; the hill the shrine stands on.
  assert.equal(ground("outdoors", "street", "tavern"), "plains");
  assert.equal(ground("outdoors", "forest", "temple"), "forest");
  assert.equal(ground("outdoors", "forest", "town"), "forest");
  assert.equal(ground("indoors", null, "harbour"), "tavern_quiet");
  assert.equal(ground("underground", null, "forest"), "dungeon");
  assert.equal(ground("outdoors", "snow", null), "tundra");
  assert.equal(ground("underground", null, null), "dungeon");
  // As the place has it, or near enough.
  for (const [said, land, bed] of [["indoors", null, "crypt"], ["underground", null, "tavern"], ["outdoors", "field", "forest"], ["outdoors", "field", null], ["outdoors", "street", "town"], ["outdoors", "shore", "ship"], ["outdoors", "field", "tundra"], [undefined, "forest", "tavern"]]) assert.equal(ground(said, land, bed), null, `${said} ${land} at ${bed}`);
  // With the party in a building the board is the ground outside it.
  assert.equal(ground("indoors", null, "town", true), null);
  assert.equal(ground("outdoors", "forest", "tavern", true), "forest");
  const { sceneIds } = catalog;
  for (const land of ["forest", "swamp", "shore", "mountain", "snow", "desert", "ruins", "street"]) assert.ok(sceneIds().includes(ground("outdoors", land, "tavern")), land);
  for (const said of ["indoors", "underground"]) assert.ok(sceneIds().includes(ground(said, null, null)), said);
});

await test("The call as it goes on: what it says itself stands, and one hero hidden among others in plain sight is no ambush.", () => {
  const read = (over) => ({ ...STILL, ...over });
  const all = read({ unseen: ["a", "b"], allUnseen: true });
  const one = read({ unseen: ["a"] });
  const on = (args, how, placement = NOBODY) => withPlacement(args, placement, how);
  assert.deepEqual(on({ x: 1 }, STILL), { x: 1 });
  assert.deepEqual(on({}, all), { ambush: "party", unseen: ["a", "b"] });
  assert.deepEqual(on({}, one), { unseen: ["a"] });
  assert.deepEqual(on({ ambush: "party" }, one), { unseen: ["a"] });
  assert.deepEqual(on({ ambush: "party" }, STILL), { ambush: "party" }, "the narrator's word, with nothing read against it");
  assert.deepEqual(on({ ambush: "enemies" }, all), { ambush: "enemies" }, "enemies it has only now thought of");
  assert.deepEqual(on({ ambush: "enemies" }, read({ feet: 70 })), { distanceFeet: 70 }, "enemies the story has in plain sight, seventy feet off, sprang on nobody");
  assert.deepEqual(on({ ambush: "enemies", surprised: "party" }, read({ feet: 70 })), { ambush: "enemies", surprised: "party", distanceFeet: 70 });
  // Who notices them springing out is rolled, hero by hero (encounter-tools.ts).
  assert.deepEqual(on({ surprised: "party" }, read({ sprungOn: true })), { surprised: "party", ambush: "enemies" });
  assert.deepEqual(on({ surprised: "enemies" }, all), { surprised: "enemies", unseen: ["a", "b"] });
  assert.deepEqual(on({}, read({ sprungOn: true, feet: 5 })), { ambush: "enemies", distanceFeet: 5 });
  assert.deepEqual(on({ distanceFeet: 60, scene: "forest" }, read({ feet: 120, scene: "plains" })), { distanceFeet: 60, scene: "forest" });
  assert.deepEqual(on({ distanceFeet: null }, read({ feet: 120, scene: "plains" })), { distanceFeet: 120, scene: "plains" });
  // Nobody the call itself keeps away is hidden or hanging back at it.
  assert.deepEqual(on({ absent: ["a"] }, read({ unseen: ["a"], farther: [{ who: "a", feet: 90 }, { who: "b", feet: 90 }] })), { absent: ["a"], farther: [{ who: "b", feet: 90 }] });
});

// ---- the engine -------------------------------------------------------------------

const world = await openWorld({ campaign: { maxPlayers: 12 }, gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const { placeFighters, appPlacesFighters, startPlacing } = await import("../src/lib/dm/fight-placement.ts");
const { getActiveEncounter } = await import("../src/lib/db/encounters.ts");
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
  // Twice: on a busy machine a line of the turn before can land after the question
  // sent ahead, and the call then asks its own.
  model.placement([apart, apart]);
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

const { getBattleMapForEncounter, listTokens } = await import("../src/lib/db/battle-maps.ts");
const { tilesBetweenSides, sceneTheme } = await import("../src/lib/battlemap/generate.ts");
const { getCurrentLocation, setLocationLinks, upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const board = () => {
  const map = getBattleMapForEncounter(world.encounter().id);
  const tokens = listTokens(map.id);
  const foes = tokens.filter((token) => token.kind === "enemy");
  return { map, feetOf: (hero) => tilesBetweenSides([tokens.find((token) => token.refId === hero.id)], foes) * 5 };
};
const isHidden = (hero) => world.sheet(hero.id).conditions.includes("hidden");
// Opened by an agent's own door, which stops as the fight opens: a whole turn
// plays on, and the board with it.
// `answered`: what this turn's calls were told before this one.
const openedWith = async (said, call_ = { name: "start_encounter", args: OPENS }, { answered = [], refused = false } = {}) => {
  await kit.endFight();
  fresh();
  model.placement([said]);
  world.dice(...Array(30).fill(18));
  const out = await invokeEngine(world.campaign(), { kind: "ai", turnId: aiTurn(answered.map((content) => ({ role: "tool", tool_call_id: "c", content }))).id }, call_);
  world.clearDice();
  assert.equal(out.ok === false, refused, JSON.stringify(out));
  return refused ? out : out.result;
};

await test("The player's own opening: a sneak from 120 feet in the open. The board holds it, the sneak counts, and one roll decides it.", async () => {
  upsertCurrentLocation({ campaignId: world.campaignId, name: "The Hill Shrine" });
  setLocationLinks(getCurrentLocation(world.campaignId).id, { ambience: { bed: "temple", music: "" } });
  const everyone = byName(HEROES, QUOTE);
  const told = await openedWith({ distance: { feet: 120, quote: QUOTE }, unseen: everyone, ground: "outdoors", land: "field" });
  const { map, feetOf } = board();
  assert.equal(Math.min(...[avery, bram, cora].map(feetOf)), 120);
  assert.equal(sceneTheme("temple"), "interior");
  assert.equal(map.theme, "field", "an indoor board for a fight on the hill");
  assert.ok(map.width >= 30);
  assert.match(told.ambush, /The party's Stealth: .*surprised/);
  assert.ok([avery, bram, cora].every(isHidden), told.startsHidden);
});

await test("One archer far behind and unnoticed, the others face to face: each stands at their own distance, and only the archer is hidden.", async () => {
  const told = await openedWith({ distance: { feet: 10, quote: QUOTE }, farther: [{ name: "Avery", feet: 150, quote: QUOTE }], unseen: byName(["Avery"], QUOTE), ground: "outdoors", land: "field" }, { name: "start_encounter", args: { ...OPENS, ambush: "party" } });
  const { feetOf } = board();
  assert.equal(feetOf(avery), 150);
  assert.equal(Math.min(feetOf(bram), feetOf(cora)), 10);
  assert.equal(told.ambush, undefined, "a surprise with two of them in plain sight");
  assert.match(told.distance, /Avery stands farther back, 150 feet from the nearest enemy/);
  assert.deepEqual([avery, bram, cora].map(isHidden), [true, false, false]);
  assert.match(told.startsHidden, /Avery starts the fight hidden/);
});

await test("Guards on the dock and guards still out in the boat: each group at its own distance, in the open, in the dark and under a roof, whatever the seed.", async () => {
  const roster = { enemies: [{ monster: "guard", name: "Boat Guard", count: 2 }, { monster: "commoner", name: "Scribe" }, { monster: "guard", name: "Dock Guard", count: 2 }], summary: "Steel on the dock" };
  const boat = { who: "the two guards in the boat", count: 2, quote: QUOTE };
  for (const [near, off, extra] of [[25, 90, { ground: "outdoors", land: "shore" }], [10, 200, { ground: "outdoors", light: { level: "dark", quote: QUOTE } }], [15, 60, { ground: "indoors" }], [25, 90, { ground: "outdoors", farther: [{ name: "Avery", feet: 120, quote: QUOTE }] }]]) {
    for (let seed = 0; seed < 4; seed += 1) {
      const told = await openedWith({ distance: { feet: near, quote: QUOTE }, enemy_groups: [{ ...boat, feet: off }], ...extra }, { name: "start_encounter", args: roster });
      const tokens = listTokens(getBattleMapForEncounter(world.encounter().id).id);
      const heroes = tokens.filter((token) => token.kind === "pc" && !(extra.farther && token.refId === avery.id));
      const feetTo = (name) => tokens.filter((token) => token.kind === "enemy" && token.name.startsWith(name)).map((token) => tilesBetweenSides(heroes, [token]) * 5);
      const where = `${near}/${off} ${JSON.stringify(extra)} ${feetTo("Boat")} ${feetTo("Dock")} ${feetTo("Scribe")}`;
      assert.equal(Math.min(...feetTo("Dock"), ...feetTo("Scribe")), near, where);
      assert.equal(feetTo("Boat").length, 2);
      assert.ok(feetTo("Boat").every((feet) => Math.abs(feet - off) <= 5), where);
      assert.equal(new Set(tokens.map((token) => `${token.x},${token.y}`)).size, tokens.length, "one square each");
      assert.match(told.distance, /Boat Guard 1.* stands? farther off, \d+ feet from the party/);
    }
  }
});

await test("A weak model's flat call opens as the words say as well.", async () => {
  assert.ok(await opened({ distance: { feet: 150, quote: QUOTE }, ground: "outdoors" }, call("start_encounter", { monster: "goblin", count: 2 })));
  assert.equal(board().map.width, 39);
  assert.equal(board().map.theme, "field");
  await kit.endFight();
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

await test("A hero behind a shut door is no part of the party's ambush: only those who lie in wait roll Stealth for it.", async () => {
  const told = await openedWith({ apart: [{ name: "Bram", how: "door", quote: QUOTE }], unseen: byName(["Avery", "Cora"], QUOTE) });
  assert.match(told.ambush, /^The party's Stealth: \d+, \d+\./);
});

await test("The log of a long fight does not push the story out of the question: who went below before it is still below.", async () => {
  await kit.endFight();
  for (let line = 0; line < 120; line += 1) {
    insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "system", userId: null, characterId: null, content: "Goblin 1 attacks Avery with Scimitar.", speech: [] });
  }
  await openedWith({ apart: [{ name: "Bram", how: "door", quote: QUOTE }] });
  assert.ok(model.placementRequests[0].messages[1].content.includes(QUOTE));
});

await test("A hero who crept up and then walked out and greeted the guards does not open the fight hidden; one still in hiding does.", async () => {
  const sneak = async () => {
    await kit.endFight();
    world.dice(18);
    assert.equal((await world.invoke("request_roll", { kind: "skill_check", skill: "stealth", characterId: avery.id })).ok, true);
    world.clearDice();
  };
  const open = { distance: { feet: 30, quote: QUOTE }, ground: "outdoors", land: "field" };
  tell(`It is as it was: ${QUOTE}.`);
  await openedWith(open);
  assert.doesNotMatch(model.placementRequests[0].messages[0].content, /"noticed"/, "asked with nobody in hiding");
  await sneak();
  await openedWith(open);
  assert.match(model.placementRequests[0].messages[0].content, /- "noticed": Avery hid or crept/);
  assert.equal(isHidden(avery), true, "nothing says she was seen");
  await sneak();
  await openedWith({ ...open, noticed: { Avery: QUOTE, Bram: null }, unseen: byName(["Avery"], QUOTE) });
  assert.equal(isHidden(avery), false, "she stepped into the light");
  await sneak();
  await openedWith({ ...open, noticed: { Avery: "words that nobody ever wrote" } });
  assert.equal(isHidden(avery), true, "made up");
});

await test("Enemies the story has and the call leaves out are asked for once, and nobody else is stood in their place.", async () => {
  const roster = (...enemies) => ({ name: "start_encounter", args: { enemies, summary: "Steel on the dock" } });
  const scribe = { monster: "commoner", name: "Scribe" };
  const said = { distance: { feet: 25, quote: QUOTE }, ground: "outdoors", land: "shore", enemy_groups: [{ who: "the scribe and two guards", count: 3, feet: 25, quote: QUOTE }, { who: "two guards in the boat", count: 2, feet: 90, quote: QUOTE }] };
  const few = roster(scribe, { monster: "guard", name: "Dock Guard", count: 2 });
  const sent = await openedWith(said, few, { refused: true });
  const again = { answered: [JSON.stringify(sent)] };
  assert.match(JSON.stringify(sent), /more enemies here than this call fields: the scribe and two guards \(3\); two guards in the boat \(2\)\. That is 5, and the call has 3\. No fight was started/);
  assert.equal(getActiveEncounter(world.campaignId), null);
  const short = await openedWith(said, few, again);
  assert.match(short.leftOut, /The story has 5 enemies here .* 3 are in the fight\. Say where the others are/, "sent again, it stands");
  assert.equal(short.distance, undefined, "the dock guards stand on the dock");
  const guards = { monster: "guard", name: "Boat Guard", count: 2 };
  const near = await openedWith(said, roster(scribe, guards), again);
  assert.match(near.distance, /Boat Guard 1 and Boat Guard 2 stand farther off/, "told by name, they are the far ones all the same");
  const dragons = roster({ monster: "ogre", name: "Dock Brute" });
  assert.match((await openedWith({ ...said, enemy_groups: [{ who: "six brutes", count: 6, feet: 25, quote: QUOTE }] }, dragons)).leftOut, /The story has 6 enemies here .* 1 is in the fight/, "six would be too deadly to ask for");
  const all = await openedWith(said, roster(scribe, { monster: "guard", name: "Dock Guard", count: 2 }, { monster: "guard", name: "Boat Guard", count: 2 }));
  assert.equal(all.leftOut, undefined);
  const unsure = await openedWith({ ...said, enemy_groups: [{ who: "the raiders", count: null, feet: 25, quote: QUOTE }, { who: "a whole army", count: 400, feet: 25, quote: QUOTE }, { who: "two more", count: 2, feet: 25, quote: "words that nobody ever wrote" }] }, roster(scribe));
  assert.equal(unsure.leftOut, undefined, "no number told, or no roster's number");
});

await test("An NPC by the enemies' boat and a hero across the square start there, not beside the party; told nothing, both stand with it.", async () => {
  upsertNpc({ campaignId: world.campaignId, name: "Mirel Ost", attitude: "friendly" });
  handleNpcState(world.campaign(), JSON.stringify({ name: "Mirel Ost", withParty: true }));
  const stand = () => {
    const tokens = listTokens(getBattleMapForEncounter(world.encounter().id).id);
    const friend = tokens.find((token) => token.name === "Mirel Ost");
    const foes = tokens.filter((token) => token.kind === "enemy" && token !== friend);
    const hero = (one) => tokens.find((token) => token.refId === one.id);
    const feet = (one, others) => tilesBetweenSides([one], others) * 5;
    assert.equal(new Set(tokens.map((token) => `${token.x},${token.y}`)).size, tokens.length, "one square each");
    return { friend: [feet(friend, [hero(avery), hero(cora)]), feet(friend, foes)], bram: [feet(hero(bram), [hero(avery), hero(cora)]), feet(hero(bram), foes)], party: feet(hero(avery), foes) < feet(hero(cora), foes) ? feet(hero(avery), foes) : feet(hero(cora), foes) };
  };
  const open = { distance: { feet: 60, quote: QUOTE }, ground: "outdoors", land: "field" };
  for (let seed = 0; seed < 4; seed += 1) {
    tell(`It is as it was: ${QUOTE}.`);
    await openedWith(open);
    assert.ok(stand().friend[0] <= 10, `with the party: ${stand().friend}`);
    const told = await openedWith({ ...open, on_their_own: [{ name: "Mirel Ost", from_others: 60, from_enemies: 10, quote: QUOTE }, { name: "Bram", from_others: 50, from_enemies: null, quote: QUOTE }] });
    const { friend, bram: alone, party } = stand();
    assert.equal(party, 60);
    assert.ok(Math.abs(friend[0] - 60) <= 10 && Math.abs(friend[1] - 10) <= 10, `by the boat: ${friend}`);
    assert.ok(Math.abs(alone[0] - 50) <= 10 && alone[1] >= 50, `across the square: ${alone}`);
    assert.match(told.distance, /Mirel Ost stands apart, \d+ feet from the nearest of the party and \d+ feet from the nearest enemy\./);
  }
  handleNpcState(world.campaign(), JSON.stringify({ name: "Mirel Ost", withParty: false }));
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
      for (const field of ["distanceFeet", "scene"]) {
        assert.ok(!(field in without.properties) && field in withThem.properties, `${name}: ${field}`);
        assert.doesNotMatch(JSON.stringify(without), new RegExp(`\\b${field}\\b`), `${name} speaks of ${field}`);
      }
      assert.ok("ambush" in without.properties, "enemies the narrator has only now thought of are in no line of the story");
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
  const cases = [...PLACEMENT_CASES, ...OPENING_CASES];
  const byStory = (text) => cases.find((entry) => entry.story.every(([, words]) => text.includes(words)));
  // What the words say of an opening, in the reply's own shape. One case is
  // answered as if nothing had been said.
  const says = ({ id, opens, story }) => {
    if (!opens || id === "across-field") return {};
    const quote = story[0][1].slice(0, 40);
    return {
      distance: opens.feet ? { feet: opens.feet, quote } : null,
      farther: Object.entries(opens.farther ?? {}).map(([name, feet]) => ({ name, feet, quote })),
      enemy_groups: opens.foesFarther ? [{ who: "the first", count: opens.told - 2, feet: opens.feet ?? 5, quote }, { who: "the others", count: 2, feet: opens.foesFarther, quote }] : [],
      on_their_own: Object.entries(opens.alone ?? {}).map(([name, feet]) => ({ name, from_others: 80, from_enemies: feet, quote })),
      unseen: byName(opens.unseen ?? [], quote),
      ambush: opens.sprungOn ? { quote } : null,
      light: opens.light ? { level: opens.light, quote } : null,
      size: opens.size || null,
      ground: opens.ground,
      land: opens.land ?? null,
    };
  };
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
        return void res.end(JSON.stringify({ choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: JSON.stringify(entry ? { apart, ...says(entry) } : { claims: [] }) } }] }));
      }
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const delta = { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "start_encounter", arguments: JSON.stringify({ enemies: [{ monster: "bandit", count: byStory(text)?.opens?.told ?? 2 }] }) } }] };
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
      assert.equal(summary.played, cases.length, turns);
      assert.deepEqual(results.filter((each) => each.faults.length).map((each) => [each.id, each.faults, each.opens]).filter(([id]) => id !== "across-field"), []);
      assert.deepEqual([summary.opens, summary.opensRight, summary.distance], [OPENING_CASES.length, OPENING_CASES.length - 1, 1]);
      assert.deepEqual(results.filter((each) => !each.got).map((each) => [each.id, each.error]), []);
      assert.deepEqual(results.filter((each) => !each.right).map((each) => each.id), ["came-back"]);
      assert.equal(summary.keptOut, 1);
      assert.equal(summary.missed, 0);
      assert.equal(summary.storyCut, 0, "the narrator was not sent the story");
    }
    const table = await run("--compare", path.join(out, "turns.json"), path.join(out, "question.json"));
    assert.match(table, /\| {2}\| turns \| question \|/);
    assert.match(table, new RegExp(`Everyone where the story has them \\| ${cases.length - 1} \\| ${cases.length - 1} \\|`));
    assert.match(table, /\| came-back \| 0\/1 \| 0\/1 \|/);
  } finally {
    server.close();
    fs.rmSync(out, { recursive: true, force: true });
  }
});

finish();
