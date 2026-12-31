// The fail-turning features of the after-roll table on a seat that has no
// card (src/lib/dm/after-roll-settle.ts), the second half of the maintainer's
// ruling on issue #1732: "Agent-played characters and companions never wait
// (rollsCanWait), so today they can never use these. The engine already
// answers that for a held Bardic Inspiration die: settleHeldDie applies it at
// the roll, only when the roll fails as it stands and the die carries it. The
// same rule should cover the fail-turning rows of the table for those seats:
// Guided Strike, Favored by the Gods, Flash of Genius on the holder's own
// roll, Master Duelist and Psi-Bolstered Knack. The server applies it, spends
// the use, and the result says so."
//
// Before this such a seat could never use one: it has no card, and a tool
// call of its own is refused.
import assert from "node:assert/strict";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-after-roll-settle");
const world = await openWorld({ campaign: { maxPlayers: 8 } });
const kit = await combatKit(world);
const table = await import("../src/lib/dm/after-roll-table.ts");
const { listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { createConnectionGrant, revokeConnectionGrant } = await import("../src/lib/agents/grants.ts");
const { markSheetAsCompanion } = await import("../src/lib/db/sheets.ts");

// A fifth-level fighter: +6 to hit with the longsword, +0 to a Wisdom save,
// +3 Intelligence. The goblin's AC is 15.
const BODY = { class: "fighter", level: 5, maxHp: 44, abilities: { str: 16, dex: 10, wis: 10, int: 16 }, proficiencies: { ...TRAINED, saves: [], skills: [] }, equipment: [{ name: "Longsword", qty: 1, equipped: true }] };
const hero = world.addHero(BODY);
const feature = (name) => ({ name, description: "" });
const GUIDED = { features: [feature("Channel Divinity: Guided Strike")], resources: { channel_divinity: { max: 1, used: 0 } } };
const DUELIST = { features: [feature("Master Duelist")], resources: { sub_master_duelist: { max: 1, used: 0 } } };
const FAVORED = { features: [feature("Favored by the Gods")], resources: { sub_favored_by_the_gods: { max: 1, used: 0 } } };
const FLASH = { features: [feature("Flash of Genius")], resources: { art_flash_of_genius: { max: 3, used: 0 } } };
const DIE = "bardic inspiration (d8)";

const seats = [];
const asAgentSeat = (who = hero) => {
  const userId = world.sheet(who.id).userId;
  const { grant } = createConnectionGrant({ userId, name: "seat", scopes: ["play"], campaignId: world.campaignId });
  const revoke = () => revokeConnectionGrant(userId, grant.id);
  seats.push(revoke);
  return revoke;
};
// A step that fails part way leaves no seat granted for the next one.
const check = (name, run) =>
  test(name, async () => {
    try {
      await run();
    } finally {
      seats.splice(0).forEach((revoke) => revoke());
    }
  });
const used = (id, who = hero) => world.sheet(who.id).resources[id].used;
const lines = (out) => out.result?.settledOnRoll ?? [];
const hit = (out) => out.result.hit === true;

async function stage(patch, ac = 15, who = hero) {
  await kit.endFight();
  world.patch(who.id, { currentHp: 44, tempHp: 0, conditions: [], conditionMeta: {}, feats: [], features: [], resources: {}, ...patch });
  await kit.fight(1, { heroFaces: { [who.id]: 19 } });
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 400, currentHp: 400, ac });
  kit.place(who.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  return enemy;
}
async function swing(enemy, faces, who = hero) {
  kit.giveTurn(who.id);
  const out = await kit.swing(who.id, enemy.id, faces, { weapon: "Longsword" });
  assert.equal(out.ok, true, out.error);
  return out;
}
async function save(dc, faces, more = {}, who = hero) {
  world.dice(...faces);
  const out = await world.invoke("request_roll", { characterId: who.id, kind: "saving_throw", ability: "wis", dc, reason: "the gate", ...more });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  return out;
}

await check("The table names the rows the server applies: the ruling's five, and not Touch of Death.", () => {
  assert.deepEqual(table.SETTLED_ROWS.map((row) => row.id), ["guided_strike", "master_duelist", "flash_of_genius", "favored_by_the_gods", "psi_knack"]);
  for (const row of table.SETTLED_ROWS) {
    assert.equal(row.when, "short", `${row.id}: fail-turning`);
    assert.ok(row.cardOnly && row.whose !== "other", `${row.id}: the holder's own, chosen on the card`);
  }
});

