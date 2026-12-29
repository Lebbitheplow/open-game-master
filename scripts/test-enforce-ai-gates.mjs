// The AI DM asks the engine for damage, healing and binding conditions
// rather than writing them (docs/dnd-rules-audit-2026-10-09-extent.md, F17;
// src/lib/dm/ai-gate.ts):
//
//   - apply_damage, heal, damage_enemy and split_damage take dice the server
//     rolls, or a total the model asked the server for this turn
//     (request_roll) that has paid for nothing yet; a number of the model's
//     own is refused and nothing changes. Which rolls were asked for, and
//     which have paid, the turn keeps (dm-turns.ts askedRollIds,
//     paidRollIds; issue #1073): no case here passes because a roll was
//     stamped afterwards.
//   - set_condition lays a binding condition only after the save the server
//     rolls; clear_condition never lifts one a spell or a save keeps.
//   - The console keeps its free hand.
//
// Dice forced; every check reads a stored sheet or enemy row.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call as callRoute } from "./lib/enforce-campaign.mjs";
import { call as modelCall, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-ai-gates");
const world = await openWorld();
const kit = await combatKit(world);
const { createDmTurn, getDmTurn, listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { getRoll } = await import("../src/lib/db/rolls.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { getLatestEndedEncounter } = await import("../src/lib/db/encounters.ts");
const { gateAiCall } = await import("../src/lib/dm/ai-gate.ts");

const hero = world.addHero({ class: "fighter", level: 5, maxHp: 40, abilities: { wis: 10 }, proficiencies: TRAINED });

// One AI DM turn: every call in it shares the turn, as the model's do.
function aiTurn() {
  const turn = createDmTurn(world.campaignId, []);
  return (name, args = {}) => invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args });
}

async function stage() {
  await kit.endFight();
  await kit.fight(1);
  world.patch(hero.id, { currentHp: 40, tempHp: 0, conditions: [], conditionMeta: {} });
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 100 });
  return enemy;
}
const hp = () => world.sheet(hero.id).currentHp;

// ---- an attack asked for as a roll ----

await test("An attack rolled against a creature out of a fight is sent to start_encounter, and in one to pc_attack (issue 1686).", async () => {
  await kit.endFight();
  const ask = { characterId: hero.id, kind: "attack", againstMonster: "Dorran", advantage: "advantage", advantageSource: "other", advantageReason: "asleep", reason: "a blade across a sleeping sentry's throat" };
  const quiet = await aiTurn()("request_roll", ask);
  assert.equal(quiet.ok, false);
  assert.match(quiet.error, /attack on Dorran starts a fight, even on someone asleep.*start_encounter/);
  assert.doesNotMatch(quiet.error, /contest/);
  await stage();
  const fighting = await aiTurn()("request_roll", ask);
  assert.equal(fighting.ok, false);
  assert.match(fighting.error, /pc_attack/);
});

// ---- damage and healing ----

await test("The AI's bare damage number is refused and the hit points stay.", async () => {
  await stage();
  const out = await aiTurn()("apply_damage", { characterId: hero.id, amount: 7, type: "slashing", reason: "a goblin's scimitar" });
  assert.equal(out.ok, false, "the model wrote damage the server never rolled");
  assert.equal(hp(), 40);
});

