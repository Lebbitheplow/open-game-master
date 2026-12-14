// The GM's table tools against a real table: the fight keeps when each turn
// began (saveEncounter's turn_since), the timer and standby routes answer the
// GM alone and land in the snapshot every screen loads, a table break holds
// the timer and Resume lets it run on, the tracker's quick buttons go through
// the console's own rulings (damage, a monster healed to its maximum, a
// condition set and cleared, Ready and the release of what was readied),
// and hiding a combatant by its id answers in words when it has no figure.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";

const { getActiveEncounter, saveEncounter } = await import("../src/lib/db/encounters.ts");
const { tableTimerOn } = await import("../src/lib/dm/table-timer.ts");
const { curtainOn } = await import("../src/lib/dm/table-curtain.ts");
const { pauseTable, resumeTable } = await import("../src/lib/dm/table-break.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const tracker = await import("../src/lib/dm/gm-tracker-logic.ts");

let failed = 0;
async function test(name, run) {
  try {
    await run();
    console.log(`ok - ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`not ok - ${name}`);
    console.log(error);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function call(route, method, params, body) {
  const init = { method, headers: { "Content-Type": "application/json" } };
  if (body !== undefined) init.body = JSON.stringify(body);
  return route[method](new Request("http://localhost/api/test", init), { params: Promise.resolve(params) });
}

const world = await openWorld({ gameSettings: { dmMode: "human", ttsEnabled: false } });
world.signIn(world.owner);
const odo = world.addHero({ name: "Odo", class: "fighter", level: 3 });
const mara = world.addHero({ name: "Mara", class: "wizard", level: 3 });
const params = { campaignId: world.campaignId };
const timerRoute = await world.route("campaigns/[campaignId]/dm/timer");
const curtainRoute = await world.route("campaigns/[campaignId]/dm/curtain");
const invokeRoute = await world.route("campaigns/[campaignId]/dm/invoke");
const enemyHpRoute = await world.route("campaigns/[campaignId]/dm/enemy-hp");
const boardRoute = await world.route("campaigns/[campaignId]/dm/board");
const initiativeRoute = await world.route("campaigns/[campaignId]/dm/initiative");
const campaignRoute = await world.route("campaigns/[campaignId]");

async function ok(response) {
  assert.ok(response.ok, `${response.status}: ${await response.clone().text()}`);
  return response.json();
}

await test("out of a fight a turn timer is refused in words, and a countdown runs", async () => {
  const refused = await call(timerRoute, "POST", params, { op: "start", kind: "turn", seconds: 60 });
  assert.equal(refused.status, 409);
  assert.match((await refused.json()).error, /fight/);
  const started = await ok(await call(timerRoute, "POST", params, { op: "start", kind: "countdown", seconds: 300, label: "The bridge burns" }));
  assert.equal(started.timer.kind, "countdown");
  assert.equal(tableTimerOn(world.campaignId).label, "The bridge burns");
  const bad = await call(timerRoute, "POST", params, { op: "start", kind: "countdown", seconds: 2 });
  assert.equal(bad.status, 400);
  await ok(await call(timerRoute, "POST", params, { op: "stop" }));
  assert.equal(tableTimerOn(world.campaignId), null);
});

await test("a fight keeps when each turn began, and only a turn passing moves it", async () => {
  await world.beginFight([{ monster: "goblin", count: 2 }]);
  const fight = getActiveEncounter(world.campaignId);
  assert.ok(fight.orderReady, "the order is rolled");
  assert.equal(typeof fight.turnSince, "number", "the order's first save stamps the turn");
  const first = fight.turnSince;
  await sleep(15);
  saveEncounter(getActiveEncounter(world.campaignId));
  assert.equal(getActiveEncounter(world.campaignId).turnSince, first, "a save on the same turn keeps its start");
  assert.equal(activePublicEncounter(world.campaignId).turnSince, first, "every seat is sent it");
  await sleep(15);
  await ok(await call(initiativeRoute, "POST", params, { op: "step", direction: "forward" }));
  const after = getActiveEncounter(world.campaignId);
  assert.ok(after.turnSince > first, "the turn passed and its clock started over");
});

await test("the GM's turn timer lands in the snapshot; a player can neither start nor stop it", async () => {
  const started = await ok(await call(timerRoute, "POST", params, { op: "start", kind: "turn", seconds: 60 }));
  assert.equal(started.timer.fightId, getActiveEncounter(world.campaignId).id);
  const snapshot = await ok(await call(campaignRoute, "GET", params));
  assert.equal(snapshot.tableTimer.id, started.timer.id);
  assert.equal(snapshot.curtain, null);
  world.signIn({ id: mara.userId });
  const player = await call(timerRoute, "POST", params, { op: "stop" });
  assert.equal(player.status, 403);
  const curtain = await call(curtainRoute, "POST", params, { down: true });
  assert.equal(curtain.status, 403);
  world.signIn(world.owner);
  assert.ok(tableTimerOn(world.campaignId), "still running");
});

await test("a table break holds the timer and Resume lets it run on; the GM's own hold outlasts the break", async () => {
  const by = { id: world.owner.id, username: "GM" };
  pauseTable(world.campaignId, by);
  const held = tableTimerOn(world.campaignId);
  assert.notEqual(held.pausedAt, null);
  assert.equal(held.heldByBreak, true);
  resumeTable(world.campaignId, by);
  const running = tableTimerOn(world.campaignId);
  assert.equal(running.pausedAt, null);
  assert.equal(running.heldByBreak, undefined);

  await ok(await call(timerRoute, "POST", params, { op: "pause" }));
  pauseTable(world.campaignId, by);
  resumeTable(world.campaignId, by);
  assert.notEqual(tableTimerOn(world.campaignId).pausedAt, null, "held by the GM, it stays held");
  await ok(await call(timerRoute, "POST", params, { op: "stop" }));
});

await test("the standby screen goes down and up, and the snapshot says so", async () => {
  const down = await ok(await call(curtainRoute, "POST", params, { down: true }));
  assert.ok(down.curtain);
  assert.ok(curtainOn(world.campaignId));
  const snapshot = await ok(await call(campaignRoute, "GET", params));
  assert.ok(snapshot.curtain);
  await ok(await call(curtainRoute, "POST", params, { down: true }));
  await ok(await call(curtainRoute, "POST", params, { down: false }));
  assert.equal(curtainOn(world.campaignId), null);
  const bad = await call(curtainRoute, "POST", params, {});
  assert.equal(bad.status, 400);
});

function rows() {
  return tracker.trackerRows(activePublicEncounter(world.campaignId, { enemyNumbers: true }), world.sheets());
}

await test("the tracker's damage, healing and conditions are the console's rulings", async () => {
  const goblin = rows().find((row) => row.enemyId);
  const before = goblin.hp.current;
  const damage = await ok(await call(invokeRoute, "POST", params, tracker.damageCall(goblin, 1)));
  assert.ok(damage.result);
  const hurt = rows().find((row) => row.enemyId === goblin.enemyId);
  assert.equal(hurt.hp.current, before - 1);
  const heal = tracker.healCall(hurt, 50);
  await ok(await call(enemyHpRoute, "POST", params, heal.fix));
  assert.equal(rows().find((row) => row.enemyId === goblin.enemyId).hp.current, hurt.hp.max, "healed to its maximum");

  const odoRow = rows().find((row) => row.characterId === odo.id);
  await ok(await call(invokeRoute, "POST", params, tracker.damageCall(odoRow, 2)));
  assert.equal(world.sheet(odo.id).currentHp, odoRow.hp.current - 2);
  await ok(await call(invokeRoute, "POST", params, tracker.conditionCall(odoRow, "poisoned", true, 2)));
  assert.ok(rows().find((row) => row.characterId === odo.id).conditions.some((condition) => condition.name === "poisoned"));
  await ok(await call(invokeRoute, "POST", params, tracker.conditionCall(odoRow, "poisoned", false)));
  assert.ok(!rows().find((row) => row.characterId === odo.id).conditions.some((condition) => condition.name === "poisoned"));
});

await test("Ready from the tracker holds the action, and its release is the form that releases it", async () => {
  const fight = getActiveEncounter(world.campaignId);
  const up = fight.order[fight.turnIndex];
  assert.equal(up.kind, "pc");
  const row = rows().find((entry) => entry.characterId === up.characterId);
  const form = tracker.readyForm(row);
  await ok(await call(invokeRoute, "POST", params, { name: form.name, args: { ...form.args, readied: "attack", trigger: "when the goblin moves" } }));
  const readied = rows().find((entry) => entry.characterId === up.characterId);
  assert.equal(readied.readied.holds, "attack");
  assert.equal(readied.readied.trigger, "when the goblin moves");
  assert.deepEqual(tracker.releaseForm(readied), { name: "pc_attack", args: { characterId: up.characterId } });
});

await test("hiding a combatant by its id: hidden with a figure on the board, refused in words without one", async () => {
  const goblin = rows().find((row) => row.enemyId);
  const response = await call(boardRoute, "POST", params, { do: "visibility", refId: goblin.enemyId, hidden: true });
  if (response.ok) {
    assert.equal(rows().find((row) => row.enemyId === goblin.enemyId).entry.hidden, true);
    assert.equal(activePublicEncounter(world.campaignId).order.some((entry) => entry.id === goblin.enemyId), false, "off the players' order");
    await ok(await call(boardRoute, "POST", params, { do: "visibility", refId: goblin.enemyId, hidden: false }));
  } else {
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /no figure on the board/);
  }
  const neither = await call(boardRoute, "POST", params, { do: "visibility", hidden: true });
  assert.equal(neither.status, 409);
});

world.close();
if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
