// The opening of a fight, where the story and the engine used to part ways
// (issue 91): the narration landed "Hit! 8 damage." on a character before
// any fight existed, the sheet stayed at full hit points, the board opened
// with the enemy across the field from a blow struck at arm's length, and
// Ask the DM had neither the hit points nor the dice to answer from.
//   - a damage or healing figure in prose that no tool rolled this turn is
//     held back once and the model is sent to the tool that resolves it
//     (src/lib/dm/engine-boundary.ts unrolledFigure, over what the claims
//     reader found in the prose);
//   - a figure the turn's tools rolled, or one already on the table (a
//     table note, an earlier line), is left alone;
//   - start_encounter takes distanceFeet, and the board opens with the
//     nearest enemy that far from the party;
//   - Ask the DM reads the party's hit points and the recent dice as the
//     server holds them;
//   - the after-fight card counts the blow that ended the fight (it read
//     "0 dealt, 1 slain").
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { aiEngine, call, fakeModel, held, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { caster } from "./lib/enforce-spell-kit.mjs";

const { test, finish } = suite("test-enforce-fight-opening");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const { normalizeCreatureName, resolveOutcomes, ruleClaims, unrolledBlow, unrolledFigure, unrolledDamagePrompt } = await import("../src/lib/dm/engine-boundary.ts");
const { THIS_MOMENT_HEADING } = await import("../src/lib/prompt-boundary.ts");
const { getBattleMapForEncounter, listTokens } = await import("../src/lib/db/battle-maps.ts");
const { runAsk } = await import("../src/lib/dm/ask.ts");

const alden = world.addHero({
  name: "Alden Veyr", class: "fighter", level: 1, maxHp: 10, abilities: { str: 16 }, proficiencies: TRAINED,
  equipment: [{ name: "Longsword", qty: 1 }],
});

const model = await fakeModel();
model.pointAt(world);

const BLAST = "The Resonance Weaver attacks Alden Veyr with Resonance Blast. Hit! 8 damage.";
const userLines = (request) => request.messages.filter((message) => message.role === "user").map((message) => message.content);

// ---- the matcher ----

// What the claims reader returns for the blast: one figure, stated as fact.
// Dice notation, speech and a hedge are no claim at all (the reader's job,
// measured against a real model), so they reach this check as nothing.
const EIGHT = { kind: "amount", value: 8, of: "damage", quote: "8 damage." };

await test("A damage figure no tool rolled is found; no claim, or a figure already on the table, is not.", () => {
  const input = [{ role: "system", content: "Alden Veyr HP 10/10, AC 8" }, { role: "user", content: "[Alden Veyr | attempt] I step into the chamber." }];
  assert.equal(unrolledFigure([EIGHT], input, "english"), "8 damage.");
  assert.equal(unrolledFigure([], input, "english"), null);
  const noted = [...input, { role: "user", content: "[Table note] The spikes deal 8 piercing damage to Alden Veyr." }];
  assert.equal(unrolledFigure([EIGHT], noted, "english"), null);
  // A chat model reads the game state's turn-to-turn part as a user message; its numbers are still no table note.
  const moment = [...input, { role: "user", content: `${THIS_MOMENT_HEADING}\nRecent rolls:\n- Alden Veyr: damage rolled 8\n\n=== END GAME STATE ===` }];
  assert.equal(unrolledFigure([EIGHT], moment, "english"), "8 damage.");
});

// In a fight, a hit or a miss on an enemy no tool touched this turn was
// resolved by the prose alone; one the turn did touch (an area's save, a
// swing) is the guard's to check against what it rolled.
await test("A blow on a live enemy no tool touched is found, numbered twins included; a touched one, or no fight, is not.", () => {
  const live = { enemies: [{ id: "e1", name: "Bandit 1", hp: 11, maxHp: 11, status: "alive" }, { id: "e2", name: "Bandit 2", hp: 11, maxHp: 11, status: "alive" }] };
  const target = normalizeCreatureName("Bandit 1", "english");
  const hit = { kind: "hit", target, quote: "your shortsword finds its mark in his ribs" };
  const untouched = resolveOutcomes([], live, "english");
  assert.equal(unrolledBlow([hit], untouched), hit.quote);
  assert.match(ruleClaims([hit], untouched)[0]?.detail ?? "", /no attack on Bandit 1 was rolled this turn/);
  // An area spell's row names the bandit: its save was rolled.
  const area = resolveOutcomes([{ name: "aoe_damage", arguments: "{}", result: { results: [{ target: "Bandit 1", hp: "4/11" }] } }], live, "english");
  assert.equal(unrolledBlow([hit], area), null);
  assert.deepEqual(ruleClaims([hit], area), []);
  assert.equal(unrolledBlow([hit], resolveOutcomes([], null, "english")), null, "no fight runs");
  // Bandit 1 and Bandit 2 key alike: with neither touched, a blow on either was unrolled.
  const swungAtTwo = resolveOutcomes([{ name: "pc_attack", arguments: "{}", result: { hit: true, target: "Bandit 2", targetHp: "5/11" } }], live, "english");
  assert.equal(unrolledBlow([hit], swungAtTwo), null, "a swing at Bandit 2 may be the one the prose means");
});

// ---- the turn loop ----

await test("An attack written in prose before any fight exists is held back: the model is sent to the tools, and the table never reads the blow that did not land.", async () => {
  const start = call("start_encounter", { enemies: [{ monster: "goblin", name: "Resonance Weaver" }] });
  model.script([
    reply({ text: BLAST }),
    reply({ calls: [start] }),
    reply({ text: "The Resonance Weaver unfolds from the dark, humming, ten feet from Alden." }),
  ]);
  model.claims([[EIGHT]]);
  // Alden wins the initiative. A Weaver that won it would act at once, and
  // its turn, woken on the queue, raced this one for the scripted replies and
  // struck Alden: the suite failed now and then on a busy machine.
  world.dice(1, 20);
  const dm = await model.turn(world, "I step into the chamber.", alden.id, alden.userId);
  world.clearDice();
  await settleQueue(world.campaignId);
  assert.ok(userLines(model.requests[1]).includes(unrolledDamagePrompt("8 damage.")), "the model was not sent back to the tools");
  assert.ok(dm, "the turn wrote no narration");
  assert.ok(!dm.content.includes("8 damage"), `the unrolled blow reached the table: ${dm.content}`);
  assert.equal(world.sheet(alden.id).currentHp, 10);
  assert.equal(world.enemies().length, 1, "no fight was started behind the correction");
});

await test("One correction, never a loop: a model that writes the blow again keeps its text.", async () => {
  await kit.endFight();
  model.script([reply({ text: BLAST }), reply({ text: BLAST })]);
  model.claims([[EIGHT], [EIGHT]]);
  const dm = await model.turn(world, "I look around.", alden.id, alden.userId);
  assert.equal(model.served(), 2);
  assert.ok(dm.content.includes("8 damage"));
});

await test("A call for initiative with no fight running starts the fight, whichever claim the reader made of it, and rolls nothing for a fight that does not exist.", async () => {
  await kit.endFight();
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  const rolled = () => listRecentRolls(world.campaignId, 500).length;
  const before = rolled();
  const announce = "Steel rings as the cultists throw back their hoods. Roll initiative!";
  model.script([reply({ text: announce }), reply({ text: "The hooded figures melt back into the crowd." })]);
  model.claims([[{ kind: "roll_ask", character: "all", check: "initiative", quote: "Roll initiative!" }]]);
  const dm = await model.turn(world, "I push through the market crowd.", alden.id, alden.userId);
  assert.match(String(userLines(model.requests[1]).at(-1)), /start_encounter/, "the call for initiative was not sent back to start_encounter");
  assert.equal(rolled(), before, "initiative was rolled for a fight that did not exist");
  assert.ok(!dm.content.includes("Roll initiative"), dm.content);
});

await test("A figure the turn's own tool rolled is the truth and is narrated as it stands.", async () => {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [alden.id]: 20 } });
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 400 });
  kit.place(alden.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  const swing = call("pc_attack", { characterId: alden.id, targetEnemyId: enemy.id, weapon: "Longsword" });
  model.script([reply({ calls: [swing] }), reply({ text: "Alden's longsword bites: 7 damage." })]);
  world.dice(15, 4);
  const dm = await model.turn(world, "I swing at it.", alden.id, alden.userId);
  world.clearDice();
  assert.equal(model.results(model.requests[1])[0].result.damage, 7);
  assert.equal(model.served(), 2, "a true figure cost a correction");
  assert.ok(dm.content.includes("7 damage"));
  await kit.endFight();
});