await test("Dice the AI sends are rolled by the server: 2d6 of 3 and 4 is 7.", async () => {
  await stage();
  world.dice(3, 4);
  const out = await aiTurn()("apply_damage", { characterId: hero.id, dice: "2d6", type: "bludgeoning", reason: "falling rubble" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(hp(), 33);
});

await test("Dice the AI sends for harm are on record as the roll of the words it gave for the harm, with the character as its target; healing dice name no roller.", async () => {
  await stage();
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  const call = aiTurn();
  const harm = await call("apply_damage", { characterId: hero.id, dice: "2d6", type: "bludgeoning", reason: "falling rubble" });
  assert.equal(harm.ok, true, harm.error);
  const [rubble] = listRecentRolls(world.campaignId, 1);
  assert.equal(rubble.kind, "damage");
  assert.deepEqual(rubble.attacker, { kind: "hazard", id: null, name: "falling rubble", hazard: "named" });
  assert.equal(rubble.characterId, hero.id);
  assert.equal(rubble.detail, `2d6 bludgeoning on ${world.sheet(hero.id).name}`);
  // Healing is no attack and no damage: it names no roller, as before.
  const mend = await call("heal", { characterId: hero.id, dice: "2d4+2" });
  assert.equal(mend.ok, true, mend.error);
  const [healed] = listRecentRolls(world.campaignId, 1);
  assert.equal(healed.kind, "custom");
  assert.equal(healed.attacker, null);
});

await test("A damage total the server rolled this turn is accepted once, and only once.", async () => {
  await stage();
  const call = aiTurn();
  world.dice(5);
  const rolled = await call("request_roll", { characterId: hero.id, kind: "damage", expression: "1d8", reason: "poison" });
  world.clearDice();
  assert.equal(rolled.ok, true, rolled.error);
  const first = await call("apply_damage", { characterId: hero.id, amount: 5, type: "poison" });
  assert.equal(first.ok, true, first.error);
  assert.equal(hp(), 35);
  const again = await call("apply_damage", { characterId: hero.id, amount: 5, type: "poison" });
  assert.equal(again.ok, false, "one roll paid for two hits");
  assert.equal(hp(), 35);
});

await test("Dice the AI sent for damage pay once: the same total sent bare afterwards is refused.", async () => {
  await stage();
  const call = aiTurn();
  world.dice(3, 4);
  const first = await call("apply_damage", { characterId: hero.id, dice: "2d6", type: "bludgeoning", reason: "falling rubble" });
  world.clearDice();
  assert.equal(first.ok, true, first.error);
  assert.equal(hp(), 33);
  const again = await call("apply_damage", { characterId: hero.id, amount: 7, type: "bludgeoning" });
  assert.equal(again.ok, false, "the rubble's 7 landed a second time");
  assert.equal(hp(), 33);
});

await test("Dice the AI sent for healing pay once: the same total sent bare afterwards is refused.", async () => {
  await stage();
  world.patch(hero.id, { currentHp: 20 });
  const call = aiTurn();
  world.dice(2, 3);
  const first = await call("heal", { characterId: hero.id, dice: "2d4+2" });
  world.clearDice();
  assert.equal(first.ok, true, first.error);
  assert.equal(hp(), 27);
  const again = await call("heal", { characterId: hero.id, amount: 7 });
  assert.equal(again.ok, false, "one roll healed twice");
  assert.equal(hp(), 27);
});

await test("A total the engine rolled and landed inside its own call pays for no bare number: a fall's damage is not dealt again.", async () => {
  await stage();
  const call = aiTurn();
  world.dice(2, 3, 4);
  const fall = await call("apply_hazard", { type: "falling", feet: 30, characterIds: [hero.id] });
  world.clearDice();
  assert.equal(fall.ok, true, fall.error);
  assert.equal(hp(), 31, "30 feet is 3d6: 2, 3 and 4");
  const again = await call("apply_damage", { characterId: hero.id, amount: 9, type: "bludgeoning" });
  assert.equal(again.ok, false, "the fall's 9 landed a second time");
  assert.equal(hp(), 31);
});

await test("A total the AI asked for still pays after another call's dice came up the same.", async () => {
  await stage();
  const call = aiTurn();
  world.dice(4);
  const asked = await call("request_roll", { characterId: hero.id, kind: "damage", expression: "1d8", reason: "acid" });
  world.clearDice();
  assert.equal(asked.ok, true, asked.error);
  world.dice(1, 1, 2);
  const fall = await call("apply_hazard", { type: "falling", feet: 30, characterIds: [hero.id] });
  world.clearDice();
  assert.equal(fall.ok, true, fall.error);
  assert.equal(hp(), 36);
  const acid = await call("apply_damage", { characterId: hero.id, amount: 4, type: "acid" });
  assert.equal(acid.ok, true, acid.error);
  assert.equal(hp(), 32);
  const again = await call("apply_damage", { characterId: hero.id, amount: 4, type: "acid" });
  assert.equal(again.ok, false, "the fall's 4 paid for a second splash");
  assert.equal(hp(), 32);
});

await test("A total the engine rolled and used inside its own call is no blow the character dealt: the fight's card counts nothing for a fall or rubble that hurt them.", async () => {
  await stage();
  const call = aiTurn();
  world.dice(2, 3, 4);
  const fall = await call("apply_hazard", { type: "falling", feet: 30, characterIds: [hero.id] });
  world.clearDice();
  assert.equal(fall.ok, true, fall.error);
  world.dice(3, 4);
  const rubble = await call("apply_damage", { characterId: hero.id, dice: "2d6", type: "bludgeoning", reason: "falling rubble" });
  world.clearDice();
  assert.equal(rubble.ok, true, rubble.error);
  assert.equal(hp(), 24);
  const ended = await world.invoke("end_encounter", { outcome: "victory" });
  assert.equal(ended.ok, true, ended.error);
  const card = getLatestEndedEncounter(world.campaignId).summaryCard;
  const line = card.fighters.find((fighter) => fighter.characterId === hero.id);
  assert.ok(line, JSON.stringify(card.fighters));
  assert.equal(line.dealt, 0, "the fall's 9 and the rubble's 7 read as damage the hero dealt");
});

await test("Dice thrown as a waiting roll lands on the AI's turn pay for no bare number: a coat of poison's damage, on the turn now, is not dealt again.", async () => {
  // A table of its own: the turn waits on a player's choice and resumes.
  const table = await openWorld({ gameSettings: { ttsEnabled: false } });
  const tableKit = await combatKit(table);
  const model = await fakeModel();
  try {
    model.pointAt(table);
    const blade = table.addHero({
      name: "Vex", class: "fighter", level: 5, maxHp: 44, abilities: { str: 16 }, proficiencies: TRAINED,
      equipment: [{ name: "Longsword", qty: 1, equipped: true }, { name: "Poison, Basic (vial)", qty: 1 }],
    });
    const coated = await table.invoke("use_item", { characterId: blade.id, item: "Poison, Basic (vial)" });
    assert.equal(coated.ok, true, coated.error);
    await tableKit.fight(1, { heroFaces: { [blade.id]: 19 } });
    const [enemy] = table.enemies();
    tableKit.setEnemy(enemy.id, { maxHp: 400, currentHp: 400, ac: 15 });
    tableKit.place(blade.id, 5, 5);
    tableKit.place(enemy.id, 5, 6);
    // A held Bardic Inspiration die: the 11 that misses AC 15 waits on it.
    table.patch(blade.id, { conditions: [...table.sheet(blade.id).conditions, "bardic inspiration (d8)"] });
    model.script([reply({ calls: [modelCall("pc_attack", { characterId: blade.id, targetEnemyId: enemy.id })] }), reply({ text: "The blade bites." })]);
    table.dice(5);
    await model.turn(table, "I swing at the goblin.", blade.id, table.sheet(blade.id).userId);
    table.clearDice();
    const [pending] = listOpenPendingRolls(table.campaignId);
    assert.equal(pending?.parkedFor, "after_roll", "the miss does not wait on the die");
    table.signIn({ id: pending.userId });
    // The die (a hit), the sword's d8, the creature's save (a 1 fails), the d4.
    table.dice(6, 4, 1, 3);
    const landed = await callRoute(await table.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]/after-roll"), "POST", { use: "bardic" }, { campaignId: table.campaignId, pendingRollId: pending.id });
    table.clearDice();
    assert.equal(landed.status, 200, JSON.stringify(landed.json));
    await settleQueue(table.campaignId);
    const thrown = getDmTurn(pending.turnId).rollIds.map((id) => getRoll(id));
    const poison = thrown.find((roll) => /basic poison/i.test(roll?.detail ?? ""));
    assert.ok(poison, `the coat's damage is not on the turn: ${thrown.map((roll) => roll?.detail).join(", ")}`);
    const blow = thrown.find((roll) => roll?.kind === "damage" && roll.id !== poison.id);
    assert.ok(blow, "the hit's damage is not on the turn");
    const before = table.sheet(blade.id).currentHp;
    const call = (name, args) => invokeEngine(table.campaign(), { kind: "ai", turnId: pending.turnId }, { name, args });
    // Neither is a roll the model asked for: the landing threw the poison's
    // dice and the blow's own, and the gate is seen to refuse both.
    for (const roll of [poison, blow]) {
      const again = await call("apply_damage", { characterId: blade.id, amount: roll.total, type: "poison" });
      assert.equal(again.ok, false, `the ${roll.total} of "${roll.detail}" paid for a bare number`);
      assert.match(String(again.error), /rolled by the server, never written/, "refused, but not by the number gate");
      assert.equal(table.sheet(blade.id).currentHp, before);
    }
    // The turn still takes a total the model asks for: the gate refused the
    // two above for what they were, not because this turn takes no number.
    table.dice(5);
    const asked = await call("request_roll", { characterId: blade.id, kind: "damage", expression: "1d8", reason: "a splash of acid" });
    table.clearDice();
    assert.equal(asked.ok, true, asked.error);
    assert.notEqual(poison.total, 5);
    assert.notEqual(blow.total, 5);
    const paid = await call("apply_damage", { characterId: blade.id, amount: 5, type: "acid" });
    assert.equal(paid.ok, true, paid.error);
    assert.equal(table.sheet(blade.id).currentHp, before - 5);
  } finally {
    model.close();
    table.close();
  }
});

await test("The AI's bare healing number is refused; healing dice are rolled by the server.", async () => {
  await stage();
  world.patch(hero.id, { currentHp: 20 });
  const call = aiTurn();
  const bare = await call("heal", { characterId: hero.id, amount: 15 });
  assert.equal(bare.ok, false);
  assert.equal(hp(), 20);
  world.dice(2, 3);
  const rolled = await call("heal", { characterId: hero.id, dice: "2d4+2" });
  world.clearDice();
  assert.equal(rolled.ok, true, rolled.error);
  assert.equal(hp(), 27);
});

await test("damage_enemy from a hazard takes dice from the AI, never a bare number.", async () => {
  const enemy = await stage();
  const call = aiTurn();
  const bare = await call("damage_enemy", { enemyId: enemy.id, amount: 25, type: "fire", source: "hazard", reason: "burning oil" });
  assert.equal(bare.ok, false);
  assert.equal(kit.enemy(enemy.id).currentHp, 100);
  world.dice(6, 6);
  const dice = await call("damage_enemy", { enemyId: enemy.id, dice: "2d6", type: "fire", source: "hazard", reason: "burning oil" });
  world.clearDice();
  assert.equal(dice.ok, true, dice.error);
  assert.equal(kit.enemy(enemy.id).currentHp, 88);
});

// The two calls the tools offer for a hazard's harm: request_roll, then the
// total. The gate stamped the paying roll with the creature's id, the mark of
// a blow the server had landed there, and the double-apply guard answered
// the very call the roll paid for with "already applied".
await test("A total the AI rolled for a hazard and then sent for a creature lands on it once: it loses the hit points, and the same number sent again is refused.", async () => {
  const enemy = await stage();
  const turn = createDmTurn(world.campaignId, []);
  const call = (name, args) => invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args });
  world.dice(5);
  const rolled = await call("request_roll", { kind: "damage", expression: "1d8", reason: "burning oil" });
  world.clearDice();
  assert.equal(rolled.ok, true, rolled.error);
  const oil = { enemyId: enemy.id, amount: 5, type: "fire", source: "hazard", reason: "burning oil" };
  const first = await call("apply_damage", oil);
  assert.equal(first.ok, true, first.error);
  assert.doesNotMatch(JSON.stringify(first), /already applied/, "the hazard's own total was taken for a blow already landed");
  assert.equal(kit.enemy(enemy.id).currentHp, 95, "the oil's 5 did not land");
  const kept = getDmTurn(turn.id);
  const [paid] = kept.rollIds.map((id) => getRoll(id));
  assert.deepEqual(kept.askedRollIds, [paid.id], "the roll the AI asked for is not on the turn's asked list");
  assert.deepEqual(kept.paidRollIds, [paid.id], "the roll that paid is not on the turn's paid list");
  assert.equal(paid.applied, false, "a total that paid for a number is stamped as landed");
  assert.equal(paid.targetEnemyId, null, "a total that paid for a number reads as a blow the server landed");
  const again = await call("apply_damage", oil);
  assert.equal(again.ok, false, "one roll paid for two hits");
  assert.match(String(again.error), /rolled by the server, never written/, "refused, but not by the number gate");
  assert.equal(kit.enemy(enemy.id).currentHp, 95);
});

