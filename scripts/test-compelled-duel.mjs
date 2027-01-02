// Compelled Duel stood among the spells a table narrates: its card asked for
// no creature, and neither the Wisdom save nor the disadvantage on attacks at
// anyone but the caster was the engine's.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-compelled-duel");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const model = await fakeModel();
model.pointAt(world);
const kit = await combatKit(world);
const { deriveHand } = await import("../src/lib/battlemap/hand.ts");
const { handReady, intentBody } = await import("../src/lib/battlemap/hand-play.ts");
const { goadedAway } = await import("../src/lib/dm/goaded.ts");
const { duelTurnEnd } = await import("../src/lib/dm/compelled-duel.ts");
const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
const { walkCharacter } = await import("../src/lib/dm/token-rules.ts");
const moveRoute = await import("../src/app/api/campaigns/[campaignId]/battle-map/move/route.ts");
const { breakConcentration } = await import("../src/lib/dm/concentration.ts");

const paladin = world.addHero({
  name: "Perrin", class: "paladin", level: 5, maxHp: 44, abilities: { str: 16, cha: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }],
  spellcasting: { ability: "cha", slots: { 1: { max: 20, used: 0 } }, known: [], prepared: ["Compelled Duel"], cantrips: [] },
});
const friend = world.addHero({ name: "Wren", class: "rogue", level: 5, maxHp: 33 });
const enemy = (id) => world.enemies().find((entry) => entry.id === id);

async function stage() {
  await kit.endFight();
  await kit.fight(2);
  const enemies = world.enemies();
  kit.place(paladin.id, 5, 5);
  kit.place(friend.id, 6, 5);
  enemies.forEach((foe, index) => kit.place(foe.id, 5 + index, 7));
  kit.giveTurn(paladin.id);
  const card = deriveHand(world.sheet(paladin.id), { myTurn: true, actionUsed: false, bonusUsed: false, reactionUsed: false, attacksMade: 0 }).find((entry) => entry.name === "Compelled Duel");
  return { card, foes: enemies.map((foe) => ({ id: foe.id, name: foe.displayName, kind: "enemy" })) };
}

await test("its card asks for an enemy, and the one picked is goaded by the caster when it fails the save", async () => {
  const { card, foes } = await stage();
  assert.equal(card.target, "enemy");
  assert.equal(card.cost, "bonus");
  assert.equal(handReady(card, null), false, "it waits for a target");
  world.dice(1);
  model.script([reply({ text: "The second dummy turns to face Perrin." })]);
  await model.turn(world, "Perrin casts Compelled Duel.", paladin.id, paladin.userId, { intent: intentBody(card, foes[1]) });
  const held = enemy(foes[1].id);
  assert.ok(held.conditions.includes("goaded"), JSON.stringify(held.conditions));
  assert.equal(goadedAway(held, friend.id), paladin.id, "an attack at anyone else is made at disadvantage");
  assert.equal(goadedAway(held, paladin.id), null, "one at the caster is not");
  assert.deepEqual(enemy(foes[0].id).conditions, []);
  assert.equal(world.sheet(paladin.id).concentratingOn, "Compelled Duel");
});

await test("a creature that makes the save is not goaded", async () => {
  const { foes } = await stage();
  world.dice(20);
  await world.invoke("cast_at_enemy", { characterId: paladin.id, spell: "Compelled Duel", targetEnemyId: foes[0].id });
  assert.deepEqual(enemy(foes[0].id).conditions, []);
});

await test("the goad ends with the caster's concentration", async () => {
  const { foes } = await stage();
  world.dice(1);
  await world.invoke("cast_at_enemy", { characterId: paladin.id, spell: "Compelled Duel", targetEnemyId: foes[0].id });
  assert.ok(enemy(foes[0].id).conditions.includes("goaded"));
  breakConcentration(world.campaign(), null, paladin.id, "the test ends it");
  assert.deepEqual(enemy(foes[0].id).conditions, []);
});