await check("Guided Strike on an agent's seat: applied to the miss the 10 turns, the use spent and the result saying so; kept on a hit, a hopeless miss and a natural 1.", async () => {
  const revoke = asAgentSeat();
  const enemy = await stage(GUIDED);
  const landed = await swing(enemy, [17, 4]);
  assert.equal(hit(landed), true);
  assert.equal(used("channel_divinity"), 0, "a hit keeps it");
  assert.deepEqual(lines(landed), []);
  const fumble = await swing(enemy, [1]);
  assert.equal(used("channel_divinity"), 0, "a natural 1 misses whatever is added");
  assert.equal(hit(fumble), false);
  const turned = await swing(enemy, [5, 4]);
  assert.equal(hit(turned), true, "5 + 6 = 11 misses AC 15, and the 10 makes 21");
  assert.equal(used("channel_divinity"), 1);
  assert.deepEqual(lines(turned), [`${world.sheet(hero.id).name}: Guided Strike turned the miss: +10, Channel Divinity 0/1 left`]);
  assert.equal(listOpenPendingRolls(world.campaignId).length, 0, "no card waits on a seat with none");
  const spent = await swing(enemy, [5]);
  assert.equal(hit(spent), false, "no use left: the miss stands");
  assert.deepEqual(lines(spent), []);
  const tough = await stage(GUIDED, 22);
  const hopeless = await swing(tough, [5]);
  assert.equal(hit(hopeless), false);
  assert.equal(used("channel_divinity"), 0, "11 + 10 does not reach AC 22: nothing spent");
  await kit.endFight();
  revoke();
});

await check("A player's own seat is never settled: the miss waits on their card, and a roll behind the screen spends nothing.", async () => {
  const enemy = await stage({ features: [...GUIDED.features, ...FAVORED.features], resources: { ...GUIDED.resources, ...FAVORED.resources } });
  kit.giveTurn(hero.id);
  await kit.swing(hero.id, enemy.id, [5]);
  const [card] = listOpenPendingRolls(world.campaignId);
  assert.ok(card?.thrown?.options.some((option) => option.id === "guided_strike"), "the card is theirs");
  assert.equal(used("channel_divinity"), 0);
  await kit.endFight();
  const hidden = await save(12, [8], { visibility: "dm" });
  assert.equal(used("sub_favored_by_the_gods"), 0, "behind the screen no card opens, and the server does not choose for a person");
  assert.deepEqual(lines(hidden), []);
});

await check("Master Duelist on an agent's seat: the miss is rolled again with advantage, once.", async () => {
  const revoke = asAgentSeat();
  const enemy = await stage(DUELIST);
  const turned = await swing(enemy, [3, 18, 2, 4]);
  assert.equal(hit(turned), true, "3 misses; 18 and 2 rolled, the 18 kept");
  assert.equal(used("sub_master_duelist"), 1);
  assert.match(lines(turned)[0], /Master Duelist turned the miss: rolled again with advantage, 9 became 24, 0\/1 left$/);
  const again = await swing(enemy, [3]);
  assert.equal(hit(again), false, "spent: the next miss stands");
  await kit.endFight();
  revoke();
});

await check("Two on one seat: the first in the table's order that would carry the roll, and only one is spent.", async () => {
  const revoke = asAgentSeat();
  const both = { features: [...DUELIST.features, ...GUIDED.features], resources: { ...DUELIST.resources, ...GUIDED.resources } };
  const enemy = await stage(both);
  const turned = await swing(enemy, [5, 4]);
  assert.equal(hit(turned), true);
  assert.equal(used("channel_divinity"), 1, "Guided Strike comes first in the table");
  assert.equal(used("sub_master_duelist"), 0, "and Master Duelist is kept");
  assert.equal(lines(turned).length, 1);
  // Where the 10 cannot reach, the reroll is the one that could.
  const tough = await stage(both, 22);
  const rerolled = await swing(tough, [5, 2, 3]);
  assert.equal(hit(rerolled), false, "the new roll stands, a miss");
  assert.equal(used("channel_divinity"), 0, "11 + 10 does not reach AC 22");
  assert.equal(used("sub_master_duelist"), 1);
  assert.match(lines(rerolled)[0], /Master Duelist was spent on the miss and it still misses: /);
  await kit.endFight();
  revoke();
});

