// One player's line plays one turn of theirs (play-test 2026-12-19, twice in
// one campaign). A solo hero's player wrote one attack; Qwen sent pc_attack
// with endTurn, the pointer went past the goblin and came round to the hero
// again, and Qwen sent the same pc_attack with endTurn a second time. That
// one was taken as the hero's next turn, played with no word from the
// player, and the goblin's skipped turn was resolved by the backstop: one
// line, two rounds. The player's words were for the turn that ended.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-one-word-one-turn");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const model = await fakeModel();
model.pointAt(world);

const kara = world.addHero({
  name: "Kara",
  class: "fighter",
  level: 3,
  abilities: { str: 16, dex: 12 },
  proficiencies: TRAINED,
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
  maxHp: 60,
});

const round = () => world.encounter()?.round;
const answers = (at) => model.results(model.requests[at]).at(-1).result;

// A fresh fight on Kara's turn, the goblin beside her and too tough to drop.
async function stage() {
  await kit.endFight();
  world.patch(kara.id, { currentHp: 60, conditions: [], conditionMeta: {} });
  await kit.fight(1, { heroFaces: { [kara.id]: 20 } });
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, { maxHp: 400 });
  kit.place(kara.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  kit.giveTurn(kara.id);
  return goblin;
}

await test("a second pc_attack after the hero's turn ended in the same reply is refused, and the round does not move on", async () => {
  const goblin = await stage();
  const before = round();
  const swing = () => call("pc_attack", { characterId: kara.id, targetEnemyId: goblin.id, weapon: "Longsword", endTurn: true });
  world.dice(15, 4, 15, 4);
  model.script([
    reply({ calls: [swing()] }),
    reply({ calls: [swing()] }),
    reply({ text: "Kara's blade bites into the goblin." }),
  ]);
  await model.turn(world, "I attack the goblin with my longsword, then I end my turn.", kara.id, kara.userId);
  await settleQueue(world.campaignId);
  world.clearDice();
  const first = model.results(model.requests[1]).at(-1).result;
  assert.ok(first.turnEnded, JSON.stringify(first));
  const second = model.results(model.requests[2]).at(-1).result;
  assert.ok(second.error, `the second swing was played: ${JSON.stringify(second).slice(0, 300)}`);
  assert.match(second.error, /already ended/);
  assert.ok(round() <= before + 1, `the fight ran on to round ${round()} from ${before}`);
});

// The other order the model takes: it plays the goblin it was handed, then
// swings for the hero again. That swing is the new turn's too.
await test("a pc_attack sent after the enemy handed on has acted is refused as well", async () => {
  const goblin = await stage();
  const swing = (endTurn) => call("pc_attack", { characterId: kara.id, targetEnemyId: goblin.id, weapon: "Longsword", ...(endTurn ? { endTurn: true } : {}) });
  world.dice(15, 4, 15, 4, 15, 4);
  model.script([
    reply({ calls: [swing(true)] }),
    reply({ calls: [call("enemy_attack", { enemyId: goblin.id, targetCharacterId: kara.id })] }),
    reply({ calls: [swing(false)] }),
    reply({ text: "Steel rings on the goblin's club." }),
  ]);
  await model.turn(world, "I attack the goblin with my longsword, then I end my turn.", kara.id, kara.userId);
  await settleQueue(world.campaignId);
  world.clearDice();
  assert.ok(answers(1).turnEnded, JSON.stringify(answers(1)));
  assert.equal(answers(2).error, undefined, `the goblin's own turn was refused: ${answers(2).error}`);
  assert.match(String(answers(3).error), /already ended/);
});

// SRD 5.1, Ready: the reaction is taken "right after the trigger finishes",
// on someone else's turn. A solo hero who readied a strike and ended their
// turn has the pointer back at once, with the goblin handed to the reply to
// play: the release is the word their player already gave, not a new turn.
// Refused as one, the readied strike lapsed unused when the next turn began.
await test("what the hero readied before their turn ended is still released in the same reply, once", async () => {
  const goblin = await stage();
  const swing = () => call("pc_attack", { characterId: kara.id, targetEnemyId: goblin.id, weapon: "Longsword" });
  world.dice(15, 4, 15, 4, 15, 4);
  model.script([
    reply({ calls: [call("take_action", { characterId: kara.id, action: "ready", trigger: "when the goblin moves" }), call("end_turn", { characterId: kara.id })] }),
    reply({ calls: [swing()] }),
    reply({ calls: [swing()] }),
    reply({ text: "Kara's readied blade bites as the goblin lunges." }),
  ]);
  await model.turn(world, "I ready an attack for when the goblin moves, then I end my turn.", kara.id, kara.userId);
  await settleQueue(world.campaignId);
  world.clearDice();
  const release = answers(2);
  assert.equal(release.error, undefined, `the readied strike was refused: ${release.error}`);
  assert.equal(release.hit, true, JSON.stringify(release).slice(0, 300));
  assert.equal(release.turnEnded, undefined, "a release ends no turn");
  // With nothing readied any more, the next swing is the new turn's.
  assert.match(String(answers(3).error), /already ended/);
});

model.close();
finish();
