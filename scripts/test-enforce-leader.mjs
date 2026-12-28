// Leaders the party has to find, run by the engine (issue 1501, step 5). A
// hero spends their action to study the enemy: take_action's "search" with
// the Insight skill rolls the check, and a success marks the side's leader
// on the party's view of the fight (src/lib/dm/leader.ts). A leader plain to
// see is marked from the start, and one that is not gives itself away to a
// hero whose passive Perception catches its rally.
import assert from "node:assert/strict";
import { clearDice, dice, diceLog, openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-leader");

const world = await openWorld({ campaign: { maxPlayers: 4 } });
const kit = await combatKit(world);
const encounters = await import("../src/lib/db/encounters.ts");
const maps = await import("../src/lib/db/battle-maps.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listLiveTurnChangeViews } = await import("../src/lib/db/turn-changes.ts");
const { listSheets } = await import("../src/lib/db/sheets.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { dispatchAdjudication } = await import("../src/lib/dm/invoke-dispatch.ts");
const { autoActSkippedEnemies } = await import("../src/lib/dm/encounter-tools.ts");
const { LEADER_DC } = await import("../src/lib/dm/leader-logic.ts");
const { RALLY_DC } = await import("../src/lib/dm/rally-logic.ts");

// Wisdom 10 and no Insight: the die is the total, and a passive Perception
// of 10 meets the number exactly.
const hero = world.addHero({
  name: "Kara", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 },
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});
// Wisdom 8: a passive Perception of 9, one under it.
const friend = world.addHero({
  name: "Orin", class: "fighter", level: 5, maxHp: 80, proficiencies: TRAINED,
  abilities: { str: 16, dex: 10, con: 14, int: 10, wis: 8, cha: 10 },
  equipment: [{ name: "Mace", qty: 1, equipped: true }],
});

// A captain over the dummies: challenge 1 where theirs is 1/4, and the same
// kind and size as they are, so nothing about it shows.
const CAPTAIN = { stats: { cr: 1, abilities: { ...DUMMY.abilities, cha: 14 } } };
// The same captain a size up: plain to see.
const TALL_CAPTAIN = { stats: { ...CAPTAIN.stats, size: "Large" } };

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

const read = () => encounters.getEncounterLeaderRead(world.encounter().id);
const d20s = () => diceLog().filter((die) => die.sides === 20).length;
// The fight as a player's screen is sent it, and as the GM's is.
const seen = () => activePublicEncounter(world.campaignId);
const run = () => activePublicEncounter(world.campaignId, { enemyNumbers: true });
const marked = (view) => view.enemies.filter((enemy) => enemy.leader).map((enemy) => enemy.id);
const study = (who = hero) => world.invoke("take_action", { characterId: who.id, action: "search", skill: "insight" });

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
function backstop(enemy) {
  const turn = createDmTurn(world.campaignId, [], "ai");
  const sheets = listSheets(world.campaignId);
  autoActSkippedEnemies(world.campaign(), turn, world.encounter(), [enemy.id], sheets, new Map(sheets.map((sheet) => [sheet.id, sheet])));
  return listRecentMessages(world.campaignId, 50).filter((message) => message.content.startsWith("Skipped enemy turns")).at(-1)?.content ?? "";
}

await test("a leader that does not show is marked for nobody but the GM, and the study is open", async () => {
  const [boss] = await stage(4, { 0: CAPTAIN });
  assert.deepEqual(marked(seen()), [], "no player's screen marks it");
  assert.equal(seen().leaderUnread, true);
  assert.ok(seen().enemies.every((enemy) => enemy.leaderUnfound === undefined), "a GM's word, never a player's");
  const gm = run();
  assert.deepEqual(marked(gm), [boss.id], "the person running the fight always has it");
  assert.equal(gm.enemies.find((enemy) => enemy.id === boss.id).leaderUnfound, true);
  assert.equal(read(), "");
});

await test("a hero's study rolls Insight and, on a success, marks the leader for the party", async () => {
  const [boss] = await stage(4, { 0: CAPTAIN });
  dice(LEADER_DC);
  const out = await study();
  assert.equal(out.ok, true, out.error);
  assert.equal(clearDice(), 0, "one check, one die");
  assert.equal(out.result.action, "Search");
  assert.equal(out.result.skill, "insight");
  assert.equal(out.result.total, LEADER_DC);
  assert.equal(out.result.dc, LEADER_DC);
  assert.equal(out.result.leaderId, boss.id);
  assert.equal(
    out.result.note,
    `${hero.name} studies the enemy: Insight ${LEADER_DC} against DC ${LEADER_DC}. ${boss.displayName} leads them, and is now marked as the leader on the party's board.`,
  );
  assert.equal(read(), boss.id);
  assert.deepEqual(marked(seen()), [boss.id]);
  assert.equal(seen().leaderUnread, undefined, "nothing left to learn");
  assert.equal(run().enemies.find((enemy) => enemy.id === boss.id).leaderUnfound, undefined);
  // The check is the table's to see, said as the Search it is.
  const [row] = kit.lastRolls(1);
  assert.deepEqual([row.kind, row.characterId, row.total, row.dc], ["skill_check", hero.id, LEADER_DC, LEADER_DC]);
  assert.notEqual(row.visibility, "dm");
  assert.equal(row.parts?.check?.say, "search");
  // It cost the action: a second action is refused this turn.
  const again = await world.invoke("take_action", { characterId: hero.id, action: "dodge" });
  assert.equal(again.ok, false, "the action is spent");
});

await test("a study that falls short learns nothing, costs the action, and can be tried again", async () => {
  const [boss] = await stage(4, { 0: CAPTAIN });
  dice(LEADER_DC - 1);
  const out = await study();
  assert.equal(out.ok, true, out.error);
  clearDice();
  assert.equal(out.result.leaderId, undefined);
  assert.equal(out.result.note, `${hero.name} studies the enemy: Insight ${LEADER_DC - 1} against DC ${LEADER_DC}. ${hero.name} cannot tell who leads them, if anyone does. Name no leader.`);
  assert.equal(read(), "");
  assert.deepEqual(marked(seen()), []);
  assert.equal(seen().leaderUnread, true);
  assert.equal((await world.invoke("take_action", { characterId: hero.id, action: "dodge" })).ok, false, "the action is spent");
  // Next turn, with a better die.
  kit.freshTurn();
  dice(15);
  const second = await study();
  clearDice();
  assert.equal(second.ok, true, second.error);
  assert.equal(second.result.leaderId, boss.id);
  assert.deepEqual(marked(seen()), [boss.id]);
});

await test("a side of equals has no leader: the study says so, and is not asked twice", async () => {
  await stage(3);
  assert.equal(seen().leaderUnread, true, "the card is there whether or not there is a leader to find");
  assert.deepEqual(marked(run()), []);
  dice(14);
  const out = await study();
  clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.note, `${hero.name} studies the enemy: Insight 14 against DC ${LEADER_DC}. Nobody in sight leads them.`);
  assert.equal(read(), "-3");
  assert.equal(seen().leaderUnread, undefined);
  // Another hero, with their action whole: refused, and nothing spent.
  kit.freshTurn();
  diceLog();
  const again = await study();
  assert.equal(again.ok, false);
  assert.equal(again.error, "The party has already read this side: nobody in sight leads it. Nothing was spent.");
  assert.equal(d20s(), 0, "no die for a refusal");
  assert.equal((await world.invoke("take_action", { characterId: hero.id, action: "dodge" })).ok, true, "the action is still theirs");
});

await test("a leader plain to see is marked from the start, and there is nothing to study", async () => {
  const [boss] = await stage(4, { 0: TALL_CAPTAIN });
  assert.deepEqual(marked(seen()), [boss.id]);
  assert.equal(seen().leaderUnread, undefined);
  assert.equal(run().enemies.find((enemy) => enemy.id === boss.id).leaderUnfound, undefined);
  diceLog();
  const out = await study();
  assert.equal(out.ok, false);
  assert.equal(out.error, `The party already knows who leads them: ${boss.displayName}. Nothing was spent.`);
  assert.equal(d20s(), 0);
  assert.equal(read(), "");
  assert.equal((await world.invoke("take_action", { characterId: hero.id, action: "dodge" })).ok, true, "the action is still theirs");
});

await test("one creature alone is no group to study, and Search keeps its own skills", async () => {
  await stage(1);
  assert.equal(seen().leaderUnread, undefined);
  const out = await study();
  assert.equal(out.ok, false);
  assert.match(out.error, /^There is no group of enemies in sight for Kara to study: .* Nothing was spent\.$/);
  // Any other skill is still no Search.
  const wrong = await world.invoke("take_action", { characterId: hero.id, action: "search", skill: "arcana" });
  assert.equal(wrong.error, "Search is a Perception or an Investigation check, not arcana. Nothing was spent.");
  // And a plain Search is the Perception check it was.
  dice(11);
  const plain = await world.invoke("take_action", { characterId: hero.id, action: "search" });
  clearDice();
  assert.equal(plain.ok, true, plain.error);
  assert.equal(plain.result.skill, "perception");
  assert.equal(plain.result.leaderId, undefined);
});

await test("out of a fight, Search with Insight is sent back as a mistake in the call", async () => {
  await kit.endFight();
  const out = await world.invoke("take_action", { characterId: hero.id, action: "search", skill: "insight" });
  assert.equal(out.ok, false);
  assert.match(out.error, /With Insight it studies the enemy for its leader, which needs a fight\. Nothing was spent\.$/);
});

await test("a leader the GM keeps off the board is marked for no player and found by no study", async () => {
  const [boss] = await stage(4, { 0: TALL_CAPTAIN });
  maps.setTokenHidden(kit.token(boss.id).id, true);
  assert.deepEqual(marked(seen()), [], "plain to see, and not there to be seen");
  assert.ok(!seen().enemies.some((enemy) => enemy.id === boss.id));
  assert.equal(seen().leaderUnread, true, "three in sight are a group to study");
  assert.deepEqual(marked(run()), [boss.id]);
  dice(20);
  const out = await study();
  clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.leaderId, undefined);
  assert.equal(out.result.note, `${hero.name} studies the enemy: Insight 20 against DC ${LEADER_DC}. Nobody in sight leads them.`);
  // The roll card says "success", so the answer and the Hand are what a side
  // of three with no leader leaves: nothing tells the table someone is unseen.
  assert.equal(read(), "-3");
  assert.equal(seen().leaderUnread, undefined);
  // Shown again, it is as plain as it ever was.
  maps.setTokenHidden(kit.token(boss.id).id, false);
  assert.deepEqual(marked(seen()), [boss.id]);
});

