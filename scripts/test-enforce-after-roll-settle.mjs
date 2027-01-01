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
const world = await openWorld({ campaign: { maxPlayers: 12 } });
const kit = await combatKit(world);
const table = await import("../src/lib/dm/after-roll-table.ts");
const { listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { createConnectionGrant, revokeConnectionGrant } = await import("../src/lib/agents/grants.ts");
const { markSheetAsCompanion, listSheets } = await import("../src/lib/db/sheets.ts");
const party = () => listSheets(world.campaignId);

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

// The five the ruling on issue #1732 named, each chosen on the card.
const RULED = ["guided_strike", "master_duelist", "flash_of_genius", "favored_by_the_gods", "psi_knack"];

await check("The table names the rows the server applies: the five of the ruling on issue #1732 and those of the ruling on issue #1789, by what each costs; not Touch of Death, which rides the damage.", () => {
  const ids = table.SETTLED_ROWS.map((row) => row.id);
  assert.deepEqual(ids, [
    "unerring_accuracy", "extinction",
    "homing_strikes", "psi_knack",
    "guided_strike", "master_duelist", "flash_of_genius", "favored_by_the_gods", "draconic_presence", "prophetic_state", "saving_face", "lucky_footwork", "inspired_ingenuity",
    "chronal_shift",
    "lucky",
  ]);
  for (const row of table.SETTLED_ROWS) {
    assert.equal(row.when, "short", `${row.id}: fail-turning`);
    assert.notEqual(row.whose, "other", `${row.id}: the holder's own roll`);
    if (RULED.includes(row.id)) assert.ok(row.cardOnly, `${row.id}: chosen on the card`);
  }
  assert.deepEqual(table.afterRollRow("lucky").settleKinds, ["save"]);
  assert.deepEqual(table.afterRollRow("chronal_shift").settleKinds, ["save"]);
  assert.ok(!ids.includes("touch_of_death") && !ids.includes("combat_inspiration"));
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
  assert.equal(used("art_flash_of_genius"), 0, "an ally who is not in this fight is out of its reach (helping one who is: ally-settle.ts, below)");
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

// ---- The rows the ruling did not name, on the holder's own failed roll ----
// The same rule covers them: Unerring Accuracy, Extinction, Homing Strikes,
// Draconic Presence, Saving Face, Lucky Footwork and Inspired Ingenuity. Each
// is asked for by the card's own offer, so a seat with no card is settled on
// what a player's card would have shown, and on nothing else.

// A fight for a hero whose class gives what they hold: nothing is wiped.
async function field(who, ac = 15) {
  await kit.endFight();
  world.patch(who.id, { currentHp: world.sheet(who.id).maxHp, tempHp: 0, conditions: [], conditionMeta: {} });
  await kit.fight(1, { heroFaces: { [who.id]: 19 } });
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 400, currentHp: 400, ac });
  kit.place(who.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  kit.giveTurn(who.id);
  return enemy;
}
// One more swing of the turn now running.
const strike = async (who, enemy, faces, args = {}) => {
  const out = await kit.swing(who.id, enemy.id, faces, args);
  assert.equal(out.ok, true, out.error);
  return out;
};
const turnBudget = () => world.encounter().turnBudget;

await check("Unerring Accuracy on an agent's seat: a missed monk-weapon attack is rolled again once on each of the monk's turns, a natural 1 too, and on dice entered at the table; never an unarmed strike.", async () => {
  // A kensei of 17th level, the longsword a kensei weapon: +3 Dexterity and +6.
  const master = world.addHero({
    class: "monk",
    subclass: "Way of the Kensei",
    level: 17,
    name: "Kensei",
    abilities: { str: 10, dex: 16 },
    equipment: [{ name: "Longsword", qty: 1, equipped: true }],
    featChoices: { "Path of the Kensei": { weapons: ["Longsword", "Longbow"] } },
    proficiencies: { saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: ["simple", "shortsword", "Longsword", "Longbow"] },
  });
  asAgentSeat(master);
  const enemy = await field(master, 18);
  const turned = await strike(master, enemy, [2, 15, 4], { weapon: "Longsword" });
  assert.equal(hit(turned), true, "2 + 9 misses AC 18; rolled again, the 15 stands");
  assert.deepEqual(lines(turned), ["Kensei: Unerring Accuracy turned the miss: rolled again, 11 became 24, once a turn"]);
  assert.equal(listOpenPendingRolls(world.campaignId).length, 0, "no card waits on a seat with none");
  const second = await strike(master, enemy, [2], { weapon: "Longsword" });
  assert.equal(hit(second), false, "once on each turn: the second miss stands");
  assert.deepEqual(lines(second), []);
  kit.giveTurn(master.id);
  const still = await strike(master, enemy, [2, 3], { weapon: "Longsword" });
  assert.equal(hit(still), false);
  assert.deepEqual(lines(still), ["Kensei: Unerring Accuracy was spent on the miss and it still misses: rolled again, 11 became 12, once a turn"]);
  kit.giveTurn(master.id);
  const fumble = await strike(master, enemy, [1, 15, 4], { weapon: "Longsword" });
  assert.equal(hit(fumble), true, "a fresh d20 can save a natural 1, as the card offers it");
  kit.giveTurn(master.id);
  const fist = await strike(master, enemy, [2], { weapon: "unarmed strike" });
  assert.equal(hit(fist), false, "an unarmed strike is no monk weapon");
  assert.deepEqual(lines(fist), []);
  // The same seat holding its rolls: the dice are entered at the table, and
  // the landing hands the settle the parked attack's record.
  const { call } = await import("./lib/enforce-campaign.mjs");
  const { getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
  const { getRoll } = await import("../src/lib/db/rolls.ts");
  const prefs = await world.route("campaigns/[campaignId]/members/me");
  const pendingRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  const owner = { id: world.sheet(master.id).userId };
  const parked = await field(master, 18);
  world.signIn(owner);
  assert.ok((await call(prefs, "PATCH", { holdRolls: true }, { campaignId: world.campaignId })).status < 300);
  try {
    kit.giveTurn(master.id);
    const out = await kit.attack(master.id, parked.id, { weapon: "Longsword" });
    assert.equal(out.ok, true, out.error);
    const [pending] = listOpenPendingRolls(world.campaignId).filter((entry) => entry.kind === "attack");
    assert.ok(pending, "the to-hit roll parks");
    world.signIn(owner);
    world.dice(2, 15);
    const landed = await call(pendingRoute, "POST", { fallback: "digital" }, { campaignId: world.campaignId, pendingRollId: pending.id });
    world.clearDice();
    assert.equal(landed.status, 200, JSON.stringify(landed.json));
    for (const left of listOpenPendingRolls(world.campaignId)) {
      world.dice(1);
      await call(pendingRoute, "POST", { fallback: "digital" }, { campaignId: world.campaignId, pendingRollId: left.id });
      world.clearDice();
    }
    const after = getPendingRoll(pending.id);
    assert.equal(getRoll(after.rollId).total, 24, "the roll on record is the reroll");
    assert.match(after.combatNote ?? "", /Unerring Accuracy turned the miss: rolled again, 11 became 24, once a turn/);
  } finally {
    world.signIn(owner);
    await call(prefs, "PATCH", { holdRolls: false }, { campaignId: world.campaignId });
  }
  await kit.endFight();
});

await check("Extinction on a companion: a miss on their Quarry is rolled again once on each of their turns; a miss on another creature stands.", async () => {
  const slayer = world.addHero({ class: "slayer", level: 20, name: "Slayer" });
  markSheetAsCompanion(slayer.id, "party", "steady");
  await kit.endFight();
  world.patch(slayer.id, { currentHp: world.sheet(slayer.id).maxHp, conditions: [], conditionMeta: {} });
  await kit.fight(2, { heroFaces: { [slayer.id]: 19 } });
  const [near, far] = world.enemies();
  for (const enemy of [near, far]) kit.setEnemy(enemy.id, { maxHp: 400, currentHp: 400, ac: 30 });
  kit.place(slayer.id, 5, 5);
  kit.place(near.id, 5, 6);
  kit.place(far.id, 5, 4);
  kit.giveTurn(slayer.id);
  const marked = await world.invoke("use_resource", { characterId: slayer.id, resource: "Quarry", targetEnemyId: near.id });
  assert.equal(marked.ok, true, marked.error);
  const again = await strike(slayer, near, [2, 3]);
  assert.equal(hit(again), false, "AC 30: the reroll misses too");
  assert.match(lines(again)[0] ?? "", /^Slayer: Extinction was spent on the miss and it still misses: rolled again, \d+ became \d+, once a turn$/);
  assert.ok(turnBudget().oncePerTurn.includes("horror:extinction"), "the turn's one reroll is marked");
  kit.giveTurn(slayer.id);
  const other = await strike(slayer, far, [2]);
  assert.deepEqual(lines(other), [], "not their Quarry");
  assert.ok(!turnBudget().oncePerTurn.includes("horror:extinction"));
  await kit.endFight();
});

await check("Homing Strikes on an agent's seat: a Psionic Energy die on a missed psychic blade, spent only if it turns the miss; never on a natural 1, a hopeless miss or another weapon.", async () => {
  // A soulknife of 9th level: +3 Dexterity and +4 with the blade, a d8.
  const blade = world.addHero({ class: "rogue", subclass: "Soulknife", level: 9, name: "Blade", abilities: { dex: 16 }, equipment: [{ name: "Rapier", qty: 1, equipped: true }] });
  asAgentSeat(blade);
  const max = world.sheet(blade.id).resources.sub_psionic_energy.max;
  const enemy = await field(blade, 13);
  const turned = await strike(blade, enemy, [3, 5, 2, 2, 2, 2, 2, 2, 2], { weapon: "psychic blade" });
  assert.equal(hit(turned), true, "3 + 7 misses AC 13, and the d8's 5 makes 15");
  assert.equal(used("sub_psionic_energy", blade), 1);
  assert.deepEqual(lines(turned), [`Blade: Homing Strikes turned the miss: +5, Psionic Energy ${max - 1}/${max} left`]);
  await field(blade, 13);
  world.patch(blade.id, { resources: { ...world.sheet(blade.id).resources, sub_psionic_energy: { max, used: 0 } } });
  const short = await strike(blade, world.enemies()[0], [3, 1], { weapon: "psychic blade" });
  assert.equal(hit(short), false, "10 + 1 against AC 13");
  assert.equal(used("sub_psionic_energy", blade), 0, "a die that leaves the attack short is not spent");
  assert.deepEqual(lines(short), [`Blade: Homing Strikes did not carry the miss (+1), and its die is kept: Psionic Energy ${max}/${max} left`]);
  await field(blade, 13);
  const fumble = await strike(blade, world.enemies()[0], [1], { weapon: "psychic blade" });
  assert.deepEqual(lines(fumble), [], "a natural 1 misses whatever is added");
  await field(blade, 13);
  const rapier = await strike(blade, world.enemies()[0], [3], { weapon: "Rapier" });
  assert.deepEqual(lines(rapier), [], "a rapier is no psychic blade");
  const tough = await field(blade, 30);
  const hopeless = await strike(blade, tough, [3], { weapon: "psychic blade" });
  assert.deepEqual(lines(hopeless), [], "a miss no die could turn");
  assert.equal(used("sub_psionic_energy", blade), 0);
  // A call of its own for it is refused, and the seat is told what is true of it now.
  const bare = await world.invoke("use_resource", { characterId: blade.id, resource: "sub_psionic_energy", variant: "Homing Strikes" });
  assert.equal(bare.ok, false);
  assert.match(bare.error, /Homing Strikes is not spent by a use_resource call of its own: it is applied on its own when a roll of theirs fails and it would carry it\. Nothing was spent\.$/);
  await kit.endFight();
});

await check("Draconic Presence on an agent's seat: a failed Intimidation or Persuasion check is rolled again, and the use goes only when that turns it.", async () => {
  await kit.endFight();
  const dragon = world.addHero({ class: "monk", subclass: "Way of the Ascendant Dragon", level: 11, name: "Dragon", abilities: { cha: 10, wis: 10 }, proficiencies: { ...TRAINED, skills: [], expertise: [] } });
  asAgentSeat(dragon);
  const ask = async (skill, faces) => {
    world.dice(...faces);
    const out = await world.invoke("request_roll", { characterId: dragon.id, kind: "skill_check", skill, dc: 15, reason: "the envoy" });
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    return out;
  };
  const still = await ask("intimidation", [2, 3]);
  assert.equal(used("sub_draconic_presence", dragon), 0, "a reroll that still fails keeps the use");
  assert.deepEqual(lines(still), ["Dragon: Draconic Presence did not carry the failed check (rolled again, 2 became 3), and its use is kept: 1/1 left"]);
  const turned = await ask("persuasion", [2, 18]);
  assert.equal(used("sub_draconic_presence", dragon), 1);
  assert.deepEqual(lines(turned), ["Dragon: Draconic Presence turned the failed check: rolled again, 2 became 18, 0/1 left"]);
  const spent = await ask("intimidation", [2]);
  assert.deepEqual(lines(spent), [], "with the use gone the failure stands");
  world.patch(dragon.id, { resources: { ...world.sheet(dragon.id).resources, sub_draconic_presence: { max: 1, used: 0 } } });
  const other = await ask("deception", [2]);
  assert.deepEqual(lines(other), [], "another skill is not answered");
  assert.equal(used("sub_draconic_presence", dragon), 0);
});

// A hobgoblin, a rabbitfolk and a gearforged on a human chassis, by what each holds.
const HOB = { features: [{ name: "Saving Face", source: "race" }], resources: { race_saving_face: { max: 1, used: 0 } } };
const BUN = { features: [{ name: "Lucky Footwork", source: "race" }], resources: {} };
const GEAR = { features: [{ name: "Inspired Ingenuity", source: "race" }], resources: { race_inspired_ingenuity: { max: 1, used: 0 } } };

await check("Saving Face on an agent's seat: +1 for each ally in sight within 30 feet where that carries the miss or the save, once; kept where the allies do not carry it.", async () => {
  const revoke = asAgentSeat();
  const enemy = await stage(HOB);
  // Two allies 10 feet behind the hobgoblin, the rest of the table out of reach.
  const others = party().filter((other) => other.id !== hero.id);
  others.forEach((other, at) => kit.place(other.id, at < 2 ? 4 + at * 2 : 28, at < 2 ? 3 : at));
  const turned = await swing(enemy, [7, 4]);
  assert.equal(hit(turned), true, "7 + 6 = 13 misses AC 15, and the two allies make 15");
  assert.equal(used("race_saving_face"), 1);
  assert.deepEqual(lines(turned), [`${world.sheet(hero.id).name}: Saving Face turned the miss: +2, 0/1 left`]);
  const spent = await swing(enemy, [7]);
  assert.equal(hit(spent), false, "once a short rest");
  const again = await stage(HOB);
  others.forEach((other, at) => kit.place(other.id, at < 2 ? 4 + at * 2 : 28, at < 2 ? 3 : at));
  const far = await swing(again, [5]);
  assert.equal(hit(far), false, "11 and two allies make 13: nothing spent");
  assert.equal(used("race_saving_face"), 0);
  const fumble = await swing(again, [1]);
  assert.equal(used("race_saving_face"), 0, "a natural 1 misses whatever is added");
  assert.equal(hit(fumble), false);
  const saved = await save(12, [10]);
  assert.equal(saved.result.success, true, "a Wisdom save of 10 against 12, with the two allies");
  assert.equal(used("race_saving_face"), 1);
  assert.match(lines(saved)[0], /Saving Face turned the failed save: \+2, 0\/1 left$/);
  await kit.endFight();
  revoke();
});

await check("Lucky Footwork on a companion: 1d4 on a failed Dexterity save where a 4 could carry it, for the reaction; no other save, and not while prone.", async () => {
  await stage(BUN, 15, mate);
  const dex = async (dc, faces, ability = "dex") => {
    world.dice(...faces);
    const out = await world.invoke("request_roll", { characterId: mate.id, kind: "saving_throw", ability, dc, reason: "the blast" });
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    return out;
  };
  const reacted = () => world.encounter().reactionsUsed.includes(mate.id);
  const turned = await dex(12, [10, 3]);
  assert.equal(turned.result.success, true, "10 and the d4's 3 make 13");
  assert.ok(reacted(), "the reaction");
  assert.deepEqual(lines(turned), ["Mate: Lucky Footwork turned the failed save: +3, their reaction is spent"]);
  const none = await dex(12, [10]);
  assert.equal(none.result.success, false, "the reaction is gone: the next failure stands");
  await stage(BUN, 15, mate);
  const short = await dex(12, [9, 1]);
  assert.equal(short.result.success, false);
  assert.deepEqual(lines(short), ["Mate: Lucky Footwork was spent on the failed save and it still fails: +1, their reaction is spent"]);
  await stage(BUN, 15, mate);
  assert.deepEqual(lines(await dex(12, [5])), [], "a save no d4 could carry");
  assert.deepEqual(lines(await dex(12, [10], "con")), [], "a Constitution save is not answered");
  assert.ok(!reacted());
  await stage({ ...BUN, conditions: ["prone"] }, 15, mate);
  assert.deepEqual(lines(await dex(12, [10])), [], "not while prone");
  await kit.endFight();
  world.patch(mate.id, { conditions: [], conditionMeta: {} });
});

await check("Inspired Ingenuity on an agent's seat: a check's d20 of 9 or lower counts as a 10 where that carries it, for the use and the reaction.", async () => {
  await kit.endFight();
  const revoke = asAgentSeat();
  world.patch(hero.id, { conditions: [], conditionMeta: {}, feats: [], ...GEAR });
  const ask = async (dc, faces) => {
    world.dice(...faces);
    const out = await world.invoke("request_roll", { characterId: hero.id, kind: "ability_check", ability: "int", dc, reason: "the lock" });
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    return out;
  };
  const far = await ask(15, [4]);
  assert.equal(used("race_inspired_ingenuity"), 0, "a 10 and +3 do not reach 15: nothing spent");
  assert.deepEqual(lines(far), []);
  const turned = await ask(13, [4]);
  assert.equal(turned.result.success, true, "the 4 counts as a 10: 13");
  assert.equal(used("race_inspired_ingenuity"), 1);
  assert.deepEqual(lines(turned), [`${world.sheet(hero.id).name}: Inspired Ingenuity turned the failed check: the d20 counts as a 10, 7 became 13, 0/1 left`]);
  assert.deepEqual(lines(await ask(13, [4])), [], "once a short rest");
  revoke();
});

await check("Of a row of the ruling's five and one of the others on one seat, the five's goes first, and only one is spent.", async () => {
  const revoke = asAgentSeat();
  const enemy = await stage({ features: [...GUIDED.features, ...HOB.features], resources: { ...GUIDED.resources, ...HOB.resources } });
  party().filter((other) => other.id !== hero.id).forEach((other, at) => kit.place(other.id, at < 2 ? 4 + at * 2 : 28, at < 2 ? 3 : at));
  const turned = await swing(enemy, [7, 4]);
  assert.equal(hit(turned), true);
  assert.equal(used("channel_divinity"), 1, "Guided Strike stands before Saving Face in the table");
  assert.equal(used("race_saving_face"), 0);
  assert.equal(lines(turned).length, 1);
  await kit.endFight();
  revoke();
});

await check("The wider doors: Saving Face on an opportunity attack, a swing at an object, a forced save and a death save.", async () => {
  const beside = () => party().filter((other) => other.id !== mate.id).forEach((other, at) => kit.place(other.id, at < 2 ? 4 + at * 2 : 28, at < 2 ? 3 : at));
  const enemy = await stage(HOB, 15, mate);
  beside();
  kit.enemyTurn(enemy.id);
  world.dice(7, 4);
  const left = await world.invoke("move_token", { token: enemy.id, x: 5, y: 12 });
  world.clearDice();
  assert.equal(left.ok, true, left.error);
  assert.equal(used("race_saving_face", mate), 1, "13 misses AC 15 as it walks off, and two allies make 15");
  assert.match(lines(left)[0] ?? "", /^Mate: Saving Face turned the miss: \+2, 0\/1 left$/);

  await stage(HOB, 15, mate);
  beside();
  kit.giveTurn(mate.id);
  world.dice(7, 4);
  const door = await world.invoke("damage_object", { characterId: mate.id, name: "the door", ac: 15, hp: 20, weapon: "Longsword", material: "wood", size: "large" });
  world.clearDice();
  assert.equal(door.ok, true, door.error);
  assert.notEqual(door.result.hit, false, JSON.stringify(door.result));
  assert.equal(used("race_saving_face", mate), 1);

  const caster = await stage(HOB, 15, mate);
  beside();
  kit.enemyTurn(caster.id);
  world.dice(10, 3);
  const glyph = await world.invoke("cast_at_player", { characterId: mate.id, spell: "The glyph", saveAbility: "wis", dc: 12, damage: "1d8", damageType: "radiant" });
  world.clearDice();
  assert.equal(glyph.ok, true, glyph.error);
  assert.equal(glyph.result.saved, true, JSON.stringify(glyph.result));
  assert.equal(used("race_saving_face", mate), 1, "a save the engine forces");

  const { rollDeathSave } = await import("../src/lib/dm/death.ts");
  await stage(HOB, 15, mate);
  beside();
  const dying = (faces) => {
    world.patch(mate.id, { ...HOB, currentHp: 0, conditions: ["unconscious"], deathSaves: { successes: 0, failures: 0, stable: false, dead: false } });
    world.dice(...faces);
    rollDeathSave(world.campaign(), mate.id);
    world.clearDice();
    const { successes, failures } = world.sheet(mate.id).deathSaves;
    return [successes, failures, used("race_saving_face", mate)];
  };
  assert.deepEqual(dying([8]), [1, 0, 1], "8 and the two allies make 10, a success, as the player's own card offers it");
  assert.deepEqual(dying([1]), [0, 2, 0], "a natural 1 is two failures whatever is added");
  await kit.endFight();
  world.patch(mate.id, { currentHp: 44, conditions: [], conditionMeta: {}, deathSaves: null, features: [], resources: {} });
});

await check("The wider doors for the rows that read the save or the check: Lucky Footwork on a forced Dexterity save, thrown by the server or entered at the table, and Inspired Ingenuity on a group's check.", async () => {
  const caster = await stage(BUN, 15, mate);
  kit.enemyTurn(caster.id);
  world.dice(10, 3);
  const blast = await world.invoke("cast_at_player", { characterId: mate.id, spell: "The blast", saveAbility: "dex", dc: 12, damage: "1d8", damageType: "fire" });
  world.clearDice();
  assert.equal(blast.ok, true, blast.error);
  assert.equal(blast.result.saved, true, JSON.stringify(blast.result));
  assert.ok(world.encounter().reactionsUsed.includes(mate.id), "the reaction");
  assert.match(lines(blast)[0] ?? "", /^Mate: Lucky Footwork turned the failed save: \+3, their reaction is spent$/);
  await kit.endFight();

  world.patch(mate.id, { conditions: [], conditionMeta: {}, ...GEAR });
  world.dice(4);
  const group = await world.invoke("group_check", { ability: "int", dc: 13, characterIds: [mate.id] });
  world.clearDice();
  assert.equal(group.ok, true, group.error);
  assert.equal(used("race_inspired_ingenuity", mate), 1, "the 4 counts as a 10 on a group's check too");
  world.patch(mate.id, { features: [], resources: {} });

  // An agent's seat that holds its rolls: the dice are entered at the table,
  // and the landing reads the save's ability from the card.
  const { call } = await import("./lib/enforce-campaign.mjs");
  const { getPendingRoll } = await import("../src/lib/db/dm-turns.ts");
  const prefs = await world.route("campaigns/[campaignId]/members/me");
  const pendingRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  const owner = { id: world.sheet(hero.id).userId };
  const hold = async (holdRolls) => {
    world.signIn(owner);
    assert.ok((await call(prefs, "PATCH", { holdRolls }, { campaignId: world.campaignId })).status < 300);
  };
  asAgentSeat();
  await hold(true);
  try {
    world.patch(hero.id, { ...BUN, feats: [], conditions: [], conditionMeta: {}, currentHp: 44 });
    const out = await world.invoke("cast_at_player", { characterId: hero.id, spell: "The blast", saveAbility: "dex", dc: 12, damage: "1d8", damageType: "fire" });
    assert.equal(out.result?.parked, true, JSON.stringify(out));
    const [card] = listOpenPendingRolls(world.campaignId);
    world.signIn(owner);
    world.dice(10, 3, 3);
    const landed = await call(pendingRoute, "POST", { fallback: "digital" }, { campaignId: world.campaignId, pendingRollId: card.id });
    world.clearDice();
    assert.equal(landed.status, 200, JSON.stringify(landed.json));
    const answer = JSON.parse(getPendingRoll(card.id).carry.answer);
    assert.equal(landed.json.roll.total, 13, "10 and the d4's 3");
    assert.equal(answer.saved, true, JSON.stringify(answer));
    assert.match(answer.settledOnRoll?.[0] ?? "", /Lucky Footwork turned the failed save: \+3$/);
  } finally {
    await hold(false);
  }
});

// ---- The ruling on issue #1789: Lucky, Chronal Shift, the prophetic state, and the order ----
const LUCKY = { feats: ["Lucky"], features: [], resources: { luck_points: { max: 3, used: 0 } } };
const SHIFT = { features: [feature("Chronal Shift")], resources: { sub_chronal_shift: { max: 2, used: 0 } } };
const { rollDeathSave } = await import("../src/lib/dm/death.ts");
// A death save of somebody down, with what they hold: successes, failures.
const dies = (who, patch, faces) => {
  world.patch(who.id, { ...patch, currentHp: 0, conditions: ["unconscious"], deathSaves: { successes: 0, failures: 0, stable: false, dead: false } });
  world.dice(...faces);
  rollDeathSave(world.campaign(), who.id);
  world.clearDice();
  const { successes, failures } = world.sheet(who.id).deathSaves;
  return [successes, failures];
};
const upAgain = (who) => world.patch(who.id, { currentHp: 44, conditions: [], conditionMeta: {}, deathSaves: null, feats: [], features: [], resources: {} });
const wisdom = async (dc, faces, who = hero) => {
  world.dice(...faces);
  const out = await world.invoke("request_roll", { characterId: who.id, kind: "ability_check", ability: "wis", dc, reason: "the trail" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  return out;
};

await check("Lucky on an agent's seat: a failed save a fresh d20 could carry, never an attack or a check; the last luck point only on a death save, a natural 1 included.", async () => {
  const revoke = asAgentSeat();
  await kit.endFight();
  world.patch(hero.id, { conditions: [], conditionMeta: {}, ...LUCKY });
  const turned = await save(12, [5, 15]);
  assert.equal(turned.result.success, true, "5 fails DC 12; one more d20, the 15 kept");
  assert.equal(used("luck_points"), 1);
  assert.deepEqual(lines(turned), [`${world.sheet(hero.id).name}: Lucky turned the failed save: one more d20 and the higher kept, 5 became 15, luck points 2/3 left`]);
  const still = await save(12, [5, 3]);
  assert.equal(still.result.success, false);
  assert.equal(used("luck_points"), 2);
  assert.match(lines(still)[0], /Lucky was spent on the failed save and it still fails: one more d20 and the higher kept, 5 became 5, luck points 1\/3 left$/);
  const last = await save(12, [5]);
  assert.equal(used("luck_points"), 2, "the last luck point is kept for a death save");
  assert.deepEqual(lines(last), []);
  world.patch(hero.id, LUCKY);
  assert.deepEqual(lines(await wisdom(12, [5])), [], "a check stays with luck: true on the call");
  const hopeless = await save(30, [5]);
  assert.deepEqual(lines(hopeless), [], "a save no d20 could carry");
  const enemy = await stage(LUCKY);
  const miss = await swing(enemy, [2]);
  assert.equal(hit(miss), false, "an attack stays with luck: true on the call");
  assert.equal(used("luck_points"), 0);
  await kit.endFight();
  revoke();

  // The last point, on a companion's death save.
  const one = { ...LUCKY, resources: { luck_points: { max: 3, used: 2 } } };
  assert.deepEqual(dies(mate, one, [4, 12]), [1, 0], "a 4 fails; the last point's d20 is a 12");
  assert.equal(used("luck_points", mate), 3);
  assert.deepEqual(dies(mate, one, [1, 12]), [1, 0], "a natural 1: Lucky replaces the die");
  assert.equal(used("luck_points", mate), 3);
  assert.deepEqual(dies(mate, one, [12]), [1, 0], "a success keeps it");
  assert.equal(used("luck_points", mate), 2);
  upAgain(mate);
});

await check("Chronal Shift on an agent's seat: the wizard's own failed save is rolled again for a use and the reaction; never a check, an attack, or their own death save, since nobody unconscious has a reaction.", async () => {
  const revoke = asAgentSeat();
  await kit.endFight();
  world.patch(hero.id, { conditions: [], conditionMeta: {}, feats: [], ...SHIFT });
  const turned = await save(12, [5, 15]);
  assert.equal(turned.result.success, true);
  assert.equal(used("sub_chronal_shift"), 1);
  assert.deepEqual(lines(turned), [`${world.sheet(hero.id).name}: Chronal Shift turned the failed save: rolled again, 5 became 15, 1/2 left`]);
  assert.deepEqual(lines(await wisdom(12, [5])), [], "a check is not answered");
  assert.equal(used("sub_chronal_shift"), 1);
  const enemy = await stage(SHIFT);
  const miss = await swing(enemy, [2]);
  assert.equal(hit(miss), false, "an attack is not answered");
  assert.equal(used("sub_chronal_shift"), 0);
  await kit.endFight();
  revoke();
  assert.deepEqual(dies(mate, SHIFT, [4, 12]), [0, 1], "a companion's own death save stands");
  assert.equal(used("sub_chronal_shift", mate), 0);
  upAgain(mate);
});

await check("A stunned wizard has no reaction for Chronal Shift, and it does not stand in Lucky's way.", async () => {
  await stage({}, 15, mate);
  const roll = { kind: "saving_throw", dc: 12, save: "wis" };
  const { rollExpression } = await import("../src/lib/dice.ts");
  const failed = rollExpression("1d20", () => 5);
  const both = { ...SHIFT, feats: ["Lucky"], resources: { ...SHIFT.resources, ...LUCKY.resources } };
  const { settleRows } = await import("../src/lib/dm/after-roll-settle.ts");
  const settled = (conditions, wildShape = null) => {
    world.patch(mate.id, { ...both, conditions, wildShape });
    world.dice(15);
    const out = settleRows(world.campaign(), world.sheet(mate.id), failed, roll, []);
    world.clearDice();
    return [out.total >= 12, used("sub_chronal_shift", mate), used("luck_points", mate)];
  };
  assert.deepEqual(settled(["stunned"]), [true, 0, 1], "only the luck point is theirs to spend");
  assert.deepEqual(settled([]), [true, 1, 0], "up and able, the shift comes first");
  const beast = { kind: "polymorph", form: "Wolf", beastHp: 11, beastMaxHp: 11, beastAc: 13 };
  assert.deepEqual(settled([], beast), [false, 0, 0], "a wolf under Polymorph has neither");
  world.patch(mate.id, { conditions: [], feats: [], wildShape: null });
  await kit.endFight();
});

await check("The Storm Rune's prophetic state on a companion's own failed roll: one more d20 for the reaction, on an attack as on a save.", async () => {
  const enemy = await stage({ conditions: ["prophetic state"] }, 15, mate);
  const turned = await swing(enemy, [5, 15, 4], mate);
  assert.equal(hit(turned), true, "5 + 6 misses AC 15; one more d20, the 15 kept");
  assert.ok(world.encounter().reactionsUsed.includes(mate.id), "the reaction");
  assert.deepEqual(lines(turned), ["Mate: Prophetic State turned the miss: one more d20 and the higher kept, 11 became 21, their reaction is spent"]);
  // The same round: a new turn would give the reaction back.
  const none = await save(12, [5], {}, mate);
  assert.equal(none.result.success, false, "the reaction is gone");
  assert.deepEqual(lines(none), []);
  await kit.endFight();
  world.patch(mate.id, { conditions: ["prophetic state"], conditionMeta: {} });
  const saved = await save(12, [5, 15], {}, mate);
  assert.equal(saved.result.success, true);
  world.patch(mate.id, { conditions: [], conditionMeta: {} });
});

await check("The order on one roll is what each row costs: nothing, then a die paid only if it turns the roll, then the rest in the table's order, then Chronal Shift, and Lucky last; one row a roll.", async () => {
  const both = (...held) => ({ feats: held.flatMap((entry) => entry.feats ?? []), features: held.flatMap((entry) => entry.features ?? []), resources: Object.assign({}, ...held.map((entry) => entry.resources)) });
  // The rest before Chronal Shift, and Chronal Shift before Lucky, on a save.
  const revoke = asAgentSeat();
  await kit.endFight();
  world.patch(hero.id, { conditions: [], conditionMeta: {}, ...both(FAVORED, SHIFT, LUCKY) });
  await save(12, [8, 2, 2]);
  assert.deepEqual([used("sub_favored_by_the_gods"), used("sub_chronal_shift"), used("luck_points")], [1, 0, 0], "Favored by the Gods is one of the rest");
  await save(12, [5, 15]);
  assert.deepEqual([used("sub_chronal_shift"), used("luck_points")], [1, 0], "then Chronal Shift, before Lucky");
  world.patch(hero.id, both(LUCKY, { resources: { sub_chronal_shift: { max: 2, used: 2 } }, features: SHIFT.features }));
  await save(12, [5, 15]);
  assert.equal(used("luck_points"), 1, "and Lucky when nothing else is left");
  revoke();
  // A die paid only if it turns the roll, before a use: Homing Strikes before Guided Strike.
  const blade = party().find((entry) => entry.name === "Blade");
  asAgentSeat(blade);
  world.patch(blade.id, { features: [...world.sheet(blade.id).features, ...GUIDED.features], resources: { ...world.sheet(blade.id).resources, ...GUIDED.resources, sub_psionic_energy: { ...world.sheet(blade.id).resources.sub_psionic_energy, used: 0 } } });
  const enemy = await field(blade, 13);
  const turned = await strike(blade, enemy, [3, 5, 2, 2, 2, 2, 2, 2, 2], { weapon: "psychic blade" });
  assert.equal(hit(turned), true);
  assert.deepEqual([used("sub_psionic_energy", blade), used("channel_divinity", blade)], [1, 0], "the die, and Guided Strike kept");
  // What costs nothing before a use: Unerring Accuracy before Guided Strike.
  const master = party().find((entry) => entry.name === "Kensei");
  asAgentSeat(master);
  world.patch(master.id, { features: [...world.sheet(master.id).features, ...GUIDED.features], resources: { ...world.sheet(master.id).resources, ...GUIDED.resources } });
  const foe = await field(master, 18);
  const again = await strike(master, foe, [2, 15, 4], { weapon: "Longsword" });
  assert.equal(hit(again), true);
  assert.equal(used("channel_divinity", master), 0, "the reroll costs nothing and goes first");
  const second = await strike(master, foe, [2, 4], { weapon: "Longsword" });
  assert.equal(hit(second), true, "the turn's reroll is gone: 11 and Guided Strike's 10");
  assert.equal(used("channel_divinity", master), 1);
  await kit.endFight();
  // The table says the same of every row: by cost, and in its own order within one.
  const cost = (row) => table.SETTLE_COSTS.indexOf(row.settleCost ?? "use");
  const at = (row) => table.AFTER_ROLL_ROWS.findIndex((entry) => entry.id === row.id);
  table.SETTLED_ROWS.slice(1).forEach((row, index) => {
    const before = table.SETTLED_ROWS[index];
    assert.ok(cost(before) < cost(row) || (cost(before) === cost(row) && at(before) < at(row)), `${before.id} before ${row.id}`);
  });
});

// ---- The damage rule of the ruling on issue #1789 (hit-settle.ts) ----
const COMBAT = { conditions: [DIE], conditionMeta: { [DIE]: { combat: true } } };
const TOUCH = { features: [feature("Channel Divinity: Touch of Death")], resources: { channel_divinity: { max: 1, used: 0 } } };
// A longsword hit for 7 (the d8's 4 and +3) on a creature with this many hit points.
const blow = async (patch, hp, faces, who = hero) => {
  const enemy = await stage(patch, 15, who);
  kit.setEnemy(enemy.id, { maxHp: 400, currentHp: hp });
  const out = await swing(enemy, faces, who);
  return { out, enemy: kit.enemy(enemy.id) };
};

await check("Touch of Death on an agent's seat: added once the damage is rolled, only to a hit that leaves the creature standing where it could drop it; a player's own waits on their card.", async () => {
  const revoke = asAgentSeat();
  const dropped = await blow(TOUCH, 10, [17, 4]);
  assert.equal(used("channel_divinity"), 1, "7 leaves it at 3, and the 5 necrotic drops it");
  assert.equal(dropped.out.result.damage, 12);
  assert.notEqual(dropped.enemy?.status, "alive", JSON.stringify(dropped.out.result));
  assert.match(lines(dropped.out)[0] ?? "", /Touch of Death added 5 necrotic damage to the hit, which could drop the creature it left standing, Channel Divinity 0\/1 left$/);
  const sturdy = await blow(TOUCH, 20, [17, 4]);
  assert.equal(used("channel_divinity"), 0, "7 leaves it at 13: 5 more would not drop it");
  assert.equal(sturdy.enemy.currentHp, 13);
  assert.deepEqual(lines(sturdy.out), []);
  await blow(TOUCH, 5, [17, 4]);
  assert.equal(used("channel_divinity"), 0, "the blow dropped it by itself");
  await kit.endFight();
  revoke();
  const theirs = await blow(TOUCH, 10, [17]);
  const [card] = listOpenPendingRolls(world.campaignId);
  assert.ok(card?.thrown?.options.some((option) => option.id === "touch_of_death"), `the hit waits on their card: ${JSON.stringify(theirs.out.result).slice(0, 200)}`);
  assert.equal(used("channel_divinity"), 0);
  await kit.endFight();
});

await check("A Valor bard's die on a companion: added to a hit's damage only where the hit leaves the creature standing and the die could drop it; otherwise kept, and it still turns a miss.", async () => {
  const holds = () => world.sheet(mate.id).conditions.includes(DIE);
  const dropped = await blow(COMBAT, 12, [17, 4, 6], mate);
  assert.ok(!holds(), "7 leaves it at 5, and a d8 could drop it");
  assert.equal(dropped.out.result.damage, 13);
  assert.match(lines(dropped.out)[0] ?? "", /^Mate: Combat Inspiration added 1d8 \(6\) to the hit's damage, which could drop the creature it left standing; the die is spent$/);
  const short = await blow(COMBAT, 12, [17, 4, 2], mate);
  assert.ok(!holds(), "the die could have dropped it, so it is rolled and gone");
  assert.equal(short.enemy.currentHp, 3, "7 and 2 of 12");
  const sturdy = await blow(COMBAT, 400, [17, 4], mate);
  assert.ok(holds(), "a creature no d8 would drop: the die is kept");
  assert.equal(sturdy.out.result.damage, 7);
  const turned = await swing(sturdy.enemy, [5, 6, 4], mate);
  assert.equal(hit(turned), true, "and it turns the next miss: 11 and the d8's 6");
  assert.ok(!holds());
  await blow(COMBAT, 5, [17, 4], mate);
  assert.ok(holds(), "a blow that drops it by itself keeps the die");
  await kit.endFight();
  world.patch(mate.id, { conditions: [], conditionMeta: {} });
});

await check("What is added joins the one damage roll and the one blow: on the card as rolled, doubled and put in place on a critical, and never spent where the creature's own defenses would stop it.", async () => {
  const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
  const lastDamage = () => listRecentRolls(world.campaignId, 50).filter((roll) => roll.kind === "damage").sort((one, other) => (one.createdAt < other.createdAt ? -1 : 1)).at(-1);
  const revoke = asAgentSeat();
  const against = async (patch, stats, hp, faces, who = hero) => {
    const enemy = await stage(patch, 15, who);
    const row = kit.enemy(enemy.id);
    kit.setEnemy(enemy.id, { maxHp: 400, currentHp: hp, stats: { ...row.stats, ...stats } });
    const out = await swing(enemy, faces, who);
    return { out, enemy: kit.enemy(enemy.id) };
  };
  await against(TOUCH, {}, 10, [17, 4]);
  assert.equal(lastDamage().total, 12, "the 5 is on the roll the table saw");
  const bones = await against(TOUCH, { immune: "necrotic" }, 10, [17, 4]);
  assert.equal(used("channel_divinity"), 0, "necrotic damage does nothing to it");
  assert.equal(bones.enemy.currentHp, 3);
  const shade = await against(TOUCH, { resist: "necrotic" }, 10, [17, 4]);
  assert.equal(used("channel_divinity"), 0, "half of 5 leaves it at 1");
  assert.equal(shade.enemy.currentHp, 3);
  revoke();
  const hide = await against(COMBAT, { resist: "slashing" }, 12, [17, 4], mate);
  assert.ok(world.sheet(mate.id).conditions.includes(DIE), "7 and an 8 halved come to 7 of 12: kept");
  assert.equal(hide.enemy.currentHp, 9);
  // A zombie's Undead Fortitude asks for no save against a critical hit, the die's share of it included.
  const risen = await against(COMBAT, { traits: ["Undead Fortitude: If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit."] }, 20, [20, 4, 4, 6, 5], mate);
  assert.equal(risen.out.result.damage, 22, "4, 4 and 3, and the die doubled: 6 and 5");
  assert.equal(lastDamage().total, 22);
  assert.notEqual(risen.enemy?.status, "alive", JSON.stringify(risen.out.result));
  await kit.endFight();
  world.patch(mate.id, { conditions: [], conditionMeta: {} });
});

// ---- A seat with no card helps an ally's failed roll (ally-settle.ts; the ruling on issue #1789, point 3) ----
const BLESS = { features: [feature("Channel Divinity: War God's Blessing")], resources: { channel_divinity: { max: 1, used: 0 } } };
const FUTURE = { features: [feature("Convergent Future")], resources: {}, exhaustion: 0 };
const BEND = { features: [feature("Bend Luck")], resources: { sorcery_points: { max: 4, used: 0 } } };
const BARE = { currentHp: 44, tempHp: 0, exhaustion: 0, conditions: [], conditionMeta: {}, deathSaves: null, feats: [], features: [], resources: {} };
const aide = world.addHero({ ...BODY, name: "Aide" });
markSheetAsCompanion(aide.id, "party", "steady");
const heroName = () => world.sheet(hero.id).name;
// Out of a fight, each with what they hold; the hero is a player's own seat.
const camp = async (holds = {}) => {
  await kit.endFight();
  for (const who of [hero, mate, aide]) world.patch(who.id, { ...BARE, ...(holds[who.id] ?? {}) });
};

await check("The table names the rows a seat with no card helps an ally with, cheapest first, and Violent Attraction is not among them.", () => {
  assert.deepEqual(table.HELPER_ROWS.map((row) => row.id), ["bountiful_luck", "prophetic_state", "flash_of_genius", "war_gods_blessing", "bend_luck", "chronal_shift", "convergent_future"]);
  const ranks = table.HELPER_ROWS.map((row) => table.SETTLE_COSTS.indexOf(row.helps));
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  assert.deepEqual(table.HELPER_ROWS.filter((row) => row.settleKinds).map((row) => [row.id, row.settleKinds]), [["bend_luck", ["save"]], ["chronal_shift", ["save"]]]);
  assert.deepEqual(table.HELPER_ROWS.filter((row) => row.helpsOnlyDying).map((row) => row.id), ["convergent_future"]);
});

await check("A companion's Flash of Genius on a player's failed save: only where it carries the roll, once the player has nothing left to choose; the result names the helper and the cost.", async () => {
  await camp({ [mate.id]: FLASH });
  const turned = await save(12, [10]);
  assert.equal(turned.result.success, true, JSON.stringify(turned.result).slice(0, 300));
  assert.equal(used("art_flash_of_genius", mate), 1);
  assert.deepEqual(lines(turned), [`Mate: Flash of Genius turned ${heroName()}'s failed save: 10 became 13, 2/3 left`]);
  assert.deepEqual(lines(await save(12, [5])), [], "5 + 3 does not reach 12");
  assert.deepEqual(lines(await save(12, [14])), [], "a save that passes");
  assert.equal(used("art_flash_of_genius", mate), 1);
  const checked = await wisdom(12, [10]);
  assert.match(lines(checked)[0] ?? "", /^Mate: Flash of Genius turned .+'s failed check: 10 became 13, 1\/3 left$/);
});

await check("The roller comes first: a player's own card is asked before any companion, and a companion's own feature before another's.", async () => {
  await camp({ [hero.id]: FAVORED, [mate.id]: FLASH });
  const waits = await save(12, [10]);
  assert.equal(waits.result.parked, true, "the player's own Favored by the Gods is on their card");
  assert.equal(used("art_flash_of_genius", mate), 0, "nobody helps while the card is open");
  await camp({ [mate.id]: FAVORED, [aide.id]: FLASH });
  world.dice(10, 2, 2);
  const own = await world.invoke("request_roll", { characterId: mate.id, kind: "saving_throw", ability: "wis", dc: 12, reason: "the gate" });
  world.clearDice();
  assert.equal(own.result.success, true);
  assert.equal(used("sub_favored_by_the_gods", mate), 1, "the roller's own");
  assert.equal(used("art_flash_of_genius", aide), 0, "and no helper after a roll that no longer fails");
});

await check("Only one such helper a roll, and the cheapest row of those that could carry it.", async () => {
  await camp({ [mate.id]: FLASH, [aide.id]: FLASH });
  const out = await save(12, [10]);
  assert.equal(lines(out).length, 1);
  assert.equal(used("art_flash_of_genius", mate) + used("art_flash_of_genius", aide), 1);
  await camp({ [mate.id]: SHIFT, [aide.id]: FLASH });
  const cheaper = await save(12, [10]);
  assert.match(lines(cheaper)[0], /^Aide: Flash of Genius/, "a use before Chronal Shift, which is held back");
  assert.equal(used("sub_chronal_shift", mate), 0);
});

await check("Chronal Shift and Bend Luck help an ally's failed save only, never a check.", async () => {
  await camp({ [mate.id]: SHIFT });
  assert.deepEqual(lines(await wisdom(12, [5])), [], "a check is left alone");
  const again = await save(12, [5, 15]);
  assert.equal(again.result.success, true);
  assert.deepEqual(lines(again), [`Mate: Chronal Shift turned ${heroName()}'s failed save: 5 became 15, 1/2 left`]);
  await camp({ [mate.id]: BEND });
  assert.deepEqual(lines(await wisdom(12, [10])), [], "a check is left alone");
  assert.deepEqual(lines(await save(12, [5])), [], "a d4 could not carry it");
  const bent = await save(12, [10, 3]);
  assert.equal(bent.result.success, true);
  assert.deepEqual(lines(bent), [`Mate: Bend Luck turned ${heroName()}'s failed save: 10 became 13, sorcery points 2/4 left`]);
});

await check("War God's Blessing on an ally's miss, with its own range and reaction: +10 where that hits, nothing from 35 feet away or with the reaction spent.", async () => {
  const enemy = await stage({});
  world.patch(mate.id, { ...BARE, ...BLESS });
  kit.place(mate.id, 4, 5);
  // Their own turn gives the reaction back, whatever setting the board took.
  kit.giveTurn(mate.id);
  const blessed = await swing(enemy, [5, 4]);
  assert.equal(hit(blessed), true, "11 misses AC 15, and 21 hits");
  assert.equal(used("channel_divinity", mate), 1);
  assert.match(lines(blessed)[0], /^Mate: War God's Blessing turned .+'s miss: 11 became 21, Channel Divinity 0\/1 left$/);
  assert.ok(world.encounter().reactionsUsed.includes(mate.id));
  world.patch(mate.id, BLESS);
  assert.deepEqual(lines(await swing(enemy, [5])), [], "the reaction is spent this round");
  await stage({});
  world.patch(mate.id, { ...BARE, ...BLESS });
  kit.place(mate.id, 12, 5);
  kit.giveTurn(mate.id);
  const [far] = world.enemies();
  assert.deepEqual(lines(await swing(far, [5])), [], "35 feet away");
  assert.equal(used("channel_divinity", mate), 0);
  await kit.endFight();
});

await check("Convergent Future on an ally's death save: only one that would kill, and only a holder with no exhaustion.", async () => {
  const { wouldKill } = await import("../src/lib/dm/ally-settle.ts");
  const death = { kind: "saving_throw", dc: 10, death: true };
  assert.deepEqual([wouldKill({ deathSaves: { failures: 2 } }, { natural: 5 }, death), wouldKill({ deathSaves: { failures: 1 } }, { natural: 1 }, death), wouldKill({ deathSaves: { failures: 1 } }, { natural: 5 }, death), wouldKill({ deathSaves: { failures: 2 } }, { natural: 5 }, { kind: "saving_throw", dc: 10 })], [true, true, false, false]);
  const dying = (failures, faces) => {
    world.patch(hero.id, { ...BARE, currentHp: 0, conditions: ["unconscious"], deathSaves: { successes: 0, failures, stable: false, dead: false } });
    world.dice(...faces);
    rollDeathSave(world.campaign(), hero.id);
    world.clearDice();
    return world.sheet(hero.id).deathSaves;
  };
  await camp({ [mate.id]: FUTURE });
  assert.equal(dying(1, [5]).failures, 2, "a second failure does not kill: kept");
  assert.equal(world.sheet(mate.id).exhaustion, 0);
  const saved = dying(2, [5]);
  assert.equal(saved.dead, false, "the third failure is decided the other way");
  assert.deepEqual([saved.successes, saved.failures], [1, 2]);
  assert.equal(world.sheet(mate.id).exhaustion, 1);
  assert.equal(dying(2, [5]).dead, true, "a holder with exhaustion keeps out of it");
  assert.equal(world.sheet(mate.id).exhaustion, 1);
  await camp();
});

await check("Nothing is spent against an enemy: its save beside a companion holding Bend Luck stands.", async () => {
  const enemy = await stage({});
  world.patch(mate.id, { ...BARE, ...BEND });
  kit.place(mate.id, 4, 5);
  world.dice(15);
  const out = await world.invoke("enemy_save", { enemyId: enemy.id, ability: "wis", dc: 12, reason: "the glare" });
  world.clearDice();
  assert.equal(world.sheet(mate.id).resources.sorcery_points.used, 0, JSON.stringify(out).slice(0, 200));
  await kit.endFight();
  await camp();
});

await check("Where a player's card has closed and the roll still fails, a companion helps: the card kept as it lies, then Flash of Genius.", async () => {
  await camp({ [hero.id]: FAVORED, [mate.id]: FLASH });
  const waits = await save(12, [10]);
  assert.equal(waits.result.parked, true);
  const [card] = listOpenPendingRolls(world.campaignId);
  const { landPendingRoll } = await import("../src/lib/dm/pending-roll-land.ts");
  const landed = landPendingRoll(world.campaign(), card, card.thrown.outcome, card.thrown.landing);
  assert.ok(landed, "the card is kept");
  assert.equal(used("sub_favored_by_the_gods"), 0, "the player kept their own");
  assert.equal(used("art_flash_of_genius", mate), 1, "and the companion helps the save that still fails");
  await camp();
});

// A to-hit or save card its player fills in with their own dice (held here, so the server throws the scripted face).
const holdsRolls = async (run) => {
  const { call } = await import("./lib/enforce-campaign.mjs");
  const prefs = await world.route("campaigns/[campaignId]/members/me");
  const pendingRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  const owner = { id: world.sheet(hero.id).userId };
  const set = async (holdRolls) => {
    world.signIn(owner);
    assert.ok((await call(prefs, "PATCH", { holdRolls }, { campaignId: world.campaignId })).status < 300);
  };
  await set(true);
  try {
    await run(async (...faces) => {
      const [card] = listOpenPendingRolls(world.campaignId);
      world.signIn(owner);
      world.dice(...faces);
      const landed = await call(pendingRoute, "POST", { fallback: "digital" }, { campaignId: world.campaignId, pendingRollId: card.id });
      world.clearDice();
      assert.equal(landed.status, 200, JSON.stringify(landed.json));
      return { card, landed: landed.json };
    });
  } finally {
    await set(false);
  }
};

await check("Dice a player enters themselves are helped as the server's own throw is, once their card has nothing to ask; and the turn's undo gives the use back.", async () => {
  const { listAuditForTurn } = await import("../src/lib/db/sheet-audit.ts");
  await camp({ [mate.id]: FLASH });
  await holdsRolls(async (release) => {
    await save(12, []);
    const { card, landed } = await release(10);
    assert.equal(landed.roll?.total, 13, `10 fails 12, and nothing of the player's own could change it: ${JSON.stringify(landed).slice(0, 300)}`);
    assert.equal(used("art_flash_of_genius", mate), 1);
    assert.ok(listAuditForTurn(world.campaignId, card.turnId).some((entry) => entry.characterId === mate.id), "the use is on the record of the turn the card was dealt on");
    await camp({ [hero.id]: FAVORED, [mate.id]: FLASH });
    await save(12, []);
    const asked = await release(10);
    assert.ok(asked.landed.pendingRoll, "their own feature is asked about first");
    assert.equal(used("art_flash_of_genius", mate), 0, "and nobody helps while it is");
    const { landPendingRoll } = await import("../src/lib/dm/pending-roll-land.ts");
    const [open] = listOpenPendingRolls(world.campaignId);
    landPendingRoll(world.campaign(), open, open.thrown.outcome, open.thrown.landing);
  });
  await camp();
});

await check("A swing whose turn is over lands on nothing, so no companion pays to carry it.", async () => {
  const { keepRollsLeftBehind } = await import("../src/lib/dm/pending-roll-land.ts");
  const enemy = await stage(GUIDED);
  world.patch(mate.id, { ...BARE, ...BLESS });
  kit.place(mate.id, 4, 5);
  kit.giveTurn(hero.id);
  const waits = await swing(enemy, [5]);
  const [card] = listOpenPendingRolls(world.campaignId);
  assert.ok(card?.thrown, `the miss waits on their Guided Strike: ${JSON.stringify(waits.result).slice(0, 200)}`);
  assert.equal(keepRollsLeftBehind(world.campaign(), hero.id), 1);
  assert.equal(used("channel_divinity", mate), 0, "the swing was lost with its turn");
  assert.ok(!world.encounter().reactionsUsed.includes(mate.id));
  await kit.endFight();
  await camp();
});

await check("Whoever is away from the fight, behind a door, on the other side, or in another group of a split party neither helps nor is helped.", async () => {
  const { setEncounterAway, setEncounterSides, saveEncounter } = await import("../src/lib/db/encounters.ts");
  const { getParty, setParty } = await import("../src/lib/db/party.ts");
  await camp();
  await kit.fight(1);
  world.patch(mate.id, { ...BARE, ...BEND });
  // Bend Luck has no range of its own, so only who is there can say no.
  const helps = async () => {
    world.patch(mate.id, BEND);
    const fight = world.encounter();
    if (fight) saveEncounter({ ...fight, reactionsUsed: [] });
    return lines(await save(12, [10, 3])).length === 1;
  };
  const id = world.encounter().id;
  assert.equal(await helps(), true, "both at the fight");
  for (const who of [mate, hero]) {
    setEncounterAway(id, [who.id]);
    assert.equal(await helps(), false, `${who.name ?? "the hero"} is away`);
    setEncounterAway(id, []);
    saveEncounter({ ...world.encounter(), legendary: { ...world.encounter().legendary, door: [who.id] } });
    assert.equal(await helps(), false, `${who.name ?? "the hero"} is behind the door`);
    saveEncounter({ ...world.encounter(), legendary: { ...world.encounter().legendary, door: undefined } });
    setEncounterSides(id, { [who.id]: "foe" });
    assert.equal(await helps(), false, `${who.name ?? "the hero"} fights for the other side`);
    setEncounterSides(id, {});
  }
  assert.equal(await helps(), true, "and together again");
  await kit.endFight();
  const party = getParty(world.campaignId);
  setParty(world.campaignId, { ...party, away: [{ place: "The mill", ids: [mate.id], heard: 0, left: 0 }] });
  assert.equal(await helps(), false, "out of a fight, the companion is at the mill");
  setParty(world.campaignId, { ...party, away: [{ place: "The mill", ids: [mate.id, hero.id], heard: 0, left: 0 }] });
  const { settleAllyHelp } = await import("../src/lib/dm/ally-settle.ts");
  const { rollExpression } = await import("../src/lib/dice.ts");
  world.patch(mate.id, BEND);
  const said = [];
  settleAllyHelp(world.campaign(), hero, rollExpression("1d20", () => 11), { kind: "saving_throw", dc: 12 }, said);
  assert.equal(said.length, 1, "both at the mill");
  setParty(world.campaignId, party);
  await camp();
});

await check("A friend under a foe's Dominate: nobody helps their swing, and a companion still helps their save.", async () => {
  const enemy = await stage({});
  world.patch(mate.id, { ...BARE, ...FLASH, ...BLESS, features: [...FLASH.features, ...BLESS.features], resources: { ...FLASH.resources, ...BLESS.resources } });
  kit.place(mate.id, 4, 5);
  kit.giveTurn(mate.id);
  world.patch(hero.id, { conditions: ["charmed"], conditionMeta: { charmed: { spell: "dominate person", source: enemy.id } } });
  const { sideOf } = await import("../src/lib/dm/combatant.ts");
  assert.equal(sideOf(world.encounter(), "sheet", hero.id), "foe");
  const { settleAllyHelp } = await import("../src/lib/dm/ally-settle.ts");
  const { rollExpression } = await import("../src/lib/dice.ts");
  const low = rollExpression("1d20+6", () => 5);
  assert.equal(settleAllyHelp(world.campaign(), hero, low, { kind: "attack", ac: 15 }, []), low, "the swing is the foe's");
  const said = [];
  assert.equal(settleAllyHelp(world.campaign(), hero, rollExpression("1d20", () => 10), { kind: "saving_throw", dc: 12 }, said).total, 13);
  assert.match(said[0], /^Mate: Flash of Genius turned/);
  await kit.endFight();
  await camp();
});

await check("A helper who can take no reaction keeps out of it: surprised, slowed, or a beast by Polymorph.", async () => {
  const { saveEncounter } = await import("../src/lib/db/encounters.ts");
  await camp();
  await kit.fight(1);
  const fight = world.encounter();
  const helps = async (patch = {}, more = {}) => {
    world.patch(mate.id, { ...BARE, ...FLASH, ...patch });
    saveEncounter({ ...world.encounter(), reactionsUsed: [], surprisedIds: [], ...more });
    return lines(await save(12, [10])).length === 1;
  };
  kit.place(hero.id, 5, 5);
  kit.place(mate.id, 4, 5);
  assert.equal(await helps(), true, "the same save, helped");
  const turnIndex = 0;
  const order = [...fight.order].sort((one) => (one.characterId === hero.id ? -1 : 1));
  assert.equal(await helps({}, { round: 1, orderReady: true, order, turnIndex, surprisedIds: [mate.id] }), false, "surprised, and their first turn has not passed");
  assert.equal(await helps({ conditions: ["slowed"] }), false, "slowed");
  assert.equal(await helps({ currentHp: 0, conditions: ["unconscious"] }), false, "down");
  assert.equal(await helps({ wildShape: { kind: "polymorph", form: "Sheep", hp: 1, maxHp: 1 } }), false, "a sheep has no features");
  world.patch(mate.id, { ...BARE, wildShape: null });
  await kit.endFight();
  await camp();
});

world.close();
finish();
