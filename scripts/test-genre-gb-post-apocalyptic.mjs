// The post-apocalyptic classes' features wired in the genre-b completeness
// pass (cc1113, ids GB..): each case fails without its mechanism, and the
// clause ledger (scripts/clauses/genre-post-apocalyptic.json) points here for
// the clauses it holds.
//
// Dice forced; every check reads what landed on a creature, a sheet or the
// turn's budget.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { clausesRig } from "./lib/sweep-clauses-genre-b-probes.mjs";

const SRC = new URL("../src/", import.meta.url);
const load = (file) => import(new URL(file, SRC).href);

const { test, finish } = suite("test-genre-gb-post-apocalyptic");
const rig = await clausesRig();
const { world, kit } = rig;
const feature = (classId, name, level) => ({ classId, name, level, key: `${classId}::${name}` });
const run = async (name, body) => {
  try {
    await test(name, body);
  } finally {
    rig.reset();
  }
};
const used = (hero, id) => world.sheet(hero.id).resources?.[id]?.used ?? 0;

const moveRoute = await world.route("campaigns/[campaignId]/battle-map/move");
// The player's own move on the board, as their click sends it.
async function walk(hero, x, y) {
  world.signIn({ id: world.sheet(hero.id).userId });
  world.clearDice();
  world.dice(...new Array(20).fill(15));
  try {
    const response = await moveRoute.POST(
      new Request(`http://odm.test/api/campaigns/${world.campaignId}/battle-map/move`, { method: "POST", body: JSON.stringify({ x, y }) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    assert.equal(response.status, 200, `the walk to (${x},${y}) was refused`);
  } finally {
    world.clearDice();
  }
}
// The road warrior runs 25 feet straight at the far creature, or stands beside it.
async function rammed(hero, ran) {
  const { near, far } = await rig.fight(hero);
  kit.openField();
  kit.place(far.id, 13, 6);
  kit.place(near.id, 12, 7);
  kit.place(rig.ally.id, 1, 1);
  if (ran) {
    kit.place(hero.id, 7, 6);
    await walk(hero, 12, 6);
  } else {
    kit.place(hero.id, 12, 6);
  }
  return { near, far };
}
const swing = (hero, enemy) => kit.swing(hero.id, enemy.id, [15, 4, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], { weapon: "Longsword" });

// ---- GB05: Gore Drift, Last Ride of the Reaver ----

await run("Gore Drift: a Ram Speed hit grants one more attack this turn, which must go to a creature other than the one rammed; a hit with no run grants none", async () => {
  const row = feature("road_warrior", "Gore Drift", 11);
  const hero = rig.holder(row);
  // Standing still, the hit is no Ram Speed hit: the Attack action's own count.
  const { far: still } = await rammed(hero, false);
  rig.myTurn(hero);
  assert.ok((await swing(hero, still)).ok);
  const base = rig.budget().attacksAllowed;
  const { near, far } = await rammed(hero, true);
  const first = await swing(hero, far);
  assert.ok(first.ok, `the Ram Speed swing: ${first.error}`);
  assert.equal(rig.budget().attacksAllowed, base + 1, `the turn holds ${rig.budget().attacksAllowed} attacks after the Ram Speed hit, ${base} without the run`);
  // Ram Speed shoved it 10 feet: it is brought back beside the road warrior.
  for (let index = 2; index <= base; index += 1) {
    kit.place(far.id, 13, 6);
    const next = await swing(hero, far);
    assert.ok(next.ok, `the Attack action's swing ${index} at the rammed creature: ${next.error}`);
  }
  kit.place(far.id, 13, 6);
  const last = await swing(hero, far);
  assert.ok(!last.ok && /Gore Drift/.test(last.error), `the drift's attack at the rammed creature: ${last.error ?? "accepted"}`);
  const elsewhere = await swing(hero, near);
  assert.ok(elsewhere.ok, `the drift's attack at another creature: ${elsewhere.error}`);
  assert.ok(!(await swing(hero, near)).ok, "one more attack than the drift's went off");
  const off = await rig.without(hero, row, async () => {
    const { far: target } = await rammed(hero, true);
    await swing(hero, target);
    return rig.budget().attacksAllowed;
  });
  assert.equal(off, base, "without Gore Drift the Ram Speed hit granted an attack");
});

await run("Last Ride of the Reaver: the spend lays a minute in which speed doubles, a Ram Speed hit rolls 4d6 more and every damage type is resisted; without the ride, none of it", async () => {
  const row = feature("road_warrior", "Last Ride of the Reaver", 15);
  const hero = rig.holder(row);
  const { far } = await rammed(hero, false);
  const { pcMoveBudget, getActiveBattleMap } = await load("lib/battlemap/view.ts");
  const speed = () => pcMoveBudget(world.campaignId, world.encounter(), getActiveBattleMap(world.campaignId), world.sheet(hero.id), kit.token(hero.id)).speed;
  const before = speed();
  assert.equal(await rig.damageLost(hero, "fire"), 20, "fire was resisted before the ride");
  rig.must(await world.invoke("use_resource", { characterId: hero.id, resource: "Last Ride of the Reaver", reason: "test" }), "the ride");
  assert.equal(used(hero, "post_apocalyptic_last_ride_of_the_reaver"), 1, "the use was not spent");
  const meta = world.sheet(hero.id).conditionMeta?.["last ride of the reaver"];
  assert.equal(meta?.rounds, 10, `the ride's record is ${JSON.stringify(meta)}`);
  assert.equal(speed(), before * 2, `speed is ${speed()} riding, ${before} before`);
  assert.equal(await rig.damageLost(hero, "fire"), 10, "fire was not resisted riding");
  assert.equal(await rig.damageLost(hero, "slashing"), 10, "slashing was not resisted riding");
  const ride = await rammed(hero, true);
  // A new fight: the ride is laid again on the turn of the run.
  rig.world.patch(hero.id, { resources: { ...world.sheet(hero.id).resources, post_apocalyptic_last_ride_of_the_reaver: { max: 1, used: 0 } } });
  if (!world.sheet(hero.id).conditions.includes("last ride of the reaver")) rig.must(await world.invoke("use_resource", { characterId: hero.id, resource: "Last Ride of the Reaver", reason: "test" }), "the ride again");
  const hit = await swing(hero, ride.far);
  assert.ok(hit.ok && hit.damage?.expression.includes("4d6"), `the Ram Speed hit riding rolled ${hit.damage?.expression ?? hit.error}`);
  rig.myTurn(hero);
  kit.place(ride.far.id, 13, 6);
  const plain = await swing(hero, ride.far);
  assert.ok(plain.ok && !plain.damage?.expression.includes("4d6"), `a hit with no run rolled ${plain.damage?.expression}`);
});

// ---- GB07: Splintered Form ----

await run("Splintered Form: the reaction halves the hit and lays the swarm shape until the aberrant's next turn, in which they walk through a hostile creature's space that otherwise blocks the way", async () => {
  const row = feature("aberrant", "Splintered Form", 10);
  const hero = rig.holder(row);
  const { near } = await rig.fight(hero);
  await rig.clubbed(near, hero);
  rig.kit.giveTurn(rig.ally.id);
  rig.must(await world.invoke("use_reaction", { characterId: hero.id, feature: "Splintered Form", reason: "test" }), "use_reaction Splintered Form");
  assert.equal(world.sheet(hero.id).currentHp, 97, "the hit was not halved");
  const meta = world.sheet(hero.id).conditionMeta?.["swarm shape"];
  assert.ok(world.sheet(hero.id).conditions.includes("swarm shape") && meta?.rounds === 1, `the shape's record: ${JSON.stringify(meta)}`);
  // A corridor one square wide, the creature standing in it.
  const { walkCharacter } = await load("lib/dm/token-rules.ts");
  const { getActiveBattleMap } = await load("lib/battlemap/view.ts");
  const through = () => {
    const walls = [];
    for (let x = 3; x <= 11; x += 1) walls.push([x, 1, "#"], [x, 3, "#"]);
    kit.openField(walls);
    rig.myTurn(hero);
    kit.place(hero.id, 4, 2);
    kit.place(near.id, 6, 2);
    kit.place(rig.ally.id, 1, 9);
    const out = walkCharacter(world.campaign(), world.encounter(), getActiveBattleMap(world.campaignId), world.sheet(hero.id), kit.token(hero.id), { x: 8, y: 2 }, {});
    return out?.error ? "blocked" : `${kit.token(hero.id).x},${kit.token(hero.id).y}`;
  };
  assert.equal(through(), "8,2", "the swarm could not pass the creature");
  world.patch(hero.id, { conditions: [], conditionMeta: {} });
  const blocked = through();
  assert.notEqual(blocked, "8,2", "without the swarm shape the aberrant walked through the creature");
});

// ---- GB10: in ruins (Trap Eye's initiative, One With the Ruins) ----

const places = await load("lib/db/locations.ts");
const standIn = (bed) => {
  const place = places.upsertCurrentLocation({ campaignId: world.campaignId, name: bed === "ruins" ? "The Drowned Mall" : "Open Road" });
  places.setLocationLinks(place.id, { ambience: { bed, music: "" } });
};

await run("Trap Eye: a scavenger's initiative is +2 where the place's ambience is ruins, and not elsewhere or without the feature", async () => {
  const row = feature("scavenger", "Trap Eye", 6);
  const hero = rig.holder(row);
  try {
    standIn("ruins");
    const { on, off } = await rig.both(hero, row, async () => rig.initiative(hero));
    assert.deepEqual([on, off], ["1d20+5", "1d20+3"], `initiative in ruins: ${on} with Trap Eye, ${off} without`);
    standIn("camp");
    assert.equal(rig.initiative(hero), "1d20+3", "the +2 held outside ruins");
  } finally {
    standIn("camp");
  }
});

await run("One With the Ruins: in ruins a scavenger is not surprised and not flanked, and Scrap Sense comes back on a short rest", async () => {
  const row = feature("scavenger", "One With the Ruins", 15);
  const hero = rig.holder(row);
  const { cannotBeSurprised } = await load("lib/dm/surprise-guard.ts");
  const { enemyFlanks } = await load("lib/dm/attack-spatial.ts");
  const { shortRestResourcePatch } = await load("lib/dm/rest-logic.ts");
  try {
    const { near, far } = await rig.fight(hero);
    kit.place(far.id, 4, 2);
    kit.place(rig.ally.id, 1, 9);
    const read = async () => ({ surprised: !cannotBeSurprised(world.sheet(hero.id), []), flanked: enemyFlanks(world.encounter().id, near.id, hero.id) });
    standIn("ruins");
    const ruins = await rig.both(hero, row, read);
    assert.deepEqual(ruins.on, { surprised: false, flanked: false }, `in ruins with the feature: ${JSON.stringify(ruins.on)}`);
    assert.equal(ruins.off.flanked, true, "the staging flanks nobody");
    standIn("camp");
    assert.equal((await read()).flanked, true, "outside ruins the scavenger was not flanked");
    const sheet = world.sheet(hero.id);
    const spent = { ...sheet, resources: { ...sheet.resources, post_apocalyptic_scrap_sense: { ...sheet.resources.post_apocalyptic_scrap_sense, used: 1 } } };
    assert.equal(shortRestResourcePatch(spent)?.resources?.post_apocalyptic_scrap_sense?.used, 0, "Scrap Sense did not come back on a short rest");
  } finally {
    standIn("camp");
  }
});

// ---- GB11: Chained Hook ----

await run("Chained Hook: the road warrior's chain strikes a creature 15 feet off for 1d8 piercing and drags it 10 feet toward them; 20 feet off is out of reach, and without the feature there is no chain", async () => {
  const row = feature("road_warrior", "Chained Hook", 3);
  const hero = rig.holder(row);
  const { near } = await rig.fight(hero);
  kit.openField();
  kit.place(rig.ally.id, 1, 9);
  const lash = async (x) => {
    rig.myTurn(hero);
    kit.place(near.id, x, 2);
    return kit.swing(hero.id, near.id, [15, 4, 3, 3, 3, 3], { weapon: "Chained Hook" });
  };
  const hit = await lash(8);
  assert.ok(hit.ok, `the chain at 15 feet: ${hit.error}`);
  assert.match(hit.damage?.expression ?? "", /1d8/, `the chain rolled ${hit.damage?.expression}`);
  assert.equal(hit.result.damageType, "piercing");
  assert.equal(kit.token(near.id).x, 6, `the creature stands at x ${kit.token(near.id).x}, not dragged 10 feet`);
  assert.equal((await lash(9)).ok, false, "the chain reached 20 feet");
  const off = await rig.without(hero, row, () => lash(6));
  assert.equal(off.ok && /chain/i.test(off.result?.weapon ?? ""), false, "without the feature the chain struck");
});

// ---- GB12: Witnessed ----

await run("Witnessed: no card and no use_resource call of its own; a road warrior dropped to 0 stays conscious and on their feet for a minute, the use spent and no death saves made, then falls dying; the second drop of the day knocks them down", async () => {
  const row = feature("road_warrior", "Witnessed", 17);
  const hero = rig.holder(row);
  await rig.fight(hero);
  // The drop spends it, so there is no card to play on a turn, and a call
  // of its own is refused with the use still in hand.
  const { deriveHand, FRESH_TURN } = await load("lib/battlemap/hand.ts");
  const turn = { ...FRESH_TURN, table: { round: 1, orderReady: true, acting: { id: hero.id, name: world.sheet(hero.id).name }, surprised: { acting: [], reacting: [] } } };
  assert.ok(!deriveHand(world.sheet(hero.id), turn, {}).some((card) => /witnessed/i.test(`${card.id} ${card.name ?? ""}`)), "Witnessed is dealt as a card");
  const bare = await world.invoke("use_resource", { characterId: hero.id, resource: "Witnessed", reason: "test" });
  assert.equal(bare.ok, false, "a use_resource call of its own took Witnessed");
  assert.match(bare.error ?? "", /not spent by a use_resource call of its own.*Nothing was spent\./);
  assert.equal(world.sheet(hero.id).resources.post_apocalyptic_witnessed.used, 0, "the refusal spent the use");
  const { tickClockConditions } = await load("lib/dm/condition-tick.ts");
  const drop = async () => {
    world.patch(hero.id, { currentHp: 5, tempHp: 0, conditions: [], conditionMeta: {}, deathSaves: { successes: 0, failures: 0, stable: false, dead: false } });
    rig.must(await world.invoke("apply_damage", { characterId: hero.id, amount: 10, type: "slashing", reason: "test" }), "apply_damage");
    return world.sheet(hero.id);
  };
  const down = await drop();
  assert.equal(down.currentHp, 0);
  assert.ok(down.conditions.includes("witnessed") && !down.conditions.includes("unconscious"), `at 0: ${JSON.stringify(down.conditions)}`);
  assert.equal(down.deathSaves?.stable, true, `the death track: ${JSON.stringify(down.deathSaves)}`);
  assert.equal(down.resources.post_apocalyptic_witnessed.used, 1, "the use was not spent");
  // The fight ends (the rig's own end resets every sheet), and the minute runs on the clock.
  rig.must(await world.invoke("end_encounter", { outcome: "truce" }), "end_encounter");
  assert.ok(world.sheet(hero.id).conditions.includes("witnessed"), `after the fight: ${JSON.stringify(world.sheet(hero.id).conditions)}`);
  tickClockConditions(world.campaign(), 1);
  const fallen = world.sheet(hero.id);
  assert.ok(fallen.conditions.includes("unconscious") && !fallen.conditions.includes("witnessed"), `after the minute: ${JSON.stringify(fallen.conditions)}`);
  assert.equal(fallen.deathSaves?.stable, false, "the warrior fell stable, not dying");
  await rig.fight(hero);
  const again = await drop();
  assert.ok(again.conditions.includes("unconscious"), `the second drop: ${JSON.stringify(again.conditions)}`);
});

// ---- GB13: Road Rage ----

await run("Road Rage: when an ally within 30 feet drops to 0, the road warrior may move off their turn and make one attack, spending the use; before any drop, or with the ally 35 feet off, nothing", async () => {
  const row = feature("road_warrior", "Road Rage", 14);
  const hero = rig.holder(row);
  const { near } = await rig.fight(hero);
  const lash = async () => {
    kit.giveTurn(rig.ally.id);
    world.clearDice();
    world.dice(15, 4, 4, 4);
    const out = await world.invoke("use_reaction", { characterId: hero.id, feature: "Road Rage", targetEnemyId: near.id, reason: "test" });
    world.clearDice();
    return out;
  };
  const early = await lash();
  assert.equal(early.ok, false, "Road Rage answered with nobody down");
  assert.equal(used(hero, "post_apocalyptic_road_rage"), 0, "the refused use was spent");
  world.patch(rig.ally.id, { currentHp: 3 });
  await rig.clubbed(near, rig.ally);
  assert.equal(world.sheet(rig.ally.id).currentHp, 0, "the ally did not drop");
  assert.ok(world.sheet(hero.id).conditions.includes("road rage"), `the warrior's marks: ${JSON.stringify(world.sheet(hero.id).conditions)}`);
  const answered = await lash();
  assert.ok(answered.ok, `Road Rage after the drop: ${answered.error}`);
  assert.equal(used(hero, "post_apocalyptic_road_rage"), 1, "the use was not spent");
  assert.ok(300 - kit.enemy(near.id).currentHp > 0, "the attack dealt nothing");
  // An ally 35 feet off drops: no rage.
  await rig.fight(hero);
  const { near: other } = { near: world.enemies()[0] };
  kit.place(rig.ally.id, 12, 2);
  kit.place(other.id, 13, 2);
  world.patch(rig.ally.id, { currentHp: 3 });
  await rig.clubbed(kit.enemy(other.id), rig.ally);
  assert.ok(!world.sheet(hero.id).conditions.includes("road rage"), "an ally 35 feet off woke the rage");
});

// ---- GB21: Field Fabricator ----

await run("Field Fabricator: once a long rest the salvage tech builds a device holding a 2nd-level wizard spell with their DC and attack; an ally who is no caster triggers it once with use_item, and the next long rest takes an unused one apart", async () => {
  const row = feature("salvage_tech", "Field Fabricator", 11);
  const hero = rig.holder(row);
  await kit.endFight();
  const build = (variant) => world.invoke("use_resource", { characterId: hero.id, resource: "Field Fabricator", variant, reason: "test" });
  assert.equal((await build("Fireball")).ok, false, "a 3rd-level spell was built");
  assert.equal(used(hero, "post_apocalyptic_field_fabricator"), 0, "the refused build spent the use");
  rig.must(await build("Web"), "Field Fabricator");
  assert.equal(used(hero, "post_apocalyptic_field_fabricator"), 1, "the build spent no use");
  // Proficiency 4 at 11th and INT 3 (the rig's scores): DC 15, +7.
  const name = "Fabricated Device: Web (DC 15, +7)";
  assert.ok(world.sheet(hero.id).equipment.some((item) => item.name === name), `the tech's pack: ${world.sheet(hero.id).equipment.map((item) => item.name)}`);
  // Handed to the fighter, who casts no spells.
  world.patch(hero.id, { equipment: world.sheet(hero.id).equipment.filter((item) => item.name !== name) });
  world.patch(rig.ally.id, { equipment: [...world.sheet(rig.ally.id).equipment, { name, qty: 1 }] });
  const out = await world.invoke("use_item", { characterId: rig.ally.id, item: name, spell: "Web" });
  assert.ok(out.ok, `the fighter could not trigger the device: ${out.error}`);
  assert.ok(!world.sheet(rig.ally.id).equipment.some((item) => item.name === name), "the device outlived its one use");
  // A second one, never used, is gone after the next long rest.
  world.patch(hero.id, { resources: { ...world.sheet(hero.id).resources, post_apocalyptic_field_fabricator: { ...world.sheet(hero.id).resources.post_apocalyptic_field_fabricator, used: 0 } } });
  rig.must(await build("Web"), "Field Fabricator again");
  rig.must(await world.invoke("take_rest", { kind: "long" }), "take_rest long");
  assert.ok(!world.sheet(hero.id).equipment.some((item) => item.name === name), "the device outlasted the next long rest");
});

rig.world.close();
finish();