await test("A total the AI rolled and then sent for a character is no blow that character dealt: the fight's card counts nothing for the poison that hurt them.", async () => {
  await stage();
  const call = aiTurn();
  world.dice(5);
  const rolled = await call("request_roll", { characterId: hero.id, kind: "damage", expression: "1d8", reason: "poison" });
  world.clearDice();
  assert.equal(rolled.ok, true, rolled.error);
  const poison = await call("apply_damage", { characterId: hero.id, amount: 5, type: "poison" });
  assert.equal(poison.ok, true, poison.error);
  assert.equal(hp(), 35);
  const ended = await world.invoke("end_encounter", { outcome: "victory" });
  assert.equal(ended.ok, true, ended.error);
  const line = getLatestEndedEncounter(world.campaignId).summaryCard.fighters.find((fighter) => fighter.characterId === hero.id);
  assert.ok(line, "the hero has no line on the card");
  assert.equal(line.taken, 5);
  assert.equal(line.dealt, 0, "the poison's 5 reads as damage the hero dealt");
});

// The roll's own stamp was written to the database as the gate took the
// total. The turn's paid list is written the same way, on the stored row at
// once, and not left to the next save of the turn in hand.
await test("A payment is on the turn's stored row from the moment the gate takes the total, before the turn in hand is saved: a turn that halts there cannot spend the roll a second time.", async () => {
  await stage();
  const turn = createDmTurn(world.campaignId, []);
  world.dice(5);
  const rolled = await invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name: "request_roll", args: { characterId: hero.id, kind: "damage", expression: "1d8", reason: "poison" } });
  world.clearDice();
  assert.equal(rolled.ok, true, rolled.error);
  const sheetsById = new Map([[hero.id, world.sheet(hero.id)]]);
  const sent = JSON.stringify({ characterId: hero.id, amount: 5, type: "poison" });
  const inHand = getDmTurn(turn.id);
  assert.equal(inHand.askedRollIds.length, 1, "the roll the AI asked for is not on the turn's asked list");
  const first = gateAiCall("apply_damage", sent, { campaign: world.campaign(), turn: inHand, sheetsById });
  assert.ok("args" in first, `the gate refused the total the AI asked for: ${JSON.stringify(first)}`);
  assert.deepEqual(getDmTurn(turn.id).paidRollIds, inHand.askedRollIds, "the payment is on the turn in hand and not on its stored row");
  // The turn in hand is lost unsaved. Read again, the turn holds the payment.
  const again = gateAiCall("apply_damage", sent, { campaign: world.campaign(), turn: getDmTurn(turn.id), sheetsById });
  assert.ok("result" in again, "the roll paid a second time once the turn in hand was lost");
});

