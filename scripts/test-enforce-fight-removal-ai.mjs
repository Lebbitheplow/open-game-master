// "Take out of the fight" at a table the AI runs (src/lib/dm/fight-removal.ts):
// the lead fixes what the storyteller fielded, while its turn may be waiting
// on dice, and the storyteller is told in one line. Also what the engine
// itself keeps of a creature: a swallowed hero, a stop before its attack, and
// every record of the fight that can name it.
import assert from "node:assert/strict";
import { call as routeCall } from "./lib/enforce-campaign.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

process.env.DM_COMPACT_THRESHOLD ??= "1000000";
const { test, finish } = suite("test-enforce-fight-removal-ai");
const world = await openWorld({ campaign: { maxPlayers: 8 }, gameSettings: { ttsEnabled: false, dicePolicy: "real_allowed" } });
const model = await fakeModel();
model.pointAt(world);
const kit = await combatKit(world);
const { listOpenPendingRolls, getDmTurn, getLatestDmTurnId, getAwaitingTurn, createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { saveEncounter, setEnemyMount } = await import("../src/lib/db/encounters.ts");
const { listTurnCorrections } = await import("../src/lib/db/turn-ledger.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { preparedFightsBlock } = await import("../src/lib/dm/prepared-encounter-tool.ts");
const { publicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { namedInFight, tracesOf, withoutCombatant, seatBack } = await import("../src/lib/dm/fight-removal-logic.ts");
const { subscribe } = await import("../src/lib/events.ts");
const takeOutRoute = await world.route("campaigns/[campaignId]/encounter/take-out");
const foresight = await world.route("campaigns/[campaignId]/foresight");

const seerUser = world.addUser("seer");
subscribe(world.campaignId, () => {}, seerUser.id);
const karaUser = world.addUser("kara");
const seer = world.addHero({ user: seerUser, name: "Seer", class: "wizard", level: 5, maxHp: 60, abilities: { int: 16 } });
const kara = world.addHero({
  user: karaUser, name: "Kara", class: "fighter", level: 5, maxHp: 90, ac: 15, acOverride: true, abilities: { str: 16 }, proficiencies: TRAINED,
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
});

// The fight as a seat without the numbers is sent it.
const leadsView = () => publicEncounter(world.encounter(), world.enemies());

async function correct(op, enemyId, extra = {}) {
  world.signIn(world.owner);
  const out = await routeCall(takeOutRoute, "POST", { op, enemyId, ...extra }, { campaignId: world.campaignId });
  return { status: out.status, ...out.json };
}

// Kara, then the goblins, then the seer.
async function stage(count) {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  await kit.endFight();
  world.patch(seer.id, { currentHp: 60, conditions: [], conditionMeta: {} });
  world.patch(kara.id, { currentHp: 90, conditions: [], conditionMeta: {} });
  await kit.fight(count, { heroFaces: { [kara.id]: 19, [seer.id]: 2 } });
  const goblins = world.enemies();
  for (const goblin of goblins) kit.setEnemy(goblin.id, { maxHp: 400, currentHp: 400 });
  kit.place(kara.id, 5, 5);
  kit.place(seer.id, 5, 3);
  goblins.forEach((goblin, at) => kit.place(goblin.id, 4 + at * 2, 6));
  world.clearDice();
  return goblins;
}
const idAt = (fight) => { const slot = fight.order[fight.turnIndex]; return slot.characterId ?? slot.enemyId; };
const theirTurns = (goblins) => {
  const fight = world.encounter();
  saveEncounter({ ...fight, turnIndex: fight.order.findIndex((slot) => slot.enemyId === goblins[0].id), turnBudget: null, reactionsUsed: [], legendary: { ...fight.legendary, due: goblins.map((goblin) => goblin.id), acted: null } });
};

await test("GAME STATE stops listing it and says once why; a call that still names it is told; the lead's view has the way back, a player's of nobody hidden; one ledger row is written.", async () => {
  const [first, second] = await stage(2);
  const turn = createDmTurn(world.campaignId, [
    { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "enemy_attack", arguments: JSON.stringify({ enemyId: first.id }) } }] },
    { role: "tool", tool_call_id: "c1", content: "{}" },
  ], "ai");
  assert.doesNotMatch(preparedFightsBlock(world.campaign()), /Taken out/);
  const out = await correct("take_out", first.id);
  assert.deepEqual([out.status, out.lastFoe, out.corrections?.length], [200, false, 1], JSON.stringify(out));
  const row = listTurnCorrections(world.campaignId).at(-1);
  assert.deepEqual([row.kind, row.attribution, row.turnId], ["taken_out", "inferred", turn.id]);
  assert.match(preparedFightsBlock(world.campaign()), new RegExp(`Taken out of this fight by hand.*${first.displayName}.*Do not narrate it`));
  assert.deepEqual(leadsView().takenOut, [{ id: first.id, name: first.displayName }]);
  const called = await world.invoke("apply_damage", { enemyId: first.id, amount: 3 });
  assert.equal(called.ok, false);
  assert.match(called.error, /was taken out of this fight and is not in it/);
  assert.equal((await correct("put_back", first.id)).status, 200);
  assert.doesNotMatch(preparedFightsBlock(world.campaign()), /Taken out/);
  assert.equal(leadsView().takenOut, undefined);
  assert.equal(world.enemies().length, 2);
  assert.ok(second);
});