await test("A figure a table note already carries is not sent back: the server dealt it.", async () => {
  world.say("system", "The spikes deal 8 piercing damage to Alden Veyr.");
  model.script([reply({ text: "The spikes punch through Alden's boot: 8 damage." })]);
  model.claims([[EIGHT]]);
  const dm = await model.turn(world, "I pull my foot free.", alden.id, alden.userId);
  assert.equal(model.served(), 1);
  assert.ok(dm.content.includes("8 damage"));
});

// A fight begun mid-turn changes nothing the call after it needs when a
// player is up and no enemy is due: it narrates the opening and stops. A new
// tool list there made the server read the whole prompt again (93 seconds on
// 2026-10-23); enemies who win initiative still get enemy_attack at once.
await test("A fight begun mid-turn with the player up keeps the turn's tool list for the narration after it; enemies who act first get the fight's tools.", async () => {
  await kit.endFight();
  const names = (request) => (request.tools ?? []).map((tool) => tool.function?.name);
  const start = () => call("start_encounter", { enemies: [{ monster: "goblin", name: "Rafter Goblin" }] });
  // The goblin's initiative rolls at spawn, then Alden's: Alden goes first.
  world.dice(1, 20);
  model.script([reply({ calls: [start()] }), reply({ text: "A goblin drops from the rafters, blade out." })]);
  await model.turn(world, "I step into the barn.", alden.id, alden.userId);
  world.clearDice();
  assert.equal(world.enemies().length, 1, "no fight started");
  assert.deepEqual(names(model.requests[1]), names(model.requests[0]), "the narration after the start was sent another tool list");
  await kit.endFight();

  // The goblin is quicker: the call after the start plays it.
  world.dice(20, 1);
  model.script([reply({ calls: [start()] }), reply({ text: "The goblin is on Alden before he can draw." })]);
  await model.turn(world, "I step into the barn.", alden.id, alden.userId);
  world.clearDice();
  assert.ok(!names(model.requests[0]).includes("enemy_attack"), "the turn began in a fight");
  assert.ok(names(model.requests[1]).includes("enemy_attack"), "an enemy who acts first was not offered enemy_attack");
  await kit.endFight();
});

