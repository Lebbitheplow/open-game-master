// What answers a creature reduced to 0 hit points, and what answers its death
// (issue 1548, src/lib/dm/foe-falls.ts). A knockout and a troll down but
// regenerating are reductions to 0 and no death: Great Weapon Master, Dark
// One's Blessing, the Long Death's Touch of Death, Apex Predator and Skull
// Takers answer them; the Hexblade's Curse and Keeper of Souls wait for the
// death. Every door that deals damage reaches both.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { abilityMod, suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-reduced-to-zero");
const world = await openWorld({ campaign: { maxPlayers: 12 }, gameSettings: { dicePolicy: "real_allowed" } });
const kit = await combatKit(world);
const encounters = await import("../src/lib/db/encounters.ts");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { pcOpportunitySwing } = await import("../src/lib/dm/opportunity-strike.ts");
const submitRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
const { call } = await import("./lib/enforce-campaign.mjs");

const SWORD = [{ name: "Greatsword", qty: 1, equipped: true }];
const make = (extra) => world.addHero({ level: 5, maxHp: 60, abilities: { str: 16, dex: 14, wis: 14, cha: 16 }, proficiencies: TRAINED, equipment: SWORD, ...extra });
const gwm = make({ class: "fighter", feats: ["Great Weapon Master"] });
const plain = make({ class: "fighter" });
const fiend = make({
  class: "warlock",
  spellcasting: { ability: "cha", slots: { 3: { max: 4, used: 0 } }, prepared: ["Fireball"], known: ["Fireball"], cantrips: ["Eldritch Blast"] },
});
world.patch(fiend.id, { features: [...world.sheet(fiend.id).features, { name: "Dark One's Blessing", source: "class", classId: "warlock" }] });
const monk = make({ class: "monk", subclass: "Way of the Long Death" });
const heroes = [gwm, plain, fiend, monk];
const BLESSING = abilityMod(16) + 5;
const TOUCH = abilityMod(14) + 5;

const at = (enemy) => kit.enemy(enemy.id);
const temp = (hero) => world.sheet(hero.id).tempHp;
const lines = (out) => [...(out.result.conditionEffects ?? []), ...(out.result.subclassFeatures ?? [])];

// Two goblins, the first with `hp` left, the hero's turn, both within 5 feet.
async function stage(hero, { hp = 1, stats } = {}) {
  await kit.endFight();
  for (const entry of heroes) {
    world.patch(entry.id, { currentHp: 60, tempHp: 0, conditions: [], conditionMeta: {} });
  }
  await kit.fight(2, { heroFaces: Object.fromEntries(heroes.map((entry) => [entry.id, entry.id === hero.id ? 19 : 2])) });
  const [enemy, other] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 60, currentHp: hp, ac: 12, ...(stats ? { stats } : {}) });
  kit.setEnemy(other.id, { maxHp: 400, currentHp: 400, ac: 12 });
  heroes.forEach((entry, index) => kit.place(entry.id, entry.id === hero.id ? 5 : 1, entry.id === hero.id ? 5 : 1 + index));
  kit.place(enemy.id, 5, 6);
  kit.place(other.id, 6, 5);
  return [enemy, other];
}
const TROLL = { regeneration: { amount: 10, stoppedBy: ["acid", "fire"], diesOnlyAtTurnStart: true } };

async function bonusAttack(hero, target) {
  return kit.swing(hero.id, target.id, [10, 3, 3], { weapon: "Greatsword", bonusAttack: "feature" });
}

await test("Great Weapon Master: a noncritical knockout opens the bonus attack, and it lands on another creature", async () => {
  const [enemy, other] = await stage(gwm);
  const out = await kit.swing(gwm.id, enemy.id, [15, 3, 3], { weapon: "Greatsword", nonlethal: true });
  assert.equal(out.result.knockedOut, true, JSON.stringify(out));
  assert.ok(!out.result.crit && !out.result.dead);
  assert.ok(lines(out).some((line) => /Great Weapon Master: the knockout opens/.test(line)), JSON.stringify(lines(out)));
  const bonus = await bonusAttack(gwm, other);
  assert.equal(bonus.ok, true, bonus.error);
  assert.equal(world.encounter().turnBudget.bonusUsed, true);
  const again = await bonusAttack(gwm, other);
  assert.equal(again.ok, false, "the bonus action is spent");
});