await test("a hidden leader that does not show can be studied for once it steps out, and so can any newcomer", async () => {
  for (const leads of [true, false]) {
    const [late] = await stage(4, leads ? { 0: CAPTAIN } : {});
    maps.setTokenHidden(kit.token(late.id).id, true);
    dice(20);
    assert.equal((await study()).ok, true);
    clearDice();
    assert.equal(seen().leaderUnread, undefined);
    maps.setTokenHidden(kit.token(late.id).id, false);
    assert.equal(seen().leaderUnread, true, leads ? "the captain" : "one more of the same: the card says nothing of which it is");
    assert.deepEqual(marked(seen()), []);
  }
});

await test("a leader met as a person does not show for what it is under the disguise until it is revealed", async () => {
  // A vampire the table knows as Sister Anne, by the portrait in the Cast:
  // "undead" is not what they see, so it is not marked out by its kind.
  const [boss] = await stage(4, { 0: { stats: { ...CAPTAIN.stats, type: "undead" } } });
  const anne = npcs.upsertNpc({ campaignId: world.campaignId, name: "Sister Anne", attitude: "friendly" });
  npcs.setNpcPortrait(anne.id, "/uploads/anne.webp");
  npcs.markNpcMet(anne.id);
  getDatabase().prepare("UPDATE encounter_enemies SET slug = 'vampire', display_name = 'Sister Anne', npc_id = ? WHERE id = ?").run(anne.id, boss.id);
  assert.equal(seen().enemies.find((enemy) => enemy.id === boss.id).type, "humanoid", "the list calls it a person");
  assert.deepEqual(marked(seen()), []);
  assert.equal(seen().leaderUnread, true);
  assert.equal(run().enemies.find((enemy) => enemy.id === boss.id).leaderUnfound, true);
  encounters.setEnemyRevealed(boss.id, true);
  assert.deepEqual(marked(seen()), [boss.id], "seen for what it is, it stands out");
});

