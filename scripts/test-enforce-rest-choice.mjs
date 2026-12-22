// Who spends hit dice on a short rest, and what undoing a long rest gives
// back.
//
// SRD 5.1, Short Rest: "A character can spend one or more Hit Dice at the
// end of a short rest ... the player rolls the die and adds the character's
// Constitution modifier ... The player can decide to spend an additional Hit
// Die after each roll." Decision for ODM: the player chooses; the server's
// default (spend toward half HP) applies only to a character with no player
// connected. Long Rest: one in 24 hours; a long rest the lead undoes never
// happened, so it does not hold the 24 hours shut.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-rest-choice");
const world = await openWorld();
const { subscribe } = await import("../src/lib/events.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");

const player = world.addUser("rester");
const hero = world.addHero({ user: player, class: "fighter", level: 4, maxHp: 40, abilities: { con: 14 } });
const bench = world.addHero({ class: "fighter", level: 4, maxHp: 40, abilities: { con: 14 } });
const sheet = () => world.sheet(hero.id);

// The player is at the table: their events stream is open.
const leave = subscribe(world.campaignId, () => {}, player.id);

let hitDice = null;
async function spend(dice, user = player) {
  hitDice ??= await world.route("campaigns/[campaignId]/sheet/hit-dice").catch(() => null);
  if (!hitDice) {
    return { status: 404, body: { error: "no route" } };
  }
  world.signIn(user);
  const response = await hitDice.POST(
    new Request("http://test/", { method: "POST", body: JSON.stringify({ dice }) }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  return { status: response.status, body: await response.json() };
}

await test("After a short rest a connected player chooses their own hit dice: the rest spends none for them, and each die they ask for is rolled by the server and heals them.", async () => {
  world.patch(hero.id, { currentHp: 10, hitDice: { die: "d10", total: 4, spent: 0 } });
  world.patch(bench.id, { currentHp: 10, hitDice: { die: "d10", total: 4, spent: 0 } });
  world.dice(5, 5, 5, 5, 5, 5);
  const rested = await world.invoke("take_rest", { kind: "short" });
  world.clearDice();
  assert.equal(rested.ok, true, rested.error);
  assert.equal(sheet().hitDice.spent, 0, "the rest spent the player's hit dice for them");
  assert.ok(world.sheet(bench.id).hitDice.spent > 0, "the character with no player spent nothing");
  world.dice(6);
  let reply = await spend(1);
  assert.equal(reply.status, 200, reply.body.error);
  assert.equal(sheet().hitDice.spent, 1);
  assert.equal(sheet().currentHp, 10 + 6 + 2);
  world.dice(1);
  reply = await spend(1);
  assert.equal(reply.status, 200, reply.body.error);
  assert.equal(sheet().hitDice.spent, 2);
  assert.equal(sheet().currentHp, 18 + 1 + 2);
});

await test("Outside a short rest a player cannot spend hit dice: the choice closes when the clock moves on.", async () => {
  await world.invoke("pass_time", { amount: 10, unit: "minutes" });
  const before = sheet().hitDice.spent;
  const reply = await spend(1);
  assert.equal(reply.status, 409);
  assert.equal(sheet().hitDice.spent, before);
});

await test("the player's hit dice are rolled by the server, one roll record for each spend", () => {
  const rolls = getDatabase()
    .prepare(`SELECT requested_by FROM rolls WHERE character_id = ? AND detail LIKE 'short rest:%'`)
    .all(hero.id);
  assert.deepEqual(rolls.map((row) => row.requested_by), ["player", "player"]);
});

await test("Undoing a long rest gives back the 24 hours it started: the character may take a long rest again at once.", async () => {
  world.patch(hero.id, { currentHp: 20 });
  let rested = await world.invoke("take_rest", { kind: "long" });
  assert.deepEqual(rested.result.rested.includes(sheet().name), true);
  const entry = getDatabase()
    .prepare(`SELECT id FROM sheet_audit WHERE character_id = ? AND kind = 'rest_long' ORDER BY seq DESC LIMIT 1`)
    .get(hero.id);
  const undo = await world.route("campaigns/[campaignId]/audit/[entryId]/undo");
  world.signIn(world.owner);
  const response = await undo.POST(
    new Request("http://test/", { method: "POST", body: JSON.stringify({ confirm: true }) }),
    { params: Promise.resolve({ campaignId: world.campaignId, entryId: entry.id }) },
  );
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  world.patch(hero.id, { currentHp: 20 });
  rested = await world.invoke("take_rest", { kind: "long" });
  assert.equal(rested.result.rested.includes(sheet().name), true, `a second long rest after the undo: ${rested.result.unaffected}`);
  assert.equal(sheet().currentHp, sheet().maxHp);
});

await test("A short rest leaves out a hero who dies in the death saves its hour rolls: the dead are not among those who choose hit dice, and cannot spend any.", async () => {
  const mourner = world.addUser("mourner");
  const dying = world.addHero({ user: mourner, class: "rogue", level: 4, maxHp: 28 });
  const away = subscribe(world.campaignId, () => {}, mourner.id);
  world.patch(dying.id, {
    currentHp: 0,
    hitDice: { die: "d8", total: 4, spent: 0 },
    deathSaves: { successes: 0, failures: 2, stable: false, dead: false },
  });
  world.patch(hero.id, { currentHp: 10 });
  // The rest's first death save fails: the third failure, and she dies.
  world.dice(5);
  const rested = await world.invoke("take_rest", { kind: "short" });
  world.clearDice();
  assert.equal(rested.ok, true, rested.error);
  assert.equal(world.sheet(dying.id).deathSaves.dead, true, "the rest did not roll her last death save");
  const result = JSON.stringify(rested.result);
  const name = world.sheet(dying.id).name;
  assert.ok(JSON.stringify(rested.result.deathSaves).includes(name), `the rest tells of her death: ${result}`);
  assert.ok(rested.result.choosing?.includes(sheet().name), `the living player still chooses: ${result}`);
  assert.ok(!rested.result.choosing.includes(name), `the dead hero is among those choosing hit dice: ${result}`);
  assert.ok(!rested.result.choosingNote.includes(name), `the note asks the dead hero to choose hit dice: ${result}`);
  assert.ok(!JSON.stringify(rested.result.results).includes(name), `the hit dice results name the dead hero: ${result}`);
  const reply = await spend(1, mourner);
  assert.notEqual(reply.status, 200, "the dead hero spent a hit die");
  assert.equal(world.sheet(dying.id).hitDice.spent, 0);
  away();
});

// #932: the player says how many in chat; the AI passes it on inside the
// rest it just took, instead of resting again and rolling a d20 check.
await test("Inside the short rest just taken, the AI spends the hit dice the player named this turn, with no more time passing and nothing refilled again.", async () => {
  const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
  const { handleTakeRest } = await import("../src/lib/dm/rest-tools.ts");
  const { getClock } = await import("../src/lib/db/clock.ts");
  world.patch(hero.id, { currentHp: 10, hitDice: { die: "d10", total: 4, spent: 0 } });
  const rested = await world.invoke("take_rest", { kind: "short" });
  assert.equal(rested.ok, true, rested.error);
  assert.ok(rested.result.choosing?.includes(sheet().name));
  assert.match(rested.result.choosingNote, /take_rest kind short with spend/);
  assert.match(rested.result.choosingNote, /Never request_roll a hit die/);
  const clock = getClock(world.campaignId).instant;
  const sheets = world.sheets();
  const byId = new Map(sheets.map((entry) => [entry.id, entry]));
  const call = JSON.stringify({ kind: "short", spend: [{ characterId: hero.id, dice: 1 }] });

  // No word from the player this turn: the count is theirs, so nothing is spent.
  world.say("dm", "The hour passes in the quiet of the ruin.");
  const unasked = handleTakeRest(world.campaign(), createDmTurn(world.campaignId, [], "ai").id, call, sheets, byId);
  assert.equal(unasked.retry, true, JSON.stringify(unasked));
  assert.match(unasked.error, /did not say this turn how many hit dice/);
  assert.equal(sheet().hitDice.spent, 0);

  world.say("player", "I spend 1 hit die", sheet());
  world.dice(7);
  const spent = handleTakeRest(world.campaign(), createDmTurn(world.campaignId, [], "ai").id, call, sheets, byId);
  world.clearDice();
  assert.equal(spent.ok, true, spent.error);
  assert.equal(spent.inTheRestJustTaken, true);
  assert.equal(sheet().hitDice.spent, 1, "the d10 was spent");
  assert.equal(sheet().currentHp, 10 + 7 + 2, "and healed: the face plus CON");
  assert.equal(getClock(world.campaignId).instant, clock, "no second hour passed");
  const roll = getDatabase().prepare(`SELECT detail, expression FROM rolls WHERE character_id = ? ORDER BY rowid DESC LIMIT 1`).get(hero.id);
  assert.match(roll.detail, /short rest: 1 hit die/);
  assert.match(roll.expression, /^1d10\b/, "a d10, never a d20");
});

// Play-test 2026-12-18: the GM asked "Wie viele Trefferwürfel gibt Kara
// aus?", the player answered "Einen Trefferwürfel.", and the GM narrated on
// without take_rest: nothing was spent. The turn's end spends what the
// player's words name, once, when the turn itself did not.
await test("Inside the short rest just taken, the hit dice the player named in words are spent at the turn's end when the GM spent none, and only once.", async () => {
  const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
  const { spendHitDiceInWords } = await import("../src/lib/dm/rest-tools.ts");
  const { updateGameSettings } = await import("../src/lib/db/campaigns.ts");
  updateGameSettings(world.campaignId, { tableLanguage: "german" });
  world.patch(hero.id, { currentHp: 10, hitDice: { die: "d10", total: 4, spent: 0 } });
  const rested = await world.invoke("take_rest", { kind: "short" });
  assert.equal(rested.ok, true, rested.error);
  world.say("dm", "Die Stunde vergeht. Wie viele Trefferwürfel gibt sie aus?");
  world.say("player", "Einen Trefferwürfel.", sheet());
  const turn = createDmTurn(world.campaignId, [], "ai");
  world.dice(7);
  const spent = spendHitDiceInWords(world.campaign(), turn);
  world.clearDice();
  assert.deepEqual(spent.map((row) => [row.name, row.diceSpent]), [[sheet().name, 1]]);
  assert.equal(sheet().hitDice.spent, 1);
  assert.equal(sheet().currentHp, 10 + 7 + 2);
  assert.deepEqual(spendHitDiceInWords(world.campaign(), turn), [], "the same words spend nothing twice");
  assert.equal(sheet().hitDice.spent, 1);
  // Words that name no count spend nothing.
  world.say("dm", "Sie ruht.");
  world.say("player", "Kara verbindet ihre Wunden (Trefferwürfel ausgeben).", sheet());
  assert.deepEqual(spendHitDiceInWords(world.campaign(), createDmTurn(world.campaignId, [], "ai")), []);
  assert.equal(sheet().hitDice.spent, 1);
  // A count said alone answers the GM's question about hit dice ("Zwei."),
  // and answers nothing when the GM asked about something else.
  world.say("dm", "Der Händler zählt seine Kisten. Wie viele Rationen kauft ihr?");
  world.say("player", "Zwei.", sheet());
  assert.deepEqual(spendHitDiceInWords(world.campaign(), createDmTurn(world.campaignId, [], "ai")), [], "two rations are no hit dice");
  world.say("dm", "Wie viele Trefferwürfel gibt sie noch aus?");
  world.say("player", "Zwei.", sheet());
  world.dice(3, 4);
  const answered = spendHitDiceInWords(world.campaign(), createDmTurn(world.campaignId, [], "ai"));
  world.clearDice();
  assert.deepEqual(answered.map((row) => row.diceSpent), [2]);
  assert.equal(sheet().hitDice.spent, 3);
  updateGameSettings(world.campaignId, { tableLanguage: "english" });
});

// Dice are spent on the player's words alone here, so only a spend is read
// as one. Each of these spent hit dice the player never asked to spend.
await test("At the turn's end, words that only tell of hit dice spend none: what is left, what was spent on the sheet, another character's, a line the turn never read.", async () => {
  const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
  const { spendHitDiceInWords } = await import("../src/lib/dm/rest-tools.ts");
  const { spendHitDice } = await import("../src/lib/dm/hit-dice.ts");
  const second = world.addUser("second-rester");
  const friend = world.addHero({ user: second, name: "Bram", class: "fighter", level: 4, maxHp: 40, abilities: { con: 14 } });
  const stay = subscribe(world.campaignId, () => {}, second.id);
  const fresh = async () => {
    world.patch(hero.id, { currentHp: 10, hitDice: { die: "d10", total: 4, spent: 0 } });
    world.patch(friend.id, { currentHp: 10, hitDice: { die: "d10", total: 4, spent: 0 } });
    const rested = await world.invoke("take_rest", { kind: "short" });
    assert.equal(rested.ok, true, rested.error);
    world.say("dm", "The hour passes in the quiet of the ruin.");
  };
  const atTurnEnd = (ownDice) => spendHitDiceInWords(world.campaign(), createDmTurn(world.campaignId, [], "ai"), ownDice);

  await fresh();
  world.say("player", "I have two hit dice left. What is down the stairs?", sheet());
  assert.deepEqual(atTurnEnd(), [], "what they have left is no spend");
  assert.equal(sheet().hitDice.spent, 0);

  // Another player's advice spends neither the speaker's dice nor the
  // other's: the count is each player's own.
  world.say("dm", "The fire burns low.");
  world.say("player", `${world.sheet(friend.id).name} should spend two hit dice.`, sheet());
  assert.deepEqual(atTurnEnd(), []);
  assert.deepEqual([sheet().hitDice.spent, world.sheet(friend.id).hitDice.spent], [0, 0]);

  // Spent on their own sheet, then told: the telling spends no second die.
  world.say("dm", "Embers drift up the chimney.");
  world.dice(6);
  const own = spendHitDice({ campaign: world.campaign(), turnId: null, sheetId: hero.id, requested: 1, songDie: null, reason: "short rest", requestedBy: "player" });
  world.clearDice();
  assert.equal(own.diceSpent, 1, own.error);
  world.say("player", "I spend a hit die and bind my arm.", sheet());
  assert.deepEqual(atTurnEnd(), [], "the die their sheet spent was spent again");
  assert.equal(sheet().hitDice.spent, 1);

  // A line posted while the turn runs is the next turn's to answer.
  await fresh();
  const running = createDmTurn(world.campaignId, [], "ai");
  await new Promise((resolve) => setTimeout(resolve, 5));
  world.say("player", "I spend two hit dice.", sheet());
  assert.deepEqual(spendHitDiceInWords(world.campaign(), running), [], "a line the turn never read was spent by it");
  world.dice(4, 4);
  assert.deepEqual(atTurnEnd().map((row) => row.diceSpent), [2], "the turn that answers it spends it");
  world.clearDice();

  // A seat that rolls its own dice: nothing here can wait on them, so the
  // server leaves the spend to their sheet instead of rolling for them.
  await fresh();
  world.say("player", "I spend two hit dice.", sheet());
  assert.deepEqual(atTurnEnd(new Set([player.id])), [], "the server rolled the hit dice of a seat on its own dice");
  assert.equal(sheet().hitDice.spent, 0);
  // Lent to another player, the dice are that stand-in's to roll, not the
  // owner's: the stand-in's seat is the one asked.
  const { setSheetBorrower } = await import("../src/lib/db/sheets.ts");
  setSheetBorrower(hero.id, second.id);
  assert.deepEqual(atTurnEnd(new Set([second.id])), [], "the server rolled the hit dice of a stand-in on their own dice");
  assert.equal(sheet().hitDice.spent, 0);
  setSheetBorrower(hero.id, null);

  // No hit die is spent in a fight, as take_rest and the sheet refuse there.
  await world.beginFight([{ monster: "goblin", count: 1 }]);
  const { inShortRestWindow } = await import("../src/lib/db/clock.ts");
  assert.equal(inShortRestWindow(world.campaignId, hero.id), true, "the window is still open as the fight starts");
  assert.deepEqual(atTurnEnd(), [], "hit dice were spent in a fight");
  assert.equal(sheet().hitDice.spent, 0);
  await world.invoke("end_encounter", { outcome: "truce" });
  stay();
});

await test("The AI's request_roll for a hit die is refused before anything is rolled, pointing at take_rest.", async () => {
  const { createDmTurn, getDmTurn } = await import("../src/lib/db/dm-turns.ts");
  const { handleRequestRoll } = await import("../src/lib/dm/invoke-roll.ts");
  const sheets = world.sheets();
  const turn = getDmTurn(createDmTurn(world.campaignId, [], "ai").id);
  const before = getDatabase().prepare(`SELECT COUNT(*) AS n FROM rolls`).get().n;
  const refused = handleRequestRoll(
    world.campaign(),
    turn,
    JSON.stringify({ kind: "custom", characterId: hero.id, expression: "1d20+1", reason: "Jason spends a hit die to heal" }),
    sheets,
    new Map(sheets.map((entry) => [entry.id, entry])),
    new Set(),
    { toolCallId: "call-1" },
    true,
  );
  assert.equal(refused.retry, true, JSON.stringify(refused));
  assert.match(refused.error, /through take_rest, never request_roll/);
  assert.equal(getDatabase().prepare(`SELECT COUNT(*) AS n FROM rolls`).get().n, before, "nothing was rolled");
});

// The whole turn, as the play-test ran it: the GM asks, the player answers,
// the model narrates on with no call, and the turn's end spends the dice.
await test("A turn whose reply spends no hit dice spends the ones the player named as it ends.", async () => {
  const { fakeModel, reply, settleQueue } = await import("./lib/enforce-narrator.mjs");
  const { updateGameSettings } = await import("../src/lib/db/campaigns.ts");
  updateGameSettings(world.campaignId, { ttsEnabled: false });
  const model = await fakeModel();
  model.pointAt(world);
  world.patch(hero.id, { currentHp: 10, hitDice: { die: "d10", total: 4, spent: 0 } });
  const rested = await world.invoke("take_rest", { kind: "short" });
  assert.equal(rested.ok, true, rested.error);
  world.say("dm", "The hour passes. How many hit dice does she spend?");
  model.script([reply({ text: "She binds her wounds by the fire and breathes easier." })]);
  world.dice(6, 3);
  await model.turn(world, "Two hit dice.", hero.id, player.id);
  await settleQueue(world.campaignId);
  world.clearDice();
  assert.equal(sheet().hitDice.spent, 2, "the dice the player named were not spent");
  assert.equal(sheet().currentHp, 10 + 6 + 2 + 3 + 2);
  model.close();
});

leave();
world.close();
finish();
