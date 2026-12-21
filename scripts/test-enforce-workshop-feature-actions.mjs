// Workshop feature actions (research report "Feature actions composed from
// engine primitives"): an author gives a feat, a class or subclass feature,
// a species trait, an option pool's option or a magic item actions built from
// what the engine resolves for spells, and the table plays each through the
// spell tools by its name, with its own turn, cost and numbers
// (src/lib/srd/feature-actions.ts, src/lib/dm/feature-action-cast.ts).
// Before, a homebrew feature that did something was words for the GM, or one
// use with one effect (workshop-uses.ts).
//
//   - The workshop keeps an entry's actions as given, and refuses one the
//     table cannot run or would misread (dice it cannot roll, a spell's name).
//   - A save action rolls the target's save against 8 + proficiency + the
//     picked ability, halves on a success, lays its condition on a failure,
//     spends the feature's use and the bonus action it takes.
//   - An attack action rolls the picked ability and proficiency, adds the
//     ability to its damage and lays its condition and its pull on a hit,
//     the same on the player's own dice as on the app's.
//   - Only the feature's holders play it; a spent use refuses and spends nothing.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call } from "./lib/enforce-campaign.mjs";

const { test, finish } = suite("test-enforce-workshop-feature-actions");
const world = await openWorld({ campaign: { maxPlayers: 16 }, gameSettings: { dicePolicy: "real_allowed" } });
const kit = await combatKit(world);
const homebrew = await world.route("homebrew");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const submitRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
const { heldFeatureActions } = await import("../src/lib/srd/workshop-actions.ts");
const { workshopUseId } = await import("../src/lib/srd/workshop-uses.ts");
const { forgetTableUses } = await import("../src/lib/db/table-uses.ts");

async function brew(kind, name, data) {
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind, name, data }) }));
  const body = await response.json();
  forgetTableUses();
  return { status: response.status, body };
}

const USES = { count: 2, recharge: "short", action: "bonus", effect: { kind: "none" } };
const LASH = {
  name: "Searing Lash",
  activation: "bonus",
  cost: { kind: "use" },
  range: { kind: "feet", feet: 30 },
  target: { kind: "creature", count: 1 },
  steps: [
    { kind: "save", ability: "dex", dc: { from: "cha" }, onSuccess: "half" },
    { kind: "damage", dice: "2d6", type: "fire" },
    { kind: "condition", condition: "prone", rounds: 1 },
  ],
};
const BITE = {
  name: "Venom Bite",
  activation: "action",
  cost: { kind: "none" },
  range: { kind: "touch" },
  target: { kind: "creature", count: 1 },
  steps: [
    { kind: "attack", reach: "melee", style: "weapon", ability: "str", proficient: true },
    { kind: "damage", dice: "1d8", type: "piercing", addAbility: "str" },
    { kind: "condition", condition: "poisoned", rounds: 10 },
  ],
};

let feat;
await test("The workshop keeps a feat's actions as given, and refuses dice the table cannot roll and a spell's name.", async () => {
  const made = await brew("feat", "Ember Adept", { desc: "Fire answers you.", prerequisite: "", uses: USES, actions: [LASH, BITE] });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  feat = made.body.entry;
  assert.deepEqual(feat.data.actions.map((action) => action.name), ["Searing Lash", "Venom Bite"]);
  assert.deepEqual(feat.data.actions[0].steps[1], { kind: "damage", dice: "2d6", type: "fire" });
  const rolls = await brew("feat", "Bad Dice", { desc: "", prerequisite: "", actions: [{ ...LASH, steps: [LASH.steps[0], { kind: "damage", dice: "lots", type: "fire" }] }] });
  assert.equal(rolls.status, 400);
  assert.match(rolls.body.error, /not dice the table can roll/);
  const spell = await brew("feat", "Spell Thief", { desc: "", prerequisite: "", actions: [{ ...LASH, name: "Fireball" }] });
  assert.equal(spell.status, 400);
  assert.match(spell.body.error, /is a spell's name/);
});

const hero = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { str: 16, dex: 14, cha: 16 }, proficiencies: TRAINED, feats: ["Ember Adept"] });
const stranger = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { str: 16 }, proficiencies: TRAINED });

await test("The feat's holder holds both actions and the feat's uses counter; another hero holds none.", () => {
  const sheet = world.sheet(hero.id);
  assert.deepEqual(heldFeatureActions(sheet).map((held) => held.action.name), ["Searing Lash", "Venom Bite"]);
  assert.deepEqual(sheet.resources[workshopUseId("Ember Adept", USES)], { max: 2, used: 0 });
  assert.deepEqual(heldFeatureActions(world.sheet(stranger.id)), []);
});