// The rest of the spell's text: what its caster does to end it, and the save
// its creature makes to walk away. All of it was left to the table.
async function duel() {
  const { foes } = await stage();
  world.dice(1);
  await world.invoke("cast_at_enemy", { characterId: paladin.id, spell: "Compelled Duel", targetEnemyId: foes[0].id });
  assert.ok(enemy(foes[0].id).conditions.includes("goaded"));
  return foes;
}
const holds = (foes) => enemy(foes[0].id).conditions.includes("goaded") && world.sheet(paladin.id).concentratingOn === "Compelled Duel";

await test("an attack at the foe of the duel keeps it, and one at anyone else ends it", async () => {
  const foes = await duel();
  kit.place(paladin.id, 5, 6);
  world.dice(10, 4);
  await kit.attack(paladin.id, foes[0].id, { weapon: "Longsword" });
  assert.ok(holds(foes), "her own foe");
  kit.giveTurn(paladin.id);
  world.dice(10, 4);
  const out = await kit.attack(paladin.id, foes[1].id, { weapon: "Longsword" });
  assert.ok(!holds(foes), JSON.stringify(out));
  assert.match(JSON.stringify(out), /Compelled Duel ends: Perrin turned on someone other than/);
  assert.equal(world.sheet(paladin.id).concentratingOn ?? null, null);
});

await test("a friend's attack on someone else does not end it", async () => {
  const foes = await duel();
  kit.place(friend.id, 7, 6);
  kit.giveTurn(friend.id);
  world.dice(10, 4);
  await kit.attack(friend.id, foes[1].id, {});
  assert.ok(holds(foes));
});

await test("a turn of the caster's that ends more than 30 feet from the foe ends it; one within does not", async () => {
  const foes = await duel();
  kit.place(paladin.id, 5, 13);
  assert.deepEqual(duelTurnEnd(world.campaign(), [paladin.id]), [], "30 feet");
  kit.place(paladin.id, 5, 14);
  assert.match(duelTurnEnd(world.campaign(), [paladin.id]).join(), /more than 30 feet/);
  assert.ok(!holds(foes));
});