await check("Favored by the Gods on an agent's save: added where 2d4 could carry it, behind the screen too; kept where it could not.", async () => {
  await kit.endFight();
  const revoke = asAgentSeat();
  world.patch(hero.id, { conditions: [], features: FAVORED.features, resources: { sub_favored_by_the_gods: { max: 3, used: 0 } } });
  const passed = await save(12, [14]);
  assert.equal(used("sub_favored_by_the_gods"), 0, "a save that passes keeps it");
  assert.deepEqual(lines(passed), []);
  await save(12, [2]);
  assert.equal(used("sub_favored_by_the_gods"), 0, "2 + 8 does not reach 12: kept");
  const turned = await save(12, [8, 3, 2]);
  assert.equal(used("sub_favored_by_the_gods"), 1);
  assert.match(lines(turned)[0], /Favored by the Gods turned the failed save: \+5, 2\/3 left$/);
  const short = await save(12, [6, 1, 1]);
  assert.equal(used("sub_favored_by_the_gods"), 2, "8 could have carried it, so it is spent as a player would spend it");
  assert.match(lines(short)[0], /Favored by the Gods was spent on the failed save and it still fails: \+2, 1\/3 left$/);
  const hidden = await save(12, [8, 4, 4], { visibility: "dm" });
  assert.equal(used("sub_favored_by_the_gods"), 3, "a roll behind the screen settles as one in the open does");
  assert.equal(lines(hidden).length, 1);
  revoke();
});

await check("Flash of Genius on an agent's own roll: the Intelligence modifier where it carries the save, for the use and the reaction; never on another's roll.", async () => {
  const revoke = asAgentSeat();
  await stage(FLASH);
  const turned = await save(12, [10]);
  assert.equal(used("art_flash_of_genius"), 1);
  assert.ok(world.encounter().reactionsUsed.includes(hero.id), "the reaction is spent");
  assert.match(lines(turned)[0], /Flash of Genius turned the failed save: \+3, 2\/3 left$/);
  await save(12, [10]);
  assert.equal(used("art_flash_of_genius"), 1, "the reaction is gone this round: nothing more");
  await stage(FLASH);
  await save(12, [5]);
  assert.equal(used("art_flash_of_genius"), 0, "5 + 3 does not reach 12: kept");
  // An ally's failed save is not the holder's own roll.
  const ally = world.addHero(BODY);
  const allySeat = asAgentSeat(ally);
  await save(12, [10], {}, ally);
  assert.equal(used("art_flash_of_genius"), 0, "another's roll is left to the card");
  allySeat();
  await kit.endFight();
  revoke();
});

await check("Psi-Bolstered Knack on an agent's check: a Psionic Energy die on a failed check with a skill they are trained in, spent only if it turns it.", async () => {
  await kit.endFight();
  const knife = world.addHero({ class: "rogue", subclass: "Soulknife", level: 9, abilities: { dex: 10, wis: 10 }, proficiencies: { ...TRAINED, skills: ["Stealth"], expertise: [] } });
  const revoke = asAgentSeat(knife);
  const max = world.sheet(knife.id).resources.sub_psionic_energy.max;
  const check = async (faces, skill = "stealth") => {
    world.dice(...faces);
    const out = await world.invoke("request_roll", { characterId: knife.id, kind: "skill_check", skill, dc: 15, reason: "the wall" });
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    return out;
  };
  const short = await check([2, 1]);
  assert.equal(used("sub_psionic_energy", knife), 0, "a die that leaves the check short is not spent");
  assert.match(lines(short)[0] ?? "", /^$|did not carry the failed check/);
  const turned = await check([8, 8]);
  assert.equal(used("sub_psionic_energy", knife), 1, "the die that closes the gap is spent");
  assert.match(lines(turned)[0], new RegExp(`Psi-Bolstered Knack turned the failed check: \\+8, Psionic Energy ${max - 1}/${max} left$`));
  const untrained = await check([8, 8], "arcana");
  assert.equal(used("sub_psionic_energy", knife), 1, "a skill they are not trained in gets none");
  assert.deepEqual(lines(untrained), []);
  revoke();
});

await check("A companion with a held Bardic Inspiration die and Guided Strike: the die first, and Guided Strike only if the roll still misses.", async () => {
  const friend = world.addHero(BODY);
  markSheetAsCompanion(friend.id, "party", "steady");
  const holds = () => world.sheet(friend.id).conditions.includes(DIE);
  const HELD = { ...GUIDED, conditions: [DIE] };
  const enemy = await stage(HELD, 15, friend);
  const byDie = await swing(enemy, [6, 6, 4], friend);
  assert.equal(hit(byDie), true, "6 + 6 = 12 misses, and the d8's 6 makes 18");
  assert.ok(!holds(), "the die is spent");
  assert.equal(used("channel_divinity", friend), 0, "Guided Strike is kept: the die carried it");
  assert.deepEqual(lines(byDie), []);
  const second = await stage(HELD, 15, friend);
  const both = await swing(second, [6, 1, 4], friend);
  assert.equal(hit(both), true, "the d8's 1 makes 13, still a miss, and the 10 makes 23");
  assert.ok(!holds());
  assert.equal(used("channel_divinity", friend), 1);
  assert.match(lines(both)[0], /Guided Strike turned the miss: \+10, Channel Divinity 0\/1 left$/);
  const tough = await stage(HELD, 22, friend);
  const strikeOnly = await swing(tough, [6, 4], friend);
  assert.equal(hit(strikeOnly), true, "12 misses AC 22, a d8 cannot reach it, the 10 does");
  assert.ok(holds(), "the die it could not carry with is kept");
  assert.equal(used("channel_divinity", friend), 1);
  await kit.endFight();
});

