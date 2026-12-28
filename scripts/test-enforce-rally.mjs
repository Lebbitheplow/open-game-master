// Rally, run by the engine (issue 1501, step 3). A leader whose nerve held
// spends its action to call its broken side back: take_action's "rally"
// rolls each broken creature's Wisdom save again with the leader's Charisma
// in the dice, the ones that pass turn back and fight, and every creature
// the call reached is marked so that no later rally asks it again
// (src/lib/dm/rally.ts). A leader's turn that nobody plays is spent the same
// way (src/lib/dm/rally-turn.ts).
import assert from "node:assert/strict";
import { clearDice, dice, diceLog, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-rally");

// The suites' worlds field enemies of steady nerve; this one breaks them.
process.env.ENEMY_MORALE = "rolled";

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const encounters = await import("../src/lib/db/encounters.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { listLiveTurnChangeViews } = await import("../src/lib/db/turn-changes.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { autoActSkippedEnemies } = await import("../src/lib/dm/encounter-tools.ts");
const { playMonsterTurns } = await import("../src/lib/dm/delegate.ts");
const { everyFoeBroken } = await import("../src/lib/dm/morale.ts");
const { buildEncounterState } = await import("../src/lib/dm/turn-encounter-state.ts");
const { saveZones } = await import("../src/lib/dm/zone-store.ts");
const { ALL_BROKEN_LINE } = await import("../src/lib/dm/morale-logic.ts");
const { RALLY_DC } = await import("../src/lib/dm/rally-logic.ts");

const hero = world.addHero({
  name: "Kara", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});
const friend = world.addHero({
  name: "Orin", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Mace", qty: 1, equipped: true }],
});

// A captain like its followers does not show as their leader, so its rally
// is what gives it away: both heroes' passive Perception (10) meets the
// number, and the report ends with that (issue 1501, step 5,
// scripts/test-enforce-leader.mjs).
const noticed = (boss) => `${hero.name} and ${friend.name} (passive Perception) see who called: ${boss.displayName} is now marked as the leader on the party's board.`;

// A captain over the dummies: challenge 1 where theirs is 1/4, Charisma 14.
const CAPTAIN = { stats: { cr: 1, abilities: { ...DUMMY.abilities, cha: 14 } } };

// `count` dummies (AC 13, 40 hit points, Wisdom save +0, challenge 1/4) on
// an open field, the heroes far off; `patches` changes one by its place.
async function stage(count, patches = {}) {
  await kit.endFight();
  await kit.fight(count, { heroFaces: { [hero.id]: 20, [friend.id]: 18 } });
  const fielded = world.enemies();
  fielded.forEach((enemy, index) => {
    if (patches[index]) {
      kit.setEnemy(enemy.id, { ...patches[index], stats: { ...DUMMY, ...(patches[index].stats ?? {}) } });
    }
    kit.place(enemy.id, 8 + index, 7);
  });
  kit.place(hero.id, 1, 1);
  kit.place(friend.id, 1, 3);
  clearDice();
  diceLog();
  return fielded.map((enemy) => kit.enemy(enemy.id));
}

const fresh = (enemy) => encounters.getEnemy(enemy.id);
const breakNerve = (...enemies) => enemies.forEach((enemy) => encounters.setEnemyBroken(enemy.id, true));
const d20s = () => diceLog().filter((die) => die.sides === 20).length;
const hurt = async (enemy, amount) => {
  const out = await world.invoke("damage_enemy", { enemyId: enemy.id, amount, type: "bludgeoning", source: "hazard" });
  assert.equal(out.ok, true, out.error);
  return out.result;
};

// The model's call on a DM turn of the AI's own, the enemy its to play.
function aiTurn(enemy) {
  const turn = createDmTurn(world.campaignId, [], "ai");
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, legendary: { ...encounter.legendary, handoff: { turnId: turn.id, enemyIds: [enemy.id] } } });
  return turn;
}
function ai(turn, name, args) {
  const sheets = listSheets(world.campaignId);
  return dispatchAdjudication(name, JSON.stringify(args), { campaign: world.campaign(), turn, sheets, sheetsById: new Map(sheets.map((sheet) => [sheet.id, sheet])), realDiceUserIds: new Set() });
}
const aiRally = (enemy) => ai(aiTurn(enemy), "take_action", { enemyId: enemy.id, action: "rally" });
// The turn the storyteller skipped, played by the server.
function backstop(enemy) {
  // The handoff is off the encounter by the time the server plays (it is the
  // close of the turn that took it), and the pointer is on a character.
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = listSheets(world.campaignId);
  autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [enemy.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  return listRecentMessages(world.campaignId, 50).filter((message) => message.content.startsWith("Skipped enemy turns")).at(-1)?.content ?? "";
}

await test("the leader's rally rolls each broken creature's Wisdom save with its Charisma, and the ones that pass turn back", async () => {
  const [boss, a, b, c] = await stage(4, { 0: CAPTAIN });
  breakNerve(a, b);
  // 7 and 8 on the die, each with +0 of its own and +2 from the captain.
  dice(7, 8);
  const out = await aiRally(boss);
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.equal(clearDice(), 0, "two broken, two dice");
  assert.equal(out.action, "Rally");
  assert.equal(out.cost, "its action");
  assert.equal(
    out.applied,
    `Rally, DC ${RALLY_DC}, +2 for ${boss.displayName}'s Charisma. ${b.displayName} (WIS save 10) turns back and fights on. ${a.displayName} (WIS save 9) stays broken. None of them is rallied again in this fight. ${noticed(boss)}`,
  );
  assert.equal(fresh(a).broken, true);
  assert.equal(fresh(b).broken, undefined, "it turned back");
  assert.deepEqual([fresh(a).rallied, fresh(b).rallied], [true, true], "both were reached, whichever way the roll went");
  assert.deepEqual([fresh(boss).rallied, fresh(c).rallied], [undefined, undefined], "nobody else was asked");
  // On the record as rows only the GM sees, the save named as the rally's.
  const rows = kit.lastRolls(2);
  assert.deepEqual(rows.map((row) => [row.kind, row.visibility, row.dc]), [["saving_throw", "dm", RALLY_DC], ["saving_throw", "dm", RALLY_DC]]);
  assert.deepEqual(rows.map((row) => row.total).sort(), [10, 9]);
  assert.deepEqual(rows.map((row) => row.parts?.save?.say), ["rally", "rally"]);
  assert.ok(rows.every((row) => row.detail.endsWith("finding its nerve again (WIS save)")), rows[0].detail);
  // It cost the captain its action: no attack follows it this turn.
  kit.place(hero.id, 7, 7);
  const swung = await ai(aiTurn(boss), "enemy_attack", { enemyId: boss.id, targetCharacterId: hero.id });
  assert.match(String(swung.error), new RegExp(`^${boss.displayName} spent its action rallying its side this turn`), JSON.stringify(swung));
  // The one that turned back swings as ever; the one that stayed is refused.
  dice(10, 3);
  const back = await ai(aiTurn(b), "enemy_attack", { enemyId: b.id, targetCharacterId: hero.id });
  clearDice();
  assert.equal(back.error, undefined, JSON.stringify(back));
  const still = await ai(aiTurn(a), "enemy_attack", { enemyId: a.id, targetCharacterId: hero.id });
  assert.match(String(still.error), /is broken: its nerve failed/);
});

await test("a creature is rallied once in a fight, and a rally that reaches nobody spends nothing", async () => {
  const [boss, a] = await stage(3, { 0: CAPTAIN });
  breakNerve(a);
  dice(3);
  assert.equal((await aiRally(boss)).error, undefined);
  assert.equal(clearDice(), 0);
  assert.equal(fresh(a).broken, true, "5 against 10: it stays broken");
  // The next round the captain has its action again, and nobody left to call.
  kit.freshRound();
  diceLog();
  const again = await aiRally(boss);
  assert.match(String(again.error), new RegExp(`^Every broken creature on ${boss.displayName}'s side has been rallied once in this fight, and none is rallied twice\\. Nothing was spent\\.$`), JSON.stringify(again));
  assert.equal(again.refused, "rules");
  assert.equal(d20s(), 0, "no die for a refusal");
  // Its action is still its own.
  kit.place(hero.id, 7, 7);
  dice(10, 3);
  const swung = await ai(aiTurn(boss), "enemy_attack", { enemyId: boss.id, targetCharacterId: hero.id });
  clearDice();
  assert.equal(swung.error, undefined, JSON.stringify(swung));
  // With nobody broken at all there is no one to rally.
  const [chief] = await stage(3, { 0: CAPTAIN });
  const idle = await aiRally(chief);
  assert.match(String(idle.error), new RegExp(`^Nobody on ${chief.displayName}'s side is broken`), JSON.stringify(idle));
  assert.equal(idle.refused, "rules");
});

await test("the AI is held to the leader: a follower, a side of equals and a broken leader rally nobody", async () => {
  const [boss, a, b] = await stage(3, { 0: CAPTAIN });
  breakNerve(b);
  const follower = await aiRally(a);
  assert.match(String(follower.error), new RegExp(`^${a.displayName} is not its side's leader: only the leader rallies, and that is ${boss.displayName}, on its own turn\\. Nothing was spent\\.$`), JSON.stringify(follower));
  assert.equal(follower.refused, "rules");
  assert.equal(fresh(b).rallied, undefined);

  const [x, , z] = await stage(3);
  breakNerve(z);
  const equal = await aiRally(x);
  assert.match(String(equal.error), /is not its side's leader, and the side has none standing whose nerve held: nobody rallies it\./, JSON.stringify(equal));

  const [chief, m] = await stage(3, { 0: CAPTAIN });
  breakNerve(chief, m);
  const lost = await aiRally(chief);
  assert.match(String(lost.error), new RegExp(`^${chief.displayName} is broken itself: its nerve failed, so it rallies nobody\\.`), JSON.stringify(lost));
  assert.equal(lost.refused, "rules");
  assert.equal(d20s(), 0);
});

await test("the leader falling leaves nobody to rally the side, and the next highest does not take over", async () => {
  const [boss, a, b] = await stage(3, { 0: CAPTAIN, 1: { stats: { cr: 0.5 } } });
  // The second in rank holds, the last breaks; their leader is down.
  dice(15, 3);
  const fell = await hurt(boss, 100);
  clearDice();
  assert.match(fell.morale, /their leader is down/);
  assert.ok(!/rally/.test(fell.morale), fell.morale);
  assert.equal(fresh(b).broken, true);
  const out = await aiRally(a);
  assert.match(String(out.error), /is not its side's leader, and the side has none standing whose nerve held/, JSON.stringify(out));
});

await test("the blow that breaks them names the leader who can rally, once, and never one that broke itself", async () => {
  const [boss, a, b, c] = await stage(4, { 0: CAPTAIN });
  await hurt(a, 100);
  // Half are down: the captain holds on 15, the last goblin breaks on 3.
  dice(15, 3);
  const half = await hurt(b, 100);
  clearDice();
  assert.ok(half.morale.endsWith(`${boss.displayName} can rally it with its action (take_action rally).`), half.morale);
  assert.equal(fresh(c).broken, true);
  // A captain that broke with them is nobody's rallier.
  const [chief, d, e] = await stage(4, { 0: CAPTAIN });
  await hurt(d, 100);
  dice(3, 3);
  const rout = await hurt(e, 100);
  clearDice();
  assert.equal(fresh(chief).broken, true);
  assert.ok(!/rally/.test(rout.morale), rout.morale);
  assert.ok(rout.morale.endsWith(ALL_BROKEN_LINE), rout.morale);
});

await test("only a creature that can hear the call is reached: the deafened and the sleeping keep their one rally", async () => {
  const [boss, a, b, c] = await stage(4, { 0: CAPTAIN });
  breakNerve(a, b, c);
  kit.setEnemy(a.id, { conditions: ["deafened"] });
  kit.setEnemy(b.id, { conditions: ["unconscious"], conditionMeta: { unconscious: { spell: "Sleep" } } });
  dice(15);
  const out = await aiRally(boss);
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.equal(clearDice(), 0, "one hears, one die");
  assert.ok(out.applied.endsWith(`It is not rallied again in this fight. ${a.displayName} and ${b.displayName} did not hear it. ${noticed(boss)}`), out.applied);
  assert.equal(fresh(c).broken, undefined);
  assert.deepEqual([fresh(a).rallied, fresh(b).rallied, fresh(c).rallied], [undefined, undefined, true]);
  // The deafness lifts: the next round's call reaches it.
  kit.setEnemy(a.id, { conditions: [] });
  kit.freshRound();
  dice(15);
  const next = await aiRally(boss);
  assert.equal(next.error, undefined, JSON.stringify(next));
  assert.equal(clearDice(), 0);
  assert.equal(fresh(a).broken, undefined);
  // The sleeper alone is left, and it hears nothing.
  kit.freshRound();
  const none = await aiRally(boss);
  assert.match(String(none.error), new RegExp(`^No broken creature can hear ${boss.displayName} `), JSON.stringify(none));
  assert.equal(none.refused, "rules");
});

await test("Silence on the leader or on the broken creature carries no rally", async () => {
  const [boss, a] = await stage(3, { 0: CAPTAIN });
  breakNerve(a);
  const board = kit.map();
  const hush = (enemy) => {
    const at = kit.token(enemy.id);
    saveZones(board.id, [{
      id: "hush", spell: "Silence", casterId: hero.id, casterKind: "character", casterName: hero.name,
      origin: { x: at.x, y: at.y }, cells: [at.y * board.width + at.x], concentration: false, castRound: world.encounter().round, untilRound: null, slotLevel: 2, dc: null,
    }]);
  };
  for (const inside of [boss, a]) {
    hush(inside);
    diceLog();
    const out = await aiRally(boss);
    assert.match(String(out.error), new RegExp(`^No broken creature can hear ${boss.displayName} \\(deafened, asleep, or Silence on one of them\\): the rally reaches nobody\\. Nothing was spent\\.$`), `${inside.displayName} in Silence: ${JSON.stringify(out)}`);
    assert.equal(d20s(), 0);
    assert.equal(fresh(a).rallied, undefined);
  }
  saveZones(board.id, []);
  dice(15);
  assert.equal((await aiRally(boss)).error, undefined);
  assert.equal(clearDice(), 0);
  assert.equal(fresh(a).broken, undefined);
});

await test("a person at the console keeps a free hand over who calls, and the fight is no longer called over once one turns back", async () => {
  // A side of equals: the AI could rally nobody here.
  const [sergeant, a, b] = await stage(3);
  breakNerve(sergeant, a, b);
  assert.equal(everyFoeBroken(world.encounter()), true);
  const before = buildEncounterState(world.campaignId, listSheets(world.campaignId));
  assert.equal(before.allBroken, true);
  dice(15, 3);
  const out = await world.invoke("take_action", { enemyId: sergeant.id, action: "rally" });
  assert.equal(out.ok, true, out.error);
  assert.equal(clearDice(), 0);
  assert.equal(out.result.applied, `Rally, DC ${RALLY_DC}. ${a.displayName} (WIS save 15) turns back and fights on. ${b.displayName} (WIS save 3) stays broken. None of them is rallied again in this fight.`);
  // The state the storyteller reads: the word is gone from the one that
  // turned back, and so is the line that told it to end the fight.
  assert.equal(everyFoeBroken(world.encounter()), false);
  const after = buildEncounterState(world.campaignId, listSheets(world.campaignId));
  assert.equal(after.allBroken, undefined);
  assert.deepEqual(after.enemies.map((enemy) => enemy.broken === true), [true, false, true]);
});

await test("a character sent the rally is told whose action it is, and spends nothing", async () => {
  await stage(2);
  kit.giveTurn(hero.id);
  const out = await world.invoke("take_action", { characterId: hero.id, action: "rally" });
  assert.match(String(out.error), /^Rally is an enemy leader's action, calling its broken side back: send it with enemyId on that leader's turn, not characterId\. Nothing was spent\.$/, JSON.stringify(out));
  assert.notEqual(out.ok, true);
  const dodge = await world.invoke("take_action", { characterId: hero.id, action: "dodge" });
  assert.equal(dodge.ok, true, `their action was still theirs: ${dodge.error}`);
});

await test("a leader's turn nobody plays is spent rallying, and with nobody left to rally it attacks as ever", async () => {
  const [boss, a, b, c] = await stage(4, { 0: CAPTAIN });
  breakNerve(a, b);
  dice(15, 3);
  const said = backstop(boss);
  assert.equal(clearDice(), 0);
  assert.ok(said.includes(`${boss.displayName} rallies its side. ${a.displayName} turns back to fight. ${b.displayName} keeps running.`), said);
  assert.ok(!/WIS|DC/.test(said), `no numbers for the table: ${said}`);
  assert.equal(fresh(a).broken, undefined);
  assert.equal(fresh(b).broken, true);
  // A follower's unplayed turn is no rally, whoever is broken beside it.
  kit.place(hero.id, 12, 7);
  dice(10, 3);
  const follower = backstop(c);
  clearDice();
  assert.ok(!/rallies/.test(follower), follower);
  // Next round each broken one has had its rally: the captain swings.
  kit.freshRound();
  kit.place(hero.id, 7, 7);
  dice(10, 3);
  const swung = backstop(boss);
  clearDice();
  assert.ok(!/rallies/.test(swung), swung);
  assert.match(swung, new RegExp(`${boss.displayName}.*${hero.name}`), swung);
});

await test("the console's run-the-monsters pass rallies for the leader before any model is asked", async () => {
  const [boss, a, b] = await stage(3, { 0: CAPTAIN });
  breakNerve(a, b);
  // Both fail, so each still runs on its own turn of the same pass.
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, legendary: { ...encounter.legendary, due: [boss.id, a.id, b.id] } });
  dice(3, 3);
  const outcome = await playMonsterTurns(world.campaign());
  clearDice();
  assert.ok(outcome.notes.includes(`${boss.displayName} rallies its side. ${a.displayName} and ${b.displayName} keep running.`), JSON.stringify(outcome));
  assert.deepEqual([fresh(a).rallied, fresh(b).rallied], [true, true]);
});

await test("a rally goes back with the turn that made it", async () => {
  const [sergeant, a] = await stage(2);
  breakNerve(a);
  dice(15);
  const out = await world.invoke("take_action", { enemyId: sergeant.id, action: "rally" });
  assert.equal(out.ok, true, out.error);
  clearDice();
  assert.deepEqual([fresh(a).broken, fresh(a).rallied], [undefined, true]);
  const turnId = listLiveTurnChangeViews(world.campaignId).filter((change) => change.kind === "fight").at(-1)?.turnId;
  assert.ok(turnId, "the turn kept the rows it changed");
  world.signIn(world.owner);
  const handler = await world.route("campaigns/[campaignId]/audit/revert-turn");
  const response = await handler.POST(
    new Request("http://test/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turnId, confirm: true }) }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json().catch(() => ({}))));
  assert.deepEqual([fresh(a).broken, fresh(a).rallied], [true, undefined], "broken again, and its one rally its own again");
});

await test("with morale held steady nobody breaks, so an unplayed leader's turn throws no die for a rally", async () => {
  process.env.ENEMY_MORALE = "steady";
  try {
    const [boss, a] = await stage(3, { 0: CAPTAIN });
    await hurt(a, 100);
    kit.place(hero.id, 7, 7);
    diceLog();
    dice(10, 3);
    const said = backstop(boss);
    assert.equal(clearDice(), 0, "the attack's two dice and no more");
    assert.ok(!/rallies/.test(said), said);
    assert.equal(diceLog().filter((die) => die.sides === 20).length, 1, "one d20: the swing");
  } finally {
    process.env.ENEMY_MORALE = "rolled";
  }
});

world.close();
finish();