await test("The storyteller's turn parked on a player's attack card at it goes on when it is taken out, told that it was never there.", async () => {
  const [goblin] = await stage(2);
  setMemberRealDice(world.campaignId, karaUser.id, true);
  kit.giveTurn(kara.id);
  model.script([
    reply({ calls: [call("pc_attack", { characterId: kara.id, targetEnemyId: goblin.id, weapon: "Longsword" })] }),
    reply({ text: "Kara lowers her blade and looks for the next of them." }),
  ]);
  await model.turn(world, "I swing at the goblin.", kara.id, karaUser.id);
  await settleQueue(world.campaignId);
  setMemberRealDice(world.campaignId, karaUser.id, false);
  const waiting = getAwaitingTurn(world.campaignId);
  assert.ok(waiting && listOpenPendingRolls(world.campaignId).length, `setup: the turn waits on Kara's card: ${JSON.stringify(getDmTurn(getLatestDmTurnId(world.campaignId)).conversation.slice(-4)).slice(0, 1500)}`);
  const out = await correct("take_out", goblin.id);
  assert.equal(out.status, 200, JSON.stringify(out));
  await settleQueue(world.campaignId);
  assert.equal(listOpenPendingRolls(world.campaignId).length, 0, "a card is still out");
  assert.equal(getAwaitingTurn(world.campaignId), null, "the turn still waits");
  const told = getDmTurn(waiting.id).conversation.map((entry) => String(entry.content ?? "")).join("\n");
  assert.match(told, /\[GAME STATE UPDATE\] .* was taken out of the fight\. It was never part of it/);
  assert.ok(!listRecentRolls(world.campaignId, 50).some((roll) => roll.targetEnemyId === goblin.id && roll.kind === "attack"), "something was rolled at it");
});

await test("Stopped before its attack for a foretelling, a goblin taken out attacks nobody, and the pass goes on to the next.", async () => {
  const [first, second] = await stage(2);
  world.patch(seer.id, { features: [{ name: "Portent", source: "subclass" }], resources: { sub_portent: { max: 2, used: 0 } }, foretold: [17, 2], watchingEncounterId: null });
  world.signIn(seerUser);
  assert.equal((await routeCall(foresight, "POST", { on: true, characterId: seer.id }, { campaignId: world.campaignId })).status, 200);
  theirTurns([first, second]);
  model.script([reply({ text: "The goblins snarl and press in." })]);
  await model.turn(world, "I hold my ground.");
  await settleQueue(world.campaignId);
  const stops = () => listOpenPendingRolls(world.campaignId).filter((pending) => pending.parkedFor === "watch");
  assert.equal(stops().length, 1, "setup: the pass stopped before the first goblin's attack");
  const attacks = (enemy) => listRecentRolls(world.campaignId, 200).filter((roll) => roll.kind === "attack" && roll.attacker?.id === enemy.id);
  const stopped = [first, second].find((goblin) => JSON.stringify(stops()[0]).includes(goblin.id));
  const other = stopped === first ? second : first;
  assert.equal((await correct("take_out", stopped.id, { confirm: true })).status, 200);
  await settleQueue(world.campaignId);
  assert.equal(attacks(stopped).length, 0, "it attacked after it was gone");
  assert.ok(stops().length === 1 || attacks(other).length >= 1, "the pass stopped with the goblin that left");
  assert.ok(!stops().some((pending) => JSON.stringify(pending).includes(stopped.id)));
  world.patch(seer.id, { features: [], foretold: [], watchingEncounterId: null });
});

await test("On the enemies' own turns, the last one due taken out opens the next player's turn.", async () => {
  const goblins = await stage(2);
  theirTurns(goblins);
  assert.equal((await correct("take_out", goblins[0].id)).status, 200);
  assert.deepEqual(world.encounter().legendary.due, [goblins[1].id]);
  assert.equal((await correct("take_out", goblins[1].id)).lastFoe, true);
  const fight = world.encounter();
  assert.equal(fight.status, "active");
  assert.ok(!fight.legendary.due?.length);
  assert.ok([kara.id, seer.id].includes(idAt(fight)), "the turn rests on nobody");
});