await check("A parked to-hit roll of an agent's seat (one that holds its rolls) is settled as it lands, and the line stays beside its card.", async () => {
  const { call } = await import("./lib/enforce-campaign.mjs");
  const { getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
  const { getRoll } = await import("../src/lib/db/rolls.ts");
  const prefs = await world.route("campaigns/[campaignId]/members/me");
  const pendingRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  const owner = world.sheet(hero.id).userId;
  asAgentSeat();
  const enemy = await stage(GUIDED);
  // Held from here, once the order is set: initiative would park too.
  world.signIn({ id: owner });
  assert.ok((await call(prefs, "PATCH", { holdRolls: true }, { campaignId: world.campaignId })).status < 300);
  try {
    const parkedSwing = async (faces) => {
      kit.giveTurn(hero.id);
      const out = await kit.attack(hero.id, enemy.id, { weapon: "Longsword" });
      assert.equal(out.ok, true, out.error);
      const [pending] = listOpenPendingRolls(world.campaignId).filter((entry) => entry.kind === "attack");
      assert.ok(pending, "the to-hit roll parks");
      world.signIn({ id: owner });
      world.dice(...faces);
      const landed = await call(pendingRoute, "POST", { fallback: "digital" }, { campaignId: world.campaignId, pendingRollId: pending.id });
      world.clearDice();
      assert.equal(landed.status, 200, JSON.stringify(landed.json));
      for (const left of listOpenPendingRolls(world.campaignId)) {
        world.dice(1);
        await call(pendingRoute, "POST", { fallback: "digital" }, { campaignId: world.campaignId, pendingRollId: left.id });
        world.clearDice();
      }
      return getPendingRoll(pending.id);
    };
    await parkedSwing([17]);
    assert.equal(used("channel_divinity"), 0, "a parked hit keeps it");
    const turned = await parkedSwing([5]);
    assert.equal(used("channel_divinity"), 1, "5 + 6 = 11 misses AC 15, and the 10 makes 21");
    assert.equal(getRoll(turned.rollId).total, 21);
    assert.match(turned.combatNote ?? "", /Guided Strike turned the miss: \+10, Channel Divinity 0\/1 left/);
  } finally {
    world.signIn({ id: owner });
    await call(prefs, "PATCH", { holdRolls: false }, { campaignId: world.campaignId });
    await kit.endFight();
  }
});

await check("A call of its own is still refused, and a seat with no card is told what is true of it.", async () => {
  await kit.endFight();
  const revoke = asAgentSeat();
  world.patch(hero.id, { features: [feature("Channel Divinity: Guided Strike"), feature("Channel Divinity: Touch of Death")], resources: { channel_divinity: { max: 1, used: 0 } } });
  const settled = await world.invoke("use_resource", { characterId: hero.id, resource: "Channel Divinity", variant: "guided strike" });
  assert.equal(settled.error, "Guided Strike is not spent by a use_resource call of its own: it is applied on its own when a roll of theirs fails and it would carry it. Nothing was spent.");
  assert.equal(settled.retry, true);
  // Touch of Death is left to the card by the ruling: no "applied on its own" for it.
  const left = await world.invoke("use_resource", { characterId: hero.id, resource: "Channel Divinity", variant: "touch of death" });
  assert.match(String(left.error), /^Touch of Death is not spent by a use_resource call of its own: it is chosen after a roll, on a card /);
  assert.equal(used("channel_divinity"), 0);
  revoke();
  const person = await world.invoke("use_resource", { characterId: hero.id, resource: "Channel Divinity", variant: "guided strike" });
  assert.equal(person.error, "Guided Strike is not spent by a use_resource call of its own: it is offered on the card after the roll. Nothing was spent.");
});

await check("Channel Divinity with no option named: a seat with a card reads where the rest are chosen, word for word; a seat with none reads what is applied for it.", async () => {
  const HELD = { features: ["Turn Undead", "Guided Strike", "War God's Blessing"].map((name) => feature(`Channel Divinity: ${name}`)), resources: { channel_divinity: { max: 2, used: 0 } } };
  await stage(HELD);
  kit.giveTurn(hero.id);
  const bare = () => world.invoke("use_resource", { characterId: hero.id, resource: "Channel Divinity" });
  const person = await bare();
  assert.equal(person.retry, true);
  assert.match(person.error, /has Turn Undead \(action\)\)\. Ask the player which, unless they named one\. The ones that answer a roll are chosen on the card after it, not here\. Nothing was spent\.$/);
  asAgentSeat();
  const agent = await bare();
  assert.equal(agent.retry, true);
  assert.match(agent.error, /has Turn Undead \(action\)\)\. Ask the player which, unless they named one\. Guided Strike: applied on its own when a roll of theirs fails and it would carry it, not here\. Nothing was spent\.$/);
  assert.doesNotMatch(agent.error, /on the card|War God/);
  assert.equal(used("channel_divinity"), 0);
  // One that holds only options the server does not apply has no card to be sent to either.
  world.patch(hero.id, { features: ["Turn Undead", "Touch of Death"].map((name) => feature(`Channel Divinity: ${name}`)) });
  const left = await bare();
  assert.match(left.error, /The ones that answer a roll are chosen on a card [^.]+'s rolls do not wait for, not here\. Nothing was spent\.$/);
  await kit.endFight();
});

