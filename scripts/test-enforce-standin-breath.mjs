// A creature's breath on a turn the server plays for it (src/lib/dm/
// enemy-special.ts, encounter-tools.ts playSkippedEnemy). Those turns, the
// ones the AI GM left and "Play the rest for me", only ever swung an attack:
// a dragon never breathed and no creature spent a recharge. The server now
// uses a ready special when it is worth the turn, aimed over the board, and
// resolves it through aoe_damage's own handler. The model is given no tool
// and no field for it (#1500, #1501).
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { monsterKit, ROWS } from "./lib/enforce-monsters.mjs";

const { test, finish } = suite("test-enforce-standin-breath");
const world = await openWorld();
const kit = await combatKit(world);
const mk = await monsterKit(world, kit);
const campaigns = await import("../src/lib/db/campaigns.ts");
const messages = await import("../src/lib/db/messages.ts");
const rolls = await import("../src/lib/db/rolls.ts");
const { onPersonsTurn } = await import("../src/lib/dm/invoke.ts");
const { endOwnTurn, handOnEnemyTurns } = await import("../src/lib/dm/encounter-tools.ts");
const { enemyActionsView } = await import("../src/lib/dm/enemy-actions-view.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { saveEncounter, setEncounterSides } = await import("../src/lib/db/encounters.ts");
const route = await world.route("campaigns/[campaignId]/dm/bestiary");
const params = { campaignId: world.campaignId };

const hero = (name) => world.addHero({ name, class: "fighter", level: 5, proficiencies: TRAINED, maxHp: 300, ac: 10, acOverride: true, speed: 30 });
const scout = hero("Scout");
const brace = hero("Brace");
const corin = hero("Corin");
const heroes = [scout, brace, corin];

async function asDm(run) {
  campaigns.setDmMode(world.campaignId, "human", world.owner.id);
  world.signIn(world.owner);
  try {
    return await run();
  } finally {
    campaigns.setDmMode(world.campaignId, "ai", world.owner.id);
  }
}

const lines = () => messages.listRecentMessages(world.campaignId, 40).filter((message) => message.authorType === "system").map((message) => message.content);
const attacksBy = (enemy) => rolls.listRecentRolls(world.campaignId, 200).filter((roll) => roll.kind === "attack" && roll.attacker?.id === enemy.id);
const hp = (sheet) => world.sheet(sheet.id).currentHp;
const spent = (enemy) => world.encounter().legendary.abilities?.[enemy.id]?.spent ?? [];

// Scout 19, the creature 10, Brace and Corin 3: its turn sits after Scout's.
async function stage(monster) {
  await kit.endFight();
  for (const sheet of heroes) {
    world.patch(sheet.id, { currentHp: 300, conditions: [], conditionMeta: {} });
  }
  await world.beginFight([{ monster, count: 1 }], { heroFaces: { [scout.id]: 19, [brace.id]: 3, [corin.id]: 3 }, enemyFace: 10 });
  kit.openField();
  kit.scatter();
  world.diceLog();
  const [enemy] = world.enemies();
  assert.equal(kit.current().characterId, scout.id, "Scout opens the round");
  return enemy;
}

// The three heroes stand in one cone south of a creature at (5,6), at
// `row` and the row behind it: not beside it, so nothing holds it in place.
function gather(enemy, row = 9) {
  kit.place(enemy.id, 5, 6);
  kit.place(scout.id, 5, row);
  kit.place(brace.id, 6, row);
  kit.place(corin.id, 5, row + 1);
}

// An adult red dragon (SRD 5.1) staged on a fight the party's level allows:
// Huge, so at (5,6) it fills (5,6) to (7,8); a 60-foot cone, DC 21, 18d6.
async function dragonFight() {
  const enemy = await stage("goblin");
  mk.stage(enemy.id, ROWS.adultRedDragon);
  return kit.enemy(enemy.id);
}

// The lead ends Scout's turn, the creature's turn comes due, and "Play the
// rest for me" hands it to the server. Every die thrown shows `face`: the
// recharge's d6 as its turn starts, the damage dice, the saves.
function serverPlays(enemy, face) {
  world.clearDice();
  world.dice(...new Array(80).fill(face));
  assert.equal(endOwnTurn(world.campaignId, world.owner.id), true, "Scout's turn ended");
  assert.ok((world.encounter().legendary.due ?? []).includes(enemy.id), "the creature's turn is due");
  // Nothing of a legendary action as Scout's turn ends: that is
  // scripts/test-enforce-legendary-offer.mjs, and this is about the breath.
  const fight = world.encounter();
  delete fight.legendary.offer;
  saveEncounter(fight);
  const campaign = world.campaign();
  const refused = onPersonsTurn(campaign, (turn) => handOnEnemyTurns(campaign, turn, true));
  world.clearDice();
  assert.equal(refused, null, refused);
}

// Brace and Corin pass, and the round comes back to Scout.
function nextRound() {
  for (const sheet of [brace, corin]) {
    assert.equal(kit.current().characterId, sheet.id, `${sheet.name}'s turn`);
    assert.equal(kit.endTurn(sheet.userId), true, `${sheet.name} could not end their turn`);
  }
  assert.equal(kit.current().characterId, scout.id, "the round came back to Scout");
}

await test("A dragon the storyteller skipped breathes on three heroes in its cone: the block's save and dice, the recharge spent, the Hand's card spent with it; with the breath spent it bites, and a recharge roll brings it back.", async () => {
  const dragon = await dragonFight();
  gather(dragon, 11);
  const swung = attacksBy(dragon).length;
  // Dice of 3: 18d6 is 54 fire, and a 3 on the d20 fails DC 21.
  serverPlays(dragon, 3);
  const said = lines().find((line) => line.includes(`${dragon.displayName} uses Fire Breath`));
  assert.ok(said, `no breath in the chronicle: ${lines().slice(0, 3).join(" | ")}`);
  assert.match(said, /DEX save DC 21/);
  for (const sheet of heroes) {
    assert.equal(hp(sheet), 246, `${sheet.name} took the breath`);
    assert.match(said, new RegExp(`${sheet.name} fails \\(\\d+\\), 54 fire damage`));
  }
  assert.equal(attacksBy(dragon).length, swung, "it bit as well as breathing");
  assert.deepEqual(spent(dragon), ["fire breath"]);
  assert.deepEqual([kit.token(dragon.id).x, kit.token(dragon.id).y], [5, 6], "it walked though its cone reached");
  // The GM's Hand reads this view: the breath's card is spent and its turn's
  // action taken, and its legendary actions are still its own to spend.
  const view = enemyActionsView(world.encounter(), kit.enemy(dragon.id));
  assert.match(view.abilities.find((ability) => ability.name === "Fire Breath").refusal, /has not recharged/);
  assert.equal(view.acted, true, "the breath was not its action");
  assert.equal(world.encounter().legendary.pools[dragon.id]?.actions, 3, "the breath cost it a legendary action");
  assert.ok(activePublicEncounter(world.campaignId));

  // The next round: a 4 on the d6 does not bring the breath back (Recharge
  // 5-6), one hero stands beside it, and it bites.
  nextRound();
  kit.place(scout.id, 5, 9);
  kit.place(brace.id, kit.map().width - 1, kit.map().height - 1);
  kit.place(corin.id, kit.map().width - 4, kit.map().height - 1);
  serverPlays(dragon, 4);
  assert.ok(lines().some((line) => line.includes("Fire Breath does not recharge (d6: 4)")), "the recharge was not rolled as its turn began");
  assert.equal(lines().filter((line) => line.includes(`${dragon.displayName} uses Fire Breath`)).length, 1, "it breathed with the breath spent");
  const made = attacksBy(dragon).slice(0, attacksBy(dragon).length - swung);
  assert.ok(made.some((roll) => /Bite/.test(roll.detail)), `it did not bite: ${made.map((roll) => roll.detail).join(" | ")}`);
  assert.deepEqual(spent(dragon), ["fire breath"]);

  // The round after: a 5 on the d6 brings it back, the heroes stand in one
  // cone again, and it breathes again.
  nextRound();
  gather(dragon, 11);
  const before = heroes.map(hp);
  serverPlays(dragon, 5);
  assert.ok(lines().some((line) => line.includes("Fire Breath recharges (d6: 5)")), "the recharge roll did not bring it back");
  assert.equal(lines().filter((line) => line.includes(`${dragon.displayName} uses Fire Breath`)).length, 2, "the recharged breath was not used");
  // 18d6 of 5s is 90, and a 5 on the d20 fails.
  assert.deepEqual(heroes.map(hp), before.map((value) => value - 90));
});

// A workshop creature: its specials carry numbers and no printed line, so
// the breath is laid as the cone the SRD's dragons breathe at its size, and
// the gaze is aimed at one creature.
const drake = {
  ac: 14,
  maxHp: 120,
  dexMod: 0,
  saveMods: {},
  speed: "40",
  cr: 3,
  attacks: [{ name: "Bite", toHit: 5, damage: "1d6+3", type: "piercing" }],
  attacksPerTurn: 1,
  traits: [],
  resist: "",
  immune: "",
  vulnerable: "",
  conditionImmune: "",
  size: "Large",
  type: "dragon",
  specials: [
    { name: "Cinder Breath", recharge: 5, save: "dex", dc: 13, damage: "4d6", damageType: "fire", halfOnSave: true },
    { name: "Hex Gaze", recharge: 6, save: "wis", dc: 12, condition: "frightened", rounds: 2 },
  ],
};

async function workshop(name, block) {
  const made = await asDm(() => call(route, "POST", { from: "draft", draft: { name, ...block }, desc: "" }, params));
  assert.equal(made.status, 201, JSON.stringify(made.json));
  return `homebrew:${made.json.monster.id}`;
}

await test("It walks to where its cone catches the party when nobody holds it in place, and breathes from there.", async () => {
  const enemy = await stage(await workshop("Far Drake", drake));
  // Forty-five feet north of the nearest hero: its 30-foot cone reaches nobody.
  kit.place(enemy.id, 5, 0);
  kit.place(scout.id, 5, 11);
  kit.place(brace.id, 6, 11);
  kit.place(corin.id, 5, 12);
  serverPlays(enemy, 3);
  const said = lines().find((line) => line.includes("Far Drake moves to") && line.includes("uses Cinder Breath"));
  assert.ok(said, `it did not close in to breathe: ${lines().slice(0, 3).join(" | ")}`);
  const token = kit.token(enemy.id);
  assert.notDeepEqual([token.x, token.y], [5, 0]);
  assert.ok(token.movedThisRound > 0 && token.movedThisRound <= 8, `the walk was not paid from its 40 feet: ${token.movedThisRound}`);
  assert.deepEqual(heroes.map(hp), [288, 288, 288]);
});

// A burst around itself has one placement, so who it catches is who stands
// near: the block's line gives the words, its special the numbers.
const pulse = {
  ...drake,
  size: "Medium",
  traits: ["Shock Pulse (Recharge 5-6): Each creature within 10 feet of it must make a DC 13 Constitution saving throw, taking 14 (4d6) lightning damage on a failed save, or half as much damage on a successful one."],
  specials: [{ name: "Shock Pulse", recharge: 5, save: "con", dc: 13, damage: "4d6", damageType: "lightning", halfOnSave: true }],
};

await test("It does not catch its own side for one hero: with a goblin as near as the only hero in its burst, it bites.", async () => {
  await kit.endFight();
  for (const sheet of heroes) {
    world.patch(sheet.id, { currentHp: 300, conditions: [], conditionMeta: {} });
  }
  await world.beginFight([{ monster: await workshop("Pulse Drake", pulse), count: 1 }, { monster: "goblin", count: 1 }], { heroFaces: { [scout.id]: 19, [brace.id]: 3, [corin.id]: 3 }, enemyFace: 10 });
  kit.openField();
  kit.scatter();
  const enemy = world.enemies().find((entry) => /drake/i.test(entry.displayName));
  const goblin = world.enemies().find((entry) => /goblin/i.test(entry.displayName));
  kit.setEnemy(goblin.id, { maxHp: 100, currentHp: 100 });
  kit.place(enemy.id, 5, 6);
  kit.place(scout.id, 5, 7);
  kit.place(goblin.id, 6, 7);
  const swung = attacksBy(enemy).length;
  world.clearDice();
  world.dice(...new Array(80).fill(3));
  assert.equal(endOwnTurn(world.campaignId, world.owner.id), true);
  const campaign = world.campaign();
  onPersonsTurn(campaign, (turn) => handOnEnemyTurns(campaign, turn, true));
  world.clearDice();
  assert.ok(!lines().some((line) => line.includes("Pulse Drake uses Shock Pulse")), "it caught its own goblin for one hero");
  assert.equal(kit.enemy(goblin.id).currentHp, 100);
  assert.ok(attacksBy(enemy).length > swung, "it made no attack instead");
  assert.deepEqual(spent(enemy), [], "the pulse was spent unused");
});

await test("A workshop creature's own recharge specials are played too: its breath over the three in its cone, then its gaze on one while the breath waits.", async () => {
  const enemy = await stage(await workshop("Cinder Drake", drake));
  gather(enemy);
  // Dice of 3: 4d6 is 12 fire, and a 3 on the d20 fails DC 13.
  serverPlays(enemy, 3);
  const said = lines().find((line) => line.includes("Cinder Drake uses Cinder Breath"));
  assert.ok(said, `no breath in the chronicle: ${lines().slice(0, 3).join(" | ")}`);
  assert.match(said, /DEX save DC 13/);
  assert.deepEqual(heroes.map(hp), [288, 288, 288]);
  assert.deepEqual(spent(enemy), ["cinder breath"]);
  // The breath stays spent on a 3; the gaze frightens the hero its turn
  // would have bitten.
  nextRound();
  serverPlays(enemy, 3);
  const gaze = lines().find((line) => line.includes("Cinder Drake uses Hex Gaze"));
  assert.ok(gaze, `no gaze in the chronicle: ${lines().slice(0, 3).join(" | ")}`);
  assert.match(gaze, /WIS save DC 12/);
  assert.equal(heroes.filter((sheet) => world.sheet(sheet.id).conditions.includes("frightened")).length, 1, "the gaze took more than one creature, or none");
  assert.deepEqual(spent(enemy).sort(), ["cinder breath", "hex gaze"]);
});

await test("A phase's breath is the one the server plays, and a phase that takes the breath away leaves it its bite.", async () => {
  const phased = {
    ...drake,
    specials: [drake.specials[0]],
    phases: [
      { name: "Molten Heart", at: 75, specials: [{ ...drake.specials[0], dc: 16, damage: "6d6" }] },
      { name: "Guttering", at: 25, dropSpecials: ["Cinder Breath"] },
    ],
  };
  const monster = await workshop("Ash Drake", phased);
  const enemy = await stage(monster);
  gather(enemy);
  const first = await world.invoke("damage_enemy", { enemyId: enemy.id, amount: 40, type: "slashing", source: "hazard" });
  assert.match(first.result.phase, /can now use Cinder Breath \(ready\)/);
  // Dice of 3: the phase's 6d6 is 18, against its DC 16.
  serverPlays(enemy, 3);
  const said = lines().find((line) => line.includes("Ash Drake uses Cinder Breath"));
  assert.ok(said, `no breath in the chronicle: ${lines().slice(0, 3).join(" | ")}`);
  assert.match(said, /DEX save DC 16/);
  assert.deepEqual(heroes.map(hp), [282, 282, 282]);

  // A fresh fight, the breath ready and the three in its cone: once the
  // second phase has taken the breath, the server's turn is its bite.
  const again = await stage(monster);
  gather(again);
  const fallen = await world.invoke("damage_enemy", { enemyId: again.id, amount: 100, type: "slashing", source: "hazard" });
  assert.match(fallen.result.phase, /can no longer use Cinder Breath/);
  const swung = attacksBy(again).length;
  serverPlays(again, 3);
  assert.ok(!lines().some((line) => line.includes("Ash Drake uses Cinder Breath") && !line.includes("DC 16")), "it breathed after the phase took its breath");
  assert.equal(lines().filter((line) => line.includes("Ash Drake uses Cinder Breath")).length, 1, "it breathed after the phase took its breath");
  assert.ok(attacksBy(again).length > swung, "it made no attack instead");
});

await test("A creature fighting for the party breathes on the party's enemies, and a goblin with no special fights as before.", async () => {
  await kit.endFight();
  for (const sheet of heroes) {
    world.patch(sheet.id, { currentHp: 300, conditions: [], conditionMeta: {} });
  }
  await world.beginFight([{ monster: await workshop("Tame Drake", drake), count: 1 }, { monster: "goblin", count: 2 }], { heroFaces: { [scout.id]: 19, [brace.id]: 3, [corin.id]: 3 }, enemyFace: 10 });
  kit.openField();
  kit.scatter();
  const tame = world.enemies().find((enemy) => /drake/i.test(enemy.displayName));
  const goblins = world.enemies().filter((enemy) => /goblin/i.test(enemy.displayName));
  // Rooted where they stand: a goblin whose turn came first would walk out
  // of the cone toward the heroes.
  for (const goblin of goblins) {
    kit.setEnemy(goblin.id, { maxHp: 100, currentHp: 100, stats: { speed: "0 ft." } });
  }
  setEncounterSides(world.encounter().id, { ...world.encounter().sides, [tame.id]: "party" });
  kit.place(tame.id, 5, 6);
  kit.place(goblins[0].id, 5, 9);
  kit.place(goblins[1].id, 6, 9);
  // The heroes stand behind it, out of the cone.
  kit.place(scout.id, 5, 3);
  kit.place(brace.id, 6, 3);
  kit.place(corin.id, 7, 3);
  world.clearDice();
  world.dice(...new Array(80).fill(3));
  assert.equal(endOwnTurn(world.campaignId, world.owner.id), true);
  const campaign = world.campaign();
  onPersonsTurn(campaign, (turn) => handOnEnemyTurns(campaign, turn, true));
  world.clearDice();
  assert.ok(lines().some((line) => line.includes("Tame Drake uses Cinder Breath")), `the party's drake did not breathe: ${lines().slice(0, 3).join(" | ")}`);
  assert.deepEqual(goblins.map((goblin) => kit.enemy(goblin.id).currentHp), [88, 88], lines().slice(-4).join(" | "));
  assert.deepEqual(heroes.map(hp), [300, 300, 300], "its breath caught the party it fights for");
  // The goblins' own turns were played in the same pass, with their attacks.
  assert.ok(goblins.every((goblin) => attacksBy(goblin).length > 0 || lines().some((line) => line.includes(goblin.displayName))), "a goblin's turn went unsaid");
});

await kit.endFight();
finish();
