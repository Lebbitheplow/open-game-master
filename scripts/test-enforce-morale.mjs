// Morale, run by the engine (issue 1501, step 1). The damage code spots the
// moment a side's nerve is tested (its leader down, half of it down, its
// last creature badly hurt), rolls each survivor's Wisdom save itself, and
// marks the ones that fail broken (src/lib/dm/morale.ts). A broken creature
// makes no attack on the AI's word, and a turn nobody plays for it is spent
// getting away (src/lib/dm/morale-turn.ts).
import assert from "node:assert/strict";
import { clearDice, dice, diceLog, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-morale");

// The suites' worlds field enemies of steady nerve; this one is about the
// save.
process.env.ENEMY_MORALE = "rolled";

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const encounters = await import("../src/lib/db/encounters.ts");
const { getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { advanceAfterTurn, autoActSkippedEnemies } = await import("../src/lib/dm/encounter-tools.ts");
const { everyFoeBroken } = await import("../src/lib/dm/morale.ts");
const { ALL_BROKEN_LINE, MORALE_DC, MORALE_DC_LEADER_FELL } = await import("../src/lib/dm/morale-logic.ts");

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
// Harm that is no attack: the damage code alone, with no die of its own.
const hurt = async (enemy, amount) => {
  const out = await world.invoke("damage_enemy", { enemyId: enemy.id, amount, type: "bludgeoning", source: "hazard" });
  assert.equal(out.ok, true, out.error);
  return out.result;
};
const d20s = () => diceLog().filter((die) => die.sides === 20).length;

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
// The turn the storyteller skipped, played by the server.
function backstop(enemy) {
  // The handoff is off the encounter by the time the server plays (it is the
  // close of the turn that took it), and the pointer is on a character.
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = listSheets(world.campaignId);
  autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [enemy.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  return listRecentMessages(world.campaignId, 50).filter((message) => message.content.startsWith("Skipped enemy turns")).at(-1)?.content ?? "";
}

await test("the fall that leaves half the side down rolls each survivor's Wisdom save, and the ones that fail break", async () => {
  const [a, b, c, d] = await stage(4);
  const first = await hurt(a, 100);
  assert.equal(first.dead, true);
  assert.equal(first.morale, undefined, "one of four is not half");
  assert.equal(d20s(), 0, "and no save was rolled");
  // The third rolls 3 and the fourth 15, each with +0, against DC 10.
  dice(3, 15);
  const second = await hurt(b, 100);
  assert.match(second.morale, new RegExp(`^Morale, DC ${MORALE_DC}: half of them are down\\.`), second.morale);
  assert.match(second.morale, new RegExp(`${c.displayName} \\(WIS save 3\\) breaks`), second.morale);
  assert.match(second.morale, new RegExp(`${d.displayName} \\(WIS save 15\\) holds and fights on`), second.morale);
  assert.equal(clearDice(), 0, "two saves, two dice");
  assert.equal(fresh(c).broken, true);
  assert.equal(fresh(d).broken, undefined);
  assert.equal(everyFoeBroken(world.encounter()), false, "one still fights");
  // The one that held is not asked again when the next blow crosses nothing.
  diceLog();
  const third = await hurt(d, 5);
  assert.equal(third.morale, undefined);
  assert.equal(d20s(), 0);
});

await test("the leader is the highest challenge rating, and its fall is the harder save", async () => {
  const [boss, a, b] = await stage(3, { 0: { stats: { cr: 1 } } });
  // One of three down is not half: only the leader's fall tests them.
  dice(14, 15);
  const out = await hurt(boss, 100);
  assert.match(out.morale, new RegExp(`^Morale, DC ${MORALE_DC_LEADER_FELL}: their leader is down\\.`), out.morale);
  assert.equal(fresh(a).broken, true, "14 holds against 10, and breaks against 15");
  assert.equal(fresh(b).broken, undefined);
  assert.equal(clearDice(), 0);
});

await test("a side of equals has no leader: the first of three to fall tests nobody", async () => {
  const [a] = await stage(3);
  const out = await hurt(a, 100);
  assert.equal(out.morale, undefined);
  assert.equal(d20s(), 0);
});

await test("the last creature standing is tested as a blow takes it to a quarter of its own hit points", async () => {
  const [ogre] = await stage(1);
  // 40 hit points: 11 is over a quarter, 10 is the line.
  assert.equal((await hurt(ogre, 29)).morale, undefined);
  assert.equal(d20s(), 0);
  dice(4);
  const out = await hurt(ogre, 1);
  assert.match(out.morale, new RegExp(`^Morale, DC ${MORALE_DC}: it is badly hurt and alone\\.`), out.morale);
  assert.equal(fresh(ogre).broken, true);
  // Everyone left has broken: the result says the fight is over to end.
  assert.ok(out.morale.endsWith(ALL_BROKEN_LINE), out.morale);
  assert.equal(everyFoeBroken(world.encounter()), true);
  // Broken once: a later blow rolls nothing more for it.
  diceLog();
  assert.equal((await hurt(ogre, 1)).morale, undefined);
  assert.equal(d20s(), 0);
});

await test("a construct, a mindless undead and what cannot be frightened never break", async () => {
  for (const stats of [{ type: "Construct" }, { type: "Undead", abilities: { int: 6 } }, { type: "Fiend (devil)", conditionImmune: "frightened, poisoned" }]) {
    const [alone] = await stage(1, { 0: { stats } });
    const out = await hurt(alone, 35);
    assert.equal(out.morale, undefined, JSON.stringify(stats));
    assert.equal(d20s(), 0, JSON.stringify(stats));
    assert.equal(fresh(alone).broken, undefined);
  }
  // An undead with wits enough to fear for itself is tested like anyone.
  const [ghoul] = await stage(1, { 0: { stats: { type: "Undead", abilities: { int: 7 } } } });
  dice(2);
  assert.match((await hurt(ghoul, 35)).morale, /breaks/);
});

await test("ENEMY_MORALE=steady tests nobody's nerve", async () => {
  process.env.ENEMY_MORALE = "steady";
  try {
    const [a, b] = await stage(2);
    const out = await hurt(a, 100);
    assert.equal(out.morale, undefined);
    assert.equal(d20s(), 0);
    assert.equal(fresh(b).broken, undefined);
  } finally {
    process.env.ENEMY_MORALE = "rolled";
  }
});

// An area on them all: the first `failing` fail the save and take it whole.
const blast = async (enemies, damage, saves) => {
  dice(...saves);
  const out = await world.invoke("aoe_damage", { enemyIds: enemies.map((enemy) => enemy.id), damage, damageType: "fire", saveAbility: "dex", dc: 12, halfOnSave: false, reason: "the oil goes up" });
  assert.equal(out.ok, true, out.error);
  return out.result;
};

await test("an area tests the side once, after it has landed on everyone, and its result says who broke", async () => {
  const [a, b, c, d] = await stage(4);
  // Four Dexterity saves, then the nerve of the two left.
  const out = await blast([a, b, c, d], 100, [2, 2, 19, 19, 3, 15]);
  assert.equal(clearDice(), 0, "four saves and two tests of nerve");
  assert.match(out.morale ?? "", new RegExp(`half of them are down.*${c.displayName} \\(WIS save 3\\) breaks.*${d.displayName} \\(WIS save 15\\) holds`), JSON.stringify(out));
  assert.equal(fresh(c).broken, true);
  // Three of four in one blast: nobody it is about to kill is tested first.
  const [e, f, g, h] = await stage(4);
  const again = await blast([e, f, g, h], 100, [2, 2, 2, 19, 4]);
  assert.equal(clearDice(), 0, "four saves and one test");
  assert.doesNotMatch(again.morale ?? "", new RegExp(`${g.displayName} `), again.morale);
  assert.match(again.morale ?? "", new RegExp(`${h.displayName} \\(WIS save 4\\) breaks`), JSON.stringify(again));
});

await test("one amount split among several tests the side once, and says so", async () => {
  const [a, b, c] = await stage(3);
  dice(3);
  const out = await world.invoke("apply_damage", { targets: [{ enemyId: a.id }, { enemyId: b.id }], amount: 100, source: "hazard", reason: "the roof falls" });
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.morale ?? "", new RegExp(`${c.displayName} \\(WIS save 3\\) breaks`), JSON.stringify(out.result));
  assert.equal(clearDice(), 0);
});

await test("a player's own dice break a nerve as the server's do, and the GM is told of it", async () => {
  const { handlePcAttack, resolvePendingPcAttack, resolvePendingPcDamage, PC_ATTACK_PARKED } = await import("../src/lib/dm/pc-attack.ts").then(async (attack) => ({ ...attack, ...(await import("../src/lib/dm/pc-attack-parked.ts")) }));
  const { listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
  const { insertRoll } = await import("../src/lib/db/rolls.ts");
  const { rollExpression } = await import("../src/lib/dice.ts");
  const [a, b] = await stage(2);
  kit.setEnemy(a.id, { currentHp: 3 });
  kit.place(hero.id, 7, 7);
  kit.giveTurn(hero.id);
  const sheets = listSheets(world.campaignId);
  const parked = handlePcAttack(world.campaign(), createDmTurn(world.campaignId, [], "ai"), JSON.stringify({ characterId: hero.id, targetEnemyId: a.id, weapon: "Longsword" }), sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])), new Set([hero.userId]), null);
  assert.equal(parked[PC_ATTACK_PARKED], true, JSON.stringify(parked));
  const land = (kind, resolve, ...faces) => {
    const pending = listOpenPendingRolls(world.campaignId).filter((entry) => entry.kind === kind).at(-1);
    dice(...faces);
    const roll = insertRoll({ campaignId: world.campaignId, characterId: hero.id, requestedBy: "dm", kind, detail: pending.detail, result: rollExpression(pending.expression) });
    clearDice();
    // The next die is the other one's test of nerve.
    dice(2);
    const note = resolve(pending, roll);
    clearDice();
    return note;
  };
  land("attack", resolvePendingPcAttack, 18);
  const note = land("damage", resolvePendingPcDamage, 6);
  assert.equal(fresh(b).broken, true);
  assert.match(note ?? "", new RegExp(`${b.displayName} \\(WIS save 2\\) breaks`), note);
});