await test("the foe saves once a turn to walk more than 30 feet away: a failure keeps it there, a success lets it go", async () => {
  const foes = await duel();
  const walk = (y) => world.invoke("move_token", { token: foes[0].id, x: 5, y });
  const at = () => kit.token(foes[0].id).y;
  kit.enemyTurn(foes[0].id);
  kit.place(foes[0].id, 5, 10);
  world.dice(1);
  assert.match((await walk(13)).error ?? "", /held in a duel by Perrin \(WIS save/);
  assert.equal(at(), 10);
  world.dice(20);
  assert.match((await walk(13)).error ?? "", /held in a duel by Perrin and cannot/, "the turn's one save stands");
  assert.ok(!(await walk(11)).error, "within 30 feet it goes where it likes");
  const second = await duel();
  kit.enemyTurn(second[0].id);
  kit.place(second[0].id, 5, 10);
  world.dice(20);
  const gone = await world.invoke("move_token", { token: second[0].id, x: 5, y: 13 });
  assert.ok(!gone.error, JSON.stringify(gone));
  assert.ok(enemy(second[0].id).conditions.includes("goaded"), "goaded all the same");
});

// A character fighting on the other side is held as a creature is, by
// whichever door they walk through: their own turn on the board, a jump, and
// the walk the GM makes for a companion.
async function turncoatDuel(y = 10) {
  await stage();
  world.patch(friend.id, { conditions: [], conditionMeta: {}, currentHp: 33 });
  moveToSide(world.campaign(), friend.id, "foe", { quiet: true });
  world.dice(1);
  const cast = await world.invoke("cast_at_enemy", { characterId: paladin.id, spell: "Compelled Duel", targetEnemyId: friend.id });
  assert.ok(world.sheet(friend.id).conditions.includes("goaded"), JSON.stringify(cast));
  kit.place(friend.id, 5, y);
  kit.giveTurn(friend.id);
  world.signIn({ id: world.sheet(friend.id).userId });
}
const onBoard = async (to) => {
  const answer = await moveRoute.POST(
    new Request(`http://ogm.test/api/campaigns/${world.campaignId}/battle-map/move`, { method: "POST", body: JSON.stringify(to) }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  return { status: answer.status, ...(await answer.json()) };
};
const wrenAt = () => kit.token(friend.id).y;

await test("a character fighting as a foe saves to walk out of the duel on the board: a failure keeps them, once for the turn", async () => {
  await turncoatDuel();
  world.dice(1);
  const refused = await onBoard({ x: 5, y: 13 });
  assert.equal(refused.status, 409);
  assert.match(refused.error, /Wren is held in a duel by Perrin \(WIS save -?\d+ vs DC 14\) and cannot move more than 30 feet from Perrin this turn/);
  assert.equal(wrenAt(), 10);
  world.dice(20);
  assert.match((await onBoard({ x: 5, y: 13 })).error, /held in a duel by Perrin and cannot/, "the turn's one save stands");
  const jump = await onBoard({ x: 5, y: 12, jump: true });
  assert.ok(!/duel/.test(jump.error ?? ""), "a jump within 30 feet is not the duel's business");
  assert.equal((await onBoard({ x: 5, y: 11 })).status, 200, "within 30 feet they go where they like");
});

await test("one who makes the save walks away, goaded still", async () => {
  await turncoatDuel();
  world.dice(20);
  const gone = await onBoard({ x: 5, y: 13 });
  assert.equal(gone.status, 200, gone.error);
  assert.equal(wrenAt(), 13);
  assert.ok(world.sheet(friend.id).conditions.includes("goaded"));
});

await test("a jump away asks the same save", async () => {
  await turncoatDuel(11);
  world.dice(1);
  const refused = await onBoard({ x: 5, y: 12, jump: true });
  assert.match(refused.error, /held in a duel by Perrin/);
  assert.equal(wrenAt(), 11);
});

await test("a walk the GM makes for them asks it, a walk only weighed up does not, and a push moves them regardless", async () => {
  await turncoatDuel();
  const walk = (options) => walkCharacter(world.campaign(), world.encounter(), kit.map(), world.sheet(friend.id), kit.token(friend.id), { x: 5, y: 13 }, options);
  world.dice(1);
  assert.ok(!walk({ dryRun: true }).error);
  assert.equal(world.sheet(friend.id).conditionMeta.goaded.duelSave, undefined, "nothing rolled");
  assert.match(walk({}).error, /held in a duel by Perrin \(WIS save/);
  assert.equal(wrenAt(), 10);
  kit.giveTurn(paladin.id);
  const pushed = await world.invoke("move_token", { token: friend.id, x: 5, y: 13, forced: true });
  assert.ok(!pushed.error && !pushed.result?.error, JSON.stringify(pushed));
  assert.equal(wrenAt(), 13);
});

await test("their attack at anyone but the caster is made at disadvantage, and one at the caster is not", async () => {
  await turncoatDuel(6);
  const third = world.enemies()[0];
  // The dummy has been won over to the party's side, for Wren to strike at.
  moveToSide(world.campaign(), third.id, "party", { quiet: true });
  kit.place(third.id, 6, 6);
  world.dice(18, 2, 4);
  const aside = await kit.attack(friend.id, third.id, {});
  assert.match(JSON.stringify(aside), /goaded: disadvantage/);
  kit.giveTurn(friend.id);
  world.dice(18, 4);
  const faced = await kit.attack(friend.id, paladin.id, {});
  assert.ok(!/goaded: disadvantage/.test(JSON.stringify(faced)), JSON.stringify(faced));
});

model.close();
world.close();
await finish();