async function stage(attacker) {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [attacker.id]: 19, [attacker.id === hero.id ? stranger.id : hero.id]: 2 } });
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 200, currentHp: 200 });
  kit.place(attacker.id, 5, 5);
  kit.place(enemy.id, 5, 6);
  assert.equal(kit.current().characterId, attacker.id);
  return enemy;
}

await test("A save action: DC 8 + proficiency + Charisma, a failed save takes the dice and is knocked prone, and the use and the bonus action are spent.", async () => {
  const enemy = await stage(hero);
  world.dice(2, 3, 4);
  const out = await world.invoke("cast_at_enemy", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Searing Lash" });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.dc, 14, JSON.stringify(out.result));
  const after = kit.enemy(enemy.id);
  assert.ok(after.currentHp < 200, `no damage: ${JSON.stringify(out.result)}`);
  assert.ok(after.conditions.includes("prone"), `not prone: ${after.conditions}`);
  assert.equal(world.sheet(hero.id).resources[workshopUseId("Ember Adept", USES)].used, 1);
  assert.equal(world.encounter().turnBudget.bonusUsed, true, "the bonus action was not spent");
  // The bonus action is gone: a second use this turn is refused, nothing spent.
  const again = await world.invoke("cast_at_enemy", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Searing Lash" });
  assert.equal(again.ok, false);
  assert.equal(world.sheet(hero.id).resources[workshopUseId("Ember Adept", USES)].used, 1);
});

await test("A spent use refuses the action and spends nothing.", async () => {
  const enemy = await stage(hero);
  const id = workshopUseId("Ember Adept", USES);
  world.patch(hero.id, { resources: { ...world.sheet(hero.id).resources, [id]: { max: 2, used: 2 } } });
  const out = await world.invoke("cast_at_enemy", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Searing Lash" });
  assert.equal(out.ok, false);
  assert.match(out.error, /0\/2 Ember Adept left/);
  assert.equal(kit.enemy(enemy.id).currentHp, 200);
  assert.equal(world.encounter().turnBudget?.bonusUsed ?? false, false, "the bonus action was spent on a refusal");
  world.patch(hero.id, { resources: { ...world.sheet(hero.id).resources, [id]: { max: 2, used: 0 } } });
});

await test("Only the feature's holder plays its action.", async () => {
  const enemy = await stage(stranger);
  const out = await world.invoke("cast_at_enemy", { characterId: stranger.id, targetEnemyId: enemy.id, spell: "Searing Lash" });
  assert.equal(out.ok, false);
  assert.equal(kit.enemy(enemy.id).currentHp, 200);
});

await test("An attack action rolls Strength and proficiency, adds Strength to its damage and poisons on a hit.", async () => {
  const enemy = await stage(hero);
  kit.setEnemy(enemy.id, { ac: 12 });
  const swing = await kit.swing(hero.id, enemy.id, [15, 5], { spell: "Venom Bite" });
  assert.equal(swing.ok, true, swing.error);
  assert.match(swing.toHit?.expression ?? "", /1d20\+6/, swing.toHit?.expression);
  assert.match(swing.damage?.expression ?? "", /1d8\+3/, swing.damage?.expression);
  assert.ok(kit.enemy(enemy.id).conditions.includes("poisoned"), `not poisoned: ${kit.enemy(enemy.id).conditions}`);
  assert.equal(world.encounter().turnBudget.actionUsed, true);
});

await test("On the player's own dice the attack action parks, and the entered dice land the same hit, damage and condition.", async () => {
  const enemy = await stage(hero);
  kit.setEnemy(enemy.id, { ac: 12 });
  setMemberRealDice(world.campaignId, hero.userId, true);
  try {
    const parked = await world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, spell: "Venom Bite" });
    assert.equal(parked.ok, true, parked.error);
    const toHit = listOpenPendingRolls(world.campaignId).filter((entry) => entry.kind === "attack" && entry.userId === hero.userId).at(-1);
    assert.ok(toHit, "no attack roll is parked");
    assert.match(toHit.expression, /1d20\+6/);
    const hit = await call(submitRoute, "POST", { dice: [15] }, { campaignId: world.campaignId, pendingRollId: toHit.id });
    assert.equal(hit.status, 200, JSON.stringify(hit.json));
    const damage = listOpenPendingRolls(world.campaignId).filter((entry) => entry.kind === "damage" && entry.userId === hero.userId).at(-1);
    assert.ok(damage, "no damage roll is parked");
    assert.match(damage.expression, /1d8\+3/);
    const landed = await call(submitRoute, "POST", { dice: [5] }, { campaignId: world.campaignId, pendingRollId: damage.id });
    assert.equal(landed.status, 200, JSON.stringify(landed.json));
    assert.equal(kit.enemy(enemy.id).currentHp, 192);
    assert.ok(kit.enemy(enemy.id).conditions.includes("poisoned"));
  } finally {
    setMemberRealDice(world.campaignId, hero.userId, false);
  }
});

world.close();
finish();