// A connected agent program's calls are not queued: two can each hold a copy
// of the turn read before either paid. The payment is taken on the stored
// row, so the second finds the roll spent.
await test("Two copies of one turn, each read before the other paid, cannot both spend the same roll: the second is refused.", async () => {
  await stage();
  const turn = createDmTurn(world.campaignId, []);
  world.dice(5);
  const rolled = await invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name: "request_roll", args: { characterId: hero.id, kind: "damage", expression: "1d8", reason: "poison" } });
  world.clearDice();
  assert.equal(rolled.ok, true, rolled.error);
  const sheetsById = new Map([[hero.id, world.sheet(hero.id)]]);
  const sent = JSON.stringify({ characterId: hero.id, amount: 5, type: "poison" });
  const [one, other] = [getDmTurn(turn.id), getDmTurn(turn.id)];
  const first = gateAiCall("apply_damage", sent, { campaign: world.campaign(), turn: one, sheetsById });
  assert.ok("args" in first, `the gate refused the total the AI asked for: ${JSON.stringify(first)}`);
  assert.deepEqual(other.paidRollIds, [], "the second copy was read after the payment, so this case holds nothing");
  const second = gateAiCall("apply_damage", sent, { campaign: world.campaign(), turn: other, sheetsById });
  assert.ok("result" in second, "a second copy of the turn spent the roll the first had spent");
  assert.deepEqual(getDmTurn(turn.id).paidRollIds, one.askedRollIds, "the roll is on the paid list more than once");
});