await test("a leader a spell holds in another form is not marked by the form", async () => {
  const [boss] = await stage(4, { 0: CAPTAIN });
  const own = kit.enemy(boss.id).stats;
  kit.setEnemy(boss.id, { stats: { ...own, type: "beast", size: "Large", polymorphedFrom: { form: "Ox", spell: "Polymorph", stats: own, currentHp: 10, maxHp: 10 } } });
  assert.deepEqual(marked(seen()), []);
  assert.equal(seen().leaderUnread, true);
});

await test("when the leader falls its mark goes, and the rest may be read again", async () => {
  const [boss] = await stage(4, { 0: CAPTAIN });
  dice(15);
  assert.equal((await study()).ok, true);
  clearDice();
  assert.deepEqual(marked(seen()), [boss.id]);
  process.env.ENEMY_MORALE = "steady";
  const hurt = await world.invoke("damage_enemy", { enemyId: boss.id, amount: 100, type: "bludgeoning", source: "hazard" });
  assert.equal(hurt.ok, true, hurt.error);
  assert.deepEqual(marked(seen()), []);
  assert.deepEqual(marked(run()), [], "nobody leads them now");
  assert.equal(seen().leaderUnread, true);
  kit.freshTurn();
  dice(15);
  const out = await study();
  clearDice();
  assert.equal(out.ok, true, out.error);
  assert.match(out.result.note, /Nobody in sight leads them\.$/);
  assert.equal(seen().leaderUnread, undefined);
});