await test("the AI's attack with a broken creature is refused, and a person at the console keeps a free hand", async () => {
  const [runner, steady] = await stage(2);
  encounters.setEnemyBroken(runner.id, true);
  kit.place(hero.id, 7, 7);
  const refused = await ai(aiTurn(runner), "enemy_attack", { enemyId: runner.id, targetCharacterId: hero.id });
  assert.match(String(refused.error), new RegExp(`^${runner.displayName} is broken: its nerve failed, so it makes no attack\\.`), JSON.stringify(refused));
  assert.equal(refused.refused, "rules");
  // Its Dash is its own to take.
  const dashed = await ai(aiTurn(runner), "take_action", { enemyId: runner.id, action: "dash" });
  assert.equal(dashed.error, undefined, JSON.stringify(dashed));
  // The one whose nerve held swings as ever.
  dice(10, 3);
  const swung = await ai(aiTurn(steady), "enemy_attack", { enemyId: steady.id, targetCharacterId: hero.id });
  assert.equal(swung.error, undefined, JSON.stringify(swung));
  clearDice();
  // The console: the same creature, a new round's action, no refusal for its nerve.
  const again = await stage(1);
  encounters.setEnemyBroken(again[0].id, true);
  kit.place(hero.id, 7, 7);
  dice(10, 3);
  const byHand = await world.invoke("enemy_attack", { enemyId: again[0].id, targetCharacterId: hero.id });
  assert.ok(!/is broken/.test(String(byHand.error ?? "")), String(byHand.error));
  clearDice();
});

