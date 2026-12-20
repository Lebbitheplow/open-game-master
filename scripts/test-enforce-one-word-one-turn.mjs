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

await test("a second pc_attack after the hero's turn ended in the same reply is refused, and the round does not move on", async () => {
  await kit.fight(1, { heroFaces: { [kara.id]: 20 } });
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, { maxHp: 400 });
  kit.place(kara.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  kit.giveTurn(kara.id);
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

model.close();
finish();
