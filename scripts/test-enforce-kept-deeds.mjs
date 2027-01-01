// What a player says their hero does in the post that sets a fight off is
// kept for that hero's first turn, and the table is told so
// (src/lib/dm/kept-deeds.ts, fight-deeds.ts). Arc run 2026-12-28, G30 and
// G110: Isk's Hex was refused as out of turn, Wren's Faerie Fire was hinted at
// in the prose and never cast, and when their turns came the GM asked both
// what they did, as if neither had spoken.
import assert from "node:assert/strict";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-kept-deeds");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const ai = await aiEngine(world);
const { characterAwaitingPlayer, playerWord, linesThisTurn } = await import("../src/lib/dm/player-word.ts");
const { keptDeed } = await import("../src/lib/dm/kept-deeds.ts");
const { buildEncounterState } = await import("../src/lib/dm/turn-encounter-state.ts");
const { buildGameStateBlock } = await import("../src/lib/dm/prompt.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");

const hero = (name) => world.addHero({ user: world.addUser(name.toLowerCase()), name, class: "fighter", level: 3, maxHp: 60, abilities: { str: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1 }] });
const ode = hero("Ode");
const isk = hero("Isk");
const wren = hero("Wren");
const sarn = hero("Sarn");

const lines = () => listRecentMessages(world.campaignId, 30).filter((message) => message.authorType === "system").map((message) => message.content);
const block = () =>
  buildGameStateBlock({ campaign: world.campaign(), members: [], sheets: world.sheets(), encounter: buildEncounterState(world.campaignId, world.sheets()), recentRolls: [], storySummary: "" });

// The AI's own start_encounter, answering the posts just said.
async function open(faces) {
  await kit.endFight();
  world.say("dm", "The veteran bars the gate.");
  for (const [sheet, words] of faces.said) world.say("player", words, sheet);
  ai.fresh();
  world.dice([faces.foe ?? 1, ...world.sheets().map((sheet) => faces.dice[sheet.name] ?? 5)]);
  const started = await ai.invoke("start_encounter", { enemies: [{ monster: "veteran" }], summary: "The gate" });
  world.clearDice();
  assert.equal(started.ok, true, JSON.stringify(started));
  const [veteran] = world.enemies();
  kit.setEnemy(veteran.id, { currentHp: 200, maxHp: 200, ac: 5 });
  kit.openField();
  kit.place(veteran.id, 8, 8);
  [ode, isk, wren, sarn].forEach((sheet, index) => kit.place(sheet.id, 7 + index, 7));
  return { result: started.result, veteran };
}

const ISK = "I step up and attack the veteran with my longsword.";
const WREN = "I attack the veteran from the left, low and fast!";

await test("The deeds are kept for the heroes not up yet, and the table and the GM are told", async () => {
  const { result } = await open({ said: [[ode, "I attack the veteran first."], [isk, ISK], [wren, WREN], [sarn, "\"Stand aside, captain.\""]], dice: { Ode: 20, Isk: 15, Wren: 10, Sarn: 8 } });
  const kept = world.encounter().legendary.kept;
  assert.deepEqual(Object.keys(kept).sort(), [ode.id, isk.id, wren.id].sort(), "words said aloud are no deed");
  assert.match(result.kept, /not done yet, so tell none of it as done/);
  assert.ok(result.kept.includes(ISK) && result.kept.includes(WREN), result.kept);
  const told = lines().find((line) => line.startsWith("The fight goes by turns now."));
  assert.ok(told, lines().join(" | "));
  assert.ok(told.includes(`Isk, “${ISK}”`) && told.includes(`Wren, “${WREN}”`), told);
  assert.ok(told.includes("Ode, “I attack the veteran first.”"), "and the one up first, whose hand may reach for a card before the GM plays it");
});

