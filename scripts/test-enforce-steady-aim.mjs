// Steady Aim (src/lib/dm/steady-aim.ts): a rogue of level 3 who has not
// moved this turn spends the bonus action, has advantage on their next attack
// roll this turn, and stands at speed 0 until the turn ends. Driven through
// take_action, the attack, the move and the turn's end, and the Hand's card.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-steady-aim");
const { deriveHand } = await import("../src/lib/battlemap/hand.ts");
const { directCardCall, messageIntentSchema } = await import("../src/lib/dm/intent-logic.ts");
const { ownSquareFacts } = await import("../src/lib/battlemap/view-tactics.ts");
const { pcMoveBudget } = await import("../src/lib/battlemap/view.ts");

const AIM = "steady aim";
const STILL = "steady aim (speed 0)";

// A rogue of this level with a shortbow on their own turn, a goblin 20 feet off.
async function stage({ level = 3, className = "rogue" } = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  const kit = await combatKit(world);
  const rogue = world.addHero({ name: "Vex", class: className, level, abilities: { dex: 16 }, proficiencies: TRAINED, equipment: [{ name: "Shortbow", qty: 1 }, { name: "Arrow", qty: 20 }] });
  const friend = world.addHero({ name: "Brom", class: "fighter", level: 3, abilities: { str: 16 }, proficiencies: TRAINED });
  await kit.fight(1, { heroFaces: { [rogue.id]: 20, [friend.id]: 2 } });
  const [goblin] = world.enemies();
  kit.setEnemy(goblin.id, { ac: 12, maxHp: 80, currentHp: 80, stats: { ...DUMMY } });
  kit.openField();
  kit.place(rogue.id, 5, 5);
  kit.place(friend.id, 12, 12);
  kit.place(goblin.id, 9, 5);
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, turnIndex: encounter.order.findIndex((slot) => slot.characterId === rogue.id), turnBudget: null });
  return {
    world, kit, rogue, friend, goblin,
    aim: (id = rogue.id, more = {}) => world.invoke("take_action", { characterId: id, action: "steady_aim", ...more }),
    holds: (name) => world.sheet(rogue.id).conditions.includes(name),
    tiles: () => pcMoveBudget(world.campaignId, world.encounter(), kit.map(), world.sheet(rogue.id), kit.token(rogue.id)).tiles,
  };
}

await test("a rogue who has not moved spends the bonus action, and keeps the action", async () => {
  const { world, rogue, aim, holds } = await stage();
  const out = await aim();
  assert.equal(out.ok, true, out.error);
  assert.ok(holds(AIM) && holds(STILL));
  assert.equal(world.encounter().turnBudget.bonusUsed, true);
  const second = await world.invoke("take_action", { characterId: rogue.id, action: "hide", bonus: true });
  assert.notEqual(second.ok, true, "the bonus action is gone");
  const dodge = await world.invoke("take_action", { characterId: rogue.id, action: "dodge" });
  assert.equal(dodge.ok, true, dodge.error);
});

await test("the next attack has advantage and takes Sneak Attack alone; a second roll has none", async () => {
  const { kit, rogue, goblin, aim, holds, tiles } = await stage();
  assert.equal((await aim()).ok, true);
  const swing = await kit.swing(rogue.id, goblin.id, [4, 17, 3, 3, 3], { weapon: "Shortbow" });
  assert.equal(swing.ok, true, swing.error);
  assert.match(swing.toHit.expression, /^2d20kh1/);
  assert.ok(JSON.stringify(swing).includes("Sneak Attack"), "advantage opens Sneak Attack with no ally beside the goblin");
  assert.ok(!holds(AIM), "the attack used it");
  assert.ok(holds(STILL), "the rogue still stands where they aimed");
  assert.equal(tiles(), 0);
});

await test("a miss spends the advantage too", async () => {
  const { kit, rogue, goblin, aim, holds } = await stage();
  await aim();
  const swing = await kit.swing(rogue.id, goblin.id, [2, 3], { weapon: "Shortbow" });
  assert.match(swing.toHit.expression, /^2d20kh1/);
  assert.ok(!holds(AIM) && holds(STILL));
});

await test("their speed is 0: no walk and no Dash, until the turn ends and takes both conditions", async () => {
  const { world, kit, rogue, aim, holds, tiles } = await stage();
  assert.ok(tiles() > 0);
  await aim();
  assert.equal(tiles(), 0);
  const walk = await world.invoke("move_token", { token: rogue.id, x: 6, y: 5 });
  assert.notEqual(walk.ok, true, "walked at speed 0");
  const dash = await world.invoke("take_action", { characterId: rogue.id, action: "dash" });
  assert.equal(dash.refused, "rules", dash.error ?? "dashed at speed 0");
  kit.endTurn(world.sheet(rogue.id).userId);
  assert.ok(!holds(AIM) && !holds(STILL), "both end with this turn, not with the next");
});

await test("a rogue who has walked this turn is refused, and nothing is spent", async () => {
  const { world, kit, rogue, aim, holds } = await stage();
  kit.place(rogue.id, 5, 5, 1);
  const out = await aim();
  assert.equal(out.refused, "rules", out.error ?? "it aimed");
  assert.ok(!holds(AIM) && !holds(STILL));
  assert.ok(!world.encounter().turnBudget?.bonusUsed);
});

await test("a level 2 rogue, another class and a rogue off their turn are refused", async () => {
  const young = await stage({ level: 2 });
  assert.equal((await young.aim()).refused, "rules");
  const fighter = await stage({ className: "fighter" });
  assert.equal((await fighter.aim()).refused, "rules");
  const off = await stage();
  const encounter = off.world.encounter();
  off.kit.saveEncounter({ ...encounter, turnIndex: encounter.order.findIndex((slot) => slot.characterId === off.friend.id) });
  assert.notEqual((await off.aim()).ok, true);
  assert.ok(!off.holds(AIM));
});

await test("a stunned rogue takes none", async () => {
  const { world, rogue, aim, holds } = await stage();
  world.patch(rogue.id, { conditions: ["stunned"] });
  assert.notEqual((await aim()).ok, true);
  assert.ok(!holds(AIM) && !world.encounter().turnBudget?.bonusUsed);
});

await test("an enemy has none", async () => {
  const { world, goblin } = await stage();
  assert.notEqual((await world.invoke("take_action", { enemyId: goblin.id, action: "steady_aim" })).ok, true);
});

await test("the Hand deals the card to a rogue of level 3, shut once they walk, and it plays take_action", async () => {
  const { world, kit, rogue, friend } = await stage();
  const card = (id, options = {}) => deriveHand(world.sheet(id), undefined, options).find((entry) => entry.id === "basic:steady-aim");
  assert.equal(card(friend.id), undefined);
  assert.equal(card(rogue.id, { steadyAim: false }), undefined, "no card from a host that does not resolve it");
  const facts = () => ownSquareFacts(world.campaignId, world.encounter(), world.sheet(rogue.id));
  assert.equal(card(rogue.id, { board: facts() }).disabled, null);
  assert.equal(card(rogue.id).cost, "bonus");
  kit.place(rogue.id, 5, 5, 2);
  assert.match(card(rogue.id, { board: facts() }).disabled, /already moved this turn/);
  const intent = messageIntentSchema.parse(card(rogue.id).intent);
  assert.deepEqual(directCardCall(intent, rogue.id, { inFight: true }), { name: "take_action", args: { characterId: rogue.id, action: "steady_aim" } });
});

finish();