// A damage roll that names a creature is landed by the server as it resolves
// (enemy-blow.ts autoApplyDamageRoll), so nothing of it is left to send and
// it is not marked as asked for. One that names no creature still standing is
// answered that it was not applied and told to send the total: that one is
// marked, and pays.
await test("A damage roll the AI aimed at a creature is landed by the server and pays for no bare number after; one that named no creature still standing was not landed, and its total pays once.", async () => {
  const enemy = await stage();
  const turn = createDmTurn(world.campaignId, []);
  const call = (name, args) => invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args });
  world.dice(5);
  const landed = await call("request_roll", { kind: "damage", expression: "1d8", targetEnemyId: enemy.id, reason: "a falling beam" });
  world.clearDice();
  assert.equal(landed.ok, true, landed.error);
  assert.equal(kit.enemy(enemy.id).currentHp, 95, "the server did not land the roll on the creature it named");
  assert.deepEqual(getDmTurn(turn.id).askedRollIds, [], "a roll the server landed itself is marked as one left to send");
  const again = await call("apply_damage", { characterId: hero.id, amount: 5, type: "bludgeoning" });
  assert.equal(again.ok, false, "the beam's 5 paid for a second blow");
  assert.match(String(again.error), /rolled by the server, never written/, "refused, but not by the number gate");
  assert.equal(hp(), 40);
  world.dice(6);
  const missed = await call("request_roll", { kind: "damage", expression: "1d8", targetEnemyId: "no-such-creature", reason: "a second beam" });
  world.clearDice();
  assert.equal(missed.ok, true, missed.error);
  assert.match(JSON.stringify(missed), /NOT applied/, "the roll that named nobody was not answered so");
  assert.equal(getDmTurn(turn.id).askedRollIds.length, 1, "the roll the server could not land is not marked as asked for");
  const beam = { enemyId: enemy.id, amount: 6, type: "bludgeoning", source: "hazard", reason: "a second beam" };
  const sent = await call("apply_damage", beam);
  assert.equal(sent.ok, true, sent.error);
  assert.equal(kit.enemy(enemy.id).currentHp, 89, "the total the AI was told to send did not land");
  const twice = await call("apply_damage", beam);
  assert.equal(twice.ok, false, "one roll paid for two hits");
  assert.equal(kit.enemy(enemy.id).currentHp, 89);
});