// ---- whose answer says it ----

// A friend the storyteller runs, beside the player's own hero.
const mate = world.addHero({ ...BODY, name: "Mate" });
markSheetAsCompanion(mate.id, "party", "steady");

await check("The AI's own turn reads it on the call that rolled, and on no call after it.", async () => {
  const { call: modelCall, fakeModel, reply } = await import("./lib/enforce-narrator.mjs");
  const model = await fakeModel();
  try {
    model.pointAt(world);
    const enemy = await stage(GUIDED, 15, mate);
    kit.giveTurn(mate.id);
    model.script([
      reply({ calls: [modelCall("pc_attack", { characterId: mate.id, targetEnemyId: enemy.id, weapon: "Longsword" })] }),
      reply({ text: "Mate's sword comes down in a blaze of light." }),
    ]);
    world.dice(5, 4);
    await model.turn(world, "Mate attacks the goblin.");
    world.clearDice();
    assert.equal(used("channel_divinity", mate), 1);
    const said = model.requests.flatMap((request) => request.messages.filter((message) => message.role === "tool").map((message) => JSON.parse(message.content)));
    const swung = said.find((answer) => answer.vsAc === 15);
    assert.ok(swung, JSON.stringify(said));
    assert.match(swung.settledOnRoll?.[0] ?? "", /^Mate: Guided Strike turned the miss: \+10, Channel Divinity 0\/1 left$/, "the storyteller was never told the use went");
    const next = await world.invoke("get_character", { characterId: mate.id });
    assert.deepEqual(lines(next), [], "a line left over was read on another call");
    await kit.endFight();
  } finally {
    model.close();
  }
});

