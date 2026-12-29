// The fight loop around the monsters (SRD 5.1, Combat): initiative rolled as
// the fight opens, surprise decided by Stealth against passive Perception,
// the enemies' turns taken when a character's turn ends, a companion walking
// on its own turn, a prone creature standing, a frightened one keeping away,
// a mounted rider moving at the mount's speed. And the doors the AI must not
// use to skip the rules: damage with no source, a teleport with no spell.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { d20Count, monsterKit } from "./lib/enforce-monsters.mjs";

const { test, finish } = suite("test-enforce-enemy-turns");
const world = await openWorld();
const kit = await combatKit(world);
const mk = await monsterKit(world, kit);
const rolls = await import("../src/lib/db/rolls.ts");
const { getDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { advanceAfterTurn } = await import("../src/lib/dm/encounter-tools.ts");

const scout = world.addHero({
  name: "Scout", class: "fighter", level: 1, abilities: { wis: 14 }, proficiencies: TRAINED,
  maxHp: 60, ac: 10, acOverride: true, speed: 30,
});
const watcher = world.addHero({
  name: "Watcher", class: "fighter", level: 13, abilities: { wis: 20 },
  proficiencies: { ...TRAINED, skills: ["perception"] },
  maxHp: 60, ac: 10, acOverride: true, speed: 30,
  spellcasting: { ability: "int", slots: { 2: { max: 2, used: 0 } }, prepared: ["Misty Step"], known: [], cantrips: [] },
});
const heroes = [scout, watcher];

// Scout 19, the enemy 10, Watcher 3: the enemy's turn sits between theirs.
async function stage(count = 1, faces = { [scout.id]: 19, [watcher.id]: 3 }, enemyFace = 10) {
  await kit.endFight();
  for (const hero of heroes) {
    world.patch(hero.id, { currentHp: 60, conditions: [], conditionMeta: {} });
  }
  await kit.fight(count, { heroFaces: faces, enemyFace });
  kit.place(scout.id, 5, 5);
  kit.place(watcher.id, 5, 12);
  const enemies = world.enemies();
  enemies.forEach((enemy, index) => kit.place(enemy.id, 5 + index * 2, 6));
  return enemies;
}

const attacksBy = (enemy) =>
  rolls.listRecentRolls(world.campaignId, 100).filter((roll) => roll.kind === "attack" && roll.attacker?.id === enemy.id).length;

async function walk(hero, x, y) {
  const route = await world.route("campaigns/[campaignId]/battle-map/move");
  world.signIn({ id: hero.userId });
  return route.POST(
    new Request("http://odm.test/move", { method: "POST", body: JSON.stringify({ x, y }) }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
}

// ---- the enemies' turns after end_turn (N:S6, N:C7) ----

await test("When the model ends a character's turn, the enemies whose turns come next are handed to it to act now, and the auto-act backstop does not act them a second time.", async () => {
  const [enemy] = await stage();
  const turn = mk.aiTurn();
  world.say("player", "That's my turn.", scout);
  const ended = await mk.ai(turn, "end_turn", { characterId: scout.id });
  assert.equal(ended.ok, true, ended.error);
  assert.ok(JSON.stringify(ended.result.enemiesToAct ?? []).includes(enemy.id), "end_turn named no enemy to act");
  const hit = await mk.forced([15, 3], () => mk.ai(turn, "enemy_attack", { enemyId: enemy.id, targetCharacterId: scout.id }));
  assert.equal(hit.ok, true, hit.error);
  const before = attacksBy(enemy);
  advanceAfterTurn(world.campaign(), getDmTurn(turn.id));
  assert.equal(attacksBy(enemy), before, "the enemy the model acted was auto-acted again");
  assert.equal(kit.current().characterId, watcher.id);
});

// ---- an enemy acts on its own turn (N:C4) ----

await test("The AI's enemy acts on its own turn: before the pointer reaches it, its attack and its spells are refused; once end_turn hands it over, it acts.", async () => {
  const [enemy] = await stage();
  const turn = mk.aiTurn();
  const attacksBefore = attacksBy(enemy);
  const early = await mk.ai(turn, "enemy_attack", { enemyId: enemy.id, targetCharacterId: scout.id });
  assert.equal(early.ok, false, "an enemy attacked during Scout's turn, before its own");
  const spell = await mk.ai(turn, "cast_at_player", { characterId: scout.id, casterEnemyId: enemy.id, saveAbility: "dex", dc: 12, damage: "1d6" });
  assert.equal(spell.ok, false, "an enemy cast during Scout's turn, before its own");
  assert.equal(attacksBy(enemy), attacksBefore);
  world.say("player", "That's my turn.", scout);
  const ended = await mk.ai(turn, "end_turn", { characterId: scout.id });
  assert.equal(ended.ok, true, ended.error);
  const now = await mk.forced([15, 3], () => mk.ai(turn, "enemy_attack", { enemyId: enemy.id, targetCharacterId: scout.id }));
  assert.equal(now.ok, true, now.error);
  // The DM's own hand at the console is not held to the order.
  await stage();
  const [again] = world.enemies();
  kit.freshRound();
  const console = await mk.forced([15, 3], () => world.invoke("enemy_attack", { enemyId: again.id, targetCharacterId: scout.id }));
  assert.equal(console.ok, true, console.error);
});

await test("The backstop's enemy picks a character it can see over a hidden one", async () => {
  // The one ranking every turn the server plays asks (src/lib/dm/intent.ts).
  const { rankAims } = await import("../src/lib/dm/intent.ts");
  const goblin = { stats: { speed: "30 ft.", attacks: [] }, conditions: [] };
  const [picked] = rankAims(goblin, { x: 0, y: 0 }, [
    { id: "near-hidden", ac: 10, at: { x: 1, y: 0 }, unseen: true },
    { id: "far-seen", ac: 18, at: { x: 4, y: 0 } },
  ]);
  assert.equal(picked.id, "far-seen");
  const [onlyHidden] = rankAims(goblin, { x: 0, y: 0 }, [{ id: "near-hidden", ac: 10, at: { x: 1, y: 0 }, unseen: true }]);
  assert.equal(onlyHidden.id, "near-hidden");
});

// ---- "Play the rest for me" at a person's table ----

// A goblin's two attacks (SRD 5.1): its Scimitar in melee, its Shortbow at
// 80/320 ft. Its usual turn leads with the Scimitar.
const ARCHER = [
  { name: "Scimitar", toHit: 4, damage: "1d6+2", type: "slashing", mode: "melee", reach: 5 },
  { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } },
];

// The lead ends Scout's turn, the pointer walks past the enemy, and "Play
// the rest for me" hands the enemy's turn to the server.
async function playTheRest(enemy, at, stats = { attacks: ARCHER }) {
  kit.setEnemy(enemy.id, { stats });
  kit.place(scout.id, 2, 2);
  kit.place(watcher.id, 2, 0);
  kit.place(enemy.id, ...at);
  const { onPersonsTurn } = await import("../src/lib/dm/invoke.ts");
  const { endOwnTurn, handOnEnemyTurns } = await import("../src/lib/dm/encounter-tools.ts");
  assert.equal(endOwnTurn(world.campaignId, world.owner.id), true, "Scout's turn ended");
  assert.ok((world.encounter().legendary.due ?? []).includes(enemy.id), "the enemy's turn is due");
  const campaign = world.campaign();
  world.dice(15, 3);
  const refused = onPersonsTurn(campaign, (turn) => handOnEnemyTurns(campaign, turn, true));
  world.clearDice();
  assert.equal(refused, null, refused);
}
const enemyRolls = (enemy) => rolls.listRecentRolls(world.campaignId, 100).filter((roll) => roll.kind === "attack" && roll.attacker?.id === enemy.id);

await test("Played for the lead, an enemy that cannot reach anyone in melee this turn shoots its bow from where it stands, and the table reads it.", async () => {
  const [enemy] = await stage();
  const before = enemyRolls(enemy).length;
  // 45 ft from Scout, with 30 ft of speed: the Scimitar cannot get there.
  await playTheRest(enemy, [11, 2]);
  const made = enemyRolls(enemy).slice(0, enemyRolls(enemy).length - before);
  assert.equal(made.length, 1, "the enemy made no attack");
  assert.match(made[0].detail, /Shortbow/);
  assert.deepEqual([kit.token(enemy.id).x, kit.token(enemy.id).y], [11, 2], "it walked up for nothing");
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const lines = getDatabase().prepare(`SELECT content FROM campaign_messages WHERE campaign_id = ? ORDER BY seq DESC LIMIT 5`).all(world.campaignId);
  assert.ok(lines.some((line) => line.content.includes(`${enemy.displayName} attacks Scout with Shortbow`)), "the chronicle has no line for the shot");
});

await test("Played for the lead, an enemy that can walk into melee still does, with its usual weapon.", async () => {
  const [enemy] = await stage();
  const before = enemyRolls(enemy).length;
  // 20 ft away: four squares, one of them its reach.
  await playTheRest(enemy, [6, 2]);
  const made = enemyRolls(enemy).slice(0, enemyRolls(enemy).length - before);
  assert.equal(made.length, 1, "the enemy made no attack");
  assert.match(made[0].detail, /Scimitar/);
  assert.deepEqual([kit.token(enemy.id).x, kit.token(enemy.id).y], [3, 2], "it walked in");
});

await test("Played for the lead, a prone enemy that could walk into melee standing but not after standing up shoots its bow instead.", async () => {
  const [enemy] = await stage();
  await world.invoke("set_enemy_condition", { enemyId: enemy.id, condition: "prone" });
  const before = enemyRolls(enemy).length;
  // 30 ft away: its 30 ft would carry it beside Scout, but standing costs 15.
  await playTheRest(enemy, [8, 2]);
  const made = enemyRolls(enemy).slice(0, enemyRolls(enemy).length - before);
  assert.equal(made.length, 1, "the enemy stood, walked short and made no attack");
  assert.match(made[0].detail, /Shortbow/);
  assert.ok(!kit.enemy(enemy.id).conditions.includes("prone"), "it stood to shoot");
  assert.deepEqual([kit.token(enemy.id).x, kit.token(enemy.id).y], [8, 2]);
});

// The GM's own call for the same enemy. "The guard holds still", said the story
// of one refused for being out of reach, and then the server shot from the
// crossbow the refusal never mentioned.
async function gmAttacks(at, args, attacks = ARCHER) {
  const [enemy] = await stage();
  kit.setEnemy(enemy.id, { stats: { attacks } });
  kit.place(scout.id, 2, 2);
  kit.place(watcher.id, 2, 0);
  kit.place(enemy.id, ...at);
  world.dice(15, 3, 15, 3);
  const out = await world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: scout.id, ...args });
  world.clearDice();
  return { enemy, out };
}

