// A refused call sent again, and a refused call told as done (audit
// 2026-12-06, A3). A turn has four model calls, and the last goes out with
// no tools. gpt-oss-20b, refused once, sends the same call back unchanged
// (issue 1226's Stealth check, three times): each copy ran again, got the
// same words, and the turn ran out.
//   - the same call (tool and arguments) sent again in a turn after it was
//     answered with an error does not run: it gets the first answer and is
//     told it is the same call, and a mistake in the call is answered with
//     who there is to name, by name and id;
//   - a call that changed, or the same call after another call changed the
//     game, runs.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-refused-again");
const world = await openWorld({ gameSettings: { ttsEnabled: false, narrationGuard: true } });
const { callKey, sameCallAnswer } = await import("../src/lib/dm/refused-calls-logic.ts");

const bram = world.addHero({
  name: "Bram",
  class: "fighter",
  level: 3,
  abilities: { str: 16, dex: 12 },
  proficiencies: TRAINED,
  gold: 5,
  equipment: [{ name: "Longsword", qty: 1 }],
});
world.patch(bram.id, { currentHp: 10 });

const model = await fakeModel();
model.pointAt(world);

// The answer each reply's first call got, in order.
const answers = () => model.requests.slice(1).map((request) => model.results(request).at(-1)?.result ?? {});
const SAME = /same call/i;

// ---- the logic ----

await test("A call is known again by its tool and its arguments, whatever order the fields come in.", () => {
  assert.equal(callKey("take_action", '{"characterId":"a","action":"shove"}'), callKey("take_action", '{ "action": "shove", "characterId": "a" }'));
  assert.notEqual(callKey("take_action", '{"characterId":"a","action":"shove"}'), callKey("take_action", '{"characterId":"a","action":"grapple"}'));
  assert.notEqual(callKey("take_action", '{"characterId":"a"}'), callKey("end_turn", '{"characterId":"a"}'));
  assert.equal(callKey("pc_attack", '{"attacks":[{"weapon":"Longsword","targetEnemyId":"e1"}]}'), callKey("pc_attack", '{"attacks":[{"targetEnemyId":"e1","weapon":"Longsword"}]}'));
});

await test("The answer to a call sent again keeps the first answer and its kind; a mistake in the call is told who there is, and a ruling is not.", () => {
  const party = [{ id: "pc-1", name: "Bram" }];
  const enemies = [{ id: "en-1", name: "Goblin 1" }];
  const mistake = sameCallAnswer({ error: "shove needs a living targetEnemyId.", retry: true }, { party, enemies });
  assert.equal(mistake.retry, true);
  assert.ok(mistake.error.startsWith("shove needs a living targetEnemyId."), mistake.error);
  assert.match(mistake.error, SAME);
  assert.ok(mistake.error.includes("Bram (pc-1)") && mistake.error.includes("Goblin 1 (en-1)"), mistake.error);
  const ruling = sameCallAnswer({ error: "Bram has 0/1 Second Wind left.", refused: "rules" }, { party, enemies });
  assert.equal(ruling.refused, "rules");
  assert.match(ruling.error, SAME);
  assert.ok(!ruling.error.includes("pc-1"), `a ruling listed the party: ${ruling.error}`);
  // Who the first answer already listed is not listed twice.
  const listed = sameCallAnswer({ error: 'Unknown targetEnemyId "goblin". Use one of: Goblin 1 (en-1).', retry: true }, { party: [], enemies });
  assert.equal(listed.error.split("en-1").length, 2, listed.error);
});

// ---- the turn loop ----

await test("Second Wind with no use left, sent three times: the second and third copies are answered as the same call, with the first refusal.", async () => {
  await world.invoke("use_resource", { characterId: bram.id, resource: "second_wind" });
  const wind = () => call("use_resource", { characterId: bram.id, resource: "second_wind", reason: "catching his breath" });
  model.script([reply({ calls: [wind()] }), reply({ calls: [wind()] }), reply({ calls: [wind()] }), reply({ text: "Bram is spent, and his breath comes ragged." })]);
  model.claims([]);
  await model.turn(world, "I use Second Wind.", bram.id, bram.userId);
  const [first, second, third] = answers();
  assert.equal(first.refused, "rules", JSON.stringify(first));
  assert.doesNotMatch(first.error, SAME);
  for (const again of [second, third]) {
    assert.equal(again.refused, "rules", JSON.stringify(again));
    assert.ok(again.error.startsWith(first.error), `the first refusal was not kept: ${again.error}`);
    assert.match(again.error, SAME);
  }
  assert.equal(second.error, third.error);
});

await test("A purchase the purse cannot cover, sent again once the purse can: it runs, since another call changed the game in between.", async () => {
  const buy = () => call("purchase", { characterId: bram.id, action: "buy", items: [{ item: "Shield" }], reason: "bought at the forge" });
  model.script([
    reply({ calls: [buy()] }),
    reply({ calls: [call("modify_gold", { characterId: bram.id, delta: 50, reason: "the reeve pays what he owes" })] }),
    reply({ calls: [buy()] }),
    reply({ text: "The smith hands the shield across the counter." }),
  ]);
  model.claims([]);
  await model.turn(world, "I collect my pay and buy a shield.", bram.id, bram.userId);
  const [first, , again] = answers();
  assert.equal(typeof first.error, "string", `the first purchase was not refused: ${JSON.stringify(first)}`);
  assert.equal(again.error, undefined, `the purchase did not run once the purse could cover it: ${JSON.stringify(again)}`);
  assert.ok(world.sheet(bram.id).equipment.some((line) => /shield/i.test(line.name)), "no shield on the sheet");
});

await test("A shove that names no enemy of the fight, sent again unchanged: the copy is told it is the same call and who stands in the fight; the call corrected runs.", async () => {
  await world.beginFight([{ monster: "goblin", count: 2 }]);
  const [goblin] = world.enemies();
  const shove = (targetEnemyId) => call("take_action", { characterId: bram.id, action: "shove", targetEnemyId });
  model.script([reply({ calls: [shove("goblin")] }), reply({ calls: [shove("goblin")] }), reply({ calls: [shove(goblin.id)] }), reply({ text: "Bram puts his shoulder into the goblin." })]);
  model.claims([]);
  await model.turn(world, "I shove the goblin into the mud.", bram.id, bram.userId);
  const [first, second, third] = answers();
  assert.equal(first.retry, true, JSON.stringify(first));
  assert.equal(second.retry, true, JSON.stringify(second));
  assert.match(second.error, SAME);
  for (const enemy of world.enemies()) {
    assert.ok(second.error.includes(`${enemy.displayName} (${enemy.id})`), `the copy's answer does not name ${enemy.displayName}: ${second.error}`);
  }
  assert.ok(second.error.includes(`Bram (${bram.id})`), `the copy's answer does not name the party: ${second.error}`);
  // The corrected call is read on its own: the goblin stands across the room.
  assert.doesNotMatch(third.error ?? "", SAME);
  assert.notEqual(third.error, first.error, `the corrected shove was not read afresh: ${JSON.stringify(third)}`);
});

model.close();
world.close();
finish();