await test("a broken creature turned to the party's side fights for its new master, and a companion on the foes' side keeps the fight from being over", async () => {
  const [turned, other] = await stage(2);
  encounters.setEnemyBroken(turned.id, true);
  encounters.setEnemyBroken(other.id, true);
  assert.equal(everyFoeBroken(world.encounter()), true);
  encounters.setEncounterSides(world.encounter().id, { ...world.encounter().sides, [turned.id]: "party" });
  kit.place(other.id, 9, 7);
  kit.place(turned.id, 8, 7);
  dice(10, 3);
  const swung = await ai(aiTurn(turned), "enemy_attack", { enemyId: turned.id, targetCharacterId: other.id });
  clearDice();
  assert.ok(!/is broken/.test(String(swung.error ?? "")), String(swung.error));
  assert.ok(!/is broken/.test(backstop(turned)), "it ran from its own side");
  assert.equal(everyFoeBroken(world.encounter()), true, "the one left against the party has broken");
  // A character on the foes' side has no nerve the engine tests.
  encounters.setEncounterSides(world.encounter().id, { ...world.encounter().sides, [friend.id]: "foe" });
  assert.equal(everyFoeBroken(world.encounter()), false, "the GM is told to end a fight Orin is still in");
});

await test("a broken creature that ran and is brought back into the same fight has its nerve again", async () => {
  const [runner] = await stage(2);
  encounters.setEnemyBroken(runner.id, true);
  kit.enemyTurn(runner.id);
  assert.equal((await world.invoke("enemy_flees", { enemyId: runner.id })).ok, true);
  assert.equal((await world.invoke("add_enemies", { enemies: [{ monster: "x", returning: runner.id }] })).ok, true);
  assert.equal(fresh(runner).status, "alive");
  assert.equal(fresh(runner).broken, undefined, "brought back and refused every attack");
});