await test("The GM's attack with no weapon named shoots when no walk reaches the target in melee.", async () => {
  const { enemy, out } = await gmAttacks([11, 2], {});
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.attack, "Shortbow");
  assert.deepEqual([kit.token(enemy.id).x, kit.token(enemy.id).y], [11, 2], "it walked up for nothing");
});

await test("The GM's attack with no weapon named still walks in when it can get there.", async () => {
  const { out } = await gmAttacks([6, 2], {});
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.attack, "Scimitar");
});

await test("A melee attack named out of reach is refused with the ranged one that does reach, and that call works.", async () => {
  const { enemy, out } = await gmAttacks([13, 2], { attack: "Scimitar" });
  assert.equal(out.ok, false);
  assert.match(out.error, /cannot reach them this turn/);
  assert.match(out.error, /Shortbow reaches them from there: call enemy_attack again with attack "Shortbow"/);
  world.dice(15, 15, 3);
  const shot = await world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: scout.id, attack: "Shortbow" });
  world.clearDice();
  assert.equal(shot.ok, true, shot.error);
});

await test("With nothing that reaches, the refusal names no weapon.", async () => {
  const { out } = await gmAttacks([13, 2], { attack: "Scimitar" }, [ARCHER[0]]);
  assert.equal(out.ok, false);
  assert.match(out.error, /Use a ranged option, a different target, or another action\.$/);
});

