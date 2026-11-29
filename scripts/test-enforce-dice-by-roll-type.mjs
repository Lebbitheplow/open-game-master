// Who rolls a player's dice, kind of roll by kind of roll.
//
// A table has three kinds of dice (src/lib/dice/held-rolls.ts): server dice
// (the server rolls at once), digital dice (the roll waits on a card and the
// player rolls it on screen; the server still draws the number) and physical
// dice (the player types the faces, where the table allows them). A player
// chooses one for all their rolls or one for each kind: initiative, attacks
// and their damage, ability checks, saving throws, and their other dice.
//
// The rules held:
//   a kind on server dice is rolled at once, a kind on digital or physical
//   dice parks, and the card says which of the two parked it;
//   a digital roll is released, never typed, whatever the player's other
//   kinds are on;
//   physical dice for any kind need the table's leave, when chosen and when
//   the roll is answered;
//   an attack's damage follows its attack;
//   a screen older than the picker keeps working: its two flags are the
//   whole choice until the player chooses by kind, and after that its shake
//   switch (sent every time the table opens on that phone) undoes nothing.
import assert from "node:assert/strict";
import { call, seats, standBeside } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-dice-by-roll-type");
const { listOpenPendingRolls, getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
const { listMembers, updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { SERVER_FEATURES } = await import("../src/lib/capabilities.ts");

const first = await openWorld();
const route = {
  me: await first.route("campaigns/[campaignId]/members/me"),
  pending: await first.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]"),
};

const SERVER = { initiative: "server", attack: "server", check: "server", save: "server", other: "server" };

async function table(dicePolicy, heroes = {}) {
  const world = await openWorld({ gameSettings: { dicePolicy } });
  const who = await seats(world);
  const params = { campaignId: world.campaignId };
  for (const [sheetId, patch] of Object.entries(heroes)) {
    world.patch(who[sheetId].id, patch);
  }
  const answer = (id, body, user = who.player) => {
    world.signIn(user);
    return call(route.pending, "POST", body, { ...params, pendingRollId: id });
  };
  const prefer = (body, user = who.player) => {
    world.signIn(user);
    return call(route.me, "PATCH", body, params);
  };
  const ask = (args = {}) =>
    world.invoke("request_roll", {
      characterId: who.sheet.id,
      kind: "ability_check",
      ability: "str",
      dc: 15,
      reason: "lift the gate",
      ...args,
    });
  const open = () => listOpenPendingRolls(world.campaignId);
  const member = () => listMembers(world.campaignId).find((entry) => entry.userId === who.player.id);
  return { world, who, params, answer, prefer, ask, open, member };
}

await test("the host says it takes a choice by roll type", () => {
  assert.equal(SERVER_FEATURES.diceByRollType, true);
});

await test("a kind on server dice is rolled at once, and a kind on digital dice waits for its player", async () => {
  const digital = await table("digital_only");
  const chosen = await digital.prefer({ diceRolls: { ...SERVER, save: "digital" } });
  assert.equal(chosen.status, 200, JSON.stringify(chosen.json));
  assert.deepEqual(chosen.json.member.diceRolls, { ...SERVER, save: "digital" });
  // What a screen older than the picker reads of it.
  assert.equal(chosen.json.member.holdRolls, true);
  assert.equal(chosen.json.member.useRealDice, false);

  // An ability check is the server's.
  digital.world.dice(12);
  const rolled = await digital.ask();
  assert.equal(rolled.ok, true, rolled.error);
  assert.equal(rolled.result.total, 12);
  assert.equal(digital.open().length, 0);

  // A saving throw is the player's to roll on screen.
  const parked = await digital.ask({ kind: "saving_throw", ability: "dex" });
  assert.equal(parked.result.parked, true, JSON.stringify(parked.result));
  const [pending] = digital.open();
  assert.equal(pending.kind, "saving_throw");
  assert.equal(pending.parkedFor, "held");
  // Released, never typed: the server draws the number.
  assert.equal((await digital.answer(pending.id, { dice: [20] })).status, 403);
  assert.equal(getPendingRoll(pending.id).status, "pending");
  digital.world.dice(6);
  const released = await digital.answer(pending.id, { fallback: "digital" });
  assert.equal(released.status, 200, JSON.stringify(released.json));
  assert.equal(released.json.roll.natural ?? released.json.roll.breakdown?.natural, 6);
});

await test("physical and digital dice side by side: each card says which kind parked it", async () => {
  const real = await table("real_allowed");
  assert.equal((await real.prefer({ diceRolls: { ...SERVER, check: "physical", save: "digital" } })).status, 200);
  assert.equal(real.member().useRealDice, true);
  assert.equal(real.member().holdRolls, true);

  await real.ask();
  const [check] = real.open();
  assert.equal(check.parkedFor, "real_dice");
  const typed = await real.answer(check.id, { dice: [17] });
  assert.equal(typed.status, 200, JSON.stringify(typed.json));
  assert.equal(typed.json.roll.total, 17);

  await real.ask({ kind: "saving_throw", ability: "dex" });
  const [save] = real.open();
  assert.equal(save.parkedFor, "held");
  // A player with physical dice for their checks still cannot type a save
  // they chose to roll on screen.
  assert.equal((await real.answer(save.id, { dice: [20] })).status, 403);
  real.world.dice(3);
  assert.equal((await real.answer(save.id, { dice: ["digital"] })).status, 200);
});

await test("a choice names only the kinds it changes, and the rest stay", async () => {
  const digital = await table("digital_only");
  await digital.prefer({ diceRolls: { initiative: "digital" } });
  assert.deepEqual(digital.member().diceRolls, { ...SERVER, initiative: "digital" });
  await digital.prefer({ diceRolls: { save: "digital" } });
  assert.deepEqual(digital.member().diceRolls, { ...SERVER, initiative: "digital", save: "digital" });
  await digital.prefer({ diceRolls: SERVER });
  assert.deepEqual(digital.member().diceRolls, SERVER);
  assert.equal(digital.member().holdRolls, false);
  // The server's again: nothing waits.
  digital.world.dice(8);
  const rolled = await digital.ask({ kind: "saving_throw", ability: "dex" });
  assert.equal(rolled.result.total, 8);
  assert.equal(digital.open().length, 0);
});

await test("a hand the game does not know is refused whole", async () => {
  const digital = await table("digital_only");
  for (const diceRolls of [{ initiative: "loaded" }, { initiative: 3 }, "digital", { damage: "digital", initiative: "bogus" }]) {
    const refused = await digital.prefer({ diceRolls });
    assert.equal(refused.status, 400, JSON.stringify(diceRolls));
  }
  assert.equal(digital.member().diceRolls, undefined);
});

await test("physical dice for one kind need the table's leave, as they do for every kind", async () => {
  const digital = await table("digital_only");
  const refused = await digital.prefer({ diceRolls: { ...SERVER, attack: "physical" } });
  assert.equal(refused.status, 400);
  assert.equal(digital.member().diceRolls, undefined);
  assert.equal(digital.member().useRealDice, false);
  // Digital dice need nobody's leave: the server draws the numbers.
  assert.equal((await digital.prefer({ diceRolls: { ...SERVER, attack: "digital" } })).status, 200);
});

await test("a policy closed after the choice sends a physical kind back, and stops its typing", async () => {
  const real = await table("real_allowed");
  await real.prefer({ diceRolls: { ...SERVER, check: "physical" } });
  await real.ask();
  const [waiting] = real.open();
  assert.equal(waiting.parkedFor, "real_dice");
  updateGameSettings(real.world.campaignId, { dicePolicy: "digital_only" });
  assert.equal((await real.answer(waiting.id, { dice: [20] })).status, 403);
  real.world.dice(5);
  assert.equal((await real.answer(waiting.id, { fallback: "digital" })).status, 200);
  // The next check is the server's: with no kind on digital dice, the
  // player rolls nothing on screen.
  real.world.dice(11);
  const next = await real.ask();
  assert.equal(next.result.total, 11);
  assert.equal(real.open().length, 0);
  // The player may still move their other kinds while the physical one
  // stands refused: only a new ask for physical dice is turned away.
  assert.equal((await real.prefer({ diceRolls: { initiative: "digital" } })).status, 200);
  assert.equal((await real.prefer({ diceRolls: { save: "physical" } })).status, 400);

  // With a kind on digital dice, the physical kind is rolled on screen too.
  const mixed = await table("real_allowed");
  await mixed.prefer({ diceRolls: { ...SERVER, check: "physical", save: "digital" } });
  updateGameSettings(mixed.world.campaignId, { dicePolicy: "digital_only" });
  const parked = await mixed.ask();
  assert.equal(parked.result.parked, true);
  assert.equal(mixed.open()[0].parkedFor, "held");
});

await test("initiative on digital dice: the fight asks its player, and rolls for nobody else", async () => {
  const digital = await table("digital_only");
  await digital.prefer({ diceRolls: { ...SERVER, initiative: "digital" } });
  const asked = await digital.ask({ kind: "initiative", ability: undefined, dc: undefined, reason: "initiative" });
  assert.equal(asked.result.parked, true, JSON.stringify(asked.result));
  const [pending] = digital.open();
  assert.equal(pending.kind, "initiative");
  assert.equal(pending.parkedFor, "held");

  // The same player with only their attacks on digital dice has initiative
  // rolled for them.
  const other = await table("digital_only");
  await other.prefer({ diceRolls: { ...SERVER, attack: "digital" } });
  other.world.dice(14);
  const rolled = await other.ask({ kind: "initiative", ability: undefined, dc: undefined, reason: "initiative" });
  assert.equal(rolled.result.parked, undefined, JSON.stringify(rolled.result));
  assert.equal(other.open().length, 0);
});

// A fighter beside a goblin on their own turn, the goblin made easy to count.
async function duel(dicePolicy) {
  const digital = await table(dicePolicy, {
    sheet: {
      abilities: { str: 16, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      equipment: [{ name: "Longsword", qty: 1, equipped: true }],
      proficiencies: { saves: [], skills: [], expertise: [], languages: [], tools: [], armor: [], weapons: ["simple", "martial"] },
    },
  });
  const { world, who } = digital;
  await world.beginFight([{ monster: "goblin", count: 1 }], { heroFaces: { [who.sheet.id]: 20 } });
  const [enemy] = world.enemies();
  getDatabase().prepare(`UPDATE encounter_enemies SET ac = 14, max_hp = 60, current_hp = 60 WHERE id = ?`).run(enemy.id);
  await standBeside(world, who.sheet.id, enemy.id);
  const swing = () => world.invoke("pc_attack", { characterId: who.sheet.id, enemyId: enemy.id, targetEnemyId: enemy.id, weapon: "Longsword" });
  return { ...digital, enemy, swing };
}

await test("attacks on digital dice: the player rolls the d20, then the damage of the hit", async () => {
  const fight = await duel("digital_only");
  await fight.prefer({ diceRolls: { ...SERVER, attack: "digital" } });
  const swing = await fight.swing();
  assert.equal(swing.ok, true, swing.error);
  const [toHit] = fight.open();
  assert.equal(toHit.kind, "attack");
  assert.equal(toHit.parkedFor, "held");
  assert.equal((await fight.answer(toHit.id, { dice: [20] })).status, 403, "a digital d20 is never typed");
  fight.world.dice(15);
  assert.equal((await fight.answer(toHit.id, { fallback: "digital" })).status, 200);
  const damage = fight.open().find((entry) => entry.kind === "damage");
  assert.ok(damage, "the hit left its damage with the player");
  assert.equal(damage.parkedFor, "held");
  assert.equal(fight.world.enemies()[0].currentHp, 60, "nothing lands until they roll it");
  fight.world.dice(5);
  assert.equal((await fight.answer(damage.id, { fallback: "digital" })).status, 200);
  assert.equal(fight.world.enemies()[0].currentHp, 60 - (5 + 3));
});

await test("attacks on server dice are rolled whole at once, whatever the player's other kinds wait for", async () => {
  const fight = await duel("digital_only");
  await fight.prefer({ diceRolls: { ...SERVER, initiative: "digital", check: "digital", save: "digital", other: "digital" } });
  fight.world.dice(15, 5);
  const swing = await fight.swing();
  assert.equal(swing.ok, true, swing.error);
  assert.equal(fight.open().length, 0, "no card: the server threw the d20 and the damage");
  assert.equal(fight.world.enemies()[0].currentHp, 60 - (5 + 3));
});

await test("before a player chooses by kind, an older screen's two flags are the whole choice", async () => {
  const digital = await table("digital_only");
  assert.equal((await digital.prefer({ holdRolls: true })).status, 200);
  assert.equal(digital.member().diceRolls, undefined);
  assert.equal(digital.member().holdRolls, true);
  const parked = await digital.ask();
  assert.equal(parked.result.parked, true);
  assert.equal(digital.open()[0].parkedFor, "held");
  await digital.answer(digital.open()[0].id, { fallback: "digital" });
  assert.equal((await digital.prefer({ holdRolls: false })).status, 200);
  digital.world.dice(9);
  assert.equal((await digital.ask()).result.total, 9);
});

await test("once a player has chosen, an older phone's shake switch undoes nothing", async () => {
  const digital = await table("digital_only");
  await digital.prefer({ diceRolls: { ...SERVER, initiative: "digital" } });
  // The older table sends this each time it opens on a phone with shake off.
  assert.equal((await digital.prefer({ holdRolls: false })).status, 200);
  assert.deepEqual(digital.member().diceRolls, { ...SERVER, initiative: "digital" });
  assert.equal(digital.member().holdRolls, true);
  // And this with shake on, to a player who chose the server's dice.
  await digital.prefer({ diceRolls: SERVER });
  assert.equal((await digital.prefer({ holdRolls: true })).status, 200);
  assert.deepEqual(digital.member().diceRolls, SERVER);
  digital.world.dice(13);
  assert.equal((await digital.ask()).result.total, 13);
  assert.equal(digital.open().length, 0);
});

await test("an older screen's physical dice switch still moves a player who chose by kind", async () => {
  const real = await table("real_allowed");
  await real.prefer({ diceRolls: { ...SERVER, initiative: "digital" } });
  assert.equal((await real.prefer({ useRealDice: true })).status, 200);
  assert.deepEqual(real.member().diceRolls, { initiative: "physical", attack: "physical", check: "physical", save: "physical", other: "physical" });
  // Off: the physical kinds go back to the server, the rest stay as chosen.
  await real.prefer({ diceRolls: { initiative: "digital" } });
  assert.equal((await real.prefer({ useRealDice: false })).status, 200);
  assert.deepEqual(real.member().diceRolls, { ...SERVER, initiative: "digital" });
});

await test("the picker's own request reads the choice and leaves the flags beside it unread", async () => {
  // What the picker sends, so a host older than it still takes a choice
  // that is the same for every kind (src/lib/dice/dice-choice-words.ts).
  const { dicePatchBody } = await import("../src/lib/dice/dice-choice-words.ts");
  const real = await table("real_allowed");
  const body = dicePatchBody({ ...SERVER, check: "physical" });
  assert.deepEqual(body, { diceRolls: { ...SERVER, check: "physical" }, useRealDice: true, holdRolls: false });
  assert.equal((await real.prefer(body)).status, 200);
  // Not every kind physical, as the flag alone would have made it.
  assert.deepEqual(real.member().diceRolls, { ...SERVER, check: "physical" });
});

finish();