// The other edge: a turn that began in a fight and ends it (end_encounter, or
// any path that leaves no active fight) keeps the list its calls were sent
// for the rest of the turn, so the swap to the out-of-fight list happens once,
// at the turn boundary the warm-up covers.
await test("A fight that ends mid-turn keeps the fight's tool list for the rest of the turn.", async () => {
  await settleQueue(world.campaignId);
  await kit.endFight();
  await settleQueue(world.campaignId);
  await kit.fight(1);
  const names = (request) => (request.tools ?? []).map((tool) => tool.function?.name);
  model.script([
    reply({ calls: [call("end_encounter", { summary: "The goblin yields." })] }),
    reply({ calls: [call("grant_item", { character: "Alden Veyr", item: "Silver Coin" })] }),
    reply({ text: "The goblin lowers its blade and the barn falls quiet." }),
  ]);
  await model.turn(world, "I take the goblin's surrender.", alden.id, alden.userId);
  assert.equal(world.enemies().length, 0, "the fight did not end");
  const first = model.requests.length - 3;
  assert.ok(names(model.requests[first]).includes("end_encounter"), "the turn did not begin with the fight's list");
  assert.deepEqual(names(model.requests[first + 1]), names(model.requests[first]), "the call after end_encounter was sent another tool list");
  assert.deepEqual(names(model.requests[first + 2]), names(model.requests[first]), "the narration after end_encounter was sent another tool list");
});

// A model held to the tools it is sent cannot rest with the fight's list, so
// a player who asks for the rest in the same words gets the other list.
await test("A fight that ends in a turn whose player also asks to rest sends the tools of no fight.", async () => {
  await settleQueue(world.campaignId);
  await kit.endFight();
  await settleQueue(world.campaignId);
  await kit.fight(1);
  const names = (request) => (request.tools ?? []).map((tool) => tool.function?.name);
  model.script([
    reply({ calls: [call("end_encounter", { summary: "The goblin yields." })] }),
    reply({ text: "The goblin lowers its blade and the barn falls quiet." }),
  ]);
  const from = model.requests.length;
  await model.turn(world, "I take the goblin's surrender, then we take a short rest.", alden.id, alden.userId);
  assert.ok(!names(model.requests[from]).includes("take_rest"), "the turn did not begin with the fight's list");
  assert.ok(names(model.requests[from + 1]).includes("take_rest"), "the rest the player asked for could not be taken");
});

await test("Words that ask for what follows a fight are read in every table language, and a blow is not one.", async () => {
  const { asksPastFight } = await import("../src/lib/dm/turn-tools.ts");
  for (const line of ["We make camp.", "Wir rasten kurz.", "On se repose ici.", "Descansamos un rato.", "Riposiamo qui.", "We gaan rusten.", "Vi hviler her.", "Vi vilar.", "Me lepäämme.", "Pihenünk egyet.", "Kami istirahat.", "Отдыхаем здесь.", "Biraz dinlenelim.", "I loot the body."]) {
    assert.ok(asksPastFight(line), line);
  }
  for (const line of ["I strike the goblin.", "I attack the rest of them.", "Ich greife den Goblin an.", "J'attaque le gobelin.", "Ataco al trasgo.", "Attacco il goblin.", "Я атакую гоблина.", "Jeg angriber goblinen."]) {
    assert.ok(!asksPastFight(line), line);
  }
});