// A thug (SRD 5.1): "The thug makes two melee attacks", with its Mace; its
// Heavy Crossbow, at 100/400 ft., is no part of them and has the Loading
// property.
const THUG = {
  attacks: [
    { name: "Mace", toHit: 4, damage: "1d6+2", type: "bludgeoning", mode: "melee", reach: 5 },
    { name: "Heavy Crossbow", toHit: 2, damage: "1d10", type: "piercing", mode: "ranged", range: { normal: 100, long: 400 } },
  ],
  attacksPerTurn: 2,
  traits: ["Multiattack: The thug makes two melee attacks."],
};

await test("Played for the lead, a thug that cannot reach anyone in melee fires its Heavy Crossbow once, not twice for its two melee attacks.", async () => {
  const [enemy] = await stage();
  const before = enemyRolls(enemy).length;
  await playTheRest(enemy, [11, 2], THUG);
  const made = enemyRolls(enemy).slice(0, enemyRolls(enemy).length - before);
  assert.equal(made.length, 1, `the thug made ${made.length} attacks`);
  assert.match(made[0].detail, /Heavy Crossbow/);
});

// A cult fanatic's "two melee attacks" count no thrown dagger, and a
// gladiator's "three melee attacks or two ranged attacks" throw two spears
// (SRD 5.1). A dagger or a spear is melee or thrown by where its target
// stands, so the plan held both swings, and the fanatic threw two.
const thrower = (name, multiattack, count, weapon) => ({
  attacks: [{ name: weapon, toHit: 4, damage: "1d4+2", type: "piercing", mode: "both", reach: 5, range: { normal: 20, long: 60 } }],
  attacksPerTurn: count,
  traits: [`Multiattack: The ${name} makes ${multiattack}.`],
});

