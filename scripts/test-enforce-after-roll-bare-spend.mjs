// A feature chosen after a roll, on the card the roll waits on, is not spent
// by a tool call of its own (the maintainer's ruling on issue #1732: "Refuse
// always. At a table nobody pays Guided Strike, Touch of Death, Flash of
// Genius or Psi-Bolstered Knack before the die is down, and the GM never
// spends a player's Channel Divinity or reaction for them").
//
// Before this, use_resource with Channel Divinity's variant "guided strike",
// "touch of death" or "war god's blessing", or Psionic Energy's
// "psi-bolstered knack", answered ok and took the use with no roll to add it
// to; use_reaction for War God's Blessing took the use and the reaction, and
// for Flash of Genius the reaction. Master Duelist and Favored by the Gods
// already refused.
//
// The refusal is read from the table (after-roll-table.ts cardOnly), so the
// first test walks every row: a row added later is held to it.
import assert from "node:assert/strict";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-after-roll-bare-spend");
const world = await openWorld({ campaign: { maxPlayers: 8 } });
const kit = await combatKit(world);
const table = await import("../src/lib/dm/after-roll-table.ts");
const { createConnectionGrant, revokeConnectionGrant } = await import("../src/lib/agents/grants.ts");
const { markSheetAsCompanion } = await import("../src/lib/db/sheets.ts");

const hero = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { str: 16, dex: 10, int: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }] });
const feature = (name) => ({ name, description: "" });

// What a sheet needs to hold each row, and the calls that name it. A cardOnly
// row with no entry here fails the walk below: say how it is held and called.
const POOLS = { channel_divinity: "Channel Divinity", own: "Psionic Energy" };
const HOLD = {
  guided_strike: { features: ["Channel Divinity: Guided Strike"], pool: "channel_divinity" },
  touch_of_death: { features: ["Channel Divinity: Touch of Death"], pool: "channel_divinity" },
  war_gods_blessing: { features: ["Channel Divinity: War God's Blessing"], pool: "channel_divinity", reaction: "Channel Divinity: War God's Blessing" },
  master_duelist: { features: ["Master Duelist"], pool: "sub_master_duelist" },
  flash_of_genius: { features: ["Flash of Genius"], pool: "art_flash_of_genius", reaction: "Flash of Genius" },
  favored_by_the_gods: { features: ["Favored by the Gods"], pool: "sub_favored_by_the_gods" },
  homing_strikes: { features: ["Soul Blades"], pool: "sub_psionic_energy" },
  psi_knack: { features: ["Psi-Bolstered Knack"], pool: "sub_psionic_energy" },
};

function hold(row) {
  const held = HOLD[row.id];
  world.patch(hero.id, { currentHp: 44, conditions: [], features: held.features.map(feature), resources: { [held.pool]: { max: 2, used: 0 } } });
  return held;
}
// The calls that name the row: a counter by its feature's name, an option of
// a pool by the pool and its variant, and by "Pool: Option" as a sheet writes it.
function callsFor(row) {
  if (row.cost === "counter") return [{ resource: row.feature }];
  const pool = POOLS[row.cost];
  return [{ resource: pool, variant: row.feature }, { resource: pool, variant: row.feature.toLowerCase() }, { resource: `${pool}: ${row.feature}` }];
}
const used = (pool) => world.sheet(hero.id).resources[pool].used;
const reacted = () => world.encounter()?.reactionsUsed.includes(hero.id) ?? false;

async function fight() {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [hero.id]: 19 } });
  const [enemy] = world.enemies();
  kit.place(hero.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  kit.giveTurn(hero.id);
}

await test("Every row chosen on the card refuses a use_resource call of its own, in a fight and out of one, and nothing is spent.", async () => {
  const cardOnly = table.AFTER_ROLL_ROWS.filter((row) => row.cardOnly);
  assert.deepEqual(cardOnly.filter((row) => row.bareDoor).map((row) => row.id), ["orcish_fury"], "the one row whose bare call rides a hit on record");
  assert.deepEqual(table.BARE_REFUSED_ROWS.map((row) => row.id), cardOnly.filter((row) => !row.bareDoor).map((row) => row.id));
  assert.ok(table.BARE_REFUSED_ROWS.length >= 8);
  for (const row of table.BARE_REFUSED_ROWS) {
    assert.ok(HOLD[row.id], `${row.id}: a cardOnly row this suite does not know how to hold`);
    for (const fighting of [false, true]) {
      const held = hold(row);
      if (fighting) await fight();
      else await kit.endFight();
      for (const call of callsFor(row)) {
        const out = await world.invoke("use_resource", { characterId: hero.id, ...call });
        const where = `${row.id} ${JSON.stringify(call)}${fighting ? " in a fight" : ""}`;
        assert.notEqual(out.ok, true, where);
        assert.equal(out.error, `${row.feature} is not spent by a use_resource call of its own: it is offered on the card after the roll. Nothing was spent.`, where);
        assert.equal(out.retry, true, where);
        assert.equal(used(held.pool), 0, where);
      }
    }
  }
  await kit.endFight();
});