// The guard reads as it did: the stamp of a blow the server landed. That
// blow's own number sent bare never reaches it on an AI's turn, since the
// number gate refuses it first. What reaches it is harm the server rolled
// that comes to the same total for the same creature, sent here as dice (a
// total rolled with request_roll that comes to the same reaches it too).
// Pinned as it is on both sides of the fix, not judged.
await test("The double-apply guard reads as it did: after a blow the server landed, its number sent bare is refused by the number gate, and dice sent for the same creature that come to the same total are answered as already applied.", async () => {
  await kit.endFight();
  world.patch(hero.id, { currentHp: 40, tempHp: 0, conditions: [], conditionMeta: {}, equipment: [{ name: "Longsword", qty: 1, equipped: true }] });
  try {
    await kit.fight(1, { heroFaces: { [hero.id]: 19 } });
    const [enemy] = world.enemies();
    kit.setEnemy(enemy.id, { maxHp: 100, currentHp: 100, ac: 10 });
    kit.place(hero.id, 5, 5);
    kit.place(enemy.id, 5, 6);
    world.say("player", "I swing at the goblin.", world.sheet(hero.id));
    const turn = createDmTurn(world.campaignId, []);
    const call = (name, args) => invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args });
    // The d20 (a hit on AC 10), then the sword's d8.
    world.dice(15, 4);
    const swing = await call("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id });
    world.clearDice();
    assert.equal(swing.ok, true, swing.error);
    const blow = getDmTurn(turn.id).rollIds.map((id) => getRoll(id)).find((roll) => roll?.kind === "damage" && roll.applied && roll.targetEnemyId === enemy.id);
    assert.ok(blow, "the swing landed no damage the server stamped on the creature");
    const before = kit.enemy(enemy.id).currentHp;
    assert.equal(before, 100 - blow.total);
    const cut = { enemyId: enemy.id, type: "slashing", source: "hazard", reason: "the same cut, sent again" };
    const bare = await call("apply_damage", { ...cut, amount: blow.total });
    assert.equal(bare.ok, false, "the blow's number paid for a second hit");
    assert.match(String(bare.error), /rolled by the server, never written/, "refused, but not by the number gate");
    world.dice(4);
    const dice = await call("apply_damage", { ...cut, dice: blow.expression });
    world.clearDice();
    assert.equal(dice.ok, true, dice.error);
    assert.match(JSON.stringify(dice), /already applied/, "the call was not answered that the damage had landed");
    assert.equal(kit.enemy(enemy.id).currentHp, before, `the blow of ${blow.total} landed a second time`);
  } finally {
    world.clearDice();
    world.patch(hero.id, { equipment: [] });
  }
});

await test("split_damage from the AI needs the server's roll.", async () => {
  const enemy = await stage();
  const out = await aiTurn()("split_damage", { amount: 20, type: "fire", targets: [{ enemyId: enemy.id, share: "full" }, { characterId: hero.id, share: "half" }] });
  assert.equal(out.ok, false);
  assert.equal(hp(), 40);
  assert.equal(kit.enemy(enemy.id).currentHp, 100);
});

// ---- binding conditions ----

await test("The AI cannot paralyze a character without a save; with one, the server rolls it first.", async () => {
  await stage();
  const call = aiTurn();
  const bare = await call("set_condition", { characterId: hero.id, condition: "paralyzed", rounds: 10 });
  assert.equal(bare.ok, false);
  assert.equal(world.sheet(hero.id).conditions.includes("paralyzed"), false);
  world.dice(19);
  const made = await call("set_condition", { characterId: hero.id, condition: "paralyzed", saveAbility: "wis", saveDc: 13 });
  world.clearDice();
  assert.equal(made.ok, true, made.error);
  assert.equal(world.sheet(hero.id).conditions.includes("paralyzed"), false, "a made save still paralyzed");
  world.dice(2);
  const failed = await call("set_condition", { characterId: hero.id, condition: "paralyzed", saveAbility: "wis", saveDc: 13 });
  world.clearDice();
  assert.equal(failed.ok, true, failed.error);
  assert.ok(world.sheet(hero.id).conditions.includes("paralyzed"));
});

await test("The AI cannot lift a paralysis a spell keeps; the console can.", async () => {
  await stage();
  world.patch(hero.id, { conditions: ["paralyzed"], conditionMeta: { paralyzed: { spell: "Hold Person", source: "someone", saveEnds: { ability: "wis", dc: 13 } } } });
  const out = await aiTurn()("clear_condition", { characterId: hero.id, condition: "paralyzed" });
  assert.equal(out.ok, false);
  assert.ok(world.sheet(hero.id).conditions.includes("paralyzed"));
  const console = await world.invoke("clear_condition", { characterId: hero.id, condition: "paralyzed" });
  assert.equal(console.ok, true, console.error);
  assert.equal(world.sheet(hero.id).conditions.includes("paralyzed"), false);
});

await test("The console's own bare numbers still land.", async () => {
  await stage();
  const out = await world.invoke("apply_damage", { characterId: hero.id, amount: 6, type: "slashing" });
  assert.equal(out.ok, true, out.error);
  assert.equal(hp(), 34);
});

// ---- treasure ----