await test("Played for the lead, a cult fanatic out of melee reach throws one dagger, not two for its two melee attacks; a gladiator throws two spears, not three.", async () => {
  for (const [stats, weapon, expected] of [
    [thrower("fanatic", "two melee attacks", 2, "Dagger"), "Dagger", 1],
    [thrower("gladiator", "three melee attacks or two ranged attacks", 3, "Spear"), "Spear", 2],
  ]) {
    const [enemy] = await stage();
    const before = enemyRolls(enemy).length;
    await playTheRest(enemy, [11, 2], stats);
    const made = enemyRolls(enemy).slice(0, enemyRolls(enemy).length - before);
    assert.equal(made.length, expected, `the ${weapon} was thrown ${made.length} times`);
    assert.ok(made.every((roll) => roll.detail.includes(weapon)));
  }
});

// A bandit captain (SRD 5.1): "three melee attacks: two with its scimitar
// and one with its dagger. Or the captain makes two ranged attacks with its
// daggers." Both routines were read, but a dagger asked for took the first
// that holds it, so out of reach the captain walked up and threw one dagger
// after two scimitar swings that could not land.
const CAPTAIN = {
  attacks: [
    { name: "Scimitar", toHit: 5, damage: "1d6+3", type: "slashing", mode: "melee", reach: 5 },
    { name: "Dagger", toHit: 5, damage: "1d4+3", type: "piercing", mode: "both", reach: 5, range: { normal: 20, long: 60 } },
  ],
  attacksPerTurn: 3,
  routines: [[{ attack: "Scimitar", count: 2 }, { attack: "Dagger", count: 1 }], [{ attack: "Dagger", count: 2 }]],
  traits: ["Multiattack: The captain makes three melee attacks: two with its scimitar and one with its dagger. Or the captain makes two ranged attacks with its daggers."],
};

await test("Played for the lead, a bandit captain out of melee reach throws its two daggers; one that can walk in swings its scimitar twice and its dagger once.", async () => {
  for (const [at, expected] of [[[11, 2], ["Dagger", "Dagger"]], [[6, 2], ["Scimitar", "Scimitar", "Dagger"]]]) {
    const [enemy] = await stage();
    const before = enemyRolls(enemy).length;
    await playTheRest(enemy, at, CAPTAIN);
    const made = enemyRolls(enemy).slice(0, enemyRolls(enemy).length - before);
    assert.deepEqual(made.map((roll) => /Scimitar|Dagger/.exec(roll.detail)?.[0]).sort(), [...expected].sort(), `from ${at}: ${made.map((roll) => roll.detail).join(" | ")}`);
  }
});

await test("Played for the lead, a thug that can walk into melee still swings its Mace twice.", async () => {
  const [enemy] = await stage();
  const before = enemyRolls(enemy).length;
  await playTheRest(enemy, [6, 2], THUG);
  const made = enemyRolls(enemy).slice(0, enemyRolls(enemy).length - before);
  assert.equal(made.length, 2, `the thug made ${made.length} attacks`);
  assert.ok(made.every((roll) => /Mace/.test(roll.detail)));
});

// ---- initiative at the start (N:S15, N:T12) ----