await test("use_reaction for War God's Blessing and Flash of Genius is refused the same way: neither the reaction nor the use is spent.", async () => {
  const rows = table.BARE_REFUSED_ROWS.filter((row) => row.reaction);
  assert.deepEqual(rows.map((row) => row.id), ["flash_of_genius", "war_gods_blessing"]);
  for (const row of rows) {
    const held = hold(row);
    await fight();
    for (const name of [held.reaction, row.feature]) {
      const out = await world.invoke("use_reaction", { characterId: hero.id, feature: name });
      assert.notEqual(out.ok, true, name);
      assert.equal(out.error, `${row.feature} is not spent by a use_reaction call of its own: it is offered on the card after the roll. Nothing was spent.`, name);
      assert.equal(out.retry, true, name);
      assert.equal(used(held.pool), 0, name);
      assert.equal(reacted(), false, `${name}: the reaction is still theirs`);
    }
  }
  await kit.endFight();
});

await test("A seat whose rolls wait on no card (an agent's, a companion's) is refused too, and is not sent to a card it does not have.", async () => {
  const row = table.afterRollRow("guided_strike");
  const held = hold(row);
  const userId = world.sheet(hero.id).userId;
  const { grant } = createConnectionGrant({ userId, name: "seat", scopes: ["play"], campaignId: world.campaignId });
  const agent = await world.invoke("use_resource", { characterId: hero.id, resource: "Channel Divinity", variant: "guided strike" });
  revokeConnectionGrant(userId, grant.id);
  assert.equal(agent.retry, true);
  assert.match(String(agent.error), /^Guided Strike is not spent by a use_resource call of its own: /);
  assert.doesNotMatch(String(agent.error), /offered on the card/);
  assert.match(String(agent.error), /Nothing was spent\.$/);
  assert.equal(used(held.pool), 0);
  // A companion rolls for the party: a second sheet, made one for good.
  const friend = world.addHero({ class: "cleric", level: 5, maxHp: 30, proficiencies: TRAINED });
  world.patch(friend.id, { features: held.features.map(feature), resources: { [held.pool]: { max: 2, used: 0 } } });
  markSheetAsCompanion(friend.id, "party", "steady");
  const companion = await world.invoke("use_resource", { characterId: friend.id, resource: "Channel Divinity", variant: "guided strike" });
  assert.equal(companion.retry, true);
  assert.doesNotMatch(String(companion.error), /offered on the card/);
  assert.match(String(companion.error), /^Guided Strike is not spent by a use_resource call of its own: .* Nothing was spent\.$/);
  assert.equal(world.sheet(friend.id).resources[held.pool].used, 0);
  assert.equal(used(held.pool), 0);
});

await test("Channel Divinity with no option named lists the options a call can take, and not the ones it would refuse.", async () => {
  world.patch(hero.id, { features: ["Turn Undead", "Guided Strike", "War God's Blessing"].map((name) => feature(`Channel Divinity: ${name}`)), resources: { channel_divinity: { max: 2, used: 0 } } });
  await fight();
  const out = await world.invoke("use_resource", { characterId: hero.id, resource: "Channel Divinity" });
  assert.equal(out.retry, true);
  assert.match(out.error, /has Turn Undead \(action\)\)/);
  assert.doesNotMatch(out.error, /Guided Strike|War God's Blessing/);
  assert.match(out.error, /chosen on the card after it, not here\. Nothing was spent\./);
  assert.equal(used("channel_divinity"), 0);
  await kit.endFight();
});

await test("No counter chosen on the card tells the storyteller to spend it by a call after all.", async () => {
  const { resourceDef } = await import("../src/lib/srd/class-resources.ts");
  for (const row of table.BARE_REFUSED_ROWS.filter((entry) => entry.cost === "counter")) {
    const { guidance } = resourceDef(row.counter);
    assert.doesNotMatch(guidance, /Use it here/, row.id);
    assert.match(guidance, /never spen[dt]/i, row.id);
  }
  assert.match(resourceDef("sub_psionic_energy").guidance, /Psi-Bolstered Knack and Homing Strikes are chosen on the card after the roll, never spent here/);
});

await test("What the refusal leaves alone: a pool's other options, a sheet that does not hold the row, and Orcish Fury's own door.", async () => {
  // A cleric without Guided Strike is not told of a card: the option is not theirs.
  world.patch(hero.id, { features: [feature("Channel Divinity: Turn Undead")], resources: { channel_divinity: { max: 2, used: 0 } } });
  const notHeld = await world.invoke("use_resource", { characterId: hero.id, resource: "Channel Divinity", variant: "guided strike" });
  assert.doesNotMatch(String(notHeld.error ?? ""), /offered on the card/);
  // Destructive Wrath is held from the Hand for the next lightning or thunder damage: no cardOnly row.
  world.patch(hero.id, { features: [feature("Channel Divinity: Destructive Wrath")], resources: { channel_divinity: { max: 2, used: 0 } } });
  const wrath = await world.invoke("use_resource", { characterId: hero.id, resource: "Channel Divinity", variant: "destructive wrath" });
  assert.equal(wrath.ok, true, wrath.error);
  assert.equal(used("channel_divinity"), 1);
  // Orcish Fury with no hit on record: its own door answers, and spends nothing.
  world.patch(hero.id, { features: [], feats: ["Orcish Fury"], resources: { feat_orcish_fury: { max: 1, used: 0 } } });
  await fight();
  const fury = await world.invoke("use_resource", { characterId: hero.id, resource: "Orcish Fury" });
  assert.notEqual(fury.ok, true);
  assert.match(String(fury.error), /landed none yet/);
  assert.equal(used("feat_orcish_fury"), 0);
  await kit.endFight();
  world.patch(hero.id, { feats: [] });
});

world.close();
finish();