await test("A hoard is rolled and paid once a turn: the same roll_treasure again in that turn pays nothing more and reports the first payout.", async () => {
  await kit.endFight();
  const call = aiTurn();
  const before = world.sheet(hero.id).gold;
  const first = await call("roll_treasure", { cr: 4, characterIds: [hero.id], reason: "the ogre's chest" });
  assert.equal(first.ok, true, first.error);
  const paid = world.sheet(hero.id).gold - before;
  assert.ok(paid > 0, "the hoard paid");
  assert.equal(paid, first.result.totalGold);
  const again = await call("roll_treasure", { cr: 4, characterIds: [hero.id], reason: "The ogre's chest" });
  assert.equal(again.ok, true, again.error);
  assert.equal(world.sheet(hero.id).gold - before, paid, "the coin moved once");
  assert.equal(again.result.totalGold, first.result.totalGold);
  assert.match(again.result.note, /already rolled and paid this turn/);
  // Another hoard in the same turn is its own, and so is the next turn's.
  const purse = await call("roll_treasure", { cr: 4, characterIds: [hero.id], reason: "the ogre's purse", individual: true });
  assert.notEqual(purse.result.repeat, true);
  const later = await aiTurn()("roll_treasure", { cr: 4, characterIds: [hero.id], reason: "the ogre's chest" });
  assert.notEqual(later.result.repeat, true);
});

// Play-test 2026-12-18 (round 1): the server shared out a won fight's XP
// (25 each, "encounter victory"), then Qwen awarded the fight again, 25 and
// then 50: 100 XP for one goblin fight. The fight's experience is the
// server's; the AI's award of it again is refused, and an award for
// something else stands.
await test("The AI's award of a won fight's XP the server already shared out is refused; an award for something else stands.", async () => {
  const { share } = await wonFight();
  const xp = () => world.sheet(hero.id).xp;
  const before = xp();
  const call = aiTurn();
  for (const [name, args] of [
    ["party_award", { characterIds: [hero.id], xp: share, reason: "Belohnung" }],
    ["party_award", { characterIds: [hero.id], xp: share + 25, reason: "Sieg über die Goblins" }],
    ["award_xp", { characterIds: [hero.id], amount: share * 2, reason: "for winning the fight" }],
    ["party_award", { characterIds: [hero.id], xp: share, reason: "Victoire sur les gobelins" }],
  ]) {
    const refused = await call(name, args);
    // The same amount for no named reason may be for something else, so it is
    // asked about; the fight itself is over, and nothing is left to send.
    assert.equal(args.reason === "Belohnung" ? refused.retry : refused.refused === "rules", true, `${name} ${JSON.stringify(args)}: ${JSON.stringify(refused)}`);
    assert.match(refused.error, /already/);
    assert.equal(xp(), before, "no experience was added twice");
  }
  const quest = await call("party_award", { characterIds: [hero.id], xp: share + 30, reason: "Auftrag des Hauptmanns erfüllt" });
  assert.equal(quest.ok, true, quest.error);
  assert.equal(xp(), before + share + 30);
});

// The fight ended, by the console, with the server's share paid: what the
// share was, and the audit row that holds it.
async function wonFight(outcome = "victory") {
  await kit.endFight();
  await kit.fight(1);
  const since = new Date().toISOString();
  const ended = await world.invoke("end_encounter", { outcome });
  assert.equal(ended.ok, true, ended.error);
  const share = Number(/(\d+) XP each/.exec(String(ended.result.xpAwarded ?? ""))?.[1] ?? 0);
  assert.ok(share > 0, JSON.stringify(ended.result));
  const { listAuditSince } = await import("../src/lib/db/sheet-audit.ts");
  const row = listAuditSince(world.campaignId, since).find((entry) => entry.kind === "award_xp" && entry.characterId === hero.id);
  return { share, row };
}

// Refused every time it was the share's amount, a quest worth what the fight
// was worth could not be awarded whatever its reason said, and the refusal's
// advice ("a reason that says what") was no way out.
await test("An award of the fight share's own amount that names no fight is asked about once, and stands when it comes again saying what it is for.", async () => {
  const { share } = await wonFight();
  const xp = () => world.sheet(hero.id).xp;
  const before = xp();
  const call = aiTurn();
  const asked = await call("party_award", { characterIds: [hero.id], xp: share, reason: "Auftrag des Hauptmanns erfüllt" });
  assert.equal(asked.retry, true, JSON.stringify(asked));
  assert.match(asked.error, /same amount again.*send it again with a reason that says so/);
  assert.equal(xp(), before);
  const again = await call("party_award", { characterIds: [hero.id], xp: share, reason: "Quest: the captain's errand, done" });
  assert.equal(again.ok, true, again.error);
  assert.equal(xp(), before + share);
  // The fight itself, in that amount or any other, is refused however often it is sent.
  for (const reason of ["Sieg über die Goblins", "the battle at the bridge"]) {
    assert.equal((await call("party_award", { characterIds: [hero.id], xp: share, reason })).refused, "rules", reason);
  }
  assert.equal(xp(), before + share);
  // The next fight's share is asked about anew.
  const next = await wonFight();
  const later = await aiTurn()("party_award", { characterIds: [hero.id], xp: next.share, reason: "Belohnung" });
  assert.equal(later.retry, true, JSON.stringify(later));
});