await test("Great Weapon Master: a troll down at 0, not dead, opens it too", async () => {
  const [enemy, other] = await stage(gwm, { stats: TROLL });
  const out = await kit.swing(gwm.id, enemy.id, [15, 3, 3], { weapon: "Greatsword" });
  assert.equal(out.result.down, true, JSON.stringify(out));
  assert.equal(at(enemy).status, "alive");
  const bonus = await bonusAttack(gwm, other);
  assert.equal(bonus.ok, true, bonus.error);
});

await test("Great Weapon Master: a nonlethal hit that leaves the creature standing opens nothing, nor a knockout without the feat", async () => {
  const [enemy, other] = await stage(gwm, { hp: 50 });
  const out = await kit.swing(gwm.id, enemy.id, [15, 3, 3], { weapon: "Greatsword", nonlethal: true });
  assert.ok(at(enemy).currentHp > 0 && !out.result.knockedOut);
  assert.equal((await bonusAttack(gwm, other)).ok, false);
  const [foe, second] = await stage(plain);
  await kit.swing(plain.id, foe.id, [15, 3, 3], { weapon: "Greatsword", nonlethal: true });
  assert.equal((await bonusAttack(plain, second)).ok, false);
});

await test("Great Weapon Master: knocking out the last foe ends the fight, and nothing is opened", async () => {
  const [enemy, other] = await stage(gwm);
  encounters.patchEnemyHp(other.id, 0, "dead");
  const out = await kit.swing(gwm.id, enemy.id, [15, 3, 3], { weapon: "Greatsword", nonlethal: true });
  assert.equal(out.result.encounterOver, true, JSON.stringify(out.result));
  assert.match(out.result.turnsOver, /nobody has a turn/, "the narrator is told that turns ended with the fight (issue 1689)");
  assert.ok(!lines(out).some((line) => /Great Weapon Master/.test(line)));
});

await test("Great Weapon Master: a knockout on real dice opens it as the server's dice do", async () => {
  const [enemy, other] = await stage(gwm);
  const userId = world.sheet(gwm.id).userId;
  setMemberRealDice(world.campaignId, userId, true);
  try {
    await world.invoke("pc_attack", { characterId: gwm.id, enemyId: enemy.id, weapon: "Greatsword", nonlethal: true });
    world.signIn({ id: userId });
    for (const faces of [[15], [3, 3]]) {
      const [pending] = listOpenPendingRolls(world.campaignId);
      assert.ok(pending, "a roll is asked of the player");
      const sent = await call(submitRoute, "POST", { dice: faces }, { campaignId: world.campaignId, pendingRollId: pending.id });
      assert.equal(sent.status, 200, JSON.stringify(sent.json));
    }
  } finally {
    setMemberRealDice(world.campaignId, userId, false);
  }
  assert.equal(at(enemy).currentHp, 0);
  assert.equal(at(enemy).status, "alive");
  const bonus = await bonusAttack(gwm, other);
  assert.equal(bonus.ok, true, bonus.error);
});

await test("Dark One's Blessing answers a knockout, once: finishing the creature off is no second reduction", async () => {
  const [enemy] = await stage(fiend);
  const out = await kit.swing(fiend.id, enemy.id, [15, 3, 3], { weapon: "Greatsword", nonlethal: true });
  assert.equal(out.result.knockedOut, true, JSON.stringify(out));
  assert.equal(temp(fiend), BLESSING);
  world.patch(fiend.id, { tempHp: 0 });
  const encounter = world.encounter();
  encounters.saveEncounter({ ...encounter, turnBudget: null });
  await kit.swing(fiend.id, enemy.id, [15, 15, 3, 3, 3, 3], { weapon: "Greatsword" });
  assert.equal(at(enemy).status, "dead");
  assert.equal(temp(fiend), 0);
});