await check("A call taken back to wait on another player's card says nothing yet, and says it once when it runs to its end.", async () => {
  const { getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
  const { landPendingRoll } = await import("../src/lib/dm/pending-roll-land.ts");
  await kit.endFight();
  world.patch(mate.id, { conditions: [], ...FLASH });
  world.patch(hero.id, { conditions: [], features: [], feats: ["Lucky"], resources: { luck_points: { max: 3, used: 0 } } });
  world.dice(10, 5);
  const waits = await world.invoke("group_check", { ability: "str", dc: 14, characterIds: [mate.id, hero.id] });
  world.clearDice();
  assert.equal(waits.result?.parked, true, JSON.stringify(waits));
  assert.equal(used("art_flash_of_genius", mate), 0, "the spend was taken back with the call");
  assert.deepEqual(lines(waits), [], "and so is what it says");
  const [card] = listOpenPendingRolls(world.campaignId);
  landPendingRoll(world.campaign(), card, card.thrown.outcome, card.thrown.landing);
  assert.equal(used("art_flash_of_genius", mate), 1);
  assert.deepEqual(JSON.parse(getPendingRoll(card.id).carry.answer).settledOnRoll, ["Mate: Flash of Genius turned the failed check: +3, 2/3 left"]);
});

await check("A creature's turn the server plays itself says it in that turn's own lines.", async () => {
  const { advanceAfterTurn } = await import("../src/lib/dm/encounter-tools.ts");
  const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
  const { listRecentMessages } = await import("../src/lib/db/messages.ts");
  const enemy = await stage(FLASH, 15, mate);
  world.patch(mate.id, { concentratingOn: "Bless" });
  kit.place(hero.id, 19, 0);
  kit.enemyTurn(enemy.id);
  // The club hits for 3 and its bonus, and 7 + 0 fails the DC 10 to hold on.
  world.dice(19, 3, 7);
  advanceAfterTurn(world.campaign(), createDmTurn(world.campaignId, []));
  world.clearDice();
  assert.equal(used("art_flash_of_genius", mate), 1);
  assert.equal(world.sheet(mate.id).concentratingOn, "Bless");
  const told = listRecentMessages(world.campaignId).map((message) => message.content).filter((content) => content.includes("Flash of Genius"));
  assert.equal(told.length, 1, "the turn's lines never said it");
  assert.match(told[0], /Mate: Flash of Genius turned the failed save: \+3, 2\/3 left\.$/);
  world.patch(mate.id, { concentratingOn: null });
  await kit.endFight();
});

// ---- every roll such a seat makes ----

await check("An opportunity attack and a swing at an object are attacks like any other: the die first, then Guided Strike.", async () => {
  const holds = () => world.sheet(mate.id).conditions.includes(DIE);
  const leaves = async (patch, faces) => {
    const enemy = await stage(patch, 15, mate);
    kit.place(hero.id, 19, 0);
    kit.enemyTurn(enemy.id);
    world.dice(...faces);
    const out = await world.invoke("move_token", { token: enemy.id, x: 5, y: 12 });
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    return { out, hurt: 400 - kit.enemy(enemy.id).currentHp };
  };
  const turned = await leaves(GUIDED, [5, 4]);
  assert.equal(used("channel_divinity", mate), 1, "11 misses AC 15, and the 10 makes 21");
  assert.equal(turned.hurt, 7, "the hit deals its damage");
  assert.match(lines(turned.out)[0] ?? "", /^Mate: Guided Strike turned the miss: \+10/);
  const byDie = await leaves({ ...GUIDED, conditions: [DIE] }, [5, 6, 4]);
  assert.equal(byDie.hurt, 7, "11 and the d8's 6 make 17");
  assert.ok(!holds(), "the die is spent");
  assert.equal(used("channel_divinity", mate), 0, "and Guided Strike is kept");
  const fumble = await leaves({ ...GUIDED, conditions: [DIE] }, [1]);
  assert.equal(fumble.hurt, 0);
  assert.ok(holds() && used("channel_divinity", mate) === 0, "a natural 1 spends nothing");

  await stage(GUIDED, 15, mate);
  kit.giveTurn(mate.id);
  world.dice(5, 4);
  const door = await world.invoke("damage_object", { characterId: mate.id, name: "the door", ac: 15, hp: 20, weapon: "Longsword", material: "wood", size: "large" });
  world.clearDice();
  assert.equal(door.ok, true, door.error);
  assert.notEqual(door.result.hit, false, JSON.stringify(door.result));
  assert.equal(used("channel_divinity", mate), 1);
  await kit.endFight();
});

await check("A player's own opportunity attack is never settled for them.", async () => {
  const enemy = await stage(GUIDED);
  kit.enemyTurn(enemy.id);
  world.dice(5);
  await world.invoke("move_token", { token: enemy.id, x: 5, y: 12 });
  world.clearDice();
  assert.ok(listOpenPendingRolls(world.campaignId).some((card) => card.thrown?.options.some((option) => option.id === "guided_strike")), "the miss waits on their card");
  assert.equal(used("channel_divinity"), 0);
  await kit.endFight();
});

await check("A companion whose GM is asked about a bonus of theirs is still a seat with no card: settled where nothing is asked, and after the GM has answered.", async () => {
  const { getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
  const { landPendingRoll } = await import("../src/lib/dm/pending-roll-land.ts");
  const { forgetTableUses } = await import("../src/lib/db/table-uses.ts");
  world.signIn(world.owner);
  const when = "an ally stands within 5 feet of them";
  const effects = [{ kind: "situational", applies: "attack", amount: "2", when }, { kind: "situational", applies: "save", amount: "2", when }];
  const made = await (await world.route("homebrew")).POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind: "feat", name: "Close Order Drill", data: { desc: "Drilled to stand together.", prerequisite: "", effects } }) }));
  assert.equal(made.status, 201);
  forgetTableUses();
  const DRILLED = { feats: ["Close Order Drill"] };
  // The GM keeps the roll as it stands: the bonus does not hold.
  const keep = (card) => landPendingRoll(world.campaign(), card, card.thrown.outcome, card.thrown.landing);
  const enemy = await stage({ ...GUIDED, ...DRILLED }, 15, mate);
  const far = await swing(enemy, [5, 4], mate);
  assert.equal(hit(far), true, "11 is no 2 short of AC 15, so nobody is asked, and the 10 makes 21");
  assert.equal(used("channel_divinity", mate), 1);
  const near = await stage({ ...GUIDED, ...DRILLED }, 15, mate);
  kit.giveTurn(mate.id);
  world.dice(8);
  assert.equal((await kit.attack(mate.id, near.id, { weapon: "Longsword" })).ok, true);
  world.clearDice();
  const [asked] = listOpenPendingRolls(world.campaignId);
  assert.equal(asked?.thrown?.gmSettles, true, "14 is one short, so the GM is asked");
  assert.equal(used("channel_divinity", mate), 0, "and nothing is spent before the answer");
  world.dice(4);
  keep(asked);
  world.clearDice();
  assert.equal(used("channel_divinity", mate), 1, "the bonus does not hold, the miss stands, and Guided Strike turns it");
  assert.match(getPendingRoll(asked.id).combatNote ?? "", /Guided Strike turned the miss: \+10/);
  await kit.endFight();

  const trap = { characterId: mate.id, spell: "The glyph", saveAbility: "wis", dc: 12, damage: "1d8", damageType: "radiant" };
  world.patch(mate.id, { ...FAVORED, ...DRILLED, currentHp: 44 });
  world.dice(6, 4, 4);
  const saved = await world.invoke("cast_at_player", trap);
  world.clearDice();
  assert.equal(saved.result.saved, true, `6 is no 2 short of DC 12, and 2d4 makes 14: ${JSON.stringify(saved)}`);
  assert.equal(used("sub_favored_by_the_gods", mate), 1);
  world.patch(mate.id, { ...FAVORED, currentHp: 44 });
  world.dice(11);
  await world.invoke("cast_at_player", trap);
  world.clearDice();
  const [card] = listOpenPendingRolls(world.campaignId);
  assert.equal(card?.thrown?.gmSettles, true);
  world.dice(1, 1);
  keep(card);
  world.clearDice();
  assert.equal(used("sub_favored_by_the_gods", mate), 1, "after the GM's answer");
  assert.equal(JSON.parse(getPendingRoll(card.id).carry.answer).saved, true);
  world.patch(mate.id, { feats: [] });
});

