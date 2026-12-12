// A creature's attack at what a character left on the board is made from
// where the attack reaches, as its attack at anyone is.
//
// An Echo Knight's echo and the body a projected spirit left are prop tokens
// and no combatants, so enemy_attack hands them to their own strikes
// (mt-fb-echo.ts enemyStrikesEcho, spirit-projection.ts enemyStrikesBody).
// Those rolled the swing from wherever the creature stood: a goblin 60 feet
// off clubbed the body, and destroyed the echo, without taking a step. Both
// now get there first by the one walk every attack makes
// (enemy-prop-approach.ts approachProp over enemy-approach.ts
// approachTarget). Each case runs the real enemy_attack call on an open
// floor, the board 5 feet a square, the creature's speed 30 feet:
//
//   - a club 25 feet from the body or the echo walks in beside it and
//     swings, the result saying where it moved to; beside the body its hit
//     is a critical (SRD 5.1, Unconscious: "within 5 feet");
//   - a club 65 feet off walks its 30 feet and is refused: no die is rolled,
//     no roll is stored, the warlock keeps their hit points and the echo
//     stands, and the action is not spent (set beside it with its movement
//     back, the same creature swings);
//   - a shortbow 65 feet off shoots from where it stands, inside its range,
//     and its hit on the body from there is no critical;
//   - a club already beside the body does not move and its hit is a
//     critical.
//
// Every stat block here is written out and set by hand, and every class and
// feature is one the bundled rules know, so the suite reads the same with
// and without a content pack.

import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-prop-strike-reach");

const { getDatabase } = await import("../src/lib/db/core.ts");
const { listTokens } = await import("../src/lib/db/battle-maps.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");

const BOW = { name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing", mode: "ranged", range: { normal: 80, long: 320 } };

// A table of its own for each case: one hero at (1,5) with 300 hit points,
// and one goblin with the dummy's numbers (a club at +4 for 1d6+2, speed 30
// feet) or the attacks the case gives it, on an open floor. `leave`: the
// feature the hero spends to leave a prop behind, which is then set on
// (1,5) while the hero steps away to (1,1).
async function table(sheet, leave, attacks = DUMMY.attacks, block = {}) {
  const world = await openWorld();
  const kit = await combatKit(world);
  const hero = world.addHero({ maxHp: 300, proficiencies: TRAINED, ...sheet });
  await world.beginFight([{ monster: "goblin", name: "Goblin" }], { heroFaces: { [hero.id]: 19 } });
  const goblin = kit.setEnemy(world.enemies()[0].id, { ac: 12, maxHp: 400, currentHp: 400, stats: { ...DUMMY, attacks, ...block } });
  const board = kit.openField();
  assert.ok(board.width >= 16, `the board is ${board.width} squares wide, too narrow for a creature 65 feet off`);
  kit.scatter();
  kit.giveTurn(hero.id);
  kit.freshRound();
  kit.place(hero.id, 1, 5);
  world.clearDice();
  const spent = await world.invoke("use_resource", { characterId: hero.id, resource: leave });
  assert.equal(spent.ok, true, `${leave} refused: ${spent.error}`);
  const prop = listTokens(board.id).find((token) => token.kind === "prop");
  assert.ok(prop, `${leave} left no prop token on the board`);
  kit.place(prop.refId, 1, 5);
  kit.place(hero.id, 1, 1);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
  return { world, kit, hero, goblin, prop };
}

// The goblin's attack at the prop on its own turn from a square, with its
// dice named: every face named is rolled and no other die is.
async function strikeFrom(t, x, y, faces, { sameAction = false } = {}) {
  const { world, kit, goblin, prop } = t;
  kit.place(goblin.id, x, y);
  kit.enemyTurn(goblin.id);
  if (!sameAction) {
    kit.freshRound();
  }
  world.clearDice();
  world.diceLog();
  world.dice(...faces);
  const out = await world.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: prop.name });
  const unused = world.clearDice();
  const free = world.diceLog().filter((die) => !die.forced);
  assert.equal(unused, 0, `${unused} of the dice named were not rolled: ${JSON.stringify(out)}`);
  assert.equal(free.length, 0, `dice the case did not name were rolled: ${free.map((die) => `d${die.sides}`).join(", ")}`);
  // A call that went through answers under "result"; a refusal is the answer.
  return out.result ?? out;
}

