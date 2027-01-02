// The table stops for a player's reaction before the fight goes on (issue
// 1247). SRD 5.1, Reactions: "a reaction is an instant response to a trigger
// of some kind, which can occur on your turn or on someone else's." Shield
// comes "when you are hit by an attack", Uncanny Dodge "when an attacker that
// you can see hits you", Hellish Rebuke "in response to being damaged".
//
// The engine keeps each hit open for a reaction (last-hit.ts), but nothing
// held the GM back: a model turn rolled the goblin's hit and then the next
// goblin's swing in the same reply, and the player read the first hit only
// once the second had landed. Now the attack stops on a card for that player as
// it hits, before its damage is rolled (reaction-at-hit.ts; the rules of it are
// test-reaction-at-hit.mjs's): they pick the reaction, which resolves first, or
// let the hit stand, and the attack goes on. The same holds before a creature's
// spell that a player could Counterspell (reaction-stop.ts).
//
// Dice forced; every check reads a card, a sheet, the encounter, a stored roll
// or what the model was told.
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call as modelCall, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

process.env.DM_COMPACT_THRESHOLD ??= "1000000";
const { test, finish } = suite("test-reaction-stop");
const world = await openWorld({ campaign: { maxPlayers: 8 }, gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const kit = await combatKit(world);
const { listOpenPendingRolls, publicPendingRoll, getDmTurn, getLatestDmTurnId, setPendingWatch } = await import("../src/lib/db/dm-turns.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { saveEncounter } = await import("../src/lib/db/encounters.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { startDmTurn } = await import("../src/lib/dm/turn.ts");
const { subscribe } = await import("../src/lib/events.ts");
const watch = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]/watch");
const actions = await world.route("campaigns/[campaignId]/actions");
const { openHits } = await import("../src/lib/dm/last-hit.ts");
const { getDmStatus } = await import("../src/lib/dm/status.ts");
const { register } = await import("../src/instrumentation.ts");

const miraUser = world.addUser("mira");
const brannUser = world.addUser("brann");
// A wizard with Shield prepared and two 1st-level slots, and Counterspell with
// a 3rd-level slot. Dexterity 14 and no armour: AC 12.
const MIRA_SLOTS = { 1: { max: 2, used: 0 }, 3: { max: 1, used: 0 } };
const mira = world.addHero({
  user: miraUser, name: "Mira", class: "wizard", level: 5, maxHp: 40, proficiencies: TRAINED,
  abilities: { str: 8, dex: 14, con: 12, int: 16, wis: 10, cha: 10 },
  equipment: [{ name: "Quarterstaff", qty: 1, equipped: true }],
  spellcasting: { ability: "int", slots: MIRA_SLOTS, prepared: ["Shield", "Counterspell"], known: ["Shield", "Counterspell"], cantrips: [] },
});
// A fighter with no reaction to give: a hit on him stops nobody.
const brann = world.addHero({
  user: brannUser, name: "Brann", class: "fighter", level: 5, maxHp: 50, proficiencies: TRAINED,
  abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});

// Who is at the table: an open stream for the player, as the page keeps one.
const here = new Map();
const arrive = (...users) => {
  for (const user of users) if (!here.has(user.id)) here.set(user.id, subscribe(world.campaignId, () => {}, user.id));
};
const leave = (...users) => {
  for (const user of users) {
    here.get(user.id)?.();
    here.delete(user.id);
  }
};

// Two goblins (the kit's dummy: +4 to hit, 1d6+2) beside Mira, both owed
// their turns in the enemies' pass.
let goblins = [];
let seen = new Set();
async function stage({ present = [miraUser], due = 2 } = {}) {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM last_hits WHERE campaign_id = ?").run(world.campaignId);
  await kit.endFight();
  for (const hero of [mira, brann]) world.patch(hero.id, { currentHp: hero.maxHp, conditions: [], conditionMeta: {} });
  world.patch(mira.id, { spellcasting: { ...world.sheet(mira.id).spellcasting, slots: structuredClone(MIRA_SLOTS) } });
  leave(miraUser, brannUser);
  arrive(...present);
  await kit.fight(2, { heroFaces: { [mira.id]: 2, [brann.id]: 3 } });
  goblins = world.enemies();
  for (const goblin of goblins) kit.setEnemy(goblin.id, { stats: { ...DUMMY }, maxHp: 40, currentHp: 40 });
  kit.place(mira.id, 5, 5);
  kit.place(brann.id, 5, 7);
  kit.place(goblins[0].id, 6, 5);
  kit.place(goblins[1].id, 4, 5);
  const encounter = world.encounter();
  const first = encounter.order.findIndex((slot) => slot.enemyId === goblins[0].id);
  saveEncounter({ ...encounter, turnIndex: first, turnBudget: null, reactionsUsed: [], legendary: { ...encounter.legendary, due: goblins.slice(0, due).map((goblin) => goblin.id), acted: null } });
  world.clearDice();
  seen = new Set(listRecentRolls(world.campaignId, 400).map((roll) => roll.id));
}

const stops = () => listOpenPendingRolls(world.campaignId).filter((pending) => pending.parkedFor === "watch");
const answer = async (stop, body, user = miraUser) => {
  world.signIn(user);
  const out = await call(watch, "POST", body, { campaignId: world.campaignId, pendingRollId: stop.id });
  await settleQueue(world.campaignId);
  return out;
};
const attacksSince = () => listRecentRolls(world.campaignId, 400).filter((roll) => !seen.has(roll.id) && roll.kind === "attack");
const hp = (hero) => world.sheet(hero.id).currentHp;
const reacted = (hero) => world.encounter().reactionsUsed.some((key) => key.includes(hero.id));
const toolAnswers = () => model.requests.at(-1).messages.filter((message) => message.role === "tool").map((message) => JSON.parse(message.content));

// The model's reply: both goblins swing at `target` in one breath.
async function bothSwing(target = mira) {
  model.script([
    reply({ calls: [modelCall("enemy_attack", { enemyId: goblins[0].id, targetCharacterId: target.id }), modelCall("enemy_attack", { enemyId: goblins[1].id, targetCharacterId: target.id })] }),
    reply({ text: "The goblins press in." }),
  ]);
  world.say("system", "The goblins attack.");
  await startDmTurn(world.campaignId);
  return getLatestDmTurnId(world.campaignId);
}

await test("A hit a player's Shield could answer stops the model's reply before the next goblin swings.", async () => {
  await stage();
  // The first goblin: 10 + 4 = 14 hits AC 12. Its damage is not rolled yet.
  world.dice(10);
  const turnId = await bothSwing();
  const [stop] = stops();
  assert.ok(stop, "the second goblin swung before Mira's player could answer the first hit");
  assert.equal(publicPendingRoll(stop).watch.power, "reaction");
  assert.equal(stop.characterId, mira.id);
  assert.ok(publicPendingRoll(stop).watch.choices.some((choice) => choice.name === "Shield"), JSON.stringify(publicPendingRoll(stop).watch));
  // The roll is told, in fields a French reader's card words, and no damage.
  assert.deepEqual(publicPendingRoll(stop).watch.say, { text: "{who}'s {attack} hits {target} ({total} to hit).", vars: { who: goblins[0].displayName, attack: DUMMY.attacks[0].name, target: "Mira", total: 14 } });
  assert.equal(attacksSince().length, 0, "an attack went on record while the stop was open");
  assert.equal(getDmTurn(turnId).status, "awaiting_rolls");
  assert.equal(hp(mira), 40, "the hit landed before Mira's player could answer it");
  // Shield: 14 against AC 17 misses. The second goblin then rolls 11 + 4 = 15,
  // a miss against AC 17 too.
  world.dice(11);
  const index = publicPendingRoll(stop).watch.choices.findIndex((choice) => choice.name === "Shield");
  assert.equal((await answer(stop, { shift: true, choice: index })).status, 200);
  world.clearDice();
  assert.equal(reacted(mira), true, "Shield never spent the reaction");
  assert.equal(hp(mira), 40, "Shield did not turn the first hit");
  assert.equal(attacksSince().length, 2, "the second goblin never swung after the answer");
  assert.equal(getDmTurn(turnId).status, "done", "the turn never went on");
  assert.ok(toolAnswers().some((told) => told.swings?.some((swing) => swing.hit === false && swing.reactions?.[0].reaction === "Shield")), `the model was never told of the reaction: ${JSON.stringify(toolAnswers())}`);
});

await test("Letting the hit stand runs the held swing and spends nothing; the same hit is not asked about twice.", async () => {
  await stage();
  world.dice(10, 3);
  await bothSwing();
  const [stop] = stops();
  assert.ok(stop);
  world.dice(2, 1);
  assert.equal((await answer(stop, { pass: true })).status, 200);
  world.clearDice();
  assert.equal(reacted(mira), false, "a pass took the reaction");
  assert.equal(attacksSince().length, 2);
  assert.equal(stops().length, 0, "the hit already let stand stopped the table again");
  assert.equal(hp(mira), 35);
});

await test("A hit on a character with no reaction to give stops nobody.", async () => {
  await stage({ present: [miraUser, brannUser] });
  world.dice(10, 3, 10, 3);
  await bothSwing(brann);
  world.clearDice();
  assert.equal(stops().length, 0, "a hit with no reaction to answer it stopped the table");
  assert.equal(attacksSince().length, 2);
});

await test("A player away from the table is not waited on.", async () => {
  await stage({ present: [brannUser] });
  world.dice(10, 3, 10, 3);
  await bothSwing();
  world.clearDice();
  assert.equal(stops().length, 0, "the table waited on a player who is not there");
  assert.equal(attacksSince().length, 2);
});

await test("A goblin's spell at Mira stops for her Counterspell before it is cast.", async () => {
  // The shaman alone is owed its turn: the other goblin's would land after.
  await stage({ due: 1 });
  const shaman = goblins[0];
  kit.setEnemy(shaman.id, { stats: { ...DUMMY, spells: ["Sacred Flame"] } });
  model.script([
    reply({ calls: [modelCall("cast_at_player", { characterId: mira.id, spell: "Sacred Flame", saveAbility: "dex", dc: 25, damage: "1d8", damageType: "radiant", casterEnemyId: shaman.id })] }),
    reply({ text: "The flame gutters out." }),
  ]);
  world.say("system", "The goblin shaman raises a hand.");
  await startDmTurn(world.campaignId);
  const [stop] = stops();
  assert.ok(stop, "the spell was cast before Mira's player could Counterspell it");
  assert.equal(publicPendingRoll(stop).watch.power, "reaction");
  // The spell's sentence rides in fields too, so a French reader's card is not English.
  assert.equal(stop.reason, `${shaman.displayName} is casting Sacred Flame.`);
  assert.deepEqual(publicPendingRoll(stop).watch.say, { text: "{who} is casting {spell}.", vars: { who: shaman.displayName, spell: "Sacred Flame" } });
  const choices = publicPendingRoll(stop).watch.choices;
  const index = choices.findIndex((choice) => /Counterspell/.test(choice.name));
  assert.ok(index >= 0, JSON.stringify(choices));
  assert.equal(hp(mira), 40, "the spell landed before the stop");
  assert.equal((await answer(stop, { shift: true, choice: index })).status, 200);
  assert.equal(reacted(mira), true, "Counterspell never spent the reaction");
  assert.equal(world.sheet(mira.id).spellcasting.slots[3].used, 1, "Counterspell spent no 3rd-level slot");
  assert.equal(hp(mira), 40, "the countered spell still dealt its damage");
  const told = toolAnswers().find((entry) => entry.reactedFirst);
  assert.ok(told, `the model was never told of the Counterspell: ${JSON.stringify(toolAnswers())}`);
  assert.equal(told.reactedFirst.result.countered, true);
});

await test("A Shield played from the Hand while the stop waits answers it: the reaction lands before the next swing.", async () => {
  await stage();
  world.dice(10, 3);
  await bothSwing();
  const [stop] = stops();
  assert.ok(stop);
  assert.equal(openHits(world.campaignId, mira.id).length, 0, "a hit still being answered is on record");
  world.dice(11, 4);
  world.signIn(miraUser);
  const out = await call(actions, "POST", { kind: "do", content: "Mira casts Shield.", characterId: mira.id, intent: { card: "reaction", feature: "Shield", spell: "Shield", slotLevel: 1 } }, { campaignId: world.campaignId });
  await settleQueue(world.campaignId);
  world.clearDice();
  assert.ok(out.status < 300, `the card was refused: ${JSON.stringify(out.body)}`);
  assert.equal(stops().length, 0, "the stop still waits after the card answered it");
  assert.equal(reacted(mira), true);
  assert.equal(hp(mira), 40, "Shield did not turn the hit");
  assert.equal(attacksSince().length, 2, "the second goblin never swung after the card");
});

await test("The stop keeps a clock only while another player is at the table.", async () => {
  await stage();
  world.dice(10, 3);
  await bothSwing();
  assert.equal(publicPendingRoll(stops()[0]).watch.deadline, undefined, "a player alone at the table was put on a clock");
  await answer(stops()[0], { pass: true });
  await stage({ present: [miraUser, brannUser] });
  world.dice(10, 3);
  await bothSwing();
  assert.ok(publicPendingRoll(stops()[0]).watch.deadline, "the table waits with no clock while another player is there");
  await answer(stops()[0], { pass: true });
  world.clearDice();
});

// A restart while the stop is open (audit 2026-12-06, E5). The desktop app
// hosts the world on the player's own machine and restarts often. Restart
// recovery answered every open watch stop with nothing chosen, as it does a
// Portent stop whose 20 seconds are long gone, so a player alone at the table,
// waited on with no clock, came back to a second swing already rolled and a
// Shield card that answered "That roll has already gone ahead."
//
// The restart is the in-process one of test-real-dice-restart.mjs: the
// database handle and the GM's maps on globalThis go, and the boot a new
// process runs (src/instrumentation.ts) follows.
process.env.NEXT_RUNTIME = "nodejs";
const IN_MEMORY = ["__odmDmQueues", "__odmDmDepths", "__odmDmDropped", "__odmDmPauses", "__odmDmStatus", "__odmTurnRequested", "__odmTurnOwedAfterDice", "__odmTableWait", "__odmNarrationSlots", "__odmCompaction", "__odmDmRecovered"];
async function restart() {
  getDatabase().close();
  globalThis.__localRoleplayDb = undefined;
  for (const key of IN_MEMORY) globalThis[key] = undefined;
  getDatabase().prepare("SELECT 1").get();
  await register();
  await settleQueue(world.campaignId);
}

await test("A reaction stop with no clock is still open after a restart: nothing is rolled at boot, and the Shield picked afterwards turns the hit before the held swing.", async () => {
  await stage();
  world.dice(10, 3);
  const turnId = await bothSwing();
  const [stop] = stops();
  assert.ok(stop);
  assert.equal(publicPendingRoll(stop).watch.deadline, undefined, "a player alone at the table was put on a clock");
  const served = model.served();
  // The second goblin's dice, for whenever it swings: 11 + 4 misses AC 17.
  world.dice(11, 4);
  await restart();
  assert.deepEqual(stops().map((open) => open.id), [stop.id], "the restart answered the stop for a player it was waiting on");
  assert.equal(attacksSince().length, 0, "the goblins swung at boot, before Mira's player answered the first hit");
  assert.equal(hp(mira), 40);
  assert.equal(getDmTurn(turnId).status, "awaiting_rolls");
  assert.equal(getDmStatus(world.campaignId), "awaiting_rolls", "the table does not read as waiting on Mira's player");
  assert.equal(model.served(), served, "the boot called the model");
  // The card she still sees answers as it would have without the restart.
  const index = publicPendingRoll(stop).watch.choices.findIndex((choice) => choice.name === "Shield");
  assert.equal((await answer(stop, { shift: true, choice: index })).status, 200);
  world.clearDice();
  assert.equal(reacted(mira), true, "Shield never spent the reaction");
  assert.equal(hp(mira), 40, "Shield did not turn the first hit");
  assert.equal(attacksSince().length, 2, "the second goblin never swung after the answer");
  assert.equal(getDmTurn(turnId).status, "done", "the turn never went on");
  assert.ok(toolAnswers().some((told) => told.swings?.some((swing) => swing.hit === false && swing.reactions?.[0].reaction === "Shield")), `the model was never told of the reaction: ${JSON.stringify(toolAnswers())}`);
  // With nothing left open, a restart runs nothing again.
  const told = model.served();
  await restart();
  assert.equal(attacksSince().length, 2, "a restart with the stop answered rolled another swing");
  assert.equal(model.served(), told, "a restart with the stop answered called the model");
  assert.equal(getDmTurn(turnId).status, "done");
  assert.equal(getDmStatus(world.campaignId), "idle");
});

await test("A reaction stop on a clock keeps the time it had left across a restart, and the hit stands once that runs out.", async () => {
  await stage({ present: [miraUser, brannUser] });
  world.dice(10, 3);
  const turnId = await bothSwing();
  const [stop] = stops();
  const deadline = publicPendingRoll(stop).watch.deadline;
  assert.ok(deadline, "the table waits with no clock while another player is there");
  // The second goblin's dice: 2 + 4 misses AC 12.
  world.dice(2, 1);
  await restart();
  assert.deepEqual(stops().map((open) => open.id), [stop.id], "the restart answered a stop that still had time on its clock");
  assert.equal(publicPendingRoll(stops()[0]).watch.deadline, deadline, "the restart gave the stop a different clock");
  assert.equal(attacksSince().length, 0, "the goblins swung at boot");
  // A little over a second is left when the server goes down again: the
  // clock armed at boot is what lets the hit stand.
  setPendingWatch(stop.id, { ...stops()[0].watch, deadline: new Date(Date.now() + 1200).toISOString() });
  await restart();
  await new Promise((resolve) => setTimeout(resolve, 1500));
  await settleQueue(world.campaignId);
  world.clearDice();
  assert.equal(stops().length, 0, "the stop's time ran out and nothing let it go");
  assert.equal(reacted(mira), false, "the clock running out took the reaction");
  assert.equal(attacksSince().length, 2, "the held swing never ran");
  assert.equal(hp(mira), 35);
  assert.equal(getDmTurn(turnId).status, "done");
});

model.close();
finish();
world.close();