await test("When the AI opens a fight, the server rolls initiative for every character whose dice it rolls, so the fight starts in the same call.", async () => {
  await kit.endFight();
  const turn = mk.aiTurn();
  const started = await mk.ai(turn, "start_encounter", { enemies: [{ monster: "goblin", count: 1 }] });
  assert.equal(started.ok, true, started.error);
  const encounter = world.encounter();
  assert.equal(encounter.orderReady, true, "the order waits on request_roll calls");
  assert.equal(encounter.order.filter((entry) => entry.kind === "pc").length, heroes.length);
});

// ---- surprise (C:G23, N:T7) ----

await test("An ambush is decided per creature: the hiders' Stealth against each opponent's passive Perception; only those who notice no threat are surprised.", async () => {
  await kit.endFight();
  // The goblin's initiative, then its Stealth: 13 plus its modifier lands
  // between the Scout's passive 12 and the Watcher's 20.
  const out = await mk.forced([10, 13], () =>
    world.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 1 }], ambush: "enemies" }),
  );
  assert.equal(out.ok, true, out.error);
  const surprised = world.encounter().surprisedIds;
  assert.ok(surprised.includes(scout.id), "the Scout (passive 12) was not surprised");
  assert.ok(!surprised.includes(watcher.id), "the Watcher (passive 20) was surprised");
});

// ---- prone enemies stand (C:G7) ----

await test("A prone creature stands up on its turn by spending half its speed, then attacks normally; without that much movement left it stays prone.", async () => {
  const [enemy] = await stage();
  await world.invoke("set_enemy_condition", { enemyId: enemy.id, condition: "prone" });
  kit.freshRound();
  const up = await mk.forced([15, 15, 3], () => world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: scout.id }));
  assert.equal(up.ok, true, up.error);
  assert.equal(d20Count(up.rolled), 1, "a creature that could stand attacked from the ground");
  assert.ok(!kit.enemy(enemy.id).conditions.includes("prone"));
  assert.equal(kit.token(enemy.id).movedThisRound, 3);
  await world.invoke("set_enemy_condition", { enemyId: enemy.id, condition: "prone" });
  kit.freshRound();
  kit.place(enemy.id, 5, 6, 5);
  const down = await mk.forced([15, 15, 3], () => world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: scout.id }));
  assert.equal(down.ok, true, down.error);
  assert.ok(kit.enemy(enemy.id).conditions.includes("prone"), "it stood with 5 feet of movement left");
  assert.equal(d20Count(down.rolled), 2);
});

// ---- frightened movement (C:G20) ----

await test("A frightened creature cannot willingly move closer to the source of its fear.", async () => {
  const [enemy] = await stage();
  kit.place(enemy.id, 5, 10);
  await world.invoke("set_condition", { characterId: scout.id, condition: "frightened", sourceEnemyId: enemy.id });
  kit.giveTurn(scout.id);
  const closer = await walk(scout, 5, 7);
  assert.notEqual(closer.status, 200, "the frightened Scout walked toward the source");
  const away = await walk(scout, 5, 4);
  assert.equal(away.status, 200);
  // The other way round: a frightened enemy does not close on its source.
  await world.invoke("clear_condition", { characterId: scout.id, condition: "frightened" });
  await world.invoke("set_enemy_condition", { enemyId: enemy.id, condition: "frightened", sourceCharacterId: scout.id });
  kit.freshRound();
  const before = [kit.token(enemy.id).x, kit.token(enemy.id).y];
  await mk.forced([15, 3], () => world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: scout.id }));
  assert.deepEqual([kit.token(enemy.id).x, kit.token(enemy.id).y], before, "a frightened enemy walked up to its source");
});

// ---- mounted movement (C:G25) ----

await test("A mounted rider moves at the mount's speed, and mounting costs half the rider's own speed.", async () => {
  await stage();
  kit.place(scout.id, 1, 1);
  kit.giveTurn(scout.id);
  const mounted = await world.invoke("mount_up", { characterId: scout.id, mount: "Riding horse" });
  assert.equal(mounted.ok, true, mounted.error);
  // Mounting costs half the rider's own 30 ft: 3 squares of this turn's move.
  assert.equal(kit.token(scout.id).movedThisRound, 3, "mounting cost nothing");
  // 60 ft is 12 squares, and the controlled horse's own Dash makes it 24
  // (SRD 5.1, Controlling a Mount: its options are Dash, Disengage and
  // Dodge), less 3 for mounting.
  const ride = await walk(scout, 1, 10);
  assert.equal(ride.status, 200, "the rider moved at their own speed, not the horse's");
  // Mounting and dismounting are once during a move (SRD 5.1): the next turn.
  kit.freshTurn();
  await world.invoke("dismount", { characterId: scout.id });
});