await test("A fight's XP sent again beside gold or an item is told to send the spoils again without it, and they are handed out.", async () => {
  const { share } = await wonFight();
  world.patch(hero.id, { gold: 5, copper: 0 });
  const call = aiTurn();
  const refused = await call("party_award", { characterIds: [hero.id], xp: share + 25, gold: 20, reason: "Sieg über die Goblins" });
  assert.equal(refused.retry, true, JSON.stringify(refused));
  assert.match(refused.error, /send party_award again without xp to give its gold and its item/);
  assert.equal(world.sheet(hero.id).gold, 5, "nothing was handed out");
  const spoils = await call("party_award", { characterIds: [hero.id], gold: 20, reason: "Sieg über die Goblins" });
  assert.equal(spoils.ok, true, spoils.error);
  assert.equal(world.sheet(hero.id).gold, 25);
  // With no spoils in the call, nothing is said of them.
  const bare = await call("party_award", { characterIds: [hero.id], xp: share + 25, reason: "Sieg über die Goblins" });
  assert.doesNotMatch(bare.error, /without xp/);
});

await test("A share undone in the sheet log is no share: the GM may then award the fight itself; a fight ended by truce counts as shared, and so does one whose characters are sent by name.", async () => {
  const won = await wonFight();
  const xp = () => world.sheet(hero.id).xp;
  const before = xp();
  const named = await aiTurn()("party_award", { characterIds: [world.sheet(hero.id).name], xp: won.share + 5, reason: "for defeating the goblins" });
  assert.equal(named.refused, "rules", JSON.stringify(named));
  assert.equal(xp(), before);
  const truce = await wonFight("truce");
  const half = await aiTurn()("party_award", { characterIds: [hero.id], xp: 40, reason: "for ending the fight with words" });
  assert.equal(half.refused, "rules", JSON.stringify(half));
  assert.match(half.error, /encounter ended: truce/);
  // The party lead undoes the server's share: the GM may then award the fight itself.
  const { revertAuditEntry } = await import("../src/lib/sheet-undo.ts");
  const { listAuditSince } = await import("../src/lib/db/sheet-audit.ts");
  assert.ok(truce.row && won.row);
  // Every share of this suite's fights, the earlier tests' among them: all are inside the gate's ten minutes.
  for (const row of listAuditSince(world.campaignId, new Date(Date.now() - 3_600_000).toISOString()).filter((entry) => entry.kind === "award_xp" && entry.characterId === hero.id && entry.reason.startsWith("encounter ") && !entry.revertedAt)) {
    assert.equal(revertAuditEntry(world.campaign(), row).ok, true, row.reason);
  }
  const after = xp();
  const redone = await aiTurn()("party_award", { characterIds: [hero.id], xp: 40, reason: "for ending the fight with words" });
  assert.equal(redone.ok, true, redone.error);
  assert.equal(xp(), after + 40);
});

// "victor" and "sieg", read as the openings of words, took a man's name and
// a seal for the fight.
await test("An award whose reason only looks like a fight word stands: an errand for a man named Victor, a king's seal brought back.", async () => {
  const { share } = await wonFight();
  const before = world.sheet(hero.id).xp;
  const call = aiTurn();
  for (const [bonus, reason] of [
    [10, "Reward from Victor for the delivery"],
    [15, "Siegel des Königs zurückgebracht"],
    [20, "Siegfried aus dem Kerker befreit"],
  ]) {
    const out = await call("party_award", { characterIds: [hero.id], xp: share + bonus, reason });
    assert.equal(out.ok, true, `${reason}: ${out.error}`);
  }
  assert.equal(world.sheet(hero.id).xp, before + share * 3 + 45);
  for (const reason of ["victory over the goblins", "a victorious stand at the gate", "Sieg über die Goblins", "siegreicher Kampf am Tor", "nach dem Siege"]) {
    assert.equal((await call("party_award", { characterIds: [hero.id], xp: share + 40, reason })).refused, "rules", reason);
  }
});

// The console keeps its free hand: a person who awards the fight again means to.
await test("A human GM's award after a fight's share is not gated.", async () => {
  const { share } = await wonFight();
  const before = world.sheet(hero.id).xp;
  const out = await world.invoke("party_award", { characterIds: [hero.id], xp: share, reason: "for winning the fight" });
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(hero.id).xp, before + share);
});

world.close();
finish();