await test("When the turn comes, that is the player's word: the GM is told, may play it, and asks for nothing", async () => {
  world.say("dm", "Ode's blade rings on the veteran's shield.");
  world.say("player", "I end my turn.", ode);
  ai.fresh();
  const ended = await ai.invoke("end_turn", { characterId: ode.id });
  assert.equal(ended.ok, true, JSON.stringify(ended));
  assert.match(ended.result.note, /Isk's player said before the fight what Isk does with this turn: “I step up and attack the veteran/);
  world.say("dm", "The veteran turns to face them.");
  ai.fresh();
  assert.equal(kit.current().characterId, isk.id);
  assert.equal(characterAwaitingPlayer(world.campaignId), null, "Isk's player has spoken");
  const text = block();
  assert.ok(text.includes(`“${ISK}”`), "GAME STATE says it back");
  assert.doesNotMatch(text, /Waiting on Isk's player/);
  const struck = await ai.invoke("pc_attack", { characterId: isk.id, targetEnemyId: world.enemies()[0].id });
  assert.equal(struck.ok, true, JSON.stringify(struck));
});

await test("Once the story has answered it, it is spent: the rest of the turn waits on the player", () => {
  world.say("dm", "Isk's longsword bites.");
  assert.equal(keptDeed(world.campaignId, isk.id), null);
  assert.equal(playerWord(world.campaignId, isk.id).declares, false);
  assert.equal(characterAwaitingPlayer(world.campaignId)?.id, isk.id);
});

await test("A turn that comes with nothing newer said tells the player what was kept, and newer words are the ones that count", async () => {
  world.say("player", "I end my turn.", isk);
  ai.fresh();
  assert.equal((await ai.invoke("end_turn", { characterId: isk.id })).ok, true);
  world.say("dm", "Wren?");
  assert.equal(kit.current().characterId, wren.id);
  assert.equal(keptDeed(world.campaignId, wren.id), WREN);
  assert.deepEqual(linesThisTurn(world.campaignId, wren.id).map((line) => line.content), [WREN]);
  world.say("player", "Can I still reach the wall from here?", wren);
  assert.equal(playerWord(world.campaignId, wren.id).declares, false, "a question first is answered first");
  world.say("dm", "You can.");
  world.say("player", "I stay where I am.", wren);
  const word = playerWord(world.campaignId, wren.id);
  assert.equal(word.holds, true);
  assert.equal(word.declares, false, "the old word is not played over the new one");
});

await test("The turn's line says it back to the player", async () => {
  await open({ said: [[isk, ISK]], dice: { Ode: 20, Isk: 15, Wren: 10, Sarn: 8 } });
  world.say("dm", "Steel comes out.");
  kit.endTurn(ode.userId);
  const line = lines().find((entry) => /Isk's turn/.test(entry) || /Isk/.test(entry) && /Kept from before/.test(entry)) ?? "";
  assert.ok(lines().some((entry) => entry.includes(`Kept from before the fight: “${ISK}” Say go to do it, or say something else.`)), line || lines().join(" | "));
});

await test("A foe who fell meanwhile leaves nothing to do: the player is asked", async () => {
  const { veteran } = await open({ said: [[isk, "The veteran is mine."]], dice: { Ode: 20, Isk: 15 } });
  assert.ok(world.encounter().legendary.kept?.[isk.id], "naming the foe is a deed as the fight opens");
  world.say("dm", "Steel comes out.");
  kit.endTurn(ode.userId);
  assert.equal(characterAwaitingPlayer(world.campaignId), null);
  kit.setEnemy(veteran.id, { stats: {} });
  const { patchEnemyHp } = await import("../src/lib/db/encounters.ts");
  patchEnemyHp(veteran.id, 0, "dead");
  assert.equal(playerWord(world.campaignId, isk.id).declares, false);
});

await test("A deed waits for the enemies before its hero: GAME STATE asks for it only once they have acted", async () => {
  const { veteran } = await open({ said: [[ode, "I attack the veteran first."]], foe: 20, dice: { Ode: 18, Isk: 5, Wren: 4, Sarn: 3 } });
  assert.equal(kit.current().characterId, ode.id);
  assert.ok(lines().some((line) => line.startsWith("The fight goes by turns now.") && line.includes("Ode")), "the veteran comes first, so Ode's deed is for later");
  assert.doesNotMatch(block(), /Ode's player said before the fight/);
  kit.setEnemy(veteran.id, { stats: {} });
  const { markEnemyActed } = await import("../src/lib/dm/can-act.ts");
  const { saveEncounter } = await import("../src/lib/db/encounters.ts");
  const fight = world.encounter();
  markEnemyActed(fight, veteran.id);
  saveEncounter(fight);
  assert.match(block(), /Ode's player said before the fight what Ode does with this turn/);
});

await test("A card is only that card: the plan from before the fight waits for the player's word and stays on the list", async () => {
  const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
  const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
  const PLAN = "I attack the veteran first.";
  const play = (content, intent) =>
    insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "player", content, userId: ode.userId, characterId: ode.id, intent });
  const { veteran } = await open({ said: [[ode, PLAN]], dice: { Ode: 20, Isk: 15, Wren: 10, Sarn: 8 } });
  const strike = () => ai.invoke("pc_attack", { characterId: ode.id, targetEnemyId: veteran.id });
  world.say("dm", "Steel comes out.");
  assert.match(block(), /Ode's player said before the fight what Ode does with this turn/);
  play("I stow my Longsword.", { card: "gear", action: "unequip", item: "Longsword" });
  ai.fresh();
  assert.match(block(), /has played a card: do that card and no more\. .*play none of it: “I attack the veteran first\.”/);
  const stowed = await ai.invoke("handle_item", { characterId: ode.id, action: "unequip", item: "Longsword" });
  assert.equal(stowed.ok, true, stowed.error);
  ai.fresh();
  const taken = await strike();
  assert.equal(taken.ok, false, "the plan took the hero's action on a free card");
  assert.match(JSON.stringify(taken), /only played a card: .*I stow my Longsword\..*Nothing was spent/);
  assert.equal(kit.enemy(veteran.id).currentHp, 200);
  // Told and answered, the plan is still on the list, and still waits.
  world.say("dm", "The sword goes home in its sheath.");
  ai.fresh();
  assert.equal(keptDeed(world.campaignId, ode.id), PLAN);
  assert.equal(playerWord(world.campaignId, ode.id).declares, false);
  assert.equal((await strike()).ok, false);
  // Words beside a card are words.
  play("I stow my Longsword.", { card: "gear", action: "unequip", item: "Longsword" });
  world.say("player", "And I punch the veteran.", ode);
  ai.fresh();
  const struck = await strike();
  assert.equal(struck.ok, true, JSON.stringify(struck));
  world.say("dm", "A fist lands.");
  assert.equal(keptDeed(world.campaignId, ode.id), null, "and the plan is spent with the action");
});

await test("A fight nobody spoke into keeps nothing and says nothing", async () => {
  const { result } = await open({ said: [], dice: { Ode: 20 } });
  assert.equal(world.encounter().legendary.kept, undefined);
  assert.equal(result.kept, undefined);
});

await finish();