// ---- companions walk (N:S7) ----

await test("An AI companion walks on its own turn with its own speed, through move_token, as a player would from the board.", async () => {
  await kit.endFight();
  const joined = await world.invoke("add_companion", {
    gender: "Unknown",
    name: "Brannoc", class: "fighter", race: "human", level: 1, personality: "Steady.", kind: "guest",
  });
  assert.equal(joined.ok, true, joined.error);
  const companionId = joined.result.characterId;
  try {
    await kit.fight(1, { heroFaces: { [scout.id]: 19, [watcher.id]: 3, [companionId]: 18 } });
    kit.place(scout.id, 5, 5);
    kit.place(watcher.id, 5, 12);
    kit.place(companionId, 1, 1);
    kit.giveTurn(companionId);
    const turn = mk.aiTurn();
    const moved = await mk.ai(turn, "move_token", { token: companionId, x: 1, y: 5 });
    assert.equal(moved.ok, true, moved.error);
    assert.deepEqual([kit.token(companionId).x, kit.token(companionId).y], [1, 5]);
    assert.equal(kit.token(companionId).movedThisRound, 4);
    const past = await mk.ai(turn, "move_token", { token: companionId, x: 1, y: 12 });
    assert.notDeepEqual([kit.token(companionId).x, kit.token(companionId).y], [1, 12], "a companion walked past its speed");
    assert.ok(past);
  } finally {
    await kit.endFight();
    await world.invoke("dismiss_companion", { characterId: companionId });
  }
});

// ---- the AI's damage and teleport doors (N:B4, N:C6, N:B8) ----

await test("The AI's damage_enemy is for harm that is no creature's attack (a hazard, the environment); an ally's blow goes through a recruited ally's own attack.", async () => {
  const [enemy] = await stage();
  const turn = mk.aiTurn();
  const bare = await mk.ai(turn, "damage_enemy", { enemyId: enemy.id, amount: 10 });
  assert.equal(bare.ok, false, "damage with no source landed");
  const ally = await mk.ai(turn, "damage_enemy", { enemyId: enemy.id, amount: 10, source: "ally" });
  assert.equal(ally.ok, false, "an unrecruited ally's blow landed");
  // A hazard's damage is dice the server rolls (src/lib/dm/ai-gate.ts).
  const written = await mk.ai(turn, "damage_enemy", { enemyId: enemy.id, amount: 10, source: "hazard", reason: "the chandelier falls" });
  assert.equal(written.ok, false, "a number the model wrote landed");
  world.dice(5, 5);
  const falling = await mk.ai(turn, "damage_enemy", { enemyId: enemy.id, dice: "2d6", source: "hazard", reason: "the chandelier falls" });
  world.clearDice();
  assert.equal(falling.ok, true, falling.error);
  assert.equal(kit.enemy(enemy.id).currentHp, 30);
  // The DM's own hand is not the AI's.
  assert.equal((await world.invoke("damage_enemy", { enemyId: enemy.id, amount: 5 })).ok, true);
});

await test("The AI moves a combatant by teleport only through the spell that does it, cast and paid for, or a hazard; the DM's own hand stays free.", async () => {
  await stage();
  kit.giveTurn(watcher.id);
  const turn = mk.aiTurn();
  world.say("player", "I Misty Step away.", watcher);
  const free = await mk.ai(turn, "teleport_token", { token: watcher.id, x: 8, y: 12 });
  assert.equal(free.ok, false, "a free teleport");
  const misty = await mk.ai(turn, "teleport_token", { token: watcher.id, x: 8, y: 12, spell: "Misty Step", casterId: watcher.id });
  assert.equal(misty.ok, true, misty.error);
  assert.equal(world.sheet(watcher.id).spellcasting.slots[2].used, 1);
  world.patch(watcher.id, { spellcasting: watcher.spellcasting });
  assert.equal((await world.invoke("teleport_token", { token: watcher.id, x: 9, y: 12 })).ok, true);
});