await test("Whom it swallowed is outside again, free and unhurt by the leaving; the Undo at once has them inside.", async () => {
  const [worm] = await stage(2);
  world.patch(kara.id, {
    conditions: ["swallowed", "blinded", "restrained"],
    conditionMeta: Object.fromEntries(["swallowed", "blinded", "restrained"].map((name) => [name, { source: worm.id, swallowedBy: worm.id }])),
  });
  const inside = world.sheet(kara.id);
  assert.equal((await correct("take_out", worm.id, { confirm: true })).status, 200);
  const out = world.sheet(kara.id);
  assert.deepEqual(out.conditions.filter((name) => ["swallowed", "blinded", "restrained"].includes(name)), []);
  assert.equal(out.currentHp, inside.currentHp);
  assert.equal((await correct("put_back", worm.id)).status, 200);
  assert.deepEqual(world.sheet(kara.id).conditions, inside.conditions);
  assert.deepEqual(world.sheet(kara.id).conditionMeta, inside.conditionMeta);
});

await test("No record of a fight still names it: every field that can, filled, is emptied of it and of nobody else, and what was its own is seated again.", () => {
  const id = "e-gone";
  const other = "e-stays";
  const slot = (enemyId, initiative) => ({ kind: "enemy", enemyId, name: enemyId, initiative });
  const fight = {
    round: 3, turnIndex: 2, orderReady: true,
    order: [slot(other, 18), slot(id, 12), { kind: "pc", characterId: "c1", name: "Ada", initiative: 9 }],
    surprisedIds: [id, other],
    reactionsUsed: [id, other, `vigilant:${id}:1`],
    targets: { round: 3, pairs: { [id]: ["c1"], c1: [id, other], [other]: [id] } },
    intents: { round: 3, byActor: { [id]: { targetRef: "c1" }, [other]: { targetRef: id }, c1: { targetRef: other } } },
    sides: { [id]: "party", [other]: "foe" },
    turnBudget: { ownerId: id },
    legendary: {
      pools: { [id]: { actions: 3 }, [other]: { actions: 1 } },
      strikes: [`3:${id}`, `3:${other}`], due: [id, other], lost: [id], lostSaid: [id, other], walked: [id], walkedHolds: [`${id}|c1`, `${other}|c1`],
      acted: { round: 3, ids: [id, other], owed: [id] },
      areaStruck: { [`Web|c1|${id}`]: "3", [`Web|${id}|c1`]: "3", [`Web|c1|${other}`]: "3" },
      abilities: { [id]: { breath: 1 }, [other]: { breath: 2 } }, purchases: { [`${id}:1`]: 1, [`${other}:1`]: 1 },
      handoff: { enemyIds: [id, other] }, bonus: { round: 3, ids: [id, other] },
      turns: { round: 3, byId: { [id]: { attacks: 1 }, [other]: { attacks: 2 } } }, opportunities: { round: 3, ids: [id, other] },
      failedSave: { enemyId: other, source: id },
    },
  };
  const before = JSON.stringify(fight);
  const traces = tracesOf(fight, id);
  const gone = withoutCombatant(fight, id);
  assert.equal(JSON.stringify(fight), before, "the fight it was given was written to");
  assert.equal(namedInFight(gone, id), false, JSON.stringify(gone));
  assert.equal(gone.order[gone.turnIndex].characterId, "c1", "the pointer left whoever held it");
  assert.deepEqual([gone.legendary.due, gone.legendary.acted.ids, gone.surprisedIds, gone.targets.pairs], [[other], [other], [other], { c1: [other] }]);
  const back = seatBack(gone, id, traces, traces.slot.entry);
  assert.deepEqual(back.order, fight.order);
  assert.equal(back.turnIndex, 2);
  assert.deepEqual([back.sides, back.legendary.pools, back.legendary.abilities], [fight.sides, fight.legendary.pools, fight.legendary.abilities]);
  assert.deepEqual(new Set(back.legendary.acted.ids), new Set([id, other]));
  assert.deepEqual(back.surprisedIds, [other], "surprise is the first round's alone");
  const later = seatBack({ ...gone, round: 4 }, id, traces, traces.slot.entry);
  assert.ok(!later.legendary.bonus?.ids.includes(id) && !later.legendary.lost, "last round's spending came back");
});

model.close();
finish();