await test("a broken creature swings at nobody who walks away from it, and one whose nerve held does", async () => {
  const { resolveOpportunityAttacks } = await import("../src/lib/dm/opportunity.ts");
  const walkAway = (enemy) => {
    kit.place(enemy.id, 6, 5);
    kit.place(hero.id, 5, 5);
    const out = resolveOpportunityAttacks(world.campaign(), hero.id, { x: 5, y: 5 }, { x: 3, y: 5 }, false, [{ x: 4, y: 5 }, { x: 3, y: 5 }]);
    clearDice();
    return out.lines ?? out.notes ?? out;
  };
  const [steady, other] = await stage(2);
  dice(10, 3);
  assert.match(JSON.stringify(walkAway(steady)), /opportunity attack/);
  kit.place(steady.id, 15, 1);
  encounters.setEnemyBroken(other.id, true);
  dice(10, 3);
  assert.doesNotMatch(JSON.stringify(walkAway(other)), /opportunity attack/);
});

await test("the GM's view says whose nerve broke, a player's does not, and only the GM seat steadies it", async () => {
  const { publicEncounter } = await import("../src/lib/db/encounter-view.ts");
  const [runner, steady] = await stage(2);
  encounters.setEnemyBroken(runner.id, true);
  const seen = (enemyNumbers, enemy) => publicEncounter(world.encounter(), world.enemies(), { enemyNumbers }).enemies.find((entry) => entry.id === enemy.id);
  assert.equal(seen(true, runner).broken, true);
  assert.equal(seen(true, steady).broken, undefined);
  assert.ok(!("broken" in seen(false, runner)), "a player reads it from the story");

  const route = await world.route("campaigns/[campaignId]/dm/steady");
  const ask = (user, enemyId, locale = "en") => {
    world.signIn(user);
    return route.POST(new Request("http://localhost/api", { method: "POST", headers: { "Content-Type": "application/json", "X-Odm-Locale": locale }, body: JSON.stringify({ enemyId }) }), { params: Promise.resolve({ campaignId: world.campaignId }) });
  };
  // A table a person runs: the owner in the GM's seat, Orin's player in theirs.
  const { setDmMode } = await import("../src/lib/db/campaigns.ts");
  assert.equal((await ask(world.owner, runner.id)).status, 403, "at the AI's table the dice decide");
  setDmMode(world.campaignId, "human", world.owner.id);
  assert.equal((await ask({ id: friend.userId }, runner.id)).status, 403);
  assert.equal(fresh(runner).broken, true, "a player cannot");
  const missing = await ask(world.owner, "nobody", "fr");
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).error, "Cette créature ne participe pas au combat en cours.");
  const done = await ask(world.owner, runner.id);
  assert.equal(done.status, 200, JSON.stringify(await done.clone().json()));
  assert.equal(fresh(runner).broken, undefined);
  assert.equal(seen(true, runner).broken, undefined);
  assert.equal((await ask(world.owner, runner.id)).status, 200, "steadying the steady changes nothing");
  setDmMode(world.campaignId, "ai", null);
});

await test("the board's likely intent for a broken creature is to flee, with no mark", async () => {
  const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
  const [runner, steady] = await stage(2);
  encounters.setEnemyBroken(runner.id, true);
  kit.place(hero.id, 7, 7);
  const guess = (enemy) => buildPlayerMapView(world.campaignId, world.owner.id)?.intents?.find((intent) => intent.actorTokenId === kit.token(enemy.id).id);
  const flees = guess(runner);
  assert.equal(flees?.verb, "Flee", JSON.stringify(flees));
  assert.equal(flees.verbKind, "move");
  assert.equal(flees.targetTokenId ?? null, null);
  assert.equal(flees.source, "likely");
  assert.equal(guess(steady)?.verb, "Club", "the one whose nerve held still looks to its attack");
});