// A class feature's teleport is paid by its spend (src/lib/dm/feature-teleport.ts):
// move_token names the feature and its user, spends no slot, and goes no
// farther than the feature allows, once.
await test("The AI teleports a character by the feature they just spent, within its range and only once.", async () => {
  const { creditFeatureTeleport } = await import("../src/lib/dm/feature-teleport.ts");
  await stage();
  kit.giveTurn(watcher.id);
  const turn = mk.aiTurn();
  world.say("player", "I step between the shadows.", watcher);
  const slots = JSON.stringify(world.sheet(watcher.id).spellcasting.slots);
  creditFeatureTeleport(watcher.id, "Walk Between", 30);
  const far = await mk.ai(turn, "move_token", { token: watcher.id, x: 5, y: 20, teleport: true, spell: "Walk Between", casterCharacterId: watcher.id });
  assert.equal(far.ok, false, "a jump past the feature's 30 feet");
  const step = await mk.ai(turn, "move_token", { token: watcher.id, x: 8, y: 12, teleport: true, spell: "Walk Between", casterCharacterId: watcher.id });
  assert.equal(step.ok, true, step.error);
  assert.equal(JSON.stringify(world.sheet(watcher.id).spellcasting.slots), slots, "the feature's teleport spent a slot");
  const again = await mk.ai(turn, "move_token", { token: watcher.id, x: 9, y: 12, teleport: true, spell: "Walk Between", casterCharacterId: watcher.id });
  assert.equal(again.ok, false, "one spend paid for two teleports");
});

// An enemy's teleport is the ability on its block, named in enemyAbility
// beside casterEnemyId, as an area's is (aoe_damage).
await test("The AI teleports an enemy by the ability on its stat block, and by no other.", async () => {
  const [enemy] = await stage();
  kit.setEnemy(enemy.id, { stats: { ...enemy.stats, traits: ["Fey Step. The creature magically teleports up to 30 feet to an unoccupied space it can see."] } });
  const turn = mk.aiTurn();
  const alone = await mk.ai(turn, "move_token", { token: enemy.id, x: 9, y: 6, teleport: true, enemyAbility: "Fey Step" });
  assert.match(alone.error ?? "", /send it with casterEnemyId/);
  const unlisted = await mk.ai(turn, "move_token", { token: enemy.id, x: 9, y: 6, teleport: true, enemyAbility: "Shadow Step", casterEnemyId: enemy.id });
  assert.match(unlisted.error ?? "", /has no Shadow Step on its stat block/);
  const step = await mk.ai(turn, "move_token", { token: enemy.id, x: 9, y: 6, teleport: true, enemyAbility: "Fey Step", casterEnemyId: enemy.id });
  assert.equal(step.ok, true, step.error);
});

// ---- companion auto-act (N:R8) ----

await test("A companion whose action is already spent this turn is not given a second one by the auto-act backstop.", async () => {
    await kit.endFight();
    const joined = await world.invoke("add_companion", {
      gender: "Unknown",
      name: "Wren", class: "fighter", race: "human", level: 1, personality: "Quiet.", kind: "guest",
    });
    assert.equal(joined.ok, true, joined.error);
    const companionId = joined.result.characterId;
    try {
      await kit.fight(1, { heroFaces: { [scout.id]: 3, [watcher.id]: 2, [companionId]: 19 } });
      const [enemy] = world.enemies();
      kit.place(companionId, 5, 5);
      kit.place(enemy.id, 5, 6);
      const encounter = world.encounter();
      assert.equal(kit.current().characterId, companionId);
      kit.saveEncounter({
        ...encounter,
        turnBudget: {
          ownerId: companionId, round: encounter.round, actionUsed: true, bonusUsed: false, reactionUsed: false,
          attacksMade: 0, attacksAllowed: 1, oncePerTurn: [], dashed: false, disengaged: false,
        },
      });
      const turn = mk.aiTurn();
      const before = rolls.listRecentRolls(world.campaignId, 100).filter((roll) => roll.kind === "attack").length;
      world.dice(15, 4);
      advanceAfterTurn(world.campaign(), getDmTurn(turn.id));
      world.clearDice();
      const after = rolls.listRecentRolls(world.campaignId, 100).filter((roll) => roll.kind === "attack").length;
      assert.equal(after, before, "the backstop swung for a companion whose action was spent");
      assert.notEqual(kit.current()?.characterId, companionId);
    } finally {
      await kit.endFight();
      await world.invoke("dismiss_companion", { characterId: companionId });
    }
});