await test("Dark One's Blessing answers an area spell's kill and an opportunity attack's", async () => {
  const [enemy] = await stage(fiend);
  world.dice(3, ...Array(8).fill(3), 3, 3);
  const area = await world.invoke("aoe_damage", { casterCharacterId: fiend.id, spell: "Fireball", slotLevel: 3, enemyIds: [enemy.id], reason: "test" });
  world.clearDice();
  assert.equal(area.ok, true, area.error);
  assert.equal(at(enemy).status, "dead", JSON.stringify(area.result).slice(0, 400));
  assert.equal(temp(fiend), BLESSING);
  assert.match(JSON.stringify(area.result), /Dark One's Blessing/, "the GM is told");

  const [walker] = await stage(fiend);
  const { resolveAttackWeapon } = await import("../src/lib/dm/attack-logic.ts");
  world.dice(15, 3, 3);
  const swing = pcOpportunitySwing({
    campaign: world.campaign(), encounter: world.encounter(), sheet: world.sheet(fiend.id), enemy: at(walker),
    resolved: resolveAttackWeapon(world.sheet(fiend.id).equipment, world.sheet(fiend.id).proficiencies.weapons, "Greatsword"), natural: null, adjacent: true, targetConditions: [], moverAt: { x: 5, y: 6 },
  });
  world.clearDice();
  assert.equal(swing.dropped, true, swing.note);
  assert.equal(temp(fiend), BLESSING);
  assert.match(swing.note, /Dark One's Blessing/);
});

await test("A character named by name in the call is paid as one named by id", async () => {
  const [enemy] = await stage(fiend);
  const out = await kit.swing(world.sheet(fiend.id).name, enemy.id, [15, 3, 3], { weapon: "Greatsword" });
  assert.equal(at(enemy).status, "dead", JSON.stringify(out));
  assert.equal(temp(fiend), BLESSING);
  const [burnt] = await stage(fiend);
  world.dice(3, ...Array(8).fill(3), 3, 3);
  await world.invoke("aoe_damage", { casterCharacterId: world.sheet(fiend.id).name, spell: "Fireball", slotLevel: 3, enemyIds: [burnt.id], reason: "test" });
  world.clearDice();
  assert.equal(at(burnt).status, "dead");
  assert.equal(temp(fiend), BLESSING);
});

await test("Touch of Death answers a knockout within 5 feet, and not a creature dropped farther off", async () => {
  const [enemy] = await stage(monk);
  const out = await kit.swing(monk.id, enemy.id, [15, 3], { weapon: "unarmed strike", nonlethal: true });
  assert.equal(out.result.knockedOut, true, JSON.stringify(out));
  assert.equal(temp(monk), TOUCH);
  const [far] = await stage(monk);
  world.patch(monk.id, { equipment: [...SWORD, { name: "Shortbow", qty: 1, equipped: true }, { name: "Arrow", qty: 20 }] });
  kit.place(far.id, 5, 9);
  kit.place(world.enemies()[1].id, 11, 11);
  await kit.swing(monk.id, far.id, [15, 3], { weapon: "Shortbow" });
  assert.equal(at(far).status, "dead");
  assert.equal(temp(monk), 0);
});

await test("Hexblade's Curse waits for the death: a knockout keeps it, the killing blow pays it", async () => {
  const [enemy] = await stage(fiend);
  world.patch(fiend.id, { currentHp: 20, conditions: ["hexblade's curse"], conditionMeta: { "hexblade's curse": { quarry: enemy.id } } });
  await kit.swing(fiend.id, enemy.id, [15, 3, 3], { weapon: "Greatsword", nonlethal: true });
  assert.equal(world.sheet(fiend.id).currentHp, 20);
  assert.ok(world.sheet(fiend.id).conditions.includes("hexblade's curse"));
  // Whoever kills it, and however: the GM's own damage here.
  await world.invoke("apply_damage", { enemyId: enemy.id, amount: 5, reason: "test" });
  assert.equal(at(enemy).status, "dead");
  assert.equal(world.sheet(fiend.id).currentHp, 20 + 5 + abilityMod(16));
  assert.ok(!world.sheet(fiend.id).conditions.includes("hexblade's curse"));
});

world.close();
finish();
