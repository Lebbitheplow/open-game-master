// The GM's move for a player's hero asks before it draws an opportunity
// attack (src/lib/dm/provoking-move-logic.ts). In the arc run of 2026-12-26 a
// player's Dodge came with a flourish, "gives ground a step, axe across her
// body"; the GM made it a real five-foot move, it left the foe's reach, and
// the opportunity attack took 6 of her 17 hit points. The board knew it
// would. Refused once with the consequence named, made when sent again.
import assert from "node:assert/strict";
import { combatKit } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { aiEngine } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { test, finish } = suite("test-enforce-provoking-move");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const kit = await combatKit(world);
const { firstAsk, provokingMoveRefusal } = await import("../src/lib/dm/provoking-move-logic.ts");
const { opportunityThreats } = await import("../src/lib/dm/opportunity-warning.ts");

await test("The refusal names who strikes, with what, and the three ways on.", () => {
  const one = provokingMoveRefusal("Grusha", [{ name: "The Tidefather", attack: "Slam" }], { x: 7, y: 5 });
  assert.match(one, /^Moving Grusha to \(7,5\) leaves the reach of The Tidefather \(Slam\): it gets an opportunity attack on Grusha\. Nothing was moved\./);
  assert.match(one, /only described a stance or a flourish, keep Grusha where they stand/);
  assert.match(one, /Disengage first \(take_action disengage, their action\)/);
  assert.match(one, /send the same move_token again and it is made\.$/);
  const two = provokingMoveRefusal("Pip", [{ name: "Thrall", attack: "Dagger" }, { name: "Shadow", attack: "Strength Drain" }], { x: 1, y: 1 });
  assert.match(two, /leaves the reach of Thrall \(Dagger\) and Shadow \(Strength Drain\): each gets an opportunity attack on Pip\./);
});

await test("A move is asked about once in a GM turn; the same one sent again is the answer, and a new turn asks anew.", () => {
  assert.equal(firstAsk("turn-a", "grusha", { x: 7, y: 5 }), true);
  assert.equal(firstAsk("turn-a", "grusha", { x: 7, y: 5 }), false);
  assert.equal(firstAsk("turn-a", "grusha", { x: 8, y: 5 }), true, "another square is another move");
  assert.equal(firstAsk("turn-b", "grusha", { x: 7, y: 5 }), true);
});

const grushaUser = world.addUser("grusha");
const grusha = world.addHero({ user: grushaUser, name: "Grusha", class: "barbarian", level: 3 });
await kit.fight(1, { heroFaces: { [grusha.id]: 19 } });
const [foe] = world.enemies();
const ai = await aiEngine(world);
const setUp = (line) => {
  kit.openField();
  kit.place(grusha.id, 5, 5);
  kit.place(foe.id, 4, 5);
  kit.setEnemy(foe.id, { currentHp: 40, maxHp: 40 });
  kit.giveTurn(grusha.id);
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, reactionsUsed: [] });
  world.patch(grusha.id, { currentHp: 30, maxHp: 30, conditions: [] });
  world.say("dm", "The foe looms over Grusha.");
  world.say("player", line, world.sheet(grusha.id));
  ai.fresh();
};
const at = () => [kit.token(grusha.id).x, kit.token(grusha.id).y];

await test("The run's flourish: the GM's step out of the foe's reach is refused first, nothing moved and nothing rolled.", async () => {
  setUp("Grusha dodges and gives ground a step, axe across her body.");
  assert.deepEqual(opportunityThreats(world.campaign(), grusha.id, { x: 5, y: 5 }, [{ x: 6, y: 5 }, { x: 7, y: 5 }]).map((threat) => threat.name), [foe.displayName]);
  const first = await ai.invoke("move_token", { token: grusha.id, x: 7, y: 5 });
  const error = String(first.error ?? first.result?.error ?? "");
  assert.match(error, new RegExp(`^Moving Grusha to \\(7,5\\) leaves the reach of ${foe.displayName} \\(`), JSON.stringify(first));
  assert.deepEqual(at(), [5, 5]);
  assert.equal(world.sheet(grusha.id).currentHp, 30);
  assert.deepEqual(world.encounter().reactionsUsed, [], "the foe's reaction is unspent");
});

await test("Sent again in the same turn, the move is made and the opportunity attack lands with it.", async () => {
  const second = await ai.invoke("move_token", { token: grusha.id, x: 7, y: 5 });
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.deepEqual(at(), [7, 5]);
  assert.ok(Array.isArray(second.result.opportunityAttacks) && second.result.opportunityAttacks.length === 1, JSON.stringify(second.result));
});

await test("A step that stays inside the foe's reach is made at once.", async () => {
  setUp("Grusha circles to its flank.");
  const moved = await ai.invoke("move_token", { token: grusha.id, x: 5, y: 4 });
  assert.equal(moved.ok, true, JSON.stringify(moved));
  assert.deepEqual(at(), [5, 4]);
});

await test("A hero who disengaged is never asked: nothing would swing.", async () => {
  setUp("Grusha disengages and backs off to the wall.");
  const took = await ai.invoke("take_action", { characterId: grusha.id, action: "disengage" });
  assert.equal(took.ok, true, JSON.stringify(took));
  const moved = await ai.invoke("move_token", { token: grusha.id, x: 8, y: 5 });
  assert.equal(moved.ok, true, JSON.stringify(moved));
  assert.equal(moved.result.opportunityAttacks, undefined);
});

await finish();