await test("a study goes back with the turn that made it", async () => {
  const [boss] = await stage(4, { 0: CAPTAIN });
  dice(15);
  const out = await study();
  clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(read(), boss.id);
  const turnId = listLiveTurnChangeViews(world.campaignId).filter((change) => change.kind === "fight").at(-1)?.turnId;
  assert.ok(turnId, "the turn kept the rows it changed");
  world.signIn(world.owner);
  const handler = await world.route("campaigns/[campaignId]/audit/revert-turn");
  const response = await handler.POST(
    new Request("http://test/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turnId, confirm: true }) }),
    { params: Promise.resolve({ campaignId: world.campaignId }) },
  );
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json().catch(() => ({}))));
  assert.equal(read(), "", "what the party read is on the fight's row, and goes back with it");
  assert.deepEqual(marked(seen()), []);
});

await test("a hidden leader that rallies is caught by a hero whose passive Perception meets the number", async () => {
  const [boss, a] = await stage(3, { 0: CAPTAIN });
  encounters.setEnemyBroken(a.id, true);
  dice(15);
  const out = await aiRally(boss);
  clearDice();
  assert.equal(out.error, undefined, JSON.stringify(out));
  // Kara's passive Perception is 10 and Orin's 9.
  assert.equal(
    out.applied,
    `Rally, DC ${RALLY_DC}, +2 for ${boss.displayName}'s Charisma. ${a.displayName} (WIS save 17) turns back and fights on. It is not rallied again in this fight. ${hero.name} (passive Perception) sees who called: ${boss.displayName} is now marked as the leader on the party's board.`,
  );
  assert.equal(read(), boss.id);
  assert.deepEqual(marked(seen()), [boss.id]);
  assert.equal(seen().leaderUnread, undefined);
});

await test("a rally nobody catches leaves the leader unfound, and the GM is told to name nobody", async () => {
  const [boss, a] = await stage(3, { 0: CAPTAIN });
  encounters.setEnemyBroken(a.id, true);
  // The one hero who would have caught it cannot hear.
  world.patch(hero.id, { conditions: ["deafened"] });
  dice(15);
  const out = await aiRally(boss);
  clearDice();
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.ok(
    out.applied.endsWith(`No hero caught who called (passive Perception under ${LEADER_DC}): the party does not know ${boss.displayName} leads them. Say a voice called, and name no leader.`),
    out.applied,
  );
  assert.equal(read(), "");
  assert.deepEqual(marked(seen()), []);
  assert.equal(seen().leaderUnread, true);
});

await test("the engine's own rally for a hidden leader names it to the table only when a hero caught it", async () => {
  let [boss, a] = await stage(3, { 0: CAPTAIN });
  encounters.setEnemyBroken(a.id, true);
  world.patch(hero.id, { conditions: ["deafened"] });
  dice(15);
  const unheard = backstop(boss);
  clearDice();
  assert.ok(unheard.includes(`A voice among the enemy calls its side back. ${a.displayName} turns back to fight.`), unheard);
  assert.ok(!unheard.includes(`${boss.displayName} rallies`), unheard);
  assert.equal(read(), "");

  [boss, a] = await stage(3, { 0: CAPTAIN });
  encounters.setEnemyBroken(a.id, true);
  dice(15);
  const heard = backstop(boss);
  clearDice();
  assert.ok(heard.includes(`${boss.displayName} rallies its side. ${a.displayName} turns back to fight.`), heard);
  assert.equal(read(), boss.id);
});