await test("a turn nobody plays for a broken creature is spent running, and at the board's edge it leaves the fight", async () => {
  const [runner, other] = await stage(2);
  encounters.setEnemyBroken(runner.id, true);
  const before = kit.token(runner.id);
  const ran = backstop(runner);
  assert.match(ran, new RegExp(`${runner.displayName} is broken: it takes the Dash action and runs to`), ran);
  const after = kit.token(runner.id);
  assert.ok(after.x > before.x, `it ran from the heroes: ${before.x} to ${after.x}`);
  assert.equal(fresh(runner).status, "alive", "still in the fight");

  // Standing on the edge, the way out is open: it goes through enemy_flees.
  const [leaver] = await stage(2);
  encounters.setEnemyBroken(leaver.id, true);
  const board = encounters.getActiveEncounter(world.campaignId);
  assert.ok(board);
  kit.place(leaver.id, 0, 7);
  kit.place(hero.id, 12, 7);
  kit.place(friend.id, 12, 9);
  const left = backstop(leaver);
  assert.match(left, new RegExp(`${leaver.displayName} is broken and flees the fight\\.`), left);
  assert.equal(fresh(leaver).status, "fled");
  assert.ok(world.encounter(), "the other one still holds the fight open");
  assert.ok(other);
});

await test("the close of the AI's turn runs the broken it skipped, with the turn already come round to a hero ahead of them", async () => {
  const [first, second] = await stage(2);
  for (const enemy of [first, second]) {
    encounters.setEnemyBroken(enemy.id, true);
  }
  kit.giveTurn(hero.id);
  const turn = createDmTurn(world.campaignId, [], "ai");
  const encounter = world.encounter();
  assert.ok(encounter.order.findIndex((entry) => entry.enemyId === first.id) > encounter.turnIndex, "their place is still ahead of the pointer");
  kit.saveEncounter({ ...encounter, legendary: { ...encounter.legendary, handoff: { turnId: turn.id, enemyIds: [first.id, second.id] } } });
  const before = [first, second].map((enemy) => kit.token(enemy.id).x);
  advanceAfterTurn(world.campaign(), turn);
  const said = listRecentMessages(world.campaignId, 50).filter((message) => message.content.startsWith("Skipped enemy turns")).at(-1)?.content ?? "";
  for (const enemy of [first, second]) {
    assert.match(said, new RegExp(`${enemy.displayName} is broken: it takes the Dash action and runs to`), said);
  }
  assert.doesNotMatch(said, /end_turn|has not come yet/, said);
  [first, second].forEach((enemy, index) => assert.ok(kit.token(enemy.id).x > before[index], `${enemy.displayName} stood still`));
});

await test("a broken creature the GM keeps off the board runs without its name or its square being said", async () => {
  const [lurker] = await stage(2);
  encounters.setEnemyBroken(lurker.id, true);
  const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
  setTokenHidden(kit.token(lurker.id).id, true);
  const said = backstop(lurker);
  assert.match(said, /Someone unseen is broken: it takes the Dash action and runs\./, said);
  assert.ok(!said.includes(lurker.displayName), said);
});

await test("a broken creature with nowhere to run yields where it stands", async () => {
  const [cornered] = await stage(2);
  encounters.setEnemyBroken(cornered.id, true);
  kit.place(cornered.id, 10, 7);
  // Walled in on every side, away from the edge.
  kit.openField([[9, 6, "#"], [10, 6, "#"], [11, 6, "#"], [9, 7, "#"], [11, 7, "#"], [9, 8, "#"], [10, 8, "#"], [11, 8, "#"]]);
  const said = backstop(cornered);
  assert.match(said, new RegExp(`${cornered.displayName} is broken and has nowhere to run: it yields\\.`), said);
  assert.equal(fresh(cornered).status, "alive");
  assert.deepEqual([kit.token(cornered.id).x, kit.token(cornered.id).y], [10, 7]);
});

await test("the last of them leaving ends the fight as a rout, and a new fight starts with nobody broken", async () => {
  const [last] = await stage(1);
  encounters.setEnemyBroken(last.id, true);
  kit.place(last.id, getBattleMapForEncounter(world.encounter().id).width - 1, 7);
  backstop(last);
  assert.equal(world.encounter(), null, "nobody is left to fight");
  assert.equal(encounters.getEncounter(last.encounterId).outcome, "enemies_fled");
  const [next] = await stage(1);
  assert.equal(fresh(next).broken, undefined);
});

world.close();
finish();