const rolls = (world) => listRecentRolls(world.campaignId, 200);
const at = (t) => {
  const token = t.kit.token(t.goblin.id);
  return [token.x, token.y];
};

// A warlock of The Undead, who projects their spirit from 14th level: AC 14,
// and a projected spirit halves a club's or an arrow's damage.
const warlock = { name: "Aria", class: "warlock", subclass: "The Undead", level: 20, abilities: { cha: 16 }, ac: 14, acOverride: true };
const body = (attacks) => table(warlock, "Spirit Projection", attacks);
// An Echo Knight of 5th level: the echo's AC is 14 + 3.
const knight = { name: "Aria", class: "fighter", subclass: "Echo Knight", level: 5, abilities: { str: 16 } };
const echo = (attacks, block) => table(knight, "Manifest Echo", attacks, block);
// A scout's choice of routine: two melee attacks or two ranged ones.
const CLUB_OR_BOW = [[...DUMMY.attacks, BOW], { routines: [[{ attack: DUMMY.attacks[0].name, count: 2 }], [{ attack: "Shortbow", count: 2 }]] }];

// ---- the body a projected spirit left ----

await test("a club 25 feet from the body walks in beside it and swings: the result says where it moved to, and from beside the unconscious body its hit is a critical", async () => {
  const t = await body();
  // Two d20 keeping the 12 (16 through AC 14), the club's d6 twice, then
  // the d20 that keeps the projection up through the damage.
  const out = await strikeFrom(t, 6, 5, [3, 12, 4, 4, 20]);
  assert.equal(out.hit, true, JSON.stringify(out));
  assert.deepEqual(at(t), [2, 5], "it stopped on the first square its club reaches from");
  assert.equal(out.movedTo, "(2,5)");
  assert.equal(out.critical, true);
  assert.equal(out.applied, "Goblin's Club (16) hits Aria's body (AC 14), a critical hit on the unconscious body: 10 bludgeoning damage to Aria.");
  assert.equal(t.world.sheet(t.hero.id).currentHp, 300 - 5);
});

await test("a club 65 feet from the body walks its 30 feet and is refused: no die is rolled, no roll is stored, the warlock is unhurt, and its action is not spent", async () => {
  const t = await body();
  const out = await strikeFrom(t, 14, 5, []);
  assert.equal(out.error, "Goblin is 35 ft from Aria's body and cannot reach them this turn; it moved to (8,5). Use a ranged option, a different target, or another action.");
  assert.equal(out.refused, "rules");
  // Why, as the engine tags a refused attack for the table's line.
  assert.deepEqual(out.why, { stop: "reach", movedTo: "(8,5)" });
  assert.deepEqual(at(t), [8, 5]);
  assert.equal(rolls(t.world).length, 0, "no roll is stored");
  assert.equal(t.world.sheet(t.hero.id).currentHp, 300);
  // Set beside the body with its movement back and no new round: it swings.
  const after = await strikeFrom(t, 2, 5, [3, 12, 4, 4, 20], { sameAction: true });
  assert.equal(after.hit, true, `the refused attack spent the action: ${JSON.stringify(after)}`);
});

await test("a shortbow 65 feet from the body shoots from where it stands, inside its range: it does not walk, and its hit from there is no critical", async () => {
  const t = await body([BOW]);
  const out = await strikeFrom(t, 14, 5, [3, 12, 4, 20]);
  assert.equal(out.hit, true, JSON.stringify(out));
  assert.deepEqual(at(t), [14, 5]);
  assert.equal(out.movedTo, undefined);
  assert.equal(out.critical, false);
  assert.equal(out.applied, "Goblin's Shortbow (16) hits Aria's body (AC 14): 6 piercing damage to Aria.");
  assert.equal(t.world.sheet(t.hero.id).currentHp, 300 - 3);
});