await test("a leader already known is not asked of anybody's Perception when it rallies", async () => {
  const [boss, a] = await stage(3, { 0: TALL_CAPTAIN });
  encounters.setEnemyBroken(a.id, true);
  dice(15);
  const out = await aiRally(boss);
  clearDice();
  assert.equal(out.error, undefined, JSON.stringify(out));
  assert.ok(out.applied.endsWith("It is not rallied again in this fight."), out.applied);
  assert.equal(read(), "", "nothing to keep: it shows");
});

// The Hand's Study card: what a player presses for the study above.
const { deriveHand } = await import("../src/lib/battlemap/hand.ts");
const { composeSentence } = await import("../src/lib/battlemap/hand-play.ts");
const { directCardCall, parseMessageIntent } = await import("../src/lib/dm/intent-logic.ts");
const studyCard = (gear) => deriveHand(world.sheet(hero.id), undefined, { gear }).find((card) => card.id === "basic:study");

await test("the Hand deals Study while the server says the enemy is unread, and at no other time", async () => {
  await stage(4, { 0: CAPTAIN });
  assert.equal(studyCard({}), undefined, "no card without the server's word");
  const card = studyCard({ unreadFoes: seen().leaderUnread });
  assert.ok(card, "a group nobody has read");
  assert.deepEqual([card.name, card.cost, card.dice, card.roll, card.target], ["Study", "action", "Insight +0", "skill check", "none"]);
  assert.equal(card.rules, `An action: an Insight check, DC ${LEADER_DC}, to tell who leads the enemy. A success marks the leader for the whole party.`);
  assert.equal(composeSentence(card, null), "I study the enemy to tell who leads them.");
  // The same card over a side with no leader to find: holding it says nothing.
  await stage(3);
  assert.deepEqual(studyCard({ unreadFoes: seen().leaderUnread })?.rules, card.rules);
  // A leader plain to see, or one creature alone: nothing to study, no card.
  await stage(4, { 0: TALL_CAPTAIN });
  assert.equal(studyCard({ unreadFoes: seen().leaderUnread }), undefined);
  await stage(1);
  assert.equal(studyCard({ unreadFoes: seen().leaderUnread }), undefined);
});

await test("playing Study is take_action's Search with Insight, in a fight only, and the card goes once the side is read", async () => {
  const [boss] = await stage(4, { 0: CAPTAIN });
  const intent = parseMessageIntent(studyCard({ unreadFoes: true }).intent);
  assert.ok(intent, "the card's intent is one the actions route takes");
  const call = directCardCall(intent, hero.id);
  assert.deepEqual(call, { name: "take_action", args: { characterId: hero.id, action: "search", skill: "insight" } });
  assert.equal(directCardCall(intent, hero.id, { inFight: false }), null, "out of a fight the GM hears the sentence");
  dice(LEADER_DC);
  const out = await world.invoke(call.name, call.args);
  clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.leaderId, boss.id);
  assert.equal(studyCard({ unreadFoes: seen().leaderUnread }), undefined);
});

// The board draws its pennant from the same answer the fight's list gives.
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
const boardMarks = (options) =>
  buildPlayerMapView(world.campaignId, world.owner.id, options).tokens.filter((token) => token.leader).map((token) => [token.refId, token.leaderUnfound === true]);

await test("the board marks the leader's token for the GM always, and for the table once the party knows", async () => {
  const [boss] = await stage(4, { 0: CAPTAIN });
  const gm = { fullVision: true };
  // The TV: the whole board, and none of what only the GM sees.
  const table = { fullVision: true, table: true };
  assert.deepEqual(boardMarks(gm), [[boss.id, true]], "the GM's board has it, marked as unfound");
  assert.deepEqual(boardMarks(table), [], "the table's board does not");
  dice(LEADER_DC);
  assert.equal((await study()).ok, true);
  clearDice();
  assert.deepEqual(boardMarks(gm), [[boss.id, false]]);
  assert.deepEqual(boardMarks(table), [[boss.id, false]]);
  // A leader plain to see is on both from the start.
  const [tall] = await stage(4, { 0: TALL_CAPTAIN });
  assert.deepEqual(boardMarks(gm), [[tall.id, false]]);
  assert.deepEqual(boardMarks(table), [[tall.id, false]]);
});

await finish();