// ---- low rows ----

await test("Damage the engine rolled lands in full on an enemy: there is no cap of 200 on one blow.", async () => {
  const [enemy] = await stage();
  kit.setEnemy(enemy.id, { maxHp: 300, currentHp: 300 });
  const out = await mk.forced([1], () =>
    world.invoke("aoe_damage", { enemyIds: [enemy.id], damage: 250, saveAbility: "dex", dc: 30, halfOnSave: false }),
  );
  assert.equal(out.ok, true, out.error);
  assert.equal(kit.enemy(enemy.id).currentHp, 50);
});

await test("The human DM's damage_enemy needs no source", async () => {
  const [enemy] = await stage();
  const out = await world.invoke("damage_enemy", { enemyId: enemy.id, amount: 7 });
  assert.equal(out.ok, true, out.error);
  assert.equal(kit.enemy(enemy.id).currentHp, 33);
});

// Issue 931: the hero leads the order and the guard closes the round. Told
// "the guard acts before Jason ... It is now Jason's turn (round 3)", the
// model had the guard go first in round 3.
await test("An end_turn that hands over the last enemy of the round says it closes that round and the next begins with the hero, not that it acts before them.", async () => {
  const [enemy] = await stage(1, { [scout.id]: 19, [watcher.id]: 15 }, 1);
  kit.giveTurn(watcher.id);
  const round = world.encounter().round;
  const turn = mk.aiTurn();
  world.say("player", "That's my turn.", watcher);
  const ended = await mk.ai(turn, "end_turn", { characterId: watcher.id });
  assert.equal(ended.ok, true, ended.error);
  assert.equal(ended.result.round, round, "the round the enemy acts in");
  assert.equal(ended.result.nextRound, round + 1, "the round that begins after it");
  assert.ok(ended.result.note.startsWith(`Watcher's turn is over. ${enemy.displayName} takes its turn now, the last of round ${round}; then round ${round + 1} begins with Scout. `), ended.result.note);
  assert.doesNotMatch(ended.result.note, /acts before Scout|It is now Scout's turn/);
});

// ---- a rider the backstop knocks prone (C:G25) ----

// combat, Mounting and Dismounting: 'If you're knocked prone while mounted, you must make the same saving throw.'
await test("A rider an enemy played by the backstop knocks prone makes the DC 10 Dexterity save to stay mounted, as one the model's own call knocks prone does.", async () => {
  const { getMounts, setMount } = await import("../src/lib/db/mounts.ts");
  const [enemy] = await stage();
  // A wolf's Bite (SRD 5.1): a DC 11 Strength save or be knocked prone.
  kit.setEnemy(enemy.id, {
    stats: { attacks: [{ name: "Bite", toHit: 4, damage: "2d4+2", type: "piercing", mode: "melee", reach: 5, onHit: { save: "str", dc: 11, condition: "prone" } }] },
  });
  const mounted = await world.invoke("mount_up", { characterId: scout.id, mount: "Riding horse" });
  assert.equal(mounted.ok, true, mounted.error);
  try {
    const turn = mk.aiTurn();
    world.say("player", "That's my turn.", scout);
    const ended = await mk.ai(turn, "end_turn", { characterId: scout.id });
    assert.equal(ended.ok, true, ended.error);
    // The model plays no enemy: the backstop does. A 15 hits, the 2d4 rolls 2
    // and 2, the Strength save's 1 fails, then the Dexterity save's 1 fails.
    world.dice(15, 2, 2, 1, 1);
    advanceAfterTurn(world.campaign(), getDmTurn(turn.id));
    const unused = world.clearDice();
    assert.ok(world.sheet(scout.id).conditions.includes("prone"), "the bite did not knock the rider prone");
    assert.equal(unused, 0, "the rider the backstop knocked prone rolled no save to stay mounted");
    assert.equal(getMounts(world.campaignId)[scout.id], undefined, "a rider who failed the save is still mounted");
  } finally {
    setMount(world.campaignId, scout.id, null);
    world.clearDice();
    world.patch(scout.id, { conditions: [], conditionMeta: {} });
  }
});

await kit.endFight();
world.close();
finish();
