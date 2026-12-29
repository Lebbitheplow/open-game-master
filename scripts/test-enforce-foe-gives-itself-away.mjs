// Two rules a foe was let off (arc run 2026-12-28 follow-up). A hidden or
// invisible one is given away by its own attack or spell, as a hero is
// (src/lib/dm/enemy-given-away.ts; SRD 5.1, Hiding, Unseen Attackers and
// Targets, Invisibility). And its spell of several attack rolls makes them all
// in the one call, the rest going on to the next hero when one falls
// (src/lib/dm/enemy-attack.ts).
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit } from "./lib/enforce-combat.mjs";
import { monsterKit, ROWS } from "./lib/enforce-monsters.mjs";

const { test, finish } = suite("test-enforce-foe-gives-itself-away");
const { listTokens, getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
const moveRoute = await import("../src/app/api/campaigns/[campaignId]/battle-map/move/route.ts");
const { getEnemy, patchEnemyConditions, saveEncounter } = await import("../src/lib/db/encounters.ts");

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const mk = await monsterKit(world, kit);
const ode = world.addHero({ name: "Ode", maxHp: 200, ac: 5 });
const isk = world.addHero({ name: "Isk", maxHp: 200, ac: 5 });

const CASTER = {
  ...ROWS.mage,
  name: "Veiled Adept",
  actions: [{ name: "Dagger", desc: "Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.", attack_bonus: 5, damage_dice: "1d4", damage_bonus: 2 }],
  special_abilities: [
    { name: "Spellcasting", desc: "The adept is a 9th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 14, +6 to hit with spell attacks). The adept has the following warlock spells prepared:\n\n* Cantrips (at will): eldritch blast, sacred flame\n* 2nd level (3 slots): scorching ray, hold person\n* 3rd level (1 slot): fireball" },
  ],
};

async function stage(row = CASTER, conditions = [], meta = {}, y = 6) {
  await kit.endFight();
  await kit.fight(1, { heroFaces: { [ode.id]: 19, [isk.id]: 15 }, enemyFace: 1 });
  const [foe] = world.enemies();
  mk.stage(foe.id, row, { currentHp: 200 });
  [ode, isk].forEach((hero, at) => {
    world.patch(hero.id, { currentHp: 200, conditions: [], conditionMeta: {} });
    kit.place(hero.id, 4 + at * 2, 5);
  });
  kit.place(foe.id, 5, y);
  const fight = world.encounter();
  fight.turnIndex = fight.order.findIndex((entry) => entry.enemyId === foe.id);
  saveEncounter(fight);
  patchEnemyConditions(foe.id, conditions, meta);
  return foe;
}
const conditionsNow = (foe) => getEnemy(foe.id).conditions;
const offBoard = (foe) => listTokens(getBattleMapForEncounter(world.encounter().id).id).find((token) => token.refId === foe.id).hidden;
const act = (name, args) => world.invoke(name, args);

await test("A foe that swings from hiding or under Invisibility is seen, and only its first swing had the advantage", async () => {
  const twice = { ...CASTER, actions: [{ name: "Multiattack", desc: "The adept makes two dagger attacks." }, ...CASTER.actions] };
  const foe = await stage(twice, ["hidden", "invisible"]);
  assert.equal(offBoard(foe), true);
  const { out, rolled } = await mk.forced([10, 10, 2, 10, 2, 2, 2], () => act("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id }));
  assert.ok(out.ok && !out.result.error, JSON.stringify(out));
  assert.match(out.result.gaveAway ?? "", /attacked from hiding and while invisible: no longer hidden or invisible, and on the players' board now/);
  assert.equal(out.result.swings.length, 2);
  assert.equal(rolled.filter((die) => die.sides === 20).length, 3, "two dice for the first swing, one for the second");
  assert.deepEqual(conditionsNow(foe), []);
  assert.equal(offBoard(foe), false);
});

await test("A spoken spell gives a hidden foe away and ends its Invisibility, and the GM is told", async () => {
  const foe = await stage(CASTER, ["hidden", "invisible"]);
  const out = await act("cast_at_player", { casterEnemyId: foe.id, characterId: ode.id, spell: "Hold Person" });
  assert.ok(out.ok && !out.result.error, JSON.stringify(out));
  assert.match(JSON.stringify(out.result.corrected ?? ""), /used Hold Person from hiding and while invisible: no longer hidden or invisible/);
  assert.deepEqual(conditionsNow(foe), []);
  assert.equal(offBoard(foe), false);
});

await test("So does an area spell", async () => {
  const foe = await stage(CASTER, ["hidden"]);
  const out = await act("aoe_damage", { casterEnemyId: foe.id, spell: "Fireball", characterIds: [ode.id, isk.id] });
  assert.ok(out.ok && !out.result.error, JSON.stringify(out));
  assert.match(JSON.stringify(out.result.corrected ?? ""), /used Fireball from hiding: no longer hidden/);
  assert.deepEqual(conditionsNow(foe), []);
});

await test("A breath is heard from hiding, and Invisibility, which only an attack or a spell ends, holds", async () => {
  const foe = await stage(ROWS.adultRedDragon, ["hidden", "invisible"]);
  const out = await act("aoe_damage", { casterEnemyId: foe.id, enemyAbility: "Fire Breath", characterIds: [ode.id] });
  assert.ok(out.ok && !out.result.error, JSON.stringify(out));
  assert.deepEqual(conditionsNow(foe), ["invisible"]);
});

await test("Greater Invisibility holds through its attacks, and so does a creature invisible by nature", async () => {
  const greater = await stage(CASTER, ["invisible"], { invisible: { spell: "Greater Invisibility" } });
  const swung = await act("enemy_attack", { enemyId: greater.id, targetCharacterId: ode.id });
  assert.ok(swung.ok && !swung.result.error, JSON.stringify(swung));
  assert.equal(swung.result.gaveAway, undefined);
  assert.deepEqual(conditionsNow(greater), ["invisible"]);
  const stalker = { ...CASTER, special_abilities: [{ name: "Invisibility", desc: "The stalker is invisible." }] };
  const foe = await stage(stalker, ["invisible"]);
  await act("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id });
  assert.deepEqual(conditionsNow(foe), ["invisible"]);
  // An imp's own ends as the spell does: "until it attacks".
  const imp = { ...CASTER, actions: [...CASTER.actions, { name: "Invisibility", desc: "The imp magically turns invisible until it attacks or until its concentration ends (as if concentrating on a spell)." }] };
  const seen = await stage(imp, ["invisible"]);
  await act("enemy_attack", { enemyId: seen.id, targetCharacterId: ode.id, attack: "Dagger" });
  assert.deepEqual(conditionsNow(seen), []);
});

await test("Its opportunity attack from hiding gives it away too", async () => {
  const foe = await stage(CASTER, ["hidden"]);
  kit.giveTurn(ode.id);
  world.signIn({ id: world.sheet(ode.id).userId });
  const body = JSON.stringify({ x: 1, y: 2 });
  const walked = await moveRoute.POST(new Request(`http://ogm.test/api/campaigns/${world.campaignId}/battle-map/move`, { method: "POST", body }), { params: Promise.resolve({ campaignId: world.campaignId }) });
  assert.equal(walked.status, 200, await walked.clone().text());
  assert.ok(kit.lastRolls(4).some((roll) => roll.kind === "attack" && roll.attacker?.id === foe.id), "it swung as Ode pulled away");
  assert.deepEqual(conditionsNow(foe), []);
});

await test("An attack that is refused gives nothing away", async () => {
  const foe = await stage(CASTER, ["hidden"]);
  const out = await act("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id, attack: "Longbow" });
  assert.ok(out.error || out.result?.error, JSON.stringify(out));
  assert.deepEqual(conditionsNow(foe), ["hidden"]);
});

await test("A foe's Eldritch Blast throws every beam its level gives, in one call and for one action", async () => {
  const foe = await stage(CASTER, [], {}, 9);
  const out = await act("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id, spell: "Eldritch Blast" });
  assert.ok(out.ok && !out.result.error, JSON.stringify(out));
  assert.equal(out.result.swings.length, 2, "two beams from 5th level");
  assert.equal(out.result.restAt, undefined);
  const again = await act("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id, spell: "Eldritch Blast" });
  assert.ok(again.error || again.result?.error, "its action is spent");
});

await test("Its Scorching Ray throws three, each its own roll and dice, for one slot", async () => {
  const foe = await stage(CASTER, [], {}, 9);
  const { out } = await mk.forced([15, 3, 3, 1, 15, 4, 4], () => act("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id, spell: "Scorching Ray" }));
  assert.ok(out.ok && !out.result.error, JSON.stringify(out));
  assert.equal(out.result.swings.length, 3);
  assert.deepEqual(out.result.swings.map((swing) => swing.hit), [true, false, true]);
  assert.equal(out.result.totalDamage, 14);
  assert.equal(world.sheet(ode.id).currentHp, 186);
  assert.deepEqual(world.encounter().legendary.abilities[foe.id].slots, { 2: 1 }, "one slot for the three");
});

await test("A ray whose target fell goes on to the next hero, and one with nobody left is said", async () => {
  const foe = await stage(CASTER, [], {}, 9);
  world.patch(ode.id, { currentHp: 3 });
  const { out } = await mk.forced([15, 3, 3, 15, 4, 4, 15, 5, 5], () => act("enemy_attack", { enemyId: foe.id, targetCharacterId: ode.id, spell: "Scorching Ray" }));
  assert.ok(out.ok && !out.result.error, JSON.stringify(out));
  assert.equal(out.result.dropped, true);
  assert.equal(out.result.swings.length, 1);
  assert.equal(out.result.restAt.length, 1);
  assert.equal(out.result.restAt[0].target, "Isk");
  assert.equal(out.result.restAt[0].swings.length, 2);
  assert.equal(world.sheet(isk.id).currentHp, 182);
  const last = await stage(CASTER, [], {}, 9);
  world.patch(ode.id, { currentHp: 3 });
  world.patch(isk.id, { currentHp: 0 });
  const alone = await mk.forced([15, 3, 3], () => act("enemy_attack", { enemyId: last.id, targetCharacterId: ode.id, spell: "Scorching Ray" }));
  assert.match(alone.result.raysUnspent ?? "", /^2 more of Scorching Ray's 3 attacks had nobody left to strike/, JSON.stringify(alone.result));
});

finish();