// The turn after a fight begins starts with the fight's tools, on a window
// that keeps a list per side, which the narrator has not read: they are sent
// ahead as the turn ends (src/lib/dm/turn-warmup.ts), and the next turn
// starts with exactly them. The rules ahead of them are the same in and out
// of a fight (issue 1401): the fight's ride in the next message.
await test("After a turn that starts a fight, the next turn's first message and tools are sent ahead, once, and the next turn starts with exactly them.", async () => {
  // The last test's goblin can drop Alden, and his death save queues a GM
  // turn of its own; on a loaded runner its model call landed after this
  // test began counting, as a fourth request no warm-up sent.
  await settleQueue(world.campaignId);
  await kit.endFight();
  await settleQueue(world.campaignId);
  process.env.DM_TURN_WARMUP = "1";
  try {
    world.dice(1, 20);
    model.script([
      reply({ calls: [call("start_encounter", { enemies: [{ monster: "goblin", name: "Hayloft Goblin" }] })] }),
      reply({ text: "A goblin bursts out of the hay, snarling." }),
    ]);
    await model.turn(world, "I step into the barn.", alden.id, alden.userId);
    world.clearDice();
    const until = Date.now() + 10_000;
    while ((model.requests.length < 3 || globalThis.__odmTurnWarmups?.size) && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(model.requests.length, 3, "no warm-up, or more than one");
    const warm = model.requests[2];
    assert.ok(warm.max_tokens <= 16, `the warm-up asked for ${warm.max_tokens} tokens; it needs none`);
    // The next turn's prompt up to the round (src/lib/dm/turn-ahead.ts):
    // the rules, the fight's rules, the state that outlasts a round and the
    // transcript.
    assert.match(String(warm.messages.at(-1).content), /The table is reading/);
    assert.match(String(warm.messages[1].content), /^=== THIS FIGHT ===/, "the fight's rules were not read ahead after the rules");
    assert.equal(warm.messages[0].content, model.requests[0].messages[0].content, "the rules changed with the fight's start (issue 1401)");
    assert.ok(warm.tools.some((tool) => tool.function.name === "enemy_attack"), "the warm-up was not the fight's tool list");

    model.script([reply({ text: "Alden keeps the goblin at sword's length." })]);
    await model.turn(world, "I hold my ground.", alden.id, alden.userId);
    assert.equal(model.requests[0].messages[0].content, warm.messages[0].content, "the next turn's first message is not the one sent ahead");
    assert.deepEqual(model.requests[0].tools, warm.tools, "the next turn's tools are not the ones sent ahead");
    assert.match(String(model.requests[0].messages[1].content), /^=== THIS FIGHT ===\nCombat rules \(an encounter is active\):/, "the fight's rules are not the message after the rules");
    // The rules and the tools did not change this turn: what goes ahead is
    // the transcript the turn added, never the rules alone.
    const until2 = Date.now() + 5_000;
    while ((model.requests.length < 2 || globalThis.__odmTurnWarmups?.size) && Date.now() < until2) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(model.requests.length, 2, "the next turn was not read ahead once");
    assert.ok(model.requests[1].messages.length > model.requests[0].messages.length - 2, "only the rules were read ahead");
    assert.deepEqual(model.requests[1].messages.slice(0, 3), model.requests[0].messages.slice(0, 3), "what was read ahead does not open as the turn did");
  } finally {
    process.env.DM_TURN_WARMUP = "0";
    await kit.endFight();
  }
});

// A fight that begins with an enemy up, or ends, changes the tools in the
// middle of a turn on a window that keeps a list per side. The rules stay as
// the narrator read them (issue 1401): the fight's own are said once at the
// end of the turn's conversation, and the next turn carries them in their
// own message after the rules, so the narrator reads the prompt once at each
// end of a fight and nothing more is sent ahead. On a BC-250 (2026-11-14) a
// fight's start read the prompt twice, 89 and 101 seconds, and its end twice,
// 123 and 79: the new tools under the old rules, then the new rules as the
// turn ended.
const fightBegan = (request) => request.messages.filter((message) => /^\[GAME STATE UPDATE\] A fight has begun\./.test(String(message.content))).length;
const fightRulesAhead = (request) => /^=== THIS FIGHT ===\nCombat rules \(an encounter is active\):/.test(String(request.messages[1]?.content));
await test("A fight that begins with an enemy up, or ends, mid-turn changes the tools only: the rules stay, the fight's are said once, the next turn carries them after the rules, and nothing is sent ahead.", async () => {
  await settleQueue(world.campaignId);
  await kit.endFight();
  await settleQueue(world.campaignId);
  const names = (request) => (request.tools ?? []).map((tool) => tool.function?.name);
  const head = (request) => request.messages[0].content;
  // After a turn the next one's prompt is read ahead up to the round
  // (src/lib/dm/turn-ahead.ts); what must never go is the rules alone, read
  // again under a first message the narrator holds.
  const readAhead = () => model.requests.filter((request) => /The table is reading/.test(String(request.messages.at(-1).content)));
  const sentAhead = () => readAhead().filter((request) => request.messages.length === 2);
  // Past the turn's own end and the check the table's events schedule a
  // moment later (scheduleNextTurnCheck), which would send ahead too.
  const quiet = async () => {
    await settleQueue(world.campaignId);
    const until = Date.now() + 5_000;
    while ((globalThis.__odmTurnHeadChecks?.size || globalThis.__odmTurnWarmups?.size) && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  };
  process.env.DM_TURN_WARMUP = "1";
  try {
    // The goblin is quicker. The call after the start plays it: held until
    // the fight exists, since its attack names the goblin by id.
    const attack = held(reply());
    world.dice(20, 1);
    model.script([
      reply({ calls: [call("start_encounter", { enemies: [{ monster: "goblin", name: "Loft Goblin" }], distanceFeet: 5 })] }),
      attack.entry,
      reply({ text: "The goblin's blade whistles past Alden's ear." }),
    ]);
    const turn = model.turn(world, "I climb into the loft.", alden.id, alden.userId);
    const until = Date.now() + 10_000;
    while (model.requests.length < 2 && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const [goblin] = world.enemies();
    assert.ok(goblin, "no fight started");
    attack.entry.calls = [call("enemy_attack", { enemyId: goblin.id, targetCharacterId: alden.id })];
    // The goblin misses, and the turn passes to Alden.
    world.clearDice();
    world.dice(2);
    attack.release();
    await turn;
    world.clearDice();
    await quiet();
    const [opening, played, told] = model.requests;
    assert.ok(!names(opening).includes("enemy_attack"), "the turn began in a fight");
    assert.ok(names(played).includes("enemy_attack"), "an enemy who acts first was not offered enemy_attack");
    assert.equal(head(played), head(opening), "the rules changed with the fight's start: the narrator read the whole prompt again (issue 1401)");
    assert.equal(head(told), head(played), "the rules changed again within the fight");
    assert.equal(fightBegan(opening), 0);
    assert.equal(fightBegan(played), 1, "the call that plays the goblin was not told the fight's rules");
    assert.equal(fightBegan(told), 1, "the fight's rules were said more than once");
    assert.deepEqual(sentAhead(), [], "the fight's first message was read again after the turn that sent it");
    assert.ok(readAhead().every((request) => head(request) === head(played) && fightRulesAhead(request)), "what was read ahead is not the fight's rules after the rules");
    assert.deepEqual(readAhead().at(-1)?.tools, played.tools, "the next turn was read ahead behind another tool list");
    const exploring = head(opening);
    const fighting = head(played);
    const fightTools = played.tools;

    model.script([reply({ text: "Alden sets his feet on the boards." })]);
    await model.turn(world, "I square up to it.", alden.id, alden.userId);
    await quiet();
    assert.equal(head(model.requests[0]), fighting, "the next turn's first message is not the one the fight began with");
    assert.deepEqual(model.requests[0].tools, fightTools, "the next turn's tools are not the ones the fight began with");
    assert.ok(fightRulesAhead(model.requests[0]), "the next turn's fight rules are not the message after the rules");
    assert.equal(fightBegan(model.requests[0]), 0, "a turn that begins in the fight was told it had begun");
    assert.deepEqual(sentAhead(), []);

    // Alden's blow ends the fight: the call after it keeps the fight's tools
    // and rules (the list holds for the rest of the turn, so the narrator's
    // prompt is not read again for the last call), and the turn after starts
    // with the tools and rules of no fight.
    assert.equal(world.encounter().order[world.encounter().turnIndex]?.characterId, alden.id, "it is not Alden's turn");
    const live = world.enemies().find((enemy) => enemy.id === goblin.id);
    kit.setEnemy(live.id, { maxHp: 3, currentHp: 3 });
    kit.place(alden.id, 5, 5);
    kit.place(live.id, 5, 6);
    world.dice(15, 4);
    model.script([
      reply({ calls: [call("pc_attack", { characterId: alden.id, targetEnemyId: live.id, weapon: "Longsword" })] }),
      reply({ text: "The goblin folds over the blade and is still." }),
    ]);
    await model.turn(world, "I run it through.", alden.id, alden.userId);
    world.clearDice();
    await quiet();
    assert.equal(world.encounter(), null, "the fight did not end");
    const [swing, after] = model.requests;
    assert.equal(head(swing), fighting);
    assert.deepEqual(names(after), names(swing), "the call after the fight's end was sent another tool list");
    assert.equal(head(after), fighting, "the call after the fight's end changed the first message");
    // The swap happens once, at the turn's end: the warm-up sends the calm
    // list and first message ahead, and the next turn starts with them.
    assert.equal(readAhead().length, 1, "the list of no fight was not sent ahead after the turn that ended the fight");
    const calmTools = readAhead()[0].tools;
    assert.ok(!names(readAhead()[0]).includes("enemy_attack") && names(readAhead()[0]).includes("start_encounter"), "what was sent ahead was not the list of no fight");
    assert.ok(!fightRulesAhead(readAhead()[0]), "the fight's rules were read ahead after its end");

    model.script([reply({ text: "Dust settles in the loft." })]);
    await model.turn(world, "I catch my breath.", alden.id, alden.userId);
    await quiet();
    assert.equal(head(model.requests[0]), exploring, "the turn after the fight does not start with the first message its last call sent");
    assert.deepEqual(model.requests[0].tools, calmTools);
    assert.ok(!fightRulesAhead(model.requests[0]), "the fight's rules outlived the fight");
    assert.deepEqual(sentAhead(), []);
  } finally {
    world.clearDice();
    await kit.endFight();
    // No check is left waiting to fire in a later test.
    await quiet();
    process.env.DM_TURN_WARMUP = "0";
  }
});

// Issue 1401: on a window that holds it, the full set is one list for both
// sides of a fight, so a fight's start and end change nothing at the start of
// the prompt: the tools and the rules a hosted prompt cache (or llama-server)
// holds stay, where each end of a fight used to write all of it again.
await test("On a window that holds both sides, a fight's start and end mid-turn leave the tools and the rules as they were, and the fight's rules are said once.", async () => {
  await settleQueue(world.campaignId);
  await kit.endFight();
  await settleQueue(world.campaignId);
  const names = (request) => (request.tools ?? []).map((tool) => tool.function?.name);
  const head = (request) => request.messages[0].content;
  const window = process.env.OPENAI_COMPAT_CONTEXT;
  process.env.OPENAI_COMPAT_CONTEXT = "131072";
  try {
    const { dmTurnTuning } = await import("../src/lib/dm/turn-tools.ts");
    assert.equal(dmTurnTuning(world.campaign()).steadyTools, true, "a 128K window was given a list per side");
    const attack = held(reply());
    world.dice(20, 1);
    model.script([
      reply({ calls: [call("start_encounter", { enemies: [{ monster: "goblin", name: "Rafter Goblin" }], distanceFeet: 5 })] }),
      attack.entry,
      reply({ text: "The goblin's blade bites the rafter by Alden's head." }),
    ]);
    const turn = model.turn(world, "I climb onto the rafters.", alden.id, alden.userId);
    const until = Date.now() + 10_000;
    while (model.requests.length < 2 && Date.now() < until) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const [goblin] = world.enemies();
    assert.ok(goblin, "no fight started");
    attack.entry.calls = [call("enemy_attack", { enemyId: goblin.id, targetCharacterId: alden.id })];
    world.clearDice();
    world.dice(2);
    attack.release();
    await turn;
    world.clearDice();
    const [opening, played] = model.requests;
    assert.ok(names(opening).includes("enemy_attack") && names(opening).includes("start_encounter"), "the one list lacks a side");
    assert.equal(new Set(names(opening)).size, names(opening).length, "the one list names a tool twice");
    assert.deepEqual(played.tools, opening.tools, "the tools changed with the fight's start");
    assert.equal(head(played), head(opening), "the rules changed with the fight's start");
    assert.equal(fightBegan(played), 1, "the fight's rules were not said once");
    // Its end changes nothing either.
    const live = world.enemies().find((enemy) => enemy.id === goblin.id);
    kit.setEnemy(live.id, { maxHp: 3, currentHp: 3 });
    kit.place(alden.id, 5, 5);
    kit.place(live.id, 5, 6);
    world.dice(15, 4);
    model.script([
      reply({ calls: [call("pc_attack", { characterId: alden.id, targetEnemyId: live.id, weapon: "Longsword" })] }),
      reply({ text: "The goblin drops from the rafter and lies still." }),
    ]);
    await model.turn(world, "I cut it down.", alden.id, alden.userId);
    world.clearDice();
    assert.equal(world.encounter(), null, "the fight did not end");
    const [swing, after] = model.requests;
    assert.ok(fightRulesAhead(swing), "the turn in the fight did not carry its rules after the rules");
    assert.deepEqual(swing.tools, opening.tools);
    assert.deepEqual(after.tools, opening.tools, "the tools changed with the fight's end");
    assert.equal(head(after), head(opening), "the rules changed with the fight's end");
    // Nor does the first faction the world names, mortal or god: the tools
    // about them are offered whole from the start.
    const { dmTurnTools } = await import("../src/lib/dm/turn-tools.ts");
    const { insertFaction } = await import("../src/lib/db/factions.ts");
    const steady = () => JSON.stringify(dmTurnTools(world.campaign(), false, false, false, true));
    const before = steady();
    insertFaction(world.campaignId, { name: "The Rafter Knives" });
    insertFaction(world.campaignId, { name: "Old Beam", kind: "deity" });
    assert.equal(steady(), before, "the one list changed with the first faction");
    // Nor do the rules with the first companion to join.
    const { tableConscienceRules } = await import("../src/lib/dm/prompt.ts");
    const rules = (sheets) => tableConscienceRules(world.campaign(), sheets, true);
    const { listSheets } = await import("../src/lib/db/sheets.ts");
    const joined = await world.invoke("add_companion", { name: "Wren", class: "fighter", race: "human", level: 1, kind: "party", gender: "Female", personality: "Wary." });
    assert.ok(joined.ok, joined.error);
    const sheets = listSheets(world.campaignId);
    assert.ok(sheets.some((sheet) => sheet.isCompanion), "no companion joined");
    assert.match(rules(sheets), /Companion conscience/);
    assert.equal(rules(sheets), rules(sheets.filter((sheet) => !sheet.isCompanion)), "the rules changed with the first companion");
  } finally {
    world.clearDice();
    await kit.endFight();
    await settleQueue(world.campaignId);
    if (window === undefined) delete process.env.OPENAI_COMPAT_CONTEXT;
    else process.env.OPENAI_COMPAT_CONTEXT = window;
  }
});

// A table offered one list for both sides of a fight is offered start_scene
// in a fight, and any model could call it there by name: a chase's clock ran
// beside initiative.
await test("Mid-fight, no scene's clock opens beside initiative; out of a fight one does.", async () => {
  await settleQueue(world.campaignId);
  await kit.endFight();
  const ai = await aiEngine(world);
  const { getSceneTracker } = await import("../src/lib/db/scene-tracker.ts");
  const started = await ai.invoke("start_encounter", { enemies: [{ monster: "goblin", name: "Gate Goblin" }] });
  assert.equal(started.ok, true, started.error);
  try {
    const chase = await ai.invoke("start_scene", { kind: "chase", title: "Over the wall", characterIds: [alden.id] });
    assert.equal(chase.ok, false, "a chase clock opened beside initiative");
    assert.match(chase.error, /initiative/);
    assert.notEqual(getSceneTracker(world.campaignId)?.status, "running");
  } finally {
    await kit.endFight();
  }
  const after = await ai.invoke("start_scene", { kind: "chase", title: "Over the wall", characterIds: [alden.id] });
  assert.equal(after.ok, true, after.error);
  await ai.invoke("end_scene", {});
});

// One move_party from the first scene on (it was a shorter tool until the
// table had a place, and the first move_party of a campaign changed the list
// mid-turn: the opening turn read the prompt twice).
await test("A table with no place yet is offered the same move_party as any other, and its first move reads no split into who is named.", async () => {
  const { dmTurnTools, compactTurnTools, profileSignals } = await import("../src/lib/dm/turn-tools.ts");
  const fresh = await openWorld({ gameSettings: { ttsEnabled: false } });
  const one = fresh.addHero({ name: "Ilse", class: "fighter" });
  fresh.addHero({ name: "Corin", class: "rogue" });
  const moveOf = (tools) => tools.find((tool) => tool.function.name === "move_party").function.parameters.properties;
  const before = dmTurnTools(fresh.campaign(), false, false, false);
  assert.ok(moveOf(before).partOf && moveOf(before).characterIds, "the first scene's move_party is the shorter one");
  // The compact set, which follows the moment anyway, keeps the shorter tool.
  const compact = compactTurnTools(fresh.campaign(), false, false, profileSignals(fresh.campaign(), fresh.sheets(), false), []).tools;
  assert.equal(moveOf(compact).partOf, undefined, "a 16K table's first scene carries partOf");
  const ai = await aiEngine(fresh);
  const first = await ai.invoke("move_party", { name: "Mill Yard", visionClear: true, layoutDescription: "A cobbled yard.", characterIds: [one.id] });
  assert.equal(first.ok, true, first.error);
  assert.doesNotMatch(JSON.stringify(first.result), /split up/, "the first move of a table split the party");
  assert.deepEqual(dmTurnTools(fresh.campaign(), false, false, false), before, "the tool list changed with the table's first place");
  const second = await ai.invoke("move_party", { name: "Mill Loft", visionClear: true, layoutDescription: "A dusty loft.", characterIds: [one.id] });
  assert.equal(second.ok, true, second.error);
  assert.match(JSON.stringify(second.result), /split up/, "a later move naming one of two no longer splits the party");
});

// A warm-up never holds play up: any table's turn on the same narrator stops
// it at once (two long prompts do not fit a two-slot server's one cache), and
// a turn whose first message turned out different stops it too.
await test("A warm-up gives way to any turn on the same narrator, and a turn with another first message stops it.", async () => {
  const http = await import("node:http");
  const campaigns = await import("../src/lib/db/campaigns.ts");
  const { asInteractive } = await import("../src/lib/dm/inference-gate.ts");
  const { storyRouteKey } = await import("../src/lib/dm/model.ts");
  const { settleTurnWarmup, warmNextTurn } = await import("../src/lib/dm/turn-warmup.ts");
  // A narrator that reads forever: each request stays open until the client lets go.
  // It reads the request body as a real narrator does. One left unread stops
  // Node's server reading the socket once more than 16 KiB of it waits, and
  // the client's close queues behind the rest of the body, never seen: the
  // warm-up's 50 KB body reached the server in two reads on one Windows 11 PC
  // (2026-10-25, Node 24.18), so its close never arrived, though the app had
  // let go. A body that arrives in one read is let through, which is why the
  // CI runners passed: how the body splits is the machine's, not the app's.
  const hung = [];
  const server = http.createServer((req, res) => {
    req.resume();
    if (!req.url.endsWith("/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    const entry = { closed: false };
    hung.push(entry);
    res.on("close", () => {
      entry.closed = true;
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const before = world.campaign().settings;
  campaigns.updateStorySettings(world.campaignId, { customBaseUrl: `http://127.0.0.1:${server.address().port}/v1` });
  const waitFor = async (check, what) => {
    const until = Date.now() + 5_000;
    while (!check()) {
      if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  const tool = (name) => ({ type: "function", function: { name, description: name, parameters: { type: "object", properties: {} } } });
  process.env.DM_TURN_WARMUP = "1";
  try {
    warmNextTurn(world.campaignId, { tools: [tool("look")], thinking: true, wordsDecide: false });
    await waitFor(() => hung.length === 1, "the warm-up to reach the narrator");
    // Another table's turn calls the same narrator.
    await asInteractive(storyRouteKey(world.campaign().settings), () => new Promise((resolve) => setTimeout(resolve, 400)));
    await waitFor(() => hung[0].closed && !globalThis.__odmTurnWarmups.size, "the warm-up to give way");

    warmNextTurn(world.campaignId, { tools: [tool("listen")], thinking: true, wordsDecide: false });
    await waitFor(() => hung.length === 2, "the second warm-up to reach the narrator");
    await settleTurnWarmup(world.campaignId, "a first message the warm-up is not reading");
    await waitFor(() => hung[1].closed && !globalThis.__odmTurnWarmups.size, "the turn to stop a warm-up of another first message");

    // A compact or short-rules table sends nothing ahead.
    warmNextTurn(world.campaignId, { tools: [tool("smell")], thinking: true, wordsDecide: true });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(hung.length, 2, "a table whose tools follow the players' words was warmed");
  } finally {
    process.env.DM_TURN_WARMUP = "0";
    campaigns.updateStorySettings(world.campaignId, { customBaseUrl: before.customBaseUrl });
    server.close();
  }
});

// ---- where the fight opens ----

// A party of three against three, at a console (nothing plays the enemies
// forward before the board is read).
const field = await openWorld({ gameSettings: { ttsEnabled: false } });
const fieldKit = await combatKit(field);
for (const name of ["Kara", "Brom", "Sage"]) {
  field.addHero({ name, class: "fighter", level: 5, maxHp: 44, abilities: { str: 16 }, proficiencies: TRAINED });
}
const nearest = () => {
  const tokens = listTokens(getBattleMapForEncounter(field.encounter().id).id);
  const heroes = tokens.filter((token) => token.kind === "pc");
  return Math.min(
    ...tokens
      .filter((token) => token.kind === "enemy")
      .flatMap((enemy) => heroes.map((hero) => Math.max(Math.abs(hero.x - enemy.x), Math.abs(hero.y - enemy.y)))),
  );
};
const open = async (args) => {
  await fieldKit.endFight();
  const started = await field.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 3 }], ...args });
  assert.equal(started.ok, true, started.error);
  return nearest();
};

await test("start_encounter's distanceFeet sets how far the nearest enemy stands, on every board; without it an ambush opens 30 feet apart and anything else across the field.", async () => {
  for (const [feet, tiles] of [[5, 1], [10, 2], [30, 6]]) {
    for (let round = 0; round < 8; round += 1) {
      assert.equal(await open({ distanceFeet: feet }), tiles, `${feet} feet`);
    }
  }
  const apart = [];
  for (let round = 0; round < 8; round += 1) {
    apart.push(await open({}));
  }
  assert.ok(Math.max(...apart) >= 8, `the sides never opened across the field: ${apart.join(", ")}`);
  // An ambush struck from close by: one move puts a melee fighter beside the
  // nearest enemy, unless the story said how far.
  for (let round = 0; round < 4; round += 1) {
    assert.equal(await open({ ambush: "enemies" }), 6, "an ambush opened across the field");
    assert.equal(await open({ surprised: "party" }), 6, "a surprise opened across the field");
  }
  assert.equal(await open({ ambush: "party", distanceFeet: 60 }), 12, "the story's distance gave way to the ambush's");
  // A value that is no distance at all (a weak tool caller's null or "")
  // is the same as none given, never a reason to refuse the fight.
  const ai = await aiEngine(field);
  for (const sent of [null, ""]) {
    await fieldKit.endFight();
    const started = await ai.invoke("start_encounter", { enemies: [{ monster: "goblin" }], distanceFeet: sent });
    assert.equal(started.ok, true, started.error);
  }
  await fieldKit.endFight();
});

// ---- Ask the DM ----

await test("Ask the DM reads the hit points and the dice as the server holds them, whatever the narration said.", async () => {
  await kit.fight(1, { heroFaces: { [alden.id]: 20 } });
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 400 });
  kit.place(alden.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  const swing = await kit.swing(alden.id, enemy.id, [15, 4], { characterId: alden.id, targetEnemyId: enemy.id, weapon: "Longsword" });
  assert.equal(swing.ok, true, swing.error);
  world.say("dm", BLAST);
  model.script([reply({ text: JSON.stringify({ answer: "Alden is at 10 of 10.", citations: [] }) })]);
  const answer = await runAsk({ campaignId: world.campaignId, userId: alden.userId, question: "How much damage has Alden taken?", scope: "story" });
  assert.equal(answer.answer, "Alden is at 10 of 10.", JSON.stringify(answer));
  const [request] = model.requests;
  const record = userLines(request).at(-1);
  assert.match(record, /\[vitals\] Alden Veyr: 10\/10 hit points/);
  assert.match(record, /\[roll:[^\]]+\] Alden Veyr: damage[^\n]* = 7/);
  assert.match(request.messages[0].content, /\[vitals\] and \[roll\] lines/);
  await kit.endFight();
});

// ---- the after-fight card ----

const { getLatestEndedEncounter } = await import("../src/lib/db/encounters.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const card = () =>
  JSON.parse(getDatabase().prepare("SELECT summary_json AS card FROM encounters WHERE id = ?").get(getLatestEndedEncounter(world.campaignId).id).card);

await test("The blow that ends the fight is damage dealt: a weapon's is on its wielder's line, and a weapon's, a spell's and a hazard's all show in the card's total beside the kill.", async () => {
  const mage = world.addHero({ name: "Mira", level: 1, proficiencies: TRAINED, ...caster("wizard", "int", ["Magic Missile"]) });
  const kills = [
    ["a weapon", alden, (enemy) => kit.swing(alden.id, enemy.id, [15, 4], { characterId: alden.id, targetEnemyId: enemy.id, weapon: "Longsword" }), 7, true],
    // A spell's card shows its dice as rolled, not what a save let through,
    // so it is on nobody's line; the total still counts what the enemy lost.
    ["a spell", mage, (enemy) => world.invoke("cast_at_enemy", { characterId: mage.id, targetEnemyId: enemy.id, spell: "Magic Missile", level: 1 }), 3, false],
    ["a hazard", null, (enemy) => world.invoke("damage_enemy", { enemyId: enemy.id, amount: 9, source: "hazard", type: "bludgeoning" }), 3, false],
  ];
  for (const [label, hero, kill, least, credited] of kills) {
    await kit.endFight();
    await kit.fight(1, { heroFaces: { [alden.id]: 20, [mage.id]: 19 } });
    const [enemy] = world.enemies();
    kit.setEnemy(enemy.id, { maxHp: 3, currentHp: 3 });
    kit.place(alden.id, 5, 5);
    kit.place(mage.id, 4, 5);
    kit.place(enemy.id, 5, 6);
    if (hero && hero.id !== alden.id) {
      kit.giveTurn(hero.id);
    }
    const out = await kill(enemy);
    assert.equal(out.ok, true, `${label}: ${out.error}`);
    const summary = card();
    assert.equal(summary.kills, 1, label);
    assert.ok(summary.totals.dealt >= least, `${label}: ${summary.totals.dealt} dealt beside a kill`);
    if (credited) {
      assert.ok(summary.fighters.find((line) => line.characterId === hero.id).dealt >= least, `${label}: the killing blow is not on ${hero.name}'s line`);
    }
  }
});

await test("A hit missed by the wide claims read gets a focused check before it reaches the table", async () => {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [alden.id]: 20 } });
  const [enemy] = world.enemies();
  const before = enemy.currentHp;
  const clause = `Alden Veyr hits ${enemy.displayName}.`;
  const realText = "Alden holds his sword ready; no attack was rolled.";
  // The wide read fails to report the hit; the combat-only read finds it.
  model.claims([[], [{ kind:"hit", target:normalizeCreatureName(enemy.displayName, "english"), quote:clause }]]);
  model.script([reply({ text:clause }), reply({ text:realText })]);
  const dm = await model.turn(world, "I move toward the enemy and ready my sword.", alden.id, alden.userId);
  assert.ok(dm && !dm.content.includes(clause), dm?.content);
  assert.equal(world.enemies()[0].currentHp, before);
});

model.close();
finish();