await test("a club already beside the body does not move, and its hit is a critical", async () => {
  const t = await body();
  const out = await strikeFrom(t, 1, 6, [3, 12, 4, 4, 20]);
  assert.equal(out.hit, true, JSON.stringify(out));
  assert.deepEqual(at(t), [1, 6]);
  assert.equal(out.movedTo, undefined);
  assert.equal(out.critical, true);
  assert.equal(t.world.sheet(t.hero.id).currentHp, 300 - 5);
});

// ---- a knight's echo ----

await test("a club 25 feet from the echo walks in beside it and destroys it: the result says where it moved to", async () => {
  const t = await echo();
  // The club's d20: a 15 is 19 through AC 17. A hit rolls no damage.
  const out = await strikeFrom(t, 6, 5, [15]);
  assert.equal(out.hit, true, JSON.stringify(out));
  assert.deepEqual(at(t), [2, 5]);
  assert.equal(out.movedTo, "(2,5)");
  assert.equal(out.applied, "Goblin's Club (19) hits Aria's echo (AC 17, 1 hit point) and destroys it.");
  assert.equal(t.kit.token(t.prop.refId), null, "the echo is off the board");
});

await test("a club 65 feet from the echo walks its 30 feet and is refused: no die is rolled, no roll is stored, the echo stands, and its action is not spent", async () => {
  const t = await echo();
  const out = await strikeFrom(t, 14, 5, []);
  assert.equal(out.error, "Goblin is 35 ft from Aria's echo and cannot reach them this turn; it moved to (8,5). Use a ranged option, a different target, or another action.");
  assert.equal(out.refused, "rules");
  // Why, as the engine tags a refused attack for the table's line.
  assert.deepEqual(out.why, { stop: "reach", movedTo: "(8,5)" });
  assert.deepEqual(at(t), [8, 5]);
  assert.equal(rolls(t.world).length, 0, "no roll is stored");
  assert.ok(t.kit.token(t.prop.refId), "the echo still stands");
  const after = await strikeFrom(t, 2, 5, [15], { sameAction: true });
  assert.equal(after.hit, true, `the refused attack spent the action: ${JSON.stringify(after)}`);
});

await test("a shortbow 65 feet from the echo shoots from where it stands, inside its range, and destroys it", async () => {
  const t = await echo([BOW]);
  const out = await strikeFrom(t, 14, 5, [15]);
  assert.equal(out.hit, true, JSON.stringify(out));
  assert.deepEqual(at(t), [14, 5]);
  assert.equal(out.movedTo, undefined);
  assert.equal(t.kit.token(t.prop.refId), null, "the echo is off the board");
});

// A call that names no attack leads with what enemy_attack would: of a
// club routine and a bow routine, the one that lands from here.
await test("named no attack, a creature of a club routine and a bow routine shoots the echo from 65 feet, and clubs it from beside it", async () => {
  const far = await echo(...CLUB_OR_BOW);
  const shot = await strikeFrom(far, 14, 5, [15]);
  assert.equal(shot.hit, true, JSON.stringify(shot));
  assert.deepEqual(at(far), [14, 5], "it shot from where it stood");
  assert.match(shot.applied, /^Goblin's Shortbow \(19\) hits/);
  const near = await echo(...CLUB_OR_BOW);
  const clubbed = await strikeFrom(near, 1, 6, [15]);
  assert.match(clubbed.applied ?? "", new RegExp(`^Goblin's ${DUMMY.attacks[0].name} \\(19\\) hits`), JSON.stringify(clubbed));
});

await test("a club already beside the echo does not move and destroys it", async () => {
  const t = await echo();
  const out = await strikeFrom(t, 1, 6, [15]);
  assert.equal(out.hit, true, JSON.stringify(out));
  assert.deepEqual(at(t), [1, 6]);
  assert.equal(out.movedTo, undefined);
  assert.equal(t.kit.token(t.prop.refId), null, "the echo is off the board");
});

await finish();