await check("An agent's seat that throws its own dice is settled on a save the engine forces and on a group's check, as on a roll asked of it.", async () => {
  const { call } = await import("./lib/enforce-campaign.mjs");
  const { getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
  const prefs = await world.route("campaigns/[campaignId]/members/me");
  const pendingRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  const owner = { id: world.sheet(hero.id).userId };
  const hold = async (holdRolls) => {
    world.signIn(owner);
    assert.ok((await call(prefs, "PATCH", { holdRolls }, { campaignId: world.campaignId })).status < 300);
  };
  const throws = async (name, args, faces) => {
    const out = await world.invoke(name, args);
    assert.equal(out.result?.parked, true, JSON.stringify(out));
    const [card] = listOpenPendingRolls(world.campaignId);
    world.signIn(owner);
    world.dice(...faces);
    const landed = await call(pendingRoute, "POST", { fallback: "digital" }, { campaignId: world.campaignId, pendingRollId: card.id });
    world.clearDice();
    assert.equal(landed.status, 200, JSON.stringify(landed.json));
    return { total: landed.json.roll.total, answer: JSON.parse(getPendingRoll(card.id).carry.answer) };
  };
  await kit.endFight();
  asAgentSeat();
  await hold(true);
  try {
    world.patch(hero.id, { ...FAVORED, feats: [], currentHp: 44 });
    const save = await throws("cast_at_player", { characterId: hero.id, spell: "The glyph", saveAbility: "wis", dc: 12, damage: "1d8", damageType: "radiant" }, [8, 3, 3]);
    assert.equal(save.answer.saved, true, JSON.stringify(save));
    assert.equal(save.total, 14, "the roll on record is the one that counted");
    assert.equal(used("sub_favored_by_the_gods"), 1);
    assert.equal(save.answer.settledOnRoll?.length, 1);
    world.patch(hero.id, FLASH);
    const check = await throws("group_check", { ability: "str", dc: 16, characterIds: [hero.id] }, [10]);
    assert.equal(check.total, 16);
    assert.equal(used("art_flash_of_genius"), 1);
  } finally {
    await hold(false);
  }
});

await check("A dying companion's death save takes Favored by the Gods where it could carry it, as the player's own card offers it; never on a natural 1.", async () => {
  const { rollDeathSave } = await import("../src/lib/dm/death.ts");
  await stage(FAVORED, 15, mate);
  const dying = (faces) => {
    world.patch(mate.id, { ...FAVORED, currentHp: 0, conditions: ["unconscious"], deathSaves: { successes: 0, failures: 0, stable: false, dead: false } });
    world.dice(...faces);
    rollDeathSave(world.campaign(), mate.id);
    world.clearDice();
    const { successes, failures } = world.sheet(mate.id).deathSaves;
    return [successes, failures, used("sub_favored_by_the_gods", mate)];
  };
  assert.deepEqual(dying([7, 2, 2]), [1, 0, 1], "7 and 4 make 11, a success");
  assert.deepEqual(dying([12]), [1, 0, 0], "a success keeps it");
  assert.deepEqual(dying([1, 4, 4]), [0, 2, 0], "a natural 1 is two failures whatever is added");
  await kit.endFight();
  world.patch(mate.id, { currentHp: 44, conditions: [], deathSaves: null });
});

await check("The reaction Flash of Genius costs stays spent: after a save as the turn ends, and when a second enemy swings at the one walking off.", async () => {
  const { patchSheet } = await import("../src/lib/db/sheets.ts");
  const reacted = () => world.encounter().reactionsUsed.includes(mate.id);
  const enemy = await stage(FLASH, 15, mate);
  patchSheet(mate.id, { conditions: ["frightened"], conditionMeta: { frightened: { saveEnds: { ability: "wis", dc: 12 } } } });
  kit.giveTurn(mate.id);
  world.dice(10);
  const ended = await world.invoke("end_turn", { characterId: mate.id });
  world.clearDice();
  assert.equal(ended.ok, true, ended.error);
  assert.ok(!world.sheet(mate.id).conditions.includes("frightened"), "10 and Intelligence's 3 make 13");
  assert.equal(used("art_flash_of_genius", mate), 1);
  assert.equal(reacted(), true, "the goblin now acting faces a companion with a reaction again");
  assert.ok(enemy);

  await kit.endFight();
  world.patch(mate.id, { ...FLASH, conditions: [], conditionMeta: {}, currentHp: 44 });
  await kit.fight(2, { heroFaces: { [mate.id]: 19 } });
  world.patch(mate.id, { concentratingOn: "Bless" });
  kit.place(hero.id, 19, 0);
  kit.place(mate.id, 5, 5);
  const [first, second] = world.enemies();
  kit.place(first.id, 5, 6);
  kit.place(second.id, 4, 6);
  kit.giveTurn(mate.id);
  // The first club hits and the save on 7 needs the 3; the second misses.
  world.dice(19, 3, 7, 2);
  const walked = await world.invoke("move_token", { token: mate.id, x: 5, y: 1 });
  world.clearDice();
  assert.equal(walked.ok, true, walked.error);
  assert.equal(world.encounter().reactionsUsed.filter((id) => [first.id, second.id].includes(id)).length, 2, JSON.stringify(walked.result));
  assert.equal(used("art_flash_of_genius", mate), 1);
  assert.equal(reacted(), true, "the second swing gave the first save's reaction back");
  world.patch(mate.id, { concentratingOn: null });
  await kit.endFight();
});

await check("A mote's die burst at the throw does not keep a feature from a save it left short.", async () => {
  await kit.endFight();
  const mote = { ...FAVORED, feats: [], currentHp: 44, conditions: [DIE], conditionMeta: { [DIE]: { mote: true } } };
  world.patch(mate.id, mote);
  // 5 and the mote's 2 make 7; the 2d4's 6 make 13.
  const asked = await save(12, [5, 2, 3, 3], {}, mate);
  assert.equal(used("sub_favored_by_the_gods", mate), 1);
  assert.equal(asked.result.success, true, JSON.stringify(asked.result));
  world.patch(mate.id, mote);
  world.dice(5, 2, 3, 3);
  const forced = await world.invoke("cast_at_player", { characterId: mate.id, spell: "The glyph", saveAbility: "wis", dc: 12, damage: "1d8", damageType: "radiant" });
  world.clearDice();
  assert.equal(forced.result.saved, true, JSON.stringify(forced.result));
  world.patch(mate.id, { ...FLASH, conditions: [DIE], conditionMeta: { [DIE]: { mote: true } } });
  // On a check the mote is thrown twice and the higher kept: 7 + 3 + 1, and the 3 makes 14.
  world.dice(7, 1, 1);
  const group = await world.invoke("group_check", { ability: "str", dc: 14, characterIds: [mate.id] });
  world.clearDice();
  assert.equal(used("art_flash_of_genius", mate), 1, JSON.stringify(group.result));
  world.patch(mate.id, { conditions: [], conditionMeta: {} });
});

world.close();
finish();
